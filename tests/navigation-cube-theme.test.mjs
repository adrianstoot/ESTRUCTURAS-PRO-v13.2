import assert from 'node:assert/strict';
import test from 'node:test';
import { NavigationCube } from '../src/core/NavigationCube.js';

test('Changing the navigation cube theme replaces and disposes its textures while retaining hover', () => {
  const cube = Object.create(NavigationCube.prototype);
  const normalTextures = Array.from({ length: 6 }, () => ({
    disposed: false,
    dispose() { this.disposed = true; },
  }));
  const hoverTexture = {};
  const materials = normalTextures.map(texture => ({ map: texture }));
  materials[2].map = hoverTexture;
  cube._darkTheme = false;
  cube._faceTextures = normalTextures;
  cube._hovered = { userData: { faceIdx: 2 } };
  cube.cube = { material: materials };
  cube.canvas = { style: {} };
  cube._faceTexture = label => ({ label, dark: cube._darkTheme });

  cube.setTheme(true);
  assert.ok(normalTextures.every(texture => texture.disposed));
  assert.ok(cube._faceTextures.every(texture => texture.dark));
  assert.equal(materials[2].map, hoverTexture);
  assert.equal(materials[0].map, cube._faceTextures[0]);

  cube._clearHover();
  assert.equal(materials[2].map, cube._faceTextures[2]);
  const currentTextures = cube._faceTextures;
  cube.setTheme(true);
  assert.equal(cube._faceTextures, currentTextures);
});
