import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { findHostPlateForPoint, resolveHostPlate, centerOnHostPlate, fastenerPlacementDirection, computeFourCornerSymmetryDeltas } from '../src/core/PrecisionTools.js';
import { GuidedTour } from '../src/ui/GuidedTour.js';

const object = (type, subtype, id, pos) => {
  const mesh = new THREE.Object3D();
  mesh.position.fromArray(pos);
  return { type, id, params: { subtype, width: 0.4, height: 0.4 }, mesh };
};

test('A selected steel plate overrides a stored host and lookup ignores neoprene and concrete', () => {
  const stored = object('plate', 'base', 'base', [0, 0, 0.03]);
  const selected = object('plate', 'bearing-plate', 'bearing', [0.02, 0, 0.04]);
  const neoprene = object('plate', 'neoprene', 'rubber', [0, 0, 0]);
  const concrete = object('plate', 'concrete', 'concrete', [0, 0, 0]);
  const anchor = object('fastener', 'anchor', 'anchor', [0.12, -0.07, 0]);
  anchor.params.hostPlateId = stored.id;
  const objects = [neoprene, concrete, stored, selected, anchor];

  assert.equal(findHostPlateForPoint(anchor.mesh.position, objects), stored);
  assert.equal(resolveHostPlate(anchor, [anchor], objects), stored);
  assert.equal(resolveHostPlate(anchor, [neoprene, anchor, selected], objects), selected);
  assert.equal(computeFourCornerSymmetryDeltas(anchor, selected, objects).length, 3);
  assert.equal(centerOnHostPlate([anchor, selected], selected), 1);
  assert.ok(anchor.mesh.position.distanceTo(new THREE.Vector3(0.02, 0, 0)) < 1e-10);
  assert.equal(computeFourCornerSymmetryDeltas(anchor, selected, objects).length, 0);

  anchor.params.hostPlateId = neoprene.id;
  assert.equal(resolveHostPlate(anchor, [neoprene, anchor], objects), stored);
  assert.equal(findHostPlateForPoint(anchor.mesh.position, [neoprene, concrete]), null);
});

test('J anchors point up on the grid, horizontal faces and clicks without a surface', () => {
  const up = [0, 1, 0];
  const down = new THREE.Vector3(0, -1, 0);
  const side = new THREE.Vector3(1, 0, 0);
  assert.deepEqual(fastenerPlacementDirection('anchor', 'grid', side, false).toArray(), up);
  assert.deepEqual(fastenerPlacementDirection('anchor', 'face', down, true).toArray(), up);
  assert.deepEqual(fastenerPlacementDirection('anchor', null, null, false).toArray(), up);
  assert.deepEqual(fastenerPlacementDirection('anchor', 'face', side, true).toArray(), side.toArray());
  assert.deepEqual(fastenerPlacementDirection('bolt', 'face', down, true).toArray(), down.toArray());
});

test('The weld demo clears damping and projects each click after its preview', async () => {
  const clicks = [];
  const moves = [];
  let cameraOffset = 0;
  let cancelled = false;
  const controls = {
    enableDamping: true, enabled: true, target: new THREE.Vector3(),
    update() { assert.equal(this.enableDamping, false); },
  };
  const tour = Object.create(GuidedTour.prototype);
  Object.assign(tour, {
    active: true,
    weldGuide: { a: new THREE.Vector3(10, 0, 0), b: new THREE.Vector3(20, 0, 0), cameraPosition: new THREE.Vector3(1, 2, 3), target: new THREE.Vector3() },
    b: {
      manager: {
        orbitControls: controls,
        camera: { position: new THREE.Vector3(), updateMatrixWorld() {} },
        cancelCameraMotion() { cancelled = true; },
      },
      setTool(tool) { assert.equal(tool, 'weld'); },
      weld: {
        handleMouseMove(event) { moves.push(event.clientX); },
        handleClick(event) { assert.equal(controls.enableDamping, false); clicks.push(event.clientX); },
      },
    },
    _screen(point) { return { x: point.x + cameraOffset, y: 0 }; },
    async _wait() { cameraOffset += 1; },
    _check() { return clicks.length === 2; },
  });

  await tour._weldDemo();
  assert.equal(cancelled, true);
  assert.deepEqual(moves, [10, 21]);
  assert.deepEqual(clicks, [11, 22]);
  assert.equal(controls.enableDamping, true);
  assert.equal(controls.enabled, true);
});
