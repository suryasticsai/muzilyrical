// Muzilyrical — config.yml handling + IndexedDB library
/* Tiny YAML subset parser (keys we actually use: top-level scalar values only) */
export function parseYml(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else if (val === 'true') val = true;
    else if (val === 'false') val = false;
    else if (!isNaN(Number(val)) && val !== '') val = Number(val);
    out[key] = val;
  }
  return out;
}

export function ymlStringify(obj) {
  const lines = [];
  for (const [k, v] of Object.entries(obj)) {
    let val = v;
    if (typeof val === 'string' && (/[\s:#\{\[&*,!|>@`]/.test(val) || val === '')) {
      val = '"' + String(val).replace(/"/g, '\\"') + '"';
    }
    lines.push(`${k}: ${val}`);
  }
  return lines.join('\n') + '\n';
}

/* ---------------- IndexedDB ---------------- */
const DB_NAME = 'muzilyrical';
const DB_VERSION = 2;

export function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  get(store, k) {
    return openDb().then(d => new Promise((res, rej) => {
      const g = d.transaction(store, 'readonly').objectStore(store).get(k);
      g.onsuccess = () => res(g.result);
      g.onerror = () => rej(g.error);
    }));
  },
  set(store, val) {
    return openDb().then(d => new Promise((res, rej) => {
      const p = d.transaction(store, 'readwrite').objectStore(store).put(val);
      p.onsuccess = () => res(val);
      p.onerror = () => rej(p.error);
    }));
  },
  all(store) {
    return openDb().then(d => new Promise((res, rej) => {
      const all = d.transaction(store, 'readonly').objectStore(store).getAll();
      all.onsuccess = () => res(all.result);
      all.onerror = () => rej(all.error);
    }));
  },
  del(store, k) {
    return openDb().then(d => new Promise((res, rej) => {
      const p = d.transaction(store, 'readwrite').objectStore(store).delete(k);
      p.onsuccess = () => res();
      p.onerror = () => rej(p.error);
    }));
  }
};

/* ---------------- Config ---------------- */
export const DEFAULT_CONFIG = {
  app: { name: 'Muzilyrical', version: '1.0.0' },
  label: 'My Label',
  author: 'Author Name',
  libraryFolder: 'Music Library',
  defaultAspect: '9:16',
  defaultExportLength: 'full',
  fadeSeconds: 1
};

export async function loadConfig() {
  let raw = await db.get('config', 'settings').catch(() => null);
  if (!raw) {
    let parsed = {};
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const ex = await fetch('config.yml.example', { signal: ctrl.signal }).then(r => r.ok ? r.text() : '').catch(() => '');
      clearTimeout(t);
      parsed = ex ? parseYml(ex) : {};
    } catch (_) { parsed = {}; }
    raw = { ...DEFAULT_CONFIG, ...parsed };
    raw.k = 'settings';
    await db.set('config', raw).catch(() => {});
  }
  return { ...DEFAULT_CONFIG, ...raw };
}
export async function saveConfig(patch) {
  const cur = await loadConfig();
  const next = { ...cur, ...patch, k: 'settings' };
  await db.set('config', next);
  return next;
}

export function songFolder(song, cfg) {
  const author = (cfg && cfg.author) || 'Unknown Author';
  const label = (cfg && cfg.label) || 'Unknown Label';
  const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled';
  return `${cfg.libraryFolder || 'Music Library'}/${safe(author)} — ${safe(label)}/${safe(song.title || song.id)}`;
}

/* Correct MIME type for an audio file name (CloudFront serves octet-stream,
   which some Android browsers refuse for <audio> playback). */
export function audioMimeForName(name, fallback = '') {
  const ext = String(name || '').split('.').pop().toLowerCase();
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'webm') return 'audio/webm';
  if (ext === 'ogg') return 'audio/ogg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'mp4') return 'video/mp4';
  return fallback;
}

export function normalizeAudioBlob(blob, filename) {
  if (!blob) return blob;
  const mime = audioMimeForName(filename, '');
  if (!mime || blob.type === mime) return blob;
  return new Blob([blob], { type: mime });
}

/* ---------------- Songs ---------------- */
export function makeSongId() {
  return 'song_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
}

export async function addSong(song) {
  const s = { id: makeSongId(), createdAt: Date.now(), status: 'pending', ...song };
  await db.set('songs', s);
  return s;
}

export async function updateSong(id, patch) {
  const cur = await db.get('songs', id);
  if (!cur) throw new Error('song not found');
  await db.set('songs', { ...cur, ...patch });
  return db.get('songs', id);
}

export async function loadSongs() {
  return (await db.all('songs')).sort((a, b) => b.createdAt - a.createdAt);
}

export async function removeSong(id) {
  await db.del('songs', id);
}

/* ---------------- Drafts (named snapshots per song) ---------------- */
export async function listDrafts(songId) {
  const all = await db.all('drafts').catch(() => []);
  return all.filter(d => d.songId === songId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveDraft(draft) {
  const d = {
    id: 'draft_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    createdAt: Date.now(),
    ...draft
  };
  await db.set('drafts', d);
  return d;
}

export async function deleteDraft(id) {
  await db.del('drafts', id);
}
