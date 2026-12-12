// Pins the generator's output for a spread of settings, so a refactor cannot change a site by accident.
// When a change is meant to alter the sites, run `npm run golden` to record the new output, and say why in the commit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CASES, siteFor, fingerprint } from "./cases.js";

const FILE = new URL("./golden.json", import.meta.url);
const now = CASES.map(c => ({ case: c, fingerprint: fingerprint(siteFor(c)) }));

if (process.env.UPDATE_GOLDEN) {
  fs.writeFileSync(FILE, JSON.stringify(now, null, 2) + "\n");
  test("golden output recorded", () => {});
} else {
  const want = JSON.parse(fs.readFileSync(FILE, "utf8"));
  for (const [i, w] of want.entries())
    test(`unchanged output: ${JSON.stringify(w.case)}`, () =>
      assert.equal(now[i].fingerprint, w.fingerprint, "the site changed; if that was meant, run npm run golden"));
}
