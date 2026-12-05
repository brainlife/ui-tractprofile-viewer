// Tract-profile plot as an SVG string (no DOM, so it runs in Node and can be downloaded as-is).
// Editable vector markup: text stays <text>, stable class names, white background rect.

const TEXT = '#1f2937';
const MUTED = '#4b5563';
const GRID = '#e5e7eb';
const AXIS = '#9ca3af';
const X_TICKS = [1, 25, 50, 75, 100];

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const f = (v) => String(Math.round(v * 100) / 100);
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

// Standard 1-2-5 nice number for a range (Heckbert).
function niceNum(range, round) {
  const exp = Math.floor(Math.log10(range));
  const frac = range / 10 ** exp;
  let nf;
  if (round) nf = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10;
  else nf = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nf * 10 ** exp;
}

function niceTicks(lo, hi, count = 5) {
  const step = niceNum(niceNum(hi - lo, false) / (count - 1), true);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return out.map((v) => ({ v, label: v.toFixed(Math.min(dec, 6)) }));
}

function yRange(series) {
  let lo = Infinity, hi = -Infinity;
  const take = (v) => { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  for (const s of series) {
    s.mean.forEach((m, i) => { take(m - 2 * s.sd[i]); take(m + 2 * s.sd[i]); });
    if (s.reference) s.reference.forEach(take);
  }
  if (!Number.isFinite(lo)) return [0, 1];
  if (hi - lo < 1e-12) { const p = Math.abs(lo) * 0.05 || 0.5; return [lo - p, hi + p]; }
  const pad = (hi - lo) * 0.05;
  return [lo - pad, hi + pad];
}

// Runs of consecutive indices where ok(i) is true.
function runs(n, ok) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && ok(i)) { if (start < 0) start = i; } else if (start >= 0) { out.push([start, i - 1]); start = -1; }
  }
  return out;
}

function panelSvg(series, o) {
  const { x, y, w, h, ml, mr, mt, mb, y0, y1, ticks, font, size, title } = o;
  const px = x + ml, py = y + mt, pw = w - ml - mr, ph = h - mt - mb;
  const sx = (i) => px + (i / 99) * pw;
  const sy = (v) => py + (1 - (v - y0) / (y1 - y0)) * ph;
  const p = [];
  p.push(`<g class="panel">`);
  if (title) p.push(`<text class="panel-title" x="${f(px)}" y="${f(y + mt - 8)}" font-size="${size + 1}" font-weight="600" fill="${TEXT}">${esc(title)}</text>`);
  p.push(`<g class="grid">`);
  for (const t of ticks) p.push(`<line x1="${f(px)}" y1="${f(sy(t.v))}" x2="${f(px + pw)}" y2="${f(sy(t.v))}" stroke="${GRID}" stroke-width="1"/>`);
  p.push('</g>');
  p.push(`<g class="axis">`);
  p.push(`<line x1="${f(px)}" y1="${f(py)}" x2="${f(px)}" y2="${f(py + ph)}" stroke="${AXIS}" stroke-width="1"/>`);
  p.push(`<line x1="${f(px)}" y1="${f(py + ph)}" x2="${f(px + pw)}" y2="${f(py + ph)}" stroke="${AXIS}" stroke-width="1"/>`);
  for (const t of ticks) p.push(`<text class="tick-y" x="${f(px - 6)}" y="${f(sy(t.v) + size * 0.35)}" text-anchor="end" font-size="${size}" fill="${MUTED}">${esc(t.label)}</text>`);
  for (const n of X_TICKS) {
    p.push(`<line x1="${f(sx(n - 1))}" y1="${f(py + ph)}" x2="${f(sx(n - 1))}" y2="${f(py + ph + 4)}" stroke="${AXIS}" stroke-width="1"/>`);
    p.push(`<text class="tick-x" x="${f(sx(n - 1))}" y="${f(py + ph + 5 + size)}" text-anchor="middle" font-size="${size}" fill="${MUTED}">${n}</text>`);
  }
  const ey = py + ph + 8 + size * 2;
  if (o.xLabels[0]) p.push(`<text class="end-label" x="${f(px)}" y="${f(ey)}" text-anchor="start" font-size="${size}" font-style="italic" fill="${MUTED}">${esc(o.xLabels[0])}</text>`);
  if (o.xLabels[1]) p.push(`<text class="end-label" x="${f(px + pw)}" y="${f(ey)}" text-anchor="end" font-size="${size}" font-style="italic" fill="${MUTED}">${esc(o.xLabels[1])}</text>`);
  p.push('</g>');

  const band = (s, k, cls, op) => {
    let d = '';
    for (const [a, b] of runs(100, (i) => Number.isFinite(s.mean[i]) && Number.isFinite(s.sd[i]))) {
      const up = [], lo = [];
      for (let i = a; i <= b; i++) { up.push(`${f(sx(i))} ${f(sy(s.mean[i] + k * s.sd[i]))}`); lo.push(`${f(sx(i))} ${f(sy(s.mean[i] - k * s.sd[i]))}`); }
      d += `M${up.join('L')}L${lo.reverse().join('L')}Z`;
    }
    return d ? `<path class="${cls}" fill="${hex(s.color)}" fill-opacity="${op}" stroke="none" d="${d}"/>` : '';
  };
  const line = (vals) => {
    let d = '';
    for (const [a, b] of runs(100, (i) => Number.isFinite(vals[i]))) {
      const pts = [];
      for (let i = a; i <= b; i++) pts.push(`${f(sx(i))} ${f(sy(vals[i]))}`);
      d += `M${pts.join('L')}`;
    }
    return d;
  };
  for (const s of series) {
    p.push(`<g class="series" data-name="${esc(s.name)}">`);
    p.push(band(s, 2, 'band-2sd', 0.12));
    p.push(band(s, 1, 'band-1sd', 0.22));
    p.push(`<path class="mean" fill="none" stroke="${hex(s.color)}" stroke-width="2" stroke-linejoin="round" d="${line(s.mean)}"/>`);
    if (s.reference) {
      const d = line(s.reference);
      if (d) p.push(`<path class="reference" fill="none" stroke="${hex(s.color)}" stroke-width="1.5" stroke-dasharray="5 4" d="${d}"/>`);
    }
    p.push('</g>');
  }
  p.push('</g>');
  return p.join('\n');
}

// Word-wrap `text` into lines of at most `max` characters.
function wrap(text, max) {
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + word.length > max) { lines.push(cur); cur = word; } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines;
}

const CHAR_W = 6.2;        // approximate width of one 11 px character
const NOTE_SIZE = 10, NOTE_CHAR_W = 5.6;

export function renderProfilePlot({
  series, layout = 'combined', yLabel = '', xLabels = ['', ''], width = 520, height = 360,
  font = 'DM Sans, system-ui, sans-serif', referenceLabel = '', note = '',
}) {
  // `height` is the plot (axes and titles); the legend and the note add rows below it, so
  // they never shrink the plot. data-plot-height records the plot's own height.
  const open = (total) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${total}" width="${width}" height="${total}" data-plot-height="${height}" font-family="${esc(font)}">`;
  const bg = (total) => `<rect class="background" x="0" y="0" width="${width}" height="${total}" fill="#ffffff"/>`;
  if (!series || !series.length) {
    return `${open(height)}\n${bg(height)}\n<text class="empty" x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="14" fill="${MUTED}">Select a tract to see its profile</text>\n</svg>`;
  }
  const [y0, y1] = yRange(series);
  const ticks = niceTicks(y0, y1);
  const size = 11;
  const out = [];
  const yTitleX = 14, xTitleY = height - 8;
  const xLab = xLabels || ['', ''];
  const multi = layout === 'multiples';
  const tickSize = multi && series.length > 4 ? 9 : size;
  // Left margin from the longest tick label: the panels start at x = 24 and the rotated
  // y title reaches about x = 20, so labels must start at x >= 22.
  const tickWidth = Math.max(...ticks.map((t) => t.label.length)) * CHAR_W * tickSize / size;
  const ml = Math.max(multi ? 38 : 40, Math.ceil(tickWidth + 8));

  let cells; // [{ x, y, w, h, series, title }]
  if (multi) {
    const cols = Math.ceil(Math.sqrt(series.length));
    const rows = Math.ceil(series.length / cols);
    const ax = 24, aw = width - ax, ah = height - 22;
    const cw = aw / cols, ch = ah / rows;
    cells = series.map((s, i) => ({ x: ax + (i % cols) * cw, y: Math.floor(i / cols) * ch, w: cw, h: ch, series: [s], title: s.name }));
  } else {
    cells = [{ x: 24, y: 0, w: width - 24, h: height - 22, series, title: null }];
  }

  // Legend below the plot: a swatch per tract (Combined, more than one tract), then a dashed
  // entry naming the reference dataset whenever a reference line is drawn.
  const entries = [];
  if (!multi && series.length > 1) {
    for (const s of series) {
      entries.push({ w: 22 + s.name.length * CHAR_W + 14, draw: (lx, ly) => `<rect x="${f(lx)}" y="${f(ly - 9)}" width="12" height="12" rx="2" fill="${hex(s.color)}"/>` +
        `<text x="${f(lx + 18)}" y="${f(ly + 1)}" font-size="${size}" fill="${TEXT}">${esc(s.name)}</text>` });
    }
  }
  const refDrawn = series.some((s) => s.reference && s.reference.some(Number.isFinite));
  if (refDrawn) {
    const label = referenceLabel || 'Reference';
    entries.push({ w: 28 + label.length * CHAR_W + 14, draw: (lx, ly) => `<g class="legend-reference">` +
      `<line x1="${f(lx)}" y1="${f(ly - 3)}" x2="${f(lx + 22)}" y2="${f(ly - 3)}" stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="5 4"/>` +
      `<text x="${f(lx + 28)}" y="${f(ly + 1)}" font-size="${size}" fill="${TEXT}">${esc(label)}</text></g>` });
  }
  let total = height;
  let legend = '';
  if (entries.length) {
    const items = [];
    let lx = 52, ly = height + 14;
    for (const e of entries) {
      if (lx + e.w > width && lx > 52) { lx = 52; ly += 16; }
      items.push(e.draw(lx, ly));
      lx += e.w;
    }
    legend = `<g class="legend">${items.join('')}</g>`;
    total = ly + 10;
  }
  const noteLines = note ? wrap(note, Math.max(20, Math.floor((width - 24) / NOTE_CHAR_W))) : [];
  const notes = noteLines.map((text, i) => `<text class="note" x="12" y="${f(total + 12 + i * 13)}" font-size="${NOTE_SIZE}" fill="${MUTED}">${esc(text)}</text>`);
  if (notes.length) total += 12 + noteLines.length * 13;

  for (const c of cells) {
    out.push(panelSvg(c.series, {
      x: c.x, y: c.y, w: c.w, h: c.h, ml, mr: 10,
      mt: multi ? 26 : 12, mb: multi ? 38 : 44, y0, y1, ticks, font, size: tickSize,
      title: c.title, xLabels: xLab,
    }));
  }
  if (legend) out.push(legend);
  out.push(...notes);
  out.push(`<text class="axis-title" x="${width / 2 + 12}" y="${xTitleY}" text-anchor="middle" font-size="12" fill="${MUTED}">position along tract (node 1–100)</text>`);
  out.push(`<text class="axis-title" transform="translate(${yTitleX} ${(height - 22) / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="${MUTED}">${esc(yLabel)}</text>`);
  out.push('</svg>');
  return [open(total), bg(total), ...out].join('\n');
}
