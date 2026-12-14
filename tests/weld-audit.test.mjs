import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Plate } from '../src/entities/Plate.js';
import { Profile } from '../src/entities/Profile.js';
import { SnapManager } from '../src/core/SnapManager.js';
import { WeldTool } from '../src/tools/WeldTool.js';
import { restoreProject, serializeProject } from '../src/core/ProjectSerializer.js';

function setup(objects, target, eye) {
  const scene = new THREE.Scene();
  scene.add(...objects.map(item => item.mesh));
  const camera = new THREE.OrthographicCamera(-.3, .3, .2, -.2, .001, 10);
  camera.position.copy(eye);
  camera.lookAt(target);
  const rect = { left: 16, top: 24, width: 900, height: 600 };
  const manager = {
    objects, scene, camera, raycaster: new THREE.Raycaster(),
    renderer: {
      domElement: {
        style: {},
        getBoundingClientRect: () => rect,
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
      },
    },
    getSelectableObjects() { return this.objects.map(item => item.mesh).filter(mesh => mesh.visible); },
    addObject(item) { this.objects.push(item); scene.add(item.mesh); },
    removeObject(item) {
      this.objects.splice(this.objects.indexOf(item), 1);
      scene.remove(item.mesh);
    },
    setCameraRay: (ray, mouse) => ray.setFromCamera(mouse, camera),
  };
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const tool = new WeldTool(manager, new SnapManager(manager, {}));
  tool.setActive(true);
  function click(x, y, z) {
    const pointer = new THREE.Vector3(x, y, z).project(camera);
    return tool.handleClick({
      button: 0,
      clientX: rect.left + rect.width * (pointer.x + 1) / 2,
      clientY: rect.top + rect.height * (1 - pointer.y) / 2,
    });
  }
  return { manager, tool, click };
}

function placeTJoint(subtype = 'gusset-custom') {
  const plate = new Plate('base', .3, .3, .02);
  const stiffener = new Plate(subtype, .16, .08, .02, {
    points: [[-.08, -.04], [.08, -.04], [0, .04]],
  });
  stiffener.setRotation(90, 0, 0);
  stiffener.setPosition(0, .06, .05);
  return { plate, stiffener };
}

test('A face alone and a face of duplicate coplanar solids do not start a weld', () => {
  for (const duplicate of [false, true]) {
    const plate = new Plate('base', .3, .3, .02);
    const objects = duplicate ? [plate, new Plate('base', .3, .3, .02)] : [plate];
    const { click, tool } = setup(objects, new THREE.Vector3(), new THREE.Vector3(.2, .1, 1));
    assert.equal(click(0, 0, .01), null);
    assert.equal(click(.15, .12, .01), null);
    if (duplicate) assert.equal(tool.joints.lastIssue, 'penetration');
    tool.dispose();
  }
});

test('Crossed plates allow a weld along their actual intersection line', () => {
  const plate = new Plate('base', .3, .3, .02);
  const crossing = new Plate('base', .16, .2, .02);
  crossing.setPosition(0, .06, 0);
  crossing.setRotation(90, 0, 0);
  const seam = new THREE.Vector3(0, .07, .01);
  const { click, manager, tool } = setup([plate, crossing], seam, new THREE.Vector3(.1, .3, 1));
  assert.ok(click(-.04, .07, .01)?.isVector3);
  const weld = click(+.04, .07, .01);
  assert.ok(weld);
  assert.ok(weld.getJoinedParts(manager.objects).includes(plate));
  assert.ok(weld.getJoinedParts(manager.objects).includes(crossing));
  tool.dispose();
});

test('Two clicks in contact bind distinct steel bodies and stay paired after save, reopen and rigid motion', () => {
  const { plate, stiffener } = placeTJoint();
  const { click, manager, tool } = setup([plate, stiffener], new THREE.Vector3(0, .07, .01), new THREE.Vector3(.1, .4, 1));
  assert.ok(click(-.04, .07, .01)?.isVector3);
  const weld = click(.04, .07, .01);
  assert.ok(weld);
  assert.equal(weld.params.fillet, true);
  assert.ok(Math.abs(weld.params.joint.includedAngleDeg - 90) < 1e-8);
  assert.ok(Math.abs(weld.getLength() - .08) < 1e-6);
  assert.notEqual(weld.bindings.a.objectId, weld.bindings.b.objectId);
  assert.equal(weld.setSpecification(.0065, 'shop'), true);
  const project = serializeProject(manager.objects);
  const restored = restoreProject(project, manager);
  const reopened = restored.find(item => item.type === 'weld');
  assert.equal(reopened.params.throat, .0065);
  assert.equal(reopened.params.fabricationStage, 'shop');
  const [first, second] = reopened.getJoinedParts(restored);
  assert.ok(first && second);
  const before = reopened.pointA.clone();
  const offset = new THREE.Vector3(.2, .3, .1);
  first.mesh.position.add(offset);
  second.mesh.position.add(offset);
  assert.equal(reopened.updateFromBindings(restored), true);
  assert.ok(reopened.pointA.distanceTo(before.add(offset)) < 1e-8);
  reopened.analysisResults = { status: 'PASS' };
  second.mesh.position.x += .01;
  assert.equal(reopened.updateFromBindings(restored), false);
  assert.equal(reopened.getJointStatus(), 'changed');
  assert.equal(reopened.analysisResults, null);
  manager.removeObject(second);
  assert.equal(reopened.getJointStatus(manager.objects), 'missing');
  tool.dispose();
});

test('A sharp steel edge up to 5 mm from a target face can be welded without exact coincidence', () => {
  const { plate, stiffener } = placeTJoint();
  stiffener.mesh.position.z += .005;
  const { click, manager, tool } = setup([plate, stiffener], new THREE.Vector3(0, .07, .015), new THREE.Vector3(.1, .4, 1));
  assert.ok(click(-.04, .07, .015)?.isVector3);
  const weld = click(.04, .07, .015);
  assert.equal(weld?.params.fillet, true);
  assert.ok(weld.getJoinedParts(manager.objects).includes(plate));
  assert.ok(weld.getJoinedParts(manager.objects).includes(stiffener));
  tool.dispose();
});

test('A custom triangular gusset welds to a profile side and a contour edit marks the weld for replacement', () => {
  const column = new Profile('SHS', '100x100x5', .2, 'column');
  column.setPosition(0, .1, 0);
  const gusset = new Plate('gusset-custom', .1, .14, .02, {
    points: [[0, -.07], [.1, 0], [0, .07]],
  });
  gusset.setPosition(.05, .1, 0);
  const { click, manager, tool } = setup([column, gusset], new THREE.Vector3(.05, .1, .01), new THREE.Vector3(.6, .17, 1));
  assert.ok(click(.05, .055, .01)?.isVector3);
  const weld = click(.05, .145, .01);
  assert.equal(weld?.params.fillet, true);
  assert.ok(weld.getJoinedParts(manager.objects).includes(gusset));
  gusset.update({ points: [[.02, -.07], [.1, 0], [.02, .07]] });
  assert.equal(weld.getJointStatus(manager.objects), 'changed');
  tool.dispose();
});

test('A stale first click is discarded if a part moves before the second click', () => {
  const { plate, stiffener } = placeTJoint();
  const { click, manager, tool } = setup([plate, stiffener], new THREE.Vector3(0, .07, .01), new THREE.Vector3(.1, .4, 1));
  assert.ok(click(-.035, .07, .01)?.isVector3);
  stiffener.mesh.position.z += .002;
  assert.equal(click(.035, .07, .01), null);
  assert.equal(tool.pointA, null);
  assert.equal(manager.objects.filter(item => item.type === 'weld').length, 0);
  tool.dispose();
});

test('Neoprene and welds hidden behind an intervening solid are excluded', () => {
  {
    const { plate, stiffener } = placeTJoint('neoprene');
    const { click, tool } = setup([plate, stiffener], new THREE.Vector3(0, .07, .01), new THREE.Vector3(.1, .4, 1));
    assert.equal(click(-.04, .07, .01), null);
    tool.dispose();
  }
  {
    const column = new Profile('SHS', '100x100x5', .2, 'column');
    const base = new Plate('base', .3, .3, .02);
    const screen = new Plate('base', .32, .32, .02);
    column.setPosition(0, .11, 0);
    base.setRotation(-90, 0, 0);
    screen.setPosition(0, .1, .28);
    const { click, tool } = setup([column, base, screen], new THREE.Vector3(0, .01, .05), new THREE.Vector3(0, .11, 1));
    assert.equal(click(.02, .01, .05), null);
    screen.mesh.visible = false;
    assert.ok(click(.02, .01, .05)?.isVector3);
    tool.dispose();
  }
});
