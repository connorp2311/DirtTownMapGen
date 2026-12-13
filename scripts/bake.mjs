// Bake a site's water headless, from the game's own settle file: writes <name>.toml and <name>.water.
//   node scripts/bake.mjs in.toml <settle file or folder> outDir [name]
// The settle file is what the game wrote when the site (with a `settle` row) last loaded for play; give its settle/
// folder to take the newest. Copy both outputs into the game's sites/<name>/ folder.
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { bakeFromSettle, readSettle, packWater } from "../src/engine/bake/index.js";

const [input, settleArg, outDir, nameArg] = process.argv.slice(2);
if (!input || !settleArg || !outDir) {
  console.error("usage: node scripts/bake.mjs in.toml <settle file or folder> outDir [name]");
  process.exit(1);
}
const name = nameArg || path.basename(input, ".toml");

let settlePath = settleArg;
if (fs.statSync(settlePath).isDirectory()) {
  const newest = fs
    .readdirSync(settlePath)
    .filter(f => f.endsWith(".settle"))
    .map(f => path.join(settlePath, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!newest) throw new Error(`no .settle file in ${settlePath}`);
  settlePath = newest;
}

const t0 = Date.now();
const settle = readSettle(fs.readFileSync(settlePath), zlib.inflateSync);
const baked = bakeFromSettle(fs.readFileSync(input, "utf8"), settle, `${name}.water`);
const water = packWater(baked, zlib.deflateSync(baked.raw), baked.site.cellSize);

fs.mkdirSync(outDir, { recursive: true });
// a new name on the command line also renames the site, so it stands apart from the original in the game's list
const toml = nameArg ? baked.toml.replace(/^name\s*=\s*"[^"]*"/m, `name = "${nameArg}"`) : baked.toml;
fs.writeFileSync(path.join(outDir, `${name}.toml`), toml);
fs.writeFileSync(path.join(outDir, `${name}.water`), water);

const s = baked.stats;
console.log(`${baked.site.name}: water from the game's settle file ${path.basename(settlePath)}`);
console.log(
  `   ${s.blocks} blocks, ${Math.round(s.wetArea)} m2 of water, ${(water.length / 1e6).toFixed(2)} MB, ${Date.now() - t0} ms`,
);
for (const c of baked.changes) console.log(`   ${c.sign} ${c.count > 1 ? c.count + " x " : ""}${c.what}`);
if (s.rowsUnread) console.log(`   ! ${s.rowsUnread} rows could not be read and were left as they are`);
