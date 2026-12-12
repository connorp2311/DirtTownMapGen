// Map size, the grid, random numbers and the local frame the range is laid out in.
import { HEIGHT_SCALE } from "../tuning.js";
import { clamp, mulberry32 } from "../util.js";
import { STEP } from "../constants.js";

const MAX_SIZE = 1024; // the game plays nothing over 1024 x 1024 m
const REFERENCE_SIZE = 1536; // the map size the feature sizes were tuned on: mapScale is 1 there
const WATER_HEIGHT = -6; // the site's water level, in metres from the base height

// FNV-1a string hash: turns a stream's name into a number
const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;
// spreads the seed's bits before it is mixed with the name's hash
const SEED_MIX = 2654435761;

export function setup(ctx) {
  const { p } = ctx;

  // ---- sizes
  const S = Math.min(p.size, MAX_SIZE);
  const mapScale = S / REFERENCE_SIZE;
  // heights shrink a little on smaller maps: to 60% of the full scale as the size goes to nothing
  const heightScale = HEIGHT_SCALE * (0.6 + (0.4 * S) / 1024);
  const BASE = p.baseH;
  const WATER = WATER_HEIGHT;

  // ---- random numbers
  // Random numbers come in named streams, one per stage and one per countable feature (mesas, iron, ...), so changing
  // one setting reshuffles only what it governs. generate() switches stream before each stage; a stage switches again
  // before each feature it places. rnd and rand always draw from the current stream.
  let stream = null;
  const useStream = name => {
    let nameHash = FNV_OFFSET;
    for (let i = 0; i < name.length; i++) nameHash = Math.imul(nameHash ^ name.charCodeAt(i), FNV_PRIME);
    stream = mulberry32(Math.imul(p.seed | 0, SEED_MIX | 0) ^ nameHash);
  };
  // a number from 0 up to 1
  const rnd = () => stream();
  // a number from a up to b
  const rand = (a, b) => a + (b - a) * rnd();
  // added to every noise layer's own number, so each site seed gets its own noise
  const noiseSeed = p.seed % 100000;

  // ---- the grid
  const n = Math.round(S / STEP) + 1;
  const N = n * n;
  const xs = new Float32Array(n);
  for (let i = 0; i < n; i++) xs[i] = i * STEP;
  // the grid cell nearest a point, as an index into the per-cell arrays
  const cellIndex = (x, z) => {
    const row = clamp(Math.round(z / STEP), 0, n - 1);
    const column = clamp(Math.round(x / STEP), 0, n - 1);
    return row * n + column;
  };

  // ---- the local frame
  // The site is laid out in a local frame (u, v), each from 0 to 1: u runs along the range and v away from it, so the
  // range lies along v = 0. p.edge says which map edge (N, S, E or W) the range stands on. toWorld turns a local
  // point into world metres, toLocal does the reverse.
  const toWorld = (u, v) => {
    if (p.edge === "N") return [u * S, v * S];
    if (p.edge === "S") return [(1 - u) * S, (1 - v) * S];
    if (p.edge === "E") return [(1 - v) * S, u * S];
    return [v * S, (1 - u) * S];
  };
  const toLocal = (x, z) => {
    const a = x / S;
    const b = z / S;
    if (p.edge === "N") return [a, b];
    if (p.edge === "S") return [1 - a, 1 - b];
    if (p.edge === "E") return [b, 1 - a];
    return [1 - b, a];
  };

  Object.assign(ctx, {
    BASE,
    cellIndex,
    heightScale,
    mapScale,
    n,
    N,
    noiseSeed,
    rand,
    rnd,
    useStream,
    S,
    toLocal,
    toWorld,
    WATER,
    xs,
  });
}
