// The game's .water bake (docs/water-bake-format.md): a 40-byte header, then a zlib stream of 8 m blocks, each holding
// the water's surface height and its depth for 32 x 32 cells. Only blocks with water are written.
const MAGIC = "DIGWBAKE";
const VERSION = 3;
export const BLOCK_CELLS = 32;
const HEAD = 9; // a block's own header: i32 x, i32 z, u8 flag

// The finished file. `compressed` is `raw` as a zlib stream (Node: zlib.deflateSync; browsers: CompressionStream
// "deflate"). The header's two hashes are left 0: the game loads a bake without them.
export function packWater({ raw, blocks }, compressed, cellSize = 0.25) {
  const file = new Uint8Array(40 + compressed.length),
    view = new DataView(file.buffer);
  for (let i = 0; i < 8; i++) file[i] = MAGIC.charCodeAt(i);
  view.setUint32(8, VERSION, true);
  view.setFloat32(12, cellSize, true);
  view.setUint32(16, BLOCK_CELLS, true);
  view.setUint32(20, blocks, true);
  view.setUint32(32, compressed.length, true);
  view.setUint32(36, raw.length, true);
  file.set(compressed, 40);
  return file;
}

// Reads a .water file's header and, given `inflate`, its blocks: [{ x, z, flag, surface, depth }].
export function readWater(file, inflate) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const magic = String.fromCharCode(...file.subarray(0, 8));
  if (magic !== MAGIC) throw new Error("not a .water bake");
  const head = {
    version: view.getUint32(8, true),
    cellSize: view.getFloat32(12, true),
    blockCells: view.getUint32(16, true),
    blocks: view.getUint32(20, true),
  };
  if (!inflate) return { ...head, list: [] };
  const raw = inflate(file.subarray(40)),
    B = head.blockCells,
    size = HEAD + 2 * B * B * 4,
    rv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
    list = [];
  for (let q = 0; q < head.blocks; q++) {
    const o = q * size,
      layer = from => Float32Array.from({ length: B * B }, (_, c) => rv.getFloat32(o + from + c * 4, true));
    list.push({
      x: rv.getInt32(o, true),
      z: rv.getInt32(o + 4, true),
      flag: raw[o + 8],
      surface: layer(HEAD),
      depth: layer(HEAD + B * B * 4),
    });
  }
  return { ...head, list };
}
