import * as THREE from 'three';

/**
 * Decompose the cap triangulation of a straight plate into triangular prisms.
 * The mesh supplies the effective contour, including holes and rounded corners.
 * Bevels and compound meshes are left to broad phase.
 */
export function getPlatePrisms(plate) {
  const { mesh, params } = plate;
  if (plate.type !== 'plate' || !mesh?.isMesh || Number(params.edgeBevel) > 1e-6) return null;
  mesh.updateWorldMatrix(true, false);
  const { geometry, matrixWorld } = mesh;
  const positions = geometry.getAttribute('position');
  if (!positions || Math.abs(matrixWorld.determinant()) < 1e-14) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  if (max.z - min.z <= 1e-7) return null;
  const index = geometry.getIndex();
  const count = index?.count ?? positions.count;
  const prisms = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const cap = [0, 1, 2].map(offset => new THREE.Vector3()
      .fromBufferAttribute(positions, index ? index.getX(i + offset) : i + offset));
    if (cap.some(point => Math.abs(point.z - max.z) > 1e-7)) continue;
    if (new THREE.Triangle(...cap).getArea() <= 1e-12) continue;
    const bottom = cap.map(point => point.clone().setZ(min.z).applyMatrix4(matrixWorld));
    const top = cap.map(point => point.applyMatrix4(matrixWorld));
    const vertices = [...bottom, ...top];
    const extrusion = top[0].clone().sub(bottom[0]).normalize();
    const sides = bottom.map((point, j) => bottom[(j + 1) % 3].clone().sub(point).normalize());
    const axes = [
      sides[0].clone().cross(sides[1]).normalize(),
      ...sides.map(side => side.clone().cross(extrusion).normalize()),
    ];
    prisms.push({ vertices, axes, edges: [...sides, extrusion], box: new THREE.Box3().setFromPoints(vertices) });
  }
  return prisms.length ? prisms : null;
}

function isSeparatingAxis(axis, a, b, tolerance) {
  if (axis.lengthSq() < 1e-14) return false;
  axis.normalize();
  // Offset by a common origin so large model coordinates do not affect the test.
  const origin = a[0];
  const project = point => axis.x * (point.x - origin.x) + axis.y * (point.y - origin.y)
    + axis.z * (point.z - origin.z);
  const left = a.map(project);
  const right = b.map(project);
  return Math.min(Math.max(...left), Math.max(...right))
    - Math.max(Math.min(...left), Math.min(...right)) <= tolerance;
}

/**
 * Separating axis test for convex triangular prisms. The axes of both face sets
 * and the cross products of non-parallel edges cover every possible separation.
 */
export function platePrismsInterfere(first, second, tolerance = 0.00005) {
  const cross = new THREE.Vector3();
  return first.some(a => second.some(b => {
    if (!a.box.intersectsBox(b.box)) return false;
    if ([...a.axes, ...b.axes].some(axis => isSeparatingAxis(axis, a.vertices, b.vertices, tolerance))) return false;
    return !a.edges.some(left => b.edges.some(right =>
      isSeparatingAxis(cross.crossVectors(left, right), a.vertices, b.vertices, tolerance)));
  }));
}
