import assert from 'node:assert/strict';
import test from 'node:test';
import { Fastener } from '../src/entities/Fastener.js';
import { Plate } from '../src/entities/Plate.js';
import { Weld } from '../src/entities/Weld.js';
import { Header } from '../src/ui/Header.js';
import { PropertiesPanel } from '../src/ui/PropertiesPanel.js';
import { SectionDrawer } from '../src/ui/SectionDrawer.js';

const makeInspector = () => Object.assign(Object.create(PropertiesPanel.prototype), {
  getProfiles: () => [],
});

test('anchors and complete bolts show their bolt classes, and welds expose bead controls without a transform', () => {
  const inspector = makeInspector();
  const anchor = new Fastener('anchor', 'M20', 450);
  anchor.update({ boltClass: '10.9' });
  const bolt = new Fastener('bolt', 'M20', 60, { assemblyMode: 'through-bolt' });
  for (const object of [anchor, bolt]) {
    const markup = inspector._geometryHtml(object);
    assert.match(markup, /id="prop-bolt-class"/);
    assert.match(markup, /id="prop-fab-stage"/);
    assert.doesNotMatch(markup, /Material y norma|id="prop-steel-grade"/);
  }
  assert.match(inspector._geometryHtml(anchor), /<option selected>10\.9<\/option>/);
  assert.match(inspector._geometryHtml(bolt), /id="prop-component-enabled" type="checkbox"/);

  const weld = new Weld([0, 0, 0], [0.2, 0, 0], 0.005);
  const markup = inspector._geometryHtml(weld);
  assert.match(markup, /id="prop-weld-size"/);
  assert.match(markup, /id="prop-weld-stage"/);
  assert.doesNotMatch(markup, /Posición y rotación|id="btn-apply-transform"/);
});

test('plate dimension inputs keep submillimeter values and accept arbitrary decimal precision', () => {
  const plate = new Plate('slotted-angle', 0.120125, 0.100275, 0.012345);
  const markup = makeInspector()._geometryHtml(plate);
  assert.match(markup, /id="prop-width"[^>]+step="any" value="120\.125"/);
  assert.match(markup, /id="prop-height"[^>]+step="any" value="100\.275"/);
  assert.match(markup, /id="prop-thickness"[^>]+step="any" value="12\.345"/);
  assert.match(markup, /prop-component-help/);
});

test('a multiple selection replaces the last piece sketch with a count and restores it for a single piece', () => {
  const classList = () => ({ toggle() {}, remove() {} });
  const figure = { parentElement: { classList: classList() } };
  const mini = { classList: classList() };
  const content = { querySelectorAll: () => [] };
  const nodes = { '#section-expand': figure, '#mini-props': mini, '#props-content': content };
  const anchor = new Fastener('anchor', 'M20', 450);
  const plate = new Plate('base');
  let selection = [anchor, plate];
  const drawn = [];
  const inspector = Object.assign(makeInspector(), {
    panel: { querySelector: id => nodes[id], querySelectorAll: () => [] },
    sectionDrawer: { draw: object => drawn.push(object) },
    getSelection: () => selection,
    _wireEvents() {},
  });

  inspector.update(anchor);
  assert.equal(figure.hidden, true);
  assert.equal(drawn.at(-1), null);
  assert.match(mini.innerHTML, /2 piezas seleccionadas/);
  assert.match(content.innerHTML, /Mover conjunto/);
  assert.doesNotMatch(content.innerHTML, /Perno de anclaje/);

  selection = [anchor];
  inspector.update(anchor);
  assert.equal(figure.hidden, false);
  assert.equal(figure.title, anchor.designation);
  assert.equal(drawn.at(-1), anchor);
  assert.doesNotMatch(mini.innerHTML, /piezas seleccionadas/);
  assert.match(content.innerHTML, /Perno de anclaje/);
});

test('compact sketch designations are ellipsized within the frame', () => {
  const drawer = new SectionDrawer();
  const labels = [];
  drawer.width = 80;
  drawer.ctx = {
    measureText: text => ({ width: text.length * 5 }),
    fillText: (...args) => labels.push(args),
  };
  drawer._drawLabel('Cartela para el perfil principal');
  drawer._drawLabel('M20');
  assert.equal(labels[0][0], 'Cartela para…');
  assert.equal(labels[0][3], 66);
  assert.equal(labels[1][0], 'M20');
});

test('saving uses the primary style only while changes are pending', () => {
  const button = {
    classList: { toggle: (name, state) => { button[name] = state; } },
    setAttribute: (name, value) => { button[name] = value; },
  };
  const header = Object.assign(Object.create(Header.prototype), {
    el: { querySelector: () => button },
  });
  header.setSaveDirty(true);
  assert.equal(button.primary, true);
  assert.equal(button['aria-label'], 'Guardar cambios pendientes');
  header.setSaveDirty(false);
  assert.equal(button.primary, false);
  assert.equal(button.title, 'Guardar (Ctrl+S)');
});
