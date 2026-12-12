// Paths for cliff rows. The game's own cliffs (Valley's) are long, flowing lines with a point every few metres that
// turn about 2 degrees a point; a line traced off the 10 m field is neither, until it has been through here.
import { atan2, cos, hypot, sin } from "./dmath.js";
import { WALL_SPACING } from "./tuning.js";

// the same line with a point every sp metres along it; the two ends stay where they were
export function evenly(pts, sp) {
  const out = [pts[0]];
  let need = sp;
  for (let q = 1; q < pts.length; q++) {
    let [ax, az] = pts[q - 1];
    const [bx, bz] = pts[q];
    let L = hypot(bx - ax, bz - az);
    while (L >= need) {
      ax += ((bx - ax) * need) / L;
      az += ((bz - az) * need) / L;
      out.push([ax, az]);
      L -= need;
      need = sp;
    }
    need -= L;
  }
  const end = pts[pts.length - 1],
    last = out[out.length - 1];
  if (hypot(end[0] - last[0], end[1] - last[1]) > sp * 0.4 || out.length < 2) out.push(end);
  else out[out.length - 1] = end;
  return out;
}

// the line with its corners and the grid's stair-steps eased out (about 6 m of smoothing), a point every WALL_SPACING
export function smoothPath(pts, spacing = WALL_SPACING) {
  const q = evenly(pts, 4);
  for (let pass = 0; pass < 6; pass++) {
    const c = q.map(v => v.slice());
    for (let k = 1; k + 1 < q.length; k++)
      for (let a = 0; a < 2; a++) q[k][a] = (c[k - 1][a] + 2 * c[k][a] + c[k + 1][a]) / 4;
  }
  return evenly(q, spacing);
}

// how far the path turns at point k, in degrees
export function turnAt(pts, k) {
  if (k < 1 || k + 1 >= pts.length) return 0;
  const a = atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]),
    b = atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0]);
  return (Math.abs(atan2(sin(b - a), cos(b - a))) * 180) / Math.PI;
}
