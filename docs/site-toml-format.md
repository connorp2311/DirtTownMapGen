# The site `.toml` format

What a Dirt Town site file holds and how this app reads and writes it. Worked out from the game's own sites
(`reference/valley.toml`, `reference/flower_hill.toml`), the sites the editor and this generator write, and the
strings in the game's executable. It is not an official spec: anything marked *inferred* is a reading of the rows, not
something the game states.

The water bake that goes with a site is in [water-bake-format.md](water-bake-format.md).

## Where a site lives

A player site is a folder under the game's home folder (on this machine, `AppData/Roaming/Dirt Town/<steam id>/`):

```
sites/<name>/<name>.toml          the site
sites/<name>/<name>.water         its water bake, if it has one (named by a water_bake row)
sites/<name>/<name>.preview.jpg   thumbnails the game writes
sites/<name>/<name>.overview.jpg
sites/<name>/<name>.workshop.toml the Steam workshop link, if published
settle/<hash>.v19.60.settle       what the game's water did when a site with a settle row last loaded for play
```

The built-in sites (Valley, Flower Hill) live in the game's `data.pack` as `sites/<name>/<name>.toml`, with a
`<name>.versions.toml` beside them. Their extra keys are listed under [Built-in sites](#built-in-sites).

## The shape of the file

```toml
name = "Canyon River"
# comments are free

recipe = [
  { tool = "site_rect", rect = [0, 0, 1024, 1024] },
  { tool = "site_set", kind = "field", spacing = 10, height = 30 },
  { tool = "field_move", at = [[0, 0], [10, 0]], by = [[0, 2.5, 0], [0, 2.7, 0]], group = "landform" },
  ...
]

[site]
cells = 1024
cell_size = 0.25
base = 0.0
layers = [
]
materials = ["sand", "gravel", ...]

[field]
spacing = 10
height = 30

[avatar]
position = [757.9, 855.6]
yaw = 180

[loadout]
feeder = "feeder"
trucks = ["hooklift", "hooklift_2"]

[[large_loader]]
x = 769.9
z = 839.7
yaw_deg = 0

[dozer]
x = 745.9
z = 839.7
yaw_deg = 0
```

Two parts:

- **`recipe`**: the editor's rows, **replayed in order** over the site's tables. This is where the ground, water,
  plants, machines, jobs and everything else are. The game's own header for it reads "The editor's rows, replayed in
  order over the site's tables". The editor appends its rows here when you save.
- **The tables** (`name`, `[site]`, `[field]`, `[avatar]`, machine tables, `[loadout]`): the starting state the rows act
  on.

Units are metres unless a key says otherwise (`yaw_deg` is degrees). `x` runs east and `z` south. A site's coordinates
need not start at 0: Valley's rectangle is `[-224, -648, 456, 280]`.

### One row per line

Each row is a TOML inline table on **one line**, with a trailing comma. Both the generator and the game write them
that way, and this app's reader (`src/engine/rows.js`, `src/engine/bake/importSite.js`) relies on it: a row split over
several lines is counted as unread and left alone. Comments and blank lines inside `recipe` are ignored. Values are
strings, numbers (`inf`/`nan` too), booleans, arrays and nested inline tables.

### Keys every row may carry

| Key | Meaning |
| --- | --- |
| `tool` | which row this is (the tables below) |
| `group` | the editor's folder for the row, `/`-separated (`"rivers/springs"`, `"motocross track/imprints"`); no effect on the site |
| `disabled` | `true` leaves the row in the file but not in the site |
| `load_only` | the row is laid by every load and by the editor's Run, and skipped by the editor otherwise (only `weather` and `erode` rows can be) |

## The tables

| Table | Keys | Notes |
| --- | --- | --- |
| `name` | text | the name in the game's list |
| `[site]` | `cells`, `cell_size`, `base`, `layers`, `materials` | `cell_size` is the fine grid's cell in metres (0.25). `cells * cell_size` is the site's side **only when no `site_rect` row says otherwise**: a site with no `site_rect` (the game's new-site form, `cells = 512`) is 128 m square, while Valley and the generator's sites carry a `site_rect` and their `cells` is not the side |
| `[field]` | `spacing`, `height` | the ground's coarse grid: `spacing` metres apart, all at `height` to begin with |
| `[avatar]` | `position = [x, z]`, `yaw` | where the player stands at the start |
| `[loadout]` | `feeder`, `trucks` | the sell point: the feeder machine and the trucks that carry its load away |
| `[[large_loader]]`, `[dozer]`, ... | `x`, `z`, `yaw_deg` | a machine placed at the start |
| `[[feature]]` | `type = "field"`, `spacing`, `height` | the same field as `[field]`, written this way by the game's "new site" form (Flower Hill) |

Notes:

- **`[site] cells` and `cell_size`**: the fine grid the ground is stored on, in 0.25 m cells. The site's extent is the
  `site_rect` row when there is one; without it the site is `cells * cell_size` square. Checked on the sites here:
  Flower Hill has `cells = 512` and a `site_rect` of 128 x 264 m, Valley 680 x 928 m, the generator's 1024 m sites
  `cells = 1024`, and the editor's new-site form no `site_rect` (128 m at `cells = 512`).
- **`base`** is "only the renderer's initial fill" (the generator's own comment): the shape comes from the field.
- **`materials`** is the site's own table. The game holds at most 16 (a longer one crashes with "grain pool ... carry
  16"). The generator uses the default table less `clay` and `moraine`, plus `blue_ore_2`.
- The `[field]` table and a `site_set kind = "field"` row say the same thing; the reader takes the row if there is one.
- Machine tables are named for the machine: `[[large_loader]]` is an array (more than one may stand), `[dozer]` a single
  table. Machine names are listed in `src/engine/game.js`.

## The recipe's rows

Counts are from the sites on this machine (Valley, Flower Hill, the generator's and the editor's own). Anything not
listed there is not documented here.

### The site itself: `site_rect`, `site_set`

`{ tool = "site_rect", rect = [x0, z0, x1, z1] }` is the site's extent in metres. It is normally the first row; a site
without one is `cells * cell_size` square from the origin.

`site_set` changes one site-wide setting, named by `kind`:

| `kind` | Other keys | Meaning |
| --- | --- | --- |
| `layers` | `materials`, `thicknesses`, `densities`, `moistures` | the soil under the field, one entry per layer (the generator: 80 m of dirt, density 0.6) |
| `field` | `spacing`, `height` | the field's grid and starting height |
| `weather` | `season`, `wetness` | `season` is `spring`, `summer`, `autumn` or `winter` |
| `open_edge` | `text = "on"` or `"off"` | whether water leaves over the map's edge. A site with a river that is levelled with no source "would empty off the edge", and sets this off |
| `settle` | `text = "on"`, `minutes` | run the ground and water for `minutes` simulated minutes while the site loads for play, then keep the result in `settle/`. The bake tool reads that file |
| `water` | `level` | fills all the finished ground under `level` (the game: "fills the finished terrain up to this water level"). A player site floods the map with this, so the generator never writes it |
| `water_bake` | `text` = file name | the water bake to load, a `.water` file beside the site's `.toml` ([water-bake-format.md](water-bake-format.md)) |
| `shore` | `material`, `width`, `depth`, `thickness`, `vary`, `scale`, `octaves`, `seed` | a shore of `material` round the water *(inferred)* |
| `byline` | `text` | the credit line |

### The ground

The ground is the field (coarse, exact) plus brushes (fine, applied in order).

| Row | Keys | What it does |
| --- | --- | --- |
| `field_move` | `at = [[x, z], ...]`, `by = [[dx, dy, dz], ...]` | moves field points: `at` are grid points (multiples of the field spacing), `by[i]` the move of `at[i]`, **`dy` raising** the ground. The way a site's landform is written: Valley has about 880 of these, Canyon River one with every point |
| `field_sharpen` | `at`, `sharpness` | makes the field's slope between points crisper *(inferred)* |
| `heightmap` | `file`, `low`, `high` | sets the field from a greyscale image beside the site, black at `low` metres, white at `high` (written by `build_site.py` for Blender terrains) |
| `noise` | `x`, `z`, `radius`, `hardness`, `height`, `scale`, `octaves`, `seed`, `layer` | a disc of fractal noise: `height` metres of relief at wavelength `scale`. `radius = 0` covers the whole site |
| `flatten` | `x`, `z`, `radius`, `hardness`, `height`, `weight`, `points`, `slope_x`, `slope_z` | pulls the ground towards `height` (tilted by the two slopes) under a stroke of discs. `points` are `[x, z, weight]` |
| `raise`, `lower` | `x`, `z`, `radius`, `hardness`, `thickness`, `points`, `material`, `keep_vegetation` | an editor brush stroke: `points` are `[x, z, thickness]` and each adds or removes that many metres |
| `smooth` | `x`, `z`, `radius`, `hardness`, `weight`, `points` | the smoothing brush; `points` as above |
| `lift` | as `raise` | a raise stroke (`lift` rows are in sites made with an earlier editor) |
| `terrace`, `erode` | `x`, `z`, `radius`, `hardness`, and `height`/`step` or `count`/`seed` | terracing and hydraulic erosion brushes. `erode` can be `load_only` |
| `profile` | `kind` (`cliff`, `pillar`, `ramp`), `width`, `height`, `points`, ... | a cliff wall, a rock pillar or a ramp swept along `points`; many keys (`face_deg`, `relief`, `round`, `margin`, `side`, `rock_cover`, ...) |
| `ramp`, `block` | `material`, `at`, `sx`, `sz`, `height`, `layer`, `firm` | a ramp or a flat block of material laid at a place |
| `paint` | `material`, `x`, `z`, `radius`, `thickness`, `hardness`, `taper`, `points` | lays a surface material along a stroke |
| `spread` | as `paint` | spreads loose material along a stroke |
| `imprint` | `file`, `spread` | stamps a saved imprint image (`<name>.<stamp>.imprint`, beside the site) |
| `stencil_paint` | `id`, `x`, `z`, `radius`, `hardness`, `value`, `points` | paints a named stencil (a mask a job can use, such as a beach) |

A brush row's `points` lists every sample of the stroke; the first is repeated in `x`/`z`/`thickness`. The numbers on a
`raise`/`lower`/`smooth` stroke are per sample, not totals.

### Water

| Row | Keys | What it does |
| --- | --- | --- |
| `spring` | `x`, `z`, `radius`, `rate`, `closed_edge` | pours water, `rate` m³ per second, through a disc. The game: "a spring is either a `level` it holds its cells at or a `rate` in m³ a second it pours, never both". `closed_edge` keeps the map's edge shut for that many metres round the spring, so its water goes the way the ground sends it |
| `water_level` | `x`, `z`, `radius`, `height` | holds a disc at `height` metres: the game's "fills the area under the brush with water up to the chosen level" |
| `swamp` | `x`, `z`, `radius`, `height`, `material`, `hardness`, `basin`, `shore`, `bed`, `density`, `tussock_radius`, `tussock_height`, `tussock_fraction`, `sedge`, `sedge_depth`, `rim`, `seed` | a swamp: the wet bed, tussocks, sedge in the shallows and a rim of plants round it |
| `swamp` with `baked = true` | adds `reach` (m), `min_depth` (m) | takes its water from the site's bake instead of a level. With `radius = 0` it covers the whole site, as Valley's does. `reach` is how far the wet ground and plants fade out past the baked water, `min_depth` the least baked depth that counts as water |
| `weather` | `x`, `z`, `radius`, `hardness`, `passes`, `load_only` | weathers the ground in a disc over `passes` passes (the "Sand" group in Valley) |

The generator's own water is level water and springs only: it never writes a bake. The baker adds a `water_bake` row and
a `radius = 0` baked swamp.

### Plants

| Row | Keys | What it does |
| --- | --- | --- |
| `vegetation` | `kinds`, `x`, `z`, `radius`, `hardness`, `points`, `strength`, `slope_max_deg`, `slope_min_deg`, `stencil` | grows ground cover over a stroke. `kinds` are from `grass`, `hay`, `heath`, `ditch`, `scrub`, `lawn`, `flowers` |
| `vegetation_thin` | as `vegetation` | thins it out |
| `tree` | `x`, `z`, `species`, `scale`, `seed`, `rot` | one tree: `pine`, `birch` or `oak` |
| `tree_brush` | `kinds`, `x`, `z`, `radius`, `hardness`, `strength`, `seed`, `points` | a stroke of trees |
| `tree_thin` | as `tree_brush` | thins trees |
| `forest_floor` | `x`, `z`, `radius`, `spacing`, `scrub`, `heath`, `count`, `seed`, ... | the forest floor: scrub, heath, hummocks and loose rocks round groups of trees |
| `rock` | `x`, `z`, `y`, `half`, `rot`, `variant`, `moss` | one boulder: half-extents, a quaternion and a model number |
| `rock_brush` | `x`, `z`, `half`, `radius`, `seed`, `size_on`, `half_min`, `half_max`, `moss`, `sink`, `pile` | a stroke of boulders |
| `rock_move` | `x`, `z`, `to`, `y`, `rot` | moves a boulder |
| `delete` | `kind` (`tree`, `rock`), `x`, `z` | removes the tree or rock nearest the point |
| `prop` | `name`, `x`, `z`, `yaw_deg` | a prop (marker post) |

Every tree and loose rock is one physics body, and the game crashes past 65,536. The generator estimates this and checks
it.

### Machines and the player

| Row | Keys |
| --- | --- |
| `spawn` | `machine`, `x`, `z`, `yaw_deg`, optionally `own`, `carried`, `forward_station`; `machine = "avatar"` is the player |
| `spawn_delete` | `machine` |
| `machine` | `name`, `x`, `z`, `yaw_deg`, `locked`, `pose` |
| `attachment` | `name`, `x`, `z`, `yaw_deg`: an attachment lying on the ground (a bucket, a crusher) |

A `machine` or `attachment` named `x_2` is a second `x`; the game's names are in `src/engine/game.js`.

### Roads

`road` (`id`, `layers`, `grade`, `width`, `margin`, `smooth`, `firm`, `points`), `road_set` (the same defaults set once
for later roads, plus `ditch`, `strips`, `profile`), `road_wear_set` (`id`, `wear`), and the path-editing rows
`node_extend`, `node_move`, `node_insert`, `node_tangent` (`id`, `at`, `to`). The generator writes only the sell point's
truck loop, as the player builds every other road, and checks it.

### Jobs and missions

`mission_set` (`mission`, `kind`, `title`, `brief`, `done`, `tracked`), `mission_delete`, `task_add` (`mission`, `id`,
`kind`, `name`, `sheet`, a rectangle `x`/`z`/`sx`/`sz`/`yaw_deg`, and per-kind keys such as `material`, `tonnes`,
`height`, `depth`, `share`, `bill`, `pay`), `task_set`, `task_delete`, `task_move`. Task kinds seen: `pile`, `cover`,
`clear`, `drain`, `rescue`.

### Editor-only rows

`ride_key_add`, `ride_key_set`, `ride_key_delete` (a camera flythrough's keyframes: `id`, `ride_tick`, `pos`, `look`,
`fov`), `race_track` (`kind = "Red"`: the motocross track), `patch` (`id`, `handles`, `faces`), `view_set`. They do not
change the ground or the water.

## Reading the file in this app

- `src/engine/rows.js` parses one row; `src/engine/bake/importSite.js` finds `recipe`, reads every row, and picks up the
  field, the rectangle and the cell size. It keeps the file's own lines so an export changes only the rows it means to.
- `src/engine/bake/ground.js` rebuilds the ground from the rows for the baker's pictures: the field exactly, `noise`,
  `flatten`, `raise`, `lower` and `smooth` roughly, and not `erode`, `terrace`, `profile`, `ramp`, `block`, `road` or
  `imprint` (it lists them).
- `src/engine/validate.js` checks the **generator's** rows against `src/engine/game.js`: unknown tools, plants, trees,
  materials and machines, roads outside the sell point, non-finite numbers. It flags `water`, `water_bake` and
  `baked = true`, because the generator must not write them. The baker's output carries a `water_bake` row and a baked
  swamp on purpose, and is not run through it.

## Writing a site

`generate(params)` in `src/engine/generate.js` runs the stages and `toToml(site)` writes the file: the header comment,
`recipe` with one row per line, `[site]` (with `cells = 1024`, `cell_size = 0.25`), `[field]`, `[avatar]`, `[loadout]`,
and the two starting machines. The game accepts it as a player site and, when the editor saves, writes its own rows
after the generator's.

## Built-in sites

Valley and Flower Hill carry keys a player site does not:

- `[site] accepts = ["<stamp>"]`: save stamps from older versions whose saves still load.
- `[site] ship = true`, `demo = true`, `start_here = true`, `byline`: where the site appears in the game's menus.
- `[site] open_edge = false`: the same setting as the `open_edge` row.
- `<name>.versions.toml`: one `[[version]]` per release, each with `stamp`, `date`, and the commit hashes of the game
  code and the map data (`dig`, `maps`).

The game's editor refuses its own *Bake water* for a player site ("a player site carries its images and lists and no
bake; it is for a site in the repository"), which is why this app bakes the water itself.

## Not known

- The full list of keys on every row: the tables above are what the sites on this machine use.
- What the editor's `profile` rows write into the ground beyond their cliff and ramp shapes.
- Whether the game rejects unknown keys: it rejects bad values (the executable has a message for most) but nothing here
  depends on how it treats keys it does not know.
