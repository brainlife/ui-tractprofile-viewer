// Reference tract profiles from brainlife datasets: neuro/tractmeasures (one CSV, rows keyed
// by structureID and nodeID) and the deprecated neuro/tractprofile (one CSV per tract with
// <measure>_mean columns). The plot draws these as a dashed cross-check line.

const ID_COLUMNS = new Set(['subjectid', 'structureid', 'nodeid']);
const SKIP = /^(x|y|z)_coords$|_sd$|_inverse_/i;

function splitLine(line) {
  const cells = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { cells.push(cur); cur = ''; }
    else cur += c;
  }
  cells.push(cur);
  return cells.map((s) => s.trim());
}

function parseCsv(text) {
  const lines = String(text).split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  if (!lines.length) return { header: [], rows: [] };
  return { header: splitLine(lines[0]), rows: lines.slice(1).map(splitLine) };
}

const num = (s) => (s === undefined || s === '' || !Number.isFinite(Number(s)) ? NaN : Number(s));

// Measure columns: [index, key]; `<m>_mean` is read as `<m>`.
function measureColumns(header) {
  const cols = [];
  header.forEach((h, i) => {
    if (ID_COLUMNS.has(h.toLowerCase()) || SKIP.test(h)) return;
    cols.push([i, h.replace(/_mean$/i, '')]);
  });
  return cols;
}

const subjectKey = (s) => String(s).trim().replace(/^sub-/i, '');

// -> { [structureID]: { [measure]: number[] } }, rows sorted by nodeID. With a known
// `subject` and a subjectID column, only that subject's rows ("sub-01" matches "01").
export function parseTractmeasures(csvText, { subject } = {}) {
  const { header, rows } = parseCsv(csvText);
  const lower = header.map((h) => h.toLowerCase());
  const sIdx = lower.indexOf('structureid');
  const nIdx = lower.indexOf('nodeid');
  const subjIdx = lower.indexOf('subjectid');
  if (sIdx < 0 || nIdx < 0) return {};
  const only = subjIdx >= 0 && subject !== undefined && subject !== null && subject !== '' ? subjectKey(subject) : null;
  const cols = measureColumns(header);
  const groups = {};
  rows.forEach((r, order) => {
    const id = r[sIdx];
    if (!id) return;
    if (only !== null && subjectKey(r[subjIdx] ?? '') !== only) return;
    (groups[id] ||= []).push({ node: num(r[nIdx]), order, r });
  });
  const out = {};
  for (const [id, list] of Object.entries(groups)) {
    list.sort((a, b) => (a.node - b.node) || (a.order - b.order));
    out[id] = {};
    for (const [i, key] of cols) out[id][key] = list.map((e) => num(e.r[i]));
  }
  return out;
}

// Deprecated per-tract CSV (the tract name comes from the file name) -> { [measure]: number[] }
export function parseTractprofileFile(name, csvText) {
  const { header, rows } = parseCsv(csvText);
  const out = {};
  for (const [i, key] of measureColumns(header)) out[key] = rows.map((r) => num(r[i]));
  return out;
}

function correlation(a, b) {
  let n = 0, sa = 0, sb = 0;
  for (let i = 0; i < a.length; i++) {
    if (Number.isFinite(a[i]) && Number.isFinite(b[i])) { n++; sa += a[i]; sb += b[i]; }
  }
  if (n < 2) return NaN;
  const ma = sa / n, mb = sb / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

// Linear resample to `nodes`, then reversed if that correlates better with computedMean.
export function referenceLine(values, computedMean, nodes = 100) {
  const m = values.length;
  if (!m) return new Array(nodes).fill(NaN);
  const line = new Array(nodes);
  for (let k = 0; k < nodes; k++) {
    const t = nodes === 1 ? 0 : (k * (m - 1)) / (nodes - 1);
    const j = Math.min(Math.floor(t), m - 2);
    if (m === 1) { line[k] = values[0]; continue; }
    const f = t - j;
    line[k] = f === 0 ? values[j] : values[j] * (1 - f) + values[j + 1] * f;
  }
  const rev = [...line].reverse();
  const c = correlation(line, computedMean || []);
  const cr = correlation(rev, computedMean || []);
  return Number.isFinite(cr) && (!Number.isFinite(c) || cr > c) ? rev : line;
}
