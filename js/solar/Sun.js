/**
 * Realistic Central Star (The Sun)
 * Creates the luminous anchor of the solar system, central illumination, and delicate corona.
 * Not clickable as a project destination.
 */

import * as THREE from 'three';
import { TextureGenerator } from './TextureGenerator.js';

const SUN_TEXTURE_PATH = 'public/images/2k_sun.jpg';

export class Sun {
  constructor(radius = 5.2) {
    this.radius = radius;
    this.group = new THREE.Group();
    this.group.name = 'sun_system';

    this.sunMesh = null;
    this.coronaMesh = null;
    this.light = null;

    this.init();
  }

  init() {
    // 1. Textured Solar Surface (2K photosphere texture, self-lit via emission)
    const sunTex = new THREE.TextureLoader().load(
      SUN_TEXTURE_PATH,
      undefined,
      undefined,
      () => console.error(`[SolarSystem] Failed to load Sun texture: ${SUN_TEXTURE_PATH}`)
    );
    sunTex.colorSpace = THREE.SRGBColorSpace;
    sunTex.wrapS = THREE.RepeatWrapping;

    const sunGeo = new THREE.SphereGeometry(this.radius, 48, 48);
    const sunMat = new THREE.MeshStandardMaterial({
      color: 0x000000, // Disable diffuse shading so the surface stays fully self-lit
      map: sunTex,
      emissive: 0xffffff,
      emissiveMap: sunTex,
      emissiveIntensity: 1.0,
      roughness: 1.0,
      metalness: 0.0
    });

    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.group.add(this.sunMesh);

    // 2. Solar Corona (subtle limb glow, independent of the Sun's point light)
    const coronaTex = TextureGenerator.createSunCoronaTexture(512);
    const coronaGeo = new THREE.PlaneGeometry(this.radius * 2.8, this.radius * 2.8);
    const coronaMat = new THREE.MeshBasicMaterial({
      map: coronaTex,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    this.coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
    this.group.add(this.coronaMesh);

    // 3. Central PointLight to illuminate the orbiting planets
    // distance = 0 & decay = 0 ensures light travels across all orbits without fading to black
    this.light = new THREE.PointLight(0xfff8ee, 3.5, 0, 0);
    this.light.position.set(0, 0, 0);
    this.group.add(this.light);
  }

  update(delta, time, camera) {
    // Subtle axial rotation of the solar surface
    if (this.sunMesh) {
      this.sunMesh.rotation.y += delta * 0.04;
    }

    // Billboard the corona plane towards the active camera
    if (this.coronaMesh && camera) {
      this.coronaMesh.quaternion.copy(camera.quaternion);

      // Very subtle organic pulsing of the restrained corona
      const pulse = 1.0 + Math.sin(time * 1.5) * 0.015;
      this.coronaMesh.scale.set(pulse, pulse, 1.0);
    }
  }
}
