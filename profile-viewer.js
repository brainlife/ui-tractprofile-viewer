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

// Reference profiles of one profile dataset: { [tract]: { [measure]: number[] } }. A
// tractmeasures CSV holding several subjects is narrowed to the WMC's subject.
async function readProfileDataset(entry, subject) {
  if (entry.datatype === 'neuro/tractmeasures') return parseTractmeasures(await (await fetchOk(entry.fileUrl('tractmeasures.csv'))).text(), { subject });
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
  // Samples are sliced per bundle by vertex range: if the bundles and the TRX disagree,
  // every profile would be wrong, so there are none (fail closed).
  if ((ranges.at(-1)?.[1] ?? 0) !== vertexCount) {
    console.error(`WMC bundles hold ${ranges.at(-1)?.[1]} points, the TRX ${vertexCount}`);
    setStatus('profiles', 'Profiles unavailable: tract data mismatch');
    ui.select.replaceChildren(Object.assign(new Option('Profiles unavailable', ''), { disabled: true }));
    ui.select.disabled = true;
    ui.panel.hidden = true;
    nv.resize();
    return viewer;
  }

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
    const id = entry.datasetId;
    if (!profileTables.has(id)) {
      profileTables.set(id, readProfileDataset(entry, siblings.subject));
      profileTables.get(id).catch(() => profileTables.delete(id));   // a failed read can be retried
    }
    return profileTables.get(id);
  }

  // Reference lines from the newest available profile dataset with a column for this key:
  // { lines, entry }, or { lines: null, failed } when none was found (failed: a dataset
  // could not be read). A lookup that failed is not cached, so a later one retries.
  function referencesFor(key) {
    if (!references.has(key)) {
      const lookup = (async () => {
        let failed = false;
        for (const entry of profiles) {
          if (!entry.available) continue;
          let table;
          try { table = await profileTable(entry); } catch (error) {
            console.error('Unable to read the tract-profile dataset:', error);
            failed = true;
            continue;
          }
          const lines = {};
          for (const [tract, measures] of Object.entries(table)) {
            const values = measureFor(measures, key);
            if (values?.some(Number.isFinite)) lines[tract] = values;
          }
          if (Object.keys(lines).length) return { lines, entry, failed };
        }
        return { lines: null, failed };
      })();
      references.set(key, lookup);
      lookup.then(result => { if (result.failed && !result.lines && references.get(key) === lookup) references.delete(key); });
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
    const { map, sample } = active;
    const refs = active.refs?.lines ? active.refs : null;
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
    const shownRefs = refs && series.some(s => s.reference);
    const differing = series.filter(s => referenceMismatch(s.mean, s.reference)).map(s => s.name);
    const warning = differing.length
      ? `Computed ${MAP_LABELS[map.key] ?? map.key} profiles differ from ${profileLabel(refs.entry)} for: ${differing.join(', ')} \u2014 the map may come from a different pipeline.`
      : '';
    // The figure explains itself: the dashed line's dataset in the legend, the mismatch as a note.
    svgMarkup = renderProfilePlot({
      series, layout, yLabel: yLabelFor(map.key), xLabels, width, height,
      referenceLabel: shownRefs ? profileLabel(refs.entry) : '', note: warning,
    });
    ui.plot.innerHTML = svgMarkup;
    ui.note.textContent = shownRefs ? `Dashed: ${profileLabel(refs.entry)}` : '';
    ui.warning.textContent = warning;
    setDownloads(series.length > 0);
  }

  // Everything that awaits (samples, reference lines, the tract rebuild) is done first; the
  // plot, the space warning and the file name then switch to the new map in one step, and
  // downloads come back only once the brain shows the new colouring.
  let shownScalar = null;   // the scalar this viewer last added to the mesh
  // Colour the brain by a map, replacing the scalar added before; resolves after the rebuild.
  function showScalar(map, sample) {
    const name = scalarName(map);
    const replace = shownScalar && shownScalar !== name ? [shownScalar] : [];
    shownScalar = name;
    return controls.addScalar(mesh, name, sample.values, { calMin: sample.range[0], calMax: sample.range[1], colormap: 'inferno', replace });
  }
  async function selectMap(id) {
    const map = maps.find(m => idOf(m) === id);
    if (!map?.available) return;
    const mine = ++request;
    const label = mapOptionLabel(map);
    loading = true;
    setDownloads(false);
    setStatus('map', `Loading ${label}\u2026`);
    let sample, refs;
    try {
      sample = await samplesFor(map);
      refs = await referencesFor(map.key);
    } catch (error) {
      if (mine !== request) return;
      console.error(`Unable to load ${label}:`, error);
      setStatus('map', `Could not load ${label}: ${error.message}`);
      if (active) {
        // Keep the map on show: its colouring, its plot, and the menu pointing at it. (A
        // superseded request may have recoloured the brain already: colour it back.)
        ui.select.value = idOf(active.map);
        if (shownScalar !== scalarName(active.map)) await showScalar(active.map, active.sample);
        if (mine !== request) return;
      } else {
        setStatus('space', '');
      }
      loading = false;
      replot();
      return;
    }
    if (mine !== request) return;
    setStatus('map', '');
    setStatus('reference', refs.failed && !refs.lines ? 'The tract-profile dataset could not be read' : '');
    await showScalar(map, sample);
    if (mine !== request) return;
    loading = false;
    setStatus('space', sample.outside.length ? `${label} may not be in the same space as the tracts: ${sample.outside.join(', ')}` : '');
    active = { map, sample, refs };
    replot();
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
      // A tract rebuild in progress (a group tick) ends with a re-plot: wait for both, so
      // the figure pairs the brain and the plot of the same state.
      await controls.idle();
      if (!svgMarkup || !active) return;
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
