// Muzilyrical — album art prompt generator

const STYLES = [
  'cinematic', 'anime', 'oil painting', 'cyberpunk', 'minimalist', 'vintage',
  'watercolor', '3d render', 'neon', 'dark fantasy', 'pop art', 'retro synthwave'
];
const MOODS = [
  'energetic', 'chill', 'melancholic', 'romantic', 'aggressive', 'dreamy',
  'mysterious', 'uplifting', 'dark', 'celebratory', 'nostalgic', 'intense'
];

export function generatePrompt({ title, artist, label, genre, mood, style, extra } = {}) {
  const parts = [];
  parts.push(`Album cover art for the song "${title}" by ${artist}`);
  if (label) parts.push(`released under ${label}`);
  if (genre) parts.push(`genre: ${genre}`);
  if (mood) parts.push(`mood: ${mood}`);
  if (style) parts.push(`visual style: ${style}`);
  const core = parts.join(', ') + '. High detail, professional music album artwork, square composition, vibrant, striking centerpiece, 8k, studio lighting.';
  if (extra) return core + ` Additional direction: ${extra}`;
  return core;
}

export function randomPrompt({ title, artist, label }) {
  const mood = MOODS[Math.floor(Math.random() * MOODS.length)];
  const style = STYLES[Math.floor(Math.random() * STYLES.length)];
  return generatePrompt({ title, artist, label, mood, style });
}

export function downloadPrompt(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
