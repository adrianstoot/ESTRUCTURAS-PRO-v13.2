import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// The section's local horizontal axis is shown as Z in the editor; Y remains vertical.
// Both axes use one high-contrast red so they read as a single reference system.
const AXES = [
  { key: 'x', label: 'Z', color: 0xe1434b, css: '#d93640' },
  { key: 'y', label: 'Y', color: 0xe1434b, css: '#d93640' },
];

/** Analytical references live outside solids, raycasting and clash bounds. */
export class ProfileAxes {
  constructor(sceneManager) {
    this.manager = sceneManager;
    this.enabled = true;
    this.entries = new Map();
    this.group = new THREE.Group();
    this.group.name = 'Ejes de inercia · referencias';
    sceneManager.scene.add(this.group);
    this.labels = new Map();
  }

  setEnabled(value) {
    this.enabled = !!value;
  }

  _label(axis) {
    if (this.labels.has(axis)) return this.labels.get(axis);
    const definition = AXES.find(item => item.key === axis);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(7, 7, 50, 50, 13); ctx.fill();
    ctx.strokeStyle = definition.css;
    ctx.lineWidth = 4; ctx.stroke();
    ctx.font = '700 34px Arial'; ctx.fillStyle = definition.css;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(definition.label, 32, 33);
    const material = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, depthWrite: false });
    material.toneMapped = false;
    this.labels.set(axis, material);
    return material;
  }

  _build(object) {
    const group = new THREE.Group();
    group.name = `${object.designation} · ejes`;
    const lines = new Map();
    for (const { key: axis, color } of AXES) {
      const geometry = new LineSegmentsGeometry().setPositions(new Float32Array(18));
      const material = new LineMaterial({ color, linewidth: 1.8, transparent: true, depthTest: false, depthWrite: false });
      material.toneMapped = false;
      // A white rim keeps the red arrows readable on both steel and the grid.
      const haloMaterial = new LineMaterial({ color: 0xffffff, linewidth: 3.4, transparent: true, opacity: .92, depthTest: false, depthWrite: false });
      haloMaterial.toneMapped = false;
      const halo = new LineSegments2(geometry, haloMaterial);
      halo.renderOrder = 24; halo.frustumCulled = false;
      const line = new LineSegments2(geometry, material);
      line.renderOrder = 25;
      line.frustumCulled = false;
      group.add(halo, line); lines.set(axis, { line, halo });
    }
    const labels = AXES.flatMap(({ key: axis }) => ['start', 'end'].map(at => {
      const sprite = new THREE.Sprite(this._label(axis));
      sprite.renderOrder = 26;
      sprite.frustumCulled = false;
      group.add(sprite);
      return { axis, at, sprite };
    }));
    this.group.add(group);
    return { mesh: object.mesh, group, lines, labels };
  }

  _remove(entry) {
    this.group.remove(entry.group);
    for (const { line, halo } of entry.lines.values()) { line.geometry.dispose(); line.material.dispose(); halo.material.dispose(); }
  }

  update() {
    const profiles = this.manager.objects.filter(object => object.type === 'profile' && object.mesh && object.getInertiaReferences);
    const ids = new Set(profiles.map(object => object.id));
    for (const [id, entry] of this.entries) if (!ids.has(id)) { this._remove(entry); this.entries.delete(id); }
    for (const object of profiles) {
      let entry = this.entries.get(object.id);
      if (!entry || entry.mesh !== object.mesh) {
        if (entry) this._remove(entry);
        entry = this._build(object); this.entries.set(object.id, entry);
      }
      entry.group.visible = this.enabled && object.mesh.visible && object.params.showInertiaAxes !== false;
      if (!entry.group.visible) continue;
      object.sectionGroup.updateWorldMatrix(true, false);
      const matrix = object.sectionGroup.matrixWorld.elements;
      const dirty = !entry.matrix || matrix.some((value, i) => value !== entry.matrix[i]);
      if (dirty) {
        entry.matrix = [...matrix];
        const refs = entry.refs = object.getInertiaReferences();
        const size = Math.min(object.sectionGeometry.h, object.sectionGeometry.b) / 1000;
        const sectionNormal = object.sectionGroup.localToWorld(new THREE.Vector3(0, 0, 1))
          .sub(object.sectionGroup.localToWorld(new THREE.Vector3(0, 0, 0))).normalize();
        for (const [axis, { line }] of entry.lines) {
          const segments = refs.segments.filter(segment => segment.axis === axis && (segment.at === 'start' || segment.at === 'end'));
          const positions = [];
          segments.forEach(({ a, b }) => {
            const direction = b.clone().sub(a).normalize();
            const length = a.distanceTo(b);
            const arrowLength = Math.min(length * .11, size * .072);
            const arrowHalfWidth = arrowLength * .48;
            const extension = size * .025;
            const side = sectionNormal.clone().cross(direction).normalize();
            const start = a.clone().addScaledVector(direction, -extension);
            const end = b.clone().addScaledVector(direction, extension);
            positions.push(start.x, start.y, start.z, end.x, end.y, end.z);
            for (const [tip, inward] of [[start, direction], [end, direction.clone().negate()]]) {
              const base = tip.clone().addScaledVector(inward, arrowLength);
              for (const sign of [-1, 1]) {
                const wing = base.clone().addScaledVector(side, arrowHalfWidth * sign);
                positions.push(tip.x, tip.y, tip.z, wing.x, wing.y, wing.z);
              }
            }
          });
          line.geometry.setPositions(positions);
        }
      }
      const refs = entry.refs;
      for (const { line, halo } of entry.lines.values()) {
        line.material.opacity = 1;
        line.material.linewidth = object._isSelected ? 2.1 : 1.8;
        halo.material.linewidth = object._isSelected ? 3.8 : 3.4;
      }
      // Both member-end caps are labelled so Y/Z stay clear on tall columns too.
      const showLabels = object._isSelected || profiles.length === 1;
      for (const { axis, at, sprite: label } of entry.labels) {
        label.visible = showLabels;
        if (!showLabels) continue;
        const segment = refs.segments.find(item => item.axis === axis && item.at === at);
        if (!segment) { label.visible = false; continue; }
        const anchor = segment.b.clone();
        label.visible = true;
        label.position.copy(anchor);
        const camera = this.manager.camera;
        const depth = -label.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
        label.visible = depth > camera.near;
        const px = camera.isOrthographicCamera ? (camera.top - camera.bottom) / camera.zoom / this.manager.container.clientHeight
          : 2 * Math.max(camera.near, depth) * Math.tan(camera.fov * Math.PI / 360) / this.manager.container.clientHeight;
        label.scale.setScalar(px * 18);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        // Nudge each badge outward from the cross-section, away from the steel face.
        const center = refs.points.find(point => point.at === at)?.point;
        const screenDirection = center ? anchor.clone().sub(center) : new THREE.Vector3();
        const sx = screenDirection.dot(right), sy = screenDirection.dot(up);
        const screenLength = Math.hypot(sx, sy);
        if (screenLength > 1e-8) {
          label.position.addScaledVector(right, px * 9 * sx / screenLength);
          label.position.addScaledVector(up, px * 9 * sy / screenLength);
        } else {
          label.position.addScaledVector(axis === 'x' ? right : up, px * 9);
        }
      }
    }
  }
}
