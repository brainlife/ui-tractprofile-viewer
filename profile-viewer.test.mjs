import test from 'node:test';
import assert from 'node:assert/strict';
import { figureFilename, mapOptionLabel, matchTract, measureFor, plotHeight, streamlineValues, vertexRanges, yLabelFor } from './profile-viewer.js';
import { composeSvg } from './export.js';

test('map menu labels add the datatype tags only when there are some', () => {
  assert.equal(mapOptionLabel({ label: 'FA', tags: [] }), 'FA');
  assert.equal(mapOptionLabel({ label: 'FA', tags: ['single_shell', 'dipy'] }), 'FA (single_shell, dipy)');
});

test('Y label gives the map name and units where known', () => {
  assert.equal(yLabelFor('fa'), 'FA');
  assert.equal(yLabelFor('md'), 'MD (mm²/s)');
});

test('file names are <subject>_<MAP>_tractprofiles.<ext>', () => {
  assert.equal(figureFilename('sub-01', 'fa', 'png'), 'sub-01_FA_tractprofiles.png');
  assert.equal(figureFilename(undefined, 'ndi', 'svg'), 'tracts_NDI_tractprofiles.svg');
});

test('vertex ranges follow the bundles in TRX order', () => {
  const bundles = [
    { name: 'a', streamlines: [[[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0], [2, 1, 0]]] },
    { name: 'b', streamlines: [[[0, 0, 0], [0, 0, 1], [0, 0, 2], [0, 0, 3]]] },
  ];
  assert.deepEqual(vertexRanges(bundles), [[0, 5], [5, 9]]);
});

test('per-streamline values are slices of the per-vertex samples', () => {
  const streamlines = [[[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0], [2, 1, 0]]];
  const values = Float32Array.from([9, 9, 1, 2, 3, 4, 5, 9]);
  assert.deepEqual(streamlineValues(streamlines, values, 2).map(v => Array.from(v)), [[1, 2], [3, 4, 5]]);
});

test('CSV tract names match exactly, then ignoring case, spaces and underscores', () => {
  const names = ['forcepsMinor', 'Left_Arcuate', 'CST R'];
  assert.equal(matchTract(names, 'CST R'), 'CST R');
  assert.equal(matchTract(names, 'left arcuate'), 'Left_Arcuate');
  assert.equal(matchTract(names, 'forceps minor'), 'forcepsMinor');
  assert.equal(matchTract(names, 'Right Arcuate'), undefined);
  assert.equal(matchTract(['ab', 'AB'], 'AB'), 'AB');
});

test('measure columns are found by map key, ignoring case', () => {
  assert.deepEqual(measureFor({ FA: [1], md: [2] }, 'fa'), [1]);
  assert.deepEqual(measureFor({ FA: [1], md: [2] }, 'md'), [2]);
  assert.equal(measureFor({ FA: [1] }, 'odi'), undefined);
});

test('the SVG figure embeds the brain as a PNG image beside the nested plot', () => {
  const plot = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300"><path class="mean" d="M0 0"/></svg>';
  const svg = composeSvg({ brainDataUrl: 'data:image/png;base64,AAAA', brainWidth: 500, brainHeight: 300, svgMarkup: plot });
  assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="900" height="300"/);
  const image = svg.match(/<image [^>]*>/)[0];
  assert.match(image, /href="data:image\/png;base64,AAAA"/);
  assert.match(image, /width="500" height="300"/);
  assert.match(svg, /<svg x="500" y="0" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 400 300"/);
  assert.match(svg, /class="mean"/);
  // A taller plot sets the height and the brain is centred against it.
  const tall = composeSvg({ brainDataUrl: 'data:image/png;base64,AAAA', brainWidth: 500, brainHeight: 200, svgMarkup: plot });
  assert.match(tall, /width="900" height="300"/);
  assert.match(tall, /<image [^>]*y="50"/);
});

test('plots are landscape: 3:2 combined, 3:2 panels growing downward for one per tract', () => {
  assert.equal(plotHeight(600, 'combined', 5), 400);
  assert.equal(plotHeight(600, 'multiples', 1), 400);
  assert.equal(plotHeight(624, 'multiples', 2), 1 * 300 * 2 / 3 + 22);   // 2 columns
  assert.equal(plotHeight(624, 'multiples', 5), Math.round(2 * 200 * 2 / 3 + 22));   // 3 columns, 2 rows
});
