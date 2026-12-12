// Generate a site headless, print the checks and write the .toml. Replaces the old DOM-stubbing runner.
//   node scripts/run.mjs [out.toml] ['{"seed":"1234","rivers":3}']
import fs from "fs";
import { defaultValues, toParams } from "../src/engine/params.js";
import { generate, toToml } from "../src/engine/generate.js";

const out = process.argv[2] || "out.toml";
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const values = { ...defaultValues(), ...over };
const spawn = over.spawn || null;
const g = generate(toParams(values, spawn));
for (const c of g.checks) console.log("   " + ({ ok: "✓", warn: "!", bad: "✗" })[c.state] + " " + c.text);
const toml = toToml(g);
fs.writeFileSync(out, toml);
console.log(JSON.stringify({ rows: g.stats.rows, deposits: g.feats.deposits.map(d => d.name), trees: g.stats.trees, bodies: g.stats.bodies }));
