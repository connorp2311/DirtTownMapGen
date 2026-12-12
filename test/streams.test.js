// Each feature draws from its own random stream, so changing how many of one thing there are leaves the others where
// they were (unless the new one takes their spot).
import { test } from "node:test";
import assert from "node:assert/strict";
import { siteFor } from "./cases.js";

const SEEDS = [500, 537, 574, 611, 648, 685];
const at = (g, m) => JSON.stringify(g.feats.deposits.filter(d => d.material === m).map(d => [d.x, d.z]));
const shapes = g => JSON.stringify([g.feats.mesas, g.feats.tiers].map(l => l.map(f => [f.x, f.z])));

test("another quartz site leaves the iron and blue ore where they were", () => {
  for (const seed of SEEDS) {
    const a = siteFor({ seed }),
      b = siteFor({ seed, quartz: 2 });
    assert.equal(at(a, "rusty_ore"), at(b, "rusty_ore"), `seed ${seed}`);
    assert.equal(at(a, "blue_ore_2"), at(b, "blue_ore_2"), `seed ${seed}`);
  }
});

test("another iron site leaves the quartz where it was", () => {
  for (const seed of SEEDS)
    assert.equal(at(siteFor({ seed }), "quartz"), at(siteFor({ seed, iron: 3 }), "quartz"), `seed ${seed}`);
});

test("another crater leaves the mesas and stepped peaks where they were", () => {
  for (const seed of SEEDS)
    assert.equal(shapes(siteFor({ seed })), shapes(siteFor({ seed, craters: 2 })), `seed ${seed}`);
});
