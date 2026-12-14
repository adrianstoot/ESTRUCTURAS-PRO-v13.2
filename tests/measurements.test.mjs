import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeasureTool } from '../src/tools/MeasureTool.js';

function makeTool() {
  const sceneManager = { scene: new THREE.Scene(), objects: [], camera: new THREE.PerspectiveCamera() };
  const snap = {
    setReferencePoint() {},
    setEnabled(enabled) { this.enabled = enabled; },
    update({ point, binding }) { this.binding = binding; return point; },
    getSnapInfo() { return { binding: this.binding }; },
  };
  return new MeasureTool(sceneManager, snap);
}

test('El respaldo del tutorial conserva cotas, ángulos y áreas terminadas y descarta las previsualizaciones', () => {
  const tool = makeTool();
  const scene = tool.sceneManager;
  const mesh = new THREE.Object3D();
  mesh.position.x = 1;
  scene.objects.push({ id: 'beam', mesh });
  const corner = y => ({
    point: new THREE.Vector3(2, y, 0),
    binding: { objectId: 'beam', localPoint: [1, y, 0] },
  });
  const origin = { point: new THREE.Vector3() };
  const top = { point: new THREE.Vector3(0, 1, 0) };
  tool.setActive(true);
  tool.handleClick(origin);
  tool.handleClick(corner(0));
  tool.setMode('angle');
  [corner(0), origin, top].forEach(event => tool.handleClick(event));
  tool.setMode('area');
  [origin, corner(0), corner(1), top].forEach(event => tool.handleClick(event));
  tool._bindKeys({ key: 'Enter' });
  tool.handleClick(origin);
  tool.handleMouseMove(top);
  assert.ok(tool._tempLine);

  const snapshot = JSON.parse(JSON.stringify(tool.exportMeasurements()));
  assert.deepEqual(snapshot.map(item => item.type), ['distance', 'angle', 'area']);
  assert.deepEqual(snapshot[0].bindings, [null, corner(0).binding]);
  assert.equal(snapshot[2].points.length, 4);
  tool.clearMeasurements();
  assert.equal(scene.scene.children.length, 0);

  // The restored BIM object is a new instance with the same project ID.
  const replacement = new THREE.Object3D();
  replacement.position.x = 1;
  scene.objects = [{ id: 'beam', mesh: replacement }];
  assert.equal(tool.restoreMeasurements(snapshot), 3);
  assert.deepEqual(tool.exportMeasurements(), snapshot);
  assert.equal(tool.restoreMeasurements(snapshot), 3);
  assert.equal(scene.scene.children.length, 10);
  const [distance, angle, area] = tool.measurements;
  assert.equal(distance.distance, 2);
  assert.equal(angle.angle, 90);
  assert.equal(area.area, 2);
  assert.equal(area.perimeter, 6);

  replacement.position.set(3, 1, 0);
  tool.updateLabels();
  assert.deepEqual(distance.mb.position.toArray(), [4, 1, 0]);
  assert.equal(distance.distance, Math.sqrt(17));
  assert.ok(Math.abs(angle.angle - THREE.MathUtils.radToDeg(Math.atan2(4, 1))) < 1e-10);
  assert.equal(area.area, 4);
  assert.equal(area.perimeter, 2 + 2 * Math.sqrt(17));
  assert.deepEqual(snapshot[0].points[1], [2, 0, 0]);
});

test('Un anclaje ausente conserva el punto global y el respaldo no comparte referencias con la escena', () => {
  const tool = makeTool();
  const data = [{
    type: 'distance', points: [[0, 0, 0], [1, 0, 0]],
    bindings: [null, { objectId: 'missing', localPoint: [0, 0, 0] }],
  }];
  assert.equal(tool.restoreMeasurements(data), 1);
  const backup = tool.exportMeasurements();
  assert.deepEqual(backup, data);
  backup[0].bindings[1].localPoint[0] = 100;
  backup[0].points[1][0] = 100;
  data[0].bindings[1].localPoint[1] = 100;
  data[0].points[1][1] = 100;
  assert.deepEqual(tool.measurements[0].points[1].toArray(), [1, 0, 0]);
  assert.deepEqual(tool.measurements[0].bindings[1].localPoint, [0, 0, 0]);
});

test('Los respaldos inválidos no dañan cotas existentes ni introducen coordenadas no finitas', () => {
  const tool = makeTool();
  tool._createMeasurement(new THREE.Vector3(), new THREE.Vector3(1, 0, 0));
  const valid = tool.exportMeasurements();
  const invalid = [
    null, { type: 'edge', points: valid[0].points },
    { type: 'area', points: valid[0].points },
    { type: 'angle', points: valid[0].points },
    { type: 'distance', points: [[1, 2, NaN], [1, 0, 0]] },
    { type: 'distance', points: [[1, 2, 0], [1, 0, Infinity]] },
  ];
  assert.equal(tool.restoreMeasurements(null), 0);
  assert.equal(tool.restoreMeasurements(invalid), 0);
  assert.deepEqual(tool.exportMeasurements(), valid);
  assert.equal(tool.restoreMeasurements([...invalid, ...valid]), 1);
  assert.equal(tool.measurements.length, 1);
  assert.equal(tool.restoreMeasurements([]), 0);
  assert.equal(tool.sceneManager.scene.children.length, 0);
});
