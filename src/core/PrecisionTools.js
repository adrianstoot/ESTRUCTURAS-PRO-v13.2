import * as THREE from 'three';

const AXIS_INDEX = { x: 0, y: 1, z: 2 };
const NON_PLANAR_OR_NON_STEEL_PLATES = new Set([
  'concrete', 'neoprene', 'rocker-pin', 'cleat', 'slotted-angle', 'support-bracket',
]);

/**
 * Compute world-space translation vectors (metres) for ArchiCAD-style parallel copy.
 */
export function computeParallelCopyOffsets({ axis = 'x', distanceMm = 200, count = 1, bothSides = false } = {}) {
  const key = String(axis || 'x').toLowerCase();
  const distM = (Number(distanceMm) || 0) / 1000;
  const n = Math.max(1, Math.min(20, Math.round(Number(count) || 1)));
  if (!Number.isFinite(distM) || Math.abs(distM) < 1e-6) return [];

  const dir = new THREE.Vector3(key === 'x' ? 1 : 0, key === 'y' ? 1 : 0, key === 'z' ? 1 : 0);
  const offsets = [];
  for (let i = 1; i <= n; i++) {
    offsets.push(dir.clone().multiplyScalar(distM * i));
    if (bothSides) offsets.push(dir.clone().multiplyScalar(-distM * i));
  }
  return offsets;
}

/**
 * Measure an object's world bounding box and true engineering reference center.
 * For fasteners (bolts, J/L anchors), the shank centerline (mesh world position) is
 * used instead of the J-hook bounding-box midpoint so anchors align by their axis!
 */
function objectBounds(obj) {
  if (!obj?.mesh) return null;
  obj.mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj.mesh);
  if (box.isEmpty()) {
    const p = obj.mesh.getWorldPosition(new THREE.Vector3());
    box.set(p, p);
  }
  return box;
}

function objectAxisCenter(obj, box) {
  if (obj?.type === 'fastener' && obj.mesh) {
    return obj.mesh.getWorldPosition(new THREE.Vector3());
  }
  return box.getCenter(new THREE.Vector3());
}

/**
 * Align 2+ BIM objects along axis ('x' | 'y' | 'z') using mode ('first' | 'center' | 'min' | 'max').
 * Returns number of moved objects.
 */
export function alignObjects(objects = [], { axis = 'x', mode = 'first' } = {}) {
  const valid = objects.filter(o => o?.mesh && o.type !== 'weld');
  if (valid.length < 2) return 0;
  const key = String(axis || 'x').toLowerCase();
  if (!(key in AXIS_INDEX)) return 0;

  const entries = valid.map(obj => {
    const box = objectBounds(obj);
    const center = objectAxisCenter(obj, box);
    return { obj, box, center };
  });

  let targetValue = entries[0].center[key];
  if (mode === 'center') {
    const min = Math.min(...entries.map(e => e.box.min[key]));
    const max = Math.max(...entries.map(e => e.box.max[key]));
    targetValue = (min + max) / 2;
  } else if (mode === 'min') {
    targetValue = Math.min(...entries.map(e => e.box.min[key]));
  } else if (mode === 'max') {
    targetValue = Math.max(...entries.map(e => e.box.max[key]));
  }

  let moved = 0;
  for (const entry of entries) {
    const ref = mode === 'min' ? entry.box.min[key]
      : mode === 'max' ? entry.box.max[key]
      : entry.center[key];
    const delta = targetValue - ref;
    if (Math.abs(delta) > 1e-6) {
      entry.obj.mesh.position[key] += delta;
      entry.obj.mesh.updateMatrixWorld(true);
      moved++;
    }
  }
  return moved;
}

/**
 * Evenly distribute 3+ BIM objects along axis ('x' | 'y' | 'z') keeping first and last fixed.
 */
export function distributeObjects(objects = [], axis = 'x') {
  const valid = objects.filter(o => o?.mesh && o.type !== 'weld');
  if (valid.length < 3) return 0;
  const key = String(axis || 'x').toLowerCase();
  if (!(key in AXIS_INDEX)) return 0;

  const entries = valid.map(obj => {
    const box = objectBounds(obj);
    return { obj, center: objectAxisCenter(obj, box) };
  }).sort((a, b) => a.center[key] - b.center[key]);

  const start = entries[0].center[key];
  const end = entries[entries.length - 1].center[key];
  const span = end - start;
  if (Math.abs(span) < 1e-6) return 0;

  let moved = 0;
  for (let i = 1; i < entries.length - 1; i++) {
    const desired = start + (span * i) / (entries.length - 1);
    const delta = desired - entries[i].center[key];
    if (Math.abs(delta) > 1e-6) {
      entries[i].obj.mesh.position[key] += delta;
      entries[i].obj.mesh.updateMatrixWorld(true);
      moved++;
    }
  }
  return moved;
}

/**
 * Find the steel plate hosting a world point near its local plane and inside its U/V bounds.
 */
export function findHostPlateForPoint(worldPoint, objects = [], maxPlaneDistM = 0.085) {
  if (!worldPoint) return null;
  let best = null;
  let bestDist = Infinity;
  for (const obj of objects) {
    if (!isSteelHostPlate(obj)) continue;
    obj.mesh.updateMatrixWorld(true);
    const local = obj.mesh.worldToLocal(worldPoint.clone());
    const halfW = (Number(obj.params?.width) || 0.3) / 2 + 0.03;
    const halfH = (Number(obj.params?.height) || 0.3) / 2 + 0.03;
    const halfT = (Number(obj.params?.thickness) || 0.02) / 2;
    const distPlane = Math.abs(local.z);
    if (Math.abs(local.x) <= halfW && Math.abs(local.y) <= halfH && distPlane <= halfT + maxPlaneDistM) {
      if (distPlane < bestDist) {
        bestDist = distPlane;
        best = obj;
      }
    }
  }
  return best;
}

export function isSteelHostPlate(object) {
  return object?.type === 'plate' && object.mesh && object.mesh.visible !== false
    && !NON_PLANAR_OR_NON_STEEL_PLATES.has(object.params?.subtype);
}

export function resolveHostPlate(reference, selection = [], objects = []) {
  return selection.find(isSteelHostPlate)
    || objects.find(object => reference?.params?.hostPlateId === object.id && isSteelHostPlate(object))
    || findHostPlateForPoint(reference?.mesh?.getWorldPosition(new THREE.Vector3()), objects);
}

export function fastenerPlacementDirection(subtype, snapType, normal, onSurface) {
  const up = new THREE.Vector3(0, 1, 0);
  const direction = normal?.clone().normalize() || up.clone();
  if (!direction.lengthSq() || snapType === 'grid') return up;
  if (subtype === 'anchor' && (!onSurface || Math.abs(direction.y) > 0.999)) return up;
  return direction;
}

/**
 * Center selected objects onto a host plate's U/V center (preserving their elevation along plate normal W).
 */
export function centerOnHostPlate(objects = [], plate) {
  if (!plate?.mesh) return 0;
  plate.mesh.updateMatrixWorld(true);
  const valid = objects.filter(o => o?.mesh && o !== plate && o.type !== 'weld');
  if (!valid.length) return 0;

  let moved = 0;
  for (const obj of valid) {
    const box = objectBounds(obj);
    const centerWorld = objectAxisCenter(obj, box);
    const local = plate.mesh.worldToLocal(centerWorld.clone());
    const targetLocal = new THREE.Vector3(0, 0, local.z);
    const targetWorld = plate.mesh.localToWorld(targetLocal);
    const delta = targetWorld.sub(centerWorld);
    if (delta.lengthSq() > 1e-10) {
      obj.mesh.position.add(delta);
      obj.mesh.updateMatrixWorld(true);
      moved++;
    }
  }
  return moved;
}

/**
 * Snap a fastener placement point onto a host plate's local 5 mm grid AND auto-align
 * along U/V (and mirror symmetry -U/-V) with existing fasteners already on that plate!
 */
export function snapFastenerToPlate(worldPoint, plate, allObjects = [], { gridMm = 5, alignTolMm = 14 } = {}) {
  if (!worldPoint || !plate?.mesh) {
    return { point: worldPoint?.clone?.() || new THREE.Vector3(), uMm: 0, vMm: 0, alignedU: false, alignedV: false, mirrored: false };
  }
  plate.mesh.updateMatrixWorld(true);
  const local = plate.mesh.worldToLocal(worldPoint.clone());
  const stepM = Math.max(0.001, gridMm / 1000);
  const tolM = Math.max(0.002, alignTolMm / 1000);

  // Snap to plate-local clean mm grid first.
  let u = Math.round(local.x / stepM) * stepM;
  let v = Math.round(local.y / stepM) * stepM;
  let alignedU = false;
  let alignedV = false;
  let mirrored = false;

  // Inspect existing fasteners hosted near this plate to snap into crisp aligned rows/columns or symmetry!
  const halfW = (Number(plate.params?.width) || 0.3) / 2 + 0.02;
  const halfH = (Number(plate.params?.height) || 0.3) / 2 + 0.02;
  const peerLocals = [];
  for (const obj of allObjects) {
    if (obj?.type !== 'fastener' || !obj.mesh || obj.mesh.visible === false) continue;
    obj.mesh.updateMatrixWorld(true);
    const pWorld = obj.mesh.getWorldPosition(new THREE.Vector3());
    const pLocal = plate.mesh.worldToLocal(pWorld);
    if (Math.abs(pLocal.x) <= halfW && Math.abs(pLocal.y) <= halfH && Math.abs(pLocal.z) <= 0.65) {
      peerLocals.push(pLocal);
    }
  }

  let bestDu = tolM;
  let bestDv = tolM;
  for (const peer of peerLocals) {
    // Direct alignment with existing column U or mirror -U
    const duDirect = Math.abs(local.x - peer.x);
    if (duDirect < bestDu) { bestDu = duDirect; u = peer.x; alignedU = true; }
    const duMirror = Math.abs(local.x + peer.x);
    if (Math.abs(peer.x) > 0.015 && duMirror < bestDu) { bestDu = duMirror; u = -peer.x; alignedU = true; mirrored = true; }

    // Direct alignment with existing row V or mirror -V
    const dvDirect = Math.abs(local.y - peer.y);
    if (dvDirect < bestDv) { bestDv = dvDirect; v = peer.y; alignedV = true; }
    const dvMirror = Math.abs(local.y + peer.y);
    if (Math.abs(peer.y) > 0.015 && dvMirror < bestDv) { bestDv = dvMirror; v = -peer.y; alignedV = true; mirrored = true; }
  }

  // Clamp politely inside plate face (leaving at least 12 mm from edge if plate is large enough)
  const wM = Number(plate.params?.width) || 0;
  const hM = Number(plate.params?.height) || 0;
  if (wM > 0.05) u = THREE.MathUtils.clamp(u, -wM / 2 + 0.012, wM / 2 - 0.012);
  if (hM > 0.05) v = THREE.MathUtils.clamp(v, -hM / 2 + 0.012, hM / 2 - 0.012);

  const snappedWorld = plate.mesh.localToWorld(new THREE.Vector3(u, v, local.z));
  const edgeU = wM > 0 ? Math.max(0, wM / 2 - Math.abs(u)) * 1000 : 0;
  const edgeV = hM > 0 ? Math.max(0, hM / 2 - Math.abs(v)) * 1000 : 0;
  return {
    point: snappedWorld,
    uMm: Math.round(u * 1000),
    vMm: Math.round(v * 1000),
    alignedU,
    alignedV,
    mirrored,
    edgeMinMm: Math.round(Math.min(edgeU, edgeV)),
  };
}

/**
 * Given 1 fastener placed off-center on a plate, compute the exact world translation deltas
 * to generate the missing symmetric corners: (-u, v), (u, -v), (-u, -v).
 */
export function computeFourCornerSymmetryDeltas(fastener, plate, allObjects = []) {
  if (!fastener?.mesh || !plate?.mesh) return [];
  plate.mesh.updateMatrixWorld(true);
  fastener.mesh.updateMatrixWorld(true);
  const originWorld = fastener.mesh.getWorldPosition(new THREE.Vector3());
  const local = plate.mesh.worldToLocal(originWorld.clone());
  const u = local.x;
  const v = local.y;
  if (Math.abs(u) < 0.01 || Math.abs(v) < 0.01) return [];

  const candidates = [
    new THREE.Vector3(-u, v, local.z),
    new THREE.Vector3(u, -v, local.z),
    new THREE.Vector3(-u, -v, local.z),
  ];

  const existingFasteners = allObjects.filter(o => o?.type === 'fastener' && o !== fastener && o.mesh);
  const deltas = [];
  for (const candLocal of candidates) {
    const targetWorld = plate.mesh.localToWorld(candLocal.clone());
    // Skip if another fastener already sits within 12 mm in U/V
    const alreadyThere = existingFasteners.some(peer => {
      const peerLocal = plate.mesh.worldToLocal(peer.mesh.getWorldPosition(new THREE.Vector3()));
      return peerLocal.distanceTo(candLocal) < 0.012;
    });
    if (!alreadyThere) {
      deltas.push(targetWorld.sub(originWorld));
    }
  }
  return deltas;
}
