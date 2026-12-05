# Tract-Profile Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A brainlife.io NiiVue viewer, opened from a WMC dataset. It finds the
subject's map and tract-profile datasets, colours the selected tracts by a map,
and plots AFQ-style profiles with ±1/2 SD bands, exportable as PNG and SVG.

**Architecture:**
- **Base.** A new static-page repo copied from ui-wmc-niivue-visualizer. The
  existing WMC/TRX tract viewer stays the base.
- **New modules:**
  - discovery: `siblings.js`;
  - NIfTI reading and sampling: `map-sampler.js`;
  - profile math: `profile.js`;
  - reference CSVs: `tractmeasures.js`;
  - SVG plot: `plot.js`;
  - figure export: `export.js`;
  - orchestration: `profile-viewer.js`.
- **Hooks into the existing viewer.** The tract viewer gains small hooks:
  `startWmcViewer` returns its bundles, mesh and controls, and the controls
  gain `addScalar`, `visibleGroups` and `onChange`.

**Tech Stack:**
- plain ES modules;
- NiiVue 1.0.0-rc.238, bundled in the checked-in `dist/index.js`;
- the Node test runner (`npm test`);
- Playwright (`npm run test:browser`);
- no new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-05-tract-profile-viewer-design.md`.
It sits in the repo after Task 1; it starts as the scratch copy at
/private/tmp/claude-503/-Users-fp4834/6919c1d5-f7d5-467a-9ba2-cfbb52d5a5e2/scratchpad/tractprofile-viz/docs/superpowers/specs/.

## Global Constraints

- **Repo:** `brainlife/ui-tractprofile-viewer`, created from
  `brainlife/ui-wmc-niivue-visualizer` main (c396279).
  - Work happens on branch `tract-profiles` and lands by PR.
  - Never commit to main after the initial copy. Never deploy.
  - No Claude/AI attribution in commits or PRs.
- **TDD for every task.** Write the failing test, watch it fail, implement, then
  watch it pass.
- **Test runs:**
  - Full suites before each commit: `npm test`, then
    `npx playwright test -c .pw-8768.config.mjs` with
    `PW_BROWSER_PATH=~/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
  - The config copy exists because port 8767 is taken locally. Create it with
    `sed 's/8767/8768/g' playwright.config.mjs > .pw-8768.config.mjs` and
    never commit it.
- **Warehouse API.**
  - Base: `config.api ?? '/api/warehouse'`.
  - Token: `localStorage.jwt`, read in try/catch. Send it as
    `Authorization: Bearer <jwt>` on API calls, and as `?at=<jwt>` on
    `viz-file` URLs.
- **Files:** `GET {api}/dataset/:id/viz-file/<path>`. s3fs datasets only.
  Others show as "not available here (storage)", disabled.
- **Matching:** same project and `meta.subject`, plus the same `meta.session`
  when the WMC has one. Exclude `removed: true`. Never fall back to another
  session.
- **Maps:**
  - `neuro/tensor`: fa, md, rd, ad;
  - `neuro/noddi`: ndi, odi, isovf;
  - files are `<key>.nii.gz`;
  - labels: FA, MD, RD, AD, NDI, ODI, ISOVF;
  - the MD, RD and AD axis unit is mm²/s.
- **Profile datasets:** `neuro/tractmeasures` with datatype tag `profile` or
  `macro_micro`, or any `neuro/tractprofile`.
- **Profiles:**
  - 100 nodes, equal arc length;
  - Gaussian Mahalanobis weights (pyAFQ `gaussian_weights`);
  - bands: mean ± 1 SD at 0.22 opacity and mean ± 2 SD at 0.12 opacity, in the
    tract colour;
  - the reference line is dashed in the same colour.
- **X orientation:** node 1 is at the negative end of the dominant RAS axis of
  the core's end-to-end vector. Axis-end labels per axis are x
  `left`/`right`, y `posterior`/`anterior`, z `inferior`/`superior`.
- **Colouring:**
  - default colormap inferno;
  - default range from the 2nd to the 98th percentile of the tract samples.
- **Space check:** warn when more than 20% of a tract's samples are NaN or 0,
  and name the map dataset.
- **Downloads:**
  - PNG: brain and plot side by side on white, at scale 3;
  - SVG: the plot as vector, with the brain as an embedded PNG at scale 3;
  - names: `<subject>_<MAP>_tractprofiles.png` / `.svg`.
- **Plot layout:** Combined by default, with a switch to "One per tract" (small
  multiples, shared axes). The font is DM Sans, as in the viewer.

## Review Focus

1. **A WMC dataset with no map datasets for its subject.** The tracts still
   show; the Map menu says "No maps found for this subject"; there's no plot
   and no error. Test: Task 8, `no siblings`.
2. **A map from another session, or a removed dataset, in the API response.**
   It must not appear in the menu. Test: Task 2, session and removed filtering.
3. **A bundle with one streamline, or with streamlines of very different
   lengths.**
   - One streamline: the profile still computes, SD = 0, no NaN.
   - Different lengths: resampling by arc length handles them.
   - Test: Task 4, single-streamline and mixed-length cases.
4. **A map in the wrong space,** where most samples are outside or 0. The
   banner names the map and the profile still draws whatever is finite. Test:
   Task 3 `outsideFraction`, plus the Task 8 browser test.
5. **A tract named differently in the profile CSV than in the WMC.** There's no
   reference line and no error, and the legend omits it. Test: Task 5,
   unmatched names.

---

### Task 1: Create the repo and branch, add the spec and plan

**Files:**
- Modify: `README.md` (title "ui-tractprofile-viewer", one-paragraph purpose),
  `index.html` (`<title>Tract profiles</title>`)
- Create: `docs/superpowers/specs/2026-12-05-tract-profile-viewer-design.md`,
  `docs/superpowers/plans/2026-12-05-tract-profile-viewer.md` (copied from the
  scratch dir)

- [ ] **Step 1: Create the repo from the WMC viewer's main**

```bash
cd ~/git && git clone https://github.com/brainlife/ui-wmc-niivue-visualizer ui-tractprofile-viewer && cd ui-tractprofile-viewer
gh repo create brainlife/ui-tractprofile-viewer --public --description "NiiVue tract-profile viewer for brainlife.io: WMC tracts coloured by microstructure maps, AFQ-style profiles with SD bands"
git remote set-url origin https://github.com/brainlife/ui-tractprofile-viewer.git && git push -u origin main
git switch -c tract-profiles && npm ci
```
Expected: the repo exists with main at c396279, and you are on branch
`tract-profiles`.

- [ ] **Step 2: Baseline tests pass**

Run: `npm test`, then the browser suite (see Global Constraints).
Expected: 51 unit tests and 42 browser tests pass.

- [ ] **Step 3: Copy the spec and plan in, retitle, commit**

```bash
git add README.md index.html docs && git commit -m "Tract-profile viewer: design and plan"
```

### Task 2: Sibling discovery (`siblings.js`)

**Files:**
- Create: `siblings.js`, `siblings.test.mjs`

**Interfaces:**
- Produces:
  - `MAP_TABLE`: `{ 'neuro/tensor': ['fa','md','rd','ad'], 'neuro/noddi': ['ndi','odi','isovf'] }`
  - `MAP_LABELS`: `{ fa:'FA', md:'MD', rd:'RD', ad:'AD', ndi:'NDI', odi:'ODI', isovf:'ISOVF' }`
  - `MAP_UNITS`: `{ md:'mm²/s', rd:'mm²/s', ad:'mm²/s' }`
  - `async findSiblings({ api, jwt, datasetId, fetchImpl = fetch }) -> { subject, session, maps: MapEntry[], profiles: ProfileEntry[] }`
  - `MapEntry`: `{ key, label, datasetId, tags: string[], available: boolean, url }`.
    `url` is `${api}/dataset/${id}/viz-file/${key}.nii.gz?at=${jwt}`.
  - `ProfileEntry`: `{ datasetId, datatype, tags, available, create_date, listUrl, fileUrl(path) }`
  - `isS3fs(dataset) -> boolean`: true when `dataset.storage === 's3fs'`. Read
    `resolveVizSource` in warehouse-next `api/controllers/dataset.js` to confirm
    the field before relying on it.

- [ ] **Step 1: Write failing tests with a fake `fetchImpl`.** It answers by URL
  with a WMC dataset `{project:'P', meta:{subject:'01', session:'1'}}`, the
  datatype list, and these datasets:
  - a tensor in session 1;
  - a tensor in session 2;
  - a removed tensor in session 1;
  - a NODDI in session 1 on non-s3fs storage;
  - a tractmeasures with tags `['profile']`;
  - a tractmeasures with tags `['macro']`.

  Tests:
  - `lists only same-subject, same-session, not-removed maps`: the keys are
    fa, md, rd, ad from the session-1 tensor, plus ndi, odi, isovf with
    `available:false`.
  - `includes profile-tagged tractmeasures only`: one profile, with
    `available:true`.
  - `sends the token`: every API call has the `Authorization: Bearer T` header,
    and every map `url` ends in `?at=T`.
  - `no session on the WMC`: when the WMC has no session, maps from any session
    of the subject are listed.
  - `no siblings`: an empty dataset list gives `{maps:[], profiles:[]}`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL (module not found).
- [ ] **Step 3: Implement `siblings.js`** with three calls:
  1. `GET {api}/dataset?find={"_id":datasetId}`
  2. `GET {api}/datatype?find={"name":{"$in":[...]}}&select=name`
  3. `GET {api}/dataset?find={project, "meta.subject", datatype:{$in}, removed:false}&limit=200`

  Filter by session on the client, so the rule is tested.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `Find the subject's map and tract-profile datasets`.

### Task 3: NIfTI reading and map sampling (`map-sampler.js`)

**Files:**
- Create: `map-sampler.js`, `map-sampler.test.mjs`

**Interfaces:**
- Produces:
  - `async readNifti(arrayBuffer) -> { dims:[x,y,z], affine: number[16] (row-major vox→mm), data: Float32Array }`
    - gunzip when it starts with 0x1f8b (`DecompressionStream('gzip')`);
    - NIfTI-1 only;
    - affine from the sform if `sform_code>0`, else the qform, else the pixdim
      scaling;
    - `scl_slope`/`scl_inter` applied;
    - datatypes uint8, int16, int32, float32, float64.
  - `sampleMap(nifti, positions: Float32Array /* xyz… mm */) -> Float32Array`:
    inverse affine, trilinear interpolation, NaN outside the volume.
  - `percentileRange(values, lo=2, hi=98) -> [min, max]`: ignores NaN.
  - `outsideFraction(values) -> number`: the share of values that are NaN or 0.

- [ ] **Step 1: Write failing tests.** Build NIfTIs in the test, adapting
  `niftiBytes` from `tests/fixtures.mjs`, both gzipped and plain.
  - `reads dims, sform affine and scaled values`
  - `samples a linear ramp exactly at voxel centres and halfway between`: for
    value = x index on an identity affine, mm (1.5, 2, 2) samples 1.5.
  - `honours a translated, scaled sform`
  - `NaN outside the volume`
  - `percentileRange ignores NaN`: [0..100] plus NaN gives about [2, 98].
  - `outsideFraction counts NaN and 0`
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `Read NIfTI maps and sample them at tract points`.

### Task 4: Profile math (`profile.js`)

**Files:**
- Create: `profile.js`, `profile.test.mjs`

**Interfaces:**
- Produces:
  - `resampleStreamline(points: number[][], n=100) -> number[][]`: equal arc
    length.
  - `computeProfile(streamlines: number[][][], values: number[][], { nodes=100 } = {}) -> { mean:number[], sd:number[], core:number[][], axisLabels:[string,string], count:number }`
    - `values[i][j]` is the map value at `streamlines[i][j]`. Resample the
      values along with the points, interpolating linearly by arc length.
    - Orient (R5, R6): the reference is the longest streamline. Flip each
      streamline when its resampled path is closer, node by node, to the
      reversed reference than to the reference as is (whole-streamline
      orientation, as dipy `orient_by_streamline`). Then orient the whole
      bundle so that node 1 is at the negative end of the dominant RAS axis of
      core[last] − core[0].
    - Weights per node:
      - population covariance (ddof=0, R7) of node positions across
        streamlines, plus 1e-6·I;
      - Mahalanobis distance d;
      - w = exp(−d²/2), normalised over the streamlines with finite values.
    - Mean = Σ w·v. SD = √(Σ w·(v−mean)²).
    - With one streamline: w = 1 and sd = 0.
    - NaN values are excluded per node. A node with no finite value gives NaN.

- [ ] **Step 1: Write failing tests.**
  - `resamples to equal arc length`
  - `a straight bundle along +y with value = y gives a mean rising from posterior to anterior and axisLabels ['posterior','anterior']`
  - `a reversed streamline is flipped before averaging`: the mean equals that of
    the unflipped bundle.
  - `an outlier streamline far from the core is down-weighted`: the mean is
    closer to the bundle value than an unweighted mean would be.
  - `single streamline: sd all 0, no NaN`
  - `mixed lengths (5 and 50 points) both resample to 100 nodes`
  - `NaN samples are skipped`
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `AFQ-style tract profiles with Gaussian distance weights`.

### Task 5: Reference profiles (`tractmeasures.js`)

**Files:**
- Create: `tractmeasures.js`, `tractmeasures.test.mjs`

**Interfaces:**
- Produces:
  - `parseTractmeasures(csvText) -> { [structureID]: { [measure]: number[] } }`
    - rows sorted by `nodeID`;
    - measure columns are every column except `subjectID`, `structureID` and
      `nodeID`;
    - a `<m>_mean` column is read as `<m>`.
  - `parseTractprofileFile(name, csvText) -> { [measure]: number[] }`: the
    deprecated per-tract CSV, with `fa_mean` etc.
  - `referenceLine(values: number[], computedMean: number[], nodes=100) -> number[]`:
    linear resample to `nodes`, then reversed if the reversed line correlates
    better with `computedMean`.

- [ ] **Step 1: Write failing tests.**
  - `parses structureID/nodeID/fa,md`
  - `reads fa_mean as fa`
  - `resamples 50 nodes to 100`
  - `flips to match the computed profile`
  - `unmatched names`: a lookup of a missing tract returns undefined, not a
    throw.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `Read tract-profile datasets as reference lines`.

### Task 6: SVG plot (`plot.js`)

**Files:**
- Create: `plot.js`, `plot.test.mjs`

**Interfaces:**
- Produces: `renderProfilePlot({ series, layout = 'combined', yLabel, xLabels, width = 520, height = 360, font = 'DM Sans, system-ui, sans-serif' }) -> string`. It returns SVG markup.
  - `series` is `[{ name, color:[r,g,b], mean, sd, reference? }]`.
  - The Y range is shared across all series and panels, from the min to the max
    of mean ± 2 SD and the reference values, padded by 5%.
  - In `'multiples'` the grid has ⌈√n⌉ columns, each panel titled with the
    tract name.
  - The X axis is titled "position along tract (node 1–100)", with `xLabels`
    at the two ends.
  - The Y axis is titled with `yLabel`, for example "FA" or "MD (mm²/s)".

- [ ] **Step 1: Write failing tests** on the returned string.
  - `combined: one mean path per series, a 2 SD band at fill-opacity 0.12 and a 1 SD band at 0.22 per series`
  - `reference line is dashed (stroke-dasharray)`
  - `multiples: one <g class="panel"> per series, same y-axis tick labels in each`
  - `axis titles and end labels present`
  - `NaN nodes break the path rather than drawing to 0`
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Write the string by hand; no DOM, so it can be
  tested in Node.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** `SVG tract-profile plot: combined and one per tract`.

### Task 7: Tract viewer hooks

**Files:**
- Modify:
  - `tract-viewer.js`: `startWmcViewer` and `startTractViewer` return values,
    and `createTractControls`;
  - `tests/viewer.spec.mjs`.

**Interfaces:**
- Produces:
  - `startTractViewer(...) -> Promise<{ mesh, controls } | undefined>`
  - `startWmcViewer(...) -> Promise<{ bundles: {name, streamlines}[], mesh, controls } | undefined>`.
    The bundles are in TRX streamline order.
  - `controls.addScalar(mesh, name, values: Float32Array, { calMin, calMax, colormap = 'inferno' })`:
    sets `mesh.trx.dpv[name]` and `mesh.trx.dpvMeta[name] = {globalMin: calMin, globalMax: calMax}`,
    refreshes the Colour choices, selects `dpv:<name>`, sets the colormap and
    range, and applies.
  - `controls.visibleGroups() -> string[]` and `controls.onChange(cb)`. The
    callback runs after the group ticks change.

- [ ] **Step 1: Write a failing browser test**,
  `addScalar colours the WMC tracts by a per-point map and group ticks notify listeners`.
  Load the WMC config from the existing WMC test, call
  `window.__viewer.controls.addScalar(mesh, 'FA', values, {calMin:0, calMax:1})`
  through a test-only global set in `index.js` when `window.__exposeViewer` is
  true, then expect:
  - `tractOptions.colorBy === 'dpv:FA'`, colormap inferno;
  - unticking a group fires `onChange`, and `visibleGroups()` shrinks.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both full suites.** Expected: all pass, including the 42
  existing browser tests.
- [ ] **Step 5: Commit** `Tract viewer hooks for external scalars and group changes`.

### Task 8: Profile viewer orchestration, layout and export

**Files:**
- Create: `profile-viewer.js`, `export.js`
- Modify:
  - `index.js`: `isWmcConfig(config) && config.dataset_id` routes to
    `startProfileViewer`;
  - `index.html`: right `#profilePanel` with `#mapSelect`, a `#plotLayout`
    segmented switch (Combined / One per tract), `#downloadPng`,
    `#downloadSvg` and `#profilePlot`;
  - `tests/viewer.spec.mjs`, README (usage, config, deploy list including the
    new files).

**Interfaces:**
- Consumes: Tasks 2–7.
- Produces: `startProfileViewer(nv, meshLoader, config)`, and
  `exportFigure({ nv, svgMarkup, format, scale = 3, filename })`.

Behaviour:
- **Start-up:** start the WMC viewer, then `findSiblings`. Fill `#mapSelect`:
  - a "label (tags)" entry per map;
  - unavailable maps disabled, with "not available here (storage)";
  - with no maps, a single disabled entry, "No maps found for this subject".
- **Choosing a map:**
  1. fetch it and run `readNifti`;
  2. `sampleMap` over all TRX positions in order;
  3. `controls.addScalar(label, values, percentileRange)`;
  4. per bundle, slice the values and run `computeProfile`, cached by
     `(mapDatasetId, key, tract)`;
  5. run `outsideFraction` per bundle, and show one banner line naming the map
     and the affected tracts;
  6. load the reference lines from the first available profile dataset with a
     column for this key (most recent `create_date`).
- **Re-plotting:** on map change, group change or layout change,
  `renderProfilePlot` for the visible groups in their WMC colours, into
  `#profilePlot`.
- **Downloads:** call `exportFigure` with the file names from Global
  Constraints.

- [ ] **Step 1: Write failing browser tests.** Route fake `/api/warehouse/*`
  responses and a fake gzipped NIfTI (FA = x/10 on an identity grid) in
  `page.route`.
  - `finds maps, colours tracts and plots one line per visible tract`:
    - the map menu lists FA…AD;
    - choosing FA sets `colorBy` to `dpv:FA`;
    - `#profilePlot svg path.mean` count equals the visible tracts;
    - unticking one tract drops it.
  - `One per tract shows a panel per tract`
  - `no siblings`: the tracts load; the menu reads "No maps found for this
    subject"; no plot; no page errors.
  - `wrong space warns`: a NIfTI offset so most samples fall outside gives a
    banner containing "may not be in the same space" and the map name.
  - `downloads PNG and SVG with the right names`: use Playwright `download`
    events. The SVG text contains `<image` and `class="mean"`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `export.js` for PNG: draw `nv.getCanvasImage()` scaled into an offscreen
    canvas beside the rasterised SVG plot, on white.
  - `export.js` for SVG: an outer `<svg>` with the brain as an `<image href="data:image/png…">`
    and the plot markup nested beside it.
- [ ] **Step 4: Run both full suites.** Expected: all pass.
- [ ] **Step 5: Commit** `Tract-profile viewer: map menu, profile plot, PNG/SVG export`.

### Task 9: Real-data check, then PR

**Files:**
- Create: `scripts/dev-proxy.mjs`, a local static server that forwards
  `/api/warehouse/*` to `https://brainlife.io/api/warehouse/*` with the token
  injected server-side (R12). Document it in the README.

- [ ] **Step 1: Run against project `5f6cc0816bbee389b59a1819`.**
  - The user signs in to brainlife.io and saves the token to
    `~/.config/brainlife/jwt`; the dev proxy injects it server-side (R12), so
    the page needs no token of its own.
  - Pick one subject's WMC dataset id. Open the viewer with
    `{tracts, surfaces, dataset_id}`.
  - The tracts can be built by the proxy page from `tracts/tracts.json`
    through `viz-file`.
- [ ] **Step 2: Check and record in the PR:**
  - maps are found;
  - no space warning for the FA of the same session;
  - the profile shape matches the project's tract-profile dataset line;
  - screenshots of the combined and per-tract plots, and of both exports.
- [ ] **Step 3: Open the PR** to main of `brainlife/ui-tractprofile-viewer`,
  with review requested from tjgrafft and anibalsolon. Link Taylor's
  entry-point decision on ui-wmc-niivue-visualizer#1.

## Decisions after review

Rulings made while building and reviewing, which override the text above where they differ:

- R1 startWmcViewer returns groupColors; series coloured with bundlePalette.
- R2 map menu, layout switch and downloads in the left panel; right panel holds the plot.
- R3 controller did repo setup; .pw-8768 config and .superpowers/ gitignored.
- R4 test-only window.__viewer when window.__exposeViewer.
- R5 flip reference = longest streamline.
- R6 whole-streamline orientation (dipy orient_by_streamline) replaces the node-1 rule.
- R7 population covariance (ddof=0), as pyAFQ.
- R8 reference CSV: drop coords, *_sd, *_inverse_* columns; <m>_mean read as <m>.
- R9 plot look details (colours, legend, 1-2-5 ticks, X ticks 1/25/50/75/100, dashed 5 4, empty message).
- R10 committed local demo under demo/ with synthetic data.
- R11 plot ratio 3:2 landscape; profile viewer opens on 3D only (user request).
- R12 dev proxy injects the token from ~/.config/brainlife/jwt server-side.
- R13 default map = closest create_date to the WMC; dated labels.
- R14 legend below the plot; start with the first 4 tracts ticked.
- R15 bundle fetch concurrency 6.
- R16 reference-mismatch note (> 0.1 × reference range on average).

Final whole-branch review (same rulings, applied in the code):

- Downloads come back only after the tracts are recoloured for the new map, and
  a download waits for any tract rebuild in progress.
- A WMC whose bundles and TRX disagree on the point count gets no profiles
  ("Profiles unavailable: tract data mismatch"): fail closed.
- The plot (and so every export) names the reference dataset in a dashed legend
  entry and carries the R16 note as a small text line.
- The y-axis left margin is sized from the longest tick label.
- Only the map on show is in the Colour menu; a map that fails keeps the
  previous one on show; the reference warning clears when a later load succeeds.
- A zero `scl_slope` ignores both slope and intercept; percentiles use a typed
  sort; a tractmeasures CSV is narrowed to the WMC's subject.
- The dev proxy forwards only `/api/warehouse/*` and refuses same-site requests.
