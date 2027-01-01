// Muzilyrical — video export (canvas recording) + YouTube Studio metadata
import { updateSong } from './config.js';

const RES = {
  '16:9': { w: 1280, h: 720 },
  '9:16': { w: 1080, h: 1920 },
  '1:1': { w: 1080, h: 1080 }
};

export const Exporter = {
  canvas: null, ctx: null, stream: null, recorder: null,
  audio: null, chunks: [], duration: 0,
  onProgress: null, onFinished: null,

  start({ song, lines, aspect, coverBlob, length = 'full', fade = 1 }) {
    return new Promise((resolve, reject) => {
      const res = RES[aspect] || RES['16:9'];
      this.canvas = document.createElement('canvas');
      this.canvas.width = res.w;
      this.canvas.height = res.h;
      this.ctx = this.canvas.getContext('2d');

      const audio = new Audio();
      audio.src = URL.createObjectURL(song.mp3Blob);
      this.audio = audio;

      let recordSec = (length === 'full' ? song.duration || audio.duration : Number(length));
      if (!recordSec || !isFinite(recordSec)) recordSec = 60;

      const mime = MediaRecorder.isTypeSupported('video/webm; codecs=vp9')
        ? 'video/webm; codecs=vp9'
        : (MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : null);
      if (!mime) return reject(new Error('MediaRecorder not supported in this browser'));

      audio.addEventListener('loadedmetadata', () => {
        if (length === 'full') recordSec = audio.duration;
        this.stream = this.canvas.captureStream(30);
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

  /* ---------- frame drawing ---------- */
  drawFrame(t, total, fade) {
    const { w, h } = { w: this.canvas.width, h: this.canvas.height };
    const ctx = this.ctx;
    const prog = Math.max(0, Math.min(1, t / total));

    // fade
    let alpha = 1;
    if (fade > 0) {
      if (t < fade) alpha = t / fade;
      if (t > total - fade) alpha = (total - t) / fade;
    }
    ctx.save();
    ctx.globalAlpha = alpha;

    // background gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0b0c10');
    grad.addColorStop(1, '#12141e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // blurred cover as backdrop
    this.drawCoverBackdrop(ctx, w, h);

    // cover artwork centered
    this.drawCover(ctx, w, h);

    // title / artist
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.font = `bold ${Math.round(w / 24)}px ui-sans-serif, system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText(this.currentTitle || 'Song Title', w / 2, h * 0.58);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `normal ${Math.round(w / 40)}px ui-sans-serif, system-ui`;
    ctx.fillText(this.currentArtist || 'Artist', w / 2, h * 0.64);

    // current lyric line
    const line = this.currentLines.find(l => t >= l.start && t <= l.end);
    if (line) {
      ctx.fillStyle = 'rgba(255,255,255,0.98)';
      ctx.font = `bold ${Math.round(w / 16)}px ui-sans-serif, system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // simple outline
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = Math.round(w / 120);
      ctx.strokeText(line.text, w / 2, h * 0.78);
      ctx.fillText(line.text, w / 2, h * 0.78);
    }

    // progress bar
    ctx.fillStyle = 'rgba(124, 92, 255, 0.8)';
    ctx.fillRect(0, h - 6, w * prog, 6);

    ctx.restore();
  },

  drawCoverBackdrop(ctx, w, h) {
    if (!this.coverImg) return;
    ctx.save();
    const size = Math.max(w, h) * 1.6;
    ctx.drawImage(this.coverImg, w / 2 - size / 2, h / 2 - size / 2, size, size);
    ctx.filter = 'blur(40px) brightness(0.35)';
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  },

  drawCover(ctx, w, h) {
    if (!this.coverImg) {
      // fallback: letter badge
      ctx.fillStyle = '#4f46e5';
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.42, Math.min(w, h) * 0.14, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const box = Math.min(w, h) * 0.62;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 20;
    ctx.drawImage(this.coverImg, w / 2 - box / 2, h * 0.42 - box / 2, box, box);
    ctx.restore();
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
  clearCover() { this.coverImg = null; }
};
