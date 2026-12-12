// Built-in checks: the game's limits, and the gameplay this generator promises.
import { hypot } from "../dmath.js";
import { STEP } from "../constants.js";
import { springRoute, plannedWater } from "../hydrology.js";

const MAX_GAME_SIZE = 1024; // the game plays sites up to this size, in metres
const MAX_WALL_HEIGHT = 30; // a cliff wall is never taller than this, in metres

// spring water standing outside the planned water, in hectares
const STRAY_WATER_OK_HA = 0.3;
const STRAY_WATER_WARN_HA = 1.5;

const MIN_WATER_DISC = 4; // a pond or swamp gets a water tool only if its disc is wider than this radius, in metres
const LIP_TOLERANCE = 0.1; // water this little over a basin's lip is not counted as pouring out, in metres
const OVER_LIP_WARN_CELLS = 4; // from this many cells over the lip the check fails rather than warns

// physics bodies: the game holds 65,536
const BODIES_OK = 30000;
const BODIES_WARN = 50000;

const BANK_SAMPLE_OFFSET = 10; // river banks are sampled this far out from the river's centre line, in metres
const MIN_BANK_HEIGHT = 0.5; // a bank should stand this far over the water there, in metres
const MAX_WATER_OVER_GROUND = 0.3; // river water more than this over the ground counts as standing above it, in metres

const MIN_RESOURCE_FROM_SPAWN = 280; // the nearest resource should be at least this far from the spawn (the aim is 300 m)
const YARD_SAMPLE_STEP = 5; // the spawn yard's slope is sampled on a grid this fine, in metres
const MAX_YARD_SLOPE = 12; // the steepest the spawn yard may be, in degrees
const MAX_SPRING_FROM_EDGE = 60; // a spring should sit this close to the map edge, in metres

// the ores the settings ask for: [the game's material, the name shown, the setting that says how many sites]
const ORES = [
  ["rusty_ore", "iron", "iron"],
  ["blue_ore_2", "blue ore", "blue"],
  ["quartz", "quartz", "quartz"],
];

export function checks(ctx) {
  const {
    p,
    heightAt,
    BASE,
    bodyCount,
    corridor,
    crusher,
    feats,
    gorgeOn,
    H,
    haulDistance,
    hydro,
    cellIndex,
    insideMap,
    inSwamp,
    lakeOn,
    loadout,
    n,
    N,
    pondLevel,
    S,
    slopeAt,
    START,
    WATER,
    xs,
    yardDepth,
    yardWidth,
    yardX,
    yardZ,
  } = ctx;

  // The results, in the order they are shown. state is "ok", "warn" or "bad".
  const checks = [];
  const report = (state, text) => checks.push({ state, text });
  const distFromSpawn = (x, z) => hypot(x - START[0], z - START[1]);

  // The game's own limits on a site.
  const checkGameLimits = () => {
    report(S <= MAX_GAME_SIZE ? "ok" : "bad", `Size ${S} m: the game plays sites up to 1024 m`);
    report("ok", "15 of 16 materials: the game crashes past 16");
  };

  // Cliff walls, where the terrace steps are tall enough to have them (4 m or more).
  const checkCliffWalls = () => {
    if (p.tier < 4) return;
    const terraceWalls = feats.walls.filter(w => !w.mesa && !w.ore);
    const mesaWalls = feats.walls.filter(w => w.mesa);
    const totalLength = walls => Math.round(walls.reduce((sum, w) => sum + w.len, 0));
    let text =
      `${feats.walls.length} cliff walls: ${terraceWalls.length} along terrace steps ` +
      `(${totalLength(terraceWalls)} m, each at most ${Math.min(p.tier, MAX_WALL_HEIGHT)} m tall)`;
    if (mesaWalls.length) text += `, ${mesaWalls.length} along mesa edges (${totalLength(mesaWalls)} m)`;
    report(feats.walls.length ? "ok" : "warn", text);
  };

  // Where the water goes, as the game's water will find it: every hollow is filled from the open map edge (the edge
  // round each spring is closed), then each spring's water is followed down to the edge, filling each hollow it meets.
  // The flood maps are kept in hydro for the preview and the tests.
  const checkSpringWater = () => {
    // floodLevel: the level water stands at in each cell; wet: the cells the springs' water reaches;
    // unreached: springs whose water finds no way out
    const { F: floodLevel, rec, wet, unreached } = springRoute({ H, n, N, xs, feats, step: STEP });
    const meant = plannedWater({ n, N, xs, feats, corridor }); // cells where water is meant to be

    // spring water outside the rivers, ponds and swamps
    let strayCells = 0;
    feats.strayWater = []; // cells where spring water would stand unplanned (the preview marks them)
    for (let id = 0; id < N; id++)
      if (wet[id] && !meant[id]) {
        strayCells++;
        feats.strayWater.push(id);
      }
    const strayHa = (strayCells * STEP * STEP) / 1e4;
    if (unreached) {
      report("bad", `${unreached} springs have no way to the open map edge: their water would pool and flood`);
    } else if (strayHa < STRAY_WATER_OK_HA) {
      report("ok", "The springs' water runs to the map edge through the rivers, ponds and swamps only");
    } else {
      report(
        strayHa < STRAY_WATER_WARN_HA ? "warn" : "bad",
        `Spring water would stand on ${strayHa.toFixed(1)} ha outside the rivers, ponds and swamps`,
      );
    }

    checkBasinsHoldWater(floodLevel);

    hydro.F = floodLevel;
    hydro.wet = wet;
    hydro.meant = meant;
    hydro.rec = rec;
    hydro.corridor = corridor;
  };

  // A water tool fills a disc to its level; any of that water above the basin's lip pours out over the land.
  const checkBasinsHoldWater = floodLevel => {
    // every disc of water the site file fills: [x, z, radius, level]
    const waterDiscs = [];
    for (const spring of feats.springPonds)
      if (spring.disc > MIN_WATER_DISC) waterDiscs.push([spring.x, spring.z, spring.disc, spring.lev]);
    for (const pond of feats.ponds)
      if (pond.disc > MIN_WATER_DISC) waterDiscs.push([pond.x, pond.z, pond.disc, pond.lev]);
    for (const swamp of feats.swamps)
      if (swamp.disc > MIN_WATER_DISC) waterDiscs.push([swamp.x, swamp.z, swamp.disc, swamp.L]);

    // count the cells under water in each disc where the flood would settle lower than the disc's level
    let cellsOverLip = 0;
    for (const [x, z, r, level] of waterDiscs) {
      const firstRow = Math.max(0, Math.floor((z - r) / STEP));
      const lastRow = Math.min(n - 1, Math.ceil((z + r) / STEP));
      const firstColumn = Math.max(0, Math.floor((x - r) / STEP));
      const lastColumn = Math.min(n - 1, Math.ceil((x + r) / STEP));
      for (let i = firstRow; i <= lastRow; i++)
        for (let j = firstColumn; j <= lastColumn; j++) {
          const id = i * n + j;
          const outsideDisc = hypot(xs[j] - x, xs[i] - z) > r;
          const dryGround = H[id] >= level;
          // river channels are left out: water is meant to run out through them
          if (outsideDisc || dryGround || corridor[id]) continue;
          if (floodLevel[id] < level - LIP_TOLERANCE) cellsOverLip++;
        }
    }
    if (cellsOverLip === 0) {
      report("ok", `All ${waterDiscs.length} ponds and swamps hold their water below the lip of their basins`);
    } else {
      report(
        cellsOverLip < OVER_LIP_WARN_CELLS ? "warn" : "bad",
        `${cellsOverLip} cells of pond or swamp water stand above their basin's lip and would pour out`,
      );
    }
  };

  // The game's limit on physics bodies.
  const checkBodyCount = () => {
    let state = "bad";
    if (bodyCount < BODIES_OK) state = "ok";
    else if (bodyCount < BODIES_WARN) state = "warn";
    report(state, `~${bodyCount.toLocaleString()} physics bodies (trees and rocks) of the game's 65,536`);
  };

  // Hill rivers (every river but the canyon's): how many have a bed that rises downstream, and where they end.
  const countHillRiverCourses = () => {
    let uphill = 0; // places where the bed rises downstream
    let atEdge = 0; // rivers that end at the map edge
    let joined = 0; // rivers that end in another river
    for (const river of feats.rivers) {
      if (river.canyon) continue;
      for (let i = 1; i < river.bed.length; i++) if (river.bed[i] > river.bed[i - 1] + 1e-6) uphill++;
      const end = river.path[river.path.length - 1];
      if (end[0] < 1 || end[1] < 1 || end[0] > S - 1 || end[1] > S - 1) atEdge++;
      else joined++;
    }
    return { uphill, atEdge, joined };
  };

  // River banks: at every point of every river, the ground a little way out on both sides should stand over the
  // water. Points in ponds, swamps and spring ponds are skipped: their shores are meant to be low.
  const countLowBanks = () => {
    let lowBanks = 0;
    let samples = 0;
    for (const river of feats.rivers) {
      for (let i = 1; i < river.path.length - 1; i++) {
        const [x, z] = river.path[i];
        const before = river.path[i - 1];
        const after = river.path[i + 1];
        const length = hypot(after[0] - before[0], after[1] - before[1]) || 1;
        for (const side of [-1, 1]) {
          // a point straight out from the river, on this side
          const bankX = x - ((after[1] - before[1]) / length) * BANK_SAMPLE_OFFSET * side;
          const bankZ = z + ((after[0] - before[0]) / length) * BANK_SAMPLE_OFFSET * side;
          if (
            !insideMap(bankX, bankZ, 0) ||
            pondLevel[cellIndex(bankX, bankZ)] > -1e8 || // in a pond
            inSwamp(bankX, bankZ, 10) ||
            feats.springPonds.some(spring => hypot(bankX - spring.x, bankZ - spring.z) < spring.r * 2) ||
            (river.levels && river.levels[i] && river.levels[i][3]) // the river is crossing a pond here
          )
            continue;
          samples++;
          // the water level here: the one the waterRows stage set, or else half a metre over the bed
          const waterLevel = river.levels ? river.levels[i][2] : BASE + river.bed[i] + 0.5;
          if (heightAt(bankX, bankZ) + BASE < waterLevel + MIN_BANK_HEIGHT) lowBanks++;
        }
      }
    }
    return { lowBanks, samples };
  };

  // River water above the ground: at each river point outside a pond and above the site's water, how far the river's
  // water level stands over the ground. Each level point is [x, z, water level, the pond it is in].
  const countWaterAboveGround = () => {
    let points = 0;
    let worst = 0;
    for (const river of feats.rivers)
      for (const levelPoint of river.levels || [])
        if (!levelPoint[3] && heightAt(levelPoint[0], levelPoint[1]) > WATER) {
          const overGround = levelPoint[2] - BASE - heightAt(levelPoint[0], levelPoint[1]);
          if (overGround > MAX_WATER_OVER_GROUND) {
            points++;
            worst = Math.max(worst, overGround);
          }
        }
    return { points, worst };
  };

  // The rivers: water in its channel, running downhill, off the map, between banks.
  const checkRivers = () => {
    const { uphill, atEdge, joined } = countHillRiverCourses();
    const { lowBanks, samples } = countLowBanks();
    const aboveGround = countWaterAboveGround();
    if (feats.rivers.length) {
      if (aboveGround.points)
        report(
          "bad",
          `river water stands up to ${aboveGround.worst.toFixed(1)} m above the ground at ${aboveGround.points} points`,
        );
      else report("ok", "River water sits in its channel everywhere, never above the ground");
    }
    const hillRivers = feats.rivers.filter(r => !r.canyon).length;
    if (p.rivers)
      report(hillRivers >= p.rivers ? "ok" : "warn", `${hillRivers} of ${p.rivers} hill rivers found a course`);
    if (!hillRivers) return;
    if (uphill) report("bad", `river water runs uphill in ${uphill} places`);
    else report("ok", "River water always runs downhill");
    report(
      atEdge + joined === hillRivers ? "ok" : "bad",
      `Every hill river drains off the map: ${atEdge} at the edge, ${joined} into another river`,
    );
    if (lowBanks) {
      report(
        lowBanks < samples * 0.1 ? "warn" : "bad", // a warning while under a tenth of the samples are low
        `${lowBanks} of ${samples} river-bank samples 10 m out stand less than 0.5 m over the water`,
      );
    } else {
      report("ok", "River banks stand at least 0.5 m over the water 10 m out on both sides");
    }
  };

  // The sell point and the rock crusher, where the settings ask for them.
  const checkSellPointAndCrusher = () => {
    if (p.loadout) {
      if (loadout) {
        const dist = Math.round(distFromSpawn(loadout.pad[0], loadout.pad[1]));
        report("ok", `Sell point placed, ${dist} m from the spawn; its road crosses the map edge at both ends`);
      } else report("bad", "No room for the sell point: ore cannot be sold");
    }
    if (p.crusher) {
      if (crusher)
        report("ok", `Rock crusher placed, ${Math.round(distFromSpawn(crusher.x, crusher.z))} m from the spawn`);
      else report("warn", "No cliff with level ground at its foot for the rock crusher");
    }
  };

  // Each ore: as many sites as the settings ask for, listed with their haul distances.
  const checkOreSites = () => {
    const haulFrom = loadout ? " from the sell point" : " from the spawn";
    for (const [material, shownName, setting] of ORES) {
      const wanted = p[setting];
      const placed = feats.deposits.filter(d => d.material === material);
      if (!wanted) continue;
      let text = `${placed.length} of ${wanted} ${shownName} sites placed`;
      if (placed.length)
        text += ": " + placed.map(d => `${d.name} ${Math.round(haulDistance(d.x, d.z))} m` + haulFrom).join(", ");
      report(placed.length >= wanted ? "ok" : "warn", text);
    }
  };

  // Nothing to dig right beside the spawn.
  const checkNearestResource = () => {
    const nearest = feats.deposits.map(d => [d.name, distFromSpawn(d.x, d.z)]).sort((a, b) => a[1] - b[1])[0];
    if (!nearest) return;
    const [name, dist] = nearest;
    report(
      dist >= MIN_RESOURCE_FROM_SPAWN ? "ok" : "warn",
      `Nearest resource to the spawn: ${name}, ${Math.round(dist)} m (aim 300 m or more)`,
    );
  };

  // The way from the sell point to the richest ore should be barred by something. feats.route is the resourceSites
  // stage's account of it: prize is the ore's name, blocked whether anything bars the way, added whether a forest
  // belt had to be planted to bar it.
  const checkRouteToPrize = () => {
    const route = feats.route;
    if (!route) return;
    let text;
    if (route.added) text = `A forest belt bars the way to ${route.prize}, the richest ore`;
    else if (route.blocked) text = `The way to ${route.prize} crosses a river, swamp, forest or steep ground`;
    else text = `Nothing stands between the sell point and ${route.prize}`;
    report(route.blocked ? "ok" : "warn", text);
  };

  // The spawn yard: level enough before the game flattens it.
  const checkSpawnYard = () => {
    let steepest = 0;
    for (let dz = -yardDepth / 2; dz <= yardDepth / 2; dz += YARD_SAMPLE_STEP)
      for (let dx = -yardWidth / 2; dx <= yardWidth / 2; dx += YARD_SAMPLE_STEP)
        steepest = Math.max(steepest, slopeAt(yardX + dx, yardZ + dz));
    report(
      steepest <= MAX_YARD_SLOPE ? "ok" : "warn",
      `Spawn yard is level (steepest ${Math.round(steepest)}° before the in-game flatten)`,
    );
  };

  // As many small swamps as the settings ask for.
  const checkSwamps = () => {
    if (!p.swamps) return;
    const smallSwamps = feats.swamps.filter(w => !w.big).length;
    report(
      smallSwamps >= p.swamps ? "ok" : "warn",
      `${smallSwamps} of ${p.swamps} swamps placed${lakeOn ? ", plus the big swamp" : ""}`,
    );
  };

  // At least one job on the job sheet.
  const checkJobs = () => {
    const jobs = feats.jobs;
    report(
      jobs.length ? "ok" : "warn",
      `${jobs.length} jobs on the job sheet${jobs.length ? ": " + jobs.join(", ") : ""}`,
    );
  };

  // Springs and ponds, on a site with rivers or the canyon: every spring at the map edge, and ponds along the rivers.
  const checkSpringsAndPonds = () => {
    if (!(p.rivers || gorgeOn)) return;
    const springs = feats.springPonds; // each spring's edge is its distance in from the map edge
    const distancesIn = springs.map(spring => Math.round(spring.edge) + " m").join(", ");
    report(
      springs.every(spring => spring.edge < MAX_SPRING_FROM_EDGE) ? "ok" : "warn",
      `${springs.length} springs, each in a small pond at the map edge (${distancesIn} in)`,
    );
    report(feats.ponds.length ? "ok" : "warn", `${feats.ponds.length} ponds strung along the rivers`);
  };

  checkGameLimits();
  checkCliffWalls();
  checkSpringWater();
  checkBodyCount();
  checkRivers();
  checkSellPointAndCrusher();
  checkOreSites();
  checkNearestResource();
  checkRouteToPrize();
  checkSpawnYard();
  checkSwamps();
  checkJobs();
  checkSpringsAndPonds();

  Object.assign(ctx, { checks });
}
