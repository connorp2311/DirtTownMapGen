// Every stage unpacks its inputs from ctx on its first line and adds its outputs with Object.assign on its last. This
// checks the wiring statically: each input is made by an earlier stage, and nothing is made twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { STAGES } from "../src/engine/generate.js";

const DIR = new URL("../src/engine/stages/", import.meta.url);
const files = fs.readdirSync(DIR).sort();
const list = s =>
  s
    ? s
        .split(",")
        .map(x => x.trim())
        .filter(Boolean)
    : [];

test("the stage files are the stages generate() runs, in the same order", () =>
  assert.deepEqual(
    files.map(f => f.replace(/^\d+-|\.js$/g, "")),
    STAGES.map(s => s.name),
  ));

test("every stage reads only what earlier stages made", () => {
  const made = new Map([["p", "generate"]]);
  for (const f of files) {
    const src = fs.readFileSync(new URL(f, DIR), "utf8").replace(/\s+/g, " ");
    const ins = list(/export function \w+\(ctx\) \{ const \{([^}]*)\} = ctx;/.exec(src)?.[1]);
    const outs = list(/Object\.assign\(ctx, \{([^}]*)\}\);/.exec(src)?.[1]);
    for (const x of ins) assert.ok(made.has(x), `${f} reads ${x}, which no earlier stage makes`);
    for (const x of outs) {
      assert.ok(!made.has(x), `${f} makes ${x} again (first made by ${made.get(x)})`);
      made.set(x, f);
    }
    assert.ok(!/ctx\.\w+\s*=[^=]/.test(src), `${f} writes ctx directly: add outputs with Object.assign`);
  }
});
