/**
 * How a finished planet is drawn, sixty times a second: a few looks into the pictures of its land,
 * and none of the arithmetic that made them. Everything is measured in the planet's own space.
 */

const SPACE_VERTEX = /* glsl */ `
  uniform vec3 uLightDir;
  varying vec3 vPos;
  varying vec3 vEye;
  varying vec3 vSun;
  void place(vec3 at) {
    vPos = at;
    vec4 world = modelMatrix * vec4(at, 1.0);
    // It is only ever turned, moved and scaled evenly, so this is the way back.
    mat3 back = transpose(mat3(modelMatrix));
    float size = dot(back[0], back[0]) + dot(back[1], back[1]) + dot(back[2], back[2]);
    vEye = back * (cameraPosition - modelMatrix[3].xyz) * 3.0 / size;
    vSun = back * uLightDir;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** How thick the rings are at a distance from the middle, with the gaps between them. */
const RINGS = /* glsl */ `
  uniform vec4 uRingWay;
  float ringAt(float r) {
    float t = (r - RING_INNER) / (RING_OUTER - RING_INNER);
    if (t <= 0.0 || t >= 1.0) return 0.0;
    float s = 0.5 + 0.22 * sin(t * 61.0 + uRingWay.x) + 0.18 * sin(t * 137.0 + uRingWay.y) + 0.12 * sin(t * 291.0 + uRingWay.z);
    float a = 0.24 + 0.14 * uRingWay.w, b = 0.62 + 0.16 * uRingWay.w;
    s *= smoothstep(0.012, 0.026, abs(t - b)) * smoothstep(0.022, 0.04, abs(t - a));
    s *= mix(0.42, 1.0, smoothstep(a - 0.01, a + 0.03, t)) * mix(1.0, 0.6, smoothstep(b, b + 0.02, t));
    return clamp(s * 1.35, 0.0, 1.0) * smoothstep(0.0, 0.03, t) * smoothstep(1.0, 0.95, t);
  }
`;

const SPACE_FRAGMENT = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vEye;
  varying vec3 vSun;
  uniform vec2 uCloudTurn;
  /** Bright things level off instead of burning out. */
  vec3 soft(vec3 c) { return c / pow(1.0 + c * c * c, vec3(1.0 / 3.0)); }
  vec3 aloft(vec3 d) { return vec3(d.x * uCloudTurn.x - d.z * uCloudTurn.y, d.y, d.x * uCloudTurn.y + d.z * uCloudTurn.x); }
`;

export const LAND_VERTEX = /* glsl */ `
  ${SPACE_VERTEX}
  uniform samplerCube uHeight;
  uniform float uRelief, uLevel, uBlur;
  void main() {
    place(position * (1.0 + (textureLod(uHeight, position, uBlur).r - uLevel) * uRelief));
  }
`;

export const LAND_FRAGMENT = /* glsl */ `
  ${SPACE_FRAGMENT} ${RINGS}
  uniform vec3 uRingUp;
  uniform float uRings;
  uniform samplerCube uHeight, uColor, uNormal, uCloud;
  uniform vec3 uAir, uGlow;
  uniform float uRelief, uLevel, uAirAmount, uHaze, uLights, uAlways, uCloudAt, uCloudy, uStream;

  void main() {
    vec3 d = normalize(vPos), l = normalize(vSun), v = normalize(vEye - vPos);
    vec4 paint = texture(uColor, d);
    vec4 shape = texture(uNormal, d);
    vec3 albedo = paint.rgb * paint.rgb;
    vec3 n = normalize(shape.xyz * 2.0 - 1.0);
    float up = dot(d, l), face = dot(n, l), seen = max(0.0, dot(d, v));

    // Mountains in the way of the sun. What faces away from it is dark as it is, and under a high
    // sun shadows are too short to be seen.
    float blocked = 0.0;
    if (up > -0.16 && up < 0.66 && face > -0.08) {
      float reach = sqrt(uRelief) * 0.62;
      for (int i = 1; i <= SHADOW_STEPS; i++) {
        float s = float(i) / float(SHADOW_STEPS);
        s = reach * s * s + 0.004;
        vec3 q = vPos + l * s;
        float over = 1.0 + (textureLod(uHeight, q, 1.0).r - uLevel) * uRelief - length(q);
        blocked = max(blocked, over / (0.004 + s * 0.09));
      }
    }
    float day = smoothstep(-0.16, 0.22, up);
    float sun = pow(max(0.0, (face + 0.08) / 1.08), 1.35) * day * (1.0 - 0.94 * clamp(blocked, 0.0, 1.0));

    float cloud = 0.0;
    if (uCloudy > 0.0) {
      vec3 toSky = d + l * uCloudAt / max(0.25, up);
      vec3 sky = texture(uCloud, aloft(toSky)).rgb;
      cloud = clamp(sky.r + sky.g * 0.3, 0.0, 1.0);
      sun *= 1.0 - 0.72 * cloud * smoothstep(-0.1, 0.2, up);
    }

    if (uRings > 0.0) {
      // The rings, looked for along the way to the sun.
      float t = -dot(vPos, uRingUp) / dot(l, uRingUp);
      float r = length(vPos + l * t);
      if (t > 0.0) sun *= 1.0 - 0.8 * uRings * ringAt(r);
    }

    float skyLight = 0.012 + smoothstep(-0.2, 0.7, up) * (0.05 + 0.05 * uAirAmount);
    vec3 color = albedo * (vec3(1.0, 0.965, 0.91) * sun * 1.75 + mix(vec3(1.0), uAir * 1.4, 0.55) * skyLight);

    float gloss = paint.a;
    vec3 h = normalize(l + v);
    float shine = pow(max(0.0, dot(n, h)), mix(14.0, 130.0, gloss)) * gloss * gloss * sun;
    color += vec3(1.0, 0.95, 0.86) * shine * 0.5;
    float rim = pow(1.0 - seen, 3.0);
    color += uAir * gloss * rim * day * 0.18;

    float night = mix(smoothstep(0.2, -0.12, up) + 0.34, 1.0, uAlways);
    float air = clamp(uHaze * (0.03 + 0.85 * pow(1.0 - seen, 2.8)), 0.0, 0.92);
    color = mix(color, uAir * (0.03 + 0.72 * smoothstep(-0.25, 0.75, up)), air * uAirAmount);
    color += uAir * rim * uAirAmount * (0.02 + 0.22 * smoothstep(-0.2, 0.6, up));
    color = soft(color);

    float light = shape.a * uLights * night * (1.0 - 0.65 * cloud);
    if (uStream != 0.0) {
      // What glows runs slowly, in the grain that the clouds are made of as well.
      vec3 a = d * cos(uStream) + cross(vec3(0.27, 0.93, 0.25), d) * sin(uStream);
      light *= 0.72 + 0.6 * texture(uCloud, a * vec3(1.0, 1.0, -1.0)).a;
    }
    // The hottest of it is a lighter shade of the same colour.
    color += uGlow * light * light * 1.7 + pow(uGlow, vec3(0.42)) * pow(light, 4.0) * 1.5;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export const CLOUD_VERTEX = /* glsl */ `
  ${SPACE_VERTEX}
  uniform float uCloudAt, uThick;
  void main() { place(position * (1.0 + uCloudAt + uThick)); }
`;

export const CLOUD_FRAGMENT = /* glsl */ `
  ${SPACE_FRAGMENT}
  uniform samplerCube uCloud;
  uniform vec3 uCloudColor, uAir, uBoltColor;
  uniform vec4 uBolt;
  uniform float uAirAmount, uThick, uHaze;

  void main() {
    vec3 l = normalize(vSun), v = normalize(vEye - vPos), d = normalize(vPos);
    float seen = max(0.12, dot(d, v));
    // How fine to look, settled here because the way through the layer can end early.
    float fine = max(0.0, log2(max(length(dFdx(vPos)), length(dFdy(vPos))) * 0.36 * float(textureSize(uCloud, 0).x)));
    // Looks down through the layer: the higher a cloud, the sooner it is met.
    float cover = 0.0, top = 0.0, veil = 0.0;
    vec3 met = d;
    for (int i = 0; i < CLOUD_STEPS; i++) {
      float down = float(i) / float(CLOUD_STEPS - 1);
      vec3 q = vPos - v * uThick * down / seen;
      vec2 here = textureLod(uCloud, aloft(q), fine).rg;
      if (i == 0) veil = here.g;
      if (here.r < 0.02) continue;
      // Billows, from the same picture seen from much closer.
      here.r *= 0.72 + 0.56 * textureLod(uCloud, aloft(q.yzx * vec3(1.0, -1.0, 1.0) + q * 0.35 * here.r), fine).a;
      float part = smoothstep(0.9 - 0.86 * down, 1.02 - 0.72 * down, here.r + 0.04);
      if (part > cover) { met = q; top = here.r; }
      cover += (1.0 - cover) * part * 0.85;
      if (cover > 0.84) break;
    }
    float alpha = max(cover, veil * 0.75);
    alpha *= smoothstep(0.0, 0.28, dot(d, v) + 0.06);
    if (alpha < 0.004) discard;
    float up = dot(d, l);
    float ahead = texture(uCloud, aloft(met + l * (0.012 + uThick * 0.55))).r;
    float ahead2 = texture(uCloud, aloft(met + l * (0.03 + uThick * 1.3))).r;
    float shade = clamp(0.48 + (top - ahead) * 1.9 + (top - ahead2) * 0.9, 0.0, 1.0);
    shade = mix(0.07, 1.45, pow(shade, 1.35)) * mix(0.55, 1.0, top);
    float sun = pow(max(0.0, (up + 0.14) / 1.14), 1.35) * shade;
    vec3 color = uCloudColor * (vec3(1.0, 0.97, 0.93) * sun + mix(vec3(1.0), uAir, 0.6) * (0.012 + 0.09 * smoothstep(-0.2, 0.6, up)));
    vec3 off = d - uBolt.xyz;
    float flash = uBolt.w * exp(-dot(off, off) * 34.0) * (0.2 + 1.5 * (1.0 - shade)) * (0.5 + top);
    color += uBoltColor * flash;
    float air = clamp(uHaze * 0.8 * pow(1.0 - seen, 2.4), 0.0, 0.85) * uAirAmount;
    color = mix(color, uAir * (0.03 + 0.8 * smoothstep(-0.25, 0.75, up)), air);
    gl_FragColor = vec4(soft(color), alpha);
    #include <colorspace_fragment>
  }
`;

export const AIR_VERTEX = /* glsl */ `
  ${SPACE_VERTEX}
  uniform float uShell;
  void main() { place(position * uShell); }
`;

export const AIR_FRAGMENT = /* glsl */ `
  ${SPACE_FRAGMENT}
  uniform vec3 uAir;
  uniform float uAirAmount, uShell, uHaze, uCloudAt, uCloudy;
  void main() {
    // Air starts where the clouds do, or their edge would stand out beyond it.
    float ground = 1.0 + uCloudAt * 0.3 * uCloudy;
    vec3 ray = normalize(vPos - vEye);
    vec3 near = vEye - ray * dot(vEye, ray);
    float far = length(near), high = max(0.0, far - ground) / (uShell - ground);
    float glow = exp(-high * 13.0) * 0.55 + exp(-high * 4.2) * (0.22 + 0.3 * uHaze);
    glow *= smoothstep(1.0, 0.55, high);
    float up = dot(near / far, normalize(vSun));
    float lit = 0.05 + 0.95 * smoothstep(-0.55, 0.65, up);
    // Low sun through a lot of air.
    vec3 color = mix(uAir, uAir * vec3(1.5, 0.75, 0.45), smoothstep(0.35, -0.1, up) * smoothstep(-0.7, -0.1, up) * 0.55);
    // A little grain, or the dark end of it would show steps.
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    gl_FragColor = vec4(color, clamp(glow * uAirAmount * lit * 0.95 * (1.0 + grain * 0.3), 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

/** Things around a planet: moons, rocks and what people have built. All in its shadow at times. */
export const AROUND_VERTEX = /* glsl */ `
  uniform vec3 uLightDir;
  attribute vec3 paint;
  attribute float lamp;
  varying vec3 vPaint, vAt, vFacing;
  varying float vLamp;
  uniform vec4 uHome;
  void main() {
    vPaint = paint;
    vLamp = lamp;
    mat4 own = modelMatrix;
    #ifdef USE_INSTANCING
      own = own * instanceMatrix;
      vPaint *= 0.75 + 0.5 * fract(instanceMatrix[3].x * 71.0);
    #endif
    vec4 world = own * vec4(position, 1.0);
    vAt = (world.xyz - uHome.xyz) / uHome.w;
    vFacing = normalize(mat3(own) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const AROUND_FRAGMENT = /* glsl */ `
  uniform vec3 uLightDir, uAir;
  varying vec3 vPaint, vAt, vFacing;
  varying float vLamp;
  void main() {
    vec3 l = normalize(uLightDir), n = normalize(vFacing);
    // Behind the planet, seen from the sun.
    float ahead = dot(vAt, l);
    float aside = length(vAt - l * ahead);
    float sun = ahead < 0.0 ? smoothstep(0.96, 1.03, aside) : 1.0;
    vec3 color = vPaint * (vec3(1.0, 0.965, 0.91) * pow(max(0.0, dot(n, l)), 0.9) * sun * 1.6 + 0.02);
    // The planet shines back at them.
    color += vPaint * uAir * max(0.0, dot(n, -normalize(vAt))) * 0.09 * smoothstep(-0.3, 0.6, ahead);
    color += vec3(1.0, 0.86, 0.6) * vLamp;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export const RING_VERTEX = /* glsl */ `
  uniform vec4 uHome;
  varying vec3 vAt;
  varying vec2 vFlat;
  varying float vEdge;
  void main() {
    vFlat = position.xy;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vAt = (world.xyz - uHome.xyz) / uHome.w;
    vec3 up = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    vEdge = abs(dot(up, normalize(cameraPosition - world.xyz)));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const RING_FRAGMENT = /* glsl */ `
  ${RINGS}
  uniform vec3 uLightDir, uRingColor;
  uniform float uRings, uLayer;
  varying vec3 vAt;
  varying vec2 vFlat;
  varying float vEdge;
  float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float r = length(vFlat);
    float body = ringAt(r + uLayer * 0.004);
    float a = atan(vFlat.y, vFlat.x);
    // Uneven along the way around, and full of single pieces from close by.
    body *= 0.86 + 0.14 * sin(a * 3.0 + r * 40.0) + 0.3 * (grain(vec2(a * 260.0, r * 240.0 + uLayer * 9.0)) - 0.5);
    float alpha = clamp(body * uRings * mix(0.8, 0.5, vEdge), 0.0, 1.0);
    if (alpha < 0.004) discard;
    vec3 l = normalize(uLightDir);
    float ahead = dot(vAt, l);
    float aside = length(vAt - l * ahead);
    float sun = ahead < 0.0 ? smoothstep(0.95, 1.05, aside) : 1.0;
    vec3 tint = mix(uRingColor * vec3(0.72, 0.66, 0.62), uRingColor * 1.1, smoothstep(0.2, 0.8, body));
    gl_FragColor = vec4(tint * (0.03 + 0.95 * sun), alpha);
    #include <colorspace_fragment>
  }
`;
