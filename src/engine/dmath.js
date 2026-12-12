// Deterministic maths. Math.sin, cos, exp, log, atan2 and the rest may return different last bits in different
// JavaScript engines (Node and the browser really do differ), and the generator amplifies a last-bit difference into
// a different site. These versions use only + - * / and sqrt, which every engine rounds the same way, so a seed gives
// the same site everywhere. The polynomials are fdlibm's; accuracy is within a unit or two in the last place.
// The generator must use these, never Math's own (test/determinism.test.js checks the engine source for it).

const F64 = new Float64Array(1),
  U32 = new Uint32Array(F64.buffer); // little-endian: U32[1] is the high word

// 2^k for an integer k in the normal range, exactly
function pow2(k) {
  U32[0] = 0;
  U32[1] = (k + 1023) << 20;
  return F64[0];
}

// ---- sin, cos, tan
const PIO2_1 = 1.5707963267341256, // first 33 bits of pi/2
  PIO2_1T = 6.077100506506192e-11, // pi/2 - PIO2_1
  INVPIO2 = 6.366197723675814e-1;
const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11;

function kSin(x) {
  const z = x * x,
    v = z * x,
    r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x + v * (S1 + z * r);
}
function kCos(x) {
  const z = x * x,
    r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6))))),
    hz = 0.5 * z,
    w = 1 - hz;
  return w + (1 - w - hz + z * r);
}
// x = n * pi/2 + y, |y| <= pi/4 (good to well past the angles a site uses)
function reduce(x) {
  const n = Math.round(x * INVPIO2);
  return [n & 3, x - n * PIO2_1 - n * PIO2_1T];
}
export function sin(x) {
  if (!isFinite(x)) return NaN;
  if (Math.abs(x) < 0.7853981633974483) return kSin(x);
  const [q, y] = reduce(x);
  return q === 0 ? kSin(y) : q === 1 ? kCos(y) : q === 2 ? -kSin(y) : -kCos(y);
}
export function cos(x) {
  if (!isFinite(x)) return NaN;
  if (Math.abs(x) < 0.7853981633974483) return kCos(x);
  const [q, y] = reduce(x);
  return q === 0 ? kCos(y) : q === 1 ? -kSin(y) : q === 2 ? -kCos(y) : kSin(y);
}
export const tan = x => sin(x) / cos(x);

// ---- atan, atan2, asin, acos
const ATANHI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.5707963267948966],
  ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.123233995736766e-17],
  AT = [
    3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1,
    9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
    4.97687799461593236017e-2, -3.6531572744216915527e-2, 1.62858201153657823623e-2,
  ];
export function atan(x) {
  if (x !== x) return NaN;
  const neg = x < 0;
  let a = Math.abs(x),
    id;
  if (a > 1e17) return neg ? -ATANHI[3] : ATANHI[3];
  if (a < 0.4375) id = -1;
  else if (a < 0.6875) ((id = 0), (a = (2 * a - 1) / (2 + a)));
  else if (a < 1.1875) ((id = 1), (a = (a - 1) / (a + 1)));
  else if (a < 2.4375) ((id = 2), (a = (a - 1.5) / (1 + 1.5 * a)));
  else ((id = 3), (a = -1 / a));
  const z = a * a,
    w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10]))))),
    s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  const r = id < 0 ? a - a * (s1 + s2) : ATANHI[id] - (a * (s1 + s2) - ATANLO[id] - a);
  return neg ? -r : r;
}
export function atan2(y, x) {
  if (x !== x || y !== y) return NaN;
  if (x === 0 && y === 0) return 0;
  if (x === 0) return y > 0 ? Math.PI / 2 : -Math.PI / 2;
  const t = atan(Math.abs(y / x));
  if (x > 0) return y < 0 || Object.is(y, -0) ? -t : t;
  return y < 0 || Object.is(y, -0) ? -(Math.PI - t) : Math.PI - t;
}
export const asin = x => atan2(x, Math.sqrt((1 - x) * (1 + x)));
export const acos = x => atan2(Math.sqrt((1 - x) * (1 + x)), x);

// ---- exp, log, pow
const LN2HI = 6.9314718036912381649e-1,
  LN2LO = 1.90821492927058770002e-10,
  INVLN2 = 1.442695040888963387;
const P1 = 1.66666666666666019037e-1,
  P2 = -2.77777777770155933842e-3,
  P3 = 6.61375632143793436117e-5,
  P4 = -1.6533902205465251539e-6,
  P5 = 4.13813679705723846039e-8;
export function exp(x) {
  if (x !== x) return NaN;
  if (x > 709.78) return Infinity;
  if (x < -745) return 0;
  const k = Math.round(x * INVLN2),
    hi = x - k * LN2HI,
    lo = k * LN2LO,
    r = hi - lo,
    t = r * r,
    c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5)))),
    y = 1 - (lo - (r * c) / (2 - c) - hi);
  // split the scale so that neither factor leaves the normal range
  return k > 1000 || k < -1000 ? y * pow2(k >> 1) * pow2(k - (k >> 1)) : y * pow2(k);
}
const LG1 = 6.66666666666673513e-1,
  LG2 = 3.999999999940941908e-1,
  LG3 = 2.857142874366239149e-1,
  LG4 = 2.222219843214978396e-1,
  LG5 = 1.818357216161805012e-1,
  LG6 = 1.531383769920937332e-1,
  LG7 = 1.479819860511658591e-1;
export function log(x) {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) ((x *= 18014398509481984), (k = -54)); // subnormal: scale by 2^54
  F64[0] = x;
  let hx = U32[1];
  k += (hx >>> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000; // normalise the mantissa into [sqrt(2)/2, sqrt(2))
  U32[1] = hx | (i ^ 0x3ff00000);
  k += i >>> 20;
  const f = F64[0] - 1,
    s = f / (2 + f),
    z = s * s,
    w = z * z,
    t1 = w * (LG2 + w * (LG4 + w * LG6)),
    t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7))),
    R = t2 + t1,
    hfsq = 0.5 * f * f;
  return k * LN2HI - (hfsq - (s * (hfsq + R) + k * LN2LO) - f);
}
export function pow(x, y) {
  if (y === 0) return 1;
  if (Number.isInteger(y) && Math.abs(y) <= 64) {
    // exact repeated squaring for small whole powers
    let r = 1,
      b = x,
      e = Math.abs(y);
    while (e) {
      if (e & 1) r *= b;
      b *= b;
      e >>= 1;
    }
    return y < 0 ? 1 / r : r;
  }
  if (x > 0) return exp(y * log(x));
  if (x === 0) return y > 0 ? 0 : Infinity;
  return NaN;
}

// ---- hypot: plain sqrt of the sum of squares (Math.hypot's scaling is engine-specific)
export function hypot(a, b, c) {
  return c === undefined ? Math.sqrt(a * a + b * b) : Math.sqrt(a * a + b * b + c * c);
}
