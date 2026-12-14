import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { ProfileAxes } from './ProfileAxes.js';
import { SelectionTransform } from './SelectionTransform.js';
import { applyContinuousSteel, concreteTexture, concreteBumpTexture, fastenerBasicTexture, threadTexture, weldRippleTexture } from './SteelSurface.js';

const keyDirection = new THREE.Vector3(10, 18, 12).normalize();
const keyRight = new THREE.Vector3(keyDirection.z, 0, -keyDirection.x).normalize();
const shadowAxes = [keyRight, new THREE.Vector3().crossVectors(keyDirection, keyRight)];

function thickenAxisAlignedGeometry(geometry, factor, axis) {
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const min = [bounds.min.x, bounds.min.y, bounds.min.z];
  const max = [bounds.max.x, bounds.max.y, bounds.max.z];
  const center = min.map((value, index) => (value + max[index]) / 2);
  const position = geometry.getAttribute('position');
  for (let vertex = 0; vertex < position.count; vertex++) {
    for (let component = 0; component < 3; component++) {
      if (component === axis) continue;
      position.setComponent(vertex, component,
        center[component] + (position.getComponent(vertex, component) - center[component]) * factor);
    }
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** Preserve shaft/ring stroke weight when the overall manipulator is reduced. */
function thickenTransformGizmoStrokes(controls, factor) {
  const gizmos = controls?._gizmo?.gizmo;
  if (!gizmos) return;
  for (const mode of ['translate', 'rotate', 'scale']) {
    gizmos[mode]?.traverse(object => {
      if (!object.isMesh) return;
      const geometry = object.geometry;
      const parameters = geometry.parameters || {};
      if (geometry.type === 'CylinderGeometry'
        && parameters.radiusTop > 0
        && Math.abs(parameters.radiusTop - parameters.radiusBottom) < 1e-8
        && parameters.radiusTop <= .01) {
        geometry.computeBoundingBox();
        const extents = geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
        const shaftAxis = extents.indexOf(Math.max(...extents));
        thickenAxisAlignedGeometry(geometry, factor, shaftAxis);
      } else if (geometry.type === 'TorusGeometry' && parameters.tube <= .01) {
        geometry.computeBoundingBox();
        const extents = geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
        const ringAxis = extents.indexOf(Math.min(...extents));
        const plane = [0, 1, 2].filter(component => component !== ringAxis);
        const position = geometry.getAttribute('position');
        const radius = parameters.radius;
        for (let vertex = 0; vertex < position.count; vertex++) {
          const first = position.getComponent(vertex, plane[0]);
          const second = position.getComponent(vertex, plane[1]);
          const radialLength = Math.hypot(first, second);
          if (radialLength < 1e-8) continue;
          const centerlineFirst = first * radius / radialLength;
          const centerlineSecond = second * radius / radialLength;
          position.setComponent(vertex, plane[0], centerlineFirst + (first - centerlineFirst) * factor);
          position.setComponent(vertex, plane[1], centerlineSecond + (second - centerlineSecond) * factor);
          position.setComponent(vertex, ringAxis, position.getComponent(vertex, ringAxis) * factor);
        }
        position.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
      }
    });
  }
}

/** True cavalier projection: front plane undistorted, depth at 45° and 1:1. */
class CavalierCamera extends THREE.OrthographicCamera {
  updateProjectionMatrix() {
    super.updateProjectionMatrix();
    const k = Math.SQRT1_2;
    const depth = this.shearDepth ?? 12;
    const shear = new THREE.Matrix4().set(1,0,-k,-k*depth, 0,1,-k,-k*depth, 0,0,1,0, 0,0,0,1);
    this.projectionMatrix.multiply(shear);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}

/**
 * SceneManager v4.0 — Rewritten for Three.js r183+
 *  - Correct TransformControls usage (no getHelper(), direct scene.add)
 *  - Cursor-focused zoom and responsive damped navigation
 *  - Drag-state tracking to prevent click-deselect on gizmo drop
 *  - PBR metallic / clay / wire / xray visual modes
 */
export class SceneManager {
  constructor(container) {
    this.container = container;
    this.objects = [];
    this._visualMode = 'pbr';
    this._dark = true;
    this._hoveredObj = null;
    this._hoveredOriginals = new Map();
    this._isDragging = false;
    this._justFinishedDragging = false;
    this._transformStartPosition = null;
    this._viewFitFrame = null;
    this._resetFrameStats = () => { this.fps = null; this._fpsFrames = 0; this._fpsT0 = performance.now(); };
    window.addEventListener('focus', this._resetFrameStats);
    window.addEventListener('blur', this._resetFrameStats);
    document.addEventListener('visibilitychange', this._resetFrameStats);

    // ── Renderer ─────────────────────────────────────────────
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.6;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // ── Scene ────────────────────────────────────────────────
    this.scene = new THREE.Scene();
    this.selectionTransform = new SelectionTransform(this.scene);
    this.profileAxes = new ProfileAxes(this);
    this.scene.background = new THREE.Color(0xcbd5dc);
    this._selectionHighlightGroup = new THREE.Group();
    this._selectionHighlightGroup.name = 'Malla verde de selección';
    this.scene.add(this._selectionHighlightGroup);
    this._selectionHighlights = new Map();
    this._elevationOutlineGroup = new THREE.Group();
    this._elevationOutlineGroup.name = 'Contornos de capas en vistas ortogonales';
    this._elevationOutlineGroup.visible = false;
    this.scene.add(this._elevationOutlineGroup);
    this._elevationOutlineMaterial = new LineMaterial({
      color: 0x253b4c, linewidth: 1.15, transparent: true, opacity: 0.88,
      depthTest: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    this._elevationOutlineMaterial.depthFunc = THREE.LessEqualDepth;
    this._elevationOutlineMaterial.resolution.set(
      Math.max(1, container.clientWidth), Math.max(1, container.clientHeight),
    );
    this._elevationOutlineSources = [];

    // ── Cameras ───────────────────────────────────────────────
    const aspect = container.clientWidth / container.clientHeight;
    this.perspCamera = new THREE.PerspectiveCamera(45, aspect, 0.01, 2000);
    this.perspCamera.position.set(6, 4.5, 7.5);
    this.perspCamera.lookAt(0, 0, 0);

    const frustumSize = 10;
    this.orthoCamera = new THREE.OrthographicCamera(
      frustumSize * aspect / -2, frustumSize * aspect / 2,
      frustumSize / 2, frustumSize / -2,
      -50, 2000
    );
    this.orthoCamera.position.set(0, 10, 0);
    this.orthoCamera.lookAt(0, 0, 0);

    this.cavalierCamera = new CavalierCamera(this.orthoCamera.left, this.orthoCamera.right, this.orthoCamera.top, this.orthoCamera.bottom, -50, 2000);
    this.camera = this.perspCamera; // Active camera
    this._cameraMode = 'perspective';
    this._baseFrustumSize = frustumSize;

    // ── Lights ───────────────────────────────────────────────
    this._setupLights();

    // ── Environment (for PBR reflections) ────────────────────
    this._setupEnvironment();

    // ── Orbit Controls ───────────────────────────────────────
    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
    // Keep the wheel drag available even over a selected member on Windows.
    this.renderer.domElement.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.13;
    this.orbitControls.minDistance = 0.03;
    this.orbitControls.maxDistance = 600;
    this.orbitControls.screenSpacePanning = true;
    this.orbitControls.zoomSpeed = 3.6;
    this.orbitControls.zoomToCursor = true;
    this.orbitControls.panSpeed = 1.25;
    this.orbitControls.rotateSpeed = 0.95;

    // ── Transform Controls — r183+ API ───────────────────────
    // In r183+, TransformControls extends Controls (NOT Object3D).
    // getHelper() returns this._root which IS an Object3D → add that to scene.
    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this._gizmoSuppressed = false;
    const gizmoRay = this.transformControls.getRaycaster();
    const nativeRay = THREE.Raycaster.prototype.setFromCamera;
    gizmoRay.setFromCamera = (mouse, camera) => this._setCameraRay(gizmoRay, mouse, camera, nativeRay);
    // Keep the manipulator compact while preserving the previous shaft/ring stroke weight.
    this.transformControls.setSize(1.0);
    thickenTransformGizmoStrokes(this.transformControls, 1.65);
    this._baseTranslateSnapM = 0.005; // 5 mm default precision step
    this._baseRotateSnapDeg = 15;     // 15° crisp rotation snap
    this._baseScaleSnap = 0.05;
    this.setTransformSnap(5, 15, 0.05);
    this.scene.add(this.transformControls.getHelper());
    this._bindPrecisionModifiers();

    this._transformReadout = document.createElement('div');
    this._transformReadout.className = 'transform-mm-readout';
    this._transformReadout.setAttribute('role', 'status');
    this._transformReadout.setAttribute('aria-live', 'polite');
    this._transformReadout.style.cssText = [
      'position:absolute', 'display:none', 'z-index:1200', 'pointer-events:none',
      'transform:translate(-50%,-115%)', 'padding:5px 8px',
      'border:1px solid rgba(93,190,238,.9)', 'background:rgba(12,16,21,.94)',
      'color:#f3f7fa', 'font:600 11px/1.3 "JetBrains Mono",monospace',
      'white-space:nowrap', 'box-shadow:0 2px 8px rgba(0,0,0,.35)',
    ].join(';');
    container.appendChild(this._transformReadout);

    this.transformControls.addEventListener('mouseDown', () => {
      if (this.transformControls.object === this.selectionTransform.pivot) this.selectionTransform.begin();
      this._justMovedWithGizmo = false;
      this.orbitControls.enabled = false;
      this._isDragging = true;
      const object = this.transformControls.object;
      this._transformStartPosition = object?.getWorldPosition(new THREE.Vector3()) || null;
      this._transformStartQuaternion = object?.getWorldQuaternion(new THREE.Quaternion()) || null;
      this._transformStartScale = object?.scale?.clone() || null;
      if (this._transformReadout) this._transformReadout.style.display = this._transformStartPosition ? 'block' : 'none';
      this._renderTransformReadout();
    });

    this.transformControls.addEventListener('mouseUp', () => {
      const object = this.transformControls.object;
      this._justMovedWithGizmo = !!(object && this._transformStartPosition && (
        object.getWorldPosition(new THREE.Vector3()).distanceToSquared(this._transformStartPosition) > 1e-16
        || object.getWorldQuaternion(new THREE.Quaternion()).angleTo(this._transformStartQuaternion) > 1e-7
        || object.scale.distanceToSquared(this._transformStartScale) > 1e-16
      ));
      this.orbitControls.enabled = true;
      this._isDragging = false;
      this._transformReadout.style.display = 'none';
      this._transformStartPosition = null;
      this._transformStartQuaternion = null;
      this._transformStartScale = null;
      this._justFinishedDragging = true;
      setTimeout(() => {
        this._justFinishedDragging = false;
        this._justMovedWithGizmo = false;
      }, 150);
      if (this._justMovedWithGizmo) document.dispatchEvent(new Event('gizmo-drag-end'));
    });
    this.transformControls.addEventListener('objectChange', () => {
      if (this.transformControls.object === this.selectionTransform.pivot) this.selectionTransform.apply();
      this._renderTransformReadout();
    });

    // Keep the technical grid readable and let close-ups resolve down to 1 mm.
    this.orbitControls.addEventListener('change', () => {
      this.gridManager?.updateForCamera(
        this.camera,
        this.renderer.domElement.clientHeight,
        this.orbitControls.target,
      );
    });

    // ── Raycaster ────────────────────────────────────────────
    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line = { threshold: 0.04 };
    this.mouse = new THREE.Vector2();

    // ── Resize ───────────────────────────────────────────────
    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    new ResizeObserver(() => this._onResize()).observe(container);

    // ── Zoom Widget Integration ──────────────────────────────
    this._initZoomWidget();

    // ── Animation loop ────────────────────────────────────────
    this._animate = this._animate.bind(this);
    this._animate();
  }

  // ─── PRECISION TRANSFORM SNAP & READOUT ─────────────────────
  setTransformSnap(translateMm = 5, rotateDeg = 15, scaleStep = 0.05) {
    this._baseTranslateSnapM = translateMm > 0 ? translateMm / 1000 : null;
    this._baseRotateSnapDeg = rotateDeg > 0 ? rotateDeg : null;
    this._baseScaleSnap = scaleStep > 0 ? scaleStep : null;
    this._applyActiveTransformSnap(false, false);
  }

  _applyActiveTransformSnap(shiftHeld, altHeld) {
    if (!this.transformControls) return;
    if (altHeld) {
      this.transformControls.setTranslationSnap(0.0005);
      this.transformControls.setRotationSnap(THREE.MathUtils.degToRad(1));
      this.transformControls.setScaleSnap(0.005);
    } else if (shiftHeld) {
      this.transformControls.setTranslationSnap(0.001);
      this.transformControls.setRotationSnap(THREE.MathUtils.degToRad(5));
      this.transformControls.setScaleSnap(0.01);
    } else {
      this.transformControls.setTranslationSnap(this._baseTranslateSnapM);
      this.transformControls.setRotationSnap(this._baseRotateSnapDeg ? THREE.MathUtils.degToRad(this._baseRotateSnapDeg) : null);
      this.transformControls.setScaleSnap(this._baseScaleSnap);
    }
  }

  _bindPrecisionModifiers() {
    if (typeof window === 'undefined') return;
    const sync = (e) => this._applyActiveTransformSnap(Boolean(e.shiftKey), Boolean(e.altKey));
    window.addEventListener('keydown', sync);
    window.addEventListener('keyup', sync);
  }

  // ─── LIGHTS ──────────────────────────────────────────────────
  _renderTransformReadout() {
    const object = this.transformControls?.object;
    const start = this._transformStartPosition;
    const readout = this._transformReadout;
    if (!object || !start || !readout || !this._isDragging) return;

    const position = object.getWorldPosition(new THREE.Vector3());
    const mode = this.transformControls.getMode?.() || 'translate';
    if (mode === 'rotate' && this._transformStartQuaternion) {
      const currentQ = object.getWorldQuaternion(new THREE.Quaternion());
      const relQ = this._transformStartQuaternion.clone().invert().multiply(currentQ);
      const euler = new THREE.Euler().setFromQuaternion(relQ, 'XYZ');
      const deg = r => {
        const d = Math.round(THREE.MathUtils.radToDeg(r) * 10) / 10;
        const clean = Math.abs(d) < 0.05 ? 0 : d;
        return `${clean > 0 ? '+' : ''}${clean}°`;
      };
      readout.textContent = `Giro ΔX ${deg(euler.x)} · ΔY ${deg(euler.y)} · ΔZ ${deg(euler.z)}`;
    } else if (mode === 'scale' && this._transformStartScale) {
      const s = object.scale;
      const rx = (s.x / Math.max(1e-6, this._transformStartScale.x)).toFixed(2);
      const ry = (s.y / Math.max(1e-6, this._transformStartScale.y)).toFixed(2);
      const rz = (s.z / Math.max(1e-6, this._transformStartScale.z)).toFixed(2);
      readout.textContent = `Escala ${rx}× · ${ry}× · ${rz}×`;
    } else {
      const delta = position.clone().sub(start);
      const mm = value => `${value > 0 ? '+' : ''}${Math.round(value * 1000)}`;
      readout.textContent = `ΔX ${mm(delta.x)} · ΔY ${mm(delta.y)} · ΔZ ${mm(delta.z)} mm`;
    }

    const projected = position.clone().project(this.camera);
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    const containerRect = this.container.getBoundingClientRect();
    readout.style.left = `${canvasRect.left - containerRect.left + (projected.x + 1) * canvasRect.width / 2}px`;
    readout.style.top = `${canvasRect.top - containerRect.top + (1 - projected.y) * canvasRect.height / 2}px`;
  }

  _setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xb0c4dd, 0x404858, 0.9);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xc0c8d8, 0.7);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xfff8f0, 2.2);
    this.dirLight.position.copy(keyDirection).multiplyScalar(50);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 0.5;
    this.dirLight.shadow.camera.far = 100;
    this.scene.add(this.dirLight);

    this.fillLight = new THREE.DirectionalLight(0xd0e0ff, 1.0);
    this.fillLight.position.set(-8, 8, -6);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffffff, 0.6);
    this.rimLight.position.set(0, -4, 8);
    this.scene.add(this.rimLight);
  }

  // Keep the depth map at the scale of the visible detail. A fixed 40 m map
  // spans a whole flange thickness in one texel when inspecting a small member.
  fitKeyShadow(camera, target, key = this.dirLight) {
    if (!key?.castShadow || !target) return;
    const shadow = key.shadow;
    const viewHeight = camera.isPerspectiveCamera
      ? 2 * camera.position.distanceTo(target) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      : camera.top - camera.bottom;
    const aspect = camera.isPerspectiveCamera ? camera.aspect : (camera.right - camera.left) / viewHeight;
    const diameter = viewHeight * Math.hypot(aspect, 1) / camera.zoom;
    // Discrete levels and a snapped centre keep the shadow still while orbiting.
    const span = THREE.MathUtils.clamp(2 ** Math.ceil(Math.log2(1.75 * diameter)), .25, 128);
    const texel = span / shadow.mapSize.width;
    const center = key.target.position;
    center.copy(target);
    for (const axis of shadowAxes) {
      const d = target.dot(axis);
      center.addScaledVector(axis, Math.round(d / texel) * texel - d);
    }
    key.target.updateMatrixWorld();
    key.position.copy(center).addScaledVector(keyDirection, 50);
    const box = shadow.camera;
    if (box.right !== span / 2) {
      box.left = box.bottom = -span / 2;
      box.right = box.top = span / 2;
      box.updateProjectionMatrix();
      shadow.normalBias = 1.3 * texel;
      shadow.bias = -1.5 * texel / (box.far - box.near);
      shadow.intensity = .38 / (1 + 18 * texel);
    }
  }

  _setupEnvironment() {
    this._environmentTarget = this.createLightingEnvironment(this.renderer);
    this.scene.environment = this._environmentTarget.texture;
  }

  createLightingEnvironment(renderer) {
    const envScene = new THREE.Scene();
    const generator = new THREE.PMREMGenerator(renderer);
    generator.compileCubemapShader();
    envScene.add(new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(.15, .16, .175), side: THREE.BackSide }),
    ));

    // Broad reflection sources reveal the difference between milled faces and sawn edges.
    const reflectionPanels = [
      { position: [1, 12, 4], size: [23, 10], color: [1.32, 1.34, 1.38] },
      { position: [-11, 3, 5], size: [14, 8], color: [.79, .84, .89] },
      { position: [5, 6, -12], size: [19, 5], color: [1.15, 1.12, 1.06] },
      { position: [3, -9, 0], size: [14, 9], color: [.31, .315, .32] },
    ];
    for (const { position, size, color } of reflectionPanels) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(...size),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(...color) }),
      );
      panel.position.set(...position);
      panel.lookAt(0, 0, 0);
      envScene.add(panel);
    }

    const environment = generator.fromScene(envScene, .04);
    envScene.traverse(object => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
    generator.dispose();
    return environment;
  }

  // ─── VISUAL MODES ────────────────────────────────────────────
  setVisualMode(mode) {
    this._visualMode = mode;
    this.objects.forEach(obj => this._applyVisualModeToObject(obj));
  }

  _applyVisualModeToObject(obj) {
    if (!obj.mesh) return;
    const hovered = this._hoveredObj === obj;
    if (hovered) this._clearHover(obj);
    const mode = this._visualMode;
    const concrete = obj.params?.materialKind === 'concrete' || obj.params?.subtype === 'concrete';
    const steel = ['profile','fastener','weld'].includes(obj.type) || (obj.type==='plate' && !['neoprene','concrete'].includes(obj.params?.subtype)) || (obj.type==='detail-part' && !concrete);
    const useSteelSurface = mode === 'pbr' && steel;
    obj.mesh.updateWorldMatrix(true, true);
    const inverseRoot = useSteelSurface ? obj.mesh.matrixWorld.clone().invert() : null;
    obj.mesh.traverse(child => {
      if (!child.isMesh || !child.material) return;
      if (obj.type !== 'weld' && child.material.userData.steelGeometry !== child.geometry.uuid) {
        child.material = child.material.clone();
        child.material.userData.steelGeometry = child.geometry.uuid;
      }
      if (this._usesTechnicalLayerView?.()) {
        const mat = child.material;
        mat.map = null;
        mat.bumpMap = null;
        mat.normalMap = null;
        mat.roughnessMap = null;
        mat.wireframe = false;
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        // Orthographic layers retain their category palette until the user
        // chooses a finish. In Realistic mode, use the same tint and fine steel
        // surface as 3D so custom colors and finish stay in sync.
        mat.color.set(obj._colorCustomized && obj.color
          ? obj.color
          : this._technicalLayerColor(obj, child));
        mat.roughness = 0.58;
        mat.metalness = 0;
        mat.envMapIntensity = 0;
        mat.toneMapped = false;
        const frame = useSteelSurface
          ? new THREE.Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld)
          : new THREE.Matrix4();
        applyContinuousSteel(mat, useSteelSurface, frame, {
          faceMode: child.userData.componentRole === 'profile-solid' ? 1 : 0,
          partId: obj.id,
          surfaceStrength: 0.82,
        });
        mat.needsUpdate = true;
        return;
      }
      // Weld keeps its own material and live heat references in every display mode.
      if (obj.type === 'weld') {
        const wtex = weldRippleTexture();
        child.material.map = mode === 'wire' ? null : wtex;
        child.material.bumpMap = mode === 'wire' ? null : wtex;
        child.material.bumpScale = 0.0032;
        child.material.color.set(obj._colorCustomized && obj.color ? obj.color : '#aeb8bf');
        child.material.roughness = 0.46;
        child.material.metalness = 0.84;
        child.material.envMapIntensity = 0.95;
        child.material.toneMapped = true;
        child.material.wireframe = mode === 'wire';
        child.material.transparent = mode === 'xray';
        child.material.opacity = mode === 'xray' ? .35 : 1;
        child.material.depthWrite = mode !== 'xray';
        const frame = useSteelSurface
          ? new THREE.Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld)
          : new THREE.Matrix4();
        applyContinuousSteel(child.material, useSteelSurface, frame, {
          partId: obj.id,
          surfaceStrength: 0.3,
        });
        child.material.needsUpdate = true;
        return;
      }
      const mat = child.material;
      mat.map = null;
      mat.bumpMap = null;
      mat.roughnessMap = null;
      switch (mode) {
        case 'clay':
          mat.map = null;
          mat.bumpMap = null;
          mat.roughnessMap = null;
          mat.wireframe = false;
          mat.transparent = false; mat.opacity = 1; mat.depthWrite = true;
          mat.side = obj.type === 'detail-part' ? THREE.DoubleSide : THREE.FrontSide;
          mat.roughness = concrete ? 0.94 : 0.62; mat.metalness = concrete ? 0 : 0.16;
          // Technical Clay keeps the selected profile color; the old fixed
          // gray here silently hid every color chosen in the inspector.
          mat.color.set(obj.color || '#9aabb8');
          mat.envMapIntensity = 0.32;
          if (concrete) {
            const ctex = concreteTexture();
            const cbump = concreteBumpTexture();
            mat.map = ctex; mat.bumpMap = cbump || ctex; mat.bumpScale = 0.0075;
            mat.roughness = 0.92; mat.metalness = 0; mat.envMapIntensity = 0.14;
            const roleColor = child.userData.componentRole === 'concrete-blinding' ? '#8c8f89'
              : child.userData.componentRole === 'concrete-grout' ? '#dad6ca' : (obj.color || '#c2c4be');
            mat.color.set(roleColor);
          } else if (obj.type === 'fastener') {
            this._applyFastenerPartMaterial(mat, child.userData.componentRole, false);
          }
          break;
        case 'pbr':
          mat.wireframe = false;
          mat.transparent = false; mat.opacity = 1; mat.depthWrite = true;
          mat.side = obj.type === 'detail-part' ? THREE.DoubleSide : THREE.FrontSide;
          mat.roughness = steel ? 0.51 : concrete ? 0.92 : 1;
          mat.metalness = 0;
          if (concrete) {
            const ctex = concreteTexture();
            const cbump = concreteBumpTexture();
            mat.map = ctex; mat.bumpMap = cbump || ctex; mat.bumpScale = 0.0095;
            const roleColor = child.userData.componentRole === 'concrete-blinding' ? '#888b85'
              : child.userData.componentRole === 'concrete-grout' ? '#dad6ca' : (obj.color || '#c0c2bc');
            mat.color.set(roleColor);
            mat.envMapIntensity = 0.16;
          } else if (obj.type === 'fastener') {
            this._applyFastenerPartMaterial(mat, child.userData.componentRole, true);
            if (obj._colorCustomized && obj.color) mat.color.multiply(new THREE.Color(obj.color));
          } else {
            const painted = Boolean(obj._colorCustomized && obj.color);
            const color = painted ? obj.color : steel ? '#555c62' : '#bbc4ca';
            mat.color.set(color);
            // A colored coating reflects softly, while exposed rolled steel
            // reads through the wider environment reflections.
            mat.metalness = steel ? (painted ? 0.055 : 0.56) : 0;
            mat.roughness = steel ? (painted ? 0.52 : 0.65) : mat.roughness;
            mat.envMapIntensity = steel ? 1 : 0;
            mat.bumpScale = 0;
          }
          break;
        case 'wire':
          mat.wireframe = true;
          mat.transparent = false; mat.opacity = 1;
          mat.color.set(obj._isSelected ? 0x24cf7c : 0x4a7acc);
          break;
        case 'xray':
          mat.wireframe = false;
          mat.transparent = true; mat.opacity = 0.35;
          mat.roughness = 0.5; mat.metalness = 0.3;
          mat.color.set(new THREE.Color(obj.color));
          mat.side = THREE.DoubleSide;
          mat.depthWrite = false;
          break;
      }
      // The display exposure for galvanized hardware washes out dark pigments.
      mat.toneMapped = !useSteelSurface || obj.type === 'fastener';
      if (useSteelSurface) {
        const role = child.userData.componentRole;
        const plateBody = obj.type === 'plate' && child === obj.mesh && child.userData.localPlane === 'XY';
        const faceMode = role === 'profile-solid' ? 1 : plateBody ? 2 : 0;
        // All of a profile's cut zones are modelled in the same section frame.
        // Keep it independent of the member's insertion offset and section roll.
        const frame = faceMode === 1 ? new THREE.Matrix4()
          : new THREE.Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld);
        applyContinuousSteel(mat, true, frame, {
          faceMode,
          section: faceMode === 1 ? obj.sectionGeometry : null,
          painted: obj.type === 'fastener' ? null : Boolean(obj._colorCustomized && obj.color),
          partId: obj.id,
          surfaceStrength: obj.type === 'fastener' ? 0.24
            : obj.type === 'detail-part' ? 0.52
            : obj._colorCustomized ? 0.72 : 0.94,
        });
      } else {
        applyContinuousSteel(mat, false);
      }
      mat.needsUpdate = true;
    });
    if (hovered) this.setHovered(obj);
  }

  /** Distinct machined metal contrast for thread, washer, shank/rod, head and nuts. */
  _applyFastenerPartMaterial(mat, role, realistic) {
    const ftex = fastenerBasicTexture();
    const ttex = threadTexture();
    if (role === 'thread') {
      mat.map = ttex;
      mat.bumpMap = ttex;
      mat.bumpScale = realistic ? 0.005 : 0.0038;
      mat.color.set(realistic ? '#818b94' : '#58626d');
      mat.roughness = realistic ? 0.48 : 0.54;
      mat.metalness = realistic ? 0.80 : 0.68;
      mat.envMapIntensity = realistic ? 0.95 : 0.78;
    } else if (role === 'washer') {
      mat.map = ftex;
      mat.bumpMap = ftex;
      mat.bumpScale = 0.0007;
      mat.color.set(realistic ? '#e3e9f0' : '#dce3ea');
      mat.roughness = realistic ? 0.18 : 0.24;
      mat.metalness = realistic ? 0.92 : 0.80;
      mat.envMapIntensity = realistic ? 1.15 : 0.92;
    } else if (role === 'shank' || role === 'anchor-rod' || role === 'stud-shank') {
      mat.map = ftex;
      mat.bumpMap = ftex;
      mat.bumpScale = 0.0014;
      mat.color.set(realistic ? '#929da6' : '#6b7580');
      mat.roughness = realistic ? 0.38 : 0.44;
      mat.metalness = realistic ? 0.84 : 0.72;
      mat.envMapIntensity = realistic ? 0.92 : 0.78;
    } else {
      // Hex head, nuts, lock-nut, leveling-nut: satin galvanized machined steel
      mat.map = ftex;
      mat.bumpMap = ftex;
      mat.bumpScale = 0.0012;
      mat.color.set(realistic ? '#c1c9cf' : '#a8b3be');
      mat.roughness = realistic ? 0.28 : 0.34;
      mat.metalness = realistic ? 0.88 : 0.76;
      mat.envMapIntensity = realistic ? 1.05 : 0.88;
    }
  }

  // ─── HOVER SYSTEM ────────────────────────────────────────────
  setHovered(bimObj) {
    if (this._hoveredObj && this._hoveredObj !== bimObj) this._clearHover(this._hoveredObj);
    if (!bimObj?.mesh || bimObj === this._hoveredObj || bimObj._isSelected) return;
    this._hoveredObj = bimObj;
    bimObj.mesh.traverse(child => {
      if (!child.isMesh || !child.material) return;
      if (!this._hoveredOriginals.has(child.uuid)) {
        this._hoveredOriginals.set(child.uuid, {
          emissive: child.material.emissive ? child.material.emissive.clone() : new THREE.Color(0),
          emissiveIntensity: child.material.emissiveIntensity || 0,
          roughness: child.material.roughness,
        });
      }
      child.material.emissive = new THREE.Color(0x2255aa);
      child.material.emissiveIntensity = 0.12;
      const roughness = child.material.roughness;
      child.material.roughness = Math.min(roughness, Math.max(0.12, roughness - 0.08));
      child.material.needsUpdate = true;
    });
  }

  _clearHover(bimObj) {
    if (!bimObj || !bimObj.mesh) return;
    bimObj.mesh.traverse(child => {
      if (!child.isMesh || !child.material) return;
      const orig = this._hoveredOriginals.get(child.uuid);
      if (orig) {
        child.material.emissive.copy(orig.emissive);
        child.material.emissiveIntensity = orig.emissiveIntensity;
        child.material.roughness = orig.roughness;
        child.material.needsUpdate = true;
      }
    });
    this._hoveredOriginals.clear();
    this._hoveredObj = null;
  }

  clearHover() {
    if (this._hoveredObj) this._clearHover(this._hoveredObj);
  }

  // ─── OBJECT MANAGEMENT ───────────────────────────────────────
  addObject(obj) {
    this.scene.add(obj.mesh);
    this.objects.push(obj);
    obj._sceneManager = this;
    this._applyVisualModeToObject(obj);
    if (this._usesTechnicalLayerView()) this._rebuildElevationOutlines(true);
  }

  removeObject(obj) {
    const idx = this.objects.indexOf(obj);
    if (idx === -1) return;
    if (this._selectionHighlights) this._setSelectionHighlights([...this._selectionHighlights.keys()].filter(item => item !== obj));
    // Always detach BEFORE removing from scene to prevent TransformControls error
    if (this.transformControls.object === obj.mesh || this.selectionTransform.members.includes(obj)) {
      this.detachGizmo();
    }
    if (this._hoveredObj === obj) this._clearHover(obj);
    this.scene.remove(obj.mesh);
    obj._disposeMesh?.();
    obj._sceneManager = null;
    this.objects.splice(idx, 1);
    this._weldCalloutNodes?.get(obj.id)?.remove();
    this._weldCalloutNodes?.delete(obj.id);
    if (this._usesTechnicalLayerView()) this._rebuildElevationOutlines(true);
  }

  setCameraRay(raycaster, mouse) { return this._setCameraRay(raycaster, mouse, this.camera); }
  _setCameraRay(raycaster, mouse, camera, native = THREE.Raycaster.prototype.setFromCamera) {
    if (camera instanceof CavalierCamera) {
      camera.updateMatrixWorld(true);
      const from = new THREE.Vector3(mouse.x,mouse.y,-1).unproject(camera);
      const to = new THREE.Vector3(mouse.x,mouse.y,1).unproject(camera);
      raycaster.ray.set(from,to.sub(from).normalize()); raycaster.camera=camera;
    } else native.call(raycaster,mouse,camera);
    return raycaster;
  }

  getSelectableObjects() {
    const meshes = [];
    this.objects.forEach(o => {
      if (o.mesh && o.mesh.visible !== false) {
        o.mesh.traverse(child => { if (child.isMesh) meshes.push(child); });
      }
    });
    return meshes.concat(this.sectionViews?.selectableCaps() || []);
  }

  getBIMObjectAtMouse(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.setCameraRay(this.raycaster, mouse);
    const hits = this.visibleSectionHits(this.raycaster.intersectObjects(this.getSelectableObjects(), true));
    if (!hits.length) return null;
    let target = hits[0].object;
    while (target && !target.userData?.bimId) target = target.parent;
    if (!target?.userData?.bimId) return null;
    return this.objects.find(o => o.id === target.userData.bimId) || null;
  }

  getSurfaceHitAtMouse(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.mouse.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.setCameraRay(this.raycaster, this.mouse);
    const hit = this.visibleSectionHits(this.raycaster.intersectObjects(this.getSelectableObjects(), true))[0];
    if (!hit) return null;
    let owner = hit.object;
    while (owner && !owner.userData?.bimId) owner = owner.parent;
    const normal = hit.face?.normal
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
      : new THREE.Vector3(0, 1, 0);
    return { point: hit.point.clone(), normal, objectId: owner?.userData?.bimId || null };
  }

  getPlacementPlanePointAtMouse(event, planePoint = this.orbitControls.target, planeNormal = null) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.mouse.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.setCameraRay(this.raycaster, this.mouse);
    const normal = planeNormal || this.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, planePoint);
    return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  }

  // ─── GIZMO ───────────────────────────────────────────────────
  visibleSectionHits(hits) { return this.sectionViews?.filterHits(hits) || hits; }
  attachGizmo(mesh) {
    this.selectionTransform.clear();
    if (mesh) this.transformControls.attach(mesh);
    this._syncGizmoVisibility();
  }
  attachSelection(objects = [], anchor = null) {
    this._setSelectionHighlights(objects);
    this.transformControls.detach(); this.selectionTransform.clear();
    if (anchor || objects.length > 1) {
      const members = anchor ? objects.filter(object => object.type !== 'weld') : objects;
      const pivot = this.selectionTransform.setMembers(members, anchor);
      if (pivot) this.transformControls.attach(pivot);
    } else if (objects[0]?.type !== 'weld' && objects[0]?.mesh) this.transformControls.attach(objects[0].mesh);
    if (this.sectionViews?.active && this.sectionViews.editing) {
      this.transformControls.enabled = false;this.transformControls.getHelper().visible = false;
    }
    this._syncGizmoVisibility();
  }
  snapGizmoToPoint(point, sourcePoint = null) {
    if (this.transformControls.object !== this.selectionTransform.pivot || this._isDragging) return false;
    const moved = sourcePoint
      ? this.selectionTransform.moveBy(point.clone().sub(sourcePoint))
      : this.selectionTransform.moveTo(point);
    if (!moved) return false;
    document.dispatchEvent(new Event('gizmo-drag-end'));
    return true;
  }
  setGizmoSuppressed(suppressed) {
    this._gizmoSuppressed = !!suppressed;
    this._syncGizmoVisibility();
  }
  _syncGizmoVisibility() {
    const controls = this.transformControls;
    if (!controls) return;
    const sectionLocked = this.sectionViews?.active && this.sectionViews.editing;
    const enabled = !this._gizmoSuppressed && !sectionLocked;
    controls.enabled = enabled;
    controls.getHelper().visible = enabled && !!controls.object;
  }
  _setSelectionHighlights(objects = []) {
    if (!this._selectionHighlights || !this._selectionHighlightGroup) return;
    const selected = new Set(objects.filter(object => object?.mesh));
    for (const [object, record] of this._selectionHighlights) {
      if (!selected.has(object) || this._selectionHighlightNeedsRebuild(object, record)) {
        this._disposeSelectionHighlight(record);
        this._selectionHighlights.delete(object);
      }
    }
    for (const object of selected) {
      if (this._selectionHighlights.has(object)) continue;
      object.mesh.updateWorldMatrix(true, true);
      const sources = [];
      object.mesh.traverse(child => {
        if (child.isMesh && child.geometry && !child.userData?.selectionOverlay) sources.push(child);
      });
      if (!sources.length) continue;

      const planes = this.sectionViews?.active ? this.sectionViews.planes : null;
      const fillMaterial = new THREE.MeshBasicMaterial({
        color: 0x42e99a, transparent: true, opacity: 0.045,
        depthTest: true, depthWrite: false, side: THREE.DoubleSide,
        toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        clippingPlanes: planes,
      });
      const resolution = new THREE.Vector2(
        Math.max(1, this.renderer.domElement.clientWidth),
        Math.max(1, this.renderer.domElement.clientHeight),
      );
      const haloMaterial = new LineMaterial({
        color: 0x58f2a4, linewidth: 4, transparent: true, opacity: 0.2,
        depthTest: true, depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        resolution, clippingPlanes: planes,
      });
      const outlineMaterial = new LineMaterial({
        color: 0x19c873, linewidth: 1.45, transparent: true, opacity: 0.98,
        depthTest: true, depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        resolution, clippingPlanes: planes,
      });
      const overlays = sources.map(source => {
        const fill = this._makeSelectionOverlay(source, fillMaterial, 20);
        const edges = new THREE.EdgesGeometry(source.geometry, 24);
        const positions = edges.getAttribute('position')?.array;
        edges.dispose();
        const outlineGeometry = new LineSegmentsGeometry();
        if (positions?.length) outlineGeometry.setPositions(Array.from(positions));
        const halo = this._makeSelectionOutline(source, outlineGeometry, haloMaterial, 21);
        const outline = this._makeSelectionOutline(source, outlineGeometry, outlineMaterial, 22);
        this._selectionHighlightGroup.add(fill, halo, outline);
        return { source, fill, halo, outline, outlineGeometry };
      });
      this._selectionHighlights.set(object, { sources, overlays, fillMaterial, haloMaterial, outlineMaterial });
    }
  }
  _refreshSelectionHighlight(object) {
    if (this._selectionHighlights?.has(object)) this._setSelectionHighlights([...this._selectionHighlights.keys()]);
  }
  _selectionHighlightNeedsRebuild(object, record) {
    const current = [];
    object.mesh.traverse(child => {
      if (child.isMesh && child.geometry && !child.userData?.selectionOverlay) current.push(child);
    });
    return current.length !== record.sources.length || current.some((source, index) =>
      source !== record.sources[index] || source.geometry !== record.overlays[index]?.fill.geometry);
  }
  _makeSelectionOverlay(source, material, renderOrder) {
    const overlay = new THREE.Mesh(source.geometry, material);
    overlay.name = 'Malla de selección';
    overlay.userData.selectionOverlay = true;
    overlay.matrixAutoUpdate = false;
    overlay.matrix.copy(source.matrixWorld);
    overlay.matrixWorldNeedsUpdate = true;
    overlay.renderOrder = renderOrder;
    overlay.frustumCulled = false;
    overlay.castShadow = false;
    overlay.receiveShadow = false;
    overlay.raycast = () => {};
    return overlay;
  }
  _makeSelectionOutline(source, geometry, material, renderOrder) {
    const outline = new LineSegments2(geometry, material);
    outline.name = 'Contorno verde de selección';
    outline.userData.selectionOverlay = true;
    outline.matrixAutoUpdate = false;
    outline.matrix.copy(source.matrixWorld);
    outline.matrixWorldNeedsUpdate = true;
    outline.renderOrder = renderOrder;
    outline.frustumCulled = false;
    outline.raycast = () => {};
    return outline;
  }
  _disposeSelectionHighlight(record) {
    for (const { fill, halo, outline, outlineGeometry } of record.overlays) {
      this._selectionHighlightGroup.remove(fill, halo, outline);
      outlineGeometry.dispose();
    }
    record.fillMaterial.dispose();
    record.haloMaterial.dispose();
    record.outlineMaterial.dispose();
  }
  _syncSelectionHighlightMatrices() {
    const planes = this.sectionViews?.active ? this.sectionViews.planes : null;
    for (const [object, record] of this._selectionHighlights) {
      object.mesh.updateWorldMatrix(true, true);
      for (const { source, fill, halo, outline } of record.overlays) {
        const visible = object.mesh.visible && source.visible && source.geometry;
        fill.visible = halo.visible = outline.visible = Boolean(visible);
        if (!visible) continue;
        source.updateWorldMatrix(true, false);
        fill.matrix.copy(source.matrixWorld);
        halo.matrix.copy(source.matrixWorld);
        outline.matrix.copy(source.matrixWorld);
        fill.matrixWorldNeedsUpdate = halo.matrixWorldNeedsUpdate = outline.matrixWorldNeedsUpdate = true;
      }
      if (record.fillMaterial.clippingPlanes !== planes) record.fillMaterial.clippingPlanes = planes;
      if (record.haloMaterial.clippingPlanes !== planes) record.haloMaterial.clippingPlanes = planes;
      if (record.outlineMaterial.clippingPlanes !== planes) record.outlineMaterial.clippingPlanes = planes;
      const width = Math.max(1, this.renderer.domElement.clientWidth);
      const height = Math.max(1, this.renderer.domElement.clientHeight);
      record.haloMaterial.resolution.set(width, height);
      record.outlineMaterial.resolution.set(width, height);
    }
  }
  detachGizmo() {
    this.transformControls.detach();
    this.selectionTransform.clear();
    this._syncGizmoVisibility();
  }
  setGizmoMode(mode) {
    this.transformControls.setMode(mode);
  }
  setGizmoSpace(space) {
    this.transformControls.setSpace(space);
  }

  // ─── CAMERA VIEWS (ARCHICAD MODE) ──────────────────────────
  _cameraViewPreset(view) {
    const d = 12;
    const positions = {
      iso:        [6, 4.5, 7.5],
      cavalier:   [0, 0, d],
      top:        [0, d, 0],
      bottom:     [0, -d, 0],
      front:      [0, 0, d],
      back:       [0, 0, -d],
      left:       [-d, 0, 0],
      right:      [d, 0, 0],
      topFront:   [0, d * 0.75, d * 0.75],
      topRight:   [d * 0.75, d * 0.75, 0],
      topLeft:    [-d * 0.75, d * 0.75, 0],
      topBack:    [0, d * 0.75, -d * 0.75],
      frontRight: [d * 0.75, d * 0.25, d * 0.75],
      frontLeft:  [-d * 0.75, d * 0.25, d * 0.75],
      backRight:  [d * 0.75, d * 0.25, -d * 0.75],
      backLeft:   [-d * 0.75, d * 0.25, -d * 0.75],
    };
    return positions[view] || positions.iso;
  }

  _cameraUpForView(view) {
    if (view === 'top') return new THREE.Vector3(0, 0, -1);
    if (view === 'bottom') return new THREE.Vector3(0, 0, 1);
    return new THREE.Vector3(0, 1, 0);
  }

  _notifyCameraViewChanged() {
    this._refreshTechnicalView();
    document.dispatchEvent(new Event('camera-view-changed'));
  }

  _usesTechnicalLayerView() {
    return ['top', 'bottom', 'front', 'back', 'left', 'right'].includes(this.activeView);
  }

  _technicalLayerColor(obj, child = null) {
    const subtype = String(obj.params?.subtype || '').toLowerCase();
    const paletteIndex = this.objects.filter(candidate => candidate.type === obj.type
      && String(candidate.params?.subtype || '').toLowerCase() === subtype).indexOf(obj);
    const pick = colors => colors[Math.max(0, paletteIndex) % colors.length];

    if (obj.params?.materialKind === 'concrete' || subtype === 'concrete') return '#9da49f';
    if (obj.type === 'profile') return pick(['#638da3', '#507d94', '#789bad', '#466d83']);
    if (obj.type === 'detail-part') return pick(['#4d988d', '#72aa9d', '#3f837d']);
    if (obj.type === 'weld') return '#d86f4a';
    if (obj.type === 'fastener') {
      const role = child?.userData?.componentRole || '';
      if (role === 'thread' || role === 'shank' || role === 'anchor-shank') return '#687b86';
      if (role.includes('washer')) return '#d6b765';
      return '#c68a3c';
    }
    if (obj.type === 'plate') {
      if (subtype === 'neoprene') return '#c6a54e';
      if (subtype.includes('cleat') || subtype.includes('slotted')) return pick(['#d49a55', '#bd8050']);
      if (subtype.includes('support') || subtype.includes('bearing')) return pick(['#4f9b8c', '#70aa9c']);
      if (subtype.includes('concrete')) return '#9da49f';
      return pick(['#d5a85a', '#c8914b', '#e1bb73', '#b87e42']);
    }
    return pick(['#638da3', '#d5a85a', '#4d988d', '#9da49f']);
  }

  _refreshTechnicalView() {
    const enabled = this._usesTechnicalLayerView();
    const wasEnabled = Boolean(this._elevationOutlineGroup?.visible);
    if (enabled === wasEnabled) return;
    for (const obj of this.objects) this._applyVisualModeToObject(obj);
    this._rebuildElevationOutlines(enabled);
  }

  _rebuildElevationOutlines(enabled = this._usesTechnicalLayerView()) {
    const group = this._elevationOutlineGroup;
    if (!group) return;
    group.visible = enabled;
    for (const line of group.children) line.geometry?.dispose();
    group.clear();
    this._elevationOutlineSources.length = 0;
    if (!enabled) return;

    const stroke = this._dark ? 0x203848 : 0x263b49;
    this._elevationOutlineMaterial.color.setHex(stroke);
    this._elevationOutlineMaterial.resolution.set(
      Math.max(1, this.renderer.domElement.clientWidth),
      Math.max(1, this.renderer.domElement.clientHeight),
    );

    for (const obj of this.objects) {
      if (!obj.mesh || obj.mesh.visible === false) continue;
      obj.mesh.updateMatrixWorld(true);
      obj.mesh.traverse(source => {
        if (!source.isMesh || !source.visible || !source.geometry?.attributes?.position) return;
        const edges = new THREE.EdgesGeometry(source.geometry, 24);
        const positions = edges.attributes.position?.array;
        if (!positions || positions.length < 6) { edges.dispose(); return; }
        const geometry = new LineSegmentsGeometry();
        geometry.setPositions(Array.from(positions));
        edges.dispose();
        const line = new LineSegments2(geometry, this._elevationOutlineMaterial);
        line.name = `Contorno técnico · ${obj.designation || obj.type}`;
        line.matrixAutoUpdate = false;
        line.matrix.copy(source.matrixWorld);
        line.matrixWorldNeedsUpdate = true;
        line.renderOrder = 18;
        line.frustumCulled = false;
        line.raycast = () => {};
        group.add(line);
        this._elevationOutlineSources.push({ source, line });
      });
    }
  }

  _syncElevationOutlineMatrices() {
    if (!this._elevationOutlineGroup?.visible) return;
    for (const { source, line } of this._elevationOutlineSources) {
      if (!source.parent) { line.visible = false; continue; }
      let visible = true;
      for (let node = source; node; node = node.parent) {
        if (!node.visible) { visible = false; break; }
      }
      line.visible = visible;
      if (!visible) continue;
      source.updateWorldMatrix(true, false);
      line.matrix.copy(source.matrixWorld);
      line.matrixWorldNeedsUpdate = true;
    }
  }

  setCameraView(view, { fit = true, padding = 1.2 } = {}) {
    this.cancelCameraMotion();
    if (this.sectionViews?.active && !this.sectionViews.changingCamera) this.sectionViews.close();
    const pos = this._cameraViewPreset(view);
    const target = new THREE.Vector3(0, 0, 0);
    const isOrthoView = ['top','bottom','front','back','left','right','cavalier'].includes(view);

    if (!isOrthoView) {
      this._cameraMode = 'perspective';
      this.camera = this.perspCamera;
      this.orbitControls.enableRotate = true;
    } else {
      this._cameraMode = 'ortho';
      this.camera = view === 'cavalier' ? this.cavalierCamera : this.orthoCamera;
      this.orbitControls.enableRotate = false;
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(...pos);
    this.camera.up.copy(this._cameraUpForView(view));
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld(true);
    this._onResize();
    this.orbitControls.object = this.camera;
    this.orbitControls.target.copy(target);
    const damping = this.orbitControls.enableDamping;
    this.orbitControls.enableDamping = false;
    this.orbitControls.update();
    this.orbitControls.enableDamping = damping;
    this.activeView = view;

    this.transformControls.camera = this.camera;
    if (fit && this.objects.length) {
      this.fitAll(padding);
      this._scheduleViewFit(view, padding);
    }
    this._updateZoomLabel();
    const context=document.querySelector('.header-view-context');
    if(context) context.textContent=view === 'cavalier' ? '· CABALLERA 45° · 1:1' : `· VISTA: ${{iso:'3D GENERAL',top:'PLANTA',front:'ALZADO NORTE',back:'ALZADO SUR',left:'ALZADO OESTE',right:'ALZADO ESTE'}[view] || view.toUpperCase()}`;
    this._notifyCameraViewChanged();
  }

  /** Smooth animated transition between camera views. */
  animateCameraTo(view, duration = 450) {
    this.cancelCameraMotion();
    if (this.sectionViews?.active && !this.sectionViews.changingCamera) this.sectionViews.close();
    const endPos = new THREE.Vector3(...this._cameraViewPreset(view));
    const endTarget = new THREE.Vector3(0, 0, 0);
    const isOrthoView = ['top','bottom','front','back','left','right','cavalier'].includes(view);

    // If switching camera mode, swap first then animate on the destination camera
    const wasPersp = this._cameraMode === 'perspective';
    const willPersp = !isOrthoView;
    if (wasPersp !== willPersp) {
      // Carry current view to new camera so animation starts at the right place
      const sourceCamera = this.camera;
      const startWorld = sourceCamera.position.clone();
      const startTarget = this.orbitControls.target.clone();
      const startQuaternion = sourceCamera.quaternion.clone();
      const startUp = sourceCamera.up.clone();
      if (willPersp) {
        this._cameraMode = 'perspective';
        this.camera = this.perspCamera;
        this.orbitControls.enableRotate = true;
      } else {
        this._cameraMode = 'ortho';
        this.camera = this.orthoCamera;
        this.orbitControls.enableRotate = false;
        this.camera.zoom = 1;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(startWorld);
      this.camera.quaternion.copy(startQuaternion);
      this.camera.up.copy(startUp);
      this.camera.lookAt(startTarget);
      this.orbitControls.object = this.camera;
      this.orbitControls.target.copy(startTarget);
      this.transformControls.camera = this.camera;
    }

    const startPos = this.camera.position.clone();
    const startTarget = this.orbitControls.target.clone();
    const startUp = this.camera.up.clone();
    const endUp = this._cameraUpForView(view);
    const t0 = performance.now();
    const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const step = () => {
      const now = performance.now();
      const k = Math.min(1, (now - t0) / duration);
      const e = ease(k);
      this.camera.position.lerpVectors(startPos, endPos, e);
      this.orbitControls.target.lerpVectors(startTarget, endTarget, e);
      this.camera.up.lerpVectors(startUp, endUp, e).normalize();
      this.orbitControls.update();
      if (k < 1) {
        this._cameraAnim = requestAnimationFrame(step);
      } else {
        this.camera.up.copy(endUp);
        this.camera.position.copy(endPos);
        this.orbitControls.target.copy(endTarget);
        this.orbitControls.update();
        this.activeView = view;
        this._cameraAnim = null;
        if (this.objects.length) {
          this._onResize();
          this.fitAll(1.2);
          this._scheduleViewFit(view, 1.2);
        }
        this._updateZoomLabel();
        this._notifyCameraViewChanged();
      }
    };
    step();
  }

  /** Fit whole scene in view (Home / F key). */
  _orthographicBounds(box) {
    this.camera.updateMatrixWorld(true);
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let mask = 0; mask < 8; mask += 1) {
      const world = new THREE.Vector3(
        mask & 1 ? box.max.x : box.min.x,
        mask & 2 ? box.max.y : box.min.y,
        mask & 4 ? box.max.z : box.min.z,
      ).applyMatrix4(this.camera.matrixWorldInverse);
      if (this.camera instanceof CavalierCamera) { world.x -= Math.SQRT1_2 * world.z; world.y -= Math.SQRT1_2 * world.z; }
      min.min(world); max.max(world);
    }
    return { width: max.x - min.x, height: max.y - min.y };
  }

  _orthographicZoomToBounds(box, padding = 1.2) {
    const projected = this._orthographicBounds(box);
    const aspect = Math.max(0.1, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    const zoomY = this._baseFrustumSize / Math.max(0.01, projected.height);
    const zoomX = this._baseFrustumSize * aspect / Math.max(0.01, projected.width);
    return Math.min(zoomX, zoomY) / Math.max(1, padding);
  }

  _scheduleViewFit(view, padding = 1.2) {
    if (this._viewFitFrame != null) cancelAnimationFrame(this._viewFitFrame);
    this._viewFitFrame = requestAnimationFrame(() => {
      this._viewFitFrame = null;
      if (this.activeView !== view || !this.objects.length) return;
      this._onResize();
      this.fitAll(padding);
    });
  }

  fitAll(padding = 1.2) {
    this.cancelCameraMotion();
    if (!this.objects.length || this.container?.clientWidth < 2 || this.container?.clientHeight < 2) return;
    if (this.container) this._onResize();
    const box = new THREE.Box3();
    this.objects.forEach(({ mesh }) => {
      if (!mesh) return;
      mesh.updateWorldMatrix(true, true);
      const ancestorsVisible = (() => {
        for (let parent = mesh.parent; parent; parent = parent.parent) {
          if (!parent.visible) return false;
        }
        return true;
      })();
      if (!ancestorsVisible) return;
      const addVisibleGeometry = node => {
        if (!node.visible) return;
        if ((node.isMesh || node.isLine || node.isPoints) && node.geometry) {
          const localBounds = node.isInstancedMesh ? node.boundingBox : node.geometry.boundingBox;
          if (node.isInstancedMesh && !localBounds) node.computeBoundingBox();
          if (!node.isInstancedMesh && !node.geometry.boundingBox) node.geometry.computeBoundingBox();
          const bounds = node.isInstancedMesh ? node.boundingBox : node.geometry.boundingBox;
          if (bounds && !bounds.isEmpty()) box.union(bounds.clone().applyMatrix4(node.matrixWorld));
        }
        node.children.forEach(addVisibleGeometry);
      };
      addVisibleGeometry(mesh);
    });
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const dir = this.camera.position.clone().sub(this.orbitControls.target).normalize();
    if (dir.lengthSq() < 1e-6) dir.set(1, 0.7, 1).normalize();
    this.orbitControls.target.copy(center);
    if (this._cameraMode === 'perspective') {
      const halfVertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * this.camera.aspect);
      const distance = size / 2 / Math.sin(Math.min(halfVertical, halfHorizontal)) * padding;
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(center).addScaledVector(dir, Math.max(this.orbitControls.minDistance, distance));
    } else {
      const direction = this.camera.getWorldDirection(new THREE.Vector3()).negate();
      if (!direction.lengthSq()) direction.set(1, 1, 1).normalize();
      this.camera.position.copy(center).addScaledVector(direction, 10);
      if (this.camera instanceof CavalierCamera) this.camera.shearDepth=10;
      this.camera.zoom = this._orthographicZoomToBounds(box, padding);
      this.camera.updateProjectionMatrix();
      this._updateZoomLabel();
    }
    this.orbitControls.update();
    this._updateZoomLabel();
  }

  cancelCameraMotion() {
    for (const key of ['_cameraAnim', '_focusAnimFrame', '_viewFitFrame']) {
      if (this[key] != null) cancelAnimationFrame(this[key]);
      this[key] = null;
    }
  }

  /** Return current camera orientation as quaternion (used by NavigationCube). */
  getCameraQuaternion() {
    return this.camera.quaternion.clone();
  }

  focusOnObject(bimObj, { animate = true, padding = 1.35, duration = 260, targetPoint = null, minDistance = 0, maxZoom = 500 } = {}) {
    if (!bimObj?.mesh) return;
    const box = new THREE.Box3().setFromObject(bimObj.mesh);
    const center = targetPoint?.clone?.() || box.getCenter(new THREE.Vector3());
    const size = Math.max(0.01, box.getSize(new THREE.Vector3()).length());
    const startTarget = this.orbitControls.target.clone();
    const direction = this.camera.position.clone().sub(startTarget).normalize();
    if (direction.lengthSq() < 1e-8) direction.set(1, 0.7, 1).normalize();
    let endPosition;
    let endZoom = null;

    if (this._cameraMode === 'perspective') {
      const radius = size / 2;
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const distance = Math.max(minDistance, this.orbitControls.minDistance, radius / Math.sin(halfFov) * padding);
      endPosition = center.clone().addScaledVector(direction, distance);
    } else {
      const distance = Math.max(1, this.camera.position.distanceTo(startTarget));
      endPosition = center.clone().addScaledVector(direction, distance);
      endZoom = THREE.MathUtils.clamp(this._orthographicZoomToBounds(box, padding), 0.05, maxZoom);
    }

    if (animate && !document.documentElement.classList.contains('reduced-motion')) {
      this._animateFocusTo(endPosition, center, endZoom, duration);
    } else {
      this.camera.position.copy(endPosition);
      this.orbitControls.target.copy(center);
      if (endZoom !== null) this.camera.zoom = endZoom;
      this.camera.updateProjectionMatrix();
      this.orbitControls.update();
      this._updateZoomLabel();
    }
  }

  _animateFocusTo(endPosition, endTarget, endZoom, duration) {
    if (this._focusAnimFrame) cancelAnimationFrame(this._focusAnimFrame);
    if (this._cameraAnim) {
      cancelAnimationFrame(this._cameraAnim);
      this._cameraAnim = null;
    }
    const startPosition = this.camera.position.clone();
    const startTarget = this.orbitControls.target.clone();
    const startZoom = this.camera.zoom;
    const startTime = performance.now();
    const step = now => {
      const linear = THREE.MathUtils.clamp((now - startTime) / Math.max(1, duration), 0, 1);
      const eased = linear * linear * (3 - 2 * linear);
      this.camera.position.lerpVectors(startPosition, endPosition, eased);
      this.orbitControls.target.lerpVectors(startTarget, endTarget, eased);
      if (endZoom !== null) {
        this.camera.zoom = THREE.MathUtils.lerp(startZoom, endZoom, eased);
        this.camera.updateProjectionMatrix();
      }
      this.orbitControls.update();
      if (linear < 1) this._focusAnimFrame = requestAnimationFrame(step);
      else {
        this.camera.position.copy(endPosition);
        this.orbitControls.target.copy(endTarget);
        if (endZoom !== null) {
          this.camera.zoom = endZoom;
          this.camera.updateProjectionMatrix();
        }
        this._focusAnimFrame = null;
        this._updateZoomLabel();
      }
    };
    this._focusAnimFrame = requestAnimationFrame(step);
  }

  // ─── ZOOM WIDGET ─────────────────────────────────────────────
  _initZoomWidget() {
    this._zwLabel = document.getElementById('zw-label');
    const btnIn = document.getElementById('zw-in');
    const btnOut = document.getElementById('zw-out');

    if (btnIn) btnIn.addEventListener('click', () => this.stepZoom(1.2));
    if (btnOut) btnOut.addEventListener('click', () => this.stepZoom(1/1.2));
    if (this._zwLabel) {
      this._zwLabel.addEventListener('dblclick', () => this.resetZoom());
    }

    // Escuchar cambios de zoom del OrbitControls (rueda ratón)
    this.orbitControls.addEventListener('change', () => this._updateZoomLabel());
  }

  _updateZoomLabel() {
    if (!this._zwLabel) return;
    let pct = 100;
    if (this._cameraMode === 'perspective') {
      // Aproximación del % de zoom basado en la distancia al target
      const dist = this.camera.position.distanceTo(this.orbitControls.target);
      pct = Math.round((10 / Math.max(0.1, dist)) * 100);
    } else {
      pct = Math.round(this.camera.zoom * 100);
    }
    this._zwLabel.textContent = `${pct}%`;
  }

  stepZoom(factor) {
    if (this._cameraMode === 'perspective') {
      // Acercar la cámara moviéndola hacia el target
      const target = this.orbitControls.target;
      const vec = new THREE.Vector3().subVectors(this.camera.position, target);
      vec.multiplyScalar(1 / factor);
      this.camera.position.copy(target).add(vec);
    } else {
      this.camera.zoom *= factor;
      this.camera.updateProjectionMatrix();
    }
    this.orbitControls.update();
    this._updateZoomLabel();
  }

  resetZoom() {
    if (this._cameraMode === 'perspective') {
      this.camera.position.set(8, 6, 10);
      this.orbitControls.target.set(0, 0, 0);
    } else {
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      const direction = this.camera.position.clone().sub(this.orbitControls.target).normalize();
      if (!direction.lengthSq()) direction.set(1, 1, 1).normalize();
      this.orbitControls.target.set(0, 0, 0);
      this.camera.position.copy(this.orbitControls.target).addScaledVector(direction, 10);
    }
    this.orbitControls.update();
    this._updateZoomLabel();
  }

  /** Switch to parallel projection while retaining the current camera direction and target. */
  useOrthographicProjection() {
    if (this._cameraMode === 'ortho') return;
    const target = this.orbitControls.target.clone();
    const position = this.camera.position.clone();
    const quaternion = this.camera.quaternion.clone();
    const up = this.camera.up.clone();
    const distance = Math.max(0.01, position.distanceTo(target));
    const perspective = this.camera;
    const verticalSpan = 2 * distance * Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2));

    this._cameraMode = 'ortho';
    this.camera = this.orthoCamera;
    this.camera.position.copy(position);
    this.camera.quaternion.copy(quaternion);
    this.camera.up.copy(up);
    this.camera.zoom = this._baseFrustumSize / Math.max(0.01, verticalSpan);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.orbitControls.object = this.camera;
    this.orbitControls.target.copy(target);
    this.orbitControls.enableRotate = true;
    this.orbitControls.update();
    this.transformControls.camera = this.camera;
    this.activeView = 'orthographic-current';
    this.gridManager?.updateForCamera(this.camera, this.renderer.domElement.clientHeight, target);
    this._updateZoomLabel();
    this._notifyCameraViewChanged();
  }

  // ─── THEME ───────────────────────────────────────────────────
  setTheme(dark) {
    this._dark = dark;
    if (dark) {
      this.scene.background = new THREE.Color(0x12263a);
      this.hemiLight.color.set(0xf4f7fa);
      this.hemiLight.groundColor.set(0x667580);
      this.ambientLight.color.set(0xffffff);
      this.ambientLight.intensity = 0.82;
    } else {
      this.scene.background = new THREE.Color(0xf1f4f6);
      this.hemiLight.color.set(0xffffff);
      this.hemiLight.groundColor.set(0xb8c2c9);
      this.ambientLight.color.set(0xffffff);
      this.ambientLight.intensity = 0.96;
    }
  }

  /** Keep a compact, consistent manipulator at every camera zoom. */
  _updateGizmoSize() {
    if (!this.transformControls || !this.transformControls.object) return;
    this.transformControls.setSize(1.0);
  }

  // ─── RESIZE ──────────────────────────────────────────────────
  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    
    const aspect = w / h;
    
    // Update Persp
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();

    // Update Ortho
    this.orthoCamera.left = this._baseFrustumSize * aspect / -2;
    this.orthoCamera.right = this._baseFrustumSize * aspect / 2;
    this.orthoCamera.top = this._baseFrustumSize / 2;
    this.orthoCamera.bottom = this._baseFrustumSize / -2;
    this.orthoCamera.updateProjectionMatrix();

    Object.assign(this.cavalierCamera, {left:this.orthoCamera.left, right:this.orthoCamera.right, top:this.orthoCamera.top, bottom:this.orthoCamera.bottom});
    this.cavalierCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this._elevationOutlineMaterial?.resolution.set(w, h);
  }

  // ─── LOOP ────────────────────────────────────────────────────
  _animate() {
    requestAnimationFrame(this._animate);
    if (document.hidden) {
      this._resetFrameStats();
      return;
    }
    this.orbitControls.update();
    if (this.camera instanceof CavalierCamera) {
      this.camera.shearDepth=this.camera.position.distanceTo(this.orbitControls.target);
      this.camera.updateProjectionMatrix();
    }
    this._updateGizmoSize();
    this.profileAxes.update();
    this._updateWeldCallouts();
    this._syncSelectionHighlightMatrices();
    this._syncElevationOutlineMatrices();
    this.fitKeyShadow(this.camera, this.orbitControls.target);
    this.renderer.render(this.scene, this.camera);
    this.measureTool?.updateLabels();
    if (!document.hasFocus()) {
      this._resetFrameStats();
      return;
    }
    this._fpsFrames = (this._fpsFrames || 0) + 1;
    const now = performance.now();
    if (!this._fpsT0) this._fpsT0 = now;
    if (now - this._fpsT0 >= 500) {
      this.fps = Math.round((this._fpsFrames * 1000) / (now - this._fpsT0));
      this._fpsFrames = 0;
      this._fpsT0 = now;
    }
  }

  /** Subtle architectural ISO weld callout pills ("△ a5 · 140") floating unobtrusively near visible welds. */
  _updateWeldCallouts() {
    if (!this.container || typeof document === 'undefined') return;
    const welds = this.objects.filter(o => o?.type === 'weld' && o.mesh && o.mesh.visible !== false);
    if (!welds.length) {
      if (this._weldCalloutNodes?.size) {
        this._weldCalloutLayer.replaceChildren();
        this._weldCalloutNodes.clear();
      }
      return;
    }
    if (!this._weldCalloutLayer) {
      this._weldCalloutLayer = document.createElement('div');
      this._weldCalloutLayer.className = 'weld-callout-layer';
      this.container.appendChild(this._weldCalloutLayer);
      this._weldCalloutNodes = new Map();
    }
    const activeIds = new Set(welds.map(w => w.id));
    for (const [id, node] of this._weldCalloutNodes.entries()) {
      if (!activeIds.has(id)) {
        node.remove();
        this._weldCalloutNodes.delete(id);
      }
    }
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    const contRect = this.container.getBoundingClientRect();
    const ox = canvasRect.left - contRect.left;
    const oy = canvasRect.top - contRect.top;
    const w = canvasRect.width;
    const h = canvasRect.height;
    if (!w || !h) return;

    for (const weld of welds) {
      let el = this._weldCalloutNodes.get(weld.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'weld-callout-tag';
        this._weldCalloutLayer.appendChild(el);
        this._weldCalloutNodes.set(weld.id, el);
      }
      const mid = new THREE.Vector3().addVectors(weld.pointA, weld.pointB).multiplyScalar(0.5);
      const proj = mid.clone().project(this.camera);
      const inFront = proj.z >= -1 && proj.z <= 1;
      const sx = ox + (proj.x + 1) * w / 2;
      const sy = oy + (1 - proj.y) * h / 2;
      if (!inFront || sx < ox + 8 || sx > ox + w - 8 || sy < oy + 8 || sy > oy + h - 8) {
        el.style.display = 'none';
        continue;
      }
      const aMm = Math.round((weld.params?.radius || 0.005) * 1000);
      const lenMm = Math.round((weld.getLength?.() || weld.pointA.distanceTo(weld.pointB)) * 1000);
      const sym = weld.params?.fillet === false ? '＝' : '△';
      const label = weld.params?.fillet === false ? `${sym} ${lenMm}` : `${sym} a${aMm} · ${lenMm}`;
      if (el.textContent !== label) el.textContent = label;
      el.classList.toggle('is-selected', Boolean(weld._isSelected || this._hoveredObj === weld));
      el.style.display = 'inline-flex';
      el.style.left = `${sx.toFixed(1)}px`;
      el.style.top = `${(sy - 14).toFixed(1)}px`;
    }
  }
}
