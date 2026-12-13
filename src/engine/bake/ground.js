// The ground of an imported site, rebuilt from its rows on a grid of `cell` metres: the field, then the rows that
// reshape it, in the file's order. It is for the baker's pictures only: the field is exact, the brush rows are rough
// approximations of the game's tools, and some rows are not replayed at all (counted in `skipped`). The bake's own
// heights never come from here; they come from the game's settle file.
import { hypot, exp } from "../dmath.js";
import { clamp, sstep, lerp, fbm } from "../util.js";

// tools that change the ground's shape but are not replayed here
const NOT_REPLAYED = new Set([
  "erode",
  "terrace",
  "profile",
  "ramp",
  "block",
  "road",
  "imprint",
  "field_sharpen",
  "patch",
]);

// The field's heights on its own grid, from the field_move rows.
function fieldGrid(site) {
  const sp = site.field.spacing;
  let i0 = Math.floor(site.rect[0] / sp),
    k0 = Math.floor(site.rect[1] / sp),
    i1 = Math.ceil(site.rect[2] / sp),
    k1 = Math.ceil(site.rect[3] / sp);
  const moves = site.rows.filter(r => r.row.tool === "field_move" && !r.row.disabled).map(r => r.row);
  for (const r of moves)
    for (const [x, z] of r.at) {
      const i = Math.round(x / sp),
        k = Math.round(z / sp);
      if (i < i0) i0 = i;
      if (i > i1) i1 = i;
      if (k < k0) k0 = k;
      if (k > k1) k1 = k;
    }
  const nx = i1 - i0 + 1,
    nz = k1 - k0 + 1,
    H = new Float32Array(nx * nz).fill(site.field.height);
  let sideways = 0;
  for (const r of moves)
    r.at.forEach(([x, z], q) => {
      const by = r.by[q] ?? r.by[0];
      if (by[0] || by[2]) sideways++;
      H[(Math.round(z / sp) - k0) * nx + Math.round(x / sp) - i0] += by[1];
    });
  return { H, nx, nz, i0, k0, sp, sideways };
}

// The field's height at any point: a Catmull-Rom surface kept within each square's corners, as the previews draw it.
function fieldSampler({ H, nx, nz, i0, k0, sp }) {
  const at = (k, i) => H[clamp(k, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  return (x, z) => {
    const fx = clamp(x / sp - i0, 0, nx - 1),
      fz = clamp(z / sp - k0, 0, nz - 1),
      i = Math.min(nx - 2, Math.floor(fx)),
      k = Math.min(nz - 2, Math.floor(fz)),
      u = fx - i,
      v = fz - k;
    const row = q => cr(at(q, i - 1), at(q, i), at(q, i + 1), at(q, i + 2), u);
    const a = at(k, i),
      b = at(k, i + 1),
      c = at(k + 1, i),
      d = at(k + 1, i + 1);
    return clamp(cr(row(k - 1), row(k), row(k + 1), row(k + 2), v), Math.min(a, b, c, d), Math.max(a, b, c, d));
  };
}

// Returns { hg, nx, nz, st, x0, z0, skipped }: nx x nz heights st metres apart, the first at (x0, z0).
// skipped maps a tool's name to how many of its rows were not replayed.
export function buildGround(site, cell = 1) {
  const [x0, z0, x1, z1] = site.rect;
  const nx = Math.round((x1 - x0) / cell) + 1,
    nz = Math.round((z1 - z0) / cell) + 1,
    st = cell,
    hg = new Float32Array(nx * nz);
  const grid = fieldGrid(site),
    fieldAt = fieldSampler(grid);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) hg[k * nx + i] = fieldAt(x0 + i * st, z0 + k * st);

  const skipped = {};
  if (grid.sideways) skipped["field_move (sideways)"] = grid.sideways;

  // every cell within r of (x, z): f(cell id, distance / r, cell x, cell z)
  const around = (x, z, r, f) => {
    const ka = Math.max(0, Math.floor((z - r - z0) / st)),
      kb = Math.min(nz - 1, Math.ceil((z + r - z0) / st)),
      ia = Math.max(0, Math.floor((x - r - x0) / st)),
      ib = Math.min(nx - 1, Math.ceil((x + r - x0) / st));
    for (let k = ka; k <= kb; k++)
      for (let i = ia; i <= ib; i++) {
        const cx = x0 + i * st,
          cz = z0 + k * st,
          d = hypot(cx - x, cz - z) / r;
        if (d <= 1) f(k * nx + i, d, cx, cz);
      }
  };
  const falloff = (d, hard) => (d < hard ? 1 : sstep((1 - d) / (1 - hard + 1e-6)));
  const strokeOf = r => (r.points && r.points.length ? r.points : [[r.x, r.z, r.thickness ?? r.weight ?? 1]]);

  const wgt = new Float32Array(nx * nz);
  // the summed weight of a brush stroke on every cell it touches; returns the cells touched
  const strokeWeights = r => {
    const touched = [],
      hard = r.hardness ?? 0.5;
    for (const q of strokeOf(r))
      around(q[0], q[1], r.radius, (id, d) => {
        if (!wgt[id]) touched.push(id);
        wgt[id] += falloff(d, hard) * (q[2] ?? 1) + 1e-12;
      });
    return touched;
  };

  for (const { row: r } of site.rows) {
    if (r.disabled) continue;
    const t = r.tool;
    if (t === "noise" && r.radius > 0) {
      const hard = r.hardness ?? 0.5;
      around(r.x, r.z, r.radius, (id, d, x, z) => {
        hg[id] +=
          (r.height || 0) * fbm(x, z, r.scale || 40, r.octaves || 3, (r.seed || 1) * 131 + 17) * falloff(d, hard);
      });
    } else if (t === "flatten" && r.radius > 0) {
      const hard = r.hardness ?? 0.5,
        touched = [];
      for (const q of r.points && r.points.length ? r.points : [[r.x, r.z, 1]])
        around(q[0], q[1], r.radius, (id, d) => {
          const f = falloff(d, hard) * (q[2] ?? 1) * (r.weight ?? 1);
          if (!wgt[id]) touched.push(id);
          wgt[id] = Math.max(wgt[id], f, 1e-12);
        });
      for (const id of touched) {
        const x = x0 + (id % nx) * st,
          z = z0 + Math.floor(id / nx) * st;
        hg[id] = lerp(
          hg[id],
          r.height + (r.slope_x || 0) * (x - r.x) + (r.slope_z || 0) * (z - r.z),
          Math.min(1, wgt[id]),
        );
        wgt[id] = 0;
      }
    } else if ((t === "raise" || t === "lower") && r.radius > 0) {
      const sign = t === "raise" ? 1 : -1;
      for (const id of strokeWeights(r)) {
        hg[id] += sign * wgt[id];
        wgt[id] = 0;
      }
    } else if (t === "smooth" && r.radius > 0) {
      // each pass of the brush pulls the ground towards the mean around it
      const touched = strokeWeights(r),
        reach = Math.max(1, Math.round(r.radius / 3 / st)),
        mean = new Float32Array(touched.length);
      touched.forEach((id, q) => {
        const k = Math.floor(id / nx),
          i = id % nx;
        let sum = 0,
          count = 0;
        for (let dk = -reach; dk <= reach; dk += reach)
          for (let di = -reach; di <= reach; di += reach) {
            const kk = k + dk,
              ii = i + di;
            if (kk < 0 || ii < 0 || kk >= nz || ii >= nx) continue;
            sum += hg[kk * nx + ii];
            count++;
          }
        mean[q] = sum / count;
      });
      touched.forEach((id, q) => {
        hg[id] = lerp(hg[id], mean[q], 1 - exp(-wgt[id]));
        wgt[id] = 0;
      });
    } else if (NOT_REPLAYED.has(t)) {
      if (t === "road" && r.grade === false) continue; // a road that does not grade leaves the ground alone
      if (t === "profile" && r.layer === "base" && r.kind === "pillar") continue; // a pillar of ore, not ground water crosses
      skipped[t] = (skipped[t] || 0) + 1;
    }
  }
  return { hg, nx, nz, st, x0, z0, skipped };
}
