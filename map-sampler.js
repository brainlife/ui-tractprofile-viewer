// Microstructure maps (FA, MD, NODDI...) for the tract profile viewer.
// readNifti reads a NIfTI-1 volume (plain or gzipped) into a Float32Array with its
// voxel-to-mm affine; sampleMap reads it at world RAS mm points (trilinear), so the
// tracts can be coloured and profiled by the map.

const READERS = {
  2: ['getUint8', 1], 4: ['getInt16', 2], 8: ['getInt32', 4], 16: ['getFloat32', 4], 64: ['getFloat64', 8],
};

async function gunzip(buffer) {
  const stream = new Response(buffer).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

// qform quaternion (b, c, d), offsets and pixdim -> row-major 4x4 (NIfTI-1 method 2).
function qformAffine(view, little) {
  const f = offset => view.getFloat32(offset, little);
  const b = f(256), c = f(260), d = f(264);
  const a = Math.sqrt(Math.max(0, 1 - b * b - c * c - d * d));
  const qfac = f(76) < 0 ? -1 : 1;
  const dx = f(80), dy = f(84), dz = f(88) * qfac;
  const R = [
    [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c)],
    [2 * (b * c + a * d), a * a + c * c - b * b - d * d, 2 * (c * d - a * b)],
    [2 * (b * d - a * c), 2 * (c * d + a * b), a * a + d * d - c * c - b * b],
  ];
  return [
    R[0][0] * dx, R[0][1] * dy, R[0][2] * dz, f(268),
    R[1][0] * dx, R[1][1] * dy, R[1][2] * dz, f(272),
    R[2][0] * dx, R[2][1] * dy, R[2][2] * dz, f(276),
    0, 0, 0, 1,
  ];
}

export async function readNifti(arrayBuffer) {
  let buffer = arrayBuffer;
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b) buffer = await gunzip(buffer);
  if (buffer.byteLength < 348) throw new Error('Not a NIfTI-1 file: too short.');
  const view = new DataView(buffer);
  let little = true;
  if (view.getInt32(0, true) !== 348) {
    if (view.getInt32(0, false) !== 348) throw new Error('Unsupported file: only NIfTI-1 is supported.');
    little = false;
  }
  const dims = [view.getInt16(42, little), view.getInt16(44, little), view.getInt16(46, little)];
  const datatype = view.getInt16(70, little);
  const reader = READERS[datatype];
  if (!reader) throw new Error(`Unsupported NIfTI datatype ${datatype}.`);
  const [method, size] = reader;
  const voxOffset = Math.round(view.getFloat32(108, little));
  // NIfTI: scl_slope 0 (or not finite) means no scaling at all, intercept included.
  const rawSlope = view.getFloat32(112, little), rawInter = view.getFloat32(116, little);
  const scaled = rawSlope !== 0 && Number.isFinite(rawSlope);
  const slope = scaled ? rawSlope : 1;
  const inter = scaled && Number.isFinite(rawInter) ? rawInter : 0;
  const count = dims[0] * dims[1] * dims[2];
  if (voxOffset + count * size > buffer.byteLength) throw new Error('NIfTI data is truncated.');
  const data = new Float32Array(count);
  for (let i = 0; i < count; i++) data[i] = view[method](voxOffset + i * size, little) * slope + inter;

  let affine;
  if (view.getInt16(254, little) > 0) {
    affine = [];
    for (let i = 0; i < 12; i++) affine.push(view.getFloat32(280 + i * 4, little));
    affine.push(0, 0, 0, 1);
  } else if (view.getInt16(252, little) > 0) {
    affine = qformAffine(view, little);
  } else {
    const p = i => view.getFloat32(80 + i * 4, little) || 1;
    affine = [p(0), 0, 0, 0, 0, p(1), 0, 0, 0, 0, p(2), 0, 0, 0, 0, 1];
  }
  return { dims, affine, data };
}

function invert3x4(m) {
  const [a, b, c, tx, d, e, f, ty, g, h, i, tz] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det) throw new Error('NIfTI affine is not invertible.');
  const r = [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
  return [
    r[0], r[1], r[2], -(r[0] * tx + r[1] * ty + r[2] * tz),
    r[3], r[4], r[5], -(r[3] * tx + r[4] * ty + r[5] * tz),
    r[6], r[7], r[8], -(r[6] * tx + r[7] * ty + r[8] * tz),
  ];
}

// Trilinear sample of the map at each xyz mm point; NaN outside the volume.
export function sampleMap(nifti, positions) {
  const { dims: [nx, ny, nz], data } = nifti;
  const m = invert3x4(nifti.affine);
  const n = positions.length / 3;
  const out = new Float32Array(n);
  const eps = 1e-4;
  for (let p = 0; p < n; p++) {
    const x = positions[p * 3], y = positions[p * 3 + 1], z = positions[p * 3 + 2];
    const u = m[0] * x + m[1] * y + m[2] * z + m[3];
    const v = m[4] * x + m[5] * y + m[6] * z + m[7];
    const w = m[8] * x + m[9] * y + m[10] * z + m[11];
    if (!(u >= -eps && v >= -eps && w >= -eps && u <= nx - 1 + eps && v <= ny - 1 + eps && w <= nz - 1 + eps)) { out[p] = NaN; continue; }
    const i0 = Math.min(Math.max(Math.floor(u), 0), Math.max(nx - 2, 0)), fu = Math.min(Math.max(u - i0, 0), 1);
    const j0 = Math.min(Math.max(Math.floor(v), 0), Math.max(ny - 2, 0)), fv = Math.min(Math.max(v - j0, 0), 1);
    const k0 = Math.min(Math.max(Math.floor(w), 0), Math.max(nz - 2, 0)), fw = Math.min(Math.max(w - k0, 0), 1);
    const i1 = Math.min(i0 + 1, nx - 1), j1 = Math.min(j0 + 1, ny - 1), k1 = Math.min(k0 + 1, nz - 1);
    const at = (i, j, k) => data[i + nx * (j + ny * k)];
    const c00 = at(i0, j0, k0) * (1 - fu) + at(i1, j0, k0) * fu;
    const c10 = at(i0, j1, k0) * (1 - fu) + at(i1, j1, k0) * fu;
    const c01 = at(i0, j0, k1) * (1 - fu) + at(i1, j0, k1) * fu;
    const c11 = at(i0, j1, k1) * (1 - fu) + at(i1, j1, k1) * fu;
    out[p] = (c00 * (1 - fv) + c10 * fv) * (1 - fw) + (c01 * (1 - fv) + c11 * fv) * fw;
  }
  return out;
}

// [low, high] percentiles (linear interpolation) of the finite values; NaN and ±Infinity
// ignored. The finite values go into a Float32Array for the native numeric sort.
export function percentileRange(values, lo = 2, hi = 98) {
  const finite = new Float32Array(values.length);
  let n = 0;
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (Number.isFinite(v)) finite[n++] = v; }
  if (!n) return [NaN, NaN];
  const sorted = finite.subarray(0, n).sort();
  const at = pct => {
    const pos = Math.min(Math.max(pct, 0), 100) / 100 * (sorted.length - 1);
    const i = Math.floor(pos);
    return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (pos - i);
  };
  return [at(lo), at(hi)];
}

// Share of values that are NaN or 0 (a map in the wrong space is mostly outside the brain).
export function outsideFraction(values) {
  if (!values.length) return 0;
  let outside = 0;
  for (const v of values) if (Number.isNaN(v) || v === 0) outside++;
  return outside / values.length;
}
