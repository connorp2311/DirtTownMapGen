// The water a site starts with as its .toml stands, before any bake: only what its rows lay as level water (the
// water_level rows and the site's own water level). Its springs have poured nothing yet, so its streams are dry. This
// is the "before" picture; the bake itself comes from the game's settle file (settle.js), never from here.
import { hypot } from "../dmath.js";
import { neighbours8 } from "../hydrology.js";

const DRY = -Infinity;
const MIN_DEPTH = 0.02; // m: shallower water than this is left dry

// ground: { hg, nx, nz, st, x0, z0 }; rows: the site's rows as objects.
// Returns { surf, wetArea }: surf is the water's surface height per ground cell, -Infinity where dry.
export function startWater(ground, rows) {
  const { hg, nx, nz, st, x0, z0 } = ground;
  const N = nx * nz,
    surf = new Float32Array(N).fill(DRY);
  const wet = (id, level) => {
    if (hg[id] < level && level > surf[id]) surf[id] = level;
  };

  for (const r of rows) {
    if (r.disabled) continue;
    // the site's own water level fills all the ground under it
    if (r.tool === "site_set" && r.kind === "water" && Number.isFinite(r.level))
      for (let id = 0; id < N; id++) wet(id, r.level);
    if (r.tool !== "water_level") continue;
    if (r.radius > 0) {
      // a water_level row fills the ground under its height, inside its disc
      const ka = Math.max(0, Math.floor((r.z - r.radius - z0) / st)),
        kb = Math.min(nz - 1, Math.ceil((r.z + r.radius - z0) / st)),
        ia = Math.max(0, Math.floor((r.x - r.radius - x0) / st)),
        ib = Math.min(nx - 1, Math.ceil((r.x + r.radius - x0) / st));
      for (let k = ka; k <= kb; k++)
        for (let i = ia; i <= ib; i++)
          if (hypot(x0 + i * st - r.x, z0 + k * st - r.z) <= r.radius) wet(k * nx + i, r.height);
      continue;
    }
    // no disc: all the ground under the level that joins the point
    const start =
      Math.min(nz - 1, Math.max(0, Math.round((r.z - z0) / st))) * nx +
      Math.min(nx - 1, Math.max(0, Math.round((r.x - x0) / st)));
    if (!(hg[start] < r.height)) continue;
    const seen = new Set([start]),
      stack = [start];
    while (stack.length) {
      const id = stack.pop(),
        k = (id / nx) | 0,
        i = id % nx;
      wet(id, r.height);
      for (const [dk, di] of neighbours8) {
        const kk = k + dk,
          ii = i + di;
        if (kk < 0 || ii < 0 || kk >= nz || ii >= nx) continue;
        const nb = kk * nx + ii;
        if (seen.has(nb) || !(hg[nb] < r.height)) continue;
        seen.add(nb);
        stack.push(nb);
      }
    }
  }

  let wetCells = 0;
  for (let id = 0; id < N; id++) {
    if (surf[id] - hg[id] < MIN_DEPTH) surf[id] = DRY;
    else wetCells++;
  }
  return { surf, wetArea: wetCells * st * st };
}
