// Muzilyrical — optional sunoapi.org key (browser-local only, never committed).
// GitHub Pages is static, so the repo secret SUNOAPI_KEY is only usable inside
// GitHub Actions. This module lets a user paste their OWN key into their browser
// to validate it; the key is stored in localStorage on their device only.
const LS_KEY = 'muzilyrical-sunoapi-key';

export function getSunoApiKey() {
  try { return localStorage.getItem(LS_KEY) || ''; } catch (_) { return ''; }
}

export function setSunoApiKey(key) {
  try {
    const k = String(key || '').trim();
    if (k) localStorage.setItem(LS_KEY, k);
    else localStorage.removeItem(LS_KEY);
  } catch (_) {}
}

/* Read-only validation: a fake task id returns code 200 for a valid key, 401 otherwise. Spends no credits. */
export async function testSunoApiKey(key) {
  const res = await fetch('https://api.sunoapi.org/api/v1/generate/record-info?taskId=muzilyrical_key_check', {
    headers: { Authorization: `Bearer ${String(key || '').trim()}` }
  });
  const json = await res.json().catch(() => ({}));
  if (json.code === 200) return { ok: true };
  throw new Error(json.msg || `Unexpected response (HTTP ${res.status})`);
}
