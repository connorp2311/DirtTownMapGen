// What the previews draw, read from the recipe rows the game will get: the ground (the field plus the rows that reshape
// it), and which rows the views need. Shared by the 2D map and the 3D view, so both show the same site.
import { clamp, sstep, lerp, fbm } from "./util.js";
import { rowsOf } from "./rows.js";

const DRAWN = new Set([
  "paint",
  "tree",
  "tree_brush",
  "tree_thin",
  "rock",
  "rock_brush",
  "profile",
  "vegetation",
  "vegetation_thin",
  "water_level",
  "river",
  "machine",
  "attachment",
  "site_set",
  "flatten",
  "swamp",
  "noise",
  "spring",
]);

// the rows a preview draws, as objects
export function previewRows(site) {
  return rowsOf(site).filter(r => DRAWN.has(r.tool));
}

export function heightSampler(H, n, base = 0) {
  // heights as the recipe gives them: the field plus the site's base
  const at = (i, j) => H[clamp(i, 0, n - 1) * n + clamp(j, 0, n - 1)] + base;
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const smooth = (x, z) => {
    const fx = clamp(x / 10, 0, n - 1),
      fz = clamp(z / 10, 0, n - 1),
      j = Math.min(n - 2, Math.floor(fx)),
      i = Math.min(n - 2, Math.floor(fz)),
      u = fx - j,
      v = fz - i;
    const row = k => cr(at(k, j - 1), at(k, j), at(k, j + 1), at(k, j + 2), u);
    const a = at(i, j),
      b = at(i, j + 1),
      c = at(i + 1, j),
      d = at(i + 1, j + 1); // no overshoot at steps: stay within the square's corners
    return clamp(cr(row(i - 1), row(i), row(i + 1), row(i + 2), v), Math.min(a, b, c, d), Math.max(a, b, c, d));
  };
  const fast = (x, z) => {
    const fx = clamp(x / 10, 0, n - 1.001),
      fz = clamp(z / 10, 0, n - 1.001),
      j = fx | 0,
      i = fz | 0,
      u = fx - j,
      v = fz - i;
    return (
      base +
      H[i * n + j] * (1 - u) * (1 - v) +
      H[i * n + j + 1] * u * (1 - v) +
      H[(i + 1) * n + j] * (1 - u) * v +
      H[(i + 1) * n + j + 1] * u * v
    );
  };
  return { smooth, fast };
}

// The ground on a grid of `cell` metres: the field (smoothly sampled, plus the site's base), then the in-game noise
// discs, the flatten rows (pads, the yard) and any river row's cut, applied as the game applies them.
// Returns { m, st, hg }: m x m heights, st metres apart.
export function groundFromRows(site, R, cell, hAt = heightSampler(site.H, site.n, site.BASE || 0).smooth) {
  const { S } = site;
  const m = Math.ceil(S / cell) + 1,
    st = S / (m - 1),
    hg = new Float32Array(m * m);
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) hg[i * m + j] = hAt(j * st, i * st);
  const around = (x, z, r, f) => {
    for (let i = Math.max(0, Math.floor((z - r) / st)); i <= Math.min(m - 1, Math.ceil((z + r) / st)); i++)
      for (let j = Math.max(0, Math.floor((x - r) / st)); j <= Math.min(m - 1, Math.ceil((x + r) / st)); j++) {
        const d = Math.hypot(j * st - x, i * st - z) / r;
        if (d <= 1) f(i * m + j, d, j * st, i * st);
      }
  };
  // in-game noise discs: the fine roll on dry ground (an approximation of the game's noise, same height and scale)
  for (const r of R)
    if (r.tool === "noise" && r.radius > 0) {
      const hard = r.hardness ?? 0.5;
      around(r.x, r.z, r.radius, (id, d, x, z) => {
        const f = d < hard ? 1 : sstep((1 - d) / (1 - hard + 1e-6));
        hg[id] += (r.height || 0) * fbm(x, z, r.scale || 40, r.octaves || 3, (r.seed || 1) * 131 + 17) * f;
      });
    }
  {
    const wgt = new Float32Array(m * m),
      touched = [];
    for (const r of R) {
      if (r.tool !== "flatten" || !(r.radius > 0)) continue;
      const hard = r.hardness ?? 0.5,
        sx = r.slope_x || 0,
        sz = r.slope_z || 0;
      for (const q of r.points && r.points.length ? r.points : [[r.x, r.z, 1]])
        around(q[0], q[1], r.radius, (id, d) => {
          const f = (d < hard ? 1 : sstep((1 - d) / (1 - hard + 1e-6))) * (q[2] ?? 1) * (r.weight ?? 1);
          if (!wgt[id]) touched.push(id);
          wgt[id] = Math.max(wgt[id], f);
        });
      for (const id of touched) {
        const x = (id % m) * st,
          z = Math.floor(id / m) * st;
        hg[id] = lerp(hg[id], r.height + sx * (x - r.x) + sz * (z - r.z), wgt[id]);
        wgt[id] = 0;
      }
      touched.length = 0;
    }
    // a river row digs its channel; the generator's own streams are already carved in the field, so they only draw water
    for (const r of R)
      if (r.tool === "river" && !r.drawOnly && r.points.length > 1) {
        const hw = r.width / 2,
          cut = new Float32Array(m * m).fill(1e9);
        for (let k = 0; k + 1 < r.points.length; k++) {
          const [ax, az, al] = r.points[k],
            [bx, bz, bl] = r.points[k + 1],
            sg = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
          for (let s = 0; s <= sg; s++) {
            const t = s / sg,
              x = ax + (bx - ax) * t,
              z = az + (bz - az) * t,
              lv = al + (bl - al) * t;
            around(x, z, hw + 4, (id, d) => {
              const e = d * (hw + 4);
              const y = e < hw ? lv - (r.deepen ?? 0.4) * (1 - (e / hw) ** 2) : lv + (e - hw) * 0.3;
              cut[id] = Math.min(cut[id], y);
            });
          }
        }
        for (let i = 0; i < m * m; i++) if (cut[i] < hg[i]) hg[i] = cut[i];
      }
  }
  return { m, st, hg };
}
