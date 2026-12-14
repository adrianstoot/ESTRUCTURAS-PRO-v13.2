import './practice-worksheet.css';
import {
  PRACTICE_NODES, PRACTICE_BEHAVIORS, PRACTICE_FIELDS, MAX_PRACTICE_IMAGES,
  normalizePracticeRecord, normalizePracticeDraft, normalizePracticeImage, normalizePracticeImages,
  practiceProgress, createPracticeSheet,
} from './PracticeNodes.js';

const STORAGE_KEY = 'estructuras-pro:aula:polonceau:v3';

function readDrafts() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    return normalizePracticeDraft({ ...stored, format: 'polonceau-draft-v1' });
  } catch {
    return normalizePracticeDraft(null);
  }
}

function download(content, name, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Keep full-resolution originals in FOTO. Re-encode attachments so drafts remain
// portable and can't embed arbitrary file contents in exported HTML.
async function encodeView(blob) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 48 * 1024 * 1024) return '';
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    for (const longest of [1600, 1200, 900, 640]) {
      const scale = Math.min(1, longest / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/jpeg', longest >= 1200 ? 0.87 : 0.78);
      if (url.length <= 180000 || longest === 640) return normalizePracticeImage(url);
    }
  } finally {
    image.close();
  }
}

export class PracticeWorksheet {
  constructor(pane, { attachProject, capturePracticeImage, getRenderShots, onPracticeChange, previewImage } = {}) {
    this.attachProject = attachProject;
    this.capturePracticeImage = capturePracticeImage;
    this.getRenderShots = getRenderShots;
    this.onPracticeChange = onPracticeChange;
    this.previewImage = previewImage;
    this.shotPreviews = new WeakMap();
    this.draft = readDrafts();
    this.projectBound = false;
    this.storageAvailable = true;
    this.nodeSelect = pane.querySelector('#practice-node');
    this.eyebrow = pane.querySelector('.tut-eyebrow');
    this.title = pane.querySelector('#practice-node-title');
    this.category = pane.querySelector('#practice-node-category');
    this.prompt = pane.querySelector('#practice-node-prompt');
    this.form = pane.querySelector('#practice-form');
    this.exportNote = pane.querySelector('.practice-export-note');
    this.routeSteps = pane.querySelectorAll('.practice-route li');
    this.nodeActions = pane.querySelector('#practice-node-actions');
    this.sheetJump = pane.querySelector('#practice-go-to-sheet');
    this.sheetTitle = pane.querySelector('#practice-sheet-title');
    this.stepCount = pane.querySelector('#practice-steps-value');
    this.meter = pane.querySelector('#practice-steps');
    this.feedback = pane.querySelector('#practice-feedback');
    this.sheetButton = pane.querySelector('#practice-sheet');
    this.modelButton = pane.querySelector('#practice-model');
    this.view = pane.querySelector('#practice-view');
    this.captureButton = pane.querySelector('#practice-capture');
    this.importButton = pane.querySelector('#practice-import');
    this.files = pane.querySelector('#practice-files');
    this.viewCount = pane.querySelector('#practice-view-count');
    this.shots = pane.querySelector('#practice-render-shots');
    this.shotNote = pane.querySelector('#practice-render-note');
    this.attachments = pane.querySelector('#practice-attachments');
    this.imageStatus = pane.querySelector('#practice-image-status');
    this.fields = {
      student: pane.querySelector('#practice-student'),
      behavior: pane.querySelector('#practice-behavior'),
    };

    this.modelButton.hidden = typeof attachProject !== 'function';
    this.captureButton.hidden = typeof capturePracticeImage !== 'function';
    this._mountNodes(pane.querySelector('#practice-plan-markers'));
    this._mountFields(pane.querySelector('#practice-descriptions'));
    this._mountEvents();
    this._showNode();
  }

  _mountNodes(markers) {
    for (const [value, label] of PRACTICE_BEHAVIORS) this.fields.behavior.add(new Option(label, value));
    this.markers = new Map();
    for (const node of PRACTICE_NODES) {
      this.nodeSelect.add(new Option(`Nudo ${node.number} · ${node.title}`, node.number));
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.textContent = node.number;
      marker.setAttribute('aria-label', `Nudo ${node.number} · ${node.title}`);
      marker.className = 'practice-plan-marker';
      marker.style.left = `${100 * node.x / 1250}%`;
      marker.style.top = `${100 * node.y / 736}%`;
      marker.title = node.title;
      marker.addEventListener('click', () => this._selectNode(node.number));
      markers.append(marker);
      this.markers.set(node.number, marker);
    }
  }

  _mountFields(container) {
    for (const { key, label, placeholder } of PRACTICE_FIELDS) {
      const field = document.createElement('textarea');
      field.id = `practice-${key}`;
      field.rows = 3;
      field.maxLength = 1000;
      field.placeholder = placeholder;
      const wrapper = document.createElement('label');
      wrapper.textContent = label;
      wrapper.append(field);
      container.append(wrapper);
      this.fields[key] = field;
    }
  }

  _mountEvents() {
    this.nodeSelect.addEventListener('change', () => this._selectNode(Number(this.nodeSelect.value) || null));
    this.form.addEventListener('submit', event => event.preventDefault());
    this.form.addEventListener('input', event => { if (event.target !== this.files) this._write(); });
    this.form.addEventListener('focusin', () => this._setRouteStep(2));
    this.sheetJump?.addEventListener('click', () => {
      this.sheetTitle?.focus({ preventScroll: true });
      this.form.scrollIntoView({ block: 'start' });
    });
    this.captureButton.addEventListener('click', () => this._captureView());
    this.importButton.addEventListener('click', () => this.files.click());
    this.files.addEventListener('change', () => {
      const files = Array.from(this.files.files);
      this.files.value = '';
      if (files.length) this._attachFiles(files);
    });
    this.sheetButton.addEventListener('click', () => {
      const record = this._currentRecord();
      if (practiceProgress(record) !== 4) return;
      download(createPracticeSheet(record, this.draft.images.get(record.node), !!this.beforeDemo),
        `${this.beforeDemo ? 'Ensayo-' : ''}Practica-1-Informe-Nudo-${record.node}.html`, 'text/html;charset=utf-8');
      this.feedback.textContent = 'Informe exportado. Ábrelo para revisar, imprimir o guardar una copia en PDF.';
    });
    this.modelButton.addEventListener('click', () => this._downloadModel());
  }

  _downloadModel() {
    const record = this._currentRecord();
    if (practiceProgress(record) !== 4 || typeof this.attachProject !== 'function') return;
    try {
      const project = this.attachProject();
      if (!Array.isArray(project?.objects) || !project.objects.length) {
        this.feedback.textContent = 'Añade las piezas del nudo en el editor para adjuntar el modelo.';
        return;
      }
      const [practiceView, ...moreViews] = this.draft.images.get(record.node) || [];
      download(JSON.stringify({ ...project, practice: record, practiceView,
        ...(moreViews.length ? { practiceExtraViews: moreViews } : {}) }, null, 2),
        `${this.beforeDemo ? 'Ensayo-' : ''}Polonceau-nudo-${record.node}.estructuras-pro.json`, 'application/json');
      this.feedback.textContent = 'Entrega descargada con el modelo activo.';
    } catch {
      this.feedback.textContent = 'No se pudo preparar la entrega 3D. Vuelve a intentarlo.';
    }
  }

  _currentRecord() {
    return this.draft.records.get(this.draft.activeNode) || null;
  }

  _selectNode(node) {
    this.draft.activeNode = node;
    this._saveLocal();
    this._showNode();
  }

  _showNode() {
    const activeNode = this.draft.activeNode;
    const node = PRACTICE_NODES.find(entry => entry.number === activeNode);
    const record = this._currentRecord();
    this.nodeSelect.value = node ? String(node.number) : '';
    this.eyebrow.textContent = this.beforeDemo ? 'ENSAYO · CAMBIOS TEMPORALES' : 'PRÁCTICA 1';
    const sheet = this.beforeDemo ? 'Ficha de ejemplo' : 'Ficha de entrega';
    this.sheetTitle.textContent = node ? `${sheet} · Nudo ${node.number}` : sheet;
    this.form.hidden = !node;
    if (this.nodeActions) this.nodeActions.hidden = !node;
    const hasStartedSheet = practiceProgress(record) > 0 || this.draft.images.has(activeNode);
    this._setRouteStep(!node ? 0 : hasStartedSheet ? 2 : 1);
    this.title.textContent = node?.title || 'Selecciona el nudo asignado';
    this.category.textContent = node ? `Nudo ${node.number} · ${node.family}` : 'Plano de práctica';
    this.prompt.textContent = node?.prompt || 'Elige su número en el plano o en la lista.';
    for (const [number, marker] of this.markers) marker.setAttribute('aria-pressed', String(number === activeNode));
    for (const [key, field] of Object.entries(this.fields)) field.value = record?.[key] || '';
    this._showProgress(record);
    this.imageStatus.textContent = '';
    this.refreshShots();
  }

  _setRouteStep(step) {
    this.routeSteps.forEach((item, index) => {
      if (step === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
  }

  _write() {
    const node = this.draft.activeNode;
    const answers = Object.fromEntries(Object.entries(this.fields).map(([key, field]) => [key, field.value]));
    const record = normalizePracticeRecord({ node, ...answers });
    if (!record) return;
    this.draft.records.set(record.node, record);
    this._saveLocal();
    this._showProgress(record);
  }

  _saveLocal() {
    if (this.beforeDemo) return;
    this.onPracticeChange?.();
    if (this.projectBound) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.exportDraft()));
      this.storageAvailable = true;
    } catch {
      this.storageAvailable = false;
    }
  }

  _showProgress(record) {
    const value = practiceProgress(record);
    this.stepCount.textContent = `${value} de 4 apartados`;
    this.meter.value = value;
    this.exportNote.hidden = value === 4;
    this.sheetButton.disabled = value !== 4 || this.processing === this.draft;
    this.modelButton.disabled = this.sheetButton.disabled;
    if (this.beforeDemo) this.feedback.textContent = 'Ficha de ejemplo · Los cambios son temporales.';
    else if (!this.storageAvailable) this.feedback.textContent = 'Sin espacio local. Guarda el proyecto para conservar tu ficha.';
    else if (value === 4) this.feedback.textContent = 'Informe listo para exportar.';
    else if (this.projectBound) this.feedback.textContent = 'Guarda el proyecto para conservar la ficha.';
    else this.feedback.textContent = 'El borrador se guarda en este navegador.';
  }

  _captureView() {
    const node = this.draft.activeNode;
    if (!node || typeof this.capturePracticeImage !== 'function') return;
    try {
      const image = normalizePracticeImage(this.capturePracticeImage());
      if (!image) {
        this.imageStatus.textContent = 'La escena debe mostrar alguna pieza para adjuntar su vista.';
        return;
      }
      const current = this.draft.images.get(node) || [];
      if (current.includes(image)) {
        this.imageStatus.textContent = 'Esta vista ya está en la ficha.';
        return;
      }
      this._updateViews(node, [...current, image]);
      this.imageStatus.textContent = 'Vista añadida a la ficha.';
    } catch {
      this.imageStatus.textContent = 'No se pudo capturar la vista del editor.';
    }
  }

  async _attachFiles(files, shot = null) {
    const draft = this.draft;
    const node = draft.activeNode;
    if (!node || this.processing === draft) return;
    const views = [...(draft.images.get(node) || [])];
    this.processing = draft;
    this.imageStatus.textContent = 'Preparando imágenes…';
    this.refreshShots();
    this._showProgress(this._currentRecord());
    let count = 0;
    let errors = 0;
    for (const file of files) {
      if (views.length >= MAX_PRACTICE_IMAGES) break;
      const image = this.shotPreviews.get(shot) || await encodeView(file).catch(() => '');
      // Discard pending work when switching between projects or entering a lesson.
      if (draft !== this.draft || this.processing !== draft) return;
      if (!image) { errors++; continue; }
      if (shot) this.shotPreviews.set(shot, image);
      if (!views.includes(image)) {
        views.push(image);
        count++;
      }
    }
    this.processing = null;
    this._updateViews(node, views);
    if (draft.activeNode !== node) return;
    const note = count === 1 ? 'Imagen adjunta.' : `${count} imágenes adjuntas.`;
    const skipped = files.length > count && !errors;
    this.imageStatus.textContent = [
      count ? note : '',
      errors ? 'No se pudieron leer algunas imágenes. Usa PNG, JPG o WebP de hasta 48 MB.' : '',
      skipped ? (views.length === MAX_PRACTICE_IMAGES ? 'Has alcanzado el límite de imágenes.' : 'Las imágenes repetidas se omiten.') : '',
    ].join(' ').trim();
  }

  _updateViews(node, views) {
    if (views.length) this.draft.images.set(node, views);
    else this.draft.images.delete(node);
    this._saveLocal();
    this.refreshShots();
    this._showProgress(this._currentRecord());
  }

  refreshShots({ resetStatus = false } = {}) {
    const node = this.draft.activeNode;
    const views = this.draft.images.get(node) || [];
    const busy = this.processing === this.draft;
    const full = views.length >= MAX_PRACTICE_IMAGES;
    if (resetStatus && !busy) {
      this.imageStatus.textContent = '';
      this._showProgress(this._currentRecord());
    }
    this.captureButton.disabled = this.importButton.disabled = busy || full;
    this.viewCount.textContent = `${views.length} / ${MAX_PRACTICE_IMAGES}`;
    this.view.setAttribute('aria-busy', String(busy));
    this.shots.replaceChildren();
    this.attachments.replaceChildren();
    if (!node) return;
    const shots = this.getRenderShots?.() || [];
    if (full) this.shotNote.textContent = 'Para añadir otra imagen, quita primero una de las adjuntas.';
    else if (!shots.length) this.shotNote.textContent = 'Para usar un render, abre FOTO en el editor, pulsa «Capturar toma» y vuelve aquí.';
    else if (shots.every(shot => views.includes(this.shotPreviews.get(shot)))) {
      this.shotNote.textContent = 'Ya has adjuntado todas las tomas de FOTO.';
    } else this.shotNote.textContent = 'Tomas de FOTO · Pulsa una miniatura para adjuntarla.';
    for (const shot of shots) {
      const attached = views.includes(this.shotPreviews.get(shot));
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.dataset.shotId = shot.id;
      pick.disabled = busy || full || attached;
      pick.classList.toggle('is-attached', attached);
      pick.setAttribute('aria-label', attached ? `${shot.name} adjunta` : `Adjuntar ${shot.name}`);
      const thumbnail = new Image();
      thumbnail.alt = '';
      thumbnail.src = shot.url;
      pick.append(thumbnail, attached ? '✓ Adjunta' : `＋ ${shot.name}`);
      pick.addEventListener('click', () => this._attachFiles([shot.blob], shot));
      this.shots.append(pick);
    }
    views.forEach((url, index) => {
      const figure = document.createElement('figure');
      const name = `Imagen ${index + 1}`;
      const zoom = document.createElement('button');
      zoom.type = 'button';
      zoom.setAttribute('aria-label', `Ampliar imagen ${index + 1}`);
      const thumbnail = new Image();
      thumbnail.src = url;
      thumbnail.alt = name;
      zoom.append(thumbnail);
      zoom.addEventListener('click', () => this.previewImage?.(url, `Nudo ${node} · ${name}`, zoom));
      const caption = document.createElement('figcaption');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.disabled = busy;
      remove.textContent = 'Quitar';
      remove.setAttribute('aria-label', `Quitar imagen ${index + 1}`);
      remove.addEventListener('click', () => {
        this._updateViews(node, views.filter(view => view !== url));
        this.imageStatus.textContent = 'Imagen retirada de la ficha.';
      });
      caption.append(name, remove);
      figure.append(zoom, caption);
      this.attachments.append(figure);
    });
  }

  exportDraft() {
    const { activeNode, records, images } = this.draft;
    if (!activeNode && !records.size && !images.size) return null;
    return {
      format: 'polonceau-draft-v1', activeNode, records: Array.from(records.values()),
      ...(images.size ? { viewsByNode: Object.fromEntries(images) } : {}),
    };
  }

  restoreProject(project) {
    this.processing = null;
    this.projectBound = true;
    this.storageAvailable = true;
    this.draft = normalizePracticeDraft(project?.practiceDraft);
    const record = normalizePracticeRecord(project?.practice);
    if (record) {
      this.draft.activeNode = record.node;
      this.draft.records.set(record.node, record);
      const extras = Array.isArray(project.practiceExtraViews) ? project.practiceExtraViews.slice(0, MAX_PRACTICE_IMAGES - 1) : [];
      const views = normalizePracticeImages([project.practiceView, ...extras]);
      if (views.length) this.draft.images.set(record.node, views);
    }
    this._showNode();
  }

  beginDemo() {
    this.beforeDemo ??= { draft: this.draft, projectBound: this.projectBound, storageAvailable: this.storageAvailable };
    this.restoreProject({});
  }

  endDemo() {
    if (!this.beforeDemo) return;
    this.processing = null;
    Object.assign(this, this.beforeDemo);
    this.beforeDemo = null;
    this._showNode();
  }
}
