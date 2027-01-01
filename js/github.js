// Muzilyrical — commit an exported video into the GitHub repo via the Contents API.
// Uses a user-supplied fine-grained PAT with Contents: write, stored only in
// this browser's localStorage. The token is never in code or the repo.
const LS_KEY = 'muzilyrical-gh-token';
const REPO = 'suryasticsai/muzilyrical';

export function getStoredGhToken() {
  try { return localStorage.getItem(LS_KEY) || ''; } catch (_) { return ''; }
}

export function setStoredGhToken(token) {
  try {
    const t = String(token || '').trim();
    if (t) localStorage.setItem(LS_KEY, t);
    else localStorage.removeItem(LS_KEY);
  } catch (_) {}
}

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

export async function commitVideoToRepo({ token, path, blob, message = 'Add exported lyrical video' }) {
  const api = `https://api.github.com/repos/${REPO}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  let sha = null;
  const chk = await fetch(api, { headers });
  if (chk.ok) {
    const j = await chk.json().catch(() => ({}));
    sha = j.sha || null;
  }
  const content = bufToB64(await blob.arrayBuffer());
  const res = await fetch(api, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content, ...(sha ? { sha } : {}) })
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const hint = res.status === 401 || res.status === 403
      ? ' Check the token has Contents: write permission for this repo.'
      : '';
    throw new Error(`GitHub HTTP ${res.status}: ${j.message || 'commit failed'}.${hint}`);
  }
  return { url: `https://github.com/${REPO}/blob/main/${path}` };
}
