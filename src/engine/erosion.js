// Weathering by running water. The field's own drainage is worked out (every cell's way down to the map edge, and how
// much ground drains through it), then each cell is cut down towards the cell it drains to, harder the more water it
// carries: streams grade themselves into branching valleys and the ground between them is left standing as ridges.
import { mkPQ, neighbours8 } from "./hydrology.js";

const TALUS = 4.5; // m per 10 m cell: loose valley sides steeper than this (24 degrees) slump, so trees can hold them

// Every cell's way out. Hollows are crossed at their lip, so no cell is left without one. Returns rec (the cell each
// drains to, -1 on the map edge), order (edge first, each cell after the one it drains to) and acc (cells draining
// through each cell, itself included).
export function drainage(H, n) {
  const N = n * n,
    rec = new Int32Array(N).fill(-2),
    order = new Int32Array(N),
    level = new Float32Array(N),
    q = mkPQ();
  for (let id = 0; id < N; id++) {
    const i = (id / n) | 0,
      j = id % n;
    if (i && j && i < n - 1 && j < n - 1) continue;
    rec[id] = -1;
    level[id] = H[id];
    q.push(id, H[id]);
  }
  let k = 0;
  while (q.size) {
    const c = q.pop(),
      i = (c / n) | 0,
      j = c % n;
    order[k++] = c;
    for (const [a, b] of neighbours8) {
      const y = i + a,
        x = j + b;
      if (y < 0 || x < 0 || y >= n || x >= n) continue;
      const nb = y * n + x;
      if (rec[nb] !== -2) continue;
      rec[nb] = c;
      level[nb] = Math.max(H[nb], level[c] + 1e-4);
      q.push(nb, level[nb]);
    }
  }
  const acc = new Float32Array(N).fill(1);
  for (let o = N - 1; o >= 0; o--) {
    const c = order[o];
    if (rec[c] >= 0) acc[rec[c]] += acc[c];
  }
  return { rec, order, acc };
}

// how much of the cutting a cell takes: `keep` everywhere (0 = never touched), and on ground only big streams may cut
// (`streamKeep` over `keep`, the terraces) more the more water runs through
const share = (keep, streamKeep, acc, id) => {
  const big = Math.min(1, Math.max(0, (Math.sqrt(acc[id]) - 8) / 10));
  return keep[id] + (streamKeep[id] - keep[id]) * big;
};

// Cuts the field in place: each stream cuts its bed down by a depth that grows with the water it carries (up to
// maxCut metres where `full` cells or more drain through), never below the cell it runs on to; hollows on the way silt
// up to their lips, and sides too steep to stand slump. Cutting gathers the water, so a few passes settle the network.
export function erode(H, n, keep, streamKeep, { maxCut, full = 500, passes = 4 }) {
  const N = n * n,
    H0 = H.slice(),
    move = new Float32Array(N);
  for (let pass = 0; pass < passes; pass++) {
    const { rec, order, acc } = drainage(H, n);
    for (let o = 0; o < N; o++) {
      const c = order[o],
        r = rec[c],
        w = share(keep, streamKeep, acc, c);
      if (r >= 0 && H[c] <= H[r]) {
        H[c] += (H[r] + 0.02 - H[c]) * w; // a hollow: it silts up to its lip
        continue;
      }
      const depth = maxCut * Math.min(1, Math.max(0, (Math.sqrt(acc[c]) - 2) / (Math.sqrt(full) - 2))) * w,
        bed = Math.max(H0[c] - depth, r >= 0 ? H[r] + 0.02 : -Infinity);
      if (bed < H[c]) H[c] = bed;
    }
    for (let slump = 0; slump < 3; slump++) {
      move.fill(0);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const a = i * n + j;
          for (const b of [j + 1 < n ? a + 1 : -1, i + 1 < n ? a + n : -1]) {
            if (b < 0) continue;
            const over = Math.abs(H[a] - H[b]) - TALUS;
            if (over <= 0) continue;
            const t = (H[a] > H[b] ? 1 : -1) * over * 0.25;
            move[a] -= t * keep[a];
            move[b] += t * keep[b];
          }
        }
      for (let id = 0; id < N; id++) H[id] += move[id];
    }
  }
}

// Gives the streams the valleys they would have worn: a floor that widens with the water it carries, sides rising from
// it, and the ground between the streams lifted into broad divides (ridge metres at their crests). In place.
export function shapeValleys(H, n, keep, streamKeep, { minCells, sideRise, ridge, maxCut }) {
  const N = n * n,
    { acc } = drainage(H, n);
  const dist = new Float32Array(N).fill(Infinity),
    from = new Int32Array(N).fill(-1),
    done = new Uint8Array(N),
    q = mkPQ();
  for (let id = 0; id < N; id++)
    if (acc[id] >= minCells) {
      dist[id] = 0;
      from[id] = id;
      q.push(id, 0);
    }
  while (q.size) {
    const c = q.pop();
    if (done[c]) continue;
    done[c] = 1;
    const i = (c / n) | 0,
      j = c % n;
    for (const [a, b] of neighbours8) {
      const y = i + a,
        x = j + b;
      if (y < 0 || x < 0 || y >= n || x >= n) continue;
      const nb = y * n + x,
        nd = dist[c] + (a && b ? 1.414 : 1);
      if (nd < dist[nb]) {
        dist[nb] = nd;
        from[nb] = from[c];
        q.push(nb, nd);
      }
    }
  }
  for (let id = 0; id < N; id++) {
    const s = from[id];
    if (s < 0) continue;
    const d = dist[id],
      w = share(keep, streamKeep, acc, s) * Math.min(1, keep[id] + streamKeep[id]),
      floor = Math.min(3.5, 0.22 * Math.sqrt(acc[s])), // half-width of the valley floor, in cells
      target = H[s] + 0.12 * Math.min(d, floor) + sideRise * Math.max(0, d - floor);
    if (H[id] > target) H[id] -= Math.min(H[id] - target, maxCut) * w;
    const t = Math.min(1, Math.max(0, (d - 4) / 9));
    H[id] += ridge * t * t * (3 - 2 * t) * keep[id];
  }
  // the grid's own stair-steps along the valleys are eased out, where the ground was open to cutting
  const B = H.slice();
  for (let i = 1; i < n - 1; i++)
    for (let j = 1; j < n - 1; j++) {
      const id = i * n + j,
        mean =
          (4 * B[id] +
            2 * (B[id - 1] + B[id + 1] + B[id - n] + B[id + n]) +
            B[id - n - 1] +
            B[id - n + 1] +
            B[id + n - 1] +
            B[id + n + 1]) /
          16;
      H[id] += (mean - B[id]) * keep[id];
    }
  return { dist, acc };
}
