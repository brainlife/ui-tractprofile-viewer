import test from 'node:test';
import assert from 'node:assert/strict';
import { findSiblings, isS3fs, MAP_TABLE } from './siblings.js';

const DT = [
  { _id: 'dt-tensor', name: 'neuro/tensor' },
  { _id: 'dt-noddi', name: 'neuro/noddi' },
  { _id: 'dt-tm', name: 'neuro/tractmeasures' },
  { _id: 'dt-tp', name: 'neuro/tractprofile' },
];
const ds = (id, datatype, extra = {}) => ({
  _id: id, project: 'P', datatype, datatype_tags: [], storage: 's3fs', removed: false,
  create_date: '2026-01-01', meta: { subject: '01', session: '1' }, ...extra,
});
const DATASETS = [
  ds('t1', 'dt-tensor'),
  ds('t2', 'dt-tensor', { meta: { subject: '01', session: '2' } }),
  ds('tr', 'dt-tensor', { removed: true }),
  ds('n1', 'dt-noddi', { storage: 'osiris' }),
  ds('p1', 'dt-tm', { datatype_tags: ['profile'] }),
  ds('m1', 'dt-tm', { datatype_tags: ['macro'] }),
];

function fake(wmcMeta, datasets = DATASETS) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const u = decodeURIComponent(String(url));
    let body;
    if (u.includes('/datatype')) body = { datatypes: DT, count: DT.length };
    else if (u.includes('"_id"')) body = { datasets: [{ _id: 'W', project: 'P', meta: wmcMeta }], count: 1 };
    else body = { datasets, count: datasets.length };
    return { ok: true, status: 200, json: async () => body };
  };
  return { fetchImpl, calls };
}
const run = (f, extra = {}) => findSiblings({ api: '/api/warehouse', jwt: 'T', datasetId: 'W', fetchImpl: f.fetchImpl, ...extra });

test('lists only same-subject, same-session, not-removed maps', async () => {
  const r = await run(fake({ subject: '01', session: '1' }));
  assert.deepEqual(r.maps.map(m => m.key), ['fa', 'md', 'rd', 'ad', 'ndi', 'odi', 'isovf']);
  assert.ok(r.maps.slice(0, 4).every(m => m.datasetId === 't1' && m.available));
  assert.ok(r.maps.slice(4).every(m => m.datasetId === 'n1' && !m.available));
  assert.equal(r.maps[0].label, 'FA');
  assert.equal(r.subject, '01');
  assert.equal(r.session, '1');
});

test('includes profile-tagged tractmeasures only', async () => {
  const r = await run(fake({ subject: '01', session: '1' }));
  assert.equal(r.profiles.length, 1);
  assert.equal(r.profiles[0].datasetId, 'p1');
  assert.equal(r.profiles[0].available, true);
  assert.equal(r.profiles[0].fileUrl('a/b.csv'), '/api/warehouse/dataset/p1/viz-file/a/b.csv?at=T');
});

test('sends the token', async () => {
  const f = fake({ subject: '01', session: '1' });
  const r = await run(f);
  assert.equal(f.calls.length, 3);
  for (const c of f.calls) assert.equal(c.opts.headers.Authorization, 'Bearer T');
  assert.ok(r.maps.every(m => m.url.endsWith('?at=T')));
  assert.equal(r.maps[0].url, '/api/warehouse/dataset/t1/viz-file/fa.nii.gz?at=T');
});

test('no session on the WMC', async () => {
  const r = await run(fake({ subject: '01' }));
  assert.ok(r.maps.some(m => m.key === 'fa'));
  assert.equal(r.session, undefined);
});

test('no siblings', async () => {
  const r = await run(fake({ subject: '01', session: '1' }, []));
  assert.deepEqual(r.maps, []);
  assert.deepEqual(r.profiles, []);
});

test('isS3fs follows the warehouse check', () => {
  assert.equal(isS3fs({ storage: 's3fs' }), true);
  assert.equal(isS3fs({ storage: 's3fs-embargo' }), true);
  assert.equal(isS3fs({ storage: 'osiris' }), false);
  assert.ok(MAP_TABLE['neuro/tensor']);
});
