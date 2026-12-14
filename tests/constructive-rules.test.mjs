import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Profile } from '../src/entities/Profile.js';
import { Plate } from '../src/entities/Plate.js';
import { Fastener } from '../src/entities/Fastener.js';
import { reviewAssembly } from '../src/core/ConstructiveRules.js';
import { serializeBIMObject, createBIMObjectFromState } from '../src/core/ProjectSerializer.js';
import { ReportGenerator } from '../src/reporting/ReportGenerator.js';
import { buildPartTemplate } from '../src/ui/CustomPartEditor.js';
import { MeasureTool } from '../src/tools/MeasureTool.js';
import { APUNTES, APUNTES_PAGES } from '../src/ui/ApuntesData.js';

test('Revision constructiva: pilar sin placa base genera aviso y pieza 02 correcta', () => {
  const col = new Profile('HEB', '200', 2.0, 'column');
  col.setPosition(0, 1.0, 0);
  const pieza02 = new Plate('slotted-angle', 0.14, 0.1, 0.01, {
    legDepth: 0.1, slotLength: 0.056, slotDiameter: 0.018, holeDiameter: 0.018,
  });
  pieza02.setPosition(2, 0.5, 0);
  const findings = reviewAssembly([col, pieza02]);
  assert.ok(findings.some(f => f.rule === 'Basa sin placa' && f.level === 'warn'));
  assert.ok(findings.some(f => f.rule.includes('Pieza 02') && f.level === 'ok'));
});

test('Soporte compuesto 2UPN montado por el alumno: detecta presillas insuficientes y valida 4 presillas', () => {
  const u1 = new Profile('UPN', '300', 2.0, 'column');
  const u2 = new Profile('UPN', '300', 2.0, 'column');
  u1.setPosition(-0.2, 1.0, 0);
  u2.setPosition(0.2, 1.0, 0);
  const resNoBattens = reviewAssembly([u1, u2]);
  assert.ok(resNoBattens.some(f => f.rule.includes('presillas insuficientes') && f.level === 'warn'));

  const battens = [0.2, 0.73, 1.26, 1.8].map(y => {
    const p = new Plate('gusset-square', 0.42, 0.16, 0.01);
    p.setPosition(0, y, 0.15);
    return p;
  });
  const resWithBattens = reviewAssembly([u1, u2, ...battens]);
  assert.ok(resWithBattens.some(f => f.rule === 'Soporte compuesto 2UPN empresillado' && f.level === 'ok'));
});

test('Viga VOID: cegado de alvéolos extremos reduce huecos y satisface regla constructiva', () => {
  const col = new Profile('HEB', '200', 2.0, 'column');
  col.setPosition(0, 1.0, 0);
  const vOpen = new Profile('VOID', '300', 3.0, 'beam');
  vOpen.setPosition(0, 2.225, 0);
  const openCount = vOpen.voidLayout.count;
  assert.ok(openCount >= 3);
  const fOpen = reviewAssembly([col, vOpen]);
  assert.ok(fOpen.some(f => f.rule.includes('alvéolos sin cegar') && f.level === 'warn'));

  vOpen.update({ voidBlindEnds: 1 });
  assert.equal(vOpen.voidLayout.count, openCount - 2);
  const fBlind = reviewAssembly([col, vOpen]);
  assert.ok(fBlind.some(f => f.rule.includes('alvéolos cegados') && f.level === 'ok'));

  const restored = createBIMObjectFromState(serializeBIMObject(vOpen));
  assert.equal(restored.voidLayout.count, openCount - 2);
});

test('Bloque H.A. y perno J/L: serializan correctamente y excluyen hormigón de la masa de acero', () => {
  const footing = new Plate('concrete', 1.2, 0.5, 1.2, {
    concreteKind: 'footing', depth: 1.2, blindingThickness: 0.1, groutThickness: 0.04, concreteGrade: 'HA-30',
  });
  const anchor = new Fastener('anchor', 'M20', 450, {
    anchorShape: 'L', doubleNut: true, levelingNut: true, projection: 85, groutGap: 30,
  });
  const restoredFooting = createBIMObjectFromState(serializeBIMObject(footing));
  const restoredAnchor = createBIMObjectFromState(serializeBIMObject(anchor));
  assert.equal(restoredFooting.params.concreteKind, 'footing');
  assert.equal(restoredFooting.params.materialKind, 'concrete');
  assert.equal(restoredAnchor.params.anchorShape, 'L');
  assert.equal(restoredAnchor.params.levelingNut, true);

  const report = new ReportGenerator(() => 'Test').createModel([footing]);
  assert.equal(report.quantities.steelKg, 0);
});

test('Junta doble pilar < 5 cm genera aviso normativo', () => {
  const c1 = new Profile('HEB', '200', 2.0, 'column');
  const c2 = new Profile('HEB', '200', 2.0, 'column');
  c1.setPosition(0, 1.0, 0);
  c2.setPosition(0.23, 1.0, 0); // 30 mm clear gap (< 50 mm)
  const findings = reviewAssembly([c1, c2]);
  assert.ok(findings.some(f => f.rule.includes('doble pilar < 5 cm') && f.level === 'warn'));
});

test('Plantillas del editor de piezas generan rigidizador con recorte de acuerdo r, cartela y colisos', () => {
  const heb = new Profile('HEB', '200', 2.0, 'column');
  const stiff = buildPartTemplate('stiffener-auto', { selected: heb });
  assert.equal(stiff.points.length, 6); // 4 corners with 2 inner corners sniped for root radius r
  const slotPlate = buildPartTemplate('slot-plate', { width: 220, height: 180 });
  assert.equal(slotPlate.holes.length, 2);
  assert.ok(slotPlate.holes.every(h => h.slotLength > h.diameter));
  const voidHex = buildPartTemplate('void-hex', { selected: new Profile('VOID', '300', 3.0, 'beam') });
  assert.equal(voidHex.points.length, 6);
});

test('MeasureTool muestra distancia, componentes y pendiente; Aula Virtual no incluye apuntes privados ni presets prefabricados', () => {
  const txt = MeasureTool.describeDistance(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, 0.1, 0));
  assert.ok(txt.includes('141.4 mm') && txt.includes('45.0°'));
  assert.equal(Object.keys(APUNTES_PAGES).length, 0);
  assert.ok(APUNTES.every(item => item.action?.kind !== 'preset' && item.action2?.kind !== 'preset'));
});
