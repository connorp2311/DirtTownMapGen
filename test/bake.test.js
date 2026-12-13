// The water baker: a settle file as the game writes it, baked into a generated site, gives a .water that reads back.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { defaultValues, toParams } from "../src/engine/params.js";
import { generate, toToml } from "../src/engine/generate.js";
import { bakeFromSettle, readSettle, packWater, readWater } from "../src/engine/bake/index.js";

const SIZE = 512; // m
const text = toToml(generate(toParams({ ...defaultValues(), size: SIZE }, null)));

// A settle file with the layout the game writes (docs/water-bake-format.md): a header, then blocks. Each block here is
// 1024 cells of ground at `ground` m; a wet one has `depth` m of water on its first `wetCells` cells.
function settleFile(blocks) {
  const head = Buffer.alloc(120);
  head.write("DIGOVRLY");
  head.writeUInt32LE(36, 8);
  head.writeUInt32LE(SIZE * 4, 12); // cells a side
  head.writeFloatLE(0.25, 16);
  const parts = [head];
  for (const b of blocks) {
    const raw = Buffer.alloc(b.wetCells ? 36864 : 32768);
    for (let c = 0; c < 1024; c++) {
      raw.writeFloatLE(b.ground - 80, c * 32); // base
      raw.writeFloatLE(79.5, c * 32 + 16); // dirt
      raw.writeFloatLE(0.5, c * 32 + 20); // topsoil
      if (c < b.wetCells) raw.writeFloatLE(b.depth, 32768 + c * 4);
    }
    const packed = zlib.deflateSync(raw, { level: 1 }),
      bh = Buffer.alloc(19);
    bh.writeInt32LE(b.x, 0);
    bh.writeInt32LE(b.z, 4);
    bh[8] = b.wetCells ? 0 : 1;
    bh.writeUInt32LE(packed.length, 11);
    bh.writeUInt32LE(raw.length, 15);
    parts.push(bh, packed, Buffer.alloc(12)); // no trees or rocks on the block
  }
  return new Uint8Array(Buffer.concat(parts));
}

const BLOCKS = [
  { x: 3, z: 5, ground: 40, depth: 0.5, wetCells: 600 },
  { x: 4, z: 5, ground: 38, depth: 0, wetCells: 0 }, // touched but dry
  { x: 10, z: 20, ground: 31, depth: 1.25, wetCells: 1024 },
];
const settle = readSettle(settleFile(BLOCKS), zlib.inflateSync);
const baked = bakeFromSettle(text, settle, "t.water");

test("the settle file reads: every block found, the wet ones with their ground and depth", () => {
  assert.equal(settle.cells, SIZE * 4);
  assert.equal(settle.touched, 3);
  assert.equal(settle.blocks.length, 2);
  assert.ok(Math.abs(settle.blocks[0].ground[0] - 40) < 1e-4);
  assert.ok(Math.abs(settle.blocks[1].depth[1023] - 1.25) < 1e-6);
});

test("the baked site names its bake, grows its shore and drops the rows the bake replaces", () => {
  assert.match(baked.toml, /kind = "water_bake", text = "t\.water"/);
  assert.match(baked.toml, /tool = "swamp".*radius = 0.*baked = true/);
  assert.doesNotMatch(baked.toml, /tool = "water_level"/);
  assert.doesNotMatch(baked.toml, /kind = "settle"/);
  // nothing else changes: the other lines are the site's own, plus the bake row and the shore row
  assert.equal(baked.toml.split("\n").length, text.split("\n").length - baked.stats.rowsDropped + 2);
});

test("the .water file holds the settle file's water: surface = ground + depth, dry cells empty", () => {
  const back = readWater(packWater(baked, zlib.deflateSync(baked.raw)), zlib.inflateSync);
  assert.equal(back.version, 3);
  assert.deepEqual(
    back.list.map(b => [b.x, b.z]),
    [
      [3, 5],
      [10, 20],
    ],
  );
  const [first, second] = back.list;
  assert.ok(Math.abs(first.surface[0] - 40.5) < 1e-4 && Math.abs(first.depth[0] - 0.5) < 1e-6);
  assert.ok(first.surface[600] < -1e29 && first.depth[600] === 0, "a dry cell holds no water");
  assert.ok(Math.abs(second.surface[1023] - 32.25) < 1e-4);
  assert.equal(baked.stats.wetCells, 600 + 1024);
});

test("a settle file of another size is refused", () => {
  const other = { ...settle, cells: 4096 };
  assert.throws(() => bakeFromSettle(text, other, "t.water"), /pick the settle file the game wrote for this site/);
});
