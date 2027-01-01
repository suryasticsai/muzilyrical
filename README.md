# Muzilyrical

**Audio Video Lyrical Studio** — paste Suno AI song links, download MP3s, clean lyrics into LRC/SRT/TXT, then build and export a vertical/horizontal lyrical video ready for YouTube Studio, Instagram, Facebook and YouTube Shorts — 100% client-side, nothing leaves your device.

> This repo started from [suryasticsai/muzilyrical](https://github.com/suryasticsai/muzilyrical) (an empty Apache-2.0 starter) and was rebuilt from scratch in English with the features below.

## What it does (Phase 1)

1. **Inbox — paste Suno links**  
   Paste one or many `suno.com/song/…` links (or raw song UUIDs) into the **Paste** box. Each link is parsed into a song entry with its Suno ID.

2. **Music Label & Author (config.yml)**  
   `config.yml` holds your **Author name** and **Music Label**. Downloads are organized into virtual folders:  
   `Library/{Author} — {Label}/{Song Title}/` with `song.mp3`, `lyrics.lrc`, `lyrics.srt`, `lyrics.txt` and `cover.jpg`.

3. **Download MP3**  
   Tries to fetch each song from Suno's CDN (`https://cdn1.suno.ai/{songId}.mp3`, same pattern used by the open-source [SUNO-Capture](https://github.com/lipeng0820/SUNO-Capture) extension).  
   ⚠️ Browser security (CORS) blocks direct fetches from `cdn1.suno.ai` in a normal web page. If direct download fails, use the **SUNO-Capture Chrome extension** to save the MP3, then drag it into the song entry — the rest of the pipeline works the same.

4. **Lyrics → LRC / SRT / TXT**  
   Paste raw lyrics (with `[Verse]`, `[Chorus]` headers and blank lines — they are stripped automatically). Convert and download as:
   - `.lrc` — synced lyrics (time-stamped)
   - `.srt` — subtitle format for video players / YouTube
   - `.txt` — plain text

5. **Studio — lyrics-to-video editor**  
   Load a song, see its waveform, paste/clean lyrics, and adjust when each line appears by dragging timeline markers (like the Japanese "ショート動画つくる君 / Shortwave" app, rebuilt in English). Pick an aspect ratio:
   - **16:9** — YouTube standard
   - **9:16** — YouTube Shorts, Instagram Reels, Facebook Stories, TikTok
   - **1:1** — Instagram feed

6. **Album art prompt generator**  
   Fill in mood/genre/artist-style fields and get a ready-to-copy image-generation prompt (Midjourney / DALL·E / Stable Diffusion), plus upload your own cover image.

7. **Export + YouTube Studio kit**  
   Record the studio preview as a real MP4/WebM video at your chosen aspect ratio, then copy a ready-to-paste **Title, Description and Tags** block for YouTube Studio.

## Tech & limitations

- **Static site / GitHub Pages** — no backend, no server, no uploads. Everything runs in your browser (IndexedDB library, Web Audio API, MediaRecorder).
- **MP3 download from Suno** is extension/ CORS dependent; see step 3.
- **AI lyric cleanup** is a built-in rule-based cleaner (strips section headers, blank lines, timestamps). Connect your own LLM API in `js/lyrics.js` if you want AI rewriting.
- Video export is real-time capture: a 30-second clip takes ~30 seconds to record.

## Deploy to GitHub Pages

```bash
git push origin main
```

Then in the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`**.  
The site is live at `https://<user>.github.io/muzilyrical/`.

Alternatively use the included workflow (`.github/workflows/pages.yml`).

## Files

| File | Purpose |
|------|---------|
| `index.html` | App shell (Inbox / Studio / Export tabs) |
| `css/style.css` | Styles |
| `js/app.js` | App router + shared state |
| `js/links.js` | Paste + Suno link parsing |
| `js/config.js` | `config.yml` load/save (author, label, folders) |
| `js/download.js` | Suno CDN MP3 fetch + manual import |
| `js/lyrics.js` | Lyrics cleaner + LRC/SRT/TXT export |
| `js/studio.js` | Waveform, lyrics timing editor, aspect ratios |
| `js/export.js` | Canvas video recording + YouTube metadata |
| `js/albumart.js` | Album-art prompt generator |
| `config.yml.example` | Copy to `config.yml` and fill in Author / Label |
| `library/` | (virtual) downloaded songs live in IndexedDB, shown here |

## License

Apache License 2.0 — see `LICENSE`.
