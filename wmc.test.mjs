import test from 'node:test';
import assert from 'node:assert/strict';
import { mapConcurrent, parseWmcBundle, wmcGroupColor, wmcTrx, withJwt } from './wmc.js';

test('a bundle in axes layout gives one point list per streamline', () => {
  const lines = parseWmcBundle({ coords: [[[0, 1, 2, 3], [0, 0, 0, 0], [5, 5, 5, 5]], [[9, 8], [1, 1], [2, 2]]] });
  assert.deepEqual(lines, [[[0, 0, 5], [1, 0, 5], [2, 0, 5], [3, 0, 5]], [[9, 1, 2], [8, 1, 2]]]);
});

test('a bundle in points layout, and MATLAB singleton wrappers, are accepted', () => {
  assert.deepEqual(parseWmcBundle({ coords: [[[0, 0, 0], [1, 1, 1]], [[2, 2, 2], [3, 3, 3], [4, 4, 4], [5, 5, 5]]] }),
    [[[0, 0, 0], [1, 1, 1]], [[2, 2, 2], [3, 3, 3], [4, 4, 4], [5, 5, 5]]]);
  assert.deepEqual(parseWmcBundle({ coords: [[[[[0, 1], [0, 1], [0, 1]]]]] }), [[[0, 0, 0], [1, 1, 1]]]);
});

test('a 3x3 streamline follows coordinateLayout, from the bundle or the manifest entry', () => {
  const coords = [[[0, 1, 2], [3, 4, 5], [6, 7, 8]]];
  assert.deepEqual(parseWmcBundle({ coords }), [[[0, 3, 6], [1, 4, 7], [2, 5, 8]]]);
  assert.deepEqual(parseWmcBundle({ coords, coordinateLayout: 'points' }), coords);
  assert.deepEqual(parseWmcBundle({ coords }, 'points'), coords);
});

test('bad coordinates are rejected', () => {
  for (const json of [{}, { coords: [] }, { coords: [[[0, 1], [0, Number.NaN], [0, 1]]] }, { coords: [[[0, 0, 0]]] }, { coords: [[[0, 1]]] }])
    assert.throws(() => parseWmcBundle(json), /Invalid tract coordinates/);
});

test('manifest colours (0 to 1) become group colours (0 to 255); others are left to the palette', () => {
  assert.deepEqual(wmcGroupColor([1, 0.5, 0]), [255, 128, 0, 255]);
  assert.equal(wmcGroupColor(undefined), undefined);
  assert.equal(wmcGroupColor([2, 0, 0]), undefined);
});

test('the sign-in token is added once, as brainlife does for tractview', () => {
  assert.equal(withJwt('https://x/tracts/1.json', 'T'), 'https://x/tracts/1.json?at=T');
  assert.equal(withJwt('https://x/a.json?p=1', 'T'), 'https://x/a.json?p=1&at=T');
  assert.equal(withJwt('https://x/a.json?at=S', 'T'), 'https://x/a.json?at=S');
  assert.equal(withJwt('https://x/a.json', null), 'https://x/a.json');
});

test('bundles become one TRX with a group per bundle', () => {
  const bytes = wmcTrx([{ name: 'AF L', streamlines: [[[0, 0, 0], [1, 1, 1]]] }, { name: 'CST/R', streamlines: [[[2, 2, 2], [3, 3, 3]], [[4, 4, 4], [5, 5, 5]]] }]);
  const text = new TextDecoder('latin1').decode(bytes);
  for (const entry of ['header.json', 'positions.3.float32', 'offsets.uint32', 'groups/AF L.uint32', 'groups/CST_R.uint32']) assert.ok(text.includes(entry), entry);
  assert.match(text, /"NB_STREAMLINES":3/);
  assert.match(text, /"NB_VERTICES":6/);
  assert.equal(new DataView(bytes.buffer, bytes.byteLength - 22).getUint32(0, true), 0x06054b50, 'ends with a zip directory');
});

test('bundles are fetched several at a time, results kept in order', async () => {
  let inFlight = 0, maxInFlight = 0;
  const delays = [30, 5, 20, 1, 15, 2, 25, 3, 10, 4];
  const done = [];
  const results = await mapConcurrent(delays, 6, async (ms, i) => {
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, ms));
    inFlight--;
    done.push(i);
    if (i === 3) throw new Error('bad bundle');
    return ms * 2;
  });
  assert.ok(maxInFlight > 1 && maxInFlight <= 6);
  assert.notDeepEqual(done, delays.map((_, i) => i));     // they really overlapped
  assert.deepEqual(results.map(r => r.ok ? r.value : r.error.message), [60, 10, 40, 'bad bundle', 30, 4, 50, 6, 20, 8]);
});
