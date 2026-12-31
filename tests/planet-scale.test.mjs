import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANETS_CONFIG } from '../js/data/projects.js';

const PLANETS_BY_ID = Object.fromEntries(PLANETS_CONFIG.map((planet) => [planet.id, planet]));

function assertClose(actual, expected, message) {
  assert.equal(typeof actual, 'number', `${message}: expected a number, got ${typeof actual}`);
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: expected ${expected}, got ${actual}`);
}

function visualExtent(planet) {
  let extent = planet.radius * (planet.hasAtmosphere ? 1.12 : 1);
  if (planet.hasRings) {
    extent = Math.max(extent, planet.rings.outerRadius);
  }
  if (planet.hasMoon && planet.moon) {
    extent = Math.max(extent, planet.moon.orbitRadius + planet.moon.radius);
  }
  return extent;
}

test('planet radii match the approved scale multipliers', () => {
  const expectedRadii = {
    mercury: 1.35,
    venus: 2.25,
    earth: 2.4,
    mars: 1.8,
    jupiter: 4.32,
    saturn: 3.6,
    uranus: 2.52,
    neptune: 2.4
  };

  for (const [id, expectedRadius] of Object.entries(expectedRadii)) {
    assertClose(PLANETS_BY_ID[id].radius, expectedRadius, `${id} radius`);
  }
});

test('planet orbit radii, orbit speeds, and rotation speeds stay unchanged', () => {
  const expectedMotion = {
    mercury: { orbitRadius: 16, orbitSpeed: 0.038, rotationSpeed: 0.008 },
    venus: { orbitRadius: 23, orbitSpeed: 0.026, rotationSpeed: -0.004 },
    earth: { orbitRadius: 31, orbitSpeed: 0.019, rotationSpeed: 0.015 },
    mars: { orbitRadius: 40, orbitSpeed: 0.014, rotationSpeed: 0.013 },
    jupiter: { orbitRadius: 52, orbitSpeed: 0.009, rotationSpeed: 0.024 },
    saturn: { orbitRadius: 65, orbitSpeed: 0.0068, rotationSpeed: 0.021 },
    uranus: { orbitRadius: 76, orbitSpeed: 0.0048, rotationSpeed: -0.014 },
    neptune: { orbitRadius: 87, orbitSpeed: 0.0035, rotationSpeed: 0.016 }
  };

  for (const [id, expected] of Object.entries(expectedMotion)) {
    const planet = PLANETS_BY_ID[id];
    assertClose(planet.orbitRadius, expected.orbitRadius, `${id} orbitRadius`);
    assertClose(planet.orbitSpeed, expected.orbitSpeed, `${id} orbitSpeed`);
    assertClose(planet.rotationSpeed, expected.rotationSpeed, `${id} rotationSpeed`);
  }
});

test('planet hit radii scale from their previous hit areas', () => {
  const expectedHitRadii = {
    mercury: 4.8,
    venus: 4.95,
    earth: 5.28,
    mars: 4.8,
    jupiter: 9.504,
    saturn: 7.92,
    uranus: 5.544,
    neptune: 5.28
  };

  for (const [id, expectedHitRadius] of Object.entries(expectedHitRadii)) {
    assertClose(PLANETS_BY_ID[id].hitRadius, expectedHitRadius, `${id} hitRadius`);
  }
});

test('Saturn rings and Earth Moon scale with their planet', () => {
  const saturn = PLANETS_BY_ID.saturn;
  assertClose(saturn.rings.innerRadius, 4.56, 'Saturn ring inner radius');
  assertClose(saturn.rings.outerRadius, 8.16, 'Saturn ring outer radius');

  const moon = PLANETS_BY_ID.earth.moon;
  assertClose(moon.radius, 0.63, 'Moon radius');
  assertClose(moon.orbitRadius, 4.8, 'Moon orbit radius');
  assertClose(moon.orbitSpeed, 0.065, 'Moon orbit speed');
  assertClose(moon.verticalAmplitude, 0.525, 'Moon vertical amplitude');
});

test('scaled planet systems do not overlap along their orbits', () => {
  const sunRadius = 5.2;
  const mercury = PLANETS_BY_ID.mercury;
  assert.ok(
    mercury.orbitRadius - sunRadius - visualExtent(mercury) > 0,
    'Mercury overlaps the Sun'
  );

  const ordered = [
    'mercury',
    'venus',
    'earth',
    'mars',
    'jupiter',
    'saturn',
    'uranus',
    'neptune'
  ];

  for (let i = 0; i < ordered.length - 1; i++) {
    const inner = PLANETS_BY_ID[ordered[i]];
    const outer = PLANETS_BY_ID[ordered[i + 1]];
    const clearance = outer.orbitRadius - inner.orbitRadius - visualExtent(inner) - visualExtent(outer);
    assert.ok(clearance > 0, `${inner.name} and ${outer.name} can overlap (clearance ${clearance})`);
  }
});

test('Saturn rings clear Saturn and the Moon clears Earth atmosphere', () => {
  const saturn = PLANETS_BY_ID.saturn;
  assert.ok(saturn.rings.innerRadius > saturn.radius, 'Saturn ring inner edge intersects Saturn');

  const earth = PLANETS_BY_ID.earth;
  const earthAtmosphereRadius = earth.radius * 1.12;
  const moonClearance = earth.moon.orbitRadius - earth.moon.radius - earthAtmosphereRadius;
  assert.ok(moonClearance > 0, `Moon intersects Earth atmosphere (clearance ${moonClearance})`);
});
