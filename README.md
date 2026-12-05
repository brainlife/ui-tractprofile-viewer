<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/brand/brainlife-mark-on-dark.svg">
    <img src=".github/brand/brainlife-mark-on-light.svg" alt="brainlife.io" width="140">
  </picture>
</p>

<h1 align="center">ui-tractprofile-viewer</h1>

<p align="center">
  Explore one subject's tract profiles on brainlife.io: WMC tracts coloured by a microstructure map (FA, MD, NODDI…), with AFQ-style profiles and ±1/2 SD bands, exportable as PNG and SVG. Built on NiiVue, from <a href="https://github.com/brainlife/ui-wmc-niivue-visualizer">ui-wmc-niivue-visualizer</a>. Design: <code>docs/superpowers/specs/2026-12-05-tract-profile-viewer-design.md</code>.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-active-brightgreen.svg" alt="Status: active">
  <a href="https://brainlife.io"><img src="https://img.shields.io/badge/brainlife.io-site-3b9fd0.svg" alt="brainlife.io"></a>
  <a href="https://brainlife.io/docs"><img src="https://img.shields.io/badge/Docs-brainlife.io%2Fdocs-005981.svg" alt="Documentation"></a>
  <a href="https://doi.org/10.1038/s41592-024-02237-2"><img src="https://img.shields.io/badge/DOI-10.1038%2Fs41592--024--02237--2-e57536.svg" alt="Nature Methods paper"></a>
</p>

## 🧠 At a glance

| | |
|---|---|
| 🧭 **What** | Static web viewer opened by brainlife.io for a dataset; the parent page sets `window.config` (datatype, URL, filename) and the viewer loads it |
| 🧠 **Datatypes** | NIfTI volumes (incl. `neuro/microscopy/nifti`), `neuro/mask` (nearest-neighbour), tractograms (`neuro/track/trx`, `trk`, `tck`, `neuro/tcks`), white matter classifications (`neuro/wmc`), `neuro/csd` (FOD glyph overlay) |
| 🧱 **Stack** | [NiiVue](https://github.com/niivue/niivue) `1.0.0-rc.238` (WebGL2) · plain ES modules bundled by `build.mjs` · Node test runner · Playwright |
| 🌐 **Served from** | The warehouse UI under its own path, for example `/ui/tractprofile/` (the path is Taylor's call, see [ui-wmc-niivue-visualizer#1](https://github.com/brainlife/ui-wmc-niivue-visualizer/issues/1)), opened by [warehouse-next](https://github.com/brainlife/warehouse-next) for `neuro/wmc` datasets (see [Warehouse integration](#warehouse-integration)) |

## 🚀 Quick start

```bash
git clone https://github.com/brainlife/ui-tractprofile-viewer && cd ui-tractprofile-viewer
npm ci
npm run build          # regenerates the checked-in dist/index.js
npm start              # dev server (web-dev-server) with watch
npm test               # configuration tests (Node 18 or later)
npm run test:browser   # Playwright
```

Point the viewer at a file by setting `window.config` before `index.js` loads:

```js
window.config = {
  datatype: 'neuro/microscopy/nifti',
  path: 'https://dandiarchive.s3.amazonaws.com/blobs/ASSET_BLOB_ID',
  name: 'image.nii.gz',   // the filename identifies the format when the URL has no extension
};
```

Public remote URLs must allow browser CORS; never append brainlife tokens to public provider URLs.

## 📦 Deploying

Changing the npm dependency alone does not update the viewer: run `npm run build`, then deploy `index.html`, `index.js`, `dist/index.js`, `volume-config.js`, `mesh-loader.js`, `csd-mesh.js`, `csd-overlay.js`, `csd-glyphs.js`, `config-channel.js`, `tract-config.js`, `tract-controls.js`, `tract-viewer.js`, `wmc.js`, the tract-profile modules (`profile-viewer.js`, `siblings.js`, `map-sampler.js`, `profile.js`, `tractmeasures.js`, `plot.js`, `export.js`), and the `assets/` folder (`brainlife-logo.svg`, `dm-sans-latin-wght-normal.woff2`, `DM-Sans-OFL.txt`) together (not `demo/`, the tests or `docs/`). The warehouse wrapper must support any new datatype and pass the resolved URL.

<details>
<summary><b>🧭 CSD orientation overlay</b></summary>

For `datatype: 'neuro/csd'`, supply the URL and filename of an `lmax*.nii.gz` volume. The viewer uses its first coefficient volume as the grayscale background and displays orientation-coloured FOD glyphs on the three current slice planes. No separate T1 image or `response.txt` is required.

The overlay supports MRtrix3 real, even spherical harmonics (orders 2–14), using the coefficient ordering and phase in MRtrix3's `core/math/SH.h` and `core/math/legendre.h`. It does not convert legacy MRtrix 0.2 or other SH bases. Voxel positions use the NIfTI affine; FOD directions use scanner/world coordinates. Red, green and blue encode the absolute world X, Y and Z directions.

Glyphs are normalized independently for orientation inspection, not quantitative amplitude comparison. Negative lobes are clipped to zero. Voxels below 8% of the maximum zeroth coefficient are hidden. A bounded nearest-neighbour sampling grid keeps slice navigation responsive (about 500 samples per plane, or 125 for orders above 8). Use **CSD glyphs** to toggle the overlay and **Glyph size** to scale it.

</details>

## Tractography mode

These datatypes open the tract viewer: `neuro/track/trx`, `neuro/track/tck`,
`neuro/tcks`, `neuro/track/trk` and `neuro/track/zarr-vectors`. The last one
only shows a "Zarr Vectors support is coming" notice. The view starts as
slices plus 3D, and the View menu also offers 3D only, slices only, and single
axial, coronal or sagittal slices.

```js
window.config = {
  datatype: 'neuro/track/trx',
  files: [{
    url: 'https://example.org/bundles.trx',
    name: 'bundles.trx',
    size: 1288490188,                          // bytes, optional
    previewUrl: 'https://example.org/bundles-preview.trx', // optional
    streamlines: 2000000,                      // streamlines in the full file, optional
  }],
  background: { url: 'https://example.org/t1.nii.gz', name: 't1.nii.gz' }, // optional
  budgetBytes: 600 * 1024 * 1024,              // optional, this is the default
};
```

`files` is a list of `{url, name, size, previewUrl, streamlines}`. For `trx`,
`trk` and `tck` with `files`, only the first entry is loaded. `background` is an optional
grayscale volume shown under the tracts; if it fails to load, a notice appears
and the tracts still load. Legacy configs are still accepted: `meshes` is read
when `files` is absent, and `tckBudgetBytes` when `budgetBytes` is absent.
`neuro/tcks`, and `neuro/track/tck` without `files`, use the older checklist
of bundles (`meshes`): only the first bundle loads at start, and the others
load or unload as they are ticked.

### White matter classification (`neuro/wmc`)

The viewer also opens WMC data from the config brainlife's warehouse already
builds for its WMC viewer (`tractview.vue`): `{ tracts, surfaces }`, or any
config with `datatype: 'neuro/wmc'`.

```js
window.config = {
  tracts: [{ name: 'forcepsMinor', color: [0.81, 0.26, 0.0], url: '.../tracts/1.json' }],
  surfaces: [{ name: 'Left-Cerebral-White-Matter', color: { r: 245, g: 245, b: 245 }, url: '.../surfaces/2.vtk' }],
};
```

- Each bundle JSON holds `coords`, read with the same rules as tractview: axes
  or points layout, MATLAB singleton wrappers, and `coordinateLayout` on the
  bundle or its manifest entry for a 3x3 streamline.
- The bundles become one in-memory TRX with a group per bundle, so the group
  list, bundle colour (in each bundle's manifest colour), shading and all the
  controls work as for a TRX file. A bundle that cannot be read is named in the
  banner and the others still load.
- Surfaces (VTK) load as translucent meshes in their colour.
- As in tractview, the brainlife sign-in token (`localStorage.jwt`) is added to
  each URL that has none.

### Tract profiles (WMC with `dataset_id`)

When the WMC config also carries `dataset_id` (the WMC dataset's id), the viewer
adds a map menu and a profile plot:

```js
window.config = {
  tracts: [...], surfaces: [...],   // as above
  dataset_id: '5f6c...',            // the neuro/wmc dataset
  api: '/api/warehouse',            // optional, this is the default
};
```

- It reads the sign-in token from `localStorage.jwt` and asks the warehouse API
  (`api`) for the same subject's maps (`neuro/tensor`: FA, MD, RD, AD;
  `neuro/noddi`: NDI, ODI, ISOVF) and tract-profile datasets
  (`neuro/tractmeasures` tagged `profile` or `macro_micro`, or
  `neuro/tractprofile`) in the same project, and the same session when the WMC
  has one.
- The left panel gains, above the groups: **Map** (one entry per map dataset,
  "FA (tags) · creation date"; datasets not on s3fs storage are listed but
  disabled as "not available here (storage)"), **Plot** (Combined or One per
  tract) and **Download figure** (PNG, SVG). At start the viewer loads the
  first map type's dataset created closest to the WMC dataset (most likely the
  same pipeline run; ties go to the newest), ticks only the first four tracts
  ("Show all" ticks the rest), and opens the brain on 3D only.
- WMC bundle files are fetched six at a time, keeping their order.
- Choosing a map samples it (trilinear, world RAS mm) at every tract point once.
  The same samples colour the tracts (Colour shows "<map label> (per point)",
  for example "FA (fsl) (per point)"; inferno, 2nd–98th percentile) and feed the
  profiles, so the two always agree. Only the map on show is in the Colour menu.
  Samples and profiles are cached per map dataset, so switching back does not
  refetch. If a map fails to load, the banner says so and the previous map stays
  on show (menu, colouring and plot).
- A tractmeasures CSV with a `subjectID` column is narrowed to the WMC's subject
  (`sub-01` matches `01`) before its reference lines are read.
- While a map loads, the brain, plot and downloads stay on the previous map; they
  switch together once the new map and its reference lines are ready and the
  tracts are recoloured (downloads are disabled in between, and a download waits
  for any tract rebuild in progress).
- If the WMC bundles and the TRX built from them disagree on the number of points,
  the banner reads "Profiles unavailable: tract data mismatch" and there is no
  map menu, plot or download (the tracts still show).
- The plot is landscape (3:2, sized from the panel width; One per tract uses 3:2
  panels in a grid that grows downward, and the panel scrolls). In Combined the
  legend flows below the plot, so many tracts never shrink it. Exports use the
  same size.
- The plot, right of the brain (under it on screens narrower than 900 px), shows
  the visible groups in their colours: AFQ-style profiles (100 nodes, Gaussian
  weights on the Mahalanobis distance from the core, mean with ±1 and ±2 SD
  bands). A dashed line is the newest tract-profile dataset with a column for the
  map, matched to bundles by name (exactly, then ignoring case, spaces and
  underscores); the note under the plot, and a dashed legend entry in the plot
  and its exports, names that dataset. When a visible tract's computed mean is,
  on average, more than a tenth of the reference's range away from it, a second
  note names those tracts (the map may come from a different pipeline); the
  exported figure carries it as a small note line.
- **Methods.** Each streamline's values are sampled at its vertices (trilinear)
  and interpolated by arc length to 100 equally spaced nodes. Streamlines are
  oriented to the longest streamline by whole-path distance (as dipy's
  `orient_by_streamline`). At each node the weights are Gaussian, exp(−d²/2), on
  the Mahalanobis distance d of each streamline's node from the core (the mean
  node position), with the population covariance of the node positions plus
  1e-6·I (as pyAFQ). The profile is the weighted mean and weighted SD over the
  streamlines with a finite value at that node. Node 1 is at the negative end
  (left, posterior or inferior) of the dominant RAS axis of the core.
- If over 20% of a tract's samples fall outside the map or on zeros, the banner
  says the map may not be in the same space as the named tracts.
- **PNG** is the brain view (rendered at 3x) beside the plot, on white. **SVG**
  keeps the plot as vector and embeds the brain as a 3x PNG. Files are named
  `<subject>_<MAP>_tractprofiles.png` / `.svg`.

To try it locally with synthetic data (five curved bundles, tensor maps and a
tractmeasures.csv, answered by a static fake API under `demo/api`):

```bash
python3 -m http.server 8000      # from the repo root
open http://localhost:8000/demo/profile.html
```

`node demo/make-demo.mjs` regenerates the demo data.

### Warehouse integration

To open WMC datasets in this viewer from brainlife.io:

- Register the viewer in warehouse-next for the `neuro/wmc` datatype, served
  from its own path (for example `/ui/tractprofile/`; Taylor decides, see
  [ui-wmc-niivue-visualizer#1](https://github.com/brainlife/ui-wmc-niivue-visualizer/issues/1)).
- The WMC wrapper passes `dataset_id` (the WMC dataset's id) in `window.config`
  alongside the `{ tracts, surfaces }` it already builds for tractview.
- Without `dataset_id` the page falls back to the plain WMC viewer (tracts and
  surfaces, no map menu or plot).
- The page calls the warehouse API at the same origin (`/api/warehouse`, or
  `config.api`) with the user's `localStorage.jwt`; maps and profiles must be on
  s3fs storage to be streamed by `viz-file`.

### Size budget

If `size` is unknown or at most `budgetBytes`, the file loads in full. If it is
larger and a `previewUrl` is given, the preview loads first and the banner
reads "Preview: N of M streamlines · Load full (size)", where N is the number of
streamlines in the preview and M is the file entry's `streamlines` (without it,
"Preview: N streamlines"). The **Load full**
button (with a confirmation) replaces it with the whole file; if the full load
fails, the preview stays. If it is larger and there is no preview, the viewer
asks before loading, and shows a notice if you decline.

### Receiving the config

If the parent page's `window.config` can be read (same origin), it is used;
otherwise the viewer's own `window.config`, if set. A
viewer that is not in an iframe with no config falls back to the debug volume at
once. Inside an iframe, the viewer posts `{type: 'niivue-ready'}` to its parent
and waits up to 10 seconds for one `{type: 'niivue-config', config}` message,
then falls back to the debug volume. The message must come from the parent
window, and is accepted only from the same origin (never the opaque `null`),
`https://brainlife.io` and its subdomains, and `http://localhost` or
`http://127.0.0.1` with an explicit port. A host on another origin does:

```js
const frame = document.querySelector('iframe');
window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow || event.data?.type !== 'niivue-ready') return;
  frame.contentWindow.postMessage({ type: 'niivue-config', config }, '*');
});
```

The host itself must be on an allowed origin for the viewer to accept it.

### Controls

The header groups the controls in three boxes.

- **View**: **Show** picks 3D only, slices plus 3D, slices only, or one slice
  plane; **Layout** and **Equal size** arrange the panels; **Screenshot** saves
  the view as `tracts.png`.
- **Tracts**:
  - **Colour**: global direction, local direction, bundle colour (each TRX
    group, or each file, in its own colour; within a TRX group each streamline
    gets a slightly lighter or darker shade of the group colour), fixed colour, or any per-point or
    per-streamline scalar stored in the TRX file. For scalars, **Colormap** and
    **Min**/**Max** set the mapping; the range is filled from the data.
  - **Thickness** (mm, default 0.5) is the tube radius; tubes have 7 sides so
    they look round and shaded in 3D. **Stride** draws every Nth streamline.
    **Min length** (mm) hides shorter streamlines. **Opacity** is a slider.
  - **Groups**: a TRX file with groups gets a side list to show or hide each
    one, with Show all and Hide all. Streamlines that belong to no group are
    listed as one more group, "Other streamlines".
- **3D brain** (shown only with a `background` volume, since clip planes cut
  the volume and not the tracts): **Cut away** starts on, so the 3D view shows
  the tracts inside the brain. It removes what lies left of **X**, behind **Y**
  and above **Z**; Y starts fully forward, so the cut first takes the upper
  quarter of the hemisphere facing the camera.

In the 3D panel, drag to rotate and use the mouse wheel (or a trackpad scroll)
to zoom; the wheel never moves the cut, which follows the X, Y and Z sliders.

The Tracts and 3D brain boxes appear only for tract datatypes.

### Checking against real brainlife data

`scripts/dev-proxy.mjs` serves this repo on `http://127.0.0.1:8003` (`PORT` to
change) and forwards `/api/warehouse/*` to `https://brainlife.io/api/warehouse/*` (other
`/api` paths get 404), adding the token server-side so it never appears in a
page, URL or log (the log shows method, path and status only). Requests with a
Host other than `127.0.0.1:PORT` or `localhost:PORT` are refused, and
`/api/warehouse/*` takes GET and HEAD from the same origin only (cross-site and
same-site requests are refused). The token is read from `~/.config/brainlife/jwt`
(or the file named by `BRAINLIFE_JWT_FILE`). After signing in at
brainlife.io, copy `localStorage.jwt` from that tab and run:

```sh
mkdir -p ~/.config/brainlife && (umask 077; pbpaste > ~/.config/brainlife/jwt)   # macOS; Linux: xclip -o or wl-paste
node scripts/list-wmc.mjs <projectId>        # id, subject, session, tags of the WMC datasets
node scripts/dev-proxy.mjs                   # then open:
# http://127.0.0.1:8003/scripts/real.html?dataset=<WMC dataset id>
```

`real.html` builds the tract list from `tracts/tracts.json` (or the `tracts/*.json`
files of `viz-list`) and opens the viewer, which works without a token of its
own because the proxy supplies it. Never commit the token file.

## ⬆️ NiiVue 1.0 migration notes

Pinned to `@niivue/niivue` `1.0.0-rc.238` and `@niivue/nv-ext-tile`
`1.0.0-rc.147` (the OME-Zarr loader, `loadOmeZarrVolumes`, now lives there and
is re-exported from `dist/index.js`), using WebGL2. Run `npm ci` and
`npm run build` to regenerate the checked-in `dist/index.js`; changing only the
npm dependency does not update the deployed viewer. The build bundles bare
imports and dynamic codecs for the static Warehouse `/ui/niivue/` host.

The page uses brainlife-lite's look: the DM Sans font (bundled from
`@fontsource-variable/dm-sans`, SIL Open Font License, see
`assets/DM-Sans-OFL.txt`), its primary colour `#3d6a92` and light, rounded
controls. A small badge in the bottom-right corner of the viewer links to
brainlife.io and says "powered by NiiVue".
Warehouse-next's existing `window.config` contract remains compatible.

NiiVue tessellates tracts as tubes, by default 0.5 mm in radius with seven
sides (round and shaded in 3D); a legacy `neuro/tcks` load still auto-loads only
the first bundle. Large tractograms need memory
validation before production rollout. The old dither control is replaced by
stride (every Nth streamline); color minimum now controls scalar color mapping.
The former rc.16 TCK fencepost repair was removed: rc.238 keeps the first
streamline (covered by a browser test).

## 🔗 Related repositories

| Repository | Role |
|---|---|
| [warehouse-next](https://github.com/brainlife/warehouse-next) | Hosts the viewer and passes it `window.config` |
| [brainlife-lite](https://github.com/brainlife/brainlife-lite) | Web app with its own embedded NiiVue viewer |
| [ui-tractview](https://github.com/brainlife/ui-tractview) | Earlier tract viewer |

## 📚 Citing

If you use brainlife.io in your work, please cite:

> Hayashi S, Caron BA, Heinsfeld AS, et al. brainlife.io: a decentralized and open-source cloud platform to support neuroscience research. *Nature Methods* 21:809–813 (2024). [doi:10.1038/s41592-024-02237-2](https://doi.org/10.1038/s41592-024-02237-2)

## 💰 Funding

brainlife.io is developed by the Pestilli Lab at The University of Texas at Austin and is publicly funded; acknowledging that support helps keep it running.

<details>
<summary>Grants (verified list, from <a href="https://github.com/brainlife/ezbids/blob/master/CREDITS.md#funding">ezbids CREDITS.md</a>)</summary>

| Funder | Award | Title |
|---|---|---|
| NIH NINDS | [U24NS140384](https://reporter.nih.gov/project-details/U24NS140384) | BRAIN CONNECTS: The Axonal Projectome EXchange (APEX) |
| NIH NIMH | [R01MH126699](https://reporter.nih.gov/project-details/R01MH126699) | Community-driven development of BIDS |
| NIH NIBIB | [R01EB030896](https://reporter.nih.gov/project-details/R01EB030896) | CRCNS US-France: open science and cloud computing of MEEG |
| NIH NIBIB | [R01EB029272](https://reporter.nih.gov/project-details/R01EB029272) | CRCNS US-France: lowering the barrier of entry to network neuroscience |
| NSF | [BCS-1636893](https://www.nsf.gov/awardsearch/showAward?AWD_ID=1636893), [2148729](https://www.nsf.gov/awardsearch/showAward?AWD_ID=2148729) | BD Spokes: Advanced Computational Neuroscience Network |
| NSF | [BCS-1734853](https://www.nsf.gov/awardsearch/showAward?AWD_ID=1734853), [2203524](https://www.nsf.gov/awardsearch/showAward?AWD_ID=2203524) | NCS-FO: Connectome mapping algorithms |
| NSF | [IIS-1912270](https://www.nsf.gov/awardsearch/showAward?AWD_ID=1912270), [2148700](https://www.nsf.gov/awardsearch/showAward?AWD_ID=2148700) | CRCNS US-German: DataLad |
| NSF | [ACI-1916518](https://www.nsf.gov/awardsearch/showAward?AWD_ID=1916518) | BD Hubs: Midwest Big Data Hub |
| Wellcome Trust | [226486](https://grantnav.threesixtygiving.org/grant/360G-Wellcome-226486_Z_22_Z) | Developing an international governance framework to advance global brain and mental health data equity and innovation |

</details>

## 🤝 Contributing

Issues and pull requests are welcome in this repository. For help using brainlife.io, see the [documentation](https://brainlife.io/docs).

## ⚖️ License

This repository does not include a license file yet.

<p align="center"><sub>brainlife.io · Brain data across scales. One place to analyze, share and publish it. · The University of Texas at Austin</sub></p>
