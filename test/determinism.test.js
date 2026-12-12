// The same settings must give the same site, here and in any browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CASES, siteFor, fingerprint } from "./cases.js";
import * as D from "../src/engine/dmath.js";

const ENGINE = new URL("../src/engine/", import.meta.url).pathname;
const engineFiles = () => [
  ...["util.js", "generate.js", "rows.js", "validate.js"].map(f => path.join(ENGINE, f)),
  ...fs.readdirSync(path.join(ENGINE, "stages")).map(f => path.join(ENGINE, "stages", f)),
];

test("the generator uses no engine-specific Math functions", () => {
  const banned = /\bMath\.(sin|cos|tan|atan2?|asin|acos|exp|expm1|log\w*|pow|hypot|cbrt|sinh|cosh|tanh|random)\(/;
  for (const f of engineFiles())
    fs.readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) =>
        assert.ok(!banned.test(line), `${path.basename(f)}:${i + 1} uses ${line.match(banned)?.[0]}: use dmath.js`),
      );
});

test("no random numbers are drawn inside a sort comparator", () => {
  for (const f of engineFiles())
    fs.readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) =>
        assert.ok(!/\.sort\(.*\b(rnd|rand)\(/.test(line), `${path.basename(f)}:${i + 1} draws inside a sort`),
      );
});

test("the same settings give the same site twice", () => {
  assert.equal(fingerprint(siteFor(CASES[0])), fingerprint(siteFor(CASES[0])));
});

test("dmath agrees with Math to within a few units in the last place", () => {
  let s = 1;
  const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-14 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
  for (let i = 0; i < 20000; i++) {
    const x = r() * 2000 - 1000,
      y = r() * 2 - 1;
    near(D.sin(x), Math.sin(x), `sin(${x})`);
    near(D.cos(x), Math.cos(x), `cos(${x})`);
    near(D.atan2(y, x), Math.atan2(y, x), `atan2(${y}, ${x})`);
    near(D.exp(y * 30), Math.exp(y * 30), `exp(${y * 30})`);
    near(D.log(x + 1001), Math.log(x + 1001), `log(${x + 1001})`);
    near(D.asin(y), Math.asin(y), `asin(${y})`);
  }
});
