// Forests, swamp trees and open-ground scenery.
import { cos, hypot, sin } from "../dmath.js";
import { f1, f2, fbm } from "../util.js";

// what forestKind(x, z) answers: 0 is open ground
const PINE_FOREST = 1;
const BIRCH_FOREST = 2;
const BIRCH_STRENGTH_FRACTION = 0.64; // birch woods are brushed thinner than pine woods

const FLOWER_RING_POINTS = 60; // points in the loose flower spiral round the yard and each crater
const FLOWER_RING_TURNS = 3;

const MAX_LONE_OAKS = 14;
const LONE_OAK_TRIES = 40;
const YARD_TREE_MARGIN = 10; // m: no oak stands this close to the yard's edges

const MIN_SWAMP_DISC = 4; // m: a swamp whose disc of level water is smaller than this is not laid
const SWAMP_HEATH_REACH = 14; // m from the water: how far the heath fringe goes
const SWAMP_TREE_REACH = 10; // m from the water: how far out the swamp's trees stand
const SWAMP_TREE_DRY_FOOT = 0.05; // m above the swamp's water: a tree needs ground at least this high
const SWAMP_TREE_TRIES = 200;

const FOREST_EDGE_REACH = 11; // m: open ground with forest this close, on any of four sides, is forest edge
const MAX_LONE_TREES = 70;
const LONE_TREE_TRIES = 4000;
const LONE_TREE_SPACING = 30; // m, at least, between two lone trees
const MAX_FLOWER_PATCHES = 6;
const FLOWER_PATCH_TRIES = 600;
const MIN_FLOWER_PATCH_POINTS = 6; // a patch with fewer points left on open ground is not laid

// Lays the plant rows in the order the game should apply them: alpine heath and flower rings, the forests and their
// floor, the swamps, the scenery of the open ground, and last the rows that keep the gravel bare. It also counts the
// forest strokes and trees for the stats.
export function vegetationRows(ctx) {
  const {
    p,
    addRow,
    heightAt,
    BASE,
    blobFill,
    cellIndex,
    feats,
    forestKind,
    H,
    hollowAt,
    insideMap,
    inSwamp,
    n,
    N,
    nearLoadout,
    noiseSeed,
    pathPoints,
    rand,
    riverDist,
    riverWidth,
    rnd,
    maskStrokes,
    S,
    seedInt,
    slopeAt,
    spawnClearRadius,
    sunnyAt,
    treeline,
    WATER,
    xs,
    yardDepth,
    yardWidth,
    yardX,
    yardZ,
  } = ctx;

  // forests
  const pineStrength = p.density / 100;
  const birchStrength = pineStrength * BIRCH_STRENGTH_FRACTION;
  // counted as the rows are written
  let pineCells = 0;
  let birchCells = 0;
  let oakCount = 0;
  let sceneryTrees = 0;

  alpineHeathRows();
  flowerRingRows();

  forestRows("pine", PINE_FOREST, pineStrength);
  forestRows("birch", BIRCH_FOREST, birchStrength);
  loneOakRows();
  clearingRows();
  forestFloorRow();

  feats.swamps.forEach(swampRows);

  forestEdgeScrubRows();
  sunnySlopeHayRows();
  divideHeathRows();
  loneTreeRows();
  flowerPatchRows();

  bareGravelRows();

  // Heath and scrub on the high ground near the treeline, where it is not too steep.
  function alpineHeathRows() {
    const highGround = (x, z) => heightAt(x, z) > treeline * 0.9 && slopeAt(x, z) < 32;
    for (const path of maskStrokes(highGround, 30, 10))
      addRow(
        `{ tool = "vegetation", kinds = ["heath", "scrub"], x = ${f1(path[0][0])}, z = ${f1(path[0][1])}, radius = 18, hardness = 0.5, strength = 0.5, points = ${pathPoints(path)} }`,
        "vegetation/alpine",
      );
  }

  // Flowers in a loose, wobbling spiral round the spawn yard and inside each crater.
  function flowerRingRows() {
    const rings = [[yardX, yardZ, spawnClearRadius]].concat(
      feats.craters.map(crater => [crater.x, crater.z, crater.r * 0.6]),
    );
    for (const [centreX, centreZ, radius] of rings) {
      const points = [];
      for (let i = 0; i < FLOWER_RING_POINTS; i++) {
        const angle = (i / (FLOWER_RING_POINTS - 1)) * (FLOWER_RING_TURNS * 2) * Math.PI;
        const point = [centreX + radius * cos(angle) * rand(0.3, 1), centreZ + radius * sin(angle) * rand(0.3, 1)];
        if (insideMap(...point)) points.push(point);
      }
      if (points.length > 1)
        addRow(
          `{ tool = "vegetation", kinds = ["flowers"], x = ${f1(centreX)}, z = ${f1(centreZ)}, radius = 14, hardness = 0.5, strength = 0.18, points = ${pathPoints(points)} }`,
          "vegetation/meadows",
        );
    }
  }

  // The woods of one kind of tree: a tree brush stroked over every stretch the forest map gives to that kind.
  function forestRows(kind, forestCode, strength) {
    for (const path of maskStrokes((x, z) => forestKind(x, z) === forestCode, 16, 5, 2)) {
      if (kind === "pine") pineCells += path.length;
      else birchCells += path.length;
      addRow(
        `{ tool = "tree_brush", kinds = ["${kind}"], x = ${f1(path[0][0])}, z = ${f1(path[0][1])}, radius = 11, hardness = 0.25, strength = ${f2(strength)}, seed = ${seedInt()}, points = ${pathPoints(path)} }`,
        "forest/" + kind,
      );
    }
  }

  // A few big oaks in a ring round the spawn clearing, none on the yard itself or just beside it.
  function loneOakRows() {
    for (let i = 0; i < LONE_OAK_TRIES && oakCount < MAX_LONE_OAKS; i++) {
      const angle = rand(0, 2 * Math.PI);
      const dist = rand(spawnClearRadius * 0.55, spawnClearRadius * 1.1);
      const x = yardX + dist * cos(angle);
      const z = yardZ + dist * sin(angle);
      const besideYard =
        Math.abs(x - yardX) < yardWidth / 2 + YARD_TREE_MARGIN &&
        Math.abs(z - yardZ) < yardDepth / 2 + YARD_TREE_MARGIN;
      if (besideYard) continue;
      if (!insideMap(x, z)) continue;
      addRow(
        `{ tool = "tree", x = ${f1(x)}, z = ${f1(z)}, species = "oak", scale = ${f2(rand(1, 1.35))}, seed = ${seedInt()} }`,
        "forest/lone oaks",
      );
      oakCount++;
    }
  }

  // Every tree taken off the yard and off each deposit.
  function clearingRows() {
    const clearings = [[yardX, yardZ, Math.max(yardWidth, yardDepth) * 0.9]].concat(
      feats.deposits.map(deposit => [deposit.x, deposit.z, deposit.r]),
    );
    for (const [x, z, radius] of clearings)
      addRow(
        `{ tool = "tree_thin", kinds = ["pine", "birch", "oak"], x = ${f1(x)}, z = ${f1(z)}, radius = ${f1(radius)}, hardness = 0.5, strength = 1, seed = ${seedInt()}, points = [[${f1(x)}, ${f1(z)}, 0]] }`,
        "forest/clearings",
      );
  }

  // Valley's own forest floor row: topsoil, duff, hummocks, scrub and heath edges, mossy rocks.
  function forestFloorRow() {
    addRow(
      `{ tool = "forest_floor", x = ${S / 2}, z = ${S / 2}, radius = 0, hardness = 0.5, material = "duff", spacing = 7.3, vary = 0.35, scale = 10, octaves = 2, density = 0.6, hummock_radius = 0.6, hummock_height = 0.4, hummock_fraction = 0.03, rise_height = 1.2, rise_edge = 0.2, rise_shore = 4, rise_vary = 0.7, rise_scale = 2, road_fade = 6, topsoil = 0.6, scrub = "scrub", scrub_on = 0.3, scrub_band = 0.5, heath = "heath", floor_on = 0.7, floor_band = 0.3, rocks = ${p.floorRocks}, rock_half_min = 0.3, rock_half_max = 1.2, rock_sink = [0.3, 0.9], rock_moss = [0.2, 0.6], seed = ${seedInt()}, slope_max_deg = 30 }`,
      "forest/floor",
    );
  }

  // One swamp: its water and bed, a heath fringe, a few trees and its label. In a swamp, wetD is each cell's distance
  // from the water in metres (0 in it), wetN the number of wet cells and L the water's level.
  function swampRows(swamp, index) {
    const group = "swamps/swamp " + (index + 1);
    if (!swamp.wetN || swamp.disc <= MIN_SWAMP_DISC) return; // no water held: no swamp
    const cellX = cell => xs[cell % n];
    const cellZ = cell => xs[(cell / n) | 0];

    // the game's own swamp: a soft wet peat bed with tussocks, sedge in the shallows and a scrub rim, filled to the level
    // its basin holds, in a disc that reaches no lower ground outside the basin
    addRow(
      `{ tool = "swamp", x = ${f1(swamp.x)}, z = ${f1(swamp.z)}, radius = ${f1(swamp.disc)}, hardness = 0.6, height = ${f2(BASE + swamp.L)}, material = "duff", basin = 0, shore = 0.3, bed = 0.6, density = 0.4, tussock_radius = 0.6, tussock_height = 0.5, tussock_fraction = 0.14, sedge = "ditch", sedge_depth = 0.01, rim = "scrub", baked = false, reach = 5, min_depth = 0.03, seed = ${seedInt()} }`,
      group,
    );

    // heath on the wet ground at the water's edge, never out in the meadow
    const fringe = [];
    for (let cell = 0; cell < N; cell++) {
      const nearWater = swamp.wetD[cell] > 0 && swamp.wetD[cell] <= SWAMP_HEATH_REACH;
      if (nearWater) fringe.push([cellX(cell) + rand(-3, 3), cellZ(cell) + rand(-3, 3)]);
    }
    if (fringe.length > 1)
      addRow(
        `{ tool = "vegetation", kinds = ["heath"], x = ${f1(fringe[0][0])}, z = ${f1(fringe[0][1])}, radius = 8, hardness = 0.3, strength = 0.35, points = ${pathPoints(fringe)} }`,
        group,
      );

    // a few thin birches and pines on the hummocks and the wet edge: more of them in a bigger swamp
    const treeCells = [];
    for (let cell = 0; cell < N; cell++) {
      const standsDry = H[cell] >= swamp.L + SWAMP_TREE_DRY_FOOT;
      if (swamp.wetD[cell] <= SWAMP_TREE_REACH && standsDry) treeCells.push(cell);
    }
    const wantedTrees = Math.round(Math.sqrt(swamp.wetN) * 1.5);
    let placed = 0;
    for (let t = 0; t < SWAMP_TREE_TRIES && placed < wantedTrees && treeCells.length; t++) {
      const cell = treeCells[Math.floor(rnd() * treeCells.length)];
      const x = cellX(cell) + rand(-4, 4);
      const z = cellZ(cell) + rand(-4, 4);
      const species = rnd() < 0.7 ? "birch" : "pine";
      addRow(
        `{ tool = "tree", x = ${f1(x)}, z = ${f1(z)}, species = "${species}", scale = ${f2(rand(0.6, 0.95))}, seed = ${seedInt()} }`,
        group + "/trees",
      );
      placed++;
      sceneryTrees++;
    }
    feats.labels.push({ text: "Swamp", x: swamp.cx, z: swamp.cz });
  }

  // Open ground the scenery may use: on the map, outside the forests, above the water, not steep, and clear of the
  // swamps, the loadout, the rivers, the spawn clearing and the deposits.
  function openLand(x, z) {
    return (
      insideMap(x, z, 8) &&
      !forestKind(x, z) &&
      heightAt(x, z) > WATER + 2 &&
      slopeAt(x, z) < 22 &&
      !inSwamp(x, z, 8) &&
      !nearLoadout(x, z, 8) &&
      riverDist[cellIndex(x, z)] > riverWidth + 6 &&
      hypot(x - yardX, z - yardZ) > spawnClearRadius * 0.8 &&
      feats.deposits.every(deposit => hypot(x - deposit.x, z - deposit.z) > deposit.r + 10)
    );
  }

  // Scrub and heath along the forest edges.
  function forestEdgeScrubRows() {
    const forestEdge = (x, z) =>
      openLand(x, z) &&
      (forestKind(x + FOREST_EDGE_REACH, z) ||
        forestKind(x - FOREST_EDGE_REACH, z) ||
        forestKind(x, z + FOREST_EDGE_REACH) ||
        forestKind(x, z - FOREST_EDGE_REACH));
    for (const path of maskStrokes(forestEdge, 12, 5, 1))
      addRow(
        `{ tool = "vegetation", kinds = ["scrub", "heath"], x = ${f1(path[0][0])}, z = ${f1(path[0][1])}, radius = 6, hardness = 0.35, strength = 0.55, points = ${pathPoints(path)} }`,
        "vegetation/forest edges",
      );
  }

  // The open ground's cover follows the ground too: tall dry hay on the sunny slopes...
  function sunnySlopeHayRows() {
    const sunnySlope = (x, z) => openLand(x, z) && sunnyAt(x, z) > 0.45 && slopeAt(x, z) > 7;
    for (const path of maskStrokes(sunnySlope, 20, 10, 2))
      addRow(
        `{ tool = "vegetation", kinds = ["hay"], x = ${f1(path[0][0])}, z = ${f1(path[0][1])}, radius = 12, hardness = 0.35, strength = 0.5, points = ${pathPoints(path)} }`,
        "vegetation/sunny slopes",
      );
  }

  // ...and heath along the bare divides: ground standing well above the mean of the ground around it.
  function divideHeathRows() {
    const divide = (x, z) => openLand(x, z) && hollowAt(x, z) < -3.5;
    for (const path of maskStrokes(divide, 20, 10, 2))
      addRow(
        `{ tool = "vegetation", kinds = ["heath"], x = ${f1(path[0][0])}, z = ${f1(path[0][1])}, radius = 12, hardness = 0.35, strength = 0.4, points = ${pathPoints(path)} }`,
        "vegetation/divides",
      );
  }

  // Lone trees in the open meadows, well apart from each other.
  function loneTreeRows() {
    const placed = [];
    for (let t = 0; t < LONE_TREE_TRIES && placed.length < MAX_LONE_TREES; t++) {
      const x = rand(10, S - 10);
      const z = rand(10, S - 10);
      const tooClose = () => placed.some(tree => hypot(x - tree[0], z - tree[1]) < LONE_TREE_SPACING);
      if (!openLand(x, z) || tooClose()) continue;
      if (fbm(x, z, 150, 2, noiseSeed + 700) < -0.05) continue; // they gather in some meadows and leave others bare
      placed.push([x, z]);
      // 45% pine, 35% birch, 20% oak
      const roll = rnd();
      let species;
      if (roll < 0.45) species = "pine";
      else if (roll < 0.8) species = "birch";
      else species = "oak";
      addRow(
        `{ tool = "tree", x = ${f1(x)}, z = ${f1(z)}, species = "${species}", scale = ${f2(rand(0.85, 1.3))}, seed = ${seedInt()} }`,
        "forest/lone trees",
      );
      sceneryTrees++;
    }
  }

  // A few ragged patches of flowers on the gentler open ground.
  function flowerPatchRows() {
    let patches = 0;
    for (let t = 0; t < FLOWER_PATCH_TRIES && patches < MAX_FLOWER_PATCHES; t++) {
      const x = rand(60, S - 60);
      const z = rand(60, S - 60);
      if (!openLand(x, z) || slopeAt(x, z) > 12) continue;
      const patchSeed = noiseSeed + 710 + patches;
      const points = blobFill(x, z, rand(18, 32), 6, patchSeed).filter(point => openLand(point[0], point[1]));
      if (points.length < MIN_FLOWER_PATCH_POINTS) continue;
      addRow(
        `{ tool = "vegetation", kinds = ["flowers"], x = ${f1(x)}, z = ${f1(z)}, radius = 5, hardness = 0.4, strength = 0.35, points = ${pathPoints(points)} }`,
        "vegetation/meadows",
      );
      patches++;
    }
  }

  // Gravel stays bare: nothing grows on the spawn yard, the quarry pad or any other gravel. These rows come after
  // everything this stage lays, the site-wide grass included, and take the plants off each stroke of gravel.
  function bareGravelRows() {
    for (const gravel of feats.gravel)
      addRow(
        `{ tool = "vegetation_thin", kinds = ["grass", "hay", "lawn", "flowers", "heath", "scrub"], x = ${f1(gravel.pts[0][0])}, z = ${f1(gravel.pts[0][1])}, radius = ${f1(gravel.r)}, hardness = 0.9, points = ${pathPoints(gravel.pts)} }`,
        "vegetation/bare gravel",
      );
  }

  Object.assign(ctx, {
    birchCells,
    birchStrength,
    oakCount,
    pineCells,
    pineStrength,
    sceneryTrees,
  });
}
