// The finished site: everything the preview, the export and the tests read, gathered into one object.

export function finishedSite(ctx) {
  const {
    p,
    BASE,
    bodyCount,
    checks,
    cleanSteps,
    feats,
    floorRocks,
    forestMask,
    forestCells,
    H,
    highestGround,
    lowestGround,
    hydro,
    isRock,
    jagMask,
    n,
    N,
    pondLevel,
    rangeMask,
    riverDist,
    rows,
    S,
    SLOPE,
    START,
    steppedH,
    terraceMask,
    treeCount,
    waterCells,
    WATER,
    xs,
    yardDepth,
    yardWidth,
  } = ctx;

  // The short upper-case keys are the names the renderer reads these by.
  const site = {
    checks, // the check results: { state, text } each
    hydro, // the water bookkeeping: counts from the waterLevels stage, and the flood maps from the checks stage
    PONDLV: pondLevel, // per cell: the water level of the pond that covers it, or -1e9 where there is no pond
    TERR: terraceMask, // per cell: how strongly the ground is stepped into terraces, 0 to 1
    HSTEP: steppedH, // per cell: the height the terrain stage left on stepped ground (0 elsewhere)
    CLEAN: cleanSteps, // per cell: the height of the terrace steps alone, or NaN off the terraces
    RIVD: riverDist, // per cell: the distance to the nearest river, in metres (1e9 where none is near)
    S, // the map's side, in metres
    n, // grid points along a side
    xs, // the grid coordinates, in metres
    H, // per cell: the finished height, in metres from BASE
    SLOPE, // per cell: the slope, in degrees
    FMASK: forestMask, // per cell: the kind of forest standing there, 0 for none
    JAG: jagMask, // per cell: how jagged the range is there, 0 to 1
    NORTH: rangeMask, // per cell: how far into the range the cell lies, 0 (open ground) to 1
    isRock, // (x, z) => whether bare rock is painted there
    WATER, // the site's water level, in metres from BASE
    BASE, // the world height that 0 in H stands for
    feats, // every feature placed: rivers, ponds, swamps, mesas, deposits, labels, ...
    START, // the spawn point [x, z]
    YW: yardWidth, // the spawn yard's width, in metres
    YD: yardDepth, // the spawn yard's depth, in metres
    rows, // the site file's rows, in order
    p, // the settings the site was made from
    stats: {
      rows: rows.length,
      relief: [lowestGround, highestGround], // the lowest and highest ground, in metres from BASE
      water: waterCells / N, // the share of the map under the site's water level
      forest: forestCells / N, // the share of the map under forest
      trees: treeCount, // an estimate of the trees the game will grow
      floorRocks, // an estimate of the rocks the game lays on the forest floor
      bodies: bodyCount, // trees, floor rocks and oaks together: the physics bodies the game will hold
    },
  };
  return site;
}
