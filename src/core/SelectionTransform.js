import * as THREE from 'three';

/** A transient, selection-centred gizmo pivot. Members stay independent scene children. */
export class SelectionTransform {
  constructor(scene) {
    this.scene=scene; this.members=[];
    this.pivot=new THREE.Object3D(); this.pivot.name='Pivote temporal de selección';
    this.initialInverse=new THREE.Matrix4(); this.originals=new Map();
  }
  setMembers(objects, anchor = null) {
    this.clear(); this.members=objects.filter(object=>object?.mesh);
    if (!this.members.length) return null;
    const bounds = new THREE.Box3();
    this.members.forEach(object => bounds.expandByObject(object.mesh));
    if (bounds.isEmpty()) return null;
    bounds.getCenter(this.pivot.position);
    // The chosen vertex is a translation reference, never the displayed pivot.
    if (anchor?.owner?.mesh) anchor.owner.mesh.getWorldQuaternion(this.pivot.quaternion);
    else this.pivot.quaternion.identity();
    this.pivot.scale.set(1,1,1); this.scene.add(this.pivot);
    this.begin(); return this.pivot;
  }
  begin() {
    this.pivot.updateWorldMatrix(true,false); this.initialInverse.copy(this.pivot.matrixWorld).invert();
    this.originals.clear();
    for(const object of this.members){object.mesh.updateWorldMatrix(true,false);this.originals.set(object,object.mesh.matrixWorld.clone());}
  }
  apply() {
    this.pivot.updateWorldMatrix(true,false);
    const delta=this.pivot.matrixWorld.clone().multiply(this.initialInverse);
    for(const object of this.members){
      const original=this.originals.get(object); if(!original)continue;
      const world=delta.clone().multiply(original), parent=object.mesh.parent;
      if(parent){parent.updateWorldMatrix(true,false);world.premultiply(parent.matrixWorld.clone().invert());}
      world.decompose(object.mesh.position,object.mesh.quaternion,object.mesh.scale);
      object.mesh.updateMatrixWorld(true);
    }
  }
  moveTo(point) {
    if (!this.members.length || this.pivot.position.distanceToSquared(point) < 1e-16) return false;
    this.begin();
    this.pivot.position.copy(point);
    this.apply();
    this.begin();
    return true;
  }
  moveBy(delta) {
    if (!this.members.length || delta.lengthSq() < 1e-16) return false;
    return this.moveTo(this.pivot.position.clone().add(delta));
  }
  clear() { this.pivot.removeFromParent(); this.members=[]; this.originals.clear(); }
}
