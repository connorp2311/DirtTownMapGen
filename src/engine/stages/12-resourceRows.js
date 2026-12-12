// Rows for the resources the resourceSites stage placed: the crusher's pad, quarry face and machine, the blue ore
// bodies, the quartz spires and the gravel beds.
import { atan2, cos, sin } from "../dmath.js";
import { f1, f2, fbm } from "../util.js";

// An ore body is a pillar of ore: it starts this far under the ground (metres) and is this much as tall as it is wide
const ORE_BODY_ROOT_DEPTH = 8;
const ORE_BODY_HEIGHT_SHARE = 0.75;
// The first body of a deposit sits at its centre and is this much wider than the rest
const ORE_CENTRE_BODY_SCALE = 1.3;

// A blue ore deposit: a cluster of ore bodies
const BLUE_ORE = {
  bodies: 4,
  minWidth: 4, // metres, before the site's ore scale
  maxWidth: 7,
  minOutcrop: 1.0, // how far a body stands out of the ground, metres
  maxOutcrop: 2.5,
  spread: 16, // the bodies lie within this distance of the centre
};

// The crusher's yard, measured from the crusher: `across` runs along the hillside, `back` towards the hill
const CRUSHER_FLATTEN_RADIUS = 8;
const CRUSHER_GRAVEL_RADIUS = 7;
const QUARRY_FACE_WIDTH = 18;
const QUARRY_FACE_HEIGHT = 30;
const QUARRY_FACE_BACK = 12; // the face runs this far behind the crusher, give or take 3 m of wander
const QUARRY_FACE_NOISE_OFFSET = 452; // added to the site's noise seed, so the wander is the quarry's own

// The spires of a quartz outcrop: [east of centre, south of centre, height above ground, width], in metres
const QUARTZ_SPIRES = [
  [0, 0, 16, 3.4],
  [13, -8, 11, 2.8],
  [-11, 9, 9, 2.6],
  [7, 15, 7, 2.2],
  [-16, -11, 6, 2],
  [20, 10, 5, 1.8],
];
const SPIRE_ROOT_DEPTH = 12; // a spire starts this far under the ground
const SPIRE_MAX_LEAN = 1.4; // the top leans up to this far sideways, metres
// The apron of quartz gravel around the spires
const QUARTZ_APRON_RADIUS = 24;
const QUARTZ_APRON_SPACING = 2.5;
const QUARTZ_APRON_BRUSH_RADIUS = 2.2;
const QUARTZ_APRON_NOISE_OFFSET = 377; // added to the site's noise seed, plus the outcrop's number

// A gravel bed: a deep patch painted along a scribbled path
const GRAVEL_BED_POINTS = 24;
const GRAVEL_BED_HALF_WIDTH = 26; // metres, east-west
const GRAVEL_BED_HALF_DEPTH = 18; // metres, north-south
const GRAVEL_BED_BRUSH_RADIUS = 12;

export function resourceRows(ctx) {
  const {
    addRow,
    heightAt,
    BASE,
    blobFill,
    crusher,
    feats,
    worldHeightAt,
    noiseSeed,
    oreScale,
    pathPoints,
    rand,
    rnd,
    seedInt,
    sites,
  } = ctx;

  // A deposit of visible ore bodies breaking the surface: one at the centre, the rest scattered around it. Each is a
  // pillar of ore from below the ground to a little above it.
  const writeOreDeposit = (
    name,
    material,
    centreX,
    centreZ,
    { bodies, minWidth, maxWidth, minOutcrop, maxOutcrop, spread },
  ) => {
    for (let i = 0; i < bodies; i++) {
      const angle = rand(0, 2 * Math.PI);
      const distance = i ? spread * Math.sqrt(rnd()) : 0;
      const x = centreX + distance * cos(angle);
      const z = centreZ + distance * sin(angle);
      const width = rand(minWidth, maxWidth) * oreScale * (i === 0 ? ORE_CENTRE_BODY_SCALE : 1);
      const ground = worldHeightAt(x, z);
      const top = ground + rand(minOutcrop, maxOutcrop) * Math.sqrt(oreScale);
      const height = width * ORE_BODY_HEIGHT_SHARE;
      const yaw = Math.floor(rand(0, 180));
      const seed = seedInt();
      // the pillar's two ends: [x, z, y, width, height, 0, 0, 0]
      const bottom = `[${f1(x)}, ${f1(z)}, ${f2(ground - ORE_BODY_ROOT_DEPTH)}, ${f1(width)}, ${f1(height)}, 0, 0, 0]`;
      const upper = `[${f1(x)}, ${f1(z)}, ${f2(top)}, ${f1(width)}, ${f1(height)}, 0, 0, 0]`;
      addRow(
        `{ tool = "profile", kind = "pillar", layer = "base", material = "${material}", width = ${f1(width)}, height = ${f1(height)}, yaw_deg = ${yaw}, vary = 0.4, scale = 4, seed = ${seed}, points = [${bottom}, ${upper}] }`,
        "ore/" + name,
      );
    }
  };

  // The rock crusher site, as Valley has one: a level gravel pad, a quarry face cut into the hill behind it, and the
  // crusher itself.
  const writeCrusherSite = () => {
    const group = "rock crusher";
    const floorHeight = BASE + heightAt(crusher.x, crusher.z);
    // a point `across` metres along the hillside and `back` metres towards the hill from the crusher
    const yardPoint = (across, back) => [
      crusher.x + crusher.cx * across + crusher.ux * back,
      crusher.z + crusher.cz * across + crusher.uz * back,
    ];

    // the pad stops 8 m behind the crusher: the cliff row levels the rest up to the face
    const pad = [];
    for (let across = -18; across <= 18; across += 6)
      for (let back = -14; back <= 8; back += 5.5) pad.push(yardPoint(across, back));
    addRow(
      `{ tool = "flatten", x = ${f1(crusher.x)}, z = ${f1(crusher.z)}, radius = ${CRUSHER_FLATTEN_RADIUS}, hardness = 0.5, height = ${f2(floorHeight)}, weight = 1, points = ${pathPoints(pad, 1)} }`,
      group,
    );
    // gravel on every second pad point is enough to cover it
    const gravelPoints = pad.filter((point, i) => i % 2 === 0);
    addRow(
      `{ tool = "paint", material = "gravel", x = ${f1(crusher.x)}, z = ${f1(crusher.z)}, radius = ${CRUSHER_GRAVEL_RADIUS}, thickness = 0.4, hardness = 0.5, taper = true, points = ${pathPoints(gravelPoints)} }`,
      group,
    );
    feats.gravel.push({ pts: pad.filter((point, i) => i % 2 === 0), r: CRUSHER_GRAVEL_RADIUS });

    // The quarry face, as Valley's "quarry mountain": a cliff row drawn along the yard's back edge at floor height.
    // The game cuts the hill to a steep face of bare rock with a grass lip, and keeps the floor level in front of it.
    // (side "right" = the hill lies right of the path's direction, as in Valley's rows)
    const facePoints = [];
    for (let across = -40; across <= 40; across += 10) {
      const back = QUARRY_FACE_BACK + 3 * fbm(across, 0, 30, 2, noiseSeed + QUARRY_FACE_NOISE_OFFSET);
      const [x, z] = yardPoint(across, back);
      facePoints.push(`[${f2(x)}, ${f2(z)}, ${f2(floorHeight)}, ${QUARRY_FACE_WIDTH}, ${QUARRY_FACE_HEIGHT}, 0, 0, 0]`);
    }
    const faceSeed = (seedInt() % 1000) + 1;
    addRow(
      `{ tool = "profile", kind = "cliff", width = ${QUARRY_FACE_WIDTH}, height = ${QUARRY_FACE_HEIGHT}, margin = 4, side = "right", face_deg = 78, offset = -12, floor_relief = 0.6, floor_scale = 22, round = 0, rock_back_deg = 45, rock_cover = 0.5, keep_vegetation = true, relief = 2.2, relief_scale = 5, seed = ${faceSeed}, points = [${facePoints.join(", ")}] }`,
      group + "/quarry face",
    );

    // the crusher stands on the pad, turned to the uphill direction. It needs both an attachment row and a spawn row.
    const [machineX, machineZ] = yardPoint(-14, 6);
    const yawDegrees = Math.round(((atan2(crusher.ux, crusher.uz) * 180) / Math.PI) * 100) / 100;
    addRow(
      `{ tool = "attachment", name = "wheeled_crusher", x = ${f2(machineX)}, z = ${f2(machineZ)}, yaw_deg = ${yawDegrees} }`,
      group,
    );
    addRow(
      `{ tool = "spawn", machine = "wheeled_crusher", x = ${f2(machineX)}, z = ${f2(machineZ)}, yaw_deg = ${yawDegrees} }`,
      group,
    );
  };

  // A quartz outcrop: six leaning spires of quartz, tallest in the middle, standing in an apron of quartz gravel.
  const writeQuartzOutcrop = (centreX, centreZ, outcropNumber) => {
    QUARTZ_SPIRES.forEach(([dx, dz, hgt, wd], spireIndex) => {
      const x = centreX + dx;
      const z = centreZ + dz;
      const g = worldHeightAt(x, z); // the ground height under the spire
      const lean = rand(-SPIRE_MAX_LEAN, SPIRE_MAX_LEAN);
      (feats.spires = feats.spires || []).push({ x, z, g, wd, hgt });
      // the spire's spine: from under the ground, through the surface, to the top; it leans further the higher it goes
      const spine = [
        [x, z, g - SPIRE_ROOT_DEPTH],
        [x + lean * 0.4, z + lean * 0.3, g],
        [x + lean, z + lean * 0.6, g + hgt],
      ];
      const yaw = Math.floor(rand(0, 180));
      const spineText = spine
        .map(point => `[${f1(point[0])}, ${f1(point[1])}, ${f2(point[2])}, ${wd}, ${wd}, 0, 0, 0]`)
        .join(", ");
      addRow(
        `{ tool = "profile", kind = "pillar", layer = "base", material = "quartz", width = ${wd}, height = ${wd}, yaw_deg = ${yaw}, vary = 0.25, scale = 3, seed = ${spireIndex + 1}, points = [${spineText}] }`,
        "ore/quartz spires",
      );
    });

    const apron = blobFill(
      centreX,
      centreZ,
      QUARTZ_APRON_RADIUS,
      QUARTZ_APRON_SPACING,
      noiseSeed + QUARTZ_APRON_NOISE_OFFSET + outcropNumber,
    );
    addRow(
      `{ tool = "paint", material = "quartz_gravel", x = ${f1(centreX)}, z = ${f1(centreZ)}, radius = ${QUARTZ_APRON_BRUSH_RADIUS}, thickness = 0.6, hardness = 0.6, points = ${pathPoints(apron)} }`,
      "ore/quartz spires",
    );
    feats.gravel.push({ pts: apron, r: QUARTZ_APRON_BRUSH_RADIUS });
  };

  // A gravel bed: thick gravel painted along a path that circles the spot twice, each point pulled a random way in
  // towards the centre, so the bed comes out as an uneven patch.
  const writeGravelBed = spot => {
    const bedPoints = [];
    for (let k = 0; k < GRAVEL_BED_POINTS; k++) {
      const t = (k / 23) * 4 * Math.PI; // two full turns over the 24 points
      bedPoints.push([
        spot[0] + GRAVEL_BED_HALF_WIDTH * cos(t) * rand(0.2, 1),
        spot[1] + GRAVEL_BED_HALF_DEPTH * sin(t) * rand(0.2, 1),
      ]);
    }
    addRow(
      `{ tool = "paint", material = "gravel", x = ${f1(spot[0])}, z = ${f1(spot[1])}, radius = ${GRAVEL_BED_BRUSH_RADIUS}, thickness = 4, hardness = 0.5, taper = true, points = ${pathPoints(bedPoints)} }`,
      "ore/Gravel Flats",
    );
    feats.gravel.push({ pts: bedPoints, r: GRAVEL_BED_BRUSH_RADIUS });
  };

  if (crusher) writeCrusherSite();
  // blue ore: a cluster of ore bodies breaking the surface on high ground
  for (const site of sites.blue) writeOreDeposit(site.name, "blue_ore_2", site.x, site.z, BLUE_ORE);
  for (const outcrop of sites.quartz) writeQuartzOutcrop(outcrop.x, outcrop.z, outcrop.i);
  for (const spot of sites.gravel) writeGravelBed(spot);
}
