// Muzilyrical — Suno song extraction + MP3 import + progress
//
// How we get the audio from a public Suno link (no plugin, no backend):
//
//   1. oEmbed API  https://studio-api-prod.suno.com/api/oembed?url=<song page>
//      -> returns title (+ CORS is open, works from GitHub Pages)
//
//   2. Public song page embeds an unsigned CloudFront clip URL:
//      https://d2lwuy8qc234o3.cloudfront.net/1/clip/<uuid>.m4a
//      That CloudFront distribution sends access-control-allow-origin: *
//      so we can fetch the .m4a audio directly from the browser.
//
//   3. Fallbacks:
//      https://cdn1.suno.ai/<uuid>.mp4   (public MP4 video, same audio)
//      https://cdn1.suno.ai/<uuid>.mp3   (usually 403 now — Suno signed the CDN)
//
// If every fetch fails, the user can Upload MP3 (file) — the studio works the same.
import { updateSong, db } from './config.js';

let toast = (msg) => { }; // wired by app.js

export function setToast(fn) { toast = fn; }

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
async function readWithProgress(res, onProgress) {
  const contentLength = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (onProgress && contentLength > 0) onProgress(Math.round((received / contentLength) * 100));
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mp4' });
}

/* Try a list of audio URL candidates in order; return the first that fetches. */
async function tryAudioCandidates(candidates, onProgress, signal) {
  let lastErr = null;
  for (const url of candidates) {
    if (signal?.aborted) throw new Error('aborted');
    try {
      const res = await fetch(url, { mode: 'cors', signal });
      if (!res.ok) { lastErr = `HTTP ${res.status} ${url}`; continue; }
      const blob = await readWithProgress(res, onProgress);
      return { blob, url, contentType: res.headers.get('content-type') || '' };
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(lastErr || 'audio fetch failed');
}

/* Fetch title (and any embed metadata) from the public oEmbed API — CORS open. */
async function fetchTitle(uuid, signal) {
  try {
    const res = await fetch(oembedUrl(uuid), { mode: 'cors', signal });
    if (!res.ok) return null;
    const json = await res.json();
    return { title: json.title || null, html: json.html || null };
  } catch (e) { return null; }
}

/* Fetch a public Suno song's audio + metadata from the link alone. */
export async function fetchSunoSong(uuid, onProgress, signal) {
  if (!UUID_RE.test(uuid)) throw new Error('Invalid Suno song UUID');

  const titleInfo = await fetchTitle(uuid, signal);
  const title = (titleInfo && titleInfo.title) ? titleInfo.title : `Suno Song ${uuid.slice(0, 8)}`;

  // Audio candidates: CloudFront m4a (works, CORS open) -> CDN mp4 -> CDN mp3 (usually 403)
  const candidates = [cloudFrontM4a(uuid), cdnMp4(uuid), cdnMp3(uuid)];
  const { blob, url, contentType } = await tryAudioCandidates(candidates, onProgress, signal);

  const file = new File([blob], `${safeTitle(title)}.${contentType.includes('mp4') ? 'm4a' : 'mp3'}`, { type: contentType });
  return {
    blob,
    file,
    url,
    title,
    uuid,
    coverUrl: coverUrl(uuid),
    sourceUrl: url,
    fetchedAt: Date.now(),
  };
}

function safeTitle(t) { return String(t).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'untitled'; }

/* ---------- save to library ---------- */
export async function downloadSong(song, onProgress) {
  await updateSong(song.id, { status: 'downloading', progress: 0 });
  toast(`Fetching ${song.title || song.uuid} …`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const result = await fetchSunoSong(song.uuid, (p) => {
      onProgress?.(p);
      updateSong(song.id, { progress: p }).catch(() => {});
    }, controller.signal);
    clearTimeout(timeout);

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
    };
    await updateSong(song.id, patch);
    toast(`Saved "${patch.title}" to library`);
    return { ok: true, song: await db.get('songs', song.id) };
  } catch (err) {
    clearTimeout(timeout);
    await updateSong(song.id, { status: 'blocked', error: err.message, progress: 0 });
    toast(`Direct fetch blocked for "${song.title || song.uuid}". Use Upload MP3 instead.`);
    return { ok: false, error: err.message };
  }
}

/* Manual MP3/M4A import: user picks a file (from SUNO-Capture or any audio). */
export async function importMp3File(songId, file) {
  const ab = await file.arrayBuffer();
  const blob = new Blob([ab], { type: file.type || 'audio/mpeg' });
  await updateSong(songId, {
    status: 'downloaded',
    progress: 100,
    mp3Blob: blob,
    mp3Name: file.name,
    importedAt: Date.now(),
  });
  toast(`Imported "${file.name}"`);
  return db.get('songs', songId);
}

/* Trigger a real browser download of an in-library audio file. */
export function saveAudioToDownloads(song) {
  if (!song.mp3Blob) return;
  const url = URL.createObjectURL(song.mp3Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = song.mp3Name || `${song.title || song.uuid}.audio`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
