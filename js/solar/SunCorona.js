/**
 * Procedural solar corona: short noise flames and a few small prominences.
 * Drawn on one camera-facing quad around the Sun's limb.
 */

import * as THREE from 'three';

export const CORONA_QUAD_SIZE = 2.8;
export const CORONA_MAX_RADIUS = 1.28;
export const CORONA_REDUCED_MOTION_SPEED = 0.1;

const CORONA_HALF_EXTENT = CORONA_QUAD_SIZE * 0.5;

export function getCoronaTimeStep(delta, reducedMotion) {
  if (!Number.isFinite(delta) || delta <= 0) return 0;
  return delta * (reducedMotion ? CORONA_REDUCED_MOTION_SPEED : 1);
}

const CORONA_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CORONA_FRAGMENT_SHADER = `
uniform float uTime;
varying vec2 vUv;

const float HALF_EXTENT = ${CORONA_HALF_EXTENT.toFixed(2)};
const float MAX_RADIUS = ${CORONA_MAX_RADIUS.toFixed(2)};
const float TAU = 6.283185307179586;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.55;
  float norm = 0.0;
  for (int i = 0; i < CORONA_OCTAVES; i++) {
    sum += amp * valueNoise(p);
    norm += amp;
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(13.7, 7.1);
    amp *= 0.5;
  }
  return sum / norm;
}

float signedTurnDelta(float a, float b) {
  float delta = a - b;
  return delta - floor(delta + 0.5);
}

float prominenceArch(float signedTurns, float d, float halfWidth, float height, float thickness, float pulse) {
  float x = signedTurns / halfWidth;
  if (abs(x) >= 1.0) return 0.0;

  float profile = 1.0 - x * x;
  float archHeight = height * profile * pulse;
  float bandPos = (d - archHeight) / thickness;
  float band = exp(-bandPos * bandPos);
  float endsFade = smoothstep(1.0, 0.72, abs(x));
  return band * endsFade;
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0 * HALF_EXTENT;
  float r = length(p);
  float d = r - 1.0;

  if (d < -0.01 || r > MAX_RADIUS) discard;

  vec2 dir = p / max(r, 1e-4);
  float angle = atan(p.y, p.x) / TAU + 0.5;
  float t = uTime;

  // Circular noise coordinates keep the evolving flames seamless around the limb.
  float low = fbm(dir * 7.5 + vec2(t * 0.04, -t * 0.03) + 3.1);
  float mid = fbm(dir * 21.0 + vec2(-t * 0.085, t * 0.065) + 11.7);
  float fine = valueNoise(dir * 47.0 + vec2(t * 0.11, t * 0.08) + 19.3);

  float tongues = smoothstep(0.43, 0.72, low);
  float height = 0.018 + 0.082 * tongues * (0.42 + 0.78 * mid) + 0.022 * tongues * fine;
  height = min(height, 0.135);

  // Three small prominences anchored around the limb, breathing slowly.
  float pulse1 = 0.94 + 0.06 * sin(t * 0.31 + 0.4);
  float pulse2 = 0.94 + 0.06 * sin(t * 0.27 + 2.3);
  float pulse3 = 0.94 + 0.06 * sin(t * 0.35 + 4.1);

  float delta1 = signedTurnDelta(angle, 0.14 + 0.010 * sin(t * 0.16));
  float delta2 = signedTurnDelta(angle, 0.61 + 0.009 * sin(t * 0.14 + 2.0));
  float delta3 = signedTurnDelta(angle, 0.87 + 0.008 * sin(t * 0.18 + 4.4));

  float x1 = delta1 / 0.046;
  float x2 = delta2 / 0.036;
  float x3 = delta3 / 0.029;
  float env1 = abs(x1) < 1.0 ? 1.0 - x1 * x1 : 0.0;
  float env2 = abs(x2) < 1.0 ? 1.0 - x2 * x2 : 0.0;
  float env3 = abs(x3) < 1.0 ? 1.0 - x3 * x3 : 0.0;

  float arch1 = prominenceArch(delta1, d, 0.046, 0.105, 0.010, pulse1);
  float arch2 = prominenceArch(delta2, d, 0.036, 0.080, 0.009, pulse2);
  float arch3 = prominenceArch(delta3, d, 0.029, 0.060, 0.008, pulse3);
  float arches = max(arch1, max(arch2, arch3));
  float prominenceEnvelope = max(env1, max(env2, env3));

  // Flames gather lightly beneath the prominences so the loops grow out of the same fire.
  height += prominenceEnvelope * 0.035;

  float flameShape = 1.0 - smoothstep(0.006, height, d);
  float limbGate = smoothstep(-0.004, 0.012, d);
  float flameAlpha = flameShape * limbGate * (0.42 + 0.38 * fine + 0.20 * mid);
  float limbGlow = exp(-max(d, 0.0) * 36.0) * limbGate * 0.20;
  float archAlpha = arches * 0.48;

  float outerFade = 1.0 - smoothstep(1.17, 1.27, r);
  float alpha = (limbGlow + flameAlpha + archAlpha) * outerFade;
  if (alpha <= 0.002) discard;

  vec3 hotColor = vec3(1.0, 0.86, 0.58);
  vec3 warmColor = vec3(1.0, 0.52, 0.16);
  vec3 tipColor = vec3(0.92, 0.25, 0.045);

  float heightMix = clamp(d / max(height, 0.03), 0.0, 1.0);
  vec3 flameColor = mix(hotColor, warmColor, smoothstep(0.0, 0.55, heightMix));
  flameColor = mix(flameColor, tipColor, smoothstep(0.55, 1.0, heightMix));

  float archHeightMix = clamp(d / 0.17, 0.0, 1.0);
  vec3 archColor = mix(vec3(1.0, 0.58, 0.22), vec3(0.95, 0.30, 0.08), archHeightMix);

  float totalAlpha = max(limbGlow + flameAlpha + archAlpha, 1e-4);
  float archShare = archAlpha / totalAlpha;
  vec3 color = mix(flameColor, archColor, clamp(archShare * 1.25, 0.0, 1.0));
  color = mix(color, hotColor, clamp(limbGlow / totalAlpha * 0.55, 0.0, 0.55));

  gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createCoronaMaterial({ lowPower = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }
    },
    defines: {
      CORONA_OCTAVES: lowPower ? 3 : 4
    },
    vertexShader: CORONA_VERTEX_SHADER,
    fragmentShader: CORONA_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true
  });
}
