// The preview's labels for the big landforms, and the site's stats (ground heights, water, forest, tree counts).
import { STEP } from "../constants.js";

const CANYON_LABEL_AT = 0.3; // how far along the canyon's path its label sits
const M2_PER_HECTARE = 10000;

export function statsAndLabels(ctx) {
  const {
    p,
    birchCells,
    birchStrength,
    feats,
    forestKind,
    gorgeOn,
    H,
    n,
    N,
    oakCount,
    pineCells,
    pineStrength,
    canyonPath,
    sceneryTrees,
    WATER,
    xs,
  } = ctx;

  // Label the landforms on the preview. Mesa and crater labels sit near the feature's lower rim, not on its middle.
  function addLandformLabels() {
    if (gorgeOn) {
      const labelPoint = canyonPath[Math.floor(canyonPath.length * CANYON_LABEL_AT)];
      feats.labels.push({ text: "Canyon", x: labelPoint[0], z: labelPoint[1] });
    }
    feats.mesas.forEach(mesa => feats.labels.push({ text: "Mesas", x: mesa.x, z: mesa.z + mesa.r * 0.95 }));
    feats.tiers.forEach(peak => feats.labels.push({ text: "Stepped peak", x: peak.x, z: peak.z }));
    feats.craters.forEach(crater => feats.labels.push({ text: "Crater", x: crater.x, z: crater.z + crater.r * 1.25 }));
  }

  addLandformLabels();

  // The lowest and highest ground, and how many cells lie under the water level.
  let lowestGround = 1e9;
  let highestGround = -1e9;
  let waterCells = 0;
  for (let i = 0; i < N; i++) {
    lowestGround = Math.min(lowestGround, H[i]);
    highestGround = Math.max(highestGround, H[i]);
    if (H[i] < WATER) waterCells++;
  }

  // Which kind of forest, if any, stands on each cell, and how many cells have forest.
  let forestCells = 0;
  const forestMask = new Uint8Array(N);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const kind = forestKind(xs[j], xs[i]);
      forestMask[i * n + j] = kind;
      if (kind) forestCells++;
    }

  // How many trees and rocks the game will have to hold. The tree count comes from the forest strokes the
  // vegetationRows stage laid. Calibrated in-game: about 0.049 trees per m2 of forest for each 1.0 of brush strength.
  // Each stroke point stands for a 24 m x 6 m slice of its row (rows 24 m apart, points 6 m apart).
  const strokeStrength = pineCells * pineStrength + birchCells * birchStrength; // stroke points, weighted by strength
  const treeCount = Math.round(0.049 * 80 * 1.4 * strokeStrength) + sceneryTrees;
  const forestHa = (forestCells * STEP * STEP) / M2_PER_HECTARE;
  const floorRocks = Math.round(forestHa * p.floorRocks);
  const bodyCount = treeCount + floorRocks + oakCount; // the rocks are the game's own, laid by forest_floor

  Object.assign(ctx, {
    bodyCount,
    floorRocks,
    forestMask,
    forestCells,
    highestGround,
    lowestGround,
    treeCount,
    waterCells,
  });
}
