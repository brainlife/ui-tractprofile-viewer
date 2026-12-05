// Writes the synthetic data behind demo/profile.html: a WMC with five curved bundles,
// tensor maps (FA, MD, RD, AD) whose FA rises and falls along each bundle, a
// tractmeasures.csv with profile rows, and the static answers of a fake warehouse API.
// Run from the repo root: node demo/make-demo.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { sampleMap } from '../map-sampler.js';
import { computeProfile } from '../profile.js';

const root = new URL('./', import.meta.url);
const write = (path, data) => {
  const url = new URL(path, root);
  mkdirSync(new URL('./', url), { recursive: true });
  writeFileSync(url, data);
};

// Deterministic random numbers.
let seed = 7;
const random = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

// Cubic Bezier centre lines in RAS mm.
const bezier = (p, t) => [0, 1, 2].map(a => (1 - t) ** 3 * p[0][a] + 3 * (1 - t) ** 2 * t * p[1][a] + 3 * (1 - t) * t ** 2 * p[2][a] + t ** 3 * p[3][a]);
const mirror = p => p.map(([x, y, z]) => [-x, y, z]);
const arcuate = [[-38, 22, 18], [-42, -20, 52], [-46, -55, 30], [-48, -40, -8]];
const cst = [[-18, -22, -48], [-22, -18, 0], [-28, -18, 30], [-36, -22, 62]];
const BUNDLES = [
  { name: 'Left Arcuate', color: [0.85, 0.37, 0.01], control: arcuate, phase: 0 },
  { name: 'Right Arcuate', color: [0.46, 0.44, 0.7], control: mirror(arcuate), phase: 1.2 },
  { name: 'Forceps Major', color: [0.11, 0.62, 0.47], control: [[-32, -88, 8], [-12, -40, 18], [12, -40, 18], [32, -88, 8]], phase: 2.1 },
  { name: 'Left CST', color: [0.91, 0.16, 0.54], control: cst, phase: 0.5 },
  { name: 'Right CST', color: [0.4, 0.65, 0.12], control: mirror(cst), phase: 2.8 },
];

const STREAMLINES = 80, POINTS = 60;
for (const bundle of BUNDLES) {
  bundle.centre = Array.from({ length: 200 }, (_, k) => bezier(bundle.control, k / 199));
  bundle.streamlines = Array.from({ length: STREAMLINES }, () => {
    const offset = [gauss() * 2.5, gauss() * 2.5, gauss() * 2.5];
    const start = random() * 0.06, end = 1 - random() * 0.06;
    const line = Array.from({ length: POINTS }, (_, k) => {
      const t = start + (end - start) * k / (POINTS - 1);
      return bezier(bundle.control, t).map((v, a) => +(v + offset[a] * (0.6 + 0.8 * Math.sin(Math.PI * t)) + gauss() * 0.3).toFixed(2));
    });
    return random() < 0.5 ? line.reverse() : line;   // mixed directions, as tractography writes them
  });
}

// 2 mm MNI-like grid.
const dims = [91, 109, 91], origin = [-90, -126, -72], step = 2;
const affine = [step, 0, 0, origin[0], 0, step, 0, origin[1], 0, 0, step, origin[2], 0, 0, 0, 1];
const count = dims[0] * dims[1] * dims[2];
const fa = new Float32Array(count), md = new Float32Array(count), rd = new Float32Array(count), ad = new Float32Array(count);
for (let k = 0; k < dims[2]; k++) for (let j = 0; j < dims[1]; j++) for (let i = 0; i < dims[0]; i++) {
  const p = [origin[0] + i * step, origin[1] + j * step, origin[2] + k * step];
  const inBrain = (p[0] / 72) ** 2 + ((p[1] + 18) / 100) ** 2 + ((p[2] - 10) / 78) ** 2 < 1;
  const index = i + dims[0] * (j + dims[1] * k);
  if (!inBrain) continue;
  let value = 0.18 + 0.04 * Math.sin(p[0] / 9) * Math.cos(p[1] / 11);
  for (const bundle of BUNDLES) {
    let best = Infinity, bestT = 0;
    bundle.centre.forEach((c, n) => {
      const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      if (d < best) { best = d; bestT = n / 199; }
    });
    if (best > 400) continue;
    const along = 0.42 + 0.18 * Math.sin(2 * Math.PI * 1.3 * bestT + bundle.phase) - 0.12 * Math.exp(-(((bestT - 0.5) / 0.12) ** 2));
    value = Math.max(value, 0.18 + along * Math.exp(-best / (2 * 4.5 ** 2)));
  }
  fa[index] = Math.min(value, 0.92);
  md[index] = 0.00095 - 0.0004 * (fa[index] - 0.18);
  ad[index] = md[index] * (1 + fa[index]);
  rd[index] = (3 * md[index] - ad[index]) / 2;
}

// NIfTI-1, uint8 with scl_slope (small files), sform = affine.
function nifti(data, slope) {
  const bytes = Buffer.alloc(352 + count);
  bytes.writeInt32LE(348, 0);
  [3, ...dims, 1, 1, 1, 1].forEach((v, i) => bytes.writeInt16LE(v, 40 + i * 2));
  bytes.writeInt16LE(2, 70); bytes.writeInt16LE(8, 72);
  [1, step, step, step, 1, 1, 1, 1].forEach((v, i) => bytes.writeFloatLE(v, 76 + i * 4));
  bytes.writeFloatLE(352, 108); bytes.writeFloatLE(slope, 112);
  bytes.writeInt16LE(2, 254);
  for (let n = 0; n < 12; n++) bytes.writeFloatLE(affine[n], 280 + n * 4);
  bytes.write('n+1\0', 344);
  for (let n = 0; n < count; n++) bytes[352 + n] = Math.max(0, Math.min(255, Math.round(data[n] / slope)));
  return { bytes: gzipSync(bytes, { level: 9 }), quantised: Float32Array.from(data, v => Math.max(0, Math.min(255, Math.round(v / slope))) * slope) };
}
const MAPS = { fa: [fa, 1 / 250], md: [md, 1e-5], rd: [rd, 1e-5], ad: [ad, 1e-5] };
const quantised = {};
for (const [key, [data, slope]] of Object.entries(MAPS)) {
  const { bytes, quantised: q } = nifti(data, slope);
  quantised[key] = q;
  write(`api/dataset/demo-tensor/viz-file/${key}.nii.gz`, bytes);
}

// WMC bundle JSONs (points layout).
BUNDLES.forEach((bundle, i) => write(`data/tracts/${i + 1}.json`, JSON.stringify({ name: bundle.name, color: bundle.color, coords: bundle.streamlines })));

// Reference profiles as a brainlife App would write them, with a little disagreement,
// under names that differ in case and spacing from the WMC (matched loosely).
const rows = ['subjectID,structureID,nodeID,fa,md'];
for (const bundle of BUNDLES) {
  const positions = Float32Array.from(bundle.streamlines.flat(2));
  const columns = {};
  for (const key of ['fa', 'md']) {
    const values = sampleMap({ dims, affine, data: quantised[key] }, positions);
    let at = 0;
    const perLine = bundle.streamlines.map(line => values.subarray(at, (at += line.length)));
    columns[key] = computeProfile(bundle.streamlines, perLine).mean;
  }
  const name = bundle.name.replace(/ /g, '_');
  for (let n = 0; n < 100; n++) {
    const wobble = 1 + 0.03 * Math.sin(n / 7 + bundle.phase);
    rows.push(`sub-demo,${name},${n + 1},${(columns.fa[n] * wobble).toFixed(4)},${(columns.md[n] * wobble).toExponential(4)}`);
  }
}
write('api/dataset/demo-tm/viz-file/tractmeasures.csv', rows.join('\n') + '\n');

// Fake warehouse API. python3 -m http.server redirects /demo/api/dataset?... to
// /demo/api/dataset/?... (query kept) and serves that folder's index.html, so one JSON
// file answers both dataset queries: the WMC first (findSiblings reads datasets[0] for
// the _id query), then its siblings (the WMC's own datatype is not in the list and drops out).
const meta = { subject: 'sub-demo', session: '1' };
write('api/dataset/index.html', JSON.stringify({ datasets: [
  { _id: 'demo-wmc', project: 'demo-project', datatype: 'dt-wmc', meta, create_date: '2026-11-01T00:00:00Z' },
  { _id: 'demo-tensor', project: 'demo-project', datatype: 'dt-tensor', datatype_tags: [], storage: 's3fs', meta, create_date: '2026-11-02T00:00:00Z' },
  { _id: 'demo-tensor-old', project: 'demo-project', datatype: 'dt-tensor', datatype_tags: ['dipy'], storage: 'osiris', meta, create_date: '2026-10-01T00:00:00Z' },
  { _id: 'demo-tm', project: 'demo-project', datatype: 'dt-tm', datatype_tags: ['profile'], storage: 's3fs', meta, create_date: '2026-11-03T00:00:00Z' },
] }, null, 1));
write('api/datatype/index.html', JSON.stringify({ datatypes: [
  { _id: 'dt-tensor', name: 'neuro/tensor' }, { _id: 'dt-tm', name: 'neuro/tractmeasures' },
] }));
console.log('demo data written');
