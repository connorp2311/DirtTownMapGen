// Moved verbatim from the original single-file generator (mapgen/index.html); keep behaviour identical.
export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sstep = t => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const terrace = (h, step, riser = 0.3) => {
  const t = h / step,
    f = t - Math.floor(t);
  return step * (Math.floor(t) + sstep((f - (1 - riser)) / riser));
};

// value noise with seeded lattice tables
const tables = new Map();
export function table(seed) {
  let t = tables.get(seed);
  if (!t) {
    const r = mulberry32(seed * 7919 + 17);
    t = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) t[i] = r() * 2 - 1;
    tables.set(seed, t);
  }
  return t;
}
export function vnoise(x, z, seed) {
  const t = table(seed);
  const xi = Math.floor(x),
    zi = Math.floor(z),
    fx = x - xi,
    fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx),
    uz = fz * fz * (3 - 2 * fz);
  const x0 = xi & 255,
    x1 = (xi + 1) & 255,
    z0 = (zi & 255) << 8,
    z1 = ((zi + 1) & 255) << 8;
  const a = t[z0 | x0],
    b = t[z0 | x1],
    c = t[z1 | x0],
    d = t[z1 | x1];
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
}
export function fbm(x, z, scale, oct, seed, gain = 0.5) {
  let s = 0,
    amp = 1,
    norm = 0,
    f = 1 / scale;
  for (let o = 0; o < oct; o++) {
    s += amp * vnoise(x * f, z * f, seed + o);
    norm += amp;
    amp *= gain;
    f *= 2.03;
  }
  return s / norm;
}
export function ridged(x, z, scale, oct, seed) {
  let s = 0,
    amp = 1,
    w = 1,
    norm = 0,
    f = 1 / scale;
  for (let o = 0; o < oct; o++) {
    const r = (1 - Math.abs(vnoise(x * f, z * f, seed + o))) ** 2;
    s += amp * r * w;
    w = clamp(r * 1.6, 0, 1);
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return s / norm;
}
export function catmull(p, n = 40) {
  const P = [p[0], ...p, p[p.length - 1]],
    out = [];
  for (let i = 1; i < P.length - 2; i++)
    for (let k = 0; k < n; k++) {
      const t = k / n,
        t2 = t * t,
        t3 = t2 * t,
        q = [];
      for (let c = 0; c < 2; c++)
        q.push(
          0.5 *
            (2 * P[i][c] +
              (-P[i - 1][c] + P[i + 1][c]) * t +
              (2 * P[i - 1][c] - 5 * P[i][c] + 4 * P[i + 1][c] - P[i + 2][c]) * t2 +
              (-P[i - 1][c] + 3 * P[i][c] - 3 * P[i + 1][c] + P[i + 2][c]) * t3),
        );
      out.push(q);
    }
  out.push(p[p.length - 1].slice());
  return out;
}
export const f1 = v => (Math.round(v * 10) / 10).toString();
export const f2 = v => (Math.round(v * 100) / 100).toString();
export const f4 = v => (Math.round(v * 10000) / 10000).toString();
