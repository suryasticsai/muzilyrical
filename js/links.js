// Muzilyrical — paste box + Suno link parsing
// Suno links look like:
//   https://suno.com/song/{uuid}
//   https://suno.com/song/{uuid}/?...  (query/fragments ignored)
//   bare UUIDs: 8-4-4-4-12 hex
const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;
const SUNO_LINK_RE = /suno\.com\/(?:song|songs|share)\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/gi;

export function extractSongUuids(text) {
  const byUuid = new Map();
  const add = (uuid, source) => {
    if (!uuid) return;
    const u = uuid.toLowerCase();
    if (!byUuid.has(u)) byUuid.set(u, { uuid: u, source, addedAt: Date.now() });
  };
  if (text) {
    for (const m of text.matchAll(SUNO_LINK_RE)) add(m[1], 'link');
    for (const m of text.matchAll(UUID_RE)) add(m[0], 'text');
  }
  return Array.from(byUuid.values());
}

export function cdnMp3Url(uuid) {
  return `https://cdn1.suno.ai/${uuid}.mp3`;
}
export function cdnWavUrl(uuid) {
  return `https://cdn1.suno.ai/${uuid}.wav`;
}
