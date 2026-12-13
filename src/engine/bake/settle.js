// The game's own settled water. A site with a `settle` row runs its ground and water while it loads for play, and the
// game keeps the result in its settle/ folder (<hash>.v19.60.settle, magic DIGOVRLY). That file holds, for every 8 m
// block the settling touched, each cell's column of ground and, on wet blocks, the depth of water standing on it:
// the same water a bake holds, streams included, worked out by the game on its real ground.
//
// Layout (docs/water-bake-format.md): after a header and the material names come the blocks. Each has
//   i32 x, i32 z (block coordinates from the site's corner), u8 dry, 2 bytes, u32 compressed size, u32 raw size,
//   a zlib stream, then the block's trees and rocks (not read here).
// The stream is 1024 cells of 32 bytes: f32 base, 12 bytes of packing and materials, four f32 layer thicknesses; a
// wet block has 1024 f32 water depths after them. A cell's ground is its base plus its thicknesses.
import { BLOCK_CELLS } from "./format.js";

const MAGIC = "DIGOVRLY";
const CELLS = BLOCK_CELLS * BLOCK_CELLS;
const COLUMN_BYTES = 32;
const DRY_SIZE = CELLS * COLUMN_BYTES; // 32768
const WET_SIZE = DRY_SIZE + CELLS * 4; // 36864
const BLOCK_HEAD = 19; // bytes from a block's x to its zlib stream

// Finds the blocks: { cells, cellSize, touched, wet: [{ x, z, start, packed }] }. `wet` lists the blocks that hold
// water, each with where its zlib stream lies in the file; the dry ones are only counted.
export function findSettleBlocks(file) {
  if (String.fromCharCode(...file.subarray(0, 8)) !== MAGIC) throw new Error("not a settle file (no DIGOVRLY header)");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const cells = view.getUint32(12, true),
    cellSize = view.getFloat32(16, true),
    side = cells / BLOCK_CELLS;
  const wet = [];
  let touched = 0;
  // the blocks' trees and rocks vary in length, so each block is found by its zlib stream and the header before it
  for (let s = BLOCK_HEAD + 8; s + 2 < file.length; s++) {
    if (file[s] !== 0x78) continue;
    const second = file[s + 1];
    if (second !== 0x01 && second !== 0x5e && second !== 0x9c && second !== 0xda) continue;
    const packed = view.getUint32(s - 8, true),
      size = view.getUint32(s - 4, true);
    if ((size !== DRY_SIZE && size !== WET_SIZE) || packed < 8 || s + packed > file.length) continue;
    const x = view.getInt32(s - BLOCK_HEAD, true),
      z = view.getInt32(s - BLOCK_HEAD + 4, true);
    if (x < 0 || z < 0 || x >= side || z >= side) continue;
    touched++;
    if (size === WET_SIZE) wet.push({ x, z, start: s, packed });
    s += packed - 1;
  }
  return { cells, cellSize, touched, wet };
}

// One wet block's cells from its unpacked stream: { x, z, ground, depth }, or null if it holds no water after all.
export function settleBlock({ x, z }, raw) {
  if (raw.length !== WET_SIZE) return null;
  const rv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
    ground = new Float32Array(CELLS),
    depth = new Float32Array(CELLS);
  let wet = 0;
  for (let c = 0; c < CELLS; c++) {
    const o = c * COLUMN_BYTES;
    ground[c] =
      rv.getFloat32(o, true) +
      rv.getFloat32(o + 16, true) +
      rv.getFloat32(o + 20, true) +
      rv.getFloat32(o + 24, true) +
      rv.getFloat32(o + 28, true);
    depth[c] = rv.getFloat32(DRY_SIZE + c * 4, true);
    if (depth[c] > 0) wet++;
  }
  return wet ? { x, z, ground, depth } : null;
}

// Reads the wet blocks: { cells, cellSize, touched, blocks: [{ x, z, ground, depth }] }, ground and depth per cell,
// row by row. inflate(bytes) must return the zlib stream's content as a Uint8Array; it may return a promise (a
// browser's DecompressionStream), and then so does this.
export function readSettle(file, inflate) {
  const found = findSettleBlocks(file);
  const raws = found.wet.map(w => inflate(file.subarray(w.start, w.start + w.packed)));
  const finish = list => ({
    cells: found.cells,
    cellSize: found.cellSize,
    touched: found.touched,
    blocks: list.map((raw, q) => settleBlock(found.wet[q], raw)).filter(Boolean),
  });
  return raws.some(r => r && typeof r.then === "function") ? Promise.all(raws).then(finish) : finish(raws);
}

// The settled water as a bake's blocks (see format.js): { raw, blocks, wetCells }.
// origin: the site's corner in metres [x, z]; the settle file counts its blocks from there.
export function settleToBlocks(settle, { origin = [0, 0], minDepth = 0.005 } = {}) {
  const B = BLOCK_CELLS,
    side = B * settle.cellSize,
    blockBytes = 9 + 2 * CELLS * 4,
    out = [];
  const ox = Math.round(origin[0] / side),
    oz = Math.round(origin[1] / side);
  let wetCells = 0;
  for (const b of settle.blocks) {
    const bytes = new Uint8Array(blockBytes),
      view = new DataView(bytes.buffer);
    view.setInt32(0, b.x + ox, true);
    view.setInt32(4, b.z + oz, true);
    bytes[8] = 0; // awake: the game keeps running the water from where the settle left it
    let wetHere = 0;
    for (let c = 0; c < CELLS; c++) {
      const isWet = b.depth[c] >= minDepth && Number.isFinite(b.ground[c]);
      view.setFloat32(9 + c * 4, isWet ? b.ground[c] + b.depth[c] : -1e30, true);
      view.setFloat32(9 + CELLS * 4 + c * 4, isWet ? b.depth[c] : 0, true);
      if (isWet) wetHere++;
    }
    if (!wetHere) continue;
    wetCells += wetHere;
    out.push(bytes);
  }
  const raw = new Uint8Array(out.length * blockBytes);
  out.forEach((b, q) => raw.set(b, q * blockBytes));
  return { raw, blocks: out.length, wetCells };
}

// The settled water on a ground grid (buildGround's), for drawing: surface height per cell, -Infinity where dry.
export function settleOnGround(settle, ground) {
  const { hg, nx, nz, st, x0, z0 } = ground,
    surf = new Float32Array(nx * nz).fill(-Infinity),
    B = BLOCK_CELLS,
    byKey = new Map(settle.blocks.map(b => [b.z * 4096 + b.x, b]));
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const cx = Math.floor((i * st) / settle.cellSize),
        cz = Math.floor((k * st) / settle.cellSize),
        b = byKey.get(Math.floor(cz / B) * 4096 + Math.floor(cx / B));
      if (!b) continue;
      const depth = b.depth[(cz % B) * B + (cx % B)];
      if (depth > 0) surf[k * nx + i] = hg[k * nx + i] + depth;
    }
  return surf;
}
