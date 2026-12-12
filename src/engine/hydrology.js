// Where water goes on the field. Shared by the waterLevels stage, which shapes the ground so springs' water runs only through
// the rivers, ponds and swamps, and by the checks, which confirm it does: both use the same routing.
import { hypot } from "./dmath.js";

export const neighbours8 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// a binary-heap priority queue of cell ids, lowest key first
export function mkPQ() {
  const hp = [],
    ky = [];
  return {
    get size() {
      return hp.length;
    },
    push(i, k) {
      hp.push(i);
      ky.push(k);
      let c = hp.length - 1;
      while (c) {
        const q = (c - 1) >> 1;
        if (ky[q] <= ky[c]) break;
        [hp[q], hp[c]] = [hp[c], hp[q]];
        [ky[q], ky[c]] = [ky[c], ky[q]];
        c = q;
      }
    },
    pop() {
      const top = hp[0],
        lh = hp.pop(),
        lk = ky.pop();
      if (hp.length) {
        hp[0] = lh;
        ky[0] = lk;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1,
            r = l + 1;
          let m = c;
          if (l < hp.length && ky[l] < ky[m]) m = l;
          if (r < hp.length && ky[r] < ky[m]) m = r;
          if (m === c) break;
          [hp[m], hp[c]] = [hp[c], hp[m]];
          [ky[m], ky[c]] = [ky[c], ky[m]];
          c = m;
        }
      }
      return top;
    },
  };
}

const cellAt = (x, z, n, step) =>
  Math.min(n - 1, Math.max(0, Math.round(z / step))) * n + Math.min(n - 1, Math.max(0, Math.round(x / step)));

// Follows each spring's water down to the open map edge, as the game's water will find its way. Every hollow is
// filled from the open edge (the edge round each spring is closed, as the spring rows close it): F is the level water
// stands at in each cell, rec the next cell on its way out. Each spring's water is followed along rec, and every
// hollow it meets fills to its lip: those cells are wet. Returns { F, rec, wet, unreached }.
export function springRoute({ H, n, N, xs, feats, step }) {
  const F = new Float32Array(N).fill(Infinity),
    rec = new Int32Array(N).fill(-1),
    q = mkPQ();
  const closed = feats.springPonds.map(sp => [sp.x, sp.z, sp.edge + sp.r + 12]);
  for (let id = 0; id < N; id++) {
    const i = (id / n) | 0,
      j = id % n;
    if (i && j && i < n - 1 && j < n - 1) continue;
    if (closed.some(c => hypot(xs[j] - c[0], xs[i] - c[1]) < c[2])) continue;
    F[id] = H[id];
    q.push(id, F[id]);
  }
  while (q.size) {
    const c = q.pop(),
      i = (c / n) | 0,
      j = c % n;
    for (const [a, b] of neighbours8) {
      const y = i + a,
        x = j + b;
      if (y < 0 || x < 0 || y >= n || x >= n) continue;
      const k = y * n + x;
      if (F[k] !== Infinity) continue;
      F[k] = Math.max(H[k], F[c] + 1e-5);
      rec[k] = c;
      q.push(k, F[k]);
    }
  }
  const wet = new Uint8Array(N);
  let unreached = 0;
  for (const sp of feats.springPonds) {
    let c = cellAt(sp.x, sp.z, n, step),
      steps = 0;
    if (F[c] === Infinity) {
      unreached++;
      continue;
    }
    while (c >= 0 && steps++ < N) {
      if (F[c] > H[c] + 0.05 && !wet[c]) {
        // a hollow on the way: it fills to its lip
        const st = [c];
        wet[c] = 1;
        while (st.length) {
          const e = st.pop(),
            i = (e / n) | 0,
            j = e % n;
          for (const [a, b] of neighbours8) {
            const y = i + a,
              x = j + b;
            if (y < 0 || x < 0 || y >= n || x >= n) continue;
            const k = y * n + x;
            if (!wet[k] && F[k] > H[k] + 0.02 && Math.abs(F[k] - F[e]) < 0.05) {
              wet[k] = 1;
              st.push(k);
            }
          }
        }
      }
      c = rec[c];
    }
  }
  return { F, rec, wet, unreached };
}

// cells where water is meant to be: the river channels, the ponds' and spring ponds' basins, and the swamps
export function plannedWater({ n, N, xs, feats, corridor }) {
  const meant = new Uint8Array(N);
  for (let id = 0; id < N; id++) {
    const x = xs[id % n],
      z = xs[(id / n) | 0];
    if (
      corridor[id] ||
      feats.ponds.some(pd => pd.basin && pd.basin[id]) ||
      feats.springPonds.some(sp => (sp.basin && sp.basin[id]) || hypot(x - sp.x, z - sp.z) < sp.r * 1.6) ||
      feats.swamps.some(w => w.sdist(x, z) > -12)
    )
      meant[id] = 1;
  }
  return meant;
}

// Fills every hollow a spring's water would stand in outside the planned water, so the water runs on through it. Each
// filled cell is set to the hollow's lip plus a gentle fall (FALL per cell) towards where the water leaves, so it
// drains rather than lying flat. Returns how many cells it filled.
const FALL = 0.03;
export function drainStrayHollows(H, site) {
  const meant = plannedWater(site);
  let filled = 0;
  for (let pass = 0; pass < 4; pass++) {
    const { F, rec, wet } = springRoute({ ...site, H });
    const stray = [];
    for (let id = 0; id < site.N; id++) if (wet[id] && !meant[id]) stray.push(id);
    if (!stray.length) break;
    const inStray = new Uint8Array(site.N);
    for (const id of stray) inStray[id] = 1;
    for (const id of stray) {
      let steps = 0; // cells from here to where the water leaves the hollow
      for (let c = id; c >= 0 && inStray[c] && steps < 400; c = rec[c]) steps++;
      H[id] = Math.max(H[id], F[id] + FALL * steps);
    }
    filled += stray.length;
  }
  return filled;
}
