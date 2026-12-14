import * as THREE from 'three';
const EPS = 5e-7;
// CAD fit-up can leave a small visible gap even when parts are intended to be
// welded. Treat a sharp steel edge within 5 mm of another steel face as a
// touch, while still rejecting edges buried inside the other part.
const CONTACT_TOLERANCE = 0.005;
const CONTACT_QUERY_TOLERANCE = CONTACT_TOLERANCE + EPS * 20;
const DEFAULT_PICK_RADIUS = 22;
const probeRay = new THREE.Vector3(1, .371390676, .694746591).normalize();

export function isWeldBody(object) {
  return !!object?.mesh && !['weld', 'fastener'].includes(object.type)
    && object.params?.subtype !== 'neoprene'
    && !['concrete', 'elastomer', 'neoprene'].includes(object.params?.materialKind);
}

function isVisible(mesh) {
  for (let node = mesh; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

function bodyMeshes(object) {
  const meshes = [];
  object.mesh.traverseVisible(mesh => {
    if (mesh.isMesh && mesh.geometry?.attributes.position) meshes.push(mesh);
  });
  return meshes;
}

function coincidentBodies(first, second) {
  const aMeshes = bodyMeshes(first), bMeshes = bodyMeshes(second);
  if (!aMeshes.length || aMeshes.length !== bMeshes.length) return false;
  for (let i = 0; i < aMeshes.length; i++) {
    const a = aMeshes[i], b = bMeshes[i];
    const aPosition = a.geometry.attributes.position, bPosition = b.geometry.attributes.position;
    if (aPosition.count !== bPosition.count) return false;
    a.updateWorldMatrix(true, false); b.updateWorldMatrix(true, false);
    for (let j = 0; j < aPosition.count; j++) {
      const pa = new THREE.Vector3().fromBufferAttribute(aPosition, j).applyMatrix4(a.matrixWorld);
      const pb = new THREE.Vector3().fromBufferAttribute(bPosition, j).applyMatrix4(b.matrixWorld);
      if (pa.distanceToSquared(pb) > EPS * EPS * 4) return false;
    }
  }
  return true;
}

// Collinear ends of the same rolled section make a butt joint. Keep their
// actual meeting perimeter instead of inferring a fillet across an end gap.
function isAxialContinuation(first, second) {
  if (first.type !== 'profile' || second.type !== 'profile' || !first.sectionGroup || !second.sectionGroup
    || first.params.series !== second.params.series || first.params.size !== second.params.size) return false;
  const firstFrame = first.sectionGroup.matrixWorld;
  const secondFrame = second.sectionGroup.matrixWorld;
  const firstAxis = new THREE.Vector3(0, 0, 1).transformDirection(firstFrame);
  const secondAxis = new THREE.Vector3(0, 0, 1).transformDirection(secondFrame);
  if (Math.abs(firstAxis.dot(secondAxis)) < .99999) return false;
  const offset = new THREE.Vector3().setFromMatrixPosition(secondFrame)
    .sub(new THREE.Vector3().setFromMatrixPosition(firstFrame));
  return offset.cross(firstAxis).lengthSq() <= EPS * EPS * 4;
}

const cache = new WeakMap();
const trees = new WeakMap();
function triangleTree(items) {
  if(trees.has(items))return trees.get(items);
  const build=list=>{
    const box=new THREE.Box3();for(const item of list)box.union(item.box);
    if(list.length<=12)return {box,items:list};
    const size=box.getSize(new THREE.Vector3()),axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z';
    const sorted=list.slice().sort((a,b)=>(a.box.min[axis]+a.box.max[axis])-(b.box.min[axis]+b.box.max[axis]));
    const mid=Math.floor(sorted.length/2);return {box,left:build(sorted.slice(0,mid)),right:build(sorted.slice(mid))};
  };
  const tree=build(items);trees.set(items,tree);return tree;
}
function nearbyTriangles(tree,box,result=[]){
  if(!tree.box.intersectsBox(box))return result;
  if(tree.items){for(const item of tree.items)if(item.box.intersectsBox(box))result.push(item);}
  else {nearbyTriangles(tree.left,box,result);nearbyTriangles(tree.right,box,result);}
  return result;
}
function triangles(mesh) {
  const key = mesh.matrixWorld.elements.join(',');
  const prev = cache.get(mesh);
  const position = mesh.geometry.attributes.position, index = mesh.geometry.index;
  const version = (position.version ?? position.data?.version ?? 0) + ':' + (index?.version ?? 0);
  if (prev?.key === key && prev.geometry === mesh.geometry && prev.version === version) return prev.triangles;
  const result = [];
  for (let i = 0; i < (index?.count || position.count); i += 3) {
    const points = [0,1,2].map(j => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i+j) : i+j).applyMatrix4(mesh.matrixWorld));
    const triangle = new THREE.Triangle(...points), normal = triangle.getNormal(new THREE.Vector3());
    if (normal.lengthSq() < .5) continue;
    result.push({triangle, plane:new THREE.Plane().setFromNormalAndCoplanarPoint(normal, points[0]), normal, box:new THREE.Box3().setFromPoints(points).expandByScalar(EPS)});
  }
  cache.set(mesh, {key, geometry:mesh.geometry, version, triangles:result}); return result;
}

// Exclude points on the surface, then count unique ray/triangle crossings.
// The bounding tree keeps this local probe cheap on triangulated profiles.
function strictlyInside(tree, point) {
  if (!tree.box.containsPoint(point)) return false;
  const pointBox = new THREE.Box3(point.clone(), point.clone()).expandByScalar(EPS * 2);
  const nearest = new THREE.Vector3();
  for (const { triangle } of nearbyTriangles(tree, pointBox)) {
    if (triangle.closestPointToPoint(point, nearest).distanceToSquared(point) <= EPS * EPS * 4) return false;
  }
  const ray = new THREE.Ray(point, probeRay);
  const depths = [];
  const visit = node => {
    if (!ray.intersectsBox(node.box)) return;
    if (node.items) {
      for (const { triangle } of node.items) {
        const hit = ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, nearest);
        if (hit) depths.push(point.distanceTo(hit));
      }
      return;
    }
    visit(node.left);
    visit(node.right);
  };
  visit(tree);
  depths.sort((a, b) => a - b);
  return depths.filter((depth, index) => !index || depth - depths[index - 1] > EPS * 2).length % 2 === 1;
}

const featureEdgeCache = new WeakMap();
function featureEdges(object) {
  const meshes = bodyMeshes(object);
  const signature = meshes.map(mesh => [mesh.geometry.uuid, mesh.geometry.attributes.position.version ?? 0,
    mesh.geometry.index?.version ?? 0, ...mesh.matrixWorld.elements].join(',')).join('|');
  const cached = featureEdgeCache.get(object);
  if (cached?.signature === signature) return cached.edges;

  const edges = new Map();
  const vertexKey = point => `${Math.round(point.x * 1e6)},${Math.round(point.y * 1e6)},${Math.round(point.z * 1e6)}`;
  for (const mesh of meshes) for (const item of triangles(mesh)) {
    const points = [item.triangle.a, item.triangle.b, item.triangle.c];
    for (let i = 0; i < 3; i++) {
      const a = points[i], b = points[(i + 1) % 3];
      const ka = vertexKey(a), kb = vertexKey(b);
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      let edge = edges.get(key);
      if (!edge) {
        edge = { a: a.clone(), b: b.clone(), normals: [], uses: 0, box: new THREE.Box3().setFromPoints([a, b]) };
        edges.set(key, edge);
      }
      edge.uses++;
      if (!edge.normals.some(normal => normal.dot(item.normal) > .9999)) edge.normals.push(item.normal.clone());
    }
  }
  const result = [...edges.values()].filter(edge => edge.uses === 1
    || edge.normals.some((normal, index) => edge.normals.slice(index + 1).some(other => normal.dot(other) < .95)));
  featureEdgeCache.set(object, { signature, edges: result });
  return result;
}

function clipLinearRange(interval, from, to, min, max = Infinity) {
  let [lo, hi] = interval;
  const delta = to - from;
  if (Math.abs(delta) <= EPS) return from < min - EPS || from > max + EPS ? null : interval;
  const t0 = (min - from) / delta, t1 = (max - from) / delta;
  lo = Math.max(lo, Math.min(t0, t1));
  hi = Math.min(hi, Math.max(t0, t1));
  return hi - lo > EPS ? [lo, hi] : null;
}

// Clip a sharp edge to the portion that lies within CONTACT_TOLERANCE of a
// target triangle. The returned line stays on the source edge, so the weld
// remains attached to real model geometry instead of an invented midpoint.
function nearFaceInterval(edge, target, tolerance) {
  const plane = target.plane;
  const distanceA = plane.distanceToPoint(edge.a), distanceB = plane.distanceToPoint(edge.b);
  const limit = tolerance + EPS * 20;
  let interval = clipLinearRange([0, 1], distanceA, distanceB, -limit, limit);
  if (!interval) return null;

  const projectedA = edge.a.clone().addScaledVector(plane.normal, -distanceA);
  const projectedB = edge.b.clone().addScaledVector(plane.normal, -distanceB);
  const baryA = target.triangle.getBarycoord(projectedA, new THREE.Vector3());
  const baryB = target.triangle.getBarycoord(projectedB, new THREE.Vector3());
  if (!baryA || !baryB) return null;
  const vertices = [target.triangle.a, target.triangle.b, target.triangle.c];
  const twiceArea = target.triangle.getArea() * 2;
  for (let i = 0; i < 3; i++) {
    const altitude = twiceArea / vertices[(i + 1) % 3].distanceTo(vertices[(i + 2) % 3]);
    if (!Number.isFinite(altitude) || altitude <= EPS) return null;
    const margin = limit / altitude;
    interval = clipLinearRange(interval, baryA.getComponent(i), baryB.getComponent(i), -margin);
    if (!interval) return null;
  }

  const from = edge.a.clone().lerp(edge.b, interval[0]);
  const to = edge.a.clone().lerp(edge.b, interval[1]);
  const midpoint = from.clone().lerp(to, .5);
  const closest = target.triangle.closestPointToPoint(midpoint, new THREE.Vector3());
  if (closest.distanceTo(midpoint) > limit * 1.05) return null;
  if (Math.abs(plane.distanceToPoint(midpoint)) <= EPS * 8) return null;
  return { from, to, midpoint };
}

function nearContactSegments(sourceObject, targetObject, targetTree) {
  const segments = [];
  const edges = featureEdges(sourceObject);
  const targetEdges = featureEdges(targetObject);
  const targetEdgeTree = targetEdges.length ? triangleTree(targetEdges) : null;
  const edgeBox = new THREE.Box3();
  for (const edge of edges) {
    edgeBox.setFromPoints([edge.a, edge.b]).expandByScalar(CONTACT_QUERY_TOLERANCE);
    const sourceDirection = edge.b.clone().sub(edge.a).normalize();
    for (const target of nearbyTriangles(targetTree, edgeBox)) {
      if (Math.abs(sourceDirection.dot(target.normal)) > .07) continue;
      const interval = nearFaceInterval(edge, target, CONTACT_TOLERANCE);
      if (!interval || strictlyInside(targetTree, interval.midpoint)) continue;
      const projection = target.plane.projectPoint(interval.midpoint, new THREE.Vector3());
      const projectionBox = new THREE.Box3(projection.clone(), projection.clone()).expandByScalar(EPS * 10);
      const possibleRims = targetEdgeTree ? nearbyTriangles(targetEdgeTree, projectionBox) : [];
      const oppositeRim = possibleRims.some(other => {
        const distance = new THREE.Line3(other.a, other.b).closestPointToPoint(
          projection, true, new THREE.Vector3(),
        ).distanceToSquared(projection);
        if (distance > EPS * EPS * 100) return false;
        if (Math.abs(other.b.clone().sub(other.a).normalize().dot(sourceDirection)) < .999) return false;
        return other.normals.length > 1 && edge.normals.length > 1
          && edge.normals.every(normal => other.normals.some(face => Math.abs(normal.dot(face)) > .999));
      });
      if (oppositeRim) continue;

      // Pick the source face closest to perpendicular to the target face; this
      // gives a stable fillet bisector along plate-to-web and corner joints.
      const sourceNormal = edge.normals.slice().sort((a, b) => Math.abs(a.dot(target.normal)) - Math.abs(b.dot(target.normal)))[0];
      const dot = THREE.MathUtils.clamp(sourceNormal.dot(target.normal), -1, 1);
      const normal = sourceNormal.clone().add(target.normal);
      if (normal.lengthSq() < 1e-8) normal.copy(sourceNormal);
      else normal.normalize();
      segments.push({
        a: interval.from,
        b: interval.to,
        normal,
        fillet: true,
        includedAngleDeg: THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(-dot, -1, 1))),
        owner: sourceObject,
        neighbour: targetObject,
        contactGap: Math.abs(target.plane.distanceToPoint(interval.midpoint)),
      });
    }
  }
  return segments;
}

function planeSlice(triangle, plane, direction) {
  const vertices = [triangle.a, triangle.b, triangle.c];
  const distances = vertices.map(point => plane.distanceToPoint(point));
  const interval = [];
  for (let i = 0; i < 3; i++) {
    const next = (i + 1) % 3;
    const da = distances[i];
    const db = distances[next];
    if (Math.abs(da) <= EPS) interval.push(direction.dot(vertices[i]));
    if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) {
      const point = vertices[i].clone().lerp(vertices[next], da / (da - db));
      interval.push(direction.dot(point));
    }
  }
  return interval;
}

function intersectionSegment(first, second) {
  const axis = first.normal.clone().cross(second.normal);
  const direction = axis.clone().normalize();
  const firstSlice = planeSlice(first.triangle, second.plane, direction);
  const secondSlice = planeSlice(second.triangle, first.plane, direction);
  if (!firstSlice.length || !secondSlice.length) return null;
  const from = Math.max(Math.min(...firstSlice), Math.min(...secondSlice));
  const to = Math.min(Math.max(...firstSlice), Math.max(...secondSlice));
  if (to - from <= EPS) return null;
  const origin = second.normal.clone().cross(axis).multiplyScalar(-first.plane.constant)
    .addScaledVector(axis.clone().cross(first.normal), -second.plane.constant)
    .divideScalar(axis.lengthSq());
  return [origin.clone().addScaledVector(direction, from), origin.addScaledVector(direction, to)];
}
// Shared boundary of equally oriented coplanar faces: butt joints between
// profile ends. Opposite faces form the buried contact patch and are excluded.
function coplanarEdges(a, b) {
  const result=[];
  const av=[a.triangle.a,a.triangle.b,a.triangle.c],bv=[b.triangle.a,b.triangle.b,b.triangle.c];
  for(let i=0;i<3;i++) for(let j=0;j<3;j++) {
    const origin=av[i],end=av[(i+1)%3],length=origin.distanceTo(end);
    if(length<EPS)continue;
    const direction=end.clone().sub(origin).divideScalar(length);
    const c=bv[j],d=bv[(j+1)%3];
    if(new THREE.Vector3().crossVectors(direction,c.clone().sub(origin)).length()>EPS || new THREE.Vector3().crossVectors(direction,d.clone().sub(origin)).length()>EPS)continue;
    const u=c.clone().sub(origin).dot(direction),v=d.clone().sub(origin).dot(direction);
    const lo=Math.max(0,Math.min(u,v)),hi=Math.min(length,Math.max(u,v));
    if(hi-lo>EPS)result.push([origin.clone().addScaledVector(direction,lo),origin.clone().addScaledVector(direction,hi)]);
  }
  return result;
}
function coplanarAreaOverlap(a, b) {
  const interior = (point, triangle) => {
    const bary = triangle.getBarycoord(point, new THREE.Vector3());
    return !!bary && bary.x > 1e-6 && bary.y > 1e-6 && bary.z > 1e-6;
  };
  const samples = triangle => {
    const { a, b, c } = triangle;
    return [
      a.clone().add(b).add(c).multiplyScalar(1 / 3),
      a.clone().lerp(b, .5), b.clone().lerp(c, .5), c.clone().lerp(a, .5),
    ];
  };
  return samples(a.triangle).some(point => interior(point, b.triangle))
    || samples(b.triangle).some(point => interior(point, a.triangle));
}
/** Actual face intersections, including contacting boundary edges, in world coordinates. */
export class WeldJoints {
  constructor(scene, snap) {
    this.scene = scene;
    this.snap = snap;
    this.signature = '';
    this.segments = [];
    this.ownerCache = new WeakMap();
    this.lastIssue = null;
  }
  pickNear(owner, preferred = null, options = {}) {
    this.lastIssue = null;
    if (preferred) return this.pick(preferred.owner, preferred, options);
    let best = owner ? this.pick(owner, null, options) : null;
    const pointer = this.snap._pointerPx;
    const radius = this._pickRadius(options);
    // Detect contact just outside a silhouette using the same tolerance as the seam picker.
    for (const object of this.scene.objects) {
      if (object === owner || !isWeldBody(object) || !isVisible(object.mesh)) continue;
      const box = new THREE.Box3().setFromObject(object.mesh);
      if (box.isEmpty()) continue;
      const corners = [];
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const point = this.snap._projectToScreen(new THREE.Vector3(x, y, z));
        if (point) corners.push(point);
      }
      // When the camera clips the box, the projected visible corners are not
      // sufficient to rule out contact.
      if (corners.length === 8) {
        const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
        if (pointer.x < Math.min(...xs) - radius || pointer.x > Math.max(...xs) + radius
          || pointer.y < Math.min(...ys) - radius || pointer.y > Math.max(...ys) + radius) continue;
      }
      const candidate = this.pick(object, null, options);
      if (this._winsPick(candidate, best)) best = candidate;
    }
    return best;
  }

  _pickRadius(options) {
    return Math.max(options.radiusPx ?? DEFAULT_PICK_RADIUS, this.snap.snapRadiusPx);
  }

  _winsPick(candidate, best) {
    if (!candidate) return false;
    if (!best) return true;
    const distanceDifference = candidate.distancePx - best.distancePx;
    if (Math.abs(distanceDifference) > 2.5) return distanceDifference < 0;
    const gapDifference = (candidate.segment.contactGap || 0) - (best.segment.contactGap || 0);
    if (Math.abs(gapDifference) > EPS * 20) return gapDifference < 0;
    if (candidate.surfaceVisible !== best.surfaceVisible) return candidate.surfaceVisible;
    if (Math.abs(distanceDifference) > 1) return distanceDifference < 0;
    if (Math.abs(candidate.depth - best.depth) > 1e-5) return candidate.depth < best.depth;
    // At a shared corner the short thickness edge and the long seam can
    // project onto the exact same pixel. Prefer the run across the flange.
    if (Math.abs(distanceDifference) < .01 && candidate.point.distanceToSquared(best.point) < 1e-10
        && Math.abs(candidate.segment.length - best.segment.length) > 1e-6) {
      return candidate.segment.length > best.segment.length;
    }
    return candidate.distancePx < best.distancePx;
  }

  pick(owner, preferred = null, options = {}) {
    if (!isWeldBody(owner) || !isVisible(owner.mesh) || !this.scene.objects.includes(owner)) {
      if (preferred) this.lastIssue = 'changed';
      return null;
    }
    this.scene.scene?.updateMatrixWorld(true);
    owner.mesh.updateWorldMatrix(true,true);
    const sources = bodyMeshes(owner);
    const ownerBox=new THREE.Box3().setFromObject(owner.mesh).expandByScalar(CONTACT_QUERY_TOLERANCE);
    const neighbours=this.scene.objects.filter(object=>object!==owner && isWeldBody(object) && isVisible(object.mesh) && ownerBox.intersectsBox(new THREE.Box3().setFromObject(object.mesh)));
    const signature = [owner, ...neighbours].map(object => {
      const parts = bodyMeshes(object).map(({ geometry, matrixWorld }) => {
        const position = geometry.attributes.position;
        return [geometry.uuid, position.version ?? position.data?.version ?? 0, geometry.index?.version ?? 0, ...matrixWorld.elements].join(',');
      });
      return object.id + parts.join(';');
    }).join('|');
    const saved=this.ownerCache.get(owner);
    if(saved?.signature===signature){this.signature=signature;this.segments=saved.segments;this._mergedSignature=signature;}
    let penetrating = saved?.signature === signature && saved.penetrating;
    if(signature!==this.signature) {
      this.signature=signature; this.segments=[];
      for(const neighbour of neighbours) {
        const targets = bodyMeshes(neighbour);
        const pairSegments = [];
        if (coincidentBodies(owner, neighbour)) {
          penetrating = true;
          continue;
        }
        const bTriangles = targets.flatMap(target => triangles(target));
        const tree = triangleTree(bTriangles);
        const neighbourBox = new THREE.Box3().setFromObject(neighbour.mesh);
        for(const source of sources) {
          const sourceBox = new THREE.Box3().setFromObject(source);
          if(!sourceBox.clone().expandByScalar(CONTACT_QUERY_TOLERANCE).intersectsBox(neighbourBox))continue;
          const sourceTriangles = triangles(source);
          for(const a of sourceTriangles) for(const b of nearbyTriangles(tree,a.box)) {
            if(!a.box.intersectsBox(b.box)) continue;
            const dot=a.normal.dot(b.normal);
            if(Math.abs(dot) > .99999) {
              if(dot>0 && Math.abs(a.plane.distanceToPoint(b.triangle.a))<=EPS) {
                // Coincident face area indicates overlapping duplicate skins,
                // not an exposed butt seam between adjoining components.
                if(coplanarAreaOverlap(a,b)) continue;
                for (const [from,to] of coplanarEdges(a,b)) {
                  pairSegments.push({a:from,b:to,normal:a.normal.clone(),fillet:false,owner,neighbour});
                }
              }
              continue;
            }
            const contact = intersectionSegment(a, b);
            if (!contact) continue;
            const [from, to] = contact;
            const includedAngleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(-dot, -1, 1)));
            pairSegments.push({a:from,b:to,normal:a.normal.clone().add(b.normal).normalize(),fillet:true,includedAngleDeg,owner,neighbour});
          }
        }
        // Keep only local, exposed contact seams: penetration elsewhere in the
        // same pair must not hide a valid corner weld. Sharp body edges can
        // also bridge a small fit-up gap, up to CONTACT_TOLERANCE.
        if (!isAxialContinuation(owner, neighbour)) {
          for (const segment of nearContactSegments(owner, neighbour, tree)) pairSegments.push(segment);
        }
        for (const segment of pairSegments) this.segments.push(segment);
      }
    }
    if(this._mergedSignature !== this.signature) {
    this._mergedSignature=this.signature;
    // Remove triangulation subdivisions: only genuine seam ends remain endpoints.
    for(let i=0;i<this.segments.length;i++) {
      const a=this.segments[i], dir=a.b.clone().sub(a.a).normalize();
      for(let j=i+1;j<this.segments.length;j++) {
        const b=this.segments[j];
        if(a.neighbour!==b.neighbour || a.fillet!==b.fillet || a.normal.dot(b.normal)<.9999) continue;
        if(new THREE.Vector3().crossVectors(dir,b.a.clone().sub(a.a)).length()>EPS || new THREE.Vector3().crossVectors(dir,b.b.clone().sub(a.a)).length()>EPS) continue;
        const lo=0,hi=a.b.distanceTo(a.a),p=b.a.clone().sub(a.a).dot(dir),q=b.b.clone().sub(a.a).dot(dir);
        if(Math.max(p,q)<lo-EPS || Math.min(p,q)>hi+EPS) continue;
        const origin=a.a.clone(); a.a.copy(origin).addScaledVector(dir,Math.min(lo,p,q)); a.b.copy(origin).addScaledVector(dir,Math.max(hi,p,q));
        this.segments.splice(j--,1);
      }
    }
    // At a butt joint the end-cap triangles also intersect the opposite
    // outer face at 90 degrees. Those duplicate intersections are not fillets:
    // the two coplanar outer faces already define the exposed surface seam.
    const surfaceSeams=this.segments.filter(segment=>!segment.fillet);
    this.segments=this.segments.filter(segment=>!segment.fillet || !surfaceSeams.some(surface=>{
      if(surface.neighbour!==segment.neighbour)return false;
      const line=new THREE.Line3(surface.a,surface.b);
      return [segment.a,segment.b].every(point=>line.closestPointToPoint(point,true,new THREE.Vector3()).distanceToSquared(point)<=EPS*EPS*4);
    }));
    }
    if (!saved || saved.signature !== signature) {
      // Join tessellated radii into one continuous seam, stopping at sharp
      // corners and branches. A circular hollow profile remains weldable.
      const remaining=this.segments.slice(),chains=[];
      const sameEnd=(a,b)=>a.distanceToSquared(b)<EPS*EPS*4;
      while(remaining.length) {
        const seed=remaining.shift();
        const polyline=[{point:seed.a.clone(),normal:seed.normal.clone()},{point:seed.b.clone(),normal:seed.normal.clone()}];
        for(const reverse of [false,true]) {
          if(reverse)polyline.reverse();
          for(let guard=0;guard<2000;guard++) {
            const end=polyline[polyline.length-1],prev=polyline[polyline.length-2];
            const tangent=end.point.clone().sub(prev.point).normalize();
            const options=[];
            for(let i=0;i<remaining.length;i++) {
              const item=remaining[i];if(item.neighbour!==seed.neighbour || item.fillet!==seed.fillet)continue;
              const next=sameEnd(end.point,item.a)?item.b:sameEnd(end.point,item.b)?item.a:null;
              if(next && tangent.dot(next.clone().sub(end.point).normalize())>.92 && end.normal.dot(item.normal)>.92)options.push({i,next,item});
            }
            if(!options.length)break;
            const option=options[0];remaining.splice(option.i,1);
            polyline.push({point:option.next.clone(),normal:option.item.normal.clone()});
          }
        }
        const distances = [0];
        for (let i = 1; i < polyline.length; i++) {
          distances.push(distances[i - 1] + polyline[i - 1].point.distanceTo(polyline[i].point));
        }
        chains.push({
          ...seed, a: polyline[0].point, b: polyline.at(-1).point, polyline, distances,
          length: distances.at(-1), closed: sameEnd(polyline[0].point, polyline.at(-1).point),
        });
      }
      this.segments=chains;
    }
    this.ownerCache.set(owner,{signature,segments:this.segments,penetrating});
    const choose = segment => {
      let best = null;
      const path = segment.polyline;
      const owners = [owner, segment.neighbour];
      for (let i = 0; i < path.length - 1; i++) {
        const from = path[i], to = path[i + 1];
        const edge = this.snap._edgeCandidate(from.point, to.point, owner, owners, this._pickRadius(options));
        if (!edge) continue;
        const localDistance = edge.point.distanceTo(from.point);
        const length = segment.distances[i + 1] - segment.distances[i];
        const normal = from.normal.clone().lerp(to.normal, length ? localDistance / length : 0).normalize();
        const raisedPoint = edge.point.clone().addScaledVector(normal, .00010);
        if (!this.snap._isPointExposed(raisedPoint, owners)) continue;
        const picked = {
          ...edge, normal, snapType: 'joint', bimObject: owner, segment,
          station: segment.distances[i] + localDistance,
          surfaceVisible: this.snap._isPointExposed(raisedPoint),
        };
        if (this._winsPick(picked, best)) best = picked;
      }
      return best;
    };
    if (preferred) {
      if (this.segments.includes(preferred)) return choose(preferred);
      this.lastIssue = 'changed';
      return null;
    }
    let best = null;
    for (const segment of this.segments) {
      const candidate = choose(segment);
      if (this._winsPick(candidate, best)) best = candidate;
    }
    if (!best && penetrating && !this.lastIssue) this.lastIssue = 'penetration';
    return best;
  }
}
