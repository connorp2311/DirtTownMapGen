// The rows for the machines parked in the yard, for the sell point (its pad, road, feeder and trucks), and for the jobs.
import { atan2 } from "../dmath.js";
import { f1, f2, f4 } from "../util.js";

// Where everything stands in the spawn yard: [metres east of the yard's centre, metres south of it, yaw in degrees],
// for a yard YARD_REFERENCE_WIDTH wide; the spots spread out with a bigger yard. The player starts just south of the
// centre, facing north. The heavy machines line the east side facing in, the hooklift and its tippers the west side,
// and the truck with the forward station stand by the player.
const YARD_REFERENCE_WIDTH = 80;
const YARD_REFERENCE_DEPTH = 56;
const YARD_MIN_SCALE = 0.8; // in a small yard the spots close up no further than this, or the machines would touch
const YARD_SPOTS = {
  excavator: [22, -20.5, -50],
  compactor: [27, -14, -90],
  dozer: [27, -7.5, -90],
  large_loader: [27, -0.9, -90],
  hauler: [24, 4.5, -90],
  forward_station: [-12, 2.7, -28],
  truck: [-13.2, 11.5, 12],
  dirtbike: [-17.2, 14, -24],
  hooklift: [-34.6, 9, 98],
  tippers: [
    [-35, 3.6, 108],
    [-35, -0.4, 108],
    [-35, -4.4, 108],
  ],
  screener: [-30.8, -17.8, 85],
  // side by side, as the game's own sites stack them
  pipes: [
    [31, -19, 180],
    [34, -19, 180],
    [37, -19, 180],
  ],
};

// The sell point's flat pad, in the load-out's own frame (metres across, metres in from the map edge). It is sampled
// every PAD_POINT_SPACING metres; its far end is PAD_FAR_END metres in.
const PAD_ACROSS_FROM = -20;
const PAD_ACROSS_TO = 38;
const PAD_FAR_END = 98;
const PAD_POINT_SPACING = 6;
const APPROACH_POINT_SPACING = 2; // m between the flatten points along the approach
const PAD_GRASS_RADIUS = 40; // m of grass round the pad
const PLATFORM_GROUND_REACH = 24; // m round the platform and its ramp that are flattened to the pad's level

const LOADOUT_ROAD_ID = "edit:0";
const SELL_POINT_GROUP = "sell point"; // the row group of every sell point row

const ORE_TONNES = { ironstone: 50, azurite: 30 };
const SPIRES_TO_BLOW = 3; // the quartz job takes the tallest few spires
const SPIRE_BOX_MARGIN = 4; // m added to a spire's width for its job area
const SWAMP_BOX_SCALE = 2.6; // the drain job's area, in swamp radii

// The compass angle, in degrees to two decimals, of a direction [dx, dz].
function yawDegrees(direction) {
  return Math.round(((atan2(direction[0], direction[1]) * 180) / Math.PI) * 100) / 100;
}

export function machineAndJobRows(ctx) {
  const {
    p,
    addRow,
    BASE,
    crusher,
    feats,
    insideMap,
    loadout,
    loadoutApproach,
    pathPoints,
    yardDepth,
    yardWidth,
    yardX,
    yardZ,
  } = ctx;

  // A spot from YARD_SPOTS as a place on the map: "x = ..., z = ..., yaw_deg = ...".
  const yardScaleX = Math.max(YARD_MIN_SCALE, yardWidth / YARD_REFERENCE_WIDTH);
  const yardScaleZ = Math.max(YARD_MIN_SCALE, yardDepth / YARD_REFERENCE_DEPTH);
  const yardSpot = ([east, south, yaw]) => ({ x: yardX + east * yardScaleX, z: yardZ + south * yardScaleZ, yaw });
  const placed = spot => `x = ${f1(spot.x)}, z = ${f1(spot.z)}, yaw_deg = ${spot.yaw}`;

  // Park the player's machines and lay out their attachments in the yard. A machine the player drives takes a machine
  // row. An attachment takes an attachment row; the tippers and the screener also take a spawn row, as the game's own
  // sites give them. The dozer and the large loader always come with a site and are written into its own sections of
  // the file, so only their places are kept here.
  function addYardMachines() {
    const wanted = name => p.machines.includes(name);
    const machineRow = name =>
      addRow(`{ tool = "machine", name = "${name}", ${placed(yardSpot(YARD_SPOTS[name]))} }`, "machines");
    const attachmentRow = (name, spot) =>
      addRow(`{ tool = "attachment", name = "${name}", ${placed(spot)} }`, "machines");
    // the game names the second machine of a kind name_2, the third name_3
    const spawnRow = (name, number, spot) =>
      addRow(`{ tool = "spawn", machine = "${number ? `${name}_${number + 1}` : name}", ${placed(spot)} }`, "machines");

    for (const name of ["excavator", "hauler", "truck", "dirtbike", "compactor"]) if (wanted(name)) machineRow(name);
    if (wanted("hooklift")) {
      machineRow("hooklift");
      YARD_SPOTS.tippers.map(yardSpot).forEach((spot, i) => {
        attachmentRow("tipper", spot);
        spawnRow("tipper", i, spot);
      });
    }
    if (wanted("forward_station")) attachmentRow("forward_station", yardSpot(YARD_SPOTS.forward_station));
    if (wanted("pipes")) YARD_SPOTS.pipes.map(yardSpot).forEach(spot => attachmentRow("pipe", spot));
    if (wanted("screener")) {
      const spot = yardSpot(YARD_SPOTS.screener);
      attachmentRow("screener", spot);
      spawnRow("screener", 0, spot);
    }
    feats.yard = { dozer: yardSpot(YARD_SPOTS.dozer), largeLoader: yardSpot(YARD_SPOTS.large_loader) };
  }

  // Flatten the pad the feeder and the loop road stand on, to the pad's level.
  function addPadFlatten() {
    const padPoints = [];
    for (let across = PAD_ACROSS_FROM; across <= PAD_ACROSS_TO; across += PAD_POINT_SPACING)
      for (let along = loadoutApproach; along <= PAD_FAR_END; along += PAD_POINT_SPACING)
        padPoints.push(loadout.w(across, along));
    const pointsOnMap = padPoints.filter(point => insideMap(point[0], point[1], 1));
    addRow(
      `{ tool = "flatten", x = ${f1(loadout.pad[0])}, z = ${f1(loadout.pad[1])}, radius = 8, hardness = 0.6, height = ${f2(BASE + loadout.padLevel)}, weight = 1, points = ${pathPoints(
        pointsOnMap,
        1,
      )} }`,
      SELL_POINT_GROUP,
    );
  }

  // Flatten the approach from the map edge to the pad as one even ramp: a sloped plane through its middle, rising
  // (or falling) from the edge's level to the pad's.
  function addApproachRamp() {
    const gradient = (loadout.padLevel - loadout.edgeLevel) / loadoutApproach;
    const middle = loadout.w(0, loadoutApproach / 2);
    const approachPoints = [];
    for (let along = 0; along <= loadoutApproach; along += APPROACH_POINT_SPACING)
      approachPoints.push(loadout.w(0, along));
    const pointsOnMap = approachPoints.filter(point => insideMap(point[0], point[1], 0));
    addRow(
      `{ tool = "flatten", x = ${f1(middle[0])}, z = ${f1(middle[1])}, radius = 8, hardness = 0.6, height = ${f2(BASE + (loadout.padLevel + loadout.edgeLevel) / 2)}, weight = 1, slope_x = ${f4(gradient * loadout.D[0])}, slope_z = ${f4(gradient * loadout.D[1])}, points = ${pathPoints(
        pointsOnMap,
        1,
      )} }`,
      SELL_POINT_GROUP,
    );
  }

  // Put grass round the pad.
  function addPadGrass() {
    addRow(
      `{ tool = "vegetation", kinds = ["grass"], x = ${f1(loadout.pad[0])}, z = ${f1(loadout.pad[1])}, radius = ${PAD_GRASS_RADIUS}, hardness = 1, points = [[${f1(loadout.pad[0])}, ${f1(loadout.pad[1])}, 0]] }`,
      SELL_POINT_GROUP,
    );
  }

  // Lay the paved one-way road: the first segment makes the road, each further point extends it, then the road's
  // settings and its wear are set.
  function addLoadoutRoad() {
    const road = loadout.road;
    const id = LOADOUT_ROAD_ID;
    addRow(
      `{ tool = "road", id = "${id}", layers = "paved", grade = false, width = 6, margin = 6, smooth = 20, firm = false, points = [[${f2(road[0][0])}, ${f2(road[0][1])}], [${f2(road[1][0])}, ${f2(road[1][1])}]] }`,
      SELL_POINT_GROUP,
    );
    for (let i = 2; i < road.length; i++)
      addRow(
        `{ tool = "node_extend", id = "${id}", at = [${f2(road[i - 1][0])}, ${f2(road[i - 1][1])}], to = [${f2(road[i][0])}, ${f2(road[i][1])}] }`,
        SELL_POINT_GROUP,
      );
    addRow(
      `{ tool = "road_set", id = "${id}", layers = "paved", width = 6, margin = 6, smooth = 20, firm = false, grade = false, ditch = true, strips = [{ kind = "shoulder" }, { kind = "lane", way = "forward", width = 4.5 }, { kind = "shoulder" }] }`,
      SELL_POINT_GROUP,
    );
    addRow(`{ tool = "road_wear_set", id = "${id}", wear = 1 }`, SELL_POINT_GROUP);
  }

  // Place the feeder and the load-out's two trucks. The feeder faces back across the load-out, the trucks face in
  // along it. Each truck gets a machine row and a spawn row that puts a tipper on it. The player can drive none of
  // them.
  function addFeederAndTrucks() {
    const feederYaw = yawDegrees([-loadout.Rv[0], -loadout.Rv[1]]);
    addRow(
      `{ tool = "machine", name = "feeder", x = ${f2(loadout.feeder[0])}, z = ${f2(loadout.feeder[1])}, yaw_deg = ${feederYaw}, locked = "The load-out runs itself" }`,
      SELL_POINT_GROUP,
    );
    const truckYaw = yawDegrees(loadout.D);
    loadout.trucks.forEach(truck =>
      addRow(
        `{ tool = "machine", name = "hooklift", x = ${f2(truck[0])}, z = ${f2(truck[1])}, yaw_deg = ${truckYaw}, locked = "The load-out's truck" }`,
        SELL_POINT_GROUP,
      ),
    );
    loadout.trucks.forEach((truck, i) => {
      const spawnName = i === 0 ? "hooklift" : "hooklift_2";
      addRow(
        `{ tool = "spawn", machine = "${spawnName}", x = ${f2(truck[0])}, z = ${f2(truck[1])}, yaw_deg = ${truckYaw}, carried = "tipper" }`,
        SELL_POINT_GROUP,
      );
    });
  }

  // Flatten the ground the tipping platform and its ramp stand on, to the pad's level.
  function addPlatformFlatten() {
    const [centreX, centreZ] = loadout.platform.ground;
    const groundPoints = [];
    for (let dx = -PLATFORM_GROUND_REACH; dx <= PLATFORM_GROUND_REACH; dx += PAD_POINT_SPACING)
      for (let dz = -PLATFORM_GROUND_REACH; dz <= PLATFORM_GROUND_REACH; dz += PAD_POINT_SPACING)
        groundPoints.push([centreX + dx, centreZ + dz]);
    const pointsOnMap = groundPoints.filter(point => insideMap(point[0], point[1], 1));
    addRow(
      `{ tool = "flatten", x = ${f1(centreX)}, z = ${f1(centreZ)}, radius = 8, hardness = 0.6, height = ${f2(BASE + loadout.padLevel)}, weight = 1, points = ${pathPoints(
        pointsOnMap,
        1,
      )} }`,
      SELL_POINT_GROUP,
    );
  }

  // Build the tipping platform beside the feeder: a firm gravel block, and a ramp up to it that rises towards the map
  // edge. Both are turned with the load-out; a load-out on the south edge needs no turn.
  function addTippingPlatform() {
    const { at, size, rampAt, rampSize, height } = loadout.platform;
    const yaw = yawDegrees([-loadout.D[0], -loadout.D[1]]);
    const turned = yaw === 0 ? "" : `yaw_deg = ${yaw}, `;
    addRow(
      `{ tool = "block", material = "gravel", at = [${f2(at[0])}, ${f2(at[1])}], sx = ${size[0]}, sz = ${size[1]}, ${turned}height = ${height}, firm = true, layer = "top" }`,
      SELL_POINT_GROUP,
    );
    addRow(
      `{ tool = "ramp", material = "gravel", at = [${f2(rampAt[0])}, ${f2(rampAt[1])}], sx = ${rampSize[0]}, sz = ${rampSize[1]}, ${turned}height = ${height}, firm = true, layer = "top" }`,
      SELL_POINT_GROUP,
    );
  }

  // The sell point's rows, laid out as Valley lays its load-out, and its label on the preview.
  function addSellPoint() {
    addPadFlatten();
    addPlatformFlatten();
    addApproachRamp();
    addPadGrass();
    addLoadoutRoad();
    addFeederAndTrucks();
    addTippingPlatform();
    feats.labels.push({
      text: "Sell point",
      x: loadout.pad[0],
      z: loadout.pad[1],
    });
  }

  // The jobs. Each job is a mission with one or more tasks; a job's tasks are written before its mission row.
  // Missions are numbered in the order they are added, tasks are numbered across all missions. The first mission is
  // the site's default one, so its rows carry no mission number and it stays tracked.
  let nextTaskNumber = 0;
  let missionNumber = 0;

  function addTask(mission, body) {
    const missionField = mission ? `mission = ${mission}, ` : "";
    addRow(`{ tool = "task_add", ${missionField}id = "task:${nextTaskNumber++}", ${body} }`, "jobs");
  }

  function addMission(mission, title, brief, done = "") {
    const missionField = mission ? `mission = ${mission}, ` : "";
    const untracked = mission ? ", tracked = false" : "";
    addRow(
      `{ tool = "mission_set", ${missionField}kind = "mission", title = "${title}", brief = "${brief}", done = "${done}"${untracked} }`,
      "jobs",
    );
    feats.jobs.push(title);
  }

  // Ore: sell some of each ore the site has. Needs a sell point and at least one deposit.
  function addOreJob() {
    const ironDeposits = feats.deposits.filter(deposit => deposit.material === "rusty_ore");
    const azuriteDeposits = feats.deposits.filter(deposit => deposit.material === "blue_ore_2");
    const hasIron = ironDeposits.length > 0;
    const hasAzurite = azuriteDeposits.length > 0;
    if (!loadout || !(hasIron || hasAzurite)) return;

    if (hasIron)
      addTask(
        missionNumber,
        `kind = "sold", name = "ironstone", sheet = "Sell ironstone, {}", bill = "Ironstone sold", material = "rusty_ore", tonnes = ${ORE_TONNES.ironstone}`,
      );
    if (hasAzurite)
      addTask(
        missionNumber,
        `kind = "sold", name = "azurite", sheet = "Sell azurite, {}", bill = "Azurite sold", material = "blue_ore_2", tonnes = ${ORE_TONNES.azurite}`,
      );

    // The brief says where each ore is, then what to do with it.
    let whereTheOreIs = "";
    if (hasIron)
      whereTheOreIs += `Ironstone shows in the cliff at ${ironDeposits.map(deposit => deposit.name).join(" and ")}`;
    if (hasIron && hasAzurite) whereTheOreIs += "; ";
    if (hasAzurite) whereTheOreIs += `the rich azurite sits up on ${azuriteDeposits[0].name}`;
    addMission(
      missionNumber,
      "Ore",
      `${whereTheOreIs}. Build a way to them and haul the ore to the sell point: tip it into the feeder and its trucks take it away.`,
      "The ore is on the road.",
    );
    missionNumber++;
  }

  // Quartz: blow up the tallest spires, one task each.
  function addQuartzJob() {
    const tallestSpires = (feats.spires || [])
      .slice()
      .sort((a, b) => b.hgt - a.hgt)
      .slice(0, SPIRES_TO_BLOW);
    if (!tallestSpires.length) return;

    tallestSpires.forEach((spire, k) => {
      const boxSide = f1(spire.wd * 2 + SPIRE_BOX_MARGIN);
      addTask(
        missionNumber,
        `kind = "blown", name = "Spire ${k + 1}", sheet = "Spire ${k + 1}, {}", x = ${f1(spire.x)}, z = ${f1(spire.z)}, sx = ${boxSide}, sz = ${boxSide}, yaw_deg = 0, material = "quartz", height = ${f2(spire.g)}, share = 0.9`,
      );
    });
    addMission(
      missionNumber,
      "Quartz",
      `Blow up the ${tallestSpires.length} tallest quartz spires with drill, dynamite and detonator. A spire is done once nine tenths of what stands above the ground are gone.`,
    );
    missionNumber++;
  }

  // Crusher: crush some rock, if the site has a crusher.
  function addCrusherJob() {
    if (!crusher) return;
    addTask(
      missionNumber,
      `kind = "crush", name = "rock", sheet = "Crush rock, {}", bill = "Rock crushed", tonnes = 30`,
    );
    addMission(missionNumber, "Crusher", "Feed the crusher at the quarry and crush 30 t of rock into gravel.");
    missionNumber++;
  }

  // Swamp: drain the first small swamp. It has to be a small one: the big swamp has the canyon river running in.
  function addSwampJob() {
    const smallSwamp = feats.swamps.find(swamp => !swamp.big);
    if (!smallSwamp) return;
    const boxSide = f1(smallSwamp.r * SWAMP_BOX_SCALE);
    addTask(
      missionNumber,
      `kind = "drain", name = "swamp", sheet = "Drain the swamp, {}", x = ${f1(smallSwamp.x)}, z = ${f1(smallSwamp.z)}, sx = ${boxSide}, sz = ${boxSide}, yaw_deg = 0, depth = 0.1, share = 0.75`,
    );
    addMission(
      missionNumber,
      "Swamp",
      "Drain the swamp. It is drained once three quarters of the ground its water stood on are dry.",
    );
    missionNumber++;
  }

  // the sell point first: its two hooklifts take the names hooklift and hooklift_2, the yard's comes after them
  if (loadout) addSellPoint();
  addYardMachines();

  feats.jobs = [];
  addOreJob();
  addQuartzJob();
  addCrusherJob();
  addSwampJob();
}
