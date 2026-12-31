import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CORONA_QUAD_SIZE,
  CORONA_REDUCED_MOTION_SPEED,
  createCoronaMaterial,
  getCoronaTimeStep
} from '../js/solar/SunCorona.js';

test('corona time advances normally and slows down under reduced motion', () => {
  assert.equal(CORONA_REDUCED_MOTION_SPEED, 0.1);
  assert.ok(Math.abs(getCoronaTimeStep(0.1, false) - 0.1) < 1e-9);
  assert.ok(Math.abs(getCoronaTimeStep(0.1, true) - 0.01) < 1e-9);
});

test('corona time step ignores non-finite and negative deltas', () => {
  assert.equal(getCoronaTimeStep(0, false), 0);
  assert.equal(getCoronaTimeStep(-0.5, false), 0);
  assert.equal(getCoronaTimeStep(Number.NaN, false), 0);
  assert.equal(getCoronaTimeStep(Number.POSITIVE_INFINITY, true), 0);
});

test('corona material is additively blended, depth-tested, and does not write depth', () => {
  const material = createCoronaMaterial();
  assert.ok(material instanceof THREE.ShaderMaterial);
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert.equal(material.depthTest, true);
  assert.equal(material.blending, THREE.AdditiveBlending);
  assert.equal(material.uniforms.uTime.value, 0);
  assert.ok(material.vertexShader.length > 0);
  assert.ok(material.fragmentShader.length > 0);
  assert.equal(CORONA_QUAD_SIZE, 2.8);
});

test('corona shader uses fewer noise octaves on low-power devices', () => {
  assert.equal(createCoronaMaterial().defines.CORONA_OCTAVES, 4);
  assert.equal(createCoronaMaterial({ lowPower: true }).defines.CORONA_OCTAVES, 3);
});
