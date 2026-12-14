import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Scene } from 'three';
import { Plate } from '../src/entities/Plate.js';
import { PresetManager } from '../src/presets/PresetManager.js';
import { ReportGenerator } from '../src/reporting/ReportGenerator.js';
import { createBIMObjectFromState, serializeBIMObject } from '../src/core/ProjectSerializer.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
const bounds = item => new Box3().setFromObject(item.mesh);
function workshop() {
  const scene = new Scene();
  return new PresetManager({ sceneManager: { addObject: object => scene.add(object.mesh) } });
}

test('guided bearing stays seated and travels symmetrically at the two ends', () => {
  const manager = workshop();
  for (const [position, offset] of [['Centrada', 0], ['Extremo −X', -.025], ['Extremo +X', .025]]) {
    const parts = manager.generate('bearing-guided', { position, uplift: 'Con retén' });
    const find = role => parts.find(part => part.params.role === role);
    const shoe = bounds(find('Zapata superior'));
    const slide = bounds(find('Patín inferior de deslizamiento'));
    const beam = bounds(find('Tramo de viga apoyada'));
    near(find('Zapata superior').mesh.position.x, offset);
    near(shoe.min.y, slide.max.y);
    near(beam.min.y, shoe.max.y);
    assert.ok(shoe.min.x <= slide.min.x + 1e-6 && shoe.max.x >= slide.max.x - 1e-6);
    assert.equal(parts.filter(part => part.params.role.startsWith('Retén')).length, 2);
    const saved = createBIMObjectFromState(serializeBIMObject(parts[0])).params.bearing;
    assert.equal(saved.kind, 'guided');
    assert.equal(saved.travel_mm, 25);
  }
  const fixed = manager.generate('bearing-fixed', { position: 'Extremo +X' })[0];
  assert.equal(fixed.params.bearing.travel_mm, 0);
  assert.equal(fixed.params.bearing.offset_mm, 0);
});

test('bolt matrix rejects a concave edge and repeated holes without modifying the plate', () => {
  const manager = workshop();
  const plate = new Plate('gusset-custom', .3, .3, .012, {
    points: [[-.15, -.15], [.15, -.15], [.15, .15], [0, 0], [-.15, .15]],
  });
  assert.equal(manager.generateBoltMatrix(plate).length, 0);
  assert.equal(plate.params.holes?.length ?? 0, 0);

  const rectangle = new Plate('base', .3, .3, .012);
  const bolts = manager.generateBoltMatrix(rectangle);
  assert.equal(bolts.length, 4);
  assert.equal(rectangle.params.holes.length, 4);
  assert.equal(manager.generateBoltMatrix(rectangle).length, 0);
  assert.equal(rectangle.params.holes.length, 4);
  const bolt = bolts[0];
  const nutWasher = bolt.getBoltComponents().find(component => component.id === 'nutWasher');
  near(bolt.mesh.position.z + (nutWasher.y + nutWasher.thickness / 2) / 1000, -.006);
  const headWasher = bolt.getBoltComponents().find(component => component.id === 'headWasher');
  near(bolt.mesh.position.z + (headWasher.y - headWasher.thickness / 2) / 1000, .006);
});

test('report lists real plate material and excludes elastomer from steel mass', () => {
  const steel = new Plate('base', .2, .2, .02);
  steel.setSteelGrade('S355J2');
  steel.analysisResults = { status: 'PASS' };
  const pad = new Plate('neoprene', .18, .18, .015);
  const report = new ReportGenerator({ getObjects: () => [steel, pad] });
  assert.equal(report.createModel().globalStatus, 'NOT_CHECKED');
  near(report.createModel().quantities.steelKg, steel.mass);
  assert.match(report.renderHtml(), /S355 J2/);
  assert.match(report.renderHtml(), /Elastómero/);
});
