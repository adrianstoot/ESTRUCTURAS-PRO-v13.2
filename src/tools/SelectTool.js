import * as THREE from 'three';

const DESTINATION_LABELS = {
  vertex: 'Vértice',
  edge: 'Arista',
  midpoint: 'Punto medio',
  intersection: 'Intersección',
  hole: 'Centro de taladro',
  face: 'Punto en cara',
};

/**
 * SelectTool — Click to select/deselect BIM objects in the scene.
 * Finds the parent BIMElement of any clicked mesh child.
 */
export class SelectTool {
  constructor(sceneManager, snapManager, onSelect) {
    this.sceneManager = sceneManager;
    this.snapManager = snapManager;
    this.onSelect = onSelect;
    this.selected = null;
    this.selectedSet = new Set();
    this.vertexAnchor = null;
    this.awaitingAnchorTarget = false;
    if (sceneManager.container) this._createAnchorGuide();
  }

  _createAnchorGuide() {
    const guidance = document.createElement('div');
    guidance.className = 'gizmo-anchor-hint';
    guidance.innerHTML = '<strong>Punto de origen</strong><span>El gizmo queda centrado. Haz clic en el vértice o la arista de destino</span><button type="button" title="Cancelar el encaje (Esc)" aria-label="Cancelar el encaje por vértices">Esc</button>';
    guidance.querySelector('button').addEventListener('click', () => this.cancelAnchor());
    guidance.setAttribute('role', 'status');
    guidance.hidden = true;
    this.sceneManager.container.append(guidance);
    this.anchorHint = guidance;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(6, 3));
    geometry.setAttribute('lineDistance', new THREE.Float32BufferAttribute(2, 1));
    const material = new THREE.LineDashedMaterial({
      color: 0x0088b9,
      dashSize: 1,
      gapSize: 0.6,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const guide = new THREE.Line(geometry, material);
    guide.name = 'Guía de encaje por vértice';
    guide.visible = false;
    guide.frustumCulled = false;
    guide.renderOrder = 505;
    this.sceneManager.scene.add(guide);
    this.anchorGuide = guide;
  }

  _setAnchorGuide(target) {
    const guide = this.anchorGuide;
    if (!guide) return;
    const anchor = this.vertexAnchor?.point || this.sceneManager.selectionTransform.pivot.position;
    guide.visible = Boolean(target && target.distanceToSquared(anchor) > 1e-12);
    if (!guide.visible) return;
    const positions = guide.geometry.attributes.position;
    positions.setXYZ(0, anchor.x, anchor.y, anchor.z);
    positions.setXYZ(1, target.x, target.y, target.z);
    positions.needsUpdate = true;
    const camera = this.sceneManager.camera;
    const screenA = anchor.clone().project(camera);
    const screenB = target.clone().project(camera);
    const canvas = this.sceneManager.renderer.domElement;
    const distance = Math.hypot((screenB.x - screenA.x) * canvas.clientWidth, (screenB.y - screenA.y) * canvas.clientHeight) / 2;
    const lineDistance = guide.geometry.attributes.lineDistance;
    lineDistance.setX(1, distance / 6);
    lineDistance.needsUpdate = true;
  }

  _canUseAnchor(event) {
    const section = this.sceneManager.sectionViews;
    return !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
      && !this.sceneManager._isDragging && !(section?.active && section.editing);
  }

  _getAnchorSnap(event) {
    const transform = this.sceneManager.selectionTransform;
    if (this.vertexAnchor && this.sceneManager.transformControls.object !== transform.pivot) this._finishAnchor();
    const moving = this.awaitingAnchorTarget ? transform.members : [];
    const snap = this.snapManager.findGizmoSnap(event, moving);
    return [snap, Boolean(snap && moving.length && !moving.includes(snap.bimObject))];
  }

  updateAnchorHover(event) {
    if (!this._canUseAnchor(event) || event.buttons) {
      this._setAnchorGuide(null);
      return null;
    }
    const [snap, isTarget] = this._getAnchorSnap(event);
    this._setAnchorGuide(isTarget ? snap.point : null);
    if (!snap && !this.awaitingAnchorTarget) return null;
    const caption = snap && (isTarget
      ? `Encajar · ${DESTINATION_LABELS[snap.type]}`
      : this.awaitingAnchorTarget ? `Origen · ${DESTINATION_LABELS[snap.type]}` : 'Clic para elegir el punto de origen');
    this.snapManager.showGizmoSnap(snap, caption);
    return { point: snap?.point };
  }

  handleAnchorClick(event) {
    if (!this._canUseAnchor(event)) return false;
    const [snap, isTarget] = this._getAnchorSnap(event);
    if (!snap) return false;
    if (isTarget) {
      const sourcePoint = this.vertexAnchor?.point;
      const moved = this.sceneManager.snapGizmoToPoint(snap.point, sourcePoint);
      const alreadyCoincident = sourcePoint?.distanceToSquared(snap.point) <= 1e-16;
      if (!moved && !alreadyCoincident) return false;
      this.awaitingAnchorTarget = false;
      this.anchorHint.hidden = true;
      this._setAnchorGuide(null);
      this.snapManager.showGizmoSnap(snap, alreadyCoincident ? 'Puntos coincidentes' : 'Vértices unidos');
      return true;
    }
    const owner = snap.bimObject;
    const members = this.selectedSet.has(owner) ? [...this.selectedSet] : [owner];
    this.selectObjects(members, owner, { point: snap.point, owner });
    this.snapManager.showGizmoSnap(snap, 'Punto de origen');
    return true;
  }

  clearAnchorHover() {
    this._setAnchorGuide(null);
  }

  cancelAnchor() {
    if (!this.vertexAnchor) return false;
    this._finishAnchor();
    this.sceneManager.attachSelection([...this.selectedSet]);
    this.snapManager.showGizmoSnap(null);
    return true;
  }

  _finishAnchor() {
    this.vertexAnchor = null;
    this.awaitingAnchorTarget = false;
    if (this.anchorHint) this.anchorHint.hidden = true;
    this._setAnchorGuide(null);
  }

  handleClick(event) {
    const rect = this.sceneManager.renderer.domElement.getBoundingClientRect();
    const mouse = {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };

    this.sceneManager.setCameraRay(this.sceneManager.raycaster, mouse);
    const selectables = this.sceneManager.getSelectableObjects();
    const rawHits = this.sceneManager.raycaster.intersectObjects(selectables, true);
    const hits = this.sceneManager.visibleSectionHits?.(rawHits) || rawHits;

    let clickedObj = null;
    if (hits.length > 0) {
      let target = hits[0].object;
      while (target && !target.userData?.bimId) target = target.parent;
      if (target && target.userData?.bimId) {
        clickedObj = this.sceneManager.objects.find(o => o.id === target.userData.bimId);
      }
    }

    this.selectObject(clickedObj, event);
  }

  selectObject(object, event = {}) {
    this.sceneManager.clearHover?.();
    const ctrl = event.ctrlKey || event.metaKey, additive = ctrl || event.shiftKey;
    const group = object?.params?.assemblyId;
    const targets = object ? (ctrl && group
      ? this.sceneManager.objects.filter(item => item.params?.assemblyId === group && item.mesh?.visible !== false)
      : [object]) : [];
    if (!additive) return this.selectObjects(targets, object);
    const remove = targets.length && targets.every(item=>this.selectedSet.has(item));
    for (const item of targets) {
      if (remove) { this.selectedSet.delete(item); item.setSelected(false); }
      else { this.selectedSet.add(item); item.setSelected(true); }
    }
    this.selected = object && this.selectedSet.has(object) ? object : [...this.selectedSet].at(-1) || null;
    this._notify();
  }

  selectObjects(objects, primary = objects.at(-1), anchor = null) {
    this.sceneManager.clearHover?.();
    this.selectedSet.forEach(item=>item.setSelected(false)); this.selectedSet.clear();
    for (const item of objects) { item.setSelected(true); this.selectedSet.add(item); }
    this.selected = primary && this.selectedSet.has(primary) ? primary : [...this.selectedSet].at(-1) || null;
    this._notify(anchor);
  }

  _notify(anchor = null) {
    this._finishAnchor();
    this.sceneManager.attachSelection([...this.selectedSet], anchor);
    if (anchor) {
      this.vertexAnchor = anchor;
      this.awaitingAnchorTarget = true;
      this.anchorHint.hidden = false;
    }
    this.onSelect?.(this.selected, this.selectedSet);
  }
}
