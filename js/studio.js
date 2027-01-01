// Muzilyrical — Studio: waveform, playback, lyrics timing editor
import { updateSong } from './config.js';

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

  /* ---------- init ---------- */
  init({ audioEl, canvas, playhead, timechip }) {
    this.audio = audioEl;
    this.playheadEl = playhead;
    this.timeEl = timechip;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = this.audio.duration;
      this.drawWaveform();
    });
    this.audio.addEventListener('timeupdate', () => this.onTime());
    this.audio.addEventListener('ended', () => { this.isPlaying = false; this.drawPlayhead(); });

    // click waveform to seek
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      this.seek((x / rect.width) * this.duration);
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
  },

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this.width = rect.width;
    this.height = rect.height;
    this.drawWaveform();
    this.drawPlayhead();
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
    this.waveData = this.downsample(buf.getChannelData(0), Math.round(this.width || 400));
    this.drawWaveform();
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
    if (!this.ctx || !this.waveData) return;
    const w = this.width, h = this.height;
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.strokeStyle = '#4f46e5';
    this.ctx.lineWidth = 1.4;
    this.ctx.beginPath();
    const step = w / Math.max(1, this.waveData.length);
    const mid = h / 2;
    for (let i = 0; i < this.waveData.length; i++) {
      const v = this.waveData[i] * (mid - 6);
      const x = i * step + step / 2;
      if (i === 0) this.ctx.moveTo(x, mid - v);
      else this.ctx.lineTo(x, mid - v);
      this.ctx.lineTo(x, mid + v);
    }
    this.ctx.stroke();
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
    if (this.onTimeUpdate) this.onTimeUpdate(this.audio.currentTime);
    this.rafId = requestAnimationFrame(() => this.tick());
  },
  onTime() {
    this.drawPlayhead();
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
