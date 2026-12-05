// Builds the viewer config for a WMC dataset from tracts/tracts.json (as warehouse's tract-manifest.js does).
// Used by real.html in the browser and by the unit tests in Node.

export const API = '/api/warehouse';
export const tractUrl = (datasetId, filename, api = API) => `${api}/dataset/${datasetId}/viz-file/tracts/${filename}`;

// Entries of tracts.json (an array, or an object holding one) -> viewer tracts. Entries without a filename are dropped.
export function buildTractsConfig(datasetId, manifest, api = API) {
  const list = Array.isArray(manifest) ? manifest : (manifest?.tracts ?? []);
  const tracts = list.filter(t => t?.filename).map(t => ({
    name: t.name ?? t.filename.replace(/\.json$/, ''),
    color: t.color ?? [0.5, 0.5, 0.5],
    filename: t.filename,
    url: tractUrl(datasetId, t.filename, api),
  }));
  return { tracts, dataset_id: datasetId, api };
}

// Fallback when tracts.json is missing: every tracts/*.json in a viz-list result.
export function tractsFromVizList(datasetId, listing, api = API) {
  const files = (listing?.files ?? []).map(f => (typeof f === 'string' ? f : f.filename ?? f.name ?? f.path)).filter(Boolean);
  const manifest = files.flatMap(f => {
    const m = /^tracts\/([^/]+\.json)$/.exec(f);
    return m && m[1] !== 'tracts.json' ? [{ filename: m[1] }] : [];
  });
  return buildTractsConfig(datasetId, manifest, api);
}

export async function discoverConfig(datasetId, fetchImpl = fetch, api = API) {
  const ds = await fetchImpl(`${api}/dataset?find=${encodeURIComponent(JSON.stringify({ _id: datasetId }))}`);
  if (!ds.ok) throw new Error(`dataset lookup failed: ${ds.status}`);
  if (!(await ds.json()).datasets?.length) throw new Error(`dataset ${datasetId} not found (or not visible to this token)`);
  const res = await fetchImpl(`${api}/dataset/${datasetId}/viz-file/tracts/tracts.json`);
  if (res.ok) return buildTractsConfig(datasetId, await res.json(), api);
  if (res.status !== 404) throw new Error(`tracts.json failed: ${res.status}`);
  const list = await fetchImpl(`${api}/dataset/${datasetId}/viz-list`);
  if (!list.ok) throw new Error(`viz-list failed: ${list.status}`);
  return tractsFromVizList(datasetId, await list.json(), api);
}
