import * as THREE from 'three';
import { GUIDE_MODULES, STARTER_MODULE, guideInstruction, guideMouse, starterSeatHeight, stepProgress, stepsForModule, GUIDE_STEPS } from './GuidedCourse.js';
import { tutorialArtwork } from './TutorialArtwork.js';
import { guideIllustration } from './GuideIllustrations.js';
import { Profile } from '../entities/Profile.js';
import { Plate } from '../entities/Plate.js';

const BACKUP_KEY = 'estructuras-pro:guided-practice-backup:v1';
const GUIDE_INTRO_KEY = 'estructuras-pro:tutorial-intro:v2';
const near = (a,b,tolerance=.000011) => Math.abs(a-b)<tolerance;
const $ = selector => document.querySelector(selector);

const PROGRESS_KEY = 'estructuras-pro:lessons:v2';

const TARGET_VERBS = {
  zoom:'GIRA LA RUEDA AQUÍ', orbit:'ARRASTRA AQUÍ', pan:'ARRASTRA AQUÍ', fit:'PULSA HOME',
  'part-outline':'DIBUJA AQUÍ', 'weld-stiffener':'MARCA 1 → 2', 'weld-beam':'MARCA 1 → 2',
  'library-piece':'CTRL + CLIC AQUÍ', properties:'ABRE ESTA SECCIÓN',
  'starter-orbit':'ARRASTRA AQUÍ', 'starter-select':'CLIC EN LA PLACA',
};

/** A reversible practice workspace, with completion based on actual model state. */
export class GuidedTour {
  constructor(bridge) {
    this.progress = {};
    try {
      const data=JSON.parse(localStorage.getItem(PROGRESS_KEY));
      for (const {id} of GUIDE_STEPS) if(['demo','done'].includes(data?.[id]))this.progress[id]=data[id];
    } catch { /* Optional local progress. */ }
    this.b = bridge; this.active = false; this.index = 0; this.completed = new Set();
    this.events = new Set(); this.busy = false; this.minimized = false;
    this.launcher = document.createElement('button');
    this.launcher.className = 'guide-launcher'; this.launcher.type = 'button';
    this.launcher.setAttribute('aria-label','Abrir tutorial interactivo');
    this.launcher.setAttribute('aria-expanded','false');
    this.launcher.title = 'Aprender paso a paso';
    this.launcher.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 8 9-5 9 5-9 5-9-5Zm4 3v6c3 3 7 3 10 0v-6M21 8v8" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg><span>Tutoriales</span>';
    bridge.manager.container.appendChild(this.launcher);
    this.launcher.addEventListener('click',()=>this.active ? this.expand() : this.welcome());
    this.host = document.createElement('aside'); this.host.className = 'guided-tour'; this.host.hidden = true;
    this.host.setAttribute('aria-label','Tutor interactivo de Estructuras Pro');
    this.host.addEventListener('click',event=>this._click(event));
    this.host.addEventListener('toggle', event => { if (event.target.matches('details')) this._dock(); }, true);
    document.body.appendChild(this.host);
    this.ring = document.createElement('div'); this.ring.className = 'guide-target-ring'; this.ring.hidden = true;
    this.ring.innerHTML = '<span class="guide-target-label"><b>1</b><em>AQUÍ</em></span>'; document.body.appendChild(this.ring);
    this.connector = document.createElement('div'); this.connector.className = 'guide-connector'; this.connector.hidden = true;
    this.connector.innerHTML = `<svg aria-hidden="true"><defs><marker id="guide-arrow-head" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0 0 9 4.5 0 9Z"/></marker></defs><path class="guide-connector-shadow"/><path class="guide-connector-path" marker-end="url(#guide-arrow-head)"/><circle class="guide-connector-pulse" r="5"/></svg>`;
    document.body.appendChild(this.connector);
    this.demoCursor = document.createElement('div'); this.demoCursor.className = 'guide-demo-cursor'; this.demoCursor.hidden = true;
    this.demoCursor.innerHTML = '<svg viewBox="0 0 28 34" aria-hidden="true"><path d="M3 2v24l7-6 5 11 5-3-5-10h9Z"/></svg><span>mira</span>';
    document.body.appendChild(this.demoCursor);
    this.beacons = document.createElement('div'); this.beacons.className = 'guide-beacons';
    bridge.manager.container.appendChild(this.beacons);
    this._onEvent = event => this._record(event);
    for (const type of ['click','input','change','keydown','wheel','pointerdown','pointerup','part-outline-changed']) document.addEventListener(type,this._onEvent,true);
    window.addEventListener('resize', () => {
      if (this.host.hidden) return;
      this._dock();
      if (this.active && !this.host.matches('.is-welcome, .is-complete')) this._positionRing();
    });
    // Reloading a practice never replaces the user's unsaved original project.
    try {
      const backup = sessionStorage.getItem(BACKUP_KEY);
      if (backup) { bridge.restore(JSON.parse(backup)); sessionStorage.removeItem(BACKUP_KEY); }
    } catch (error) { console.error('No se pudo recuperar la práctica guiada',error); }
  }

  offerFirstRun() {
    try { if (localStorage.getItem(GUIDE_INTRO_KEY)) return; }
    catch { return; }
    this.welcome();
  }

  _rememberIntro() {
    try { localStorage.setItem(GUIDE_INTRO_KEY, '1'); } catch { /* Storage is optional for the tour. */ }
  }

  _syncLauncherState() {
    const expanded = !this.host.hidden && !this.minimized;
    this.launcher.setAttribute('aria-expanded', String(expanded));
    this.launcher.classList.toggle('is-powered', expanded);
    this.launcher.setAttribute('aria-label', expanded ? 'Tutoriales abiertos' : 'Abrir tutorial interactivo');
    this.launcher.title = expanded ? 'Tutoriales abiertos · cerrar desde ×' : 'Aprender paso a paso';
  }

  welcome() {
    this._rememberIntro();
    document.documentElement.classList.add('guide-visible');
    this.host.hidden = false;
    this.host.classList.remove('is-minimized', 'is-complete');
    this.host.classList.add('is-welcome');
    this.minimized = false;
    this._syncLauncherState();
    this.ring.hidden = this.connector.hidden = true;
    this.beacons.replaceChildren();
    const progress = this.progress;
    const complete = mod => mod.steps.every(item => progress[item.id]);
    const next = GUIDE_MODULES.find(mod => !complete(mod));
    const total = GUIDE_STEPS.filter(item => progress[item.id]).length;
    const resume = this.active && !this.exerciseFinished;
    const cards = GUIDE_MODULES.map((mod, index) => {
      const count = mod.steps.length;
      const done = mod.steps.filter(item => progress[item.id]).length;
      const seen = mod.steps.some(item => progress[item.id] === 'demo');
      const status = done === count ? seen ? 'Visto' : 'Completado' : done ? done + ' de ' + count : count + ' pasos';
      return `<button type="button" class="guide-hub-card" data-guide="module" data-module="${mod.id}" data-group="${mod.group}">
        <span class="guide-hub-art">${tutorialArtwork(mod.id)}</span>
        <span class="guide-hub-text"><b>${mod.title}</b><small>${mod.desc}</small></span>
        <span class="guide-hub-count ${done === count ? 'done' : ''}"><span>${done === count ? '✓ ' : ''}${status}</span>
          <i><i style="width:${100 * done / count}%"></i></i><b aria-hidden="true">→</b></span>
      </button>`;
    }).join('');
    const groups = ['Todos', ...new Set(GUIDE_MODULES.map(mod => mod.group))];
    this.host.innerHTML = `${this._header('ESTRUCTURAS PRO', 'Tutoriales del editor')}
      <nav class="guide-groups" aria-label="Filtrar tutoriales">${groups.map((group,i)=>`<button type="button" data-guide="filter" data-group="${group}" aria-pressed="${i===0}">${group}</button>`).join('')}</nav>
      <div class="guide-hub-grid"><button type="button" class="guide-hub-card general" data-group="Todos" data-guide="${resume?'resume':'start'}">
        <span class="guide-hub-art">${tutorialArtwork('all')}</span>
        <span class="guide-hub-text"><b>Recorrido general</b><small>${resume?'Volver al paso actual':next?'Desde '+next.title:'Repetir todo el recorrido'}</small></span>
        <span class="guide-hub-count"><span>${resume?'Reanudar':total&&next?'Continuar':'Empezar'} · ${total}/${GUIDE_STEPS.length}</span><b>→</b></span></button>${cards}</div>
      <div class="guide-hub-footer"><div class="guide-pages" hidden></div><p class="guide-safe">Practica en un modelo temporal. Tu proyecto se recupera al salir.</p>
        <a class="guide-course-link" href="${import.meta.env?.BASE_URL || './'}manual/Guia-visual.pdf" download="Estructuras-Pro-Guia-visual.pdf">Manual PDF</a>
        <button type="button" class="guide-course-link" data-guide="close">Volver al editor →</button></div>`;
    this.host.scrollTop = 0;
    if (!this.active && this.b.hasRecovery?.()) {
      const button = document.createElement('button');
      button.className = 'guide-course-link';
      button.textContent = 'Recuperar proyecto';
      button.onclick = () => this.b.recover();
      this.host.querySelector('.guide-hub-footer .guide-safe').replaceWith(button);
    }
    this.filter='Todos';this.page=0;
    this._dock();
    this.host.querySelector('.guide-header b')?.focus({preventScroll:true});
  }

  _saveProgress() {
    const id = this.step.id;
    if (this.progress[id] !== 'done') this.progress[id] = this.watched ? 'demo' : 'done';
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(this.progress)); } catch { /* Optional on shared computers. */ }
  }

  start(moduleId = 'all') {
    if (this.busy) return;
    this._rememberIntro();
    if (!this.active) {
      this.backup = this.b.snapshot();
      try { sessionStorage.setItem(BACKUP_KEY, JSON.stringify(this.backup)); }
      catch { this.welcome(); this._message('No hay espacio para proteger tu proyecto. Guarda el archivo antes de iniciar el tutorial.'); return; }
      this.active = true;
      this.abort = new AbortController();
    }
    if (!this.timer) this.timer = setInterval(() => this._tick(), 160);
    this.activeModule = moduleId;
    this.activeSteps = stepsForModule(moduleId);
    this.exerciseFinished = false;
    document.documentElement.classList.add('guide-visible');
    this.host.hidden = false;
    this.minimized = false;
    this.host.classList.remove('is-minimized', 'is-welcome', 'is-complete');
    this.completed.clear();
    this.launcher.classList.add('is-running');
    this._syncLauncherState();
    const first = moduleId === 'all' ? this.activeSteps.find(item => !this.progress[item.id]) : null;
    const index = first ? this.activeSteps.findIndex(item => item.module === first.module) : 0;
    this.lesson = null;
    this.showStep(index);
  }

  _seedForModule(moduleId) {
    const m = this.b.manager;
    this.b.closePanels();
    this.b.begin();
    this.partOutline = null;
    if (moduleId !== 'pivot') this.lesson = GUIDE_MODULES.find(mod => mod.id === moduleId);
    this.lessonStart = this.activeSteps.findIndex(item => item.module === moduleId);
    if (['starter','profiles','base','parts','aula'].includes(moduleId)) return;
    if (['measure','bolts','pivot'].includes(moduleId)) {
      const holes = moduleId === 'bolts' ? [{x:.12,y:-.12,diameter:.018}] : [];
      const plate = new Plate('base',.3,.3,.02,{holes});
      plate.setRotation(-90,0,0);
      plate.setPosition(moduleId === 'pivot' ? -.23 : 0, .01, 0);
      m.addObject(plate);
      if (moduleId === 'pivot') {
        const second = new Plate('base',.3,.3,.02);
        second.setRotation(-90,0,0);
        second.setPosition(.23,.01,0);
        m.addObject(second);
      }
      m.scene.updateMatrixWorld(true);
      m.setCameraView('top'); m.fitAll(1.7);
    } else {
      if (moduleId !== 'cuts') {
        const col = new Profile('HEB','200',1.2,'column');
        col.setPosition(0,.62,0);
        m.addObject(col);
      }
      if (moduleId !== 'precision') {
        const beam = new Profile('IPE','200',1.0,'beam');
        beam.setPosition(0,.82,-.6);
        m.addObject(beam);
      }
      if (['render','delivery'].includes(moduleId)) {
        const plate = new Plate('base',.3,.3,.02);
        plate.setRotation(-90,0,0); plate.setPosition(0,.01,0);
        m.addObject(plate);
      }
      m.scene.updateMatrixWorld(true);
      m.setCameraView('iso');
      m.camera.position.set(2,1.8,-3);
      m.orbitControls.update();
      m.fitAll(1.45);
    }
    this.b.refresh?.();
    this.b.recordExample?.();
  }

  stop() {
    this.abort?.abort(); this.cursorAnimation?.cancel(); clearInterval(this.timer); this.timer = null;
    const wasActive = this.active; this.active = false; this.busy = false;
    this.host.classList.remove("is-welcome","is-complete");
    this.host.hidden = this.ring.hidden = this.connector.hidden = this.demoCursor.hidden = true; this.host.classList.remove('is-minimized');
    this._syncLauncherState();
    this.beacons.replaceChildren(); this.weldGuide = null;
    this.b.closePanels();
    if (wasActive) {
      this.b.restore(this.backup);
      sessionStorage.removeItem(BACKUP_KEY);
      this.b.toast('Tutorial cerrado · proyecto e historial recuperados');
    }
    this.backup = null; this.launcher.classList.remove('is-running'); this.launcher.focus({preventScroll:true});
    document.documentElement.classList.remove('guide-visible');
  }

  _header(eyebrow,title) {
    const closeLabel = this.active ? 'Cerrar tutorial y volver al proyecto' : 'Cerrar tutorial';
    return `<header class="guide-header"><div><small>${eyebrow}</small><b tabindex="-1">${title}</b></div><div><button type="button" data-guide="minimize" aria-label="Minimizar tutorial" title="Minimizar">−</button><button type="button" data-guide="close" aria-label="${closeLabel}" title="${closeLabel}">×</button></div></header>`;
  }

  _targetPrompt() {
    if(this.ready)return 'COMPROBADO';
    if(this.step?.prompt)return this.step.prompt;
    if(this.step?.id==="context")return "CLIC DERECHO";
    if(TARGET_VERBS[this.step?.id])return TARGET_VERBS[this.step.id];
    const target=this._targetElement();
    if(target?.matches('input,select,textarea'))return 'EDITA ESTE CAMPO';
    if(target?.matches('canvas'))return 'ACTÚA AQUÍ';
    return 'PULSA AQUÍ';
  }

  showStep(index, resume = false) {
    if (!this.active || this.busy) return;
    const step = this.activeSteps[index];
    if (!step) return;
    if (this.lesson?.id !== step.module) this._seedForModule(step.module);
    this.index = index; this.step = step;
    const local = index - this.lessonStart;
    const steps = this.lesson.steps;
    if (!resume) {
      this.events.clear(); this.gestureStart = this.weldGuide = null; this.beacons.replaceChildren();
      this.ready = this.completed.has(step.id); this.watched = false;
      if (!this.ready) this._prepare();
    }
    const graphic = step.module === STARTER_MODULE ? guideIllustration(step.visual)
      : step.gesture ? guideMouse(step.gesture) : tutorialArtwork(step.module);
    const pct = stepProgress(this.completed, steps);
    this.host.classList.remove('is-welcome','is-complete');this.host.scrollTop=0;
    const height = this._starterHeight();
    const command = step.id === 'starter-seat' && height != null
      ? `Escribe ${Math.round(height * 1000)} en Y (mm) y pulsa Aplicar transformación.` : guideInstruction(step);
    const last = index === this.activeSteps.length-1;
    const endLesson = local === steps.length-1;
    const chapter = this.activeModule === 'all' ? `${step.chapter+1}/${GUIDE_MODULES.length} · ` : '';
    this.host.innerHTML = `${this._header(chapter + this.lesson.title, step.title)}
      <div class="guide-step-meta"><span>Paso ${local+1} de ${steps.length}</span>
        <button type="button" data-guide="track" aria-expanded="false">Ver pasos ▾</button></div>
      <div class="guide-progress" role="progressbar" aria-label="Progreso del tema" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
      <ol class="guide-checklist" hidden>${steps.map((candidate,i)=>`<li class="${i===local?'current':''}"><b>${this.completed.has(candidate.id)?'✓':i+1}</b>${candidate.title}</li>`).join('')}</ol>
      <div class="guide-step-content">
        <div class="guide-visual">${graphic}</div>
        <div class="guide-instruction"><strong>${command}</strong></div>
        <p class="guide-step-hint">${step.text}</p>
        <div class="guide-feedback" role="status" aria-live="polite"></div>
      </div>
      <footer class="guide-footer"><button type="button" class="guide-back" data-guide="back" aria-label="Paso anterior" ${local===0?'disabled':''}>←</button><button type="button" class="guide-demo" data-guide="demo">▶ Ver cómo</button><button type="button" class="guide-primary" data-guide="next" ${this.ready?'':'disabled'}>${last?'Terminar':endLesson?'Otro tema':'Siguiente'} →</button></footer>
      <div class="guide-footnote"><button type="button" data-guide="locate">Localizar</button><button type="button" data-guide="restart">Reiniciar tema</button><button type="button" data-guide="hub">Tutoriales</button></div>`;
    delete this.host.dataset.done;
    this.host.dataset.step = step.id;
    this.lastTarget = null;
    this._dock(); this.locate(); this._tick();
    this.host.querySelector('.guide-header b')?.focus({ preventScroll: true });
  }

  _prepare() {
    const { id:s, module, target } = this.step, b=this.b, m=b.manager;
    $('#context-menu')?.classList.add('hidden');
    if (target.startsWith('.ribbon-btn')) {
      const action = target.split('"')[1];
      const category = action.startsWith('view-') ? 'VISTAS'
        : ['add-heb-col','add-ipe'].includes(action) ? 'PERFILES'
        : action==='add-baseplate' ? 'UNIONES' : 'TODOS';
      $(`[data-ribbon-category="${category}"]`)?.click();
    }
    if (s==='starter-seat') { b.select(this.object('HEB')); m.fitAll(1.45); }
    if (s==='starter-orbit') { b.setTool('select'); b.select(null);m.setCameraView('iso');m.fitAll(1.6); }
    if (s==='starter-select') b.select(null);
    if (s==='context') b.select(this.object('IPE'));
    if (['join','move','cut-open'].includes(s)) { b.setTool('select');b.select(this.object('IPE')); }
    if (s==='pivot') {
      const lesson = this.lesson;
      this._seedForModule('pivot');
      this.lesson = lesson;
      this.lessonStart = this.activeSteps.findIndex(item => item.module===module);
    }
    if (module==='profiles' && s!=='heb') {
      if (b.selection.selected!==this.object('HEB')) b.select(this.object('HEB'));
      if (s==='properties') {
        const summary = [...document.querySelectorAll('#properties-panel summary')].find(el=>el.textContent.includes('Propiedades de sección'));
        if(summary){summary.dataset.guideSection='true';summary.parentElement.open=false;}
      }
    }
    if (s==='cavalier' || s.startsWith('section-') || s==='library') this._showBrowser();
    if (s==='part-open') { m.setCameraView('front'); }
    if (s==='part-outline' && !$('.part-editor [data-cad-mode="tri"]')?.classList.contains('active')) $('[data-cad-mode="tri"]')?.click();
    if (this.step.kind) { b.setTool('select'); this._setupWeld(this.step.kind); if(s==='hinge-web')b.setTool('weld'); }
    if (s==='anchor') { b.select(null);m.setCameraView('top');m.fitAll(1.8); }
    if (s==='anchor-align') { m.setCameraView('iso');m.fitAll(1.5); }
    if (s==='anchor-four' && $('#mt-align-popover')?.classList.contains('hidden')) $('#mt-align-btn')?.click();
    if (module==='bolts' && s!=='bolt') {
      const bolt=this.object('bolt');
      b.setTool('select');b.select(bolt);this._openDetails('#prop-fastener-component');
      m.objects.forEach(object=>{object.mesh.visible=object===bolt;});
      m.setCameraView('iso');if(bolt)m.focusOnObject(bolt,{animate:false,padding:2.1});
      if(['washer','remove-part','restore-part'].includes(s))this._field('#prop-fastener-component','nutWasher');
    }
    if (s==='library-piece') { b.select(null);m.fitAll(1.5); }
    if (s==='aula-quiz') b.aula._closeLightbox();
    if (s==='render-style') this._press('[data-action="mode-clay"]');
    if (s==='paint')this._openDetails(target);
    if (target.startsWith('#prop-')||target.startsWith('#btn-'))this._openDetails(target);
    this.baseline = this._fingerprint();
  }

  object(kind) {
    const objects=this.b.manager.objects;
    return kind==='stiffener'?objects.find(o=>o.params?.role==='column-stiffener')
      :kind==='bolt'?objects.find(o=>o.type==='fastener')
      :kind==='base'?objects.find(o=>o.type==='plate'&&o.params.subtype==='base')
      :objects.find(o=>o.params?.series===kind);
  }
  _starterHeight() {
    const column = this.object('HEB');
    const base = this.object('base');
    if (!column || !base) return null;
    return starterSeatHeight(column.params.length, base.mesh.position.y, base.params.thickness);
  }
  _starterPlatePoint() {
    const base = this.object('base');
    if (!base?.mesh) return null;
    const { width, height, thickness } = base.params;
    const { manager } = this.b;
    const r = manager.renderer.domElement.getBoundingClientRect();
    manager.camera.updateMatrixWorld(true);
    for (const [u, v] of [[.43, -.43], [-.43, -.43], [.43, .43], [-.43, .43]]) {
      const { x, y } = this._screen(base.mesh.localToWorld(new THREE.Vector3(width * u, height * v, thickness / 2)));
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const hit = manager.getSurfaceHitAtMouse({ clientX: x, clientY: y });
      if (hit?.objectId === base.id) return { x, y };
    }
    return null;
  }
  _fingerprint(){const m=this.b.manager;return {images:document.querySelectorAll('#practice-attachments figure').length,piece:this.b.selection.selected?.mesh.position.clone(),camera:m.camera.position.clone(),target:m.orbitControls.target.clone(),zoom:m.camera.zoom,welds:m.objects.filter(o=>o.type==='weld').length,weldIds:m.objects.filter(o=>o.type==='weld').map(o=>o.id),nut:JSON.stringify(this.object('bolt')?.params.components?.nut)};}
  _openDetails(selector){const el=$(selector);el?.closest('details')?.setAttribute('open','');return el;}
  _showBrowser(){document.documentElement.classList.remove('model-browser-collapsed');if(innerWidth<980)document.documentElement.classList.add('model-browser-open');}

  _record(event) {
    if(this.active&&event.type==='part-outline-changed'){this.partOutline=event.detail;return;}
    if (event.type === 'keydown' && event.key === 'Escape' && this.host.classList.contains('is-welcome')
      && this.host.contains(event.target)) { event.preventDefault(); this.stop(); return; }
    if(!this.active || !this.step || this.host.matches(".is-welcome,.is-complete"))return;
    if (event.type === 'input' && this.step?.id === 'starter-seat' && event.target.id === 'prop-py') {
      if (near(event.target.valueAsNumber / 1000, this._starterHeight() ?? NaN)) this.locate();
      return;
    }
    const canvas=this.b.manager.renderer.domElement;
    if(event.type==='pointerdown'&&event.target===canvas)this.gestureStart={x:event.clientX,y:event.clientY,button:event.button};
    if(event.type==='pointerup'&&this.gestureStart&&Math.hypot(event.clientX-this.gestureStart.x,event.clientY-this.gestureStart.y)>12){this.events.add(`drag:${this.gestureStart.button}`);this.gestureStart=null;}
    if(event.type==='wheel'&&event.target===canvas)this.events.add('wheel');
    if(event.type==='keydown')this.events.add(`key:${event.key.toLowerCase()}`);
    if(event.type==='click'){
      if(event.target.closest('[data-guide]'))return;
      if(event.target.closest(this.step.target))this.events.add('trigger');
      this.events.add('click');
      const target=event.target.closest('[data-action], [data-tab], [data-render-export], [data-save-cut], summary');
      if(target?.dataset.action)this.events.add(target.dataset.action);
      if(target?.dataset.tab)this.events.add(target.dataset.tab);
      if(target?.hasAttribute('data-render-export'))this.events.add('render-export');
      if(target?.hasAttribute('data-save-cut'))this.events.add('save-cut');
      if(target?.matches('summary'))this.events.add('properties-open');
      if(event.target.closest('.q-opt'))this.events.add('quiz-answer');
    }
    if(event.type==='change')this.events.add(`change:${event.target.id}`);
  }

  _check() {
    const b=this.b,m=b.manager,id=this.step.id,heb=this.object('HEB'),ipe=this.object('IPE'),bolt=this.object('bolt');
    const component=key=>bolt?.getEditableBoltComponents().find(c=>c.id===key);
    const open = selector => $(selector)?.getClientRects().length > 0;
    const anchors = m.objects.filter(o=>o.params?.subtype==='anchor');
    if(this.step.kind)return this._weldCompleted();
    if(this.step.action==='example')return Boolean($(this.step.target)?.value.trim());
    if(this.step.action==='measure')return m.measureTool.measurements.some(item=>item.type===id);
    switch(id){
      case 'starter-base':case 'base': return !!this.object('base');
      case 'starter-column':case 'heb':return !!heb;
      case 'starter-seat': {
        const base = this.object('base'),height = this._starterHeight();
        return height!==null && near(heb.mesh.position.y,height) && near(heb.mesh.position.x,base.mesh.position.x) && near(heb.mesh.position.z,base.mesh.position.z);
      }
      case 'starter-select': return !!this.object('base') && b.selection.selected === this.object('base');
      case 'column-size':return near(heb?.params.length,1.2);
      case 'column-height':return near(heb?.mesh.position.y,.62);
      case 'ipe':return !!ipe;
      case 'zoom':return this.events.has('wheel')&&(m.camera.position.distanceTo(this.baseline.camera)>.001||Math.abs(m.camera.zoom-this.baseline.zoom)>.001);
      case 'orbit':case 'starter-orbit':return this.events.has('drag:0')&&m.camera.position.distanceTo(this.baseline.camera)>.001;
      case 'pan':return this.events.has('drag:1')&&m.orbitControls.target.distanceTo(this.baseline.target)>.001;
      case 'fit':return this.events.has('key:home')||this.events.has('fit-demo');
      case 'context':return open('#context-menu')||this.events.has('context');
      case 'join':return ipe&&near(ipe.mesh.position.x,0)&&near(ipe.mesh.position.y,.82)&&near(ipe.mesh.position.z,-.6)&&Math.abs(ipe.mesh.quaternion.x)+Math.abs(ipe.mesh.quaternion.y)+Math.abs(ipe.mesh.quaternion.z)<1e-6;
      case 'duplicate':case 'redo':return m.objects.filter(o=>o.params.series==='IPE').length===2;
      case 'undo':return m.objects.filter(o=>o.params.series==='IPE').length===1;
      case 'paint':return heb?.color?.toUpperCase()==='#991B1B';
      case 'iso':case 'part-view':return m.activeView==='iso';
      case 'anchor-plan':return m.activeView==='top';
      case 'rotate':case 'scale':return b.tool()===id;
      case 'move':return b.tool()==='move';
      case 'drag-axis':return ipe&&ipe.mesh.position.distanceTo(this.baseline.piece)>.0001;
      case 'pivot':return b.selection.awaitingAnchorTarget;
      case 'mate':return b.selection.vertexAnchor&&!b.selection.awaitingAnchorTarget&&b.selection.selected?.mesh.position.distanceTo(this.baseline.piece)>.0001;
      case 'axes-off':return m.profileAxes.enabled===false;
      case 'axes-on':return m.profileAxes.enabled===true;
      case 'starter-plan':case 'plan':return m.activeView==='top';
      case 'front':return m.activeView==='front';
      case 'lateral':return m.activeView==='right';
      case 'cavalier':return m.activeView==='cavalier';
      case 'section-x':return b.sections.active==='A';
      case 'section-size':{const s=b.sections.state;return s&&near((s.max[0]-s.min[0])*(s.max[2]-s.min[2]),3,.00001);}
      case 'section-2d':return b.sections.active==='A' && !b.sections.editing && m.camera.isOrthographicCamera;
      case 'section-save-x':return b.sections.views.A?.saved&&b.sections.views.A.camera?.mode==='ortho';
      case 'properties':return b.selection.selected===heb && $('[data-guide-section]')?.parentElement.open;
      case 'grade':return heb?.steelGrade?.replaceAll(' ','')==='S355JR';
      case 'part-open':return open('.part-editor-overlay');
      case 'part-role':return $(this.step.target)?.value==='support-gusset';
      case 'part-tri':return $(this.step.target)?.classList.contains('active');
      case 'part-outline':return this.partOutline?.valid && this.partOutline.points.length===3;
      case 'part-create':return Number($('[data-queue-count]')?.textContent)>0;
      case 'part-finish':return m.objects.some(o=>o.type==='plate' && o.params.role==='support-gusset');
      case 'cut-open':return open('dialog.beam-cut[open]');
      case 'cut-miter':case 'cut-long':return $(this.step.target)?.getAttribute('aria-pressed')==='true';
      case 'cut-half':return $('.beam-cut [name=startHeight]')?.value==='100' && $('.beam-cut [name=endHeight]')?.value==='100';
      case 'cut-apply':return m.objects.some(o=>o.params.beamCuts?.some(c=>c.kind==='longitudinal'));
      case 'hinge-open':return b.weld.active;
      case 'anchor':return anchors.some(o=>o.params.hostPlateId===this.object('base')?.id&&Math.min(Math.abs(o.mesh.position.x),Math.abs(o.mesh.position.z))>.01);
      case 'anchor-align':return open('#mt-align-popover');
      case 'anchor-four':return anchors.length>=4;
      case 'bolt':return bolt&&Math.hypot(bolt.mesh.position.x-.12,bolt.mesh.position.z-.12)<.003;
      case 'bolt-length':return near(bolt?.params.shankLength,45,.001);
      case 'nut':return near(component('nut')?.rotation,30,.01);
      case 'washer':return near(component('nutWasher')?.thickness,4,.001);
      case 'remove-part':return component('nutWasher')?.enabled===false;
      case 'restore-part':return component('nutWasher')?.enabled===true;
      case 'head-washer':return near(component('headWasher')?.outerDiameter,34,.001);
      case 'library':return m.objects.some(o=>o.type==='detail-part');
      case 'library-piece':return b.selection.selectedSet.size>1&&[...b.selection.selectedSet].every(o=>o.params.assemblyId===b.selection.selected?.params.assemblyId);
      case 'render-style':return m._visualMode==='pbr';
      case 'render-open':case 'sheet-camera':return !!b.render.renderer&&!b.render.host?.hidden;
      case 'render-capture':case 'sheet-shot':return b.render.shots.length>0;
      case 'render-export':return this.events.has('export');
      case 'sheet-close':return b.render.host?.hidden;
      case 'sheet-aula':case 'aula-open':return open('#practice-node');
      case 'sheet-node':return Number($('#practice-node')?.value)>0;
      case 'sheet-jump':case 'sheet-download':return this.events.has('trigger');
      case 'sheet-import':return document.querySelectorAll('#practice-attachments figure').length>this.baseline.images;
      case 'sheet-photo':return !!$('#practice-attachments figure');
      case 'aula-photo':return open('#tut-lightbox');
      default:return id.startsWith('aula-')&&this.events.has('tut-'+id.slice(5));
    }
  }

  _tick(){
    if(!this.active||this.host.classList.contains('is-welcome')||this.host.classList.contains('is-complete'))return;
    if(!this.busy&&!this.ready&&this._check()){
      if (['starter-seat','starter-plan','join','anchor-four','part-finish'].includes(this.step.id))this.b.manager.fitAll(1.65);
      this.ready=true;
      this.completed.add(this.step.id);
      this._saveProgress();
      const pct = stepProgress(this.completed, this.lesson.steps);
      const progress=this.host.querySelector('.guide-progress');
      progress.setAttribute('aria-valuenow',String(pct));progress.firstElementChild.style.width=pct+'%';
      this.host.querySelector('.guide-checklist .current b').textContent='✓';
    }
    const feedback=this.host.querySelector('.guide-feedback');
    if(this.ready){
      this.host.querySelector('[data-guide="next"]').disabled=false;
      this.host.querySelector('[data-guide="demo"]').disabled=true;
      const message = this.progress[this.step.id]==='demo' ? '✓ Demostración vista' : '✓ Hecho';
      if(feedback.textContent!==message)feedback.textContent=message;
      feedback.classList.remove('is-warning');feedback.classList.add('is-success');
    } else if(!this.busy && !feedback.classList.contains('is-warning')){
      const hint=this._liveHint();
      if(feedback.textContent!==hint)feedback.textContent=hint;
    }
    if(this.ready && this.host.isConnected && this.host.dataset.done===this.step.id) return;
    if(this.ready)this.host.dataset.done=this.step.id;
    this._dock();
    const target=this._targetElement();
    if(!this.ready && target && this.lastTarget!==target && !this.minimized) this.locate();
    else this._positionRing();
    this._drawBeacons();
  }

  _liveHint() {
    const {weld,manager:m,tool} = this.b;
    if(this.step.kind && weld.active) return weld.mode==='full'?'Elige Tramo para marcar dos puntos.':weld.pointA?'Inicio fijado. Marca el punto 2.':'Haz clic en el punto 1.';
    if(this.step.action==='measure'&&m.measureTool.active&&m.measureTool.mode===this.step.id){
      const count = m.measureTool.pointA ? 1 : m.measureTool._points.length;
      return this.step.id==='area'&&count>=4?'Pulsa Enter para cerrar.':'Marca el punto '+(count+1)+'.';
    }
    if(tool()==='place-fastener')return 'Haz clic en el punto 1.';
    if(this.step.id==='bolt'&&this.object('bolt'))return 'Centra el tornillo en el taladro o reinicia el tema.';
    if(this.step.id==='sheet-photo'&&this.b.aula.practiceWorksheet?.processing)return 'Adjuntando la toma…';
    return '';
  }

  async _click(event) {
    const btn=event.target.closest('[data-guide]');
    const action=btn?.dataset.guide;if(!action)return;
    if(action==='close'){this.stop();return;}
    if(action==='minimize'){this.minimized=true;this.host.classList.add('is-minimized');this.ring.hidden=this.connector.hidden=true;this._syncLauncherState();this._dock();return;}
    if(this.busy)return;
    if(action==='page'){this.page+=Number(btn.dataset.by);this._dock();return;}
    if(action==='filter'){
      this.host.querySelectorAll('.guide-groups button').forEach(button=>button.setAttribute('aria-pressed',String(button===btn)));
      this.filter=btn.dataset.group;this.page=0;
      this.host.scrollTop=0;this._dock();return;
    }
    if(action==='hub'){this.welcome();return;}
    if(action==='resume'){this.showStep(this.index,true);return;}
    if(action==='track'){
      const list=this.host.querySelector('.guide-checklist');
      list.hidden=!list.hidden;btn.setAttribute('aria-expanded',String(!list.hidden));this._dock();return;
    }
    if(action==='restart'){
      const first=this.lessonStart;
      this.lesson.steps.forEach(step=>this.completed.delete(step.id));
      this.lesson=null;this.showStep(first);return;
    }
    if(action==='module'){this.start(btn.dataset.module);return;}
    if(action==='start'){this.start('all');return;}
    if(action==='expand'){this.expand();return;}
    if(action==='locate'){this.locate();return;}
    if(action==='back'&&this.index>this.lessonStart){this.showStep(this.index-1);return;}
    if(action==='next'&&this.ready){if(this.index===this.activeSteps.length-1)this.finish();else this.showStep(this.index+1);return;}
    if(action==='demo'&&!this.ready){
      const feedback = this.host.querySelector('.guide-feedback');
      feedback.textContent = ''; feedback.classList.remove('is-warning');
      this.busy=true;this.watched=true;btn.disabled=true;btn.textContent='Mostrando…';
      const signal=this.abort.signal;
      try {await this._animateDemoCursor();await this.demonstrate(this.step.action);}
      catch(error){this.watched=false;if(this.active&&error.name!=='AbortError')this._message(error.message||'No se ha podido completar el paso.');}
      finally{if(!signal.aborted){this.busy=false;btn.disabled=false;btn.textContent='▶ Ver cómo';this._tick();}}
    }
  }
  expand(){this.minimized=false;this.host.classList.remove('is-minimized');this._syncLauncherState();this._dock();if(!this.host.matches('.is-welcome,.is-complete'))this.locate();}
  _message(message){const el=this.host.querySelector('.guide-feedback')||this.host.querySelector('.guide-safe');if(el){el.textContent=message;el.classList.add('is-warning');}}
  finish(){
    this.ring.hidden=this.connector.hidden=true;this.beacons.replaceChildren();this.b.closePanels();
    this.exerciseFinished = true;
    const viewed=this.activeSteps.filter(item=>this.progress[item.id]==='demo').length;
    this.host.innerHTML = `${this._header('TUTORIAL COMPLETADO', this.activeModule==='all'?'Recorrido general':this.lesson.title)}
      <div class="guide-visual">${tutorialArtwork(this.activeModule)}</div>
      <div class="guide-feedback is-success">✓ ${this.activeSteps.length-viewed} pasos realizados · ${viewed} en demostración</div>
      <div class="guide-complete-actions"><button type="button" class="guide-demo" data-guide="hub">Tutoriales</button>
        <button type="button" class="guide-primary" data-guide="close">Volver al editor →</button></div>`;
    this.host.classList.add('is-complete');clearInterval(this.timer);this.timer = null;this._dock();
    this.host.querySelector('.guide-header b')?.focus({ preventScroll: true });
  }
  _dock(){
    // Native dialogs are in the top layer: keep the tutor reachable inside them.
    const dialog=[...document.querySelectorAll('dialog[open]')].at(-1);
    const lightbox=$('#tut-lightbox:not(.hidden)');
    const modal=lightbox||$('.part-editor-overlay')||(!this.b.aula.overlay?.classList.contains('hidden')?this.b.aula.overlay:null)||(!this.b.render.host?.hidden?this.b.render.host:null);
    const parent=dialog||modal||document.body;
    if(this.host.parentElement!==parent)parent.appendChild(this.host);
    if(this.ring.parentElement!==parent)parent.appendChild(this.ring);
    if(this.connector.parentElement!==parent)parent.appendChild(this.connector);
    if(this.demoCursor.parentElement!==parent)parent.appendChild(this.demoCursor);
    this.host.classList.toggle('is-in-modal',parent!==document.body);
    this.ring.classList.toggle('is-in-modal',parent!==document.body);
    this.connector.classList.toggle('is-in-modal',parent!==document.body);
    this.demoCursor.classList.toggle('is-in-modal',parent!==document.body);
    const viewport=this._space();
    if(this.host.classList.contains('is-welcome')&&!this.minimized){
      const cols=viewport.width<520?2:viewport.width<850?3:4;
      const rows=Math.max(1,Math.min(4,Math.floor((viewport.height-190)/111)));
      const size=cols*rows;
      const cards=[...this.host.querySelectorAll('.guide-hub-card')];
      const shown=cards.filter(card=>this.filter==='Todos'||this.filter===card.dataset.group);
      const pages=Math.ceil(shown.length/size);
      this.page=Math.max(0,Math.min(this.page||0,pages-1));
      cards.forEach(card=>card.hidden=!shown.slice(this.page*size,(this.page+1)*size).includes(card));
      const pager=this.host.querySelector('.guide-pages');
      pager.hidden=pages<=1;
      if(pages>1)pager.innerHTML=`<button data-guide="page" data-by="-1" ${this.page?'':'disabled'}>←</button> ${this.page+1} / ${pages} <button data-guide="page" data-by="1" ${this.page+1===pages?'disabled':''}>→</button>`;
      this.host.style.setProperty('--cols',cols);
      this.host.style.setProperty('--rows',rows);
    }
    const width=this.host.classList.contains('is-welcome')?1100:this.host.classList.contains('is-complete')?360:276;
    this.host.style.width=Math.max(180,Math.min(width,viewport.width-28))+'px';
    this.host.style.maxHeight=Math.max(130,viewport.height-30)+'px';
    if(this.minimized&&!this.host.querySelector('[data-guide="expand"]')){
      const expand=document.createElement('button');expand.type='button';expand.dataset.guide='expand';expand.className='guide-expand';
      // Keep the compact state accessible without stealing editor gestures.
      expand.textContent='Reanudar tutorial →';this.host.appendChild(expand);
    }
    if(this.minimized){
      const space=this._space();
      Object.assign(this.host.style,{left:`${Math.max(12,space.width-247)}px`,top:`${Math.max(12,space.height-96)}px`,right:'auto',bottom:'auto'});
      return;
    }
    if(this.host.classList.contains('is-welcome')||this.host.classList.contains('is-complete')){
      const space=this._space();
      const x=(space.width-this.host.offsetWidth)/2,y=(space.height-this.host.offsetHeight)/2;
      Object.assign(this.host.style,{left:x+'px',top:y+'px',right:'auto',bottom:'auto'});
      return;
    }
    this._positionCoachmark();
  }

  _space(){
    const parent=this.host.parentElement;
    if(!parent||parent===document.body)return {left:0,top:0,width:innerWidth,height:innerHeight,right:innerWidth,bottom:innerHeight};
    const r=parent.getBoundingClientRect();
    return {left:r.left,top:r.top,width:r.width,height:r.height,right:r.right,bottom:r.bottom};
  }

  _targetSelector() {
    const {id,action,target,kind} = this.step;
    const at = (sel, value) => near($(sel)?.valueAsNumber, value, .01);
    const canvas='#canvas-container > canvas';
    if (kind && this.b.weld.active || action==='measure'&&this.b.manager.measureTool.active&&this.b.manager.measureTool.mode===id ||
        ['anchor','bolt'].includes(id)&&this.b.tool()==='place-fastener') return canvas;
    if(id==='properties')return '[data-guide-section]';
    if(id==='library'&&$('dialog[open] [data-insert-detail]'))return 'dialog[open] [data-insert-detail]';
    if(id==='starter-seat'&&at('#prop-py',this._starterHeight()*1000))return '#btn-apply-transform';
    if(id==='column-size'&&at('#prop-length',1200))return '#btn-apply-profile';
    if(id==='column-height'&&at('#prop-py',620))return '#btn-apply-transform';
    if(id==='join'&&at('#prop-py',820))return at('#prop-pz',-600)?'#btn-apply-transform':'#prop-pz';
    const component={
      'bolt-length':['bolt','thickness',45], nut:['nut','rotation',30],
      washer:['nutWasher','thickness',4], 'head-washer':['headWasher','outer',34],
    }[id];
    if(component && $('#prop-fastener-component')?.value===component[0]){
      const selector='#prop-component-'+component[1];
      return at(selector,component[2])?'#btn-apply-fastener-component':selector;
    }
    return target;
  }

  _targetElement(){
    const selector = this._targetSelector();
    if(!selector)return null;
    const parent=this.host.parentElement;
    const nodes=[];
    if(parent&&parent!==document.body)nodes.push(...parent.querySelectorAll(selector));
    nodes.push(...document.querySelectorAll(selector));
    return [...new Set(nodes)].find(node=>{
      if(node===this.host||this.host.contains(node))return false;
      const r=node.getBoundingClientRect(),style=getComputedStyle(node);
      return r.width>0&&r.height>0&&style.display!=='none'&&style.visibility!=='hidden';
    })||null;
  }

  _targetRect(){
    const canvas=this.b.manager.renderer.domElement;
    const resultKind={heb:'HEB',ipe:'IPE','part-create':'stiffener',base:'base',bolt:'bolt',
      'starter-base':'base','starter-column':'HEB','starter-seat':'HEB','starter-select':'base'}[this.step?.id];
    const resultObject=this.ready&&(resultKind?this.object(resultKind):this.step?.id?.startsWith('weld-')?this.b.manager.objects.filter(object=>object.type==='weld').at(-1):null);
    if(resultObject?.mesh){
      const box=new THREE.Box3().setFromObject(resultObject.mesh),p=this._screen(box.getCenter(new THREE.Vector3())),raw=canvas.getBoundingClientRect();
      if(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=raw.left&&p.x<=raw.right&&p.y>=raw.top&&p.y<=raw.bottom)return {left:p.x-58,top:p.y-48,right:p.x+58,bottom:p.y+48,width:116,height:96,element:canvas};
    }
    const element=this._targetElement();
    if(!element){
      if(!this.ready)return null;
      const raw=canvas.getBoundingClientRect(),x=raw.left+raw.width*.52,y=raw.top+raw.height*.48;
      return {left:x-56,top:y-44,right:x+56,bottom:y+44,width:112,height:88,element:canvas};
    }
    const raw=element.getBoundingClientRect();
    if(element.matches('canvas')){
      let x=raw.left+raw.width*.52,y=raw.top+raw.height*.48;
      if (['orbit','pan','starter-orbit'].includes(this.step.id)) {
        x = raw.left + raw.width * .20;
        y = raw.top + raw.height * .56;
      } else if (this.step.id === 'starter-select') {
        const point = this._starterPlatePoint();
        if (point) { x = point.x; y = point.y; }
      }
      else if(this.weldGuide){const a=this._screen(this.weldGuide.a),b=this._screen(this.weldGuide.b);x=(a.x+b.x)/2;y=(a.y+b.y)/2;}
      else {
        const focus=this.object('IPE')||this.object('HEB')||this.b.selection?.selected;
        if(focus?.mesh){const box=new THREE.Box3().setFromObject(focus.mesh),p=this._screen(box.getCenter(new THREE.Vector3()));if(Number.isFinite(p.x)&&Number.isFinite(p.y)){x=p.x;y=p.y;}}
      }
      const radius = this.step.id === 'starter-select' ? 18 : 46;
      return {left:x-radius,top:y-radius,right:x+radius,bottom:y+radius,width:radius*2,height:radius*2,element};
    }
    if(element.id==='properties-panel'){
      const height=Math.min(190,raw.height),top=raw.top+Math.min(70,Math.max(0,raw.height-height)/2);
      return {left:raw.left+6,top,right:raw.right-6,bottom:top+height,width:Math.max(0,raw.width-12),height,element};
    }
    return {left:raw.left,top:raw.top,right:raw.right,bottom:raw.bottom,width:raw.width,height:raw.height,element};
  }

  _localRect(rect){
    const space=this._space();
    return {...rect,left:rect.left-space.left,right:rect.right-space.left,top:rect.top-space.top,bottom:rect.bottom-space.top};
  }

  _positionCoachmark(){
    // Prefer a stable dock over the model tree. Move to the opposite edge
    // for tree actions or modal controls that occupy the dock.
    const space=this._space(), w=this.host.offsetWidth, h=this.host.offsetHeight;
    const target=this._targetElement();
    const box=target?.getBoundingClientRect();
    const visor=this.b.manager.container.getBoundingClientRect();
    const x=target?.matches('canvas') ? space.width/2 : (box?.left??Infinity)-space.left;
    const inTree=target?.closest('#sidebar')||x < w+24 && box?.bottom-space.top>space.height-h-16;
    const right=Boolean(inTree || this.step.id==='axes-off'||this.step.id==='axes-on');
    const left=right ? space.width-w-12 : 12;
    const bottom=this.host.parentElement===document.body?Math.max(14,space.height-visor.bottom+12):12;
    let top=Math.max(10,space.height-h-bottom);
    if(box && !target.matches('canvas') && x<left+w && box.right-space.left>left && box.bottom-space.top>top && box.top-space.top>h+24)top=12;
    Object.assign(this.host.style,{left:Math.max(8,left)+'px',top:top+'px',right:'auto',bottom:'auto'});
  }

  locate(){
    if(!this.step||this.minimized||this.host.matches('.is-welcome,.is-complete'))return;
    const selector = this._targetSelector();
    let target=this._targetElement();
    if((!target&&selector.includes('data-action'))||(target?.closest('#ribbon')&&!target.getClientRects().length)){$('[data-ribbon-category="TODOS"]')?.click();target=$(selector);}
    this.lastTarget=target;
    if(target){
      if(this.step.id!=='properties')target.closest('details')?.setAttribute('open','');
      if(target.closest('#sidebar'))this._showBrowser();
      // Scroll the ribbon/inspector, never the page or the 3D camera.
      target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    }
    this._dock();this._positionRing();
  }
  _positionRing(){
    const global=this._targetRect();
    if(this.ready||this._guidePoints().length&&global?.element?.matches('canvas')){this.ring.hidden=this.connector.hidden=true;return;}
    if(!global||this.minimized||this.host.hidden){this.ring.hidden=this.connector.hidden=true;return;}
    const r=this._localRect(global),space=this._space(),visible=r.right>0&&r.bottom>0&&r.left<space.width&&r.top<space.height;
    this.ring.hidden=this.connector.hidden=!visible;if(!visible)return;
    const inset=global.element?.matches('canvas')?0:4;
    Object.assign(this.ring.style,{left:`${r.left-inset}px`,top:`${r.top-inset}px`,width:`${r.width+inset*2}px`,height:`${r.height+inset*2}px`});
    this.ring.classList.toggle('is-ready',this.ready);this.ring.classList.toggle('label-below',r.top<42);
    this.connector.classList.toggle('is-ready',this.ready);
    this.ring.querySelector('b').textContent=this.ready?'✓':String(this.index+1).padStart(2,'0');
    this.ring.querySelector('em').textContent=this._targetPrompt();
    this.ring.querySelector('span').style.left=Math.min(-2,space.width-r.left-156)+'px';
    this.connector.hidden=true;
  }

  _positionConnector(target){
    const space=this._space(),hostGlobal=this.host.getBoundingClientRect(),host={left:hostGlobal.left-space.left,top:hostGlobal.top-space.top,right:hostGlobal.right-space.left,bottom:hostGlobal.bottom-space.top};
    const tc={x:(target.left+target.right)/2,y:(target.top+target.bottom)/2},hc={x:(host.left+host.right)/2,y:(host.top+host.bottom)/2};
    const horizontal=Math.abs(tc.x-hc.x)>Math.abs(tc.y-hc.y);let sx,sy,ex,ey,c1x,c1y,c2x,c2y;
    if(horizontal){
      const targetOnRight=tc.x>hc.x;sx=targetOnRight?host.right:host.left;sy=Math.min(Math.max(tc.y,host.top+24),host.bottom-24);ex=targetOnRight?target.left:target.right;ey=tc.y;
      const bend=Math.max(28,Math.abs(ex-sx)*.42);c1x=sx+(targetOnRight?bend:-bend);c1y=sy;c2x=ex+(targetOnRight?-bend*.55:bend*.55);c2y=ey;
    }else{
      const targetBelow=tc.y>hc.y;sx=Math.min(Math.max(tc.x,host.left+28),host.right-28);sy=targetBelow?host.bottom:host.top;ex=tc.x;ey=targetBelow?target.top:target.bottom;
      const bend=Math.max(28,Math.abs(ey-sy)*.42);c1x=sx;c1y=sy+(targetBelow?bend:-bend);c2x=ex;c2y=ey+(targetBelow?-bend*.55:bend*.55);
    }
    const d=`M${sx.toFixed(1)} ${sy.toFixed(1)} C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    const svg=this.connector.firstElementChild;svg.setAttribute('viewBox',`0 0 ${space.width} ${space.height}`);
    for(const path of svg.querySelectorAll('path.guide-connector-path,path.guide-connector-shadow'))path.setAttribute('d',d);
    const pulse=svg.querySelector('.guide-connector-pulse');pulse.setAttribute('cx',String(ex));pulse.setAttribute('cy',String(ey));
  }

  async _animateDemoCursor(){
    if (this._reducedMotion()) return;
    const targetGlobal=this._targetRect();if(!targetGlobal)return;
    const space=this._space(),button=this.host.querySelector('[data-guide="demo"]')?.getBoundingClientRect(),end={x:(targetGlobal.left+targetGlobal.right)/2-space.left,y:(targetGlobal.top+targetGlobal.bottom)/2-space.top};
    const start={x:(button?.left??this.host.getBoundingClientRect().left)+20-space.left,y:(button?.top??this.host.getBoundingClientRect().top)+16-space.top};
    this.demoCursor.hidden=false;this.demoCursor.classList.remove('is-clicking');
    this.cursorAnimation=this.demoCursor.animate([{transform:`translate(${start.x}px,${start.y}px) scale(.9)`,opacity:0},{offset:.18,opacity:1},{transform:`translate(${end.x}px,${end.y}px) scale(1)`,opacity:1}],{duration:680,easing:'cubic-bezier(.22,.8,.3,1)',fill:'forwards'});
    await this.cursorAnimation.finished.catch(()=>{});
    if(this.abort?.signal.aborted)throw new DOMException('Tutorial cerrado','AbortError');
    this.demoCursor.classList.add('is-clicking');await this._wait(260);this.demoCursor.hidden=true;this.demoCursor.classList.remove('is-clicking');
  }

  _reducedMotion() {
    return document.documentElement.classList.contains('reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  _field(selector,value,change=true){
    const input=$(selector);if(!input)throw new Error('Abre el panel indicado para continuar.');
    input.closest('details')?.setAttribute('open','');
    if(input.matches('select')){
      const option=[...input.options].find(option=>option.value.replaceAll(' ','')===String(value).replaceAll(' ',''));
      if(!option)throw new Error('Elige una de las opciones disponibles.');value=option.value;
    }
    input.value=String(value);
    input.dispatchEvent(new Event('input',{bubbles:true}));if(change)input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  _press(selector){const button=$(selector);if(!button)throw new Error('La herramienta indicada no está disponible.');button.closest('details')?.setAttribute('open','');button.click();}
  async _wait(ms=420){const signal=this.abort.signal;if(signal.aborted)throw new DOMException('Tutorial cerrado','AbortError');await new Promise((resolve,reject)=>{const id=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);const cancel=()=>{clearTimeout(id);reject(new DOMException('Tutorial cerrado','AbortError'));};signal.addEventListener('abort',cancel,{once:true});});}
  async _transform(object,position,rotation){
    if(!object)throw new Error('Crea primero el perfil del paso anterior.');this.b.select(object);
    for(const [i,axis] of ['x','y','z'].entries())this._field(`#prop-p${axis}`,position[i],false);
    if(rotation)for(const [i,axis] of ['x','y','z'].entries())this._field(`#prop-r${axis}`,rotation[i],false);
    this._openDetails('#btn-apply-transform');this.locate();await this._wait();this._press('#btn-apply-transform');
  }

  async demonstrate(action){
    const b=this.b,m=b.manager,step=this.step;
    switch(action){
      case 'press':this._press(step.target);break;
      case 'starterBase': if (!this.object('base')) this._press(step.target);break;
      case 'starterColumn':case 'heb': if (!this.object('HEB')) this._press(step.target);break;
      case 'starterSeat': {
        const base = this.object('base');
        if (this._starterHeight() === null) throw new Error('Reinicia el tema para recuperar la placa y el pilar.');
        await this._transform(this.object('HEB'), [base.mesh.position.x * 1000, this._starterHeight() * 1000, base.mesh.position.z * 1000]);break;
      }
      case 'starterOrbit': await this._cameraDemo('orbit');break;
      case 'starterSelect': {
        let point = this._starterPlatePoint();
        if (!point) { m.setCameraView('iso'); m.fitAll(1.6); point = this._starterPlatePoint(); }
        if (!point) throw new Error('Pulsa Inicio para volver a ver la placa.');
        b.selection.handleClick({ clientX: point.x, clientY: point.y, button: 0 });break;
      }
      case 'starterPlan':this._press(step.target);break;
      case 'columnSize':this._field('#prop-length',1200,false);await this._wait();this._press('#btn-apply-profile');break;
      case 'columnHeight':this._field('#prop-py',620,false);await this._wait();this._press('#btn-apply-transform');break;
      case 'ipe':if(!this.object('IPE'))this._press(step.target);m.setCameraView('iso');m.fitAll(1.5);break;
      case 'zoom':case 'orbit':case 'pan':await this._cameraDemo(action);break;
      case 'fit':m.fitAll(1.5);this.events.add('fit-demo');break;
      case 'duplicate':window.dispatchEvent(new KeyboardEvent('keydown',{key:'d',ctrlKey:true,bubbles:true}));break;
      case 'context':{
        const r=m.renderer.domElement.getBoundingClientRect();
        m.renderer.domElement.dispatchEvent(new MouseEvent('contextmenu',{clientX:r.left+r.width*.5,clientY:r.top+r.height*.5,button:2,bubbles:true}));break;
      }
      case 'join':await this._transform(this.object('IPE'),[0,820,-600],[0,0,0]);m.setCameraView('iso');m.camera.position.set(2,1.6,-3);m.orbitControls.update();m.fitAll(1.5);break;
      case 'move':b.setTool('move');break;
      case 'dragAxis':{
        const piece=this.object('IPE'),start=piece.mesh.position.clone();
        for(let i=1;i<=16;i++){piece.setPosition(start.x,start.y+.012*i,start.z);await this._wait(28);}
        b.select(piece);b.refresh();break;
      }
      case 'pivot':case 'mate':{
        const {x,y}=this._guidePoints()[0];
        b.selection.handleAnchorClick({clientX:x,clientY:y,button:0});break;
      }
      case 'axesOff':if(m.profileAxes.enabled)this._press(step.target);break;
      case 'axesOn':if(!m.profileAxes.enabled)this._press(step.target);break;
      case 'plan':case 'front':case 'lateral':this._press(step.target);m.fitAll(1.4);break;
      case 'cavalier':case 'sectionX':case 'sectionSize':this._press(step.target);break;
      case 'properties':$('[data-guide-section]').click();break;
      case 'grade':this._field(step.target,'S355JR');break;
      case 'partRole':this._field(step.target,'support-gusset');break;
      case 'partOutline':{
        this._press('[data-cad-mode="tri"]');
        for(const p of this._guidePoints()){
          $(step.target).dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:p.x,clientY:p.y,button:0}));
          await this._wait(400);
        }break;
      }
      case 'seam':await this._weldDemo();break;
      case 'anchor':case 'bolt':{
        this._press(step.target);await this._wait(380);
        const p=this._guidePoints()[0];
        m.renderer.domElement.dispatchEvent(new MouseEvent('click',{clientX:p.x,clientY:p.y,button:0,bubbles:true}));break;
      }
      case 'boltLength':case 'nut':case 'washer':case 'headWasher':{
        const [part,input,value]={boltLength:['bolt','thickness',45],nut:['nut','rotation',30],washer:['nutWasher','thickness',4],headWasher:['headWasher','outer',34]}[action];
        this._field('#prop-fastener-component',part);await this._wait(300);
        this._field('#prop-component-'+input,value,false);await this._wait();this._press('#btn-apply-fastener-component');break;
      }
      case 'removePart':case 'restorePart':this._press(step.target);break;
      case 'measure':{
        this._press(step.target);
        for(const p of this._guidePoints()){m.measureTool.handleClick({clientX:p.x,clientY:p.y,button:0});await this._wait(400);}
        if(step.id==='area')document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));break;
      }
      case 'library':if(!$('dialog.construction-library[open]')) await b.library.show();await this._wait();this._dock();this._press('[data-insert-detail]');break;
      case 'librarySelect':{const first=m.objects.find(o=>o.params.assemblyId);if(first)b.selection.selectObject(first,{ctrlKey:true});break;}
      case 'aulaPhoto':this._press(step.target);break;
      case 'renderStyle':this._press(step.target);m.fitAll(1.4);break;
      case 'renderOpen':b.render.open();await this._wait(450);break;
      case 'capture':await b.render.capture();break;
      case 'renderExport':this._press(step.target);break;
      case 'node':this._field(step.target,2);break;
      case 'importPhoto':{
        const blob = b.captureEditorImage?.();
        if (!blob) throw new Error('No se pudo preparar la imagen de ejemplo.');
        await b.aula.practiceWorksheet._attachFiles([new File([await (await fetch(blob)).blob()], 'vista-editor.jpg', {type:'image/jpeg'})]);
        break;
      }
      case 'example':{
        const field=$(step.target);
        this._field(step.target,field.matches('select')?field.options[1].value:({
          'sheet-student':'Ana García · Grupo A',
          'sheet-path':'Indica qué pieza recibe la carga y cuál la transmite al apoyo.',
          'sheet-solution':'Identifica los perfiles y las caras por las que se unen.',
          'sheet-order':'Enumera qué se prepara en taller y qué se monta en obra.',
        })[step.id]);break;
      }
    }
  }

  async _cameraDemo(kind){
    const m=this.b.manager;m.cancelCameraMotion();const start=m.camera.position.clone(),target=m.orbitControls.target.clone();
    const frames = this._reducedMotion() ? 1 : 24;
    for(let i=1;i<=frames;i++){
      const t=i/frames;
      if(kind==='zoom')m.camera.position.copy(target).add(start.clone().sub(target).multiplyScalar(1-.25*t));
      if(kind==='orbit')m.camera.position.copy(start.clone().sub(target).applyAxisAngle(new THREE.Vector3(0,1,0),.55*t).add(target));
      if(kind==='pan'){const offset=new THREE.Vector3(.2*t,.1*t,0);m.camera.position.copy(start).add(offset);m.orbitControls.target.copy(target).add(offset);}
      m.orbitControls.update();if (frames > 1) await this._wait(22);
    }
    this.events.add(kind==='zoom'?'wheel':kind==='orbit'?'drag:0':'drag:1');
  }

  _screen(point){const r=this.b.manager.renderer.domElement.getBoundingClientRect(),p=point.clone().project(this.b.manager.camera);return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};}
  _setupWeld(kind){
    const b=this.b,m=b.manager,owner=this.object(kind==='stiffener'?'stiffener':'IPE'),neighbour=this.object('HEB');
    this.weldGuide = null;
    if(!owner||!neighbour)return;
    m.setCameraView('iso'); m.cancelCameraMotion(); b.select(null);m.scene.updateMatrixWorld(true);b.weld.radius=.003;
    b.snap.preparePointer({clientX:0,clientY:0});b.weld.joints.pick(owner);
    const defaultPosition = m.camera.position.clone(), defaultTarget = m.orbitControls.target.clone();
    const minLength=kind==='beam'?.07:.025;
    // A chained seam can wrap around flange, radius and web. Its end-to-end
    // chord may cross empty space: teach on one real straight edge of its path.
    const candidates=b.weld.joints.segments.filter(s=>s.neighbour===neighbour).flatMap(segment=>{
      const path=segment.polyline||[{point:segment.a,normal:segment.normal},{point:segment.b,normal:segment.normal}];
      return path.slice(1).map((node,i)=>({a:path[i].point,b:node.point,
        normal:path[i].normal.clone().add(node.normal).normalize(),owner,neighbour}));
    }).filter(s=>s.a.distanceTo(s.b)>Math.max(.03, minLength));
    const center = owner.mesh.position;
    for(const segment of candidates.sort((a,b)=>b.a.distanceTo(b.b)-a.a.distanceTo(a.b))){
      const vertical=Math.abs(segment.a.y-segment.b.y)>.03;
      const side=(segment.a.y+segment.b.y)/2-center.y;
      if(kind==='beam'?!vertical:vertical || (kind==='upper'?side<.09:side>-.09))continue;
      const target = segment.a.clone().lerp(segment.b, .5);
      const length = segment.a.distanceTo(segment.b);
      const fraction = .82;
      const a = segment.a.clone().lerp(segment.b, (1 - fraction) / 2);
      const end = segment.a.clone().lerp(segment.b, (1 + fraction) / 2);
      const normalView = target.clone().addScaledVector(segment.normal, .75);
      const views = kind === 'beam'
        ? [normalView.clone().add(new THREE.Vector3(0, .06, -.15)), normalView]
        : [normalView.clone().add(new THREE.Vector3(.2, .44, -.22)), normalView, normalView.clone().add(new THREE.Vector3(.15, .3, .22))];
      for (const cameraPosition of views) {
        this._positionWeldCamera(cameraPosition, target);
        // Check the same picking path used by manual clicks, including occlusion.
        const first = this._pickWeldGuidePoint(a);
        if (!first || first.point.distanceTo(a) > .0002) continue;
        const parts = [first.segment.owner, first.segment.neighbour];
        if (!parts.includes(owner) || !parts.includes(neighbour)) continue;
        const last = this._pickWeldGuidePoint(end, first.segment);
        if (!last || last.point.distanceTo(end) > .0002 || first.point.distanceTo(last.point) < minLength) continue;
        this.weldGuide = { owner, segment, a, b: end, cameraPosition, target, minLength };
        return;
      }
    }
    this._positionWeldCamera(defaultPosition, defaultTarget);
  }
  _positionWeldCamera(position, target) {
    const { camera, orbitControls } = this.b.manager;
    camera.position.copy(position);
    orbitControls.target.copy(target);
    orbitControls.update();
    camera.updateMatrixWorld(true);
  }
  _pickWeldGuidePoint(point, preferred = null) {
    const { manager, snap, weld } = this.b;
    const { x, y } = this._screen(point);
    const event = { clientX: x, clientY: y };
    snap.preparePointer(event);
    const hit = manager.getSurfaceHitAtMouse(event);
    const owner = manager.objects.find(object => object.id === hit?.objectId);
    return weld.joints.pickNear(owner, preferred);
  }
  _guidePoints(){
    const {id,action}=this.step;
    if(this.weldGuide)return [this.weldGuide.a,this.weldGuide.b].map(point=>this._screen(point));
    if(id==='part-outline'){
      const r=$(this.step.target)?.getBoundingClientRect();
      return r?[[.43,.4],[.65,.66]].map(([u,v])=>({x:r.left+r.width*u,y:r.top+r.height*v})):[];
    }
    const plate = this.object('base');
    if(!plate)return [];
    const top=plate.mesh.position.y+plate.params.thickness/2;
    const project=(x,z)=>this._screen(new THREE.Vector3(x,top,z));
    if(action==='measure')return [[-.15,-.15],[.15,-.15],[.15,.15],[-.15,.15]].slice(0,{distance:2,angle:3,area:4}[id]).map(([x,z])=>project(x,z));
    if(id==='anchor'||id==='bolt')return [project(id==='anchor'?.11:.12,id==='anchor'?.11:.12)];
    if(id==='pivot'||id==='mate') {
      const other=id==='mate'&&this.b.selection.selected===plate;
      return [project(other?.08:-.08,-.15)];
    }
    return [];
  }
  _drawBeacons(){
    const points=this.minimized||this.ready?[]:this._guidePoints();
    const parent=this.step.id==='part-outline'?$('.part-editor-overlay'):this.b.manager.container;
    if(!parent||!points.length){if(this.beacons.childElementCount)this.beacons.replaceChildren();return;}
    if(this.beacons.parentElement!==parent)parent.appendChild(this.beacons);
    if(this.beacons.childElementCount!==points.length)this.beacons.innerHTML=points.map((_,i)=>'<span>'+(i+1)+'</span>').join('');
    const rect=parent.getBoundingClientRect();
    const tool=this.b.manager.measureTool;
    const fixed=this.weldGuide?Number(Boolean(this.b.weld.pointA)):this.step.action==='measure'?(tool.pointA?1:tool._points.length):0;
    points.forEach((p,i)=>{
      const el=this.beacons.children[i];el.style.left=(p.x-rect.left)+'px';el.style.top=(p.y-rect.top)+'px';
      el.classList.toggle('is-fixed',i<fixed);
    });
  }
  async _weldDemo(){
    if(!this.weldGuide)throw new Error('No hay contacto entre estas piezas. Revisa las cotas de los pasos anteriores.');
    const { manager, weld } = this.b;
    const guide = this.weldGuide;
    const controls = manager.orbitControls;
    const damping = controls.enableDamping;
    const enabled = controls.enabled;
    manager.cancelCameraMotion();
    controls.enableDamping = false;
    controls.update();
    if (manager.camera.isOrthographicCamera) manager.setCameraView('iso');
    this._positionWeldCamera(guide.cameraPosition, guide.target);

    const pointerAt = point => {
      manager.camera.updateMatrixWorld(true);
      const { x, y } = this._screen(point);
      return { clientX: x, clientY: y, button: 0 };
    };
    try {
      this.b.setTool('weld');
      controls.enabled = false;
      for (const point of [guide.a, guide.b]) {
        weld.handleMouseMove(pointerAt(point));
        await this._wait(650);
        if (!this.active || this.weldGuide !== guide) return;
        weld.handleClick(pointerAt(point));
      }
    } finally {
      controls.enableDamping = damping;
      controls.enabled = enabled;
    }
    if(!this._check())throw new Error('No se ha creado el cordón. Acerca el cursor a la junta marcada y fija los dos extremos.');
  }
  _weldCompleted(){
    if(!this.weldGuide)return false;
    const axis=new THREE.Line3(this.weldGuide.segment.a,this.weldGuide.segment.b);
    const tolerance=.0002;
    return this.b.manager.objects.some(object=>object.type==='weld'&&!this.baseline.weldIds.includes(object.id)
      &&[object.pointA,object.pointB].every(point=>axis.closestPointToPoint(point,true,new THREE.Vector3()).distanceTo(point)<tolerance)
      &&object.getLength()+tolerance>=this.weldGuide.minLength);
  }
}
