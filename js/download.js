// Muzilyrical — MP3 download (Suno CDN) + manual import
import { cdnMp3Url } from './links.js';
import { updateSong, db, loadSongs } from './config.js';

let toast = (msg) => { }; // wired by app.js

export function setToast(fn) { toast = fn; }

/* ---------- Suno CDN MP3 ---------- */
export async function fetchMp3(uuid) {
  const url = cdnMp3Url(uuid);
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return { blob, url, contentType: res.headers.get('content-type') || '' };
}

/* ---------- Auto lyrics from Suno ---------- */
/* Best-effort: Suno does not expose a public lyrics API, so we try the song
   page and known internal endpoints. CORS may block these in a plain browser;
   on failure the user can paste lyrics manually in Inbox. */
const SUNO_ENDPOINTS = (uuid) => [
  `https://studio.suno.com/api/songs/${uuid}`,
  `https://suno.com/song/${uuid}`
];

export async function fetchLyrics(uuid) {
  const lastErr = [];
  for (const ep of SUNO_ENDPOINTS(uuid)) {
    try {
      const res = await fetch(ep, { mode: 'cors', headers: { Accept: 'application/json, text/html' } });
      if (!res.ok) { lastErr.push(`HTTP ${res.status} ${ep}`); continue; }
      const text = await res.text();

      // Try JSON body
      try {
        const json = JSON.parse(text);
        const lyrics = json.lyrics || json.song?.lyrics || json.data?.lyrics || json.clips?.[0]?.lyrics;
        if (lyrics) return { lyrics, source: ep };
      } catch (_) { /* not JSON */ }

      // Try HTML: look for lyrics in common Suno payloads
      const m = text.match(/lyrics["\s:]+([^,"}]+)/i);
      if (m && m[1] && m[1].length > 5) {
        return { lyrics: decodeURIComponent(m[1]), source: ep };
      }
    } catch (e) {
      lastErr.push(e.message);
    }
  }
  throw new Error(lastErr.join('; ') || 'lyrics not found');
}

export async function downloadSong(song) {
  await updateSong(song.id, { status: 'downloading' });
  toast(`Downloading ${song.title || song.uuid} …`);
  let lyrics = null;
  try {
    const { blob, url } = await fetchMp3(song.uuid);
    const file = new File([blob], `${song.title || song.uuid}.mp3`, { type: blob.type || 'audio/mpeg' });
    const patch = {
      status: 'downloaded',
      mp3Blob: blob,
      mp3Name: file.name,
      sourceUrl: url,
      downloadedAt: Date.now()
    };
    // Auto-fetch lyrics in background (non-blocking)
    try {
      const lr = await fetchLyrics(song.uuid);
      if (lr.lyrics) {
        patch.lyricsRaw = lr.lyrics;
        patch.lyricsSource = lr.source;
        lyrics = lr.lyrics;
        toast(`Lyrics fetched for "${song.title || song.uuid}"`);
      }
    } catch (e) {
      // lyrics fetch failed — user can paste manually
    }
    await updateSong(song.id, patch);
    toast(`Saved "${song.title || song.uuid}" to library${lyrics ? ' + lyrics' : ''}`);
    return { ok: true, song: await db.get('songs', song.id), lyrics };
  } catch (err) {
    await updateSong(song.id, { status: 'blocked', error: err.message });
    toast(`Direct download blocked (CORS). Import the MP3 manually for "${song.title || song.uuid}".`);
    return { ok: false, error: err.message };
  }
}

/* Manual MP3 import: user picks a file (e.g. from the SUNO-Capture extension). */
export async function importMp3File(songId, file) {
  const ab = await file.arrayBuffer();
  const blob = new Blob([ab], { type: file.type || 'audio/mpeg' });
  await updateSong(songId, {
    status: 'downloaded',
    mp3Blob: blob,
    mp3Name: file.name,
    importedAt: Date.now()
  });
  toast(`Imported "${file.name}"`);
  return db.get('songs', songId);
}

/* Trigger a real browser download of an in-library MP3. */
export function saveMp3ToDownloads(song) {
  if (!song.mp3Blob) return;
  const url = URL.createObjectURL(song.mp3Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = song.mp3Name || `${song.title || song.uuid}.mp3`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export { loadSongs };

