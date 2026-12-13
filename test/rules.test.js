// The rules the user set for these sites, checked over many seeds (dirttown-site-style). A failure names the seed, so
// `npm run gen -- out.toml '{"seed": N}'` reproduces it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { siteFor } from "./cases.js";
import { rowsOf } from "../src/engine/rows.js";
import * as T from "../src/engine/tuning.js";

const SEEDS = Array.from({ length: Number(process.env.SEEDS || 24) }, (_, i) => 1000 + i * 7919);
const sites = SEEDS.map(seed => [seed, siteFor({ seed, edge: "NESW"[seed % 4] })]);
// runs fn on every site and reports every seed that fails, not just the first
const each = (name, fn) =>
  test(name, () => {
    const fails = [];
    for (const [seed, g] of sites)
      try {
        fn(g, `seed ${seed}`);
      } catch (e) {
        fails.push(e.message.split("\n")[0]);
      }
    assert.deepEqual(fails, [], `${fails.length} of ${sites.length} seeds fail:\n  ${fails.join("\n  ")}`);
  });

each("no built-in check fails", (g, at) => {
  const bad = g.checks.filter(c => c.state === "bad");
  assert.ok(!bad.length, `${at}: ${bad.map(c => c.text).join("; ")}`);
});

each("resources stay well away from the spawn", (g, at) => {
  const d = o => Math.hypot(o.x - g.START[0], o.z - g.START[1]);
  const of = m =>
    g.feats.deposits
      .filter(o => o.material === m)
      .map(d)
      .sort((a, b) => a - b);
  const min = { rock: T.CRUSHER_FROM_SPAWN.min, blue_ore_2: T.BLUE_FROM_SPAWN, quartz: T.QUARTZ_FROM_SPAWN };
  for (const [m, lo] of Object.entries(min))
    for (const x of of(m)) assert.ok(x >= lo, `${at}: ${m} ${Math.round(x)} m from the spawn (< ${lo})`);
  const iron = of("rusty_ore");
  iron.forEach((x, i) =>
    assert.ok(
      x >= (i === 0 ? T.FIRST_IRON_FROM_SPAWN.min : T.IRON_FROM_SPAWN.min),
      `${at}: iron ${i + 1} ${Math.round(x)} m from the spawn`,
    ),
  );
});

each("the generator places no rocks and no lake", (g, at) => {
  for (const r of rowsOf(g)) {
    assert.ok(!/^rock/.test(r.tool), `${at}: ${r.tool} row`);
    assert.ok(!(r.tool === "site_set" && r.kind === "water"), `${at}: site-wide water`);
  }
});

each("sedge rows only where the water is 0.3-1 m deep", (g, at) => {
  const ditch = rowsOf(g).filter(r => r.tool === "vegetation" && [].concat(r.kinds).includes("ditch"));
  for (const r of ditch)
    assert.match(r.group, /sedge in deeper water/, `${at}: ditch sedge outside the deeper-water rows`);
  for (const r of rowsOf(g).filter(r => r.tool === "swamp"))
    assert.ok(r.sedge_depth <= 0.01, `${at}: swamp row lays its own sedge`);
});

each("the site fits the game", (g, at) => {
  assert.ok(g.S <= 1024, at);
  assert.ok(g.stats.bodies < 50000, `${at}: ${g.stats.bodies} bodies`);
});

each("steep cliffs are stone: every wall has a rock body, and no rock is painted over a resource", (g, at) => {
  const rows = rowsOf(g);
  for (const r of rows.filter(r => r.tool === "profile" && r.kind === "cliff"))
    // the quarry face behind the crusher is bare rock by its rock_cover
    assert.ok(r.rock_material || r.rock_cover, `${at}: cliff "${r.group}" has no rock body, so its face is dirt`);
  for (const r of rows.filter(r => r.tool === "paint" && r.material === "rock"))
    for (const [x, z] of r.points)
      for (const d of g.feats.deposits)
        assert.ok(Math.hypot(x - d.x, z - d.z) > (d.r || 0), `${at}: rock painted over ${d.name}`);
});
