// Muzilyrical — Studio: waveform, playback, lyrics timing editor, Shortwave-style preview
import { updateSong, normalizeAudioBlob } from './config.js';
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
  onPlayState: null,   // callback(isPlaying)
  onError: null,       // callback(message)
  onHistoryChange: null, // callback(canUndo, canRedo)
  onAutosave: null,    // callback()
  onGlobalPosChange: null, // callback(globalDx, globalDy)
  undoStack: [], redoStack: [], _suppressNextPush: false, _restoring: false,
  // Shortwave-style preview state
  waveCanvas: null, waveCtx: null, waveW: 0, waveH: 0,
  settings: { ...VIDEO_DEFAULTS },
  videoMeta: { title: '', artist: '', handle: '' },
  coverImg: null, bgImg: null, audioDuration: 0,

  /* ---------- init ---------- */
  init({ audioEl, canvas, waveCanvas, miniCanvas, playhead, timechip }) {
    this.audio = audioEl;
    this.playheadEl = playhead;
    this.timeEl = timechip;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.waveCanvas = waveCanvas || null;
    this.waveCtx = this.waveCanvas ? this.waveCanvas.getContext('2d') : null;
    this.miniCanvas = miniCanvas || null;
    this.miniCtx = this.miniCanvas ? this.miniCanvas.getContext('2d') : null;

    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = this.audio.duration;
      this.maxDuration = Math.max(this.maxDuration || 0, this.duration || 0);
      this.drawWaveform();
      this.drawPreview();
    });
    this.audio.addEventListener('timeupdate', () => this.onTime());
    this.audio.addEventListener('ended', () => { this.isPlaying = false; this.onPlayState?.(false); this._stopKaraokeSource(); this.drawPlayhead(); this.drawPreview(); });
    this.audio.addEventListener('error', () => {
      if (this.audio.error && this.audio.src) {
        this.onError?.(`Audio element error (code ${this.audio.error.code}) while loading "${this.currentSong?.title || 'song'}". The file may be encrypted or unsupported — try Upload MP3 or the repo-library copy.`);
      }
    });

    // click waveform to seek (within the zoomed view window); drag waveform to pan when zoomed
    const seekTarget = this.waveCanvas || this.canvas;
    seekTarget.addEventListener('click', (e) => {
      if (Date.now() - (this._waveDraggedAt || 0) < 350) return; // was a pan drag, not a tap
      const rect = seekTarget.getBoundingClientRect();
      const frac = rect.width ? (e.clientX - rect.left) / rect.width : 0;
      const v = this.waveView();
      this.seek(v.start + frac * v.dur);
    });
    if (this.waveCanvas) {
      let pan = null;
      this.waveCanvas.style.touchAction = 'pan-y';
      this.waveCanvas.addEventListener('pointerdown', (e) => {
        const v = this.waveView();
        pan = { x0: e.clientX, viewStart: v.start, moved: false };
        try { this.waveCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      });
      this.waveCanvas.addEventListener('pointermove', (e) => {
        if (!pan || this.waveZoom <= 1) return;
        const rect = this.waveCanvas.getBoundingClientRect();
        if (!rect.width) return;
        const dxFrac = (e.clientX - pan.x0) / rect.width;
        if (Math.abs(e.clientX - pan.x0) > 4) pan.moved = true;
        const v = this.waveView();
        this.waveViewStart = Math.max(0, Math.min(Math.max(0, v.total - v.dur), pan.viewStart - dxFrac * v.dur));
        this.drawWaveform();
      });
      const endPan = () => {
        if (pan && pan.moved) this._waveDraggedAt = Date.now();
        pan = null;
      };
      this.waveCanvas.addEventListener('pointerup', endPan);
      this.waveCanvas.addEventListener('pointercancel', endPan);
    }

    // Kinemaster-style: drag the selected lyric on the preview to reposition it (dx, dy fractions).
    // touch-action stays pan-y (page scroll works) until a line is selected.
    this.canvas.style.touchAction = 'pan-y';
    let telopDrag = null;
    const telopPos = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return { x: r.width ? (e.clientX - r.left) / r.width : 0, y: r.height ? (e.clientY - r.top) / r.height : 0 };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      const p = telopPos(e);
      // Blue global-position handle takes priority (drag = move ALL lyrics' anchor)
      const baseY = this.settings.lyricPos === 'center' ? 0.52 : this.settings.lyricPos === 'top' ? 0.18 : 0.68;
      const hx = 0.5 + (this.settings.globalDx || 0), hy = baseY + (this.settings.globalDy || 0);
      const aspectK = this.height && this.width ? this.width / this.height : 1;
      if (Math.hypot(p.x - hx, (p.y - hy) * aspectK) < 0.09) {
        this.commitHistory();
        telopDrag = { x: p.x, y: p.y, dx: this.settings.globalDx || 0, dy: this.settings.globalDy || 0, line: null, global: true, moved: false };
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        return;
      }
      if (!this.selectedLineId) return;
      const line = this.lines.find(l => l.id === this.selectedLineId);
      if (!line) return;
      this.commitHistory(); // one undo step for the whole telop drag
      telopDrag = { x: p.x, y: p.y, dx: line.dx || 0, dy: line.dy || 0, line, moved: false };
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!telopDrag) return;
      const p = telopPos(e);
      const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
      if (telopDrag.global) {
        this.settings.globalDx = clamp(telopDrag.dx + (p.x - telopDrag.x), -0.4, 0.4);
        this.settings.globalDy = clamp(telopDrag.dy + (p.y - telopDrag.y), -0.4, 0.4);
        if (Math.abs(p.x - telopDrag.x) + Math.abs(p.y - telopDrag.y) > 0.01) telopDrag.moved = true;
        this.drawPreview();
        return;
      }
      telopDrag.line.dx = clamp(telopDrag.dx + (p.x - telopDrag.x), -0.48, 0.48);
      telopDrag.line.dy = clamp(telopDrag.dy + (p.y - telopDrag.y), -0.55, 0.5);
      if (Math.abs(p.x - telopDrag.x) + Math.abs(p.y - telopDrag.y) > 0.01) telopDrag.moved = true;
      this.drawPreview();
    });
    const endTelopDrag = () => {
      if (!telopDrag) return;
      const wasGlobal = telopDrag.global;
      const l = telopDrag.line;
      const moved = telopDrag.moved;
      telopDrag = null;
      if (moved) this._telopDraggedAt = Date.now();
      if (wasGlobal) {
        this.onGlobalPosChange?.(this.settings.globalDx || 0, this.settings.globalDy || 0);
        return;
      }
      this.updateLine(l.id, { dx: l.dx, dy: l.dy });
    };
    this.canvas.addEventListener('pointerup', endTelopDrag);
    this.canvas.addEventListener('pointercancel', endTelopDrag);
    // Tap preview = play/pause (unless that tap was a telop drag)
    this.canvas.addEventListener('click', () => {
      if (Date.now() - (this._telopDraggedAt || 0) < 350) return;
      if (!this.audio.src) return;
      if (this.audio.paused) this.play(); else this.pause();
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
    try { this.stop(); } catch (_) {}
    this.maxDuration = song.duration || 0;
    this.waveZoom = 1; this.waveViewStart = 0;
    this.selectedLineId = null;
    this.undoStack = []; this.redoStack = []; this._suppressNextPush = false;
    this.onHistoryChange?.(false, false);
    // Normalize MIME (m4a blobs from CloudFront arrive as octet-stream, which
    // some Android browsers refuse to play through <audio>)
    const blob = normalizeAudioBlob(song.mp3Blob, song.mp3Name);
    const url = URL.createObjectURL(blob);
    this.audio.src = url;
    this.audio.preload = 'auto';
    try { this.audio.load(); } catch (_) {}
    this.currentSong = song;

    // decode for waveform + voice analysis (playback via <audio> must survive decode failures)
    this.ac = new (window.AudioContext || window.webkitAudioContext)();
    const ab = await blob.arrayBuffer();
    let buf = null;
    try {
      this.ac.resume?.();
      buf = await this.ac.decodeAudioData(ab.slice(0));
    } catch (e1) {
      try {
        const oc = new OfflineAudioContext(2, 44100 * 10, 44100);
        buf = await oc.decodeAudioData(ab.slice(0));
      } catch (e2) { buf = null; }
    }
    this.decodeFailed = !buf;
    if (buf) {
      this.decodedBuffer = buf;
      this.audioDuration = buf.duration;
      this.maxDuration = Math.max(this.maxDuration || 0, buf.duration || 0);
      this.waveData = this.downsample(buf.getChannelData(0), 4000);
    } else {
      // Fallback: pseudo-waveform so UI/playback still work; voice analysis unavailable
      this.decodedBuffer = null;
      this.audioDuration = this.duration || song.duration || 0;
      this.waveData = new Float32Array(600);
      for (let i = 0; i < 600; i++) this.waveData[i] = 0.3 + 0.25 * Math.abs(Math.sin(i * 0.11)) * Math.abs(Math.sin(i * 0.017 + 1));
    }
    this.karaokeBuffer = null; this.karaoke = false; this.audio.volume = 1;
    // Cover art from Suno as a blob (keeps exported canvas untainted); once per song
    if (song.coverUrl && this._coverSongId !== song.id) {
      this._coverSongId = song.id;
      fetch(song.coverUrl, { mode: 'cors' })
        .then(r => r.ok ? r.blob() : null)
        .then(b => b ? this.setCoverBlob(b) : null)
        .then(() => this.drawPreview())
        .catch(() => {});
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

  /* ---------- waveform zoom/pan window ---------- */
  waveZoom: 1, waveViewStart: 0,
  waveView() {
    const total = this.duration || this.audioDuration || this.currentSong?.duration || this.maxDuration || 0;
    const dur = total > 0 ? total / Math.max(1, this.waveZoom || 1) : 0;
    let start = Math.max(0, Math.min(this.waveViewStart || 0, Math.max(0, total - dur)));
    return { start, dur, total };
  },
  setWaveZoom(z) {
    this.waveZoom = Math.max(1, Number(z) || 1);
    // Keep the playhead visible when zooming
    const ct = this.audio?.currentTime || 0;
    const v = this.waveView();
    if (ct < v.start || ct > v.start + v.dur) {
      this.waveViewStart = Math.max(0, Math.min(ct - v.dur / 2, Math.max(0, v.total - v.dur)));
    }
    this.drawWaveform();
  },
  followWavePlayhead() {
    if (this.waveZoom <= 1) return;
    const ct = this.audio?.currentTime || 0;
    const v = this.waveView();
    if (ct < v.start || ct > v.start + v.dur) {
      this.waveViewStart = Math.max(0, Math.min(ct - v.dur / 2, Math.max(0, v.total - v.dur)));
    }
  },

  drawWaveform() {
    const ctx = this.waveCtx || this.ctx;
    if (!ctx || !this.waveData) return;
    const w = this.waveCtx ? this.waveW : this.width, h = this.waveCtx ? this.waveH : this.height;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const data = this.waveData, n = data.length;
    const v = this.waveView();
    const total = v.total || 1;
    const i0 = Math.max(0, Math.min(n - 1, Math.floor((v.start / total) * n)));
    const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil(((v.start + v.dur) / total) * n)));
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const step = w / Math.max(1, i1 - i0);
    const mid = h / 2;
    for (let i = i0; i < i1; i++) {
      const val = data[i] * (mid - 6);
      const x = (i - i0) * step + step / 2;
      if (i === i0) ctx.moveTo(x, mid - val);
      else ctx.lineTo(x, mid - val);
      ctx.lineTo(x, mid + val);
    }
    ctx.stroke();
    if (this.duration && this.audio && v.dur > 0) {
      const px = ((this.audio.currentTime - v.start) / v.dur) * w;
      if (px >= 0 && px <= w) {
        ctx.strokeStyle = '#9b86ff'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
      }
    }
  },

  /* ---------- Shortwave-style live preview (what you see = what exports) ---------- */
  selectedLineId: null,
  setSelectedLine(id) {
    this.selectedLineId = id;
    this.canvas.style.touchAction = id ? 'none' : 'pan-y';
    this.drawPreview();
  },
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
    const opts = {
      w: this.width, h: this.height,
      t: this.audio ? this.audio.currentTime : 0,
      total: this.duration || song.duration || 0,
      fade: 0,
      title: this.videoMeta.title || song.title || '',
      artist: this.videoMeta.artist || '',
      handle: this.videoMeta.handle || '',
      lines: this.lines,
      selectedId: this.selectedLineId,
      coverImg: this.coverImg, bgImg: this.bgImg,
      settings: this.settings,
      wave: this.waveData ? { data: this.waveData, duration: this.audioDuration || this.duration } : null
    };
    drawVideoFrame(this.ctx, opts);
    // Sticky mini-player mirror (same frame, smaller canvas)
    if (this.miniCtx && this.miniCanvas) {
      const mw = 240, mh = Math.max(80, Math.round(240 * this.height / Math.max(1, this.width)));
      if (this.miniCanvas.height !== mh || this.miniCanvas.width !== mw) { this.miniCanvas.width = mw; this.miniCanvas.height = mh; }
      drawVideoFrame(this.miniCtx, { ...opts, w: mw, h: mh });
    }
  },

  /* ---------- playback ---------- */
  play() {
    if (!this.audio.src) { this.onError?.('No audio loaded — load a song first.'); return; }
    try { this.ac?.resume?.(); } catch (_) {}
    const p = this.audio.paused ? this.audio.play() : Promise.resolve();
    p.then(() => {
      this.isPlaying = true;
      this.onPlayState?.(true);
      if (this.karaoke) this._startKaraokeSource();
      this.tick();
    }).catch((err) => {
      this.isPlaying = false;
      this.onPlayState?.(false);
      const code = this.audio.error?.code;
      const hints = { 1: 'playback aborted', 2: 'network error loading audio', 3: 'decode error — file may be corrupted or encrypted', 4: 'format not supported by this browser (try MP3 upload or the repo-library copy)' };
      this.onError?.(`${err?.name || 'Playback failed'}${code ? ' (media error ' + code + ': ' + (hints[code] || '') + ')' : ''}: ${err?.message || err}`);
    });
  },
  pause() { try { this.audio.pause(); } catch (_) {} this._stopKaraokeSource(); this.isPlaying = false; this.onPlayState?.(false); cancelAnimationFrame(this.rafId); },
  stop() { this.pause(); try { this.audio.currentTime = 0; } catch (_) {} this.drawPlayhead(); this.drawPreview(); },
  seek(sec) {
    try { this.audio.currentTime = Math.max(0, Math.min(sec, this.duration || sec)); } catch (_) { return; }
    this.drawPlayhead();
    this.drawPreview();
    if (this.karaoke && !this.audio.paused) this._startKaraokeSource();
    if (this.onTimeUpdate) this.onTimeUpdate(this.audio.currentTime);
  },

  /* ---------- Karaoke preview: soften/remove center-panned vocals (classic L−R method) ---------- */
  async makeKaraokeBuffer() {
    const buf = this.decodedBuffer;
    if (!buf) return null;
    const oc = new OfflineAudioContext(2, buf.length, buf.sampleRate);
    const src = oc.createBufferSource(); src.buffer = buf;
    const split = oc.createChannelSplitter(2);
    const merge = oc.createChannelMerger(2);
    const mk = (gainVal, chIn, chOut) => {
      const g = oc.createGain(); g.gain.value = gainVal;
      split.connect(g, chIn); g.connect(merge, 0, chOut);
    };
    src.connect(split);
    mk(1, 0, 0); mk(-0.85, 1, 0);   // L − 0.85R
    mk(1, 1, 1); mk(-0.85, 0, 1);   // R − 0.85L
    merge.connect(oc.destination);
    src.start();
    return oc.startRendering();
  },
  _startKaraokeSource() {
    this._stopKaraokeSource();
    if (!this.karaokeBuffer || !this.ac) return;
    this.ac.resume?.();
    const src = this.ac.createBufferSource();
    src.buffer = this.karaokeBuffer;
    src.connect(this.ac.destination);
    try { src.start(0, Math.min(this.audio.currentTime || 0, Math.max(0, this.karaokeBuffer.duration - 0.05))); }
    catch (_) { try { src.start(); } catch (__) {} }
    this.karaokeSource = src;
  },
  _stopKaraokeSource() {
    if (this.karaokeSource) {
      try { this.karaokeSource.stop(); } catch (_) {}
      try { this.karaokeSource.disconnect(); } catch (_) {}
      this.karaokeSource = null;
    }
  },
  async setKaraoke(on) {
    this.karaoke = !!on;
    if (!this.decodedBuffer) { if (on) throw new Error('Load a song into Studio first'); return; }
    if (on) {
      if (!this.karaokeBuffer) this.karaokeBuffer = await this.makeKaraokeBuffer();
      this.audio.volume = 0;
      if (!this.audio.paused) this._startKaraokeSource();
    } else {
      this._stopKaraokeSource();
      this.audio.volume = 1;
    }
  },
  tick() {
    if (!this.isPlaying) return;
    this.followWavePlayhead();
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
  /* Hard clamp: no lyric time may ever exceed the song's real duration.
     Also rounds to 2 decimals (no 60.0199999 artifacts) and resolves overlaps
     by pushing each line right after the previous line's end. */
  clampLines() {
    const dur = this.maxDuration || this.duration || 0;
    if (!dur || !isFinite(dur)) return;
    const r2 = (v) => Math.round(v * 100) / 100;
    this.lines.sort((a, b) => a.start - b.start);
    for (const l of this.lines) {
      l.start = r2(Math.max(0, Math.min(l.start || 0, Math.max(0, dur - 0.1))));
      l.end = r2(Math.max(l.start + 0.1, Math.min(l.end ?? (l.start + 4), dur)));
    }
    for (let i = 1; i < this.lines.length; i++) {
      const prev = this.lines[i - 1], cur = this.lines[i];
      if (cur.start < prev.end) {
        const d = Math.max(0.1, cur.end - cur.start);
        cur.start = prev.end;
        cur.end = r2(Math.min(dur, cur.start + d));
      }
    }
    for (const l of this.lines) {
      if (l.start >= dur) l.start = r2(Math.max(0, dur - 0.2));
      if (l.end > dur) l.end = r2(dur);
      if (l.end <= l.start) l.end = r2(Math.min(dur, l.start + 0.1));
    }
  },
  /* Neat sequential chain from idx onward: previous line ends where this one
     starts, and every following line starts exactly at the previous end
     (durations preserved). Used after manual edits so numbers stay tidy. */
  neatenFrom(idx) {
    this.lines.sort((a, b) => a.start - b.start);
    if (idx > 0 && this.lines[idx - 1] && this.lines[idx]) {
      this.lines[idx - 1].end = this.lines[idx].start;
    }
    for (let i = Math.max(1, idx); i < this.lines.length; i++) {
      const prev = this.lines[i - 1], cur = this.lines[i];
      const d = Math.max(0.1, cur.end - cur.start);
      cur.start = prev.end;
      cur.end = cur.start + d;
    }
    this.clampLines();
  },
  /* ---------- undo / redo history (snapshots of lines + look + text) ---------- */
  _cloneState() {
    return JSON.parse(JSON.stringify({ lines: this.lines, settings: this.settings, videoMeta: this.videoMeta }));
  },
  _pushHistory() {
    if (this._restoring) return;
    this.undoStack.push(this._cloneState());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack.length = 0;
    this.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
  },
  _maybePush() {
    if (this._suppressNextPush) { this._suppressNextPush = false; return; }
    this._pushHistory();
  },
  /* Call BEFORE direct mutations (ripple shifts etc.) so undo returns to the pre-edit state */
  commitHistory() {
    this._pushHistory();
    this._suppressNextPush = true;
  },
  _restore(s) {
    this._restoring = true;
    this.lines = (s.lines || []).map(l => ({ ...l }));
    this.settings = { ...this.settings, ...(s.settings || {}) };
    this.videoMeta = { ...(s.videoMeta || {}) };
    this._restoring = false;
    this.clampLines();
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.saveLines();
    this.drawPreview();
    this.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
  },
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this._cloneState());
    this._restore(this.undoStack.pop());
  },
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this._cloneState());
    this._restore(this.redoStack.pop());
  },

  setLines(lines) {
    this._maybePush();
    this.lines = lines.map((l, i) => ({
      id: l.id || `line_${i}`,
      text: l.text || '',
      kind: l.kind || 'lyric',
      dx: l.dx || 0,
      dy: l.dy || 0,
      words: l.words ? l.words.map(w => ({ ...w })) : undefined,
      start: Math.max(0, l.start || 0),
      end: l.end != null ? l.end : (l.start || 0) + 4
    }));
    this.clampLines();
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.drawPreview();
  },
  addLine(text = '') {
    this._maybePush();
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
    this._maybePush();
    Object.assign(line, patch);
    this.lines.sort((a, b) => a.start - b.start);
    this.clampLines();
    if (this.onLineChange) this.onLineChange([...this.lines]);
    this.saveLines();
    this.drawPreview();
  },
  removeLine(id) {
    this._maybePush();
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
    this.clampLines();
    if (this.currentSong) {
      updateSong(this.currentSong.id, { lines: this.lines })
        .then(() => this.onAutosave?.())
        .catch(() => {});
    } else {
      this.onAutosave?.();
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
