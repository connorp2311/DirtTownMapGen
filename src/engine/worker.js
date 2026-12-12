// Generates sites off the page's main thread. Receives { id, values, spawn }; replies { id, site, toml, ms } or
// { id, error }.
import { generate, toToml } from "./generate.js";
import { toParams } from "./params.js";
import { toPlain } from "./plain.js";
import { rowsOf } from "./rows.js";

self.onmessage = ({ data: { id, values, spawn } }) => {
  try {
    const t0 = performance.now();
    const g = generate(toParams(values, spawn));
    rowsOf(g); // parse the rows here, so the page does not have to
    const toml = toToml(g);
    const site = toPlain(g);
    self.postMessage({ id, site, toml, ms: Math.round(performance.now() - t0) });
  } catch (e) {
    self.postMessage({ id, error: String(e && e.stack ? e.stack : e) });
  }
};
