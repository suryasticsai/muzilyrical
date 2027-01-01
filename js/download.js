// Muzilyrical — Suno song extraction + MP3/M4A import + visible progress
//
// Working no-plugin audio fetch from a public Suno link:
//   1. oEmbed API  https://studio-api-prod.suno.com/api/oembed?url=<song page>
//      -> title (CORS-open, works from GitHub Pages)
//   2. CloudFront clip stream is ENCRYPTED — decrypted via Suno rights flow
//      (POST /a/api/mango/rights -> AES-GCM unwrap -> AES-CTR; see fetchDecryptedAudio).
//      Rights endpoint has no CORS today, so browsers may fall back to (3).
//   3. Fallbacks: cdn1.suno.ai/{uuid}.mp3/mp4 wherever served unencrypted (often 403).
//   Reliable repo path: Actions "Fetch song metadata" decrypts server-side and
//   commits a playable .m4a + metadata into library/ (see scripts/fetch_metadata.py).
// If everything fails, user can Upload MP3/M4A file — studio works the same.
import { updateSong, db, audioMimeForName, normalizeAudioBlob } from './config.js';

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

/* Suno encrypts its CloudFront audio stream. Decrypt flow (same as the open-source
   suno-downloader JS library): POST /a/api/mango/rights -> SHA-256(glt) wrapping key
   -> AES-GCM-unwrap content key+IV (AAD = song uuid) -> AES-CTR-decrypt the stream.
   Note: the rights endpoint sends no CORS headers today, so in a browser this may
   be blocked — the GitHub Actions metadata fetcher does the same decrypt server-side
   and saves a playable .m4a into the repo library. */
function b64urlToBytes(s) {
  const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  return Uint8Array.from(atob(b64 + pad), c => c.charCodeAt(0));
}

function detectAudioFormat(bytes) {
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return { ext: 'm4a', mime: 'audio/mp4' };
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return { ext: 'webm', mime: 'audio/webm' };
  if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return { ext: 'mp3', mime: 'audio/mpeg' };
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return { ext: 'wav', mime: 'audio/wav' };
  throw new Error('Decrypted audio is not a recognized format');
}

export async function fetchDecryptedAudio(uuid, onProgress, signal) {
  const subtle = (typeof crypto !== 'undefined') ? crypto.subtle : null;
  if (!subtle) throw new Error('WebCrypto unavailable in this browser');
  const rightsRes = await fetch('https://suno.com/a/api/mango/rights', {
    method: 'POST', mode: 'cors', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ content_params: { content_id: uuid, content_type: 'clip' } })
  });
  if (!rightsRes.ok) throw new Error(`Suno rights HTTP ${rightsRes.status}`);
  const rights = await rightsRes.json();
  if (!rights?.glt || !rights?.key || !rights?.iv) throw new Error('Suno rights response incomplete');

  const hash = await subtle.digest('SHA-256', new TextEncoder().encode(rights.glt));
  const wrapKey = await subtle.importKey('raw', hash, 'AES-GCM', false, ['decrypt']);
  const aad = new TextEncoder().encode(uuid);
  const unwrap = async (v) => {
    const bytes = b64urlToBytes(v);
    if (bytes.length < 28) throw new Error('Incomplete wrapped key');
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: aad }, wrapKey, bytes.subarray(12)));
  };
  const keyBytes = await unwrap(rights.key);
  const ivBytes = await unwrap(rights.iv);
  if (![16, 24, 32].includes(keyBytes.length) || ivBytes.length !== 16) throw new Error('Invalid content key/IV');

  // Download the encrypted stream with progress (0-80%), then decrypt (80-100%)
  const res = await fetch(cloudFrontM4a(uuid), { mode: 'cors', signal });
  if (!res.ok) throw new Error(`Audio CDN HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const chunks = []; let received = 0;
  while (true) {
    if (signal?.aborted) throw new Error('aborted');
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); received += value.length;
    if (onProgress && total) onProgress(Math.min(80, Math.round((received / total) * 80)));
  }
  const enc = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { enc.set(c, off); off += c.length; }
  onProgress?.(85);
  const ckey = await subtle.importKey('raw', keyBytes, 'AES-CTR', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-CTR', counter: ivBytes, length: 128 }, ckey, enc));
  onProgress?.(100);
  const fmt = detectAudioFormat(plain);
  return { blob: new Blob([plain], { type: fmt.mime }), url: cloudFrontM4a(uuid), contentType: fmt.mime, format: fmt };
}

/* Fetch a public Suno song's audio + metadata from the link alone. */
export async function fetchSunoSong(uuid, onProgress, signal) {
  if (!UUID_RE.test(uuid)) throw new Error('Invalid Suno song UUID');

  const [titleInfo, pageMeta] = await Promise.all([
    fetchTitle(uuid, signal),
    fetchPageMeta(uuid, signal)
  ]);
  const title = (pageMeta && pageMeta.title) || (titleInfo && titleInfo.title) || `Suno Song ${uuid.slice(0, 8)}`;

  // 1) Decrypt the CloudFront stream (the only playable source when CDN files are signed)
  // 2) Fall back to plain CDN mp3/mp4 wherever they are served unencrypted
  let blob = null, url = '', contentType = '', fmt = null, lastErr = null;
  try {
    const dec = await fetchDecryptedAudio(uuid, onProgress, signal);
    blob = dec.blob; url = dec.url; contentType = dec.contentType; fmt = dec.format;
  } catch (e) {
    lastErr = e.message;
    const got = await tryAudioCandidates([cdnMp3(uuid), cdnMp4(uuid)], onProgress, signal).catch(err => { throw new Error(friendlyFetchError(err) + ' (decrypt also failed: ' + friendlyFetchError(lastErr) + ')'); });
    blob = got.blob; url = got.url; contentType = got.contentType;
  }

  const ext = fmt ? fmt.ext : (url.endsWith('.m4a') || contentType.includes('mp4') ? 'm4a' : (contentType.includes('mpeg') || url.endsWith('.mp3') ? 'mp3' : 'audio'));
  const mime = audioMimeForName(`x.${ext}`, contentType || 'audio/mpeg');
  const normBlob = normalizeAudioBlob(blob, `x.${ext}`) || new Blob([blob], { type: mime });
  const file = new File([normBlob], `${safeTitle(title)}.${ext}`, { type: mime });
  return {
    blob: normBlob, file, url, title, uuid, meta: pageMeta,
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

/* Human-readable single-line error for fetch failures (no duplicate tech detail). */
export function friendlyFetchError(err) {
  const m = String((err && err.message) || err || 'fetch failed');
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Suno blocked the browser fetch (CORS on the rights/CDN calls)';
  if (/403|401/.test(m)) return 'Suno denied direct CDN access (403 — signed URLs)';
  if (/aborted/i.test(m)) return 'Download was cancelled or timed out';
  return m;
}

/* Save fetched song to library with visible progress.
   Deliberately silent: callers show ONE closable notification with the result. */
export async function downloadSong(song, onProgress) {
  await updateSong(song.id, { status: 'downloading', progress: 0, error: null });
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
    return { ok: true, song: await db.get('songs', song.id) };
  } catch (err) {
    clearTimeout(timeout);
    const msg = friendlyFetchError(err);
    await updateSong(song.id, { status: 'blocked', error: msg, progress: 0 });
    return { ok: false, error: msg };
  }
}

/* Manual MP3/M4A/WAV import: user picks a file. */
export async function importMp3File(songId, file) {
  const ab = await file.arrayBuffer();
  const blob = new Blob([ab], { type: audioMimeForName(file.name, file.type || 'audio/mpeg') });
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
