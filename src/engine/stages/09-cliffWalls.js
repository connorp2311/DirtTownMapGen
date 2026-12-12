// Cliff walls: finds where a cliff should run (terrace risers, the feet of mesas, the canyon's rims), and levels the
// ground in front of every wall to be its floor.
import { hypot } from "../dmath.js";
import { sstep, clamp, lerp } from "../util.js";
import {
  CANYON_WALL_AT,
  CANYON_WALL_HEIGHT,
  TERRACE_RISER,
  WALL_BRIDGE,
  WALL_LOOP_MIN,
  WALL_MAX_TURN,
  WALL_MIN_LENGTH,
  WALL_SPACING,
} from "../tuning.js";
import { smoothPath, turnAt } from "../paths.js";
import { STEP } from "../constants.js";

// ---- where a wall may not run: clearances in metres
const EDGE_MARGIN = 25; // from the map's edge
const WATER_CLEARANCE = 4; // above the water level
const RIVER_CLEARANCE = 12; // beyond a river's width
const CANYON_CLEARANCE = 25; // from the canyon's river
const SPAWN_CLEARANCE = 30; // beyond the cleared ground round the start
const LOADOUT_CLEARANCE = 30;
const SWAMP_CLEARANCE = 20;
const CRUSHER_CLEARANCE = 70;
const POND_CLEARANCE = 30; // beyond a pond's reach
const POND_SHORE_CLEARANCE = 1.7; // for the canyon's ponds: times the pond's own shore, so only off its water
const DEPOSIT_CLEARANCE = 8; // beyond a deposit's radius
const MIN_TERRACE_MASK = 0.45; // terrace walls only where the land really is terraced...
const MAX_JAG_MASK = 0.4; // ...and not broken up into crags
const MESA_CLEARANCE = -0.15; // a mesa's field above this is the mesa and its skirt: its own walls go there instead

// ---- reading the ground beside a wall
const SLOPE_PROBE = 5; // m either side of a point, to find which way the ground falls
const FOOT_PROBE = 14; // m downhill of the wall: where its floor's height is read (and as far uphill, for its top)
const HILL_SIDE_PROBE = 12; // m to each side of the path, to tell which side the hill is on
const HILL_SIDE_RISE = 3; // m the hill side must stand over the other
const WRONG_SIDE_CARRY = 25; // m a wall is carried with the hill on the wrong side before it is split
const RING_GAP = 20; // m: a path whose ends are this close is a ring
const MIN_FOOT_STEP = 5; // m: the least rise that counts as a real step behind a wall
const MIN_WALL_HEIGHT = 4; // m: the least height of a face that follows the ground
const TERRACE_MAX_RISE = 30; // m: a terrace wall is never taller, however tall the step
const TERRACE_BENCH_SHARE = 0.8; // of a wall's points on the bench: at least this and its floor is the level bench

// ---- mesas: the value of a mesa's field at the middle of each tier's face, where that tier's wall runs
const MESA_LOWER_FACE = 0.015;
const MESA_UPPER_FACE = 0.2625;
const MESA_FIELD_REACH = 2.2; // times the mesa's radius: its field is only looked at this far out
const CANYON_FLOOR_REACH = [6, 10]; // m: the canyon's cliffs are levelled only this far out (level, then easing)
const CANYON_MIN_STEP = 10; // m: the rise asked of the canyon's wall (a real step is half of it, at least 5 m)

// ---- levelling the ground in front of a wall
const DEFAULT_FLOOR_REACH = [14, 20]; // m: level this far in front of the wall, then ease out over this much more
const LEVEL_BEHIND = 5; // m into the hill that is levelled too
const LEVEL_BOX_MARGIN = 40; // m round the wall's points: the cells looked at
const LEVEL_END_EASE = 20; // m past a wall's end over which the levelling fades
const LEVEL_END_RAMP = 25; // m along the wall from each end over which the levelling comes to full strength...
const LEVEL_END_START = 0.2; // ...starting from this much at the very end
const SPRING_POND_CLEARANCE = 1.5; // times a spring pond's radius: never levelled
const RIVER_BANK_REACH = 25; // m beyond a river's width: here the levelling may fill but never lower

// The length of a path of [x, z] points.
function pathLength(pts) {
  let length = 0;
  for (let k = 1; k < pts.length; k++) length += hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return length;
}

// The contour lines of a field at one level: marching squares over the grid, with the crossings chained into
// polylines of [x, z] points. Cells with a NaN corner are skipped, so a field can be left NaN where it does not apply.
// Open lines come first, each from one of its ends, then the closed loops (their first point repeated at the end).
function contourLines(field, level, n, xs) {
  const neighbours = new Map(); // crossing key -> the keys of the crossings it is joined to
  const crossingPoints = new Map(); // crossing key -> [x, z]
  const join = (a, b) => {
    (neighbours.get(a) || neighbours.set(a, []).get(a)).push(b);
    (neighbours.get(b) || neighbours.set(b, []).get(b)).push(a);
  };
  // The point where the contour crosses a grid edge: "h" is the edge from (i, j) to (i, j + 1), "v" the edge from
  // (i, j) to (i + 1, j). Returns its key; the point is worked out once and shared by the two cells on that edge.
  const crossing = (kind, i, j) => {
    const key = kind + (i * n + j);
    if (!crossingPoints.has(key)) {
      const a = field[i * n + j];
      const b = kind === "h" ? field[i * n + j + 1] : field[(i + 1) * n + j];
      const t = (level - a) / (b - a);
      crossingPoints.set(key, kind === "h" ? [xs[j] + t * STEP, xs[i]] : [xs[j], xs[i] + t * STEP]);
    }
    return key;
  };

  // Each grid cell: the contour crosses the edges whose two corners lie on different sides of the level.
  for (let i = 0; i + 1 < n; i++)
    for (let j = 0; j + 1 < n; j++) {
      const corner00 = field[i * n + j];
      const corner01 = field[i * n + j + 1];
      const corner11 = field[(i + 1) * n + j + 1];
      const corner10 = field[(i + 1) * n + j];
      if (isNaN(corner00 + corner01 + corner11 + corner10)) continue;
      const a = corner00 > level;
      const b = corner01 > level;
      const c = corner11 > level;
      const d = corner10 > level;
      const crossed = [];
      if (a !== b) crossed.push(crossing("h", i, j));
      if (b !== c) crossed.push(crossing("v", i, j + 1));
      if (c !== d) crossed.push(crossing("h", i + 1, j));
      if (d !== a) crossed.push(crossing("v", i, j));
      if (crossed.length === 2) join(crossed[0], crossed[1]);
      else if (crossed.length === 4) {
        // a saddle: two separate pieces cross this cell
        join(crossed[0], crossed[1]);
        join(crossed[2], crossed[3]);
      }
    }

  // Chain the crossings into lines, walking from one to a neighbour not yet visited.
  const visited = new Set();
  const lines = [];
  const walkFrom = startKey => {
    const line = [];
    let current = startKey;
    let previous = null;
    while (current && !visited.has(current)) {
      visited.add(current);
      line.push(crossingPoints.get(current));
      const next = neighbours.get(current).find(key => key !== previous && !visited.has(key));
      previous = current;
      current = next;
    }
    return line;
  };
  // open lines first, each from an end (a crossing with one neighbour)
  for (const [startKey, joined] of neighbours) {
    if (visited.has(startKey) || joined.length !== 1) continue;
    lines.push(walkFrom(startKey));
  }
  // then what is left: the closed loops
  for (const startKey of neighbours.keys()) {
    if (visited.has(startKey)) continue;
    const loop = walkFrom(startKey);
    loop.push(loop[0]);
    lines.push(loop);
  }
  return lines;
}

// The point of a wall's path nearest to (x, z): how far it is, which side of the wall (x, z) lies on, how far along
// the wall it is, the floor's height there, and how far (x, z) lies beyond the wall's end (0 beside the wall).
function nearestOnWall(wall, lengthBefore, x, z) {
  const pts = wall.pts;
  const nearest = { dist: 1e9, side: 0, along: 0, pastEnd: 0, floorY: wall.bench };
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k];
    const [bx, bz] = pts[k + 1];
    const segLength = hypot(bx - ax, bz - az) || 1;
    const dx = (bx - ax) / segLength;
    const dz = (bz - az) / segLength;
    const alongLine = (x - ax) * dx + (z - az) * dz; // along the segment's line: under 0 or over its length is off it
    const t = clamp(alongLine, 0, segLength);
    const dist = hypot(x - ax - dx * t, z - az - dz * t);
    if (dist < nearest.dist) {
      nearest.dist = dist;
      nearest.side = Math.sign(dx * (z - az) - dz * (x - ax)) || 1;
      nearest.along = lengthBefore[k] + t;
      nearest.floorY = lerp(wall.ys[k], wall.ys[k + 1], t / segLength);
      if (k === 0 && alongLine < 0) nearest.pastEnd = -alongLine;
      else if (k === pts.length - 2 && alongLine > segLength) nearest.pastEnd = alongLine - segLength;
      else nearest.pastEnd = 0;
    }
  }
  return nearest;
}

// Terrace walls are a cliff row along the top edge of each step, as Valley draws its cliffs. The floor in front is the
// bench below, cut level through the soft rise; the face goes up at 78 degrees to the bench above, one step tall.
export function cliffWalls(ctx) {
  const {
    p,
    heightAt,
    canyonDist,
    canyonWarp,
    cellIndex,
    corridor,
    crusher,
    feats,
    gorgeOn,
    H,
    inSwamp,
    jagMask,
    spawnClearRadius,
    n,
    N,
    nearLoadout,
    pondLevel,
    pondShoreFraction,
    riverDist,
    riverWidth,
    S,
    START,
    terraceBase,
    terraceMask,
    WATER,
    xs,
  } = ctx;

  feats.walls = [];
  // counts for the stats: contour points looked at, and how many of them a hard rule or unsuitable ground turned down
  const wallStat = { n: 0, hard: 0, soft: 0 };
  feats.wallStat = wallStat;

  // ---- the hard rules: where no wall may run at all

  // Clear of the things every kind of wall keeps off: the map's edge, water level, the start, the loadout, swamps,
  // the crusher and the deposits.
  const clearOfSite = (x, z) =>
    x > EDGE_MARGIN &&
    z > EDGE_MARGIN &&
    x < S - EDGE_MARGIN &&
    z < S - EDGE_MARGIN &&
    heightAt(x, z) > WATER + WATER_CLEARANCE &&
    hypot(x - START[0], z - START[1]) > spawnClearRadius + SPAWN_CLEARANCE &&
    !nearLoadout(x, z, LOADOUT_CLEARANCE) &&
    !inSwamp(x, z, SWAMP_CLEARANCE) &&
    !(crusher && hypot(x - crusher.x, z - crusher.z) < CRUSHER_CLEARANCE) &&
    feats.deposits.every(
      deposit => deposit.name === "Rock Crusher" || hypot(x - deposit.x, z - deposit.z) > deposit.r + DEPOSIT_CLEARANCE,
    );

  // A mesa's wall also keeps off the rivers, the canyon and the ponds.
  const mesaWallAllowed = (x, z) =>
    clearOfSite(x, z) &&
    riverDist[cellIndex(x, z)] > riverWidth + RIVER_CLEARANCE &&
    (!gorgeOn || canyonDist[cellIndex(x, z)] > CANYON_CLEARANCE) &&
    !feats.ponds.some(pond => hypot(x - pond.x, z - pond.z) < pond.r * pond.e + POND_CLEARANCE);

  // A terrace wall as well only runs on terraced ground that is not jagged, and never on a mesa.
  const terraceWallAllowed = (x, z) =>
    mesaWallAllowed(x, z) &&
    terraceMask[cellIndex(x, z)] > MIN_TERRACE_MASK &&
    jagMask[cellIndex(x, z)] < MAX_JAG_MASK &&
    !feats.mesas.some(mesa => mesa.v(x, z) > MESA_CLEARANCE);

  // The canyon's wall is as a mesa's, but it runs beside the canyon's own river, and the ponds strung along that
  // river only keep the wall off their own water. It still keeps off every other river.
  const canyonWallAllowed = (x, z) =>
    clearOfSite(x, z) &&
    canyonDist[cellIndex(x, z)] > CANYON_CLEARANCE &&
    !feats.ponds.some(pond => pondShoreFraction(pond, x, z) < POND_SHORE_CLEARANCE) &&
    feats.rivers.every(
      river =>
        river.canyon || river.path.every(point => hypot(x - point[0], z - point[1]) > riverWidth + RIVER_CLEARANCE),
    );

  // ---- reading the ground

  // The unit direction in which the ground falls at a point: from the wall out over its floor.
  const downhillAt = (x, z) => {
    const slopeX = heightAt(x + SLOPE_PROBE, z) - heightAt(x - SLOPE_PROBE, z);
    const slopeZ = heightAt(x, z + SLOPE_PROBE) - heightAt(x, z - SLOPE_PROBE);
    const steepness = hypot(slopeX, slopeZ) || 1;
    return [(slopeX / steepness) * -1, (slopeZ / steepness) * -1];
  };

  // A test for the foot of a natural step (a mesa's edge, the canyon's rim): the ground just below the point is even
  // enough to be a wall's floor, and the ground behind stands a real step over it, at least 5 m.
  const isFootOfStep = rise => (x, z) => {
    const [fx, fz] = downhillAt(x, z);
    const floorY = heightAt(x + fx * FOOT_PROBE, z + fz * FOOT_PROBE);
    for (const d of [9, 17]) {
      const h = heightAt(x + fx * d, z + fz * d);
      if (Math.abs(h - floorY) > 4) return false;
    }
    return heightAt(x - fx * 12, z - fz * 12) > floorY + Math.max(MIN_FOOT_STEP, rise * 0.5);
  };

  // ---- from a contour line to walls

  // Cuts one contour line into walls and hands each to makeWall. There is one wall per riser: a point that breaks a
  // hard rule (a river, swamp, pond, deposit, the yard...) splits it. Short stretches where the ground does not suit
  // a wall (suits() is false) are carried across, since the ground in front is levelled to the floor afterwards anyway.
  const traceWalls = (line, allowed, suits, makeWall) => {
    wallStat.n += line.length;
    let run = []; // the points of the wall being gathered
    let pending = []; // unsuitable points after it, kept in case the wall carries on beyond them
    let pendingLength = 0;

    // Splits a smoothed path where the hill is not on its right, and makes a wall of each part. The hill must lie
    // right of the path along the whole of it: where a contour curls round so the hill is on the wrong side for more
    // than 25 m, the wall is split there; a shorter stretch is carried, as the ground is levelled to suit.
    const splitByHillSide = pts => {
      let part = [];
      let wrongSide = []; // points with the hill on the wrong side, kept in case the wall carries on beyond them
      const finishPart = () => {
        const length = pathLength(part);
        // a ring round a small outlier would make a butte of it: only a tableland worth the name gets a wall all round
        const last = part[part.length - 1];
        const isRing = part.length > 2 && hypot(part[0][0] - last[0], part[0][1] - last[1]) < RING_GAP;
        if (part.length >= 3 && length >= (isRing ? WALL_LOOP_MIN : WALL_MIN_LENGTH)) makeWall(part);
        part = [];
        wrongSide = [];
      };
      for (let k = 0; k < pts.length; k++) {
        // the unit vector pointing to the right of the path here
        const before = pts[Math.max(0, k - 1)];
        const after = pts[Math.min(pts.length - 1, k + 1)];
        const span = hypot(after[0] - before[0], after[1] - before[1]) || 1;
        const rightX = (after[1] - before[1]) / span;
        const rightZ = -(after[0] - before[0]) / span;
        const [x, z] = pts[k];
        if (turnAt(pts, k) > WALL_MAX_TURN) {
          finishPart(); // a hairpin: the floors of the two arms would overlap, so the wall ends here and starts again
          continue;
        }
        const heightOnRight = heightAt(x + rightX * HILL_SIDE_PROBE, z + rightZ * HILL_SIDE_PROBE);
        const heightOnLeft = heightAt(x - rightX * HILL_SIDE_PROBE, z - rightZ * HILL_SIDE_PROBE);
        if (heightOnRight > heightOnLeft + HILL_SIDE_RISE) {
          if (part.length) part.push(...wrongSide);
          wrongSide = [];
          part.push(pts[k]);
        } else if (part.length) {
          wrongSide.push(pts[k]);
          if (wrongSide.length * WALL_SPACING > WRONG_SIDE_CARRY) finishPart();
        }
      }
      finishPart();
    };

    // Ends the run gathered so far: smooths it, turns it so the hill lies on its right, and makes its walls.
    const finishRun = () => {
      const pts = run.length > 1 ? smoothPath(run) : [];
      run = [];
      pending = [];
      if (pts.length < 3 || pathLength(pts) < WALL_MIN_LENGTH) return;
      // the hill must lie right of the path's direction: judged at the middle, by the slope there
      const middle = Math.floor(pts.length / 2);
      const A = pts[middle - 1];
      const B = pts[middle];
      const dx = B[0] - A[0];
      const dz = B[1] - A[1];
      const midX = (A[0] + B[0]) / 2;
      const midZ = (A[1] + B[1]) / 2;
      const slopeX = heightAt(midX + SLOPE_PROBE, midZ) - heightAt(midX - SLOPE_PROBE, midZ);
      const slopeZ = heightAt(midX, midZ + SLOPE_PROBE) - heightAt(midX, midZ - SLOPE_PROBE);
      if (dx * slopeZ - dz * slopeX > 0) pts.reverse();
      splitByHillSide(pts);
    };

    for (let k = 0; k < line.length; k++) {
      const point = line[k];
      const stepLength = k ? hypot(point[0] - line[k - 1][0], point[1] - line[k - 1][1]) : 0;
      if (!allowed(point[0], point[1])) {
        wallStat.hard++;
        finishRun();
        pendingLength = 0;
        continue;
      }
      if (suits(point[0], point[1])) {
        if (pending.length) {
          run.push(...pending);
          pending = [];
        }
        run.push(point);
        pendingLength = 0;
      } else {
        wallStat.soft++;
        if (run.length) {
          pending.push(point);
          pendingLength += stepLength;
          if (pendingLength > WALL_BRIDGE) {
            finishRun();
            pendingLength = 0;
          }
        }
      }
    }
    finishRun();
  };

  // Makes a wall along the foot of a step: its floor follows the ground at the foot and its face reaches the ground
  // at the top, both eased along the wall. `extra` is added to the wall as it is (and its maxRise caps the face).
  const addWallAtFoot = extra => pts => {
    const floorHeights = [];
    const faceHeights = [];
    for (const point of pts) {
      const [fx, fz] = downhillAt(point[0], point[1]);
      const floorY = heightAt(point[0] + fx * FOOT_PROBE, point[1] + fz * FOOT_PROBE);
      const topY = heightAt(point[0] - fx * FOOT_PROBE, point[1] - fz * FOOT_PROBE);
      floorHeights.push(floorY);
      faceHeights.push(clamp(topY - floorY + 2, MIN_WALL_HEIGHT, extra.maxRise || 1e9));
    }
    // ease both along the wall: three passes of a 1-2-1 average
    for (const values of [floorHeights, faceHeights])
      for (let pass = 0; pass < 3; pass++) {
        const old = values.slice();
        for (let k = 0; k < values.length; k++)
          values[k] = (old[Math.max(0, k - 1)] + 2 * old[k] + old[Math.min(values.length - 1, k + 1)]) / 4;
      }
    feats.walls.push({
      pts,
      ys: floorHeights,
      hs: faceHeights,
      bench: floorHeights.reduce((a, b) => a + b, 0) / floorHeights.length,
      rise: Math.max(...faceHeights) - 2,
      ...extra,
    });
  };

  // ---- the three kinds of wall

  // Terraces: a wall along the riser above each bench.
  const addTerraceWalls = () => {
    const lowestStep = Math.ceil((WATER + 2) / p.tier);
    const highestStep = Math.floor(Math.max(...H) / p.tier);
    for (let step = lowestStep; step <= highestStep; step++) {
      const bench = step * p.tier;
      const rise = Math.min(p.tier, TERRACE_MAX_RISE);
      // the ground in front is the bench below, near enough level, and the ground behind is up on the next bench
      const onBench = (x, z) => {
        const [fx, fz] = downhillAt(x, z);
        for (const d of [5, 9, 13, 17]) {
          const h = heightAt(x + fx * d, z + fz * d);
          if (h < bench - 4 || (d >= 9 && h > bench + 4)) return false;
        }
        return (
          heightAt(x - fx * 6, z - fz * 6) > bench + rise * 0.45 &&
          heightAt(x - fx * 12, z - fz * 12) > bench + rise - 4
        );
      };
      // ...or, where a hill's lowest step rises straight from open ground, a real step over whatever lies at its foot
      const atFootOfStep = isFootOfStep(rise);
      const addWall = pts => {
        // on a bench all the way: a level floor at the bench. Otherwise the floor follows the ground at the foot
        const pointsOnBench = pts.filter(point => onBench(point[0], point[1])).length;
        if (pointsOnBench >= pts.length * TERRACE_BENCH_SHARE)
          feats.walls.push({ pts, ys: pts.map(() => bench), hs: pts.map(() => rise + 3), bench, rise });
        else addWallAtFoot({ maxRise: rise + 5 })(pts);
      };
      // the wall follows the middle of the rise: never a wrinkle on a bench
      const middleOfRise = bench + (1 - TERRACE_RISER / 2) * p.tier;
      for (const line of contourLines(terraceBase, middleOfRise, n, xs))
        traceWalls(line, terraceWallAllowed, (x, z) => onBench(x, z) || atFootOfStep(x, z), addWall);
    }
  };

  // Mesas: a wall along the foot of each tableland and of its upper tier, its floor following the ground at the foot.
  const addMesaWalls = () => {
    for (const mesa of feats.mesas)
      for (const [faceLevel, tierRise] of [
        [MESA_LOWER_FACE, mesa.h],
        [MESA_UPPER_FACE, mesa.h2],
      ]) {
        // the mesa's field on the grid, left NaN away from the mesa so no contour is drawn there
        const mesaField = new Float32Array(N).fill(NaN);
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            if (hypot(xs[j] - mesa.x, xs[i] - mesa.z) < mesa.r * MESA_FIELD_REACH)
              mesaField[i * n + j] = mesa.v(xs[j], xs[i]);
        for (const line of contourLines(mesaField, faceLevel, n, xs))
          traceWalls(line, mesaWallAllowed, isFootOfStep(tierRise), addWallAtFoot({ mesa: true }));
      }
  };

  // The canyon: a cliff along each rim, at the middle of the canyon's main wall. Its floor is the ledge under the
  // wall, well above the river, and it is levelled only a short way out, so the inner gorge and the channel stay
  // as cut. Where a side valley has worn the wall down, the cliff stops and the valley is a way in.
  const addCanyonWalls = () => {
    if (!gorgeOn || !(p.gorgeD > 0)) return;
    const rimHeight = (p.gorgeD / 100) * CANYON_WALL_HEIGHT;
    for (const line of contourLines(canyonWarp, CANYON_WALL_AT, n, xs))
      traceWalls(
        line,
        canyonWallAllowed,
        isFootOfStep(CANYON_MIN_STEP),
        addWallAtFoot({ canyon: true, floorReach: CANYON_FLOOR_REACH, maxRise: rimHeight + 4 }),
      );
  };

  // ---- levelling

  // The ground in front of a wall is made the floor itself: level at the floor's height under the whole floor and its
  // margin, then easing back into the land over 20 m. The cliff row then cuts into ground already at its level, so it
  // leaves no step, slot or lip on the low side. Also records the wall's length on it.
  const levelGroundInFront = wall => {
    const pts = wall.pts;
    const lengthBefore = []; // the length of the wall before each of its segments
    let totalLength = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      lengthBefore.push(totalLength);
      totalLength += hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    }
    wall.len = totalLength;

    // only the grid cells in a box round the wall
    const minX = Math.min(...pts.map(point => point[0])) - LEVEL_BOX_MARGIN;
    const maxX = Math.max(...pts.map(point => point[0])) + LEVEL_BOX_MARGIN;
    const minZ = Math.min(...pts.map(point => point[1])) - LEVEL_BOX_MARGIN;
    const maxZ = Math.max(...pts.map(point => point[1])) + LEVEL_BOX_MARGIN;
    const firstRow = Math.max(0, Math.floor(minZ / STEP));
    const lastRow = Math.min(n - 1, Math.ceil(maxZ / STEP));
    const firstColumn = Math.max(0, Math.floor(minX / STEP));
    const lastColumn = Math.min(n - 1, Math.ceil(maxX / STEP));
    // level this far in front of the wall, then ease out
    const [levelReach, easeReach] = wall.floorReach || DEFAULT_FLOOR_REACH;

    for (let i = firstRow; i <= lastRow; i++)
      for (let j = firstColumn; j <= lastColumn; j++) {
        const x = xs[j];
        const z = xs[i];
        const cell = i * n + j;
        const nearest = nearestOnWall(wall, lengthBefore, x, z);
        // + in front of the wall (the low side), - into the hill
        const inFront = nearest.side > 0 ? nearest.dist : -nearest.dist;
        // never over water
        const isWater =
          corridor[cell] ||
          pondLevel[cell] > -1e8 ||
          inSwamp(x, z, 6) ||
          feats.springPonds.some(spring => hypot(x - spring.x, z - spring.z) < spring.r * SPRING_POND_CLEARANCE);
        if (isWater) continue;
        if (inFront < -LEVEL_BEHIND || inFront > levelReach + easeReach) continue;

        // how strongly this cell is pulled to the floor: full under the floor, fading out in front of it, and
        // fading towards and past the wall's two ends
        const distToNearerEnd = Math.min(nearest.along, totalLength - nearest.along);
        const endFade =
          sstep(1 - nearest.pastEnd / LEVEL_END_EASE) * sstep(distToNearerEnd / LEVEL_END_RAMP + LEVEL_END_START);
        const frontFade = inFront <= levelReach ? 1 : 1 - sstep((inFront - levelReach) / easeReach);
        const weight = frontFade * endFade;
        if (weight > 0) {
          const levelled = lerp(H[cell], nearest.floorY, weight);
          // near a river it may fill, never lower a bank
          H[cell] = riverDist[cell] < riverWidth + RIVER_BANK_REACH ? Math.max(H[cell], levelled) : levelled;
        }
      }
  };

  // ---- the stage

  // 1. Find the walls of the land itself, when the site has terraces with walls.
  if (p.terraceWalls !== false && p.tier >= 4) {
    addTerraceWalls();
    addMesaWalls();
    addCanyonWalls();
  }
  // 2. Add the iron faces from the resourceSites stage: levelled and written like every wall, whether or not
  // terraces get walls.
  for (const oreWall of feats.oreWalls || []) feats.walls.push(oreWall);
  // 3. Level the ground in front of every wall, in order: a later wall levels ground an earlier one already changed.
  for (const wall of feats.walls) levelGroundInFront(wall);
}
