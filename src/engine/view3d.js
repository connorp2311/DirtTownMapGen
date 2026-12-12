// Moved verbatim from the original single-file generator (mapgen/index.html); keep behaviour identical.
import { mulberry32, clamp, sstep, lerp, terrace, vnoise, fbm, ridged, catmull, f1, f2, f4 } from "./util.js";
import { STEP } from "./generate.js";
import { heightSampler, groundFromRows, previewRows } from "./preview.js";

// ============================================================ 3D view, drawn the way the game draws its sites
// The colours, light and air below are the game's own (materials.toml, vegetation.toml, trees.toml, look.toml):
// every surface has a shade, a colour and a light tone, and the light picks one of the three (toon bands), with ink
// outlines, cloud shadows and haze toward a blue sky. The scene is built from the recipe rows the game reads.
export const GAME = {
  mat: {
    sand: [
      [0.53, 0.44, 0.31],
      [0.88, 0.78, 0.51],
      [0.98, 0.9, 0.67],
    ],
    gravel: [
      [0.29, 0.32, 0.38],
      [0.56, 0.56, 0.55],
      [0.74, 0.73, 0.7],
    ],
    clay: [
      [0.31, 0.21, 0.22],
      [0.59, 0.38, 0.28],
      [0.77, 0.54, 0.38],
    ],
    asphalt: [
      [0.19, 0.2, 0.23],
      [0.36, 0.35, 0.34],
      [0.49, 0.48, 0.46],
    ],
    ice: [
      [0.45, 0.6, 0.78],
      [0.8, 0.9, 0.97],
      [0.96, 0.99, 1.0],
    ],
    snow: [
      [0.62, 0.68, 0.78],
      [0.93, 0.95, 0.98],
      [0.99, 1.0, 1.0],
    ],
    rock: [
      [0.36, 0.36, 0.4],
      [0.6, 0.58, 0.55],
      [0.78, 0.76, 0.72],
    ],
    roadmix: [
      [0.25, 0.22, 0.22],
      [0.47, 0.41, 0.35],
      [0.61, 0.54, 0.46],
    ],
    concrete: [
      [0.4, 0.41, 0.44],
      [0.66, 0.66, 0.64],
      [0.82, 0.81, 0.78],
    ],
    duff: [
      [0.2, 0.13, 0.11],
      [0.36, 0.25, 0.17],
      [0.34, 0.26, 0.18],
    ],
    topsoil: [
      [0.2, 0.13, 0.11],
      [0.36, 0.25, 0.17],
      [0.34, 0.26, 0.18],
    ],
    moraine: [
      [0.26, 0.22, 0.19],
      [0.45, 0.38, 0.29],
      [0.62, 0.53, 0.41],
    ],
    dirt: [
      [0.31, 0.21, 0.22],
      [0.59, 0.38, 0.28],
      [0.77, 0.54, 0.38],
    ],
    quartz: [
      [0.62, 0.66, 0.76],
      [0.92, 0.93, 0.95],
      [1.0, 1.0, 1.0],
    ],
    quartz_gravel: [
      [0.58, 0.6, 0.68],
      [0.88, 0.88, 0.88],
      [0.98, 0.98, 0.98],
    ],
    rusty_ore: [
      [0.38, 0.12, 0.09],
      [0.66, 0.27, 0.13],
      [0.88, 0.47, 0.22],
    ],
    blue_ore_2: [
      [0.11, 0.2, 0.42],
      [0.22, 0.4, 0.68],
      [0.4, 0.6, 0.86],
    ],
  },
  veg: {
    grass: [
      [0.22, 0.31, 0.23],
      [0.45, 0.56, 0.31],
      [0.63, 0.73, 0.4],
    ],
    heath: [
      [0.1, 0.2, 0.18],
      [0.24, 0.4, 0.26],
      [0.42, 0.58, 0.32],
    ],
    scrub: [
      [0.15, 0.25, 0.2],
      [0.33, 0.48, 0.28],
      [0.52, 0.66, 0.36],
    ],
    ditch: [
      [0.15, 0.27, 0.19],
      [0.33, 0.5, 0.25],
      [0.52, 0.68, 0.33],
    ],
    flowers: [
      [0.22, 0.31, 0.23],
      [0.45, 0.56, 0.31],
      [0.63, 0.73, 0.4],
    ],
    hay: [
      [0.47, 0.38, 0.24],
      [0.8, 0.66, 0.34],
      [0.95, 0.84, 0.5],
    ],
    lawn: [
      [0.22, 0.31, 0.23],
      [0.45, 0.56, 0.31],
      [0.63, 0.73, 0.4],
    ],
  },
  sky: { horizon: [0.8, 0.87, 0.96], zenith: [0.15, 0.4, 0.84], below: [0.7, 0.72, 0.76] },
  sun: { color: [1.0, 0.95, 0.8], hour: 8, azimuth: 95, latitude: 38 },
  air: 0.00012,
  airTint: [0.88, 0.95, 1.06],
  ink: [0.1, 0.09, 0.12],
  inkStrength: 0.8,
  water: [0.28, 0.56, 0.55],
  flow: [0.86, 0.95, 0.93],
  clear: 2.5,
  cloud: [0.93, 0.92, 0.89],
  moss: [0.26, 0.4, 0.19],
  season: {
    summer: { grass: [1, 1, 1], lat: 0, air: 1 },
    fall: { grass: [0.92, 0.98, 0.72], lat: 6, air: 1.4 },
    winter: { grass: [1, 0.72, 0.82], lat: 11, air: 1.2 },
    spring: { grass: [1, 1, 1], lat: 3, air: 1 },
  },
  trees: {
    pine: {
      h: 14,
      r: 2.4,
      bottom: 4.5,
      trunkR: 0.22,
      trunk: [0.4, 0.26, 0.15],
      canopy: [0.15, 0.4, 0.2],
      vary: 0.1,
      s: [0.7, 1.3],
      cone: true,
    },
    birch: {
      h: 11,
      r: 2.6,
      bottom: 4.0,
      trunkR: 0.16,
      trunk: [0.62, 0.6, 0.52],
      canopy: [0.33, 0.52, 0.17],
      fall: [0.85, 0.56, 0.1],
      spring: [0.45, 0.56, 0.31],
      vary: 0.12,
      s: [0.7, 1.2],
      leafy: true,
    },
    oak: {
      h: 16,
      r: 5.5,
      bottom: 5.0,
      trunkR: 0.45,
      trunk: [0.33, 0.24, 0.16],
      canopy: [0.22, 0.45, 0.15],
      fall: [0.74, 0.3, 0.06],
      spring: [0.45, 0.56, 0.31],
      vary: 0.12,
      s: [0.8, 1.2],
      leafy: true,
    },
  },
  machine: {
    excavator: [3.2, 3.4, 7.5],
    hauler: [3.6, 3.8, 9.5],
    truck: [2.6, 3.2, 8],
    dirtbike: [0.7, 1.2, 2.1],
    feeder: [7, 6, 12],
    hooklift: [2.6, 3.6, 9.5],
    wheeled_crusher: [3.2, 3.8, 11],
    large_loader: [3.4, 3.8, 9],
    dozer: [3.4, 3.4, 6.5],
  },
};
export const MATS = [
  "",
  "rock",
  "gravel",
  "dirt",
  "topsoil",
  "duff",
  "sand",
  "quartz",
  "quartz_gravel",
  "rusty_ore",
  "blue_ore_2",
  "asphalt",
  "roadmix",
  "concrete",
  "snow",
  "ice",
  "moraine",
  "clay",
];
export const VEGS = ["grass", "heath", "scrub", "ditch", "flowers", "hay", "lawn"];
export const V3 = {
  canvas: null,
  labelCanvas: null,
  opts: { labels: true, cliffPaths: true },
  on: false,
  yaw: 0.9,
  pitch: 0.62,
  dist: 1,
  tgt: [0, 0, 0],
  g: null,
  gl: null,
  res: [],
  framed: 0,
};

const m4 = {
  persp(f, a, n, fa) {
    const t = 1 / Math.tan(f / 2);
    return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, (2 * fa * n) / (n - fa), 0];
  },
  look(e, c, u) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      nrm = v => {
        const l = Math.hypot(...v);
        return v.map(x => x / l);
      };
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
      dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = nrm(sub(e, c)),
      x = nrm(cr(u, z)),
      y = cr(z, x);
    return {
      m: [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1],
      x,
      y,
      z,
    };
  },
  mul(a, b) {
    const o = new Array(16);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
        o[i * 4 + j] = s;
      }
    return o;
  },
};

// ---- shaders
const GLSL_NOISE = `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= .5; } return s / .97; }
vec3 cel(vec3 s, vec3 c, vec3 l, float v){ return mix(mix(s, c, smoothstep(.52, .58, v)), l, smoothstep(.80, .86, v)); }
float cloudShade(vec3 wp, vec3 L, vec2 wind){ vec2 cp = (wp.xz + L.xz / max(L.y, .1) * (320. - wp.y)) / 260. + wind; return smoothstep(.56, .68, fbm(cp)); }
`;
const VS_TERRAIN = `#version 300 es
in vec3 P; in vec3 N; in float D; uniform mat4 M; out vec3 wp; out vec3 wn; out float wd;
void main(){ wp = P; wn = N; wd = D; gl_Position = M * vec4(P, 1.); }`;
const FS_TERRAIN = `#version 300 es
precision highp float; precision highp int;
in vec3 wp; in vec3 wn; in float wd;
uniform sampler2D uMat, uSh; uniform float uS, uWater, uSnow; uniform int uT;
uniform vec3 uL, uSunC, uGT; uniform vec3 uM[54]; uniform vec3 uV[21]; uniform vec4 uLay; uniform ivec4 uLayM; uniform vec2 uWind;
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oN;
${GLSL_NOISE}
void tri(int mi, out vec3 s, out vec3 c, out vec3 l){ s = uM[mi * 3]; c = uM[mi * 3 + 1]; l = uM[mi * 3 + 2]; }
void ground(ivec2 t, vec3 n, out vec3 s, out vec3 c, out vec3 l, out float tr){
  t = clamp(t, ivec2(0), ivec2(uT - 1));
  vec4 m = texelFetch(uMat, t, 0);
  int mi = int(m.r * 255. + .5), vi = int(m.g * 255. + .5); tr = m.b;
  if (mi == 0 || mi == 4 || mi == 5) {                    // soil: grass on gentle ground, bare dirt where it is steep
    float steep = 1. - smoothstep(.70, .82, n.y);
    int so = mi == 5 ? 5 : (mi == 0 ? 3 : 4); vec3 s0, c0, l0, s1, c1, l1; tri(so, s0, c0, l0); tri(m.a > .5 ? 2 : so, s1, c1, l1);
    if (m.a > .5) steep = 1.;                             // river beds: washed gravel; elsewhere the topsoil shows where grass cannot hold
    s = mix(s0, s1, steep); c = mix(c0, c1, steep); l = mix(l0, l1, steep);
    float gr = smoothstep(.79, .85, n.y) * (mi == 5 ? .6 : 1.) * (1. - m.a) * smoothstep(uWater - .2, uWater + .6, wp.y);
    float vk = vi == 0 ? 0. : .45 + .4 * smoothstep(.3, .7, vnoise(wp.xz * .3));   // low plants mottle into the grass, no hard patches
    s = mix(s, mix(uV[0], uV[vi * 3], vk) * uGT, gr); c = mix(c, mix(uV[1], uV[vi * 3 + 1], vk) * uGT, gr); l = mix(l, mix(uV[2], uV[vi * 3 + 2], vk) * uGT, gr);
  } else tri(mi, s, c, l);
}
void main(){
  vec3 n = normalize(wn), s, c, l; float tr = 0.;
  if (wd >= 0.) {                                          // the cut sides of the site: its soil layers
    float d = wd + .6 * vnoise(vec2((wp.x + wp.z) * .08, wp.y * .05));
    int mi = d < uLay.x ? uLayM.x : d < uLay.y ? uLayM.y : d < uLay.z ? uLayM.z : uLayM.w;
    tri(mi, s, c, l);
    float st = .92 + .16 * vnoise(vec2((wp.x + wp.z) * .04, wp.y * .8));
    s *= st; c *= st; l *= st;
  } else {
    vec2 f = wp.xz / uS * float(uT) - .5, w = fract(f); ivec2 i0 = ivec2(floor(f));
    vec3 s00, c00, l00, s10, c10, l10, s01, c01, l01, s11, c11, l11; float t00, t10, t01, t11;
    ground(i0, n, s00, c00, l00, t00); ground(i0 + ivec2(1, 0), n, s10, c10, l10, t10);
    ground(i0 + ivec2(0, 1), n, s01, c01, l01, t01); ground(i0 + ivec2(1, 1), n, s11, c11, l11, t11);
    s = mix(mix(s00, s10, w.x), mix(s01, s11, w.x), w.y); c = mix(mix(c00, c10, w.x), mix(c01, c11, w.x), w.y);
    l = mix(mix(l00, l10, w.x), mix(l01, l11, w.x), w.y); tr = mix(mix(t00, t10, w.x), mix(t01, t11, w.x), w.y);
    float k = 1. + .18 * (fbm(wp.xz / 40.) - .5) * 2.;    // broad patches of lighter and darker ground
    s *= k; c *= k; l *= k;
    float steep = 1. - smoothstep(.55, .78, n.y);          // strata on steep faces
    float band = 1. - .11 * steep * smoothstep(.4, .6, vnoise(vec2((wp.x + wp.z) * .03, wp.y * .7)));
    s *= band; c *= band; l *= band;
    if (uSnow > 0.) { float sn = smoothstep(.62, .72, n.y) * uSnow; s = mix(s, uM[42], sn); c = mix(c, uM[43], sn); l = mix(l, uM[44], sn); }
  }
  vec4 sh = texture(uSh, clamp(wp.xz / uS, 0., 1.));
  float vis = wd >= 0. ? 1. : sh.r, ao = wd >= 0. ? 1. : sh.g;
  float v = .5 + .5 * dot(n, uL), lit = vis * (1. - .6 * cloudShade(wp, uL, uWind));
  v = mix(min(v, .5), v, lit);
  vec3 col = cel(s, c, l, v) * mix(1., ao, .7) * (1. - .4 * tr);
  col *= mix(vec3(1), uSunC, smoothstep(.55, .85, v) * .6);
  oC = vec4(col, 1.); oN = vec4(n * .5 + .5, 0.);
}`;
const VS_SOLID = `#version 300 es
in vec3 P; in vec3 N; in vec3 iC; in vec3 iH; in vec4 iQ; in vec3 iK; in float iMoss;
uniform mat4 M; out vec3 wp; out vec3 wn; out vec3 col; out float moss;
vec3 qr(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){ vec3 p = qr(iQ, P * iH) + iC; wp = p; wn = qr(iQ, N / iH); col = iK; moss = iMoss; gl_Position = M * vec4(p, 1.); }`;
const FS_SOLID = `#version 300 es
precision highp float;
in vec3 wp; in vec3 wn; in vec3 col; in float moss;
uniform sampler2D uSh; uniform float uS; uniform vec3 uL, uSunC, uMoss, uCam; uniform vec2 uWind;
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oN;
${GLSL_NOISE}
void main(){
  vec3 n = normalize(wn); if (!gl_FrontFacing) n = -n;
  vec3 c = col; if (moss > 0.) c = mix(c, uMoss, moss * smoothstep(.35, .7, n.y));
  vec3 s = c * vec3(.55, .58, .72), l = min(c * 1.32 + .03, vec3(1));
  float vis = texture(uSh, clamp(wp.xz / uS, 0., 1.)).r;
  float v = .5 + .5 * dot(n, uL), lit = vis * (1. - .6 * cloudShade(wp, uL, uWind));
  v = mix(min(v, .5), v, lit);
  vec3 o = cel(s, c, l, v) * mix(vec3(1), uSunC, smoothstep(.55, .85, v) * .6);
  float rim = smoothstep(.7, 1., 1. - max(dot(n, normalize(uCam - wp)), 0.)) * .3;   // the game's rim light
  oC = vec4(o + rim * l * .4, 1.); oN = vec4(n * .5 + .5, .5);
}`;
const VS_WATER = `#version 300 es
in vec3 P; in float D; in vec2 F; uniform mat4 M; out vec3 wp; out float wd; out vec2 wf;
void main(){ wp = P; wd = D; wf = F; gl_Position = M * vec4(P, 1.); }`;
const FS_WATER = `#version 300 es
precision highp float;
in vec3 wp; in float wd; in vec2 wf;
uniform vec3 uWC, uFC, uHor, uL, uCam, uSunC; uniform float uClear;
layout(location = 0) out vec4 oC;
${GLSL_NOISE}
void main(){
  float d = max(wd, 0.);
  float a = mix(.35, .95, 1. - exp(-d / uClear)) * smoothstep(.02, .25, d);
  vec3 V = normalize(uCam - wp), c = uWC;
  c = mix(c, uHor, .12 + .55 * pow(1. - max(V.y, 0.), 5.));
  if (wf.x >= 0.) c = mix(c, uFC, .35 * smoothstep(.6, .85, vnoise(vec2(wf.x * .07, wf.y * 2.5))) * smoothstep(1., .5, abs(wf.y)));
  float sp = pow(max(dot(reflect(-uL, vec3(0, 1, 0)), V), 0.), 90.) * smoothstep(0., .4, d);
  oC = vec4(c + sp * uSunC * .7, max(a, sp * .8));
}`;
const VS_QUAD = `#version 300 es
in vec2 P; out vec2 vUV; void main(){ vUV = P * .5 + .5; gl_Position = vec4(P, 0, 1); }`;
const FS_POST = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uC, uN, uD; uniform vec2 uPx; uniform float uNear, uFar, uTanF, uAsp, uAir, uInk;
uniform vec3 uR, uU, uF, uHor, uZen, uBelow, uAirT, uInkC, uCloudC, uL, uSunC, uWC; uniform vec2 uWind; uniform float uCamY, uWL;
${GLSL_NOISE}
float lin(float d){ float z = d * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
vec3 sky(vec3 d){
  if (d.y < 0.) {                                          // the sea round the site, out to the horizon
    if (uCamY <= uWL) return mix(uHor, uBelow, smoothstep(0., .06, -d.y));
    float t = (uCamY - uWL) / -d.y;
    vec3 sea = mix(uWC, uHor, .12 + .55 * pow(1. - abs(d.y), 5.));
    return mix(sea, uHor * uAirT, 1. - exp(-t * uAir));
  }
  vec3 s = mix(uHor, uZen, pow(d.y, .35)) + uSunC * pow(max(dot(d, uL), 0.), 4.) * .3;
  float cl = smoothstep(.55, .78, fbm(d.xz / (d.y + .12) * 1.6 + uWind * .3)) * smoothstep(0., .25, d.y);
  return mix(s, uCloudC, cl * .85);
}
void main(){
  vec2 uv = vUV; float d = texture(uD, uv).r;
  vec3 dir = normalize(uF + (uv.x * 2. - 1.) * uTanF * uAsp * uR + (uv.y * 2. - 1.) * uTanF * uU), col;
  if (d >= .999999) col = sky(dir);
  else {
    col = texture(uC, uv).rgb;
    float z = lin(d);
    vec2 dx = vec2(uPx.x, 0), dy = vec2(0, uPx.y);
    float zl = lin(texture(uD, uv - dx).r), zr = lin(texture(uD, uv + dx).r), zd = lin(texture(uD, uv - dy).r), zu = lin(texture(uD, uv + dy).r);
    float lap = (abs(zl + zr - 2. * z) + abs(zd + zu - 2. * z)) / z;
    vec4 nc = texture(uN, uv); vec3 n = nc.rgb * 2. - 1.;
    float nd = 0.;
    for (int k = 0; k < 4; k++) { vec2 off = k == 0 ? -dx : k == 1 ? dx : k == 2 ? -dy : dy; vec4 q = texture(uN, uv + off);
      nd = max(nd, max(1. - dot(n, q.rgb * 2. - 1.), abs(q.a - nc.a) > .2 ? .6 : 0.)); }
    float ink = max(smoothstep(.05, .11, lap), smoothstep(.40, .55, nd));
    float dist = z / max(dot(dir, uF), .1), fog = 1. - exp(-dist * uAir);
    col = mix(col, uInkC, ink * uInk * (1. - fog) * smoothstep(9000., 1500., dist));
    col = mix(col, uHor * uAirT, fog);
  }
  vec2 q = uv - .5; col *= 1. - .16 * dot(q, q) * 2.5;   // vignette
  o = vec4(col, 1.);
}`;

// ---- small helpers
function glProg(gl, vs, fs) {
  const sh = (t, src) => {
    const o = gl.createShader(t);
    gl.shaderSource(o, src);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS))
      throw new Error(
        gl.getShaderInfoLog(o) +
          "\n" +
          src
            .split("\n")
            .map((l, i) => i + 1 + ": " + l)
            .join("\n"),
      );
    return o;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) {
    const a = gl.getActiveUniform(p, i),
      nm = a.name.replace(/\[0\]$/, "");
    u[nm] = gl.getUniformLocation(p, a.name);
  }
  return { p, u };
}
// a vertex array: attrs = [{ name, data, size, divisor, stride, offset, buf }]
function glVao(prog, attrs, index) {
  const gl = V3.gl,
    vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  V3.res.push(["vao", vao]);
  const bufs = new Map();
  for (const a of attrs) {
    const loc = gl.getAttribLocation(prog.p, a.name);
    if (loc < 0) continue;
    let b = bufs.get(a.data);
    if (!b) {
      b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, a.data, gl.STATIC_DRAW);
      bufs.set(a.data, b);
      V3.res.push(["buf", b]);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, a.size, gl.FLOAT, false, (a.stride || 0) * 4, (a.offset || 0) * 4);
    gl.vertexAttribDivisor(loc, a.divisor || 0);
  }
  if (index) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    V3.res.push(["buf", b]);
  }
  gl.bindVertexArray(null);
  return vao;
}
function glTex(w, h, data, linear) {
  const gl = V3.gl,
    t = gl.createTexture();
  V3.res.push(["tex", t]);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  const f = linear ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
// flat-shaded low-poly parts for trees, rocks and boxes: { P, N } arrays, each face with its own normal
function partMesh(tris, centre) {
  const P = [],
    N = [];
  for (const [a, b, c] of tris) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1],
      ny = u[2] * v[0] - u[0] * v[2],
      nz = u[0] * v[1] - u[1] * v[0];
    const m = [
      (a[0] + b[0] + c[0]) / 3 - centre[0],
      (a[1] + b[1] + c[1]) / 3 - centre[1],
      (a[2] + b[2] + c[2]) / 3 - centre[2],
    ];
    const flip = nx * m[0] + ny * m[1] + nz * m[2] < 0,
      l = Math.hypot(nx, ny, nz) * (flip ? -1 : 1) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (const q of flip ? [a, c, b] : [a, b, c]) {
      P.push(...q);
      N.push(nx, ny, nz);
    }
  }
  return { P: new Float32Array(P), N: new Float32Array(N), count: P.length / 3 };
}
function coneTris(sides, y0, r0, y1, cap, rot = 0) {
  const t = [],
    ring = k => {
      const a = (k / sides + rot) * 2 * Math.PI;
      return [Math.cos(a) * r0, y0, Math.sin(a) * r0];
    };
  for (let k = 0; k < sides; k++) {
    t.push([ring(k), ring(k + 1), [0, y1, 0]]);
    if (cap) t.push([ring(k + 1), ring(k), [0, y0, 0]]);
  }
  return t;
}
function prismTris(sides, r, y0, y1, taper = 1) {
  const t = [],
    ring = (k, y, s) => {
      const a = (k / sides) * 2 * Math.PI;
      return [Math.cos(a) * r * s, y, Math.sin(a) * r * s];
    };
  for (let k = 0; k < sides; k++) {
    const a = ring(k, y0, 1),
      b = ring(k + 1, y0, 1),
      c = ring(k + 1, y1, taper),
      d = ring(k, y1, taper);
    t.push([a, b, c], [a, c, d], [d, c, [0, y1, 0]]);
  }
  return t;
}
function icoTris(sub, jitter, seed) {
  const r = mulberry32(seed),
    p = (1 + Math.sqrt(5)) / 2;
  let V = [
    [-1, p, 0],
    [1, p, 0],
    [-1, -p, 0],
    [1, -p, 0],
    [0, -1, p],
    [0, 1, p],
    [0, -1, -p],
    [0, 1, -p],
    [p, 0, -1],
    [p, 0, 1],
    [-p, 0, -1],
    [-p, 0, 1],
  ];
  let F = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const nrm = v => {
    const l = Math.hypot(...v);
    return v.map(x => x / l);
  };
  V = V.map(nrm);
  for (let s = 0; s < sub; s++) {
    const mid = new Map(),
      m = (a, b) => {
        const k = a < b ? a + "," + b : b + "," + a;
        if (!mid.has(k)) {
          V.push(nrm(V[a].map((x, i) => (x + V[b][i]) / 2)));
          mid.set(k, V.length - 1);
        }
        return mid.get(k);
      };
    F = F.flatMap(([a, b, c]) => {
      const ab = m(a, b),
        bc = m(b, c),
        ca = m(c, a);
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ];
    });
  }
  V = V.map(v => v.map(x => x * (1 + jitter * (r() * 2 - 1))));
  return F.map(f => f.map(i => V[i]));
}
const boxTris = (taper = 1) => {
  const c = (x, y, z) => [x * (y > 0 ? taper : 1), y, z * (y > 0 ? taper : 1)],
    t = [];
  const q = (a, b, cc, d) => t.push([a, b, cc], [a, cc, d]);
  q(c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1));
  q(c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1));
  q(c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1));
  q(c(1, -1, -1), c(1, -1, 1), c(1, 1, 1), c(1, 1, -1));
  q(c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1));
  q(c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1));
  return t;
};
const qYaw = (yaw, lean = 0, leanDir = 0) => {
  // a turn about the vertical, then a small lean
  const a = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
  if (!lean) return a;
  const ax = [Math.cos(leanDir), 0, Math.sin(leanDir)],
    s = Math.sin(lean / 2),
    b = [ax[0] * s, 0, ax[2] * s, Math.cos(lean / 2)];
  return [
    b[3] * a[0] + b[0] * a[3] + b[1] * a[2] - b[2] * a[1],
    b[3] * a[1] - b[0] * a[2] + b[1] * a[3] + b[2] * a[0],
    b[3] * a[2] + b[0] * a[1] - b[1] * a[0] + b[2] * a[3],
    b[3] * a[3] - b[0] * a[0] - b[1] * a[1] - b[2] * a[2],
  ];
};
function sunDir(season) {
  const s = GAME.sun,
    lat = ((s.latitude + (GAME.season[season] || GAME.season.summer).lat) * Math.PI) / 180,
    ha = ((s.hour - 12) * 15 * Math.PI) / 180;
  const el = Math.asin(Math.cos(lat) * Math.cos(ha)),
    az = (s.azimuth * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

export function glInit() {
  const c = V3.canvas,
    gl = c.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) {
    alert("This browser has no WebGL 2, so the 3D view is unavailable.");
    return null;
  }
  V3.gl = gl;
  V3.prog = {
    terrain: glProg(gl, VS_TERRAIN, FS_TERRAIN),
    solid: glProg(gl, VS_SOLID, FS_SOLID),
    water: glProg(gl, VS_WATER, FS_WATER),
    post: glProg(gl, VS_QUAD, FS_POST),
  };
  const qv = gl.createVertexArray();
  gl.bindVertexArray(qv);
  const qb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, qb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const ql = gl.getAttribLocation(V3.prog.post.p, "P");
  gl.enableVertexAttribArray(ql);
  gl.vertexAttribPointer(ql, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  V3.quad = qv;
  // the parts every instance is drawn from
  V3.parts = {
    trunk: partMesh(prismTris(6, 1, -0.3, 1, 0.75), [0, 0.35, 0]),
    pine: partMesh([...coneTris(7, 0, 1, 0.72, true), ...coneTris(7, 0.38, 0.74, 1, true, 0.07)], [0, 0.3, 0]),
    ball: partMesh(icoTris(1, 0.12, 7), [0, 0, 0]),
    rock: partMesh(icoTris(0, 0.22, 11), [0, 0, 0]),
    box: partMesh(boxTris(1), [0, 0, 0]),
    pillar: partMesh(boxTris(0.78), [0, 0, 0]),
  };
  return gl;
}

export function glBuild(g) {
  const gl = V3.gl || glInit();
  if (!gl) return;
  for (const [k, o] of V3.res)
    k === "vao" ? gl.deleteVertexArray(o) : k === "buf" ? gl.deleteBuffer(o) : gl.deleteTexture(o);
  V3.res = [];
  V3.g = g;
  const t0 = performance.now();
  const { n, H, S, p } = g,
    R = previewRows(g).concat(
      (g.feats.rivers || [])
        .filter(rv => rv.levels)
        .map(rv => ({
          tool: "river",
          drawOnly: true,
          width: rv.RW || 5,
          deepen: 0.2,
          points: rv.levels.map(q => [q[0], q[1], q[3] ? q[2] : q[2] + 0.55]),
        })),
    ),
    hs = heightSampler(H, n, g.BASE || 0),
    hB = hs.fast;
  let hAt = hs.smooth;
  const rnd = mulberry32(((p.seed | 0) * 7919 + 13) >>> 0);
  const waterRow = R.find(r => r.tool === "site_set" && r.kind === "water"),
    WL = waterRow ? waterRow.level : g.WATER + (g.BASE || 0);
  const season = p.season || "summer",
    SE = GAME.season[season] || GAME.season.summer;
  const L = sunDir(season);
  V3.sun = L;
  V3.WL = WL;
  V3.season = season;

  // ---- the ground on 2.5 m squares, from the field and the rows that reshape it (shared with the 2D map)
  const { m, st, hg } = groundFromRows(g, R, 2.5, hAt);
  const around = (x, z, r, f) => {
    for (let i = Math.max(0, Math.floor((z - r) / st)); i <= Math.min(m - 1, Math.ceil((z + r) / st)); i++)
      for (let j = Math.max(0, Math.floor((x - r) / st)); j <= Math.min(m - 1, Math.ceil((x + r) / st)); j++) {
        const d = Math.hypot(j * st - x, i * st - z) / r;
        if (d <= 1) f(i * m + j, d, j * st, i * st);
      }
  };
  // cliff rows, drawn as the game builds them: the path is a smooth curve through its points, each point carrying its own
  // floor height, floor width and face height. Behind the foot the hill is cut back to the face angle up to the face
  // height, the face fluted by its relief; in front the floor runs level (with its floor relief) for its width and then
  // rounds back into the ground over `round` metres. Past either end it eases out over the margin. Side names where the hill lies
  const cliffRock = new Uint8Array(m * m);
  V3.cliffPaths = [];
  for (const r of R)
    if (r.tool === "profile" && r.kind === "cliff" && r.points && r.points.length > 1) {
      const sg = r.side === "left" ? 1 : -1,
        tf = Math.tan(((r.face_deg ?? 80) * Math.PI) / 180),
        off = -(r.offset || 0);
      const P = r.points.map(q => [q[0], q[1], q[2], q[3] ?? r.width ?? 10, q[4] ?? r.height ?? 30]),
        np = P.length;
      const relief = r.relief ?? 0,
        rsc = r.relief_scale || 5,
        frel = r.floor_relief ?? 0,
        fsc = r.floor_scale || 20,
        rnd0 = Math.max(4, r.round || 0),
        seed = (r.seed || 1) * 97 + 5;
      // the curve: Catmull-Rom through the points, a sample every ~2 m, with y, width and height interpolated along it
      const C = [];
      for (let k = 0; k + 1 < np; k++) {
        const p0 = P[Math.max(0, k - 1)],
          p1 = P[k],
          p2 = P[k + 1],
          p3 = P[Math.min(np - 1, k + 2)];
        const sgN = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2));
        for (let s2 = 0; s2 < sgN || (k === np - 2 && s2 === sgN); s2++) {
          const t = s2 / sgN,
            t2 = t * t,
            t3 = t2 * t,
            cr = (a, b, c, d) =>
              0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
          C.push([
            cr(p0[0], p1[0], p2[0], p3[0]),
            cr(p0[1], p1[1], p2[1], p3[1]),
            lerp(p1[2], p2[2], t),
            lerp(p1[3], p2[3], t),
            lerp(p1[4], p2[4], t),
          ]);
        }
      }
      V3.cliffPaths.push({ curve: C, points: P });
      const Wmax = Math.max(...P.map(q => q[3])),
        Hmax = Math.max(...P.map(q => q[4]));
      const nc = C.length,
        mg = Math.max(4, r.margin ?? 4) + 4,
        reach = Hmax / tf + Hmax + Math.abs(off) + relief + 10;
      const best = new Float32Array(m * m).fill(1e9),
        sAt = new Float32Array(m * m),
        past = new Float32Array(m * m),
        kAt = new Float32Array(m * m),
        alongAt = new Float32Array(m * m);
      let acc = 0;
      for (let k = 0; k + 1 < nc; k++) {
        const [ax, az] = C[k],
          [bx, bz] = C[k + 1],
          L = Math.hypot(bx - ax, bz - az) || 1e-6,
          dx = (bx - ax) / L,
          dz = (bz - az) / L;
        around((ax + bx) / 2, (az + bz) / 2, L / 2 + Math.max(Wmax + rnd0, reach) + mg, (id, d, x, z) => {
          const tr = (x - ax) * dx + (z - az) * dz,
            t = clamp(tr, 0, L),
            dist = Math.hypot(x - ax - dx * t, z - az - dz * t);
          const over = k === 0 && tr < 0 ? -tr : k === nc - 2 && tr > L ? tr - L : 0;
          if (over > mg || (over === 0 && (tr < 0 || tr > L) && dist > best[id])) return;
          if (dist < best[id]) {
            best[id] = dist;
            sAt[id] = -sg * (dx * (z - az) - dz * (x - ax));
            kAt[id] = k + t / L;
            past[id] = over;
            alongAt[id] = acc + t;
          }
        });
        acc += L;
      }
      for (let id = 0; id < m * m; id++) {
        if (best[id] > 1e8) continue;
        const k = Math.min(nc - 2, Math.floor(kAt[id])),
          u = kAt[id] - k,
          A = C[k],
          B = C[k + 1];
        const y = lerp(A[2], B[2], u),
          W = lerp(A[3], B[3], u),
          h = lerp(A[4], B[4], u),
          f = sstep(1 - past[id] / mg);
        const x = (id % m) * st,
          z = Math.floor(id / m) * st,
          along = alongAt[id];
        // the face, fluted: its line wanders in and out along the cliff, more so higher up
        const sIn = sAt[id] - off + relief * fbm(along, (hg[id] - y) * 0.15, rsc, 2, seed) * 0.8;
        if (sIn > reach || sIn < -W - rnd0 - 2 || f <= 0) continue;
        if (sIn > 0) {
          const lim = sIn * tf <= h ? y + sIn * tf : y + h + (sIn - h / tf); // up the face to its height, then back at 45 degrees
          if (hg[id] > lim) {
            if (f > 0.5 && hg[id] - lim > 1 && h > 2)
              cliffRock[id] =
                r.rock_material && MATS.indexOf(r.rock_material) > 0
                  ? MATS.indexOf(r.rock_material)
                  : r.rock_cover
                    ? 1
                    : 3;
            hg[id] = lerp(hg[id], lim, f);
          }
        } else {
          const yf = y + frel * 0.5 * fbm(x, z, fsc, 2, seed + 7); // the floor, with its own relief
          if (sIn > -W) hg[id] = lerp(hg[id], yf, f);
          else hg[id] = lerp(hg[id], lerp(yf, hg[id], sstep((-W - sIn) / rnd0)), f); // its outer edge rounds into the ground
        }
      }
    }
  for (const r of R)
    if (r.tool === "swamp" && r.radius > 0)
      around(r.x, r.z, r.radius, (id, d) => {
        // the swamp's shallow basin
        const h = r.hardness ?? 0.5,
          f = d < h ? 1 : sstep((1 - d) / (1 - h));
        if (hg[id] < r.height + 1.5) hg[id] -= (r.basin || 0) * f;
      });
  const hG = (x, z) => {
    const fx = clamp(x / st, 0, m - 1.001),
      fz = clamp(z / st, 0, m - 1.001),
      j = fx | 0,
      i = fz | 0,
      u = fx - j,
      v = fz - i;
    return (
      hg[i * m + j] * (1 - u) * (1 - v) +
      hg[i * m + j + 1] * u * (1 - v) +
      hg[(i + 1) * m + j] * (1 - u) * v +
      hg[(i + 1) * m + j + 1] * u * v
    );
  };
  hAt = hG;
  V3.hAt = hG;

  // ---- ground texture, 1 m a texel: R material painted by the recipe, G vegetation kind, B shade of trees, A running water
  const T = Math.min(1024, Math.ceil(S)),
    kk = T / S,
    MT = new Uint8Array(T * T * 4),
    bushes = [];
  const disc = (x, z, r, f) => {
    const cx = x * kk - 0.5,
      cz = z * kk - 0.5,
      rr = r * kk,
      r2 = rr * rr;
    for (let i = Math.max(0, Math.floor(cz - rr)); i <= Math.min(T - 1, Math.ceil(cz + rr)); i++)
      for (let j = Math.max(0, Math.floor(cx - rr)); j <= Math.min(T - 1, Math.ceil(cx + rr)); j++) {
        const d2 = (j - cx) ** 2 + (i - cz) ** 2;
        if (d2 <= r2) f((i * T + j) * 4, Math.sqrt(d2) / (rr || 1));
      }
  };
  const along = (pts, sp, f) => {
    for (let i = 0; i < pts.length; i++) {
      f(pts[i][0], pts[i][1], i);
      if (i + 1 < pts.length) {
        const [ax, az] = pts[i],
          [bx, bz] = pts[i + 1],
          m = Math.ceil(Math.hypot(bx - ax, bz - az) / sp);
        for (let k = 1; k < m; k++) f(ax + ((bx - ax) * k) / m, az + ((bz - az) * k) / m, i + k / m);
      }
    }
  };
  const ptsOf = r => (r.points && r.points.length ? r.points : [[r.x, r.z]]);
  for (const r of R) {
    if (r.tool === "paint") {
      const mi = MATS.indexOf(r.material);
      if (mi > 0)
        for (const q of ptsOf(r))
          disc(q[0], q[1], r.radius, o => {
            MT[o] = mi;
          });
    } else if (r.tool === "vegetation" && r.radius < 300) {
      const ks = (r.kinds || []).map(k => Math.max(0, VEGS.indexOf(k)));
      ptsOf(r).forEach((q, i) => {
        const vi = ks[Math.floor(rnd() * ks.length)] || 0;
        if (VEGS[vi] === "scrub" || VEGS[vi] === "ditch") {
          for (let b = Math.PI * r.radius ** 2 * 0.045; b > 0; b--)
            if (b >= 1 || rnd() < b) {
              const a = rnd() * 6.283,
                d = r.radius * Math.sqrt(rnd());
              bushes.push([q[0] + Math.cos(a) * d, q[1] + Math.sin(a) * d, vi]);
            }
        } else
          disc(q[0], q[1], r.radius, o => {
            MT[o + 1] = vi;
          });
      });
    } else if (r.tool === "river")
      along(r.points, 2, (x, z) =>
        disc(x, z, r.width / 2 + 0.5, o => {
          MT[o + 3] = 255;
        }),
      );
    else if (r.tool === "swamp" && r.radius > 0) {
      const mi = Math.max(0, MATS.indexOf(r.material || "duff")),
        sg = Math.max(0, VEGS.indexOf(r.sedge || "ditch")),
        rim = Math.max(0, VEGS.indexOf(r.rim || "scrub"));
      disc(r.x, r.z, r.radius, o => {
        const i = (o / 4 / T) | 0,
          j = (o / 4) % T,
          h = hAt((j + 0.5) / kk, (i + 0.5) / kk),
          dp = r.height - h;
        if (dp > -0.25) {
          MT[o] = mi;
          MT[o + 1] = dp < (r.sedge_depth ?? 0.15) ? sg : 0;
        } else if (dp > -(r.reach ?? 2) * 0.3) MT[o + 1] = rim;
      });
    } else if (r.tool === "water_level")
      disc(r.x, r.z, r.radius, o => {
        const i = (o / 4 / T) | 0,
          j = (o / 4) % T;
        if (hAt((j + 0.5) / kk, (i + 0.5) / kk) < r.height) MT[o + 3] = 255;
      });
  }
  for (let i = 0; i < T; i++)
    for (let j = 0; j < T; j++) {
      const gi = Math.min(m - 1, Math.round((i + 0.5) / kk / st)),
        gj = Math.min(m - 1, Math.round((j + 0.5) / kk / st));
      if (cliffRock[gi * m + gj]) MT[(i * T + j) * 4] = cliffRock[gi * m + gj];
    }
  const LO = g.feats.loadout;
  if (LO) {
    const road = LO.road.map(q => [clamp(q[0], 0, S), clamp(q[1], 0, S)]);
    along(road, 1, (x, z) =>
      disc(x, z, 3, o => {
        if (MT[o] !== 11) MT[o] = 12;
      }),
    );
    along(road, 1, (x, z) =>
      disc(x, z, 2.25, o => {
        MT[o] = 11;
      }),
    );
  }
  const matAt = (x, z) => {
    const j = clamp(Math.floor(x * kk), 0, T - 1),
      i = clamp(Math.floor(z * kk), 0, T - 1);
    return (i * T + j) * 4;
  };

  // ---- trees: the brush strokes scattered as the game scatters them, less the clearings, plus the lone trees
  const trees = [],
    bare = new Set([1, 2, 7, 8, 9, 10, 11, 12, 13]);
  const okTree = (x, z) => {
    if (x < 0 || z < 0 || x > S || z > S) return false;
    const o = matAt(x, z);
    if (bare.has(MT[o]) || MT[o + 3]) return false;
    return hAt(x, z) > WL + 0.3;
  };
  for (const r of R)
    if (r.tool === "tree_brush") {
      const pts = ptsOf(r),
        rad = r.radius,
        st = r.strength ?? 1,
        kinds = r.kinds || ["pine"];
      for (let i = 0; i < pts.length; i++) {
        const seg = i ? Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) : rad;
        for (let k = 0.049 * st * seg * rad * 1.6; k > 0; k--) {
          if (k < 1 && rnd() > k) break;
          const a = rnd() * 2 * Math.PI,
            d = rad * Math.pow(rnd(), 0.6),
            x = pts[i][0] + Math.cos(a) * d,
            z = pts[i][1] + Math.sin(a) * d;
          if (okTree(x, z)) trees.push([x, z, kinds[Math.floor(rnd() * kinds.length)], 0, rnd()]);
        }
      }
    }
  {
    // clearings
    const B = new Map(),
      key = (x, z) => (Math.floor(x / 32) << 16) | Math.floor(z / 32);
    trees.forEach((t, i) => {
      const k = key(t[0], t[1]);
      (B.get(k) || B.set(k, []).get(k)).push(i);
    });
    const gone = new Uint8Array(trees.length);
    for (const r of R)
      if (r.tool === "tree_thin")
        for (const q of ptsOf(r)) {
          for (let bx = Math.floor((q[0] - r.radius) / 32); bx <= Math.floor((q[0] + r.radius) / 32); bx++)
            for (let bz = Math.floor((q[1] - r.radius) / 32); bz <= Math.floor((q[1] + r.radius) / 32); bz++)
              for (const i of B.get((bx << 16) | bz) || []) {
                const d = Math.hypot(trees[i][0] - q[0], trees[i][1] - q[1]) / r.radius;
                if (d > 1) continue;
                const h = r.hardness ?? 0.5,
                  f = d < h ? 1 : 1 - (d - h) / (1 - h);
                if (rnd() < (r.strength ?? 1) * f) gone[i] = 1;
              }
        }
    let k = 0;
    for (let i = 0; i < trees.length; i++) if (!gone[i]) trees[k++] = trees[i];
    trees.length = k;
  }
  const want = g.stats && g.stats.trees ? g.stats.trees * 1.05 : Infinity;
  if (trees.length > want) {
    const keep = want / trees.length;
    let k = 0;
    for (const t of trees) if (rnd() < keep) trees[k++] = t;
    trees.length = k;
  }
  for (const r of R) if (r.tool === "tree") trees.push([r.x, r.z, r.species, r.scale || 1, rnd()]);
  if (trees.length > 60000) trees.length = 60000;

  const INST = 14,
    inst = { trunk: [], pine: [], ball: [], rock: [], box: [], pillar: [] };
  const put = (part, c, h, q, col, moss = 0) =>
    inst[part].push(c[0], c[1], c[2], h[0], h[1], h[2], q[0], q[1], q[2], q[3], col[0], col[1], col[2], moss);
  for (const [x, z, sp, scale, rr] of trees) {
    const sd = GAME.trees[sp] || GAME.trees.pine,
      r2 = mulberry32((rr * 4294967295) >>> 0);
    const sc = scale || lerp(sd.s[0], sd.s[1], r2()),
      y = hAt(x, z),
      q = qYaw(r2() * 6.283, r2() * 0.06, r2() * 6.283);
    let cc = sd.canopy;
    if (sd.leafy && season === "fall") cc = sd.fall;
    else if (sd.leafy && season === "spring") cc = sd.spring;
    const vb = 1 + sd.vary * (r2() * 2 - 1),
      col = cc.map(v => clamp(v * vb * (1 + 0.5 * sd.vary * (r2() * 2 - 1)), 0, 1));
    put(
      "trunk",
      [x, y, z],
      [sd.trunkR * sc * 1.3, (sd.bottom + (sd.h - sd.bottom) * 0.4) * sc, sd.trunkR * sc * 1.3],
      q,
      sd.trunk,
    );
    if (sd.leafy && season === "winter") continue; // bare in winter
    if (sd.cone)
      put("pine", [x, y + sd.bottom * sc * 0.75, z], [sd.r * sc, (sd.h - sd.bottom * 0.75) * sc, sd.r * sc], q, col);
    else {
      const hh = ((sd.h - sd.bottom) / 2) * sc;
      put("ball", [x, y + sd.bottom * sc + hh, z], [sd.r * sc, hh, sd.r * sc], q, col);
    }
    disc(x, z, sd.r * sc * 0.9, o => {
      MT[o + 2] = 255;
    }); // shade on the ground under the canopy
  }
  // tussocks: little domes of sedge standing out of the swamp water
  for (const r of R)
    if (r.tool === "swamp" && r.radius > 0) {
      const tr = r.tussock_radius ?? 0.5,
        th = r.tussock_height ?? 0.45,
        nT = Math.min(6000, ((Math.PI * r.radius ** 2 * (r.tussock_fraction ?? 0.06)) / (Math.PI * tr * tr)) * 0.5);
      const sedge = GAME.veg[r.sedge || "ditch"] || GAME.veg.ditch;
      for (let k = 0; k < nT; k++) {
        const a = rnd() * 6.283,
          d = r.radius * Math.sqrt(rnd()),
          x = r.x + Math.cos(a) * d,
          z = r.z + Math.sin(a) * d,
          y = hAt(x, z);
        if (y < r.height - 0.6 || y > r.height + 0.2) continue;
        const sc = 0.7 + 0.6 * rnd(),
          kc = 0.85 + 0.3 * rnd();
        put(
          "ball",
          [x, y + th * 0.3 * sc, z],
          [tr * sc * 1.2, th * sc, tr * sc * 1.2],
          qYaw(rnd() * 6.283),
          sedge[1].map(v => clamp(v * kc * SE.grass[0], 0, 1)),
        );
      }
    }
  // scrub: low bushes at the forest edges and in the swamps
  if (bushes.length > 30000) bushes.length = 30000;
  for (const [x, z, vi] of bushes) {
    if (!okTree(x, z)) continue;
    const cc = GAME.veg[VEGS[vi]][1],
      k = 0.85 + 0.3 * rnd(),
      rr = 0.8 + 0.9 * rnd(),
      y = hAt(x, z);
    put(
      "ball",
      [x, y + rr * 0.55, z],
      [rr, rr * 0.7, rr],
      qYaw(rnd() * 6.283),
      cc.map(v => clamp(v * k * (season === "fall" ? 1.15 : 1), 0, 1)),
    );
  }
  // rocks, the crusher's piles, ore pillars, machines
  const rockC = GAME.mat.rock[1];
  for (const r of R) {
    if (r.tool === "rock")
      put(
        "rock",
        [r.x, r.y ?? hAt(r.x, r.z), r.z],
        r.half,
        r.rot || [0, 0, 0, 1],
        rockC.map(v => v * (0.92 + 0.16 * rnd())),
        r.moss || 0,
      );
    else if (r.tool === "rock_brush" && r.darts)
      for (const d of r.darts)
        put(
          "rock",
          [d[0], d[2], d[1]],
          [d[7], d[8], d[9]],
          [d[3], d[4], d[5], d[6]],
          rockC.map(v => v * (0.9 + 0.2 * rnd())),
        );
    else if (r.tool === "profile" && r.kind === "pillar" && r.points && r.points.length > 1) {
      const a = r.points[0],
        b = r.points[r.points.length - 1],
        col = (GAME.mat[r.material] || GAME.mat.rock)[1];
      const y0 = Math.min(a[2], hAt(a[0], a[1])) - 1,
        y1 = b[2],
        w = a[3] || r.width || 4,
        dd = a[4] || r.height || 4;
      put(
        "pillar",
        [(a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2],
        [w / 2, Math.max(0.5, (y1 - y0) / 2), dd / 2],
        qYaw(((r.yaw_deg || 0) * Math.PI) / 180),
        col,
      );
    } else if (r.tool === "machine" || r.tool === "attachment") {
      const sz = GAME.machine[r.name] || [3, 3, 7],
        col = r.name === "feeder" ? [0.55, 0.56, 0.58] : r.name === "hooklift" ? [0.82, 0.3, 0.16] : [0.96, 0.74, 0.12];
      put(
        "box",
        [r.x, hAt(r.x, r.z) + sz[1] / 2, r.z],
        [sz[0] / 2, sz[1] / 2, sz[2] / 2],
        qYaw((-(r.yaw_deg || 0) * Math.PI) / 180),
        col,
      );
    }
  }
  V3.inst = [];
  for (const [part, arr] of Object.entries(inst)) {
    if (!arr.length) continue;
    const pm = V3.parts[part],
      data = new Float32Array(arr),
      pr = V3.prog.solid;
    const vao = glVao(pr, [
      { name: "P", data: pm.P, size: 3 },
      { name: "N", data: pm.N, size: 3 },
      { name: "iC", data, size: 3, divisor: 1, stride: INST, offset: 0 },
      { name: "iH", data, size: 3, divisor: 1, stride: INST, offset: 3 },
      { name: "iQ", data, size: 4, divisor: 1, stride: INST, offset: 6 },
      { name: "iK", data, size: 3, divisor: 1, stride: INST, offset: 10 },
      { name: "iMoss", data, size: 1, divisor: 1, stride: INST, offset: 13 },
    ]);
    V3.inst.push({ vao, count: pm.count, n: arr.length / INST });
  }
  V3.matTex = glTex(T, T, MT, false);
  V3.T = T;

  // ---- sun shadows and hollows, 5 m a texel
  {
    const ns = Math.ceil(S / 5),
      SH = new Uint8Array(ns * ns * 4),
      hl = Math.hypot(L[0], L[2]),
      dx = L[0] / hl,
      dz = L[2] / hl,
      tanE = L[1] / hl;
    let hmax = -1e9;
    for (const v of H) hmax = Math.max(hmax, v);
    hmax += g.BASE || 0;
    for (let i = 0; i < ns; i++)
      for (let j = 0; j < ns; j++) {
        const x = ((j + 0.5) * S) / ns,
          z = ((i + 0.5) * S) / ns,
          h0 = hB(x, z);
        let best = -1e9;
        for (let t = 5; t < 2000; t += t < 100 ? 5 : t < 400 ? 10 : 20) {
          const px = x + dx * t,
            pz = z + dz * t;
          if (px < 0 || pz < 0 || px > S || pz > S || h0 + t * tanE > hmax) break;
          best = Math.max(best, (hB(px, pz) - h0) / t);
        }
        let m1 = 0;
        for (let a = 0; a < 8; a++)
          m1 +=
            hB(x + Math.cos(a * 0.785) * 18, z + Math.sin(a * 0.785) * 18) +
            hB(x + Math.cos(a * 0.785 + 0.4) * 40, z + Math.sin(a * 0.785 + 0.4) * 40);
        const o = (i * ns + j) * 4;
        SH[o] = 255 * clamp((tanE - best) / 0.05 + 0.5, 0, 1);
        SH[o + 1] = 255 * clamp(1 - Math.max(0, m1 / 16 - h0) * 0.02, 0.5, 1);
        SH[o + 3] = 255;
      }
    V3.shTex = glTex(ns, ns, SH, true);
  }

  // ---- the land: a smooth surface on 2.5 m squares, and the cut sides of the site down through its layers
  {
    const P = new Float32Array(m * m * 3),
      N = new Float32Array(m * m * 3),
      D = new Float32Array(m * m).fill(-1);
    let hmin = 1e9;
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const id = i * m + j,
          h = hg[id];
        hmin = Math.min(hmin, h);
        P[id * 3] = j * st;
        P[id * 3 + 1] = h;
        P[id * 3 + 2] = i * st;
        const hx =
          (hg[i * m + Math.min(m - 1, j + 1)] - hg[i * m + Math.max(0, j - 1)]) /
          ((Math.min(m - 1, j + 1) - Math.max(0, j - 1)) * st);
        const hz =
          (hg[Math.min(m - 1, i + 1) * m + j] - hg[Math.max(0, i - 1) * m + j]) /
          ((Math.min(m - 1, i + 1) - Math.max(0, i - 1)) * st);
        const l = Math.hypot(hx, 1, hz);
        N[id * 3] = -hx / l;
        N[id * 3 + 1] = 1 / l;
        N[id * 3 + 2] = -hz / l;
      }
    const I = new Uint32Array((m - 1) * (m - 1) * 6);
    let k = 0;
    for (let i = 0; i + 1 < m; i++)
      for (let j = 0; j + 1 < m; j++) {
        const a = i * m + j;
        I[k++] = a;
        I[k++] = a + m;
        I[k++] = a + 1;
        I[k++] = a + 1;
        I[k++] = a + m;
        I[k++] = a + m + 1;
      }
    V3.terrain = {
      vao: glVao(
        V3.prog.terrain,
        [
          { name: "P", data: P, size: 3 },
          { name: "N", data: N, size: 3 },
          { name: "D", data: D, size: 1 },
        ],
        I,
      ),
      count: I.length,
    };
    // sides
    const BOT = hmin - 50,
      wP = [],
      wN = [],
      wD = [],
      wW = [];
    const edges = [
      [t => [t, 0], [0, 0, -1]],
      [t => [S, t], [1, 0, 0]],
      [t => [S - t, S], [0, 0, 1]],
      [t => [0, S - t], [-1, 0, 0]],
    ];
    for (const [f, nn] of edges)
      for (let s = 0; s + 1 < m; s++) {
        const [ax, az] = f(s * st),
          [bx, bz] = f((s + 1) * st),
          ha = hAt(ax, az),
          hb = hAt(bx, bz);
        const quad = (y0a, y1a, y0b, y1b, da0, da1, db0, db1) => {
          const v = [
            [ax, y1a, az, da1],
            [ax, y0a, az, da0],
            [bx, y0b, bz, db0],
            [ax, y1a, az, da1],
            [bx, y0b, bz, db0],
            [bx, y1b, bz, db1],
          ];
          for (const q of v) {
            wP.push(q[0], q[1], q[2]);
            wN.push(...nn);
            wD.push(q[3]);
          }
        };
        quad(BOT, ha, BOT, hb, ha - BOT, 0, hb - BOT, 0);
        if (WL > Math.min(ha, hb)) {
          const ya = Math.max(ha, WL),
            yb = Math.max(hb, WL);
          for (const q of [
            [ax, ha, az, 6],
            [ax, ya, az, 6],
            [bx, yb, bz, 6],
            [ax, ha, az, 6],
            [bx, yb, bz, 6],
            [bx, hb, bz, 6],
          ])
            wW.push(q[0], q[1], q[2], q[3], -1, 0);
        }
      }
    V3.walls = {
      vao: glVao(V3.prog.terrain, [
        { name: "P", data: new Float32Array(wP), size: 3 },
        { name: "N", data: new Float32Array(wN), size: 3 },
        { name: "D", data: new Float32Array(wD), size: 1 },
      ]),
      count: wP.length / 3,
    };
    // ---- water: the lake, the rivers (their level sloping down each stroke) and the pools, coloured by depth as the game does
    const W = wW; // x, y, z, depth, along, across
    const tri = (a, b, c) => W.push(...a, ...b, ...c);
    const ws = 5,
      mw = Math.ceil(S / ws) + 1,
      sw = S / (mw - 1);
    for (let i = 0; i + 1 < mw; i++)
      for (let j = 0; j + 1 < mw; j++) {
        const c = [
          [j, i],
          [j + 1, i],
          [j + 1, i + 1],
          [j, i + 1],
        ].map(([a, b]) => {
          const x = a * sw,
            z = b * sw;
          return [x, WL, z, WL - hAt(x, z), -1, 0];
        });
        if (Math.max(c[0][3], c[1][3], c[2][3], c[3][3]) <= 0) continue;
        tri(c[0], c[3], c[1]);
        tri(c[1], c[3], c[2]);
      }
    for (const r of R)
      if (r.tool === "river" && r.points.length > 1) {
        const pts = r.points,
          hw = r.width / 2 + 5,
          across = [-1, -0.5, 0, 0.5, 1];
        let dist = 0;
        const rowsV = [];
        pts.forEach((q, k) => {
          const A = pts[Math.max(0, k - 1)],
            B = pts[Math.min(pts.length - 1, k + 1)],
            l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
          if (k) dist += Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]);
          const ox = -(B[1] - A[1]) / l,
            oz = (B[0] - A[0]) / l,
            lv = q[2];
          rowsV.push(
            across.map(a => {
              const x = q[0] + ox * a * hw,
                z = q[1] + oz * a * hw;
              return [x, lv, z, lv - hAt(x, z), dist, (a * hw) / (r.width / 2)];
            }),
          );
        });
        for (let k = 0; k + 1 < rowsV.length; k++)
          for (let a = 0; a + 1 < across.length; a++) {
            tri(rowsV[k][a], rowsV[k + 1][a], rowsV[k][a + 1]);
            tri(rowsV[k][a + 1], rowsV[k + 1][a], rowsV[k + 1][a + 1]);
          }
      } else if (r.tool === "water_level") {
        const ring = (f, a) => {
          const x = r.x + Math.cos(a) * r.radius * f,
            z = r.z + Math.sin(a) * r.radius * f;
          return [x, r.height, z, r.height - hAt(x, z), -1, 0];
        };
        for (let s = 0; s < 28; s++) {
          const a0 = (s / 28) * 2 * Math.PI,
            a1 = ((s + 1) / 28) * 2 * Math.PI;
          for (let f = 0; f < 4; f++) {
            const f0 = f / 4,
              f1 = (f + 1) / 4;
            tri(ring(f0, a0), ring(f1, a0), ring(f1, a1));
            if (f) tri(ring(f0, a0), ring(f1, a1), ring(f0, a1));
          }
        }
      }
    {
      const F = S * 8;
      for (const [x0, z0, x1, z1] of [
        [-F, -F, S + F, 0],
        [-F, S, S + F, S + F],
        [-F, 0, 0, S],
        [S, 0, S + F, S],
      ]) {
        // the sea round the site
        const a = [x0, WL, z0, 60, -1, 0],
          b = [x1, WL, z0, 60, -1, 0],
          c = [x1, WL, z1, 60, -1, 0],
          d = [x0, WL, z1, 60, -1, 0];
        tri(a, d, b);
        tri(b, d, c);
      }
    }
    for (const r of R)
      if (r.tool === "swamp" && r.radius > 0) {
        // the swamp's standing water, in the hollows below its level
        const sq = 2.5,
          x0 = r.x - r.radius,
          z0 = r.z - r.radius,
          k = Math.ceil((2 * r.radius) / sq);
        const dpt = (x, z) => r.height - hAt(x, z);
        for (let a = 0; a < k; a++)
          for (let b = 0; b < k; b++) {
            const xa = x0 + b * sq,
              za = z0 + a * sq;
            if (Math.hypot(xa + sq / 2 - r.x, za + sq / 2 - r.z) > r.radius) continue;
            const c = [
              [xa, za],
              [xa + sq, za],
              [xa + sq, za + sq],
              [xa, za + sq],
            ].map(([x, z]) => [x, r.height, z, dpt(x, z), -1, 0]);
            if (Math.max(c[0][3], c[1][3], c[2][3], c[3][3]) <= 0) continue;
            tri(c[0], c[3], c[1]);
            tri(c[1], c[3], c[2]);
          }
      }
    const WD = new Float32Array(W);
    V3.water = {
      vao: glVao(V3.prog.water, [
        { name: "P", data: WD, size: 3, stride: 6, offset: 0 },
        { name: "D", data: WD, size: 1, stride: 6, offset: 3 },
        { name: "F", data: WD, size: 2, stride: 6, offset: 4 },
      ]),
      count: W.length / 6,
    };
    V3.layers = (() => {
      // the site's soil layers, top down, from its layers row
      const lr = R.find(r => r.tool === "site_set" && r.kind === "layers");
      const mats = lr ? lr.materials.slice().reverse() : ["topsoil", "dirt", "gravel", "rock"],
        th = lr ? lr.thicknesses.slice().reverse() : [0.4, 10, 2, 24];
      const cum = [];
      let c = 0;
      for (const t of th) cum.push((c += t));
      const pick = k => Math.max(0, MATS.indexOf(mats[Math.min(k, mats.length - 1)]));
      return { cut: [cum[0], cum[1] ?? 1e9, cum[2] ?? 1e9, 1e9], mats: [pick(0), pick(1), pick(2), pick(3)] };
    })();
  }

  // ---- labels
  V3.labels = [];
  const oreCol = {
    rusty_ore: [0.94, 0.54, 0.23],
    blue_ore_2: [0.35, 0.66, 1],
    quartz: [0.95, 0.95, 0.95],
    rock: [0.82, 0.8, 0.76],
    gravel: [0.79, 0.71, 0.54],
  };
  const lab = (x, z, text, c, up = 45) => {
    const y = hAt(x, z);
    V3.labels.push({ x, y, z, up, text, c });
  };
  lab(g.START[0], g.START[1], "Spawn", [1, 1, 1]);
  if (LO) lab(LO.feeder[0], LO.feeder[1], "Sell point", [1, 0.83, 0.3]);
  for (const d of g.feats.deposits) lab(d.x, d.z, d.name, oreCol[d.material] || [1, 0.5, 0.2]);
  for (const w of g.feats.swamps || []) lab(w.x, w.z, "Swamp", [0.75, 0.85, 0.6], 15);
  for (const l of g.feats.labels)
    if (!V3.labels.some(o => o.text === l.text && Math.hypot(o.x - l.x, o.z - l.z) < 50))
      lab(l.x, l.z, l.text, [1, 1, 1], 25);
  if (V3.framed !== S) {
    V3.tgt = [S / 2, 30 + (g.BASE || 0), S / 2];
    V3.dist = S * 1.25;
    V3.framed = S;
  }
  V3.trees = trees.length;
  V3.buildMs = Math.round(performance.now() - t0);
  glDraw();
}

function glTargets(w, h) {
  const gl = V3.gl;
  if (V3.fbo && V3.fbo.w === w && V3.fbo.h === h) return V3.fbo;
  if (V3.fbo) {
    for (const t of V3.fbo.tex) gl.deleteTexture(t);
    gl.deleteFramebuffer(V3.fbo.f);
    gl.deleteFramebuffer(V3.fbo.f2);
  }
  const mk = (ifmt, fmt, type) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const col = mk(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE),
    nor = mk(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE),
    dep = mk(gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT),
    out = mk(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, nor, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
  const f2 = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f2);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return (V3.fbo = { w, h, f, f2, col, nor, dep, out, tex: [col, nor, dep, out] });
}

export function glDraw() {
  const gl = V3.gl,
    c = V3.canvas,
    lc = V3.labelCanvas;
  if (!gl || !V3.on || !V3.g || !V3.terrain) return;
  const dpr = window.devicePixelRatio || 1,
    Wc = c.clientWidth,
    Hc = c.clientHeight;
  if (c.width !== Math.round(Wc * dpr) || c.height !== Math.round(Hc * dpr)) {
    c.width = Math.round(Wc * dpr);
    c.height = Math.round(Hc * dpr);
    lc.width = c.width;
    lc.height = c.height;
  }
  const ss = dpr < 1.5 ? 2 : 1,
    fw = Math.min(8192, c.width * ss),
    fh = Math.min(8192, c.height * ss),
    F = glTargets(fw, fh);
  const S = V3.g.S,
    t = V3.tgt,
    e = [
      t[0] + V3.dist * Math.cos(V3.pitch) * Math.sin(V3.yaw),
      t[1] + V3.dist * Math.sin(V3.pitch),
      t[2] + V3.dist * Math.cos(V3.pitch) * Math.cos(V3.yaw),
    ];
  const near = Math.max(1, V3.dist * 0.01),
    far = V3.dist * 4 + S * 10,
    fov = 0.8,
    asp = Wc / Hc;
  const look = m4.look(e, t, [0, 1, 0]),
    M = m4.mul(m4.persp(fov, asp, near, far), look.m);
  const L = V3.sun,
    SE = GAME.season[V3.season] || GAME.season.summer,
    wind = [0.37, 0.21];
  const flat = a => new Float32Array(a.flat(2));
  // scene into the off-screen targets, at twice the resolution on ordinary screens for clean edges
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.f);
  gl.viewport(0, 0, fw, fh);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
  gl.clearBufferfv(gl.COLOR, 1, [0.5, 1, 0.5, 0]);
  gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.enable(gl.DEPTH_TEST);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  const T = V3.prog.terrain;
  gl.useProgram(T.p);
  gl.uniformMatrix4fv(T.u.M, false, M);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, V3.matTex);
  gl.uniform1i(T.u.uMat, 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, V3.shTex);
  gl.uniform1i(T.u.uSh, 1);
  gl.uniform1f(T.u.uS, S);
  gl.uniform1i(T.u.uT, V3.T);
  gl.uniform1f(T.u.uWater, V3.WL);
  gl.uniform1f(T.u.uSnow, V3.season === "winter" ? 1 : 0);
  gl.uniform3fv(T.u.uL, L);
  gl.uniform3fv(T.u.uSunC, GAME.sun.color);
  gl.uniform3fv(T.u.uGT, SE.grass);
  gl.uniform2fv(T.u.uWind, wind);
  gl.uniform3fv(T.u.uM, flat(MATS.map(m => GAME.mat[m || "topsoil"])));
  gl.uniform3fv(T.u.uV, flat(VEGS.map(v => GAME.veg[v])));
  gl.uniform4fv(T.u.uLay, V3.layers.cut);
  gl.uniform4iv(T.u.uLayM, V3.layers.mats);
  gl.bindVertexArray(V3.terrain.vao);
  gl.drawElements(gl.TRIANGLES, V3.terrain.count, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(V3.walls.vao);
  gl.drawArrays(gl.TRIANGLES, 0, V3.walls.count);
  const O = V3.prog.solid;
  gl.useProgram(O.p);
  gl.uniformMatrix4fv(O.u.M, false, M);
  gl.uniform1i(O.u.uSh, 1);
  gl.uniform1f(O.u.uS, S);
  gl.uniform3fv(O.u.uL, L);
  gl.uniform3fv(O.u.uSunC, GAME.sun.color);
  gl.uniform3fv(O.u.uMoss, GAME.moss);
  gl.uniform3fv(O.u.uCam, e);
  gl.uniform2fv(O.u.uWind, wind);
  for (const b of V3.inst) {
    gl.bindVertexArray(b.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, b.count, b.n);
  }
  // water over it, blended, leaving the depth and normals of the ground beneath
  const Wp = V3.prog.water;
  gl.useProgram(Wp.p);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  gl.uniformMatrix4fv(Wp.u.M, false, M);
  gl.uniform3fv(Wp.u.uWC, GAME.water);
  gl.uniform3fv(Wp.u.uFC, GAME.flow);
  gl.uniform3fv(Wp.u.uHor, GAME.sky.horizon);
  gl.uniform3fv(Wp.u.uL, L);
  gl.uniform3fv(Wp.u.uCam, e);
  gl.uniform3fv(Wp.u.uSunC, GAME.sun.color);
  gl.uniform1f(Wp.u.uClear, GAME.clear);
  gl.bindVertexArray(V3.water.vao);
  gl.drawArrays(gl.TRIANGLES, 0, V3.water.count);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  // ink, haze and sky
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.f2);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  gl.viewport(0, 0, fw, fh);
  const Pp = V3.prog.post;
  gl.useProgram(Pp.p);
  [
    [F.col, "uC"],
    [F.nor, "uN"],
    [F.dep, "uD"],
  ].forEach(([tx, nm], i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.uniform1i(Pp.u[nm], i);
  });
  gl.uniform2f(Pp.u.uPx, (1.3 * ss) / fw, (1.3 * ss) / fh);
  gl.uniform1f(Pp.u.uNear, near);
  gl.uniform1f(Pp.u.uFar, far);
  gl.uniform1f(Pp.u.uTanF, Math.tan(fov / 2));
  gl.uniform1f(Pp.u.uAsp, asp);
  gl.uniform1f(Pp.u.uAir, GAME.air * SE.air);
  gl.uniform1f(Pp.u.uInk, GAME.inkStrength);
  gl.uniform3fv(Pp.u.uR, look.x);
  gl.uniform3fv(Pp.u.uU, look.y);
  gl.uniform3fv(
    Pp.u.uF,
    look.z.map(v => -v),
  );
  gl.uniform3fv(Pp.u.uHor, GAME.sky.horizon);
  gl.uniform3fv(Pp.u.uZen, GAME.sky.zenith);
  gl.uniform3fv(Pp.u.uBelow, GAME.sky.below);
  gl.uniform3fv(Pp.u.uAirT, GAME.airTint);
  gl.uniform3fv(Pp.u.uWC, GAME.water);
  gl.uniform1f(Pp.u.uCamY, e[1]);
  gl.uniform1f(Pp.u.uWL, V3.WL);
  gl.uniform3fv(Pp.u.uInkC, GAME.ink);
  gl.uniform3fv(Pp.u.uCloudC, GAME.cloud);
  gl.uniform3fv(Pp.u.uL, L);
  gl.uniform3fv(Pp.u.uSunC, GAME.sun.color);
  gl.uniform2fv(Pp.u.uWind, wind);
  gl.bindVertexArray(V3.quad);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  // down to the screen
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.f2);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.blitFramebuffer(0, 0, fw, fh, 0, 0, c.width, c.height, gl.COLOR_BUFFER_BIT, ss > 1 ? gl.LINEAR : gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindVertexArray(null);
  // labels, on a flat canvas over the 3D one
  const x2 = lc.getContext("2d");
  x2.clearRect(0, 0, lc.width, lc.height);
  const proj = (x, y, z) => {
    const o = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) o[r] = M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r];
    return o[3] <= 0 ? null : [((o[0] / o[3]) * 0.5 + 0.5) * lc.width, (0.5 - (o[1] / o[3]) * 0.5) * lc.height];
  };
  // cliff paths, as the editor draws them: an orange line along the curve a little over the floor, a square at each point
  if (V3.opts.cliffPaths)
    for (const cp of V3.cliffPaths || []) {
      const seg = cp.curve.map(q => proj(q[0], q[2] + 0.6, q[1]));
      x2.lineJoin = "round";
      for (const [lw, col] of [
        [3.2 * dpr, "rgba(0,0,0,.45)"],
        [1.6 * dpr, "rgb(240,160,50)"],
      ]) {
        x2.lineWidth = lw;
        x2.strokeStyle = col;
        x2.beginPath();
        let on = false;
        for (const p of seg) {
          if (!p) {
            on = false;
            continue;
          }
          if (on) x2.lineTo(p[0], p[1]);
          else {
            x2.moveTo(p[0], p[1]);
            on = true;
          }
        }
        x2.stroke();
      }
      for (const q of cp.points) {
        const p = proj(q[0], q[2] + 0.6, q[1]);
        if (!p) continue;
        const a = 3.5 * dpr;
        x2.fillStyle = "rgba(0,0,0,.5)";
        x2.fillRect(p[0] - a - dpr, p[1] - a - dpr, 2 * a + 2 * dpr, 2 * a + 2 * dpr);
        x2.fillStyle = "rgb(240,160,50)";
        x2.fillRect(p[0] - a, p[1] - a, 2 * a, 2 * a);
      }
    }
  if (!V3.opts.labels) return;
  x2.font = `600 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
  x2.textAlign = "center";
  x2.lineJoin = "round";
  for (const Lb of V3.labels || []) {
    const a = proj(Lb.x, Lb.y, Lb.z),
      b = proj(Lb.x, Lb.y + Lb.up, Lb.z);
    if (!a || !b) continue;
    const css = `rgb(${Lb.c.map(v => Math.round(v * 255)).join(",")})`;
    x2.lineWidth = 3 * dpr;
    x2.strokeStyle = "rgba(0,0,0,.55)";
    x2.beginPath();
    x2.moveTo(a[0], a[1]);
    x2.lineTo(b[0], b[1]);
    x2.stroke();
    x2.lineWidth = 1.4 * dpr;
    x2.strokeStyle = css;
    x2.stroke();
    x2.beginPath();
    x2.arc(a[0], a[1], 2.5 * dpr, 0, 2 * Math.PI);
    x2.fillStyle = css;
    x2.fill();
    x2.lineWidth = 3.5 * dpr;
    x2.strokeStyle = "rgba(0,0,0,.75)";
    x2.strokeText(Lb.text, b[0], b[1] - 4 * dpr);
    x2.fillStyle = css;
    x2.fillText(Lb.text, b[0], b[1] - 4 * dpr);
  }
}
