import test from 'node:test';
import assert from 'node:assert/strict';
import { renderProfilePlot } from './plot.js';

const N = 100;
const arr = (f) => Array.from({ length: N }, (_, i) => f(i));
const mk = (name, color, base, ref) => ({
  name, color, mean: arr((i) => base + i * 0.001), sd: arr(() => 0.05),
  ...(ref ? { reference: arr(() => base) } : {}),
});
const A = mk('Left ILF', [31, 119, 180], 0.4, true);
const B = mk('Right ILF', [255, 127, 14], 0.5);
const count = (s, re) => (s.match(re) || []).length;

test('combined: one mean path, 2 SD band 0.12 and 1 SD band 0.22 per series', () => {
  const s = renderProfilePlot({ series: [A, B], yLabel: 'FA', xLabels: ['posterior', 'anterior'] });
  assert.match(s, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  // Two series: the legend row sits below the 520 x 360 plot, so the SVG is taller.
  assert.match(s, /viewBox="0 0 520 \d+"/);
  assert.ok(Number(s.match(/viewBox="0 0 520 (\d+)"/)[1]) > 360);
  assert.equal(count(s, /class="mean"/g), 2);
  assert.equal(count(s, /class="band-2sd"[^>]*fill-opacity="0.12"/g), 2);
  assert.equal(count(s, /class="band-1sd"[^>]*fill-opacity="0.22"/g), 2);
  assert.ok(s.indexOf('band-2sd') < s.indexOf('band-1sd'));
  assert.ok(s.indexOf('band-1sd') < s.indexOf('class="mean"'));
});

test('reference line is dashed', () => {
  const s = renderProfilePlot({ series: [A], yLabel: 'FA', xLabels: ['', ''] });
  assert.match(s, /class="reference"[^>]*stroke-dasharray="5 4"/);
});

test('multiples: one panel per series, same y tick labels in each', () => {
  const s = renderProfilePlot({ series: [A, B, A], layout: 'multiples', yLabel: 'FA', xLabels: ['', ''] });
  assert.equal(count(s, /<g class="panel"/g), 3);
  const panels = s.split('<g class="panel"').slice(1);
  const ticks = (p) => [...p.matchAll(/<text class="tick-y"[^>]*>([^<]*)</g)].map((m) => m[1]).join(',');
  assert.ok(ticks(panels[0]).length > 0);
  assert.equal(ticks(panels[0]), ticks(panels[1]));
  assert.equal(ticks(panels[1]), ticks(panels[2]));
  assert.match(panels[1], />Right ILF</);
});

test('axis titles and end labels present', () => {
  const s = renderProfilePlot({ series: [A], yLabel: 'MD (mm²/s)', xLabels: ['posterior', 'anterior'] });
  assert.match(s, />position along tract \(node 1–100\)</);
  assert.match(s, />MD \(mm²\/s\)</);
  assert.match(s, />posterior</);
  assert.match(s, />anterior</);
});

test('NaN nodes break the path rather than drawing to 0', () => {
  const m = arr((i) => 0.5);
  m[40] = NaN; m[41] = NaN;
  const s = renderProfilePlot({ series: [{ name: 'T', color: [0, 0, 0], mean: m, sd: arr(() => 0.1) }], yLabel: 'FA', xLabels: ['', ''] });
  const d = s.match(/class="mean"[^>]*d="([^"]*)"/)[1];
  assert.equal(count(d, /M/g), 2);
  assert.ok(!/NaN/.test(s));
});

test('empty series gives valid svg with message', () => {
  const s = renderProfilePlot({ series: [], yLabel: 'FA', xLabels: ['', ''] });
  assert.match(s, /xmlns=/);
  assert.match(s, />Select a tract to see its profile</);
});

test('XML special characters are escaped', () => {
  const s = renderProfilePlot({ series: [{ ...A, name: 'A & <B>' }, B], yLabel: 'a<b', xLabels: ['x&y', ''] });
  assert.ok(s.includes('A &amp; &lt;B&gt;'));
  assert.ok(s.includes('a&lt;b'));
  assert.ok(s.includes('x&amp;y'));
  assert.ok(!s.includes('<B>'));
});

test('legend only for more than one series in combined', () => {
  const one = renderProfilePlot({ series: [B], yLabel: 'FA', xLabels: ['', ''] });
  const two = renderProfilePlot({ series: [A, B], yLabel: 'FA', xLabels: ['', ''] });
  const mult = renderProfilePlot({ series: [B, B], layout: 'multiples', yLabel: 'FA', xLabels: ['', ''] });
  assert.ok(!one.includes('class="legend"'));
  assert.ok(two.includes('class="legend"'));
  assert.ok(!mult.includes('class="legend"'));
});

test('the legend flows below the plot and never shrinks it', () => {
  const many = Array.from({ length: 30 }, (_, i) => mk(`Tract number ${i + 1}`, [i * 8, 100, 200 - i * 6], 0.3 + i * 0.01));
  const axis = svg => svg.match(/<g class="axis">\s*<line x1="[\d.]+" y1="([\d.]+)" x2="[\d.]+" y2="([\d.]+)"/).slice(1).map(Number);
  const height = svg => Number(svg.match(/<svg [^>]*\sheight="([\d.]+)"/)[1]);
  const two = renderProfilePlot({ series: [A, B], yLabel: 'FA', xLabels: ['', ''], width: 600, height: 400 });
  const thirty = renderProfilePlot({ series: many, yLabel: 'FA', xLabels: ['', ''], width: 600, height: 400 });
  assert.deepEqual(axis(two), axis(thirty));             // same y-axis line: same plot area
  assert.ok(height(thirty) > height(two));
  assert.ok(height(two) > 400);
  // Every legend entry lies below the plot area (and its x-axis title).
  for (const svg of [two, thirty]) {
    const ys = [...svg.match(/<g class="legend">.*?<\/g>/s)[0].matchAll(/<rect x="[\d.]+" y="([\d.]+)"/g)].map(m => Number(m[1]));
    assert.ok(ys.length > 0 && ys.every(y => y >= 400 - 1));
    assert.ok(ys.every(y => y < height(svg)));
  }
  // One series without a reference: no legend, the plot alone.
  assert.equal(height(renderProfilePlot({ series: [B], yLabel: 'FA', xLabels: ['', ''], width: 600, height: 400 })), 400);
});

test('a drawn reference gets a dashed legend entry naming its dataset, in every layout', () => {
  const label = 'neuro/tractmeasures (profile) · 2026-02-02';
  const entry = svg => svg.match(/<g class="legend-reference"[^>]*>.*?<\/g>/s)?.[0];
  for (const [series, layout] of [[[A, B], 'combined'], [[A], 'combined'], [[A, B], 'multiples']]) {
    const svg = renderProfilePlot({ series, layout, yLabel: 'FA', referenceLabel: label, width: 600, height: 400 });
    const e = entry(svg);
    assert.ok(e, `${layout} with ${series.length} series has a reference entry`);
    assert.match(e, /stroke-dasharray="5 4"/);
    assert.ok(e.includes(label));
    // Below the plot area, inside the SVG.
    const y = Number(e.match(/<line [^>]*y1="([\d.]+)"/)[1]);
    assert.ok(y >= 400 && y < Number(svg.match(/<svg [^>]*\sheight="([\d.]+)"/)[1]));
  }
  // No reference drawn: no entry, even with a label.
  assert.equal(entry(renderProfilePlot({ series: [B], yLabel: 'FA', referenceLabel: label })), undefined);
  assert.equal(entry(renderProfilePlot({ series: [B, B], layout: 'multiples', yLabel: 'FA', referenceLabel: label })), undefined);
});

test('a note is written as small wrapped text lines below the plot', () => {
  const note = 'Computed FA profiles differ from neuro/tractmeasures (profile) · 2026-02-02 for: Left ILF — the map may come from a different pipeline.';
  const svg = renderProfilePlot({ series: [A], yLabel: 'FA', referenceLabel: 'ref', note, width: 400, height: 300 });
  const lines = [...svg.matchAll(/<text class="note"[^>]*y="([\d.]+)"[^>]*>([^<]*)</g)];
  assert.ok(lines.length > 1, 'wrapped over several lines');
  assert.equal(lines.map(m => m[2]).join(' '), note.replace(/&/g, '&amp;'));
  const height = Number(svg.match(/<svg [^>]*\sheight="([\d.]+)"/)[1]);
  assert.ok(lines.every(m => Number(m[1]) > 300 && Number(m[1]) < height));
  assert.ok(lines.every(m => m[2].length * 5.6 <= 400));
  assert.ok(!renderProfilePlot({ series: [A], yLabel: 'FA' }).includes('class="note"'));
});

test('the left margin fits the longest y tick label, so the y title never overlaps it', () => {
  const md = { name: 'T', color: [0, 0, 0], mean: arr(i => 0.0007 + i * 0.000001), sd: arr(() => 0.00003) };
  for (const layout of ['combined', 'multiples']) {
    const svg = renderProfilePlot({ series: [md, md], layout, yLabel: 'MD (mm²/s)' });
    const ticks = [...svg.matchAll(/<text class="tick-y" x="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</g)];
    assert.ok(ticks.length > 0 && ticks.some(t => t[3].length >= 6));
    // The rotated title is centred at x = 14 with 12 px text: it reaches about x = 20.
    for (const [, x, size, label] of ticks) assert.ok(Number(x) - label.length * 6.2 * Number(size) / 11 >= 22, `${layout}: ${label} starts at ${x}`);
  }
});
