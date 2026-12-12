// The numbers that set the site's scale and the rules these sites keep, in one place, with their units. Most were
// set from the user's feedback in game (dates in dirttown-site-style); the tests read the rules from here too, so a
// rule is written down once. Settings the user can change in the app are in params.js instead.

// ---- scale (2026-12-11: "shorter hills and cliffs, more often")
export const HEIGHT_SCALE = 0.55; // all relief, times 0.6 + 0.4 x (site size / 1024 m)
export const MESA_HEIGHT = [10, 15]; // m, a mesa's main step
export const MESA_UPPER_HEIGHT = [5, 8]; // m, its upper tier
export const PEAK_RADIUS = 140; // m, a stepped peak or crater, times the map's feature scale
export const PEAK_HEIGHT = [30, 42]; // m, a stepped peak
export const TERRACE_BLUR = 40; // m, how wide a smoothing the terraces step, so each bench is a wide shelf
export const SWAMP_RADIUS = [42, 66]; // m, a small swamp, times the site size / 1024 m (at least 0.6)
export const ORE_FACE_HEIGHT = [5, 16]; // m, an iron face

// ---- resources stand well away from the spawn (2026-12-11: "the resources are too close to spawn")
export const CRUSHER_FROM_SPAWN = { min: 300, aim: 420 }; // m
export const FIRST_IRON_FROM_SPAWN = { min: 300, aim: [350, 550] }; // m
export const IRON_FROM_SPAWN = { min: 450, aim: 600 }; // m, every iron face after the first
export const BLUE_FROM_SPAWN = 500; // m
export const QUARTZ_FROM_SPAWN = 400; // m

// ---- water
export const SEDGE_DEPTH = [0.3, 1.0]; // m: ditch sedge only where the water is this deep (never on shores or shallows)

// ---- the fine roll: Valley-style in-game noise, on dry ground only
export const ROLL_HEIGHT = 2.5; // m
export const ROLL_SCALE = 40; // m
export const ROLL_CLEARANCE = 25; // m from every river, pond, swamp, spring, the yard and the sell point

// ---- roads: none but the sell point's loop
export const MAX_ROAD = 1024; // m

// ---- weathering
export const VALLEY_DEPTH = 18; // m (times the height scale): how deep the biggest streams cut their valleys
export const VALLEY_RIDGE = 8; // m (times the height scale): how far the divides between streams stand over the valleys

// ---- the range's summit
export const SUMMIT_HEIGHT = 0.4; // of the range height setting, added at the summit
export const SUMMIT_RADIUS = 0.24; // of the site's size

// ---- slope detail: a tighter in-game noise on sloping ground, well away from all water
export const CRAG_HEIGHT = 3.5; // m
export const CRAG_SCALE = 16; // m
export const CRAG_CLEARANCE = 60; // m from every river, pond, swamp, spring, the yard and the sell point
export const CRAG_MIN_SLOPE = 9; // degrees

// ---- cliff paths (Valley's own cliffs: long, a point every few metres, turning about 2 degrees a point)
export const TERRACE_RISER = 0.12; // of a step: the share of each terrace step that is the rise between benches
export const WALL_SPACING = 8; // m between a cliff path's points
export const WALL_MIN_LENGTH = 60; // m: no shorter cliff is written
export const WALL_BRIDGE = 50; // m: a cliff carries on across ground this long that does not suit it (it is levelled to)
export const WALL_LOOP_MIN = 160; // m: a cliff that closes on itself must be at least this long round (no buttes)
export const WALL_MAX_TURN = 40; // degrees at one point: a sharper bend ends the cliff there

// ---- the canyon's main wall (times the Canyon depth setting)
export const CANYON_BANK = 4; // m: the low bank beside the river, under the ledge the wall stands on
export const CANYON_WALL_HEIGHT = 30; // m, where the land stands that high over the ledge
export const CANYON_WALL_AT = 50; // m from the river to the middle of the wall, where its cliff runs

// ---- hills across the site (2026-12-11: "more hills/cliffs across the entire map")
export const HILL_SCALE = 125; // m: how far apart the hills stand on a 1024 m site

// ---- the thin swamp under the rivers (2026-12-11: "under the rivers, it should be a thin swamp")
export const RIVER_SWAMP_DEPTH = 0.2; // m of water each disc holds over the bed at its middle
export const RIVER_SWAMP_RADIUS = 5.5; // m, at least: half the channel plus 1.5 m where the channel is wider
export const RIVER_SWAMP_SPACING = 5; // m between discs: close enough that their wet stretches join into one strip
export const RIVER_SWAMP_MAX_FALL = 1.6; // m the bed may fall across a disc; steeper runs get none
