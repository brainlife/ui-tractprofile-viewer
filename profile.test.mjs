import test from 'node:test';
import assert from 'node:assert/strict';
import { resampleStreamline, computeProfile } from './profile.js';

const EPS = 1e-9;
const close = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) < EPS, `${msg}: ${actual} vs ${expected}`);

// A straight line from a to b with `count` points, and value = f(point).
function line(a, b, count) {
  const pts = [];
  for (let j = 0; j < count; j++) {
    const t = j / (count - 1);
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return pts;
}
const valuesOf = (pts, f) => pts.map(f);

test('resamples to equal arc length', () => {
  // Uneven input spacing (1 then 2 mm): output is 4 points 1 mm apart.
  const out = resampleStreamline([[0, 0, 0], [1, 0, 0], [3, 0, 0]], 4);
  assert.equal(out.length, 4);
  [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]].forEach((p, k) =>
    p.forEach((c, i) => close(out[k][i], c, `point ${k} axis ${i}`)));
  // Default 100 nodes, a bent line: consecutive nodes are equally spaced along the path.
  const bent = resampleStreamline([[0, 0, 0], [10, 0, 0], [10, 10, 0]]);
  assert.equal(bent.length, 100);
  for (let k = 0; k < 100; k++) {
    const s = (20 * k) / 99; // arc length of node k
    const expected = s <= 10 ? [s, 0, 0] : [10, s - 10, 0];
    expected.forEach((c, i) => close(bent[k][i], c, `bent node ${k} axis ${i}`));
  }
});

test("a straight bundle along +y with value = y gives a mean rising from posterior to anterior and axisLabels ['posterior','anterior']", () => {
  const offsets = [[0, 0], [1, 0], [0, 1], [-1, -1]];
  for (const reversed of [false, true]) {
    const streamlines = offsets.map(([x, z]) => {
      const s = line([x, -50, z], [x, 50, z], 30);
      return reversed ? s.reverse() : s;
    });
    const values = streamlines.map(s => valuesOf(s, p => p[1]));
    const p = computeProfile(streamlines, values);
    assert.deepEqual(p.axisLabels, ['posterior', 'anterior']);
    assert.equal(p.count, 4);
    assert.equal(p.mean.length, 100);
    for (let k = 0; k < 100; k++) {
      const y = -50 + (100 * k) / 99;
      close(p.mean[k], y, `mean node ${k}`);
      close(p.sd[k], 0, `sd node ${k}`);
      close(p.core[k][1], y, `core y node ${k}`);
    }
  }
});

test('axis labels follow the dominant axis: left/right and inferior/superior', () => {
  const lr = computeProfile([line([40, 0, 0], [-40, 5, 0], 10)], [new Array(10).fill(1)]);
  assert.deepEqual(lr.axisLabels, ['left', 'right']);
  close(lr.core[0][0], -40, 'node 1 is at the left end');
  const is = computeProfile([line([0, 0, -30], [0, 2, 30], 10)], [new Array(10).fill(1)]);
  assert.deepEqual(is.axisLabels, ['inferior', 'superior']);
  close(is.core[0][2], -30, 'node 1 is at the inferior end');
});

test('a reversed streamline is flipped before averaging', () => {
  const make = () => [
    line([0, -40, 0], [0, 40, 0], 20),
    line([2, -40, 0], [2, 40, 1], 25),
    line([0, -40, 2], [1, 40, 2], 15),
  ];
  const f = p => p[1] * 0.01 + p[0] * 0.1 + 0.5;
  const plain = make();
  const plainValues = plain.map(s => valuesOf(s, f));
  const mixed = make();
  mixed[1].reverse();
  const mixedValues = mixed.map(s => valuesOf(s, f));
  const a = computeProfile(plain, plainValues);
  const b = computeProfile(mixed, mixedValues);
  for (let k = 0; k < 100; k++) {
    close(b.mean[k], a.mean[k], `mean node ${k}`);
    close(b.sd[k], a.sd[k], `sd node ${k}`);
  }
});

test('a short same-direction streamline in the anterior half is not flipped', () => {
  // Reference y -50 -> 50; short streamline y 10 -> 40, same direction. Its node 1 is
  // nearer the reference's last node, but its whole path matches the reference as is.
  // Two streamlines get equal weights (symmetric about the core), so the mean is the average.
  const long = line([0, -50, 0], [0, 50, 0], 40);
  const short = line([1, 10, 0], [1, 40, 0], 10);
  const p = computeProfile([long, short], [valuesOf(long, q => q[1]), valuesOf(short, q => q[1])]);
  close(p.mean[0], (-50 + 10) / 2, 'mean node 1');
  close(p.mean[99], (50 + 40) / 2, 'mean node 100');
  for (let k = 0; k < 100; k++) {
    close(p.mean[k], ((-50 + (100 * k) / 99) + (10 + (30 * k) / 99)) / 2, `mean node ${k}`);
  }
});

test('Gaussian weights match a hand computation', () => {
  // Three parallel streamlines at x = -1, 0, 1. Per node the population x variance is
  // 2/3, y and z have no spread. d² = x²/(2/3+1e-6); w ∝ exp(-d²/2).
  const xs = [-1, 0, 1];
  const vs = [2, 5, 2];
  const streamlines = xs.map(x => line([x, -10, 0], [x, 10, 0], 11));
  const values = streamlines.map((s, i) => new Array(s.length).fill(vs[i]));
  const p = computeProfile(streamlines, values);
  const e = Math.exp(-1 / (2 / 3 + 1e-6) / 2);
  const W = 2 * e + 1;
  const mean = (2 * e * 2 + 5) / W;
  const sd = Math.sqrt((2 * e * (2 - mean) ** 2 + (5 - mean) ** 2) / W);
  for (let k = 0; k < 100; k++) {
    close(p.mean[k], mean, `mean node ${k}`);
    close(p.sd[k], sd, `sd node ${k}`);
  }
});

test('an outlier streamline far from the core is down-weighted', () => {
  const bundle = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]];
  const streamlines = bundle.map(([x, z]) => line([x, -30, z], [x, 30, z], 20));
  streamlines.push(line([15, -30, 15], [15, 30, 15], 20)); // outlier
  const values = streamlines.map((s, i) => new Array(s.length).fill(i < bundle.length ? 1 : 10));
  const p = computeProfile(streamlines, values);
  const unweighted = (bundle.length * 1 + 10) / (bundle.length + 1);
  for (let k = 0; k < 100; k++) {
    assert.ok(Math.abs(p.mean[k] - 1) < Math.abs(unweighted - 1),
      `node ${k}: weighted ${p.mean[k]} not closer to 1 than unweighted ${unweighted}`);
    assert.ok(p.mean[k] < 2.2, `node ${k}: outlier weight too large (${p.mean[k]})`);
  }
});

test('single streamline: sd all 0, no NaN', () => {
  const s = line([0, 0, 0], [0, 20, 3], 7);
  const p = computeProfile([s], [valuesOf(s, q => q[1] * 2)]);
  assert.equal(p.count, 1);
  assert.equal(p.sd.length, 100);
  for (let k = 0; k < 100; k++) {
    assert.equal(p.sd[k], 0);
    assert.ok(Number.isFinite(p.mean[k]));
    close(p.mean[k], (40 * k) / 99, `mean node ${k}`);
  }
});

test('mixed lengths (5 and 50 points) both resample to 100 nodes', () => {
  const a = line([0, -10, 0], [0, 10, 0], 5);
  const b = line([1, -10, 0], [1, 10, 0], 50);
  assert.equal(resampleStreamline(a).length, 100);
  assert.equal(resampleStreamline(b).length, 100);
  const p = computeProfile([a, b], [valuesOf(a, q => q[1]), valuesOf(b, q => q[1])]);
  assert.equal(p.mean.length, 100);
  assert.equal(p.core.length, 100);
  for (let k = 0; k < 100; k++) close(p.mean[k], -10 + (20 * k) / 99, `mean node ${k}`);
});

test('NaN samples are skipped', () => {
  // A: values 1, 1, NaN at y = -1, 0, 1 -> finite on the posterior half only.
  // B: all NaN -> never contributes. Posterior half: mean 1, sd 0. Anterior half: NaN.
  const a = [[0, -1, 0], [0, 0, 0], [0, 1, 0]];
  const b = [[1, -1, 0], [1, 0, 0], [1, 1, 0]];
  const p = computeProfile([a, b], [[1, 1, NaN], [NaN, NaN, NaN]]);
  for (let k = 0; k < 100; k++) {
    const y = -1 + (2 * k) / 99;
    if (y < 0) {
      close(p.mean[k], 1, `mean node ${k}`);
      close(p.sd[k], 0, `sd node ${k}`);
    } else {
      assert.ok(Number.isNaN(p.mean[k]), `node ${k} mean should be NaN`);
      assert.ok(Number.isNaN(p.sd[k]), `node ${k} sd should be NaN`);
    }
  }
});

test('custom node count and empty input', () => {
  const s = line([0, 0, 0], [0, 9, 0], 4);
  const p = computeProfile([s], [valuesOf(s, q => q[1])], { nodes: 10 });
  assert.equal(p.mean.length, 10);
  for (let k = 0; k < 10; k++) close(p.mean[k], k, `mean node ${k}`);
  const empty = computeProfile([], []);
  assert.equal(empty.count, 0);
  assert.ok(empty.mean.every(Number.isNaN));
});
