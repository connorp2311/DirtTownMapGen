// Rows for the rivers, ponds and swamps, and the plants that dress them.
import { atan2, hypot } from "../dmath.js";
import { clamp, f1, f2, fbm } from "../util.js";
import { STEP } from "../constants.js";
import { RIVER_SWAMP_DEPTH, RIVER_SWAMP_MAX_FALL, RIVER_SWAMP_RADIUS, RIVER_SWAMP_SPACING } from "../tuning.js";

const EDGE_MARGIN = 0.5; // m: river and bank points are kept this far inside the map's edge
const NO_LEVEL = 1e9; // "no water level yet": higher than any ground, so the first real level replaces it
const NO_FLOOR = -1e9; // no site water any more: nothing holds a river up
const RIVER_DEPTH_BELOW_GROUND = 0.15; // m: a river's surface lies this far under the ground it crosses
const RIVER_STEP_DOWN = 0.005; // m: the least a river's level drops from one point to the next outside a pond
const MIN_STREAM_WIDTH = 4; // m
const STREAM_WIDTH_FRACTION = 0.6; // of the river width setting: streams between the ponds are narrow and shallow

const MIN_WATER_DISC = 4; // m: a pond with a smaller disc of level water gets no water_level and swamp rows
const SHORE_GAP_MIN = 5; // m: two shore points further apart than this get a point between them...
const SHORE_GAP_MAX = 18; // m: ...unless they are this far apart, which is a real break in the shore
const GRID_NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]; // [rows, columns] to each of a cell's four neighbours

const BANK_POINT_SPACING = 2; // m between the points taken along a river for its dressing
const MIN_RUN_POINTS = 3; // a stretch of bank shorter than this is dropped
const MAX_POINTS_PER_ROW = 1200; // longer bank lines are cut into several rows, each starting on the last one's end
const SCRUB_BANK_OFFSET = 5; // m beyond the water's edge: the line of the scrub and heath tufts
const SCRUB_PATCH_SCALE = 40; // m: the length of the scrub patches and of the gaps between them
const SCRUB_PATCH_THRESHOLD = 0.18; // noise above this grows scrub; higher means fewer, shorter patches

// rivers: the field holds each river's broad valley; the river row lays the water just under the valley floor and digs
// a soft U channel below it (deepen tapers to nothing at the banks, so no cut walls); springs that hold the water level
// stand every ~25 m along it, so the river stays full from source to edge however much soaks away or runs off
export function waterRows(ctx) {
  const {
    p,
    addRow,
    heightAt,
    BASE,
    pointsAlong,
    feats,
    worldHeightAt,
    H,
    cellIndex,
    inSwamp,
    n,
    N,
    pathPoints,
    pondLevel,
    pondShoreFraction,
    rand,
    riverWidth,
    S,
    xs,
  } = ctx;

  feats.rivers.forEach(setRiverLevels);
  layMeadowGrass();
  feats.springPonds.forEach(springPondRows);
  for (const river of feats.rivers) riverDressingRows(river);
  feats.ponds.forEach(pondRows);

  // A river's path with every point pulled just inside the map.
  function pathInsideMap(river) {
    return river.path.map(([x, z]) => [clamp(x, EDGE_MARGIN, S - EDGE_MARGIN), clamp(z, EDGE_MARGIN, S - EDGE_MARGIN)]);
  }

  // Work out the water level at every point of a river, and the width of its stream. There is no river row, as in
  // Valley: the channel is carved into the field and the spring's water finds its own way down it. The levels stay
  // for the checks and the preview.
  function setRiverLevels(river) {
    const path = pathInsideMap(river);
    if (path.length < 2) return;
    const pondAt = (x, z) => feats.ponds.find(pond => pondShoreFraction(pond, x, z) < 1);

    // Going downstream the level only ever falls: in a pond it is the pond's level, elsewhere it lies just under the
    // ground and at least a little below the point before.
    let waterLevel = NO_LEVEL;
    const levels = path.map(([x, z]) => {
      const pond = pondAt(x, z);
      let level;
      if (pond) level = Math.min(waterLevel, BASE + pond.lev);
      else level = Math.min(waterLevel - RIVER_STEP_DOWN, worldHeightAt(x, z) - RIVER_DEPTH_BELOW_GROUND);
      waterLevel = Math.max(NO_FLOOR, level);
      return [x, z, waterLevel, pond];
    });

    // Then back upstream, lifting any point that ended up too low: flat through a pond, else always falling.
    for (let i = levels.length - 2; i >= 0; i--) {
      const here = levels[i];
      const downstream = levels[i + 1];
      const samePond = here[3] && here[3] === downstream[3];
      here[2] = Math.max(here[2], downstream[2] + (samePond ? 0 : RIVER_STEP_DOWN));
    }
    river.levels = levels;
    river.RW = Math.max(MIN_STREAM_WIDTH, riverWidth * STREAM_WIDTH_FRACTION);
  }

  // The meadow grass goes down before any water dressing, so the sedge, mud and scrub are laid over it, not under it.
  function layMeadowGrass() {
    addRow(
      `{ tool = "vegetation", kinds = ["grass"], x = ${S / 2}, z = ${S / 2}, radius = ${Math.ceil(S * 0.8)}, hardness = 1, slope_max_deg = 36, points = [[${S / 2}, ${S / 2}, 0], [${S / 2}, ${S / 2}, 0]] }`,
      "vegetation",
    );
  }

  // The real shoreline of a basin at its level: where the water meets the ground along every grid edge, in order round
  // the pond, with a point between any two that stand far apart so a brush along it leaves no gaps.
  function shorelineOf(basin, level, centreX, centreZ) {
    // every grid edge that runs from a cell in the basin to one outside it is crossed by the shore somewhere
    const crossings = [];
    for (let cell = 0; cell < N; cell++) {
      if (!basin[cell]) continue;
      const row = (cell / n) | 0;
      const col = cell % n;
      for (const [dRow, dCol] of GRID_NEIGHBOURS) {
        const neighbourRow = row + dRow;
        const neighbourCol = col + dCol;
        if (neighbourRow < 0 || neighbourCol < 0 || neighbourRow >= n || neighbourCol >= n) continue;
        const neighbour = neighbourRow * n + neighbourCol;
        if (basin[neighbour]) continue;
        // how far along the edge the ground climbs through the water level
        const t = clamp((level - H[cell]) / (H[neighbour] - H[cell] || 1e-6), 0, 1);
        crossings.push([xs[col] + dCol * STEP * t, xs[row] + dRow * STEP * t]);
      }
    }
    // in order round the pond: by the angle from its centre
    const angleOf = point => atan2(point[1] - centreZ, point[0] - centreX);
    crossings.sort((a, b) => angleOf(a) - angleOf(b));

    const shoreline = [];
    crossings.forEach((point, k) => {
      shoreline.push(point);
      const next = crossings[(k + 1) % crossings.length];
      const gap = hypot(next[0] - point[0], next[1] - point[1]);
      if (gap > SHORE_GAP_MIN && gap < SHORE_GAP_MAX) {
        shoreline.push([(point[0] + next[0]) / 2, (point[1] + next[1]) / 2]);
      }
    });
    return shoreline;
  }

  // Valley's site-wide swamp settings, laid on each body of level water (unbaked: a player site has no water bake).
  // level is the water's height above BASE.
  function swampRow(x, z, radius, level, seed) {
    return `{ tool = "swamp", x = ${f1(x)}, z = ${f1(z)}, radius = ${f1(radius)}, hardness = 0.5, height = ${f2(BASE + level)}, material = "topsoil", basin = 0, shore = 1, bed = 0.5, density = 0.5, tussock_radius = 0.5, tussock_height = 0.45, tussock_fraction = 0.06, sedge = "ditch", sedge_depth = 0.01, rim = "scrub", baked = false, reach = 2, min_depth = 0.03, seed = ${seed} }`;
  }

  // The level water of a spring pond or a pond, and the swamp bed under it. Too small a disc gets neither.
  function levelWaterRows(pond, group) {
    if (pond.disc <= MIN_WATER_DISC) return;
    addRow(
      `{ tool = "water_level", x = ${f1(pond.x)}, z = ${f1(pond.z)}, radius = ${f1(pond.disc)}, height = ${f2(BASE + pond.lev)} }`,
      group,
    );
    addRow(swampRow(pond.x, pond.z, pond.disc, pond.lev, pond.sk), group);
  }

  // A band of topsoil painted along a shoreline.
  function shoreSoilRow(shoreline) {
    return `{ tool = "paint", material = "topsoil", x = ${f1(shoreline[0][0])}, z = ${f1(shoreline[0][1])}, radius = 6, thickness = 0.4, hardness = 0.5, points = ${pathPoints(shoreline)} }`;
  }

  // A spring pond: its level water and swamp bed, the spring that feeds it, soil at the water's edge, and its label.
  function springPondRows(springPond) {
    const group = "rivers/springs";
    levelWaterRows(springPond, group);
    addRow(
      `{ tool = "spring", x = ${f1(springPond.x)}, z = ${f1(springPond.z)}, radius = 3, rate = ${p.flow}, closed_edge = ${Math.round(springPond.edge + springPond.r + 12)} }`,
      group,
    );
    // soil and reeds right at the water's edge
    const shoreline = shorelineOf(springPond.basin, springPond.lev, springPond.x, springPond.z);
    if (shoreline.length > 1) addRow(shoreSoilRow(shoreline), group);
    feats.labels.push({ text: "Spring", x: springPond.x, z: springPond.z });
  }

  // Each river dressed as Valley's stream is: a thin swamp under it, no meadow grass in the channel, sedge along the
  // water's edges and out into the shallows, scrub and heath here and there on them. Nothing is laid where a pond or
  // swamp already dresses the water.
  function riverDressingRows(river) {
    const group = "rivers/banks";
    const noiseSeed = Math.floor(rand(1, 9999));
    const centreline = pointsAlong(pathInsideMap(river), BANK_POINT_SPACING);

    // true where no pond, swamp or spring pond already dresses the water
    const undressed = (x, z) =>
      pondLevel[cellIndex(x, z)] < -1e8 &&
      !inSwamp(x, z, 2) &&
      !feats.springPonds.some(springPond => hypot(x - springPond.x, z - springPond.z) < springPond.r * 1.2);

    // the channel's width at the path point nearest to (x, z)
    const channelWidthAt = (x, z) => {
      let nearest = 1e9;
      let width = riverWidth;
      river.path.forEach((point, k) => {
        const dist = hypot(point[0] - x, point[1] - z);
        if (dist < nearest) {
          nearest = dist;
          width = river.ch ? river.ch.Wq[k] : riverWidth;
        }
      });
      return width;
    };

    // Under the river, a thin swamp: Valley's own swamp bed (wet soil, tussocks, a scrub rim). The game's swamp is a
    // disc of level water, and on a falling bed each disc wets only the stretch from a little above its middle down to
    // its lower edge, so discs set apart show as separate dots. They go every few metres instead, each a hand's depth
    // over the bed at its own middle, so the wet stretches overlap into one strip that steps down with the bed. None
    // on the steep runs, where the film would pile up at the low end of a disc.
    function riverBedSwampRows() {
      let sinceLastDisc = 1e9; // m along the river; starts large so the first point that fits gets a disc
      for (let k = 1; k + 1 < centreline.length; k++) {
        const [x, z] = centreline[k];
        const upstream = centreline[Math.max(0, k - 2)];
        const downstream = centreline[Math.min(centreline.length - 1, k + 2)];
        const radius = Math.max(RIVER_SWAMP_RADIUS, channelWidthAt(x, z) / 2 + 1.5);
        sinceLastDisc += hypot(x - centreline[k - 1][0], z - centreline[k - 1][1]);
        if (sinceLastDisc < RIVER_SWAMP_SPACING) continue;
        const discInsideMap = !(x < radius || z < radius || x > S - radius || z > S - radius);
        if (!discInsideMap || !undressed(x, z)) continue;
        // how far the bed falls from one side of the disc to the other
        const bedSlope =
          (heightAt(upstream[0], upstream[1]) - heightAt(downstream[0], downstream[1])) /
          (hypot(downstream[0] - upstream[0], downstream[1] - upstream[1]) || 1);
        const fallAcrossDisc = bedSlope * 2 * radius;
        if (fallAcrossDisc > RIVER_SWAMP_MAX_FALL) continue;
        addRow(swampRow(x, z, radius, heightAt(x, z) + RIVER_SWAMP_DEPTH, noiseSeed + k), "rivers/bed");
        sinceLastDisc = 0;
      }
    }

    // Lines that follow the river a set distance to one side of its centreline. offsetFor(channelWidth) gives that
    // distance (negative for the other side). A line is broken where the point leaves the map, where the water is
    // already dressed, or where keep(k) says no; pieces too short to brush are dropped.
    function bankLines(offsetFor, keep) {
      const lines = [];
      let line = [];
      const last = centreline.length - 1;
      for (let k = 0; k <= last; k++) {
        const [centreX, centreZ] = centreline[k];
        // the unit vector square to the river here, from the points before and after
        const before = centreline[Math.max(0, k - 1)];
        const after = centreline[Math.min(last, k + 1)];
        const length = hypot(after[0] - before[0], after[1] - before[1]) || 1;
        const sideX = -(after[1] - before[1]) / length;
        const sideZ = (after[0] - before[0]) / length;
        const offset = offsetFor(channelWidthAt(centreX, centreZ));
        const x = centreX + sideX * offset;
        const z = centreZ + sideZ * offset;
        const onMap = x > EDGE_MARGIN && z > EDGE_MARGIN && x < S - EDGE_MARGIN && z < S - EDGE_MARGIN;
        if (onMap && undressed(centreX, centreZ) && keep(k)) {
          line.push([x, z]);
        } else {
          if (line.length >= MIN_RUN_POINTS) lines.push(line);
          line = [];
        }
      }
      if (line.length >= MIN_RUN_POINTS) lines.push(line);
      return lines;
    }

    // One row per line, made by rowFor(points); a very long line is cut into several rows.
    function addRowsAlong(lines, rowFor) {
      for (const line of lines) {
        for (let start = 0; start < line.length; start += MAX_POINTS_PER_ROW) {
          const part = line.slice(start, start + MAX_POINTS_PER_ROW + 1);
          if (part.length > 1) addRow(rowFor(part), group);
        }
      }
    }

    // The channel cleared of meadow grass.
    function clearChannelGrass() {
      const alongCentre = bankLines(
        () => 0,
        () => true,
      );
      addRowsAlong(
        alongCentre,
        points =>
          `{ tool = "vegetation_thin", kinds = ["grass", "hay", "lawn", "flowers"], x = ${f1(points[0][0])}, z = ${f1(points[0][1])}, radius = ${f1(riverWidth * 0.5 + 0.5)}, hardness = 0.5, points = ${pathPoints(points)} }`,
      );
    }

    // Scrub and heath tufts here and there along the top of each bank, in patches picked by noise along the river.
    // No mud strips on the banks: on dry meadow a topsoil band reads as a hard brown sausage (in game, 2026-12-11).
    function bankScrubRows() {
      for (const bankSide of [-1, 1]) {
        const metresAlong = k => k * BANK_POINT_SPACING;
        const topOfBank = bankLines(
          channelWidth => bankSide * (channelWidth * 0.5 + SCRUB_BANK_OFFSET),
          k => fbm(metresAlong(k), bankSide * 130, SCRUB_PATCH_SCALE, 2, noiseSeed + 7) > SCRUB_PATCH_THRESHOLD,
        );
        addRowsAlong(topOfBank, points => {
          const everyOtherPoint = points.filter((point, k) => k % 2 === 0);
          return `{ tool = "vegetation", kinds = ["scrub", "heath"], x = ${f1(points[0][0])}, z = ${f1(points[0][1])}, radius = 3.5, hardness = 0.4, strength = 0.45, points = ${pathPoints(everyOtherPoint)} }`;
        });
      }
    }

    riverBedSwampRows();
    clearChannelGrass();
    bankScrubRows();
  }

  // A pond: its level water and swamp bed, and a muddy, grassy fringe right where the water meets the meadow, as
  // Valley's ponds have.
  function pondRows(pond) {
    const group = "rivers/ponds";
    levelWaterRows(pond, group);
    const shoreline = shorelineOf(pond.basin, pond.lev, pond.x, pond.z);
    if (shoreline.length < 2) return;
    addRow(shoreSoilRow(shoreline), group);
  }
}
