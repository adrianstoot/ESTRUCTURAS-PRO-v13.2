import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Profile } from '../entities/Profile.js';
import { beamCutKey, normalizeBeamCut, withBeamCut } from '../entities/BeamCuts.js';
import './beam-cut-editor.css';

const CUT_TYPES = {
  notch: {
    name: 'Retranqueo',
    description: 'Rebaja un ala y el alma desde el extremo para preparar el encuentro con otra viga.',
  },
  miter: {
    name: 'Inglete',
    description: 'Corta el extremo en ángulo. El retranqueo se mide hacia dentro desde la primera esquina del corte.',
  },
  longitudinal: {
    name: 'Refuerzo',
    description: 'Parte el perfil a lo largo. Usa la misma altura en los dos extremos para un corte paralelo, o dos alturas distintas para formar una cartela.',
  },
};

const mm = value => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(value);

function numericField(name, label, min, max, value, unit = 'mm') {
  return `<label class="beam-cut__field"><span>${label}</span>
    <span class="beam-cut__number"><input name="${name}" type="number" step="0.1" min="${min}" max="${max}" value="${value}" required><span>${unit}</span></span>
  </label>`;
}

function choiceField(name, label, choices, value) {
  return `<label class="beam-cut__field"><span>${label}</span>
    <select name="${name}">${choices.map(([id, title]) =>
      `<option value="${id}"${id === value ? ' selected' : ''}>${title}</option>`).join('')}</select>
  </label>`;
}

function previewScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe4edf4);
  scene.add(new THREE.HemisphereLight(0xfffcf6, 0x607690, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 3.2);
  key.position.set(1, 2.5, 1.5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xafcfff, 2.1);
  fill.position.set(-1.5, .5, -1.5);
  scene.add(fill);
  return scene;
}

export class BeamCutEditor {
  constructor({ onCommit, toast }) {
    this.onCommit = onCommit;
    this.toast = toast;
  }

  open(profile) {
    if (!profile || profile.type !== 'profile' || !profile.sectionGeometry) {
      this.toast('Selecciona una viga o un perfil para cortar.');
      return;
    }
    this.profile = profile;
    this.originalCuts = (profile.params.beamCuts || []).map(cut => ({ ...cut }));
    this.kind = this.originalCuts.at(-1)?.kind || 'notch';
    const dialog = document.createElement('dialog');
    dialog.className = 'beam-cut';
    dialog.setAttribute('aria-labelledby', 'beam-cut-title');
    dialog.innerHTML = `
      <header class="beam-cut__header">
        <div><h2 id="beam-cut-title">Cortar viga</h2><p data-member></p></div>
        <button type="button" class="beam-cut__close" aria-label="Cerrar">×</button>
      </header>
      <div class="beam-cut__body">
        <div class="beam-cut__preview">
          <div class="beam-cut__canvas" data-preview></div>
          <div class="beam-cut__views" aria-label="Vista previa del corte">
            <button type="button" data-view="iso" aria-pressed="true">3D</button>
            <button type="button" data-view="side" aria-pressed="false">Lateral</button>
          </div>
          <span class="beam-cut__hint">Arrastra para girar · rueda para acercar</span>
        </div>
        <form class="beam-cut__settings">
          <div class="beam-cut__types" aria-label="Tipo de corte">
            ${Object.entries(CUT_TYPES).map(([id, cut]) => `<button type="button" data-kind="${id}" aria-pressed="false">${cut.name}</button>`).join('')}
          </div>
          <p class="beam-cut__description" data-description></p>
          <div class="beam-cut__fields" data-fields></div>
          <output class="beam-cut__feedback" data-feedback aria-live="polite"></output>
        </form>
      </div>
      <footer class="beam-cut__footer">
        <button type="button" class="beam-cut__reset" data-reset>Quitar este corte</button>
        <div>
          <button type="button" data-cancel>Cancelar</button>
          <button type="button" class="beam-cut__apply" data-apply>Aplicar corte</button>
        </div>
      </footer>`;
    this.dialog = dialog;
    this.form = dialog.querySelector('form');
    this.fields = dialog.querySelector('[data-fields]');
    this.feedback = dialog.querySelector('[data-feedback]');
    this.apply = dialog.querySelector('[data-apply]');
    this.reset = dialog.querySelector('[data-reset]');
    const length = profile.params.length * 1000;
    const height = profile.sectionGeometry.h;
    dialog.querySelector('[data-member]').textContent = `${profile.designation} · ${mm(length)} mm de largo · ${mm(height)} mm de canto`;
    dialog.querySelector('.beam-cut__close').onclick = () => dialog.close();
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    dialog.querySelectorAll('[data-kind]').forEach(button => button.onclick = () => this.setKind(button.dataset.kind));
    dialog.querySelectorAll('[data-view]').forEach(button => button.onclick = () => this.setView(button.dataset.view));
    this.form.addEventListener('submit', event => { event.preventDefault(); this.commit(); });
    this.form.addEventListener('input', () => this.queuePreview());
    this.form.addEventListener('change', event => {
      if (!['end', 'side'].includes(event.target.name)) return;
      const current = this.readCut();
      const saved = this.originalCuts.find(cut => beamCutKey(cut) === beamCutKey(current));
      if (saved) this.setKind(this.kind, saved);
    });
    this.apply.onclick = () => this.commit();
    this.reset.onclick = () => this.commit({ remove: true });
    dialog.addEventListener('close', () => this.dispose());
    document.body.append(dialog);
    dialog.showModal();
    this.initPreview();
    this.setKind(this.kind, this.originalCuts.at(-1));
  }

  setKind(kind, saved = this.originalCuts.find(cut => cut.kind === kind)) {
    this.kind = kind;
    for (const button of this.dialog.querySelectorAll('[data-kind]')) {
      button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
    }
    this.dialog.querySelector('[data-description]').textContent = CUT_TYPES[kind].description;
    const length = this.profile.params.length * 1000;
    const height = this.profile.sectionGeometry.h;
    const end = choiceField('end', 'Extremo', [['start', 'Inicio'], ['end', 'Fin']], saved?.end || 'start');
    if (kind === 'notch') {
      this.fields.innerHTML = end
        + choiceField('side', 'Ala a rebajar', [['top', 'Superior'], ['bottom', 'Inferior']], saved?.side || 'top')
        + numericField('run', 'Longitud del rebaje', 1, Math.floor(length - 1), saved?.run ?? Math.min(120, Math.floor(length / 3)))
        + numericField('depth', 'Profundidad del rebaje', 1, Math.floor(height - 1), saved?.depth ?? Math.round(height * .23));
    } else if (kind === 'miter') {
      this.fields.innerHTML = end
        + choiceField('axis', 'Plano de inclinación', [['y', 'Vertical · canto'], ['x', 'Horizontal · ancho']], saved?.axis || 'y')
        + numericField('angle', 'Ángulo desde el corte recto', -60, 60, saved?.angle ?? 30, '°')
        + numericField('setback', 'Retranqueo adicional', 0, Math.floor(length - 1), saved?.setback ?? 0);
    } else {
      const heightAt = percent => Math.round(height * percent / 10) / 10;
      this.fields.innerHTML = choiceField('keep', 'Parte que se conserva', [['above', 'Por encima del corte'], ['below', 'Por debajo del corte']], saved?.keep || 'below')
        + choiceField('result', 'Resultado', [['update', 'Cortar el perfil seleccionado'], ['copy', 'Crear un recorte independiente']], 'update')
        + numericField('startHeight', 'Altura al inicio desde la cara inferior', 0, height, heightAt(saved?.startHeight ?? 18))
        + numericField('endHeight', 'Altura al fin desde la cara inferior', 0, height, heightAt(saved?.endHeight ?? 82))
        + '<button type="button" class="beam-cut__half" data-half>Dividir a media altura</button>';
      this.fields.querySelector('[data-half]').onclick = () => {
        this.form.elements.startHeight.value = this.form.elements.endHeight.value = heightAt(50);
        this.updatePreview();
      };
    }
    this.updatePreview();
  }

  readCut() {
    const values = Object.fromEntries(new FormData(this.form));
    if (this.kind === 'longitudinal') {
      const height = this.profile.sectionGeometry.h;
      values.startHeight = Number(values.startHeight) / height * 100;
      values.endHeight = Number(values.endHeight) / height * 100;
    }
    return normalizeBeamCut({ kind: this.kind, ...values });
  }

  initPreview() {
    const host = this.dialog.querySelector('[data-preview]');
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      host.textContent = 'Vista previa 3D no disponible.';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.append(this.renderer.domElement);
    this.scene = previewScene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .001, 50);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
    this.controls.enableDamping = false;
    this.controls.addEventListener('change', () => this.render());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.setView('iso');
  }

  setView(view) {
    if (!this.renderer) return;
    this.view = view;
    const lengthScale = Math.max(.22, this.profile.params.length, this.profile.sectionGeometry.h / 1000);
    this.camera.position.copy(view === 'side'
      ? new THREE.Vector3(-3 * lengthScale, 0, 0)
      : new THREE.Vector3(-1.4, .9, -1.1).multiplyScalar(lengthScale * 2));
    this.camera.zoom = 1;
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.resize();
    for (const button of this.dialog.querySelectorAll('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
  }

  resize() {
    if (!this.renderer) return;
    const host = this.renderer.domElement.parentElement;
    if (!host.clientWidth || !host.clientHeight) return;
    const aspect = host.clientWidth / host.clientHeight;
    const { bounds } = this.profile.sectionGeometry;
    const length = this.profile.params.length;
    const span = Math.max((bounds.maxY - bounds.minY) / 1000, (bounds.maxX - bounds.minX) / 1000);
    const height = Math.max(span * 1.65, (length + span * .75) / aspect, this.view === 'side' ? 0 : length * .5);
    this.camera.left = -height * aspect / 2;
    this.camera.right = height * aspect / 2;
    this.camera.top = height / 2;
    this.camera.bottom = -height / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(host.clientWidth, host.clientHeight, false);
    this.render();
  }

  render() {
    if (this.renderer && this.camera) this.renderer.render(this.scene, this.camera);
  }

  queuePreview() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.updatePreview());
  }

  updatePreview() {
    const cut = this.readCut();
    const cuts = withBeamCut(this.originalCuts, cut);
    const saved = this.originalCuts.some(previous => beamCutKey(previous) === beamCutKey(cut));
    this.reset.hidden = !saved;
    this.apply.textContent = this.form.elements.result?.value === 'copy' ? 'Crear recorte' : 'Aplicar corte';
    if (!this.form.checkValidity()) {
      this.feedback.textContent = 'Introduce valores dentro de los límites indicados.';
      this.apply.disabled = true;
      return;
    }
    const params = this.profile.params;
    if (!this.preview) {
      this.preview = new Profile(params.series, params.size, params.length, 'beam', { ...params, beamCuts: cuts });
    } else {
      this.scene?.remove(this.preview.mesh);
      this.preview.update({ beamCuts: cuts });
    }
    this.preview.sectionGroup.rotation.set(0, 0, 0);
    this.preview.sectionGroup.position.set(0, 0, 0);
    this.preview.mesh.rotation.set(0, 0, 0);
    this.preview.mesh.traverse(node => {
      if (node.isMesh) {
        node.material.color.setHex(0x68849b);
        node.material.roughness = .53;
        node.material.metalness = .24;
      }
    });
    this.scene?.add(this.preview.mesh);
    this.render();
    const mass = this.preview.mass;
    this.apply.disabled = !Number.isFinite(mass) || mass <= .00005;
    this.feedback.textContent = this.apply.disabled
      ? 'El corte elimina todo el perfil. Cambia las cotas.'
      : `${mm(mass)} kg de acero en la pieza resultante`;
  }

  commit({ remove = false } = {}) {
    if (!remove) {
      this.updatePreview();
      if (this.apply.disabled || !this.form.reportValidity()) return;
    }
    const cut = this.readCut();
    const cuts = remove
      ? this.originalCuts.filter(previous => beamCutKey(previous) !== beamCutKey(cut))
      : withBeamCut(this.originalCuts, cut);
    this.onCommit(this.profile, cuts, {
      copy: !remove && this.form.elements.result?.value === 'copy', remove,
    });
    this.dialog.close();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.observer?.disconnect();
    this.controls?.dispose();
    this.preview?._disposeMesh();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.dialog.remove();
    this.preview = this.renderer = this.scene = this.controls = this.observer = null;
  }
}
