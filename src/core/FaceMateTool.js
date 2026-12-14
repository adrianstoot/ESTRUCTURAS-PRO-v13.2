import * as THREE from 'three';

/**
 * Compute exact world position and quaternion to mate `movingObj`'s source face
 * cleanly against a destination face at 0.00 mm contact (zero gap, zero overlap).
 * - Rotates `movingObj` so `sourceNormal` opposes `targetNormal` (-targetNormal).
 * - If `snapPoint === false` (default), translates flush along `targetNormal` (plane-to-plane
 *   closing the exact perpendicular gap without drifting sideways!).
 * - If `snapPoint === true` (Shift+click), places `sourcePoint` directly on `targetPoint`.
 */
export function computeFaceToFaceTransform({
  movingObj,
  sourcePoint,
  sourceNormal,
  targetPoint,
  targetNormal,
  snapPoint = false,
}) {
  if (!movingObj?.mesh || !sourcePoint || !sourceNormal || !targetPoint || !targetNormal) return null;
  movingObj.mesh.updateMatrixWorld(true);

  const nSrc = sourceNormal.clone().normalize();
  const nDst = targetNormal.clone().normalize();
  const desiredSrcNormal = nDst.clone().negate();

  // Compute minimal rotation quaternion bringing nSrc -> -nDst
  const dot = THREE.MathUtils.clamp(nSrc.dot(desiredSrcNormal), -1, 1);
  const deltaQ = new THREE.Quaternion();
  deltaQ.setFromUnitVectors(nSrc, desiredSrcNormal);

  const origPos = movingObj.mesh.getWorldPosition(new THREE.Vector3());
  const origQuat = movingObj.mesh.getWorldQuaternion(new THREE.Quaternion());
  const newQuat = deltaQ.clone().multiply(origQuat).normalize();

  // Position of sourcePoint after rotating movingObj around its origin
  const relSrc = sourcePoint.clone().sub(origPos).applyQuaternion(deltaQ);
  const rotatedSrcPoint = origPos.clone().add(relSrc);

  let translation;
  if (snapPoint) {
    translation = targetPoint.clone().sub(rotatedSrcPoint);
  } else {
    // Exact perpendicular plane flush along nDst so alignment along the other 2 axes stays intact!
    const signedDist = rotatedSrcPoint.clone().sub(targetPoint).dot(nDst);
    translation = nDst.clone().multiplyScalar(-signedDist);
  }

  const newPos = origPos.clone().add(translation);
  const rotatedDeg = Math.round(THREE.MathUtils.radToDeg(Math.acos(dot)) * 10) / 10;
  const gapClosedMm = Math.round(translation.length() * 1000 * 100) / 100;
  return { position: newPos, quaternion: newQuat, rotatedDeg, gapClosedMm };
}

/**
 * Apply the computed face-to-face mate directly onto `movingObj`.
 */
export function applyFaceToFaceMate(params) {
  const result = computeFaceToFaceTransform(params);
  if (!result || !params.movingObj?.mesh) return null;
  const { movingObj } = params;
  movingObj.mesh.quaternion.copy(result.quaternion);
  movingObj.mesh.position.copy(result.position);
  movingObj.mesh.updateMatrixWorld(true);
  return result;
}

/**
 * Interactive 2-click "Cara contra cara" assembly mate tool.
 */
export class FaceMateTool {
  constructor(sceneManager, { onComplete, toast } = {}) {
    this.sceneManager = sceneManager;
    this.onComplete = onComplete || (() => {});
    this.toast = toast || (() => {});
    this.active = false;
    this.source = null; // { obj, point, normal }
    this._markerGroup = null;
    this._hint = null;
  }

  setActive(active) {
    const next = !!active;
    if (next === this.active) return;
    this.active = next;
    this.source = null;
    this._clearMarker();
    const canvas = this.sceneManager?.renderer?.domElement;
    if (canvas) canvas.style.cursor = next ? 'crosshair' : '';
    this._setHint(next ? 'Acoplar cara contra cara · 1/2: haz clic en la cara de la pieza que quieres mover · Esc cancela' : '');
  }

  cancel() {
    this.setActive(false);
  }

  handleClick(event) {
    if (!this.active || (event?.button != null && event.button !== 0)) return false;
    const hit = this.sceneManager.getSurfaceHitAtMouse(event);
    if (!hit || !hit.objectId) {
      this._setHint('Haz clic sobre una cara sólida de una pieza del modelo · Esc cancela', true);
      return false;
    }
    const obj = this.sceneManager.objects.find(o => o.id === hit.objectId);
    if (!obj || obj.type === 'weld') {
      this._setHint('Selecciona una pieza estructural (perfil, chapa, placa o bloque H.A.).', true);
      return false;
    }

    if (!this.source) {
      this.source = { obj, point: hit.point.clone(), normal: hit.normal.clone().normalize() };
      this._showMarker(this.source.point, this.source.normal);
      this._setHint(`Cara 1 fijada en ${obj.designation} · 2/2: clic en la cara destino (0,00 mm · Mayús: coincide punto exacto)`);
      return true;
    }

    if (obj.id === this.source.obj.id) {
      this._setHint('Selecciona la cara de OTRA pieza diferente como destino.', true);
      return false;
    }

    const res = applyFaceToFaceMate({
      movingObj: this.source.obj,
      sourcePoint: this.source.point,
      sourceNormal: this.source.normal,
      targetPoint: hit.point,
      targetNormal: hit.normal,
      snapPoint: Boolean(event.shiftKey),
    });

    const movedObj = this.source.obj;
    this.setActive(false);
    if (res) {
      this.onComplete(movedObj, obj, res);
      const rotNote = res.rotatedDeg > 0.5 ? ` · giro ${res.rotatedDeg}°` : '';
      this.toast(`Cara contra cara · ${movedObj.designation} apoyado sobre ${obj.designation} (0,00 mm${rotNote})`, 3600);
    }
    return true;
  }

  _showMarker(point, normal) {
    this._clearMarker();
    const g = new THREE.Group();
    g.name = '__FaceMateMarker';
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.008, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x2b75a1, depthTest: false }),
    );
    dot.position.copy(point);
    dot.renderOrder = 950;
    g.add(dot);

    const arrow = new THREE.ArrowHelper(normal, point, 0.14, 0x2b75a1, 0.036, 0.022);
    arrow.renderOrder = 951;
    g.add(arrow);
    this._markerGroup = g;
    this.sceneManager.scene.add(g);
  }

  _clearMarker() {
    if (!this._markerGroup) return;
    this.sceneManager.scene.remove(this._markerGroup);
    this._markerGroup.traverse(c => {
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    });
    this._markerGroup = null;
  }

  _setHint(text, warning = false) {
    if (typeof document === 'undefined' || !this.sceneManager?.container) return;
    if (!this._hint) {
      this._hint = document.createElement('div');
      this._hint.className = 'weld-tool-hint';
      this.sceneManager.container.appendChild(this._hint);
    }
    this._hint.hidden = !text;
    this._hint.classList.toggle('is-warning', warning);
    this._hint.textContent = text;
  }
}
