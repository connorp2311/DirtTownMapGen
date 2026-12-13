// The 2D map, drawn from the recipe rows the game will get (see preview.js): the ground with the rows that reshape it,
// standing water from the water_level and swamp rows, forest from the tree brushes, cliffs from the cliff rows, paint
// from the paint rows. Only the rivers come from the generator itself: in game their water arrives when the springs
// fill the channels at load, and no row describes it. Cells where the checks found unplanned standing water are red.
import { clamp, lerp } from "./util.js";
import { previewRows, groundFromRows } from "./preview.js";
import { rowsOf } from "./rows.js";

export const LEGEND = [
  ["#3c6a3a", "pine"],
  ["#5d7c4a", "birch"],
  ["#97ad6b", "meadow"],
  ["#7a5f45", "bare steep soil"],
  ["#9a948c", "cliff"],
  ["#4a7fb0", "water"],
  ["#f08a3a", "ore"],
  ["#d8423a", "stray water"],
  ["#fff", "spawn"],
];
const PAINT = {
  gravel: [190, 178, 150],
  quartz_gravel: [228, 226, 218],
  rusty_ore: [176, 96, 52],
  rock: [150, 144, 136],
};
const ORE = { rusty_ore: "#f08a3a", blue_ore_2: "#5aa9ff", quartz: "#f2f2f2", gravel: "#c9b48a", rock: "#b9b2a8" };

// visits every grid cell within r of (x, z): f(id, d) with d the distance over r
function disc(m, st, x, z, r, f) {
  for (let i = Math.max(0, Math.floor((z - r) / st)); i <= Math.min(m - 1, Math.ceil((z + r) / st)); i++)
    for (let j = Math.max(0, Math.floor((x - r) / st)); j <= Math.min(m - 1, Math.ceil((x + r) / st)); j++) {
      const d = Math.hypot(j * st - x, i * st - z) / r;
      if (d <= 1) f(i * m + j, d);
    }
}
const pointsOf = r => (r.points && r.points.length ? r.points : [[r.x, r.z]]);

export function render(g, canvas, opts = {}) {
  const ctx = canvas.getContext("2d");
  const { S } = g,
    R = previewRows(g),
    base = g.BASE || 0;
  const { m, st, hg } = groundFromRows(g, R, S / 256);
  const N = m * m;

  // standing water: each water_level or swamp row fills its disc up to its height
  const water = new Float32Array(N).fill(-Infinity);
  for (const r of R)
    if ((r.tool === "water_level" || r.tool === "swamp") && r.radius > 0)
      for (const q of pointsOf(r))
        disc(m, st, q[0], q[1], r.radius, id => {
          if (r.height > water[id]) water[id] = r.height;
        });
  // forest: the tree brushes' strength, less the thinning, per species
  const pine = new Float32Array(N),
    birch = new Float32Array(N);
  for (const r of R) {
    if (r.tool !== "tree_brush" && r.tool !== "tree_thin" && r.tool !== "tree") continue;
    const kinds = [].concat(r.kinds ?? r.species ?? "pine");
    const into = kinds.includes("pine") ? pine : birch,
      sgn = r.tool === "tree_thin" ? -1 : 1,
      s = r.tool === "tree" ? 1 : (r.strength ?? 0.5),
      rad = r.tool === "tree" ? 3 : r.radius;
    for (const q of pointsOf(r)) disc(m, st, q[0], q[1], rad, (id, d) => (into[id] += sgn * s * (1 - d * d)));
  }
  // paint: gravel pads, quartz gravel, ore seams
  const paint = new Array(N);
  for (const r of R)
    if (r.tool === "paint" && PAINT[r.material])
      for (const q of pointsOf(r)) disc(m, st, q[0], q[1], r.radius, id => (paint[id] = PAINT[r.material]));

  // the hillshade, coloured by what covers each cell
  const img = new ImageData(m, m),
    px = img.data,
    az = (315 * Math.PI) / 180,
    alt = (40 * Math.PI) / 180,
    W0 = g.WATER + base;
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const id = i * m + j,
        h = hg[id];
      const gx = (hg[i * m + Math.min(m - 1, j + 1)] - hg[i * m + Math.max(0, j - 1)]) / (2 * st),
        gz = (hg[Math.min(m - 1, i + 1) * m + j] - hg[Math.max(0, i - 1) * m + j]) / (2 * st);
      const sl = Math.atan(Math.hypot(gx, gz)),
        asp = Math.atan2(-gz, gx),
        shade = clamp(Math.sin(alt) * Math.cos(sl) + Math.cos(alt) * Math.sin(sl) * Math.cos(az - asp), 0, 1);
      let c;
      if (water[id] > h + 0.05) {
        const dd = clamp((water[id] - h) / 4, 0, 1);
        c = [74 - 25 * dd, 127 - 30 * dd, 176 - 20 * dd];
      } else {
        const t = clamp((h - W0) / 170, 0, 1);
        c = [lerp(151, 205, t), lerp(173, 196, t), lerp(107, 172, t)];
        if ((sl * 180) / Math.PI > 38) c = [122, 95, 69]; // steep ground with no cliff row: bare soil in game
        if (paint[id]) c = paint[id];
        else if (pine[id] > 0.35) c = [52, 92, 52];
        else if (birch[id] > 0.35) c = [86, 118, 68];
        c = c.map(v => v * (0.38 + 0.75 * shade));
      }
      px[id * 4] = c[0];
      px[id * 4 + 1] = c[1];
      px[id * 4 + 2] = c[2];
      px[id * 4 + 3] = 255;
    }
  const tmp = document.createElement("canvas");
  tmp.width = tmp.height = m;
  tmp.getContext("2d").putImageData(img, 0, 0);
  const W = canvas.width,
    sc = W / S;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, W, W);
  ctx.drawImage(tmp, 0, 0, W, W);
  const path = (pts, close) => {
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q[0] * sc, q[1] * sc) : ctx.moveTo(q[0] * sc, q[1] * sc)));
    if (close) ctx.closePath();
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // rivers: where the springs' water will run (the generator's routing; no row draws it)
  for (const rv of g.feats.rivers || []) {
    path(rv.path);
    ctx.strokeStyle = "rgba(20,40,70,.55)";
    ctx.lineWidth = Math.max(3, g.p.riverW * sc + 2.5);
    ctx.stroke();
    ctx.strokeStyle = "#5b95c9";
    ctx.lineWidth = Math.max(2, g.p.riverW * sc);
    ctx.stroke();
  }
  // springs
  for (const r of R)
    if (r.tool === "spring") {
      ctx.beginPath();
      ctx.arc(r.x * sc, r.z * sc, 4, 0, 2 * Math.PI);
      ctx.fillStyle = "#bfe3ff";
      ctx.fill();
    }
  // cliff rows: a grey band along each path, the colour of its rock (ore faces in their ore's colour)
  for (const r of R)
    if (r.tool === "profile" && r.kind === "cliff" && r.points?.length > 1) {
      path(r.points);
      ctx.strokeStyle = "rgba(0,0,0,.45)";
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.strokeStyle = r.rock_material ? ORE[r.rock_material] || "#9a948c" : "#9a948c";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  // ore bodies (pillar profiles)
  for (const r of R)
    if (r.tool === "profile" && r.kind === "pillar" && r.points?.length) {
      const q = r.points[r.points.length - 1];
      ctx.beginPath();
      ctx.arc(q[0] * sc, q[1] * sc, Math.max(1.5, ((r.width || 3) / 2) * sc), 0, 2 * Math.PI);
      ctx.fillStyle = ORE[r.material] || "#ccc";
      ctx.fill();
    }
  // stray water the checks found
  if (g.feats.strayWater?.length) {
    ctx.fillStyle = "#d8423a";
    const n = g.n,
      cs = (S / (n - 1)) * sc;
    for (const id of g.feats.strayWater) ctx.fillRect((id % n) * cs - cs / 2, Math.floor(id / n) * cs - cs / 2, cs, cs);
  }
  // sell point road (from the road rows)
  for (const r of rowsRoads(g)) {
    path(r);
    ctx.strokeStyle = "rgba(0,0,0,.5)";
    ctx.lineWidth = Math.max(3.5, 6 * sc + 2);
    ctx.stroke();
    ctx.strokeStyle = "#e8d9a8";
    ctx.lineWidth = Math.max(2, 6 * sc);
    ctx.stroke();
  }
  const LO = g.feats.loadout;
  if (LO) {
    ctx.fillStyle = "#ffd34d";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(LO.feeder[0] * sc, LO.feeder[1] * sc, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    // the tipping platform and its ramp
    ctx.fillStyle = "rgba(205,195,170,.9)";
    ctx.lineWidth = 1;
    for (const outline of LO.platform.outlines) {
      ctx.beginPath();
      outline.forEach(([x, z], k) => (k ? ctx.lineTo(x * sc, z * sc) : ctx.moveTo(x * sc, z * sc)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  // yard
  const [SX, SZ] = g.START;
  ctx.fillStyle = "rgba(205,195,170,.9)";
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.fillRect((SX - g.YW / 2) * sc, (SZ - g.YD / 2) * sc, g.YW * sc, g.YD * sc);
  ctx.strokeRect((SX - g.YW / 2) * sc, (SZ - g.YD / 2) * sc, g.YW * sc, g.YD * sc);
  // deposits
  for (const dep of g.feats.deposits) {
    ctx.beginPath();
    ctx.arc(dep.x * sc, dep.z * sc, Math.max(8, dep.r * sc), 0, 2 * Math.PI);
    ctx.strokeStyle = ORE[dep.material] || "#f08a3a";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  if (opts.labels !== false) {
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    const label = (t, x, z, col = "#fff") => {
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "rgba(0,0,0,.7)";
      ctx.strokeText(t, x, z);
      ctx.fillStyle = col;
      ctx.fillText(t, x, z);
    };
    for (const l of g.feats.labels) label(l.text, l.x * sc, l.z * sc, "#f3efe6");
    for (const dep of g.feats.deposits)
      label(dep.name, dep.x * sc, dep.z * sc - Math.max(8, dep.r * sc) - 5, ORE[dep.material]);
    label("Spawn", SX * sc, (SZ - g.YD / 2) * sc - 6, "#fff");
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.beginPath();
    ctx.arc(W - 28, 28, 16, 0, 2 * Math.PI);
    ctx.fill();
    label("N", W - 28, 33, "#fff");
  }
}

// the sell point's road as polylines: the road row's own points, then each node_extend segment
function rowsRoads(g) {
  const out = [];
  for (const r of rowsOf(g))
    if (r.tool === "road") out.push(r.points);
    else if (r.tool === "node_extend") out.push([r.at, r.to]);
  return out;
}
