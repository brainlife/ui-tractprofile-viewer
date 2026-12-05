// AFQ-style tract profiles (Yeatman et al. 2012; pyAFQ afq_profile with gaussian_weights).
// Each streamline is resampled to N nodes by equal arc length (its map values with it),
// streamlines are flipped to a common direction, and at every node the values are
// averaged with Gaussian weights on the Mahalanobis distance of each streamline's node
// from the bundle core. Node 1 is the negative end of the bundle's dominant RAS axis.

const AXIS_LABELS = [['left', 'right'], ['posterior', 'anterior'], ['inferior', 'superior']];
const REGULARISATION = 1e-6;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Resample points (and optionally values) to n nodes equally spaced along the path.
// Values are interpolated linearly by arc length; a NaN neighbour gives NaN.
function resample(points, values, n) {
  const m = points.length;
  const cum = new Float64Array(m);
  for (let j = 1; j < m; j++) cum[j] = cum[j - 1] + dist(points[j - 1], points[j]);
  const total = cum[m - 1];
  const outPts = [];
  const outVals = values ? new Array(n) : null;
  let j = 0;
  for (let k = 0; k < n; k++) {
    if (m === 1 || total === 0 || k === n - 1 && n > 1) {
      const idx = m === 1 || total === 0 ? 0 : m - 1;
      outPts.push([points[idx][0], points[idx][1], points[idx][2]]);
      if (values) outVals[k] = values[idx];
      continue;
    }
    const t = n === 1 ? 0 : (total * k) / (n - 1);
    while (j < m - 2 && cum[j + 1] <= t) j++;
    const len = cum[j + 1] - cum[j];
    const f = len > 0 ? (t - cum[j]) / len : 0;
    const a = points[j], b = points[j + 1];
    outPts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
    if (values) {
      const va = values[j], vb = values[j + 1];
      outVals[k] = f === 0 ? va : va + (vb - va) * f;
    }
  }
  return { points: outPts, values: outVals };
}

export function resampleStreamline(points, n = 100) {
  return resample(points, null, n).points;
}

// Inverse of a symmetric 3x3 matrix given as rows.
function inverse3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

export function computeProfile(streamlines, values, { nodes = 100 } = {}) {
  const count = streamlines.length;
  if (count === 0) {
    return {
      mean: new Array(nodes).fill(NaN), sd: new Array(nodes).fill(NaN),
      core: [], axisLabels: ['', ''], count: 0,
    };
  }
  const res = streamlines.map((s, i) => resample(s, values[i], nodes));

  // Flip each streamline to run the same way as the longest one (the reference).
  let ref = 0, refLen = -1;
  streamlines.forEach((s, i) => {
    let len = 0;
    for (let j = 1; j < s.length; j++) len += dist(s[j - 1], s[j]);
    if (len > refLen) { refLen = len; ref = i; }
  });
  // Whole-path comparison (dipy orient_by_streamline): flip when the streamline is
  // closer, node by node, to the reversed reference than to the reference as is.
  const refPts = res[ref].points;
  for (const r of res) {
    let same = 0, flipped = 0;
    for (let k = 0; k < nodes; k++) {
      same += dist(r.points[k], refPts[k]);
      flipped += dist(r.points[k], refPts[nodes - 1 - k]);
    }
    if (flipped < same) {
      r.points.reverse();
      r.values.reverse();
    }
  }

  const mean = new Array(nodes), sd = new Array(nodes), core = new Array(nodes);
  for (let k = 0; k < nodes; k++) {
    const c = [0, 0, 0];
    for (const r of res) for (let a = 0; a < 3; a++) c[a] += r.points[k][a] / count;
    core[k] = c;

    const finite = res.filter(r => Number.isFinite(r.values[k]));
    if (finite.length === 0) { mean[k] = NaN; sd[k] = NaN; continue; }

    let w;
    if (count === 1) {
      w = [1];
    } else {
      // pyAFQ/dipy gaussian_weights: w = exp(-d²/2) of the Mahalanobis distance d, using the
      // population covariance (ddof=0) of node positions across all streamlines + 1e-6·I.
      const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const r of res) {
        const d = [0, 1, 2].map(a => r.points[k][a] - c[a]);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a][b] += (d[a] * d[b]) / count;
      }
      for (let a = 0; a < 3; a++) cov[a][a] += REGULARISATION;
      const inv = inverse3(cov);
      w = finite.map(r => {
        const d = [0, 1, 2].map(a => r.points[k][a] - c[a]);
        let d2 = 0;
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) d2 += d[a] * inv[a][b] * d[b];
        return Math.exp(-d2 / 2);
      });
    }
    const wsum = w.reduce((s, x) => s + x, 0);
    let m = 0;
    finite.forEach((r, i) => { m += (w[i] / wsum) * r.values[k]; });
    let v = 0;
    finite.forEach((r, i) => { v += (w[i] / wsum) * (r.values[k] - m) ** 2; });
    mean[k] = m;
    sd[k] = count === 1 ? 0 : Math.sqrt(v);
  }

  // Node 1 at the negative end of the dominant RAS axis of core[last] - core[0].
  const dir = [0, 1, 2].map(a => core[nodes - 1][a] - core[0][a]);
  let axis = 0;
  for (let a = 1; a < 3; a++) if (Math.abs(dir[a]) > Math.abs(dir[axis])) axis = a;
  if (dir[axis] < 0) { mean.reverse(); sd.reverse(); core.reverse(); }

  return { mean, sd, core, axisLabels: [...AXIS_LABELS[axis]], count };
}
