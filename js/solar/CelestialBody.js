/**
 * CelestialBody Component
 * Represents a planet, moon, or planetary system (rings, clouds, atmosphere).
 * Handles axial rotation, orbital revolution, hitboxes, and hover states.
 */

import * as THREE from 'three';

export const EARTH_TEXTURE_PATHS = Object.freeze({
  day: 'public/images/2k_earth_daymap.jpg',
  clouds: 'public/images/2k_earth_clouds.jpg',
  night: 'public/images/2k_earth_nightmap.jpg'
});

export const PLANET_TEXTURE_PATHS = Object.freeze({
  mercury: 'public/images/2k_mercury.jpg',
  venus: 'public/images/2k_venus_atmosphere.jpg',
  earth: EARTH_TEXTURE_PATHS.day,
  mars: 'public/images/2k_mars.jpg',
  jupiter: 'public/images/2k_jupiter.jpg',
  saturn: 'public/images/2k_saturn.jpg',
  uranus: 'public/images/2k_uranus.jpg',
  neptune: 'public/images/2k_neptune.jpg'
});

export const SATURN_RING_TEXTURE_PATH = 'public/images/2k_saturn_ring_alpha.png';
export const MOON_TEXTURE_PATH = 'public/images/2k_moon.jpg';

const textureLoader = new THREE.TextureLoader();

function loadTexture(path, {
  colorSpace = THREE.SRGBColorSpace,
  wrapS = THREE.RepeatWrapping,
  wrapT = THREE.ClampToEdgeWrapping
} = {}) {
  const texture = textureLoader.load(
    path,
    undefined,
    undefined,
    () => console.error(`[SolarSystem] Failed to load texture: ${path}`)
  );
  texture.colorSpace = colorSpace;
  texture.wrapS = wrapS;
  texture.wrapT = wrapT;
  return texture;
}

export function computeSunDirection(earthWorldPosition, sunWorldPosition, target) {
  const dx = sunWorldPosition.x - earthWorldPosition.x;
  const dy = sunWorldPosition.y - earthWorldPosition.y;
  const dz = sunWorldPosition.z - earthWorldPosition.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  target.x = dx / length;
  target.y = dy / length;
  target.z = dz / length;
  return target;
}

/**
 * Extends MeshStandardMaterial with a separate world-space city-light emission term.
 * Built-in `emissive` stays untouched so existing hover highlighting continues to work.
 */
export function applyEarthCityLightsShader(shader, uniforms) {
  shader.uniforms.uNightMap = uniforms.uNightMap;
  shader.uniforms.uSunDirection = uniforms.uSunDirection;
  shader.uniforms.uNightIntensity = uniforms.uNightIntensity;

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vEarthWorldNormal;`
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
	vEarthWorldNormal = normalize( mat3( modelMatrix ) * normal );`
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
uniform sampler2D uNightMap;
uniform vec3 uSunDirection;
uniform float uNightIntensity;
varying vec3 vEarthWorldNormal;`
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
	float earthSunFacing = dot( normalize( vEarthWorldNormal ), normalize( uSunDirection ) );
	float earthNightMask = 1.0 - smoothstep( -0.20, 0.0, earthSunFacing );
	totalEmissiveRadiance += texture2D( uNightMap, vMapUv ).rgb * earthNightMask * uNightIntensity;`
    );

  return shader;
}

export class CelestialBody {
  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
    this.radius = config.radius;
    this.hitRadius = config.hitRadius ?? Math.max(config.radius * 2.2, 3.2);
    this.orbitRadius = config.orbitRadius;
    this.orbitSpeed = config.orbitSpeed;
    this.rotationSpeed = config.rotationSpeed;
    this.project = config.project;

    // Angle of orbit around the sun (randomized initial phase so planets don't line up in a line)
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.currentPosition = new THREE.Vector3();

    // Interaction states
    this.isHovered = false;
    this.isSelected = false;
    this.targetScale = 1.0;
    this.currentScale = 1.0;

    // Root container for this celestial body in world space
    this.group = new THREE.Group();
    this.group.name = `planet_${this.id}`;

    // Planet pivot for axial rotation
    this.planetMesh = null;
    this.cloudsMesh = null;
    this.ringsMesh = null;
    this.atmosphereMesh = null;
    this.moon = null;

    // Invisible expanded hit sphere for smooth, forgiving raycasting / touch interactions
    this.hitSphere = null;

    // Orbit path line
    this.orbitLine = null;

    // Earth-only city-light shader uniforms and reusable world-position scratch vector
    this.earthUniforms = null;
    this._earthWorldPosition = new THREE.Vector3();

    this.init();
  }

  init() {
    // 1. Create realistic planet texture & material
    const isEarth = this.id === 'earth';
    const texture = this.getPlanetTexture();
    const geometry = new THREE.SphereGeometry(this.radius, 48, 48);

    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texture,
      roughness: isEarth ? 0.45 : (this.id === 'venus' ? 0.75 : 0.8),
      metalness: 0.05,
      bumpScale: 0.05
    });

    if (isEarth) {
      this.setupEarthMaterial(material);
    }

    this.planetMesh = new THREE.Mesh(geometry, material);
    this.planetMesh.castShadow = true;
    this.planetMesh.receiveShadow = true;
    this.planetMesh.userData = { planet: this };
    this.group.add(this.planetMesh);

    // 2. Earth specific: Atmosphere clouds layer
    if (this.config.hasClouds) {
      const cloudTex = loadTexture(EARTH_TEXTURE_PATHS.clouds, {
        colorSpace: THREE.NoColorSpace
      });
      const cloudGeo = new THREE.SphereGeometry(this.radius * 1.025, 48, 48);
      const cloudMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        alphaMap: cloudTex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.NormalBlending,
        roughness: 0.9,
        metalness: 0,
        depthWrite: false
      });
      this.cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
      this.group.add(this.cloudsMesh);
    }

    // 3. Subtle atmospheric rim glow
    if (this.config.hasAtmosphere) {
      const atmoGeo = new THREE.SphereGeometry(this.radius * 1.12, 32, 32);
      const atmoMat = new THREE.ShaderMaterial({
        vertexShader: `
          varying vec3 vNormal;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vNormal;
          uniform vec3 color;
          void main() {
            float intensity = pow(0.65 - dot(vNormal, vec3(0, 0, 1.0)), 2.2);
            gl_FragColor = vec4(color, intensity * 0.45);
          }
        `,
        uniforms: {
          color: { value: new THREE.Color(this.config.atmosphereColor || this.config.color) }
        },
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        transparent: true
      });
      this.atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
      this.group.add(this.atmosphereMesh);
    }

    // 4. Saturn Rings
    if (this.config.hasRings) {
      const inner = this.config.rings.innerRadius;
      const outer = this.config.rings.outerRadius;
      const ringGeo = new THREE.RingGeometry(inner, outer, 64);

      // Re-map RingGeometry UV coordinates for radial texture mapping
      const pos = ringGeo.attributes.position;
      const uvs = ringGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const dist = Math.sqrt(x * x + y * y);
        const u = (dist - inner) / (outer - inner);
        uvs.setXY(i, u, 0.5);
      }
      ringGeo.attributes.uv.needsUpdate = true;

      const ringTex = loadTexture(SATURN_RING_TEXTURE_PATH, {
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping
      });
      const ringMat = new THREE.MeshStandardMaterial({
        map: ringTex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        roughness: 0.6
      });

      this.ringsMesh = new THREE.Mesh(ringGeo, ringMat);
      // Tilt Saturn rings naturally (27 degrees tilt)
      this.ringsMesh.rotation.x = Math.PI * 0.5 + 0.42;
      this.ringsMesh.rotation.y = 0.15;
      this.ringsMesh.userData = { planet: this };
      this.group.add(this.ringsMesh);
    }

    // 5. Earth's Moon (2K texture, lit by the existing Sun point light)
    if (this.config.hasMoon && this.config.moon) {
      const moonCfg = this.config.moon;
      const moonTex = loadTexture(MOON_TEXTURE_PATH);

      const moonGeo = new THREE.SphereGeometry(moonCfg.radius, 24, 24);
      const moonMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: moonTex,
        roughness: 0.85,
        metalness: 0.05
      });

      this.moon = {
        mesh: new THREE.Mesh(moonGeo, moonMat),
        orbitRadius: moonCfg.orbitRadius,
        verticalAmplitude: moonCfg.verticalAmplitude ?? 0.35,
        orbitSpeed: moonCfg.orbitSpeed,
        angle: Math.random() * Math.PI * 2
      };
      this.moon.mesh.userData = { planet: this };
      this.group.add(this.moon.mesh);
    }

    // 6. Invisible expanded hit sphere for smooth raycasting / tap responsiveness
    const hitGeo = new THREE.SphereGeometry(this.hitRadius, 16, 16);
    const hitMat = new THREE.MeshBasicMaterial({
      visible: false,
      transparent: true,
      opacity: 0.0
    });
    this.hitSphere = new THREE.Mesh(hitGeo, hitMat);
    this.hitSphere.userData = { planet: this, hitRadius: this.hitRadius };
    this.group.add(this.hitSphere);

    // 7. Orbit path visual line (subtle, low-opacity, realistic observatory aid)
    this.createOrbitLine();

    // Initial position update
    this.updatePosition();
  }

  setupEarthMaterial(material) {
    const nightTexture = loadTexture(EARTH_TEXTURE_PATHS.night);
    const uniforms = {
      uNightMap: { value: nightTexture },
      uSunDirection: { value: new THREE.Vector3(1, 0, 0) },
      uNightIntensity: { value: 1.8 }
    };
    this.earthUniforms = uniforms;

    material.onBeforeCompile = (shader) => {
      applyEarthCityLightsShader(shader, uniforms);
    };
    material.customProgramCacheKey = () => 'earth-city-lights-v1';
  }

  getPlanetTexture() {
    return loadTexture(PLANET_TEXTURE_PATHS[this.id]);
  }

  createOrbitLine() {
    const points = [];
    const segments = 128;
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      points.push(new THREE.Vector3(
        Math.cos(theta) * this.orbitRadius,
        0,
        Math.sin(theta) * this.orbitRadius
      ));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: 0x7692b3,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending
    });
    this.orbitLine = new THREE.Line(geometry, material);
    this.orbitLine.name = `orbit_${this.id}`;
  }

  setHover(hovered) {
    this.isHovered = hovered;
    this.targetScale = hovered ? 1.15 : (this.isSelected ? 1.1 : 1.0);

    if (this.orbitLine) {
      this.orbitLine.material.opacity = hovered ? 0.65 : (this.isSelected ? 0.45 : 0.25);
      this.orbitLine.material.color.setHex(hovered ? 0xd4af37 : (this.isSelected ? 0x64b5f6 : 0x7692b3));
    }

    if (this.planetMesh && this.planetMesh.material) {
      if (hovered) {
        this.planetMesh.material.emissive.setHex(0x33280c);
      } else {
        this.planetMesh.material.emissive.setHex(0x000000);
      }
    }
  }

  setSelected(selected) {
    this.isSelected = selected;
    this.setHover(this.isHovered);
  }

  update(delta, time, speedMultiplier = 1.0, sunWorldPosition = null) {
    // 1. Orbital revolution around the sun
    this.orbitAngle += this.orbitSpeed * delta * speedMultiplier;
    this.updatePosition();

    // 2. Axial rotation
    if (this.planetMesh) {
      this.planetMesh.rotation.y += this.rotationSpeed * delta * 2.0;
    }

    // 3. Clouds movement on Earth
    if (this.cloudsMesh) {
      this.cloudsMesh.rotation.y += (this.rotationSpeed * 1.35) * delta * 2.0;
    }

    // 4. Moon orbit around Earth
    if (this.moon) {
      this.moon.angle += this.moon.orbitSpeed * delta * speedMultiplier;
      this.moon.mesh.position.set(
        Math.cos(this.moon.angle) * this.moon.orbitRadius,
        Math.sin(this.moon.angle * 0.5) * this.moon.verticalAmplitude,
        Math.sin(this.moon.angle) * this.moon.orbitRadius
      );
      this.moon.mesh.rotation.y += 0.01;
    }

    // 5. Smooth scale lerp for hover
    this.currentScale += (this.targetScale - this.currentScale) * 0.1;
    this.planetMesh.scale.setScalar(this.currentScale);
    if (this.cloudsMesh) this.cloudsMesh.scale.setScalar(this.currentScale);
    if (this.atmosphereMesh) this.atmosphereMesh.scale.setScalar(this.currentScale);
    if (this.ringsMesh) this.ringsMesh.scale.setScalar(this.currentScale);

    // 6. Earth city-light mask: world-space direction from Earth toward the Sun
    if (this.earthUniforms && sunWorldPosition) {
      this.planetMesh.getWorldPosition(this._earthWorldPosition);
      computeSunDirection(
        this._earthWorldPosition,
        sunWorldPosition,
        this.earthUniforms.uSunDirection.value
      );
    }
  }

  updatePosition() {
    this.currentPosition.set(
      Math.cos(this.orbitAngle) * this.orbitRadius,
      0,
      Math.sin(this.orbitAngle) * this.orbitRadius
    );
    this.group.position.copy(this.currentPosition);
  }

  getWorldPosition() {
    const pos = new THREE.Vector3();
    this.planetMesh.getWorldPosition(pos);
    return pos;
  }

  getSelectableMeshes() {
    const meshes = [this.planetMesh];
    if (this.ringsMesh) meshes.push(this.ringsMesh);
    if (this.moon) meshes.push(this.moon.mesh);
    return meshes;
  }
}
