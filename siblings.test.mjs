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
  const f = fake({ subject: '01' });
  const r = await run(f);
  assert.deepEqual(r.maps.filter(m => m.key === 'fa').map(m => m.datasetId).sort(), ['t1', 't2']);
  assert.equal(r.session, undefined);
  const find = JSON.parse(decodeURIComponent(f.calls[2].url).match(/find=(\{.*?\})&limit/)[1]);
  assert.equal(find.project, 'P');
  assert.equal(find['meta.subject'], '01');
  assert.equal(find.removed, false);
});

test('lists every map dataset, newest first', async () => {
  const more = [
    ds('a', 'dt-tensor', { datatype_tags: ['old'], create_date: '2026-01-01' }),
    ds('b', 'dt-tensor', { datatype_tags: ['new'], create_date: '2026-02-01' }),
  ];
  const r = await run(fake({ subject: '01', session: '1' }, more));
  const fa = r.maps.filter(m => m.key === 'fa');
  assert.deepEqual(fa.map(m => m.datasetId), ['b', 'a']);
  assert.deepEqual(fa.map(m => m.tags), [['new'], ['old']]);
});

test('profiles are newest first', async () => {
  const more = [
    ds('o', 'dt-tm', { datatype_tags: ['profile'], create_date: '2026-01-01' }),
    ds('n', 'dt-tp', { create_date: '2026-03-01' }),
  ];
  const r = await run(fake({ subject: '01', session: '1' }, more));
  assert.deepEqual(r.profiles.map(p => p.datasetId), ['n', 'o']);
});

test('no subject on the WMC: nothing is queried', async () => {
  const f = fake({ session: '1' });
  const r = await run(f);
  assert.deepEqual(r.maps, []);
  assert.deepEqual(r.profiles, []);
  assert.equal(f.calls.length, 1);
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

test('without a token sends no Authorization header and no at= (a proxy adds both)', async () => {
  const f = fake({ subject: '01', session: '1' });
  const r = await run(f, { jwt: null });
  assert.ok(f.calls.every(c => !c.opts.headers?.Authorization));
  assert.equal(r.profiles.length, 1);
  const p = r.profiles[0];
  assert.equal(typeof p.listUrl, 'string');
  assert.ok(!p.listUrl.includes('at='));
  assert.ok(!p.fileUrl('x').includes('at='));
  assert.ok(f.calls.every(c => !c.url.includes('at=')));
});

test('returns the WMC create_date, and each map entry its dataset create_date', async () => {
  const f = fake({ subject: '01', session: '1' });
  const fetchImpl = async (url, opts) => {
    const res = await f.fetchImpl(url, opts);
    if (!decodeURIComponent(String(url)).includes('"_id"')) return res;
    const body = await res.json();
    body.datasets[0].create_date = '2021-09-24T10:00:00Z';
    return { ...res, json: async () => body };
  };
  const r = await findSiblings({ api: '/api/warehouse', jwt: 'T', datasetId: 'W', fetchImpl });
  assert.equal(r.create_date, '2021-09-24T10:00:00Z');
  assert.ok(r.maps.length > 0);
  assert.ok(r.maps.every(m => m.create_date === '2026-01-01'));
});
