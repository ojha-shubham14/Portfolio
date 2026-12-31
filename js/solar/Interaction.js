/**
 * Interaction hit resolution for enlarged, overlapping planet hit volumes.
 */

import * as THREE from 'three';

const _center = new THREE.Vector3();
const _toCenter = new THREE.Vector3();
const MISS_EPSILON = 1e-6;

function getHitPlanet(hit) {
  if (!hit || !hit.object || !hit.object.userData) return null;
  return hit.object.userData.planet || null;
}

function getHitRadius(object) {
  if (Number.isFinite(object.userData.hitRadius) && object.userData.hitRadius > 0) {
    return object.userData.hitRadius;
  }
  const geometryRadius = object.geometry && object.geometry.parameters
    ? object.geometry.parameters.radius
    : 0;
  return Number.isFinite(geometryRadius) && geometryRadius > 0 ? geometryRadius : 0;
}

/**
 * Prefer a hit on visible planet/ring/moon geometry. If the ray only crosses
 * forgiving invisible hit spheres, pick the sphere whose centre is closest to
 * the ray relative to its radius, breaking ties by the nearer entry point.
 */
export function pickPlanetFromHits(surfaceHits = [], hitSphereHits = [], ray = null) {
  let surfacePlanet = null;
  let nearestSurfaceDistance = Infinity;

  for (let i = 0; i < surfaceHits.length; i++) {
    const hit = surfaceHits[i];
    const planet = getHitPlanet(hit);
    if (planet && hit.distance < nearestSurfaceDistance) {
      surfacePlanet = planet;
      nearestSurfaceDistance = hit.distance;
    }
  }

  if (surfacePlanet) return surfacePlanet;
  if (!ray) return null;

  let bestPlanet = null;
  let bestMiss = Infinity;
  let bestDistance = Infinity;

  for (let i = 0; i < hitSphereHits.length; i++) {
    const hit = hitSphereHits[i];
    const object = hit.object;
    const planet = getHitPlanet(hit);
    if (!planet || typeof object.getWorldPosition !== 'function') continue;

    const radius = getHitRadius(object);
    if (radius <= 0) continue;

    object.getWorldPosition(_center);
    _toCenter.subVectors(_center, ray.origin);
    const alongRay = _toCenter.dot(ray.direction);
    if (alongRay <= 0) continue;

    const perpendicularSq = Math.max(0, _toCenter.lengthSq() - alongRay * alongRay);
    const miss = Math.sqrt(perpendicularSq) / radius;
    const isCloserToCentre = miss < bestMiss - MISS_EPSILON;
    const isTieButNearer = Math.abs(miss - bestMiss) <= MISS_EPSILON && hit.distance < bestDistance;

    if (isCloserToCentre || isTieButNearer) {
      bestPlanet = planet;
      bestMiss = miss;
      bestDistance = hit.distance;
    }
  }

  return bestPlanet;
}
