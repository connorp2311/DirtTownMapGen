// The sell point: a load-out at the head of a one-way loop road in from the map edge.
import { hypot } from "../dmath.js";
import { clamp, sstep, lerp } from "../util.js";

// The load-out is Valley's: a feeder at the head of a one-way loop road that comes in from the map edge. Its template
// is in Valley's own frame, as pairs [a, b]: a is metres across (left and right of the road's centre line), b is
// metres inward from the map edge (b = 0 at the edge).

// The loop road: in along one side, round the turning loop at the head, and back out along the other side.
const LOOP_ROAD = [
  [1.5, -8],
  [1.5, 1],
  [1.5, 17],
  [1.5, 33.5],
  [1.5, 50],
  [3.03, 56.11],
  [7.25, 60.79],
  [11.47, 65.47],
  [13, 71.58],
  [13, 74.58],
  [13, 77.58],
  [11.26, 84.08],
  [6.5, 88.84],
  [0, 90.58],
  [-6.5, 88.84],
  [-11.26, 84.08],
  [-13, 77.58],
  [-13, 74.58],
  [-13, 71.58],
  [-11.47, 65.47],
  [-7.25, 60.79],
  [-3.03, 56.11],
  [-1.5, 50],
  [-1.5, 33.5],
  [-1.5, 17],
  [-1.5, 1],
  [-1.5, -8],
];
const PAD_CENTRE = [8, 74]; // the middle of the levelled pad around the loop
const FEEDER_SPOT = [29.97, 74.58]; // where the feeder stands, beside the loop
const TRUCK_SPOTS = [
  [2.6, 6],
  [-2.6, 6],
];
// The tipping platform: a raised gravel block beside the feeder, with a ramp up to it from further in. A truck cannot
// tip into the feeder from the ground, so it drives up the ramp, across the platform and tips over the edge.
// Each is [centre across, centre inward, size across, size inward]; the ramp rises towards the map edge.
const PLATFORM = [47.16, 74.59, 18, 16.75];
const PLATFORM_RAMP = [48.26, 92.96, 10, 20];
const PLATFORM_HEIGHT = 2.5; // metres above the pad
const PLATFORM_GROUND = [47.5, 84]; // the middle of the ground levelled under the platform and its ramp
const APPROACH_LENGTH = 50; // metres of straight road from the map edge to the loop
const MAX_APPROACH_GRADE = 0.08; // the road in climbs or drops at most 8 %

// Where the search for a place looks: every edge, at these positions along it (as a share of the edge's length).
const EDGES = ["N", "E", "S", "W"];
const FIRST_EDGE_POSITION = 0.12;
const LAST_EDGE_POSITION = 0.881;
const EDGE_POSITION_STEP = 0.02;

// How a candidate place is scored (lower is better).
const SPACE_FROM_YARD = 55; // metres the pad must keep beyond half the starting yard
const BAD_GROUND_PENALTY = 50; // added for every sampled point that is nearly under water, by a river or by the gorge
const RIVER_CLEARANCE = 25; // metres
const GORGE_CLEARANCE = 40; // metres
const FREE_DISTANCE_FROM_START = 140; // metres from the start that cost nothing; further away costs more
const DISTANCE_COST = 0.06; // per metre beyond that
const FREE_HEIGHT = 70; // metres of mean height (before the height scale) that cost nothing
const HEIGHT_COST = 0.3; // per metre above that

// How the ground is flattened: full weight inside the inner distance, fading to nothing over the fade distance.
const PAD_FLAT_RADIUS = 52;
const PAD_FADE = 18;
const PLATFORM_FLAT_RADIUS = 40;
const PLATFORM_FADE = 14;
const ROAD_FLAT_HALF_WIDTH = 18;
const ROAD_FADE = 10;

export function sellPoint(ctx) {
  const { p, heightAt, canyonDist, feats, gorgeOn, H, heightScale, cellIndex, n, riverDist, S, START, WATER, xs } = ctx;

  const loadoutApproach = APPROACH_LENGTH;

  // The template's frame for one place on the map edge: `edge` is the side of the map, `t` how far along that side
  // (0 to 1). w(a, b) turns template coordinates into map coordinates, loc(x, z) does the reverse.
  const frameAt = (edge, t) => {
    const inwardByEdge = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] };
    const originByEdge = { N: [t * S, 0], S: [t * S, S], W: [0, t * S], E: [S, t * S] };
    const inward = inwardByEdge[edge]; // unit vector pointing into the map
    const origin = originByEdge[edge]; // the point on the edge where the road comes in
    const across = [-inward[1], inward[0]]; // unit vector along the edge
    const w = (a, b) => [origin[0] + a * across[0] + b * inward[0], origin[1] + a * across[1] + b * inward[1]];
    const loc = (x, z) => {
      const dx = x - origin[0];
      const dz = z - origin[1];
      return [dx * across[0] + dz * across[1], dx * inward[0] + dz * inward[1]];
    };
    return { edge, O: origin, D: inward, Rv: across, w, loc };
  };

  // Score a candidate place: lower is better, null if it is too close to the start. The best place is on even ground
  // (little height variation over the footprint), dry, clear of the river and the gorge, not far from the start and
  // not high up.
  const scorePlace = frame => {
    const pad = frame.w(...PAD_CENTRE);
    const distFromStart = hypot(pad[0] - START[0], pad[1] - START[1]);
    if (distFromStart < p.yard * 0.5 + SPACE_FROM_YARD) return null;
    // the tipping platform stands off to one side of the pad: it must keep clear of the yard too
    const platformGround = frame.w(...PLATFORM_GROUND);
    if (hypot(platformGround[0] - START[0], platformGround[1] - START[1]) < p.yard * 0.5 + SPACE_FROM_YARD) return null;

    // sample the ground over the footprint of the pad and the road
    let heightSum = 0;
    let heightSquaredSum = 0;
    let samples = 0;
    let badGround = 0;
    for (let a = -20; a <= 60; a += 10)
      for (let b = 2; b <= 96; b += 8) {
        const [x, z] = frame.w(a, b);
        const h = heightAt(x, z);
        heightSum += h;
        heightSquaredSum += h * h;
        samples++;
        if (h < WATER + 2) badGround += BAD_GROUND_PENALTY;
        if (riverDist[cellIndex(x, z)] < RIVER_CLEARANCE) badGround += BAD_GROUND_PENALTY;
        if (gorgeOn && canyonDist[cellIndex(x, z)] < GORGE_CLEARANCE) badGround += BAD_GROUND_PENALTY;
      }
    const meanHeight = heightSum / samples;
    const roughness = Math.sqrt(Math.max(0, heightSquaredSum / samples - meanHeight * meanHeight)); // standard deviation of the heights
    const farFromStart = Math.max(0, distFromStart - FREE_DISTANCE_FROM_START) * DISTANCE_COST;
    const highUp = meanHeight > FREE_HEIGHT * heightScale ? (meanHeight - FREE_HEIGHT * heightScale) * HEIGHT_COST : 0;
    return roughness + badGround + farFromStart + highUp;
  };

  // Try every place along every edge and keep the one with the best score.
  const findBestPlace = () => {
    let best = null;
    let bestScore = 1e9;
    for (const edge of EDGES)
      for (let t = FIRST_EDGE_POSITION; t <= LAST_EDGE_POSITION; t += EDGE_POSITION_STEP) {
        const frame = frameAt(edge, t);
        const score = scorePlace(frame);
        if (score === null) continue;
        if (score < bestScore) {
          bestScore = score;
          best = frame;
        }
      }
    return best;
  };

  // Flatten the ground: level around the pad, and an even ramp along the road from the edge level up to the pad
  // level. Both fade out sideways so the cut blends into the ground around it.
  const flattenGround = (frame, padLevel, edgeLevel) => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const [a, b] = frame.loc(xs[j], xs[i]);
        const id = i * n + j;
        const aroundLoop = sstep((PAD_FLAT_RADIUS - hypot(a - PAD_CENTRE[0], b - PAD_CENTRE[1])) / PAD_FADE);
        const underPlatform = sstep(
          (PLATFORM_FLAT_RADIUS - hypot(a - PLATFORM_GROUND[0], b - PLATFORM_GROUND[1])) / PLATFORM_FADE,
        );
        const padWeight = Math.max(aroundLoop, underPlatform);
        const alongRoad = b < loadoutApproach + 8 && b > -12;
        const roadWeight = alongRoad ? sstep((ROAD_FLAT_HALF_WIDTH - Math.abs(a)) / ROAD_FADE) : 0;
        // where the road counts for more than the pad, aim for the ramp; elsewhere for the pad level
        const targetHeight =
          roadWeight > padWeight ? lerp(edgeLevel, padLevel, clamp(b / loadoutApproach, 0, 1)) : padLevel;
        const weight = Math.max(padWeight, roadWeight);
        if (weight > 0) H[id] = lerp(H[id], targetHeight, weight);
      }
  };

  // Build the load-out at the chosen place: set its levels, flatten the ground, and put the template on the map.
  const buildLoadout = frame => {
    const pad = frame.w(...PAD_CENTRE);
    const padLevel = Math.max(WATER + 3, heightAt(...pad)); // the pad stays clear of the water
    // the road meets the ground at the map edge, but never steeper than the maximum grade down to the pad
    const edgeLevel =
      padLevel +
      clamp(
        heightAt(...frame.w(0, 2)) - padLevel,
        -MAX_APPROACH_GRADE * loadoutApproach,
        MAX_APPROACH_GRADE * loadoutApproach,
      );
    flattenGround(frame, padLevel, edgeLevel);
    return {
      ...frame,
      pad,
      padLevel,
      edgeLevel,
      road: LOOP_ROAD.map(point => frame.w(point[0], point[1])),
      feeder: frame.w(...FEEDER_SPOT),
      trucks: TRUCK_SPOTS.map(spot => frame.w(...spot)),
      platform: {
        at: frame.w(PLATFORM[0], PLATFORM[1]),
        size: [PLATFORM[2], PLATFORM[3]],
        rampAt: frame.w(PLATFORM_RAMP[0], PLATFORM_RAMP[1]),
        rampSize: [PLATFORM_RAMP[2], PLATFORM_RAMP[3]],
        height: PLATFORM_HEIGHT,
        ground: frame.w(...PLATFORM_GROUND),
        // the corners of the platform and of the ramp, for the preview
        outlines: [PLATFORM, PLATFORM_RAMP].map(([a, b, sizeA, sizeB]) =>
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([da, db]) => frame.w(a + (da * sizeA) / 2, b + (db * sizeB) / 2)),
        ),
      },
    };
  };

  let loadout = null;
  if (p.loadout) {
    const bestPlace = findBestPlace();
    if (bestPlace) loadout = buildLoadout(bestPlace);
  }
  feats.loadout = loadout;

  // Is (x, z) within `margin` metres of the sell point's pad, its tipping platform or its road?
  const nearLoadout = (x, z, margin) => {
    if (!loadout) return false;
    const [a, b] = loadout.loc(x, z);
    const nearPad = hypot(a - PAD_CENTRE[0], b - PAD_CENTRE[1]) < 45 + margin;
    const nearRoad = b < loadoutApproach + 10 + margin && b > -10 && Math.abs(a) < 14 + margin;
    const nearPlatform =
      hypot(a - PLATFORM_GROUND[0], b - PLATFORM_GROUND[1]) < PLATFORM_FLAT_RADIUS - PLATFORM_FADE + margin;
    return nearPad || nearPlatform || nearRoad;
  };

  Object.assign(ctx, { nearLoadout, loadout, loadoutApproach });
}
