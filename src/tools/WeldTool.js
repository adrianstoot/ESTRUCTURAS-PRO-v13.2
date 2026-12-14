import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { isWeldBody, WeldJoints } from '../core/WeldJoints.js';
import { Weld } from '../entities/Weld.js';

const SPARK_COUNT = 32;
const ARC_LIGHT_INTENSITY = .06;
const ARC_LIGHT_RANGE = .16;
const MM_FORMAT = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const formatMm = metres => `${MM_FORMAT.format(metres * 1000)} mm`;

function createAnchorMaterial(size = 15) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: { pointSize: { value: size } },
    vertexShader: `
      attribute vec3 color;
      uniform float pointSize;
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = pointSize;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float radius = length(gl_PointCoord - vec2(0.5));
        if (radius > 0.5) discard;
        vec3 color = radius > 0.405 ? vec3(0.025, 0.055, 0.075)
          : radius > 0.305 ? vec3(0.96, 0.99, 1.0) : vColor;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  material.toneMapped = false;
  return material;
}

/**
 * Surface-aware two-click weld tool.
 * - Restricts both clicks to one exposed seam between two pieces.
 * - Fixed, non-selectable pointer and 3D live preview.
 * - Short-lived molten glow, point light and GPU particle sparks.
 * - Escape or right click cancels the current bead.
 */
export class WeldTool {
  constructor(sceneManager, snapManager, onWeldCreated) {
    this.sceneManager = sceneManager;
    this.snapManager = snapManager;
    this.onWeldCreated = onWeldCreated;
    this.joints = new WeldJoints(sceneManager, snapManager);
    this.active = false;
    this.radius = 0.005;
    this.pointA = null;
    this.jointSegment = null;
    this.normalA = null;
    this.mode = 'partial';
    this._startStation = null;
    this._endStation = null;
    this._tempMarker = null;
    this._tempLine = null;
    this._tempLineOutline = null;
    this._previewGroup = null;
    this._laserGroup = null;
    this._laserDot = null;
    this._effects = new Set();
    this._effectFrame = null;
    this._previousCursor = '';
    this._hint = null;

    this._onKeyDown = event => {
      if (this.active && event.key === 'Escape') this.cancel();
    };
    this._onContextMenu = event => {
      if (!this.active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.cancel();
    };
    this._onPointerLeave = () => {
      this._hidePointerVisuals();
    };
    if (typeof window !== 'undefined') window.addEventListener('keydown', this._onKeyDown);
    this.sceneManager.renderer?.domElement?.addEventListener(
      'contextmenu', this._onContextMenu, true,
    );
    this.sceneManager.renderer?.domElement?.addEventListener('pointerleave', this._onPointerLeave);
  }

  setActive(active) {
    const next = !!active;
    if (next === this.active) return;
    this.active = next;
    if (next) this.mode = 'partial';
    this.sceneManager.setGizmoSuppressed?.(next);
    const canvas = this.sceneManager.renderer?.domElement;
    if (canvas) {
      if (next) {
        this._previousCursor = canvas.style.cursor;
        canvas.style.cursor = 'crosshair';
      } else {
        canvas.style.cursor = this._previousCursor;
      }
    }
    this._setHint(next ? this._readyHint() : '');
    if (!next) {
      this._resetPending();
      for (const effect of [...this._effects]) this._removeEffect(effect);
    }
  }

  handleClick(event) {
    if (!this.active || (event?.button != null && event.button !== 0)) return null;
    const endpoint = this._pickEndpoint(event);
    if (!endpoint) {
      this._hidePointerVisuals();
      this._showPickIssue();
      return null;
    }

    if (this.mode === 'full' || event.shiftKey) {
      const segment = this.jointSegment = endpoint.segment;
      const { points, path } = this._wholeSeam(endpoint);
      return this._createWeld(points[0].point, points.at(-1).point, points[0].normal, points.at(-1).normal, path, segment.length);
    }

    if (!this.pointA) {
      this.pointA = endpoint.point.clone();
      this.normalA = endpoint.normal?.clone() || null;
      this.jointSegment = endpoint.segment;
      this._startStation = endpoint.station;
      this._endStation = endpoint.station;
      this.snapManager?.setReferencePoint?.(this.pointA);
      this._showTempMarker(this.pointA);
      this._showEndpoint(endpoint, event);
      return this.pointA.clone();
    }

    const position = this._followStation(endpoint);
    const path = this._partialPath(endpoint, position);
    return this._createWeld(this.pointA, endpoint.point, this.normalA, endpoint.normal, path, Math.abs(position - this._startStation));
  }

  handleMouseMove(event) {
    if (!this.active) return;
    const endpoint = this._pickEndpoint(event);
    if (!endpoint) {
      this._hidePointerVisuals();
      this._showPickIssue();
      return;
    }
    this._showEndpoint(endpoint, event);
  }

  _showEndpoint(endpoint, event) {
    const complete = this.mode === 'full' || event.shiftKey;
    const aMm = Math.round(this.radius * 1000);
    const seam = endpoint.segment.polyline.map(node => node.point);
    const jointType = endpoint.segment.fillet ? 'Junta en ángulo' : 'Junta a tope';
    this._updateLaser(endpoint.point);
    if (complete) {
      this._updatePreview(seam, seam);
      this._showPointerLabel(endpoint.point, 'Junta completa', `L = ${formatMm(endpoint.segment.length)}`);
      this._setHint(`${jointType} · clic para soldar toda la junta.`);
      return;
    }
    if (this.pointA) {
      const position = this._followStation(endpoint);
      const path = this._partialPath(endpoint, position);
      const length = Math.abs(position - this._startStation);
      const short = length * 1000 < Math.max(30, 6 * aMm);
      const points = path?.map(node => new THREE.Vector3().fromArray(node.point)) || [this.pointA, endpoint.point];
      this._updatePreview(seam, points);
      this._showPointerLabel(endpoint.point, 'Fin', `L = ${formatMm(length)}`);
      this._setHint('Inicio fijado · clic para confirmar el final · Esc cancela el inicio.', short);
      return;
    }
    this._updatePreview(seam);
    this._showPointerLabel(endpoint.point, 'Inicio', `${formatMm(endpoint.station)} / ${formatMm(endpoint.segment.length)}`);
    this._setHint(`${jointType} · clic para fijar el inicio · Mayús + clic para soldar completa.`);
  }

  _readyHint() {
    return this.mode === 'full'
      ? 'Acerca el cursor al contacto y haz clic para soldar la junta completa.'
      : 'Acerca el cursor al contacto. Marca el punto de inicio y después el final.';
  }

  _showPickIssue() {
    if (this.joints.lastIssue === 'changed') {
      this._resetPending();
      this._setHint('La junta ha cambiado. Marca un nuevo inicio.', true);
    } else if (this.pointA) {
      this._setHint('Marca el final sobre la misma junta · Esc cancela.', true);
    } else if (this.joints.lastIssue === 'penetration') {
      this._setHint('Piezas coincidentes: selecciona otros dos elementos para soldar.', true);
    } else if (this._surfaceOwner && !isWeldBody(this._surfaceOwner)) {
      this._setHint('Esta pieza no admite soldadura de acero.', true);
    } else if (this._surfaceOwner) {
      this._setHint('Cara visible sin junta. Busca el encuentro entre dos piezas.', true);
    } else {
      this._setHint('Sin junta visible. Acerca el cursor al encuentro o gira el modelo.', true);
    }
  }

  _setHint(message, warning = false) {
    const container = this.sceneManager.container;
    if (!container || typeof document === 'undefined') return;
    if (!this._hint) {
      this._hint = document.createElement('div');
      this._hint.className = 'weld-tool-hint';
      this._hint.setAttribute('role', 'status');
      this._hint.setAttribute('aria-live', 'polite');
      container.appendChild(this._hint);
    }
    if (!this._throatBar) {
      this._throatBar = document.createElement('div');
      this._throatBar.className = 'weld-throat-bar';
      this._throatBar.setAttribute('aria-label', 'Opciones de soldadura');
      this._throatBar.innerHTML = `
        <div class="weld-mode-options" role="group" aria-label="Tipo de cordón">
          <button type="button" data-weld-mode="partial" aria-pressed="true" class="active">Tramo</button>
          <button type="button" data-weld-mode="full" aria-pressed="false">Completa</button>
        </div>
        <div class="weld-size-options" role="group" aria-label="Garganta">
          <span>Garganta</span>
          ${[3, 4, 5, 6, 8].map(v => `<button type="button" data-throat="${v}" aria-pressed="false">${v} mm</button>`).join('')}
        </div>`;
      this._throatBar.addEventListener('click', e => {
        const mode = e.target.closest('[data-weld-mode]')?.dataset.weldMode;
        const throat = e.target.closest('[data-throat]')?.dataset.throat;
        e.stopPropagation();
        if (mode && mode !== this.mode) {
          this.mode = mode;
          this._resetPending();
        }
        if (throat) this.radius = Number(throat) / 1000;
        this._setHint(this.pointA ? 'Inicio fijado · clic para confirmar el final.' : this._readyHint());
      });
      container.appendChild(this._throatBar);
    }
    for (const button of this._throatBar.querySelectorAll('button')) {
      const active = button.dataset.weldMode === this.mode || Number(button.dataset.throat) === Math.round(this.radius * 1000);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this._throatBar.hidden = !this.active;
    this._hint.hidden = !message;
    this._hint.classList.toggle('is-warning', warning);
    if (this._hint.textContent !== message) this._hint.textContent = message;
  }

  cancel() {
    const hadPending = !!this.pointA;
    this._resetPending();
    this._setHint(this.active ? this._readyHint() : '');
    const canvas = this.sceneManager.renderer?.domElement;
    if (hadPending && canvas && typeof CustomEvent !== 'undefined') {
      canvas.dispatchEvent(new CustomEvent('weld-cancel', { bubbles: true }));
    }
    return hadPending;
  }

  _pickEndpoint(event) {
    const rect = this.sceneManager.renderer?.domElement?.getBoundingClientRect();
    if (!event || !this.snapManager || !rect?.width || !rect.height) return null;
    this.snapManager.preparePointer(event);
    this._surfaceOwner = this._raycastSurface(event);
    return this.joints.pickNear(this._surfaceOwner, this.jointSegment, { radiusPx: this.pointA ? 28 : 23 });
  }

  _createWeld(a, b, normalA, normalB, path, length) {
    if (length < .00001) {
      this._setHint('El final coincide con el inicio. Marca otro punto de la junta.', true);
      return null;
    }
    const { owner, neighbour, fillet, includedAngleDeg } = this.jointSegment;
    const joint = Weld.captureJoint(owner, neighbour);
    if (!joint) return null;
    if (Number.isFinite(includedAngleDeg)) joint.includedAngleDeg = includedAngleDeg;
    const boundA = this._makeBinding(owner, a);
    const boundB = this._makeBinding(neighbour, b);
    const inverse = owner.mesh.matrixWorld.clone().invert();
    if (normalA) boundA.localNormal = normalA.clone().transformDirection(inverse).toArray();
    if (path) boundA.localPath = path.map(node => ({
      point: owner.mesh.worldToLocal(new THREE.Vector3().fromArray(node.point)).toArray(),
      normal: new THREE.Vector3().fromArray(node.normal).transformDirection(inverse).toArray(),
    }));
    const weld = new Weld(a, b, this.radius, {
      a: boundA,
      b: boundB,
      normal: (normalA || normalB)?.toArray(), fillet, path, joint,
    });
    this.sceneManager.addObject(weld);
    weld.setHeat(1);
    const normal = new THREE.Vector3();
    if (normalA) normal.add(normalA);
    if (normalB) normal.add(normalB);
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0);
    else normal.normalize();
    this._emitSparks(weld, a, normal);
    if (this.onWeldCreated) this.onWeldCreated(weld);

    const canvas = this.sceneManager.renderer?.domElement;
    if (canvas && typeof CustomEvent !== 'undefined') {
      canvas.dispatchEvent(new CustomEvent('weld-created', {
        detail: { weldId: weld.id, length: weld.getLength() },
        bubbles: true,
      }));
    }
    this._resetPending();
    this._setHint(`Cordón creado · ${formatMm(weld.getLength())} · marca otra junta para continuar.`);
    return weld;
  }

  _followStation(endpoint) {
    let position = endpoint.station;
    if (endpoint.segment.closed) {
      const length = endpoint.segment.length;
      position += Math.round((this._endStation - position) / length) * length;
      position = THREE.MathUtils.clamp(position, this._startStation - length, this._startStation + length);
    }
    this._endStation = position;
    return position;
  }

  _wholeSeam(endpoint) {
    const segment = endpoint.segment;
    let points;
    if (segment.closed) {
      points = this._nodesBetween(segment, endpoint, endpoint, endpoint.station, endpoint.station + segment.length);
    } else {
      points = segment.polyline.slice();
      if (endpoint.station > segment.length / 2) points.reverse();
    }
    return { points, path: this._serializePath(points) };
  }

  _partialPath(endpoint, position) {
    const start = { point: this.pointA, normal: this.normalA };
    const points = this._nodesBetween(endpoint.segment, start, endpoint, this._startStation, position);
    return this._serializePath(points);
  }

  _nodesBetween(segment, start, end, startStation, endStation) {
    const lo = Math.min(startStation, endStation);
    const hi = Math.max(startStation, endStation);
    const interior = [];
    const first = segment.closed ? Math.floor(lo / segment.length) : 0;
    const last = segment.closed ? Math.floor(hi / segment.length) : 0;
    for (let turn = first; turn <= last; turn++) {
      // Closed paths repeat their first point as the final point. Count that
      // node only once at each pass through the seam origin.
      for (let i = 0; i < segment.polyline.length - 1; i++) {
        const station = segment.distances[i] + turn * segment.length;
        if (station > lo + 1e-8 && station < hi - 1e-8) interior.push(segment.polyline[i]);
      }
    }
    if (startStation > endStation) interior.reverse();
    return [start, ...interior, end];
  }

  _serializePath(points) {
    if (points.length <= 2) return null;
    return points.map(node => ({ point: node.point.toArray(), normal: node.normal.toArray() }));
  }

  _resetPending() {
    this.pointA = null;
    this.jointSegment = null;
    this.normalA = null;
    this._startStation = null;
    this._endStation = null;
    this.snapManager?.setReferencePoint?.(null);
    this._removeTempMarker();
    this._removePreview();
    this._removeLaser();
    if (this._pointerLabel) this._pointerLabel.hidden = true;
  }

  _makeBinding(bimObject, worldPoint) {
    if (!bimObject?.id || !bimObject.mesh) return null;
    bimObject.mesh.updateWorldMatrix(true, true);
    return {
      objectId: bimObject.id,
      localPoint: bimObject.mesh.worldToLocal(worldPoint.clone()).toArray(),
    };
  }

  _findBIMObjectFromMesh(mesh) {
    let target = mesh;
    while (target && !target.userData?.bimId) target = target.parent;
    const id = target?.userData?.bimId;
    return id ? this.sceneManager.objects.find(item => item.id === id) || null : null;
  }

  _setRayFromEvent(event) {
    const canvas = this.sceneManager.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.sceneManager.setCameraRay(this.sceneManager.raycaster, mouse);
    return this.sceneManager.raycaster.ray;
  }

  _raycastSurface(event) {
    this._setRayFromEvent(event);
    const hits = this.sceneManager.raycaster.intersectObjects(
      this.sceneManager.getSelectableObjects(), true,
    );
    for (const hit of this.sceneManager.visibleSectionHits?.(hits) || hits) {
      if (hit.object.name === 'GroundPlane' || hit.object.name === 'GridSystem') continue;
      if (hit.object.name?.startsWith('__')) continue;
      if (!hit.face) continue;
      const bimObject = this._findBIMObjectFromMesh(hit.object);
      if (!bimObject || bimObject.type === 'weld') continue;
      return bimObject;
    }
    return null;
  }

  _showTempMarker(point) {
    this._removeTempMarker();
    const geometry = new THREE.BufferGeometry().setFromPoints([point]);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute([1, .66, .16], 3));
    const dpr = this.sceneManager.renderer?.getPixelRatio?.() || 1;
    this._tempMarker = new THREE.Points(geometry, createAnchorMaterial(17 * dpr));
    this._tempMarker.name = '__WeldStart';
    this._tempMarker.renderOrder = 956;
    this._tempMarker.frustumCulled = false;
    this.sceneManager.scene.add(this._tempMarker);
  }

  _ensurePreview() {
    if (this._previewGroup) return;
    this._previewGroup = new THREE.Group();
    this._previewGroup.name = '__WeldPreview';

    const trackGeometry = new LineGeometry();
    trackGeometry.setPositions([0, 0, 0, 0, 0, 0]);
    this._seamTrack = new Line2(trackGeometry, new LineMaterial({
      color: 0x117ca5, transparent: true, opacity: .8, depthTest: true, depthWrite: false,
      toneMapped: false, linewidth: 3.5,
    }));
    this._seamTrack.renderOrder = 946;
    this._seamTrack.frustumCulled = false;
    this._previewGroup.add(this._seamTrack);

    const lineGeometry = new LineGeometry();
    lineGeometry.setPositions([0, 0, 0, 0, 0, 0]);
    const outlineMaterial = new LineMaterial({
      color: 0x07121b, transparent: true, opacity: .98, depthTest: true, depthWrite: false,
      toneMapped: false, linewidth: 6,
    });
    this._tempLineOutline = new Line2(lineGeometry, outlineMaterial);
    this._tempLineOutline.renderOrder = 948;
    this._tempLineOutline.frustumCulled = false;
    this._previewGroup.add(this._tempLineOutline);
    const lineMaterial = new LineMaterial({
      color: 0x23d7ff, transparent: true, opacity: 1, depthTest: true, depthWrite: false,
      toneMapped: false, linewidth: 2.5,
    });
    this._tempLine = new Line2(lineGeometry, lineMaterial);
    this._tempLine.renderOrder = 949;
    this._tempLine.frustumCulled = false;
    this._previewGroup.add(this._tempLine);

    this.sceneManager.scene.add(this._previewGroup);
  }

  _updatePreview(seam, trace = null) {
    this._ensurePreview();
    this._previewGroup.visible = true;
    this._seamTrack.geometry.setPositions(this._visiblePreview(seam).flatMap(point => point.toArray()));
    this._tempLine.visible = this._tempLineOutline.visible = !!trace && trace.length > 1;
    if (this._tempLine.visible) {
      this._tempLine.geometry.setPositions(this._visiblePreview(trace).flatMap(point => point.toArray()));
    }
    const rect = this.sceneManager.renderer?.domElement?.getBoundingClientRect();
    if (rect?.width && rect?.height) {
      for (const line of [this._seamTrack, this._tempLine, this._tempLineOutline]) line.material.resolution.set(rect.width, rect.height);
    }
  }

  _visiblePreview(points) {
    const view = this.sceneManager.camera;
    const cameraPosition = view.getWorldPosition(new THREE.Vector3());
    const backwards = view.getWorldDirection(new THREE.Vector3()).negate();
    const height = this.snapManager._rect?.height || 1;
    const orthoMetresPerPixel = view.isOrthographicCamera ? (view.top - view.bottom) / (view.zoom * height) : 0;
    const perspectiveScale = view.isPerspectiveCamera ? 2 * Math.tan(THREE.MathUtils.degToRad(view.getEffectiveFOV()) / 2) / height : 0;
    return points.map(point => {
      const towardCamera = cameraPosition.clone().sub(point);
      const metresPerPixel = orthoMetresPerPixel || Math.max(0, towardCamera.dot(backwards)) * perspectiveScale;
      const direction = view.isOrthographicCamera ? backwards : towardCamera.normalize();
      // Move only the guide towards the eye to keep its full width readable
      // where two faces meet. The clicked coordinates stay on the seam.
      const offset = THREE.MathUtils.clamp(metresPerPixel * 3, .00015, .005);
      return point.clone().addScaledVector(direction, offset);
    });
  }

  _ensureLaser() {
    if (this._laserGroup) return;
    this._laserGroup = new THREE.Group();
    this._laserGroup.name = '__WeldLaser';
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute([.13, .77, 1], 3));
    const dpr = this.sceneManager.renderer?.getPixelRatio?.() || 1;
    this._laserDot = new THREE.Points(geometry, createAnchorMaterial(12 * dpr));
    this._laserDot.renderOrder = 961;
    this._laserGroup.add(this._laserDot);
    this.sceneManager.scene.add(this._laserGroup);
  }

  _updateLaser(point) {
    this._ensureLaser();
    this._laserDot.position.copy(point);
    this._laserGroup.visible = true;
  }

  _hidePointerVisuals() {
    if (this._laserGroup) this._laserGroup.visible = false;
    if (this._previewGroup) this._previewGroup.visible = false;
    if (this._pointerLabel) this._pointerLabel.hidden = true;
  }

  _showPointerLabel(point, stage, distance) {
    const container = this.sceneManager.container;
    const position = this.snapManager._projectToScreen(point);
    if (!container || !position) return;
    if (!this._pointerLabel) {
      this._pointerLabel = document.createElement('div');
      this._pointerLabel.className = 'weld-pointer-label';
      this._pointerLabel.setAttribute('aria-hidden', 'true');
      this._pointerLabel.append(document.createElement('b'), document.createElement('span'));
      container.appendChild(this._pointerLabel);
    }
    const label = this._pointerLabel;
    label.firstChild.textContent = stage;
    label.lastChild.textContent = distance;
    label.hidden = false;
    const x = THREE.MathUtils.clamp(position.x + 14, 4, container.clientWidth - label.offsetWidth - 4);
    const y = THREE.MathUtils.clamp(position.y - 14, 4, container.clientHeight - label.offsetHeight - 4);
    label.style.left = `${x}px`;
    label.style.top = `${y}px`;
  }

  _emitSparks(weld, point, normal) {
    if (typeof requestAnimationFrame === 'undefined') {
      weld.setHeat(0);
      return;
    }
    const positions = new Float32Array(SPARK_COUNT * 3);
    const velocities = [];
    const n = normal.clone().normalize();
    const tangent = new THREE.Vector3().crossVectors(
      n,
      Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0),
    ).normalize();
    const bitangent = new THREE.Vector3().crossVectors(n, tangent).normalize();
    for (let index = 0; index < SPARK_COUNT; index += 1) {
      positions[index * 3] = point.x;
      positions[index * 3 + 1] = point.y;
      positions[index * 3 + 2] = point.z;
      velocities.push(
        n.clone().multiplyScalar(0.035 + Math.random() * .10)
          .addScaledVector(tangent, (Math.random() - 0.5) * .18)
          .addScaledVector(bitangent, (Math.random() - 0.5) * .18),
      );
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xffd26a,
      size: 4.5,
      toneMapped: false,
      sizeAttenuation: false,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(geometry, material);
    particles.name = '__WeldSparks';
    particles.renderOrder = 980;
    this.sceneManager.scene.add(particles);

    // Flying incandescent spark streaks (arcing orange-yellow-white trails)
    const streakCount = SPARK_COUNT;
    const streakPositions = new Float32Array(streakCount * 6);
    const streakColors = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i++) {
      // Head: bright incandescent white-yellow; tail: hot orange-red
      streakColors[i * 6 + 0] = 1.0; streakColors[i * 6 + 1] = 0.95; streakColors[i * 6 + 2] = 0.72;
      streakColors[i * 6 + 3] = 1.0; streakColors[i * 6 + 4] = 0.36; streakColors[i * 6 + 5] = 0.05;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(streakColors, 3));
    const streakMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const streaks = new THREE.LineSegments(streakGeo, streakMat);
    streaks.name = '__WeldSparkStreaks';
    streaks.renderOrder = 981;
    this.sceneManager.scene.add(streaks);

    const light = new THREE.PointLight(0xff9556, ARC_LIGHT_INTENSITY, ARC_LIGHT_RANGE, 2);
    light.position.copy(point).addScaledVector(n, .006);
    this.sceneManager.scene.add(light);
    this._effects.add({
      weld, particles, positions, velocities, material, light,
      streaks, streakPositions, streakMat,
      n, tangent, bitangent,
      elapsed: 0, last: performance.now(), duration: 1.95,
      start: weld.pointA.clone(), end: weld.pointB.clone(), path:weld.params.path, ages: new Float32Array(SPARK_COUNT).fill(.3),
    });
    this._startEffectLoop();
  }

  _startEffectLoop() {
    if (this._effectFrame != null || !this._effects.size) return;
    const tick = now => {
      this._effectFrame = null;
      for (const effect of [...this._effects]) {
        const frameTime = Math.max(0, (now - effect.last) / 1000);
        const dt = Math.min(0.04, frameTime);
        effect.last = now;
        effect.elapsed += frameTime;
        const life = THREE.MathUtils.clamp(effect.elapsed / effect.duration, 0, 1);
        const emitter = effect.start.clone().lerp(effect.end, Math.min(1, life / .75));
        if(effect.path?.length>2) {
          const lengths=[0];for(let i=1;i<effect.path.length;i++)lengths.push(lengths[i-1]+new THREE.Vector3().fromArray(effect.path[i-1].point).distanceTo(new THREE.Vector3().fromArray(effect.path[i].point)));
          const distance=Math.min(1,life/.75)*lengths[lengths.length-1];let i=0;while(i<lengths.length-2 && distance>lengths[i+1])i++;
          emitter.fromArray(effect.path[i].point).lerp(new THREE.Vector3().fromArray(effect.path[i+1].point),(distance-lengths[i])/Math.max(1e-12,lengths[i+1]-lengths[i]));
        }
        effect.light.position.copy(emitter).addScaledVector(effect.n, .006);
        for (let index = 0; index < effect.velocities.length; index += 1) {
          const velocity = effect.velocities[index];
          effect.ages[index] += dt;
          if (life < .82 && effect.ages[index] >= .11 + (index % 7) * .024) {
            effect.ages[index] = 0;
            effect.positions[index*3] = emitter.x;
            effect.positions[index*3+1] = emitter.y;
            effect.positions[index*3+2] = emitter.z;
            const burst = 0.08 + Math.random() * 0.19;
            velocity.copy(effect.n).multiplyScalar(burst)
              .addScaledVector(effect.tangent, (Math.random() - 0.5) * 0.28)
              .addScaledVector(effect.bitangent, (Math.random() - 0.5) * 0.28);
            velocity.y += 0.055;
          }
          velocity.y -= 1.05 * dt;
          const px = effect.positions[index * 3] + velocity.x * dt;
          const py = effect.positions[index * 3 + 1] + velocity.y * dt;
          const pz = effect.positions[index * 3 + 2] + velocity.z * dt;
          effect.positions[index * 3] = px;
          effect.positions[index * 3 + 1] = py;
          effect.positions[index * 3 + 2] = pz;
          if (effect.streakPositions) {
            const tail = 0.032;
            effect.streakPositions[index * 6 + 0] = px;
            effect.streakPositions[index * 6 + 1] = py;
            effect.streakPositions[index * 6 + 2] = pz;
            effect.streakPositions[index * 6 + 3] = px - velocity.x * tail;
            effect.streakPositions[index * 6 + 4] = py - velocity.y * tail;
            effect.streakPositions[index * 6 + 5] = pz - velocity.z * tail;
          }
        }
        effect.particles.geometry.attributes.position.needsUpdate = true;
        if (effect.streaks) {
          effect.streaks.geometry.attributes.position.needsUpdate = true;
          effect.streakMat.opacity = life < .82 ? 0.95 : Math.max(0, (1 - life) / .18);
        }
        effect.material.opacity = life < .82 ? 1 : (1 - life) / .18;
        effect.light.intensity = ARC_LIGHT_INTENSITY * Math.pow(1 - life, 1.8) * (0.85 + Math.random() * 0.3);
        effect.weld.setHeat(Math.pow(1 - life, 1.15));
        if (life >= 1) this._removeEffect(effect);
      }
      if (this._effects.size) this._effectFrame = requestAnimationFrame(tick);
    };
    this._effectFrame = requestAnimationFrame(tick);
  }

  _removeEffect(effect) {
    if (!this._effects.delete(effect)) return;
    this.sceneManager.scene.remove(effect.particles, effect.light);
    if (effect.streaks) {
      this.sceneManager.scene.remove(effect.streaks);
      effect.streaks.geometry.dispose();
      effect.streakMat.dispose();
    }
    effect.particles.geometry.dispose();
    effect.material.dispose();
    effect.weld.setHeat(0);
  }

  _removeTempMarker() {
    if (!this._tempMarker) return;
    this.sceneManager.scene.remove(this._tempMarker);
    this._tempMarker.traverse(child => {
      child.geometry?.dispose?.();
      child.material?.dispose?.();
    });
    this._tempMarker = null;
  }

  _removePreview() {
    if (!this._previewGroup) return;
    this.sceneManager.scene.remove(this._previewGroup);
    this._previewGroup.traverse(child => {
      child.geometry?.dispose?.();
      child.material?.dispose?.();
    });
    this._previewGroup = null;
    this._seamTrack = null;
    this._tempLine = null;
    this._tempLineOutline = null;
  }

  _removeLaser() {
    if (!this._laserGroup) return;
    this.sceneManager.scene.remove(this._laserGroup);
    this._laserGroup.traverse(child => {
      child.geometry?.dispose?.();
      child.material?.dispose?.();
    });
    this._laserGroup = null;
    this._laserDot = null;
  }

  dispose() {
    this.setActive(false);
    this._hint?.remove();
    this._throatBar?.remove();
    this._pointerLabel?.remove();
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this._onKeyDown);
    this.sceneManager.renderer?.domElement?.removeEventListener(
      'contextmenu', this._onContextMenu, true,
    );
    this.sceneManager.renderer?.domElement?.removeEventListener('pointerleave', this._onPointerLeave);
    if (this._effectFrame != null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this._effectFrame);
      this._effectFrame = null;
    }
    for (const effect of [...this._effects]) this._removeEffect(effect);
  }
}
