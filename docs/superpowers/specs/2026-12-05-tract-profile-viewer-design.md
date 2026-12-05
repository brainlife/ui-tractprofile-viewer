# Tract-profile viewer: design

Date: 2026-12-05. Status: for approval.

## Intent

A brainlife.io dataset viewer, built on NiiVue, for exploring **one subject's
tract profiles across tracts**. The person picks tracts. The 3D view shows
those tracts coloured by a microstructure map (FA, MD, NODDI NDI/ODI/ISOVF or
others). A plot next to the brain shows each tract's profile:
- X: position along the tract's core;
- Y: the distance-weighted mean map value;
- translucent ±1 SD and ±2 SD bands.

People will also download images for papers.

## Goals

- Open from a WMC dataset (`neuro/wmc`) with brainlife's normal "View" action.
- Find the same subject's map datasets and tract-profile dataset in the same
  project automatically, with no extra steps.
- Choose a map from a menu. The brain recolours by it, and the profiles
  recompute for it.
- Select tracts from a list. One combined plot shows every selected tract
  (the default), with a switch to small multiples (one panel per tract, shared
  axes).
- Compute profiles in the viewer from the WMC streamlines and the map, AFQ-style:
  - resample each streamline;
  - weight each streamline by its distance from the core;
  - take the weighted mean and SD at each node.
- Where a tract-profile dataset exists, draw its line on the plot as a
  cross-check.
- Download PNG and SVG. The SVG keeps the plot as vector graphics; the brain is
  a high-resolution raster inside it.

## Non-goals

- Group or multi-subject comparisons, statistics across subjects, norms.
- Editing or saving profiles back to brainlife.
- Opening from a publication or a staged task output. Sibling discovery needs a
  project dataset. In those modes the viewer still shows the WMC tracts, with a
  notice that maps are unavailable.
- Maps in a different space from the tractography: these are detected and
  reported, not resampled.

## Anti-goals (a failure even if it works)

- Profiles that silently disagree with the brain colouring, or that mix a map
  from another subject or session.
- A figure export that is a screenshot of the UI chrome rather than a clean
  figure.
- A plot style that cannot be changed for a journal (fixed tiny fonts, no
  vector output).

## Approaches considered

1. **New viewer repo started from ui-wmc-niivue-visualizer.** Chosen.
   - It reuses the WMC loading, group list, controls, cutaway and brainlife look.
   - The WMC viewer stays simple.
   - Cost: a second copy of the shared code. Fixes must be carried across by hand.
2. **A "Profiles" mode inside ui-wmc-niivue-visualizer.** It would mean one
   codebase, but a heavier WMC viewer, with the deploy of a simple viewer tied
   to a new feature.
3. **A page in brainlife-lite.** Ruled out:
   - the workspace rules forbid new interface features there;
   - dataset viewers are hosted by warehouse.

Plot rendering: **hand-written SVG** (chosen), not a charting library. It
gives exact, editable SVG export, the same fonts and colours as the viewer,
and no heavy dependency. A library like Plotly would add zoom and hover but
makes publication styling and vector export harder.

## Decided

- **Repo:** `brainlife/ui-tractprofile-viewer`, created from
  `ui-wmc-niivue-visualizer` main (c396279). It is a static page, like
  ui-niivue: no framework, ES modules, NiiVue 1.0 rc.238 bundled in
  `dist/index.js`, Node unit tests and Playwright browser tests. TDD
  throughout.
- **Entry and data flow.**
  - Warehouse opens the viewer for a WMC dataset. `window.config` carries the
    `{ tracts, surfaces }` that `tractview.vue` already builds, plus
    `dataset_id`, the WMC dataset's id.
  - The viewer reads the sign-in token from `localStorage.jwt`, as tractview
    does. For local checks against real data, the dev proxy injects the token
    server-side instead (R12), so no token reaches the page.
  - The viewer calls the warehouse API at the same origin (`/api/warehouse`):
    1. `GET /dataset?find={"_id": dataset_id}` gives the project,
       `meta.subject` and `meta.session`.
    2. `GET /datatype?find={"name": {"$in": [...]}}` turns datatype names
       into ids.
    3. `GET /dataset?find={project, "meta.subject", datatype: {$in: ids},
       removed: false}` lists the subject's map and profile datasets.
       - Matching is strict: same subject, and the same session when the WMC
         has one.
       - A dataset from another session is left out, never offered as a
         fallback (anti-goal).
       - Provenance checks (same input DWI) are out of scope.
       - (Builder-check call.)
    4. Files are fetched from `/dataset/:id/viz-file/<path>?at=<jwt>`.
       - This endpoint only streams s3fs-backed datasets.
       - A dataset on other storage is listed in the Map menu as "not available
         here (storage)", disabled, never dropped silently.
       - Whether warehouse should also stream older storage is a separate
         decision (see Open questions).
- **Map datatypes and files** come from a small table in the code, so more
  maps can be added later:
  - `neuro/tensor`: `fa.nii.gz`, `md.nii.gz`, `rd.nii.gz`, `ad.nii.gz`;
  - `neuro/noddi`: `ndi.nii.gz`, `odi.nii.gz`, `isovf.nii.gz`.

  A subject can have several datasets of one map type (for example two tensor
  fits). The Map menu then lists each as "FA (tags…)".
- **Tract profiles** come from `neuro/tractmeasures` with the profile tag:
  - columns `structureID`, `nodeID` and one column per measure, such as `fa`
    and `md`;
  - the deprecated `neuro/tractprofile`, one CSV per tract with `fa_mean`,
    `fa_sd`, … columns, is read too;
  - rows are matched to WMC tracts by name. Unmatched tracts get no
    cross-check line.
  - (Builder-check call:) a profile dataset is `neuro/tractmeasures` tagged
    `profile` or `macro_micro`, or any `neuro/tractprofile`.
  - The reference line is drawn only when the dataset has a column for the
    chosen map (e.g. `fa` or `fa_mean`).
  - It is resampled to 100 nodes by linear interpolation, then flipped to
    whichever direction correlates better with the computed profile.
  - With several profile datasets, the most recent is used and the legend
    names it.
- **Map sampling.**
  - (Builder-check call:) WMC tract coordinates are taken as world RAS mm in
    the diffusion space, as brainlife's WMC producers write them. The space
    check below is the safety net for any producer that differs.
  - The chosen map is loaded as a NIfTI.
  - Each streamline vertex (tract coordinates are world RAS mm) is mapped
    through the inverse of the NIfTI affine and sampled with trilinear
    interpolation. Values outside the volume become NaN.
  - The samples become a per-vertex scalar on the tract TRX, so the existing
    Colour control can show "<map label> (per point)" with its colormap and
    range.
  - Default colormap: inferno. Default range: the 2nd to 98th percentile of
    the tract samples.
- **Profile computation.** Per tract, AFQ-style (pyAFQ `afq_profile` with
  Gaussian weights):
  - resample each streamline to 100 nodes by equal arc length;
  - flip streamlines so they share one orientation (whole-path distance to
    the longest streamline, R5/R6);
  - core = per-node mean position;
  - weight each streamline at each node by a Gaussian of its Mahalanobis
    distance from the core;
  - take the weighted mean and weighted SD of the sampled values at each node;
  - bands are mean ± 1 SD and mean ± 2 SD.

  The computation runs once per tract per map, off the main thread if needed,
  and is cached.
- **Orientation of X.**
  - Node 1 is the end at the negative side of the tract's dominant RAS axis
    (left, posterior or inferior). The axis ends are labelled with anatomical
    directions, for example "posterior → anterior".
  - The X axis is "position along tract (node 1–100)".
- **Space check.** If over 20% of a tract's vertices sample outside the map
  volume, or into zero values, the viewer warns that the map and the tracts
  may not be in the same space, and names the datasets.
- **Screen layout** (see the mockup choice):
  - left panel: Map menu, tract list with checkboxes and colour swatches, plot
    layout switch (Combined / One per tract), downloads;
  - middle: the 3D NiiVue view with the existing cutaway, controls and look;
  - right: the plot.
- **Plot.**
  - Combined plot: one line per selected tract in its WMC colour, with bands
    at about 12% (2 SD) and 22% (1 SD) opacity of the same colour.
  - Small multiples: a grid with shared X and Y.
  - The tract-profile dataset line is dashed, in the same colour.
  - Axis labels give the map name and units where known (MD in mm²/s).
  - The font is the viewer's (DM Sans) and sizes suit a figure.
- **Downloads.**
  - PNG: the brain view plus the plot side by side on white, at about 3× screen
    resolution.
  - SVG: the plot as vector, with the brain as an embedded PNG image at the
    same resolution.
  - File names follow `<subject>_<map>_tractprofiles.png` / `.svg`.
- **Deploy and warehouse.**
  - Deploy is Taylor's job; this project never deploys.
  - Needed in warehouse-next: register the viewer for `neuro/wmc`, and have
    the WMC wrapper open it and pass `dataset_id`.

## Answered by the user

- **Entry point.** Taylor decides between a separate View entry (e.g.
  `/ui/tractprofile`) and replacing WMC's View. The question was asked on
  brainlife/ui-wmc-niivue-visualizer#1. The viewer must work under either: it
  takes its data only from `window.config` and the API, and assumes no host
  path.
- **Storage.** s3fs only. Datasets on other storage show as "not available
  here (storage)" in the Map menu; no warehouse change.
- **Validation data.** Project `5f6cc0816bbee389b59a1819` on brainlife.io
  (https://brainlife.io/project/5f6cc0816bbee389b59a1819). It is private, so
  it is read with the user's sign-in. Use it to check:
  - that tracts and maps line up in space;
  - that computed profiles track the project's tract-profile datasets;
  - that discovery finds the right datasets.

  The automated tests stay synthetic.

## Left to the builder

- Module boundaries, for example a `profile.js` holding the math, a
  `siblings.js` for discovery and a `plot.js` for SVG.
- Whether profile computation needs a Web Worker.
- Exact Gaussian weighting details, within pyAFQ's method.
- Plot tick choices and legend placement.
- How to load the NIfTI for sampling: NiiVue's loader, or a minimal reader.
- Test fixtures (synthetic straight bundles with known values for the math).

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
