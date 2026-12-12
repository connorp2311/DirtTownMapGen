// A copy of a generated site holding only data (numbers, strings, arrays, typed arrays, plain objects), so it can be
// sent from the worker to the page. The generator keeps helper functions on some features (a swamp's outline test, a
// mesa's shape); the views never call them, so they are left out.
export function toPlain(v, seen = new Map()) {
  if (v === null || typeof v !== "object") return typeof v === "function" ? undefined : v;
  if (ArrayBuffer.isView(v)) return v;
  if (seen.has(v)) return seen.get(v);
  if (Array.isArray(v)) {
    const out = [];
    seen.set(v, out);
    for (const x of v) out.push(toPlain(x, seen));
    return out;
  }
  const out = {};
  seen.set(v, out);
  for (const [k, x] of Object.entries(v)) if (typeof x !== "function") out[k] = toPlain(x, seen);
  return out;
}
