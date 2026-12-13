// Every setting the generator takes, in the order and groups the sidebar shows them. The sidebar, the defaults, the
// presets and the headless runner all read this one list.

const pct = v => v + "%",
  m = v => v + " m";

export const GROUPS = [
  {
    title: "Site",
    open: true,
    items: [
      {
        type: "select",
        id: "preset",
        label: "Difficulty",
        options: [
          ["", "Custom"],
          ["easy", "Easy: gentle, rich"],
          ["normal", "Normal"],
          ["rugged", "Rugged: steep, wild, lean"],
        ],
        notParam: true,
      },
      {
        type: "select",
        id: "size",
        label: "Size",
        number: true,
        value: 1024,
        options: [
          [512, "512 m"],
          [768, "768 m"],
          [1024, "1024 m (largest playable)"],
        ],
      },
      {
        type: "select",
        id: "edge",
        label: "Range edge",
        value: "N",
        options: [
          ["N", "North"],
          ["E", "East"],
          ["S", "South"],
          ["W", "West"],
        ],
      },
      {
        type: "select",
        id: "season",
        label: "Season",
        value: "summer",
        options: [
          ["summer", "Summer"],
          ["spring", "Spring"],
          ["fall", "Autumn"],
          ["winter", "Winter"],
        ],
      },
    ],
  },
  {
    title: "Mountains",
    open: true,
    items: [
      { type: "range", id: "rangeH", label: "Range height", min: 0, max: 200, value: 120, fmt: m },
      { type: "range", id: "rangeD", label: "Range depth", min: 15, max: 55, value: 40, fmt: pct },
      { type: "range", id: "jag", label: "Jagged share", min: 0, max: 100, value: 15, fmt: pct },
      { type: "range", id: "tier", label: "Tier height", min: 4, max: 20, value: 8, fmt: m },
      { type: "range", id: "tiers", label: "Stepped peaks", min: 0, max: 4, value: 2 },
      { type: "range", id: "mesas", label: "Mesa field", min: 0, max: 4, value: 2 },
      { type: "range", id: "craters", label: "Craters", min: 0, max: 3, value: 1 },
    ],
  },
  {
    title: "Water & ground",
    open: true,
    items: [
      { type: "check", id: "gorge", label: "Canyon from the range to the lake", value: true },
      { type: "range", id: "gorgeD", label: "Canyon depth", min: 20, max: 160, value: 100, fmt: pct },
      { type: "check", id: "lake", label: "Big swamp (where the canyon ends)", value: true },
      { type: "range", id: "lakeS", label: "Big swamp size", min: 50, max: 160, value: 100, fmt: pct },
      { type: "range", id: "high", label: "Highland", min: 0, max: 60, value: 30, fmt: m },
      { type: "range", id: "hills", label: "Hills", min: 0, max: 40, value: 24, fmt: m },
      { type: "range", id: "rav", label: "Ravines", min: 0, max: 40, value: 20, fmt: m },
      { type: "range", id: "rough", label: "Roughness", min: 0, max: 100, value: 50, fmt: pct },
      { type: "range", id: "ero", label: "Erosion", min: 0, max: 100, value: 50, fmt: pct },
      { type: "check", id: "rockCliffs", label: "Stone cliffs (rock, not dirt)", value: true },
      { type: "range", id: "rockSlope", label: "Rock on slopes >", min: 35, max: 75, value: 55, fmt: v => v + "°" },
    ],
  },
  {
    title: "Rivers",
    open: true,
    items: [
      { type: "check", id: "canyonRiver", label: "River down the canyon", value: true },
      { type: "range", id: "swamps", label: "Swamps", min: 0, max: 4, value: 2 },
      { type: "range", id: "rivers", label: "Hill rivers", min: 0, max: 4, value: 2 },
      { type: "range", id: "riverW", label: "River width", min: 5, max: 20, value: 9, fmt: m },
      {
        type: "range",
        id: "flow",
        label: "Spring flow",
        min: 0.5,
        max: 10,
        step: 0.5,
        value: 2.5,
        fmt: v => v + " m³/s",
      },
      {
        type: "help",
        text: "Rivers run downhill from a spring to the canyon, the lake or the map edge, their water sloping with the ground.",
      },
    ],
  },
  {
    title: "Forest",
    open: true,
    items: [
      { type: "range", id: "cover", label: "Forest cover", min: 0, max: 100, value: 50, fmt: pct },
      { type: "range", id: "density", label: "Tree density", min: 10, max: 100, value: 80, fmt: pct },
      { type: "range", id: "treeline", label: "Tree line", min: 40, max: 160, value: 105, fmt: m },
      { type: "range", id: "floorRocks", label: "Floor rocks/ha", min: 0, max: 400, value: 240 },
    ],
  },
  {
    title: "Resources",
    open: true,
    items: [
      { type: "range", id: "iron", label: "Iron sites", min: 0, max: 4, value: 2 },
      { type: "range", id: "blue", label: "Blue ore sites", min: 0, max: 3, value: 1 },
      { type: "range", id: "quartz", label: "Quartz spires", min: 0, max: 3, value: 1 },
      { type: "range", id: "gravel", label: "Gravel beds", min: 0, max: 3, value: 0 },
      { type: "range", id: "oreSize", label: "Outcrop size", min: 50, max: 200, value: 100, fmt: pct },
    ],
  },
  {
    title: "Spawn & machines",
    open: false,
    items: [
      { type: "help", text: "Click the map to move the spawn yard; double-click to reset it to automatic." },
      { type: "range", id: "yard", label: "Yard size", min: 40, max: 140, value: 80, fmt: m },
      { type: "range", id: "clear", label: "Clearing", min: 5, max: 150, value: 25, fmt: v => "+" + v + " m" },
      { type: "check", id: "m_excavator", label: "Excavator", value: true },
      { type: "check", id: "m_hauler", label: "Hauler", value: true },
      { type: "check", id: "m_truck", label: "Truck", value: true },
      { type: "check", id: "m_dirtbike", label: "Dirt bike", value: true },
      { type: "check", id: "m_compactor", label: "Compactor", value: false },
      { type: "help", text: "The dozer and large loader always come with the site." },
      { type: "check", id: "crusher", label: "Rock crusher site", value: true },
      { type: "check", id: "loadout", label: "Sell point (load-out)", value: true },
      {
        type: "help",
        text: "Like Valley's: tip ore into the feeder and its two trucks carry it off and sell it. The trucks need the one short road that loops in from the map edge; the rest of the map stays roadless.",
      },
    ],
  },
  {
    title: "Advanced",
    open: false,
    items: [
      { type: "check", id: "erode", label: "Add an erosion row (disabled)", value: false },
      {
        type: "help",
        text: "A whole-site erosion row stalls loading on big maps, so it is written switched off: enable it in the editor on small sites only.",
      },
      { type: "range", id: "baseH", label: "Base height", min: 10, max: 60, value: 30, fmt: m },
    ],
  },
];

export const CONTROLS = GROUPS.flatMap(g => g.items).filter(c => c.id && !c.notParam);
export const SLIDER_IDS = CONTROLS.filter(c => c.type === "range").map(c => c.id);
const MACHINES = ["excavator", "hauler", "truck", "dirtbike", "compactor"];

// the form's values: what the sidebar edits
export function defaultValues() {
  const v = { name: "test", seed: 1234, preset: "" };
  for (const c of CONTROLS) v[c.id] = c.value;
  return v;
}

// the form's values turned into what generate() reads (the same shape the single-file page's readParams() built)
export function toParams(v, spawn = null) {
  const p = {
    seed: (parseInt(v.seed) || 0) >>> 0,
    size: +v.size,
    edge: v.edge,
    season: v.season,
    gorge: !!v.gorge,
    lake: !!v.lake,
    erode: !!v.erode,
    canyonRiver: !!v.canyonRiver,
    loadout: !!v.loadout,
    crusher: !!v.crusher,
    rockCliffs: v.rockCliffs !== false,
    name:
      String(v.name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "") || "site",
    machines: MACHINES.filter(mc => v["m_" + mc]),
    spawn,
  };
  for (const id of SLIDER_IDS) p[id] = +v[id];
  return p;
}

export const PRESETS = {
  easy: {
    rangeH: 90,
    jag: 5,
    tier: 6,
    rough: 30,
    ero: 40,
    high: 20,
    hills: 16,
    rav: 10,
    rivers: 1,
    swamps: 1,
    cover: 35,
    oreSize: 140,
    rockSlope: 62,
  },
  normal: {
    rangeH: 120,
    jag: 15,
    tier: 8,
    rough: 50,
    ero: 50,
    high: 30,
    hills: 24,
    rav: 20,
    rivers: 2,
    swamps: 2,
    cover: 50,
    oreSize: 100,
    rockSlope: 55,
  },
  rugged: {
    rangeH: 160,
    jag: 30,
    tier: 12,
    rough: 80,
    ero: 70,
    high: 45,
    hills: 34,
    rav: 35,
    rivers: 3,
    swamps: 3,
    cover: 65,
    oreSize: 75,
    rockSlope: 50,
  },
};

// a random seed and random settings, as the old ✨ Surprise button picked them
export function surprise(v) {
  const r = (a, b) => Math.round(a + Math.random() * (b - a));
  return {
    ...v,
    preset: "",
    seed: Math.floor(Math.random() * 1e6),
    rangeH: r(40, 180),
    rangeD: r(25, 50),
    jag: r(0, 70),
    tier: r(6, 12),
    tiers: r(1, 4),
    mesas: r(1, 4),
    craters: r(0, 3),
    gorgeD: r(50, 150),
    lakeS: r(70, 150),
    high: r(0, 50),
    hills: r(10, 40),
    rav: r(5, 35),
    rough: r(30, 90),
    cover: r(30, 75),
    iron: r(1, 3),
    blue: r(0, 2),
    edge: "NESW"[r(0, 3)],
    gorge: Math.random() < 0.85,
    lake: Math.random() < 0.85,
  };
}
