import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pickPlanetFromHits } from '../js/solar/Interaction.js';

const planetA = { id: 'a' };
const planetB = { id: 'b' };

function makeHitSphere(planet, radius, position) {
  const group = new THREE.Group();
  group.position.copy(position);

  const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6));
  sphere.userData = { planet, hitRadius: radius };
  group.add(sphere);
  group.updateMatrixWorld(true);
  return sphere;
}

function castHitSpheres(origin, direction, spheres) {
  const raycaster = new THREE.Raycaster(origin, direction.clone().normalize());
  const hits = raycaster.intersectObjects(spheres, false);
  return { ray: raycaster.ray, hits };
}

test('overlapping hit spheres prefer the planet centre closer to the ray', () => {
  const nearEntryPlanet = planetA;
  const centredPlanet = planetB;

  const offCentre = makeHitSphere(nearEntryPlanet, 1.0, new THREE.Vector3(0.9, 0, 0));
  const centred = makeHitSphere(centredPlanet, 1.0, new THREE.Vector3(0, 0.1, -5));

  const { ray, hits } = castHitSpheres(
    new THREE.Vector3(0, 0, 20),
    new THREE.Vector3(0, 0, -1),
    [offCentre, centred]
  );

  assert.equal(hits[0].object, offCentre, 'fixture must enter the off-centre sphere first');
  assert.equal(pickPlanetFromHits([], hits, ray), centredPlanet);
});

test('a visible surface hit takes precedence over overlapping hit spheres', () => {
  const surfacePlanet = planetA;
  const backgroundPlanet = planetB;

  const foreground = makeHitSphere(surfacePlanet, 1.0, new THREE.Vector3(0.8, 0, 0));
  const background = makeHitSphere(backgroundPlanet, 1.0, new THREE.Vector3(0, 0, -5));

  const { ray, hits } = castHitSpheres(
    new THREE.Vector3(0, 0, 20),
    new THREE.Vector3(0, 0, -1),
    [foreground, background]
  );

  const surfaceHits = [{ object: { userData: { planet: surfacePlanet } }, distance: 18 }];
  assert.equal(pickPlanetFromHits(surfaceHits, hits, ray), surfacePlanet);
});

test('surface picks choose the nearest visible surface', () => {
  const nearSurface = { object: { userData: { planet: planetA } }, distance: 12 };
  const farSurface = { object: { userData: { planet: planetB } }, distance: 17 };

  const result = pickPlanetFromHits(
    [farSurface, nearSurface],
    [],
    new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1))
  );

  assert.equal(result, planetA);
});

test('centred overlapping spheres fall back to the nearest entry point', () => {
  const foreground = makeHitSphere(planetA, 1.0, new THREE.Vector3(0, 0, 0));
  const background = makeHitSphere(planetB, 1.5, new THREE.Vector3(0, 0, -5));

  const { ray, hits } = castHitSpheres(
    new THREE.Vector3(0, 0, 20),
    new THREE.Vector3(0, 0, -1),
    [background, foreground]
  );

  assert.equal(pickPlanetFromHits([], hits, ray), planetA);
});

test('returns null when nothing is hit and ignores hits without a planet', () => {
  const ray = new THREE.Ray(new THREE.Vector3(0, 0, 20), new THREE.Vector3(0, 0, -1));

  assert.equal(pickPlanetFromHits([], [], ray), null);
  assert.equal(
    pickPlanetFromHits(
      [{ object: { userData: {} }, distance: 5 }],
      [{ object: { userData: {}, getWorldPosition: () => new THREE.Vector3() }, distance: 5 }],
      ray
    ),
    null
  );
});
