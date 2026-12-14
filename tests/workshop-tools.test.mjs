import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Profile } from '../src/entities/Profile.js';
import { Plate } from '../src/entities/Plate.js';
import { Fastener } from '../src/entities/Fastener.js';
import { Weld } from '../src/entities/Weld.js';
import { computeFaceToFaceTransform, applyFaceToFaceMate } from '../src/core/FaceMateTool.js';
import { inferFabricationStage, getAssemblyPhase, applyAssemblySequence, resetAssemblySequence } from '../src/core/AssemblySequence.js';
import { reviewAssembly } from '../src/core/ConstructiveRules.js';

test('Face-to-face mate aligns normals and closes gap to exact 0.00 mm', () => {
  const column = new Profile('HEB', '200', 2.0, 'column');
  column.setPosition(0, 1.0, 0);
  const beam = new Profile('IPE', '200', 1.0, 'beam');
  beam.setPosition(0, 1.2, 0.85); // 250 mm gap to column face at z = +0.10

  const res = applyFaceToFaceMate({
    movingObj: beam,
    sourcePoint: new THREE.Vector3(0, 1.2, 0.35), // beam start end face
    sourceNormal: new THREE.Vector3(0, 0, -1),
    targetPoint: new THREE.Vector3(0, 1.2, 0.10), // column +Z flange face
    targetNormal: new THREE.Vector3(0, 0, 1),
    snapPoint: false,
  });

  assert.ok(res);
  assert.ok(Math.abs(res.gapClosedMm - 250) < 0.05);
  assert.ok(Math.abs(beam.mesh.position.z - 0.60) < 1e-6); // 0.60 - 0.50 = 0.10 exact contact!
  assert.ok(Math.abs(beam.mesh.position.y - 1.2) < 1e-6);  // preserves beam height cleanly!
});

test('Profile end cope (cajeado) and miter cut (inglete) build clean multi-zone & angled geometry', () => {
  const copedBeam = new Profile('IPE', '200', 1.0, 'beam', {
    copeStartTopL: 120,
    copeStartTopD: 30,
    copeEndBotL: 100,
    copeEndBotD: 25,
  });
  const solids = [];
  copedBeam.sectionGroup.traverse(c => { if (c.isMesh) solids.push(c); });
  assert.equal(solids.length, 3, 'Coped beam splits cleanly into 3 watertight zones');

  const miteredDiag = new Profile('SHS', '100x100x5', 1.2, 'beam', {
    miterStartDeg: 30,
    miterEndDeg: -30,
  });
  const box = new THREE.Box3().setFromObject(miteredDiag.mesh);
  // With ±30° miter on 100 mm section, max Z extends by 50*tan(30°) ≈ 28.87 mm on each end!
  const expectedHalf = 0.6 + 0.05 * Math.tan(THREE.MathUtils.degToRad(30));
  assert.ok(Math.abs(box.max.z - expectedHalf) < 0.002, `Expected miter max.z ~ ${expectedHalf}, got ${box.max.z}`);
});

test('Assembly sequence classifies Foundation -> Anchors -> Shop -> Grout/Neoprene -> Site and filters phases', () => {
  const footing = new Plate('concrete', 1.2, 0.5, 1.2, { concreteKind: 'footing', depth: 1.2, blindingThickness: 0.1, groutThickness: 0.04 });
  const anchor = new Fastener('anchor', 'M20', 450);
  const col = new Profile('HEB', '200', 2.0, 'column');
  const neo = new Plate('neoprene', 0.2, 0.2, 0.015);
  const beam = new Profile('IPE', '200', 2.0, 'beam');
  const bolt = new Fastener('bolt', 'M16', 60, { assemblyMode: 'through-bolt' });
  const all = [footing, anchor, col, neo, beam, bolt];

  assert.equal(getAssemblyPhase(footing), 1);
  assert.equal(getAssemblyPhase(anchor), 2);
  assert.equal(getAssemblyPhase(col), 3);
  assert.equal(inferFabricationStage(col), 'shop');
  assert.equal(getAssemblyPhase(neo), 4);
  assert.equal(getAssemblyPhase(beam), 5);
  assert.equal(inferFabricationStage(bolt), 'field');

  const p2 = applyAssemblySequence(all, 2);
  assert.equal(p2.visible, 2);
  assert.equal(footing.mesh.visible, true);
  assert.equal(anchor.mesh.visible, true);
  assert.equal(col.mesh.visible, false);

  // Grout inside footing stays hidden until Phase 4!
  let groutMesh = null;
  footing.mesh.traverse(c => { if (c.userData?.componentRole === 'concrete-grout') groutMesh = c; });
  assert.ok(groutMesh);
  assert.equal(groutMesh.visible, false);

  applyAssemblySequence(all, 4, { colorByStage: true });
  assert.equal(groutMesh.visible, true);
  assert.equal(beam.mesh.visible, false);

  resetAssemblySequence(all);
  assert.ok(all.every(o => o.mesh.visible === true));
});

test('Constructive rules detect wrench clearance violation, missing root-fillet snipe r, and acute weld angle < 60°', () => {
  const col = new Profile('HEB', '200', 2.0, 'column');
  col.setPosition(0, 1.0, 0);
  // Bolt tucked 10 mm from the HEB 200 web (requires ~28 mm wrench radius for M20!)
  const crampedBolt = new Fastener('bolt', 'M20', 60, { assemblyMode: 'through-bolt' });
  crampedBolt.setPosition(0.014, 1.0, 0.02);

  // Rectangular stiffener without root-fillet snipe r (HEB 200 has r = 18 mm)
  const rawStiff = new Plate('stiffener', 0.09, 0.17, 0.012, { snipeMm: 0 });
  rawStiff.setPosition(0.05, 1.0, 0);

  // Acute weld (< 60°)
  const acuteWeld = new Weld([0, 0.8, 0.1], [0.1, 0.8, 0.1], 0.005, {
    fillet: true,
    joint: { firstId: col.id, secondId: rawStiff.id, includedAngleDeg: 42 },
  });

  const findings = reviewAssembly([col, crampedBolt, rawStiff, acuteWeld]);
  const has = needle => findings.some(f => `${f.rule || ''} ${f.message || ''}`.includes(needle));
  assert.ok(has('Accesibilidad de llave'), 'Should warn on cramped wrench clearance');
  assert.ok(has('sin recorte de acuerdo r'), 'Should warn on stiffener missing root snipe r');
  assert.ok(has('Ángulo agudo para antorcha'), 'Should warn on < 60° weld angle');
});
