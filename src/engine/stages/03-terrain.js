// The height of every cell: rolling ground, the range, the highland, hills, stepped peaks, mesas, craters and ravines,
// then the terraces, the spawn and its meadow, the canyon, the big swamp's hollow, and last the weathering.
import {
  CANYON_BANK,
  CANYON_WALL_AT,
  CANYON_WALL_HEIGHT,
  HILL_SCALE,
  TERRACE_BLUR,
  TERRACE_RISER,
  VALLEY_DEPTH,
  VALLEY_RIDGE,
} from "../tuning.js";
import { erode, shapeValleys } from "../erosion.js";
import { neighbours8 } from "../hydrology.js";
import { atan2, cos, exp, hypot, sin } from "../dmath.js";
import { fbm, ridged, sstep, terrace, clamp, lerp } from "../util.js";
import { STEP } from "../constants.js";

// All distances are metres. Noise calls read fbm(x, z, feature size, octaves, seed); each layer of noise adds its own
// number to the site's noise seed so no two layers share a pattern.

const NOT_FOUND = 1e9; // "further than anything": the starting value when looking for the nearest or the lowest

// mesas
const MESA_REACH = 120; // beyond a mesa's radius: no mesa shape is looked up further out than this
const MESA_APRON_EDGE = -0.22; // the value of a mesa's shape field where its talus apron starts

// terraces
const TERRACE_BLUR_PASSES = 3; // box blurs in a row: three come out close to a round, soft blur
const CLEAN_STEPS_ABOVE = 0.75; // terrace strength above which a cell records its step height
const TERRACE_BASE_ABOVE = 0.4; // terrace strength above which a cell records the smooth ground under the steps

// the spawn
const SPAWN_SHIFT_MAX = 60; // how far along the edge the spawn may move from the place the layout kept for it
const SPAWN_SHIFT_STEP = 20;
const SPAWN_CLEAR_OF_CANYON = 90; // beyond the spawn's own clear radius
const SPAWN_CLEAR_OF_SWAMP = 210; // in the big swamp's own distance (see bigSwampDistance)
const SPAWN_CLEAR_OF_LANDMARK = 90; // beyond a stepped peak's, crater's or mesa's radius
const SPAWN_VIEW_DISTANCES = [100, 180, 260]; // towards the range: where the ground the spawn looks out over is sampled
const SPAWN_VIEW_SIDES = [-0.06, 0, 0.06]; // either side of straight ahead, as a share of the map's side
const SPAWN_ROUGHNESS_RING = 40; // radius of the ring of eight points that measures how uneven a candidate is
const MEADOW_FADE = 35; // width of the band where the meadow eases back into the ground around it

// the canyon
const CANYON_REACH = 260; // the canyon shapes no ground further than this from its path

// the big swamp's hollow
const HOLLOW_FLOOR_RADIUS = 95; // the near-flat floor, in the big swamp's own distance
const HOLLOW_RADIUS = 170; // the hollow's sides have risen to the land around by here

// ground that must stay dry: everything well clear of the big swamp and the canyon stands over the water
const DRY_BEYOND_SWAMP = 185;
const DRY_BEYOND_CANYON = 60;
const DRY_HEIGHT_OVER_WATER = 2.5;

// A soft blur of a square grid of values: box blurs along the rows and then down the columns, a few times over. Each
// box is a running sum, and near the map's edge it averages only the cells that exist.
function blurred(field, n, radius) {
  const result = field.slice();
  const rowBlurred = new Float32Array(field.length);
  for (let pass = 0; pass < TERRACE_BLUR_PASSES; pass++) {
    // along each row: result -> rowBlurred
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let j = -radius; j <= radius; j++)
        if (j >= 0 && j < n) {
          sum += result[i * n + j];
          count++;
        }
      for (let j = 0; j < n; j++) {
        rowBlurred[i * n + j] = sum / count;
        const leaving = j - radius;
        const entering = j + radius + 1;
        if (leaving >= 0) {
          sum -= result[i * n + leaving];
          count--;
        }
        if (entering < n) {
          sum += result[i * n + entering];
          count++;
        }
      }
    }
    // down each column: rowBlurred -> result
    for (let j = 0; j < n; j++) {
      let sum = 0;
      let count = 0;
      for (let i = -radius; i <= radius; i++)
        if (i >= 0 && i < n) {
          sum += rowBlurred[i * n + j];
          count++;
        }
      for (let i = 0; i < n; i++) {
        result[i * n + j] = sum / count;
        const leaving = i - radius;
        const entering = i + radius + 1;
        if (leaving >= 0) {
          sum -= rowBlurred[leaving * n + j];
          count--;
        }
        if (entering < n) {
          sum += rowBlurred[entering * n + j];
          count++;
        }
      }
    }
  }
  return result;
}

export function terrain(ctx) {
  const {
    p,
    bigSwampLevel,
    distToCanyonPath,
    feats,
    featureScale,
    gorgeOn,
    heightScale,
    highlandCentre,
    lakeCentre,
    lakeOn,
    lakeScale,
    mapScale,
    n,
    N,
    noiseSeed,
    canyonPath,
    canyonLength,
    canyonPathDist,
    rnd,
    START_AUTO,
    toLocal,
    toWorld,
    WATER,
    xs,
  } = ctx;

  const S = (n - 1) * STEP;
  const H = new Float32Array(N);
  const unsteppedH = new Float32Array(N); // the high ground before it is cut into terraces
  const steppedH = new Float32Array(N); // the height right after terracing, where there are terraces
  const terraceMask = new Float32Array(N); // 0 to 1: how strongly a cell is terraced
  const cleanSteps = new Float32Array(N).fill(NaN); // the exact step height, where the terraces are strong
  const terraceBase = new Float32Array(N).fill(NaN); // the smooth ground the steps were cut from
  const rangeMask = new Float32Array(N); // 0 to 1: how far into the range a cell is
  const jagMask = new Float32Array(N); // 0 to 1: the jagged, unterraced end of the range
  const canyonDist = new Float32Array(N).fill(NOT_FOUND); // distance to the canyon's path
  // the distance the canyon's walls are shaped by: uneven, so the rims wander
  const canyonWarp = new Float32Array(N).fill(NaN);
  const lakeDist = new Float32Array(N).fill(NOT_FOUND); // the big swamp's own distance (see bigSwampDistance)

  const jaggedAtFarSide = rnd() < 0.5; // which end of the range is the jagged one
  const rough = p.rough / 50; // the roughness setting, 1 at its middle value
  const spawnClearRadius = p.yard * 0.6 + p.clear;
  const meadowRadius = Math.max(spawnClearRadius, p.yard * 0.8 + 40);

  // ---- what each kind of landform adds to one cell. (x, z) is the cell; (wx, wz) is the same point pushed sideways
  // by noise, which the big shapes use so their outlines wander.

  // Rolling ground everywhere: broad swells, then finer and rougher detail scaled by the roughness setting.
  function rollingGround(x, z, wx, wz) {
    return (
      14 +
      13 * fbm(wx, wz, 300, 5, noiseSeed + 31) +
      7 * fbm(wx, wz, 170, 3, noiseSeed + 37) +
      8 * rough * fbm(wx, wz, 80, 4, noiseSeed + 41) +
      5 * rough * ridged(wx, wz, 110, 4, noiseSeed + 45) +
      2.5 * rough * fbm(x, z, 32, 2, noiseSeed + 59) +
      3 * rough * (ridged(x, z, 55, 4, noiseSeed + 57) - 0.3)
    );
  }

  // The mountain range along one edge: a raised base under ridged peaks, plus the summit if the site has one.
  // inRange is 0 to 1, how far into the range the cell is.
  function rangeRise(wx, wz, inRange) {
    const ridges = ridged(wx, wz, 260, 6, noiseSeed + 51) ** 1.4;
    let rise = inRange * (18 * heightScale + p.rangeH * heightScale * ridges);
    if (feats.summit) {
      const summit = feats.summit;
      rise += inRange * summit.h * heightScale * sstep(1 - hypot(wx - summit.x, wz - summit.z) / summit.r) ** 1.5;
    }
    return rise;
  }

  // The highland: a broad raised area around the canyon's middle, with an uneven outline.
  function highlandRise(x, z, wx, wz) {
    if (!(p.high > 0)) return 0;
    const fromCentre =
      hypot(wx - highlandCentre[0], wz - highlandCentre[1]) * (1 + 0.35 * fbm(x, z, 200, 3, noiseSeed + 47));
    return (
      sstep((400 * mapScale - fromCentre) / (120 * mapScale)) *
      (p.high * heightScale + 7 * rough * ridged(wx, wz, 90, 4, noiseSeed + 49))
    );
  }

  // Hills across the whole site: low, flat-topped rises in a wandering pattern, stepped like the rest of the high
  // ground so each gets its own short cliffs. None where the spawn's meadow will be, and lower inside the range.
  function hillRise(x, z, wx, wz, inRange) {
    if (!(p.hills > 0)) return 0;
    const pattern = fbm(wx, wz, HILL_SCALE * Math.max(0.6, mapScale * 1.5), 3, noiseSeed + 71);
    const awayFromSpawn = sstep((hypot(x - START_AUTO[0], z - START_AUTO[1]) - 110) / 80);
    return p.hills * heightScale * sstep((pattern + 0.1) / 0.2) * awayFromSpawn * (1 - 0.6 * inRange);
  }

  // A stepped peak's cone: broad, a little oval, with an uneven outline.
  function peakCone(peak, x, z, wx, wz) {
    const fromCentre =
      hypot((wx - peak.x - 25 * featureScale) * 0.8, (wz - peak.z) * 1.2) *
      (1 + 0.42 * fbm(x, z, 100, 3, noiseSeed + 57));
    return peak.h * sstep((peak.r - fromCentre) / peak.r) ** 0.9;
  }

  // A stepped peak's spur back to the range: highest at each end, a saddle between, its crest and flanks uneven.
  // It fades out where the peak's own cone already stands.
  function spurRise(peak, cone, x, z) {
    let nearestDist = NOT_FOUND;
    let nearestPoint = 0;
    for (let k = 0; k < peak.spur.length; k++) {
      const d = hypot(x - peak.spur[k][0], z - peak.spur[k][1]);
      if (d < nearestDist) {
        nearestDist = d;
        nearestPoint = k;
      }
    }
    const along = nearestPoint / (peak.spur.length - 1); // 0 at one end of the spur, 1 at the other
    const width = peak.spurW * (1 + 0.35 * fbm(x, z, 70, 2, noiseSeed + 67));
    if (!(nearestDist < width)) return 0;
    return (
      peak.h *
      (0.5 - 0.6 * along * (1 - along)) *
      (1 + 0.3 * fbm(x, z, 60, 2, noiseSeed + 69)) *
      sstep(1 - nearestDist / width) *
      (1 - sstep(cone / (peak.h * 0.5)))
    );
  }

  // A mesa: a talus apron, the main cliff band, an upper tier where the mesa's shape field rises highest, and a
  // gentle roll on the tops.
  function mesaRise(mesa, x, z) {
    if (hypot(x - mesa.x, z - mesa.z) > mesa.r + MESA_REACH) return 0;
    const shape = mesa.v(x, z);
    if (shape < MESA_APRON_EDGE) return 0;
    return (
      4 * sstep((shape + 0.22) / 0.22) +
      mesa.h * sstep(shape / 0.03) +
      mesa.h2 * sstep((shape - 0.25) / 0.025) +
      1.5 * fbm(x, z, 50, 2, noiseSeed + 63) * sstep(shape / 0.03)
    );
  }

  // A crater: a rim ring, lower where the rim is breached on one side, and a sunken floor inside it.
  function craterRise(crater, x, z) {
    const fromCentre = hypot(x - crater.x, z - crater.z) * (1 + 0.16 * fbm(x, z, 90, 3, noiseSeed + 81));
    if (!(fromCentre < crater.r * 2.2)) return 0;
    let angleFromBreach = atan2(z - crater.z, x - crater.x) - crater.breach;
    angleFromBreach = atan2(sin(angleFromBreach), cos(angleFromBreach)); // wrapped into -pi..pi
    const rimLeft = 1 - 0.8 * exp(-((angleFromBreach / 0.35) ** 2)); // 0.2 at the middle of the breach, 1 elsewhere
    return (
      (46 * heightScale + 14 * fbm(x, z, 50, 3, noiseSeed + 83)) *
        rimLeft *
        exp(-(((fromCentre - crater.r) / (50 * featureScale)) ** 2)) -
      10 * sstep((crater.r * 0.93 - fromCentre) / (70 * featureScale))
    );
  }

  // Ravines: sharp gullies cut into the low ground. None in the range or near a crater.
  function ravineCut(x, z, wx, wz, inRange) {
    if (!(p.rav > 0)) return 0;
    let awayFromCraters = 1;
    for (const crater of feats.craters)
      awayFromCraters *= sstep((hypot(x - crater.x, z - crater.z) - crater.r * 1.4) / 40);
    const gullies = ridged(wx + 300, wz - 200, 180, 4, noiseSeed + 85) ** 3;
    return 0.6 * p.rav * gullies * (1 - inRange) * awayFromCraters;
  }

  // ---- the steps of the stage

  // Build the ground cell by cell, one landform on top of another. Also records where the range is, where it is
  // jagged, how strongly each cell will be terraced, and the height of the high ground before the mesas, craters and
  // ravines (the terraces are cut from that).
  function raiseLandforms() {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        const wx = x + 110 * fbm(x, z, 380, 3, noiseSeed + 11);
        const wz = z + 110 * fbm(x, z, 380, 3, noiseSeed + 23);
        let h = rollingGround(x, z, wx, wz);

        // the range fills the strip of the site nearest its own edge
        const [acrossSite, fromRangeEdge] = toLocal(wx, wz);
        const inRange = sstep((p.rangeD / 100 - fromRangeEdge) / 0.29);
        rangeMask[id] = inRange;
        const range = rangeRise(wx, wz, inRange);
        h += range;

        // one end of the range is left jagged: no terraces there
        const fromJaggedEnd = jaggedAtFarSide ? acrossSite : 1 - acrossSite;
        const jagged = sstep((fromJaggedEnd - (p.jag / 100 - 0.05)) / -0.1);
        jagMask[id] = p.rangeH > 0 ? jagged : 0;

        const highland = highlandRise(x, z, wx, wz);
        h += highland;
        const hill = hillRise(x, z, wx, wz, inRange);
        h += hill;

        // The high ground in steps: flat benches, each ending in a short rise to the next. The cliffWalls stage later
        // cuts each rise to a wall at most one step tall, as Valley's terraces are. Here only the strength is set:
        // full on the range, the highland and the hills, none on the jagged end.
        terraceMask[id] = (1 - jagged) * sstep((range + highland) / 15 + hill / 5);

        // stepped peaks: each a broad cone, stepped with the rest of the high ground below, some with a spur
        for (const peak of feats.tiers) {
          const cone = peakCone(peak, x, z, wx, wz);
          if (cone > 0) {
            h += cone;
            terraceMask[id] = Math.max(terraceMask[id], sstep(cone / 10));
          }
          if (peak.spur) h += spurRise(peak, cone, x, z);
        }
        unsteppedH[id] = h; // stepped in cutTerraces, once the whole field is known

        // the landforms that are not terraced
        for (const mesa of feats.mesas) h += mesaRise(mesa, x, z);
        for (const crater of feats.craters) h += craterRise(crater, x, z);
        h -= ravineCut(x, z, wx, wz, inRange);
        H[id] = h;
      }
  }

  // Terraces: step a smoothed copy of the high ground, so each step is a wide shelf whatever the ridges beneath it
  // do. Benches come out flat at whole steps and rises are one grid square; the cliffWalls stage later cuts each
  // rise to a wall.
  function cutTerraces() {
    const blurRadius = Math.max(2, Math.round(TERRACE_BLUR / STEP)); // in cells
    const smoothGround = blurred(unsteppedH, n, blurRadius);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const strength = terraceMask[id];
        if (strength <= 0) continue;
        // a little noise on the ground being stepped wanders the edges of the benches without tilting them
        const base = smoothGround[id] + 5 * fbm(xs[j], xs[i], 80, 2, noiseSeed + 53);
        const clean = terrace(base, p.tier, TERRACE_RISER);
        if (strength > CLEAN_STEPS_ABOVE) cleanSteps[id] = clean; // the steps alone
        // the smooth ground they were stepped from: the walls follow its contours
        if (strength > TERRACE_BASE_ABOVE) terraceBase[id] = base;
        const stepped = clean + 2.4 * fbm(xs[j], xs[i], 55, 3, noiseSeed + 54); // benches roll a little, never dead flat
        H[id] += (stepped - unsteppedH[id]) * strength;
        steppedH[id] = H[id];
      }
  }

  // The height at any point, blended from the four grid cells around it. It reads H as it is when called, so later
  // stages get the finished ground.
  const heightAt = (x, z) => {
    const fx = clamp(x / STEP, 0, n - 1.001); // the point in cells, kept inside the grid
    const fz = clamp(z / STEP, 0, n - 1.001);
    const i = fz | 0;
    const j = fx | 0;
    const u = fx - j; // 0 to 1 across the cell
    const v = fz - i;
    return (
      H[i * n + j] * (1 - u) * (1 - v) +
      H[i * n + j + 1] * u * (1 - v) +
      H[(i + 1) * n + j] * (1 - u) * v +
      H[(i + 1) * n + j + 1] * u * v
    );
  };

  // The big swamp's own measure of distance from its centre: oval, and divided by the swamp's size, so the same
  // numbers describe a small swamp and a large one.
  const bigSwampDistance = (x, z) => hypot((x - lakeCentre[0]) * 0.75, (z - lakeCentre[1]) * 1.1) / lakeScale;

  // The spawn: on a rise that looks out over lower ground towards the range, a little along the edge from where the
  // layout kept room for it, clear of the canyon, the big swamp and every landmark. A spawn given in the settings is
  // used as it is.
  function chooseSpawn() {
    if (p.spawn) return p.spawn.slice();
    let best = START_AUTO;
    let bestScore = -NOT_FOUND;
    const [autoAcross, autoFromRangeEdge] = toLocal(START_AUTO[0], START_AUTO[1]);
    const landmarks = () => [...feats.tiers, ...feats.craters, ...feats.mesas];
    for (let shift = -SPAWN_SHIFT_MAX; shift <= SPAWN_SHIFT_MAX; shift += SPAWN_SHIFT_STEP) {
      const candidate = toWorld(autoAcross + shift / S, autoFromRangeEdge);
      const [x, z] = candidate;
      if (x < spawnClearRadius || z < spawnClearRadius || x > S - spawnClearRadius || z > S - spawnClearRadius)
        continue; // too near the map's edge
      if (gorgeOn && distToCanyonPath(x, z) < spawnClearRadius + SPAWN_CLEAR_OF_CANYON) continue;
      if (lakeOn && bigSwampDistance(x, z) < SPAWN_CLEAR_OF_SWAMP) continue;
      if (landmarks().some(f => hypot(x - f.x, z - f.z) < f.r + SPAWN_CLEAR_OF_LANDMARK)) continue;

      // the average height of the ground it looks out over, at nine points towards the range
      let viewHeight = 0;
      for (const ahead of SPAWN_VIEW_DISTANCES)
        for (const side of SPAWN_VIEW_SIDES)
          viewHeight += heightAt(...toWorld(autoAcross + shift / S + side, autoFromRangeEdge - ahead / S)) / 9;
      // how uneven the ground right around it is
      let lowest = NOT_FOUND;
      let highest = -NOT_FOUND;
      for (const [dx, dz] of neighbours8) {
        const h = heightAt(x + dx * SPAWN_ROUGHNESS_RING, z + dz * SPAWN_ROUGHNESS_RING);
        lowest = Math.min(lowest, h);
        highest = Math.max(highest, h);
      }
      // best: stands high over its view, on even ground, not far from where the layout put it
      const score = heightAt(x, z) - viewHeight - 0.6 * (highest - lowest) - Math.abs(shift) / 30;
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }

  // The spawn meadow: ease the ground toward a gentle level around the yard, never lower than a little over the water.
  function levelSpawnMeadow() {
    const meadowLevel = Math.max(WATER + 6, heightAt(START[0], START[1]));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        const fromSpawn = hypot(x - START[0], z - START[1]) * (1 + 0.4 * fbm(x, z, 90, 3, noiseSeed + 93));
        const blend = sstep((meadowRadius - fromSpawn) / MEADOW_FADE);
        if (blend > 0) H[id] = lerp(H[id], meadowLevel + 1.5 * fbm(x, z, 80, 2, noiseSeed + 91), blend);
      }
  }

  // The canyon: lower the ground along the canyon's path to a floor that falls from the head to the mouth, under
  // walls that rise with distance from the path. Records each cell's distance to the path, and the path and its
  // floor heights in feats for the rivers stage.
  function carveCanyon() {
    if (!gorgeOn) return;
    const depth = p.gorgeD / 100; // the Canyon depth setting, 1 at 100
    const headFloor = 70 * heightScale;
    const mouthFloor = lakeOn ? bigSwampLevel - 0.8 : WATER + 3; // into the big swamp, or just over the water
    // the floor's height at each point of the path: steep near the head, levelling out towards the mouth
    const floorAt = canyonPathDist.map(
      along => headFloor * (1 - along / canyonLength) ** 1.3 + mouthFloor * (along / canyonLength) ** 0.8,
    );
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        let nearestDist = NOT_FOUND;
        let nearestFloor = 0;
        for (let k = 0; k < canyonPath.length; k += 1) {
          const d = hypot(x - canyonPath[k][0], z - canyonPath[k][1]);
          if (d < nearestDist) {
            nearestDist = d;
            nearestFloor = floorAt[k];
          }
        }
        canyonDist[id] = nearestDist;
        if (nearestDist > CANYON_REACH) continue;
        const warpedDist = nearestDist * (1 + 0.35 * fbm(x, z, 60, 3, noiseSeed + 103));
        canyonWarp[id] = warpedDist;
        // the wall over the floor: a low bank beside the river, then the main wall, then a gentle slope up and away
        const wall =
          depth *
            (CANYON_BANK * sstep((warpedDist - 15) / 13) +
              CANYON_WALL_HEIGHT * sstep((warpedDist - CANYON_WALL_AT + 14) / 28)) +
          0.4 * Math.max(0, warpedDist - 50) +
          5 * fbm(x, z, 30, 3, noiseSeed + 101);
        H[id] = Math.min(H[id], nearestFloor + Math.max(wall, 0));
      }
    feats.river = canyonPath;
    feats.floorAt = floorAt;
  }

  // Ground well clear of the big swamp and the canyon is lifted to stand over the water, so no other water forms.
  function keepDry(id) {
    if (lakeDist[id] > DRY_BEYOND_SWAMP && canyonDist[id] > DRY_BEYOND_CANYON)
      H[id] = Math.max(H[id], WATER + DRY_HEIGHT_OVER_WATER);
  }

  // The big swamp's hollow: a near-flat floor just under the swamp's level, with sides that rise to the land around.
  // Then keep everything else dry.
  function sinkBigSwampHollow() {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        if (lakeOn) {
          const fromSwamp = bigSwampDistance(x, z) * (1 + 0.45 * fbm(x, z, 110, 3, noiseSeed + 111)); // uneven shore
          lakeDist[id] = fromSwamp;
          if (fromSwamp <= HOLLOW_RADIUS)
            H[id] = Math.min(
              H[id],
              bigSwampLevel -
                0.4 * sstep((HOLLOW_FLOOR_RADIUS - fromSwamp) / 40) +
                1.1 * fbm(x, z, 18, 3, noiseSeed + 113) +
                26 * sstep((fromSwamp - HOLLOW_FLOOR_RADIUS) / 75),
            );
        }
        keepDry(id);
      }
  }

  // Weathering: running water cuts branching valleys down to the canyon, the big swamp and the map's edge, and leaves
  // the ground between them standing as ridges (see erosion.js). The spawn meadow, the canyon floor, the swamp hollow,
  // the mesas and the craters are left as made; the terraces are cut only where a big stream crosses them, which
  // notches the long steps and leaves ways up.
  function weather() {
    if (!(p.ero > 0)) return;
    // 0 to 1 for each cell: how much of the weathering it takes, from the slopes and from the big streams
    const keep = new Float32Array(N);
    const streamKeep = new Float32Array(N);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        const x = xs[j];
        const z = xs[i];
        let unprotected = sstep((hypot(x - START[0], z - START[1]) - meadowRadius - 10) / 40);
        if (gorgeOn) unprotected *= sstep((canyonDist[id] - 35) / 40);
        if (lakeOn) unprotected *= sstep((lakeDist[id] - 100) / 60);
        for (const crater of feats.craters)
          unprotected *= sstep((hypot(x - crater.x, z - crater.z) - crater.r * 1.5) / 40);
        for (const mesa of feats.mesas)
          if (hypot(x - mesa.x, z - mesa.z) < mesa.r + MESA_REACH)
            unprotected *= 1 - sstep((mesa.v(x, z) + 0.12) / 0.06);
        const offTerraces = 1 - sstep(terraceMask[id] / 0.6);
        keep[id] = unprotected * offTerraces;
        streamKeep[id] = unprotected * Math.max(offTerraces, 0.55); // big streams still cut the terraces, at about half
      }
    const strength = p.ero / 50; // the weathering setting, 1 at its middle value
    erode(H, n, keep, streamKeep, { maxCut: VALLEY_DEPTH * heightScale * Math.min(1.6, strength) });
    shapeValleys(H, n, keep, streamKeep, {
      minCells: 40,
      sideRise: 3.4,
      ridge: VALLEY_RIDGE * heightScale * Math.min(1.5, strength),
      maxCut: 10 * heightScale,
    });
    // the valleys may have cut below the water: lift the dry ground back over it
    for (let id = 0; id < N; id++) keepDry(id);
  }

  raiseLandforms();
  cutTerraces();
  const START = chooseSpawn();
  levelSpawnMeadow();
  carveCanyon();
  sinkBigSwampHollow();
  weather();

  Object.assign(ctx, {
    heightAt,
    canyonDist,
    canyonWarp,
    cleanSteps,
    H,
    jagMask,
    lakeDist,
    spawnClearRadius,
    rangeMask,
    START,
    steppedH,
    terraceBase,
    terraceMask,
  });
}
