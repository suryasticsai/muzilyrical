<p align="center">
  <a href="https://github.com/suryasticsai/muzilyrical">
    <img src="https://raw.githubusercontent.com/suryasticsai/muzilyrical/main/assets/muzilyrical-logo.png" alt="Muzilyrical logo" width="96"/>
  </a>
</p>

<h1 align="center">Muzilyrical — Audio Video Lyrical Studio</h1>

<p align="center">
  Turn Suno AI songs into MP3s, clean LRC/SRT/TXT lyrics, and export vertical lyrical videos for YouTube, Shorts, Instagram Reels &amp; Facebook — 100% in your browser.
</p>

<p align="center">
  <a href="https://suryasticsai.github.io/muzilyrical/"><strong>🚀 Live Demo</strong></a> ·
  <a href="#-how-it-helps-creators">How it helps creators</a> ·
  <a href="https://github.com/suryasticsai/muzilyrical/stargazers"><img src="https://img.shields.io/github/stars/suryasticsai/muzilyrical?style=social" alt="Stars"/></a>
</p>

---

<p align="center">
  <img src="https://img.shields.io/badge/built_with-HTML%2FJS-black?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/deployed-GitHub%20Pages-blue?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/PWA-ready-purple?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/license-Apache%202.0-green?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/AI-RAGina%20Pro-indigo?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/No%20Backend-100%25%20client--side-orange?style=for-the-badge"/>
</p>

---

<h2 align="center">✨ What it does</h2>

Muzilyrical is a creator-first lyrical studio. Paste your Suno AI song links, grab the MP3s, clean the lyrics into LRC/SRT/TXT, time them to the music, design album art, and export a real video ready for YouTube Studio — all without leaving your browser, and without a backend.

### ⚡ Phase 1 — in one flow

1. **Paste Suno links** — one or many `suno.com/song/…` URLs (or bare UUIDs). Each becomes a song entry in your library.
2. **MP3/M4A download** — fetches audio straight from the Suno link in your browser (public oEmbed title + CloudFront clip audio — no plugin, no backend) with a live progress bar; if Suno blocks a fetch, use **Upload MP3/M4A** on the song card and the rest of the pipeline works the same.
3. **Auto lyrics** — pulls lyrics from the Suno link itself, then cleans `[Verse]`, `[Chorus]` headers and blank lines into LRC / SRT / TXT.
4. **RAGina AI** — polish lyrics and build YouTube title/description/tag kits with [RAGina Pro](https://suryasticsai.github.io/RAGina/), your in-browser AI companion (no API keys, no signup).
5. **Studio** — waveform playback, drag-adjust when each lyric line appears, pick 16:9 / 9:16 / 1:1, generate an album-art prompt, upload cover art.
6. **Export** — record a real video at your aspect ratio + length, then copy a ready-to-paste YouTube Studio title, description and tags.

<h2 align="center">🎯 How it helps creators</h2>

Composers and lyricists go from Suno link → MP3 → timed lyrics → album art → exported video + YouTube metadata in minutes, not hours. Everything runs client-side: your audio and lyrics never leave your device.

<h2 align="center">🛠️ Quick start</h2>

```bash
git clone https://github.com/suryasticsai/muzilyrical.git
cd muzilyrical
# open index.html, or deploy to GitHub Pages
```

1. Push to `main` and enable **Settings → Pages → Deploy from branch: `main` / `(root)`**.
2. Visit your `github.io` URL, paste Suno links, and start creating.

<h2 align="center">🙌 Credits & inspiration</h2>

Built on ideas from:
- [Lyrics Studio](https://github.com/EmmaKarapetyan/Lyrics_Studio) (MIT) — timeline lyric editor with selected-line/global style panels (visual inspiration; our AI timing is optional via the AI toggle, using our own RAGina + voice detection)
- [Shortwave / ショート動画つくる君](https://kazuyatahara.github.io/shortwave/) — local lyrics-to-short-video studio
- [SUNO-Capture](https://github.com/lipeng0820/SUNO-Capture) — Suno song capture pattern
- [RAGina](https://suryasticsai.github.io/RAGina/) — in-browser AI companion (lyric & metadata enhancement)

Original scaffold: [suryasticsai/muzilyrical](https://github.com/suryasticsai/muzilyrical) (Apache-2.0 starter).

<h2 align="center">👤 Maker</h2>

<p align="center">
  <b>Sai Varakala ☀️</b> · <b>@suryasticsai</b><br>
  Techno Agilist &amp; Dev Engineer · Strategic Consultant · Tata Consultancy Services<br>
  6+ years experience · SAFe Scrum Master
</p>

<p align="center">
  <a href="https://github.com/suryasticsai">GitHub</a> ·
  <a href="https://www.linkedin.com/in/suryasticsai">LinkedIn</a> ·
  <a href="https://www.instagram.com/suryasticsai">Instagram</a> ·
  <a href="mailto:suryasticsai@gmail.com">Gmail</a> ·
  <a href="https://huggingface.co/suryasticsai">Huggingface</a> ·
  <a href="https://medium.com/@suryasticsai">Medium</a>
</p>

---

<p align="center">
  ⭐ <b>Star this repo</b> if it helps your creative flow · Happy New Year 2027 ☀️<br>
  Made with ❤️ by <a href="https://github.com/suryasticsai">Sai Varakala (@suryasticsai)</a>
</p>
