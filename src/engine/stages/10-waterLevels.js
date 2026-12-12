// Water levels: every basin fills to its own lip, and every river keeps a clear way out.
import { hypot } from "../dmath.js";
import { clamp, sstep, fbm, lerp } from "../util.js";
import { STEP } from "../constants.js";
import { neighbours8, mkPQ, drainStrayHollows } from "../hydrology.js";

// All heights, depths and distances are in metres.

// Finding where a basin spills
const NO_LEVEL = -1e9; // "no water here": lower than any real height
const SPILL_DROP = 1e-3; // the ground must fall this far under the level to count as "over the lip and down"
const MAX_FLOOD_CELLS = 60000; // give up looking for a spill point after this many cells
const MAX_LEAK_REPAIRS = 8; // times a basin's rim is patched before its level is accepted as it is
const BELOW_LIP = 0.05; // fed water stands this far under its lip
const CLOSED_SWAMP_BELOW_LIP = 0.25; // a swamp with no outlet stands this far under its lip

// Patching a leak in a rim
const LEAK_PATCH_CELLS = 2; // the patch reaches this many cells each way from the leak
const LEAK_PATCH_RISE = 0.8; // height of the patch over the water at the leak
const LEAK_PATCH_FALLOFF = 0.3; // the patch drops this much per cell away from the leak

// The disc a water tool may fill
const DISC_SEARCH_MARGIN = 60; // look this far beyond the largest disc for low ground
const DISC_EDGE_SLACK = 2; // low ground reaching this far past the largest disc counts as leading out of it
const DISC_CLEARANCE = STEP * 0.75; // the disc stops this far short of low ground that leads out

// Swamp beds
const SWAMP_BOX_MARGIN = 50; // a swamp is worked on in a box of twice its radius plus this
const RIVER_ENTRY_DEPTH = -4; // a river point counts as in a swamp from 4 m outside its outline (outline distance)
const FEEDER_POINTS_CHECKED = 6; // river points looked at upstream of where the feeder enters the big swamp
const BELOW_FEEDER = 0.2; // the big swamp stands this far under the river that feeds it
const BELOW_FEEDER_POND = 0.4; // and this far under a pond that river came through
const RIM_BAND = 8; // the band just outside a small swamp's outline that sets its level
const RIM_LEVEL_QUANTILE = 0.3; // the level sits near the low end of that band's heights
const BELOW_RIM = 0.3; // and this far under the height picked
const BED_DEPTH = 0.25; // the bed at the swamp's edge, under the water
const BED_EXTRA_DEPTH = 0.45; // more depth gained towards the middle
const BED_DEEPEN_DISTANCE = 25; // over this distance in from the edge
const HUMMOCK_HEIGHT = 0.8; // size of the bumps on the bed (some stand out of the water)
const HUMMOCK_SCALE = 18; // width of those bumps
const HUMMOCK_OCTAVES = 3;
const POOL_MARGIN = 6; // a pool's hollow reaches this far past its radius
const POOL_DEPTH = 1.1; // a pool's depth under the water
const POOL_SLOPE = 8; // the pool's side falls to full depth over this distance
const RIM_WIDTH = 30; // the rim is raised up to this far outside the outline
const RIM_HEIGHT = 0.6; // the rim stands this far over the water
const RIM_FLAT_WIDTH = 10; // at full height for this far out, then falling
const RIM_FALL = 0.15; // by this much per metre

// The big swamp's outlet sill
const OUTLET_SILL_DEPTH = -6; // the sill sits where the outlet river is 6 m outside the outline
const OUTLET_SILL_MARGIN = 10; // the sill reaches this far past half the river's width
const OUTLET_BANK_HEIGHT = 1.2; // beside the channel the sill stands this far over the water

// Rivers
const POND_REACH = 1.05; // a point counts as in a pond out to this fraction of its shore
const SPRING_POND_REACH = 1.3; // and in a spring pond out to this multiple of its radius
const ISLAND_CUT_DEPTH = 0.3; // ground in a river's way through a pond is cut this far under the pond's level
const SWAMP_EXIT_DROP = 0.05; // a river leaves a swamp this far under the swamp's level
const BODY_EXIT_STEP = 0.05; // the first channel point after standing water may be this far over that water
const BED_FALL = 0.004; // the bed must fall at least this much from one river point to the next
const SILL_CUT_RADIUS = 14; // how far round a river point a sill is cut
const SILL_CUT_DEPTH = 0.3; // the cut goes this far under the bed upstream
const SILL_FLAT_RADIUS = 7.5; // the cut is flat out to here (one grid square across)
const SILL_BANK_WIDTH = 6.5; // then its sides rise over this distance
const SILL_BANK_RISE = 2.2; // by this much

// Seeding the floods
const POND_SEED_FRACTION = 0.5; // a pond's flood starts from cells inside this fraction of its shore
const POND_BOX_FACTOR = 1.6; // searched in a box of this multiple of the pond's size
const POND_DISC_FACTOR = 1.4; // a pond's water tool is at most this multiple of the pond's size
const SPRING_DISC_FACTOR = 1.6; // a spring pond's water tool is at most this multiple of its radius
const SWAMP_SEED_DEPTH = 8; // a swamp's flood starts from cells at least this far inside its outline
const SWAMP_DISC_MARGIN = 4; // a swamp's water tool reaches at most this far past its furthest water

// The wet ground of a swamp
const FAR_AWAY = 1e9; // distance given to cells before the real distance is worked out
const DIAGONAL_STEP = STEP * Math.SQRT2;
const WET_FRINGE = 10; // ground this close to a swamp's water still counts as swamp

// Every body of water takes its level from the ground that holds it, and every river keeps a clear way to the edge.
// Nothing is set by hand: a level higher than the lowest point of a basin's rim would spill over it and flood.
export function waterLevels(ctx) {
  const { cellIndex, heightAt, corridor, feats, H, n, N, pondLevel, pondShoreFraction, refreshSlope, riverWidth, xs } =
    ctx;

  // Counts of what this stage had to do to the ground, kept for the stats.
  const hydro = { raised: 0, breached: 0, leaks: 0 };

  // ---- Small helpers on grid cells ----

  const cellX = cell => xs[cell % n];
  const cellZ = cell => xs[(cell / n) | 0];

  // The grid rows and columns [firstRow, lastRow, firstCol, lastCol] covering a square of half-width `reach`.
  const boxAt = (x, z, reach) => [
    clamp(Math.floor((z - reach) / STEP), 0, n - 1),
    clamp(Math.ceil((z + reach) / STEP), 0, n - 1),
    clamp(Math.floor((x - reach) / STEP), 0, n - 1),
    clamp(Math.ceil((x + reach) / STEP), 0, n - 1),
  ];

  // The cells in a box whose position passes the test.
  const cellsWhere = (test, box) => {
    const cells = [];
    const [i0, i1, j0, j1] = box;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (test(xs[j], xs[i])) cells.push(i * n + j);
    return cells;
  };

  // ---- Flooding: where a basin spills, what a level covers, and how wide a water tool may be ----

  // Flood up from the seeds, lowest ground first. The level climbs to each new rim height met, until the water finds
  // a way down past the lip (or, when edgeExit is set, reaches the edge of the map). Returns the level reached (L),
  // the cell that set it (lip) and the cell where the water got out (exit, -1 if it never did).
  const findSpill = (seeds, edgeExit, inBody) => {
    const seen = new Uint8Array(N);
    const queue = mkPQ();
    let level = NO_LEVEL;
    let lip = -1;
    let exit = -1;
    let visited = 0;
    for (const cell of seeds) {
      seen[cell] = 1;
      queue.push(cell, H[cell]);
    }
    while (queue.size) {
      const cell = queue.pop();
      // downhill past the lip, out of the basin: the water leaves here
      if (H[cell] < level - SPILL_DROP && !inBody(cell)) {
        exit = cell;
        break;
      }
      if (H[cell] > level) {
        level = H[cell];
        lip = cell;
      }
      const i = (cell / n) | 0;
      const j = cell % n;
      const onMapEdge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      if (edgeExit && onMapEdge) {
        exit = cell;
        break;
      }
      if (++visited > MAX_FLOOD_CELLS) break;
      for (const [di, dj] of neighbours8) {
        const y = i + di;
        const x = j + dj;
        if (y < 0 || x < 0 || y >= n || x >= n) continue;
        const k = y * n + x;
        if (!seen[k]) {
          seen[k] = 1;
          queue.push(k, H[k]);
        }
      }
    }
    return { L: level, lip, exit };
  };

  // The cells a level floods, joined to the seeds: a 0/1 mask over the grid.
  const floodedCells = (seeds, level) => {
    const flooded = new Uint8Array(N);
    const stack = [];
    for (const cell of seeds)
      if (H[cell] < level && !flooded[cell]) {
        flooded[cell] = 1;
        stack.push(cell);
      }
    while (stack.length) {
      const cell = stack.pop();
      const i = (cell / n) | 0;
      const j = cell % n;
      for (const [di, dj] of neighbours8) {
        const y = i + di;
        const x = j + dj;
        if (y < 0 || x < 0 || y >= n || x >= n) continue;
        const k = y * n + x;
        if (!flooded[k] && H[k] < level) {
          flooded[k] = 1;
          stack.push(k);
        }
      }
    }
    return flooded;
  };

  // The widest disc round (cx, cz) that a water tool may fill to `level` without pouring water anywhere outside the
  // basin: every low cell in it must belong to the basin, or to a closed hollow wholly inside the disc. Each patch of
  // low ground outside the basin is walked; if it leads out of the search area, the disc must stop short of it.
  // For water fed by a river (`fed`), low ground in the river corridor does not limit the disc.
  const safeDisc = (cx, cz, level, basin, maxRadius, fed) => {
    const [i0, i1, j0, j1] = boxAt(cx, cz, maxRadius + DISC_SEARCH_MARGIN);
    const walked = new Uint8Array(N);
    let radius = maxRadius;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const start = i * n + j;
        if (basin[start] || H[start] >= level || walked[start]) continue;
        const stack = [start];
        walked[start] = 1;
        let leadsOut = false;
        let nearest = 1e9; // the patch's closest approach to the centre
        while (stack.length) {
          const cell = stack.pop();
          const row = (cell / n) | 0;
          const col = cell % n;
          const d = hypot(xs[col] - cx, xs[row] - cz);
          if (!(fed && corridor[cell])) nearest = Math.min(nearest, d);
          const onBoxEdge = row <= i0 || row >= i1 || col <= j0 || col >= j1;
          if (d > maxRadius + DISC_EDGE_SLACK || onBoxEdge) leadsOut = true;
          for (const [di, dj] of neighbours8) {
            const y = row + di;
            const x = col + dj;
            if (y < i0 || x < j0 || y > i1 || x > j1) continue;
            const k = y * n + x;
            if (!walked[k] && !basin[k] && H[k] < level) {
              walked[k] = 1;
              stack.push(k);
            }
          }
        }
        if (leadsOut) radius = Math.min(radius, nearest - DISC_CLEARANCE);
      }
    return Math.max(0, radius);
  };

  // A soft rise across a leak in a rim, highest at the leak. Never in the basin itself, and never in a river corridor.
  const raiseAround = (leak, level, inBody) => {
    const leakRow = (leak / n) | 0;
    const leakCol = leak % n;
    for (let i = leakRow - LEAK_PATCH_CELLS; i <= leakRow + LEAK_PATCH_CELLS; i++)
      for (let j = leakCol - LEAK_PATCH_CELLS; j <= leakCol + LEAK_PATCH_CELLS; j++) {
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const k = i * n + j;
        if (corridor[k] || inBody(k)) continue;
        const need = level + LEAK_PATCH_RISE - LEAK_PATCH_FALLOFF * hypot(i - leakRow, j - leakCol);
        if (H[k] < need) {
          H[k] = need;
          hydro.raised++;
        }
      }
  };

  // Each basin holds water up to its lip. For a fed basin the lip must be the outlet stream, so a lip anywhere else
  // is a leak: it is raised, and the flood found again. Returns the last spill found.
  const settle = (seeds, edgeExit, isOutlet, inBody) => {
    let spill = findSpill(seeds, edgeExit, inBody);
    for (
      let attempt = 0;
      attempt < MAX_LEAK_REPAIRS && spill.exit >= 0 && !isOutlet(spill.exit) && !isOutlet(spill.lip);
      attempt++
    ) {
      hydro.leaks++;
      raiseAround(spill.lip, spill.L, inBody);
      spill = findSpill(seeds, edgeExit, inBody);
    }
    return spill;
  };

  // ---- Step 1: swamp beds ----

  // The level a swamp is dug for, before its real level is found by flooding.
  const plannedSwampLevel = (swamp, box) => {
    if (swamp.big) {
      // Never above the river that feeds it (or a pond that river came through), or the swamp sits uphill and
      // drains back up it.
      let level = swamp.L;
      for (const river of feats.rivers.filter(r => !r.outlet)) {
        const entry = river.path.findIndex(pt => swamp.sdist(pt[0], pt[1]) > RIVER_ENTRY_DEPTH);
        if (entry < 1) continue;
        for (let k = Math.max(0, entry - FEEDER_POINTS_CHECKED); k <= entry; k++)
          level = Math.min(level, heightAt(...river.path[k]) - BELOW_FEEDER);
        for (const pond of feats.ponds) {
          const riverCrossesPond = river.path.slice(0, entry).some(pt => pondShoreFraction(pond, pt[0], pt[1]) < 1);
          if (riverCrossesPond) level = Math.min(level, pond.lev - BELOW_FEEDER_POND);
        }
      }
      return level;
    }
    // A small swamp: low among the heights round its rim, so the dam is small where there is one.
    const [i0, i1, j0, j1] = box;
    const rimHeights = [];
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const depthInside = swamp.sdist(xs[j], xs[i]); // positive inside the outline, negative outside
        if (depthInside < 0 && depthInside > -RIM_BAND) rimHeights.push(H[i * n + j]);
      }
    rimHeights.sort((a, b) => a - b);
    if (!rimHeights.length) return swamp.L;
    return rimHeights[Math.floor(rimHeights.length * RIM_LEVEL_QUANTILE)] - BELOW_RIM;
  };

  // Dig the bed inside the outline (hummocks and pools) and raise the rim outside it.
  const shapeSwampGround = (swamp, box, level) => {
    const [i0, i1, j0, j1] = box;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        const depthInside = swamp.sdist(x, z); // positive inside the outline, negative outside
        if (depthInside > 0) {
          let bed =
            level -
            BED_DEPTH -
            BED_EXTRA_DEPTH * sstep(depthInside / BED_DEEPEN_DISTANCE) +
            HUMMOCK_HEIGHT * fbm(x, z, HUMMOCK_SCALE, HUMMOCK_OCTAVES, swamp.sk + 1);
          for (const pool of swamp.pools) {
            const toPool = hypot(x - pool.x, z - pool.z);
            if (toPool < pool.r + POOL_MARGIN)
              bed = Math.min(bed, level - POOL_DEPTH * sstep((pool.r + POOL_MARGIN - toPool) / POOL_SLOPE));
          }
          if (H[id] > bed) {
            // Never a pit in a hillside: the higher the ground stands over the water, the less it is dug, and high
            // ground stays a dry shore. The big swamp digs higher ground than a small one, so its bowl is dug whole.
            const overWater = H[id] - level;
            const digShare = swamp.big ? sstep((9 - overWater) / 3) : sstep((6 - overWater) / 4);
            H[id] = lerp(H[id], bed, digShare);
          }
        } else if (depthInside > -RIM_WIDTH && !corridor[id] && !(pondLevel[id] > -1e8)) {
          // The rim, outside the outline. River corridors and pond water are left open.
          const need = level + RIM_HEIGHT - Math.max(0, -depthInside - RIM_FLAT_WIDTH) * RIM_FALL;
          if (H[id] < need) {
            H[id] = need;
            hydro.raised++;
          }
        }
      }
  };

  // Swamps: a shallow dug bed with hummocks and pools, in a rim that stands over the water all the way round.
  const digSwampBeds = () => {
    for (const swamp of feats.swamps) {
      const box = boxAt(swamp.x, swamp.z, swamp.r * 2 + SWAMP_BOX_MARGIN);
      const level = plannedSwampLevel(swamp, box);
      shapeSwampGround(swamp, box, level);
      swamp.Ld = level;
      swamp.box = box;
    }
  };

  // ---- Step 2: the big swamp's outlet ----

  // The big swamp's outlet leaves over a low sill just under its level, so the swamp stays full and spills only
  // there. The sill is level with the dug water in the channel and stands higher beside it.
  const buildBigSwampOutletSill = () => {
    for (const swamp of feats.swamps.filter(w => w.big))
      for (const river of feats.rivers.filter(r => r.outlet)) {
        const sillIndex = river.path.findIndex(pt => swamp.sdist(pt[0], pt[1]) < OUTLET_SILL_DEPTH);
        if (sillIndex < 0) continue;
        const [x, z] = river.path[sillIndex];
        const reach = riverWidth / 2 + OUTLET_SILL_MARGIN;
        for (let i = Math.floor((z - reach) / STEP); i <= Math.ceil((z + reach) / STEP); i++)
          for (let j = Math.floor((x - reach) / STEP); j <= Math.ceil((x + reach) / STEP); j++) {
            if (i < 0 || j < 0 || i >= n || j >= n) continue;
            const id = i * n + j;
            const d = hypot(xs[j] - x, xs[i] - z);
            if (d <= reach) H[id] = Math.max(H[id], swamp.Ld + (corridor[id] ? 0 : OUTLET_BANK_HEIGHT));
          }
      }
  };

  // ---- Step 3: rivers ----

  // Cut the channel down to just under `bed` round (x, z): flat across one grid square, with sides rising from there.
  const cutSill = (x, z, bed) => {
    const reach = SILL_CUT_RADIUS;
    for (let i = Math.floor((z - reach) / STEP); i <= Math.ceil((z + reach) / STEP); i++)
      for (let j = Math.floor((x - reach) / STEP); j <= Math.ceil((x + reach) / STEP); j++) {
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const d = hypot(xs[j] - x, xs[i] - z);
        if (d > reach) continue;
        const cutHeight = bed - SILL_CUT_DEPTH + SILL_BANK_RISE * sstep((d - SILL_FLAT_RADIUS) / SILL_BANK_WIDTH);
        if (H[i * n + j] > cutHeight) {
          H[i * n + j] = cutHeight;
        }
      }
  };

  // Rivers: walk each from its source, keeping track of the highest the bed may be at this point (it only ever
  // falls). Where anything has raised the channel above that, it is a sill: cut through it.
  const cutRiversThroughSills = () => {
    for (const river of feats.rivers) {
      let bedLimit = Infinity; // Infinity: not set yet, the next open-channel point sets it
      let waterJustLeft = null; // the standing water the river was last in, until its first channel point after it
      for (let k = 0; k < river.path.length; k++) {
        const [x, z] = river.path[k];
        const ground = heightAt(x, z);
        const pond =
          feats.ponds.find(pd => pondShoreFraction(pd, x, z) < POND_REACH) ||
          feats.springPonds.find(sp => hypot(x - sp.x, z - sp.z) < sp.r * SPRING_POND_REACH);
        if (pond) {
          // Through a pond the river is the pond: an island across its way is cut to under the water, and the river
          // leaves over the pond's own level.
          waterJustLeft = pond;
          const islandCut = pond.lev - ISLAND_CUT_DEPTH;
          if (ground > islandCut) bedLimit = islandCut;
          else continue;
        } else {
          const swamp = feats.swamps.find(w => w.sdist(x, z) > RIVER_ENTRY_DEPTH);
          if (swamp) {
            // A swamp: nothing is cut inside it, and the river leaves it just under its level.
            waterJustLeft = { lev: swamp.Ld - SWAMP_EXIT_DROP };
            bedLimit = Infinity;
            continue;
          }
          if (waterJustLeft) {
            bedLimit = waterJustLeft.lev + BODY_EXIT_STEP;
            waterJustLeft = null;
          } else if (bedLimit === Infinity) bedLimit = ground;
        }
        if (ground <= bedLimit) {
          // The channel already falls: follow it down.
          bedLimit = ground - BED_FALL;
          continue;
        }
        cutSill(x, z, bedLimit);
        hydro.breached++;
        bedLimit -= BED_FALL;
      }
    }
  };

  // ---- Step 4: the level of each body of water ----
  // Fed basins (ponds, spring ponds, the big swamp) fill to their lip, and the lip must be on the river corridor.
  // Each body gets its level, the cells its water covers (basin), and the radius its water tool may fill (disc).

  const levelSpringPonds = () => {
    for (const spring of feats.springPonds) {
      const seeds = [cellIndex(spring.x, spring.z)];
      const spill = settle(
        seeds,
        false,
        cell => corridor[cell],
        cell => hypot(cellX(cell) - spring.x, cellZ(cell) - spring.z) < spring.r * SPRING_POND_REACH,
      );
      spring.lev = spill.L - BELOW_LIP;
      spring.basin = floodedCells(seeds, spill.L);
      spring.disc = safeDisc(spring.x, spring.z, spring.lev, spring.basin, spring.r * SPRING_DISC_FACTOR, true);
    }
  };

  // Ponds also record their level on the shared pondLevel map (the highest, where two ponds' water meets).
  const levelPonds = () => {
    pondLevel.fill(NO_LEVEL);
    for (const pond of feats.ponds) {
      const seeds = cellsWhere(
        (x, z) => pondShoreFraction(pond, x, z) < POND_SEED_FRACTION,
        boxAt(pond.x, pond.z, pond.r * pond.e * POND_BOX_FACTOR),
      );
      if (!seeds.length) seeds.push(cellIndex(pond.x, pond.z));
      pond.lev0 = pond.lev; // the level the pond was planned with
      const spill = settle(
        seeds,
        true,
        cell => corridor[cell],
        cell => pondShoreFraction(pond, cellX(cell), cellZ(cell)) < POND_REACH,
      );
      pond.lip = spill.lip;
      pond.lev = spill.L - BELOW_LIP;
      pond.basin = floodedCells(seeds, spill.L);
      for (let id = 0; id < N; id++) if (pond.basin[id]) pondLevel[id] = Math.max(pondLevel[id], pond.lev);
      pond.disc = safeDisc(pond.x, pond.z, pond.lev, pond.basin, pond.r * pond.e * POND_DISC_FACTOR, true);
    }
  };

  // Swamps. Only the big swamp is fed, so only its lip has to be on the river; a small swamp is closed, any lip
  // will do, and its water stands a little under it.
  const levelSwamps = () => {
    for (const swamp of feats.swamps) {
      const seeds = cellsWhere((x, z) => swamp.sdist(x, z) > SWAMP_SEED_DEPTH, swamp.box).filter(
        cell => H[cell] < swamp.Ld,
      );
      if (!seeds.length) {
        // Nothing was dug under the planned level: the swamp holds no water.
        swamp.L = swamp.Ld;
        swamp.disc = 0;
        continue;
      }
      const spill = settle(
        seeds,
        true,
        cell => (swamp.big ? corridor[cell] : false),
        cell => swamp.sdist(cellX(cell), cellZ(cell)) > RIVER_ENTRY_DEPTH,
      );
      swamp.exit = spill.exit;
      swamp.lip = spill.lip;
      if (swamp.big) swamp.L = spill.L - BELOW_LIP;
      else swamp.L = Math.min(swamp.Ld, spill.L - CLOSED_SWAMP_BELOW_LIP);
      swamp.basin = floodedCells(seeds, swamp.L);
      let furthestWater = 0;
      for (let id = 0; id < N; id++)
        if (swamp.basin[id])
          furthestWater = Math.max(furthestWater, hypot(xs[id % n] - swamp.x, xs[(id / n) | 0] - swamp.z));
      swamp.disc = safeDisc(swamp.x, swamp.z, swamp.L, swamp.basin, furthestWater + SWAMP_DISC_MARGIN, !!swamp.big);
    }
  };

  // ---- Step 5: the real extent of each swamp ----

  // Turn a grid holding 0 at the source cells and FAR_AWAY elsewhere into the distance to the nearest source cell,
  // in metres. This is a two-pass chamfer distance: one sweep forwards, one back, each cell taking the shortest way
  // through the neighbours already swept.
  const spreadDistance = distance => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        let best = distance[id];
        if (j > 0) best = Math.min(best, distance[id - 1] + STEP);
        if (i > 0) {
          best = Math.min(best, distance[id - n] + STEP);
          if (j > 0) best = Math.min(best, distance[id - n - 1] + DIAGONAL_STEP);
          if (j < n - 1) best = Math.min(best, distance[id - n + 1] + DIAGONAL_STEP);
        }
        distance[id] = best;
      }
    for (let i = n - 1; i >= 0; i--)
      for (let j = n - 1; j >= 0; j--) {
        const id = i * n + j;
        let best = distance[id];
        if (j < n - 1) best = Math.min(best, distance[id + 1] + STEP);
        if (i < n - 1) {
          best = Math.min(best, distance[id + n] + STEP);
          if (j < n - 1) best = Math.min(best, distance[id + n + 1] + DIAGONAL_STEP);
          if (j > 0) best = Math.min(best, distance[id + n - 1] + DIAGONAL_STEP);
        }
        distance[id] = best;
      }
  };

  // From here on a swamp is its water and the wet fringe round it, not the outline it was planned with: forest,
  // heath, bog trees and everything that keeps clear of a swamp follow the real water. Each swamp gets the distance
  // from every cell to its water (wetD), its count of water cells (wetN), the centre of its water (cx, cz) and an
  // inside(x, z, margin) test. A swamp with no water has nothing inside it.
  const mapSwampWetGround = () => {
    for (const swamp of feats.swamps) {
      const distanceToWater = new Float32Array(N).fill(FAR_AWAY);
      let sumX = 0;
      let sumZ = 0;
      let waterCells = 0;
      if (swamp.basin)
        for (let id = 0; id < N; id++)
          if (swamp.basin[id]) {
            distanceToWater[id] = 0;
            sumX += xs[id % n];
            sumZ += xs[(id / n) | 0];
            waterCells++;
          }
      spreadDistance(distanceToWater);
      swamp.wetD = distanceToWater;
      swamp.wetN = waterCells;
      if (waterCells) {
        swamp.cx = sumX / waterCells;
        swamp.cz = sumZ / waterCells;
      }
      swamp.inside = (x, z, margin = 0) => waterCells > 0 && distanceToWater[cellIndex(x, z)] <= WET_FRINGE + margin;
    }
  };

  // ---- The stage, step by step ----

  digSwampBeds();
  buildBigSwampOutletSill();
  cutRiversThroughSills();
  levelSpringPonds();
  levelPonds();
  levelSwamps();
  mapSwampWetGround();

  // This is the last stage to shape the ground: fill any hollow a spring's water would still stand in outside the
  // planned water, then bring the slopes up to date with the finished ground.
  hydro.filledHollows = drainStrayHollows(H, { n, N, xs, feats, corridor, step: STEP });
  refreshSlope();

  Object.assign(ctx, { hydro });
}
