// Bake a site's water from the game's own settle file: read the .toml and the .settle, and give back the .water
// blocks and the site's text with the bake row in it. The water is the game's, on the game's ground (settle.js);
// nothing here works the water out. The ground rebuilt from the rows (ground.js) is only for the pictures.
import { importSite, withBake } from "./importSite.js";
import { buildGround } from "./ground.js";
import { startWater } from "./water.js";
import { packWater, readWater } from "./format.js";
import { readSettle, settleToBlocks, settleOnGround } from "./settle.js";

export { readSettle, importSite, buildGround, packWater, readWater };

// text: the site's .toml. settle: what readSettle read from the .settle file the game wrote for this site.
// waterFile: the name the bake row gives, e.g. "mysite.water": the game looks for it beside the .toml.
// shore: add the swamp row that grows sedge and scrub along the baked water (default true).
// The bake always replaces the site's water_level and settle rows: kept, they would lay water twice and run it again.
export function bakeFromSettle(text, settle, waterFile, shore = true) {
  const site = importSite(text);
  // a settle file of another size is another site's (only square sites are checked: the file holds one side)
  const wide = site.rect[2] - site.rect[0],
    deep = site.rect[3] - site.rect[1],
    side = Math.round(wide / settle.cellSize);
  if (wide === deep && settle.cells !== side)
    throw new Error(
      `this settle file is of a ${settle.cells * settle.cellSize} m site and the .toml is ${side * settle.cellSize} m: ` +
        "pick the settle file the game wrote for this site",
    );
  const packed = settleToBlocks(settle, { origin: [site.rect[0], site.rect[1]] });
  const ground = buildGround(site, 1);
  const out = withBake(
    site,
    waterFile,
    r => r.tool === "water_level" || (r.tool === "site_set" && r.kind === "settle"),
    shore,
  );
  return {
    site,
    ground, // for the pictures only: the water's heights come from the settle file's own ground
    before: startWater(
      ground,
      site.rows.map(r => r.row),
    ), // the water the site starts with as it stands
    surf: settleOnGround(settle, ground), // the baked water on the picture's grid
    raw: packed.raw, // the blocks, to compress and hand to packWater
    blocks: packed.blocks,
    toml: out.text,
    changes: out.changes, // what the bake changes in the recipe
    stats: {
      springs: site.rows.filter(r => r.row.tool === "spring").length,
      wetArea: packed.wetCells * settle.cellSize * settle.cellSize,
      blocks: packed.blocks,
      wetCells: packed.wetCells,
      rowsDropped: out.dropped,
      shoreAdded: out.shore,
      rowsUnread: site.unread,
    },
  };
}
