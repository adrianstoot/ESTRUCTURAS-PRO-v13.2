import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Plate} from '../src/entities/Plate.js';
import {Profile} from '../src/entities/Profile.js';
import {Fastener} from '../src/entities/Fastener.js';
import {prepareProject,restoreProject,serializeProject,createBIMObjectFromState} from '../src/core/ProjectSerializer.js';
import {cloneSelection} from '../src/core/AssemblyOperations.js';
import {computeFaceToFaceTransform} from '../src/core/FaceMateTool.js';

test('La apertura inválida no retira ni añade elementos al documento activo',()=>{
  const existing = new Plate();
  const scene = {objects:[existing],removeObject(){assert.fail('borrado prematuro')},addObject(){assert.fail('inserción parcial')}};
  const item=serializeProject([existing]).objects[0];
  for(const bad of [null,item,{...item,id:'x',type:'unknown'},{...item,id:'x',position:[1,2,NaN]},{...item,id:'x',quaternion:[0,0,0,0]}]){
    assert.throws(()=>restoreProject({objects:[item,bad]},scene),e=>e.code!=='ERR_ASSERTION');
    assert.equal(scene.objects[0],existing);
  }
  assert.throws(()=>prepareProject({format:'estructuras-pro',version:'999',objects:[]}));
});

test('El portapapeles conserva separación, giro y referencias independientes',()=>{
  const parts=[-.65,-.325,0,.325,.65].map(x=>{
    const p=new Profile('IPE','200',1,'beam');
    p.setPosition(x,2,3);p.setRotation(30,60,90);p.params.assemblyId='qa';return p;
  });
  const copies=cloneSelection(serializeProject(parts).objects.map(createBIMObjectFromState));
  copies.forEach((c,i)=>{
    const original=parts[i];
    assert.ok(c.mesh.position.distanceTo(original.mesh.position.clone().add(new THREE.Vector3(.3,0,.3)))<1e-10);
    assert.ok(c.mesh.quaternion.angleTo(original.mesh.quaternion)<1e-7);
    assert.notEqual(c.id,original.id);
    assert.notEqual(c.params.assemblyId,original.params.assemblyId);
  });
  assert.equal(new Set(copies.map(c=>c.params.assemblyId)).size,1);
});

test('La importación convierte la escala de placa en medidas y masa una sola vez',()=>{
  const doc=serializeProject([new Plate('base',.3,.3,.01)]);
  doc.objects[0].scale=[2,1,1];
  const [plate]=prepareProject(doc);
  assert.equal(plate.params.width,.6);
  assert.ok(Math.abs(plate.mass-14.13)<1e-8);
  assert.deepEqual(plate.mesh.scale.toArray(),[1,1,1]);
  assert.equal(prepareProject(serializeProject([plate]))[0].mass,plate.mass);
  assert.equal(doc.objects[0].params.width,.3);
});

test('La escala axial se admite en perfiles, la deformación transversal se rechaza',()=>{
  const doc=serializeProject([new Profile('HEB','200',1,'column'),new Fastener('anchor','M20',450)]);
  doc.objects[0].scale=[1,1,2];
  assert.equal(prepareProject(doc)[0].params.length,2);
  doc.objects[0].scale=[2,1,1];
  assert.throws(()=>prepareProject(doc),/Escala/);
});

test('Cara a cara corrige desviaciones pequeñas y casi opuestas',()=>{
  for (const degrees of [0,.1,.5,.8,.9,179.5,180]){
    const sourceNormal=new THREE.Vector3(0,1,0).applyAxisAngle(new THREE.Vector3(0,0,1),THREE.MathUtils.degToRad(degrees));
    const targetNormal=new THREE.Vector3(0,-1,0);
    const result=computeFaceToFaceTransform({movingObj:{mesh:new THREE.Object3D()},sourcePoint:new THREE.Vector3(),sourceNormal,targetPoint:new THREE.Vector3(),targetNormal});
    assert.ok(sourceNormal.applyQuaternion(result.quaternion).add(targetNormal).length()<1e-9);
  }
});
