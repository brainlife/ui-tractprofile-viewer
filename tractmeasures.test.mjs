import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTractmeasures, parseTractprofileFile, referenceLine } from './tractmeasures.js';

test('parses structureID/nodeID/fa,md', () => {
  const csv = 'subjectID,structureID,nodeID,fa,md\r\n' +
    's1,CST_L,2,0.4,1e-3\r\ns1,CST_L,1,0.3,\r\ns1,CST_R,1,0.5,x\r\n';
  const out = parseTractmeasures(csv);
  assert.deepEqual(Object.keys(out).sort(), ['CST_L', 'CST_R']);
  assert.deepEqual(out.CST_L.fa, [0.3, 0.4]);
  assert.ok(Number.isNaN(out.CST_L.md[0]));
  assert.equal(out.CST_L.md[1], 0.001);
  assert.ok(Number.isNaN(out.CST_R.md[0]));
  assert.equal(out.CST_L.subjectID, undefined);
});

test('reads fa_mean as fa', () => {
  const m = parseTractprofileFile('profiles/CST_L.csv',
    'fa_mean,fa_sd,x_coords,y_coords,z_coords\n0.1,0.01,1,2,3\n0.2,0.02,1,2,3\n');
  assert.deepEqual(Object.keys(m), ['fa']);
  assert.deepEqual(m.fa, [0.1, 0.2]);
});

test('resamples 50 nodes to 100', () => {
  const v = Array.from({ length: 50 }, (_, i) => i);
  const r = referenceLine(v, v);
  assert.equal(r.length, 100);
  assert.equal(r[0], 0);
  assert.ok(Math.abs(r[99] - 49) < 1e-9);
  assert.ok(Math.abs(r[50] - 50 * 49 / 99) < 1e-9);
});

test('flips to match the computed profile', () => {
  const up = Array.from({ length: 100 }, (_, i) => i);
  const down = [...up].reverse();
  assert.deepEqual(referenceLine(down, up), up);
  assert.deepEqual(referenceLine(up, up), up);
});

test('unmatched names', () => {
  const out = parseTractmeasures('structureID,nodeID,fa\nA,1,0.1\n');
  assert.equal(out.Missing, undefined);
});

test('keeps only the WMC subject\'s rows when a subjectID column exists', () => {
  const csv = 'subjectID,structureID,nodeID,fa\n01,CST_L,1,0.3\n02,CST_L,1,0.9\n01,CST_L,2,0.4\n02,CST_R,1,0.8\n';
  const own = parseTractmeasures(csv, { subject: '01' });
  assert.deepEqual(Object.keys(own), ['CST_L']);
  assert.deepEqual(own.CST_L.fa, [0.3, 0.4]);
  // "sub-01" and "01" are the same subject.
  assert.deepEqual(parseTractmeasures(csv.replace(/\n01,/g, '\nsub-01,'), { subject: '01' }).CST_L.fa, [0.3, 0.4]);
  // Subject unknown, or no subjectID column: every row, as before.
  assert.deepEqual(parseTractmeasures(csv).CST_L.fa, [0.3, 0.9, 0.4]);
  assert.deepEqual(parseTractmeasures('structureID,nodeID,fa\nCST_L,1,0.3\n', { subject: '01' }).CST_L.fa, [0.3]);
});
