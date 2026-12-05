// Find the subject's other datasets (maps and tract profiles) next to a WMC dataset,
// through the brainlife warehouse API.

export const MAP_TABLE = { 'neuro/tensor': ['fa', 'md', 'rd', 'ad'], 'neuro/noddi': ['ndi', 'odi', 'isovf'] };
export const MAP_LABELS = { fa: 'FA', md: 'MD', rd: 'RD', ad: 'AD', ndi: 'NDI', odi: 'ODI', isovf: 'ISOVF' };
export const MAP_UNITS = { md: 'mm²/s', rd: 'mm²/s', ad: 'mm²/s' };

const PROFILE_TAGS = ['profile', 'macro_micro'];

// Same check as warehouse's resolveVizSource: only s3fs objects can be streamed.
export const isS3fs = dataset => dataset.storage === 's3fs' || dataset.storage === 's3fs-embargo';

export async function findSiblings({ api, jwt, datasetId, fetchImpl = fetch }) {
  const get = async (path, query) => {
    const qs = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');
    const res = await fetchImpl(`${api}/${path}?${qs}`, { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} });
    if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
    return res.json();
  };
  const at = jwt ? `?at=${jwt}` : '';
  const fileUrl = (id, path) => `${api}/dataset/${id}/viz-file/${path}${at}`;

  const wmc = (await get('dataset', { find: { _id: datasetId } })).datasets?.[0];
  if (!wmc) throw new Error('dataset not found');
  const subject = wmc.meta?.subject;
  const session = wmc.meta?.session;
  const create_date = wmc.create_date;   // the viewer defaults to the map made closest to the WMC
  if (!subject) return { subject, session, create_date, maps: [], profiles: [] };

  const names = [...Object.keys(MAP_TABLE), 'neuro/tractmeasures', 'neuro/tractprofile'];
  const datatypes = (await get('datatype', { find: { name: { $in: names } }, select: 'name' })).datatypes ?? [];
  const nameById = new Map(datatypes.map(d => [String(d._id), d.name]));

  const { datasets = [] } = await get('dataset', {
    find: { project: wmc.project, 'meta.subject': subject, datatype: { $in: [...nameById.keys()] }, removed: false },
    limit: 200,
  });
  const same = datasets.filter(d => !d.removed && (!session || d.meta?.session === session));

  // One entry per dataset per key, newest dataset first.
  const byNewest = (a, b) => new Date(b.create_date) - new Date(a.create_date);
  const maps = [];
  for (const [datatype, keys] of Object.entries(MAP_TABLE)) {
    const candidates = same.filter(d => nameById.get(String(d.datatype)) === datatype).sort(byNewest);
    for (const key of keys) {
      for (const d of candidates) {
        maps.push({
          key, label: MAP_LABELS[key], datasetId: d._id, tags: d.datatype_tags ?? [], create_date: d.create_date,
          available: isS3fs(d), url: fileUrl(d._id, `${key}.nii.gz`),
        });
      }
    }
  }

  const profiles = same.flatMap(d => {
    const datatype = nameById.get(String(d.datatype));
    const tags = d.datatype_tags ?? [];
    const isProfile = datatype === 'neuro/tractprofile' ||
      (datatype === 'neuro/tractmeasures' && tags.some(t => PROFILE_TAGS.includes(t)));
    if (!isProfile) return [];
    return [{
      datasetId: d._id, datatype, tags, available: isS3fs(d), create_date: d.create_date,
      listUrl: `${api}/dataset/${d._id}/viz-list${at}`,
      fileUrl: path => fileUrl(d._id, path),
    }];
  });

  profiles.sort((a, b) => new Date(b.create_date) - new Date(a.create_date));
  return { subject, session, create_date, maps, profiles };
}
