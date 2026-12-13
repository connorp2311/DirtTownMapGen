// Rows for the cliff walls the cliffWalls stage traced: one cliff profile per wall, along the terrace steps, the mesa
// edges, the canyon rims and the iron faces. Then the bare rock on steep ground that no wall covers.
import { hypot } from "../dmath.js";
import { sstep, f1, f2 } from "../util.js";

// The width of every wall's cliff profile, metres
const FACE_WIDTH = 10;
// A wall's face eases down to nothing over this many metres at each end; an ore face does it in a shorter run
const END_EASE_LENGTH = 25;
const ORE_END_EASE_LENGTH = 12;
// The face is never written lower than this, metres
const MIN_FACE_HEIGHT = 1;

// The rock body behind every wall's face, as the iron faces have it (tuned in game, 2026-12-11). An ore wall's body is
// its ore; every other wall's is plain rock, so its face shows stone instead of dirt.
const rockBodyKeys = material =>
  `rock_back_deg = 45, rock_cover = 0, rock_material = "${material}", rock_shelf = 6.8, rock_depth = 11.7`;

// Bare rock on steep ground without a wall: painted in strokes on a grid of cells this wide, metres
const STEEP_ROCK_CELL = 8;
const STEEP_ROCK_POINT_SPACING = 6;
const STEEP_ROCK_BRUSH_RADIUS = 6; // overlaps the next line of strokes, so the rock has no gaps
const STEEP_ROCK_THICKNESS = 0.3; // m: a thin skin of rock over the dirt
// No rock is painted this close to a river, pond or spring, to a resource site or to the sell point
const STEEP_ROCK_RIVER_CLEARANCE = 10; // m
const STEEP_ROCK_DEPOSIT_MARGIN = 15; // m past a deposit's radius
const STEEP_ROCK_LOADOUT_MARGIN = 20; // m

// The group a wall's row is filed under, by the kind of wall
function wallGroup(wall) {
  if (wall.ore) return "ore/" + wall.name;
  if (wall.canyon) return "canyon/rim";
  if (wall.mesa) return "terraces/mesa edge";
  return "terraces/step " + Math.round(wall.bench) + " m";
}

// The face height to write at each point of the wall. The face eases down to nothing towards each end, so the wall
// dies into the slope and never stops dead.
function faceHeights(wall) {
  const easeLength = wall.ore ? ORE_END_EASE_LENGTH : END_EASE_LENGTH;
  let lengthSoFar = 0;
  return wall.pts.map((point, k) => {
    if (k) lengthSoFar += hypot(point[0] - wall.pts[k - 1][0], point[1] - wall.pts[k - 1][1]);
    const distanceToNearerEnd = Math.min(lengthSoFar, wall.len - lengthSoFar);
    return f2(Math.max(MIN_FACE_HEIGHT, wall.hs[k] * sstep(distanceToNearerEnd / easeLength)));
  });
}

export function cliffWallRows(ctx) {
  const { addRow, BASE, cellIndex, feats, isRock, maskStrokes, nearLoadout, p, pathPoints, riverDist } = ctx;

  feats.walls.forEach((wall, wallIndex) => {
    const heights = faceHeights(wall);

    // one profile point per wall point: [x, z, floor height, face width, face height, 0, 0, 0]
    const points = wall.pts
      .map(
        (point, k) =>
          `[${f2(point[0])}, ${f2(point[1])}, ${f2(BASE + wall.ys[k])}, ${FACE_WIDTH}, ${heights[k]}, 0, 0, 0]`,
      )
      .join(", ");

    // An ore face: the wall is a body of the ore, as Valley's iron cliffs are (face 70, shelf 6.8 m, 11.7 m deep).
    // Any other wall gets a steeper face, set 5 m back, with a body of plain rock (unless the setting is off).
    const faceDegrees = wall.ore ? 70 : 78;
    const offset = wall.ore ? 0 : -5;
    const rockMaterial = wall.ore || (p.rockCliffs ? "rock" : null);
    const rockKeys = rockMaterial ? `, ${rockBodyKeys(rockMaterial)}` : "";

    // The relief, round and floor settings were tuned in game (2026-12-11). round lays the floor's edge over the
    // runout the editor's "compute cliffs" stores, so the site needs one compute after install.
    addRow(
      `{ tool = "profile", kind = "cliff", width = ${FACE_WIDTH}, height = ${wall.rise + 3}, margin = 4, side = "right", face_deg = ${faceDegrees}, offset = ${offset}, floor_relief = 3, floor_scale = 25, round = 10${rockKeys}, keep_vegetation = true, relief = 4, relief_scale = 6, seed = ${wallIndex + 1}, points = [${points}] }`,
      wallGroup(wall),
    );
  });

  // Steep ground that no wall covers is dirt in game unless the recipe paints it. Paint a thin skin of rock wherever
  // the slope passes the "Rock on slopes" setting (isRock), clear of water, resources and the sell point.
  if (p.rockCliffs) {
    const nearDeposit = (x, z) =>
      feats.deposits.some(d => hypot(x - d.x, z - d.z) < (d.r || 0) + STEEP_ROCK_DEPOSIT_MARGIN);
    const steepRock = (x, z) =>
      isRock(x, z) &&
      riverDist[cellIndex(x, z)] > STEEP_ROCK_RIVER_CLEARANCE &&
      !nearDeposit(x, z) &&
      !nearLoadout(x, z, STEEP_ROCK_LOADOUT_MARGIN);
    for (const stroke of maskStrokes(steepRock, STEEP_ROCK_CELL, STEEP_ROCK_POINT_SPACING)) {
      addRow(
        `{ tool = "paint", material = "rock", x = ${f1(stroke[0][0])}, z = ${f1(stroke[0][1])}, radius = ${STEEP_ROCK_BRUSH_RADIUS}, thickness = ${STEEP_ROCK_THICKNESS}, hardness = 0.6, taper = true, points = ${pathPoints(stroke)} }`,
        "bare rock/steep slopes",
      );
    }
  }
}
