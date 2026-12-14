import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SceneManager } from '../src/core/SceneManager.js';
import { serializeProject, restoreProject } from '../src/core/ProjectSerializer.js';
import { BIMElement } from '../src/entities/BIMElement.js';
import { Fastener } from '../src/entities/Fastener.js';
import { Plate } from '../src/entities/Plate.js';
import { Profile } from '../src/entities/Profile.js';
import { Weld } from '../src/entities/Weld.js';
import { MeasureTool } from '../src/tools/MeasureTool.js';
import { ProfileAxes } from '../src/core/ProfileAxes.js';

class TestElement {
  children = [];
  style = {};
  classList = { add() {}, toggle() {} };
  listeners = new Map();

  appendChild(child) {
    this.children.push(child);
    child.parentElement = this;
  }

  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }

  replaceChildren() {
    for (const child of [...this.children]) child.remove();
  }

  setAttribute() {}
  addEventListener(type, handler) { this.listeners.set(type, handler); }
}

function useTestDocument(t) {
  const document = globalThis.document;
  globalThis.document = { createElement: () => new TestElement() };
  t.after(() => {
    if (document === undefined) delete globalThis.document;
    else globalThis.document = document;
  });
}

function useTestCanvasDocument(t, drawnLabels) {
  const document = globalThis.document;
  const context = {
    beginPath() {}, roundRect() {}, fill() {}, stroke() {},
    fillText(label) { drawnLabels.push(label); },
  };
  globalThis.document = {
    createElement: tag => tag === 'canvas'
      ? { width: 0, height: 0, getContext: () => context }
      : new TestElement(),
  };
  t.after(() => {
    if (document === undefined) delete globalThis.document;
    else globalThis.document = document;
  });
}

function makeScene(options) {
  return Object.assign(Object.create(SceneManager.prototype), {
    scene: new THREE.Scene(),
    objects: [],
    _visualMode: 'clay',
    _hoveredOriginals: new Map(),
    transformControls: {},
    selectionTransform: { members: [] },
    ...options,
  });
}

test('Measure previews and saved labels share a layer, project together and remove cleanly', t => {
  useTestDocument(t);
  const container = new TestElement();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  camera.updateMatrixWorld();
  let width = 400, sizeReads = 0;
  const sceneManager = makeScene({
    camera, container,
    renderer: { getSize(target) { sizeReads++; return target.set(width, 300); } },
  });
  const tool = new MeasureTool(sceneManager, { setReferencePoint() {} });
  tool._createMeasurement(new THREE.Vector3(-0.2, 0, 0), new THREE.Vector3(0.2, 0, 0));
  tool._tempLabel = tool._createLabelDiv('Fuera del visor', new THREE.Vector3(2, 0, 0), true);
  const { label } = tool.measurements[0];
  const layer = container.children[0];
  assert.equal(layer.className, 'measure-label-layer');
  assert.deepEqual(layer.children, [label, tool._tempLabel]);

  tool.updateLabels();
  assert.equal(sizeReads, 1);
  assert.equal(label.hidden, false);
  assert.match(label.style.transform, /200\.0px, 128\.0px/);
  assert.equal(tool._tempLabel.hidden, true);

  width = 600;
  tool.updateLabels();
  assert.equal(sizeReads, 2);
  assert.match(label.style.transform, /300\.0px, 128\.0px/);
  label.children[1].listeners.get('click')({ stopPropagation() {} });
  assert.equal(tool.measurements.length, 0);
  assert.equal(sceneManager.scene.children.length, 0);
  tool._removeTempLabel();
  tool.updateLabels();
  assert.equal(layer.children.length, 0);
  assert.equal(sizeReads, 2);
});

test('Removing a hovered BIM object disposes unique mesh resources and leaves shared textures alive', () => {
  const scene = makeScene({ _applyVisualModeToObject() {} });
  const element = new BIMElement('detail-part');
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map: texture });
  const geometry = new THREE.BoxGeometry();
  element.mesh = new THREE.Group().add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const counts = { texture: 0, material: 0, geometry: 0 };
  texture.addEventListener('dispose', () => counts.texture++);
  material.addEventListener('dispose', () => counts.material++);
  geometry.addEventListener('dispose', () => counts.geometry++);

  scene.addObject(element);
  scene.setHovered(element);
  scene.removeObject(element);
  scene.removeObject(element);
  assert.deepEqual(counts, { texture: 0, material: 1, geometry: 1 });
  assert.equal(scene._hoveredObj, null);
  assert.equal(scene._hoveredOriginals.size, 0);
  assert.equal(element.mesh.parent, null);
});

test('A hidden, deleted and restored weld recreates its ISO tag with the same project ID', t => {
  const weld = new Weld([-0.1, 0, 0], [0.1, 0, 0], 0.005, { fillet: true });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  camera.updateMatrixWorld();
  const bounds = () => ({ top: 0, left: 0, width: 400, height: 300 });
  const container = Object.assign(new TestElement(), { getBoundingClientRect: bounds });
  const scene = makeScene({
    camera, container,
    renderer: { domElement: { getBoundingClientRect: bounds } },
    _applyVisualModeToObject() {},
  });
  useTestDocument(t);
  scene.addObject(weld);
  const project = serializeProject(scene.objects);
  scene._updateWeldCallouts();
  const initialTag = scene._weldCalloutNodes.get(weld.id);
  assert.match(initialTag.textContent, /a5 · 200/);

  weld.mesh.visible = false;
  scene._updateWeldCallouts();
  assert.equal(scene._weldCalloutNodes.size, 0);
  assert.equal(initialTag.parentElement, null);
  weld.mesh.visible = true;
  scene._updateWeldCallouts();
  const visibleTag = scene._weldCalloutNodes.get(weld.id);
  assert.equal(visibleTag.parentElement, scene._weldCalloutLayer);

  scene.removeObject(weld);
  assert.equal(visibleTag.parentElement, null);
  assert.equal(scene._weldCalloutNodes.has(weld.id), false);
  restoreProject(project, scene);
  scene._updateWeldCallouts();
  const restoredTag = scene._weldCalloutNodes.get(weld.id);
  assert.equal(restoredTag.parentElement, scene._weldCalloutLayer);
  assert.equal(restoredTag.textContent, initialTag.textContent);
});

test('Editing column dimensions retains all three rotations and changing base direction remains possible', () => {
  const column = new Profile('HEB', '200', 1, 'column');
  column.setRotation(-83, 24, 10);
  column.setPosition(1, 2, 3);
  const rotation = column.mesh.rotation.toArray();
  column.update({ length: 1.8, sectionRotation: 90 });
  assert.deepEqual(column.mesh.rotation.toArray(), rotation);
  assert.deepEqual(column.mesh.position.toArray(), [1, 2, 3]);

  const profile = new Profile('IPE', '200', 1, 'beam');
  profile.update({ orientation: 'column' });
  assert.ok(Math.abs(profile.mesh.rotation.x + Math.PI / 2) < 1e-12);
  profile.update({ orientation: 'beam' });
  assert.ok(Math.abs(profile.mesh.rotation.x) < 1e-12);
});

test('Fastener and concrete role contrast survives color changes and a polished washer stays polished on hover', () => {
  const scene = makeScene();
  const fastener = new Fastener('anchor', 'M20', 450);
  const footing = new Plate('concrete', 1.2, 0.5, 1.2, { concreteKind: 'footing', depth: 1.2, blindingThickness: 0.1, groutThickness: 0.04 });
  scene.addObject(fastener);
  scene.addObject(footing);
  scene.setVisualMode('pbr');
  const washer = fastener.mesh.children.find(part => part.userData.componentRole === 'washer');
  const thread = fastener.mesh.children.find(part => part.userData.componentRole === 'thread');
  scene.setHovered(fastener);
  assert.equal(washer.material.roughness, 0.12);
  fastener.setColor('#ee2020');
  scene.clearHover();
  assert.equal(washer.material.roughness, 0.18);
  assert.notEqual(washer.material.color.getHex(), thread.material.color.getHex());

  footing.setColor('#dddddd');
  const blinding = footing.mesh.children.find(part => part.userData.componentRole === 'concrete-blinding');
  const grout = footing.mesh.children.find(part => part.userData.componentRole === 'concrete-grout');
  assert.ok(blinding && grout);
  assert.notEqual(blinding.material.color.getHex(), grout.material.color.getHex());
});

test('Profile inertia references show red Y/Z double arrows only at member ends', t => {
  const drawnLabels = [];
  useTestCanvasDocument(t, drawnLabels);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 4);
  camera.updateMatrixWorld();
  const scene = makeScene({ camera, container: { clientHeight: 600 } });
  const profile = new Profile('HEB', '200', 1);
  scene.objects.push(profile);
  const axes = new ProfileAxes(scene);

  axes.update();

  const entry = axes.entries.get(profile.id);
  assert.ok(entry);
  assert.equal(entry.lines.size, 2);
  assert.equal(entry.labels.length, 4);
  assert.deepEqual(drawnLabels, ['Z', 'Y']);
  assert.equal(entry.refs.segments.filter(segment => segment.at === 'center').length, 2);
  for (const { line, halo } of entry.lines.values()) {
    // Five strokes per endpoint: one shaft and two wings at each arrowhead.
    assert.equal(line.geometry.getAttribute('instanceStart').count, 10);
    assert.equal(line.material.color.getHex(), 0xe1434b);
    assert.equal(line.material.dashed, false);
    assert.equal(line.material.linewidth, 1.8);
    assert.ok(Math.abs(halo.material.linewidth - 3.4) < 1e-9);
  }
  const secondProfile = new Profile('IPE', '200', 1);
  scene.objects.push(secondProfile);
  axes.update();
  assert.ok(entry.labels.every(label => !label.sprite.visible), 'unselected labels stay out of crowded joints');
  profile._isSelected = true;
  axes.update();
  assert.ok(entry.labels.every(label => label.sprite.visible), 'the selected profile keeps Y/Z labels at both ends');
  assert.ok(axes.entries.get(secondProfile.id).labels.every(label => !label.sprite.visible));
});

test('Hot-rolled steel retains its finish, part variation and vivid chosen colors after rebuild and restore', () => {
  const scene = makeScene({ _visualMode: 'pbr' });
  const beam = new Profile('HEB', '200', 1);
  const tube = new Profile('SHS', '100x100x5', 1);
  const plate = new Plate('base', 0.3, 0.3, 0.02);
  for (const element of [beam, tube, plate]) scene.addObject(element);
  const materialOf = element => element.type === 'plate' ? element.mesh.material : element.sectionGroup.children[0].material;
  const uniformsOf = element => {
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    materialOf(element).onBeforeCompile(shader);
    return shader.uniforms;
  };
  const raw = materialOf(beam);
  const key = raw.customProgramCacheKey();
  const originalOffset = uniformsOf(beam).steelOffset.value.toArray();
  assert.equal(key, 'hot-rolled-steel-v1');
  assert.equal(uniformsOf(beam).steelFaceMode.value, 1);
  assert.equal(uniformsOf(plate).steelFaceMode.value, 2);
  assert.notDeepEqual(uniformsOf(tube).steelOffset.value.toArray(), originalOffset);
  assert.equal(raw.color.getHexString(), '555c62');
  for (const color of ['eab308', '16a34a', 'dc2626']) {
    beam.setColor(`#${color}`);
    const painted = materialOf(beam);
    assert.equal(painted.color.getHexString(), color);
    assert.equal(painted.roughness, .52);
    assert.ok(painted.metalness > 0);
    assert.equal(painted.customProgramCacheKey(), key);
  }
  beam.update({ sectionRotation: 90 });
  assert.deepEqual(uniformsOf(beam).steelOffset.value.toArray(), originalOffset);
  const [restored] = restoreProject(serializeProject([beam]), scene);
  assert.notEqual(restored, beam);
  assert.equal(materialOf(restored).color.getHexString(), 'dc2626');
  assert.equal(materialOf(restored).customProgramCacheKey(), key);
  assert.deepEqual(uniformsOf(restored).steelOffset.value.toArray(), originalOffset);
  scene.setVisualMode('clay');
  assert.equal(materialOf(restored).customProgramCacheKey(), 'standard-surface');
  scene.setVisualMode('pbr');
  assert.equal(materialOf(restored).customProgramCacheKey(), key);
});
