import * as THREE from 'three';

const SNAP_COLORS = {
  vertex: '#16a34a',
  midpoint: '#d97706',
  hole: '#e5484d',
  intersection: '#c026d3',
  edge: '#ca8a04',
  face: '#ea580c',
  grid: '#3b82f6',
  centroid: '#0284c7',
  axis: '#b45309',
};
const SNAP_LABELS = {
  vertex: 'Vértice',
  midpoint: 'Pto. medio',
  hole: 'Centro Ø',
  intersection: 'Intersección',
  edge: 'Arista',
  face: 'Cara',
  grid: '',
  centroid: 'Centro C',
  axis: 'Eje',
};
const SNAP_GLYPHS = {
  vertex: '<rect x="2" y="2" width="8" height="8" stroke="currentColor" stroke-width="1.6"/>',
  midpoint: '<polygon points="6,1.5 10.8,10.2 1.2,10.2" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  hole: '<circle cx="6" cy="6" r="3.8" stroke="currentColor" stroke-width="1.4"/><path d="M6 0.8v10.4M0.8 6h10.4" stroke="currentColor" stroke-width="1.1"/>',
  intersection: '<path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  centroid: '<polygon points="6,1.4 10.6,6 6,10.6 1.4,6" stroke="currentColor" stroke-width="1.5"/>',
  edge: '<path d="M2 2.5h8L2 9.5h8" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  axis: '<path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 1.5"/>',
  face: '<circle cx="6" cy="6" r="3.4" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="6" r="1.2" fill="currentColor"/>',
  grid: '<circle cx="6" cy="6" r="2.8" stroke="currentColor" stroke-width="1"/><path d="M6 1v2M6 9v2M1 6h2M9 6h2" stroke="currentColor" stroke-width="1"/>',
};
const closer = (candidate, current) => candidate && (!current || candidate.distancePx < current.distancePx - 1e-5
  || (Math.abs(candidate.distancePx - current.distancePx) <= 1e-5 && candidate.depth < current.depth));
const GIZMO_SNAP_PRIORITY = { vertex: 4, intersection: 3, hole: 3, midpoint: 2, edge: 0 };
const VERTEX_DEPTH_BIAS_PX = 2.25;

/**
 * SnapManager - Screen-space CAD snapping with distinct CAD glyphs and labels.
 * Supports vertices/corners, edge intersections, edge midpoints, nearest edge points,
 * dual-face hole/slot centers (with face normal), inertia centroids/axes, faces, and grid.
 */
export class SnapManager {
  constructor(sceneManager, gridManager) {
    this.sceneManager = sceneManager;
    this.gridManager = gridManager;
    this.enabled = true;
    this.orthoLock = false;
    this.snapToVertex = true;
    this.snapToEdge = true;
    this.snapToMidpoint = true;
    this.snapToFace = true;
    this.snapToGrid = true;
    this.snapToAxes = true;
    this.gridSnap = 0.001; // 1 mm in the metre-based scene coordinate system.
    this.snapRadiusPx = 11;
    this.gizmoSnapRadiusPx = 16;
    this.markerSizePx = 13;

    this.markerGroup = new THREE.Group();
    this.markerGroup.name = 'SnapCrosshair';
    this.markerGroup.visible = false;
    this.sceneManager.scene.add(this.markerGroup);

    this.lastSnap = null;
    this.lastSnapInfo = null;
    this.snapType = null;
    this._referencePoint = null;
    this._raycaster = new THREE.Raycaster();
    this._mouse = new THREE.Vector2();
    this._pointerPx = new THREE.Vector2();
    this._featureCache = new WeakMap();
    this._ownerCache = new WeakMap();
    this._lastEventKey = '';
    this._rect = null;
    this._screenMarker = this._createScreenMarker();
    this._onPointerLeave = () => this._clearSnap();
    this.sceneManager.renderer?.domElement?.addEventListener(
      'pointerleave', this._onPointerLeave);
  }

  _createScreenMarker() {
    if (typeof document === 'undefined') return null;
    const parent = this.sceneManager.renderer?.domElement?.parentElement || this.sceneManager.container;
    if (!parent) return null;

    const marker = document.createElement('div');
    marker.className = 'snap-cursor-marker';
    marker.setAttribute('aria-hidden', 'true');
    Object.assign(marker.style, {
      position: 'absolute',
      display: 'none',
      width: `${this.markerSizePx}px`,
      height: `${this.markerSizePx}px`,
      transform: 'translate(-50%, -50%)',
      pointerEvents: 'none',
      zIndex: '1001',
      color: SNAP_COLORS.grid,
      filter: 'drop-shadow(0 0 2px rgba(0,0,0,.9))',
    });
    marker.innerHTML = `
      <svg class="snap-glyph" viewBox="0 0 12 12" width="100%" height="100%" fill="none" aria-hidden="true">${SNAP_GLYPHS.grid}</svg>
      <span class="snap-tag" hidden></span>`;
    parent.appendChild(marker);
    return marker;
  }

  setEnabled(value) {
    this.enabled = !!value;
    if (!this.enabled) {
      this._referencePoint = null;
      this._clearSnap(false);
    }
    this._emitSnapChange(true);
  }

  setReferencePoint(point) {
    this._referencePoint = point ? point.clone() : null;
  }

  update(event) {
    if (!this.enabled) return null;
    const canvas = this.sceneManager.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      this._clearSnap();
      return null;
    }

    this._rect = rect;
    this._mouse.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this._pointerPx.set(event.clientX - rect.left, event.clientY - rect.top);
    this.sceneManager.camera.updateMatrixWorld(true);
    this.sceneManager.scene.updateMatrixWorld(true);
    this.sceneManager.setCameraRay(this._raycaster, this._mouse);

    const featureSnaps = this._findFeatureSnaps();
    const inertiaSnaps = this.snapToAxes ? this._findInertiaSnaps() : {};
    if (inertiaSnaps.centroid && (!featureSnaps.vertex || inertiaSnaps.centroid.distancePx < featureSnaps.vertex.distancePx)) return this._commitSnap(inertiaSnaps.centroid);
    const holeSnap = this._findHoleSnaps();
    if (holeSnap && (!featureSnaps.vertex || holeSnap.distancePx <= featureSnaps.vertex.distancePx + 5)) return this._commitSnap(holeSnap);
    if (this.snapToVertex && featureSnaps.vertex) return this._commitSnap(featureSnaps.vertex);
    if (this.snapToEdge && featureSnaps.intersection) return this._commitSnap(featureSnaps.intersection);
    if (this.snapToEdge && this.snapToMidpoint && featureSnaps.midpoint) {
      return this._commitSnap(featureSnaps.midpoint);
    }
    if (inertiaSnaps.axis && (!featureSnaps.edge || inertiaSnaps.axis.distancePx + 1 < featureSnaps.edge.distancePx)) return this._commitSnap(inertiaSnaps.axis);
    if (this.snapToEdge && featureSnaps.edge) return this._commitSnap(featureSnaps.edge);

    if (this.snapToFace) {
      const rawHits = this._raycaster.intersectObjects(this.sceneManager.getSelectableObjects(), true);
      const hits = this.sceneManager.visibleSectionHits?.(rawHits) || rawHits;
      const hit = hits.find((item) => this._isWorldVisible(item.object));
      if (hit) {
        const bimObject = this._findBIMObjectFromMesh(hit.object);
        const normal = hit.face?.normal
          ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
          : null;
        return this._commitSnap({
          point: hit.point.clone(),
          type: 'face',
          feature: 'face',
          bimObject,
          normal,
          distancePx: 0,
        });
      }
    }

    if (this.snapToGrid) {
      const ground = this.gridManager?.getGroundPlane?.();
      if (ground) {
        const hits = this._raycaster.intersectObject(ground, false);
        if (hits.length) {
          const point = hits[0].point.clone();
          point.x = Math.round(point.x / this.gridSnap) * this.gridSnap;
          point.y = 0;
          point.z = Math.round(point.z / this.gridSnap) * this.gridSnap;
          return this._commitSnap({
            point,
            type: 'grid',
            feature: 'grid',
            bimObject: null,
            normal: new THREE.Vector3(0, 1, 0),
            distancePx: 0,
          });
        }
      }
    }

    this._clearSnap();
    return null;
  }

  preparePointer(event, { clear = true } = {}) {
    const rect = this.sceneManager.renderer.domElement.getBoundingClientRect();
    this._rect = rect;
    if (!rect.width || !rect.height) {
      this._clearSnap();
      return;
    }
    this._mouse.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    this._pointerPx.set(event.clientX - rect.left, event.clientY - rect.top);
    this.sceneManager.scene.updateMatrixWorld(true);
    this.sceneManager.camera.updateMatrixWorld(true);
    this.sceneManager.setCameraRay(this._raycaster, this._mouse);
    if (clear) this._clearSnap();
  }

  /**
   * Choose the source corner or a destination on a different element.
   * This explicit operation also works when passive snapping is off.
   */
  findGizmoSnap(event, movingOwners = []) {
    this.preparePointer(event, { clear: false });
    if (!this._rect.width || !this._rect.height) return null;
    const features = this._findFeatureSnaps({
      gizmo: true,
      vertexOnly: !movingOwners.length,
      movingOwners,
    });
    if (!movingOwners.length) return features.vertex;

    // Let an exact click on another corner of the source change the anchor.
    const hole = this._findHoleSnaps(movingOwners, this.gizmoSnapRadiusPx);
    const target = [features.vertex, features.intersection, hole, features.midpoint, features.edge]
      .filter(Boolean)
      .sort((a, b) => (a.distancePx - GIZMO_SNAP_PRIORITY[a.type]) - (b.distancePx - GIZMO_SNAP_PRIORITY[b.type]))[0];
    if (features.sourceVertex && (!target || features.sourceVertex.distancePx < target.distancePx - 2)) {
      return features.sourceVertex;
    }
    if (target) return target;

    const hits = this._raycaster.intersectObjects(this.sceneManager.getSelectableObjects(), false);
    const visible = this.sceneManager.visibleSectionHits?.(hits) || hits;
    for (const hit of visible) {
      if (!this._isWorldVisible(hit.object)) continue;
      const owner = this._findBIMObjectFromMesh(hit.object);
      if (movingOwners.includes(owner)) continue;
      if (owner) return { point: hit.point, type: 'face', bimObject: owner };
    }
    return null;
  }

  showGizmoSnap(snap, caption) {
    if (!snap) return this._clearSnap();
    this._commitSnap(snap, { exact: true, caption });
  }

  _findFeatureSnaps({ gizmo = false, vertexOnly = false, movingOwners = [] } = {}) {
    const best = { vertex: null, sourceVertex: null, midpoint: null, edge: null, intersection: null };
    const selectables = this.sceneManager.getSelectableObjects();
    const nearEdges = [];
    const vertexCandidates = { vertex: [], sourceVertex: [] };
    const midpointCandidates = [];
    const snapRadiusPx = gizmo ? this.gizmoSnapRadiusPx : this.snapRadiusPx;

    for (const mesh of selectables) {
      if (!mesh.geometry || !this._isWorldVisible(mesh)) continue;
      const features = this._getGeometryFeatures(mesh.geometry);
      if (!features.edges.length) continue;
      const bimObject = this._findBIMObjectFromMesh(mesh);
      if (gizmo && (!bimObject || (vertexOnly && bimObject.type === 'weld'))) continue;
      const moving = movingOwners.includes(bimObject);
      const ignoreOccluders = gizmo && !moving ? movingOwners : [];

      if (gizmo || this.snapToVertex) {
        const key = moving ? 'sourceVertex' : 'vertex';
        for (const localPoint of features.vertices) {
          const worldPoint = localPoint.clone().applyMatrix4(mesh.matrixWorld);
          const candidate = this._pointCandidate(worldPoint, 'vertex', 'endpoint', bimObject, ignoreOccluders,
            snapRadiusPx, !gizmo);
          if (gizmo) {
            if (candidate) vertexCandidates[key].push({ candidate, contactOwners: ignoreOccluders });
          } else if (closer(candidate, best[key])) best[key] = candidate;
        }
      }

      if (vertexOnly || moving || (!gizmo && !this.snapToEdge)) continue;
      for (const edge of features.edges) {
        const worldA = edge[0].clone().applyMatrix4(mesh.matrixWorld);
        const worldB = edge[1].clone().applyMatrix4(mesh.matrixWorld);

        if (gizmo || this.snapToMidpoint) {
          const midpoint = new THREE.Vector3().addVectors(worldA, worldB).multiplyScalar(0.5);
          const candidate = this._pointCandidate(midpoint, 'midpoint', 'midpoint', bimObject,
            ignoreOccluders, snapRadiusPx, !gizmo);
          if (gizmo) {
            if (candidate) midpointCandidates.push({ candidate, contactOwners: ignoreOccluders });
          } else if (closer(candidate, best.midpoint)) best.midpoint = candidate;
        }

        const candidate = this._edgeCandidate(worldA, worldB, bimObject, ignoreOccluders, snapRadiusPx);
        if (candidate) {
          if (nearEdges.length < 16) nearEdges.push({ a: worldA, b: worldB, bimObject });
          if (closer(candidate, best.edge)) {
            best.edge = candidate;
          }
        }
      }
    }

    for (let i = 0; i < nearEdges.length; i++) {
      for (let j = i + 1; j < nearEdges.length; j++) {
        const e1 = nearEdges[i], e2 = nearEdges[j];
        const pt = this._segmentClosestIntersection(e1.a, e1.b, e2.a, e2.b);
        if (!pt) continue;
        const candidate = this._pointCandidate(pt, 'intersection', 'edge-intersection', e1.bimObject,
          [...movingOwners, e1.bimObject, e2.bimObject], snapRadiusPx);
        if (closer(candidate, best.intersection)) best.intersection = candidate;
      }
    }
    if (gizmo) {
      best.vertex = this._closestVisiblePoint(vertexCandidates.vertex);
      best.sourceVertex = this._closestVisiblePoint(vertexCandidates.sourceVertex);
      best.midpoint = this._closestVisiblePoint(midpointCandidates);
    }
    return best;
  }

  _closestVisiblePoint(entries) {
    if (!entries.length) return null;
    const distanceOrder = [...entries].sort((a, b) => a.candidate.distancePx - b.candidate.distancePx
      || a.candidate.depth - b.candidate.depth);
    const nearestDistance = distanceOrder[0].candidate.distancePx;
    const frontBand = distanceOrder
      .filter(entry => entry.candidate.distancePx <= nearestDistance + VERTEX_DEPTH_BIAS_PX)
      .sort((a, b) => a.candidate.depth - b.candidate.depth
        || a.candidate.distancePx - b.candidate.distancePx);
    const frontEntries = new Set(frontBand);
    for (const { candidate, contactOwners } of [...frontBand, ...distanceOrder.filter(entry => !frontEntries.has(entry))]) {
      if (this._isPointExposed(candidate.point, contactOwners)) return candidate;
    }
    return null;
  }

  _segmentClosestIntersection(a1, b1, a2, b2) {
    const u = b1.clone().sub(a1), v = b2.clone().sub(a2), w = a1.clone().sub(a2);
    const a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w);
    const denom = a * c - b * b;
    if (denom < 1e-10) return null;
    const s = (b * e - c * d) / denom;
    const t = (a * e - b * d) / denom;
    if (s <= 0.02 || s >= 0.98 || t <= 0.02 || t >= 0.98) return null;
    const p1 = a1.clone().addScaledVector(u, s);
    const p2 = a2.clone().addScaledVector(v, t);
    if (p1.distanceToSquared(p2) > 4e-6) return null;
    return p1.add(p2).multiplyScalar(0.5);
  }

  /** Centros de taladros y ranuras en ambas caras (chapas y Pieza 02), con normal de cara para orientar tornillos. */
  _findHoleSnaps(excludedOwners = [], snapRadiusPx = this.snapRadiusPx) {
    let best = null;
    for (const object of this.sceneManager.objects) {
      if (object.type !== 'plate' || excludedOwners.includes(object)
        || !object.mesh || !this._isWorldVisible(object.mesh)) continue;
      const entries = [];
      const t = Number(object.params?.thickness || 0.01);
      const holes = Array.isArray(object.params?.holes) ? object.params.holes : [];
      for (const hole of holes) {
        if (!Number.isFinite(hole?.x) || !Number.isFinite(hole?.y)) continue;
        entries.push({ pos: new THREE.Vector3(hole.x, hole.y, t / 2), normal: new THREE.Vector3(0, 0, 1) });
        entries.push({ pos: new THREE.Vector3(hole.x, hole.y, -t / 2), normal: new THREE.Vector3(0, 0, -1) });
      }
      if (object.params?.subtype === 'slotted-angle' && object.getSlottedAngleLayout) {
        const l = object.getSlottedAngleLayout();
        entries.push(
          { pos: new THREE.Vector3(l.slotC - l.t / 2, 0, l.t / 2), normal: new THREE.Vector3(0, 0, 1) },
          { pos: new THREE.Vector3(l.slotC - l.t / 2, 0, -l.t / 2), normal: new THREE.Vector3(0, 0, -1) },
          { pos: new THREE.Vector3(l.t / 2, 0, l.holeC - l.t / 2), normal: new THREE.Vector3(1, 0, 0) },
          { pos: new THREE.Vector3(-l.t / 2, 0, l.holeC - l.t / 2), normal: new THREE.Vector3(-1, 0, 0) },
        );
      }
      if (!entries.length) continue;
      object.mesh.updateWorldMatrix(true, false);
      for (const entry of entries) {
        const worldPos = entry.pos.clone().applyMatrix4(object.mesh.matrixWorld);
        const worldNormal = entry.normal.clone().transformDirection(object.mesh.matrixWorld).normalize();
        const candidate = this._pointCandidate(worldPos, 'hole', 'hole-center', object,
          [object, ...excludedOwners], snapRadiusPx);
        if (candidate) {
          candidate.normal = worldNormal;
          if (closer(candidate, best)) best = candidate;
        }
      }
    }
    return best;
  }

  _findInertiaSnaps() {
    const best = { centroid: null, axis: null };
    for (const object of this.sceneManager.objects) {
      if (!object.getInertiaReferences || !this._isWorldVisible(object.mesh)) continue;
      const refs = object.getInertiaReferences();
      for (const ref of refs.points) {
        const candidate = this._pointCandidate(ref.point, 'centroid', ref.feature, object);
        if (closer(candidate, best.centroid)) best.centroid = candidate;
      }
      for (const ref of refs.segments) {
        const candidate = this._edgeCandidate(ref.a, ref.b, object);
        if (closer(candidate, best.axis)) best.axis = { ...candidate, type: 'axis', feature: `inertia-${ref.axis}-${ref.at}` };
      }
    }
    return best;
  }

  /** Build real feature edges for indexed and non-indexed BufferGeometry. */
  _getGeometryFeatures(geometry) {
    const positionAttribute = geometry.getAttribute('position');
    const indexAttribute = geometry.index;
    const signature = [
      positionAttribute?.uuid || '', positionAttribute?.version || 0, positionAttribute?.count || 0,
      indexAttribute?.uuid || '', indexAttribute?.version || 0,
      geometry.drawRange?.start || 0, geometry.drawRange?.count ?? 'all',
    ].join(':');
    const cached = this._featureCache.get(geometry);
    if (cached?.signature === signature) return cached;

    const edgeGeometry = new THREE.EdgesGeometry(geometry, 5);
    const positions = edgeGeometry.attributes.position;
    const edges = [];
    const vertexMap = new Map();
    const addVertex = (point) => {
      const key = `${Math.round(point.x * 1e6)}:${Math.round(point.y * 1e6)}:${Math.round(point.z * 1e6)}`;
      if (!vertexMap.has(key)) vertexMap.set(key, point.clone());
    };

    if (positions) {
      for (let index = 0; index + 1 < positions.count; index += 2) {
        const a = new THREE.Vector3().fromBufferAttribute(positions, index);
        const b = new THREE.Vector3().fromBufferAttribute(positions, index + 1);
        if (a.distanceToSquared(b) < 1e-16) continue;
        edges.push([a, b]);
        addVertex(a);
        addVertex(b);
      }
    }
    edgeGeometry.dispose();

    const result = { signature, edges, vertices: Array.from(vertexMap.values()) };
    this._featureCache.set(geometry, result);
    return result;
  }

  _isPointExposed(point, contactOwners = []) {
    const projected = point.clone().project(this.sceneManager.camera);
    const ray = new THREE.Raycaster(); this.sceneManager.setCameraRay(ray, new THREE.Vector2(projected.x, projected.y));
    const hits = ray.intersectObjects(this.sceneManager.getSelectableObjects(), true);
    const visible = this.sceneManager.visibleSectionHits?.(hits) || hits;
    const hit = visible.find(item => this._isWorldVisible(item.object) && !contactOwners.includes(this._findBIMObjectFromMesh(item.object)));
    const depthTolerance = Math.max(.00005, hit?.distance * 1e-7 || 0);
    return !hit || ray.ray.origin.distanceTo(point) <= hit.distance + depthTolerance;
  }

  _pointCandidate(worldPoint, type, feature, bimObject, contactOwners = [], snapRadiusPx = this.snapRadiusPx, checkVisibility = true) {
    if (this.sceneManager.sectionViews && !this.sceneManager.sectionViews.containsPoint(worldPoint)) return null;
    const screen = this._projectToScreen(worldPoint);
    if (!screen) return null;
    const distancePx = Math.hypot(
      screen.x - this._pointerPx.x,
      screen.y - this._pointerPx.y,
    );
    if (distancePx > snapRadiusPx) return null;
    if (checkVisibility && !['centroid','axis'].includes(type) && !this._isPointExposed(worldPoint, contactOwners)) return null;
    return { point: worldPoint.clone(), type, feature, bimObject, normal: null, distancePx, depth: screen.z };
  }

  _edgeCandidate(worldA, worldB, bimObject, contactOwners = [], snapRadiusPx = this.snapRadiusPx) {
    const section = this.sceneManager.sectionViews;
    if (section?.active) {
      worldA = worldA.clone(); worldB = worldB.clone();
      for (const plane of section.planes) {
        const a = plane.distanceToPoint(worldA), b = plane.distanceToPoint(worldB);
        if (a < -1e-7 && b < -1e-7) return null;
        if ((a < 0) !== (b < 0)) {
          const intersection = worldA.clone().lerp(worldB, a / (a - b));
          if (a < 0) worldA.copy(intersection); else worldB.copy(intersection);
        }
      }
    }
    const screenA = this._projectToScreen(worldA);
    const screenB = this._projectToScreen(worldB);
    if (!screenA || !screenB) return null;

    const dx = screenB.x - screenA.x;
    const dy = screenB.y - screenA.y;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq < 1e-8) return null;
    const t = THREE.MathUtils.clamp(
      ((this._pointerPx.x - screenA.x) * dx + (this._pointerPx.y - screenA.y) * dy) / lengthSq,
      0,
      1,
    );
    const px = screenA.x + dx * t;
    const py = screenA.y + dy * t;
    const distancePx = Math.hypot(px - this._pointerPx.x, py - this._pointerPx.y);
    if (distancePx > snapRadiusPx) return null;

    const denominator = (1 - t) * screenB.w + t * screenA.w;
    const worldT = denominator ? t * screenA.w / denominator : t;
    const point = worldA.clone().lerp(worldB, worldT);
    if (!this._isPointExposed(point, contactOwners)) return null;
    const projected = this._projectToScreen(point);
    if (!projected) return null;
    const verifiedDistance = Math.hypot(
      projected.x - this._pointerPx.x,
      projected.y - this._pointerPx.y,
    );
    if (verifiedDistance > snapRadiusPx) return null;
    return {
      point,
      type: 'edge',
      feature: 'nearest-edge',
      bimObject,
      normal: null,
      distancePx: verifiedDistance,
      depth: projected.z,
    };
  }

  _projectToScreen(worldPoint) {
    if (!this._rect) return null;
    const projected = worldPoint.clone().project(this.sceneManager.camera);
    if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) || projected.z < -1 || projected.z > 1) {
      return null;
    }
    return {
      x: (projected.x + 1) * 0.5 * this._rect.width,
      y: (1 - projected.y) * 0.5 * this._rect.height,
      z: projected.z,
      w: this.sceneManager.camera.isPerspectiveCamera ? -worldPoint.clone().applyMatrix4(this.sceneManager.camera.matrixWorldInverse).z : 1,
    };
  }

  _commitSnap(candidate, { exact = false, caption } = {}) {
    const point = exact ? candidate.point.clone() : this._applyOrthoConstraint(candidate.point);
    const bimObject = candidate.bimObject || null;
    const binding = bimObject ? this._makeBinding(bimObject, point) : null;

    this.lastSnap = point.clone();
    this.snapType = candidate.type;
    this.lastSnapInfo = {
      point: point.clone(),
      type: candidate.type,
      feature: candidate.feature || candidate.type,
      bimObject,
      objectId: bimObject?.id || null,
      binding,
      normal: candidate.normal?.clone() || null,
    };
    this._showScreenMarker(point, candidate.type, caption);
    this._emitSnapChange();
    return this.lastSnap.clone();
  }

  _applyOrthoConstraint(sourcePoint) {
    const point = sourcePoint.clone();
    if (!this.orthoLock || !this._referencePoint) return point;

    const ref = this._referencePoint;
    const dx = Math.abs(point.x - ref.x);
    const dy = Math.abs(point.y - ref.y);
    const dz = Math.abs(point.z - ref.z);
    if (dx >= dy && dx >= dz) {
      point.y = ref.y;
      point.z = ref.z;
    } else if (dy >= dx && dy >= dz) {
      point.x = ref.x;
      point.z = ref.z;
    } else {
      point.x = ref.x;
      point.y = ref.y;
    }
    return point;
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
    const cached = this._ownerCache.get(mesh);
    if (cached && this.sceneManager.objects.includes(cached)) return cached;
    let target = mesh;
    while (target && !target.userData?.bimId) target = target.parent;
    const id = target?.userData?.bimId;
    const owner = id ? this.sceneManager.objects.find((item) => item.id === id) || null : null;
    if (owner) this._ownerCache.set(mesh, owner);
    return owner;
  }

  _isWorldVisible(object) {
    let current = object;
    while (current) {
      if (!current.visible) return false;
      current = current.parent;
    }
    return true;
  }

  _showScreenMarker(worldPoint, type, caption) {
    if (!this._screenMarker || !this._rect) return;
    const projected = this._projectToScreen(worldPoint);
    if (!projected) {
      this._screenMarker.style.display = 'none';
      return;
    }
    const parentRect = this._screenMarker.parentElement?.getBoundingClientRect?.() || { left: 0, top: 0 };
    this._screenMarker.style.left = `${this._rect.left - parentRect.left + projected.x}px`;
    this._screenMarker.style.top = `${this._rect.top - parentRect.top + projected.y}px`;
    this._screenMarker.style.color = SNAP_COLORS[type] || SNAP_COLORS.grid;
    this._screenMarker.style.display = 'block';
    this._screenMarker.dataset.snapType = type;
    const svg = this._screenMarker.querySelector('.snap-glyph');
    if (svg && svg.dataset.glyph !== type) {
      svg.innerHTML = SNAP_GLYPHS[type] || SNAP_GLYPHS.grid;
      svg.dataset.glyph = type;
    }
    const tag = this._screenMarker.querySelector('.snap-tag');
    if (tag) {
      const label = caption ?? SNAP_LABELS[type] ?? '';
      tag.textContent = label;
      tag.hidden = !label;
    }
  }

  _clearSnap(emit = true) {
    this.markerGroup.visible = false;
    if (this._screenMarker) this._screenMarker.style.display = 'none';
    this.lastSnap = null;
    this.lastSnapInfo = null;
    this.snapType = null;
    if (emit) this._emitSnapChange();
  }

  _emitSnapChange(force = false) {
    const point = this.lastSnapInfo?.point || null;
    const detail = {
      enabled: this.enabled,
      type: this.snapType,
      feature: this.lastSnapInfo?.feature || null,
      point: point ? point.toArray() : null,
      objectId: this.lastSnapInfo?.objectId || null,
      binding: this.lastSnapInfo?.binding ? {
        objectId: this.lastSnapInfo.binding.objectId,
        localPoint: [...this.lastSnapInfo.binding.localPoint],
      } : null,
    };
    const key = JSON.stringify(detail);
    if (!force && key === this._lastEventKey) return;
    this._lastEventKey = key;

    const target = this.sceneManager.renderer?.domElement;
    if (target && typeof CustomEvent !== 'undefined') {
      target.dispatchEvent(new CustomEvent('snap-change', { detail, bubbles: true }));
    }
  }

  getSnapPoint() {
    return this.lastSnap;
  }

  getSnapInfo() {
    if (!this.lastSnapInfo) return null;
    return {
      ...this.lastSnapInfo,
      point: this.lastSnapInfo.point.clone(),
      normal: this.lastSnapInfo.normal?.clone() || null,
      binding: this.lastSnapInfo.binding ? {
        objectId: this.lastSnapInfo.binding.objectId,
        localPoint: [...this.lastSnapInfo.binding.localPoint],
      } : null,
    };
  }

  dispose() {
    this.sceneManager.renderer?.domElement?.removeEventListener(
      'pointerleave', this._onPointerLeave);
    this.sceneManager.scene.remove(this.markerGroup);
    this._screenMarker?.remove();
    this._screenMarker = null;
    this._clearSnap(false);
  }
}
