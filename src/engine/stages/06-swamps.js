// Small swamps in the hollows near water, and the big swamp where the lake was.
import { SWAMP_RADIUS } from "../tuning.js";
import { cos, hypot, sin } from "../dmath.js";
import { fbm } from "../util.js";

// Distances below marked "at 1024" are for a 1024 m map and grow or shrink with the map's side.
const REFERENCE_MAP_SIDE = 1024;

// Where a small swamp may go.
const MAX_PLACING_TRIES = 6000;
const EDGE_MARGIN = 80; // metres a swamp's centre keeps from the map edge
const MIN_HEIGHT_OVER_WATER = 2; // metres
const MAX_HEIGHT_OVER_WATER = 26; // metres
const SLOPE_SAMPLE_REACH = 20; // metres either side of the centre the slope is measured over
const MAX_GROUND_GRADE = 0.05; // rise over run
const SELL_POINT_CLEARANCE = 70; // metres
const NEAR_WATER = 260; // metres from the river or the lake that still counts as near water
const SKIP_CHANCE_AWAY_FROM_WATER = 0.7;
const DEPTH_BELOW_GROUND = 0.4; // metres the swamp's level sits under the ground at its centre

// A small swamp's outline: a circle whose radius is pushed in and out by noise.
const OUTLINE_WOBBLE = 0.35; // share of the radius
const OUTLINE_NOISE_SCALE = 60; // metres

// The big swamp's outline: an ellipse, longer west to east, whose edge is pushed in and out by noise.
const BIG_SWAMP_RADIUS = 105; // metres, before the lake scale
const BIG_SWAMP_X_SQUASH = 0.75;
const BIG_SWAMP_Z_SQUASH = 1.1;
const BIG_OUTLINE_WOBBLE = 0.45;
const BIG_OUTLINE_NOISE_SCALE = 110; // metres
const BIG_OUTLINE_SEED_OFFSET = 111;

const POOL_GAP = 5; // metres of bog between two pools

// swamps: low, near-level boggy ground with scattered pools, in hollows near water
export function swamps(ctx) {
  const {
    p,
    heightAt,
    bigSwampLevel,
    canyonDist,
    feats,
    gorgeOn,
    cellIndex,
    lakeCentre,
    lakeDist,
    lakeOn,
    lakeScale,
    nearLoadout,
    noiseSeed,
    rand,
    riverDist,
    rnd,
    S,
    START,
    WATER,
  } = ctx;

  // Scatter round pools inside a swamp: random spots around its centre, kept only if the whole pool is inside the
  // outline (with `edgeGap` metres to spare) and clear of the pools already placed.
  const scatterPools = ({ x, z, inside, poolCount, maxTries, maxDistance, radiusRange, edgeGap }) => {
    const pools = [];
    for (let tries = 0; pools.length < poolCount && tries < maxTries; tries++) {
      const angle = rand(0, 2 * Math.PI);
      const distance = rand(0, maxDistance);
      const poolX = x + distance * cos(angle);
      const poolZ = z + distance * sin(angle);
      const poolRadius = rand(...radiusRange);
      const fitsInside = inside(poolX, poolZ, -poolRadius - edgeGap);
      if (fitsInside && pools.every(other => hypot(poolX - other.x, poolZ - other.z) > other.r + poolRadius + POOL_GAP))
        pools.push({ x: poolX, z: poolZ, r: poolRadius });
    }
    return pools;
  };

  // Can a small swamp be centred at (x, z)? `h` is the ground height there and `id` its cell.
  const isGoodSwampSpot = (x, z, h, id) => {
    // low ground, but not under water
    if (h < WATER + MIN_HEIGHT_OVER_WATER || h > WATER + MAX_HEIGHT_OVER_WATER) return false;
    // level ground only: a swamp on a slope needs a dam to hold it
    const gradeX =
      (heightAt(x + SLOPE_SAMPLE_REACH, z) - heightAt(x - SLOPE_SAMPLE_REACH, z)) / (2 * SLOPE_SAMPLE_REACH);
    const gradeZ =
      (heightAt(x, z + SLOPE_SAMPLE_REACH) - heightAt(x, z - SLOPE_SAMPLE_REACH)) / (2 * SLOPE_SAMPLE_REACH);
    if (hypot(gradeX, gradeZ) > MAX_GROUND_GRADE) return false;
    // clear of the start and the sell point
    const startClearance = (160 * S) / REFERENCE_MAP_SIDE + 40; // 200 m at 1024
    if (hypot(x - START[0], z - START[1]) < startClearance || nearLoadout(x, z, SELL_POINT_CLEARANCE)) return false;
    // well back from the river and the gorge
    const riverClearance = (100 * S) / REFERENCE_MAP_SIDE + 30; // 130 m at 1024
    if (riverDist[id] < riverClearance) return false;
    if (gorgeOn && canyonDist[id] < (110 * S) / REFERENCE_MAP_SIDE + 30) return false; // 140 m at 1024
    // apart from the other swamps
    const swampSpacing = (220 * S) / REFERENCE_MAP_SIDE + 60; // 280 m at 1024
    if (feats.swamps.some(other => hypot(x - other.x, z - other.z) < swampSpacing)) return false;
    return true;
  };

  // Place the small swamps: try random spots until enough of them pass the rules above.
  const placeSmallSwamps = () => {
    for (let placed = 0, tries = 0; placed < p.swamps && tries < MAX_PLACING_TRIES; tries++) {
      const x = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const z = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const h = heightAt(x, z);
      const id = cellIndex(x, z);
      if (!isGoodSwampSpot(x, z, h, id)) continue;
      // most swamps sit near a river or the lake
      const distToWater = Math.min(riverDist[id], lakeOn ? lakeDist[id] : 1e9);
      if (distToWater > NEAR_WATER && rnd() < SKIP_CHANCE_AWAY_FROM_WATER) continue;

      const r = rand(...SWAMP_RADIUS) * Math.max(0.6, S / REFERENCE_MAP_SIDE);
      const level = h - DEPTH_BELOW_GROUND;
      const outlineSeed = Math.floor(rand(1, 9999));
      // how far the swamp reaches from its centre in the direction of (px, pz)
      const reachTowards = (px, pz) => r * (1 + OUTLINE_WOBBLE * fbm(px, pz, OUTLINE_NOISE_SCALE, 3, outlineSeed));
      // is (px, pz) in the swamp, or within `margin` metres of it?
      const inside = (px, pz, margin = 0) => hypot(px - x, pz - z) < reachTowards(px, pz) + margin;
      const pools = scatterPools({
        x,
        z,
        inside,
        poolCount: Math.round(r / 5),
        maxTries: 400,
        maxDistance: r * 0.85,
        radiusRange: [4, 11],
        edgeGap: 4,
      });
      feats.swamps.push({
        x,
        z,
        r,
        L: level,
        sk: outlineSeed,
        pools,
        inside,
        // metres inside the swamp's edge (negative outside it)
        sdist: (px, pz) => reachTowards(px, pz) - hypot(px - x, pz - z),
      });
      placed++;
    }
  };

  // Place the big swamp where the lake was: the canyon river runs into it.
  const placeBigSwamp = () => {
    const x = lakeCentre[0];
    const z = lakeCentre[1];
    const r = BIG_SWAMP_RADIUS * lakeScale;
    const outlineSeed = Math.floor(rand(1, 9999));
    // distance from the centre, stretched into an ellipse and pushed in and out by noise
    const warpedDistance = (px, pz) =>
      hypot((px - x) * BIG_SWAMP_X_SQUASH, (pz - z) * BIG_SWAMP_Z_SQUASH) *
      (1 + BIG_OUTLINE_WOBBLE * fbm(px, pz, BIG_OUTLINE_NOISE_SCALE, 3, noiseSeed + BIG_OUTLINE_SEED_OFFSET));
    // is (px, pz) in the swamp, or within `margin` metres of it?
    const inside = (px, pz, margin = 0) => warpedDistance(px, pz) < r + margin;
    const pools = scatterPools({
      x,
      z,
      inside,
      poolCount: Math.round(r / 4),
      maxTries: 800,
      maxDistance: r * 1.2,
      radiusRange: [5, 14],
      edgeGap: 6,
    });
    feats.swamps.push({
      x,
      z,
      r,
      L: bigSwampLevel,
      sk: outlineSeed,
      pools,
      inside,
      big: true,
      // metres inside the swamp's edge (negative outside it)
      sdist: (px, pz) => r - warpedDistance(px, pz),
    });
  };

  feats.swamps = [];
  placeSmallSwamps();
  if (lakeOn) placeBigSwamp();

  // Is (x, z) in any swamp, or within `margin` metres of one?
  const inSwamp = (x, z, margin = 0) => feats.swamps.some(swamp => swamp.inside(x, z, margin));

  Object.assign(ctx, { inSwamp });
}
