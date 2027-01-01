// Muzilyrical — video export (canvas recording) + YouTube Studio metadata
import { drawVideoFrame, VIDEO_DEFAULTS } from './frame.js';
import { normalizeAudioBlob } from './config.js';

const RES_BY_Q = {
  '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] },
  '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] },
  '480p': { '16:9': [854, 480], '9:16': [480, 854], '1:1': [480, 480] }
};
const BITRATES = {
  '1080p': { v: 8000000, a: 192000 },
  '720p': { v: 4000000, a: 128000 },
  '480p': { v: 1500000, a: 96000 }
};
// Prefer MP4 (H.264) where the browser supports MediaRecorder MP4; else WebM.
const MIME_PREFS = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export const Exporter = {
  canvas: null, ctx: null, stream: null, recorder: null,
  audio: null, chunks: [], duration: 0,
  onProgress: null, onFinished: null, onFrame: null,
  settings: { ...VIDEO_DEFAULTS },
  waveObj: null, bgImg: null, coverImg: null,
  currentTitle: '', currentArtist: '', currentHandle: '', currentLines: [],

  async decodeWave(blob) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC();
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      const data = buf.getChannelData(0);
      const target = 600, out = new Float32Array(target), step = data.length / target;
      for (let i = 0; i < target; i++) {
        let m = 0; const s = Math.floor(i * step), e = Math.floor((i + 1) * step);
        for (let j = s; j < e; j++) m = Math.max(m, Math.abs(data[j]));
        out[i] = m;
      }
      return { data: out, duration: buf.duration };
    } catch (_) { return null; }
  },

  start({ song, lines, aspect, quality = '1080p', coverBlob, length = 'full', fade = 1, settings }) {
    this.settings = { ...VIDEO_DEFAULTS, ...(settings || {}) };
    this.currentLines = lines || this.currentLines || [];
    this.quality = RES_BY_Q[quality] ? quality : '1080p';
    return new Promise((resolve, reject) => {
      const [rw, rh] = (RES_BY_Q[this.quality] || RES_BY_Q['1080p'])[aspect] || RES_BY_Q[this.quality]['16:9'];
      const res = { w: rw, h: rh };
      this.canvas = document.createElement('canvas');
      this.canvas.width = res.w;
      this.canvas.height = res.h;
      this.ctx = this.canvas.getContext('2d');

      const audio = new Audio();
      audio.src = URL.createObjectURL(normalizeAudioBlob(song.mp3Blob, song.mp3Name));
      this.audio = audio;

      let recordSec = (length === 'full' ? song.duration || audio.duration : Number(length));
      if (!recordSec || !isFinite(recordSec)) recordSec = 60;

      const mime = (typeof MediaRecorder !== 'undefined')
        ? MIME_PREFS.find(p => { try { return MediaRecorder.isTypeSupported(p); } catch (_) { return false; } })
        : null;
      if (!mime) return reject(new Error('MediaRecorder not supported in this browser'));
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      this.mime = mime; this.ext = ext;

      audio.addEventListener('loadedmetadata', async () => {
        if (length === 'full') recordSec = audio.duration;
        this.waveObj = await this.decodeWave(song.mp3Blob).catch(() => null);
        if (coverBlob && !this.coverImg) { try { await this.setCover(coverBlob); } catch (_) {} }
        this.stream = this.canvas.captureStream(30);
        // Include the song audio in the recording (Shortwave-style export with sound)
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          this._ac = new AC();
          const dest = this._ac.createMediaStreamDestination();
          const srcNode = this._ac.createMediaElementSource(audio);
          srcNode.connect(dest);
          srcNode.connect(this._ac.destination);
          const at = dest.stream.getAudioTracks()[0];
          if (at) this.stream.addTrack(at);
          this._ac.resume?.();
        } catch (e) { /* fall back to silent video; audio still plays audibly */ }
        const br = BITRATES[this.quality] || BITRATES['1080p'];
        try {
          this.recorder = new MediaRecorder(this.stream, { mimeType: mime, videoBitsPerSecond: br.v, audioBitsPerSecond: br.a });
        } catch (e) {
          try { this.recorder = new MediaRecorder(this.stream, { mimeType: mime }); }
          catch (e2) { this.recorder = new MediaRecorder(this.stream); }
        }
        this.chunks = [];
        this.recorder.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
        this.recorder.onstop = async () => {
          const blob = new Blob(this.chunks, { type: mime.split(';')[0] });
          audio.pause();
          URL.revokeObjectURL(audio.src);
          resolve({ blob, aspect, res, duration: recordSec, ext, quality: this.quality, mime });
        };
        this.recorder.onerror = (e) => reject(e.error || new Error('Recorder error'));

        this.recorder.start(200);
        audio.play().catch(() => {});
        this.tickStart = performance.now();
        this.tick(recordSec, fade);
      });
      audio.load();
    });
  },

  stop() {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    if (this.audio) { this.audio.pause(); this.audio.src = ''; }
    cancelAnimationFrame(this.rafId);
  },

  tick(recordSec, fade) {
    const draw = () => {
      if (!this.recorder || this.recorder.state === 'inactive') return;
      const t = this.audio.currentTime;
      this.drawFrame(t, recordSec, fade);
      try { this.onFrame?.(this.canvas); } catch (_) {}
      if (t < recordSec - 0.05) {
        this.rafId = requestAnimationFrame(draw);
        if (this.onProgress) this.onProgress(t / recordSec);
      } else {
        this.recorder.stop();
        if (this.onFinished) this.onFinished();
      }
    };
    this.rafId = requestAnimationFrame(draw);
  },

  /* ---------- frame drawing (shared Shortwave-style renderer) ---------- */
  drawFrame(t, total, fade) {
    drawVideoFrame(this.ctx, {
      w: this.canvas.width, h: this.canvas.height, t, total, fade,
      title: this.currentTitle || '', artist: this.currentArtist || '', handle: this.currentHandle || '',
      lines: this.currentLines || [], coverImg: this.coverImg, bgImg: this.bgImg,
      settings: this.settings, wave: this.waveObj
    });
  },

  /* ---------- youtube metadata ---------- */
  metadata({ song, lines, label, author, tags = [] }) {
    const title = `${song.title || 'Untitled'} — ${author || 'Artist'}`;
    const lyricBlock = lines.map(l => l.text).join('\n');
    const desc = [
      `${song.title || 'Untitled'} — ${author || 'Artist'}`,
      '',
      `Label: ${label || '—'}`,
      '',
      '--- Lyrics ---',
      lyricBlock || '(no lyrics added)',
      '',
      '#music #lyrics #newmusic #song'
    ].join('\n');
    const allTags = [author, label, 'music', 'lyrics', 'new song', ...tags].filter(Boolean);
    return { title, description: desc, tags: allTags, hashtags: allTags.map(t => '#' + String(t).replace(/\s+/g, '')).join(' ') };
  },

  downloadVideo(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  setCover(blob) {
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => { this.coverImg = img; res(); };
      img.src = URL.createObjectURL(blob);
    });
  },
  clearCover() { this.coverImg = null; },

  setBg(blob) {
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => { this.bgImg = img; res(img); };
      img.onerror = () => res(null);
      img.src = URL.createObjectURL(blob);
    });
  },
  clearBg() { this.bgImg = null; }
};
