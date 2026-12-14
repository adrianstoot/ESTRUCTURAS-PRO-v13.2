import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  computeParallelCopyOffsets,
  alignObjects,
  distributeObjects,
  findHostPlateForPoint,
  centerOnHostPlate,
  snapFastenerToPlate,
  computeFourCornerSymmetryDeltas,
} from '../src/core/PrecisionTools.js';
import { Plate } from '../src/entities/Plate.js';
import { Fastener } from '../src/entities/Fastener.js';
import { Weld } from '../src/entities/Weld.js';
import { GUIDE_CHAPTERS, GUIDE_MODULES, GUIDE_STEPS, stepsForModule } from '../src/ui/GuidedCourse.js';

test('ArchiCAD parallel copy computes exact millimetre offsets along X, Y, Z and both sides', () => {
  const single = computeParallelCopyOffsets({ axis: 'x', distanceMm: 200, count: 2 });
  assert.equal(single.length, 2);
  assert.ok(Math.abs(single[0].x - 0.2) < 1e-9 && single[0].y === 0 && single[0].z === 0);
  assert.ok(Math.abs(single[1].x - 0.4) < 1e-9);

  const both = computeParallelCopyOffsets({ axis: 'z', distanceMm: 150, count: 1, bothSides: true });
  assert.equal(both.length, 2);
  assert.ok(Math.abs(both[0].z - 0.15) < 1e-9);
  assert.ok(Math.abs(both[1].z + 0.15) < 1e-9);
});

test('Align and distribute straighten crooked fasteners to exact coordinates', () => {
  const a = new Fastener('anchor', 'M20', 450); a.setPosition(0.11, 0.02, 0.11);
  const b = new Fastener('anchor', 'M20', 450); b.setPosition(0.118, 0.02, -0.092);
  const c = new Fastener('anchor', 'M20', 450); c.setPosition(0.103, 0.02, 0.02);

  const movedAlign = alignObjects([a, b, c], { axis: 'x', mode: 'first' });
  assert.equal(movedAlign, 2);
  assert.ok(Math.abs(b.mesh.position.x - a.mesh.position.x) < 1e-6);
  assert.ok(Math.abs(c.mesh.position.x - a.mesh.position.x) < 1e-6);

  const movedDist = distributeObjects([a, b, c], 'z');
  assert.equal(movedDist, 1);
  // Midpoint between 0.11 and -0.092 is 0.009
  assert.ok(Math.abs(c.mesh.position.z - 0.009) < 1e-5);
});

test('Plate fastener auto-alignment snaps to 5 mm grid, mirrors symmetry and completes 4 corners', () => {
  const plate = new Plate('base', 0.30, 0.30, 0.02);
  plate.setRotation(-90, 0, 0);
  plate.setPosition(0, 0.01, 0);
  plate.mesh.updateMatrixWorld(true);

  // First click at noisy (111.7 mm, 108.4 mm) snaps cleanly to (110, 110)
  const rawFirst = plate.mesh.localToWorld(new THREE.Vector3(0.1117, 0.1084, 0.01));
  const firstSnap = snapFastenerToPlate(rawFirst, plate, [plate], { gridMm: 5, alignTolMm: 14 });
  assert.equal(firstSnap.uMm, 110);
  assert.equal(firstSnap.vMm, 110);
  assert.equal(firstSnap.edgeMinMm, 40);

  const firstAnchor = new Fastener('anchor', 'M20', 450);
  firstAnchor.setPosition(firstSnap.point.x, firstSnap.point.y, firstSnap.point.z);
  firstAnchor.mesh.updateMatrixWorld(true);

  // Second click roughly near mirror corner (-102 mm, +116 mm) auto-locks to (-110, +110)
  const rawSecond = plate.mesh.localToWorld(new THREE.Vector3(-0.102, 0.116, 0.01));
  const secondSnap = snapFastenerToPlate(rawSecond, plate, [plate, firstAnchor], { gridMm: 5, alignTolMm: 14 });
  assert.equal(secondSnap.uMm, -110);
  assert.equal(secondSnap.vMm, 110);
  assert.equal(secondSnap.mirrored, true);

  // 4-corner symmetry helper from 1 anchor produces the 3 missing corners cleanly
  const deltas = computeFourCornerSymmetryDeltas(firstAnchor, plate, [plate, firstAnchor]);
  assert.equal(deltas.length, 3);
  const corners = deltas.map(d => {
    const p = firstAnchor.mesh.position.clone().add(d);
    const loc = plate.mesh.worldToLocal(p);
    return [Math.round(loc.x * 1000), Math.round(loc.y * 1000)];
  });
  assert.deepEqual(corners, [[-110, 110], [110, -110], [-110, -110]]);

  // Host plate lookup & centering
  assert.equal(findHostPlateForPoint(firstAnchor.mesh.position, [plate, firstAnchor]), plate);
  centerOnHostPlate([firstAnchor], plate);
  const centeredLoc = plate.mesh.worldToLocal(firstAnchor.mesh.position.clone());
  assert.ok(Math.hypot(centeredLoc.x, centeredLoc.y) < 1e-5);
});

test('Weld geometry includes UV coordinates for scalloped metallic ripple texture', () => {
  const weld = new Weld([0, 0, 0], [0.16, 0, 0], 0.005, { normal: [0, 1, 1], fillet: true });
  const geo = weld.mesh.children[0].geometry;
  assert.ok(geo.attributes.uv, 'WeldCore must expose UV attribute');
  assert.equal(geo.attributes.uv.count, geo.attributes.position.count);
  weld.setHeat(0);
  assert.equal(weld.mesh.children[0].material.emissiveIntensity, 0);
  weld.setHeat(1);
  assert.ok(weld.mesh.children[0].material.emissiveIntensity > 1);
});

test('Tutorial Hub modules cover every chapter and filter steps cleanly', () => {
  assert.ok(GUIDE_MODULES.length >= 8);
  const coveredChapters = new Set();
  for (const mod of GUIDE_MODULES) {
    const steps = stepsForModule(mod.id);
    assert.ok(steps.length > 0, `Module ${mod.id} must have steps`);
    mod.chapters.forEach(c => coveredChapters.add(c));
  }
  for (let i = 0; i < GUIDE_CHAPTERS.length; i++) {
    assert.ok(coveredChapters.has(i), `Chapter ${i} (${GUIDE_CHAPTERS[i]}) must be reachable from Tutorial Hub`);
  }
  assert.equal(stepsForModule('all').length, GUIDE_STEPS.length);
});
