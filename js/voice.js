// Muzilyrical — voice activity detection + smart lyric alignment (pure Web Audio DSP, no libraries)
//
// Idea (no ML stems, runs 100% in-browser on the decoded buffer):
//  - Voice sits mostly in the 300–3400 Hz band. We isolate a voice-ish band
//    with two moving-average filters (cheap one-pole bandpass via prefix sums).
//  - Frame RMS of that band vs the full mix gives a "singing likelihood" envelope.
//  - Adaptive threshold (median/percentile) finds sustained vocal phrases,
//    skipping music-only intros/outros. Lyrics are then mapped onto phrases,
//    weighted by line length. During instrumental gaps no line is active,
//    so the video shows nothing but the visualizer — exactly like karaoke.

function prefixSums(x) {
  const p = new Float32Array(x.length + 1);
  for (let i = 0; i < x.length; i++) p[i + 1] = p[i] + x[i];
  return p;
}
function movingAvg(p, n, win) {
  const out = new Float32Array(n);
  const half = Math.floor(win / 2);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
    out[i] = (p[b] - p[a]) / (b - a);
  }
  return out;
}

export function analyzeVoice(buffer) {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const n = ch0.length;
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;

  // Voice band ≈ short-window average (keeps <~5kHz) − long-window average (removes <~300Hz)
  const p = prefixSums(mono);
  const lp = movingAvg(p, n, Math.max(3, Math.round(sr / 4400)));
  const hpBase = movingAvg(p, n, Math.max(9, Math.round(sr / 300)));
  const band = new Float32Array(n);
  for (let i = 0; i < n; i++) band[i] = lp[i] - hpBase[i];

  // Framed RMS envelopes (50 ms hop)
  const hop = Math.max(1, Math.round(sr * 0.05));
  const frames = Math.floor(n / hop);
  const envBand = new Float32Array(frames);
  const envFull = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sb = 0, sf = 0;
    const s = f * hop, e = Math.min(n, s + hop);
    for (let i = s; i < e; i++) { sb += band[i] * band[i]; sf += mono[i] * mono[i]; }
    envBand[f] = Math.sqrt(sb / Math.max(1, e - s));
    envFull[f] = Math.sqrt(sf / Math.max(1, e - s));
  }
  // Smooth band envelope (3-frame moving average)
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = envBand[Math.max(0, f - 1)], b = envBand[f], c = envBand[Math.min(frames - 1, f + 1)];
    env[f] = (a + b + c) / 3;
  }
  // Voice likelihood: band share of total energy (voice-dominated frames score high)
  const like = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const full = envFull[f] || 1e-9;
    like[f] = Math.min(1, (env[f] / full) * 1.6) * Math.min(1, env[f] * 14);
  }

  // Syllable modulation: singing has rapid amplitude variation (syllables,
  // vibrato); sustained flute/keys intros are steady even in the voice band.
  // Weight the envelope by local derivative activity so steady tones score low.
  const deriv = new Float32Array(frames);
  for (let f = 1; f < frames; f++) deriv[f] = Math.min(2, Math.abs(env[f] - env[f - 1]) / (env[f] + 1e-6));
  const score = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let a = 0, cnt = 0;
    for (let k = Math.max(0, f - 2); k <= Math.min(frames - 1, f + 2); k++) { a += deriv[k]; cnt++; }
    const act = cnt ? a / cnt : 0;
    score[f] = env[f] * (0.3 + 0.7 * Math.min(1, act * 2.2));
  }

  // Adaptive threshold from percentiles of the modulation-weighted score
  const sorted = Float32Array.from(score).sort();
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] || 0;
  const p50 = pct(0.5), p90 = pct(0.9), max = pct(1);
  let thr = p50 + (p90 - p50) * 0.45;
  thr = Math.max(thr, max * 0.22);

  // Phrases: runs above threshold, merge gaps ≤0.35s, drop <0.3s blips
  const frameSec = hop / sr;
  const segs = [];
  let start = -1;
  for (let f = 0; f < frames; f++) {
    if (score[f] >= thr && start === -1) start = f;
    if ((score[f] < thr || f === frames - 1) && start !== -1) {
      segs.push({ start: start * frameSec, end: (f + 1) * frameSec, peak: 0 });
      start = -1;
    }
  }
  for (const s of segs) {
    const a = Math.floor(s.start / frameSec), b = Math.min(frames - 1, Math.floor(s.end / frameSec));
    for (let f = a; f <= b; f++) s.peak = Math.max(s.peak, env[f]);
  }
  const merged = [];
  for (const s of segs.filter(x => x.end - x.start >= 0.3)) {
    const last = merged[merged.length - 1];
    if (last && s.start - last.end <= 0.35) last.end = s.end;
    else merged.push({ ...s });
  }
  const firstVoice = merged.length ? merged[0].start : 0;
  return { duration: buffer.duration, frameSec, env, score, like, threshold: thr, segments: merged, firstVoice };
}

/* Even spacing weighted by line length, starting at `startSec` (skips the intro). */
export function evenTimedLines(texts, duration, startSec = 0) {
  const span = Math.max(1, (duration || 0) - startSec);
  const weights = texts.map(t => Math.max(6, String(t).length));
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return texts.map((t, i) => {
    const s = startSec + (acc / totalW) * span;
    acc += weights[i];
    const e = startSec + (acc / totalW) * span;
    return { text: t, start: s, end: e };
  });
}

/**
 * Smart assignment: map lyric lines onto detected vocal phrases.
 * Falls back to length-weighted even timing from the first vocal onset.
 */
export function assignLinesSmart(texts, analysis, duration, startOverrideSec) {
  const dur = duration || analysis.duration || 0;
  const segs = analysis.segments || [];
  const override = (startOverrideSec != null && isFinite(startOverrideSec) && startOverrideSec >= 0) ? startOverrideSec : null;
  const start0 = override != null ? override : (analysis.firstVoice || 0);

  if (override == null && segs.length >= 3) {
    // Distribute lines over phrases proportional to character share.
    const weights = texts.map(t => Math.max(6, String(t).length));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    const out = [];
    let wAcc = 0;
    for (let i = 0; i < texts.length; i++) {
      const f0 = wAcc / totalW; wAcc += weights[i];
      const f1 = wAcc / totalW;
      const si = Math.min(segs.length - 1, Math.floor(f0 * segs.length));
      const ei = Math.min(segs.length - 1, Math.max(si, Math.floor(f1 * segs.length) - (f1 >= 1 ? 0 : 0)));
      const lastSeg = segs[Math.min(segs.length - 1, ei)];
      const nextStart = out.length ? null : null;
      out.push({ text: texts[i], start: segs[si].start, end: lastSeg.end });
    }
    // Ensure monotonic, non-overlapping ends (gap = instrumental shows nothing)
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].end > out[i + 1].start) out[i].end = Math.max(out[i].start + 0.4, out[i + 1].start - 0.05);
    }
    return { lines: out, firstVoice: analysis.firstVoice, segCount: segs.length, mode: 'smart' };
  }
  const lines = evenTimedLines(texts, dur, start0);
  return { lines, firstVoice: start0, segCount: segs.length, mode: 'even' };
}

/* Split raw pasted lyrics into sung lines vs music cues.
   Anything in [brackets] or (parentheses) is a stage/music direction
   (intro, interlude, fade-out…) — those become ♪ music lines, never sung words. */
export function parseLyricsSmart(raw) {
  const items = [];
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const l = rawLine.trim();
    if (!l) continue;
    if (/^\[.*\]$/.test(l) || /^\(.*\)$/.test(l)) {
      items.push({ text: '♪ ♪ ♪', kind: 'music', raw: l });
    } else {
      items.push({ text: l, kind: 'lyric' });
    }
  }
  return items;
}

/* Assign sung lines to vocal phrases; music cues fill the instrumental gaps
   between/around them (intro before first vocal, interludes, outro). */
export function assignSmartWithCues(items, analysis, duration, startOverrideSec) {
  const lyricTexts = items.filter(i => i.kind === 'lyric').map(i => i.text);
  const base = lyricTexts.length
    ? assignLinesSmart(lyricTexts, analysis, duration, startOverrideSec)
    : { lines: [], firstVoice: 0, segCount: (analysis.segments || []).length, mode: 'even' };
  const dur = duration || analysis.duration || 0;
  const out = [];
  let li = 0;
  for (const it of items) {
    if (it.kind === 'lyric') {
      const a = base.lines[li++] || { start: 0, end: 2 };
      out.push({ text: it.text, kind: 'lyric', start: a.start, end: a.end });
    } else {
      out.push({ text: '♪ ♪ ♪', kind: 'music', start: 0, end: 0 });
    }
  }
  // Distribute each run of consecutive music lines evenly across its gap
  let i = 0;
  while (i < out.length) {
    if (out[i].kind !== 'music') { i++; continue; }
    let j = i;
    while (j < out.length && out[j].kind === 'music') j++;
    const gapStart = i === 0 ? 0 : out[i - 1].end;
    const gapEnd = j < out.length ? out[j].start : dur;
    const span = Math.max(0.5, gapEnd - gapStart);
    const per = span / (j - i);
    for (let k = i; k < j; k++) {
      out[k].start = gapStart + (k - i) * per;
      out[k].end = gapStart + (k - i + 1) * per;
    }
    i = j;
  }
  return { lines: out, firstVoice: base.firstVoice, segCount: base.segCount, mode: base.mode };
}
