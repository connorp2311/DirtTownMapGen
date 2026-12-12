// Rivers: flowing water carved into the field. Each river is a route (path) with a falling bed under it; the water
// slopes with the bed. This stage lays the canyon's river, the big swamp's outlet and the hill rivers, then digs a
// spring pond at each river's head and more ponds along its course.
import { atan2, cos, hypot, sin } from "../dmath.js";
import { clamp, fbm, sstep, lerp } from "../util.js";
import { STEP } from "../constants.js";

// Distances written as (d * S) / TUNED_MAP_SIDE were chosen on a map 1024 m across and scale with the map.
const TUNED_MAP_SIDE = 1024;
const FAR = 1e9; // "no river near": the starting value of every nearest-distance search

// The channel's shape
const BEND_LOOK = 3; // path points looked back and ahead to measure how hard the river turns
const FULL_BEND = 0.6; // a turn of this many radians (or more) counts as a full bend
const CARVE_REACH = 120; // metres from the centre line past which the ground is left alone
const BANK_HEIGHT = 1.8; // metres the protecting bank stands over the bed
const BANK_REACH = 16; // metres from the water's edge within which the bank is raised
const BANK_FADE_FROM = 10; // the bank eases out from here to BANK_REACH

// The drainage map
const WET_MARGIN = 4; // ground lower than this over the site's water carries no drainage
const CANYON_CLEARANCE = 30; // metres from the canyon within which no drainage runs
const START_CLEARANCE = 150; // metres round the start that drainage keeps out of
const NOT_REACHED = -2; // a cell the flood has not reached
const OFF_MAP = -1; // an edge cell: its water leaves the map
const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// Routes
const PATH_SPACING = 8; // metres between the points of a finished path
const JOIN_REACH = 30; // metres beyond a river's width at which a new river turns straight into it
const BANK_PROBES = [-22, -16, -11, -7, 7, 11, 16, 22]; // metres to each side where the bank heights are read
const MIN_RIVER_POINTS = 20; // a hill river shorter than this many path points is not worth laying
const MAX_JOIN_LIFT = 5; // metres a tributary's bed may be lifted to meet the river it joins

// Ponds
const POND_EDGE = 1.3; // shore fraction out to which a pond counts as water (1 is the hollow's own rim)
const POND_RIM_SAMPLES = 32; // directions round a pond in which its rim is looked for
const CORRIDOR_MARGIN = 6; // metres kept clear on each side of a river channel

// A raw route made into a smooth one: corners cut twice (Chaikin), then a point every 8 m. The two ends stay put.
function smoothPath(points) {
  let line = points;
  for (let pass = 0; pass < 2; pass++) {
    const cut = [line[0]];
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      cut.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    cut.push(line[line.length - 1]);
    line = cut;
  }
  const lastPoint = line[line.length - 1];
  const spaced = [line[0]];
  let sinceLast = 0;
  for (let i = 1; i < line.length; i++) {
    sinceLast += hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (sinceLast >= PATH_SPACING) {
      spaced.push(line[i]);
      sinceLast = 0;
    }
  }
  if (spaced[spaced.length - 1] !== lastPoint) spaced.push(lastPoint);
  return spaced;
}

// A bed never runs uphill: each point is made at least 1 cm lower than the one before.
function makeBedFall(bed) {
  for (let i = 1; i < bed.length; i++) bed[i] = Math.min(bed[i], bed[i - 1] - 0.01);
}

export function rivers(ctx) {
  const {
    p,
    heightAt,
    bigSwampLevel,
    canyonDist,
    feats,
    gorgeOn,
    H,
    lakeCentre,
    lakeOn,
    lakeScale,
    n,
    N,
    noiseSeed,
    rand,
    canyonPath,
    rnd,
    S,
    START,
    toLocal,
    WATER,
    xs,
  } = ctx;

  const riverWidth = p.riverW;
  const mapScale = Math.max(0.6, S / TUNED_MAP_SIDE); // pond sizes and spacings shrink on small maps, but not below 60%
  const riverDist = new Float32Array(N).fill(FAR); // metres from each cell to the nearest river, spring or pond
  const pondLevel = new Float32Array(N).fill(-1e9); // the water level of the pond over each cell, where there is one
  const corridor = new Uint8Array(N); // 1 on the cells of the river channels

  // ---- Carving a channel --------------------------------------------------------------------------------------------

  // No bank is raised where the river meets the big swamp: the swamp takes the water in.
  const inBigSwamp = (x, z) => lakeOn && hypot((x - lakeCentre[0]) * 0.75, (z - lakeCentre[1]) * 1.1) < 140 * lakeScale;

  // A channel that changes as it goes, as Valley's hand-shaped stream does: wider and deeper pools on the bends, narrow
  // shallow riffles between them, the width wandering, and banks that are never a clean line. Returns the width (Wq)
  // and depth (Dq) at each path point, and the noise seed (sk) the banks are roughened with.
  const channelShape = path => {
    const count = path.length;
    const widths = new Float32Array(count);
    const depths = new Float32Array(count);
    const channelSeed = Math.floor(rand(1, 9999));
    let along = 0; // metres down the river so far
    for (let k = 0; k < count; k++) {
      if (k) along += hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
      // how hard the river turns here: the change of heading between the stretch behind and the stretch ahead
      const behind = path[Math.max(0, k - BEND_LOOK)];
      const here = path[k];
      const ahead = path[Math.min(count - 1, k + BEND_LOOK)];
      const headingIn = atan2(here[1] - behind[1], here[0] - behind[0]);
      const headingOut = atan2(ahead[1] - here[1], ahead[0] - here[0]);
      const turn = Math.abs(atan2(sin(headingOut - headingIn), cos(headingOut - headingIn)));
      const bend = clamp(turn / FULL_BEND, 0, 1);
      const wander = fbm(along, 0, 45, 2, channelSeed);
      // riffles come and go along the river, and only on the straights
      const riffle = sstep((fbm(along, 7, 30, 2, channelSeed + 1) - 0.15) / 0.2) * (1 - bend);
      widths[k] = riverWidth * clamp(0.8 + 0.45 * wander + 0.45 * bend - 0.25 * riffle, 0.55, 1.6);
      depths[k] = clamp(0.7 + 0.9 * bend + 0.35 * wander - 0.45 * riffle, 0.25, 1.8);
    }
    // blur both twice along the river, so pools and riffles run into each other
    for (let pass = 0; pass < 2; pass++)
      for (const values of [widths, depths]) {
        const before = values.slice();
        for (let k = 1; k + 1 < count; k++) values[k] = (before[k - 1] + 2 * before[k] + before[k + 1]) / 4;
      }
    return { Wq: widths, Dq: depths, sk: channelSeed };
  };

  // Cut a river into the ground: a dished bed under the water, banks that rise back to the land beside it, and a low
  // bank raised where the land would otherwise lie under the river's water. Also records how far every cell is from
  // the river. Returns the channel's shape.
  const carve = (path, bed) => {
    const shape = channelShape(path);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = xs[j];
        const z = xs[i];
        const id = i * n + j;
        // the nearest point of the path, and the bed there
        let distance = FAR;
        let bedHere = 0;
        let nearest = 0;
        for (let k = 0; k < path.length; k++) {
          const d = hypot(x - path[k][0], z - path[k][1]);
          if (d < distance) {
            distance = d;
            bedHere = bed[k];
            nearest = k;
          }
        }
        if (distance < riverDist[id]) riverDist[id] = distance;
        if (distance > CARVE_REACH) continue;

        const halfWidth = shape.Wq[nearest] * 0.5 + 1.2 * fbm(x, z, 14, 2, shape.sk + 5); // a ragged water's edge
        const depth = shape.Dq[nearest];
        const pastEdge = distance - halfWidth; // metres beyond the water's edge; negative in the channel
        const rise = H[id] - bedHere;
        let target; // the highest the ground may stand here
        if (pastEdge < 0) {
          // in the channel: a dished, lumpy bed
          target =
            bedHere -
            depth * (1 - (distance / halfWidth) ** 2) +
            0.15 * fbm(x, z, 6, 2, shape.sk + 9) * (1 - distance / halfWidth);
        } else {
          // beside it: a short steep bank, then a long ease back up to the land as it was
          target = bedHere + Math.min(rise, 1.6 * clamp(pastEdge / 4, 0, 1) + rise * sstep(pastEdge / 40));
        }
        if (H[id] > target) H[id] = target;
        else if (pastEdge > 0 && pastEdge < BANK_REACH && !inBigSwamp(x, z)) {
          // protect the land: a bank 1.8 m over the bed, easing out past 10 m
          const bank = bedHere + BANK_HEIGHT * clamp(pastEdge / 3, 0, 1);
          const strength = 1 - sstep((pastEdge - BANK_FADE_FROM) / 6);
          if (H[id] < bank) H[id] = lerp(H[id], bank, strength);
        }
      }
    return shape;
  };

  // ---- Finding routes -----------------------------------------------------------------------------------------------

  // A river's way out: the nearest map edge, away from the range. Returns a point 40 m outside that edge.
  const nearestOpenEdge = (x, z) => {
    const exits = [
      [x, -40, z],
      [x, S + 40, S - z],
      [-40, z, x],
      [S + 40, z, S - x],
    ].map(([exitX, exitZ, distance]) => {
      const towardsRange = toLocal(exitX, exitZ)[1] < 0.2;
      return [exitX, exitZ, distance + (towardsRange ? 1e4 : 0)];
    });
    exits.sort((a, b) => a[2] - b[2]);
    return [exits[0][0], exits[0][1]];
  };

  // Where rain would run. A priority flood from the map's edges inwards, lowest ground first, gives every cell the
  // neighbour its water runs to (down), one step nearer the edge. From that: how many cells drain through each cell
  // (acc) and how many steps each cell is from the edge (len). Wet ground, the canyon and the start carry no drainage.
  const drainageMap = () => {
    const blocked = id =>
      H[id] < WATER + WET_MARGIN ||
      (gorgeOn && canyonDist[id] < CANYON_CLEARANCE) ||
      hypot(xs[id % n] - START[0], xs[(id / n) | 0] - START[1]) < START_CLEARANCE;

    const down = new Int32Array(N).fill(NOT_REACHED);
    const floodOrder = []; // cells in the order the flood reached them: every cell comes after the one it drains to

    // the flood's front: a binary min-heap of cells, lowest flood level on top
    const heap = [];
    const floodLevel = new Float32Array(N);
    const push = (id, level) => {
      floodLevel[id] = level;
      heap.push(id);
      let child = heap.length - 1;
      while (child) {
        const parent = (child - 1) >> 1;
        if (floodLevel[heap[parent]] <= floodLevel[heap[child]]) break;
        [heap[parent], heap[child]] = [heap[child], heap[parent]];
        child = parent;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let parent = 0;
        for (;;) {
          const left = 2 * parent + 1;
          const right = left + 1;
          let lowest = parent;
          if (left < heap.length && floodLevel[heap[left]] < floodLevel[heap[lowest]]) lowest = left;
          if (right < heap.length && floodLevel[heap[right]] < floodLevel[heap[lowest]]) lowest = right;
          if (lowest === parent) break;
          [heap[lowest], heap[parent]] = [heap[parent], heap[lowest]];
          parent = lowest;
        }
      }
      return top;
    };

    // start from every open cell on the map's edge
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if ((i === 0 || j === 0 || i === n - 1 || j === n - 1) && !blocked(i * n + j)) {
          down[i * n + j] = OFF_MAP;
          push(i * n + j, H[i * n + j]);
        }
    // spread inwards: each cell drains to the neighbour that reached it first
    while (heap.length) {
      const cell = pop();
      const cellI = (cell / n) | 0;
      const cellJ = cell % n;
      floodOrder.push(cell);
      for (const [di, dj] of NEIGHBOURS) {
        const i = cellI + di;
        const j = cellJ + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const neighbour = i * n + j;
        if (down[neighbour] !== NOT_REACHED || blocked(neighbour)) continue;
        down[neighbour] = cell;
        // a hollow fills until it spills: the level never drops, and rises a touch so flat ground still drains
        push(neighbour, Math.max(H[neighbour], floodLevel[cell] + 0.01));
      }
    }

    const acc = new Float32Array(N);
    const len = new Float32Array(N);
    for (let k = floodOrder.length - 1; k >= 0; k--) {
      const cell = floodOrder[k];
      acc[cell] += 1;
      if (down[cell] >= 0) acc[down[cell]] += acc[cell];
    }
    for (const cell of floodOrder) len[cell] = down[cell] >= 0 ? len[down[cell]] + 1 : 0;
    return { down, acc, len };
  };

  // Follow the drainage down from a headwater cell to the map's edge, or into a river already laid.
  const routeFrom = (headCell, drainage) => {
    const points = [];
    let cell = headCell;
    let lastCell = -1;
    while (cell >= 0) {
      points.push([xs[cell % n], xs[(cell / n) | 0]]);
      lastCell = cell;
      if (points.length > 4 && riverDist[cell] < riverWidth + JOIN_REACH) {
        // close to a river already laid: run straight into its nearest point
        const [x, z] = points[points.length - 1];
        let joinPoint = null;
        let joinDistance = FAR;
        for (const river of feats.rivers)
          for (const point of river.path) {
            const d = hypot(point[0] - x, point[1] - z);
            if (d < joinDistance) {
              joinDistance = d;
              joinPoint = point;
            }
          }
        if (joinPoint) points.push([joinPoint[0], joinPoint[1]]);
        lastCell = -1;
        break;
      }
      cell = drainage.down[cell];
    }
    if (lastCell >= 0 && drainage.down[lastCell] === OFF_MAP) {
      // an edge cell: carry the river out over the map's edge
      const i = (lastCell / n) | 0;
      const j = lastCell % n;
      const [x, z] = points[points.length - 1];
      let exit;
      if (i === 0) exit = [x, 0];
      else if (i === n - 1) exit = [x, S];
      else if (j === 0) exit = [0, z];
      else exit = [S, z];
      points.push(exit);
    }
    return smoothPath(points);
  };

  // The bed under a hill river's path: always falling, and deep enough that the water (0.5 m over the bed) stays 2 m
  // under both banks. It never goes below the site's water.
  const bedUnder = path => {
    const bed = [];
    let level = heightAt(path[0][0], path[0][1]) - 2.5;
    path.forEach(([x, z], i) => {
      // the lowest ground beside the river here, probed along the line square to its course
      const before = path[Math.max(0, i - 1)];
      const after = path[Math.min(path.length - 1, i + 1)];
      const span = hypot(after[0] - before[0], after[1] - before[1]) || 1;
      const acrossX = -(after[1] - before[1]) / span;
      const acrossZ = (after[0] - before[0]) / span;
      let lowestBank = FAR;
      for (const offset of BANK_PROBES) {
        const bankX = x + acrossX * offset;
        const bankZ = z + acrossZ * offset;
        if (bankX >= 0 && bankZ >= 0 && bankX <= S && bankZ <= S)
          lowestBank = Math.min(lowestBank, heightAt(bankX, bankZ));
      }
      level = Math.min(level - 0.04, heightAt(x, z) - 4.5, lowestBank - 2.5);
      bed.push(Math.max(level, WATER + 0.1));
    });
    makeBedFall(bed);
    return bed;
  };

  // ---- The rivers ---------------------------------------------------------------------------------------------------

  // The canyon's own river, on its floor: its own channel in the canyon floor, banked where the floor drops away.
  const layCanyonRiver = () => {
    const path = [];
    const bed = [];
    canyonPath.forEach((point, i) => {
      if (feats.floorAt[i] > WATER - 0.5) {
        path.push(point);
        // under the ground as it is, not as the canyon planned it
        bed.push(Math.min(feats.floorAt[i], heightAt(point[0], point[1]) - 1));
      }
    });
    makeBedFall(bed);
    if (path.length > 4) {
      // one more point, a little further down the canyon, where the river ends under the site's water
      path.push(canyonPath[Math.min(canyonPath.length - 1, path.length + 3)]);
      bed.push(WATER - 1.5);
      const ch = carve(path, bed);
      feats.rivers.push({ path, bed, canyon: true, ch });
    }
    // the whole canyon counts as river from here on
    for (let i = 0; i < n * n; i++) riverDist[i] = Math.min(riverDist[i], canyonDist[i]);
  };

  // The big swamp's outlet: the canyon river runs in all the time, so a stream carries the water on to the nearest map
  // edge. The swamp can rise no higher than the outlet's lip, and the rest of the map stays dry.
  const layBigSwampOutlet = () => {
    const [exitX, exitZ] = nearestOpenEdge(lakeCentre[0], lakeCentre[1]);
    const length = hypot(exitX - lakeCentre[0], exitZ - lakeCentre[1]);
    const ux = (exitX - lakeCentre[0]) / length; // the direction from the swamp to the exit
    const uz = (exitZ - lakeCentre[1]) / length;
    // a wandering line from the swamp's shore to the edge, a point every 10 m
    const rawPath = [];
    for (let d = 70 * lakeScale; d < length; d += 10) {
      const sideways = 22 * fbm(d, 0, 90, 2, noiseSeed + 131);
      const x = lakeCentre[0] + ux * d - uz * sideways;
      const z = lakeCentre[1] + uz * d + ux * sideways;
      rawPath.push([clamp(x, 0, S), clamp(z, 0, S)]);
      if (x <= 0 || z <= 0 || x >= S || z >= S) break;
    }
    const path = smoothPath(rawPath);
    // the bed starts at the lip, 0.6 m under the swamp's level, and falls from there, 1.5 m under the ground or more
    const bed = [];
    let level = bigSwampLevel - 0.6;
    for (let i = 0; i < path.length; i++) {
      level = Math.min(level - (i ? 0.01 : 0), heightAt(path[i][0], path[i][1]) - 1.5);
      bed.push(Math.max(level, WATER - 1.5));
      level = bed[i];
    }
    if (path.length > 3) {
      const ch = carve(path, bed);
      feats.rivers.push({ path, bed, canyon: false, outlet: true, ch });
    }
  };

  // Headwaters, best first. Sources lie only near the map's edge: a cell a few squares in, on high ground, that
  // drains inland and a long way across the map.
  const headwaterCells = drainage => {
    const heads = [];
    const minSteps = Math.max(15, (30 * S) / TUNED_MAP_SIDE);
    for (let id = 0; id < N; id++) {
      const i = (id / n) | 0;
      const j = id % n;
      const cellsFromEdge = Math.min(i, j, n - 1 - i, n - 1 - j);
      if (drainage.down[id] < 0 || cellsFromEdge < 2 || cellsFromEdge > 4) continue;
      if (H[id] < WATER + 5 || drainage.len[id] < minSteps) continue;
      heads.push(id);
    }
    // longest drainage first, nudged at random. The nudge is drawn once per head, never inside the comparator: how many
    // comparisons a sort makes differs between JavaScript engines, so random draws there give different sites
    const nudge = new Map(heads.map(id => [id, 3 * rnd()]));
    heads.sort((a, b) => drainage.len[b] + nudge.get(b) - (drainage.len[a] + nudge.get(a)) || a - b);
    return heads;
  };

  // The route and bed of a hill river rising at this headwater cell, or null when no good river starts here.
  const hillRiverFrom = (headCell, drainage) => {
    const x = xs[headCell % n];
    const z = xs[(headCell / n) | 0];
    // not beside the canyon, another river or the start, and not within 200 m of another river's source
    if (gorgeOn && canyonDist[headCell] < (120 * S) / TUNED_MAP_SIDE + 30) return null;
    if (riverDist[headCell] < (140 * S) / TUNED_MAP_SIDE + 60) return null;
    if (hypot(x - START[0], z - START[1]) < (180 * S) / TUNED_MAP_SIDE) return null;
    if (feats.rivers.some(river => hypot(x - river.path[0][0], z - river.path[0][1]) < 200)) return null;

    const path = routeFrom(headCell, drainage);
    if (path.length < MIN_RIVER_POINTS) return null;
    const bed = bedUnder(path);
    if (bed[0] < WATER + 2) return null; // its spring pond must stand well above the site's water

    const [endX, endZ] = path[path.length - 1];
    const endsAtEdge = endX < 1 || endZ < 1 || endX > S - 1 || endZ > S - 1;
    if (!endsAtEdge) {
      // a tributary meets the other river at that river's own bed, never under it
      let joinedBed = -1e9;
      let joinDistance = FAR;
      for (const river of feats.rivers)
        river.path.forEach((point, k) => {
          const d = hypot(point[0] - endX, point[1] - endZ);
          if (d < joinDistance) {
            joinDistance = d;
            joinedBed = river.bed[k];
          }
        });
      // it would meet the other river far above its own bed: find another course. Up to 5 m, its bed is lifted to
      // meet it
      if (joinedBed > bed[bed.length - 1] + MAX_JOIN_LIFT) return null;
      for (let k = 0; k < bed.length; k++) bed[k] = Math.max(bed[k], joinedBed);
    }
    return { path, bed };
  };

  // The hill rivers: up to p.rivers of them, each from the best headwater that still gives a good course.
  const layHillRivers = () => {
    if (!(p.rivers > 0)) return;
    const drainage = drainageMap();
    let laid = 0;
    for (const headCell of headwaterCells(drainage)) {
      if (laid >= p.rivers) break;
      const course = hillRiverFrom(headCell, drainage);
      if (!course) continue;
      const { path, bed } = course;
      const ch = carve(path, bed);
      feats.rivers.push({ path, bed, canyon: false, ch });
      laid++;
    }
  };

  // ---- Ponds --------------------------------------------------------------------------------------------------------

  // Each river rises in a small pond at the map's edge: the only springs on the site. The spring closes the edge round
  // itself so its water runs down the river, not straight off the map. The swamp's outlet has no spring.
  const digSpringPonds = () => {
    for (const river of feats.rivers.filter(r => !r.outlet)) {
      const [headX, headZ] = river.path[0];
      const fromEdge = Math.min(headX, headZ, S - headX, S - headZ);
      const radius = 18 * Math.max(0.8, S / TUNED_MAP_SIDE);
      const shoreSeed = Math.floor(rand(1, 9999));
      const level = heightAt(headX, headZ) - 0.1;
      const spring = { x: headX, z: headZ, r: radius, lev: level, edge: fromEdge, sk: shoreSeed };
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const id = i * n + j;
          // distance from the spring in radii, the radius wobbling so the shore is ragged
          const d = hypot(xs[j] - headX, xs[i] - headZ) / (radius * (1 + 0.25 * fbm(xs[j], xs[i], 20, 2, shoreSeed)));
          if (d > 2) continue;
          if (d < 1) H[id] = Math.min(H[id], level - 1.4 * sstep((1 - d) / 0.4) - 0.15); // the hollow
          riverDist[id] = d < POND_EDGE ? 0 : Math.min(riverDist[id], (d - POND_EDGE) * radius);
        }
      feats.springPonds.push(spring);
    }
  };

  // How far out a point lies from a pond's centre: 0 at the centre, 1 on the rim of its hollow, more beyond. The pond
  // is an ellipse stretched along the flow, its edge made ragged by noise.
  const pondShoreFraction = (pond, x, z) => {
    const dx = x - pond.x;
    const dz = z - pond.z;
    const alongFlow = dx * pond.ux + dz * pond.uz;
    const acrossFlow = -dx * pond.uz + dz * pond.ux;
    return hypot(alongFlow / (pond.r * pond.e), acrossFlow / pond.r) / (1 + 0.35 * fbm(x, z, 40, 3, pond.sk));
  };

  // A pond's water level: just under the lowest ground of its rim, so the shore follows the land and it spills only at
  // its outlet.
  const pondRimLevel = (pond, river) => {
    const { x, z, r, e, ux, uz } = pond;
    let lowest = FAR;
    // walk outwards in each direction to the first point clear of the hollow, and read the ground there
    for (let k = 0; k < POND_RIM_SAMPLES; k++) {
      const angle = (k / POND_RIM_SAMPLES) * 2 * Math.PI;
      const ca = cos(angle);
      const sa = sin(angle);
      for (let f = 0.9; f < 1.6; f += 0.05) {
        const rimX = x + (ca * r * e * ux - sa * r * uz) * f;
        const rimZ = z + (ca * r * e * uz + sa * r * ux) * f;
        if (pondShoreFraction(pond, rimX, rimZ) >= 1.12) {
          lowest = Math.min(lowest, heightAt(rimX, rimZ));
          break;
        }
      }
    }
    // the channel crossing the rim
    for (const point of river.path) {
      const fraction = pondShoreFraction(pond, point[0], point[1]);
      if (fraction >= 1 && fraction < 1.6) lowest = Math.min(lowest, heightAt(point[0], point[1]));
    }
    return lowest - 0.1;
  };

  // Dig a pond's hollow, and mark its water in pondLevel and riverDist.
  const digPond = pond => {
    const halfLength = pond.r * pond.e;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = xs[j];
        const z = xs[i];
        const id = i * n + j;
        if (Math.abs(x - pond.x) > halfLength * 1.8 || Math.abs(z - pond.z) > halfLength * 1.8) continue;
        const fraction = pondShoreFraction(pond, x, z);
        if (fraction < 1) {
          // a few islands break the water, away from the shore
          const island = fraction < 0.75 ? Math.max(0, fbm(x, z, 16, 2, pond.sk + 5) - 0.22) * 9 : 0;
          H[id] = Math.min(H[id], pond.lev - pond.depth * sstep((1 - fraction) / 0.55) - 0.1 + island);
        }
        if (fraction < POND_EDGE) {
          pondLevel[id] = Math.max(pondLevel[id], pond.lev);
          riverDist[id] = Math.min(riverDist[id], 0);
        } else riverDist[id] = Math.min(riverDist[id], (fraction - POND_EDGE) * pond.r);
      }
  };

  // Ponds strung along a river, as Valley's water runs: a stream from pond to pond. Each is a ragged hollow stretched
  // along the flow, with islands. A pond is tried every so often down the river and dropped where it does not fit.
  const digPondsAlong = river => {
    const path = river.path;
    let nextPondAt = rand(90, 160) * mapScale; // metres down the river
    let along = 0;
    for (let k = 1; k < path.length - 5; k++) {
      along += hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
      if (along < nextPondAt) continue;

      const [x, z] = path[k];
      // the direction of flow here, from the path a few points back to a few points on
      const upstream = path[Math.max(0, k - 4)];
      const downstream = path[Math.min(path.length - 1, k + 4)];
      const span = hypot(downstream[0] - upstream[0], downstream[1] - upstream[1]) || 1;
      const ux = (downstream[0] - upstream[0]) / span;
      const uz = (downstream[1] - upstream[1]) / span;
      const radius = rand(18, 38) * mapScale; // half the pond's width across the flow
      const stretch = rand(1.2, 1.8); // how many times longer it is along the flow
      const halfLength = radius * stretch;

      // it fits only inside the map, on dry ground, on a gentle stretch, clear of the yard and of other ponds
      const edgeMargin = halfLength + 15;
      if (!(x > edgeMargin && z > edgeMargin && x < S - edgeMargin && z < S - edgeMargin)) continue;
      if (!(heightAt(x, z) > WATER + 1.5)) continue;
      if (!(Math.abs(heightAt(...upstream) - heightAt(...downstream)) / span < 0.05)) continue;
      if (!(hypot(x - START[0], z - START[1]) > p.yard + halfLength + 40)) continue;
      if (feats.ponds.some(other => hypot(other.x - x, other.z - z) < other.r * other.e + halfLength + 40)) continue;

      const pond = {
        x,
        z,
        r: radius,
        e: stretch,
        ux,
        uz,
        sk: Math.floor(rand(1, 9999)),
        depth: rand(1.2, 2.5),
      };
      const level = pondRimLevel(pond, river);
      // no pond at the site's water level, or one that would stand more than 3 m over the river here
      if (!(level > WATER + 0.5) || level > heightAt(x, z) + 3) continue;
      pond.lev = level;
      digPond(pond);
      feats.ponds.push(pond);
      nextPondAt = along + rand(170, 280) * mapScale;
    }
  };

  // The river channels as a mask: no rim, dam or levelling ever crosses them. Every cell within the river's half
  // width plus a margin of the path is marked, stepping 4 m at a time down each stretch.
  const markCorridor = () => {
    const reach = riverWidth / 2 + CORRIDOR_MARGIN;
    for (const river of feats.rivers)
      for (let k = 1; k < river.path.length; k++) {
        const [ax, az] = river.path[k - 1];
        const [bx, bz] = river.path[k];
        const length = hypot(bx - ax, bz - az);
        for (let t = 0; t <= length; t += 4) {
          const x = ax + ((bx - ax) * t) / (length || 1);
          const z = az + ((bz - az) * t) / (length || 1);
          for (let i = Math.floor((z - reach) / STEP); i <= Math.ceil((z + reach) / STEP); i++)
            for (let j = Math.floor((x - reach) / STEP); j <= Math.ceil((x + reach) / STEP); j++)
              if (i >= 0 && j >= 0 && i < n && j < n && hypot(xs[j] - x, xs[i] - z) <= reach) corridor[i * n + j] = 1;
        }
      }
  };

  // ---- The stage, step by step --------------------------------------------------------------------------------------

  feats.rivers = [];
  if (gorgeOn && p.canyonRiver) layCanyonRiver();
  if (lakeOn && feats.rivers.some(river => river.canyon)) layBigSwampOutlet();
  layHillRivers();

  feats.springPonds = [];
  digSpringPonds();

  feats.ponds = [];
  for (const river of feats.rivers) digPondsAlong(river);

  markCorridor();

  Object.assign(ctx, { corridor, pondLevel, pondShoreFraction, riverDist, riverWidth });
}
