// Reads a site .toml as the game or the generator wrote it: one recipe row per line between `recipe = [` and `]`,
// then the site's tables. The text is kept line by line, so the export changes only the lines it means to.
import { parseRow } from "../rows.js";

export function importSite(text) {
  const lines = text.split("\n");
  const first = lines.findIndex(l => /^recipe\s*=\s*\[/.test(l));
  if (first < 0) throw new Error("no recipe in this file: is it a Dirt Town site?");
  let last = first + 1;
  while (last < lines.length && lines[last].trim() !== "]") last++;

  // rows: { line, row }, line being the index into `lines`
  const rows = [];
  let unread = 0;
  for (let i = first + 1; i < last; i++) {
    const t = lines[i].trim().replace(/,$/, "");
    if (!t.startsWith("{")) continue;
    try {
      rows.push({ line: i, row: parseRow(t) });
    } catch {
      unread++;
    }
  }

  const tail = lines.slice(last).join("\n");
  const num = (re, fallback) => {
    const m = re.exec(tail);
    return m ? Number(m[1]) : fallback;
  };
  const cells = num(/^cells\s*=\s*([-\d.]+)/m, 1024),
    cellSize = num(/^cell_size\s*=\s*([-\d.]+)/m, 0.25);

  // the field: the last site_set row wins, else the [field] table
  const fieldRow = rows.findLast(r => r.row.tool === "site_set" && r.row.kind === "field")?.row;
  const field = {
    spacing: fieldRow?.spacing ?? num(/^spacing\s*=\s*([-\d.]+)/m, 10),
    height: fieldRow?.height ?? num(/^height\s*=\s*([-\d.]+)/m, 0),
  };

  // the site's rectangle in metres: [x0, z0, x1, z1]
  const rectRow = rows.findLast(r => r.row.tool === "site_rect")?.row;
  const side = cells * cellSize;
  const rect = rectRow?.rect ?? [0, 0, side, side];

  const name = /^name\s*=\s*"([^"]*)"/m.exec(text)?.[1] ?? "site";
  return { name, lines, recipe: { first, last }, rows, unread, field, rect, cellSize };
}

// The site's text with a water bake: the water_bake row added after the last site_set row at the top (as Valley has
// it), and the given rows dropped. `drop(row)` says which rows the bake replaces.
// Valley's swamp row, laid over the whole site (radius 0) where the bake stands water: the wet bed, the sedge in the
// shallows and the scrub along the shore. It follows the bake, so it takes no level of its own.
function shoreRow(site) {
  const x = (site.rect[0] + site.rect[2]) / 2,
    z = (site.rect[1] + site.rect[3]) / 2;
  return (
    `  { tool = "swamp", x = ${x}, z = ${z}, radius = 0, hardness = 0.5, height = 0, material = "topsoil", basin = 0, ` +
    `shore = 1, bed = 0.5, density = 0.5, tussock_radius = 0.5, tussock_height = 0.45, tussock_fraction = 0.06, ` +
    `sedge = "ditch", sedge_depth = 0.15, rim = "scrub", baked = true, reach = 2, min_depth = 0.03, seed = 1 },`
  );
}

// `shore` adds the swamp row that grows the shore along the baked water, last in the recipe so it lies over the
// finished ground; a site that already has a baked swamp row keeps its own.
export function withBake(site, waterFile, drop = () => false, shore = true) {
  const out = site.lines.slice();
  const gone = new Set();
  const removed = {}; // what kind of row -> how many were dropped
  for (const { line, row } of site.rows) {
    const oldBake = row.tool === "site_set" && row.kind === "water_bake";
    if (!oldBake && !drop(row)) continue;
    gone.add(line);
    const kind = row.tool === "site_set" ? `site_set ${row.kind}` : row.tool;
    removed[kind] = (removed[kind] || 0) + 1;
  }
  // after the last of the leading site_rect / site_set rows
  let at = site.recipe.first;
  for (const { line, row } of site.rows) {
    if (row.tool !== "site_rect" && row.tool !== "site_set") break;
    at = line;
  }
  const bakeRow = `  { tool = "site_set", kind = "water_bake", text = "${waterFile}" },`;
  const addShore = shore && !site.rows.some(r => r.row.tool === "swamp" && r.row.baked && !r.row.disabled);
  const res = [];
  out.forEach((l, i) => {
    if (!gone.has(i)) res.push(l);
    if (i === at) res.push(bakeRow);
    if (i === site.recipe.last - 1 && addShore) res.push(shoreRow(site));
  });
  // the change to the recipe, for showing: [{ sign: "-" or "+", count, what }]
  const changes = Object.entries(removed).map(([what, count]) => ({ sign: "-", count, what }));
  changes.push({ sign: "+", count: 1, what: `site_set water_bake ("${waterFile}")` });
  if (addShore) changes.push({ sign: "+", count: 1, what: "swamp, baked: sedge and scrub along the baked water" });
  return { text: res.join("\n"), dropped: gone.size, shore: addShore, changes };
}
