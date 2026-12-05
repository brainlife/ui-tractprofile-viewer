// Tract-profile viewer: the WMC viewer plus a Map menu, AFQ-style profiles of the visible
// tracts beside the brain, and PNG/SVG figure downloads.
//
// One set of samples per map: the map is sampled once at every TRX vertex (the bundles'
// streamlines in order), the same values colour the brain and, sliced per bundle, feed
// computeProfile, so the plot and the colouring never disagree.

import { bannerLine, startWmcViewer } from './tract-viewer.js';
import { groupFileName } from './wmc.js';
import { bundlePalette } from './tract-controls.js';
import { findSiblings, MAP_LABELS, MAP_UNITS } from './siblings.js';
import { outsideFraction, percentileRange, readNifti, sampleMap } from './map-sampler.js';
import { computeProfile } from './profile.js';
import { parseTractmeasures, parseTractprofileFile, referenceLine } from './tractmeasures.js';
import { renderProfilePlot } from './plot.js';
import { exportFigure } from './export.js';

const OUTSIDE_LIMIT = 0.2;   // spec: warn when over 20% of a tract's samples are outside or zero

const day = date => (date ? String(date).slice(0, 10) : '');
const tagged = (name, tags) => (tags?.length ? `${name} (${tags.join(', ')})` : name);
// The brain's scalar name ("FA (fsl)"); menu labels add the dataset's creation date, since
// a subject can have many map datasets with the same tags ("FA (fsl) · 2021-09-24").
export const scalarName = map => tagged(map.label, map.tags);
export const mapOptionLabel = map => scalarName(map) + (map.create_date ? ` \u00b7 ${day(map.create_date)}` : '');
export const profileLabel = entry => tagged(entry.datatype, entry.tags) + (entry.create_date ? ` \u00b7 ${day(entry.create_date)}` : '');

// The map loaded at start: of the first key's available datasets, the one created closest
// to the WMC (the same pipeline run, most likely); ties, or no WMC date, go to the newest.
export function defaultMap(maps, wmcDate) {
  const available = maps.filter(map => map.available);
  const candidates = available.filter(map => map.key === available[0]?.key);
  const time = date => new Date(date).getTime();
  const target = time(wmcDate);
  let best;
  for (const map of candidates) {
    if (!best) { best = map; continue; }
    const gap = Number.isFinite(target) ? Math.abs(time(map.create_date) - target) : 0;
    const bestGap = Number.isFinite(target) ? Math.abs(time(best.create_date) - target) : 0;
    if (gap < bestGap || (gap === bestGap && time(map.create_date) > time(best.create_date))) best = map;
  }
  return best;
}

// A computed profile disagrees with its reference when their mean absolute gap, over nodes
// where both are finite, exceeds a tenth of the reference's range.
export function referenceMismatch(mean, reference) {
  if (!reference) return false;
  const finite = reference.filter(Number.isFinite);
  if (!finite.length) return false;
  const range = Math.max(...finite) - Math.min(...finite);
  let sum = 0, n = 0;
  for (let i = 0; i < reference.length; i++) {
    if (Number.isFinite(mean[i]) && Number.isFinite(reference[i])) { sum += Math.abs(mean[i] - reference[i]); n++; }
  }
  return n > 0 && sum / n > 0.1 * range;
}
export const yLabelFor = key => (MAP_UNITS[key] ? `${MAP_LABELS[key]} (${MAP_UNITS[key]})` : MAP_LABELS[key] ?? key);
export const figureFilename = (subject, key, ext) => `${subject || 'tracts'}_${MAP_LABELS[key] ?? key}_tractprofiles.${ext}`;

// [start, end) vertex range of each bundle in the TRX built from them.
export function vertexRanges(bundles) {
  let at = 0;
  return bundles.map(bundle => {
    const start = at;
    for (const line of bundle.streamlines) at += line.length;
    return [start, at];
  });
}

// One view of the per-vertex samples per streamline, from vertex `start`.
export function streamlineValues(streamlines, values, start) {
  let at = start;
  return streamlines.map(line => values.subarray(at, (at += line.length)));
}

// CSV tract names to a WMC bundle name: exact, then ignoring case, spaces and underscores.
const looseName = name => String(name).toLowerCase().replace(/[\s_]/g, '');
export function matchTract(names, name) {
  if (names.includes(name)) return name;
  return names.find(candidate => looseName(candidate) === looseName(name));
}

export function measureFor(measures, key) {
  const column = Object.keys(measures).find(name => name.toLowerCase() === key.toLowerCase());
  return column === undefined ? undefined : measures[column];
}

const byId = id => document.getElementById(id);

// Landscape plots: 3:2 for Combined, and 3:2 panels for One per tract with the grid growing
// downward (plot.js lays panels out in ceil(sqrt(n)) columns, with a 24 px left margin and
// a 22 px axis title row).
export function plotHeight(width, layout, count) {
  if (layout !== 'multiples' || count < 2) return Math.round(width * 2 / 3);
  const cols = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / cols);
  return Math.round(rows * ((width - 24) / cols) * 2 / 3 + 22);
}

async function fetchOk(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

// Reference profiles of one profile dataset: { [tract]: { [measure]: number[] } }.
async function readProfileDataset(entry) {
  if (entry.datatype === 'neuro/tractmeasures') return parseTractmeasures(await (await fetchOk(entry.fileUrl('tractmeasures.csv'))).text());
  const { files = [] } = await (await fetchOk(entry.listUrl)).json();
  const table = {};
  for (const { name } of files) {
    const match = /(?:^|\/)profiles\/([^/]+)\.csv$/.exec(name);
    if (!match) continue;
    table[match[1]] = parseTractprofileFile(match[1], await (await fetchOk(entry.fileUrl(name))).text());
  }
  return table;
}

function setStatus(key, text) {
  if (text) bannerLine(key).textContent = text;
  else document.querySelector(`#tractBanner [data-line="${key}"]`)?.remove();
}

export async function startProfileViewer(nv, meshLoader, config) {
  const viewer = await startWmcViewer(nv, meshLoader, config);
  if (!viewer?.mesh?.trx) return viewer;
  const { mesh, controls, bundles, groupColors } = viewer;
  // The brain beside a plot reads best as one 3D view (index.js starts tracts on slices + 3D).
  const view = byId('sliceType');
  view.value = '3d';
  view.dispatchEvent(new Event('change'));
  let jwt = null;
  try { jwt = localStorage.getItem('jwt'); } catch { /* storage blocked: public data only */ }
  const api = config.api ?? '/api/warehouse';

  const ui = {
    controls: byId('profileControls'), select: byId('mapSelect'), layout: byId('plotLayout'),
    png: byId('downloadPng'), svg: byId('downloadSvg'), panel: byId('profilePanel'), plot: byId('profilePlot'), note: byId('profileNote'),
    warning: byId('profileWarning'),
  };
  ui.controls.hidden = false;
  // Downloads stay off while a map loads, so a figure never pairs one map's brain with another's plot.
  let loading = false;
  const setDownloads = enabled => { ui.png.disabled = ui.svg.disabled = !enabled || loading; };
  setDownloads(false);

  // Group names and colours exactly as the group list shows them.
  const groupNames = Object.keys(mesh.trx.groups);
  const palette = bundlePalette(groupNames, groupColors);
  const bundleOfGroup = new Map(bundles.map((bundle, i) => [groupFileName(bundle.name), i]));
  const ranges = vertexRanges(bundles);
  const vertexCount = mesh.trx.vertices.length / 3;
  if (ranges.at(-1)?.[1] !== vertexCount) console.error(`WMC bundles hold ${ranges.at(-1)?.[1]} points, the TRX ${vertexCount}`);

  let siblings = { subject: undefined, maps: [], profiles: [] }, lookupFailed = false;
  try {
    siblings = await findSiblings({ api, jwt, datasetId: config.dataset_id });
  } catch (error) {
    console.error('Unable to find the subject\'s maps:', error);
    setStatus('map', `Maps are unavailable: ${error.message}`);
    lookupFailed = true;
  }
  const { maps, profiles } = siblings;
  const idOf = map => `${map.datasetId}:${map.key}`;

  ui.select.replaceChildren();
  for (const map of maps) {
    const option = new Option(mapOptionLabel(map) + (map.available ? '' : ' — not available here (storage)'), idOf(map));
    option.disabled = !map.available;
    ui.select.add(option);
  }
  if (!maps.length) ui.select.add(Object.assign(new Option(lookupFailed ? 'Maps unavailable' : 'No maps found for this subject', ''), { disabled: true }));
  ui.select.disabled = !maps.length;
  const firstAvailable = defaultMap(maps, siblings.create_date);
  ui.panel.hidden = !firstAvailable;
  // A big WMC starts with a few tracts, so the brain and the plot stay readable.
  if (groupNames.length > 4) await controls.setVisibleGroups(groupNames.slice(0, 4));
  nv.resize();

  // Caches: samples per map dataset+key, profiles per map+tract, profile datasets and
  // reference lines per map key. Promises, so a second request waits for the first.
  const samples = new Map(), computed = new Map(), profileTables = new Map(), references = new Map();

  function samplesFor(map) {
    const id = idOf(map);
    if (!samples.has(id)) {
      samples.set(id, (async () => {
        const nifti = await readNifti(await (await fetchOk(map.url)).arrayBuffer());
        const values = sampleMap(nifti, mesh.trx.vertices);
        const [low, high] = percentileRange(values, 2, 98);
        const outside = bundles.filter((bundle, i) => outsideFraction(values.subarray(...ranges[i])) > OUTSIDE_LIMIT).map(bundle => bundle.name);
        return { values, range: Number.isFinite(low) && Number.isFinite(high) ? [low, high] : [0, 1], outside };
      })());
      samples.get(id).catch(() => samples.delete(id));   // a failed load can be retried
    }
    return samples.get(id);
  }

  function profileTable(entry) {
    if (!profileTables.has(entry.datasetId)) profileTables.set(entry.datasetId, readProfileDataset(entry));
    return profileTables.get(entry.datasetId);
  }

  // Reference lines from the newest available profile dataset with a column for this key.
  function referencesFor(key) {
    if (!references.has(key)) {
      references.set(key, (async () => {
        for (const entry of profiles) {
          if (!entry.available) continue;
          let table;
          try { table = await profileTable(entry); } catch (error) {
            console.error('Unable to read the tract-profile dataset:', error);
            setStatus('reference', 'The tract-profile dataset could not be read');
            continue;
          }
          const lines = {};
          for (const [tract, measures] of Object.entries(table)) {
            const values = measureFor(measures, key);
            if (values?.some(Number.isFinite)) lines[tract] = values;
          }
          if (Object.keys(lines).length) return { lines, entry };
        }
        return null;
      })());
    }
    return references.get(key);
  }

  function profileOf(map, index, values) {
    const id = `${idOf(map)}:${bundles[index].name}`;
    if (!computed.has(id)) {
      const { streamlines } = bundles[index];
      computed.set(id, computeProfile(streamlines, streamlineValues(streamlines, values, ranges[index][0])));
    }
    return computed.get(id);
  }

  let active = null;        // { map, sample, refs } of the map on show
  let layout = 'combined';
  let svgMarkup = '';
  let request = 0;

  function replot() {
    if (!active) {
      ui.plot.replaceChildren();
      ui.note.textContent = '';
      ui.warning.textContent = '';
      svgMarkup = '';
      setDownloads(false);
      return;
    }
    const { map, sample, refs } = active;
    const visible = new Set(controls.visibleGroups());
    const refNames = refs ? Object.keys(refs.lines) : [];
    const series = [];
    groupNames.forEach((group, g) => {
      const index = bundleOfGroup.get(group);
      if (!visible.has(group) || index === undefined) return;
      const profile = profileOf(map, index, sample.values);
      const ref = matchTract(refNames, bundles[index].name);
      series.push({
        name: bundles[index].name, color: palette[g].slice(0, 3), mean: profile.mean, sd: profile.sd,
        reference: ref === undefined ? undefined : referenceLine(refs.lines[ref], profile.mean),
        axisLabels: profile.axisLabels,
      });
    });
    // End labels only when every plotted tract runs along the same axis.
    const ends = series[0]?.axisLabels ?? ['', ''];
    const xLabels = series.every(s => s.axisLabels.join() === ends.join()) ? ends : ['', ''];
    const width = Math.max(320, Math.floor(ui.plot.clientWidth) || 520);
    const height = plotHeight(width, layout, series.length);
    svgMarkup = renderProfilePlot({ series, layout, yLabel: yLabelFor(map.key), xLabels, width, height });
    ui.plot.innerHTML = svgMarkup;
    const shownRefs = refs && series.some(s => s.reference);
    ui.note.textContent = shownRefs ? `Dashed: ${profileLabel(refs.entry)}` : '';
    const differing = series.filter(s => referenceMismatch(s.mean, s.reference)).map(s => s.name);
    ui.warning.textContent = differing.length
      ? `Computed ${MAP_LABELS[map.key] ?? map.key} profiles differ from ${profileLabel(refs.entry)} for: ${differing.join(', ')} \u2014 the map may come from a different pipeline.`
      : '';
    setDownloads(series.length > 0);
  }

  // Everything that awaits (samples, reference lines) is done first; the colouring, the
  // plot, the space warning and the file name then switch to the new map in one step.
  async function selectMap(id) {
    const map = maps.find(m => idOf(m) === id);
    if (!map?.available) return;
    const mine = ++request;
    const label = mapOptionLabel(map);
    loading = true;
    setDownloads(false);
    setStatus('map', `Loading ${label}\u2026`);
    try {
      const sample = await samplesFor(map);
      const refs = await referencesFor(map.key);
      if (mine !== request) return;
      loading = false;
      setStatus('map', '');
      void controls.addScalar(mesh, scalarName(map), sample.values, { calMin: sample.range[0], calMax: sample.range[1], colormap: 'inferno' });
      setStatus('space', sample.outside.length ? `${label} may not be in the same space as the tracts: ${sample.outside.join(', ')}` : '');
      active = { map, sample, refs };
      replot();
    } catch (error) {
      if (mine !== request) return;
      loading = false;
      console.error(`Unable to load ${label}:`, error);
      setStatus('map', `Could not load ${label}: ${error.message}`);
      setStatus('space', '');
      active = null;
      replot();
    }
  }

  ui.select.addEventListener('change', () => selectMap(ui.select.value));
  controls.onChange(replot);
  for (const button of ui.layout.querySelectorAll('button[data-layout]')) {
    button.addEventListener('click', () => {
      layout = button.dataset.layout;
      for (const other of ui.layout.querySelectorAll('button[data-layout]')) other.setAttribute('aria-pressed', String(other === button));
      replot();
    });
  }
  let resizeFrame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { if (active) replot(); });
  }).observe(ui.plot);

  const download = format => async () => {
    if (!svgMarkup || !active) return;
    setDownloads(false);
    try {
      await exportFigure({ nv, svgMarkup, format, scale: 3, filename: figureFilename(siblings.subject, active.map.key, format) });
      setStatus('export', '');
    } catch (error) {
      console.error('Unable to export the figure:', error);
      setStatus('export', `Could not export the figure: ${error.message}`);
    } finally {
      setDownloads(Boolean(svgMarkup));
    }
  };
  ui.png.addEventListener('click', download('png'));
  ui.svg.addEventListener('click', download('svg'));

  if (firstAvailable) {
    ui.select.value = idOf(firstAvailable);
    await selectMap(idOf(firstAvailable));
  }
  return { ...viewer, siblings, selectMap };
}
