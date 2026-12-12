// The fine roll: small in-game noise discs on dry ground, and a tighter second set on the slopes.
import {
  CRAG_CLEARANCE,
  CRAG_HEIGHT,
  CRAG_MIN_SLOPE,
  CRAG_SCALE,
  ROLL_CLEARANCE,
  ROLL_HEIGHT,
  ROLL_SCALE,
} from "../tuning.js";
import { hypot } from "../dmath.js";
import { f1 } from "../util.js";
import { STEP } from "../constants.js";

const FAR = 1e9; // "no kept-clear cell near": the starting distance of every cell
const DIAGONAL = 1.414; // a diagonal grid step, in grid steps
const DISTANCE_PASSES = 2; // forward-and-backward sweeps of the distance map

// What must stay free of the roll, beyond the clearance itself.
const RIVER_BANK_MARGIN = 4; // m past half the river's width
const DRY_ABOVE_WATER = 3; // m: ground lower than this above the water level counts as wet
const SPRING_POND_REACH = 1.5; // in spring pond radii
const YARD_MARGIN = 10; // m past the yard's cleared radius
const LOADOUT_MARGIN = 40; // m round the sell point
const CRUSHER_RADIUS = 50; // m round the crusher

const CANDIDATE_STRIDE = 3; // a disc may be centred on every third grid point
const ROLL_MAX_RADIUS = 90; // m
const ROLL_MIN_RADIUS = 20; // m
const ROLL_OVERLAP = 0.85; // two roll discs must be further apart than this share of the larger radius
const CRAG_MAX_RADIUS = 60; // m
const CRAG_MIN_RADIUS = 25; // m
const CRAG_OVERLAP = 0.9; // the same, for the slope discs
const CRAG_FIRST_SEED = 1000; // slope discs take noise seeds from here, roll discs from 1

// The fine roll is the detail the 10 m height field cannot hold. Valley lays it as one site-wide noise row (height 2,
// scale 40). Here it goes on in discs over dry ground only, 25 m clear of every river, pond, swamp and spring and of
// the yard and sell point, so it never dams a channel or lifts water. The rows go straight after the height field's
// row, so the cliffs and everything else lie over them.
export function fineRollRows(ctx) {
  const {
    crusher,
    feats,
    fieldRowAt,
    H,
    hydro,
    inSwamp,
    spawnClearRadius,
    n,
    N,
    nearLoadout,
    pondLevel,
    riverDist,
    riverWidth,
    rows,
    SLOPE,
    START,
    WATER,
    xs,
  } = ctx;

  // True where the roll must not reach: water of any kind, ground barely above the water level, the routes the
  // springs' water takes, the yard, the sell point and the crusher.
  function mustStayClear(id, x, z) {
    return (
      riverDist[id] < riverWidth * 0.5 + RIVER_BANK_MARGIN ||
      pondLevel[id] > -1e8 ||
      inSwamp(x, z, 0) ||
      hydro.corridor[id] ||
      H[id] < WATER + DRY_ABOVE_WATER ||
      feats.springPonds.some(spring => hypot(x - spring.x, z - spring.z) < spring.r * SPRING_POND_REACH) ||
      hypot(x - START[0], z - START[1]) < spawnClearRadius + YARD_MARGIN ||
      nearLoadout(x, z, LOADOUT_MARGIN) ||
      (crusher && hypot(x - crusher.x, z - crusher.z) < CRUSHER_RADIUS)
    );
  }

  // For every cell, the distance in metres to the nearest cell that must stay clear. It is a chamfer distance: each
  // sweep passes distances on from the neighbours already visited, first from the top left, then from the bottom
  // right.
  function distanceToKeptClear() {
    const distance = new Float32Array(N).fill(FAR);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const id = i * n + j;
        if (mustStayClear(id, xs[j], xs[i])) distance[id] = 0;
      }
    for (let pass = 0; pass < DISTANCE_PASSES; pass++) {
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const id = i * n + j;
          let nearest = distance[id];
          if (i) nearest = Math.min(nearest, distance[id - n] + STEP);
          if (j) nearest = Math.min(nearest, distance[id - 1] + STEP);
          if (i && j) nearest = Math.min(nearest, distance[id - n - 1] + STEP * DIAGONAL);
          if (i && j < n - 1) nearest = Math.min(nearest, distance[id - n + 1] + STEP * DIAGONAL);
          distance[id] = nearest;
        }
      for (let i = n - 1; i >= 0; i--)
        for (let j = n - 1; j >= 0; j--) {
          const id = i * n + j;
          let nearest = distance[id];
          if (i < n - 1) nearest = Math.min(nearest, distance[id + n] + STEP);
          if (j < n - 1) nearest = Math.min(nearest, distance[id + 1] + STEP);
          if (i < n - 1 && j < n - 1) nearest = Math.min(nearest, distance[id + n + 1] + STEP * DIAGONAL);
          if (i < n - 1 && j) nearest = Math.min(nearest, distance[id + n - 1] + STEP * DIAGONAL);
          distance[id] = nearest;
        }
    }
    return distance;
  }

  // Every place a roll disc could go, as [x, z, radius], largest first: the disc is as big as the clearance allows,
  // up to the largest radius, and places with room only for a tiny disc are dropped.
  function rollCandidates(clearDistance) {
    const candidates = [];
    for (let i = 0; i < n; i += CANDIDATE_STRIDE)
      for (let j = 0; j < n; j += CANDIDATE_STRIDE) {
        const radius = Math.min(ROLL_MAX_RADIUS, clearDistance[i * n + j] - ROLL_CLEARANCE);
        if (radius >= ROLL_MIN_RADIUS) candidates.push([xs[j], xs[i], radius]);
      }
    candidates.sort((a, b) => b[2] - a[2]);
    return candidates;
  }

  // Take the candidates largest first, keeping each one that does not sit too far inside a disc already taken.
  function pickRollDiscs(candidates) {
    const discs = [];
    for (const candidate of candidates) {
      const [x, z, radius] = candidate;
      const clearOfTheRest = discs.every(
        disc => hypot(x - disc[0], z - disc[1]) > Math.max(radius, disc[2]) * ROLL_OVERLAP,
      );
      if (clearOfTheRest) discs.push(candidate);
    }
    return discs;
  }

  // The slopes get a second, tighter roll (knolls, shoulders and small gullies the 10 m field cannot hold), only on
  // sloping ground far from all water. These discs come from the same candidates, with the wider clearance.
  function pickCragDiscs(candidates) {
    const crags = [];
    for (const [x, z, rollRadius] of candidates) {
      const clearDistance = rollRadius + ROLL_CLEARANCE; // as the candidate's radius was cut from it
      const radius = Math.min(CRAG_MAX_RADIUS, clearDistance - CRAG_CLEARANCE);
      const id = Math.round(z / STEP) * n + Math.round(x / STEP);
      if (
        radius >= CRAG_MIN_RADIUS &&
        SLOPE[id] > CRAG_MIN_SLOPE &&
        crags.every(crag => hypot(x - crag[0], z - crag[1]) > Math.max(radius, crag[2]) * CRAG_OVERLAP)
      )
        crags.push([x, z, radius]);
    }
    return crags;
  }

  const clearDistance = distanceToKeptClear();
  const candidates = rollCandidates(clearDistance);
  const discs = pickRollDiscs(candidates);
  const crags = pickCragDiscs(candidates);

  // One noise row per disc, each with a seed of its own, put in straight after the height field's row.
  const rollRows = discs.map(
    ([x, z, radius], k) =>
      `{ tool = "noise", x = ${f1(x)}, z = ${f1(z)}, radius = ${f1(radius)}, hardness = 0.5, height = ${ROLL_HEIGHT}, scale = ${ROLL_SCALE}, octaves = 3, seed = ${k + 1}, layer = "base", group = "landform/roll" }`,
  );
  const cragRows = crags.map(
    ([x, z, radius], k) =>
      `{ tool = "noise", x = ${f1(x)}, z = ${f1(z)}, radius = ${f1(radius)}, hardness = 0.4, height = ${CRAG_HEIGHT}, scale = ${CRAG_SCALE}, octaves = 4, seed = ${CRAG_FIRST_SEED + k}, layer = "base", group = "landform/slope detail" }`,
  );
  rows.splice(fieldRowAt + 1, 0, ...rollRows, ...cragRows);
  feats.rollDiscs = discs;
  feats.cragDiscs = crags;
}
