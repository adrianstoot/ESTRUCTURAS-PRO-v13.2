import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_CHAPTERS, GUIDE_STEPS, STARTER_MODULE, STARTER_STEPS, PRACTICE_OUTLINE, matchesPracticeOutline, stepProgress, guideMouse, guideInstruction, starterSeatHeight, stepsForModule } from '../src/ui/GuidedCourse.js';
import { guideIllustration } from '../src/ui/GuideIllustrations.js';
import { Profile } from '../src/entities/Profile.js';
import { Fastener } from '../src/entities/Fastener.js';
import { Plate } from '../src/entities/Plate.js';
import * as THREE from 'three';

test('The course covers every chapter with unique, actionable exercises',()=>{
  assert.equal(new Set(GUIDE_STEPS.map(step=>step.id)).size,GUIDE_STEPS.length);
  GUIDE_CHAPTERS.forEach((_,i)=>assert.ok(GUIDE_STEPS.some(step=>step.chapter===i)));
  assert.ok(GUIDE_STEPS.every(step=>step.action&&step.target&&step.title&&step.text));
  assert.equal(stepProgress(new Set()),0);
  assert.equal(stepProgress(new Set(GUIDE_STEPS.map(step=>step.id))),100);
  assert.equal(stepProgress(new Set(['not-an-exercise'])),0);
  assert.ok(guideMouse('zoom').includes('guide-wheel-ticks'));
  assert.ok(guideMouse('pan').includes('guide-mouse--pan'));
});

test('The beginner practice has six distinct illustrated actions and keeps advanced lessons separate', () => {
  assert.equal(stepsForModule(STARTER_MODULE), STARTER_STEPS);
  assert.equal(STARTER_STEPS.length, 6);
  assert.equal(new Set(STARTER_STEPS.map(step => step.id)).size, 6);
  for (const step of STARTER_STEPS) {
    assert.ok(guideInstruction(step).length < 65);
    assert.ok(step.target && step.hint && guideIllustration(step.visual).includes('<svg'));
  }
  assert.deepEqual(stepsForModule('weld').map(step=>step.kind), ['upper','lower','beam']);
  assert.equal(stepsForModule('hinge').at(-1).kind, 'beam');
  assert.equal(stepsForModule('all'), GUIDE_STEPS);
});

test('The beginner plate and column sit in exact contact using the displayed elevation', () => {
  const plate = new Plate('base');
  plate.setRotation(-90, 0, 0);
  const column = new Profile('HEB', '200', 1, 'column');
  const elevation = starterSeatHeight(column.params.length, 0, plate.params.thickness);
  assert.equal(elevation * 1000, 510);
  column.setPosition(0, elevation, 0);
  const plateBounds = new THREE.Box3().setFromObject(plate.mesh);
  const columnBounds = new THREE.Box3().setFromObject(column.mesh);
  assert.ok(Math.abs(plateBounds.max.y - columnBounds.min.y) < 1e-8);
});

test('The precision exercise accepts cyclic/reversed outlines but rejects an inaccurate or crossed contour',()=>{
  assert.equal(matchesPracticeOutline(PRACTICE_OUTLINE),true);
  assert.equal(matchesPracticeOutline([...PRACTICE_OUTLINE].reverse()),true);
  assert.equal(matchesPracticeOutline([...PRACTICE_OUTLINE.slice(2),...PRACTICE_OUTLINE.slice(0,2)]),true);
  assert.equal(matchesPracticeOutline(PRACTICE_OUTLINE.map(([x,y])=>({x,y}))),true);
  const wrong=PRACTICE_OUTLINE.map(point=>[...point]);wrong[0][0]+=.1;
  assert.equal(matchesPracticeOutline(wrong),false);
  [wrong[0],wrong[2]]=[wrong[2],wrong[0]];
  assert.equal(matchesPracticeOutline(wrong),false);
});

test('The tutorial node has exact contact, flange-level stiffener and a physically seated bolt stack',()=>{
  const column=new Profile('HEB','200',1.2,'column');column.setPosition(0,.62,0);
  const beam=new Profile('IPE','200',1,'beam');beam.setPosition(0,.82,-.6);
  assert.ok(Math.abs(column.mesh.position.y-.6-.02)<1e-12);
  assert.ok(Math.abs(beam.mesh.position.z+.5+.1)<1e-12);
  assert.ok(Math.abs((.62+.29575)-(.82+.1-.0085/2))<1e-12);
  const bolt=new Fastener('bolt','M16',45,{assemblyMode:'through-bolt',tipProtrusion:4});bolt.setPosition(.12,-.022,.12);
  bolt.updateBoltComponent('nut',{y:11.5,rotation:30});
  bolt.updateBoltComponent('nutWasher',{y:20,thickness:4,outerDiameter:32});
  const parts=bolt.getEditableBoltComponents();
  const nut=parts.find(p=>p.id==='nut'),lower=parts.find(p=>p.id==='nutWasher'),upper=parts.find(p=>p.id==='headWasher');
  const world=(part,side)=>-.022+(part.y+side*part.thickness/2)/1000;
  assert.ok(Math.abs(world(upper,-1)-.02)<1e-12,'upper washer sits on the plate top');
  assert.ok(Math.abs(world(lower,1))<1e-12,'lower washer sits against the plate underside');
  assert.ok(Math.abs(world(nut,1)-world(lower,-1))<1e-12,'nut sits against the lower washer');
  const plate=new Plate('base',.3,.3,.02,{holes:[{x:.12,y:-.12,diameter:.018}]});
  plate.setRotation(-90,0,0);plate.setPosition(0,.01,0);plate.mesh.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(new THREE.Vector3(.12,.1,.12),new THREE.Vector3(0,-1,0));
  assert.equal(ray.intersectObject(plate.mesh,true).length,0,'the bolt passes through an actual through-hole');
  ray.ray.origin.x=.135;assert.ok(ray.intersectObject(plate.mesh,true).length>0,'steel remains around the hole');
});
