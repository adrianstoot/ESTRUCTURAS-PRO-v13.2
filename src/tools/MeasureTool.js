import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const LINE_COLORS = {
  outline: 0x082b3d,
  distance: 0x08a4d8,
  angle: 0xf0a51c,
  preview: 0xffc247,
};

function validPoint(point) {
  return Array.isArray(point) && point.length === 3 &&
    [0, 1, 2].every(i => Number.isFinite(point[i]) && Number.isFinite(Math.fround(point[i])));
}

function copyBinding(binding) {
  const { objectId, localPoint } = binding ?? {};
  const validId = typeof objectId === 'string' ? objectId.length > 0 : Number.isFinite(objectId);
  if (!validId || !validPoint(localPoint)) return null;
  return { objectId, localPoint: [...localPoint] };
}

// Programmatic measurements may supply bare vectors instead of snap captures.
const clonePoint = capture => (capture.point ?? capture).clone();

/** CAD measurement with model snapping, live object bindings and a persistent on-canvas list. */
export class MeasureTool {
  constructor(sceneManager, snapManager) {
    this.sceneManager = sceneManager;
    this.snapManager = snapManager;
    this.active = false;
    this.mode = 'distance';
    this.pointA = null;
    this._points = [];
    this.measurements = [];
    this._tempLine = null;
    this._tempLabel = null;
    this._modeHint = null;
    this._labelLayer = null;
    this._measurementLedger = null;
    this._ledgerRows = null;
    this._labelPositions = new Map();
    this._labelViewport = new THREE.Vector2();
    this._projectedLabel = new THREE.Vector3();
    this._worldPoint = new THREE.Vector3();
    this._bindKeys = this._bindKeys.bind(this);
    if (typeof window !== 'undefined') window.addEventListener('keydown', this._bindKeys);
  }

  clearMeasurements() {
    this.setActive(false);
    for (const item of [...this.measurements]) this._removeMeasurement(item);
    this.measurements = [];
    this._refreshLedgerVisibility();
  }

  /** Completed dimensions only. No scene objects, DOM references or active previews. */
  exportMeasurements() {
    return this.measurements.map(({ type, points, bindings }) => ({
      type,
      points: points.map((point, i) => (this._boundPoint(bindings?.[i]) ?? point).toArray()),
      bindings: points.map((_, i) => copyBinding(bindings?.[i])),
    }));
  }

  /** Replace the dimensions after the project objects have been restored. */
  restoreMeasurements(data) {
    if (!Array.isArray(data)) return 0;
    const records = [];
    for (const record of data) {
      const { type, points, bindings } = record ?? {};
      if (!Array.isArray(points)) continue;
      const count = points.length;
      const validCount = (type === 'distance' && count === 2)
        || (type === 'angle' && count === 3) || (type === 'area' && count >= 3);
      if (!validCount) continue;
      const captures = [];
      for (const point of points) {
        if (!validPoint(point)) break;
        const binding = copyBinding(bindings?.[captures.length]);
        captures.push({ point: new THREE.Vector3().fromArray(point), binding });
      }
      if (captures.length === count) records.push({ type, captures });
    }
    if (data.length && !records.length) return 0;
    if (this.measurements.length) this.clearMeasurements();
    for (const { type, captures } of records) {
      if (type === 'distance') this._createMeasurement(...captures);
      else if (type === 'angle') this._createAngleMeasurement(...captures);
      else this._createAreaMeasurement(captures);
    }
    this._syncMeasurements();
    return records.length;
  }

  setMode(mode) {
    this.mode = ['distance', 'angle', 'area'].includes(mode) ? mode : 'distance';
    this.pointA = null;
    this._points = [];
    this.snapManager.setReferencePoint(null);
    this._removeTempLine();
    this._removeTempLabel();
    this._updateModeHint();
  }

  setActive(active) {
    active = Boolean(active);
    if (active && !this.active) {
      this._savedSnapSettings = {
        enabled: this.snapManager.enabled,
        radius: this.snapManager.snapRadiusPx,
        orthoLock: this.snapManager.orthoLock,
        snapToVertex: this.snapManager.snapToVertex,
        snapToEdge: this.snapManager.snapToEdge,
        snapToMidpoint: this.snapManager.snapToMidpoint,
        snapToFace: this.snapManager.snapToFace,
        snapToGrid: this.snapManager.snapToGrid,
      };
      this.snapManager.setEnabled(true);
      this.snapManager.snapRadiusPx = Math.max(18, this._savedSnapSettings.radius || 0);
      this.snapManager.snapToVertex = true;
      this.snapManager.snapToEdge = true;
      this.snapManager.snapToMidpoint = true;
      this.snapManager.snapToFace = true;
      this.snapManager.snapToGrid = true;
      this.snapManager.orthoLock = false;
    }
    if (!active && this.active) {
      const saved = this._savedSnapSettings;
      if (saved) {
        this.snapManager.snapRadiusPx = saved.radius;
        this.snapManager.orthoLock = saved.orthoLock;
        this.snapManager.snapToVertex = saved.snapToVertex;
        this.snapManager.snapToEdge = saved.snapToEdge;
        this.snapManager.snapToMidpoint = saved.snapToMidpoint;
        this.snapManager.snapToFace = saved.snapToFace;
        this.snapManager.snapToGrid = saved.snapToGrid;
        this.snapManager.setEnabled(saved.enabled);
      }
      this._savedSnapSettings = null;
    }
    this.active = active;
    if (!active) {
      this.pointA = null;
      this._points = [];
      this.snapManager.setReferencePoint(null);
      this._removeTempLine();
      this._removeTempLabel();
    }
    this._updateModeHint();
  }

  _ensureOverlay() {
    if (typeof document === 'undefined') return;
    const container = this.sceneManager.container || document.getElementById('canvas-container');
    if (!container) return;
    if (!this._labelLayer) {
      this._labelLayer = document.createElement('div');
      this._labelLayer.className = 'measure-label-layer';
      this._labelLayer.setAttribute('aria-label', 'Cotas sobre el modelo');
      container.appendChild(this._labelLayer);
    }
    if (!this._measurementLedger) {
      const ledger = document.createElement('section');
      ledger.className = 'measure-ledger';
      ledger.setAttribute('aria-label', 'Mediciones guardadas en la vista');
      ledger.hidden = true;
      const heading = document.createElement('header');
      heading.className = 'measure-ledger__heading';
      const title = document.createElement('strong');
      title.innerHTML = '<i class="fa-solid fa-ruler-combined" aria-hidden="true"></i> MEDICIONES';
      const clear = document.createElement('button');
      clear.type = 'button'; clear.className = 'measure-ledger__clear';
      clear.textContent = 'Borrar todas'; clear.title = 'Borrar todas las cotas';
      clear.addEventListener('click', () => { this.clearMeasurements(); this.onEdit?.(); });
      heading.appendChild(title);
      heading.appendChild(clear);
      const rows = document.createElement('div');
      rows.className = 'measure-ledger__rows';
      ledger.appendChild(heading);
      ledger.appendChild(rows);
      container.appendChild(ledger);
      this._measurementLedger = ledger;
      this._ledgerRows = rows;
    }
  }

  _updateModeHint() {
    if (typeof document === 'undefined') return;
    const container = this.sceneManager.container || document.getElementById('canvas-container');
    if (!container) return;
    if (!this._modeHint) {
      this._modeHint = document.createElement('div');
      this._modeHint.className = 'measure-tool-hint';
      this._modeHint.setAttribute('role', 'status');
      this._modeHint.setAttribute('aria-live', 'polite');
      container.appendChild(this._modeHint);
    }
    if (!this.active) { this._modeHint.hidden = true; return; }
    const msgs = {
      distance: 'DISTANCIA · clic A y B · ajusta a vértices, aristas, taladros, caras y rejilla · Esc cancela',
      angle: 'ÁNGULO · clic en A, vértice B y C · ajusta a la geometría · Esc cancela',
      area: 'ÁREA · clic en los vértices · Enter cierra el contorno',
    };
    this._modeHint.setAttribute('data-mode', this.mode);
    this._modeHint.textContent = msgs[this.mode] || msgs.distance;
    this._modeHint.hidden = false;
  }

  _bindKeys(event) {
    if (!this.active) return;
    if (event.key === 'Enter' && this.mode === 'area' && this._points.length >= 3) {
      this._commitArea();
    } else if (event.key === 'Escape') {
      this.pointA = null;
      this._points = [];
      this.snapManager.setReferencePoint(null);
      this._removeTempLine();
      this._removeTempLabel();
    }
  }

  _referencePoint() {
    if (this.mode === 'distance') return this.pointA?.point || null;
    return this._points.at(-1)?.point || null;
  }

  _capturePoint(event) {
    const point = this.snapManager.update(event);
    const snapInfo = this.snapManager.getSnapInfo?.();
    if (point) return {
      point: point.clone(),
      binding: snapInfo?.binding || null,
      snapType: snapInfo?.type || 'surface',
      objectId: snapInfo?.objectId || null,
    };

    const surface = this.sceneManager.getSurfaceHitAtMouse(event);
    if (surface?.point) {
      const owner = surface.objectId && this.sceneManager.objects.find(object => object.id === surface.objectId);
      let binding = null;
      if (owner?.mesh) {
        owner.mesh.updateWorldMatrix(true, true);
        binding = { objectId: owner.id, localPoint: owner.mesh.worldToLocal(surface.point.clone()).toArray() };
      }
      return { point: surface.point.clone(), binding, snapType: 'face', objectId: owner?.id || null };
    }

    // Let users place a point off the solids too; the view-aligned plane preserves its depth.
    const reference = this._referencePoint() || this.sceneManager.orbitControls.target;
    const normal = this.sceneManager.camera.getWorldDirection(new THREE.Vector3());
    const freePoint = this.sceneManager.getPlacementPlanePointAtMouse(event, reference, normal);
    return freePoint ? { point: freePoint, binding: null, snapType: 'free', objectId: null } : null;
  }

  handleClick(event) {
    if (!this.active) return;
    const captured = this._capturePoint(event);
    if (!captured) return;
    this.snapManager.setReferencePoint(captured.point);

    if (this.mode === 'angle') {
      const prior = this._points.at(-1);
      if (prior && prior.point.distanceTo(captured.point) < 0.001) return;
      this._points.push(captured);
      if (this._points.length === 3) {
        this._createAngleMeasurement(...this._points);
        this.onEdit?.();
        this._points = [];
        this.snapManager.setReferencePoint(null);
        this._removeTempLine(); this._removeTempLabel();
      }
      return;
    }

    if (this.mode === 'area') {
      if (this._points.at(-1)?.point.distanceTo(captured.point) < 0.001) return;
      this._points.push(captured);
      return;
    }

    if (!this.pointA) {
      this.pointA = captured;
      this.snapManager.setReferencePoint(captured.point);
      return;
    }
    if (this.pointA.point.distanceTo(captured.point) < 0.001) return;
    this._createMeasurement(this.pointA, captured);
    this.onEdit?.();
    this.pointA = null;
    this.snapManager.setReferencePoint(null);
    this._removeTempLine(); this._removeTempLabel();
  }

  handleMouseMove(event) {
    if (!this.active) return;
    const captured = this._capturePoint(event);
    if (!captured) {
      this._removeTempLine(); this._removeTempLabel();
      return;
    }
    this._removeTempLine(); this._removeTempLabel();

    if (this.mode === 'angle' && this._points.length > 0) {
      const points = [...this._points.map(item => item.point), captured.point];
      this._tempLine = this._createStyledLine(points, { preview: true, type: 'angle' });
      if (this._points.length === 2 && this._points[1].point.distanceTo(captured.point) >= 0.001) {
        const angle = this._angleDeg(this._points[0].point, this._points[1].point, captured.point);
        const badgePoint = this._angleLabelPoint(this._points[0].point, this._points[1].point, captured.point);
        this._tempLabel = this._createLabelDiv(`${angle.toFixed(2)}°`, badgePoint, true);
      }
      return;
    }

    if (this.mode === 'area' && this._points.length > 0) {
      const points = [...this._points.map(item => item.point), captured.point, this._points[0].point];
      this._tempLine = this._createStyledLine(points, { preview: true });
      if (this._points.length >= 2) {
        const vertices = [...this._points.map(item => item.point), captured.point];
        const area = this._polygonArea(vertices);
        const perimeter = this._polygonPerimeter([...vertices, vertices[0]]);
        this._tempLabel = this._createLabelDiv(`A ${this._format(area * 1e6)} mm² · P ${this._format(perimeter * 1000)} mm`, this._polygonCentroid(vertices), true);
      }
      return;
    }

    if (!this.pointA) return;
    this._tempLine = this._createStyledLine([this.pointA.point, captured.point], { preview: true });
    const middle = new THREE.Vector3().addVectors(this.pointA.point, captured.point).multiplyScalar(0.5);
    this._tempLabel = this._createLabelDiv(MeasureTool.describeDistance(this.pointA.point, captured.point), middle, true);
  }

  static describeDistance(a, b) {
    const total = (a.distanceTo(b) * 1000).toFixed(1);
    const d = b.clone().sub(a);
    const parts = [['X', d.x], ['Y', d.y], ['Z', d.z]]
      .filter(([, value]) => Math.abs(value) > 5e-5)
      .map(([axis, value]) => `Δ${axis} ${(Math.abs(value) * 1000).toFixed(1)}`);
    const horizontal = Math.hypot(d.x, d.z);
    const slope = horizontal > 5e-4 && Math.abs(d.y) > 5e-4
      ? ` · ∠ ${(Math.atan2(Math.abs(d.y), horizontal) * 180 / Math.PI).toFixed(1)}°` : '';
    return parts.length > 1 ? `${total} mm  (${parts.join(' · ')}${slope})` : `${total} mm`;
  }

  _format(value) { return Number(value).toLocaleString('es-ES', { maximumFractionDigits: 2 }); }

  _createStyledLine(points, { preview = false, type = 'distance' } = {}) {
    const materials = [];
    const make = (color, width) => {
      const geometry = new LineGeometry();
      geometry.setPositions(points.flatMap(point => [point.x, point.y, point.z]));
      const material = new LineMaterial({
        color, linewidth: width, dashed: preview, dashSize: 0.012, gapSize: 0.008,
        depthTest: false, depthWrite: false, transparent: true,
        opacity: preview ? 0.94 : 1,
      });
      material.toneMapped = false;
      const line = new Line2(geometry, material);
      line.computeLineDistances();
      line.frustumCulled = false;
      line.renderOrder = preview ? 980 : 970;
      line.name = preview ? '__tempMeasure' : 'Cota · línea';
      this.sceneManager.scene.add(line);
      materials.push(material);
      return line;
    };
    const outline = make(LINE_COLORS.outline, preview ? 6 : 7);
    const line = make(preview ? LINE_COLORS.preview : (type === 'angle' ? LINE_COLORS.angle : LINE_COLORS.distance), preview ? 3.2 : 3.8);
    return { outline, line };
  }

  _setLineResolution(pair) {
    if (!pair) return;
    for (const object of [pair.outline, pair.line, pair.arcOutline, pair.arc]) {
      object?.material?.resolution?.copy(this._labelViewport);
    }
  }

  _setLinePoints(object, points) {
    if (!object || points.length < 2) return;
    object.geometry.setPositions(points.flatMap(point => [point.x, point.y, point.z]));
    object.computeLineDistances();
    object.geometry.computeBoundingSphere?.();
  }

  _addLedgerRow(item) {
    this._ensureOverlay();
    if (!this._ledgerRows) return;
    const row = document.createElement('div');
    row.className = 'measure-ledger__item';
    row.setAttribute('data-measurement', item.type);
    const kind = document.createElement('small');
    kind.className = 'measure-ledger__kind';
    kind.textContent = item.type === 'distance' ? 'DIST.' : item.type === 'angle' ? 'ÁNG.' : 'ÁREA';
    const value = document.createElement('span');
    value.className = 'measure-ledger__value';
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'measure-ledger__remove';
    remove.textContent = '×'; remove.title = 'Eliminar esta cota';
    remove.setAttribute('aria-label', `Eliminar cota de ${item.type === 'distance' ? 'distancia' : item.type === 'angle' ? 'ángulo' : 'área'}`);
    remove.addEventListener('click', event => { event.stopPropagation(); this._removeMeasurement(item); this.onEdit?.(); });
    row.appendChild(kind);
    row.appendChild(value);
    row.appendChild(remove);
    this._ledgerRows.appendChild(row);
    item.ledgerRow = row;
    item.ledgerValue = value;
    this._refreshLedgerVisibility();
  }

  _refreshLedgerVisibility() {
    if (!this._measurementLedger) return;
    this._measurementLedger.hidden = this.measurements.length === 0;
    this._measurementLedger.setAttribute('data-count', this.measurements.length);
  }

  _createLabelDiv(text, position, isTemp, onRemove = null) {
    this._ensureOverlay();
    if (!this._labelLayer) return null;
    const div = document.createElement('div');
    div.className = 'measure-label';
    div.hidden = false;
    if (isTemp) div.classList.add('is-preview');
    const span = document.createElement('span');
    span.className = 'measure-label__value';
    span.textContent = text;
    div.appendChild(span);
    const flag = document.createElement('small');
    flag.className = 'measure-label__edge'; flag.textContent = 'FUERA DE VISTA'; flag.hidden = true;
    if (!isTemp && onRemove) {
      const remove = document.createElement('button');
      remove.type = 'button'; remove.textContent = '×';
      remove.title = 'Eliminar cota';
      remove.setAttribute('aria-label', 'Eliminar cota');
      remove.addEventListener('click', event => { event.stopPropagation(); onRemove(); });
      div.appendChild(remove);
    }
    div.appendChild(flag);
    this._labelLayer.appendChild(div);
    this._labelPositions.set(div, { position: position.clone(), left: null, top: null, span, flag, isTemp });
    return div;
  }

  _updateLabelText(label, text) {
    const value = this._labelPositions.get(label)?.span;
    if (value && value.textContent !== text) value.textContent = text;
  }

  updateLabels() {
    this._syncMeasurements();
    if (!this._labelPositions.size) return;
    const { camera, renderer } = this.sceneManager;
    const { x: width, y: height } = renderer.getSize(this._labelViewport);
    this.measurements.forEach(item => this._setLineResolution(item));
    this._setLineResolution(this._tempLine);
    if (!width || !height) return;
    camera.updateMatrixWorld(true);
    for (const [label, placement] of this._labelPositions) {
      const projected = this._projectedLabel.copy(placement.position).project(camera);
      let x = projected.x, y = projected.y;
      const cameraZ = placement.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
      const behind = cameraZ >= 0;
      if (behind) { x = -x; y = -y; }
      if (!Number.isFinite(x) || !Number.isFinite(y)) { x = 0; y = 0; }
      const outside = behind || projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1;
      const rawLeft = (x + 1) * width / 2;
      const rawTop = (1 - y) * height / 2;
      label.hidden = placement.isTemp && outside;
      if (label.hidden) continue;
      label.classList.toggle('is-offscreen', outside);
      placement.flag.hidden = !outside;
      const halfWidth = Math.min(width / 2, Math.max(24, (label.offsetWidth || 0) / 2));
      const labelHeight = Math.max(24, label.offsetHeight || 44);
      const left = THREE.MathUtils.clamp(rawLeft, halfWidth + 8, Math.max(halfWidth + 8, width - halfWidth - 8));
      const top = THREE.MathUtils.clamp(rawTop - labelHeight / 2, 8, Math.max(8, height - labelHeight - 8));
      if (left === placement.left && top === placement.top) continue;
      placement.left = left;
      placement.top = top;
      label.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0) translateX(-50%)`;
    }
  }

  _boundPoint(binding) {
    if (!binding) return null;
    const object = this.sceneManager.objects?.find(candidate => candidate.id === binding.objectId);
    if (!object?.mesh) return null;
    object.mesh.updateWorldMatrix(true, false);
    return this._worldPoint.fromArray(binding.localPoint).applyMatrix4(object.mesh.matrixWorld);
  }

  _syncMeasurements() {
    if (!this.measurements.length) return;
    for (const item of this.measurements) {
      item.points.forEach((point, index) => {
        const boundPoint = this._boundPoint(item.bindings?.[index]);
        if (boundPoint) point.copy(boundPoint);
      });

      if (item.type === 'distance') {
        const [a, b] = item.points;
        item.distance = a.distanceTo(b);
        this._setLinePoints(item.outline, item.points); this._setLinePoints(item.line, item.points);
        item.ma.position.copy(a); item.mb.position.copy(b);
        const middle = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        this._labelPositions.get(item.label)?.position.copy(middle);
        const text = MeasureTool.describeDistance(a, b);
        this._updateLabelText(item.label, text);
        if (item.ledgerValue) item.ledgerValue.textContent = text;
      } else if (item.type === 'angle') {
        const [a, b, c] = item.points;
        const arcPoints = this._angleArcPoints(a, b, c);
        this._setLinePoints(item.outline, [a, b, c]); this._setLinePoints(item.line, [a, b, c]);
        this._setLinePoints(item.arcOutline, arcPoints); this._setLinePoints(item.arc, arcPoints);
        const angle = this._angleDeg(a, b, c);
        item.angle = angle;
        const text = `${angle.toFixed(2)}°`;
        this._labelPositions.get(item.label)?.position.copy(this._angleLabelPoint(a, b, c));
        this._updateLabelText(item.label, text);
        if (item.ledgerValue) item.ledgerValue.textContent = text;
      } else if (item.type === 'area') {
        const closed = [...item.points, item.points[0]];
        this._setLinePoints(item.outline, closed); this._setLinePoints(item.line, closed);
        const area = this._polygonArea(item.points);
        const perimeter = this._polygonPerimeter(closed);
        item.area = area;
        item.perimeter = perimeter;
        const text = `A ${this._format(area * 1e6)} mm² · P ${this._format(perimeter * 1000)} mm`;
        this._labelPositions.get(item.label)?.position.copy(this._polygonCentroid(item.points));
        this._updateLabelText(item.label, text);
        if (item.ledgerValue) item.ledgerValue.textContent = text;
      }
    }
  }

  _removeLabel(label) {
    if (!label) return;
    this._labelPositions.delete(label);
    label.remove();
  }

  _removeMeasurement(item) {
    const index = this.measurements.indexOf(item);
    if (index >= 0) this.measurements.splice(index, 1);
    this._removeLabel(item.label);
    item.ledgerRow?.remove();
    const seen = new Set();
    for (const key of ['line', 'outline', 'arc', 'arcOutline', 'ma', 'mb']) {
      const object = item[key];
      if (!object || seen.has(object)) continue;
      seen.add(object);
      this.sceneManager.scene.remove(object);
      object.geometry?.dispose(); object.material?.dispose();
    }
    this._refreshLedgerVisibility();
  }

  _removeTempLine() {
    if (!this._tempLine) return;
    for (const object of [this._tempLine.outline, this._tempLine.line]) {
      if (!object) continue;
      this.sceneManager.scene.remove(object);
      object.geometry?.dispose(); object.material?.dispose();
    }
    this._tempLine = null;
  }

  _removeTempLabel() {
    this._removeLabel(this._tempLabel);
    this._tempLabel = null;
  }

  _angleDeg(a, b, c) {
    const v1 = new THREE.Vector3().subVectors(a, b);
    const v2 = new THREE.Vector3().subVectors(c, b);
    const denominator = v1.length() * v2.length();
    if (denominator < 1e-12) return 0;
    return THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(v1.dot(v2) / denominator, -1, 1)));
  }

  _angleArcPoints(a, b, c) {
    const v1 = new THREE.Vector3().subVectors(a, b).normalize();
    const v2 = new THREE.Vector3().subVectors(c, b).normalize();
    let normal = v1.clone().cross(v2);
    if (normal.lengthSq() < 1e-8) {
      normal = this.sceneManager.camera.getWorldDirection(new THREE.Vector3()).cross(v1);
      if (normal.lengthSq() < 1e-8) normal = v1.clone().cross(new THREE.Vector3(0, 1, 0));
      if (normal.lengthSq() < 1e-8) normal = v1.clone().cross(new THREE.Vector3(1, 0, 0));
    }
    normal.normalize();
    const theta = THREE.MathUtils.degToRad(this._angleDeg(a, b, c));
    const radius = Math.max(0.006, Math.min(a.distanceTo(b), b.distanceTo(c)) * 0.24);
    const steps = 40;
    const points = [];
    for (let index = 0; index <= steps; index++) {
      const direction = v1.clone().applyAxisAngle(normal, theta * index / steps);
      points.push(b.clone().addScaledVector(direction, radius));
    }
    return points;
  }

  _angleLabelPoint(a, b, c) {
    const v1 = new THREE.Vector3().subVectors(a, b).normalize();
    const v2 = new THREE.Vector3().subVectors(c, b).normalize();
    let bisector = v1.clone().add(v2);
    if (bisector.lengthSq() < 1e-8) {
      bisector = new THREE.Vector3().crossVectors(v1, this.sceneManager.camera.getWorldDirection(new THREE.Vector3()));
      if (bisector.lengthSq() < 1e-8) bisector = v1.clone().cross(new THREE.Vector3(0, 1, 0));
    }
    bisector.normalize();
    const radius = Math.max(0.006, Math.min(a.distanceTo(b), b.distanceTo(c)) * 0.28);
    return b.clone().addScaledVector(bisector, radius);
  }

  _createMeasurement(start, end) {
    const points = [start, end].map(clonePoint);
    const distance = points[0].distanceTo(points[1]);
    const lines = this._createStyledLine(points);
    const markerGeometry = new THREE.SphereGeometry(0.005, 14, 10);
    const markerMaterial = new THREE.MeshBasicMaterial({ color: 0xffb33e, depthTest: false, depthWrite: false, toneMapped: false });
    const ma = new THREE.Mesh(markerGeometry, markerMaterial);
    const mb = new THREE.Mesh(markerGeometry.clone(), markerMaterial.clone());
    ma.position.copy(points[0]); mb.position.copy(points[1]);
    ma.renderOrder = mb.renderOrder = 972;
    this.sceneManager.scene.add(ma, mb);
    const item = {
      type: 'distance', ...lines, ma, mb, points,
      bindings: [start.binding ?? null, end.binding ?? null], distance, label: null,
    };
    item.label = this._createLabelDiv(MeasureTool.describeDistance(...points), new THREE.Vector3().addVectors(...points).multiplyScalar(0.5), false, () => { this._removeMeasurement(item); this.onEdit?.(); });
    this.measurements.push(item);
    this._addLedgerRow(item);
  }

  _createAngleMeasurement(start, vertex, end) {
    const points = [start, vertex, end].map(clonePoint);
    const lines = this._createStyledLine(points, { type: 'angle' });
    const arcLines = this._createStyledLine(this._angleArcPoints(...points), { type: 'angle' });
    const angle = this._angleDeg(...points);
    const item = {
      type: 'angle', ...lines, arc: arcLines.line, arcOutline: arcLines.outline,
      points, bindings: [start, vertex, end].map(p => p.binding ?? null), angle, label: null,
    };
    item.arc.renderOrder = item.arcOutline.renderOrder = 971;
    item.label = this._createLabelDiv(`${angle.toFixed(2)}°`, this._angleLabelPoint(...points), false, () => { this._removeMeasurement(item); this.onEdit?.(); });
    this.measurements.push(item);
    this._addLedgerRow(item);
  }

  _polygonArea(points) {
    if (points.length < 3) return 0;
    const normal = new THREE.Vector3();
    for (let index = 0; index < points.length; index++) {
      const point = points[index], next = points[(index + 1) % points.length];
      normal.x += (point.y - next.y) * (point.z + next.z);
      normal.y += (point.z - next.z) * (point.x + next.x);
      normal.z += (point.x - next.x) * (point.y + next.y);
    }
    return normal.length() / 2;
  }

  _polygonPerimeter(points) {
    let perimeter = 0;
    for (let index = 0; index < points.length - 1; index++) perimeter += points[index].distanceTo(points[index + 1]);
    return perimeter;
  }

  _polygonCentroid(points) {
    const center = new THREE.Vector3();
    points.forEach(point => center.add(point));
    return center.multiplyScalar(1 / Math.max(1, points.length));
  }

  _commitArea() {
    if (this._points.length < 3) return;
    this._createAreaMeasurement(this._points);
    this.onEdit?.();
    this._points = [];
    this.snapManager.setReferencePoint(null);
    this._removeTempLine(); this._removeTempLabel();
  }

  _createAreaMeasurement(captures) {
    const points = captures.map(clonePoint);
    const closed = [...points, points[0]];
    const lines = this._createStyledLine(closed);
    const area = this._polygonArea(points);
    const perimeter = this._polygonPerimeter(closed);
    const item = {
      type: 'area', ...lines, points,
      bindings: captures.map(item => item.binding ?? null), area, perimeter, label: null,
    };
    const text = `A ${this._format(area * 1e6)} mm² · P ${this._format(perimeter * 1000)} mm`;
    item.label = this._createLabelDiv(text, this._polygonCentroid(points), false, () => { this._removeMeasurement(item); this.onEdit?.(); });
    this.measurements.push(item);
    this._addLedgerRow(item);
  }
}
