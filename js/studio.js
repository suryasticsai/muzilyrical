// Muzilyrical — Studio: waveform, playback, lyrics timing editor, Shortwave-style preview
import { updateSong } from './config.js';
import { drawVideoFrame, VIDEO_DEFAULTS } from './frame.js';

export const Studio = {
  audio: null,
  ac: null,            // AudioContext
  analyser: null,
  source: null,
  canvas: null,
  ctx: null,
  playheadEl: null,
  timeEl: null,
  duration: 0,
  aspect: '16:9',
  lines: [],           // {id, text, start, end}
  activeIdx: -1,
  rafId: null,
  isPlaying: false,
  onTimeUpdate: null,  // callback(currentTime)
  onLineChange: null,  // callback(lines)
  // Shortwave-style preview state
  waveCanvas: null, waveCtx: null, waveW: 0, waveH: 0,
  settings: { ...VIDEO_DEFAULTS },
  videoMeta: { title: '', artist: '', handle: '' },
  coverImg: null, bgImg: null, audioDuration: 0,

  /* ---------- init ---------- */
  init({ audioEl, canvas, waveCanvas, playhead, timechip }) {
    this.audio = audioEl;
    this.playheadEl = playhead;
    this.timeEl = timechip;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.waveCanvas = waveCanvas || null;
    this.waveCtx = this.waveCanvas ? this.waveCanvas.getContext('2d') : null;

    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = this.audio.duration;
      this.drawWaveform();
    });
    this.audio.addEventListener('timeupdate', () => this.onTime());
    this.audio.addEventListener('ended', () => { this.isPlaying = false; this.drawPlayhead(); });

    // click waveform to seek
    const seekTarget = this.waveCanvas || this.canvas;
    seekTarget.addEventListener('click', (e) => {
      const rect = seekTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      this.seek((x / rect.width) * this.duration);
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
  },

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = Math.max(1, rect.width * dpr);
    this.canvas.height = Math.max(1, rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = rect.width;
    this.height = rect.height;
    if (this.waveCanvas) {
      const wr = this.waveCanvas.parentElement.getBoundingClientRect();
      this.waveCanvas.width = Math.max(1, wr.width * dpr);
      this.waveCanvas.height = Math.max(1, wr.height * dpr);
      this.waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.waveW = wr.width; this.waveH = wr.height;
    }
    this.drawWaveform();
    this.drawPlayhead();
    this.drawPreview();
  },

  /* ---------- load song ---------- */
  async loadSong(song) {
    if (!song.mp3Blob) throw new Error('No MP3 for this song');
    this.stop();
    const url = URL.createObjectURL(song.mp3Blob);
    this.audio.src = url;
    this.audio.load();
    this.currentSong = song;

    // decode for waveform
    this.ac = new (window.AudioContext || window.webkitAudioContext)();
    const ab = await song.mp3Blob.arrayBuffer();
    const buf = await this.ac.decodeAudioData(ab);
    this.audioDuration = buf.duration;
    this.waveData = this.downsample(buf.getChannelData(0), 600);
    // Cover art from Suno (once per song; user upload overrides via setCoverBlob)
    if (song.coverUrl && this._coverSongId !== song.id) {
      this._coverSongId = song.id;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { this.coverImg = img; this.drawPreview(); };
      img.src = song.coverUrl;
    }
    this.drawWaveform();
    this.drawPreview();
  },

  downsample(data, targetLen) {
    const out = new Float32Array(targetLen);
    const step = data.length / targetLen;
    for (let i = 0; i < targetLen; i++) {
      const start = Math.floor(i * step);
      const end = Math.floor((i + 1) * step);
      let max = 0;
      for (let j = start; j < end; j++) max = Math.max(max, Math.abs(data[j]));
      out[i] = max;
    }
    return out;
  },

  drawWaveform() {
    const ctx = this.waveCtx || this.ctx;
    if (!ctx || !this.waveData) return;
    const w = this.waveCtx ? this.waveW : this.width, h = this.waveCtx ? this.waveH : this.height;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const step = w / Math.max(1, this.waveData.length);
    const mid = h / 2;
    for (let i = 0; i < this.waveData.length; i++) {
      const v = this.waveData[i] * (mid - 6);
      const x = i * step + step / 2;
      if (i === 0) ctx.moveTo(x, mid - v);
      else ctx.lineTo(x, mid - v);
      ctx.lineTo(x, mid + v);
    }
    ctx.stroke();
    if (this.duration && this.audio) {
      const px = (this.audio.currentTime / this.duration) * w;
      ctx.strokeStyle = '#9b86ff'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
    }
  },

  /* ---------- Shortwave-style live preview (what you see = what exports) ---------- */
  setSettings(patch) {
    Object.assign(this.settings, patch || {});
    this.drawPreview();
  },
  setCoverBlob(blob) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { this.coverImg = img; this.drawPreview(); resolve(img); };
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(blob);
    });
  },
  setBgBlob(blob) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { this.bgImg = img; this.drawPreview(); resolve(img); };
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(blob);
    });
  },
  drawPreview() {
    if (!this.ctx || !this.width || !this.height) return;
    const song = this.currentSong || {};
    drawVideoFrame(this.ctx, {
      w: this.width, h: this.height,
      t: this.audio ? this.audio.currentTime : 0,
      total: this.duration || song.duration || 0,
      fade: 0,
      title: this.videoMeta.title || song.title || '',
      artist: this.videoMeta.artist || '',
      handle: this.videoMeta.handle || '',
      lines: this.lines,
      coverImg: this.coverImg, bgImg: this.bgImg,
      settings: this.settings,
      wave: this.waveData ? { data: this.waveData, duration: this.audioDuration || this.duration } : null
    });
  },

  /* ---------- playback ---------- */
  play() {
    if (!this.audio.src) return;
    const p = this.audio.paused ? this.audio.play() : Promise.resolve();
    p.then(() => { this.isPlaying = true; this.tick(); }).catch(() => {});
  },
  pause() { this.audio.pause(); this.isPlaying = false; cancelAnimationFrame(this.rafId); },
  stop() { this.pause(); this.audio.currentTime = 0; this.drawPlayhead(); },
  seek(sec) {
    this.audio.currentTime = Math.max(0, Math.min(sec, this.duration));
    this.drawPlayhead();
    if (this.onTimeUpdate) this.onTimeUpdate(this.audio.currentTime);
  },
  tick() {
    if (!this.isPlaying) return;
    this.drawPlayhead();
    this.drawPreview();
    this.drawWaveform();
    if (this.onTimeUpdate) this.onTimeUpdate(this.audio.currentTime);
    this.rafId = requestAnimationFrame(() => this.tick());
  },
  onTime() {
    this.drawPlayhead();
    this.drawPreview();
    this.setActiveLine(this.audio.currentTime);
    if (this.onTimeUpdate) this.onTimeUpdate(this.audio.currentTime);
  },
  drawPlayhead() {
    if (!this.playheadEl || !this.canvas) return;
    const progress = this.duration ? this.audio.currentTime / this.duration : 0;
    const x = progress * this.width;
    this.playheadEl.style.display = this.audio.src ? '' : 'none';
    this.playheadEl.style.left = `${x}px`;
    if (this.timeEl) {
      this.timeEl.textContent = `${this.mmss(this.audio.currentTime)} / ${this.mmss(this.duration)}`;
    }
  },
  mmss(sec) {
    if (!isFinite(sec)) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  },

  /* ---------- lyrics timing ---------- */
  setLines(lines) {
    this.lines = lines.map((l, i) => ({
      id: l.id || `line_${i}`,
      text: l.text || '',
      start: Math.max(0, l.start || 0),
      end: l.end != null ? l.end : (l.start || 0) + 4
    }));
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.drawPreview();
  },
  addLine(text = '') {
    const t = this.audio ? this.audio.currentTime : 0;
    const line = { id: 'line_' + Date.now(), text, start: t, end: t + 4 };
    this.lines.push(line);
    this.lines.sort((a, b) => a.start - b.start);
    if (this.onLineChange) this.onLineChange([...this.lines]);
    return line;
  },
  updateLine(id, patch) {
    const line = this.lines.find(l => l.id === id);
    if (!line) return;
    Object.assign(line, patch);
    this.lines.sort((a, b) => a.start - b.start);
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.saveLines();
  },
  removeLine(id) {
    this.lines = this.lines.filter(l => l.id !== id);
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.saveLines();
  },
  setActiveLine(ct) {
    let idx = this.lines.findIndex(l => ct >= l.start && ct <= l.end);
    if (idx === -1) idx = this.lines.findLastIndex(l => l.start <= ct);
    if (idx !== this.activeIdx) {
      this.activeIdx = idx;
      if (this.onLineChange) this.onLineChange([...this.lines], idx);
    }
  },
  saveLines() {
    if (this.currentSong) {
      updateSong(this.currentSong.id, { lines: this.lines }).catch(() => {});
    }
  },

  /* ---------- aspect ratio ---------- */
  setAspect(ratio) {
    this.aspect = ratio;
    const [a, b] = ratio.split(':').map(Number);
    this.canvas.parentElement.style.aspectRatio = `${a / b}`;
    this.resize();
  }
};
