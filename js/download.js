// Muzilyrical — Suno song extraction + MP3/M4A import + visible progress
//
// Working no-plugin audio fetch from a public Suno link:
//   1. oEmbed API  https://studio-api-prod.suno.com/api/oembed?url=<song page>
//      -> title (CORS-open, works from GitHub Pages)
//   2. Public song page embeds an unsigned CloudFront clip URL:
//      https://d2lwuy8qc234o3.cloudfront.net/1/clip/<uuid>.m4a
//      CloudFront sends access-control-allow-origin: *  -> fetchable from browser
//   3. Fallbacks: cdn1.suno.ai/{uuid}.mp4  ->  cdn1.suno.ai/{uuid}.mp3 (often 403 now)
// If everything fails, user can Upload MP3/M4A file — studio works the same.
import { updateSong, db } from './config.js';

let toast = (msg, type = 'info') => { }; // wired by app.js
let notify = (msg, type = 'info', closable = true) => { }; // closable notification boxes

export function setToast(fn) { toast = fn; }
export function setNotify(fn) { notify = fn; }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function extractUuid(input) {
  const m = input.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0] : null;
}

export function sunoPageUrl(uuid) { return `https://suno.com/song/${uuid}`; }
export function oembedUrl(uuid) {
  return `https://studio-api-prod.suno.com/api/oembed?url=${encodeURIComponent(sunoPageUrl(uuid))}`;
}
export function cloudFrontM4a(uuid) {
  return `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${uuid}.m4a`;
}
export function cdnMp4(uuid) { return `https://cdn1.suno.ai/${uuid}.mp4`; }
export function cdnMp3(uuid) { return `https://cdn1.suno.ai/${uuid}.mp3`; }
export function coverUrl(uuid) { return `https://cdn2.suno.ai/image_large_${uuid}.jpeg`; }

/* Read a response body as a blob while reporting progress. */
async function readWithProgress(res, onProgress, signal) {
  const contentLength = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    if (signal?.aborted) throw new Error('aborted');
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (onProgress && contentLength > 0) onProgress(Math.round((received / contentLength) * 100));
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mp4' });
}

/* Try audio URL candidates in order; return the first that fetches. */
async function tryAudioCandidates(candidates, onProgress, signal) {
  let lastErr = null;
  for (const url of candidates) {
    if (signal?.aborted) throw new Error('aborted');
    try {
      const res = await fetch(url, { mode: 'cors', signal });
      if (!res.ok) { lastErr = `HTTP ${res.status}`; continue; }
      const blob = await readWithProgress(res, onProgress, signal);
      return { blob, url, contentType: res.headers.get('content-type') || '' };
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(lastErr || 'audio fetch failed — try Upload MP3/M4A');
}

/* Fetch title from public oEmbed API — CORS open. */
async function fetchTitle(uuid, signal) {
  try {
    const res = await fetch(oembedUrl(uuid), { mode: 'cors', signal });
    if (!res.ok) return null;
    const json = await res.json();
    return { title: json.title || null, html: json.html || null };
  } catch (e) { return null; }
}

/* Best-effort: scrape the public song page for embedded metadata.
   suno.com sends no CORS headers today, so this usually fails in-browser and
   simply returns null — the reliable path is the "Fetch song metadata" GitHub
   Actions workflow (scripts/fetch_metadata.py), which does the same scrape
   server-side and commits metadata.json + lyrics.txt into the repo library. */
function extractMetaFromHtml(html, uuid) {
  const un = html.replace(/\\"/g, '"');
  const anchor = un.indexOf('audio_url');
  const win = anchor >= 0 ? un.slice(Math.max(0, anchor - 3500), anchor + 12000) : un;
  const field = (key) => {
    const re = new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"?\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|[0-9.]+|true|false|null)');
    const m = win.match(re);
    if (!m) return null;
    const raw = m[1];
    if (raw.startsWith('"')) { try { return JSON.parse(raw); } catch (_) { return raw.slice(1, -1); } }
    if (raw === 'true') return true;
    if (raw === 'false' || raw === 'null') return null;
    const num = Number(raw);
    return isNaN(num) ? raw : num;
  };
  const og = (prop) => {
    const m = html.match(new RegExp(`property="${prop}" content="([^"]*)"`));
    return m ? m[1] : null;
  };
  let lyrics = null;
  const lm = un.match(/"metadata"\s*:\s*\{[^}]*"prompt"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (lm) {
    try { lyrics = JSON.parse('"' + lm[1] + '"'); } catch (_) { lyrics = lm[1]; }
    if (lyrics && lyrics.includes('\\n')) lyrics = lyrics.replace(/\\n/g, '\n');
  }
  return {
    title: field('"title"') || og('og:title'),
    handle: field('"handle"'),
    description: field('"tags"') || og('og:description'),
    displayTags: field('"display_tags"'),
    duration: field('"duration"'),
    imageUrl: field('"image_url"') || og('og:image'),
    imageLargeUrl: field('"image_large_url"') || og('og:image'),
    avatarUrl: field('"avatar_image_url"'),
    createdAt: field('"created_at"'),
    modelVersion: field('"major_model_version"'),
    modelName: field('"model_name"'),
    playCount: field('"play_count"'),
    upvoteCount: field('"upvote_count"'),
    lyrics: lyrics && lyrics.trim() ? lyrics : null,
    uuid
  };
}

async function fetchPageMeta(uuid, signal) {
  try {
    const res = await fetch(sunoPageUrl(uuid), { mode: 'cors', headers: { Accept: 'text/html' }, signal });
    if (!res.ok) return null;
    const html = await res.text();
    const meta = extractMetaFromHtml(html, uuid);
    return meta && (meta.title || meta.handle || meta.lyrics) ? meta : null;
  } catch (_) { return null; }
}

/* Fetch a public Suno song's audio + metadata from the link alone. */
export async function fetchSunoSong(uuid, onProgress, signal) {
  if (!UUID_RE.test(uuid)) throw new Error('Invalid Suno song UUID');

  const [titleInfo, pageMeta] = await Promise.all([
    fetchTitle(uuid, signal),
    fetchPageMeta(uuid, signal)
  ]);
  const title = (pageMeta && pageMeta.title) || (titleInfo && titleInfo.title) || `Suno Song ${uuid.slice(0, 8)}`;

  // Audio candidates: CloudFront m4a (works, CORS open) -> CDN mp4 -> CDN mp3 (often 403)
  const candidates = [cloudFrontM4a(uuid), cdnMp4(uuid), cdnMp3(uuid)];
  const { blob, url, contentType } = await tryAudioCandidates(candidates, onProgress, signal);

  const ext = url.endsWith('.m4a') || contentType.includes('mp4') ? 'm4a' : (contentType.includes('mpeg') || url.endsWith('.mp3') ? 'mp3' : 'audio');
  const file = new File([blob], `${safeTitle(title)}.${ext}`, { type: contentType });
  return {
    blob, file, url, title, uuid, meta: pageMeta,
    coverUrl: (pageMeta && pageMeta.imageLargeUrl) || coverUrl(uuid),
    sourceUrl: url,
    fetchedAt: Date.now(),
  };
}

function safeTitle(t) { return String(t).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'untitled'; }

/* Probe audio duration in seconds (via HTMLAudio metadata — cheap, no full decode). */
export async function probeDuration(blob) {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(blob);
      const a = new Audio();
      a.preload = 'metadata';
      const done = (v) => { URL.revokeObjectURL(url); resolve(v); };
      const timer = setTimeout(() => done(0), 8000);
      a.onloadedmetadata = () => { clearTimeout(timer); done(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = () => { clearTimeout(timer); done(0); };
      a.src = url;
    } catch (_) { resolve(0); }
  });
}

/* Save fetched song to library with visible progress. */
export async function downloadSong(song, onProgress) {
  await updateSong(song.id, { status: 'downloading', progress: 0, error: null });
  toast(`Fetching ${song.title || song.uuid} …`, 'info');
  notify(`⬇ Fetching <b>${escapeHtml(song.title || song.uuid)}</b> from Suno…`, 'info', true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const result = await fetchSunoSong(song.uuid, (p) => {
      onProgress?.(p);
      updateSong(song.id, { progress: p }).catch(() => {});
    }, controller.signal);
    clearTimeout(timeout);

    const meta = result.meta || {};
    const patch = {
      status: 'downloaded',
      progress: 100,
      mp3Blob: result.blob,
      mp3Name: result.file.name,
      sourceUrl: result.sourceUrl,
      title: result.title || song.title || 'Untitled',
      coverUrl: result.coverUrl,
      fetchedAt: result.fetchedAt,
      downloadedAt: Date.now(),
      duration: (await probeDuration(result.blob).catch(() => 0)) || meta.duration || 0,
      handle: meta.handle || null,
      description: meta.description || null,
      displayTags: meta.displayTags || null,
      avatarUrl: meta.avatarUrl || null,
      createdAt: meta.createdAt || null,
      modelVersion: meta.modelVersion || null,
      modelName: meta.modelName || null,
      playCount: meta.playCount ?? null,
      upvoteCount: meta.upvoteCount ?? null,
      lyricsRaw: meta.lyrics || song.lyricsRaw || null,
      lyricsSource: meta.lyrics ? 'suno-page' : (song.lyricsSource || null),
    };
    await updateSong(song.id, patch);
    toast(`✅ Saved "${patch.title}" to library`, 'success');
    notify(`✅ <b>${escapeHtml(patch.title)}</b> downloaded & saved to library`, 'success', true);
    return { ok: true, song: await db.get('songs', song.id) };
  } catch (err) {
    clearTimeout(timeout);
    const msg = err.message || 'fetch failed';
    await updateSong(song.id, { status: 'blocked', error: msg, progress: 0 });
    toast(`❌ ${msg}`, 'error');
    notify(`❌ <b>${escapeHtml(song.title || song.uuid)}</b>: ${escapeHtml(msg)}<br><small>Use <b>Upload MP3/M4A</b> to add the file manually.</small>`, 'error', true);
    return { ok: false, error: msg };
  }
}

/* Manual MP3/M4A/WAV import: user picks a file. */
export async function importMp3File(songId, file) {
  const ab = await file.arrayBuffer();
  const blob = new Blob([ab], { type: file.type || 'audio/mpeg' });
  const name = file.name;
  await updateSong(songId, {
    status: 'downloaded',
    progress: 100,
    mp3Blob: blob,
    mp3Name: name,
    importedAt: Date.now(),
    duration: await probeDuration(blob).catch(() => 0),
  });
  toast(`✅ Imported "${name}"`, 'success');
  notify(`✅ <b>${escapeHtml(name)}</b> imported into library`, 'success', true);
  return db.get('songs', songId);
}

/* Trigger a real browser download of an in-library audio file. */
export function saveAudioToDownloads(song) {
  if (!song.mp3Blob) { toast('No audio file to save', 'error'); return; }
  const url = URL.createObjectURL(song.mp3Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = song.mp3Name || `${song.title || song.uuid}.audio`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast(`⬇ Saved "${song.mp3Name}" to Downloads`, 'success');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;" }[c]));
}
