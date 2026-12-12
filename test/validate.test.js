// The validator must catch the rows that have broken the game before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { siteFor } from "./cases.js";
import { validate } from "../src/engine/validate.js";

const site = siteFor({ seed: 1234 });
const withRow = row => validate({ ...site, rows: [...site.rows, row], parsedRows: undefined });
const bad = checks => checks.filter(c => c.state === "bad").map(c => c.text);

test("a clean site has no bad rows", () => assert.deepEqual(bad(validate(site)), []));

for (const [why, row, expect] of [
  [
    "sedge = none crashes the game",
    `{ tool = "swamp", x = 1, z = 1, radius = 5, sedge = "none", rim = "scrub" }`,
    /unknown vegetation "none"/,
  ],
  [
    "baked swamps need a bake a player site cannot have",
    `{ tool = "swamp", x = 1, z = 1, radius = 5, sedge = "ditch", baked = true }`,
    /cannot bake/,
  ],
  ["an unknown tree", `{ tool = "tree", species = "palm", x = 1, z = 1, scale = 1, seed = 1 }`, /tree species "palm"/],
  [
    "a material outside the site's table",
    `{ tool = "paint", material = "clay", x = 1, z = 1, radius = 2 }`,
    /material "clay"/,
  ],
  [
    "a road the player should build",
    `{ tool = "road", id = "x", points = [[0, 0], [100, 0]], group = "landform" }`,
    /outside the sell point/,
  ],
  ["a site-wide water level floods the map", `{ tool = "site_set", kind = "water", level = 3 }`, /floods the map/],
  ["rocks are left to the game", `{ tool = "rock_brush", x = 1, z = 1 }`, /unknown row tool "rock_brush"/],
  ["a NaN coordinate", `{ tool = "flatten", x = nan, z = 1, radius = 3 }`, /x = NaN/],
])
  test(`catches: ${why}`, () =>
    assert.ok(
      bad(withRow(row)).some(t => expect.test(t)),
      bad(withRow(row)).join("; "),
    ));
