// The row list and the helpers every later stage writes rows with, then the first rows: the site settings, the height
// field and the spawn yard. Also the test for bare rock that later stages use.
import { hypot } from "../dmath.js";
import { f1, f2, fbm } from "../util.js";
import { STEP } from "../constants.js";

// A ragged blob's edge wanders in and out by this share of its radius...
const BLOB_EDGE_WANDER = 0.4;
// ...so the fill scans a square reaching this many radii from the centre, enough to hold the widest edge
const BLOB_SCAN_REACH = 1.4;

// Cells of the height field closer to the base height than this (metres) are left out of the field row
const FLAT_CELL_TOLERANCE = 0.01;

// The spawn yard: a levelled gravel pad around the start point
const YARD_DEPTH_SHARE = 0.7; // the yard is this much as deep (along z) as it is wide (along x)
const YARD_POINT_SPACING = 8; // metres between the points the yard's brushes stamp
const YARD_FLATTEN_RADIUS = 12;
const YARD_GRAVEL_RADIUS = 10;

// Bare rock on high ground: only above this height (metres, for a site of ordinary relief)
const HIGH_ROCK_HEIGHT = 140;

export function groundRows(ctx) {
  const {
    p,
    heightAt,
    BASE,
    cellIndex,
    feats,
    worldHeightAt,
    H,
    heightScale,
    insideMap,
    jagMask,
    mapScale,
    n,
    rangeMask,
    rnd,
    S,
    slopeAt,
    START,
    terraceMask,
    xs,
  } = ctx;

  // ---- The row list and the helpers the row-writing stages share ----

  // Every row of the site is one line of TOML text, kept in order in this list.
  const rows = [];

  // Adds a row. With a group name, the row is tagged with it: the name goes in just before the row's closing " }".
  const addRow = (rowText, group) => {
    if (group) rows.push(rowText.slice(0, -2) + `, group = "${group}" }`);
    else rows.push(rowText);
  };

  // A path written as a row's point list: [[x, z, weight], ...]
  const pathPoints = (path, weight = 0) => {
    const pointTexts = path.map(point => `[${f1(point[0])}, ${f1(point[1])}, ${weight}]`);
    return "[" + pointTexts.join(", ") + "]";
  };

  // A random whole number for a row's own seed, from 1 to 2147483646
  const seedInt = () => 1 + Math.floor(rnd() * 2147483646);

  // The path's corners plus points between them, so that no two points are more than `spacing` metres apart
  const pointsAlong = (path, spacing) => {
    const points = [path[0]];
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1];
      const [bx, bz] = path[i];
      const pieces = Math.max(1, Math.ceil(hypot(bx - ax, bz - az) / spacing));
      for (let t = 1; t <= pieces; t++) {
        points.push([ax + ((bx - ax) * t) / pieces, az + ((bz - az) * t) / pieces]);
      }
    }
    return points;
  };

  // Points filling a blob with a ragged edge, in one serpentine path: line by line, every second line reversed, so
  // a brush that follows the points never jumps across the blob
  const blobFill = (centreX, centreZ, radius, spacing, noiseSeed) => {
    const points = [];
    const reach = radius * BLOB_SCAN_REACH;
    let lineNumber = 0;
    for (let dz = -reach; dz <= reach; dz += spacing, lineNumber++) {
      const line = [];
      for (let dx = -reach; dx <= reach; dx += spacing) {
        const x = centreX + dx;
        const z = centreZ + dz;
        const edgeRadius = radius * (1 + BLOB_EDGE_WANDER * fbm(x, z, radius * 0.9, 3, noiseSeed));
        if (hypot(dx, dz) < edgeRadius && insideMap(x, z, 1)) line.push([x, z]);
      }
      points.push(...(lineNumber % 2 ? line.reverse() : line));
    }
    return points;
  };

  // Strokes that follow the contour across a face, one stroke per offset. The face is centred on (centreX, centreZ);
  // (acrossX, acrossZ) points along the contour and (uphillX, uphillZ) uphill. Each stroke runs from -halfWidth to
  // +halfWidth across the face, at its offset up or down the slope. No stage uses this at present.
  const bandStrokes = (centreX, centreZ, acrossX, acrossZ, uphillX, uphillZ, halfWidth, offsets, noiseSeed) =>
    offsets
      .map((offset, strokeIndex) => {
        const stroke = [];
        for (let across = -halfWidth; across <= halfWidth; across += 1.5) {
          // the strokes draw together towards the ends of the face, and each one wobbles a little
          const taper = 1 - (Math.abs(across) / halfWidth) ** 3;
          const wobble = 1.6 * fbm(centreX + across, centreZ + offset, 18, 2, noiseSeed + strokeIndex);
          const uphill = offset * taper + wobble;
          // strokes away from the middle line stop short of the ends, at a ragged distance
          const raggedEnd = halfWidth * (0.6 + 0.3 * fbm(across, offset, 20, 1, noiseSeed));
          if (Math.abs(offset) > 2 && Math.abs(across) > raggedEnd) continue;
          stroke.push([centreX + acrossX * across + uphillX * uphill, centreZ + acrossZ * across + uphillZ * uphill]);
        }
        return stroke.filter(point => insideMap(point[0], point[1], 1));
      })
      .filter(stroke => stroke.length > 2);

  // Brush strokes covering the area where mask(x, z) is true. The map is cut into square cells `cellSize` metres
  // wide; along each line of cells, every unbroken run of masked cells at least `minCells` long becomes one
  // west-east stroke with a point about every `pointSpacing` metres, each nudged a little north or south. Strokes on
  // every second line run the other way.
  const maskStrokes = (mask, cellSize, pointSpacing = 6, minCells = 1) => {
    const strokes = [];
    const cellCentres = [];
    for (let v = cellSize / 2; v < S; v += cellSize) cellCentres.push(v);

    cellCentres.forEach((z, lineIndex) => {
      let runStart = null; // x where the current run of masked cells began, or null between runs
      // one step past the last cell, so a run that reaches the map edge is closed too
      for (let ix = 0; ix <= cellCentres.length; ix++) {
        const masked = ix < cellCentres.length && mask(cellCentres[ix], z);
        if (masked && runStart === null) runStart = cellCentres[ix];
        if (!masked && runStart !== null) {
          const runEnd = cellCentres[ix - 1];
          const cellsInRun = (runEnd - runStart) / cellSize + 1;
          if (cellsInRun >= minCells) {
            const pieces = Math.max(1, Math.floor((runEnd - runStart) / pointSpacing));
            const stroke = [];
            for (let t = 0; t <= pieces; t++) {
              stroke.push([runStart + ((runEnd - runStart) * t) / pieces, z + (rnd() - 0.5) * cellSize * 0.6]);
            }
            strokes.push(lineIndex % 2 ? stroke.reverse() : stroke);
          }
          runStart = null;
        }
      }
    });
    return strokes;
  };

  // ---- The first rows ----

  // The site's extent and its global settings.
  const writeSiteSettings = () => {
    addRow(`{ tool = "site_rect", rect = [0, 0, ${S}, ${S}] }`);
    addRow(`{ tool = "site_set", kind = "weather", season = "${p.season}", wetness = 0 }`);
    // as Valley: all dirt; rock only where a cliff row asks for it
    addRow(
      `{ tool = "site_set", kind = "layers", materials = ["dirt"], thicknesses = [80], densities = [0.6], moistures = [0] }`,
    );
    addRow(`{ tool = "site_set", kind = "field", spacing = ${STEP}, height = ${BASE} }`);
    addRow(`{ tool = "site_set", kind = "open_edge", text = "on" }`);
    // settling lets the springs fill the rivers to the edge before play
    addRow(`{ tool = "site_set", kind = "settle", text = "on", minutes = 20 }`);
  };

  // The whole landform as one row: every grid point that is not at the base height, and how far to lift or lower it.
  const fieldRow = () => {
    const positions = [];
    const moves = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const height = H[i * n + j];
        if (Math.abs(height) > FLAT_CELL_TOLERANCE) {
          positions.push(`[${xs[j]}, ${xs[i]}]`);
          moves.push(`[0, ${f2(height)}, 0]`);
        }
      }
    return `{ tool = "field_move", at = [${positions.join(", ")}], by = [${moves.join(", ")}], group = "landform" }`;
  };

  // An erosion pass over the whole map, written switched off, for the owner to turn on in the editor.
  // There are no noise rows: the game laid them over the field blind, damming channels and lifting water out of its
  // basins.
  const writeErosionRow = () => {
    const radius = Math.ceil(S * 0.72); // from the map's centre, a little past its corners
    const dropCount = Math.round(150000 * mapScale * mapScale);
    addRow(
      `{ tool = "erode", x = ${S / 2}, z = ${S / 2}, radius = ${radius}, hardness = 0.5, count = ${dropCount}, seed = 17, disabled = true }`,
      "landform/erosion",
    );
  };

  // The spawn yard: a grid of points around the start, levelled to the ground height at the start and then gravelled.
  const [yardX, yardZ] = START;
  const yardWidth = p.yard;
  const yardDepth = Math.round(p.yard * YARD_DEPTH_SHARE);
  const writeSpawnYard = () => {
    const yardPoints = [];
    // the points stop short of the yard's edges, so the brushes do not reach far past them
    for (let dz = -yardDepth / 2 + 8; dz <= yardDepth / 2 - 7; dz += YARD_POINT_SPACING)
      for (let dx = -yardWidth / 2 + 8; dx <= yardWidth / 2 - 7; dx += YARD_POINT_SPACING)
        yardPoints.push([yardX + dx, yardZ + dz]);
    const yardHeight = f2(worldHeightAt(yardX, yardZ));
    addRow(
      `{ tool = "flatten", x = ${f1(yardX)}, z = ${f1(yardZ)}, radius = ${YARD_FLATTEN_RADIUS}, hardness = 0.45, height = ${yardHeight}, weight = 1, points = ${pathPoints(yardPoints, 1)} }`,
      "spawn yard",
    );
    addRow(
      `{ tool = "paint", material = "gravel", x = ${f1(yardX)}, z = ${f1(yardZ)}, radius = ${YARD_GRAVEL_RADIUS}, thickness = 0.4, hardness = 0.6, taper = true, points = ${pathPoints(yardPoints)} }`,
      "spawn yard",
    );
    feats.gravel.push({ pts: yardPoints, r: YARD_GRAVEL_RADIUS });
  };

  writeSiteSettings();
  addRow(fieldRow());
  const fieldRowAt = rows.length - 1; // where the field row sits in the list, for a stage that adds rows right after it
  if (p.erode) writeErosionRow();
  writeSpawnYard();

  // ---- Bare rock ----

  // True where the ground shows bare rock: a steep slope that is not terraced, or the jagged high ground of a
  // mountain range.
  const isRock = (x, z) => {
    const cell = cellIndex(x, z);
    const steepAndNotTerraced = terraceMask[cell] < 0.5 && slopeAt(x, z) > p.rockSlope;
    if (steepAndNotTerraced) return true;
    return heightAt(x, z) > HIGH_ROCK_HEIGHT * heightScale && jagMask[cell] > 0.6 && rangeMask[cell] > 0.5;
  };

  Object.assign(ctx, {
    addRow,
    blobFill,
    pointsAlong,
    fieldRow,
    fieldRowAt,
    isRock,
    pathPoints,
    rows,
    maskStrokes,
    seedInt,
    yardDepth,
    yardWidth,
    yardX,
    yardZ,
  });
}
