// Where the resources go: the rock crusher, the iron faces, blue ore, quartz and gravel, and a belt of forest across
// the way to the richest ore when nothing else stands in it. Only places them; the resourceRows stage writes their rows.
import { smoothPath } from "../paths.js";
import {
  CRUSHER_FROM_SPAWN,
  FIRST_IRON_FROM_SPAWN,
  IRON_FROM_SPAWN,
  BLUE_FROM_SPAWN,
  QUARTZ_FROM_SPAWN,
  ORE_FACE_HEIGHT,
} from "../tuning.js";
import { hypot } from "../dmath.js";
import { fbm, clamp } from "../util.js";

// Clear ground every deposit needs around it, in metres beyond its own radius.
const GAP_FROM_SPAWN = 90;
const GAP_BETWEEN_DEPOSITS = 40;
const GAP_FROM_CANYON = 25;
const GAP_FROM_RIVER = 20;
const GAP_FROM_LOADOUT = 40;
const GAP_FROM_SWAMP = 30;
const DRY_ABOVE_WATER = 3; // a deposit stands at least this far above the water level

const EDGE_MARGIN = 40; // random candidates for faces and ore keep this far from the map edge
const GRADIENT_REACH = 6; // the ground's gradient is measured between points this far either side

// The rock crusher. The search runs strict for the first half of its tries; if that found nothing, the second half
// accepts a gentler face and a rougher pad.
const CRUSHER_TRIES = 8000;
const CRUSHER_STRICT_TRIES = 4000;
const CRUSHER_STRICT = { minFaceSlope: 28, minFlatPoints: 8, minDrop: 10, minSteepAlong: 3 };
const CRUSHER_SOFT = { minFaceSlope: 20, minFlatPoints: 6, minDrop: 6, minSteepAlong: 2 };
const CRUSHER_MAX_FACE_SLOPE = 65;
const CRUSHER_FOOT_BELOW_FACE = 30; // the crusher stands this far downhill of the rock face
const CRUSHER_SITE_RADIUS = 40; // the clear ground the crusher's site needs
const CRUSHER_PAD_ACROSS = [-14, 0, 14]; // the pad is checked for flatness on a 3 x 3 grid: offsets along the contour
const CRUSHER_PAD_UPHILL = [-8, 0, 6]; // ... and offsets towards the face (negative is downhill)
const CRUSHER_PAD_MAX_SLOPE = 11;
const CRUSHER_DEPOSIT_RADIUS = 30;
const CRUSHER_CLEARING_RADIUS = 48;

// Iron faces.
const IRON_NAMES = ["Iron Cliff", "Red Wall", "Rust Face", "Ochre Bluff"];
const IRON_TRIES = 2500;
const IRON_MIN_SLOPE = 30;
const IRON_MAX_SLOPE = 62;
const IRON_SITE_RADIUS = 30; // the clear ground a face needs
const IRON_DEPOSIT_RADIUS = 40;
const IRON_FACE_HALF_LENGTH = 34; // half the length of the ore wall at Ore size 100
const IRON_FACE_POINT_SPACING = 4; // metres between the points of the wall's path
const FACE_SAMPLES_ALONG = [-20, -10, 10, 20]; // where a face's steepness is sampled along the contour

// Blue ore.
const BLUE_NAMES = ["Blue Top", "Azure Ledge", "Cobalt Crown"];
const BLUE_TRIES = 900;
const BLUE_SITE_RADIUS = 20;
const BLUE_MAX_SLOPE = 12;
const BLUE_DEPOSIT_RADIUS = 16 + 15;

// Quartz and gravel.
const QUARTZ_SITE_RADIUS = 30;
const QUARTZ_MAX_SLOPE = 12;
const QUARTZ_TRIES = 2000;
const QUARTZ_DEPOSIT_RADIUS = 45;
const GRAVEL_SITE_RADIUS = 40;
const GRAVEL_MAX_SLOPE = 10;
const GRAVEL_DEPOSIT_RADIUS = 45;
const GRAVEL_GAP_FROM_RIVER = 45; // beyond the river's width
const GRAVEL_NEAR_LAKE = 320; // a lakeshore bed lies within this distance of the lake

// The forest barrier. The richest ore is the "prize"; a higher rank wins, and the longer haul breaks a tie.
const PRIZE_RANK = { blue_ore_2: 3, quartz: 2, rusty_ore: 1 };
const ROUTE_STEP = 10; // the straight way to the prize is walked in steps of this length
const ROUTE_SKIP_AT_START = 60; // the walk leaves out the ground next to the sell point...
const ROUTE_SKIP_AT_END = 40; // ...and next to the prize
const FOREST_RUN_THAT_BLOCKS = 30; // this much unbroken forest on the way counts as an obstacle
const SLOPE_THAT_BLOCKS = 32;
const BARRIER_MIN_ROUTE = 200; // a shorter way gets no barrier
const BARRIER_ALONG_ROUTE = 0.55; // the belt crosses the way a little past its middle

// Places the visible ore bodies that break the surface, and the crusher.
export function resourceSites(ctx) {
  const {
    p,
    heightAt,
    cellIndex,
    distToCanyonPath,
    feats,
    forestKind,
    gorgeOn,
    insideMap,
    inSwamp,
    lakeDist,
    lakeOn,
    loadout,
    nearLoadout,
    noiseSeed,
    rand,
    riverDist,
    riverWidth,
    rnd,
    S,
    slopeAt,
    START,
    useStream,
    WATER,
  } = ctx;

  // The helpers and the steps are defined first; the steps are run, in order, at the bottom of this function.

  const oreScale = p.oreSize / 100; // the Ore size setting
  const sites = { blue: [], quartz: [], gravel: [] };

  // Where ore is sold: haul distances are measured from here.
  const HUB = loadout ? loadout.pad : START;
  const haulDistance = (x, z) => hypot(x - HUB[0], z - HUB[1]);
  const distanceFromSpawn = (x, z) => hypot(x - START[0], z - START[1]);

  // Is a circle of this radius free for a deposit: on the map, dry, and clear of the spawn, the other deposits, the
  // canyon, the rivers, the sell point and the swamps.
  const depositFits = (x, z, radius) =>
    insideMap(x, z, radius) &&
    distanceFromSpawn(x, z) > radius + GAP_FROM_SPAWN &&
    feats.deposits.every(d => hypot(x - d.x, z - d.z) > radius + d.r + GAP_BETWEEN_DEPOSITS) &&
    heightAt(x, z) > WATER + DRY_ABOVE_WATER &&
    (!gorgeOn || distToCanyonPath(x, z) > radius + GAP_FROM_CANYON) &&
    riverDist[cellIndex(x, z)] > radius + GAP_FROM_RIVER &&
    !nearLoadout(x, z, radius + GAP_FROM_LOADOUT) &&
    !inSwamp(x, z, radius + GAP_FROM_SWAMP);

  // Tries random points until one is free for a deposit and passes the given test. Returns [x, z], or null.
  const findSpot = (radius, test, tries = 600) => {
    for (let t = 0; t < tries; t++) {
      const x = rand(radius, S - radius);
      const z = rand(radius, S - radius);
      if (depositFits(x, z, radius) && test(x, z)) return [x, z];
    }
    return null;
  };

  // The ground's gradient at a point: how fast the height rises towards +x and towards +z.
  const gradient = (x, z) => [
    (heightAt(x + GRADIENT_REACH, z) - heightAt(x - GRADIENT_REACH, z)) / 12,
    (heightAt(x, z + GRADIENT_REACH) - heightAt(x, z - GRADIENT_REACH)) / 12,
  ];

  // The two unit directions of a slope: (ux, uz) points uphill, (cx, cz) runs along the contour.
  const slopeDirections = (x, z) => {
    const grad = gradient(x, z);
    const gradLength = hypot(grad[0], grad[1]) || 1e-6;
    const ux = grad[0] / gradLength;
    const uz = grad[1] / gradLength;
    return { ux, uz, cx: -uz, cz: ux };
  };

  // How many of the four sample points along the contour are steeper than the given slope: a real face is steep
  // for a stretch, not at one point.
  const steepPointsAlong = (x, z, cx, cz, minSlope) => {
    let count = 0;
    for (const along of FACE_SAMPLES_ALONG) if (slopeAt(x + cx * along, z + cz * along) > minSlope) count++;
    return count;
  };

  // The rock crusher's site, as Valley has one: the wheeled crusher on a gravel pad at the foot of a rock face, with
  // piles of loose rock to feed it. Returns the best site found, or null.
  function placeCrusher() {
    let best = null;
    let bestScore = -1e9;
    for (let t = 0; t < CRUSHER_TRIES && !(t >= CRUSHER_STRICT_TRIES && best); t++) {
      const rules = t >= CRUSHER_STRICT_TRIES ? CRUSHER_SOFT : CRUSHER_STRICT;
      // a point on a rock face
      const x = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const z = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const faceSlope = slopeAt(x, z);
      if (faceSlope < rules.minFaceSlope || faceSlope > CRUSHER_MAX_FACE_SLOPE) continue;
      const { ux, uz, cx, cz } = slopeDirections(x, z);

      // the foot, downhill of the face, is where the crusher stands: it must be free and dry
      const footX = x - ux * CRUSHER_FOOT_BELOW_FACE;
      const footZ = z - uz * CRUSHER_FOOT_BELOW_FACE;
      if (
        !depositFits(footX, footZ, CRUSHER_SITE_RADIUS) ||
        nearLoadout(footX, footZ, 30) ||
        heightAt(footX, footZ) < WATER + DRY_ABOVE_WATER
      )
        continue;

      // the pad round the foot must be flat enough
      let flatPoints = 0;
      for (const across of CRUSHER_PAD_ACROSS)
        for (const uphill of CRUSHER_PAD_UPHILL)
          if (slopeAt(footX + cx * across - ux * uphill, footZ + cz * across - uz * uphill) < CRUSHER_PAD_MAX_SLOPE)
            flatPoints++;
      if (flatPoints < rules.minFlatPoints) continue;

      // the face must stand well above the pad and stay steep along the contour
      const drop = heightAt(x + ux * 12, z + uz * 12) - heightAt(footX, footZ);
      const steepAlong = steepPointsAlong(x, z, cx, cz, 24);
      const fromSpawn = distanceFromSpawn(footX, footZ);
      // resources stand well away from the spawn (user, 2026-12-11)
      if (drop < rules.minDrop || steepAlong < rules.minSteepAlong || fromSpawn < CRUSHER_FROM_SPAWN.min) continue;

      // a taller face (up to 35 m) and a longer one score higher; so does lying near the wanted distance from the spawn
      const score = Math.min(drop, 35) + steepAlong * 4 - Math.abs(fromSpawn - CRUSHER_FROM_SPAWN.aim) * 0.03 + rnd();
      if (score > bestScore) {
        bestScore = score;
        best = { x: footX, z: footZ, ux, uz, cx, cz, face: [x, z] };
      }
    }
    if (best) {
      feats.deposits.push({
        name: "Rock Crusher",
        x: best.x,
        z: best.z,
        r: CRUSHER_DEPOSIT_RADIUS,
        material: "rock",
      });
      feats.clearings.push({ x: best.x, z: best.z, r: CRUSHER_CLEARING_RADIUS }); // no trees on the crusher's pad
    }
    return best;
  }

  // Finds the best cliff face for iron face number ironIndex. Returns [x, z, cx, cz] (the point and the direction
  // along the contour), or null.
  function findIronFace(ironIndex) {
    const isFirst = ironIndex === 0;
    let best = null;
    let bestScore = -1e9;
    for (let t = 0; t < IRON_TRIES; t++) {
      const x = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const z = rand(EDGE_MARGIN, S - EDGE_MARGIN);
      const slope = slopeAt(x, z);
      if (slope < IRON_MIN_SLOPE || slope > IRON_MAX_SLOPE || !depositFits(x, z, IRON_SITE_RADIUS)) continue;

      // a real face: steep for a stretch along the contour and with height to it
      const { ux, uz, cx, cz } = slopeDirections(x, z);
      const drop = heightAt(x - ux * 15, z - uz * 15) - heightAt(x + ux * 15, z + uz * 15);
      const steepAlong = steepPointsAlong(x, z, cx, cz, 26);

      // the first iron is a fair drive out (350-550 m from the spawn, never under 300); the rest lie farther,
      // 450 m and more
      const fromSpawn = distanceFromSpawn(x, z);
      if (fromSpawn < (isFirst ? FIRST_IRON_FROM_SPAWN.min : IRON_FROM_SPAWN.min)) continue;
      const [aimNear, aimFar] = FIRST_IRON_FROM_SPAWN.aim;
      let distancePenalty;
      if (isFirst) distancePenalty = Math.max(0, aimNear - fromSpawn) * 0.3 + Math.max(0, fromSpawn - aimFar) * 0.15;
      else distancePenalty = Math.max(0, IRON_FROM_SPAWN.aim - fromSpawn) * 0.1;

      const score = Math.abs(drop) + steepAlong * 4 + rnd() - distancePenalty;
      if (steepAlong >= 3 && Math.abs(drop) > 8 && score > bestScore) {
        bestScore = score;
        best = [x, z, cx, cz];
      }
    }
    return best;
  }

  // Walks downhill from a point, 3 m at a time, to the foot of the slope (where the ground flattens out).
  const footOfSlope = (x, z) => {
    let footX = x;
    let footZ = z;
    for (let step = 0; step < 12; step++) {
      const grad = gradient(footX, footZ);
      const gradLength = hypot(grad[0], grad[1]);
      if (gradLength < 0.25) break;
      footX -= (grad[0] / gradLength) * 3;
      footZ -= (grad[1] / gradLength) * 3;
    }
    return [footX, footZ];
  };

  // The face is a cliff of iron ore, as Valley builds its ore faces: a cliff row whose wall is a body of rusty ore,
  // bare on the face and running back under the soil behind its lip. Its path runs along the foot of the face.
  function buildOreWall(faceX, faceZ, cx, cz, name) {
    const { ux, uz } = slopeDirections(faceX, faceZ);
    const halfLength = IRON_FACE_HALF_LENGTH * Math.sqrt(oreScale);

    // the path: the foot of the slope below each point along the face
    let pts = [];
    for (let along = -halfLength; along <= halfLength + 0.1; along += IRON_FACE_POINT_SPACING)
      pts.push(footOfSlope(faceX + cx * along, faceZ + cz * along));
    pts = smoothPath(pts); // the foot found point by point wanders: the face runs in one flowing line
    if (cx * uz - cz * ux > 0) pts.reverse(); // the hill lies right of the path

    // the height of the ground along the path, smoothed three times
    const ys = pts.map(point => heightAt(point[0], point[1]));
    for (let pass = 0; pass < 3; pass++) {
      const before = ys.slice();
      for (let k = 0; k < ys.length; k++)
        ys[k] = (before[Math.max(0, k - 1)] + 2 * before[k] + before[Math.min(ys.length - 1, k + 1)]) / 4;
    }

    // the wall's height at each point: up to the highest ground within 30 m uphill, plus 2 m
    const hs = pts.map((point, k) => {
      let top = ys[k];
      for (let uphill = 6; uphill <= 30; uphill += 4)
        top = Math.max(top, heightAt(point[0] + ux * uphill, point[1] + uz * uphill));
      return clamp(top - ys[k] + 2, ...ORE_FACE_HEIGHT);
    });

    (feats.oreWalls = feats.oreWalls || []).push({
      pts,
      ys,
      hs,
      bench: ys.reduce((a, b) => a + b, 0) / ys.length, // the mean height of the foot
      rise: Math.max(...hs) - 2,
      ore: "rusty_ore",
      name,
    });
  }

  // Iron: a band of ore bodies set into a cliff face, with bare rock round it like a quarry face.
  function placeIronFaces() {
    for (let i = 0; i < p.iron; i++) {
      const face = findIronFace(i);
      if (!face) continue;
      const [faceX, faceZ, cx, cz] = face;
      const name = IRON_NAMES[i];
      feats.deposits.push({ name, x: faceX, z: faceZ, r: IRON_DEPOSIT_RADIUS, material: "rusty_ore" });
      buildOreWall(faceX, faceZ, cx, cz, name);
    }
  }

  // Blue ore, the rich ore: on the highest flat ground of a mesa or stepped peak (else the highest flat ground
  // anywhere), and far from the sell point.
  function placeBlueOre() {
    // the flat tops to look on: the mesas' blobs (their inner 60 %) and the tiers of the stepped peaks
    const flatTops = feats.mesas
      .flatMap(mesa => mesa.blobs.map(blob => ({ x: blob.x, z: blob.z, r: blob.r * 0.6 })))
      .concat(feats.tiers);
    for (let i = 0; i < p.blue; i++) {
      let best = null;
      let bestScore = -1e9;
      for (let t = 0; t < BLUE_TRIES; t++) {
        let x, z;
        if (flatTops.length) {
          const flatTop = flatTops[(i + t) % flatTops.length];
          x = flatTop.x + rand(-flatTop.r, flatTop.r) * 0.8;
          z = flatTop.z + rand(-flatTop.r, flatTop.r) * 0.8;
        } else {
          x = rand(EDGE_MARGIN, S - EDGE_MARGIN);
          z = rand(EDGE_MARGIN, S - EDGE_MARGIN);
        }
        if (
          !depositFits(x, z, BLUE_SITE_RADIUS) ||
          slopeAt(x, z) > BLUE_MAX_SLOPE ||
          distanceFromSpawn(x, z) < BLUE_FROM_SPAWN
        )
          continue;
        // high and far from the sell point: a longer haul scores higher (up to 700 m), and a haul under 380 m
        // is marked down hard
        const haul = haulDistance(x, z);
        const score = heightAt(x, z) + 0.06 * Math.min(haul, 700) - (haul < 380 ? 40 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = [x, z];
        }
      }
      if (best) {
        feats.deposits.push({
          name: BLUE_NAMES[i],
          x: best[0],
          z: best[1],
          r: BLUE_DEPOSIT_RADIUS,
          material: "blue_ore_2",
        });
        sites.blue.push({ name: BLUE_NAMES[i], x: best[0], z: best[1] });
      }
    }
  }

  // Quartz spires: each in a crater if there is one far enough from the spawn, else on any flat ground that is.
  function placeQuartz() {
    const farEnough = (x, z) => distanceFromSpawn(x, z) >= QUARTZ_FROM_SPAWN;
    for (let i = 0; i < p.quartz; i++) {
      const crater = feats.craters[i];
      let spot;
      if (crater && farEnough(crater.x, crater.z)) spot = [crater.x, crater.z];
      else
        spot = findSpot(
          QUARTZ_SITE_RADIUS,
          (x, z) => slopeAt(x, z) < QUARTZ_MAX_SLOPE && farEnough(x, z),
          QUARTZ_TRIES,
        );
      if (!spot) continue;
      feats.deposits.push({
        name: "Quartz Spires",
        x: spot[0],
        z: spot[1],
        r: QUARTZ_DEPOSIT_RADIUS,
        material: "quartz",
      });
      sites.quartz.push({ x: spot[0], z: spot[1], i });
    }
  }

  // Gravel beds: the first on the lakeshore if there is a lake, the others (and the first, if the shore has no room)
  // on low flats.
  function placeGravel() {
    // no gravel under a river: a bed keeps its whole spread clear of every channel
    const offRiver = (x, z) => riverDist[cellIndex(x, z)] > riverWidth + GRAVEL_GAP_FROM_RIVER;
    const onLakeshore = (x, z) => {
      const height = heightAt(x, z);
      return (
        height > WATER + 2 &&
        height < WATER + 14 &&
        slopeAt(x, z) < GRAVEL_MAX_SLOPE &&
        lakeDist[cellIndex(x, z)] < GRAVEL_NEAR_LAKE &&
        offRiver(x, z)
      );
    };
    const onLowFlat = (x, z) => {
      const height = heightAt(x, z);
      return height > WATER + 2 && height < WATER + 35 && slopeAt(x, z) < GRAVEL_MAX_SLOPE && offRiver(x, z);
    };
    for (let i = 0; i < p.gravel; i++) {
      let spot = null;
      if (lakeOn && i === 0) spot = findSpot(GRAVEL_SITE_RADIUS, onLakeshore);
      if (!spot) spot = findSpot(GRAVEL_SITE_RADIUS, onLowFlat);
      if (!spot) continue;
      feats.deposits.push({
        name: "Gravel Flats",
        x: spot[0],
        z: spot[1],
        r: GRAVEL_DEPOSIT_RADIUS,
        material: "gravel",
      });
      sites.gravel.push(spot);
    }
  }

  // An obstacle on the way to the richest ore: if nothing (river, swamp, forest, steep ground) already stands
  // between it and the sell point, a belt of forest is grown across the way, long enough that going round costs time.
  function growForestBarrier() {
    feats.barriers = [];
    const prize = feats.deposits
      .filter(d => PRIZE_RANK[d.material])
      .sort(
        (a, b) => PRIZE_RANK[b.material] - PRIZE_RANK[a.material] || haulDistance(b.x, b.z) - haulDistance(a.x, a.z),
      )[0];
    if (!prize) return;

    // the straight way from the sell point to the prize: its length and its unit direction
    const routeLength = haulDistance(prize.x, prize.z);
    const ux = (prize.x - HUB[0]) / routeLength;
    const uz = (prize.z - HUB[1]) / routeLength;

    // walk the way and see whether anything already stands in it
    let blocked = false;
    let forestRun = 0; // metres of unbroken forest up to this point
    for (let t = ROUTE_SKIP_AT_START; t < routeLength - ROUTE_SKIP_AT_END; t += ROUTE_STEP) {
      const x = HUB[0] + ux * t;
      const z = HUB[1] + uz * t;
      const inForest = forestKind(x, z) > 0;
      forestRun = inForest ? forestRun + ROUTE_STEP : 0;
      if (
        riverDist[cellIndex(x, z)] < riverWidth + 2 ||
        inSwamp(x, z) ||
        forestRun >= FOREST_RUN_THAT_BLOCKS ||
        slopeAt(x, z) > SLOPE_THAT_BLOCKS
      ) {
        blocked = true;
        break;
      }
    }
    feats.route = {
      from: HUB,
      to: [prize.x, prize.z],
      prize: prize.name,
      blocked,
    };
    if (blocked || !(routeLength > BARRIER_MIN_ROUTE)) return;

    // nothing in the way: grow a belt of forest across it, 140-190 m to each side, along a gently wandering line
    const midX = HUB[0] + ux * routeLength * BARRIER_ALONG_ROUTE;
    const midZ = HUB[1] + uz * routeLength * BARRIER_ALONG_ROUTE;
    const halfLength = rand(140, 190);
    const pts = [];
    for (let across = -halfLength; across <= halfLength; across += 10) {
      const wander = 25 * fbm(across, routeLength, 120, 2, noiseSeed + 801); // metres off the straight line
      pts.push([midX - uz * across + ux * wander, midZ + ux * across + uz * wander]);
    }
    feats.barriers.push(pts);
    feats.route.blocked = true;
    feats.route.added = true;
  }

  // The steps. Each kind of resource draws from its own random stream; gravel shares the quartz stream.
  useStream("crusher");
  const crusher = p.crusher ? placeCrusher() : null;
  useStream("iron");
  placeIronFaces();
  useStream("blue ore");
  placeBlueOre();
  useStream("quartz");
  placeQuartz();
  placeGravel();
  useStream("barrier");
  growForestBarrier();

  Object.assign(ctx, { crusher, haulDistance, oreScale, sites });
}
