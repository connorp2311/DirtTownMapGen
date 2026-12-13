# Dirt Town Site Generator

A React + Vite app that generates Dirt Town sites (`.toml` recipes) with a 2D map, a game-look 3D preview and a
checks panel. It replaces the single-file `../mapgen/index.html`, whose generator it carries over unchanged.

## Run it

```bash
npm install
npm run dev
```

Open the address Vite prints. `npm run build` makes a static copy in `dist/` that opens from any web server.

## Generate without the browser

```bash
npm run gen -- out.toml '{"seed":"1234","rivers":3}'
```

Prints the checks and writes the site. Any setting from `src/engine/params.js` can be overridden by its id; `spawn`
takes `[x, z]` in metres.

The same settings give the same site in Node and in any browser: the generator uses its own maths (`dmath.js`), so a
site installed from the command line matches the preview exactly.

## Bake water into a site

A site from the generator starts dry and fills from its springs. Baking gives it a `.water` file, as the game's own
Valley has, so it loads with its rivers and ponds already full. The water is the game's own: a site with a `settle`
row runs its water while it loads for play, and the game keeps the result in its `settle/` folder. The baker turns
that file into the bake.

1. Give the site a `settle` row (the generator writes one) and load it once in the game for play.
2. Open the **Water baker** tab in the app, pick the site's `.toml` and the newest file in the game's `settle/` folder,
   and download the two files. It shows the water before and after, and what changes in the `.toml`.
3. Put both files in the game's `sites/<name>/` folder.

Or headless (a folder for the settle file takes the newest in it):

```bash
npm run bake -- path/to/site.toml path/to/game/settle outDir newname
```

The site's `water_level` and `settle` rows are dropped, a `water_bake` row is added, and so is Valley's baked `swamp`
row, which grows sedge and scrub along the baked water. Both file formats are in `docs/water-bake-format.md`.

## Tests

```bash
npm test          # everything, ~30 s
npm run golden    # re-record the pinned output after a change meant to alter the sites
SEEDS=150 node --test test/rules.test.js   # the rules over more seeds
```

- `golden`: pins the output of six varied settings, so a refactor cannot change a site by accident.
- `rules`: the rules these sites keep (resources far from the spawn, no rocks, sedge only in deeper water, no stray
  standing water, within the game's limits), over many seeds; a failure names the seed.
- `validate`: the row validator catches the rows that have broken the game before (`sedge = "none"`, baked swamps…).
- `determinism`: no engine-specific `Math` functions, no random draws inside a sort.
- `streams`: adding one feature leaves the others where they were.
- `stages`: every stage reads only what earlier stages made.

## Layout

| Path | What it holds |
| --- | --- |
| `src/engine/generate.js` | `generate(params)`: runs the stages in order, then validates the rows; `toToml(site)` writes the file |
| `src/engine/stages/` | the generator, one file per stage. Each unpacks its inputs from the shared `ctx` on its first line and adds its outputs with `Object.assign` on its last |
| `src/engine/tuning.js` | the numbers that set the scale and the rules the sites keep, with units |
| `src/engine/params.js` | every setting in the app: sidebar groups, defaults, presets, the Surprise randomiser |
| `src/engine/game.js` | what the game knows: vegetation, trees, materials, machines, row tools, limits |
| `src/engine/validate.js` | checks every row against `game.js` and the site rules |
| `src/engine/hydrology.js` | where springs' water runs; shared by the water levels stage and the checks |
| `src/engine/erosion.js` | weathering: the field's drainage, stream-cut valleys and the divides between them |
| `src/engine/rows.js` | reads the rows (TOML inline tables) back into objects |
| `src/engine/preview.js` | the ground as the rows make it, shared by both views |
| `src/engine/render2d.js`, `view3d.js` | the 2D map and the 3D view, both drawn from the rows |
| `src/engine/dmath.js` | sin, cos, exp, log… that give the same bits in every JavaScript engine |
| `src/engine/worker.js` | runs the generator off the page's main thread |
| `src/components/` | the React UI |
| `scripts/run.mjs` | the headless generator |
| `test/` | the tests |

### Stage order

Placement first, then the ground, then water, then rows. The files in `src/engine/stages/` are numbered in this order:

| Stage | What it does |
| --- | --- |
| `setup` | map size, random numbers, the grid |
| `layout` | where the big features go |
| `terrain` | the ground's shape |
| `rivers` | river routes and channels, and the ponds along them |
| `sellPoint` | the load-out and its road |
| `swamps` | small swamps near water |
| `groundMaps` | slope, forest and the other per-cell maps |
| `resourceSites` | where the crusher, ore, quartz and gravel go |
| `cliffWalls` | walls traced, and the ground levelled in front of them |
| `waterLevels` | the last stage that changes the ground: it sets every water level and fills any hollow a spring's water would stand in |
| `groundRows` | the row writer, then the rows for the field, the spawn yard and bare rock |
| `resourceRows`, `cliffWallRows`, `waterRows`, `vegetationRows`, `machineAndJobRows` | the rows for each of those |
| `statsAndLabels` | preview labels and the site's stats |
| `checks` | the built-in checks |
| `fineRollRows`, `sedgeRows` | small noise on dry ground, and sedge in the deeper water |
| `finishedSite` | gathers the site that `generate()` returns |

Across the stages, `S` is the map's side in metres, `n` the grid points along a side, `N` the number of grid cells,
`xs` the grid coordinates, `H` the height of each cell and `p` the settings.

Random numbers come in named streams, one per stage and one per countable feature, so changing how many iron sites
there are leaves the quartz where it was.

## Installing a site

Close the game, then put the file at
`…/compatdata/5275590/pfx/drive_c/users/steamuser/Application Data/Dirt Town/<id>/sites/<name>/<name>.toml`.
Open it in the editor, press **compute cliffs**, then **Save**.

`npm run format` tidies the code with Prettier.
