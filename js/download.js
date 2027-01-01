// Muzilyrical — MP3 download (Suno CDN) + manual import
import { cdnMp3Url } from './links.js';
import { updateSong, db, loadSongs } from './config.js';

let toast = (msg) => { }; // wired by app.js

export function setToast(fn) { toast = fn; }

/* Try a direct CORS fetch of the Suno CDN MP3. Works only if the CDN allows
   cross-origin requests; otherwise we fall back to manual file import. */
export async function fetchMp3(uuid) {
  const url = cdnMp3Url(uuid);
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return { blob, url, contentType: res.headers.get('content-type') || '' };
}

export async function downloadSong(song) {
  await updateSong(song.id, { status: 'downloading' });
  toast(`Downloading ${song.title || song.uuid} …`);
  try {
    const { blob, url } = await fetchMp3(song.uuid);
    const file = new File([blob], `${song.title || song.uuid}.mp3`, { type: blob.type || 'audio/mpeg' });
    await updateSong(song.id, {
      status: 'downloaded',
      mp3Blob: blob,
      mp3Name: file.name,
      sourceUrl: url,
      downloadedAt: Date.now()
    });
    toast(`Saved "${song.title || song.uuid}" to library`);
    return { ok: true, song: await db.get('songs', song.id) };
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
