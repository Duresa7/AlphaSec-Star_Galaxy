import type { WorldKind } from '@/config/worlds';

/**
 * How the land of a detailed planet is made. These run once per planet and write into the six
 * faces of a cube, so they can afford far more than something drawn sixty times a second. Hashes
 * are whole numbers, so that every graphics chip makes the same world from the same seed.
 */

export const FILL_VERTEX = /* glsl */ `
  in vec3 position;
  out vec2 vAt;
  void main() {
    vAt = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const HEAD = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp samplerCube;
  in vec2 vAt;
  uniform int uFace;

  /** The direction from the middle of the planet, laid out as the faces of a cube are read. */
  vec3 outward() {
    float s = vAt.x, t = vAt.y;
    vec3 d;
    if (uFace == 0) d = vec3(1.0, -t, -s);
    else if (uFace == 1) d = vec3(-1.0, -t, s);
    else if (uFace == 2) d = vec3(s, 1.0, t);
    else if (uFace == 3) d = vec3(s, -1.0, -t);
    else if (uFace == 4) d = vec3(s, -t, 1.0);
    else d = vec3(-s, -t, -1.0);
    return normalize(d);
  }
`;

const NOISE = /* glsl */ `
  uniform vec3 uSeed;

  uvec3 mixed(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
  }
  vec3 hash3(ivec3 p) { return vec3(mixed(uvec3(p + 32768)) >> 8u) / 16777215.0; }
  vec3 hash3(int a, int b) { return hash3(ivec3(a, b, int(uSeed.x * 97.0) + 7)); }

  /** Smooth noise from about -1 to 1, with its slope. */
  vec4 noised(vec3 x) {
    ivec3 i = ivec3(floor(x));
    vec3 w = fract(x);
    vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
    vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
    #define G(o) (hash3(i + o) * 2.0 - 1.0)
    vec3 ga = G(ivec3(0, 0, 0)), gb = G(ivec3(1, 0, 0)), gc = G(ivec3(0, 1, 0)), gd = G(ivec3(1, 1, 0));
    vec3 ge = G(ivec3(0, 0, 1)), gf = G(ivec3(1, 0, 1)), gg = G(ivec3(0, 1, 1)), gh = G(ivec3(1, 1, 1));
    float va = dot(ga, w), vb = dot(gb, w - vec3(1, 0, 0)), vc = dot(gc, w - vec3(0, 1, 0)), vd = dot(gd, w - vec3(1, 1, 0));
    float ve = dot(ge, w - vec3(0, 0, 1)), vf = dot(gf, w - vec3(1, 0, 1)), vg = dot(gg, w - vec3(0, 1, 1)), vh = dot(gh, w - vec3(1, 1, 1));
    float k1 = vb - va, k2 = vc - va, k3 = ve - va;
    float k4 = va - vb - vc + vd, k5 = va - vc - ve + vg, k6 = va - vb - ve + vf;
    float k7 = -va + vb + vc - vd + ve - vf - vg + vh;
    float v = va + u.x * k1 + u.y * k2 + u.z * k3 + u.x * u.y * k4 + u.y * u.z * k5 + u.z * u.x * k6 + u.x * u.y * u.z * k7;
    vec3 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga)
      + u.x * u.y * (ga - gb - gc + gd) + u.y * u.z * (ga - gc - ge + gg) + u.z * u.x * (ga - gb - ge + gf)
      + u.x * u.y * u.z * (-ga + gb + gc - gd + ge - gf - gg + gh)
      + du * (vec3(k1, k2, k3) + u.yzx * vec3(k4, k5, k6) + u.zxy * vec3(k6, k4, k5) + u.yzx * u.zxy * k7);
    return vec4(v, d) * 1.35;
  }
  float noise(vec3 p) { return noised(p).x; }

  const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

  /** Clouds of noise from about 0 to 1, with 0.5 in the middle. */
  float fbm(vec3 p, int octaves) {
    float sum = 0.0, amp = 0.5;
    for (int i = 0; i < octaves; i++) { sum += amp * noise(p); amp *= 0.5; p = TURN * p * 2.03 + 3.7; }
    return 0.5 + 0.62 * sum;
  }

  /** Sharp crests that branch where the ones before them are high. From 0 to 1. */
  float ridges(vec3 p, int octaves) {
    float sum = 0.0, amp = 0.55, weight = 1.0;
    for (int i = 0; i < octaves; i++) {
      float n = 1.0 - abs(noise(p));
      n *= n * weight;
      weight = clamp(n * 1.8, 0.0, 1.0);
      sum += amp * n; amp *= 0.5; p = TURN * p * 2.09 + 1.3;
    }
    return clamp(sum, 0.0, 1.0);
  }

  /** Mountains worn down by water: detail gathers on the crests and leaves the slopes. */
  float worn(vec3 p, int octaves) {
    float sum = 0.0, amp = 0.5; vec3 slope = vec3(0.0); mat3 back = mat3(1.0);
    for (int i = 0; i < octaves; i++) {
      vec4 n = noised(p);
      slope += back * n.yzw * amp * 1.2;
      sum += amp * (1.0 - abs(n.x)) / (1.0 + dot(slope, slope) * 0.9);
      amp *= 0.52; p = TURN * p * 2.05; back = back * transpose(TURN);
    }
    return clamp(sum * 1.15, 0.0, 1.0);
  }

  /** The nearest two of scattered points: how far, and which. */
  struct Cell { float near; float next; ivec3 id; vec3 at; };
  Cell cells(vec3 x) {
    ivec3 base = ivec3(floor(x)); vec3 f = fract(x);
    Cell c; c.near = 9.0; c.next = 9.0; c.id = base; c.at = x;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec3 o = ivec3(i, j, k);
      vec3 r = vec3(o) + 0.1 + 0.8 * hash3(base + o) - f;
      float d = dot(r, r);
      if (d < c.near) { c.next = c.near; c.near = d; c.id = base + o; c.at = x + r; }
      else if (d < c.next) c.next = d;
    }
    c.near = sqrt(c.near); c.next = sqrt(c.next);
    return c;
  }

  /** Bowls with a raised rim and a middle peak in the large ones. */
  float craters(vec3 d, float amount) {
    float sum = 0.0, freq = 2.6, deep = 1.0;
    for (int i = 0; i < 4; i++) {
      Cell c = cells(d * freq + uSeed + float(i) * 17.0);
      vec3 pick = hash3(c.id + 91);
      float radius = 0.16 + 0.3 * pick.y;
      float x = c.near / radius * (1.0 + 0.09 * noise(d * freq * 5.0 + uSeed));
      float bowl = x < 1.0 ? (x * x - 1.0) * 0.85 + 0.32 * smoothstep(0.32, 0.0, x) * step(float(i), 1.5) : 0.0;
      bowl = max(bowl, -0.55 - 0.1 * x);
      float rim = 0.42 * exp(-pow((x - 1.0) * (x < 1.0 ? 7.0 : 3.2), 2.0));
      sum += (bowl + rim) * deep * radius * smoothstep(1.0 - amount * 0.85, 1.06 - amount * 0.85, pick.x);
      freq *= 2.1; deep *= 0.52;
    }
    return sum;
  }

  float steps(float x, float count) {
    float s = x * count, f = fract(s);
    return (floor(s) + smoothstep(0.62, 0.95, f)) / count;
  }
  vec3 bend(vec3 d, float freq, float by) {
    vec3 p = d * freq + uSeed * 1.7;
    return d + by * vec3(noise(p), noise(p + 31.4), noise(p + 67.9));
  }
`;

const SETTINGS = /* glsl */ `
  uniform float uMountains, uCanyons, uCraters, uRocks, uWater;
`;

/**
 * Each kind of land writes its height, from 0 to 1, and up to three things about the place that
 * its colours need: `a`, `b` and `c`.
 */
const LAND: Record<WorldKind, string> = {
  /* a: how far up a mesa. b: how deep in a gorge. c: dunes. */
  canyon: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(d, 1.9, 0.16);
      vec3 rough = bend(q, 7.0, 0.022);
      float region = fbm(rough * 1.7 + uSeed, 6);
      float edge = 0.68 - 0.24 * uRocks;
      float up = smoothstep(edge, edge + 0.16, region);
      float mesa = steps(up, 4.0) * 0.8 + up * 0.2;
      float lone = smoothstep(0.66, 0.7, fbm(rough * 7.5 + uSeed + 9.0, 4)) * smoothstep(edge - 0.16, edge - 0.02, region) * uRocks;
      mesa = max(mesa, lone * 0.62);

      vec3 g = bend(q, 4.0, 0.07);
      float fray = fbm(d * 24.0 + uSeed + 3.0, 5) - 0.5;
      float wide = abs(noise(g * 1.9 + uSeed + 40.0) + 0.3 * noise(g * 4.6 + uSeed)) + 0.09 * fray;
      float thin = abs(noise(g * 5.6 + uSeed + 80.0) + 0.45 * noise(g * 11.0 + uSeed)) + 0.2 * fray;
      // A gorge narrows and ends, and its side arms only reach a little way out.
      float reach = smoothstep(0.42, 0.66, fbm(d * 1.9 + uSeed + 5.0, 3));
      float gorge = 1.0 - smoothstep(0.0, 0.001 + 0.17 * uCanyons * reach, max(wide, 0.0));
      float near = 1.0 - smoothstep(0.05, 0.4 * uCanyons + 0.06, wide);
      float side = (1.0 - smoothstep(0.0, 0.001 + 0.16 * uCanyons * max(near * reach, up * 0.45 * smoothstep(0.5, 0.6, fbm(d * 3.3 + uSeed + 44.0, 3))), max(thin, 0.0))) * 0.62;
      float cut = steps(max(gorge, side), 4.0) * step(0.001, uCanyons);

      float range = smoothstep(0.5, 0.72, fbm(q * 1.5 + uSeed + 21.0, 4));
      float peaks = worn(q * 4.2 + uSeed, 7) * range;

      float away = 1.0 - max(up, cut);
      vec3 w = bend(d, 3.0, 0.12);
      float crest = 1.0 - abs(sin(dot(w, vec3(31.0, 74.0, 22.0)) + 3.0 * noise(w * 6.0 + uSeed)));
      float dunes = crest * crest * away * smoothstep(0.35, 0.6, fbm(d * 2.4 + uSeed + 60.0, 3));

      float h = 0.34 + 0.03 * fbm(d * 9.0 + uSeed, 4) + 0.012 * dunes;
      h += mesa * (0.1 + 0.2 * uRocks) + peaks * 0.55 * uMountains;
      h -= cut * (0.12 + 0.2 * uCanyons);
      h += craters(d, uCraters) * 0.3 * step(0.001, uCraters);
      h += (0.012 * fbm(d * 46.0 + uSeed, 4) + 0.014 * ridges(d * 22.0 + uSeed, 3)) * (0.2 + mesa + range * uMountains + cut);
      return vec4(h, max(mesa, range * uMountains * peaks * 1.5), cut, dunes);
    }
  `,
  /* a: how deep under water. b: bare rock. c: how high and thick the trees are. */
  jungle: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(d, 1.8, 0.2);
      vec3 rough = bend(bend(q, 6.0, 0.035), 19.0, 0.01);
      float region = fbm(rough * 1.7 + uSeed, 7);
      // No seas: black lakes and arms of water that wind between the ridges.
      float arms = abs(noise(rough * 1.7 + uSeed + 90.0) + 0.45 * noise(rough * 4.1 + uSeed + 7.0));
      float basin = region + 0.34 * smoothstep(0.0, 0.34, arms);
      float above = basin - mix(0.42, 1.0, uWater);
      float dry = smoothstep(0.0, 0.03, above);
      // Ridges in long rows, sharp enough to stand out of the trees.
      vec3 r = bend(q, 3.0, 0.08);
      float belt = 1.0 - abs(noise(r * 1.9 + uSeed + 13.0));
      float range = smoothstep(1.0 - 0.2 * uMountains, 1.05, belt + 0.34 * (fbm(q * 4.0 + uSeed, 3) - 0.5)) * smoothstep(0.0, 0.1, above);
      float peaks = clamp(worn(q * 4.4 + uSeed, 8) * 0.75 + ridges(q * 9.0 + uSeed + 6.0, 5) * 0.45, 0.0, 1.0) * range;
      vec3 g = bend(bend(q, 5.0, 0.06), 17.0, 0.012);
      float bed = abs(noise(g * 3.6 + uSeed + 50.0) + 0.42 * noise(g * 8.0 + uSeed));
      float valley = (1.0 - smoothstep(0.0, 0.03 + 0.15 * uCanyons, bed)) * dry * step(0.001, uCanyons);
      float river = (1.0 - smoothstep(0.012, 0.03, bed)) * dry * (1.0 - smoothstep(0.16, 0.34, above)) * (1.0 - range);
      // Trees in clumps of clumps, so that they look thick from far away and from close by.
      Cell clump = cells(d * 24.0 + uSeed + 3.0), crown = cells(d * 82.0 + uSeed);
      float thick = 0.55 * (0.85 - clump.near) + 0.45 * (0.8 - crown.near) + 0.35 * (fbm(d * 9.0 + uSeed + 21.0, 4) - 0.4);
      float trees = clamp(thick, 0.0, 1.0) * dry * (1.0 - smoothstep(0.3, 0.55, peaks)) * (1.0 - river);
      float h = 0.3 + 0.03 * dry + clamp(above, 0.0, 0.4) * 0.3 + 0.07 * dry * worn(q * 7.0 + uSeed + 2.0, 5);
      h += peaks * 0.86 * uMountains + trees * 0.085;
      h -= valley * (0.03 + 0.17 * uCanyons) * (0.35 + peaks);
      h += craters(d, uCraters) * 0.6 * dry;
      float under = above < 0.0 ? 0.25 + 0.75 * clamp(-above * 7.0, 0.0, 1.0) : river > 0.5 ? 0.6 : 0.0;
      return vec4(under > 0.0 ? 0.3 : max(h, 0.3), under, peaks, trees);
    }
  `,
  /* a: lit lines. b: how lively the block is. c: how deep between the buildings. */
  city: /* glsl */ `
    float hashOf(vec2 cell, vec2 also) {
      return hash3(ivec3(int(cell.x), int(cell.y), int(also.x * 911.0 + also.y * 5077.0))).x;
    }
    /** One size of building block: how high, how much street, and a number for each. */
    vec3 blocks(vec2 p, float freq, vec2 also, float street) {
      vec2 g = p * freq; vec2 cell = floor(g); vec2 f = fract(g);
      if (hashOf(cell, also + 0.3) > 0.62) { g.x *= 2.0; cell.x = floor(g.x) + 4000.0; f.x = fract(g.x); }
      vec2 rim = min(f, 1.0 - f);
      float gap = 1.0 - smoothstep(street * 0.6, street, min(rim.x, rim.y));
      return vec3(hashOf(cell, also), gap, hashOf(cell, also + 0.7));
    }
    vec4 land(vec3 d) {
      vec3 q = bend(d, 3.0, 0.02);
      Cell c = cells(q * 3.1 + uSeed);
      vec3 who = hash3(c.id + 5);
      vec3 up = normalize(c.at - uSeed);
      vec3 side = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
      side = normalize(side * cos(who.x * 6.283) + cross(up, side) * sin(who.x * 6.283));
      vec2 p = vec2(dot(d, side), dot(d, cross(up, side)));

      float lively = smoothstep(0.32, 0.68, fbm(d * 2.1 + uSeed + 7.0, 4));
      vec3 big = blocks(p, 15.0, who.xy, 0.05);
      vec3 mid = blocks(p, 46.0, who.yz, 0.09);
      vec3 fine = blocks(p, 138.0, who.zx, 0.16);
      float between = (1.0 - smoothstep(0.015, 0.045, c.next - c.near)) * step(0.35, hash3(c.id + 77).x);
      float quarter = smoothstep(0.3, 0.7, fbm(d * 4.2 + uSeed + 19.0, 4));

      float level = 0.3 * who.z * quarter + 0.42 * big.x * big.x * (0.4 + quarter) + 0.26 * mid.x * quarter + 0.1 * fine.x;
      float tower = smoothstep(0.86, 0.9, mid.z) * smoothstep(0.3, 0.7, lively);
      float spire = smoothstep(0.93, 0.95, fine.z) * tower;
      float street = max(max(big.y * 0.8, mid.y * 0.4 * step(0.35, mid.z)), fine.y * 0.14);
      float lines = max(big.y * 0.8, mid.y * 0.3) * lively * (0.4 + 0.6 * step(0.5, big.z));
      float glow = lively;

      // Ring districts, joined by long avenues.
      float amount = uRocks * 26.0;
      vec3 last = vec3(0.0); float lastR = 0.0;
      for (int i = 0; i < 26; i++) {
        float there = clamp(amount - float(i), 0.0, 1.0);
        if (there <= 0.0) break;
        vec3 r = hash3(i, 3);
        float z = r.x * 1.84 - 0.92, a = r.y * 6.2832;
        vec3 at = vec3(sqrt(1.0 - z * z) * cos(a), z, sqrt(1.0 - z * z) * sin(a));
        float radius = (i < 3 ? 0.27 : 0.07) + 0.15 * r.z * r.z;
        float away = acos(clamp(dot(d, at), -1.0, 1.0)), x = away / radius;
        if (x < 1.3) {
          float in1 = 1.0 - smoothstep(1.0, 1.03, x);
          vec3 s = normalize(cross(at, vec3(0.31, 0.9, 0.2)));
          float turn = atan(dot(d, cross(at, s)), dot(d, s)) / 6.2832 + 0.5;
          float count = 6.0 + floor(r.z * 4.0) * 2.0;
          float w = 0.016 / radius;
          float rings = 0.0;
          for (int k = 1; k <= 4; k++) rings = max(rings, 1.0 - smoothstep(w * 0.12, w * 0.3, abs(x - float(k) * 0.25 + 0.02)));
          float spokes = (1.0 - smoothstep(0.0, w * 0.28, abs(fract(turn * count + 0.5) - 0.5) / count * 6.2832 * x)) * step(0.1, x);
          float ringed = floor(x * 4.0);
          float wedge = floor(turn * count * (1.0 + ringed));
          float h1 = hashOf(vec2(wedge, ringed), who.xx * 0.0 + float(i) * 0.013);
          float tier = 0.78 - 0.17 * ringed + 0.2 * h1 + 0.09 * fine.x;
          tier = mix(tier, 1.0, 1.0 - smoothstep(0.07, 0.09, x));
          level = mix(level, tier, in1 * there);
          tower *= 1.0 - in1 * there; spire *= 1.0 - in1 * there;
          street = mix(street, max(max(rings, spokes * 0.7), fine.y * 0.25), in1 * there);
          lines = mix(lines, max(rings, spokes * 0.6), in1 * there);
          glow = mix(glow, 0.75, in1 * there);
          between *= 1.0 - in1 * there;
        }
        if (i > 0) {
          vec3 n = normalize(cross(last, at));
          float off = abs(dot(d, n));
          float along = step(0.0, dot(cross(last, d), n)) * step(0.0, dot(cross(d, at), n));
          float outside = smoothstep(radius, radius * 1.02, away) * smoothstep(lastR, lastR * 1.02, acos(clamp(dot(d, last), -1.0, 1.0)));
          float road = (1.0 - smoothstep(0.002, 0.006, off)) * along * outside * there;
          lines = max(lines, road * 0.9);
          street = max(street, (1.0 - smoothstep(0.004, 0.008, off)) * along * outside * there);
        }
        last = at; lastR = radius;
      }

      street = max(street, between);
      lines = max(lines, between * 0.5 * lively);
      // Ruins: whole quarters broken down.
      float ruin = smoothstep(0.62 - 0.4 * uCraters, 0.7 - 0.36 * uCraters, fbm(d * 2.6 + uSeed + 33.0, 5)) * step(0.001, uCraters);
      float rubble = fbm(d * 40.0 + uSeed, 4);
      level = mix(level, level * 0.35 * rubble + 0.2 * rubble, ruin);
      tower *= 1.0 - ruin; spire *= 1.0 - ruin;
      lines *= 1.0 - 0.94 * ruin; glow *= 1.0 - 0.96 * ruin; street *= 1.0 - 0.7 * ruin;

      float h = 0.3 + level * (0.14 + 0.4 * uMountains) + (tower * 0.12 + spire * 0.22) * uMountains;
      h -= street * (0.05 + 0.27 * uCanyons);
      h += craters(d, uCraters * 0.6) * 0.3 * step(0.001, uCraters);
      h += (fbm(d * 3.0 + uSeed, 3) - 0.5) * 0.1;
      return vec4(h, lines, glow * (0.25 + 0.75 * mid.z), clamp(street + ruin * 0.4, 0.0, 1.0));
    }
  `,
  /* a: how deep under water. b: how much of a mountain. c: rivers and lakes. */
  forest: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(d, 1.5, 0.22);
      vec3 rough = bend(bend(q, 5.0, 0.04), 16.0, 0.012);
      float region = fbm(rough * 1.35 + uSeed, 8);
      float shore = mix(0.3, 0.66, uWater), above = region - shore;
      float dry = smoothstep(0.0, 0.035, above);
      float belt = 1.0 - abs(noise(q * 1.5 + uSeed + 13.0));
      float range = smoothstep(0.86 - 0.34 * uMountains, 1.0, belt + 0.25 * (fbm(q * 4.0 + uSeed, 3) - 0.5)) * smoothstep(0.0, 0.1, above);
      float peaks = worn(q * 4.0 + uSeed, 8) * range;
      peaks = clamp(peaks * 0.8 + 0.3 * range * ridges(q * 11.0 + uSeed + 6.0, 5), 0.0, 1.0);
      float hills = worn(q * 7.0 + uSeed + 3.0, 6) * dry;
      vec3 g = bend(q, 6.0, 0.05);
      float bed = abs(noise(g * 3.1 + uSeed + 50.0) + 0.5 * noise(g * 7.0 + uSeed)) + 0.05 * (fbm(d * 30.0 + uSeed, 3) - 0.5);
      float valley = (1.0 - smoothstep(0.0, 0.03 + 0.14 * uCanyons, bed)) * dry * step(0.001, uCanyons);
      float water = (1.0 - smoothstep(0.006, 0.02, bed)) * dry * (1.0 - smoothstep(0.1, 0.22, above));
      float h = 0.3 + 0.016 * dry + clamp(above, 0.0, 0.3) * 0.25 + hills * 0.07 + peaks * 0.72 * uMountains;
      h -= valley * 0.17 * uCanyons * (0.12 + 0.9 * peaks);
      h += craters(d, uCraters) * 0.22 * dry;
      h += 0.012 * dry * fbm(d * 60.0 + uSeed, 3) * (1.0 - range);
      return vec4(max(h, 0.3), above < 0.0 ? 0.2 + 0.8 * clamp(-above * 5.5, 0.0, 1.0) : 0.0, peaks * uMountains, water);
    }
  `,
  /* a: how deep in a pool. b: rotten forest. c: what floats on the water, by pool. */
  swamp: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(bend(d, 2.0, 0.22), 8.0, 0.04);
      float rough = fbm(d * 28.0 + uSeed, 4) - 0.5;
      float region = fbm(q * 1.5 + uSeed, 6);
      // Pools of every size, each at its own level behind its own banks.
      Cell big = cells(q * 5.2 + uSeed), part = cells(q * 13.0 + uSeed + 8.0);
      vec3 who = hash3(big.id + 9), what = hash3(part.id + 19);
      float divided = step(0.4, who.z);
      float shore = big.next - big.near + 0.16 * rough;
      float inner = part.next - part.near + 0.2 * rough;
      float level = who.x * 0.6 + divided * what.x * 0.4;
      float flooded = smoothstep(-0.05, 0.05, mix(0.2, 0.86, uWater) - mix(who.y, what.y, divided * 0.6) + 0.5 * (0.5 - region));
      float bank = max(1.0 - smoothstep(0.03, 0.13, shore), (1.0 - smoothstep(0.03, 0.14, inner)) * divided * 0.8);
      // Channels wind through all of it, with the mud they carry piled up on both sides.
      vec3 g = bend(bend(d, 3.0, 0.14), 11.0, 0.025);
      float bed = abs(noise(g * 2.0 + uSeed + 50.0) + 0.42 * noise(g * 4.7 + uSeed + 4.0));
      float wide = 0.02 + 0.13 * uCanyons;
      float channel = (1.0 - smoothstep(wide * 0.55, wide, bed + 0.05 * rough)) * step(0.001, uCanyons);
      float levee = (1.0 - smoothstep(wide, wide * 2.4, bed)) * step(0.001, uCanyons);
      // Woods stand on what is dry, in clumps, half of them fallen in.
      float woods = smoothstep(0.53, 0.6, fbm(bend(d, 4.0, 0.12) * 3.6 + uSeed + 31.0, 5) + 0.12 * (region - 0.5));
      woods *= 1.0 - channel;
      Cell crown = cells(d * 74.0 + uSeed);
      float leaves = (0.75 - crown.near) * step(0.3, hash3(crown.id + 2).x);
      // Mounds, some of them with a hollow top.
      Cell m = cells(q * 6.5 + uSeed + 60.0);
      vec3 pick = hash3(m.id + 5);
      float x = m.near / (0.3 + 0.3 * pick.y) * (1.0 + 0.5 * rough);
      float mound = (1.0 - smoothstep(0.0, 1.0, x)) * step(1.0 - 0.8 * uRocks, pick.x);
      mound -= 0.45 * (1.0 - smoothstep(0.1, 0.3, x)) * step(0.5, pick.z) * step(1.0 - 0.8 * uRocks, pick.x);
      float range = smoothstep(0.52, 0.7, fbm(q * 1.6 + uSeed + 23.0, 4));
      float peaks = worn(q * 4.0 + uSeed, 7) * range;

      float floor1 = 0.25 + 0.17 * level;
      float h = floor1 + bank * 0.13 * (0.7 + 0.6 * ridges(q * 15.0 + uSeed, 4));
      h = max(h, 0.3 + levee * 0.13 * (0.6 + 0.8 * region));
      float dry = max(max(bank, levee), 1.0 - flooded);
      h += (1.0 - flooded) * (0.05 + 0.07 * ridges(q * 6.0 + uSeed, 5));
      h += woods * (0.08 + 0.06 * leaves + 0.05 * rough);
      h += max(mound, -0.2) * 0.42 * uRocks + peaks * 0.62 * uMountains;
      float hit = craters(d, uCraters);
      h += hit * 0.6;
      float deep = 0.0;
      bool pool = flooded > 0.5 && h < floor1 + 0.05 && woods < 0.5;
      if (pool) { h = floor1; deep = 0.25 + 0.75 * smoothstep(0.1, 0.5, min(shore, mix(1.0, inner, divided))); }
      if (channel > 0.4 && mound < 0.2) { h = 0.2; deep = 0.5 + 0.5 * channel; }
      // Higher water runs together over whatever is low.
      float line = mix(0.17, 0.47, uWater);
      bool drowned = h < line && mound < 0.3;
      if (drowned) { deep = max(deep, 0.35 + 0.65 * smoothstep(0.0, 0.12, line - h)); h = line; }
      float slime = drowned && level < 0.5 ? 0.0 : fract(who.z * 7.3 + divided * what.z * 3.7);
      return vec4(h, deep, clamp(woods * (0.6 + 0.8 * leaves), 0.0, 1.0), channel > 0.4 ? 0.0 : slime);
    }
  `,
  /* a: how deep in a crevasse. b: bare rock. c: smooth, wind-blown snow. */
  ice: /* glsl */ `
    float rift(vec3 p, float width) {
      Cell c = cells(p);
      return 1.0 - smoothstep(0.0, width, c.next - c.near);
    }
    vec4 land(vec3 d) {
      vec3 q = bend(d, 2.0, 0.18);
      float sheet = fbm(q * 1.5 + uSeed, 6);
      float shelf = steps(smoothstep(0.38, 0.72, sheet), 3.0);
      float where = smoothstep(0.38, 0.62, fbm(d * 2.0 + uSeed + 5.0, 4));
      vec3 jag = bend(bend(q, 9.0, 0.03), 30.0, 0.006);
      float lane = abs(noise(jag * 1.7 + uSeed + 11.0) + 0.32 * noise(jag * 4.2 + uSeed));
      float wide = (1.0 - smoothstep(0.0, 0.004 + 0.13 * uCanyons * smoothstep(0.3, 0.7, where), lane)) * smoothstep(0.3, 0.45, where);
      float split = abs(noise(jag * 5.2 + uSeed + 30.0) + 0.4 * noise(jag * 11.0 + uSeed));
      float reach = where * smoothstep(0.55, 0.1, lane);
      float mid = (1.0 - smoothstep(0.0, 0.004 + 0.12 * uCanyons * reach, split)) * 0.6 * smoothstep(0.1, 0.35, reach);
      mid = max(mid, rift(jag * 7.0 + uSeed, 0.05) * smoothstep(0.3, 0.05, lane) * where * 0.35);
      // Whole fields of thin ones side by side, where the ice is pulled apart.
      vec3 pull = normalize(hash3(3, 8) - 0.5);
      float comb = abs(sin(dot(jag, pull) * 95.0 + 5.0 * noise(q * 5.0 + uSeed)));
      float field = (1.0 - smoothstep(0.0, 0.32, comb)) * smoothstep(0.52, 0.66, fbm(d * 3.4 + uSeed + 61.0, 3)) * 0.42;
      float cut = max(max(wide, mid), field) * step(0.001, uCanyons);
      float range = smoothstep(0.5, 0.68, fbm(q * 1.8 + uSeed + 31.0, 4));
      float peaks = worn(q * 4.4 + uSeed, 8) * range;
      float push = ridges(q * 6.0 + uSeed + 9.0, 5) * (1.0 - range);
      vec3 w = bend(d, 4.0, 0.1);
      float drift = noise(vec3(w.x * 14.0, w.y * 46.0, w.z * 14.0) + uSeed);
      float h = 0.34 + 0.1 * shelf + 0.05 * push + 0.012 * drift + peaks * 0.66 * uMountains;
      h -= cut * (0.06 + 0.22 * uCanyons);
      h += craters(d, uCraters) * 0.3;
      h += 0.012 * fbm(d * 50.0 + uSeed, 3);
      return vec4(h, cut, peaks * uMountains, clamp(drift * 0.5 + 0.5, 0.0, 1.0));
    }
  `,
  /* a: how hot. b: how high up a volcano. c: cracks in the crust. */
  lava: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(d, 2.0, 0.2);
      vec3 jag = bend(q, 9.0, 0.035);
      float region = fbm(jag * 1.6 + uSeed, 6);
      // Rivers of it run between the plates of the crust and gather in lakes.
      vec3 g = bend(jag, 4.0, 0.06);
      float bed = abs(noise(g * 2.1 + uSeed + 40.0) + 0.42 * noise(g * 5.0 + uSeed)) + 0.06 * (fbm(d * 26.0 + uSeed, 4) - 0.5);
      float river = 1.0 - smoothstep(0.0, 0.015 + 0.11 * uCanyons, bed);
      float arm = 1.0 - smoothstep(0.0, 0.012 + 0.09 * uCanyons, abs(noise(g * 6.0 + uSeed + 80.0) + 0.4 * noise(g * 12.0 + uSeed)));
      river = max(river, arm * 0.75 * smoothstep(0.55, 0.38, region));
      float lake = smoothstep(0.4, 0.34, region + 0.09 * (1.0 - uCanyons));
      Cell p = cells(jag * 13.0 + uSeed);
      float crack = 1.0 - smoothstep(0.0, 0.09, p.next - p.near);
      // Volcanoes.
      float cone = 0.0, mouth = 0.0;
      Cell v = cells(d * 3.4 + uSeed + 70.0);
      vec3 pick = hash3(v.id + 21);
      float x = v.near / (0.24 + 0.22 * pick.y);
      if (pick.x < uMountains) {
        float flank = 0.12 * noise(vec3(atan(d.z, d.x) * 5.0, d.y * 14.0, x * 1.5) * 2.0 + uSeed);
        cone = pow(clamp(1.0 - x + flank * x, 0.0, 1.0), 1.7);
        mouth = 1.0 - smoothstep(0.1, 0.19, x);
      }
      float peaks = worn(q * 4.0 + uSeed, 7) * smoothstep(0.52, 0.7, region);
      river *= 0.55 + 0.6 * smoothstep(0.3, 0.6, fbm(d * 5.0 + uSeed + 12.0, 3));
      float hot = max(max(river, lake * 0.9), mouth);
      hot = clamp(hot * (1.0 - 0.9 * cone * (1.0 - mouth)), 0.0, 1.0);
      float skin = smoothstep(0.42, 0.75, fbm(bend(d, 6.0, 0.08) * 11.0 + uSeed, 4));
      float h = 0.36 + 0.09 * smoothstep(0.35, 0.7, region) + 0.05 * hash3(p.id).x * (1.0 - hot) + peaks * 0.42 * uMountains;
      h += cone * 0.6 - mouth * 0.2;
      h -= max(river, lake) * (0.05 + 0.14 * uCanyons) * (1.0 - cone) + crack * 0.03;
      h += craters(d, uCraters) * 0.3;
      h += 0.03 * ridges(d * 24.0 + uSeed, 4) * (1.0 - hot);
      float crust = ridges(bend(d, 7.0, 0.05) * 15.0 + uSeed, 4);
      return vec4(h, hot * mix(1.0, 0.3, skin * (1.0 - mouth)) * (0.45 + 0.95 * crust), max(cone, peaks * 0.6), crack * smoothstep(0.62, 0.35, region));
    }
  `,
  /* a: how deep under water. b: how much of a mountain. c: reefs. */
  islands: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 rough = bend(bend(d, 5.0, 0.09), 17.0, 0.028);
      float ground = -9.0;
      // Chains of them, each a trail of peaks that grows smaller and lower.
      for (int i = 0; i < 16; i++) {
        vec3 r = hash3(i, 21), r2 = hash3(i, 22);
        float z = r.x * 1.7 - 0.85, a = r.y * 6.2832;
        vec3 at = vec3(sqrt(1.0 - z * z) * cos(a), z, sqrt(1.0 - z * z) * sin(a));
        vec3 way = normalize(cross(at, r2 - 0.5)), bow = cross(at, way) * (r2.x - 0.5) * 0.16;
        for (int k = 0; k < 7; k++) {
          float along = float(k);
          vec3 r3 = hash3(i * 16 + k, 23);
          vec3 c = normalize(at + way * along * (0.1 + 0.04 * r.z) + bow * along * along * 0.2 + (r3 - 0.5) * 0.06);
          float size = (0.045 + 0.13 * r2.y * r2.y) * (1.0 - along * 0.1) * (0.45 + 1.0 * r3.x) * (0.75 + 0.7 * (1.0 - uWater));
          ground = max(ground, 1.0 - distance(rough, c) / size);
        }
      }
      float broad = fbm(rough * 1.6 + uSeed, 6);
      ground = max(ground, (broad - mix(0.42, 0.82, uWater)) * 5.0);
      float around = ground;
      ground += 0.75 * (fbm(d * 12.0 + uSeed, 6) - 0.5) * smoothstep(-0.4, 0.1, around);
      float above = ground - 0.18;
      float dry = smoothstep(0.0, 0.05, above);
      float peaks = worn(d * 9.0 + uSeed, 7) * smoothstep(0.02, 0.5, above);
      vec3 g = bend(d, 8.0, 0.03);
      float cut = (1.0 - smoothstep(0.0, 0.03 + 0.14 * uCanyons, abs(noise(g * 8.0 + uSeed)))) * dry * step(0.001, uCanyons);
      float reef = smoothstep(-0.12 - 0.5 * uRocks, 0.0, above) * smoothstep(-0.7, -0.1, around) * step(0.001, uRocks);
      float shoal = smoothstep(0.64, 0.8, fbm(bend(d, 3.0, 0.2) * 4.0 + uSeed + 41.0, 5)) * uRocks;
      reef = max(reef, shoal * 0.7) * (0.75 + 0.25 * noise(d * 45.0 + uSeed));
      float h = 0.3 + 0.03 * dry + peaks * (0.12 + 0.75 * uMountains) - cut * 0.12 * uCanyons * (0.3 + peaks);
      h += craters(d, uCraters) * 0.2 * dry;
      return vec4(max(h, 0.3), above < 0.0 ? 0.15 + 0.85 * clamp(-above * 0.9, 0.0, 1.0) : 0.0, peaks * (0.3 + uMountains), reef);
    }
  `,
  /* a: how much light comes through. b: crystal, not ground. c: the number of a facet. */
  crystal: /* glsl */ `
    /** Shards that lean this way and that, cut off flat. Gives a height and a facet. */
    vec2 shards(vec3 p, float lean) {
      Cell c = cells(p);
      vec3 tilt = hash3(c.id + 15) - 0.5, pick = hash3(c.id + 4);
      float face = dot(p - c.at, tilt) * lean;
      float side = c.next - c.near;
      float body = smoothstep(0.0, 0.16, side);
      return vec2((pick.x * 0.75 + face) * body, pick.z);
    }
    vec4 land(vec3 d) {
      vec3 q = bend(d, 1.8, 0.2);
      float region = fbm(bend(q, 7.0, 0.03) * 1.7 + uSeed, 6);
      float grove = smoothstep(0.62 - 0.36 * uRocks, 0.8 - 0.36 * uRocks, region + 0.1 * noise(q * 5.0 + uSeed)) * step(0.001, uRocks);
      vec2 large = shards(d * 6.0 + uSeed, 1.9), mid = shards(d * 13.0 + uSeed, 1.7), fine = shards(d * 30.0 + uSeed, 1.2);
      float stand = (large.x * 0.75 + mid.x * 0.3 * large.x + fine.x * 0.05) * grove;
      float range = smoothstep(0.5, 0.72, fbm(q * 1.6 + uSeed + 33.0, 4));
      float peaks = worn(q * 4.0 + uSeed, 7) * range;
      vec3 g = bend(bend(q, 6.0, 0.05), 20.0, 0.01);
      float bed = abs(noise(g * 2.6 + uSeed + 40.0) + 0.4 * noise(g * 6.0 + uSeed));
      float cut = (1.0 - smoothstep(0.0, 0.01 + 0.12 * uCanyons, bed)) * step(0.001, uCanyons);
      float h = 0.33 + 0.05 * fbm(q * 9.0 + uSeed, 6) + 0.04 * ridges(q * 13.0 + uSeed, 4) + max(stand, 0.0) * 0.72 + peaks * 0.5 * uMountains;
      h -= cut * (0.05 + 0.22 * uCanyons);
      h += craters(d, uCraters) * 0.3;
      float through = max(grove * smoothstep(0.42, 0.06, abs(mid.y - 0.5)) * 0.5, cut * cut * 0.95);
      return vec4(h, through, max(grove, 0.0), fract(large.y * 7.0) * 0.65 + mid.y * 0.35);
    }
  `,
  /* a: how glowing the wound. b: layers of a broken edge. c: how far down. */
  broken: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = bend(d, 2.0, 0.12);
      vec3 jag = bend(d, 11.0, 0.02);
      float turn = 0.55 + (hash3(2, 9).x - 0.5) * 1.7;
      vec3 at = normalize(vec3(sin(turn), 0.12 + 0.4 * (hash3(2, 9).y - 0.4), cos(turn)));
      Cell plate = cells(jag * 2.7 + uSeed);
      Cell chunk = cells(jag * 7.5 + uSeed + 13.0);
      vec3 who = hash3(plate.id + 31), what = hash3(chunk.id + 32);
      vec3 from = normalize(mix(chunk.at - uSeed - 13.0, d * 7.5, 0.25));
      float size = 0.18 + 0.72 * uRocks;
      float away = acos(clamp(dot(from, at), -1.0, 1.0)) / size + 0.34 * (what.x - 0.5);
      float hole = (1.0 - smoothstep(0.35, 1.0, away)) * step(0.001, uRocks);
      float deep = steps(hole, 5.0);
      deep = clamp(deep + (what.y - 0.6) * 0.3 * step(0.01, hole), 0.0, 1.0);
      float strain = exp(-max(away - 0.6, 0.0) * 1.3);
      float gap = plate.next - plate.near;
      float width = (0.03 + 0.13 * uCanyons) * (0.35 + 0.9 * strain);
      float crack = (1.0 - smoothstep(width * 0.25, width, gap)) * step(0.001, uCanyons);
      float hair = (1.0 - smoothstep(0.02, 0.07, chunk.next - chunk.near)) * smoothstep(0.3, 0.8, strain) * step(0.001, uCanyons);
      float region = fbm(q * 1.9 + uSeed, 6);
      float peaks = worn(q * 4.4 + uSeed, 7) * smoothstep(0.45, 0.68, region);
      float h = 0.7 + (who.x - 0.5) * (0.06 + 0.1 * strain) * uCanyons + 0.05 * (region - 0.5);
      h += peaks * 0.16 * uMountains + craters(d, uCraters) * 0.12;
      h += 0.012 * ridges(d * 20.0 + uSeed, 4);
      h -= max(crack * (0.1 + 0.2 * uCanyons), hair * 0.05);
      h -= deep * 0.56 + deep * 0.05 * fbm(d * 26.0 + uSeed, 4);
      float glow = max(crack * (0.7 + 0.5 * strain), hair * 0.55);
      glow = max(glow, smoothstep(0.55, 0.95, deep) * (0.35 + 0.65 * smoothstep(0.1, 0.0, chunk.next - chunk.near)));
      return vec4(clamp(h, 0.0, 1.0), glow, smoothstep(0.02, 0.2, deep), deep);
    }
  `,
  /* a: which colour. b: how stormy. c: bright high cloud. */
  gas: /* glsl */ `
    vec4 land(vec3 d) {
      vec3 q = d; float eye = 0.0, wall = 0.0, calm = 0.0;
      for (int i = 0; i < 7; i++) {
        vec3 r = hash3(i, 41);
        vec3 r2 = hash3(i, 42);
        float z = (i % 2 == 0 ? -1.0 : 1.0) * (0.12 + 0.45 * r.x), a = r.y * 6.2832;
        vec3 at = vec3(sqrt(1.0 - z * z) * cos(a), z, sqrt(1.0 - z * z) * sin(a));
        float radius = (i == 0 ? 0.3 : 0.07 + 0.11 * r2.x);
        // Wider than high, as the winds on both sides pull at them.
        vec3 east = normalize(cross(vec3(0, 1, 0), at)), north = cross(at, east);
        float x = length(vec2(dot(d, east) * 0.62, dot(d, north))) / radius + 4.0 * step(dot(d, at), 0.0);
        if (x > 2.4) continue;
        float hold = exp(-x * x * 1.1);
        float turn = 3.4 * hold * (z > 0.0 ? 1.0 : -1.0) * uRocks;
        q = q * cos(turn) + cross(at, q) * sin(turn) + at * dot(at, q) * (1.0 - cos(turn));
        eye = max(eye, smoothstep(0.75, 0.2, x) * uRocks);
        wall = max(wall, exp(-pow((x - 0.95) * 3.6, 2.0)) * uRocks);
        calm = max(calm, hold * uRocks);
      }
      float wild = 0.25 + uMountains;
      vec3 p = q;
      for (int i = 0; i < 4; i++) {
        float f = 3.0 * pow(1.9, float(i));
        vec3 s = vec3(p.x * f, p.y * f * 2.6, p.z * f) + uSeed + float(i) * 7.0;
        vec3 push = noised(s).yzw;
        // Only sideways, so that it streams around the planet.
        p += cross(normalize(p), push) * 0.021 * wild / (1.0 + float(i) * 0.8) * vec3(1.0, 0.55, 1.0);
      }
      float lat = asin(clamp(normalize(p).y, -1.0, 1.0));
      float count = 5.0 + 15.0 * uCanyons;
      float bands = 0.5 + 0.5 * sin(lat * count + 2.2 * noise(vec3(lat * 3.1, 0.0, 0.0) + uSeed));
      bands = mix(bands, 0.5 + 0.8 * noise(vec3(lat * count * 1.3, 4.0, 1.0) + uSeed), 0.5);
      float streaks = fbm(vec3(p.x * 5.0, p.y * 42.0, p.z * 5.0) + uSeed, 5);
      float curls = ridges(vec3(p.x * 9.0, p.y * 17.0, p.z * 9.0) + uSeed, 5);
      float tone = clamp(bands * 0.72 + (streaks - 0.5) * 0.75 + (curls - 0.35) * 0.14 * wild, 0.0, 1.0);
      tone = mix(tone, 0.94 - 0.5 * eye, max(eye, wall * 0.8));
      float patchy = smoothstep(0.45, 0.7, fbm(vec3(p.x * 2.0, p.y * 7.0, p.z * 2.0) + uSeed + 9.0, 4));
      float white = smoothstep(0.6, 1.0, curls * 0.6 + bands * 0.5) * wild * patchy;
      float h = 0.4 + 0.32 * tone + 0.22 * wall + 0.1 * eye + 0.12 * (curls - 0.4);
      return vec4(h, tone, max(eye, wall * 0.4), clamp(white + wall * 0.7, 0.0, 1.0));
    }
  `,
  /* a: bare rock. b: how deep in the rift. c: the crests of dunes. */
  badlands: /* glsl */ `
    /** Crescents, each with a long side to the wind and a steep one behind it. */
    float barchans(vec3 d, float freq) {
      vec3 wind = normalize(hash3(4, 6) - 0.5);
      vec3 p = bend(d, 2.6, 0.1) * freq + uSeed;
      float way = dot(p, wind) + 0.7 * noise(p * 0.55) + 0.25 * noise(p * 1.7);
      float f = fract(way);
      return smoothstep(0.0, 0.74, f) * (1.0 - smoothstep(0.76, 0.97, f)) * (0.55 + 0.6 * fbm(p * 0.8 + 4.0, 3));
    }
    vec4 land(vec3 d) {
      vec3 q = bend(d, 1.7, 0.2);
      vec3 jag = bend(bend(q, 6.0, 0.04), 21.0, 0.01);
      float region = fbm(jag * 1.5 + uSeed + 2.0, 6);
      // One rift all the way across, with side arms that branch into the land around it.
      vec3 pole = normalize(hash3(1, 6) - vec3(0.5, 0.1, 0.5));
      float along = dot(normalize(bend(bend(d, 1.6, 0.3), 6.0, 0.05)), pole);
      float fray = 0.05 * (fbm(d * 17.0 + uSeed, 5) - 0.5);
      float off = abs(along - 0.12) + fray;
      float swell = 0.5 + 0.9 * smoothstep(0.3, 0.7, fbm(d * 1.8 + uSeed + 8.0, 3));
      float wide = 0.17 * uCanyons * swell;
      float rift = (1.0 - smoothstep(wide * 0.35, wide + 0.001, off)) * step(0.001, uCanyons);
      float arm = abs(noise(jag * 4.4 + uSeed + 30.0) + 0.4 * noise(jag * 10.0 + uSeed));
      float reach = 1.0 - smoothstep(wide, wide * 3.6 + 0.02, off);
      float arms = (1.0 - smoothstep(0.0, 0.004 + 0.22 * uCanyons * reach, arm)) * reach * step(0.001, uCanyons);
      float cut = max(steps(rift, 5.0), arms * 0.7);
      // Knife-edged ridges side by side, all leaning the same way.
      vec3 lean = normalize(cross(pole, hash3(2, 6) - 0.5));
      float belt = smoothstep(0.5, 0.64, fbm(q * 1.6 + uSeed + 21.0, 5));
      vec3 w = bend(jag, 3.0, 0.1);
      float row = 1.0 - abs(fract(dot(w, lean) * 11.0 + 0.6 * noise(w * 3.0 + uSeed)) * 2.0 - 1.0);
      float blade = pow(row, 1.6) * (0.45 + 0.75 * fbm(w * 7.0 + uSeed + 5.0, 4)) + 0.3 * ridges(jag * 10.0 + uSeed, 5);
      float fins = blade * belt * (1.0 - 0.9 * cut);
      // Lone needles of rock, close together where there are any.
      Cell n = cells(d * 21.0 + uSeed + 40.0);
      vec3 pick = hash3(n.id + 6);
      float field = smoothstep(0.52, 0.6, fbm(d * 2.7 + uSeed + 55.0, 4));
      float needle = (1.0 - smoothstep(0.1, 0.36, n.near + 0.1 * (0.5 - pick.y))) * step(0.35, pick.x) * field * step(0.001, uRocks);
      float bare = clamp(max(belt, needle) + cut, 0.0, 1.0);
      float sea = (1.0 - bare) * smoothstep(0.62, 0.44, region);
      float large = barchans(d, 7.0), fine = barchans(d + 0.3, 21.0);
      float dunes = (large * 0.75 + fine * 0.25) * sea;
      float h = 0.4 + 0.12 * (region - 0.5) + 0.055 * dunes + fins * 0.5 * uMountains + needle * (0.1 + 0.3 * pick.y) * uRocks;
      h += 0.05 * worn(q * 6.0 + uSeed, 6) * (1.0 - sea);
      h -= cut * (0.1 + 0.27 * uCanyons);
      h += craters(d, uCraters) * 0.42;
      h += 0.012 * ridges(d * 26.0 + uSeed, 4) * bare;
      return vec4(h, clamp(belt * (0.4 + blade) + needle, 0.0, 1.0), cut, dunes);
    }
  `,
  /* a: lit lines. b: how lively the plate is. c: how deep between the plates. */
  sprawl: /* glsl */ `
    /** How far out something is in a shape with so many straight sides. */
    float sided(vec2 p, float sides, float turn) {
      float a = atan(p.y, p.x) + turn, part = 6.28318 / sides;
      return length(p) * cos(mod(a, part) - part * 0.5);
    }
    vec4 land(vec3 d) {
      float lively = smoothstep(0.34, 0.62, fbm(d * 2.2 + uSeed + 7.0, 4));
      float level = 0.0, lines = 0.0, rim = 9.0, tower = 0.0, own = 0.0, glow = 0.3;
      vec2 at2 = vec2(0.0); float across = 1.0;
      // Plates with straight sides, laid over each other from the largest to the smallest.
      for (int layer = 0; layer < 3; layer++) {
        float freq = layer == 0 ? 2.3 : layer == 1 ? 4.6 : 9.5;
        Cell c = cells(d * freq + uSeed + float(layer) * 23.0);
        vec3 who = hash3(c.id + 5 + layer), what = hash3(c.id + 50 + layer);
        if (layer > 0 && who.x > (layer == 1 ? 0.2 + 0.7 * uRocks : 0.45 * uRocks)) continue;
        vec3 up = normalize(c.at - uSeed - float(layer) * 23.0);
        vec3 side = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
        vec2 p = vec2(dot(d, side), dot(d, cross(up, side)));
        float size = (layer == 0 ? 0.215 : layer == 1 ? 0.098 : 0.043) * (0.8 + 0.45 * what.y);
        float x = sided(p, 5.0 + floor(what.x * 3.0), who.y * 6.283) / size;
        if (x > 1.0 || (layer == 0 && c.next - c.near < 0.02 + 0.05 * uCanyons)) {
          rim = min(rim, (x - 1.0) * size);
          continue;
        }
        // Steps that go down towards the edge, with a line of light along each.
        float stepsIn = 3.0 + floor(what.z * 3.0);
        float ledge = floor((1.0 - x) * stepsIn) / stepsIn, f = fract((1.0 - x) * stepsIn);
        float edge = 1.0 - smoothstep(0.0, 0.006 / size, min(f, 1.0 - f) / stepsIn);
        float higher = layer == 0 ? 0.3 + 0.22 * who.z : level + 0.1 + 0.13 * who.z;
        level = higher + ledge * (layer == 0 ? 0.34 : 0.3) * (who.z > 0.3 ? 1.0 : -0.8);
        lines = max(lines * 0.4 * step(0.5, x), edge * (0.55 + 0.45 * what.x) * (layer == 2 ? 0.62 : 0.9));
        rim = min(rim, (1.0 - x) * size);
        glow = 0.35 + 0.65 * what.y;
        own = what.z; at2 = p; across = size;
        tower = (1.0 - smoothstep(0.08, 0.11, x)) * step(0.45, what.x);
      }
      bool ground = level > 0.0;
      // Streets and pipes that run along the plate they are on.
      float turn = own * 6.283;
      vec2 s = vec2(at2.x * cos(turn) - at2.y * sin(turn), at2.x * sin(turn) + at2.y * cos(turn));
      vec2 cell = floor(s * vec2(96.0, 47.0)), f2 = fract(s * vec2(96.0, 47.0));
      vec3 block = hash3(ivec3(ivec2(cell), int(own * 4000.0)));
      float gap = 1.0 - smoothstep(0.1, 0.22, min(min(f2.x, 1.0 - f2.x), min(f2.y, 1.0 - f2.y) * 1.6));
      vec2 main1 = abs(fract(s * 13.0 + own) - 0.5);
      float road = (1.0 - smoothstep(0.018, 0.045, min(main1.x, main1.y))) * step(0.3, own);
      if (ground) {
        level += (0.035 * block.x + 0.26 * step(0.96, block.y) * block.z) * (1.0 - gap) - 0.015 * gap - 0.06 * road;
        lines = max(lines, road * 0.75 * step(0.35, glow));
        level += tower * 0.42;
      } else {
        // The bottom, where whatever is lit shines up from below.
        Cell heap = cells(d * 44.0 + uSeed);
        level = 0.05 * hash3(heap.id).x;
        lines = (1.0 - smoothstep(0.03, 0.12, heap.next - heap.near)) * smoothstep(0.45, 0.62, fbm(d * 7.0 + uSeed + 3.0, 4)) * 0.9;
        glow = 0.25;
      }
      float ruin = smoothstep(0.62 - 0.4 * uCraters, 0.7 - 0.36 * uCraters, fbm(d * 2.6 + uSeed + 33.0, 5)) * step(0.001, uCraters);
      level = mix(level, level * 0.4 * fbm(d * 40.0 + uSeed, 4) + 0.08, ruin);
      lines *= (1.0 - 0.94 * ruin) * (0.35 + 0.65 * lively); glow *= 1.0 - 0.96 * ruin;
      float h = 0.27 + level * (0.1 + 0.4 * uMountains) - (ground ? 0.0 : 0.02 + 0.2 * uCanyons);
      h += craters(d, uCraters * 0.6) * 0.3 * step(0.001, uCraters);
      return vec4(h, lines, glow * (0.3 + 0.7 * lively), ground ? max(0.35 * gap, 0.7 * road) : 1.0);
    }
  `,
};

export const landShader = (kind: WorldKind) => /* glsl */ `
  ${HEAD} ${NOISE} ${SETTINGS}
  out vec4 outColor;
  ${LAND[kind]}
  void main() { outColor = land(outward()); }
`;

/**
 * What each kind of land looks like: its colour, how much it shines, and how much light it gives
 * off by itself. `slope` goes from 0 on level ground to 1 on a wall.
 */
const PAINT: Record<WorldKind, string> = {
  canyon: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.2) * 3.0 + uSeed + 71.0, 5);
      float grain = fbm(d * 60.0 + uSeed, 3);
      vec3 blown = bend(d, 2.2, 0.35);
      float streak = fbm(vec3(blown.x * 4.0, blown.y * 15.0, blown.z * 4.0) + uSeed, 5);
      vec3 sand = uLow * mix(0.62, 1.12, smoothstep(0.3, 0.68, tint)) * mix(vec3(1.08, 0.95, 0.82), vec3(0.98, 1.0, 1.05), tint);
      sand = mix(sand, mix(uLow * 1.35, uHigh * 1.3, 0.4), smoothstep(0.5, 0.75, streak) * 0.6);
      sand = mix(sand, uMid * 1.25, smoothstep(0.52, 0.3, streak) * 0.4);
      sand = mix(sand, sand * 1.14, g.w * 0.6);
      float bands = 0.5 + 0.5 * sin(g.x * 170.0 + 2.5 * noise(d * 7.0 + uSeed));
      vec3 wall = mix(uMid * 0.8, uHigh * 0.95, bands * 0.6);
      vec3 top = mix(uMid, uHigh, 0.25 + 0.6 * smoothstep(0.35, 0.75, tint));
      color = mix(sand, top, smoothstep(0.04, 0.2, g.y));
      color = mix(color, wall, smoothstep(0.18, 0.55, slope) * smoothstep(0.02, 0.1, g.y + g.z));
      color = mix(color, wall * 0.62, smoothstep(0.15, 0.9, g.z) * 0.8);
      color *= 0.84 + 0.32 * grain;
    }
  `,
  jungle: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.2) * 3.4 + uSeed + 71.0, 5);
      float grain = fbm(d * 70.0 + uSeed, 3);
      vec3 leaves = uMid * mix(vec3(0.45, 0.62, 0.95), vec3(1.55, 1.4, 0.75), smoothstep(0.34, 0.68, tint));
      // Black down between the trees, and what light there is on top of them.
      leaves *= mix(0.22, 1.5, smoothstep(0.08, 0.62, g.w)) * (0.75 + 0.5 * grain);
      vec3 stone = uHigh * (0.5 + 0.8 * grain) * mix(vec3(0.9, 0.95, 1.12), vec3(1.0), tint);
      color = mix(leaves, stone, smoothstep(0.4, 0.62, g.z + slope * 0.16));
      if (g.y > 0.0) {
        float deep = (g.y - 0.25) / 0.75;
        color = mix(uLow * 1.7, uLow * 0.6, smoothstep(0.0, 0.3, deep));
        gloss = 1.0;
      }
    }
  `,
  city: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(d * 3.0 + uSeed + 71.0, 4);
      Cell c = cells(d * 95.0 + uSeed);
      vec3 pick = hash3(c.id + 3);
      vec3 roof = mix(uMid, uHigh, smoothstep(0.34, 0.6, g.x + 0.2 * (pick.x - 0.5) + 0.25 * (tint - 0.5)));
      float quarter = fbm(bend(d, 2.0, 0.2) * 5.0 + uSeed + 11.0, 5);
      roof *= mix(0.5, 1.3, smoothstep(0.32, 0.68, quarter));
      roof *= mix(0.8, 1.12, pick.y) * mix(vec3(1.12, 0.96, 0.82), vec3(0.88, 0.95, 1.14), smoothstep(0.3, 0.7, tint));
      color = mix(roof, uLow, smoothstep(0.1, 0.8, g.w) * 0.85);
      color *= 1.0 - 0.45 * smoothstep(0.2, 0.7, slope);
      gloss = 0.35 * step(0.7, pick.z) * (1.0 - g.w);
      vec3 window = hash3(ivec3(floor(d * 330.0)) + 11);
      float lit = step(1.0 - 0.34 * g.z, window.x) * (0.25 + 0.75 * window.y) * step(0.12, g.z);
      light = clamp(g.y * 0.9 + lit * 0.5, 0.0, 1.0);
    }
  `,
  forest: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 2.6 + uSeed + 71.0, 6);
      float grain = fbm(d * 75.0 + uSeed, 3);
      float woods = smoothstep(0.42, 0.56, fbm(bend(d, 5.0, 0.08) * 6.0 + uSeed + 5.0, 5));
      vec3 meadow = mix(uMid * vec3(1.35, 1.25, 0.75), uMid * vec3(1.9, 1.45, 0.95), smoothstep(0.45, 0.72, tint));
      vec3 trees = uMid * vec3(0.48, 0.62, 0.52);
      color = mix(meadow, trees, woods * 0.85) * (0.72 + 0.56 * grain);
      vec3 stone = uHigh * mix(0.6, 1.0, grain);
      color = mix(color, stone, smoothstep(0.2, 0.42, g.z + slope * 0.16));
      float cold = (g.x - 0.3) * 2.0 + 0.5 * smoothstep(0.45, 1.0, abs(d.y)) * uIce + 0.3 * (grain - 0.5) + 0.12 * (tint - 0.5);
      color = mix(color, vec3(0.8, 0.85, 0.92), smoothstep(0.76, 0.88, cold) * (1.0 - 0.85 * smoothstep(0.42, 0.62, slope)));
      color = mix(color, uLow * 1.3, g.w * 0.9);
      gloss = g.w * 0.8;
      if (g.y > 0.0) {
        float deep = (g.y - 0.2) / 0.8;
        color = mix(mix(uLow, vec3(0.16, 0.5, 0.52), 0.35), uLow * 0.75, smoothstep(0.0, 0.13, deep));
        gloss = 1.0;
      } else {
        float beach = 1.0 - smoothstep(0.302, 0.322, g.x);
        color = mix(color, vec3(0.5, 0.44, 0.3), beach * 0.5);
      }
    }
  `,
  swamp: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.3) * 2.4 + uSeed + 71.0, 6);
      float grain = fbm(d * 60.0 + uSeed, 4);
      float moss = smoothstep(0.42, 0.62, fbm(bend(d, 6.0, 0.06) * 8.0 + uSeed + 5.0, 5));
      vec3 mud = mix(uHigh * 0.5, uHigh * vec3(1.2, 1.12, 0.95), smoothstep(0.34, 0.68, tint));
      color = mix(mud, mix(uMid * 0.8, uMid * vec3(1.55, 1.25, 0.5), tint), moss * 0.7);
      color *= 0.5 + 0.9 * grain;
      // Bark and rot, with a little that is still green.
      vec3 rot = mix(uMid * vec3(0.12, 0.17, 0.2), uMid * vec3(0.42, 0.52, 0.32), smoothstep(0.4, 0.7, grain));
      color = mix(color, rot, smoothstep(0.15, 0.5, g.z) * 0.92);
      color = mix(color, mud * 0.45, smoothstep(0.3, 0.7, slope) * 0.6);
      if (g.y > 0.0) {
        float deep = (g.y - 0.25) / 0.75;
        color = mix(uLow * 1.9, uLow * 0.38, smoothstep(0.0, 0.7, deep));
        // No two pools have gone off in the same way.
        vec3 scum = g.w < 0.4 ? uLow * 0.7 : g.w < 0.66 ? uMid * vec3(1.5, 1.6, 0.45) : g.w < 0.85 ? uHigh * vec3(1.3, 0.95, 0.4) : mix(uHigh, uLow, 0.35) * vec3(1.3, 0.7, 0.5);
        float skin = smoothstep(0.38, 0.6, fbm(bend(d, 7.0, 0.09) * 9.0 + uSeed + 40.0, 5) + 0.12 * (1.0 - deep));
        skin *= step(0.02, g.w);
        color = mix(color, scum * (0.7 + 0.6 * grain), skin * 0.85);
        gloss = 1.0 - skin * 0.75;
      }
    }
  `,
  ice: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 2.6 + uSeed + 71.0, 6);
      float grain = fbm(d * 65.0 + uSeed, 3);
      float bare = smoothstep(0.5, 0.68, fbm(bend(d, 4.0, 0.12) * 3.6 + uSeed + 15.0, 6));
      vec3 snow = uHigh * mix(0.6, 0.82, g.w) * mix(vec3(0.8, 0.9, 1.02), vec3(1.02, 0.99, 0.95), smoothstep(0.35, 0.65, tint));
      vec3 blue = uMid * (0.55 + 0.6 * tint);
      color = mix(snow, blue, bare * 0.82);
      gloss = 0.12 + 0.62 * bare;
      vec3 stone = vec3(0.12, 0.125, 0.14) * (0.7 + 0.9 * grain);
      color = mix(color, stone, smoothstep(0.42, 0.66, slope) * smoothstep(0.1, 0.32, g.z) * 0.9);
      color = mix(color, uMid * 0.95, smoothstep(0.02, 0.35, g.y));
      color = mix(color, uLow, smoothstep(0.3, 0.95, g.y));
      gloss = mix(gloss, 0.5, g.y);
      light = smoothstep(0.45, 1.0, g.y) * 0.7;
    }
  `,
  lava: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 3.0 + uSeed + 71.0, 6);
      float grain = fbm(d * 60.0 + uSeed, 4);
      color = mix(uLow, uMid, smoothstep(0.35, 0.7, tint)) * (0.5 + 1.0 * grain);
      color = mix(color, uHigh * (0.6 + 0.7 * grain), smoothstep(0.55, 0.78, tint) * 0.6);
      color = mix(color, uHigh * 0.75, smoothstep(0.3, 0.8, g.z) * 0.55);
      float heat = smoothstep(0.12, 0.95, g.y);
      color = mix(color, uLow * 0.4, heat);
      gloss = 0.3 * (1.0 - heat);
      // Warm where it runs close by, white-hot in the middle.
      light = clamp(smoothstep(0.05, 1.05, g.y) + 0.36 * g.w * (0.3 + grain), 0.0, 1.0);
    }
  `,
  islands: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.3) * 2.2 + uSeed + 71.0, 6);
      float grain = fbm(d * 70.0 + uSeed, 3);
      if (g.y > 0.0) {
        float deep = (g.y - 0.15) / 0.85;
        vec3 sea = uLow * mix(0.62, 1.25, smoothstep(0.3, 0.7, tint));
        vec3 shallow = mix(uLow * 2.0, vec3(0.1, 0.46, 0.44), 0.6);
        color = mix(sea, shallow, clamp(g.w * g.w * 0.8, 0.0, 1.0));
        color = mix(color, vec3(0.62, 0.72, 0.58), smoothstep(0.1, 0.0, deep) * 0.65);
        gloss = 1.0;
      } else {
        color = mix(uMid * vec3(1.4, 1.2, 0.8), uMid * 0.65, smoothstep(0.4, 0.6, tint)) * (0.6 + 0.8 * grain);
        color = mix(color, uHigh * (0.6 + 0.6 * grain), smoothstep(0.22, 0.5, g.z * 0.8 + slope * 0.25));
        color = mix(color, vec3(0.74, 0.66, 0.48), (1.0 - smoothstep(0.305, 0.335, g.x)) * 0.85);
      }
    }
  `,
  crystal: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 2.8 + uSeed + 71.0, 6);
      float grain = fbm(d * 60.0 + uSeed, 4);
      vec3 ground = mix(uLow, uLow * vec3(1.9, 1.7, 1.6), smoothstep(0.32, 0.7, tint)) * (0.55 + 0.9 * grain);
      ground = mix(ground, uMid * 0.45, smoothstep(0.55, 0.75, tint) * 0.5);
      vec3 gem = mix(uMid * 0.55, mix(uMid, uHigh, 0.7), smoothstep(0.3, 0.95, g.w)) * mix(0.35, 1.0, smoothstep(0.36, 0.75, g.x));
      color = mix(ground, gem, smoothstep(0.1, 0.5, g.z));
      gloss = mix(0.1, 0.72, smoothstep(0.2, 0.6, g.z));
      light = g.y * (0.55 + 0.45 * grain);
    }
  `,
  broken: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 2.6 + uSeed + 71.0, 6);
      float grain = fbm(d * 55.0 + uSeed, 4);
      color = mix(uMid * 0.7, uHigh, smoothstep(0.34, 0.7, tint)) * (0.5 + 1.0 * grain);
      // The layers of the crust, seen from the side where it broke off.
      float bands = 0.5 + 0.5 * sin(g.x * 120.0 + 2.0 * noise(d * 9.0 + uSeed));
      vec3 wall = mix(uLow * 0.8, uMid * 0.95, bands);
      color = mix(color, wall, smoothstep(0.1, 0.5, g.z) * smoothstep(0.1, 0.45, slope));
      color = mix(color, uLow * (0.5 + 0.8 * grain), smoothstep(0.15, 0.7, g.w) * 0.8);
      gloss = 0.08;
      light = g.y * (0.55 + 0.6 * grain) * (1.0 - 0.85 * smoothstep(0.35, 0.62, slope));
    }
  `,
  gas: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float drift = noise(vec3(d.y * 4.5, 2.0, 9.0) + uSeed);
      vec3 low = uLow * (1.0 + 0.45 * drift), mid = uMid * mix(vec3(1.0), vec3(0.8, 0.92, 1.12), clamp(drift + 0.3, 0.0, 1.0)), high = uHigh;
      color = g.y < 0.5 ? mix(low, mid, smoothstep(0.0, 0.5, g.y)) : mix(mid, high, smoothstep(0.5, 1.0, g.y));
      color = mix(color, uLow * vec3(1.35, 0.7, 0.5), smoothstep(0.35, 1.0, g.z) * 0.75);
      color = mix(color, mix(uHigh, vec3(1.0), 0.45), g.w * 0.55);
      color *= mix(1.0, 0.7, smoothstep(0.7, 1.0, abs(d.y)));
    }
  `,
  badlands: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.25) * 2.2 + uSeed + 71.0, 6);
      float grain = fbm(d * 60.0 + uSeed, 3);
      vec3 sand = mix(uLow * vec3(0.72, 0.62, 0.6), mix(uLow, uHigh, 0.55) * 1.1, smoothstep(0.3, 0.7, tint));
      sand = mix(sand * 0.86, mix(sand, uHigh, 0.55) * 1.15, smoothstep(0.1, 0.75, g.w));
      vec3 stone = mix(uMid * 0.6, uMid * 1.5, smoothstep(0.3, 0.75, grain * 0.6 + tint * 0.4));
      color = mix(sand, stone, smoothstep(0.2, 0.55, g.y));
      // Layer upon layer in the walls of the rift, some of them pale.
      float bands = 0.5 + 0.5 * sin(g.x * 210.0 + 2.0 * noise(d * 8.0 + uSeed));
      vec3 wall = mix(uMid * 0.7, mix(uLow, uHigh, 0.6), bands * bands);
      color = mix(color, wall, smoothstep(0.06, 0.3, g.z) * smoothstep(0.12, 0.45, slope));
      color = mix(color, uMid * 0.42, smoothstep(0.55, 0.95, g.z) * (1.0 - smoothstep(0.2, 0.5, slope)) * 0.85);
      color *= 0.8 + 0.4 * grain;
    }
  `,
  sprawl: /* glsl */ `
    void paint(vec3 d, vec4 g, float slope, inout vec3 color, inout float gloss, inout float light) {
      float tint = fbm(bend(d, 2.0, 0.2) * 3.0 + uSeed + 71.0, 5);
      vec3 pick = hash3(cells(d * 95.0 + uSeed).id + 3);
      float high = smoothstep(0.26, 0.62, g.x);
      vec3 plate = mix(uMid * 0.55, uHigh * 1.35, high) * mix(0.62, 1.2, smoothstep(0.32, 0.68, tint));
      plate *= mix(0.75, 1.2, pick.y);
      color = mix(plate, uLow * 0.8, smoothstep(0.3, 0.95, g.w) * 0.92);
      color *= 1.0 - 0.5 * smoothstep(0.25, 0.75, slope);
      gloss = 0.4 * step(0.7, pick.z) * (1.0 - g.w);
      vec3 window = hash3(ivec3(floor(d * 300.0)) + 11);
      float lit = step(1.0 - 0.3 * g.z, window.x) * (0.3 + 0.7 * window.y);
      light = clamp(g.y * 0.95 + lit * 0.5, 0.0, 1.0);
    }
  `,
};

/** Reads the finished heights around a place, for how steep it is and how hidden from the sky. */
const AROUND = /* glsl */ `
  uniform samplerCube uLand;
  uniform float uTexel, uRelief;
  void frame(vec3 d, out vec3 s, out vec3 t) {
    s = normalize(cross(abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0), d));
    t = cross(d, s);
  }
  vec2 gradient(vec3 d, vec3 s, vec3 t, float e) {
    return vec2(
      texture(uLand, d + s * e).r - texture(uLand, d - s * e).r,
      texture(uLand, d + t * e).r - texture(uLand, d - t * e).r
    ) * uRelief / (2.0 * e);
  }
`;

export const colorShader = (kind: WorldKind) => /* glsl */ `
  ${HEAD} ${NOISE} ${SETTINGS} ${AROUND}
  uniform vec3 uLow, uMid, uHigh;
  uniform float uIce, uGloss;
  uniform int uPart;
  uniform bool uLit;
  out vec4 outColor;
  ${PAINT[kind]}

  float open(vec3 d, vec3 s, vec3 t, float h) {
    float shut = 0.0;
    for (int ring = 0; ring < 3; ring++) {
      float e = uTexel * (ring == 0 ? 2.5 : ring == 1 ? 8.0 : 24.0);
      for (int i = 0; i < 8; i++) {
        float a = (float(i) + 0.33 * float(ring)) * 0.7854;
        float rise = (texture(uLand, d + (s * cos(a) + t * sin(a)) * e).r - h) * uRelief / e;
        shut += max(0.0, rise) / (1.0 + max(0.0, rise));
      }
    }
    return 1.0 - clamp(shut / 24.0 * 1.9, 0.0, 0.88);
  }

  void main() {
    vec3 d = outward(), s, t;
    frame(d, s, t);
    vec2 lean = gradient(d, s, t, uTexel);
    vec4 g = texture(uLand, d);
    if (uPart == 1 && !uLit) {
      outColor = vec4(normalize(d - s * lean.x - t * lean.y) * 0.5 + 0.5, 0.0);
      return;
    }
    float steep = length(lean);
    float slope = steep / (0.6 + steep);
    vec3 color = uMid; float gloss = 0.0, light = 0.0;
    paint(d, g, slope, color, gloss, light);
    float cap = smoothstep(1.02 - 0.5 * uIce, 1.1 - 0.5 * uIce, abs(d.y) + 0.22 * (fbm(d * 5.0 + uSeed, 5) - 0.5) + 0.12 * (g.x - 0.4));
    cap *= step(0.001, uIce) * (1.0 - smoothstep(0.45, 0.8, slope) * 0.6);
    color = mix(color, vec3(0.86, 0.92, 1.0), cap);
    gloss = mix(gloss, 0.25, cap); light *= 1.0 - cap;
    if (uPart == 0) {
      float hidden = open(d, s, t, g.x);
      // Stored as a root, or the dark ones would show steps.
      outColor = vec4(sqrt(clamp(color * mix(0.25, 1.0, hidden), 0.0, 1.0)), clamp(gloss * uGloss, 0.0, 1.0));
    } else {
      vec3 n = normalize(d - s * lean.x - t * lean.y);
      outColor = vec4(n * 0.5 + 0.5, clamp(light, 0.0, 1.0));
    }
  }
`;

export const COPY_SHADER = /* glsl */ `
  ${HEAD}
  uniform samplerCube uLand;
  out vec4 outColor;
  void main() { outColor = vec4(texture(uLand, outward()).r, 0.0, 0.0, 1.0); }
`;

/** Red: thick cloud. Green: thin high cloud. Blue: where lightning strikes. */
export const CLOUD_SHADER = /* glsl */ `
  ${HEAD} ${NOISE}
  uniform float uClouds, uStorms, uBanded;
  out vec4 outColor;

  void main() {
    vec3 d = outward();
    vec3 q = d; float storm = 0.0, wall = 0.0, eye = 0.0, arms = 0.0;
    for (int i = 0; i < 5; i++) {
      float there = clamp(uStorms * 5.0 - float(i), 0.0, 1.0);
      if (there <= 0.0) break;
      vec3 r = hash3(i, 57);
      float z = (r.x < 0.5 ? -1.0 : 1.0) * (0.12 + 0.5 * fract(r.x * 2.0)), a = r.y * 6.2832;
      vec3 at = vec3(sqrt(1.0 - z * z) * cos(a), z, sqrt(1.0 - z * z) * sin(a));
      float radius = (0.24 + 0.3 * r.z) * (0.6 + 0.4 * there), away = acos(clamp(dot(d, at), -1.0, 1.0));
      float x = away / radius;
      if (x > 1.6) continue;
      float hold = exp(-x * x * 2.2);
      float turn = 2.5 * hold / (0.45 + x) * (z > 0.0 ? 1.0 : -1.0) * there;
      vec3 s = normalize(cross(vec3(0.0, 1.0, 0.0), at)), t = cross(at, s);
      float w = atan(dot(d, t), dot(d, s));
      float spiral = 0.5 + 0.5 * sin(2.0 * w + 4.6 * log(x + 0.1) * (z > 0.0 ? 1.0 : -1.0) + 1.7 * noise(d * 5.0 + uSeed) + 0.8 * noise(d * 13.0 + uSeed));
      arms += spiral * smoothstep(0.1, 0.22, x) * smoothstep(1.25, 0.35, x) * there;
      wall += smoothstep(0.3, 0.12, x) * there;
      eye = max(eye, smoothstep(0.085, 0.045, x) * there);
      storm = max(storm, hold * there);
      // Rodrigues: the sky around a storm is carried along by it.
      q = q * cos(turn) + cross(at, q) * sin(turn) + at * dot(at, q) * (1.0 - cos(turn));
    }
    vec3 p = bend(q, 2.2, 0.16);
    vec3 long1 = vec3(p.x, p.y * mix(1.7, 3.0, uBanded), p.z);
    float base = fbm(long1 * 2.1 + uSeed + 101.0, 4);
    float puff = fbm(p * 9.0 + uSeed + 7.0, 6);
    float small = ridges(p * 26.0 + uSeed, 3);
    float v = base * 0.62 + puff * 0.38 + 0.05 * (small - 0.4);
    v += 0.15 * arms * (0.6 + 0.8 * puff) + 0.2 * wall - 0.07 * storm;
    float edge = mix(0.74, 0.34, uClouds);
    float thick = smoothstep(edge, edge + 0.2, v) * (0.55 + 0.45 * smoothstep(edge + 0.05, edge + 0.3, v));
    thick *= 1.0 - eye;
    vec3 h = bend(q, 1.3, 0.35);
    float veil = ridges(vec3(h.x * 3.0, h.y * 9.0, h.z * 3.0) + uSeed + 55.0, 4);
    float thin = smoothstep(0.35, 0.95, veil) * smoothstep(0.35, 0.65, fbm(q * 1.7 + uSeed + 90.0, 3)) * min(1.0, uClouds * 1.2) * (1.0 - eye);
    Cell c = cells(d * 5.0 + uSeed);
    float strike = smoothstep(0.5, 0.0, c.near) * hash3(c.id).x;
    outColor = vec4(thick, thin * 0.6 * (1.0 - 0.75 * uStorms), strike * thick, clamp(ridges(d * 17.0 + uSeed, 5) * 1.5, 0.0, 1.0)) * step(0.001, uClouds + uStorms);
  }
`;
