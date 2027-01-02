// Muzilyrical — shared video frame renderer (Studio preview == exported video)
// Shortwave-style: visualizer (bars/ring/wave/particles), effects, cover, title/artist/@handle, lyric telop.

export const VIDEO_DEFAULTS = {
  vizStyle: 'ring',
  fx: 'none',
  color: '#7c5cff',
  font: 'sans',
  titleScale: 1,
  lyricScale: 1,
  coverSize: 100,
  bgMode: 'blur',
  lyricStyle: 'karaoke',
  lyricAnim: 'pop',
  globalDx: 0,
  globalDy: 0,
  coverShape: 'rounded',
  lyricPos: 'bottom'
};

const FONTS = {
  sans: (s) => `700 ${s}px Poppins, system-ui, -apple-system, sans-serif`,
  impact: (s) => `${s}px "Bebas Neue", Impact, sans-serif`,
  rounded: (s) => `800 ${s}px "Baloo 2", system-ui, sans-serif`,
  serif: (s) => `700 ${s}px "Playfair Display", Georgia, serif`,
  hand: (s) => `700 ${s}px Caveat, cursive`,
  pop: (s) => `900 ${s}px Montserrat, system-ui, sans-serif`,
  telugu: (s) => `700 ${s}px "Noto Sans Telugu", Poppins, system-ui, sans-serif`,
  anton: (s) => `${s}px Anton, Impact, sans-serif`,
  oswald: (s) => `600 ${s}px Oswald, system-ui, sans-serif`,
  raleway: (s) => `800 ${s}px Raleway, system-ui, sans-serif`,
  lora: (s) => `700 ${s}px Lora, Georgia, serif`,
  script: (s) => `${s}px "Great Vibes", cursive`,
  condensed: (s) => `700 ${s}px "Roboto Condensed", system-ui, sans-serif`
};

function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function levelAt(wave, t, total) {
  if (wave && wave.data && wave.data.length && wave.duration) {
    const i = Math.min(wave.data.length - 1, Math.max(0, Math.floor((t / wave.duration) * wave.data.length)));
    let m = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(wave.data.length - 1, i + 2); k++) m = Math.max(m, wave.data[k]);
    return Math.min(1, m * 1.4 + 0.08);
  }
  const v = 0.45 + 0.3 * Math.sin(t * 3.1) * Math.sin(t * 1.7 + 1.2) + 0.15 * Math.sin(t * 7.3);
  return Math.max(0.08, Math.min(1, v));
}
function coverFit(ctx, img, w, h) {
  const ir = img.naturalWidth / img.naturalHeight, r = w / h;
  let dw, dh;
  if (ir > r) { dh = h; dw = h * ir; } else { dw = w; dh = w / ir; }
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawVisualizer(ctx, style, w, h, t, total, color, wave, coverCx, coverCy, coverR) {
  const lvl = (x01) => levelAt(wave, total * x01, total);
  ctx.save();
  if (style === 'bars') {
    const n = 48, bw = w / n, base = h * 0.86, maxH = h * 0.16;
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const v = lvl(i / n), bh = 4 + v * maxH;
      ctx.globalAlpha = 0.55 + v * 0.45;
      roundRect(ctx, i * bw + bw * 0.2, base - bh, bw * 0.6, bh, bw * 0.3); ctx.fill();
    }
  } else if (style === 'ring') {
    const n = 72, R = coverR + Math.min(w, h) * 0.03;
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, w / 300); ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, v = lvl(i / n);
      const r0 = R, r1 = R + 4 + v * Math.min(w, h) * 0.09;
      ctx.globalAlpha = 0.5 + v * 0.5;
      ctx.beginPath();
      ctx.moveTo(coverCx + Math.cos(a) * r0, coverCy + Math.sin(a) * r0);
      ctx.lineTo(coverCx + Math.cos(a) * r1, coverCy + Math.sin(a) * r1);
      ctx.stroke();
    }
  } else if (style === 'wave') {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, w / 220); ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    const yBase = h * 0.82, amp = h * 0.07;
    for (let x = 0; x <= w; x += 6) {
      const v = lvl(x / w);
      const y = yBase - Math.sin(x / w * Math.PI * 6 + t * 3) * amp * v - v * amp * 0.6;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (style === 'particles') {
    for (let i = 0; i < 90; i++) {
      const sp = 0.02 + hash(i * 3 + 1) * 0.05;
      const y01 = 1 - ((hash(i * 7 + 2) + t * sp) % 1);
      const x = hash(i * 5 + 3) * w + Math.sin(t * 2 + i) * w * 0.01;
      const r = (1 + hash(i * 11) * 3) * (w / 600) * (0.5 + lvl(i / 90));
      ctx.globalAlpha = 0.35 + hash(i) * 0.6;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y01 * h, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function drawFx(ctx, fx, w, h, t, color) {
  ctx.save();
  const particle = (shape) => {
    const n = 42;
    for (let i = 0; i < n; i++) {
      const fall = shape === 'snow' || shape === 'sakura';
      const sp = 0.03 + hash(i * 3 + 1) * 0.06;
      const prog = (hash(i * 7 + 2) + t * sp) % 1;
      const x = (hash(i * 5 + 3) + Math.sin(t * (1 + hash(i)) + i) * 0.02) * w;
      const y = fall ? prog * h : (1 - prog) * h;
      const s = (shape === 'hearts' ? w / 26 : w / 90) * (0.6 + hash(i * 13) * 0.8);
      ctx.globalAlpha = 0.5 + hash(i * 17) * 0.5;
      if (shape === 'hearts') { ctx.fillStyle = '#ff6b9d'; ctx.font = `${s}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('♥', x, y); }
      else if (shape === 'sakura') { ctx.fillStyle = '#ffb7c5'; ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.55, t + i, 0, Math.PI * 2); ctx.fill(); }
      else if (shape === 'snow') { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, s * 0.35, 0, Math.PI * 2); ctx.fill(); }
      else if (shape === 'confetti') { ctx.fillStyle = ['#ff5c5c', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff'][i % 5]; ctx.save(); ctx.translate(x, y); ctx.rotate(t * 3 + i); ctx.fillRect(-s / 2, -s / 4, s, s / 2); ctx.restore(); }
      else if (shape === 'bubbles') { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, s * 0.6, 0, Math.PI * 2); ctx.stroke(); }
      else { ctx.fillStyle = '#ffe27a'; ctx.font = `${s * 1.6}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('✦', x, y); }
    }
  };
  if (fx === 'snow' || fx === 'sakura' || fx === 'hearts' || fx === 'confetti' || fx === 'bubbles' || fx === 'sparkle') particle(fx);
  else if (fx === 'bokeh') {
    for (let i = 0; i < 14; i++) {
      const x = ((hash(i * 3) + t * 0.01 * (1 + hash(i))) % 1) * w;
      const y = hash(i * 7 + 1) * h + Math.sin(t + i) * h * 0.02;
      const r = w * (0.03 + hash(i * 5) * 0.06);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,240,200,0.35)'); g.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (fx === 'star') {
    const p = (t % 4) / 4, x = w * (0.15 + p * 0.65), y = h * (0.12 + p * 0.4);
    const grad = ctx.createLinearGradient(x - w * 0.18, y - h * 0.1, x, y);
    grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, 'rgba(255,255,255,0.95)');
    ctx.strokeStyle = grad; ctx.lineWidth = Math.max(2, w / 300); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - w * 0.18, y - h * 0.1); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, Math.max(2, w / 250), 0, Math.PI * 2); ctx.fill();
  } else if (fx === 'vhs') {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `700 ${Math.round(w / 34)}px monospace`; ctx.textAlign = 'left';
    ctx.fillText('▶ REC', w * 0.04, h * 0.07);
  } else if (fx === 'film') {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 260; i++) { ctx.globalAlpha = Math.random() * 0.16; ctx.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6); }
  } else if (fx === 'glitch') {
    const bands = 4;
    for (let i = 0; i < bands; i++) {
      const y = hash(i * 31 + Math.floor(t * 8)) * h, bh = h * 0.02 + hash(i * 7) * h * 0.03;
      const off = (hash(i * 13 + Math.floor(t * 8)) - 0.5) * w * 0.06;
      try { ctx.drawImage(ctx.canvas, 0, y, w, bh, off, y, w, bh); } catch (_) {}
    }
  }
  ctx.restore();
}

/**
 * Draw one Shortwave-style frame.
 * opts: {w,h,t,total,fade,title,artist,handle,lines,coverImg,bgImg,settings,wave}
 */
export function drawVideoFrame(ctx, o) {
  const { w, h, t, total } = o;
  const s = { ...VIDEO_DEFAULTS, ...(o.settings || {}) };
  const color = s.color || '#7c5cff';
  const font = FONTS[s.font] || FONTS.sans;
  const prog = total > 0 ? Math.max(0, Math.min(1, t / total)) : 0;

  let alpha = 1;
  const fade = o.fade ?? 0;
  if (fade > 0 && total > 0) {
    if (t < fade) alpha = t / fade;
    if (t > total - fade) alpha = Math.max(0, (total - t) / fade);
  }
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  // Zoom punch applies to the whole scene
  if (s.fx === 'zoom') {
    const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 0.9)), 3);
    const sc = 1 + beat * 0.035;
    ctx.translate(w / 2, h / 2); ctx.scale(sc, sc); ctx.translate(-w / 2, -h / 2);
  }

  // Background
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#0b0c10'); grad.addColorStop(1, '#171233');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);

  const cover = o.coverImg;
  if (o.bgImg) {
    coverFit(ctx, o.bgImg, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, w, h);
  } else if (cover && s.bgMode === 'full') {
    coverFit(ctx, cover, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, w, h);
  } else if (cover) {
    // Blurred margins backdrop
    ctx.save();
    ctx.filter = `blur(${Math.round(w / 22)}px) brightness(0.45) saturate(1.2)`;
    const size = Math.max(w, h) * 1.5;
    ctx.drawImage(cover, w / 2 - size / 2, h / 2 - size / 2, size, size);
    ctx.restore();
  }

  // Cover (center) — coverSize 0 hides it entirely; shape: rounded | square | circle
  const box = Math.min(w, h) * 0.56 * (s.coverSize / 100);
  const cx = w / 2, cy = h * 0.38;
  const coverRadius = s.coverShape === 'square' ? 0 : s.coverShape === 'circle' ? box / 2 : w / 60;
  if (box > 4 && cover) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = w / 40;
    roundRect(ctx, cx - box / 2, cy - box / 2, box, box, coverRadius);
    ctx.clip();
    // fill square crop
    const ir = cover.naturalWidth / cover.naturalHeight;
    let dw, dh;
    if (ir > 1) { dh = box; dw = box * ir; } else { dw = box; dh = box / ir; }
    ctx.drawImage(cover, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();
  } else if (box > 4) {
    // Premium generated artwork when no cover image: gradient panel + rings + initials
    ctx.save();
    const g2 = ctx.createLinearGradient(cx - box / 2, cy - box / 2, cx + box / 2, cy + box / 2);
    g2.addColorStop(0, color); g2.addColorStop(1, '#171233');
    roundRect(ctx, cx - box / 2, cy - box / 2, box, box, coverRadius);
    ctx.fillStyle = g2; ctx.fill();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    for (let r = box * 0.18; r < box * 0.75; r += box * 0.15) {
      ctx.lineWidth = Math.max(1.5, w / 400);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    // mini equalizer bars along the bottom of the panel
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    const nb = 18, bw2 = box / nb;
    for (let i = 0; i < nb; i++) {
      const v = levelAt(o.wave, t, total || 1) * (0.4 + hash(i * 7) * 0.6);
      const bh = 4 + v * box * 0.16;
      roundRect(ctx, cx - box / 2 + i * bw2 + bw2 * 0.25, cy + box / 2 - bh - box * 0.06, bw2 * 0.5, bh, bw2 * 0.25); ctx.fill();
    }
    const initials = (o.title ? o.title.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase() : '');
    if (initials) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = font(Math.round(box * 0.34));
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(initials, cx, cy - box * 0.04);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  }

  // Visualizer (behind text, above bg)
  drawVisualizer(ctx, s.vizStyle, w, h, t, total || 1, color, o.wave, cx, cy, box / 2);

  // Title / artist / handle
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const titleSize = Math.round(w / 22) * s.titleScale;
  if (o.title) {
    ctx.font = font(titleSize);
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = w / 90;
    ctx.fillText(o.title, w / 2, h * 0.545, w * 0.9);
    ctx.shadowBlur = 0;
  }
  if (o.artist) {
    ctx.font = font(Math.round(titleSize * 0.62));
    ctx.fillStyle = color;
    ctx.fillText(o.artist, w / 2, h * 0.545 + titleSize * 0.95, w * 0.9);
  }
  if (o.handle) {
    ctx.font = `500 ${Math.round(w / 46)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(o.handle.startsWith('@') ? o.handle : '@' + o.handle, w / 2, h * 0.545 + titleSize * 1.55, w * 0.9);
  }

  // Lyric telop — karaoke word-fill or plain line; per-line drag offsets (dx,dy fractions).
  // No line active (intro/outro/instrumental gaps) => nothing shown.
  const line = (o.lines || []).find(l => t >= l.start && t <= l.end);
  if (line && line.text) {
    const fs0 = Math.round(w / 17) * s.lyricScale;
    ctx.font = font(fs0);
    const ox = ((line.dx || 0) + (s.globalDx || 0)) * w, oy = ((line.dy || 0) + (s.globalDy || 0)) * h;
    let ty = (s.lyricPos === 'center' ? h * 0.52 : s.lyricPos === 'top' ? h * 0.18 : h * 0.68) + oy;
    // HyperFrames-style seekable entrance animation for the lyric line
    const age = Math.max(0, t - line.start);
    const ap = Math.min(1, age / 0.35);
    const easeOutBack = (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);
    let animAlpha = 1, animScale = 1;
    if (s.lyricAnim === 'fade') animAlpha = ap;
    else if (s.lyricAnim === 'slide') { animAlpha = ap; ty += (1 - ap) * fs0 * 0.7; }
    else if (s.lyricAnim === 'pop') { animAlpha = Math.min(1, ap * 1.5); animScale = 0.78 + 0.22 * easeOutBack(ap); }
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * animAlpha;
    const fs = fs0 * animScale;
    let selRect = null;
    if (line.kind === 'music') {
      // Instrumental cue: musical notes only, soft lavender, no words
      ctx.fillStyle = 'rgba(233,213,255,0.85)';
      ctx.font = font(Math.round(fs * 0.85));
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const mw = ctx.measureText(line.text).width;
      ctx.fillText(line.text, w / 2 + ox, ty);
      selRect = { x: w / 2 + ox - mw / 2 - 10, y: ty - fs * 0.75, w: mw + 20, h: fs * 1.5 };
      ctx.textBaseline = 'alphabetic';
    } else if (s.lyricStyle === 'karaoke') {
      const words = line.text.split(/\s+/).filter(Boolean);
      const widths = words.map(wd => ctx.measureText(wd).width);
      const spaceW = ctx.measureText(' ').width;
      const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, words.length - 1);
      const scaleDown = totalW > w * 0.82 ? (w * 0.82) / totalW : 1;
      const effFs = fs * scaleDown;
      const totalEff = totalW * scaleDown;
      const th = effFs * 1.9;
      const pillX = (w - totalEff) / 2 - effFs * 0.7 + ox;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(ctx, pillX, ty - th / 2, totalEff + effFs * 1.4, th, th / 2); ctx.fill();
      selRect = { x: pillX, y: ty - th / 2, w: totalEff + effFs * 1.4, h: th };
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const lineDur = Math.max(0.1, line.end - line.start);
      const totalChars = line.text.length || 1;
      let x = (w - totalEff) / 2 + ox, charsBefore = 0;
      words.forEach((wd, wi) => {
        const stamped = line.words && line.words[wi] && line.words[wi].t != null;
        const wStart = stamped ? line.words[wi].t : line.start + (charsBefore / totalChars) * lineDur;
        const sung = t >= wStart;
        ctx.font = font(effFs);
        ctx.fillStyle = sung ? color : 'rgba(255,255,255,0.45)';
        if (sung) { ctx.shadowColor = color; ctx.shadowBlur = w / 120; }
        ctx.fillText(wd, x, ty + effFs * 0.03);
        ctx.shadowBlur = 0;
        x += widths[wi] * scaleDown + spaceW * scaleDown;
        charsBefore += wd.length + 1;
      });
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    } else {
      const tw = Math.min(ctx.measureText(line.text).width, w * 0.88);
      const th = fs * 1.7, tx = (w - tw) / 2 - fs * 0.5 + ox;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(ctx, tx, ty - th / 2, tw + fs, th, th / 2); ctx.fill();
      selRect = { x: tx, y: ty - th / 2, w: tw + fs, h: th };
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
      ctx.fillText(line.text, w / 2 + ox, ty + fs * 0.04, w * 0.88);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.globalAlpha = prevAlpha;
    // Blue global-position handle (preview only, when a line is selected)
    if (o.selectedId) {
      const baseFrac = s.lyricPos === 'center' ? 0.52 : s.lyricPos === 'top' ? 0.18 : 0.68;
      const hx = w / 2 + (s.globalDx || 0) * w, hy = h * baseFrac + (s.globalDy || 0) * h;
      const hr = Math.max(7, w * 0.013);
      ctx.save();
      ctx.fillStyle = '#38bdf8'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, w / 500);
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx - hr * 1.8, hy); ctx.lineTo(hx - hr * 0.5, hy);
      ctx.moveTo(hx + hr * 0.5, hy); ctx.lineTo(hx + hr * 1.8, hy);
      ctx.moveTo(hx, hy - hr * 1.8); ctx.lineTo(hx, hy - hr * 0.5);
      ctx.moveTo(hx, hy + hr * 0.5); ctx.lineTo(hx, hy + hr * 1.8);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = prevAlpha;
    }
    if (o.selectedId && line.id === o.selectedId && selRect) {
      ctx.save();
      ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = Math.max(2, w / 500);
      ctx.strokeRect(selRect.x, selRect.y, selRect.w, selRect.h);
      ctx.fillStyle = '#fff';
      const cr = Math.max(5, w / 160);
      [[selRect.x, selRect.y], [selRect.x + selRect.w, selRect.y], [selRect.x, selRect.y + selRect.h], [selRect.x + selRect.w, selRect.y + selRect.h]].forEach(([cx2, cy2]) => {
        ctx.beginPath(); ctx.arc(cx2, cy2, cr, 0, Math.PI * 2); ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  // Effects (particles etc. on top)
  drawFx(ctx, s.fx, w, h, t, color);

  // Progress bar
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, h - Math.max(4, h * 0.006), w, Math.max(4, h * 0.006));
  ctx.fillStyle = color; ctx.fillRect(0, h - Math.max(4, h * 0.006), w * prog, Math.max(4, h * 0.006));

  ctx.restore();
}
