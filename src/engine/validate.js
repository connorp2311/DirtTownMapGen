// Checks every row against what the game accepts and against the rules these sites keep. Returns checks in the same
// form as the built-in ones: { state: "ok" | "warn" | "bad", text }. "bad" means the game would crash, refuse the
// site, or the site breaks a rule the user set.
import { rowsOf } from "./rows.js";
import { hypot } from "./dmath.js";
import { MAX_ROAD } from "./tuning.js";
import {
  VEGETATION,
  TREES,
  SITE_MATERIALS,
  MACHINES,
  TOOLS,
  MAX_MATERIALS,
  MAX_BODIES,
  MAX_PLAY_SIZE,
} from "./game.js";

const machineOk = name => MACHINES.includes(name.replace(/_\d+$/, ""));
const len = pts => pts.slice(1).reduce((s, q, i) => s + hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);

export function validate(site) {
  const rows = rowsOf(site);
  const problems = new Map(); // text -> { state, count, example }
  const flag = (state, text, row) => {
    const e = problems.get(text) || { state, count: 0, example: row };
    e.count++;
    problems.set(text, e);
  };
  const vegs = (row, list, what) => {
    for (const k of [].concat(list ?? []))
      if (!VEGETATION.includes(k)) flag("bad", `${what} names unknown vegetation "${k}"`, row);
  };
  let roadLen = 0;

  for (const r of rows) {
    const t = r.tool;
    if (!TOOLS.includes(t)) flag("bad", `unknown row tool "${t}"`, r);
    if (t === "vegetation" || t === "vegetation_thin") vegs(r, r.kinds, t);
    if (t === "swamp") {
      vegs(r, r.sedge, "swamp sedge");
      vegs(r, r.rim, "swamp rim");
      if (r.baked) flag("bad", "swamp row is baked: a player site cannot bake water", r);
    }
    if (t === "forest_floor")
      for (const k of ["scrub", "scrub_on"]) if (typeof r[k] === "string") vegs(r, r[k], "forest_floor " + k);
    if (t === "tree" && !TREES.includes(r.species)) flag("bad", `unknown tree species "${r.species}"`, r);
    if (t === "tree_brush" || t === "tree_thin")
      for (const k of [].concat(r.kinds ?? []))
        if (!TREES.includes(k)) flag("bad", `${t} names unknown tree "${k}"`, r);
    for (const key of ["material", "rock_material"])
      if (typeof r[key] === "string" && t !== "task_add" && !SITE_MATERIALS.includes(r[key]))
        flag("bad", `${t} uses material "${r[key]}", which is not in the site's material table`, r);
    if (t === "task_add" && r.material && !SITE_MATERIALS.includes(r.material))
      flag("bad", `job asks for material "${r.material}", which the site does not have`, r);
    if ((t === "machine" || t === "attachment") && !machineOk(r.name)) flag("bad", `unknown machine "${r.name}"`, r);
    if (t === "spawn" && !machineOk(r.machine)) flag("bad", `spawn of unknown machine "${r.machine}"`, r);
    if (t === "site_set" && (r.kind === "water" || r.kind === "water_bake"))
      flag("bad", `site_set kind = "${r.kind}": floods the map or needs a bake a player site cannot have`, r);
    if (t === "road" || t === "node_extend") {
      if (r.group !== "sell point")
        flag("bad", "a road outside the sell point loop: the player builds every other road", r);
      roadLen += t === "road" ? len(r.points) : hypot(r.to[0] - r.at[0], r.to[1] - r.at[1]);
    }
    if (typeof r.radius === "number" && !(r.radius >= 0)) flag("bad", `${t} row with a bad radius`, r);
    for (const [k, v] of Object.entries(r))
      if (typeof v === "number" && !isFinite(v)) flag("bad", `${t} row has ${k} = ${v}`, r);
  }

  const out = [];
  for (const [text, e] of problems)
    out.push({ state: e.state, text: `${text}${e.count > 1 ? ` (${e.count} rows)` : ""}`, example: e.example });
  const checks = [
    [SITE_MATERIALS.length <= MAX_MATERIALS, `${SITE_MATERIALS.length} of at most ${MAX_MATERIALS} site materials`],
    [site.S <= MAX_PLAY_SIZE, `${site.S} m site: the game plays up to ${MAX_PLAY_SIZE} m`],
    [roadLen <= MAX_ROAD, `${Math.round(roadLen)} m of road, all of it the sell point's loop (at most ${MAX_ROAD} m)`],
    [
      site.stats.bodies < MAX_BODIES * 0.76,
      `~${site.stats.bodies.toLocaleString()} physics bodies, well under ${MAX_BODIES.toLocaleString()}`,
    ],
  ];
  for (const [ok, text] of checks) out.push({ state: ok ? "ok" : "bad", text });
  if (!problems.size)
    out.push({
      state: "ok",
      text: `All ${rows.length.toLocaleString()} rows name only tools, plants, trees, materials and machines the game knows`,
    });
  return out;
}
