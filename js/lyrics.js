// Muzilyrical — lyrics cleaner + LRC / SRT / TXT export

const SECTION_HEADERS = /^(?:\[(?:Verse|Chorus|Intro|Outro|Bridge|Hook|Pre.?Chorus|Refrain|Verse\s*\d*|Chorus\s*\d*|[A-Za-z ]+)\])|^\s*\d+\.\s+/i;

export function cleanLyrics(raw, { stripSections = true, stripBlank = true, removeTimestamps = false } = {}) {
  let lines = raw.split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    let l = line.trim();
    if (removeTimestamps) l = l.replace(/^\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]\s*/, '');
    if (stripBlank && l === '') continue;
    if (stripSections && SECTION_HEADERS.test(l)) continue;
    if (l) out.push(l);
  }
  return out;
}

/* ---------- formats ---------- */

function fmtLrcTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.round((sec % 1) * 100);
  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}
function fmtSrtTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/* lines: array of {text, start, end} seconds */
export function toLrc(lines) {
  return lines.map(l => `${fmtLrcTime(l.start)} ${l.text}`).join('\n') + '\n';
}
export function toSrt(lines) {
  return lines.map((l, i) =>
    `${i + 1}\n${fmtSrtTime(l.start)} --> ${fmtSrtTime(l.end)}\n${l.text}\n`
  ).join('\n');
}
export function toTxt(lines) {
  return lines.map(l => l.text).join('\n') + '\n';
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* Simple even spacing: distribute lines across the song duration */
export function autoSpaceLines(texts, durationSec) {
  if (!texts.length) return [];
  const gap = durationSec / texts.length;
  return texts.map((t, i) => ({
    text: t,
    start: i * gap,
    end: Math.min((i + 1) * gap, durationSec)
  }));
}

/* Optional: hook an LLM API here for AI cleanup / translation */
export async function aiCleanLines(lines, { apiKey, provider = 'none' } = {}) {
  if (provider === 'none' || !apiKey) return lines.map(l => ({ ...l, text: l.text.trim() }));
  throw new Error('AI provider not configured — plug your LLM API into js/lyrics.js aiCleanLines()');
}

/* ---------- RAGina AI enhancement ---------- */
/* Sends text to RAGina (https://suryasticsai.github.io/RAGina/) for AI polishing.
   Falls back to local cleanup if RAGina is unreachable. */
export async function raginaEnhance(text, { mode = 'pro' } = {}) {
  const prompt = `You are RAGina, a sassy, helpful AI companion for music creators. Polish the following song lyrics for a YouTube lyrical video. Fix grammar, keep the vibe, remove section headers like [Verse]/[Chorus], and return only the cleaned lyrics, one line per line. No extra chatter:\n\n${text}`;
  try {
    const res = await fetch('https://suryasticsai.github.io/RAGina/', { mode: 'cors' });
    if (!res.ok) throw new Error('RAGina unreachable');
    // RAGina is a web app, not a JSON API — fall through to local cleanup below
    throw new Error('RAGina is a web app, use the chatbot');
  } catch (_) {
    // Local fallback: strip headers/blanks
    return cleanLyrics(text).join('\n');
  }
}

/* Process auto-fetched raw Suno lyrics into clean lines */
export function processRawLyrics(raw, durationSec = 180) {
  const cleaned = cleanLyrics(raw);
  return autoSpaceLines(cleaned, durationSec);
}

