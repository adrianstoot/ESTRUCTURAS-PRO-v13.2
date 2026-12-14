import assert from 'node:assert/strict';
import test from 'node:test';
import { ClashDetector } from '../src/core/ClashDetector.js';
import { polygonArea, roundHolesFit, validateOutline } from '../src/core/PlanarOutline.js';
import { createBIMObjectFromState, serializeBIMObject } from '../src/core/ProjectSerializer.js';
import { Plate } from '../src/entities/Plate.js';
import { STEEL_GRADES } from '../src/entities/ProfileCatalog.js';

const points = (...pairs) => pairs.map(([x, y]) => ({ x, y }));

test('contours accept concavity and reject crossings, repeated vertices and collinear reversals', () => {
  const concave = points([0, 0], [300, 0], [300, 200], [150, 100], [0, 200]);
  assert.equal(validateOutline(concave), '');
  assert.equal(polygonArea(concave), 45000);
  const farFromOrigin = concave.map(({ x, y }) => ({ x: x + 1e10, y: y - 1e10 }));
  assert.equal(polygonArea(farFromOrigin), 45000);
  const invalidPolygons = [
    points([0, 0], [100, 100], [0, 100], [100, 0]),
    points([0, 0], [100, 0], [100, 100], [100, 0], [0, 100]),
    points([0, 0], [100, 0], [70, 0], [70, 100], [0, 100]),
  ];
  assert.ok(invalidPolygons.every(outline => validateOutline(outline)));
});

test('round holes must clear the actual concave contour and nearby holes', () => {
  const outline = points([0, 0], [3, 0], [3, 2], [1.5, 1], [0, 2]);
  const hole = { x: 1.5, y: 0.4, diameter: 0.3 };
  assert.equal(roundHolesFit([hole], outline), true);
  assert.equal(roundHolesFit([{ ...hole, y: 1.2 }], outline), false);
  assert.equal(roundHolesFit([{ ...hole, y: 0.1 }], outline), false);
  assert.equal(roundHolesFit([hole, { ...hole, x: 1.7 }], outline), false);
});

test('legacy compact plate steel grade and custom name persist across rebuild and project restore', () => {
  for (const [legacy, canonical, standard] of [
    ['S355J2', 'S355 J2', 'EN 10025-2'],
    ['S460M', 'S460 M', 'EN 10025-4'],
  ]) {
    const plate = new Plate('gusset-custom', 0.2, 0.2, 0.01,
      { customName: 'Cartela de diagonal', points: points([-.1, -.1], [.1, -.1], [.1, .1]) });
    const restored = createBIMObjectFromState({ ...serializeBIMObject(plate), steelGrade: legacy });
    restored.update({ thickness: 0.012 });
    assert.equal(restored.designation, 'Cartela de diagonal');
    assert.equal(restored.steelGrade, canonical);
    assert.equal(restored.mesh.userData.steelGrade, canonical);
    assert.equal(restored.params.materialStandard, standard);
    assert.equal(serializeBIMObject(restored).steelGrade, canonical);
  }
  assert.equal(STEEL_GRADES['S460 M'], undefined);
});

test('clashes refine actual plate contours and distinguish face contact from penetration', () => {
  const plate = new Plate('gusset-custom', 0.2, 0.2, 0.01, {
    points: points([0, 0], [.2, 0], [0, .2]),
  });
  const other = new Plate('base', 0.025, 0.025, 0.01);
  const detector = new ClashDetector({ objects: [plate, other] }, { tolerance: 0.00005 });
  other.setPosition(.17, .17, 0);
  assert.equal(detector.detect(plate).length, 1);
  const checked = () => detector.detect(plate, { refinePlates: true });
  assert.equal(checked().length, 0);
  other.setPosition(.05, .05, .01);
  assert.equal(checked().length, 0);
  other.setPosition(.05, .05, .005);
  assert.equal(checked()[0]?.confirmed, true);
  other.setRotation(0, 45, 0);
  assert.equal(checked()[0]?.confirmed, true);
});

test('a plate fitting through a genuine hole does not collide with its envelope', () => {
  const lower = new Plate('base', 0.2, 0.2, 0.01, { holes: [{ x: 0, y: 0, diameter: .05 }] });
  const insert = new Plate('base', 0.015, 0.015, 0.01);
  const detector = new ClashDetector({ objects: [lower, insert] });
  assert.equal(detector.detect(lower).length, 1);
  assert.equal(detector.detect(lower, { refinePlates: true }).length, 0);
});
