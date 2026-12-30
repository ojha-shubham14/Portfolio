/**
 * CameraDirector
 * Manages the close, low-angle overview orbit around the Sun, optional planet inspection
 * flights, and the return to the default overview.
 */

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

export const OVERVIEW_RADIUS = 68;
export const PORTRAIT_OVERVIEW_RADIUS = 110;
export const OVERVIEW_ELEVATION_DEG = 18;
export const OVERVIEW_AUTO_ROTATE_PERIOD = 90;
export const OVERVIEW_AUTO_ROTATE_SPEED = 60 / OVERVIEW_AUTO_ROTATE_PERIOD;
export const OVERVIEW_MIN_DISTANCE = 30;
export const OVERVIEW_MAX_DISTANCE = 180;
export const PORTRAIT_MOBILE_MAX_WIDTH = 640;
export const OVERVIEW_TOUCH_ACTION = 'pan-y';

const MIN_ELEVATION_DEG = 8;
const MAX_ELEVATION_DEG = 72;
const DAMPING_FACTOR = 0.08;
const ROTATE_SPEED = 0.75;
const ZOOM_SPEED = 1.0;
const TOUCH_AXIS_LOCK_PX = 6;
// Per-frame lerp factor at 60 fps is about 0.055, matching the previous camera feel.
const TRANSITION_RATE = 3.4;
const RETURN_COMPLETE_DISTANCE_SQ = 0.02 * 0.02;

export function isPortraitMobileViewport(width, height) {
  return Number.isFinite(width) && Number.isFinite(height) &&
    width > 0 && height > width && width <= PORTRAIT_MOBILE_MAX_WIDTH;
}

export function getOverviewRadius(portraitMobile) {
  return portraitMobile ? PORTRAIT_OVERVIEW_RADIUS : OVERVIEW_RADIUS;
}

/**
 * Default overview pose: +Z side, low elevation above the orbital plane, looking at the Sun.
 */
export function getOverviewPosition(portraitMobile, target = new THREE.Vector3()) {
  const radius = getOverviewRadius(portraitMobile);
  const elevation = THREE.MathUtils.degToRad(OVERVIEW_ELEVATION_DEG);
  target.set(0, Math.sin(elevation) * radius, Math.cos(elevation) * radius);
  return target;
}

/**
 * Ordinary wheel input belongs to the page. Ctrl/Cmd + wheel (including trackpad pinch,
 * which browsers expose as a ctrlKey wheel event) zooms the scene instead.
 */
export function isZoomWheelEvent(event) {
  return Boolean(event && (event.ctrlKey || event.metaKey));
}

export class CameraDirector {
  constructor(camera, domElement, options = {}) {
    this.camera = camera;
    this.domElement = domElement;

    this.aspect = Number.isFinite(camera.aspect) && camera.aspect > 0 ? camera.aspect : 16 / 9;
    this.portraitMobile = false;
    this.reducedMotion = Boolean(options.reducedMotion);

    this.defaultLookAt = new THREE.Vector3(0, 0, 0);
    this.defaultPos = getOverviewPosition(this.portraitMobile);

    // Camera targets used while inspecting or returning from inspection.
    this.targetPos = this.defaultPos.clone();
    this.targetLookAt = this.defaultLookAt.clone();
    this.currentLookAt = this.defaultLookAt.clone();

    // Mode: 'observatory' | 'inspecting' | 'returning'
    this.mode = 'observatory';
    this.activePlanet = null;

    this.controls = this.createControls();
    this.onWheelCapture = (event) => {
      if (!isZoomWheelEvent(event)) {
        // Runs in the capture phase before OrbitControls' bubble-phase wheel listener,
        // leaving the browser's normal page scroll untouched.
        event.stopImmediatePropagation();
      }
    };
    domElement.addEventListener('wheel', this.onWheelCapture, { capture: true, passive: true });

    // Touch gesture axis gate: single-finger vertical swipes belong to page scrolling,
    // horizontal swipes rotate, and two-finger gestures (pinch) reach OrbitControls.
    this.touchGate = null;
    this.onTouchPointerDownCapture = (event) => this.handleTouchPointerDown(event);
    this.onTouchPointerMoveCapture = (event) => this.handleTouchPointerMove(event);
    this.onTouchPointerEndCapture = (event) => this.handleTouchPointerEnd(event);
    domElement.addEventListener('pointerdown', this.onTouchPointerDownCapture, { capture: true, passive: true });
    const root = domElement.ownerDocument || document;
    root.addEventListener('pointermove', this.onTouchPointerMoveCapture, { capture: true, passive: true });
    root.addEventListener('pointerup', this.onTouchPointerEndCapture, { capture: true, passive: true });
    root.addEventListener('pointercancel', this.onTouchPointerEndCapture, { capture: true, passive: true });

    this.applyDefaultPose();
  }

  handleTouchPointerDown(event) {
    if (event.pointerType !== 'touch') return;
    const x = Number.isFinite(event.clientX) ? event.clientX : event.pageX;
    const y = Number.isFinite(event.clientY) ? event.clientY : event.pageY;
    if (!this.touchGate) {
      this.touchGate = {
        pointerIds: new Set([event.pointerId]),
        startX: x,
        startY: y,
        axis: null
      };
      return;
    }
    this.touchGate.pointerIds.add(event.pointerId);
    this.touchGate.axis = 'pinch';
  }

  handleTouchPointerMove(event) {
    const gate = this.touchGate;
    if (!gate || event.pointerType !== 'touch' || !gate.pointerIds.has(event.pointerId)) return;
    if (gate.pointerIds.size > 1 || gate.axis === 'pinch') return;

    if (gate.axis === null) {
      const x = Number.isFinite(event.clientX) ? event.clientX : event.pageX;
      const y = Number.isFinite(event.clientY) ? event.clientY : event.pageY;
      const dx = x - gate.startX;
      const dy = y - gate.startY;
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= TOUCH_AXIS_LOCK_PX) {
        gate.axis = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
      }
    }

    // Block undecided and vertical moves before OrbitControls' document listener sees them;
    // the gesture stays passive so native page scrolling is never prevented.
    if (gate.axis !== 'horizontal') {
      event.stopPropagation();
    }
  }

  handleTouchPointerEnd(event) {
    const gate = this.touchGate;
    if (!gate || event.pointerType !== 'touch') return;
    gate.pointerIds.delete(event.pointerId);
    if (gate.pointerIds.size === 0) {
      this.touchGate = null;
    } else if (gate.axis === 'pinch') {
      // One finger lifted after a pinch: let the remaining finger continue rotating.
      gate.axis = 'horizontal';
    }
  }

  createControls() {
    const controls = new OrbitControls(this.camera, this.domElement);
    controls.target.copy(this.defaultLookAt);
    controls.enableDamping = true;
    controls.dampingFactor = DAMPING_FACTOR;
    controls.enablePan = false;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.rotateSpeed = ROTATE_SPEED;
    controls.zoomSpeed = ZOOM_SPEED;
    controls.minDistance = OVERVIEW_MIN_DISTANCE;
    controls.maxDistance = OVERVIEW_MAX_DISTANCE;
    controls.minPolarAngle = THREE.MathUtils.degToRad(90 - MAX_ELEVATION_DEG);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(90 - MIN_ELEVATION_DEG);
    controls.autoRotateSpeed = OVERVIEW_AUTO_ROTATE_SPEED;
    controls.autoRotate = false;

    // OrbitControls disables all touch actions on connect. pan-y keeps vertical swipes
    // available for page scrolling while single-finger horizontal drags reach the controls
    // and two-finger pinch gestures reach its dolly handler.
    this.domElement.style.touchAction = OVERVIEW_TOUCH_ACTION;

    return controls;
  }

  applyDefaultPose() {
    this.mode = 'observatory';
    this.activePlanet = null;
    this.camera.position.copy(this.defaultPos);
    this.camera.lookAt(this.defaultLookAt);
    this.currentLookAt.copy(this.defaultLookAt);
    this.controls.target.copy(this.defaultLookAt);
    this.enterObservatoryControls(0);
  }

  enterObservatoryControls(delta) {
    this.controls.enabled = true;
    this.controls.autoRotate = false;
    this.controls.update(delta);
    this.controls.autoRotate = !this.reducedMotion;
    this.currentLookAt.copy(this.controls.target);
  }

  /**
   * Clear OrbitControls' residual drag inertia so the next direct camera flight starts cleanly.
   */
  flushControlInertia() {
    const { enableDamping, autoRotate } = this.controls;
    this.controls.enableDamping = false;
    this.controls.autoRotate = false;
    this.controls.update(0);
    this.controls.enableDamping = enableDamping;
    this.controls.autoRotate = autoRotate;
  }

  setReducedMotion(reducedMotion) {
    this.reducedMotion = Boolean(reducedMotion);
    if (this.mode === 'observatory') {
      this.controls.autoRotate = !this.reducedMotion;
    }
  }

  /**
   * Choose the default overview radius for the viewport. The initial load launches
   * directly at that pose; later resizes keep the user's current drag/zoom pose.
   */
  setViewport(width, height, { immediate = false } = {}) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

    this.aspect = width / height;
    this.portraitMobile = isPortraitMobileViewport(width, height);
    getOverviewPosition(this.portraitMobile, this.defaultPos);

    if (immediate) {
      this.targetPos.copy(this.defaultPos);
      this.targetLookAt.copy(this.defaultLookAt);
      if (this.mode === 'observatory') {
        this.applyDefaultPose();
      }
    } else if (this.mode === 'returning') {
      this.targetPos.copy(this.defaultPos);
      this.targetLookAt.copy(this.defaultLookAt);
    }
  }

  inspectPlanet(planet) {
    this.mode = 'inspecting';
    this.activePlanet = planet;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.flushControlInertia();
    this.currentLookAt.copy(this.controls.target);
  }

  returnToObservatory() {
    this.activePlanet = null;
    this.targetPos.copy(this.defaultPos);
    this.targetLookAt.copy(this.defaultLookAt);
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.flushControlInertia();
    this.mode = 'returning';
  }

  update(delta, time) {
    if (this.mode === 'observatory') {
      this.controls.autoRotate = !this.reducedMotion;
      this.controls.update(delta);
      this.currentLookAt.copy(this.controls.target);
      return;
    }

    const safeDelta = Number.isFinite(delta) && delta > 0 ? delta : 0;
    const alpha = 1 - Math.exp(-TRANSITION_RATE * safeDelta);

    if (this.mode === 'inspecting' && this.activePlanet) {
      // Follow selected planet closely and offset so it remains visible alongside the project panel
      const pPos = this.activePlanet.getWorldPosition();
      const radius = this.activePlanet.radius;

      // Position camera slightly offset to the side/top of the planet
      const viewDistance = Math.max(radius * 4.2, 7.5);

      // Calculate a stable vantage point relative to planet position and Sun
      const dirFromSun = pPos.clone().normalize();
      const perp = new THREE.Vector3(-dirFromSun.z, 0, dirFromSun.x).normalize();

      const offset = dirFromSun.clone().multiplyScalar(viewDistance * 0.8)
        .add(perp.clone().multiplyScalar(viewDistance * 0.7))
        .add(new THREE.Vector3(0, viewDistance * 0.45, 0));

      this.targetPos.copy(pPos).add(offset);
      this.targetLookAt.copy(pPos);

      this.camera.position.lerp(this.targetPos, alpha);
      this.currentLookAt.lerp(this.targetLookAt, alpha);
      this.camera.lookAt(this.currentLookAt);
      return;
    }

    if (this.mode === 'returning') {
      this.camera.position.lerp(this.targetPos, alpha);
      this.currentLookAt.lerp(this.targetLookAt, alpha);
      this.camera.lookAt(this.currentLookAt);

      const positionArrived = this.camera.position.distanceToSquared(this.targetPos) <= RETURN_COMPLETE_DISTANCE_SQ;
      const lookArrived = this.currentLookAt.distanceToSquared(this.targetLookAt) <= RETURN_COMPLETE_DISTANCE_SQ;
      if (positionArrived && lookArrived) {
        this.applyDefaultPose();
      }
    }
  }
}
