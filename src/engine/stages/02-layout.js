// Where the big features go: the range, highland, canyon, big swamp, mesas, stepped peaks and craters.
import { MESA_HEIGHT, MESA_UPPER_HEIGHT, PEAK_RADIUS, PEAK_HEIGHT, SUMMIT_HEIGHT, SUMMIT_RADIUS } from "../tuning.js";
import { cos, hypot, sin } from "../dmath.js";
import { clamp, catmull, lerp, fbm, ridged } from "../util.js";

// All positions here are in world metres unless they are called local: local points are (u, v) from 0 to 1, with u
// along the range and v the distance out from it (see toWorld and toLocal in the setup stage).

// the canyon
const CANYON_CONTROL_SPANS = 6; // the canyon's course is drawn through this many spans between its head and its end
const CANYON_POINTS_PER_SPAN = 30; // path points the curve gets for each span

// the spawn, when the site has a sell point: it stands this far in from the far map edge
const SELL_PAD_FROM_EDGE = 74; // the sell point's pad stands this far in from the edge, in metres
const SPAWN_FROM_SELL_PAD = 60; // open ground between the pad and the near side of the spawn yard, in metres

// room kept clear round each feature when placing (metres, before scaling)
const CANYON_CLEARANCE = 50;
const BIG_SWAMP_CLEARANCE = 230;
const SPAWN_CLEARANCE = 180;
const PLACE_TRIES = 400;

// mesas
const MESA_CLAIM_RADIUS = 150; // the room a mesa claims when it is placed
const MESA_FIELD_RADIUS = 140; // the radius of the noise field its outline is cut from
const MESA_FEATURE_RADIUS = 160; // the radius later stages treat the mesa as having
const MESA_TOP_SPACING = 45; // flat tops picked out on a mesa stand at least this far apart
const MESA_TOP_RADIUS = 18;

const CRATER_RADIUS = 100;
const BUTTE_CLAIM_RADIUS = 100;

// The distance along a path from its first point to each of its points.
function distancesAlong(path) {
  const dist = [0];
  for (let i = 1; i < path.length; i++)
    dist.push(dist[i - 1] + hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return dist;
}

export function layout(ctx) {
  const { p, mapScale, rand, rnd, S, toLocal, toWorld, useStream, WATER } = ctx;

  // Every feature placed on the site is recorded in feats, here and by later stages.
  // gravel: every stroke of gravel painted ({ pts, r }); the vegetationRows stage keeps all plants off them
  // clearings: discs the forest keeps out of ({ x, z, r }); later stages add to it as they place things
  const feats = { tiers: [], craters: [], mesas: [], deposits: [], labels: [], clearings: [], gravel: [] };
  const lakeOn = p.lake; // whether the site has the big swamp
  const gorgeOn = p.gorge; // whether the site has the canyon

  // ---- the big swamp: at the far side of the site, to the left or the right
  const lakeSide = rnd() < 0.5 ? 0.25 : 0.75; // its local u: a quarter of the way in from one side or the other
  const lakeCentre = toWorld(lakeSide + rand(-0.08, 0.08), rand(0.78, 0.86));
  const lakeScale = (p.lakeS / 100) * Math.max(0.55, mapScale);
  const bigSwampLevel = WATER + 2.5; // the big swamp's level, above the site's water

  // ---- the canyon: from the range's edge of the map down to the big swamp (or to the far edge on its side)
  const traceCanyon = () => {
    const head = [rand(0.2, 0.8), rand(0.02, 0.035)]; // from the map edge: its spring pond sits there
    const end = lakeOn ? toLocal(...lakeCentre) : [lakeSide, 1.0];
    // control points in the local frame: a straight line from head to end, each point between them nudged aside
    const controlPoints = [head];
    for (let i = 1; i < CANYON_CONTROL_SPANS; i++) {
      const t = i / CANYON_CONTROL_SPANS;
      controlPoints.push([lerp(head[0], end[0], t) + rand(-0.09, 0.09), lerp(head[1], end[1], t) + rand(-0.03, 0.03)]);
    }
    controlPoints.push(end);
    const path = catmull(
      controlPoints.map(c => toWorld(c[0], c[1])),
      CANYON_POINTS_PER_SPAN,
    );
    // meanders: waves along the path, a long one and a short one
    const meanderPhase = rand(0, 6);
    for (let i = 0; i < path.length; i++) {
      path[i][0] += 42 * mapScale * sin(i / 16 + meanderPhase) + 15 * mapScale * sin(i / 5.3);
      path[i][1] += 30 * mapScale * cos(i / 13 + meanderPhase);
    }
    return path;
  };
  const canyonPath = gorgeOn ? traceCanyon() : [];
  const canyonPathDist = distancesAlong(canyonPath); // how far along the canyon each of its points is
  const canyonLength = canyonPathDist[canyonPathDist.length - 1] || 1;
  const distToCanyonPath = (x, z) => {
    let best = 1e9;
    for (const point of canyonPath) {
      const d = hypot(x - point[0], z - point[1]);
      if (d < best) best = d;
    }
    return best;
  };

  // ---- the highland: round a point 42% of the way down the canyon, or the middle of the map without one
  const highlandCentre = gorgeOn ? canyonPath[Math.floor(canyonPath.length * 0.42)].slice() : toWorld(0.5, 0.5);

  // ---- the spawn: near the far edge, where the sell point goes, on the other side from the big swamp
  const pickSpawn = () => {
    const u = 1 - lakeSide + rand(-0.06, 0.06);
    // with a sell point, the spawn yard stands just inside it; half the yard's size is added to reach the yard's middle
    const v = p.loadout
      ? 1 - (SELL_PAD_FROM_EDGE + p.yard * 0.5 + SPAWN_FROM_SELL_PAD + rand(-10, 15)) / S
      : rand(0.68, 0.78);
    return toWorld(u, v);
  };
  const START_AUTO = pickSpawn();

  // ---- finding room for the mesas, peaks and craters
  // the spots claimed so far: [x, z, radius]
  const taken = [];
  // whether a disc of radius r at (x, z) is on the map and clear of the canyon, the big swamp, the spawn and every
  // spot already taken
  const free = (x, z, r) => {
    const edgeMargin = r * 0.6; // a feature may hang a little over the map edge
    if (x < edgeMargin || z < edgeMargin || x > S - edgeMargin || z > S - edgeMargin) return false;
    if (gorgeOn && distToCanyonPath(x, z) < r + CANYON_CLEARANCE * mapScale) return false;
    if (lakeOn && hypot(x - lakeCentre[0], z - lakeCentre[1]) < r + BIG_SWAMP_CLEARANCE * lakeScale) return false;
    if (hypot(x - START_AUTO[0], z - START_AUTO[1]) < r + SPAWN_CLEARANCE * Math.max(mapScale, 0.5)) return false;
    for (const spot of taken) if (hypot(x - spot[0], z - spot[1]) < r + spot[2]) return false;
    return true;
  };
  // Tries random points between vMin and vMax out from the range until one is free for a disc of radius r. Claims it
  // and returns [x, z], or null if no try found room.
  const place = (r, vMin, vMax, tries = PLACE_TRIES) => {
    for (let i = 0; i < tries; i++) {
      const [x, z] = toWorld(rand(0.06, 0.94), rand(vMin, vMax));
      if (free(x, z, r)) {
        taken.push([x, z, r]);
        return [x, z];
      }
    }
    return null;
  };
  // features are smaller on small maps, but never under 55% of full size
  const featureScale = clamp(mapScale, 0.55, 1);
  // the local v where the range ends and the open ground begins
  const rangeFront = p.rangeD / 100;
  // how far out from the range a point stands: 0 at the range front, 1 at the far side of the site
  const fromRange = point => {
    if (p.rangeH > 0) return clamp((toLocal(point[0], point[1])[1] - rangeFront) / 0.45, 0, 1);
    return 0.5;
  };

  // ---- the steps: each places one kind of feature, drawing from a random stream of its own

  // Mesas. Each is an eroded tableland: a warped noise field cut off flat, so the outline has arms, bays and notches.
  const placeMesas = () => {
    useStream("mesas");
    for (let i = 0; i < p.mesas; i++) {
      const centre = place(MESA_CLAIM_RADIUS, 0.2, 0.85);
      if (!centre) continue;
      const mesaSeed = Math.floor(rand(1, 9999));
      // the field the mesa is cut from: the ground is mesa where this is above 0. It is -1 well outside the mesa.
      const outline = (x, z) => {
        const d = hypot(x - centre[0], z - centre[1]) / MESA_FIELD_RADIUS; // 0 at the centre, 1 at the field's rim
        if (d > 1.2) return -1;
        const warpedX = x + 50 * fbm(x, z, 130, 2, mesaSeed);
        const warpedZ = z + 50 * fbm(x, z, 130, 2, mesaSeed + 3);
        return (
          fbm(warpedX, warpedZ, 75, 4, mesaSeed + 7) +
          0.13 -
          0.5 * d * d +
          0.05 * ridged(x, z, 45, 2, mesaSeed + 11) -
          0.025
        );
      };
      // flat tops worth a label, a deposit or a grove: well inside the outline and apart
      const blobs = [];
      for (let z = centre[1] - MESA_FIELD_RADIUS; z <= centre[1] + MESA_FIELD_RADIUS; z += 12)
        for (let x = centre[0] - MESA_FIELD_RADIUS; x <= centre[0] + MESA_FIELD_RADIUS; x += 12) {
          const wellInside = outline(x, z) > 0.1;
          if (wellInside && blobs.every(o => hypot(x - o.x, z - o.z) > MESA_TOP_SPACING))
            blobs.push({ x, z, r: MESA_TOP_RADIUS });
        }
      feats.mesas.push({
        x: centre[0],
        z: centre[1],
        r: MESA_FEATURE_RADIUS,
        blobs,
        v: outline,
        h: rand(...MESA_HEIGHT) * lerp(1.15, 0.8, fromRange(centre)), // lower the further out from the range
        h2: rand(...MESA_UPPER_HEIGHT), // the height of the upper level
      });
    }
  };

  // Stepped peaks: outliers of the range, each joined to it by a spur where the range is near enough.
  const placeSteppedPeaks = () => {
    useStream("stepped peaks");
    for (let i = 0; i < p.tiers; i++) {
      const centre = place(PEAK_RADIUS * featureScale, 0.25, 0.8);
      if (!centre) continue;
      const peak = {
        x: centre[0],
        z: centre[1],
        r: PEAK_RADIUS * featureScale,
        h: rand(...PEAK_HEIGHT) * lerp(1.1, 0.7, fromRange(centre)), // outliers of the range: lower the further out they stand
        step: p.tier + 1,
      };
      // a spur joins the peak to the range: a ridge that wanders back to the range front, sagging to a saddle between
      const [peakU, peakV] = toLocal(centre[0], centre[1]);
      if (p.rangeH > 0 && peakV > rangeFront - 0.05) {
        const spurEnd = [clamp(peakU + rand(-0.1, 0.1), 0.05, 0.95), rangeFront - 0.14]; // inside the range
        const spurMiddle = [lerp(peakU, spurEnd[0], 0.5) + rand(-0.07, 0.07), lerp(peakV, spurEnd[1], 0.5)];
        peak.spur = catmull(
          [[peakU, peakV], spurMiddle, spurEnd].map(point => toWorld(point[0], point[1])),
          12,
        );
        peak.spurW = rand(50, 70) * featureScale; // the spur's width
      }
      feats.tiers.push(peak);
    }
  };

  // Craters, each with its rim breached on one side.
  const placeCraters = () => {
    useStream("craters");
    for (let i = 0; i < p.craters; i++) {
      const centre = place(PEAK_RADIUS * featureScale, 0.45, 0.92);
      if (centre)
        feats.craters.push({
          x: centre[0],
          z: centre[1],
          r: CRATER_RADIUS * featureScale,
          breach: rand(0, 2 * Math.PI), // the direction the breach faces
        });
    }
  };

  // There are no buttes any more. The spot a butte claimed and the two draws it took stay, so every seed keeps its
  // layout.
  const keepButteDraws = () => {
    const centre = place(BUTTE_CLAIM_RADIUS, 0.35, 0.9);
    if (centre) {
      rand(0, 1);
      rand(0, 1);
    }
  };

  // The range's summit: one peak that stands over the rest of the range, in view from the spawn across the site.
  const placeSummit = () => {
    useStream("summit");
    if (p.rangeH > 0) {
      // level with the spawn along the range (give or take), kept off the ends, and well back inside the range
      const spawnU = toLocal(...START_AUTO)[0];
      const [x, z] = toWorld(clamp(spawnU + rand(-0.15, 0.15), 0.18, 0.82), rangeFront * 0.3);
      feats.summit = { x, z, r: SUMMIT_RADIUS * S, h: SUMMIT_HEIGHT * p.rangeH };
    }
  };

  placeMesas();
  placeSteppedPeaks();
  placeCraters();
  keepButteDraws();
  placeSummit();

  Object.assign(ctx, {
    bigSwampLevel,
    distToCanyonPath,
    feats,
    featureScale,
    gorgeOn,
    highlandCentre,
    lakeCentre,
    lakeOn,
    lakeScale,
    canyonPath,
    canyonLength,
    canyonPathDist,
    START_AUTO,
  });
}
