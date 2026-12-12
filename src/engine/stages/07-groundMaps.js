// Slope, forest and other per-cell maps that the rows are laid from.
import { atan, hypot } from "../dmath.js";
import { fbm, clamp } from "../util.js";
import { STEP } from "../constants.js";

// What forestKind() answers for a point.
const NO_TREES = 0;
const PINE = 1;
const BIRCH = 2;

const HOLLOW_RADIUS_CELLS = 6; // the hollow map compares a cell with the mean of the cells this far around it (60 m)
const FULL_SUN_GRADE = 0.15; // a north-south grade this steep counts as fully sunny or fully shaded
const TREELINE_THINNING_FROM = 0.7; // share of the tree line height where the forest starts to thin out
const MAX_FOREST_SLOPE = 28; // degrees: no trees on steeper ground
const BRUSH_REACH = 10; // metres: a brush reaches about 11 m
const MAX_SLOPE_UNDER_BRUSH = 30; // degrees

export function groundMaps(ctx) {
  const {
    cellIndex,
    spawnClearRadius,
    p,
    heightAt,
    BASE,
    feats,
    H,
    heightScale,
    inSwamp,
    n,
    N,
    nearLoadout,
    noiseSeed,
    riverDist,
    riverWidth,
    S,
    START,
    WATER,
    xs,
  } = ctx;

  // The per-cell maps this stage fills.
  const SLOPE = new Float32Array(N); // slope in degrees
  const WET = new Float32Array(N); // noise: where the ground is damper (positive) or drier (negative)
  const HOLLOW = new Float32Array(N); // metres under the mean of the ground within 60 m (negative on a rise)
  const SUNNY = new Float32Array(N); // -1 a slope facing north, +1 one facing south
  const TREES = new Float32Array(N); // how well trees do there
  const treeline = p.treeline * heightScale; // the height where the forest ends

  // Work out the slope of every cell from its neighbours' heights. The waterLevels stage calls this again once it
  // has finished the ground.
  const refreshSlope = () => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        // a cell on the map's border has a neighbour on one side only, so the run is one grid step, not two
        const runX = STEP * (j > 0 && j < n - 1 ? 2 : 1);
        const runZ = STEP * (i > 0 && i < n - 1 ? 2 : 1);
        const gradeX = (H[i * n + Math.min(n - 1, j + 1)] - H[i * n + Math.max(0, j - 1)]) / runX;
        const gradeZ = (H[Math.min(n - 1, i + 1) * n + j] - H[Math.max(0, i - 1) * n + j]) / runZ;
        SLOPE[i * n + j] = (atan(hypot(gradeX, gradeZ)) * 180) / Math.PI;
      }
  };

  // Fill the wetness map: broad damp and dry patches with smaller ones on top.
  const fillWetness = () => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        WET[id] = fbm(xs[j], xs[i], 260, 4, noiseSeed + 121) + 0.45 * fbm(xs[j], xs[i], 70, 3, noiseSeed + 131);
      }
  };

  // Forest follows the ground. Every cell gets a score for how well trees do there: best in the valleys and hollows,
  // near water and on shaded slopes; worse on the divides, on dry sunny slopes, on level benches (which stay meadow)
  // and towards the tree line, where the forest thins out. This also fills the hollow and sunny maps it scores from.
  const scoreGroundForTrees = () => {
    // A summed-area table of H: heightSums[i * rowLength + j] is the sum of the heights of all cells above and left
    // of (i, j). It gives the mean height of any rectangle of cells from four lookups.
    const rowLength = n + 1;
    const heightSums = new Float64Array(rowLength * rowLength);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        heightSums[(i + 1) * rowLength + j + 1] =
          H[i * n + j] +
          heightSums[i * rowLength + j + 1] +
          heightSums[(i + 1) * rowLength + j] -
          heightSums[i * rowLength + j];

    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;

        // hollow: the mean height of the square of cells around this one, less its own height
        const i0 = Math.max(0, i - HOLLOW_RADIUS_CELLS);
        const i1 = Math.min(n, i + HOLLOW_RADIUS_CELLS + 1);
        const j0 = Math.max(0, j - HOLLOW_RADIUS_CELLS);
        const j1 = Math.min(n, j + HOLLOW_RADIUS_CELLS + 1);
        const meanAround =
          (heightSums[i1 * rowLength + j1] -
            heightSums[i0 * rowLength + j1] -
            heightSums[i1 * rowLength + j0] +
            heightSums[i0 * rowLength + j0]) /
          ((i1 - i0) * (j1 - j0));
        HOLLOW[id] = meanAround - H[id];

        // sunny: ground that drops towards the south (larger z) faces the sun
        const gradeZ = (H[Math.min(n - 1, i + 1) * n + j] - H[Math.max(0, i - 1) * n + j]) / (2 * STEP);
        SUNNY[id] = clamp(-gradeZ / FULL_SUN_GRADE, -1, 1);

        // the score
        const h = H[id];
        const inHollow = clamp(HOLLOW[id] / 4, -1.2, 1.2);
        const nearRiver = 0.6 * (1 - clamp(riverDist[id] / 110, 0, 1));
        const inSun = 0.45 * SUNNY[id];
        const levelBench = SLOPE[id] < 4 && HOLLOW[id] < 1.5 ? 0.4 : 0;
        const nearTreeline = 1.6 * clamp((h - TREELINE_THINNING_FROM * treeline) / (0.3 * treeline), 0, 1);
        const dampGround = 0.55 * WET[id];
        TREES[id] = inHollow + nearRiver - inSun - levelBench - nearTreeline + dampGround;
      }
  };

  refreshSlope();
  fillWetness();
  scoreGroundForTrees();

  // The Forest cover setting takes that share of the site, best ground first, so the woods fill the valleys and
  // climb the shaded sides while the ridges stay open. treesFrom is the score the forest starts at.
  const sortedScores = Float32Array.from(TREES).sort();
  const treesFrom = sortedScores[Math.round((N - 1) * clamp(1 - p.cover / 100, 0, 1))];

  const slopeAt = (x, z) => SLOPE[cellIndex(x, z)];
  const hollowAt = (x, z) => HOLLOW[cellIndex(x, z)];
  const sunnyAt = (x, z) => SUNNY[cellIndex(x, z)];
  const worldHeightAt = (x, z) => BASE + heightAt(x, z);
  // is (x, z) on the map, at least `margin` metres in from its edge?
  const insideMap = (x, z, margin = 6) => x >= margin && z >= margin && x <= S - margin && z <= S - margin;

  // Which trees grow at (x, z): none, pine or birch. The checks run in order, and the first that applies decides.
  const forestKind = (x, z) => {
    const h = heightAt(x, z);
    const slope = slopeAt(x, z);
    const id = cellIndex(x, z);

    // no trees in or by the water, above the tree line or on steep ground
    if (!(h > WATER + 1.5 && h < treeline && slope < MAX_FOREST_SLOPE)) return NO_TREES;
    // a brush reaches ~11 m: no stand where any ground that close is too steep to hold trees, or its soil shows dark and bare
    const steepestNearby = Math.max(
      slopeAt(x + BRUSH_REACH, z),
      slopeAt(x - BRUSH_REACH, z),
      slopeAt(x, z + BRUSH_REACH),
      slopeAt(x, z - BRUSH_REACH),
    );
    if (steepestNearby > MAX_SLOPE_UNDER_BRUSH) return NO_TREES;

    // no trees on the river banks, at the sell point, in the swamps or in the clearings
    if (riverDist[cellIndex(x, z)] < riverWidth * 0.8 + 12) return NO_TREES;
    if (nearLoadout(x, z, 6)) return NO_TREES;
    if (inSwamp(x, z, 4)) return NO_TREES;
    if (feats.clearings.some(clearing => hypot(x - clearing.x, z - clearing.z) < clearing.r)) return NO_TREES;
    // the open ground around the start, with a ragged edge
    const distFromStart = hypot(x - START[0], z - START[1]);
    if (distFromStart * (1 + 0.45 * fbm(x, z, 90, 3, noiseSeed + 93)) < spawnClearRadius) return NO_TREES;
    // no trees in the craters
    for (const crater of feats.craters) if (hypot(x - crater.x, z - crater.z) < crater.r * 0.75) return NO_TREES;

    for (const mesa of feats.mesas) {
      if (hypot(x - mesa.x, z - mesa.z) > mesa.r + 60) continue;
      const mesaValue = mesa.v(x, z); // around zero on the mesa's cliff, positive on its top
      if (mesaValue > -0.12 && mesaValue < 0.06) return NO_TREES; // cliffs and rims stay open
      if (mesaValue >= 0.06) return fbm(x, z, 70, 3, noiseSeed + 620) > 0.08 ? PINE : NO_TREES; // pine groves on the tops
    }

    // the belt of pines across the way to the rich ore
    for (const barrier of feats.barriers || [])
      for (const point of barrier) {
        const beltHalfWidth = 20 * (1 + 0.4 * fbm(x, z, 40, 2, noiseSeed + 811));
        if (hypot(x - point[0], z - point[1]) < beltHalfWidth) return PINE;
      }

    // only the ground that scores well enough is forest; the noise makes the stand's edge ragged, never the grid's
    if (TREES[id] + 0.22 * fbm(x, z, 45, 3, noiseSeed + 503) < treesFrom) return NO_TREES;

    // birch by the water, in the wet hollows and on the low sunny slopes; pine in the shade and higher up
    const birchGround =
      riverDist[id] < riverWidth + 45 ||
      (HOLLOW[id] > 2.5 && WET[id] > 0) ||
      (SUNNY[id] > 0.25 && h < 0.45 * treeline) ||
      fbm(x, z, 120, 2, noiseSeed + 505) > 0.42;
    return birchGround && h < 0.6 * treeline ? BIRCH : PINE;
  };

  Object.assign(ctx, {
    refreshSlope,
    forestKind,
    worldHeightAt,
    hollowAt,
    insideMap,
    SLOPE,
    slopeAt,
    sunnyAt,
    treeline,
  });
}
