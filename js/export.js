// Muzilyrical — video export (canvas recording) + YouTube Studio metadata
import { drawVideoFrame, VIDEO_DEFAULTS } from './frame.js';
import { normalizeAudioBlob } from './config.js';

const RES = {
  '16:9': { w: 1280, h: 720 },
  '9:16': { w: 1080, h: 1920 },
  '1:1': { w: 1080, h: 1080 }
};

export const Exporter = {
  canvas: null, ctx: null, stream: null, recorder: null,
  audio: null, chunks: [], duration: 0,
  onProgress: null, onFinished: null,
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

  start({ song, lines, aspect, coverBlob, length = 'full', fade = 1, settings }) {
    this.settings = { ...VIDEO_DEFAULTS, ...(settings || {}) };
    this.currentLines = lines || this.currentLines || [];
    return new Promise((resolve, reject) => {
      const res = RES[aspect] || RES['16:9'];
      this.canvas = document.createElement('canvas');
      this.canvas.width = res.w;
      this.canvas.height = res.h;
      this.ctx = this.canvas.getContext('2d');

      const audio = new Audio();
      audio.src = URL.createObjectURL(normalizeAudioBlob(song.mp3Blob, song.mp3Name));
      this.audio = audio;

      let recordSec = (length === 'full' ? song.duration || audio.duration : Number(length));
      if (!recordSec || !isFinite(recordSec)) recordSec = 60;

      const mime = MediaRecorder.isTypeSupported('video/webm; codecs=vp9')
        ? 'video/webm; codecs=vp9'
        : (MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : null);
      if (!mime) return reject(new Error('MediaRecorder not supported in this browser'));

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
        try {
          this.recorder = new MediaRecorder(this.stream, { mimeType: mime });
        } catch (e) {
          this.recorder = new MediaRecorder(this.stream);
        }
        this.chunks = [];
        this.recorder.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
        this.recorder.onstop = async () => {
          const blob = new Blob(this.chunks, { type: mime });
          audio.pause();
          URL.revokeObjectURL(audio.src);
          resolve({ blob, aspect, res, duration: recordSec });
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
