// Sedge in the deeper water of ponds, spring ponds, swamps and rivers.
import { SEDGE_DEPTH } from "../tuning.js";
import { hypot } from "../dmath.js";
import { clamp, fbm, f1 } from "../util.js";
import { STEP } from "../constants.js";

const [SEDGE_MIN_DEPTH, SEDGE_MAX_DEPTH] = SEDGE_DEPTH;
const NOT_IN_WATER = -1; // a depth that never grows sedge

// Sedge grows in patches: only where a noise of this scale is above the threshold.
const PATCH_SCALE = 22; // m
const PATCH_THRESHOLD = -0.3;

// Still water is sampled on a jittered square lattice.
const LATTICE_SPACING = 3; // m
const LATTICE_JITTER = 1.2; // m
const JITTER_SCALE = 5; // m
const SPRING_POND_REACH = 1.4; // the lattice's half side, in radii
const POND_REACH = 1.4;
const SWAMP_REACH = 1.5;

const EDGE_MARGIN = 1; // m: no sedge this close to the map's edge

// Rivers.
const SLOPE_SPAN = 2; // the bed's slope and direction are taken this many path points to either side
const MIN_BED_SLOPE = 0.002;
const MAX_FLOW_DEPTH = 0.7; // m
const BED_PROBE_SPACING = 1.5; // m across the channel, to find its lowest point
const ACROSS_SPACING = 2.5; // m between sedge samples across the channel
const ALONG_OFFSETS = [0, 1.5]; // m downstream of the path point, for each sample across

const TILE = 120; // m: the sedge points are split into rows by tile, so each row stays local

// Sedge (the game's "ditch" plant) goes only where the water stands a little deeper, 0.3-1 m, as the user wants it
// (in game, 2026-12-11), never on the shore or the shallow edge. The depth of ponds, spring ponds and swamps comes
// from their level. The depth of a river comes from the water a spring's flow makes over the bed (deeper where the
// river is gentle, shallow on steep runs) plus any pool the bed holds.
export function sedgeRows(ctx) {
  const {
    p,
    addRow,
    heightAt,
    feats,
    H,
    hydro,
    cellIndex,
    inSwamp,
    n,
    noiseSeed,
    pathPoints,
    pondLevel,
    riverWidth,
    S,
  } = ctx;

  const sedgeSeed = noiseSeed + 911;
  const sedgePoints = [];

  // The level water fills to at a point, which is where the bed holds a pool. It is the hydrology's fill level,
  // blended between the four cells round the point; a cell the fill never reached counts as its own ground height.
  const fillLevel = hydro.F;
  function pooledLevelAt(x, z) {
    const gridX = clamp(x / STEP, 0, n - 1.001);
    const gridZ = clamp(z / STEP, 0, n - 1.001);
    const j = gridX | 0;
    const i = gridZ | 0;
    const u = gridX - j;
    const v = gridZ - i;
    const cell = i * n + j;
    const levelOf = k => (fillLevel[k] === Infinity ? H[k] : fillLevel[k]);
    return (
      levelOf(cell) * (1 - u) * (1 - v) +
      levelOf(cell + 1) * u * (1 - v) +
      levelOf(cell + n) * (1 - u) * v +
      levelOf(cell + n + 1) * u * v
    );
  }

  const tooNearEdge = (x, z) => x < EDGE_MARGIN || z < EDGE_MARGIN || x > S - EDGE_MARGIN || z > S - EDGE_MARGIN;

  // Keep a point for sedge if the water there has the right depth and the point falls in a patch.
  function plantIfDeepEnough(x, z, depth) {
    if (depth >= SEDGE_MIN_DEPTH && depth <= SEDGE_MAX_DEPTH && fbm(x, z, PATCH_SCALE, 2, sedgeSeed) > PATCH_THRESHOLD)
      sedgePoints.push([x, z]);
  }

  // Try a jittered lattice of points over the square round a body of still water. depthAt gives the water's depth
  // at a point.
  function plantStillWater(centreX, centreZ, reach, depthAt) {
    for (let z = centreZ - reach; z <= centreZ + reach; z += LATTICE_SPACING)
      for (let x = centreX - reach; x <= centreX + reach; x += LATTICE_SPACING) {
        const jitteredX = x + LATTICE_JITTER * fbm(x, z, JITTER_SCALE, 1, sedgeSeed + 1);
        const jitteredZ = z + LATTICE_JITTER * fbm(x, z, JITTER_SCALE, 1, sedgeSeed + 2);
        if (tooNearEdge(jitteredX, jitteredZ)) continue;
        plantIfDeepEnough(jitteredX, jitteredZ, depthAt(jitteredX, jitteredZ));
      }
  }

  // The depth of a body of still water at a point: its level less the ground, and only inside its basin.
  const depthIn = (basin, level) => (x, z) => (basin && basin[cellIndex(x, z)] ? level - heightAt(x, z) : NOT_IN_WATER);

  function plantSpringPonds() {
    for (const spring of feats.springPonds)
      plantStillWater(spring.x, spring.z, spring.r * SPRING_POND_REACH, depthIn(spring.basin, spring.lev));
  }

  function plantPonds() {
    for (const pond of feats.ponds)
      plantStillWater(pond.x, pond.z, pond.r * pond.e * POND_REACH, depthIn(pond.basin, pond.lev));
  }

  function plantSwamps() {
    for (const swamp of feats.swamps)
      plantStillWater(swamp.x, swamp.z, swamp.r * SWAMP_REACH, depthIn(swamp.basin, swamp.L));
  }

  // Walk each river's path and try points across the channel at every path point. Stretches inside a pond or a swamp
  // are skipped: the still water already covers them.
  function plantRivers() {
    for (const river of feats.rivers) {
      const path = river.path;
      const last = path.length - 1;
      for (let k = 0; k <= last; k++) {
        // The river's direction and the bed's slope here, taken over a few path points to either side.
        const before = Math.max(0, k - SLOPE_SPAN);
        const after = Math.min(last, k + SLOPE_SPAN);
        const from = path[before];
        const to = path[after];
        const span = hypot(to[0] - from[0], to[1] - from[1]) || 1;
        const bedSlope = Math.max(MIN_BED_SLOPE, (river.bed[before] - river.bed[after]) / span);
        const acrossX = -(to[1] - from[1]) / span;
        const acrossZ = (to[0] - from[0]) / span;

        const [centreX, centreZ] = path[k];
        if (pondLevel[cellIndex(centreX, centreZ)] > -1e8 || inSwamp(centreX, centreZ, 0)) continue;

        // The water's surface: the lowest point of the bed plus the depth the flow makes (less on steep runs), or
        // the level of a pool the bed holds, whichever is higher.
        const halfWidth = (river.ch ? river.ch.Wq[k] : riverWidth) * 0.5;
        const flowDepth = Math.min(MAX_FLOW_DEPTH, ((p.flow * 0.035) / (halfWidth * 1.2 * Math.sqrt(bedSlope))) ** 0.6);
        let lowestBed = 1e9;
        for (let across = -halfWidth; across <= halfWidth; across += BED_PROBE_SPACING)
          lowestBed = Math.min(lowestBed, heightAt(centreX + acrossX * across, centreZ + acrossZ * across));
        const surface = Math.max(lowestBed + flowDepth, pooledLevelAt(centreX, centreZ));

        for (let across = -halfWidth; across <= halfWidth; across += ACROSS_SPACING)
          for (const along of ALONG_OFFSETS) {
            const x = centreX + acrossX * across + ((to[0] - from[0]) / span) * along;
            const z = centreZ + acrossZ * across + ((to[1] - from[1]) / span) * along;
            if (tooNearEdge(x, z)) continue;
            plantIfDeepEnough(x, z, surface - heightAt(x, z));
          }
      }
    }
  }

  // Write the points as vegetation rows, one row per tile, so each row stays local.
  function addSedgeRows() {
    const pointsByTile = new Map();
    for (const point of sedgePoints) {
      const key = Math.floor(point[0] / TILE) + "," + Math.floor(point[1] / TILE);
      if (!pointsByTile.has(key)) pointsByTile.set(key, []);
      pointsByTile.get(key).push(point);
    }
    for (const tilePoints of pointsByTile.values())
      addRow(
        `{ tool = "vegetation", kinds = ["ditch"], x = ${f1(tilePoints[0][0])}, z = ${f1(tilePoints[0][1])}, radius = 2.2, hardness = 0.4, strength = 0.75, points = ${pathPoints(tilePoints)} }`,
        "rivers/sedge in deeper water",
      );
  }

  plantSpringPonds();
  plantPonds();
  plantSwamps();
  plantRivers();
  addSedgeRows();
  feats.sedgePts = sedgePoints.length;
}
