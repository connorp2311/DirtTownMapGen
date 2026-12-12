// Shared by the tests and by the browser check: a spread of settings, and a fingerprint of everything a site holds.
import { generate, toToml } from "../src/engine/generate.js";
import { toParams, defaultValues } from "../src/engine/params.js";

export const CASES = [
  { seed: 1234 },
  { seed: 42 },
  { seed: 7, gorge: false, rivers: 4, season: "winter", m_compactor: true },
  { seed: 99, size: 512, edge: "E", tiers: 4, mesas: 3, craters: 2 },
  { seed: 5, size: 768, edge: "S", lake: false, iron: 4, quartz: 2, gravel: 2 },
  { seed: 31337, edge: "W", swamps: 4, crusher: false, loadout: false },
];

export const siteFor = (c, spawn = null) => generate(toParams({ ...defaultValues(), ...c }, spawn));

// FNV-1a over a JSON dump of the site (typed arrays included, functions skipped) and its TOML
export function fingerprint(g) {
  const json = JSON.stringify(g, (k, v) =>
    typeof v === "function" ? undefined : ArrayBuffer.isView(v) ? Array.from(v) : v,
  );
  let h = 2166136261;
  for (const s of [json, toToml(g)])
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

// fingerprint of the shared state after each stage, to find the first stage where two runs differ
export function stageTrace(c) {
  const out = [];
  siteFor.call(null, c); // warm
  generate(toParams({ ...defaultValues(), ...c }, null), {
    onStage: (name, ctx) => out.push([name, fingerprintObj(ctx)]),
  });
  return out;
}
export function fingerprintObj(o) {
  const json = JSON.stringify(o, (k, v) =>
    typeof v === "function" ? undefined : ArrayBuffer.isView(v) ? Array.from(v) : v,
  );
  let h = 2166136261;
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}
