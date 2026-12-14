import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MAX_SHOTS = 12;
const SHOT_OUTPUTS = {
  '1080': 1920,
  '1440': 2560,
  '2160': 3840,
};

/** Full-screen camera view with a multi-shot rail for the current model. */
export class RenderStudio {
  constructor(sceneManager) {
    if (!sceneManager) throw new TypeError('RenderStudio requires SceneManager');
    this.sceneManager = sceneManager;
    this.host = null;
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.resizeObserver = null;
    this.themeObserver = null;
    this.renderFrameId = 0;
    this.shots = [];
    this.selectedShotId = null;
    this._modelRoots = [];
    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
  }

  // The guided lessons have a separate, disposable camera roll.
  beginDemo() {
    if (this.savedAlbum) {
      for (const shot of this.shots) URL.revokeObjectURL(shot.url);
    } else {
      this.savedAlbum = { shots: this.shots, selectedShotId: this.selectedShotId };
    }
    this.shots = [];
    this.selectedShotId = null;
    this._renderShotStrip();
  }

  endDemo() {
    if (!this.savedAlbum) return;
    for (const shot of this.shots) URL.revokeObjectURL(shot.url);
    this.shots = this.savedAlbum.shots;
    this.selectedShotId = this.savedAlbum.selectedShotId;
    this.savedAlbum = null;
    this._renderShotStrip();
  }

  open() {
    this._ensureDOM();
    if (!this.host.hidden) return;
    this.previousFocus = document.activeElement;
    this.host.hidden = false;
    this.host.querySelector('[data-action="close"]').focus();
    this._applyTheme();
    requestAnimationFrame(() => {
      if (this.host?.hidden) return;
      try {
        this._startViewport();
      } catch (error) {
        this._status(`No se pudo iniciar la cámara: ${error.message}`);
      }
    });
  }

  close() {
    if (!this.host) return;
    this.host.hidden = true;
    this._stopViewport();
    this.previousFocus?.focus?.({preventScroll:true});
    this.previousFocus = null;
  }

  async capture() {
    if (!this.renderer || !this.camera) throw new Error('La cámara todavía se está preparando.');
    if (this.shots.length >= MAX_SHOTS) {
      this._status(`Has alcanzado el límite de ${MAX_SHOTS} tomas.`);
      return null;
    }

    const captureButton = this.host.querySelector('[data-action="capture"]');
    const liveCamera = this._cameraState();
    const camera = this.camera;
    const album = this.shots;
    captureButton.disabled = true;
    this._status('Capturando imagen…');

    try {
      const { width, height } = this._exportSize();
      const captureCamera = this.camera.clone();
      captureCamera.aspect = width / height;
      captureCamera.updateProjectionMatrix();
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this._renderFrame(captureCamera);
      const blob = await new Promise((resolve, reject) => {
        this.renderer.domElement.toBlob(
          value => value ? resolve(value) : reject(new Error('El navegador no pudo codificar la imagen.')),
          'image/png',
        );
      });

      if (album !== this.shots) return null;
      const number = this.shots.length + 1;
      const shot = {
        id: `shot-${Date.now()}-${number}`,
        name: `TOMA ${String(number).padStart(2, '0')}`,
        blob,
        url: URL.createObjectURL(blob),
        camera: liveCamera,
      };
      this.shots.push(shot);
      this.selectedShotId = shot.id;
      this._renderShotStrip();
      this._status(`${shot.name} guardada · ${width} × ${height} px.`);
      return shot;
    } finally {
      if (camera === this.camera) {
        this._resizeViewport();
        this._restoreCamera(liveCamera);
        captureButton.disabled = this.shots.length >= MAX_SHOTS;
      }
    }
  }

  _ensureDOM() {
    if (this.host) return;
    this.host = document.createElement('div');
    this.host.className = 'render-studio';
    this.host.hidden = true;
    this.host.innerHTML = `
      <div class="render-studio__backdrop" data-action="backdrop">
        <section class="render-studio__panel" role="dialog" aria-modal="true" aria-label="Estudio de cámara">
          <header class="render-studio__header">
            <span class="render-studio__logo">E</span>
            <div class="render-studio__brand"><b>ESTUDIO DE CÁMARA</b><small>VISTA 3D · CAPTURA CINEMÁTICA</small></div>
            <span class="render-studio__live"><i></i> EN DIRECTO</span>
            <button type="button" data-action="close" aria-label="Cerrar">×</button>
          </header>

          <main class="render-studio__camera" aria-label="Vista de cámara 3D">
            <div class="render-studio__frame" data-render-frame>
              <canvas data-render-canvas aria-label="Vista previa de cámara 3D"></canvas>
              <div class="render-studio__frame-top"><span><i></i> CÁMARA ACTIVA</span><b>VISTA DEL MODELO</b></div>
              <div class="render-studio__camera-guide"><span>Arrastra para orbitar</span><i></i><span>Gira la rueda para acercar</span><i></i><span>Pulsa la rueda y arrastra para desplazar</span></div>
              <div class="render-studio__focus-marker" data-focus-marker aria-hidden="true"><i></i></div>
            </div>
            <div class="render-studio__status" data-render-status>Explora el modelo y captura una toma.</div>
          </main>

          <footer class="render-studio__footer">
            <div class="render-studio__shots-heading"><b>TOMAS <span data-shot-count>00</span></b><small>Hasta ${MAX_SHOTS} vistas · Selecciona una para recuperar su cámara</small></div>
            <div class="render-studio__shots" data-render-shots>
              <div class="render-studio__shots-empty">Aún no hay tomas. Mueve la cámara y pulsa «Capturar toma».</div>
            </div>
            <div class="render-studio__actions">
              <span class="render-studio__resolution-label">RESOLUCIÓN</span>
              <select data-control="resolution" aria-label="Resolución de exportación">
                <option value="2160" selected>4K · 3840 × 2160</option>
                <option value="1080">Full HD · 1920 × 1080</option>
                <option value="1440">QHD · 2560 × 1440</option>
              </select>
              <span class="render-studio__action-spacer"></span>
              <button type="button" data-action="capture" class="render-studio__button-primary">＋ Capturar toma</button>
              <button type="button" data-action="export" disabled>Exportar seleccionada</button>
            </div>
          </footer>
        </section>
      </div>`;
    document.body.appendChild(this.host);

    this.host.addEventListener('click', event => this._onClick(event));
    this.host.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); this.close(); }
      if (event.key === 'Tab') {
        const controls = [...this.host.querySelectorAll('button:enabled, select:enabled, input:enabled')].filter(el=>el.getClientRects().length);
        const first=controls[0], last=controls.at(-1);
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    });
    this.host.querySelector('[data-render-canvas]').addEventListener('dblclick', event => this._focusAt(event));
    this.themeObserver = new MutationObserver(() => this._applyTheme());
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this._applyTheme();
  }

  _startViewport() {
    if (this.renderer) return;
    const manager = this.sceneManager;
    const sourceScene = manager.scene;
    const cameraStage = this.host.querySelector('.render-studio__camera');
    const canvas = this.host.querySelector('[data-render-canvas]');

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this._backgroundColor());
    this.scene.fog = sourceScene.fog?.clone?.() || sourceScene.fog || null;
    sourceScene.children.filter(object => object.isLight).forEach(light => {
      const copy = light.clone(true);
      this.scene.add(copy);
      if (light === manager.dirLight) this._keyLight = copy;
    });
    const realistic = manager._visualMode === 'pbr' && !manager._usesTechnicalLayerView();
    this._modelRoots = manager.objects.filter(object => object.mesh).map(object => {
      const modelRoot = object.mesh.clone(true);
      const isSteel = ['profile', 'plate', 'fastener', 'weld', 'detail-part'].includes(object.type)
        && !['neoprene', 'concrete'].includes(object.params?.subtype)
        && object.params?.materialKind !== 'concrete';
      modelRoot.traverse(child => {
        if (!child.isMesh || !child.material) return;
        const cloneMaterial = sourceMaterial => {
          const material = sourceMaterial.clone();
          if (isSteel && realistic) {
            // Three.js does not copy shader hooks. The model clone keeps the
            // same local frame, so the steel finish can use the original hook.
            material.onBeforeCompile = sourceMaterial.onBeforeCompile;
            material.customProgramCacheKey = sourceMaterial.customProgramCacheKey;
          } else if (isSteel) {
            material.roughness = 0.98;
            material.metalness = 0;
            material.envMapIntensity = 0;
            material.reflectivity = 0;
            material.clearcoat = 0;
            material.clearcoatRoughness = 1;
            if (object.type === 'fastener' || object.type === 'weld') {
              material.map = null;
              material.bumpMap = null;
              material.roughnessMap = null;
            }
            material.needsUpdate = true;
          }
          return material;
        };
        child.material = Array.isArray(child.material)
          ? child.material.map(cloneMaterial)
          : cloneMaterial(child.material);
      });
      this.scene.add(modelRoot);
      return modelRoot;
    });

    const sourceCamera = manager.camera;
    sourceCamera.updateWorldMatrix(true, false);
    const sourceTarget = manager.orbitControls?.target?.clone() || new THREE.Vector3();
    const rect = cameraStage.getBoundingClientRect();
    const aspect = Math.max(1, rect.width) / Math.max(1, rect.height);
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.01, 2000);
    this.camera.position.copy(sourceCamera.getWorldPosition(new THREE.Vector3()));
    this.camera.up.copy(sourceCamera.up);
    this.camera.lookAt(sourceTarget);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = manager.renderer?.toneMapping ?? THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = manager.renderer?.toneMappingExposure ?? 1.6;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(this._backgroundColor(), 1);
    if (realistic) {
      this.environmentTarget = manager.createLightingEnvironment(this.renderer);
      this.scene.environment = this.environmentTarget.texture;
    }

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(sourceTarget);
    this.controls.enableDamping = false;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.03;
    this.controls.maxDistance = 600;
    this.controls.zoomSpeed = 1.1;
    this.controls.panSpeed = 0.85;
    this.controls.rotateSpeed = 0.8;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: null,
    };
    this.controls.addEventListener('change', () => {
      this._status('Cámara actualizada · captura cuando esté listo.');
      this._renderLater();
    });

    this._fitModelToCamera();
    this.resizeObserver = new ResizeObserver(() => this._resizeViewport());
    this.resizeObserver.observe(cameraStage);
    this._renderShotStrip();
    this._resizeViewport();
    this._status('Explora el modelo y captura una toma.');
  }

  _resizeViewport() {
    if (!this.host || this.host.hidden) return;
    const stage = this.host.querySelector('.render-studio__camera');
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const width = Math.max(1, Math.floor(Math.min(rect.width, rect.height*16/9)));
    const height = Math.max(1, Math.round(width*9/16));
    if (!this.renderer || !this.camera) return;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    Object.assign(this.host.querySelector("[data-render-frame]").style, {width:width+'px',height:height+'px',position:'absolute',inset:'0',margin:'auto'});
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this._renderLater();
  }

  _renderLater() {
    if (!this.renderer || this.renderFrameId) return;
    this.renderFrameId = requestAnimationFrame(() => {
      this.renderFrameId = 0;
      this._renderFrame();
    });
  }

  _renderFrame(camera = this.camera) {
    if (!this.renderer || !this.scene || !camera) return;
    if (this._keyLight) this.sceneManager.fitKeyShadow(camera, this.controls?.target, this._keyLight);
    this.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    this.renderer.render(this.scene, camera);
  }

  _exportSize() {
    const base = SHOT_OUTPUTS[this.host.querySelector('[data-control="resolution"]').value] || SHOT_OUTPUTS['1080'];
    const width = base;
    const height = Math.max(1, Math.round(width * 9 / 16));
    return { width, height };
  }

  _cameraState() {
    return {
      position: this.camera.position.toArray(),
      quaternion: this.camera.quaternion.toArray(),
      target: this.controls.target.toArray(),
    };
  }

  _restoreCamera(state) {
    if (!state || !this.camera || !this.controls) return;
    this.camera.position.fromArray(state.position);
    if (state.quaternion) this.camera.quaternion.fromArray(state.quaternion);
    else this.camera.lookAt(new THREE.Vector3().fromArray(state.target));
    this.controls.target.fromArray(state.target);
    this.controls.update();
    this._renderLater();
  }

  _updateCameraUI() {
    if (!this.host) return;
    const captureButton = this.host.querySelector('[data-action="capture"]');
    if (captureButton) captureButton.disabled = this.shots.length >= MAX_SHOTS || !this.renderer;
    const exportButton = this.host.querySelector('[data-action="export"]');
    if (exportButton) exportButton.disabled = !this.shots.some(shot => shot.id === this.selectedShotId);
    this.host.querySelector('[data-shot-count]').textContent = String(this.shots.length).padStart(2, '0');
  }

  _renderShotStrip() {
    if (!this.host) return;
    const strip = this.host.querySelector('[data-render-shots]');
    if (!this.shots.length) {
      strip.innerHTML = '<div class="render-studio__shots-empty">Aún no hay tomas. Mueve la cámara y pulsa «Capturar toma».</div>';
      this._updateCameraUI();
      return;
    }
    strip.innerHTML = this.shots.map(shot => `
      <article class="render-studio__shot ${shot.id === this.selectedShotId ? 'is-selected' : ''}">
        <button type="button" class="render-studio__shot-pick" data-action="select-shot" data-shot-id="${shot.id}" aria-label="Seleccionar ${shot.name}" aria-pressed="${shot.id === this.selectedShotId}">
          <img src="${shot.url}" alt="${shot.name}">
          <span>${shot.name}<small>VISTA 3D</small></span>
        </button>
        <button type="button" class="render-studio__shot-remove" data-action="remove-shot" data-shot-id="${shot.id}" aria-label="Eliminar ${shot.name}">×</button>
      </article>`).join('');
    this._updateCameraUI();
  }

  _onClick(event) {
    const target = event.target.closest('button,[data-action="backdrop"]');
    if (!target) return;
    if (target.dataset.action === 'backdrop' && event.target === target) return this.close();
    const { action } = target.dataset;
    if (action === 'close') this.close();
    else if (action === 'capture') this.capture().catch(error => this._status(`No se pudo capturar: ${error.message}`));
    else if (action === 'export') this._exportSelected();
    else if (action === 'select-shot') this._selectShot(target.dataset.shotId);
    else if (action === 'remove-shot') this._removeShot(target.dataset.shotId);
  }

  _focusAt(event) {
    if (!this.camera || !this._modelRoots.length || !this.controls) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    this._pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this._raycaster.setFromCamera(this._pointer, this.camera);
    const hit = this._raycaster.intersectObjects(this._modelRoots, true).find(result => result.object.visible);
    if (!hit) return;
    const offset = hit.point.clone().sub(this.controls.target);
    this.controls.target.copy(hit.point);
    this.camera.position.add(offset);
    this.controls.update();
    this._showFocusMarker(event.clientX - rect.left, event.clientY - rect.top);
    this._status('Cámara centrada en la pieza.');
    this._renderLater();
  }

  _showFocusMarker(x, y) {
    const marker = this.host.querySelector('[data-focus-marker]');
    marker.style.left = `${x}px`;
    marker.style.top = `${y}px`;
    marker.classList.remove('is-visible');
    requestAnimationFrame(() => marker.classList.add('is-visible'));
    clearTimeout(this._focusMarkerTimer);
    this._focusMarkerTimer = setTimeout(() => marker.classList.remove('is-visible'), 800);
  }

  _fitModelToCamera() {
    if (!this.camera || !this.controls) return;
    const bounds = new THREE.Box3();
    this.sceneManager.objects.forEach(object => {
      if (object.mesh?.visible) {
        object.mesh.updateWorldMatrix(true, true);
        bounds.expandByObject(object.mesh);
      }
    });
    if (bounds.isEmpty()) return;
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (!direction.lengthSq()) direction.set(1, 0.62, 1);
    direction.normalize();
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const distance = Math.max(0.5, sphere.radius / Math.sin(Math.min(vFov, hFov) / 2) * 1.15);
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    this.camera.lookAt(sphere.center);
    this.controls.update();
  }

  _selectShot(id) {
    const shot = this.shots.find(item => item.id === id);
    if (!shot) return;
    this.selectedShotId = shot.id;
    this._restoreCamera(shot.camera);
    this._renderShotStrip();
    this._status(`${shot.name} cargada · puedes continuar moviendo la cámara.`);
  }

  _removeShot(id) {
    const index = this.shots.findIndex(item => item.id === id);
    if (index < 0) return;
    const [shot] = this.shots.splice(index, 1);
    URL.revokeObjectURL(shot.url);
    if (this.selectedShotId === id) {
      const next = this.shots[Math.min(index, this.shots.length - 1)];
      this.selectedShotId = next?.id || null;
      if (next) this._restoreCamera(next.camera);
    }
    this._renderShotStrip();
    this._status(`${shot.name} eliminada.`);
  }

  _exportSelected() {
    const shot = this.shots.find(item => item.id === this.selectedShotId);
    if (!shot) return;
    const anchor = document.createElement('a');
    anchor.href = shot.url;
    anchor.download = `ESTRUCTURAS-PRO-${shot.name.replaceAll(' ', '-')}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    this._status(`Exportando ${shot.name} en PNG.`);
  }

  _status(message) {
    const label = this.host?.querySelector('[data-render-status]');
    if (label) label.textContent = message;
  }

  _isDark() {
    return document.documentElement.dataset.theme !== 'light';
  }

  _backgroundColor() {
    return this._isDark() ? 0x0b1928 : 0xf6f8fa;
  }

  _applyTheme() {
    if (!this.host) return;
    this.host.dataset.theme = this._isDark() ? 'dark' : 'light';
    if (this.scene) this.scene.background = new THREE.Color(this._backgroundColor());
    this.renderer?.setClearColor(this._backgroundColor(), 1);
    this._renderLater();
  }

  _stopViewport() {
    if (this.renderFrameId) cancelAnimationFrame(this.renderFrameId);
    this.renderFrameId = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controls?.dispose();
    this.controls = null;
    this.environmentTarget?.dispose();
    this.environmentTarget = null;
    this._keyLight?.dispose();
    this._keyLight = null;
    this.renderer?.dispose();
    this.renderer = null;
    this.camera = null;
    this.scene = null;
    this._modelRoots = [];
  }
}
