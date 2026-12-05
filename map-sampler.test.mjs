import test from 'node:test';
import assert from 'node:assert/strict';
import { readNifti, sampleMap, percentileRange, outsideFraction } from './map-sampler.js';

const TYPES = { 2: ['writeUInt8', 1], 4: ['writeInt16LE', 2], 8: ['writeInt32LE', 4], 16: ['writeFloatLE', 4], 64: ['writeDoubleLE', 8] };
const IDENTITY = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];

// Minimal NIfTI-1 writer. value(i, j, k) gives each voxel. Returns an ArrayBuffer.
async function niftiBuffer({ dims = [4, 3, 3], value = (i) => i, datatype = 16, sform = IDENTITY, sformCode = 1,
  qform, slope = 0, inter = 0, pixdim = [1, 1, 1], gzip = false } = {}) {
  const [write, size] = TYPES[datatype];
  const [nx, ny, nz] = dims;
  const bytes = Buffer.alloc(352 + nx * ny * nz * size);
  bytes.writeInt32LE(348, 0);
  [3, nx, ny, nz, 1, 1, 1, 1].forEach((v, i) => bytes.writeInt16LE(v, 40 + i * 2));
  bytes.writeInt16LE(datatype, 70); bytes.writeInt16LE(size * 8, 72);
  bytes.writeFloatLE(1, 76);
  pixdim.forEach((v, i) => bytes.writeFloatLE(v, 80 + i * 4));
  bytes.writeFloatLE(352, 108); bytes.writeFloatLE(slope, 112); bytes.writeFloatLE(inter, 116);
  if (qform) {
    bytes.writeInt16LE(qform.code ?? 1, 252);
    [qform.b, qform.c, qform.d, ...qform.offset].forEach((v, i) => bytes.writeFloatLE(v ?? 0, 256 + i * 4));
    if (qform.qfac) bytes.writeFloatLE(qform.qfac, 76);
  }
  bytes.writeInt16LE(sformCode, 254);
  sform.forEach((row, r) => row.forEach((v, c) => bytes.writeFloatLE(v, 280 + r * 16 + c * 4)));
  bytes.write('n+1\0', 344);
  let offset = 352;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, offset += size) bytes[write](value(i, j, k), offset);
  if (!gzip) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}

test('reads dims, sform affine and scaled values', async () => {
  const sform = [[2, 0, 0, -10], [0, 3, 0, 5], [0, 0, 4, 7]];
  for (const gzip of [false, true]) {
    const nii = await readNifti(await niftiBuffer({ sform, slope: 2, inter: 1, datatype: 4, gzip, value: (i, j, k) => i + 10 * j + 100 * k }));
    assert.deepEqual(nii.dims, [4, 3, 3]);
    assert.deepEqual(nii.affine, [2, 0, 0, -10, 0, 3, 0, 5, 0, 0, 4, 7, 0, 0, 0, 1]);
    assert.ok(nii.data instanceof Float32Array);
    assert.equal(nii.data.length, 36);
    assert.equal(nii.data[1 + 4 * 2 + 12 * 1], 2 * (1 + 20 + 100) + 1);
  }
});

test('reads every supported datatype', async () => {
  for (const datatype of [2, 4, 8, 16, 64]) {
    const nii = await readNifti(await niftiBuffer({ datatype, value: (i, j, k) => i + j + k }));
    assert.equal(nii.data[1 + 4 * 2 + 12 * 1], 4, `datatype ${datatype}`);
  }
});

test('falls back to the qform, then to pixdim scaling', async () => {
  // 90 degree rotation about z: quaternion b=c=0, d=sin(45deg), a=cos(45deg)
  const d = Math.SQRT1_2;
  const q = await readNifti(await niftiBuffer({ sformCode: 0, qform: { b: 0, c: 0, d, offset: [10, 20, 30] }, pixdim: [2, 2, 2] }));
  const expected = [0, -2, 0, 10, 2, 0, 0, 20, 0, 0, 2, 30, 0, 0, 0, 1];
  q.affine.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-5, `qform ${i}: ${v}`));
  const p = await readNifti(await niftiBuffer({ sformCode: 0, pixdim: [2, 3, 4] }));
  assert.deepEqual(p.affine, [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 0, 0, 0, 1]);
});

test('rejects NIfTI-2 and unsupported datatypes', async () => {
  const buffer = await niftiBuffer();
  new DataView(buffer).setInt32(0, 540, true);
  await assert.rejects(readNifti(buffer), /NIfTI-1/);
  await assert.rejects(readNifti(await niftiBuffer({ datatype: 16 }).then(b => { new DataView(b).setInt16(70, 512, true); return b; })), /datatype/);
});

test('samples a linear ramp exactly at voxel centres and halfway between', async () => {
  const nii = await readNifti(await niftiBuffer({ value: (i) => i }));
  const out = sampleMap(nii, new Float32Array([1.5, 2, 2, 0, 0, 0, 3, 2, 2, 2.25, 1, 1]));
  assert.deepEqual(Array.from(out), [1.5, 0, 3, 2.25]);
});

test('honours a translated, scaled sform', async () => {
  const sform = [[2, 0, 0, -10], [0, 2, 0, 20], [0, 0, 2, 30]];
  const nii = await readNifti(await niftiBuffer({ sform, value: (i, j, k) => i + 10 * j + 100 * k }));
  // voxel (1.5, 1, 0.5) -> mm (-7, 22, 31)
  const out = sampleMap(nii, new Float32Array([-7, 22, 31]));
  assert.ok(Math.abs(out[0] - (1.5 + 10 + 50)) < 1e-4);
});

test('NaN outside the volume', async () => {
  const nii = await readNifti(await niftiBuffer());
  const out = sampleMap(nii, new Float32Array([-0.1, 0, 0, 3.1, 0, 0, 0, 2.5, 0, 0, 0, 2.1, 0, 0, 0]));
  assert.deepEqual(Array.from(out).map(Number.isNaN), [true, true, true, true, false]);
});

test('percentileRange ignores NaN', () => {
  const values = Array.from({ length: 101 }, (_, i) => i).concat([NaN, NaN]);
  const [lo, hi] = percentileRange(values);
  assert.ok(Math.abs(lo - 2) < 0.01 && Math.abs(hi - 98) < 0.01, `${lo}, ${hi}`);
  assert.deepEqual(percentileRange(new Float32Array([NaN, 5]), 2, 98), [5, 5]);
  assert.ok(percentileRange([NaN]).every(Number.isNaN));
});

test('outsideFraction counts NaN and 0', () => {
  assert.equal(outsideFraction(new Float32Array([NaN, 0, 1, 2])), 0.5);
  assert.equal(outsideFraction([]), 0);
});

test('a zero scl_slope ignores both slope and intercept (NIfTI rule)', async () => {
  const nii = await readNifti(await niftiBuffer({ slope: 0, inter: 5, value: (i) => i }));
  assert.deepEqual(Array.from(nii.data.slice(0, 4)), [0, 1, 2, 3]);
  const scaled = await readNifti(await niftiBuffer({ slope: 2, inter: 5, value: (i) => i }));
  assert.deepEqual(Array.from(scaled.data.slice(0, 4)), [5, 7, 9, 11]);
});

test('percentileRange handles two million values in well under a second', () => {
  const n = 2e6, values = new Float32Array(n);
  for (let i = 0; i < n; i++) values[i] = i % 7 === 0 ? NaN : (i * 7919) % n;
  const start = performance.now();
  const [lo, hi] = percentileRange(values, 2, 98);
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);
  assert.ok(Math.abs(lo - 0.02 * n) / n < 0.01 && Math.abs(hi - 0.98 * n) / n < 0.01, `${lo}, ${hi}`);
  assert.deepEqual(percentileRange([3, Infinity, 1, -Infinity, 2], 0, 100), [1, 3]);
});
