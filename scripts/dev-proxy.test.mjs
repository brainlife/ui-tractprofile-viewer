import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MISSING_TOKEN_HELP, injectHeaders, isAllowedRequest, logLine, readToken, resolveStaticPath, rewriteUrl, sendFile } from './proxy-lib.mjs';
import { buildTractsConfig, discoverConfig, tractsFromVizList } from './real-config.js';

test('rewriteUrl adds at= to viz-file and viz-list', () => {
  assert.equal(rewriteUrl('/api/warehouse/dataset/D/viz-file/tracts/1.json', 'T'), '/api/warehouse/dataset/D/viz-file/tracts/1.json?at=T');
  assert.equal(rewriteUrl('/api/warehouse/dataset/D/viz-list', 'T'), '/api/warehouse/dataset/D/viz-list?at=T');
});
test('rewriteUrl replaces any at= value and keeps other params', () => {
  assert.equal(rewriteUrl('/api/warehouse/dataset/D/viz-file/a.csv?x=1&at=null', 'T'), '/api/warehouse/dataset/D/viz-file/a.csv?x=1&at=T');
});
test('rewriteUrl leaves other paths alone', () => {
  const u = '/api/warehouse/dataset?find=%7B%22_id%22%3A%22D%22%7D&at=keep';
  assert.equal(rewriteUrl(u, 'T'), u);
});
test('injectHeaders sets Authorization and drops host, cookies and encoding', () => {
  const h = injectHeaders({ host: '127.0.0.1:8003', cookie: 'c', authorization: 'Bearer old', accept: 'x', 'accept-encoding': 'br' }, 'T');
  assert.equal(h.authorization, 'Bearer T');
  assert.equal(h.accept, 'x');
  for (const k of ['host', 'cookie', 'accept-encoding']) assert.ok(!(k in h));
});
test('logLine omits the query', () => {
  assert.equal(logLine('GET', '/api/x/viz-file/a?at=SECRET', 200), 'GET /api/x/viz-file/a 200');
});
test('readToken trims, and explains how to create a missing or empty file', () => {
  assert.equal(readToken('/p', () => ' abc\n'), 'abc');
  assert.throws(() => readToken('/p', () => { throw new Error('ENOENT'); }), e => e.message === MISSING_TOKEN_HELP('/p') && e.message.includes('umask 077; pbpaste > ~/.config/brainlife/jwt') && !e.message.includes('! '));
  assert.throws(() => readToken('/p', () => '\n'), /No brainlife token/);
});
test('buildTractsConfig builds urls, names and the api', () => {
  const c = buildTractsConfig('D', [{ name: 'Arc', color: [1, 0, 0], filename: '1.json' }, { name: 'bad' }, { filename: '2.json' }]);
  assert.equal(c.dataset_id, 'D');
  assert.equal(c.api, '/api/warehouse');
  assert.deepEqual(c.tracts, [
    { name: 'Arc', color: [1, 0, 0], filename: '1.json', url: '/api/warehouse/dataset/D/viz-file/tracts/1.json' },
    { name: '2', color: [0.5, 0.5, 0.5], filename: '2.json', url: '/api/warehouse/dataset/D/viz-file/tracts/2.json' },
  ]);
});
test('tractsFromVizList takes tracts/*.json except tracts.json', () => {
  const c = tractsFromVizList('D', { files: [{ filename: 'tracts/tracts.json' }, { filename: 'tracts/7.json' }, { filename: 'tracts/sub/8.json' }, 'tracts/9.json', { filename: 'surfaces/a.vtk' }] });
  assert.deepEqual(c.tracts.map(t => t.filename), ['7.json', '9.json']);
});
test('discoverConfig falls back to viz-list on 404 and fails on a missing dataset', async () => {
  const mk = (tractsStatus, datasets = [{ _id: 'D' }]) => async url => {
    url = String(url);
    if (url.includes('/dataset?find')) return { ok: true, status: 200, json: async () => ({ datasets }) };
    if (url.endsWith('tracts.json')) return { ok: tractsStatus === 200, status: tractsStatus, json: async () => [{ name: 'A', filename: '1.json' }] };
    return { ok: true, status: 200, json: async () => ({ files: [{ filename: 'tracts/5.json' }] }) };
  };
  assert.deepEqual((await discoverConfig('D', mk(200))).tracts.map(t => t.filename), ['1.json']);
  assert.deepEqual((await discoverConfig('D', mk(404))).tracts.map(t => t.filename), ['5.json']);
  await assert.rejects(discoverConfig('D', mk(200, [])), /not found/);
  await assert.rejects(discoverConfig('D', mk(500)), /500/);
});

const ok = (o, port = 8003) => isAllowedRequest({ method: 'GET', host: '127.0.0.1:8003', path: '/api/warehouse/x', ...o }, port);
test('isAllowedRequest accepts local hosts and same-origin GET/HEAD', () => {
  assert.deepEqual(ok({}), { ok: true });
  assert.deepEqual(ok({ host: 'localhost:8003', origin: 'http://localhost:8003', secFetchSite: 'same-origin' }), { ok: true });
  assert.deepEqual(ok({ method: 'HEAD' }), { ok: true });
  assert.deepEqual(ok({ path: '/index.html', method: 'POST', origin: 'http://evil.test' }), { ok: true });
});
test('isAllowedRequest rejects foreign hosts on every path', () => {
  assert.deepEqual(ok({ host: 'evil.test:8003' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ host: '127.0.0.1:9', path: '/index.html' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ host: undefined, path: '/' }), { ok: false, status: 403 });
});
test('isAllowedRequest rejects foreign origins, cross-site and non-GET on /api', () => {
  assert.deepEqual(ok({ origin: 'http://evil.test' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ origin: 'null' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ secFetchSite: 'cross-site' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ method: 'POST' }), { ok: false, status: 405 });
});
test('resolveStaticPath: 400 for a malformed escape, 403 outside the root, file inside', () => {
  assert.equal(resolveStaticPath('/%E0%A4%A', '/r').status, 400);
  assert.equal(resolveStaticPath('/%00', '/r').status, 400);
  assert.equal(resolveStaticPath('/..%2f..%2fetc/passwd', '/r/app').status, 403);
  assert.deepEqual(resolveStaticPath('/a/b.js?x=1', '/r'), { status: 200, file: '/r/a/b.js' });
});

test('isAllowedRequest forwards only /api/warehouse/*: other /api paths are 404', () => {
  assert.deepEqual(ok({ path: '/api/auth/profile' }), { ok: false, status: 404 });
  assert.deepEqual(ok({ path: '/api/warehouse' }), { ok: false, status: 404 });
  assert.deepEqual(ok({ path: '/api/warehousex/y' }), { ok: false, status: 404 });
  assert.deepEqual(ok({ path: '/api/warehouse/dataset' }), { ok: true });
});
test('isAllowedRequest rejects same-site requests on /api', () => {
  assert.deepEqual(ok({ secFetchSite: 'same-site' }), { ok: false, status: 403 });
  assert.deepEqual(ok({ secFetchSite: 'none' }), { ok: true });
});

function fakeRes() {
  const res = new EventEmitter();
  Object.assign(res, { headersSent: false, status: null, ended: false, destroyed: false,
    writeHead(status) { this.status = status; this.headersSent = true; return this; },
    end() { this.ended = true; return this; }, destroy() { this.destroyed = true; },
    write() { return true; } });
  return res;
}
test('sendFile writes the headers once the file opens, and a read error never throws', () => {
  // Error before open: 500.
  let stream = new EventEmitter(); stream.pipe = () => {};
  let res = fakeRes();
  sendFile(res, stream, { 'Content-Type': 'text/plain' });
  assert.equal(res.headersSent, false);
  stream.emit('error', new Error('EACCES'));
  assert.equal(res.status, 500);
  assert.ok(res.ended);
  // Error mid-stream: the response is destroyed.
  stream = new EventEmitter(); let piped = null; stream.pipe = dest => { piped = dest; };
  res = fakeRes();
  sendFile(res, stream, {});
  stream.emit('open');
  assert.equal(res.status, 200);
  assert.equal(piped, res);
  stream.emit('error', new Error('EIO'));
  assert.ok(res.destroyed);
});
