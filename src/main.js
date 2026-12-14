import './ui/layout.css';
import './ui/geometric-system.css';
import './ui/editor-pro.css';
import './ui/section-card.css';
import './ui/properties-panel.css';
import './ui/guided-tour.css';
import * as THREE from 'three';
import { LoginScreen } from './ui/LoginScreen.js';
import { SceneManager } from './core/SceneManager.js';
import { NavigationCube } from './core/NavigationCube.js';
import { GridManager } from './core/GridManager.js';
import { SnapManager } from './core/SnapManager.js';
import { Profile } from './entities/Profile.js';
import { Plate } from './entities/Plate.js';
import { Fastener } from './entities/Fastener.js';
import { Weld } from './entities/Weld.js';
import { SelectTool } from './tools/SelectTool.js';
import './tools/gizmo-anchor.css';
import { MeasureTool } from './tools/MeasureTool.js';
import { WeldTool } from './tools/WeldTool.js';
import { GizmoManager } from './tools/GizmoManager.js';
import { Header } from './ui/Header.js';
import { Sidebar } from './ui/Sidebar.js';
import { Ribbon } from './ui/Ribbon.js';
import { PropertiesPanel } from './ui/PropertiesPanel.js';
import { SectionDrawer } from './ui/SectionDrawer.js';
import { TutorialModule } from './ui/TutorialModule.js';
import { CustomPartEditor } from './ui/CustomPartEditor.js';
import { BeamCutEditor } from './ui/BeamCutEditor.js';
import { ProWorkspaceController } from './core/ProWorkspaceController.js';
import { LoadManager } from './core/LoadManager.js';
import { RenderStudio } from './core/RenderStudio.js';
import { prepareProject, canResizePlate, serializeBIMObject, serializeProject, restoreProject } from './core/ProjectSerializer.js';
import { DetailPart } from './entities/DetailPart.js';
import { ConstructionLibrary } from './ui/ConstructionLibrary.js';
import { cloneSelection, newAssemblyId } from './core/AssemblyOperations.js';
import { createBIMObjectFromState } from './core/ProjectSerializer.js';
import { SectionViews } from './core/SectionViews.js';
import { GuidedTour } from './ui/GuidedTour.js';
import { computeParallelCopyOffsets, alignObjects, distributeObjects, findHostPlateForPoint, isSteelHostPlate, resolveHostPlate, fastenerPlacementDirection, centerOnHostPlate, snapFastenerToPlate, computeFourCornerSymmetryDeltas } from './core/PrecisionTools.js';
import { FaceMateTool } from './core/FaceMateTool.js';
import { ASSEMBLY_PHASES, applyAssemblySequence, resetAssemblySequence } from './core/AssemblySequence.js';

// ─── DOM ELEMENTS ─────────────────────────────────────────────
const appEl = document.getElementById('app');
appEl.classList.add('hidden');

// ─── UI COMPONENTS ─────────────────────────────────────────────
const header = new Header(document.getElementById('header'));
const sidebar = new Sidebar(document.getElementById('sidebar'));
const ribbon = new Ribbon(document.getElementById('ribbon'));

let sceneManager, gridManager, snapManager, gizmoManager;
let sectionDrawer, propsPanel, tutorialModule, proController;
let customPartEditor, loadManager, renderStudio;
const beamCutEditor = new BeamCutEditor({ onCommit: commitBeamCut, toast: showToast });
let constructionLibrary;
let sectionViews;
let guidedTour;
let _selectionClipboard = [];
let selectTool, measureTool, weldTool, faceMateTool;
let navCube = null;
let activeTool = 'select';
let pendingFastenerPlacement = null;
let darkTheme = false;
let visualMode = 'pbr';
let gizmoSpace = 'world';
let _undoStack = [];
let _undoPointer = -1;
let _currentProjectName = 'Sin título';
let _savedState = null;
let _savedProjectName = _currentProjectName;
let _autosaveTimer = null;
let _draftDirty = false;
let _documentId = newAssemblyId();
let _appSettings = { units: 'metric', interfaceTheme: 'light', themePreferenceVersion: 3, snapPrecision: '1', autosave: true, reducedMotion: false };
const RECENTS_KEY = 'estructuras-pro:recent';
const VIEW_SLOTS_KEY = 'estructuras-pro:views';
const AUTOSAVE_KEY = 'estructuras-pro:auto';
const WORK_GRID_NORMAL = new THREE.Vector3(0, 1, 0);
const WORK_GRID_ORIGIN = new THREE.Vector3();

// ─── LOGIN ────────────────────────────────────────────────────
new LoginScreen((userName, launchContext = {}) => {
  appEl.classList.remove('hidden');
  header.setUser(userName);
  // Wait for browser to do layout pass before Three.js reads clientWidth
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      initApp(launchContext);
    });
  });
});

// ─── INIT ─────────────────────────────────────────────────────
function initApp(launchContext = {}) {
  const canvas = document.getElementById('canvas-container');

  sceneManager = new SceneManager(canvas);
  document.addEventListener('camera-view-changed', updateStatusBar);
  gridManager = new GridManager(sceneManager.scene, 16);
  sceneManager.gridManager = gridManager;
  gridManager.updateForCamera(
    sceneManager.camera,
    sceneManager.renderer.domElement.clientHeight,
    sceneManager.orbitControls.target,
  );
  snapManager = new SnapManager(sceneManager, gridManager);
  gizmoManager = new GizmoManager(sceneManager);

  sectionDrawer = new SectionDrawer();
  propsPanel = new PropertiesPanel(document.getElementById('properties-panel'), sectionDrawer);
  tutorialModule = new TutorialModule({
    attachProject: _serializePracticeScene, capturePracticeImage,
    onOpenPreset: (category, id) => { tutorialModule.hide(); proController.presetManager.open(category, id); },
    onRunTool: action => { tutorialModule.hide(); ribbon._emit(action); },
    getRenderShots: () => renderStudio?.shots || [],
    onPracticeChange: () => { if (!guidedTour?.active) { _draftDirty = true; updateSaveDirty(); scheduleAutosave(); } },
  });
  loadManager = new LoadManager(sceneManager, {
    toast: showToast,
    onCommit: (element) => {
      propsPanel.update(element);
      pushUndo();
      refreshWorkspace();
    },
  });
  renderStudio = new RenderStudio(sceneManager);
  customPartEditor = new CustomPartEditor(sceneManager, {
    toast: showToast,
    onCreate: (created) => {
      const pieces = Array.isArray(created) ? created : [created];
      const plate = pieces.at(-1);
      if (!plate) return;
      selectAndShow(plate);
      if (Array.isArray(created)) sceneManager.fitAll(1.2);
      else sceneManager.focusOnObject(plate, { animate: true, padding: 1.45 });
      pushUndo();
      refreshWorkspace();
    },
  });
  propsPanel.onEditPlateContour = plate => customPartEditor.open(plate, { edit: true });
  propsPanel.onCutProfile = profile => beamCutEditor.open(profile);

  // Tools
  selectTool = new SelectTool(sceneManager, snapManager, (bimObj) => {
    propsPanel.update(bimObj);
    updateMiniTransform(bimObj);
    sidebar.setActiveObjects([...selectTool.selectedSet].map(object => object.id));
    updateStatusBar();
  });
  constructionLibrary = new ConstructionLibrary({
    onInsert: (detail, data) => {
      const instanceId = newAssemblyId();
      const target = sceneManager.orbitControls.target;
      const created = data.parts.map(part => {
        const object = new DetailPart({ ...part, detailId: detail.id, detailTitle: detail.title,
          detailCategory: detail.category, detailInstanceId: instanceId, assemblyId: instanceId,
          groupLabel: detail.title, normativeReference: detail.reference });
        object.mesh.position.fromArray(part.position).add(new THREE.Vector3(target.x, 0, target.z));
        sceneManager.addObject(object); return object;
      });
      selectTool.selectObjects(created);
      const preview = new THREE.Group();
      created.forEach(object => preview.add(object.mesh.clone()));
      sceneManager.focusOnObject({ mesh: preview }, { animate: true, padding: 1.2 });
      pushUndo();
      showToast(`${detail.code} · ${created.length} piezas independientes · Ctrl+clic selecciona el nudo`, 4500);
    },
  });

  measureTool = new MeasureTool(sceneManager, snapManager);
  sceneManager.measureTool = measureTool;
  measureTool.onEdit = pushUndo;
  document.addEventListener('camera-view-changed', () => {
    const view = sceneManager.activeView;
    const section = sectionViews?.active;
    const key = section ? 'section-'+section : ({iso:'general',cavalier:'montage'}[view] || 'view-'+view);
    sidebar.setActiveView(key);
    const label = document.querySelector('.tree-view.active')?.textContent;
    if (label) document.querySelector('.header-view-context').textContent = '· VISTA: '+label;
  });
  sectionViews = new SectionViews(sceneManager, {
    onSave: pushUndo, onViewChange: key => sidebar.setActiveView(key), toast: showToast,
  });
  weldTool = new WeldTool(sceneManager, snapManager, (weld) => { selectAndShow(weld); pushUndo(); });
  faceMateTool = new FaceMateTool(sceneManager, {
    onComplete: (movedObj) => {
      setTool('select');
      selectAndShow(movedObj);
      proController?.syncBoundWelds();
      pushUndo();
    },
    toast: showToast,
  });

  propsPanel.onDelete = (el) => deleteSelected();
  propsPanel.getSelection = () => [...(selectTool?.selectedSet || [])];
  propsPanel.onSelectionMove = values => {
    const members = [...selectTool.selectedSet], delta = new THREE.Vector3(...values);
    const pivot = sceneManager.selectionTransform;
    if (sceneManager.transformControls.object === pivot.pivot) pivot.moveTo(pivot.pivot.position.clone().add(delta));
    else members.forEach(object => object.mesh.position.add(delta));
    proController?.syncBoundWelds(); pushUndo();
  };
  propsPanel.onDuplicate = (el) => duplicateSelected();
  propsPanel.onColorChange = (el, color) => { updateStatusBar(); pushUndo(); };
  propsPanel.onPropertyChange = (el) => {
    if (!selectTool.cancelAnchor()) sceneManager.attachSelection([...selectTool.selectedSet]);
    loadManager?.rebuild(el); proController?.syncBoundWelds(); updateStatusBar(); pushUndo();
  };
  propsPanel.getProfiles = () => sceneManager.objects.filter(object => object.type === 'profile');
  propsPanel.onAxisAlign = (element, targetId, sourceAnchor, targetAnchor, gap) => {
    const target = sceneManager.objects.find(object => object.id === targetId && object.type === 'profile');
    if (!target || target === element) return;
    element.alignInertiaTo(target, sourceAnchor, targetAnchor, gap);
    loadManager?.rebuild(element);
    proController?.syncBoundWelds();
    pushUndo(); refreshWorkspace();
    showToast(`Centro C encajado con ${target.designation}`);
  };

  // Listen for gizmo drop
  document.addEventListener('gizmo-drag-end', () => {
    if (sceneManager.transformControls.mode === 'scale') commitScale();
    proController?.syncBoundWelds();
    pushUndo();
  });

  wireRibbon();
  wireSidebar();
  wireHeader();
  header.onTutorialToggle = () => tutorialModule.show();
  wireCanvas();
  wireKeyboard();
  wireCommandPalette();
  wireContextMenu();
  wireViewCube();
  wireMiniTransform();
  wireInertiaAxesToggle();
  _wireStatusChips();
  window.addEventListener('pagehide', flushAutosave);
  header.beforeClose = () => {
    flushAutosave();
    return !updateSaveDirty() || confirm('Quedan cambios sin descargar. ¿Salir del editor?');
  };

  proController = new ProWorkspaceController({
    sceneManager, propsPanel, sidebar, ribbon, selectTool,
    beginFastenerPlacement: (subtype, metric) => createFastener(subtype, metric, 'bolt-matrix'),
    getSelected: () => selectTool.selected,
    selectObject: object => selectAndShow(object),
    pushUndo, toast: showToast, refresh: refreshWorkspace,
    getProjectName: () => _currentProjectName,
    onExport: exportProject, onTutorial: () => tutorialModule.show(),
  }).wire();

  // Gizmo coord sync
  sceneManager.transformControls?.addEventListener('objectChange', () => {
    if (selectTool.selected) {
      propsPanel.updateCoords(selectTool.selected);
      updateCoordReadout(selectTool.selected.getPosition());
    }
    proController?.syncBoundWelds();
    updateStatusBar();
  });

  // Force resize to get correct canvas dimensions after app is shown
  requestAnimationFrame(() => {
    sceneManager._onResize();
    requestAnimationFrame(() => sceneManager._onResize());
  });

  // Set default visual mode
  setVisualMode(visualMode, { quiet: true });

  // Status bar loop
  setInterval(updateStatusBar, 500);
  if (import.meta.env.DEV) window.__ESTRUCTURAS_DEBUG__ = {
    sceneManager, snapManager, weldTool, measureTool, sectionViews, selectTool, propsPanel,
    loadProject: _deserializeScene, serializeProject: _serializeScene, setTool,
  };

  // Toast container
  const toastEl = document.createElement('div');
  toastEl.id = 'toast-container';
  document.body.appendChild(toastEl);

  // Update recents dropdown
  _refreshRecentsDropdown();

  if (launchContext?.settings) {
    _appSettings = { ..._appSettings, ...launchContext.settings };
    document.documentElement.dataset.units = _appSettings.units || 'metric';
    document.documentElement.classList.toggle('reduced-motion', !!_appSettings.reducedMotion);
    snapManager.gridSnap = Math.max(.001, Number(_appSettings.snapPrecision || 1) / 1000);
  }
  const useDark = _appSettings.interfaceTheme === 'system'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : _appSettings.interfaceTheme !== 'light';
  header.setTheme(useDark);
  if (launchContext?.project) {
    try { _deserializeScene(launchContext.project); }
    catch (error) { alert('No se pudo abrir el proyecto. ' + error.message); }
  }
  _undoStack = [captureState()];
  _undoPointer = 0;
  markProjectSaved();
  refreshWorkspace();

  guidedTour = new GuidedTour({
    manager: sceneManager, sections: sectionViews, selection: selectTool,
    hasRecovery: () => listBackups().length > 0,
    recover: showBackups,
    weld: weldTool, snap: snapManager, aula: tutorialModule, library: constructionLibrary, render: renderStudio,
    setTool, tool: () => activeTool, select: selectAndShow, toast: showToast, refresh: refreshWorkspace,
    captureEditorImage: capturePracticeImage,
    recordExample: () => { _undoStack = [captureState()]; _undoPointer = 0; },
    snapshot: () => ({
      measurements: measureTool.exportMeasurements(),
      project: _serializeScene(), undo: structuredClone(_undoStack), pointer: _undoPointer,
      selected: [...selectTool.selectedSet].map(object => object.id), primary: selectTool.selected?.id,
      camera: { mode: sceneManager._cameraMode, view: sceneManager.activeView,
        position: sceneManager.camera.position.toArray(), quaternion: sceneManager.camera.quaternion.toArray(),
        up: sceneManager.camera.up.toArray(), target: sceneManager.orbitControls.target.toArray(), zoom: sceneManager.camera.zoom },
      visualMode, inertia: sceneManager.profileAxes.enabled, tool: activeTool, weldRadius: weldTool.radius,
      aula: { currentQ: tutorialModule.currentQ, score: tutorialModule.score,
        savedQ: localStorage.getItem('comet_upv_q'), savedScore: localStorage.getItem('comet_upv_score') },
      browserCollapsed: document.documentElement.classList.contains('model-browser-collapsed'),
      browserOpen: document.documentElement.classList.contains('model-browser-open'),
      ribbonCategory: document.querySelector('.ribbon-category-tab.active')?.dataset.ribbonCategory || 'TODOS',
      savedState: _savedState, savedName: _savedProjectName, draftDirty: _draftDirty,
      autosave: readAutosave(),
    }),
    begin: () => {
      tutorialModule.beginDemo();
      renderStudio.beginDemo();
      clearTimeout(_autosaveTimer);
      _autosaveTimer = null;
      applyState({ objects: [], sections: {} });
      _currentProjectName = 'Tutorial · modelo temporal';
      document.getElementById('project-name-input').value = _currentProjectName;
      _undoStack = [captureState()]; _undoPointer = 0;
      tutorialModule.currentQ = 0; tutorialModule.score = 0; tutorialModule.loadQuiz(); tutorialModule.updateBar();
      setVisualMode('pbr', { quiet: true });
      if (sceneManager.profileAxes.enabled === false) document.getElementById('inertia-axes-toggle')?.click();
      document.querySelector('[data-ribbon-category="TODOS"]')?.click();
      sceneManager.setCameraView('iso'); refreshWorkspace();
    },
    closePanels: () => {
      constructionLibrary.cancelPending();
      document.querySelector('.part-editor-overlay')?._closePartEditor?.();
      document.querySelectorAll('dialog.construction-detail-sheet[open],dialog.construction-library[open],dialog.beam-cut[open]').forEach(dialog => dialog.close());
      document.getElementById('context-menu')?.classList.add('hidden');
      tutorialModule.hide(); tutorialModule._closeLightbox?.(); renderStudio.close();
    },
    restore: backup => {
      if (!backup?.project) return;
      _deserializeScene(backup.project);
      measureTool.restoreMeasurements(backup.measurements || []);
      tutorialModule.endDemo();
      renderStudio.endDemo();
      _undoStack = backup.undo || [captureState()]; _undoPointer = backup.pointer ?? 0;
      _savedState = backup.savedState === undefined ? _undoStack[_undoPointer] : backup.savedState;
      _draftDirty = !!backup.draftDirty;
      _savedProjectName = backup.savedName ?? _currentProjectName;
      const state = backup.camera;
      if (state) {
        sceneManager.setCameraView(state.view || (state.mode === 'perspective' ? 'iso' : 'front'));
        // setCameraView closes cuts; restore their clipping state before restoring the exact camera.
        sectionViews.importState(backup.project.settings?.sectionViews);
        sceneManager.cancelCameraMotion();
        sceneManager.camera.position.fromArray(state.position); sceneManager.camera.up.fromArray(state.up);
        sceneManager.camera.zoom = state.zoom; sceneManager.camera.quaternion.fromArray(state.quaternion);
        sceneManager.orbitControls.target.fromArray(state.target); sceneManager.orbitControls.update();
        sceneManager.camera.updateProjectionMatrix(); sceneManager.camera.updateMatrixWorld(true);
        sceneManager.activeView = state.view; sceneManager._updateZoomLabel();
      }
      setVisualMode(backup.visualMode || 'pbr', { quiet: true }); sceneManager.profileAxes.setEnabled(backup.inertia !== false);
      const axesButton = document.getElementById('inertia-axes-toggle');
      const axesLabel = `${backup.inertia !== false ? 'Ocultar' : 'Mostrar'} ejes de inercia`;
      axesButton?.setAttribute('aria-pressed',String(backup.inertia !== false)); axesButton?.setAttribute('aria-label',axesLabel);
      axesButton?.classList.toggle('is-powered', backup.inertia !== false);
      if (axesButton) axesButton.title = axesLabel;
      const selected = sceneManager.objects.filter(object => backup.selected?.includes(object.id));
      selectTool.selectObjects(selected,sceneManager.objects.find(object => object.id === backup.primary));
      document.documentElement.classList.toggle('model-browser-collapsed',!!backup.browserCollapsed);
      document.documentElement.classList.toggle('model-browser-open',!!backup.browserOpen);
      document.querySelector(`[data-ribbon-category="${backup.ribbonCategory || 'TODOS'}"]`)?.click();
      if (backup.autosave == null) localStorage.removeItem(AUTOSAVE_KEY);
      else localStorage.setItem(AUTOSAVE_KEY, backup.autosave);
      weldTool.radius = backup.weldRadius || .005;
      if (backup.aula) {
        tutorialModule.currentQ = backup.aula.currentQ; tutorialModule.score = backup.aula.score;
        tutorialModule.loadQuiz(); tutorialModule.updateBar();
        for (const [key,value] of [['comet_upv_q',backup.aula.savedQ],['comet_upv_score',backup.aula.savedScore]]) {
          if (value == null) localStorage.removeItem(key); else localStorage.setItem(key,value);
        }
      }
      setTool(['move','rotate','scale','measure','weld'].includes(backup.tool) ? backup.tool : 'select');
      refreshWorkspace();
    },
  });
  if (import.meta.env.DEV) window.__ESTRUCTURAS_DEBUG__.guidedTour = guidedTour;

  // Disable legacy autosave state if it exists from older builds
  try { localStorage.removeItem('cometv:auto'); } catch (_) {}

  console.log('ESTRUCTURAS PRO 6.1');
  // Open the tutorial hub for every editor session; it is a passive panel and
  // can be dismissed immediately without changing the active project.
  guidedTour.welcome();
}

// ─── HELPERS ──────────────────────────────────────────────────
function refreshWorkspace() {
  sidebar.refresh(sceneManager?.objects || []);
  sidebar.setActiveObjects([...(selectTool?.selectedSet || [])].map(object => object.id));
  sectionViews?.sync();
  header?.setUndoRedoState?.(_undoPointer > 0, _undoPointer < _undoStack.length - 1);
  updateSaveDirty();
  updateStatusBar();
}
function selectAndShow(bimObj) {
  selectTool.selectObjects(bimObj ? [bimObj] : [], bimObj);
}

function commitBeamCut(profile, cuts, { copy, remove }) {
  let edited = profile;
  if (copy) {
    const state = serializeBIMObject(profile);
    delete state.id;
    state.params = { ...state.params, beamCuts: cuts, role: 'refuerzo', assemblyId: null, templateInstanceId: null };
    for (const key of ['groupLabel', 'groupId', 'detailInstanceId', 'mateTargetId', 'hostId', 'calculationStatus']) delete state.params[key];
    state.analysisInput = state.analysisResults = state.connectionInput = null;
    edited = createBIMObjectFromState(state);
    edited.mesh.quaternion.copy(profile.mesh.quaternion);
    edited.mesh.scale.copy(profile.mesh.scale);
    const { bounds } = profile.sectionGeometry;
    const spacing = (bounds.maxX - bounds.minX) / 1000 + .07;
    profile.sectionGroup.updateWorldMatrix(true, false);
    const origin = new THREE.Vector3().applyMatrix4(profile.sectionGroup.matrixWorld);
    const offset = new THREE.Vector3(spacing, 0, 0).applyMatrix4(profile.sectionGroup.matrixWorld).sub(origin);
    edited.mesh.position.copy(profile.mesh.getWorldPosition(new THREE.Vector3())).add(offset);
    sceneManager.addObject(edited);
  } else {
    profile.update({ beamCuts: cuts });
    profile.analysisResults = null;
    delete profile.params.calculationStatus;
    profile._applyUserData();
    loadManager?.rebuild(profile);
    proController?.syncBoundWelds();
  }
  selectAndShow(edited);
  if (copy) sceneManager.focusOnObject(edited, { animate: true, padding: 1.65 });
  pushUndo();
  refreshWorkspace();
  showToast(copy ? 'Refuerzo creado como pieza independiente' : remove ? 'Corte retirado' : 'Corte aplicado a la viga');
}

function createProfile(series, size, length = 1.0, orientation = 'beam', options = {}) {
  const p = new Profile(series, size, length, orientation, options);
  sceneManager.addObject(p);
  selectAndShow(p);
  sceneManager.focusOnObject(p, { animate: true, padding: 1.45 });
  pushUndo();
}

/** Creates a web stiffener auto-sized to the currently selected I/H profile (or a standard stiffener). */
function createStiffener() {
  const host = selectTool?.selected;
  if (host?.type === 'profile' && ['IPE', 'HEB', 'HEA', 'IPN', 'VOID', 'ARMADA'].includes(host.params.series) && host.engineeringData) {
    const e = host.engineeringData;
    const wingW = Math.max(0.03, (e.b - e.tw) / 2000);
    const webH = Math.max(0.04, (e.h - 2 * e.tf) / 1000);
    const thick = Math.max(0.008, Math.ceil((e.tf || 10) / 2) * 2 / 1000);
    const snipeMm = Math.max(0, Math.round((e.r || 0) + (e.r ? 4 : 0)));
    const st = new Plate('stiffener', wingW, webH, thick, { snipeMm });
    // Align stiffener right inside the selected profile's web!
    host.mesh.updateWorldMatrix(true, false);
    const localOffset = new THREE.Vector3((e.tw / 2000) + wingW / 2, 0, 0);
    const worldPos = host.sectionGroup.localToWorld(localOffset);
    st.mesh.quaternion.copy(host.sectionGroup.getWorldQuaternion(new THREE.Quaternion()));
    st.setPosition(worldPos.x, worldPos.y, worldPos.z);
    sceneManager.addObject(st);
    selectAndShow(st);
    sceneManager.focusOnObject(st, { animate: true, padding: 1.8 });
    pushUndo();
    showToast(`Rigidizador ajustado a ${host.designation} (recorte r = ${snipeMm} mm)`);
    return;
  }
  createPlate('stiffener', 0.095, 0.17, 0.01, null, { snipeMm: 16 });
}

function createPlate(subtype, w = 0.3, h = 0.3, t = subtype === 'base' ? 0.01 : 0.02, points = null, options = {}) {
  const p = new Plate(subtype, w, h, t, options);
  if (points) { p.params.points = points; p.update(p.params); }
  if (subtype === 'base') p.setRotation(-90, 0, 0);
  sceneManager.addObject(p);
  selectAndShow(p);
  const focus = subtype === 'slotted-angle'
    ? { padding: 1.7, minDistance: 0.8, maxZoom: 14 }
    : { padding: 1.45 };
  sceneManager.focusOnObject(p, { animate: true, ...focus });
  pushUndo();
}

function createFastener(subtype, metric = 'M16', sourceAction = 'add-bolt') {
  const metric_ = sourceAction === 'bolt-matrix'
    ? metric
    : (document.getElementById('global-metric-select')?.value || metric);
  const complete = sourceAction === 'add-bolt-set';
  pendingFastenerPlacement?.prompt?.remove();
  pendingFastenerPlacement = { subtype, metric: metric_, sourceAction, complete };
  setTool('place-fastener', sourceAction);
  sceneManager.renderer.domElement.style.cursor = 'crosshair';
  const label = complete ? 'tornillo completo' : { bolt: 'tornillo', anchor: 'perno J', stud: 'perno conector' }[subtype] || 'fijación';
  pendingFastenerPlacement.prompt = showToast(`Colocar ${label} ${metric_}: clic en el visor · Esc para cancelar`, 4500);
}

function placePendingFastener(event) {
  if (!pendingFastenerPlacement) return;
  const pending = pendingFastenerPlacement;
  snapManager.update(event);
  const snapInfo = snapManager.getSnapInfo();
  const snapPoint = snapManager.getSnapPoint();
  const surface = sceneManager.getSurfaceHitAtMouse(event);
  const gridPoint = pending.subtype === 'anchor' && !snapPoint && !surface
    ? sceneManager.getPlacementPlanePointAtMouse(event, WORK_GRID_ORIGIN, WORK_GRID_NORMAL)
    : null;
  let point = snapPoint?.clone() || surface?.point?.clone() || gridPoint
    || sceneManager.getPlacementPlanePointAtMouse(event);
  if (!point) {
    showToast('No se pudo determinar el punto de colocación. Mueve el cursor sobre el editor e inténtalo de nuevo.');
    return;
  }
  const surfaceId = snapInfo ? snapInfo.objectId : surface?.objectId;
  const clickedObj = sceneManager.objects.find(o => o.id === surfaceId);
  const hostPlate = isSteelHostPlate(clickedObj)
    ? clickedObj
    : findHostPlateForPoint(point, sceneManager.objects);
  let plateSnapInfo = null;
  // Auto-snap onto plate-local 5 mm grid and auto-align/mirror with existing bolts/anchors on the same plate!
  if (hostPlate && snapInfo?.type !== 'hole' && snapManager.enabled) {
    plateSnapInfo = snapFastenerToPlate(point, hostPlate, sceneManager.objects, { gridMm: 5, alignTolMm: 14 });
    point = plateSnapInfo.point;
  } else if (!snapPoint && !surface && snapManager.enabled) {
    const step = Math.max(0.005, snapManager.gridSnap || 0.005);
    point.set(
      Math.round(point.x / step) * step,
      Math.round(point.y / step) * step,
      Math.round(point.z / step) * step,
    );
  }

  const fastener = new Fastener(
    pending.subtype,
    pending.metric,
    pending.subtype === 'anchor' ? 450 : pending.subtype === 'stud' ? 100 : 60,
    pending.complete
      ? { assemblyMode: 'through-bolt', tipProtrusion: 4 }
      : pending.subtype === 'anchor'
        ? { doubleNut: true, levelingNut: true, projection: 85, groutGap: 25 }
        : {},
  );
  sceneManager.addObject(fastener);
  const normal = snapInfo?.normal || (surface?.objectId === surfaceId ? surface?.normal : null);
  const onSurface = Boolean(surfaceId);
  const placementNormal = fastenerPlacementDirection(pending.subtype, snapInfo?.type, normal, onSurface);
  const origin = point.clone();
  if (pending.subtype === 'bolt' && onSurface) {
    // Auto-size grip length if snapped onto a steel plate with known thickness.
    if (hostPlate && Number(hostPlate.params?.thickness) > 0 && pending.complete) {
      const hostMm = Math.round(hostPlate.params.thickness * 1000);
      const data = fastener._metricData();
      const suggested = Math.max(40, Math.ceil((hostMm * 2 + data.nutH + 2 * data.washerT + 6) / 5) * 5);
      fastener.update({ shankLength: suggested });
    }
    // Treat the clicked point as the underside of the bolt head. The shank
    // runs into the host while the head remains on the outside of the face.
    origin.addScaledVector(placementNormal, -Number(fastener.params.shankLength || 60) / 1000);
  }
  if (hostPlate) fastener.params.hostPlateId = hostPlate.id;
  fastener.setPosition(origin.x, origin.y, origin.z);
  fastener.mesh.quaternion.setFromUnitVectors(WORK_GRID_NORMAL, placementNormal);
  fastener.mesh.updateMatrixWorld(true);
  selectAndShow(fastener);
  setTool('select');
  sceneManager.focusOnObject(fastener, { animate: true, padding: 1.35, targetPoint: onSurface ? point : null });
  if (plateSnapInfo) {
    const alignTag = plateSnapInfo.mirrored ? ' · simétrico' : (plateSnapInfo.alignedU || plateSnapInfo.alignedV) ? ' · alineado' : '';
    showToast(`${fastener.designation} en U ${plateSnapInfo.uMm >= 0 ? '+' : ''}${plateSnapInfo.uMm} · V ${plateSnapInfo.vMm >= 0 ? '+' : ''}${plateSnapInfo.vMm} mm${alignTag} (borde ${plateSnapInfo.edgeMinMm} mm)`, 3800);
  }
  pushUndo();
}

function duplicateSelected() {
  const originals = [...selectTool.selectedSet];
  if (!originals.length) return;
  const copies = cloneSelection(originals);
  copies.forEach(object => sceneManager.addObject(object));
  selectTool.selectObjects(copies);
  pushUndo();
  showToast(`Duplicadas ${copies.length} piezas`);
}

function deleteSelected() {
  const removed = [...selectTool.selectedSet];
  if (!removed.length) return;
  selectTool.selectObjects([]);
  removed.forEach(object => sceneManager.removeObject(object));
  proController?.syncBoundWelds();
  loadManager?.rebuildAll();
  propsPanel.update(null);
  updateMiniTransform(null);
  pushUndo();
}

function groupSelected() {
  const selected = [...selectTool.selectedSet];
  if (selected.length < 2) { showToast('Seleccione al menos dos piezas con Shift+clic.'); return; }
  const id = newAssemblyId(), label = selected[0].params.detailTitle || `Grupo de ${selected.length} piezas`;
  for (const object of selected) { object.params.assemblyId = id; object.params.groupLabel = label; object._applyUserData(); }
  pushUndo(); showToast('Piezas agrupadas · Ctrl+clic selecciona el conjunto');
}

function ungroupSelected() {
  const ids = new Set([...selectTool.selectedSet].map(object => object.params.assemblyId).filter(Boolean));
  if (!ids.size) return;
  for (const object of sceneManager.objects) if (ids.has(object.params.assemblyId)) {
    delete object.params.assemblyId; delete object.params.groupLabel; object._applyUserData();
  }
  pushUndo(); showToast('Piezas desvinculadas; conservan su posición montada');
}

function copySelected() {
  _selectionClipboard = [...selectTool.selectedSet].map(serializeBIMObject);
  if (_selectionClipboard.length) showToast(`${_selectionClipboard.length} piezas copiadas · Ctrl+V para pegar`);
}

function pasteSelected() {
  if (!_selectionClipboard.length) return;
  const originals = _selectionClipboard.map(createBIMObjectFromState);
  const copies = cloneSelection(originals);
  originals.forEach(object => object._disposeMesh());
  copies.forEach(object => sceneManager.addObject(object));
  selectTool.selectObjects(copies); pushUndo();
}

function isolateSelected() {
  const selection = selectTool.selectedSet;
  if (!selection.size) return;
  sceneManager.objects.forEach(o => {
    if (!selection.has(o) && o.mesh) o.mesh.visible = false;
  });
  showToast('Aislado. Pulsa Alt+I para mostrar todo.');
}

function showAll() {
  sceneManager.objects.forEach(o => {
    if (o.mesh) o.mesh.visible = true;
  });
  showToast('Todos los elementos visibles.');
}

let _profileAxesBeforeWeld = true;

function commitScale() {
  const members = [...selectTool.selectedSet];
  const obj = members[0];
  const { originals } = sceneManager.selectionTransform;
  const scale = obj?.mesh.scale;
  const simple = obj?.type === 'plate' && canResizePlate(obj.params);
  const axial = obj?.type === 'profile' && Math.abs(scale.x-1)<1e-6 && Math.abs(scale.y-1)<1e-6;
  // A non-uniform world scale can shear a rotated part. Never bake that into a BIM object.
  const prior = originals.get(obj);
  const aligned = !prior || obj.mesh.quaternion.angleTo(new THREE.Quaternion().setFromRotationMatrix(prior)) < 1e-6;
  if (members.length === 1 && aligned && (simple || axial) && scale.toArray().every(v=>v>0 && Number.isFinite(v))) {
    const p = obj.params;
    const dimensions = simple ? {width:p.width*scale.x,height:p.height*scale.y,thickness:p.thickness*scale.z} : {length:p.length*scale.z};
    obj.mesh.scale.setScalar(1);
    obj.analysisResults = null;
    obj.update(dimensions);
  } else {
    for (const o of members) {
      if (originals.has(o)) originals.get(o).decompose(o.mesh.position,o.mesh.quaternion,o.mesh.scale);
      else o.mesh.scale.setScalar(1);
      o.mesh.updateMatrixWorld(true);
    }
    showToast('Escala cancelada. Usa una placa rectangular o el eje longitudinal de un perfil. Para otras piezas usa Propiedades.', 4500);
  }
  sceneManager.attachSelection(members);
  propsPanel.update(selectTool.selected);
}

const drawingTools = ['measure','weld','place-fastener','face-mate'];
function setTool(toolName, activeAction = null) {
  if (!['select', 'move', 'rotate', 'scale'].includes(toolName)) selectTool?.cancelAnchor();
  const wasWeld = activeTool === 'weld';
  if (toolName === 'weld' && !wasWeld) {
    _profileAxesBeforeWeld = sceneManager?.profileAxes?.enabled !== false;
    sceneManager?.detachGizmo?.();
  } else if (wasWeld && toolName !== 'weld') {
    sceneManager?.setGizmoSuppressed?.(false);
    sceneManager?.profileAxes?.setEnabled(_profileAxesBeforeWeld);
    sceneManager?.attachSelection?.([...(selectTool?.selectedSet || [])]);
  }
  document.getElementById('canvas-container')?.classList.toggle('measuring', toolName === 'measure');
  document.getElementById('canvas-container')?.classList.toggle('weld-tool-active', toolName === 'weld');
  document.getElementById('mini-transform')?.classList.toggle(
    'hidden', drawingTools.includes(toolName) || !selectTool?.selected,
  );
  if (toolName === 'weld') sceneManager?.profileAxes?.setEnabled(false);
  if (toolName !== 'place-fastener') {
    pendingFastenerPlacement?.prompt?.remove();
    pendingFastenerPlacement = null;
    if (sceneManager?.renderer?.domElement) sceneManager.renderer.domElement.style.cursor = '';
  }
  activeTool = toolName;
  measureTool.setActive(false);
  weldTool.setActive(false);
  faceMateTool?.setActive(false);

  const toolLabels = {
    select: 'Seleccionar',
    move: 'Mover',
    rotate: 'Rotar',
    scale: 'Escalar',
    measure: 'Medir',
    weld: 'Soldadura',
    'face-mate': 'Acoplar cara–cara',
    'place-fastener': 'Colocar tornillo',
  };

  if (toolName === 'measure') { measureTool.setActive(true); }
  else if (toolName === 'weld') { weldTool.setActive(true); }
  else if (toolName === 'face-mate') { faceMateTool?.setActive(true); }
  else if (toolName === 'move') { sceneManager.setGizmoMode('translate'); }
  else if (toolName === 'rotate') { sceneManager.setGizmoMode('rotate'); }
  else if (toolName === 'scale') { sceneManager.setGizmoMode('scale'); }

  sceneManager.setGizmoSuppressed(drawingTools.includes(toolName));
  if (toolName === 'select') sceneManager.setGizmoMode('translate');
  const mode = sceneManager.transformControls.mode;
  document.querySelectorAll('.mt-btn[data-mode]').forEach(btn=>btn.classList.toggle('active',btn.dataset.mode===mode));
  const activeRibbonAction = activeAction || (toolName === 'measure'
    ? `measure-${measureTool.mode}` : ('tool-' + toolName));
  ribbon.setActiveButton(activeRibbonAction);
  sidebar.setActiveTool(toolName);

  const sb = document.getElementById('sb-tool');
  if (sb) sb.textContent = toolLabels[toolName] || toolName;
}

function setVisualMode(mode, { quiet = false } = {}) {
  visualMode = mode;
  sceneManager.setVisualMode(mode);
  ribbon.setActiveModeButton(mode);
  const labels = { clay:'Básico', pbr:'Realismo', wire:'Alámbrico', xray:'Rayos X' };
  if (!quiet) showToast(`Modo: ${labels[mode] || mode}`);
}

// ─── STATUS BAR ───────────────────────────────────────────────
function updateStatusBar() {
  const sbObjs = document.getElementById('sb-objects');
  const sbSel  = document.getElementById('sb-selection');
  if (sbObjs) sbObjs.textContent = `${sceneManager?.objects?.length || 0} objetos`;
  if (sbSel) {
    sbSel.textContent = selectTool?.selected
      ? (selectTool.selectedSet && selectTool.selectedSet.size > 1
          ? `${selectTool.selectedSet.size} seleccionados`
          : selectTool.selected.designation)
      : 'Sin selección';
  }

  // Chips
  const fpsChip = document.getElementById('sb-chip-fps');
  if (fpsChip && sceneManager) {
    const paused = document.hidden || !document.hasFocus();
    fpsChip.textContent = paused ? 'PAUSA' : sceneManager.fps == null ? '— FPS' : `${sceneManager.fps} FPS`;
    fpsChip.title = paused ? 'Vista en segundo plano · cadencia pausada por el navegador' : 'Fotogramas por segundo de la vista activa';
  }

  const camChip = document.getElementById('sb-chip-cam');
  if (camChip && sceneManager?.camera) {
    const isOrtho = sceneManager.camera.type === 'OrthographicCamera';
    camChip.textContent = isOrtho ? 'ORTHO' : 'PERS';
    camChip.classList.toggle('active', !isOrtho);
  }

  const gridChip = document.getElementById('sb-chip-grid');
  if (gridChip && gridManager) gridChip.classList.toggle('active', gridManager.visible !== false);

  const snapChip = document.getElementById('sb-chip-snap');
  if (snapChip && snapManager) {
    snapChip.classList.toggle('active', !!snapManager.enabled);
    snapChip.textContent = snapManager.enabled ? `SNAP · ${String(snapManager.snapType || 'grid').toUpperCase()}` : 'SNAP · OFF';
  }
}

function _wireStatusChips() {
  document.getElementById('sb-chip-grid')?.addEventListener('click', () => {
    if (!gridManager) return;
    const v = !(gridManager.visible !== false);
    gridManager.setVisible ? gridManager.setVisible(v) : (gridManager.visible = v);
    showToast(`Grid: ${v ? 'visible' : 'oculta'}`);
    updateStatusBar();
  });
  document.getElementById('sb-chip-snap')?.addEventListener('click', () => {
    if (!snapManager) return;
    setSnapEnabled(!snapManager.enabled);

  });
  document.getElementById('sb-chip-cam')?.addEventListener('click', () => {
    const isOrtho = sceneManager?.camera?.type === 'OrthographicCamera';
    sceneManager.animateCameraTo?.(isOrtho ? 'iso' : 'top');
  });
}

// ─── COORD READOUT ─────────────────────────────────────────────
function updateCoordReadout(pos) {
  const toMillimetres = value => Math.round((value || 0) * 1000);
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(toMillimetres(val)); };
  set('cr-x', pos?.x);
  set('cr-y', pos?.y);
  set('cr-z', pos?.z);
  const sbC = document.getElementById('sb-coords');
  if (sbC && pos) sbC.textContent = `${toMillimetres(pos.x)} · ${toMillimetres(pos.y)} · ${toMillimetres(pos.z)} mm`;
}

// ─── MINI TRANSFORM + PRECISION SNAP + PARALLEL COPY + ALIGN ───
const TRANSFORM_SNAP_PRESETS = [
  { label: '5 mm · 15°', mm: 5, deg: 15, scale: 0.05 },
  { label: '1 mm · 5°',  mm: 1, deg: 5,  scale: 0.01 },
  { label: '10 mm · 15°', mm: 10, deg: 15, scale: 0.05 },
  { label: '25 mm · 45°', mm: 25, deg: 45, scale: 0.1 },
  { label: 'Libre',      mm: 0, deg: 0,  scale: 0 },
];
let _snapPresetIdx = 0;

function closeMiniPopovers() {
  document.getElementById('mt-parallel-popover')?.classList.add('hidden');
  document.getElementById('mt-align-popover')?.classList.add('hidden');
  document.getElementById('mt-parallel-btn')?.classList.remove('active');
  document.getElementById('mt-align-btn')?.classList.remove('active');
}

function updateMiniTransform(bimObj) {
  const mt = document.getElementById('mini-transform');
  if (!mt) return;
  mt.classList.toggle('hidden', !bimObj || drawingTools.includes(activeTool));
  if (!bimObj) closeMiniPopovers();
}

function openParallelCopyPopover() {
  const selected = [...(selectTool?.selectedSet || [])];
  if (!selected.length) { showToast('Selecciona al menos una pieza para copiar en paralelo.'); return; }
  const pop = document.getElementById('mt-parallel-popover');
  const alignPop = document.getElementById('mt-align-popover');
  if (!pop) return;
  alignPop?.classList.add('hidden');
  document.getElementById('mt-align-btn')?.classList.remove('active');
  const open = pop.classList.contains('hidden');
  pop.classList.toggle('hidden', !open);
  document.getElementById('mt-parallel-btn')?.classList.toggle('active', open);
  if (open) {
    const distInput = document.getElementById('mt-par-dist');
    distInput?.focus();
    distInput?.select();
  }
}

function runParallelCopy({ axis = 'x', distanceMm = 200, count = 1, bothSides = false } = {}) {
  const originals = [...(selectTool?.selectedSet || [])].filter(o => o.type !== 'weld');
  if (!originals.length) { showToast('Selecciona al menos una pieza para copiar en paralelo.'); return []; }
  const offsets = computeParallelCopyOffsets({ axis, distanceMm, count, bothSides });
  if (!offsets.length) { showToast('Indica una distancia en mm distinta de cero.'); return []; }
  const created = [];
  for (const offset of offsets) {
    const batch = cloneSelection(originals, offset);
    batch.forEach(copy => {
      sceneManager.addObject(copy);
      created.push(copy);
    });
  }
  if (created.length) {
    selectTool.selectObjects(created);
    proController?.syncBoundWelds();
    pushUndo();
    const sign = Number(distanceMm) > 0 ? '+' : '';
    showToast(`Copia paralela · ${bothSides ? '±' : sign}${distanceMm} mm en ${axis.toUpperCase()} (${created.length} ${created.length === 1 ? 'pieza' : 'piezas'})`);
  }
  return created;
}

function runAlignAction(act) {
  const selected = [...(selectTool?.selectedSet || [])];
  if (act.startsWith('align-')) {
    const axis = act.slice(6);
    if (selected.length < 2) { showToast('Selecciona 2 o más piezas (Shift+clic) para alinearlas.'); return; }
    const moved = alignObjects(selected, { axis, mode: 'first' });
    if (moved) {
      sceneManager.attachSelection(selected);
      proController?.syncBoundWelds();
      propsPanel.update(selectTool.selected);
      pushUndo();
      showToast(`Alineadas ${selected.length} piezas en eje ${axis.toUpperCase()}`);
    } else showToast(`Las piezas ya estaban alineadas en ${axis.toUpperCase()}`);
    return;
  }
  if (act.startsWith('dist-')) {
    const axis = act.slice(5);
    if (selected.length < 3) { showToast('Selecciona 3 o más piezas (Shift+clic) para distribuir.'); return; }
    const moved = distributeObjects(selected, axis);
    if (moved) {
      sceneManager.attachSelection(selected);
      proController?.syncBoundWelds();
      pushUndo();
      showToast(`Distribuidas ${selected.length} piezas en eje ${axis.toUpperCase()}`);
    }
    return;
  }
  if (act === 'center-plate') {
    const explicitPlate = selected.find(isSteelHostPlate);
    const targets = selected.filter(o => o !== explicitPlate && o.type !== 'weld');
    if (!targets.length) { showToast('Selecciona el perno o la pieza que quieras centrar en la placa.'); return; }
    const reference = targets.find(o => o.type === 'fastener') || targets[0];
    const plate = resolveHostPlate(reference, selected, sceneManager.objects);
    if (!plate) { showToast('No se encontró una placa de acero cercana. Selecciona la pieza y la placa con Shift+clic.'); return; }
    const moved = centerOnHostPlate(targets, plate);
    if (moved) {
      sceneManager.attachSelection(selected);
      proController?.syncBoundWelds();
      propsPanel.update(selectTool.selected);
      pushUndo();
      showToast(`Centrado sobre ${plate.designation}`);
    } else showToast('Ya estaba centrado en la placa.');
    return;
  }
  if (act === 'symmetry-4') {
    const fastener = selected.find(o => o.type === 'fastener');
    if (!fastener) { showToast('Selecciona un tornillo o perno colocado en una placa.'); return; }
    const plate = resolveHostPlate(fastener, selected, sceneManager.objects);
    if (!plate) { showToast('Coloca el perno o tornillo sobre una placa base o chapa primero.'); return; }
    const local = plate.mesh.worldToLocal(fastener.mesh.getWorldPosition(new THREE.Vector3()));
    if (Math.abs(local.x) < 0.01 || Math.abs(local.y) < 0.01) {
      showToast('Sitúa el perno al menos a 10 mm de cada eje central de la placa para generar las 4 esquinas.');
      return;
    }
    const deltas = computeFourCornerSymmetryDeltas(fastener, plate, sceneManager.objects);
    if (!deltas.length) { showToast('Las 4 posiciones simétricas ya están ocupadas.'); return; }
    const copies = [];
    for (const delta of deltas) {
      const batch = cloneSelection([fastener], delta);
      batch.forEach(copy => {
        copy.params.hostPlateId = plate.id;
        sceneManager.addObject(copy);
        copies.push(copy);
      });
    }
    selectTool.selectObjects([fastener, ...copies]);
    pushUndo();
    showToast(`Simetría 4 esquinas completada sobre ${plate.designation} (+${copies.length})`);
  }
}

function wireMiniTransform() {
  document.querySelectorAll('.mt-btn[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      setTool(mode === 'translate' ? 'move' : mode);
      document.querySelectorAll('.mt-btn[data-mode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.getElementById('mt-local-global')?.addEventListener('click', (e) => {
    gizmoSpace = gizmoSpace === 'world' ? 'local' : 'world';
    sceneManager.setGizmoSpace(gizmoSpace);
    const coordinateMode = gizmoSpace === 'world' ? 'globales' : 'locales';
    e.currentTarget.setAttribute('aria-label', `Coordenadas ${coordinateMode}`);
    e.currentTarget.title = `Cambiar coordenadas ${coordinateMode === 'globales' ? 'locales' : 'globales'}`;
    showToast(`Espacio: ${gizmoSpace === 'world' ? 'Global' : 'Local'}`);
  });

  document.getElementById('mt-snap-preset')?.addEventListener('click', () => {
    _snapPresetIdx = (_snapPresetIdx + 1) % TRANSFORM_SNAP_PRESETS.length;
    const preset = TRANSFORM_SNAP_PRESETS[_snapPresetIdx];
    sceneManager.setTransformSnap(preset.mm, preset.deg, preset.scale);
    const lbl = document.getElementById('mt-snap-label');
    if (lbl) lbl.textContent = preset.label;
    showToast(`Precisión de transformación: ${preset.label} (Mayús: fino · Alt: 1°)`);
  });

  document.getElementById('mt-parallel-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openParallelCopyPopover();
  });

  document.getElementById('mt-align-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = document.getElementById('mt-align-popover');
    const parPop = document.getElementById('mt-parallel-popover');
    if (!pop) return;
    parPop?.classList.add('hidden');
    document.getElementById('mt-parallel-btn')?.classList.remove('active');
    const open = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !open);
    e.currentTarget.classList.toggle('active', open);
  });

  document.querySelectorAll('[data-close-pop]').forEach(btn => btn.addEventListener('click', closeMiniPopovers));

  let parallelAxis = 'x';
  document.querySelectorAll('#mt-par-axis button').forEach(btn => {
    btn.addEventListener('click', () => {
      parallelAxis = btn.dataset.axis || 'x';
      document.querySelectorAll('#mt-par-axis button').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  document.querySelectorAll('[data-par-dist]').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById('mt-par-dist');
      if (inp) inp.value = btn.dataset.parDist;
    });
  });

  const applyParallel = () => {
    const distanceMm = Number(document.getElementById('mt-par-dist')?.value || 0);
    const count = Number(document.getElementById('mt-par-count')?.value || 1);
    const bothSides = Boolean(document.getElementById('mt-par-both')?.checked);
    const res = runParallelCopy({ axis: parallelAxis, distanceMm, count, bothSides });
    if (res.length) closeMiniPopovers();
  };
  document.getElementById('mt-par-apply')?.addEventListener('click', applyParallel);
  document.getElementById('mt-parallel-popover')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyParallel(); }
    if (e.key === 'Escape') { e.preventDefault(); closeMiniPopovers(); }
  });

  document.querySelectorAll('[data-align-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      runAlignAction(btn.dataset.alignAct);
      closeMiniPopovers();
    });
  });

  document.getElementById('mt-facemate-btn')?.addEventListener('click', () => {
    closeMiniPopovers();
    setTool(activeTool === 'face-mate' ? 'select' : 'face-mate');
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#mini-transform')) closeMiniPopovers();
  });

  // ── SECUENCIA DE MONTAJE TALLER / OBRA (Fases 1–5) ─────────
  const seqBar = document.getElementById('assembly-sequence-bar');
  const seqSlider = document.getElementById('seq-slider');
  const seqTitle = document.getElementById('seq-phase-title');
  const seqDesc = document.getElementById('seq-phase-desc');
  const seqColor = document.getElementById('seq-color-stage');
  const seqLegend = document.getElementById('seq-legend');
  const seqPlay = document.getElementById('seq-play');
  let seqTimer = null;

  const stopSeqPlay = () => {
    if (seqTimer) { clearInterval(seqTimer); seqTimer = null; }
    if (seqPlay) { seqPlay.textContent = '▶'; seqPlay.classList.remove('active'); }
  };

  const renderSeqPhase = (phase) => {
    const p = Math.max(1, Math.min(5, Math.round(Number(phase) || 5)));
    if (seqSlider) seqSlider.value = String(p);
    const meta = ASSEMBLY_PHASES[p - 1] || ASSEMBLY_PHASES[4];
    if (seqTitle) seqTitle.textContent = `Fase ${meta.short}`;
    if (seqDesc) seqDesc.textContent = meta.title;
    const colorByStage = Boolean(seqColor?.checked);
    seqLegend?.classList.toggle('hidden', !colorByStage);
    document.querySelectorAll('[data-seq-step]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.seqStep) <= p);
    });
    applyAssemblySequence(sceneManager?.objects || [], p, { colorByStage, sceneManager });
  };

  const closeSeqBar = () => {
    stopSeqPlay();
    seqBar?.classList.add('hidden');
    if (seqColor) seqColor.checked = false;
    seqLegend?.classList.add('hidden');
    resetAssemblySequence(sceneManager?.objects || [], sceneManager);
  };

  document.addEventListener('toggle-assembly-sequence', () => {
    if (!seqBar) return;
    const opening = seqBar.classList.contains('hidden');
    if (!opening) { closeSeqBar(); return; }
    seqBar.classList.remove('hidden');
    renderSeqPhase(Number(seqSlider?.value || 5));
  });
  document.getElementById('seq-close')?.addEventListener('click', closeSeqBar);
  seqSlider?.addEventListener('input', () => { stopSeqPlay(); renderSeqPhase(seqSlider.value); });
  seqColor?.addEventListener('change', () => renderSeqPhase(seqSlider?.value || 5));
  document.querySelectorAll('[data-seq-step]').forEach(btn => {
    btn.addEventListener('click', () => { stopSeqPlay(); renderSeqPhase(btn.dataset.seqStep); });
  });
  document.getElementById('seq-prev')?.addEventListener('click', () => {
    stopSeqPlay();
    renderSeqPhase(Math.max(1, Number(seqSlider?.value || 5) - 1));
  });
  document.getElementById('seq-next')?.addEventListener('click', () => {
    stopSeqPlay();
    renderSeqPhase(Math.min(5, Number(seqSlider?.value || 1) + 1));
  });
  seqPlay?.addEventListener('click', () => {
    if (seqTimer) { stopSeqPlay(); return; }
    let cur = Number(seqSlider?.value || 5);
    if (cur >= 5) cur = 0;
    seqPlay.textContent = '❚❚';
    seqPlay.classList.add('active');
    const step = () => {
      cur++;
      renderSeqPhase(cur);
      if (cur >= 5) stopSeqPlay();
    };
    step();
    if (cur < 5) seqTimer = setInterval(step, 1100);
  });
}

function setSnapEnabled(enabled) {
  snapManager.setEnabled(!!enabled);
  document.getElementById('btn-snap')?.classList.toggle('active', snapManager.enabled);
  updateStatusBar();
  showToast(`Snap: ${snapManager.enabled ? 'activo' : 'desactivado'}`);
}

function wireInertiaAxesToggle() {
  const button = document.getElementById('inertia-axes-toggle');
  const axes = sceneManager?.profileAxes;
  if (!button || !axes) return;

  const syncButton = () => {
    const visible = axes.enabled !== false;
    const label = `${visible ? 'Ocultar' : 'Mostrar'} ejes de inercia`;
    button.setAttribute('aria-pressed', String(visible));
    button.classList.toggle('is-powered', visible);
    button.setAttribute('aria-label', label);
    button.title = label;
  };

  button.addEventListener('click', () => {
    axes.setEnabled(axes.enabled === false);
    syncButton();
  });
  syncButton();
}

// ─── NAVIGATION CUBE 3D ─────────────────────────────────────────
function wireViewCube() {
  const navCanvas = document.getElementById('nav-cube-canvas');
  if (navCanvas) {
    try {
      navCube = new NavigationCube(navCanvas, sceneManager);
    } catch (e) {
      console.warn('NavigationCube init failed:', e);
    }
  }

}

// ─── RIBBON ────────────────────────────────────────────────────
function wireRibbon() {
  ribbon.on('project-new', () => header.onNew?.());
  ribbon.on('project-open', () => header.onLoad?.());
  ribbon.on('project-save', () => header.onSave?.());
  ribbon.on('project-export', () => header.onExport?.());
  // Estructura
  ribbon.on('add-heb-col',  () => createProfile('HEB', '200', 1.0, 'column'));
  ribbon.on('add-hea-col',  () => createProfile('HEA', '200', 1.0, 'column'));
  ribbon.on('add-ipe',      () => createProfile('IPE', '200', 1.0, 'beam'));
  ribbon.on('add-void',     () => createProfile('VOID', '300', 3.0, 'beam'));
  ribbon.on('add-ipn',      () => createProfile('IPN', '200', 1.0, 'beam'));
  ribbon.on('add-upn',      () => createProfile('UPN', '200', 1.0, 'beam'));
  ribbon.on('add-chs',      () => createProfile('CHS', '114.3x5.0', 1.0, 'column'));
  ribbon.on('add-shs',      () => createProfile('SHS', '100x100x5', 1.0, 'column'));
  ribbon.on('add-angle',    () => createProfile('L', '80x8', 1.0, 'beam'));
  ribbon.on('add-heb-beam', () => createProfile('HEB', '200', 1.0, 'beam'));

  // Conexiones
  ribbon.on('add-plate',       () => createPlate('base', 0.3, 0.3, 0.01));
  ribbon.on('add-concrete',    () => createPlate('concrete', 0.45, 1.2, 0.45, null, { concreteKind: 'column', depth: 0.45, concreteGrade: 'HA-25' }));
  ribbon.on('add-baseplate',   () => createPlate('base', 0.3, 0.3, 0.01));
  ribbon.on('add-stiffener',   () => createStiffener());
  ribbon.on('add-gusset-sq',   () => createPlate('support-bracket', 0.2, 0.2, 0.012));
  ribbon.on('add-gusset-tri',  () => createPlate('gusset-triangle', 0.2, 0.2, 0.012));
  ribbon.on('add-cleat',       () => createPlate('cleat', 0.1, 0.1, 0.01));
  ribbon.on('add-slotted-angle', () => createPlate('slotted-angle', 0.12, 0.1, 0.01, null, { legDepth: 0.1, slotLength: 0.05, slotDiameter: 0.018, holeDiameter: 0.018 }));
  ribbon.on('add-rocker-pin',  () => createPlate('rocker-pin', 0.04, 0.26, 0.04, null, { pinShape: 'square', seatPlate: true, seatThickness: 0.015 }));
  ribbon.on('add-neoprene',    () => createPlate('neoprene', 0.15, 0.2, 0.015));
  ribbon.on('tool-weld',       () => setTool('weld'));

  // Tornillería
  ribbon.on('add-bolt',    () => createFastener('bolt', 'M16', 'add-bolt'));
  ribbon.on('add-nut',     () => createFastener('nut', 'M16', 'add-nut'));
  ribbon.on('add-washer',  () => createFastener('washer', 'M16', 'add-washer'));
  ribbon.on('add-anchor',  () => createFastener('anchor', 'M20', 'add-anchor'));
  ribbon.on('add-stud',    () => createFastener('stud', 'M20', 'add-stud'));
  ribbon.on('add-bolt-set', () => createFastener('bolt', 'M16', 'add-bolt-set'));
  ribbon.on('array-linear', () => arrayLinearSelected());
  ribbon.on('array-polar',  () => arrayPolarSelected());
  ribbon.on('align-x',      () => alignSelected('x'));
  ribbon.on('align-y',      () => alignSelected('y'));
  ribbon.on('align-z',      () => alignSelected('z'));
  ribbon.on('measure-dist', () => { measureTool.setMode('distance'); setTool('measure', 'measure-dist'); });
  ribbon.on('measure-angle',() => { measureTool.setMode('angle');    setTool('measure', 'measure-angle'); });
  ribbon.on('measure-area', () => { measureTool.setMode('area');     setTool('measure', 'measure-area'); });
  ribbon.on('open-custom-part', () => customPartEditor?.open(selectTool.selected));
  ribbon.on('open-beam-cut', () => beamCutEditor.open(selectTool.selected));
  ribbon.on('open-render-studio', () => renderStudio?.open());
  ribbon.on('add-load-point', () => loadManager?.openDialog(selectTool.selected, 'point'));
  ribbon.on('add-load-distributed', () => loadManager?.openDialog(selectTool.selected, 'distributed'));
  ribbon.on('add-load-moment', () => loadManager?.openDialog(selectTool.selected, 'moment'));

  // Edición
  ribbon.on('tool-select',  () => setTool('select'));
  ribbon.on('tool-move',    () => setTool('move'));
  ribbon.on('tool-rotate',  () => setTool('rotate'));
  ribbon.on('tool-scale',   () => setTool('scale'));
  ribbon.on('tool-measure', () => setTool('measure'));
  ribbon.on('duplicate',    () => duplicateSelected());
  ribbon.on('delete-selected', () => deleteSelected());

  // Coord space
  ribbon.on('coord-space-world', () => {
    gizmoSpace = 'world';
    sceneManager.setGizmoSpace('world');
  });
  ribbon.on('coord-space-local', () => {
    gizmoSpace = 'local';
    sceneManager.setGizmoSpace('local');
  });

  // Visualización — cámara
  ribbon.on('view-iso',   () => sceneManager.setCameraView('iso'));
  ribbon.on('view-top',   () => sceneManager.setCameraView('top'));
  ribbon.on('view-front', () => sceneManager.setCameraView('front'));
  ribbon.on('view-left',  () => sceneManager.setCameraView('left'));
  ribbon.on('view-right', () => sceneManager.setCameraView('right'));

  // Modos visuales
  ribbon.on('mode-clay',  () => setVisualMode('clay'));
  ribbon.on('mode-pbr',   () => setVisualMode('pbr'));
  ribbon.on('mode-wire',  () => setVisualMode('wire'));
  ribbon.on('mode-xray',  () => setVisualMode('xray'));

  // Grid / Snap
  ribbon.on('toggle-snap', () => setSnapEnabled(!snapManager.enabled));

  [8, 16, 24, 32].forEach(s => ribbon.on('grid-size-' + s, () => gridManager.setSize(s)));
}

// ─── SIDEBAR ──────────────────────────────────────────────────
function wireSidebar() {
  sidebar.on('section-view', id => { setTool('select'); sectionViews.open(id); });
  sidebar.on('select',    () => setTool('select'));
  sidebar.on('move',      () => setTool('move'));
  sidebar.on('rotate',    () => setTool('rotate'));
  sidebar.on('scale',     () => setTool('scale'));
  sidebar.on('measure',   () => setTool('measure'));
  sidebar.on('weld',      () => setTool('weld'));
  sidebar.on('view-cavalier', () => { sceneManager.setCameraView('cavalier'); sceneManager.fitAll(); });
  sidebar.on('view-iso',  () => sceneManager.setCameraView('iso'));
  sidebar.on('view-top',  () => sceneManager.setCameraView('top'));
  sidebar.on('view-front',() => sceneManager.setCameraView('front'));
  sidebar.on('view-back', () => sceneManager.setCameraView('back'));
  sidebar.on('view-left', () => sceneManager.setCameraView('left'));
  sidebar.on('view-right',() => sceneManager.setCameraView('right'));
  sidebar.on('select-object', payload => {
    const id = typeof payload === 'string' ? payload : payload.id;
    const object = sceneManager.objects.find(item => item.id === id);
    if (object) selectTool.selectObject(object, typeof payload === 'string' ? {} : payload);
  });
  sidebar.on('construction-library', () => constructionLibrary.show());
  sidebar.on('select-assembly', id => selectTool.selectObjects(sceneManager.objects.filter(object => object.params.assemblyId === id)));
  sidebar.on('group-selection', groupSelected);
  sidebar.on('ungroup-selection', ungroupSelected);
}

// ─── HEADER ───────────────────────────────────────────────────
function wireHeader() {
  header.onThemeToggle = (dark) => {
    darkTheme = dark;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    sceneManager.setTheme(dark);
    gridManager?.setTheme(dark);
    navCube?.setTheme(dark);
    sectionDrawer?.setTheme?.(!dark);
    propsPanel?.refresh?.();
  };
  header.onUndo = undoAction;
  header.onRedo = redoAction;
  document.getElementById('clear-editor')?.addEventListener('click', () => {
    setTool('select'); sectionViews?.close();
    proController?.resetTransientState({ refresh: false });
    sceneManager.objects.slice().forEach(o => sceneManager.removeObject(o));
    loadManager?.clear(); measureTool.clearMeasurements();
    selectTool.selectObjects([]); propsPanel.update(null); updateMiniTransform(null);
    pushUndo(); showToast('Editor limpio · Ctrl+Z para recuperar las piezas');
  });
  header.onSave = saveProject;
  header.onLoad = loadProject;
  header.onCommandPalette = openCommandPalette;
  document.getElementById('project-name-input')?.addEventListener('input', event => {
    _currentProjectName = event.target.value || 'Sin título';
    const title = document.querySelector('.tree-project b');
    if (title) title.textContent = _currentProjectName;
    updateSaveDirty();
    scheduleAutosave();
  });
  header.onNew = () => switchDocument({project:'Sin título',objects:[]});
  document.querySelector('[data-action="backups"]').onclick = showBackups;
  header.onExport = exportProject;
}

// ─── CANVAS ───────────────────────────────────────────────────
function wireCanvas() {
  const canvasEl = sceneManager.renderer.domElement;
  const canAnchor = () => ['select', 'move', 'rotate', 'scale'].includes(activeTool);
  let anchorPointerStart = null;
  canvasEl.addEventListener('pointerdown', event => {
    if (event.button === 0) anchorPointerStart = { x: event.clientX, y: event.clientY };
  }, { capture: true });

  canvasEl.addEventListener('mousemove', (e) => {
    const anchorHover = canAnchor() ? selectTool.updateAnchorHover(e) : null;
    const snapResult = anchorHover ? anchorHover.point : activeTool === 'weld' ? null : snapManager.update(e);
    if (snapResult) {
      updateCoordReadout(snapResult);
    }

    measureTool.handleMouseMove(e);
    weldTool.handleMouseMove(e);

    // Hover detection (only in select mode)
    if (anchorHover) {
      sceneManager.clearHover();
      hideHoverTooltip();
    } else if (activeTool === 'select') {
      const hovered = sceneManager.getBIMObjectAtMouse(e);
      if (hovered !== sceneManager._hoveredObj) {
        if (hovered && !hovered._isSelected) {
          sceneManager.setHovered(hovered);
          showHoverTooltip(e, hovered);
        } else {
          sceneManager.clearHover();
          hideHoverTooltip();
        }
      }
    }
  });

  canvasEl.addEventListener('mouseleave', () => {
    selectTool.clearAnchorHover();
    sceneManager.clearHover();
    hideHoverTooltip();
  });

  canvasEl.addEventListener('click', (e) => {
    if (e.button !== 0) return;
    const start = anchorPointerStart;
    anchorPointerStart = null;
    const clickMoved = start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5;
    if (!clickMoved && !sceneManager._justMovedWithGizmo && canAnchor() && selectTool.handleAnchorClick(e)) return;
    if (sceneManager._isDragging || sceneManager._justFinishedDragging) return;
    if (activeTool === 'place-fastener') placePendingFastener(e);
    else if (activeTool === 'face-mate') faceMateTool?.handleClick(e);
    else if (activeTool === 'measure') measureTool.handleClick(e);
    else if (activeTool === 'weld') weldTool.handleClick(e);
    else selectTool.handleClick(e);
  });

  canvasEl.addEventListener('dblclick', (e) => {
    if (activeTool !== 'select') return;
    const hit = sceneManager.getBIMObjectAtMouse(e);
    if (hit) {
      selectAndShow(hit);
      sceneManager.focusOnObject(hit, { animate: true, padding: 1.45 });
    } else if (sceneManager.objects.length) {
      sceneManager.fitAll?.();
    }
  });

  canvasEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (activeTool === 'place-fastener' || activeTool === 'face-mate') {
      const message = activeTool === 'face-mate' ? 'Acoplamiento cara–cara cancelado.' : 'Colocación cancelada.';
      setTool('select');
      showToast(message);
      return;
    }
    if (selectTool.selected) showContextMenu(e.clientX, e.clientY);
  });
}

// ─── HOVER TOOLTIP ────────────────────────────────────────────
function showHoverTooltip(event, bimObj) {
  const tt = document.getElementById('hover-tooltip');
  if (!tt || !bimObj) return;
  tt.textContent = bimObj.designation || bimObj.type;
  tt.classList.remove('hidden');
  tt.style.left = (event.clientX + 14) + 'px';
  tt.style.top  = (event.clientY - 8) + 'px';
}
function hideHoverTooltip() {
  document.getElementById('hover-tooltip')?.classList.add('hidden');
}

// ─── CONTEXT MENU ─────────────────────────────────────────────
function showContextMenu(x, y) {
  const cm = document.getElementById('context-menu');
  if (!cm) return;
  cm.classList.remove('hidden');
  cm.style.left = x + 'px';
  cm.style.top  = y + 'px';
}

function wireContextMenu() {
  const cm = document.getElementById('context-menu');
  if (!cm) return;

  cm.querySelectorAll('.ctx-item').forEach(item => {
    item.addEventListener('click', () => {
      const action = item.dataset.action;
      if (action === 'duplicate') duplicateSelected();
      else if (action === 'isolate') isolateSelected();
      else if (action === 'focus') {
        if (selectTool.selected) sceneManager.focusOnObject(selectTool.selected);
      }
      else if (action === 'delete') deleteSelected();
      cm.classList.add('hidden');
    });
  });

  document.addEventListener('click', (e) => {
    if (!cm.contains(e.target)) cm.classList.add('hidden');
  });
}

// ─── KEYBOARD ─────────────────────────────────────────────────
function wireKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (guidedTour?.host.matches('.is-welcome:not(.is-minimized)') && !guidedTour.host.hidden) return;
    if (e.defaultPrevented || e.isComposing || e.target.closest?.('.beam-cut[open], input, select, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    const dialogs = document.querySelectorAll('.modal-overlay, .part-editor-overlay, #tut-overlay, .render-studio, dialog[open]');
    if ([...dialogs].some(dialog => dialog.getClientRects().length && getComputedStyle(dialog).visibility === 'visible')) return;

    const key = e.key.toLowerCase();
    if (key === 'escape' && selectTool.cancelAnchor()) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      switch (key) {
        case 'k': e.preventDefault(); openCommandPalette(); break;
        case 'c': e.preventDefault(); copySelected(); break;
        case 'v': e.preventDefault(); pasteSelected(); break;
        case 'a': e.preventDefault(); selectTool.selectObjects(sceneManager.objects.filter(object => object.mesh?.visible !== false)); break;
        case 'g': e.preventDefault(); e.shiftKey ? ungroupSelected() : groupSelected(); break;
        case 's': e.preventDefault(); saveProject(); break;
        case 'd': e.preventDefault(); e.shiftKey ? openParallelCopyPopover() : duplicateSelected(); break;
        case 'z': e.preventDefault(); e.shiftKey ? redoAction() : undoAction(); break;
        case 'y': e.preventDefault(); redoAction(); break;
      }
      return;
    }

    if (e.altKey) {
      if (key === 'i') { e.preventDefault(); showAll(); }
      return;
    }

    switch (key) {
      case 'v': case 'escape': setTool('select'); closeCommandPalette(); break;
      case 'g': setTool('move'); break;
      case 'r': setTool('rotate'); break;
      case 'w': setTool('weld'); break;
      case 'm': measureTool.setMode('distance'); setTool('measure'); break;
      case 's': setTool('scale'); break;
      case 'delete': case 'backspace': deleteSelected(); break;
      case 'f': if (selectTool.selected) sceneManager.focusOnObject(selectTool.selected); break;
      case 'home': e.preventDefault(); sceneManager.fitAll?.(); showToast('Fit All'); break;
      case '1': sceneManager.animateCameraTo ? sceneManager.animateCameraTo('iso') : sceneManager.setCameraView('iso'); break;
      case '3': sceneManager.animateCameraTo ? sceneManager.animateCameraTo('front') : sceneManager.setCameraView('front'); break;
      case '5': sceneManager.animateCameraTo ? sceneManager.animateCameraTo('left') : sceneManager.setCameraView('left'); break;
      case '7': sceneManager.animateCameraTo ? sceneManager.animateCameraTo('top') : sceneManager.setCameraView('top'); break;
    }
  });
}

// ─── COMMAND PALETTE ──────────────────────────────────────────
const COMMANDS = [
  { label: 'Añadir Columna HEB 200',   icon: 'fa-building',       action: () => createProfile('HEB','200',1,'column'),  group: 'Estructura', suggested: true },
  { label: 'Añadir Viga IPE 200',       icon: 'fa-building',       action: () => createProfile('IPE','200',1,'beam'),     group: 'Estructura', suggested: true },
  { label: 'Añadir Viga VOID · IPE 300', icon: 'fa-building',      action: () => createProfile('VOID','300',3,'beam'),    group: 'Estructura' },
  { label: 'Añadir Viga HEB 200',       icon: 'fa-building',       action: () => createProfile('HEB','200',1,'beam'),     group: 'Estructura' },
  { label: 'Cortar viga · retranqueo, inglete o refuerzo', icon: 'fa-scissors', action: () => beamCutEditor.open(selectTool.selected), group: 'Estructura' },
  { label: 'Añadir Columna HEA 200',    icon: 'fa-building',       action: () => createProfile('HEA','200',1,'column'),  group: 'Estructura' },
  { label: 'Añadir Canal UPN 200',      icon: 'fa-building',       action: () => createProfile('UPN','200',1,'beam'),    group: 'Estructura' },
  { label: 'Añadir Tubo CHS',           icon: 'fa-circle',         action: () => createProfile('CHS','114.3x5.0',1,'column'), group: 'Estructura' },
  { label: 'Añadir Tubo SHS',           icon: 'fa-square',         action: () => createProfile('SHS','100x100x5',1,'column'), group: 'Estructura' },
  { label: 'Añadir Angular L 80×8',     icon: 'fa-building',       action: () => createProfile('L','80x8',1,'beam'),    group: 'Estructura' },
  { label: 'Añadir Bloque / Soporte Hormigón H.A.', icon: 'fa-cubes', action: () => createPlate('concrete',0.45,1.2,0.45,null,{concreteKind:'column',depth:0.45,concreteGrade:'HA-25'}), group: 'Estructura' },
  { label: 'Añadir Placa Base',         icon: 'fa-square',         action: () => createPlate('base'),                    group: 'Conexiones', suggested: true },
  { label: 'Añadir Perno de anclaje J / L', icon: 'fa-anchor',     action: () => createFastener('anchor','M20','add-anchor'), group: 'Tornillería' },
  { label: 'Añadir Pieza 02 · escuadra con ranura oval', icon: 'fa-chevron-right', action: () => createPlate('slotted-angle', 0.12, 0.1, 0.01, null, { legDepth: 0.1, slotLength: 0.05, slotDiameter: 0.018, holeDiameter: 0.018 }), group: 'Conexiones' },
  { label: 'Añadir Casquillo L',        icon: 'fa-chevron-right',  action: () => createPlate('cleat', 0.1, 0.1, 0.01),   group: 'Conexiones' },
  { label: 'Añadir Apoyo Neopreno',     icon: 'fa-square',         action: () => createPlate('neoprene', 0.15, 0.2, 0.015),group: 'Conexiones' },
  { label: 'Añadir Tornillo M16',       icon: 'fa-gears',          action: () => createFastener('bolt','M16'),           group: 'Tornillería' },
  { label: 'Colocar tornillo completo', icon: 'fa-gears', action: () => createFastener('bolt', 'M16', 'add-bolt-set'), group: 'Tornillería' },
  { label: 'Matriz de tornillos en placa', icon: 'fa-table-cells', action: () => proController.presetManager.openBoltMatrix(), group: 'Tornillería' },
  { label: 'Duplicar selección',        icon: 'fa-clone',          action: duplicateSelected,   kbd: 'Ctrl+D',           group: 'Edición' },
  { label: 'Copia paralela a distancia (mm)', icon: 'fa-arrows-left-right', action: openParallelCopyPopover, kbd: 'Ctrl+Shift+D', group: 'Edición' },
  { label: 'Simetría 4 esquinas en placa', icon: 'fa-border-all', action: () => runAlignAction('symmetry-4'), group: 'Edición' },
  { label: 'Centrar en placa', icon: 'fa-crosshairs', action: () => runAlignAction('center-plate'), group: 'Edición' },
  { label: 'Medir distancia', icon: 'fa-ruler', action: () => ribbon._emit('measure-dist'), kbd: 'M', group: 'Edición', suggested: true },
  { label: 'Acoplar cara contra cara (0,00 mm)', icon: 'fa-magnet', action: () => setTool('face-mate'), group: 'Edición' },
  { label: 'Secuencia de montaje (Taller / Obra)', icon: 'fa-layer-group', action: () => document.dispatchEvent(new Event('toggle-assembly-sequence')), group: 'Visualización' },
  { label: 'Biblioteca de nudos constructivos', icon: 'fa-shapes', action: () => constructionLibrary.show(), group: 'Familias / Grupos' },
  { label: 'Agrupar piezas seleccionadas', icon: 'fa-object-group', action: groupSelected, kbd: 'Ctrl+G', group: 'Familias / Grupos' },
  { label: 'Desagrupar piezas seleccionadas', icon: 'fa-object-ungroup', action: ungroupSelected, kbd: 'Ctrl+Shift+G', group: 'Familias / Grupos' },
  { label: 'Eliminar selección',        icon: 'fa-trash-can',      action: deleteSelected,      kbd: 'Del',              group: 'Edición' },
  { label: 'Aislar selección',          icon: 'fa-eye',            action: isolateSelected,                              group: 'Edición' },
  { label: 'Mostrar todo',              icon: 'fa-eye',            action: showAll,             kbd: 'Alt+I',            group: 'Edición' },
  { label: 'Vista isométrica',          icon: 'fa-cube',           action: () => sceneManager.setCameraView('iso'),  kbd:'1', group:'Cámara', suggested: true },
  { label: 'Vista planta',              icon: 'fa-border-all',     action: () => sceneManager.setCameraView('top'),  kbd:'7', group:'Cámara' },
  { label: 'Vista frontal',             icon: 'fa-square',         action: () => sceneManager.setCameraView('front'),kbd:'3', group:'Cámara' },
  { label: 'Modo Technical Clay',       icon: 'fa-circle',         action: () => setVisualMode('clay'),                  group: 'Visualización' },
  { label: 'Modo PBR Realista',         icon: 'fa-circle',         action: () => setVisualMode('pbr'),                   group: 'Visualización' },
  { label: 'Modo Wireframe',            icon: 'fa-circle',         action: () => setVisualMode('wire'),                  group: 'Visualización' },
  { label: 'Modo X-Ray',                icon: 'fa-circle',         action: () => setVisualMode('xray'),                  group: 'Visualización' },
  { label: 'Guardar proyecto',          icon: 'fa-floppy-disk',    action: saveProject,         kbd: 'Ctrl+S',           group: 'Archivo', suggested: true },
  { label: 'Exportar proyecto',         icon: 'fa-arrow-up-from-bracket', action: exportProject, group: 'Archivo' },
  { label: 'Centrar cámara en selección', icon: 'fa-crosshairs',  action: () => { if(selectTool.selected) sceneManager.focusOnObject(selectTool.selected); }, kbd: 'F', group: 'Cámara' },
];

function openCommandPalette() {
  const overlay = document.getElementById('command-palette-overlay');
  overlay?.classList.remove('hidden');
  const input = document.getElementById('cp-input');
  if (input) { input.value = ''; input.focus(); renderCommandResults(''); }
}

function closeCommandPalette() {
  document.getElementById('command-palette-overlay')?.classList.add('hidden');
}

function renderCommandResults(query) {
  const results = document.getElementById('cp-results');
  if (!results) return;

  const search = query.trim().toLocaleLowerCase('es');
  const filtered = COMMANDS.filter(command => search
    ? command.label.toLocaleLowerCase('es').includes(search) || command.group.toLocaleLowerCase('es').includes(search)
    : command.suggested
  );

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'cp-empty';
    empty.textContent = `Sin resultados para «${query.trim()}»`;
    results.replaceChildren(empty);
    return;
  }

  const groups = {};
  filtered.forEach(c => {
    const group = search ? c.group : 'Comandos sugeridos';
    if (!groups[group]) groups[group] = [];
    groups[group].push(c);
  });

  let html = '';
  for (const [group, cmds] of Object.entries(groups)) {
    html += `<div class="cp-section-header">${group}</div>`;
    html += cmds.map(c => `
      <div class="cp-result" data-idx="${COMMANDS.indexOf(c)}">
        <i class="fa-solid ${c.icon} cp-result-icon"></i>
        <span class="cp-result-label">${c.label}</span>
        ${c.kbd ? `<kbd class="cp-result-kbd">${c.kbd}</kbd>` : ''}
      </div>
    `).join('');
  }
  results.innerHTML = html;

  results.querySelectorAll('.cp-result').forEach(el => {
    el.addEventListener('click', () => {
      const idx = parseInt(el.dataset.idx);
      closeCommandPalette();
      COMMANDS[idx]?.action();
    });
  });
}

function wireCommandPalette() {
  const input = document.getElementById('cp-input');
  input?.addEventListener('input', (e) => renderCommandResults(e.target.value));
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      closeCommandPalette();
    }
    if (e.key === 'Enter') {
      const first = document.querySelector('.cp-result');
      first?.click();
    }
  });

  document.getElementById('command-palette-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'command-palette-overlay') closeCommandPalette();
  });
}

// ─── UNDO / REDO ──────────────────────────────────────────────
function captureState() {
  proController?.resetTransientState({ refresh: false });
  return { measurements: measureTool.exportMeasurements(), objects: sceneManager.objects.map(serializeBIMObject), sections: sectionViews?.exportState() };
}

function applyState(stateData) {
  setTool('select');
  selectTool.cancelAnchor();
  measureTool.clearMeasurements();
  proController?.resetTransientState({ refresh: false });
  sceneManager.detachGizmo();
  selectTool.selectedSet.forEach(object => object.setSelected?.(false));
  selectTool.selectedSet.clear();
  selectTool.selected = null;
  sectionViews?.close();
  restoreProject({ objects: Array.isArray(stateData) ? stateData : stateData?.objects || [] }, sceneManager);
  sectionViews?.importState(stateData?.sections);
  measureTool.restoreMeasurements(stateData?.measurements || []);
  loadManager?.rebuildAll();
  propsPanel.update(null);
  updateMiniTransform(null);
  proController?.visualizer.clear();
  refreshWorkspace();
}

function pushUndo() {
  const state = captureState();
  if (JSON.stringify(state) === JSON.stringify(_undoStack[_undoPointer])) {
    refreshWorkspace();
    return;
  }
  _undoStack.splice(_undoPointer + 1);
  _undoStack.push(state);
  if (_undoStack.length > 50) _undoStack.shift();
  _undoPointer = _undoStack.length - 1;
  scheduleAutosave();
  refreshWorkspace();
}

function undoAction() {
  if (_undoPointer > 0) {
    _undoPointer--;
    applyState(_undoStack[_undoPointer]);
    scheduleAutosave();
    showToast('Deshacer (Undo)');
  } else showToast('No hay más acciones para deshacer', 1500);
}

function redoAction() {
  if (_undoPointer < _undoStack.length - 1) {
    _undoPointer++;
    applyState(_undoStack[_undoPointer]);
    scheduleAutosave();
    showToast('Rehacer (Redo)');
  } else showToast('No hay acciones para rehacer', 1500);
}

// ─── CLONE HELPER ──────────────────────────────────────────────
function _cloneBIM(src) {
  return cloneSelection([src], new THREE.Vector3())[0] || null;
}

// ─── ARRAY LINEAR ─────────────────────────────────────────────
async function arrayLinearSelected() {
  const sel = selectTool.selected;
  if (!sel) { showToast('Seleccione un elemento primero.', 2000); return; }
  const res = await openInputModal('Array Lineal', [
    { id:'count',   label:'Nº copias (2–20)', value:'4',  type:'number' },
    { id:'sx',      label:'Separación X (m)', value:'1.0', type:'number' },
    { id:'sy',      label:'Separación Y (m)', value:'0.0', type:'number' },
    { id:'sz',      label:'Separación Z (m)', value:'0.0', type:'number' },
  ]);
  if (!res) return;
  const count = Math.max(1, Math.min(20, parseInt(res.count) || 0));
  const sx = parseFloat(res.sx) || 0, sy = parseFloat(res.sy) || 0, sz = parseFloat(res.sz) || 0;

  const pos = sel.getPosition();
  for (let i = 1; i <= count; i++) {
    const dup = _cloneBIM(sel); if (!dup) continue;
    sceneManager.addObject(dup);
    dup.setPosition(pos.x + sx * i, pos.y + sy * i, pos.z + sz * i);
  }
  showToast(`${count} copias (Array Lineal)`);
  pushUndo();
}

// ─── ARRAY POLAR ──────────────────────────────────────────────
async function arrayPolarSelected() {
  const sel = selectTool.selected;
  if (!sel) { showToast('Seleccione un elemento primero.', 2000); return; }
  const res = await openInputModal('Array Polar', [
    { id:'count', label:'Nº copias (2–36)', value:'6',   type:'number' },
    { id:'angle', label:'Ángulo total (°)', value:'360', type:'number' },
    { id:'axis',  label:'Eje (x/y/z)',      value:'y',   type:'text' },
  ]);
  if (!res) return;
  const count = Math.max(2, Math.min(36, parseInt(res.count) || 0));
  const totalDeg = parseFloat(res.angle) || 360;
  const axis = (res.axis || 'y').toLowerCase();
  const step = (totalDeg * Math.PI / 180) / (totalDeg === 360 ? count : (count - 1 || 1));

  const center = sel.getPosition().clone();
  for (let i = 1; i < count; i++) {
    const dup = _cloneBIM(sel); if (!dup) continue;
    sceneManager.addObject(dup);
    const a = step * i;
    const cos = Math.cos(a), sin = Math.sin(a);
    const p = sel.getPosition();
    const dx = p.x - center.x, dy = p.y - center.y, dz = p.z - center.z;
    let nx = p.x, ny = p.y, nz = p.z;
    if (axis === 'y')      { nx = center.x + dx * cos + dz * sin; nz = center.z - dx * sin + dz * cos; dup.mesh.rotation.y = (sel.mesh.rotation.y || 0) + a; }
    else if (axis === 'x') { ny = center.y + dy * cos - dz * sin; nz = center.z + dy * sin + dz * cos; dup.mesh.rotation.x = (sel.mesh.rotation.x || 0) + a; }
    else                   { nx = center.x + dx * cos - dy * sin; ny = center.y + dx * sin + dy * cos; dup.mesh.rotation.z = (sel.mesh.rotation.z || 0) + a; }
    dup.setPosition(nx, ny, nz);
  }
  showToast(`${count} copias polares (${totalDeg}° · eje ${axis.toUpperCase()})`);
  pushUndo();
}

// ─── ALIGN ────────────────────────────────────────────────────
function alignSelected(axis) {
  const pool = (selectTool.selectedSet && selectTool.selectedSet.size > 1)
    ? Array.from(selectTool.selectedSet)
    : (selectTool.selected ? [selectTool.selected] : []);
  if (pool.length < 2) { showToast('Selecciona 2+ objetos (Ctrl+click) para alinear.', 2500); return; }
  const comp = axis;
  const vals = pool.map(o => o.getPosition()[comp]);
  const target = vals.reduce((a, b) => a + b, 0) / vals.length;
  pool.forEach(o => {
    const p = o.getPosition();
    const nx = comp === 'x' ? target : p.x;
    const ny = comp === 'y' ? target : p.y;
    const nz = comp === 'z' ? target : p.z;
    o.setPosition(nx, ny, nz);
    o.mesh.updateMatrixWorld(true);
  });
  showToast(`Alineados ${pool.length} objetos en ${axis.toUpperCase()} = ${Math.round(target * 1000)} mm`);
  pushUndo();
}

// ─── INPUT MODAL ──────────────────────────────────────────────
function openInputModal(title, fields) {
  return new Promise((resolve) => {
    let overlay = document.getElementById('input-modal-overlay');
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'input-modal-overlay';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal-card glass-panel">
        <div class="modal-title">${title}</div>
        <div class="modal-body">
          ${fields.map(f => `
            <label class="modal-row">
              <span>${f.label}</span>
              <input type="${f.type||'text'}" id="mod-${f.id}" value="${f.value||''}" />
            </label>`).join('')}
        </div>
        <div class="modal-actions">
          <button class="btn-secondary" id="mod-cancel">Cancelar</button>
          <button class="btn-primary" id="mod-ok">Aceptar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = (val) => { overlay.remove(); resolve(val); };
    overlay.querySelector('#mod-cancel').onclick = () => close(null);
    overlay.querySelector('#mod-ok').onclick = () => {
      const out = {};
      fields.forEach(f => { out[f.id] = overlay.querySelector('#mod-'+f.id).value; });
      close(out);
    };
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
    const first = overlay.querySelector('input');
    first?.focus(); first?.select();
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') overlay.querySelector('#mod-ok').click();
      if (e.key === 'Escape') close(null);
    });
  });
}

// ─── AUTOSAVE + RECENTS ───────────────────────────────────────
function updateSaveDirty() {
  const state = _undoStack[_undoPointer];
  const modelChanged = state !== _savedState && JSON.stringify(state) !== JSON.stringify(_savedState);
  const dirty = modelChanged || _currentProjectName !== _savedProjectName || _draftDirty;
  header.setSaveDirty(dirty);
  return dirty;
}

function markProjectSaved() {
  _draftDirty = false;
  _savedState = _undoStack[_undoPointer];
  _savedProjectName = _currentProjectName;
  updateSaveDirty();
}

function scheduleAutosave() {
  if (!_appSettings.autosave || guidedTour?.active) return;
  clearTimeout(_autosaveTimer);
  _autosaveTimer = setTimeout(flushAutosave, 800);
}

function flushAutosave() {
  if (_autosaveTimer == null) return;
  clearTimeout(_autosaveTimer);
  _autosaveTimer = null;
  const state = _undoStack[_undoPointer];
  if (!_appSettings.autosave || guidedTour?.active || !state) return;
  const project = serializeProject([], {
    project: _currentProjectName,
    settings: { units: document.documentElement.dataset.units || 'metric', sectionViews: state.sections },
  });
  project.objects = state.objects;
  project.measurements = state.measurements;
  project.documentId = _documentId;
  const practiceDraft = tutorialModule?.exportPracticeDraft?.();
  if (practiceDraft) project.practiceDraft = practiceDraft;
  try {
    const prior = localStorage.getItem(AUTOSAVE_KEY);
    if (prior) {
      const previous = JSON.parse(prior);
      if (previous.documentId !== _documentId) {
        const archive = listBackups().filter(doc=>doc.documentId!==_documentId).slice(0,3);
        localStorage.setItem(AUTOSAVE_KEY+':history',JSON.stringify(archive));
      }
    }
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(project));
  } catch { showToast('No se pudo guardar la copia local. Descarga el proyecto con Ctrl+S.',5000); }
}

function readAutosave() {
  flushAutosave();
  try { return localStorage.getItem(AUTOSAVE_KEY); } catch { return null; }
}

function _serializeScene() {
  proController?.resetTransientState({ refresh: false });
  const project = _serializePracticeScene();
  const practiceDraft = tutorialModule?.exportPracticeDraft?.();
  return practiceDraft ? { ...project, practiceDraft } : project;
}

function capturePracticeImage() {
  if (!sceneManager?.objects.some(object => object.mesh.visible)) return null;
  const { renderer, scene, camera } = sceneManager;
  renderer.render(scene, camera);
  const source = renderer.domElement;
  if (!source.width || !source.height) return null;
  const scratch = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(source.width, source.height));
  scratch.width = Math.max(1, Math.round(source.width * scale));
  scratch.height = Math.max(1, Math.round(source.height * scale));
  const context = scratch.getContext('2d', { alpha: false });
  if (!context) return null;
  context.drawImage(source, 0, 0, scratch.width, scratch.height);
  return scratch.toDataURL('image/jpeg', 0.82);
}

function _serializePracticeScene() {
  return { measurements: measureTool.exportMeasurements(), ...serializeProject(sceneManager.objects, {
    project: _currentProjectName,
    settings: { units: document.documentElement.dataset.units || 'metric', sectionViews: sectionViews?.exportState() },
  }) };
}

function _deserializeScene(data, prepared = prepareProject(data)) {
  setTool('select');
  selectTool.cancelAnchor();
  measureTool.clearMeasurements();
  proController?.resetTransientState({ refresh: false });
  sceneManager.detachGizmo();
  sceneManager.cancelCameraMotion();
  selectTool.selectedSet.forEach(object => object.setSelected?.(false));
  selectTool.selectedSet.clear();
  selectTool.selected = null;
  propsPanel.update(null);
  updateMiniTransform(null);
  proController?.visualizer.clear();
  sectionViews?.close();
  const restored = restoreProject(data, sceneManager, {prepared});
  measureTool.restoreMeasurements(data.measurements || []);
  sectionViews?.importState(data.settings?.sectionViews);
  if (!sectionViews?.active) {
    sceneManager.setCameraView('iso');
    sceneManager.fitAll(1.25);
  }
  loadManager?.rebuildAll();
  {
    _currentProjectName = String(data.project || 'Sin título');
    const nameInput = document.getElementById('project-name-input');
    if (nameInput) nameInput.value = _currentProjectName;
  }
  refreshWorkspace();
  tutorialModule?.restorePracticeProject?.(data);
  return restored.length;
}

function _pushRecent(entry) {
  try {
    const list = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
    const next = [entry, ...list.filter(x => x.project !== entry.project)].slice(0, 5);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch (_) {}
  _refreshRecentsDropdown();
}

function _refreshRecentsDropdown() {
  const el = document.getElementById('recents-dropdown');
  if (!el) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]'); } catch {}
  el.replaceChildren();
  if (!Array.isArray(list) || !list.length) { el.textContent = 'Sin proyectos recientes'; return; }
  for (const r of list) {
    const row = document.createElement('button');
    row.className = 'recent-item';
    const title = document.createElement('b'), info = document.createElement('span');
    title.textContent = r.project;
    info.textContent = new Date(r.date).toLocaleDateString()+' · '+r.count+' obj.';
    row.append(title, info);
    row.onclick = () => {
      document.getElementById('header-load-menu').classList.add('hidden');
      switchDocument(r.data);
    };
    el.append(row);
  }
}

function switchDocument(data, recovery = false) {
  if (guidedTour?.active) { showToast('Cierra el tutorial antes de cambiar de proyecto.'); return false; }
  let prepared;
  try { prepared = prepareProject(data); }
  catch (error) { showToast('No se pudo abrir. '+error.message,5000); return false; }
  if (updateSaveDirty() && !confirm('Hay cambios sin guardar. ¿Continuar sin descargarlos?')) {
    prepared.forEach(o=>o._disposeMesh?.());
    return false;
  }
  flushAutosave();
  const previous = _serializeScene();
  try {
    _deserializeScene(data,prepared);
  } catch (error) {
    _deserializeScene(previous);
    showToast('Apertura cancelada. '+error.message,5000);
    return false;
  }
  _documentId = newAssemblyId();
  _undoStack = [captureState()];
  _undoPointer = 0;
  markProjectSaved();
  if (recovery) _savedState = null;
  refreshWorkspace();
  showToast((recovery ? 'Copia recuperada · Ctrl+S para descargar' : _currentProjectName+' · '+prepared.length+' piezas'));
  return true;
}

function listBackups() {
  try {
    const latest = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || 'null');
    const history = JSON.parse(localStorage.getItem(AUTOSAVE_KEY+':history') || '[]');
    return [latest,...history].filter(doc=>Array.isArray(doc?.objects));
  } catch { return []; }
}

function showBackups() {
  document.getElementById('header-load-menu').classList.add('hidden');
  const dialog = document.createElement('dialog');
  dialog.className = 'backup-list';
  dialog.innerHTML = '<header><b>Copias automáticas</b><button aria-label="Cerrar">×</button></header><p>Guardadas en este dispositivo. Descarga una copia para conservarla.</p>';
  dialog.querySelector('button').onclick=()=>dialog.close();
  const docs = listBackups();
  if (!docs.length) dialog.append('Todavía no hay copias.');
  for (const doc of docs) {
    const row = document.createElement('div'), label=document.createElement('span');
    label.textContent = doc.project+' · '+doc.objects.length+' piezas · '+new Date(doc.date).toLocaleString();
    const open = document.createElement('button'), download=document.createElement('button');
    open.textContent='Recuperar'; download.textContent='Descargar';
    open.onclick=()=>{
      if (switchDocument(doc,true)) { dialog.close(); if (!guidedTour.host.hidden) guidedTour.stop(); }
    };
    download.onclick=()=>downloadProject(doc);
    row.append(label,download,open); dialog.append(row);
  }
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}

// ─── SAVE / LOAD / EXPORT ─────────────────────────────────────
function saveProject() {
  const projectName = document.getElementById('project-name-input')?.value || 'Sin título';
  _currentProjectName = projectName;
  const payload = _serializeScene();
  payload.project = projectName;
  downloadProject(payload);
  _pushRecent({ project: projectName, date: payload.date, count: payload.objects.length, data: payload });
  markProjectSaved();
  showToast(`Guardado: ${projectName}.estructuras-pro.json`);
}

function downloadProject(payload) {
  const projectName = String(payload.project || 'Proyecto');
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${projectName.replace(/\s+/g,'-')}.estructuras-pro.json`; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function loadProject() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,.estructuras-pro.json,.cometv.json,application/json';
  input.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data?.objects)) throw new Error('El proyecto no contiene la lista de objetos.');
      switchDocument(data);
    } catch (error) {
      console.error(error);
      showToast('El archivo no contiene un proyecto válido.', 3200);
    }
  });
  input.click();
}

function exportProject() {
  saveProject();
}

// ─── TOAST ────────────────────────────────────────────────────
function showToast(message, duration = 2000) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  while (container.children.length >= 2) container.firstElementChild.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 350);
  }, duration);
  return toast;
}
