import * as THREE from 'three';
import { cutSurface } from '../core/CutSurface.js';

const TOLERANCE = 1e-7;
const JOIN_TOLERANCE = 8e-7;
const MAX_CUTS = 12;

const bounded = (value, min, max, fallback = min) => {
  const number = Number(value);
  return Number.isFinite(number) ? THREE.MathUtils.clamp(number, min, max) : fallback;
};

/** Fabrication cuts are expressed in the unrotated profile section's local axes. */
export function normalizeBeamCut(cut) {
  if (!cut || typeof cut !== 'object') return null;
  const end = cut.end === 'end' ? 'end' : 'start';
  if (cut.kind === 'notch') return {
    kind: 'notch', end, side: cut.side === 'bottom' ? 'bottom' : 'top',
    run: bounded(cut.run, 1, 100000), depth: bounded(cut.depth, 1, 10000),
  };
  if (cut.kind === 'miter') return {
    kind: 'miter', end, axis: cut.axis === 'x' ? 'x' : 'y',
    angle: bounded(cut.angle, -60, 60, 0), setback: bounded(cut.setback, 0, 100000),
  };
  if (cut.kind === 'longitudinal') return {
    kind: 'longitudinal', keep: cut.keep === 'below' ? 'below' : 'above',
    startHeight: bounded(cut.startHeight, 0, 100, 50),
    endHeight: bounded(cut.endHeight, 0, 100, 50),
  };
  return null;
}

export function normalizeBeamCuts(cuts) {
  return Array.isArray(cuts) ? cuts.slice(0, MAX_CUTS).map(normalizeBeamCut).filter(Boolean) : [];
}

export function beamCutKey(cut) {
  if (cut.kind === 'longitudinal') return cut.kind;
  if (cut.kind === 'notch') return [cut.kind, cut.end, cut.side].join(':');
  return [cut.kind, cut.end].join(':');
}

export function withBeamCut(cuts, cut) {
  const next = normalizeBeamCuts(cuts);
  const key = beamCutKey(cut);
  const index = next.findIndex(previous => beamCutKey(previous) === key);
  if (index >= 0) next[index] = cut;
  else next.push(cut);
  return next;
}

function planeAt(normal, x, y, z) {
  return new THREE.Plane().setFromNormalAndCoplanarPoint(
    normal.normalize(), new THREE.Vector3(x, y, z),
  );
}

function getPlanes(cut, length, bounds) {
  const bottom = bounds.minY * .001;
  const top = bounds.maxY * .001;
  const height = top - bottom;
  const endSign = cut.end === 'end' ? -1 : 1;
  const z = -endSign * length / 2;
  if (cut.kind === 'longitudinal') {
    const start = bottom + height * cut.startHeight / 100;
    const end = bottom + height * cut.endHeight / 100;
    const sign = cut.keep === 'below' ? -1 : 1;
    return [planeAt(new THREE.Vector3(0, sign, -sign * (end - start) / length), 0, start, -length / 2)];
  }
  if (cut.kind === 'notch') {
    const side = cut.side === 'top' ? -1 : 1;
    const run = Math.min(cut.run * .001, length - .0005);
    const depth = Math.min(cut.depth * .001, height - .0005);
    const y = cut.side === 'top' ? top - depth : bottom + depth;
    return [
      planeAt(new THREE.Vector3(0, 0, endSign), 0, 0, z + endSign * run),
      planeAt(new THREE.Vector3(0, side, 0), 0, y, 0),
    ];
  }
  const horizontal = cut.axis === 'x';
  const min = horizontal ? bounds.minX * .001 : bottom;
  const max = horizontal ? bounds.maxX * .001 : top;
  const slope = Math.tan(THREE.MathUtils.degToRad(cut.angle));
  const cross = slope >= 0 ? min : max;
  const normal = new THREE.Vector3(horizontal ? -slope : 0, horizontal ? 0 : -slope, endSign);
  return [planeAt(normal, horizontal ? cross : 0, horizontal ? 0 : cross, z + endSign * cut.setback * .001)];
}

function readTriangles(geometry, offset = null) {
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const index = geometry.index;
  return Array.from({ length: (index?.count || p.count) / 3 }, (_, triangleIndex) =>
    [0, 1, 2].map(corner => {
      const indexOffset = triangleIndex * 3 + corner;
      const vertex = index ? index.getX(indexOffset) : indexOffset;
      const point = new THREE.Vector3().fromBufferAttribute(p, vertex);
      if (offset) point.add(offset);
      return {
        point,
        normal: new THREE.Vector3().fromBufferAttribute(n, vertex),
        uv: new THREE.Vector2().fromBufferAttribute(uv, vertex),
      };
    }));
}

function clipPolygon(vertices, plane) {
  const polygon = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const da = plane.distanceToPoint(a.point);
    const db = plane.distanceToPoint(b.point);
    if (da >= -TOLERANCE) polygon.push(a);
    if ((da > TOLERANCE && db < -TOLERANCE) || (da < -TOLERANCE && db > TOLERANCE)) {
      const t = da / (da - db);
      polygon.push(interpolateVertex(a, b, t));
    }
  }
  return polygon;
}

function interpolateVertex(a, b, t, point = a.point.clone().lerp(b.point, t)) {
  return {
    point,
    normal: a.normal.clone().lerp(b.normal, t).normalize(),
    uv: a.uv.clone().lerp(b.uv, t),
  };
}

function clipTriangles(triangles, ...planes) {
  const clipped = [];
  for (const triangle of triangles) {
    let polygon = triangle;
    for (const plane of planes) {
      polygon = clipPolygon(polygon, plane);
      if (polygon.length < 3) break;
    }
    for (let i = 1; i < polygon.length - 1; i++) clipped.push([polygon[0], polygon[i], polygon[i + 1]]);
  }
  return clipped;
}

function capTriangles(mesh, plane) {
  const cap = cutSurface(mesh, plane);
  if (!cap) return [];
  const triangles = readTriangles(cap.cap, cap.origin);
  cap.cap.dispose();
  cap.outline.dispose();
  return triangles;
}

/** A cap tessellation can omit collinear contour vertices. Join those vertices
 * back into its triangle edges so the cut has matching skin and cap edges. */
function joinCutEdges(triangles) {
  const cells = new Map(), vertexIds = new Map(), counts = new Map();
  const cellKey = (x, y, z) => `${x}:${y}:${z}`;
  const toleranceSquared = JOIN_TOLERANCE ** 2;
  const delta = new THREE.Vector3(), cross = new THREE.Vector3();
  function canonical(point) {
    const [x, y, z] = point.toArray().map(value => Math.floor(value / JOIN_TOLERANCE));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const points = cells.get(cellKey(x + dx, y + dy, z + dz));
      const found = points?.find(candidate => candidate.distanceToSquared(point) <= toleranceSquared);
      if (found) return found;
    }
    const key = cellKey(x, y, z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(point);
    vertexIds.set(point, vertexIds.size);
    return point;
  }
  const edgeKey = (a, b) => {
    const first = vertexIds.get(a), second = vertexIds.get(b);
    return first < second ? `${first}:${second}` : `${second}:${first}`;
  };
  const uniqueTriangles = new Set();
  const joined = triangles.map(triangle => triangle.map(vertex => ({ ...vertex, point: canonical(vertex.point) }))).filter(triangle => {
    const [a, b, c] = triangle.map(vertex => vertex.point);
    if (a === b || b === c || c === a) return false;
    delta.subVectors(b, a);
    cross.subVectors(c, a).cross(delta);
    if (cross.lengthSq() <= 1e-24) return false;
    const faceKey = [a, b, c].map(point => vertexIds.get(point)).sort((one, two) => one - two).join(':');
    if (uniqueTriangles.has(faceKey)) return false;
    uniqueTriangles.add(faceKey);
    for (const [first, second] of [[a, b], [b, c], [c, a]]) {
      const key = edgeKey(first, second);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return true;
  });
  const boundaryPoints = new Set();
  for (const triangle of joined) {
    for (let i = 0; i < 3; i++) {
      const a = triangle[i].point, b = triangle[(i + 1) % 3].point;
      if (counts.get(edgeKey(a, b)) === 2) continue;
      boundaryPoints.add(a);
      boundaryPoints.add(b);
    }
  }
  return joined.flatMap(triangle => {
    const polygon = [];
    for (let i = 0; i < 3; i++) {
      const a = triangle[i], b = triangle[(i + 1) % 3];
      polygon.push(a);
      if (counts.get(edgeKey(a.point, b.point)) === 2) continue;
      const segment = delta.subVectors(b.point, a.point);
      const lengthSquared = segment.lengthSq();
      const middle = [];
      for (const point of boundaryPoints) {
        if (point === a.point || point === b.point) continue;
        const t = cross.subVectors(point, a.point).dot(segment) / lengthSquared;
        if (t <= 0 || t >= 1) continue;
        if (cross.addScaledVector(segment, -t).lengthSq() <= toleranceSquared) {
          middle.push({ point, t });
        }
      }
      middle.sort((first, second) => first.t - second.t);
      for (const { point, t } of middle) polygon.push(interpolateVertex(a, b, t, point));
    }
    if (polygon.length === 3) return [triangle];
    const mid = interpolateVertex(interpolateVertex(triangle[0], triangle[1], .5), triangle[2], 1 / 3);
    return polygon.map((vertex, i) => [vertex, polygon[(i + 1) % polygon.length], mid]);
  });
}

function closeMicroSeams(triangles) {
  const ids = new Map(), edges = new Map();
  function id(point) {
    if (!ids.has(point)) ids.set(point, ids.size);
    return ids.get(point);
  }
  for (const triangle of triangles) {
    for (let i = 0; i < 3; i++) {
      const a = triangle[i], b = triangle[(i + 1) % 3];
      const aId = id(a.point), bId = id(b.point);
      const key = aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
      if (edges.has(key)) edges.get(key).count++;
      else edges.set(key, { a, b, count: 1 });
    }
  }
  const outbound = new Map(), inbound = new Map(), visited = new Set(), patches = [];
  for (const { a, b, count } of edges.values()) {
    if (count !== 1) continue;
    const start = a.point, end = b.point;
    outbound.set(start, outbound.has(start) ? null : b);
    inbound.set(end, inbound.has(end) ? null : a);
  }
  for (const [start, next] of outbound) {
    if (!next || visited.has(start)) continue;
    const contour = [];
    let current = start;
    while (!visited.has(current) && outbound.get(current) && inbound.get(current)) {
      visited.add(current);
      const vertex = outbound.get(current);
      contour.push(vertex);
      current = vertex.point;
    }
    if (current !== start || contour.length < 3) continue;
    contour.reverse();
    const origin = contour[0].point;
    const normal = new THREE.Vector3();
    const u = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 1; i < contour.length - 1; i++) {
      u.subVectors(contour[i].point, origin);
      v.subVectors(contour[i + 1].point, origin);
      normal.add(u.cross(v));
    }
    // Close only rounding slivers. Never invent a face across an open part.
    const area = normal.length() / 2;
    if (area < 5e-13 || area > 5e-7) continue;
    normal.normalize();
    const contourPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
    if (contour.some(vertex => Math.abs(contourPlane.distanceToPoint(vertex.point)) > JOIN_TOLERANCE * 2)) continue;
    u.subVectors(contour[1].point, origin).normalize();
    v.crossVectors(normal, u);
    const projected = contour.map(vertex => new THREE.Vector2(vertex.point.dot(u), vertex.point.dot(v)));
    for (const indices of THREE.ShapeUtils.triangulateShape(projected, [])) {
      const fan = indices.map(index => ({ ...contour[index], normal }));
      const sign = new THREE.Vector3().subVectors(fan[1].point, fan[0].point)
        .cross(new THREE.Vector3().subVectors(fan[2].point, fan[0].point)).dot(normal);
      patches.push(sign < 0 ? [fan[0], fan[2], fan[1]] : fan);
    }
  }
  return patches.length ? joinCutEdges([...triangles, ...patches]) : triangles;
}

function makeGeometry(triangles, oldGeometry) {
  const positions = [], normals = [], uvs = [];
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (const triangle of closeMicroSeams(joinCutEdges(triangles))) {
    ab.subVectors(triangle[1].point, triangle[0].point);
    ac.subVectors(triangle[2].point, triangle[0].point);
    if (ab.cross(ac).lengthSq() <= 1e-24) continue;
    for (const vertex of triangle) {
      positions.push(vertex.point.x, vertex.point.y, vertex.point.z);
      normals.push(vertex.normal.x, vertex.normal.y, vertex.normal.z);
      uvs.push(vertex.uv.x, vertex.uv.y);
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.userData = { ...oldGeometry.userData };
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function classifyGeometry(geometry, plane) {
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  let positive = false, negative = false;
  for (let i = 0; i < positions.count; i++) {
    const distance = plane.distanceToPoint(point.fromBufferAttribute(positions, i));
    if (distance > TOLERANCE) positive = true;
    if (distance < -TOLERANCE) negative = true;
    if (positive && negative) return 0;
  }
  return negative ? -1 : 1;
}

function cutBeamGeometry(geometry, planes) {
  const [first, second] = planes;
  const firstSide = classifyGeometry(geometry, first);
  if (firstSide === 1) return geometry;
  if (!second && firstSide === -1) return null;
  if (second) {
    const secondSide = classifyGeometry(geometry, second);
    if (secondSide === 1) return geometry;
    if (firstSide === -1) return cutBeamGeometry(geometry, [second]);
    if (secondSide === -1) return cutBeamGeometry(geometry, [first]);
  }
  const mesh = new THREE.Mesh(geometry, null);
  const triangles = readTriangles(geometry);
  const firstCap = capTriangles(mesh, first);
  if (!second) {
    return makeGeometry([...clipTriangles(triangles, first), ...firstCap], geometry);
  }
  const beforeFirst = first.clone().negate();
  const outsideSecond = second.clone().negate();
  // The cut removes the intersection of two outward half spaces. Only the
  // exposed portion of each new face is capped, so no internal faces remain.
  return makeGeometry([
    ...clipTriangles(triangles, first),
    ...clipTriangles(triangles, beforeFirst, second),
    ...clipTriangles(firstCap, outsideSecond),
    ...clipTriangles(capTriangles(mesh, second), beforeFirst),
  ], geometry);
}

/** Clip and close the actual member surface, including holes in its section. */
export function applyBeamCuts(geometry, cuts, length, bounds) {
  let retained = geometry;
  for (const cut of cuts) {
    const next = cutBeamGeometry(retained, getPlanes(cut, length, bounds));
    if (retained !== geometry && retained !== next) retained?.dispose();
    retained = next;
    if (!retained) break;
  }
  return retained;
}

export function beamGeometryVolume(geometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = index?.count || position.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, index ? index.getX(i) : i);
    b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
    c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
    volume += a.dot(b.cross(c)) / 6;
  }
  return Math.abs(volume);
}
