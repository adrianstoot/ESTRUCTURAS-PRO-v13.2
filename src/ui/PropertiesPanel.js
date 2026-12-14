import { getSizes, normalizeSteelGrade, PLATE_STEEL_GRADES, STEEL_GRADES, SERIES_LIST } from '../entities/ProfileCatalog.js';
import { SectionDrawer } from './SectionDrawer.js';
import { plateHolesFit } from '../core/PlanarOutline.js';

const COLORS = [
  '#1E293B','#334155','#475569','#64748B','#94A3B8','#CBD5E1','#E2E8F0','#F8FAFC',
  '#991B1B','#DC2626','#F97316','#D97706','#EAB308','#65A30D','#16A34A','#059669',
  '#0D9488','#0891B2','#0284C7','#2563EB','#4F46E5','#6D28D9','#9333EA','#C026D3',
  '#DB2777','#BE123C','#7C2D12','#854D0E','#365314','#14532D','#164E63','#172554',
];
const STATUS_LABEL = { PASS: 'CUMPLE', WARN: 'REVISAR', FAIL: 'NO CUMPLE', NOT_CHECKED: 'SIN VERIFICAR' };
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt = (value, digits = 2) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('es-ES', { maximumFractionDigits: digits }) : '—';
const hex = (value, fallback = '#64748B') => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toUpperCase() : fallback;

export class PropertiesPanel {
  constructor(panelElement, sectionDrawer) {
    this.panel = panelElement;
    this.sectionDrawer = sectionDrawer;
    this.currentElement = null;
    this.isMultiSelection = false;
    this.activeTab = 'geometry';
    this.onPropertyChange = null;
    this.onDelete = null;
    this.onDuplicate = null;
    this.onColorChange = null;
    this.onEditPlateContour = null;
    this.onCalculate = null;
    this.onExplode = null;
    this.getClashes = null;
    this.getProfiles = () => [];
    this.onAxisAlign = null;
    this.getSelection = () => [];
    this.onSelectionMove = null;
    this._summaryMode = 'dimensions';
    this._renderShell();
  }

  _renderShell() {
    this.panel.innerHTML = `
      <div class="panel-header-bar"><span><i class="fa-solid fa-sliders"></i> PROPIEDADES</span><button type="button" id="inspector-pin" aria-label="Contraer inspector" aria-pressed="false" title="Contraer inspector">‹</button></div>
      <div class="panel-section">
        <button type="button" class="section-figure" id="section-expand" aria-label="Ampliar ficha de sección" title="Ampliar sección y todas sus cotas"><canvas id="section-canvas" width="224" height="224"></canvas><i class="fa-solid fa-expand" aria-hidden="true"></i></button>
        <div class="mini-prop-row" id="mini-props"></div>
      </div>
      <nav class="inspector-tabs" aria-label="Secciones del inspector">
        <button type="button" data-inspector-tab="geometry" class="active">Geometría</button>
      </nav>
      <div id="props-content" class="panel-content"></div>`;
    if (this.sectionDrawer) {
      this.sectionDrawer.canvas = this.panel.querySelector('#section-canvas');
      this.sectionDrawer.ctx = this.sectionDrawer.canvas?.getContext('2d');
      this.sectionDrawer.clear();
      new ResizeObserver(() => {
        if (!this.isMultiSelection) this.sectionDrawer.draw(this.currentElement);
      }).observe(this.sectionDrawer.canvas);
    }
    this.panel.querySelector('#section-expand').addEventListener('click', () => this._openSectionSheet());
    this.panel.querySelectorAll('[data-inspector-tab]').forEach(button => button.addEventListener('click', () => this.setActiveTab(button.dataset.inspectorTab)));
    const inspectorToggle = this.panel.querySelector('#inspector-pin');
    inspectorToggle?.addEventListener('click', () => {
      const collapsed = !document.documentElement.classList.contains('inspector-collapsed');
      document.documentElement.classList.toggle('inspector-collapsed', collapsed);
      inspectorToggle.setAttribute('aria-pressed', String(collapsed));
      inspectorToggle.setAttribute('aria-label', collapsed ? 'Expandir inspector' : 'Contraer inspector');
      inspectorToggle.title = collapsed ? 'Expandir inspector' : 'Contraer inspector';
      inspectorToggle.textContent = collapsed ? '›' : '‹';
    });
    this.update(null);
  }

  setActiveTab(tab) {
    this.activeTab = 'geometry';
    this.panel.querySelectorAll('[data-inspector-tab]').forEach(button => button.classList.toggle('active', button.dataset.inspectorTab === this.activeTab));
    this.panel.querySelectorAll('[data-inspector-pane]').forEach(pane => pane.classList.toggle('active', pane.dataset.inspectorPane === this.activeTab));
  }

  refresh() { this.update(this.currentElement); }

  update(bimElement) {
    const selection = this.getSelection() || [];
    const hasSelection = selection.length > 0;
    this.panel.ownerDocument?.documentElement.classList.toggle('inspector-hidden', !hasSelection);
    if (hasSelection) {
      this.panel.ownerDocument?.documentElement.classList.remove('inspector-collapsed');
      const inspectorToggle = this.panel.querySelector('#inspector-pin');
      inspectorToggle?.setAttribute('aria-pressed', 'false');
      inspectorToggle?.setAttribute('aria-label', 'Contraer inspector');
      if (inspectorToggle) { inspectorToggle.title = 'Contraer inspector'; inspectorToggle.textContent = '‹'; }
    }
    if (!hasSelection) {
      this.currentElement = null;
      this.isMultiSelection = false;
      this.sectionDrawer?.draw(null);
      this.panel.querySelector('#mini-props').innerHTML = '';
      this.panel.querySelector('#props-content').innerHTML = '';
      return;
    }
    bimElement ||= selection.at(-1);
    const isMultiSelection = Boolean(bimElement && selection.length > 1);
    const sameElement = this.currentElement?.id === bimElement?.id && this.isMultiSelection === isMultiSelection;
    const previousScroll = this.panel.querySelector('#props-content')?.scrollTop || 0;
    const expanded = sameElement ? new Map([...this.panel.querySelectorAll('details')]
      .map(details => [details.querySelector('summary')?.textContent.trim(), details.open])) : null;
    this.currentElement = bimElement;
    this.isMultiSelection = isMultiSelection;
    const content = this.panel.querySelector('#props-content');
    const mini = this.panel.querySelector('#mini-props');
    const figure = this.panel.querySelector('#section-expand');
    figure.parentElement.classList.toggle('is-multiselection', isMultiSelection);
    figure.hidden = isMultiSelection;
    figure.disabled = !this._hasDimensionSheet(bimElement) || isMultiSelection;
    figure.title = figure.disabled ? (bimElement?.designation || '') : bimElement?.type === 'profile'
      ? 'Ampliar sección y todas sus cotas' : bimElement.designation;
    this.sectionDrawer?.draw(isMultiSelection ? null : bimElement);
    if (!bimElement) {
      mini.innerHTML = '';
      mini.classList.remove('section-profile-summary', 'section-connection-summary', 'selection-summary');
      content.innerHTML = `<div class="no-selection"><i class="fa-solid fa-arrow-pointer no-sel-icon"></i><b>Seleccione un elemento</b><span class="no-sel-hint">El inspector mostrará dimensiones, posición, material y acabado.</span></div>`;
      return;
    }

    mini.classList.toggle('selection-summary', isMultiSelection);
    if (isMultiSelection) {
      mini.classList.remove('section-profile-summary');
      const groups = new Set(selection.map(object => object.params.groupLabel || object.params.detailTitle).filter(Boolean));
      const summary = [...groups].join(' · ') || 'Conjunto de componentes independientes';
      mini.innerHTML = `<span>Multiselección</span><strong>${selection.length} piezas seleccionadas</strong><small title="${esc(summary)}">${esc(summary)}</small>`;
    } else if (bimElement.type === 'profile') this._renderSectionSummary();
    else if (this._hasDimensionSheet(bimElement)) this._renderConnectionSummary(bimElement);
    else {
      mini.classList.remove('section-profile-summary', 'section-connection-summary');
      const isConcrete = bimElement.params?.subtype === 'concrete' || bimElement.params?.materialKind === 'concrete';
      const isNeoprene = bimElement.params?.subtype === 'neoprene';
      const typeLabel = bimElement.type === 'detail-part' ? 'PIEZA DE NUDO'
        : isConcrete ? 'HORMIGÓN H.A.'
        : isNeoprene ? 'ELASTÓMERO'
        : bimElement.type === 'fastener' ? 'TORNILLERÍA'
        : bimElement.type === 'weld' ? 'SOLDADURA'
        : 'CHAPA / PLACA';
      const matLabel = bimElement.type === 'detail-part' ? bimElement.params.detailId?.toUpperCase()
        : isConcrete ? (bimElement.params.concreteGrade || 'HA-25')
        : isNeoprene ? 'CR-60 Shore A'
        : bimElement.type === 'fastener' ? `Clase ${bimElement.params.boltClass || '8.8'}`
        : bimElement.steelGrade;
      mini.innerHTML = `<span class="mini-prop-chip"><b>${esc(typeLabel)}</b></span><span class="mini-prop-chip">${esc(matLabel)}</span>`;
    }

    const geometry = isMultiSelection ? this._selectionHtml() : this._geometryHtml(bimElement);
    content.innerHTML = `<section class="inspector-pane active" data-inspector-pane="geometry">${geometry}</section>`;
    if (expanded) {
      content.querySelectorAll('details').forEach(details => {
        const key = details.querySelector('summary')?.textContent.trim();
        if (expanded.has(key)) details.open = expanded.get(key);
      });
      content.scrollTop = previousScroll;
    }
    this._wireEvents(bimElement);
    this.setActiveTab(this.activeTab);
  }

  _sectionFacts(element) {
    const section = element.sectionGeometry, a = element.axisData;
    if (!section || !a) return { dimensions: [], inertia: [] };
    return {
      dimensions: [...section.dimensions.map(([key, value, label]) => [key, value, 'mm', label]), ['L', element.params.length * 1000, 'mm', 'Longitud del perfil'],
        ...(element.voidLayout ? [['h₀', element.voidLayout.openingHeight, 'mm', 'Altura del hueco hexagonal'],
          ['w₀', element.voidLayout.openingWidth, 'mm', 'Longitud del hueco hexagonal'],
          ['p', element.voidLayout.pitch, 'mm', 'Paso entre centros de huecos'],
          ['e', element.voidLayout.actualEndMargin, 'mm', 'Extremo macizo real']] : [])],
      inertia: [['eₓ⁻', a.left, 'mm', 'Centro C a borde izquierdo'], ['eₓ⁺', a.right, 'mm', 'Centro C a borde derecho'],
        ['eᵧ⁻', a.bottom, 'mm', 'Centro C a borde inferior'], ['eᵧ⁺', a.top, 'mm', 'Centro C a borde superior'],
        ['Iₓ', a.Ix, 'mm⁴', 'Inercia respecto al eje horizontal x-x'], ['Iᵧ', a.Iy, 'mm⁴', 'Inercia respecto al eje vertical y-y'],
        ['iₓ', a.ix, 'mm', 'Radio de giro respecto a x-x'], ['iᵧ', a.iy, 'mm', 'Radio de giro respecto a y-y'],
        ['Iₓᵧ', a.Ixy, 'mm⁴', 'Producto de inercia'], ['Iᵤ', a.Iu, 'mm⁴', 'Inercia principal mayor'], ['Iᵥ', a.Iv, 'mm⁴', 'Inercia principal menor'],
        ['θᵤ', a.theta * 180 / Math.PI, '°', 'Eje principal u respecto de x, sentido antihorario'],
        ['A', a.area, 'mm²', 'Área del contorno nominal'], ['Wₓ', a.Wx, 'mm³', 'Módulo elástico respecto a x-x'], ['Wᵧ', a.Wy, 'mm³', 'Módulo elástico respecto a y-y']],
    };
  }

  _factsTable(rows) {
    return `<dl class="section-facts">${rows.map(([key, value, unit, label]) => `<div title="${esc(label)}"><dt>${esc(key)}</dt><dd>${fmt(value, 2)} <small>${unit}</small></dd></div>`).join('')}</dl>`;
  }

  _renderSectionSummary() {
    const element = this.currentElement, mini = this.panel.querySelector('#mini-props');
    const facts = this._sectionFacts(element);
    const rows = facts[this._summaryMode === 'dimensions' ? 'dimensions' : 'inertia'].slice(0, 8);
    const compactNumber = value => Math.abs(value) >= 1e5 ? Number(value).toExponential(3).replace('.', ',').replace('e+', 'e') : fmt(value, 2);
    mini.classList.add('section-profile-summary');
    mini.innerHTML = `<div class="section-summary-heading"><strong>${esc(element.designation)}</strong><button type="button" data-axis-visibility title="${element.params.showInertiaAxes !== false ? 'Ocultar' : 'Mostrar'} ejes en el modelo" aria-label="Mostrar ejes de inercia" aria-pressed="${element.params.showInertiaAxes !== false}"><i class="fa-solid fa-${element.params.showInertiaAxes !== false ? 'eye' : 'eye-slash'}"></i></button></div>
      <nav class="section-summary-tabs" aria-label="Datos de la sección"><button type="button" data-section-mode="dimensions" aria-pressed="${this._summaryMode === 'dimensions'}">Cotas <small>mm</small></button><button type="button" data-section-mode="inertia" aria-pressed="${this._summaryMode === 'inertia'}">Ejes / inercia</button></nav>
      <dl class="section-mini-facts">${rows.map(([key, value, unit, label]) => `<div title="${esc(label)}: ${fmt(value, 6)} ${unit}"><dt>${key}</dt><dd>${compactNumber(value)}</dd></div>`).join('')}</dl>
      <div class="section-summary-foot" title="Ejes de sección: x horizontal, y vertical; z longitudinal. Centro C calculado sobre el contorno nominal."><span>x ↔ &nbsp; y ↕</span><span>${esc(element.steelGrade)}</span></div>`;
    mini.querySelectorAll('[data-section-mode]').forEach(button => button.addEventListener('click', () => { this._summaryMode = button.dataset.sectionMode; this._renderSectionSummary(); }));
    mini.querySelector('[data-axis-visibility]').addEventListener('click', () => {
      element.params.showInertiaAxes = element.params.showInertiaAxes === false;
      this.onPropertyChange?.(element); this._renderSectionSummary();
    });
  }

  _hasDimensionSheet(element) {
    return element?.type === 'profile' || ['plate', 'fastener', 'weld', 'detail-part'].includes(element?.type);
  }

  _connectionFacts(element) {
    const params = element.params || {};
    const rows = [];
    const add = (key, value, label) => {
      const number = Number(value);
      if (Number.isFinite(number) && number > 0) rows.push([key, number, 'mm', label]);
    };
    const mm = value => Number(value) * 1000;
    let category = 'UNIÓN';
    let material = element.steelGrade || '—';
    let note = 'Dimensiones nominales de la pieza';

    if (element.type === 'plate') {
      const subtype = params.subtype;
      const concrete = subtype === 'concrete' || params.materialKind === 'concrete';
      const neoprene = subtype === 'neoprene';
      category = concrete ? 'HORMIGÓN H.A.' : neoprene ? 'ELASTÓMERO' : 'CHAPA / PLACA';
      material = concrete ? (params.concreteGrade || 'HA-25') : neoprene ? 'CR-60 Shore A' : (element.steelGrade || 'S275 JR');
      if (concrete) {
        add('b', mm(params.width), 'Ancho');
        add('d', mm(params.depth || params.width), 'Fondo');
        add('h', mm(params.height), 'Altura');
        if (Number(params.groutThickness) > 0) add('m', mm(params.groutThickness), 'Espesor de mortero');
      } else if (subtype === 'rocker-pin') {
        const round = params.pinShape === 'round';
        add(round ? 'Ø' : 'b', mm(params.width), round ? 'Diámetro del apoyo' : 'Lado del cuadradillo');
        add('L', mm(params.height), 'Longitud del apoyo');
        if (!round) add('h', mm(params.thickness || params.width), 'Altura del cuadradillo');
        if (params.seatPlate !== false) {
          const pinWidth = Number(params.width) || 0.04;
          const pinLength = Number(params.height) || 0.26;
          add('bₛ', mm(Math.max(pinWidth * 2.4, Number(params.seatWidth) || pinWidth * 3)), 'Ancho de la chapa de asiento');
          add('Lₛ', mm(Math.max(pinLength + 0.03, Number(params.seatLength) || pinLength + 0.04)), 'Longitud de la chapa de asiento');
          add('tₛ', mm(params.seatThickness || 0.015), 'Espesor de la chapa de asiento');
        }
      } else {
        add('b', mm(params.width), 'Ancho nominal');
        add('h', mm(params.height), 'Alto nominal');
        add('t', mm(params.thickness), 'Espesor de chapa');
        if (subtype === 'support-bracket' || subtype === 'cleat' || subtype === 'slotted-angle') {
          add('p', mm(params.legDepth || (subtype === 'support-bracket' ? params.width * 0.65 : params.width)), 'Fondo de alas');
        }
        if (subtype === 'slotted-angle') {
          const layout = element.getSlottedAngleLayout?.() || {};
          add('Lₛ', mm(layout.slotL ?? params.slotLength), 'Longitud total de la ranura oval');
          add('dₛ', mm(layout.slotD ?? params.slotDiameter), 'Ancho de la ranura oval');
          add('Ø', mm(layout.holeD ?? params.holeDiameter), 'Diámetro del taladro fijo');
          add('cₛ', mm(layout.slotC ?? params.slotCenter), 'Centro de ranura desde el talón');
        }
        const holeCount = (params.holes || []).length;
        if (holeCount) rows.push(['n', holeCount, 'uds.', 'Número de taladros']);
      }
      note = 'Cotas principales de la unión';
    } else if (element.type === 'fastener') {
      const metric = String(params.metric || 'M16');
      const metricNumber = Number(metric.match(/\d+/)?.[0]) || 16;
      const data = element._metricData?.() || {};
      const diameter = Number(data.d) || metricNumber;
      const shank = Number(params.shankLength) || (params.subtype === 'anchor' ? 450 : 60);
      category = params.subtype === 'anchor' ? `PERNO DE ANCLAJE ${params.anchorShape === 'L' ? 'L' : 'J'}` : 'TORNILLERÍA';
      material = `${metric} · Clase ${params.boltClass || '8.8'}`;
      if (params.subtype === 'anchor') {
        const projection = Number(params.projection) || Math.max(3.5 * diameter, 70);
        const hookRadius = Number(params.hookRadius) || Math.max(3 * diameter, 45);
        add('Ø', diameter, 'Diámetro nominal');
        add('L', shank, 'Longitud embebida del perno');
        add('p', projection, 'Vuelo sobre la placa');
        add('r', hookRadius, 'Radio de patilla');
        note = `Geometría de anclaje ${params.anchorShape === 'L' ? 'en L' : 'en J'}`;
      } else if (params.subtype === 'washer') {
        add('D', Number(data.washerOD), 'Diámetro exterior');
        add('d', Number(data.washerID), 'Diámetro interior');
        add('t', Number(data.washerT), 'Espesor');
      } else if (params.subtype === 'nut') {
        add('Ø', diameter, 'Diámetro nominal');
        add('s', Number(data.s), 'Ancho entre caras');
        add('m', Number(data.nutH), 'Altura de tuerca');
      } else {
        add('Ø', diameter, 'Diámetro nominal');
        add('L', shank, 'Longitud del vástago');
        if (params.subtype === 'stud') {
          add('Dₕ', diameter * 1.6, 'Diámetro de cabeza');
          add('hₕ', diameter * 0.35, 'Altura de cabeza');
        } else {
          add('s', Number(data.s), 'Ancho entre caras');
          add('k', Number(data.headH), 'Altura de cabeza');
        }
      }
    } else if (element.type === 'weld') {
      const length = element.getLength?.() ?? element.pointA?.distanceTo?.(element.pointB) ?? 0;
      const fillet = Boolean(params.fillet);
      const size = Number(params.throat || params.radius || 0.005) * 1000;
      category = fillet ? 'SOLDADURA EN ÁNGULO' : 'SOLDADURA A TOPE';
      material = params.fabricationStage === 'shop' ? 'Ejecución en taller' : params.fabricationStage === 'field' ? 'Ejecución en obra' : 'Ejecución por definir';
      add('L', length * 1000, 'Longitud del cordón');
      add(fillet ? 'a' : 's', size, fillet ? 'Garganta de cálculo' : 'Tamaño gráfico del cordón');
      note = 'Dimensiones del cordón';
    } else if (element.type === 'detail-part') {
      let size = Array.isArray(params.size) ? [...params.size] : [];
      if (size.length < 3 && element.mesh?.geometry) {
        const geometry = element.mesh.geometry;
        geometry.computeBoundingBox?.();
        const bounds = geometry.boundingBox;
        if (bounds) size = [bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z];
      }
      const scale = element.mesh?.scale?.toArray?.() || [1, 1, 1];
      ['X', 'Y', 'Z'].forEach((axis, index) => add(axis, mm(Number(size[index]) * Math.abs(scale[index] || 1)), `Dimensión local ${axis}`));
      category = 'PIEZA DE NUDO';
      material = params.detailId?.toUpperCase() || 'Según proyecto';
    }

    return { category, material, note, dimensions: rows };
  }

  _renderConnectionSummary(element) {
    const mini = this.panel.querySelector('#mini-props');
    const facts = this._connectionFacts(element);
    mini.classList.remove('section-profile-summary');
    mini.classList.toggle('section-connection-summary', true);
    mini.innerHTML = `<div class="section-summary-heading"><strong title="${esc(element.designation)}">${esc(element.designation)}</strong><span class="section-summary-category" title="${esc(facts.category)}">${esc(facts.category)}</span></div>
      <div class="section-summary-tabs section-summary-tabs--static"><span>Cotas <small>mm</small></span><small>${facts.dimensions.length} DATOS</small></div>
      <dl class="section-mini-facts">${facts.dimensions.slice(0, 8).map(([key, value, unit, label]) => `<div title="${esc(label)}: ${fmt(value, 3)} ${unit}"><dt>${esc(key)}</dt><dd>${fmt(value, 2)}</dd></div>`).join('')}</dl>
      <div class="section-summary-foot"><span class="section-summary-material" title="${esc(facts.material)}">${esc(facts.material)}</span><small>${facts.dimensions.length} cotas</small></div>`;
  }

  _openSectionSheet() {
    const element = this.currentElement;
    if (this.isMultiSelection || !this._hasDimensionSheet(element)) return;
    document.querySelector('.section-sheet')?.remove();
    const sheet = document.createElement('dialog');
    sheet.className = 'section-sheet';
    const isProfile = element.type === 'profile';
    const facts = isProfile ? this._sectionFacts(element) : this._connectionFacts(element);
    const material = isProfile ? element.steelGrade : facts.material;
    const details = isProfile
      ? `<h3>Centro de gravedad e inercias</h3>${this._factsTable(facts.inertia)}<p class="section-source-note">${element.voidLayout ? 'VOID: sección maciza entre huecos; las inercias varían en los huecos.' : 'Valores del contorno nominal con radios y huecos.'} x-x horizontal · y-y vertical · z longitudinal. Equivalencia con el catálogo: Iₓ = Iᵧ de catálogo; Iᵧ = I_z de catálogo.</p>`
      : `<p class="section-source-note">${esc(facts.category)} · ${esc(facts.note)} · valores nominales en milímetros.</p>`;
    sheet.innerHTML = `<header><div><h2>${esc(element.designation)}</h2><p>${esc(material)} · ${isProfile ? 'Sección local' : esc(facts.category)} · cotas en mm</p></div><button type="button" aria-label="Cerrar ficha"><i class="fa-solid fa-xmark"></i></button></header><div class="section-sheet-body"><div class="section-sheet-drawing"><canvas aria-label="Croquis de la pieza con cotas"></canvas></div><div class="section-sheet-data"><h3>${isProfile ? 'Dimensiones' : 'Dimensiones de la unión'}</h3>${this._factsTable(facts.dimensions)}${details}</div></div>`;
    document.body.appendChild(sheet); sheet.showModal();
    const drawer = new SectionDrawer();
    drawer.canvas = sheet.querySelector('canvas'); drawer.setTheme(document.documentElement.dataset.theme === 'light'); drawer.draw(element);
    const observer = new ResizeObserver(() => drawer.draw(element)); observer.observe(drawer.canvas);
    const cleanup = () => { observer.disconnect(); sheet.remove(); };
    sheet.addEventListener('close', cleanup, { once: true });
    sheet.querySelector('header button').addEventListener('click', () => sheet.close());
    sheet.addEventListener('click', event => { if (event.target === sheet) { const r = sheet.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) sheet.close(); } });
  }

  _geometryHtml(element) {
    const gradeName = normalizeSteelGrade(element.steelGrade);
    const grades = new Set(element.type === 'plate'
      ? [...Object.keys(STEEL_GRADES), ...PLATE_STEEL_GRADES, gradeName]
      : [...Object.keys(STEEL_GRADES), gradeName]);
    const grade = Object.hasOwn(STEEL_GRADES, gradeName) ? STEEL_GRADES[gradeName] : null;
    const eng = element.engineeringData;
    const color = hex(element.color);
    const rawStandard = element.analysisInput?.standard || element.connectionInput?.standard || 'CODIGO';
    const standard = ['CTE', 'CODIGO_CTE'].includes(rawStandard) ? 'CODIGO_CTE' : 'CODIGO';
    const facts = element.type === 'profile' ? this._sectionFacts(element) : null;
    const connectionFacts = !facts && this._hasDimensionSheet(element) ? this._connectionFacts(element) : null;
    let html = facts ? this._acc('Cotas y ejes de sección', `<div class="section-data-head">Dimensiones nominales <span>mm</span></div>${this._factsTable(facts.dimensions)}<div class="section-data-head">Centro C / ejes x-y</div>${this._factsTable(facts.inertia)}<p class="section-source-note">x horizontal · y vertical · z longitudinal. ${element.voidLayout ? 'VOID: contorno de la sección maciza entre huecos; las inercias varían en las aberturas.' : 'Valores calculados sobre el mismo contorno que la pieza 3D.'}</p>`, false)
      : connectionFacts ? this._acc('Dimensiones nominales', `<div class="section-data-head">Cotas principales <span>mm</span></div>${this._factsTable(connectionFacts.dimensions)}<p class="section-source-note">${esc(connectionFacts.category)} · ${esc(connectionFacts.note)}.</p>`, true) : '';
    if (element.type !== 'fastener') html += element.type === 'detail-part' ? this._acc('Pieza del detalle', `
      ${this._value('Componente', esc(element.designation))}
      ${this._value('Nudo', esc(element.params.detailTitle))}
      ${this._value('Referencia', esc(element.params.normativeReference))}
      ${this._value('Selección', 'Clic: pieza · Ctrl+clic: nudo')}
      ${this._value('Material / calidad', 'Según el proyecto original')}`, true) : element.params.subtype === 'neoprene'
        ? this._acc('Material', this._value('Tipo', 'Elastómero · neopreno zunchado'), true)
        : element.params.subtype === 'concrete'
          ? this._acc('Material · Hormigón Armado', `
      ${this._field('Hormigón', `<select id="prop-concrete-grade">${['HA-25','HA-30','HA-35'].map(g => `<option ${(element.params.concreteGrade || 'HA-25') === g ? 'selected' : ''}>${g}</option>`).join('')}</select>`)}
      ${this._value('Acero armadura', 'B 500 S (Código Estructural)')}
      ${this._value('Masa estimada', `${fmt(element.mass, 0)} kg`)}`, true)
        : this._acc('Material y norma', `
      ${this._field('Calidad', `<select id="prop-steel-grade">${[...grades].map(item => `<option ${item === gradeName ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select>`)}
      ${grade ? this._value('fy / fu nominales', `${grade.fy} / ${grade.fu} MPa`) + this._value('E', `${fmt(grade.E,0)} MPa`) : this._value('fy / fu', 'Sin datos en el catálogo')}
      ${element.type === 'plate' && element.params.materialStandard ? this._value('Producto', esc(element.params.materialStandard)) : ''}
      ${this._field('Normativa', `<select id="prop-standard"><option value="CODIGO" ${standard === 'CODIGO' ? 'selected' : ''}>Código Estructural · RD 470/2021</option><option value="CODIGO_CTE" ${standard === 'CODIGO_CTE' ? 'selected' : ''}>Código Estructural + CTE DB-SE-A</option></select>`)}
      ${element.type !== 'weld' ? this._fabricationStageHtml(element) : ''}`, !element.voidLayout);

    if (element.type === 'profile') {
      const sizes = getSizes(element.params.series);
      html += this._acc('Perfil y eje local', `
        ${this._field('Serie', `<select id="prop-series">${SERIES_LIST.map(item => `<option ${item === element.params.series ? 'selected' : ''}>${item}</option>`).join('')}</select>`)}
        ${this._field(element.voidLayout ? 'IPE original' : 'Tamaño', `<select id="prop-size">${sizes.map(item => `<option ${String(item) === String(element.params.size) ? 'selected' : ''}>${item}</option>`).join('')}</select>`)}
        ${this._field('Longitud', `<span class="input-unit"><input id="prop-length" type="number" min="1" step="1" value="${Math.round(element.params.length * 1000)}"><em>mm</em></span>`)}
        ${this._field('Dirección base', `<select id="prop-orientation"><option value="beam" ${element.params.orientation === 'beam' ? 'selected' : ''}>Viga / libre</option><option value="column" ${element.params.orientation === 'column' ? 'selected' : ''}>Pilar vertical</option></select>`)}
        ${this._field('Giro θ', `<select id="prop-roll">${[0,90,180,270].map(v => `<option value="${v}" ${Number(element.params.sectionRotation || 0) === v ? 'selected' : ''}>${v}°</option>`).join('')}</select>`)}
        ${this._field('Inserción', `<select id="prop-insertion">${['center','centroid','top','bottom','left','right','top-left','top-right','bottom-left','bottom-right'].map(v => `<option value="${v}" ${element.params.insertionPoint === v ? 'selected' : ''}>${({center:'Centro envolvente',centroid:'Centro de gravedad C',top:'Superior',bottom:'Inferior',left:'Izquierda',right:'Derecha','top-left':'Sup. izquierda','top-right':'Sup. derecha','bottom-left':'Inf. izquierda','bottom-right':'Inf. derecha'})[v]}</option>`).join('')}</select>`)}
        <button id="btn-apply-profile" class="prop-apply-btn">Aplicar perfil</button>`, !element.voidLayout);
      html += this._endCutsHtml(element);
      html += this._axisPositionHtml(element);
      if (element.voidLayout) html += this._voidHtml(element);
      if (eng) html += this._acc('Propiedades de sección', `
        ${this._value(element.voidLayout ? 'A media / sección maciza' : 'A', element.voidLayout ? `${fmt(eng.averageArea * 100)} / ${fmt(element.axisData.area)} mm²` : `${fmt(element.area * 100)} mm²`)}${this._value('Iy / Iz', `${fmt(eng.Iy * 10000,1)} / ${fmt(eng.Iz * 10000,1)} mm⁴`)}
        ${this._value('Wel,y / Wel,z', `${fmt(eng.Wely * 1000,1)} / ${fmt(eng.Welz * 1000,1)} mm³`)}${this._value('Wpl,y / Wpl,z', `${fmt(eng.Wply * 1000,1)} / ${fmt(eng.Wplz * 1000,1)} mm³`)}
        ${this._value('iy / iz', `${fmt(eng.iy * 10)} / ${fmt(eng.iz * 10)} mm`)}${this._value('It / Iw', `${fmt(eng.It * 10000,2)} mm⁴ / ${fmt(eng.Iw * 1e6,1)} mm⁶`)}
        ${this._value('Clase orientativa', `Clase ${eng.sectionClass || '—'} · flexión pura`)}${this._value('Masa', `${fmt(element.mass)} kg`)}`, false);
    } else if (element.type === 'detail-part') {
      const size = element.params.size || [0,0,0];
      html += this._acc('Dimensiones del componente', `${this._value('X / Y / Z', size.map((value,i)=>`${fmt(value * Math.abs(element.mesh.scale.toArray()[i]) * 1000)} mm`).join(' / '))}${this._value('Geometría', 'Modelo original · escala 1:1')}`, false);
    } else if (element.type === 'plate') {
      const customPlate = element.params.subtype === 'gusset-custom' && element.params.points?.length >= 3;
      const bearing = element.params.bearing;
      if (bearing) {
        const mobile = bearing.kind === 'guided';
        html += this._acc('Apoyo', `
          ${this._value('Tipo', mobile ? 'Móvil guiado' : 'Fijo en planta')}
          ${mobile ? this._value('Eje libre', 'X local del apoyo') : ''}
          ${mobile ? this._value('Carrera por lado', `${fmt(bearing.travel_mm,1)} mm`) : ''}
          ${mobile ? this._value('Posición', `${fmt(bearing.offset_mm,1)} mm`) : ''}
          ${bearing.uplift === 'retainers-modelled' ? this._value('Retención vertical', 'Representada') : ''}`, true);
      }
      if (element.params.subtype === 'concrete') {
        html += this._concreteFieldsHtml(element);
      } else if (element.params.subtype === 'rocker-pin') {
        html += this._rockerPinFieldsHtml(element);
      } else {
      html += this._acc('Dimensiones de placa', `
        ${customPlate ? this._value('Ancho × alto', `${fmt(element.params.width * 1000,1)} × ${fmt(element.params.height * 1000,1)} mm`)
          : this._plateDimensionField('Ancho', 'prop-width', element.params.width) + this._plateDimensionField('Alto', 'prop-height', element.params.height)}
        ${this._plateDimensionField('Espesor', 'prop-thickness', element.params.thickness)}
        ${element.params.subtype === 'stiffener' ? this._field('Recorte acuerdo r', `<span class="input-unit"><input id="prop-stiffener-snipe" type="number" min="0" step="1" value="${Number(element.params.snipeMm ?? 0)}"><em>mm</em></span>`) : ''}
        ${element.params.subtype === 'slotted-angle' ? this._slottedAngleFields(element) : ''}
        ${element.params.subtype === 'support-bracket' ? this._field('Fondo de alas', `<span class="input-unit"><input id="prop-bracket-depth" type="number" min="1" step="0.01" value="${(element.params.legDepth || element.params.width*.65)*1000}"><em>mm</em></span>`) : ''}
        <button id="btn-apply-plate" class="prop-apply-btn">${customPlate ? 'Aplicar espesor' : 'Aplicar placa'}</button>
        ${customPlate && this.onEditPlateContour ? '<button id="btn-edit-plate-contour" class="prop-apply-btn">Editar contorno</button>' : ''}`, true);
      }
      if (['base','gusset-custom','gusset-square','gusset-triangle','stiffener','splice-plate','bearing-plate']
        .includes(element.params.subtype)) html+=this._acc('Taladros y ranuras', `
        <p class="prop-component-help">Centros U/V en el plano local de la placa, con origen en su punto de inserción.</p>
        <div id="plate-hole-list">${(element.params.holes||[]).filter(hole=>!hole.points?.length).map(hole=>this._plateHoleRow(hole)).join('')}</div>
        <button type="button" id="btn-add-plate-hole" class="prop-apply-btn">Añadir taladro</button>
        <button type="button" id="btn-add-plate-slot" class="prop-apply-btn">Añadir ranura</button>
        <p id="plate-hole-error" class="prop-component-error" role="alert" hidden></p>
        <button type="button" id="btn-apply-plate-holes" class="prop-apply-btn">Aplicar taladros</button>`,false);
    } else if (element.type === 'fastener') {
      const complete = element.getBoltComponents?.().length > 0;
      const isAnchor = element.params.subtype === 'anchor';
      const anchorDiameter = Number(element._metricData?.().d) || 16;
      const defaultHookRadius = Math.max(3 * anchorDiameter, 45);
      html += this._acc(complete ? 'Conjunto · métrica y longitud' : isAnchor ? 'Perno de anclaje J / L' : 'Tornillo / conector', `
        ${this._field('Métrica', `<select id="prop-metric">${['M12','M16','M20','M24','M27','M30'].map(item => `<option ${item === element.params.metric ? 'selected' : ''}>${item}</option>`).join('')}</select>`)}
        ${this._field('Clase', `<select id="prop-bolt-class"><option ${element.params.boltClass !== '10.9' ? 'selected' : ''}>8.8</option><option ${element.params.boltClass === '10.9' ? 'selected' : ''}>10.9</option></select>`)}
        ${this._field(isAnchor ? 'Anclaje embebido' : 'Vástago', `<span class="input-unit"><input id="prop-shank" type="number" min="1" step="any" value="${element.params.shankLength || (isAnchor ? 450 : 60)}"><em>mm</em></span>`)}
        ${isAnchor ? `
          ${this._field('Patilla', `<select id="prop-anchor-shape"><option value="J" ${element.params.anchorShape !== 'L' ? 'selected' : ''}>Gancho en J (180°)</option><option value="L" ${element.params.anchorShape === 'L' ? 'selected' : ''}>Patilla en L (90°)</option></select>`)}
          ${this._field('Vuelo sobre placa', `<span class="input-unit"><input id="prop-anchor-proj" type="number" min="20" step="any" value="${element.params.projection || 80}"><em>mm</em></span>`)}
          ${this._field('Radio patilla', `<span class="input-unit"><input id="prop-anchor-hook" type="number" min="20" step="any" value="${element.params.hookRadius || defaultHookRadius}"><em>mm</em></span>`)}
          ${this._field('Contratuerca', `<input id="prop-anchor-double" type="checkbox" ${element.params.doubleNut ? 'checked' : ''}>`)}
          ${this._field('Tuerca nivelación inf.', `<input id="prop-anchor-level" type="checkbox" ${element.params.levelingNut ? 'checked' : ''}>`)}
          ${this._field('Espesor placa + retacado', `<span class="input-unit"><input id="prop-anchor-gap" type="number" min="10" step="any" value="${element.params.groutGap || 25}"><em>mm</em></span>`)}
        ` : ''}
        <button id="btn-apply-fastener" class="prop-apply-btn">Aplicar ${isAnchor ? 'perno' : 'tornillo'}</button>`, !complete);
      if (complete) html += this._boltComponentsHtml(element);
      html += this._acc('Fabricación y montaje', this._fabricationStageHtml(element));
    } else if (element.type === 'weld') {
      const length = element.getLength?.() ?? element.pointA?.distanceTo?.(element.pointB) ?? 0;
      const status = element.getJointStatus?.();
      const state = {
        confirmed: element.params.fillet ? 'En ángulo · dos piezas' : 'A tope · dos piezas',
        changed: 'Piezas modificadas · recolocar',
        missing: 'Falta una pieza',
        legacy: 'Sin pareja comprobada',
      }[status] || 'Sin pareja comprobada';
      const sizeLabel = element.params.fillet ? 'Garganta a' : 'Tamaño gráfico';
      const size = (element.params.throat || element.params.radius || .005) * 1000;
      const stage = element.params.fabricationStage;
      html += this._acc('Cordón de soldadura', [
        this._value('Junta', state),
        this._value('Longitud', `${fmt(length * 1000, 1)} mm`),
        this._field(sizeLabel, `<span class="input-unit"><input id="prop-weld-size" type="number" step="any" min="0.5" required value="${size}"><em>mm</em></span>`),
        this._field('Ejecución', `<select id="prop-weld-stage"><option value="">Por definir</option><option value="shop" ${stage === 'shop' ? 'selected' : ''}>Taller</option><option value="field" ${stage === 'field' ? 'selected' : ''}>Obra</option></select>`),
        '<button type="button" class="prop-apply-btn" id="btn-apply-weld">Aplicar cordón</button>',
      ].join(''), true);
    }

    if (element.type !== 'weld') {
      const pos = element.getPosition();
      const rot = element.getRotation();
      html += this._acc('Posición y rotación', `
        <div class="coordinate-grid" title="Posición en milímetros">${['x','y','z'].map(axis => `<label><span>${axis.toUpperCase()}</span><input id="prop-p${axis}" type="number" step="0.01" value="${(pos[axis] * 1000).toFixed(2)}"></label>`).join('')}</div>
        <div class="coordinate-grid" title="Rotación en grados">${['x','y','z'].map(axis => `<label><span>Giro ${axis.toUpperCase()} °</span><input id="prop-r${axis}" type="number" step="any" value="${(rot[axis]*180/Math.PI).toFixed(1)}"></label>`).join('')}</div>
        <button id="btn-apply-transform" class="prop-apply-btn">Aplicar transformación</button>`, false);
    }
    html += this._acc('Acabado y color', `<div class="color-palette">${COLORS.map(item => `<button type="button" class="color-swatch${item === color ? ' active' : ''}" data-color="${item}" style="--swatch:${item}" title="${item}"></button>`).join('')}</div><div class="color-picker-row"><input id="color-picker-custom" type="color" value="${color}"><input id="color-hex-input" value="${color}"></div>`, false);
    html += `<div class="prop-actions-row"><button id="btn-duplicate-element">Duplicar</button><button id="btn-delete-element" class="danger">Eliminar</button></div>`;
    return html;
  }

  _fabricationStageHtml(element) {
    const stage = element.params.fabricationStage;
    return this._field('Ejecución', `<select id="prop-fab-stage"><option value="" ${!stage ? 'selected' : ''}>Automático (según rol)</option><option value="shop" ${stage === 'shop' ? 'selected' : ''}>Taller · armado/soldado</option><option value="field" ${stage === 'field' ? 'selected' : ''}>Obra · montaje/atornillado</option></select>`);
  }

  _plateDimensionField(label, id, meters) {
    const millimeters = Number((meters * 1000).toFixed(8));
    return this._field(label, `<span class="input-unit"><input id="${id}" type="number" min="0.1" step="any" value="${millimeters}"><em>mm</em></span>`);
  }

  _boltComponentsHtml(element) {
    const components = element.getEditableBoltComponents();
    const component = components.find(item => item.id === this._fastenerComponent) || components[0];
    this._fastenerComponent = component.id;
    const number = (id, value, min = '') => `<span class="input-unit"><input id="${id}" type="number" step="0.01" ${min !== '' ? `min="${min}"` : ''} value="${Number(value).toFixed(2)}"><em>mm</em></span>`;
    const gap = element.params.shankLength - component.y - component.thickness / 2;
    return this._acc('Componentes del tornillo completo', `
      ${this._field('Editar componente', `<select id="prop-fastener-component">${components.map(item => `<option value="${item.id}" ${item.id === component.id ? 'selected' : ''}>${item.label}</option>`).join('')}</select>`)}
      ${this._field('Pieza montada', `<input id="prop-component-enabled" type="checkbox" ${component.enabled ? 'checked' : ''}>`)}
      <div class="prop-actions-row"><button type="button" id="btn-remove-fastener-part" class="danger" ${!component.enabled?'disabled':''}>Eliminar pieza</button><button type="button" id="btn-restore-fastener-part" ${component.enabled?'disabled':''}>Reponer pieza</button></div>
      <p class="section-source-note" data-part-status>${esc(component.label)} · ${component.enabled?'presente en el conjunto':'eliminada del conjunto'}</p>
      ${this._field('Posición axial Y', number('prop-component-y', component.y))}
      ${component.kind==='bolt'?'':this._field('Distancia a cabeza', number('prop-component-gap', gap))}
      <div class="coordinate-grid fastener-offset-grid">
        <label><span>X</span><input id="prop-component-x" aria-label="Desplazamiento local X" type="number" step="0.01" value="${component.x}"></label>
        <label><span>Z</span><input id="prop-component-z" aria-label="Desplazamiento local Z" type="number" step="0.01" value="${component.z}"></label>
        <label><span>Giro °</span><input id="prop-component-rotation" aria-label="Giro del componente" type="number" step="0.01" value="${component.rotation}"></label>
      </div>
      <div class="coordinate-grid">
        <label><span>Giro X °</span><input id="prop-component-rx" type="number" step="0.01" value="${component.rx || 0}"></label>
        <label><span>Giro Z °</span><input id="prop-component-rz" type="number" step="0.01" value="${component.rz || 0}"></label>
      </div>
      ${this._field(component.kind==='bolt'?'Longitud vástago':component.kind === 'nut'  ? 'Altura tuerca' : 'Espesor arandela', number('prop-component-thickness', component.thickness, 0.1))}
      ${component.kind==='bolt'?'':component.kind === 'nut'
        ? this._field('Entre caras', number('prop-component-across', component.acrossFlats, 1))
        : `${this._field('Diámetro exterior', number('prop-component-outer', component.outerDiameter, 1))}${this._field('Diámetro interior', number('prop-component-inner', component.innerDiameter, 0.1))}`}
      <p class="section-source-note">Confirme cada valor al salir del campo o pulse Aplicar componente. Cotas locales en mm: Y mide el centro desde la punta; distancia a cabeza mide el hueco entre caras. El conjunto se selecciona y desplaza completo.</p>
      <p id="fastener-component-error" class="calculation-warning" role="alert" hidden></p>
      <button type="button" id="btn-apply-fastener-component" class="prop-apply-btn">Aplicar componente</button>
    `, true);
  }

  _endCutsHtml(element) {
    const p = element.params;
    const canCope = ['HEB', 'IPE', 'HEA', 'IPN', 'UPN'].includes(p.series);
    const num = (id, val, min = '', max = '', step = 'any') =>
      `<span class="input-unit"><input id="${id}" type="number" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''} step="${step}" value="${Number(val || 0)}"><em>${id.includes('miter') ? '°' : 'mm'}</em></span>`;
    return this._acc('Cortes de viga', `
      <button type="button" id="btn-open-beam-cut" class="prop-apply-btn">Cortar viga con vista previa</button>
      ${p.beamCuts?.length ? '<p class="section-source-note">Las propiedades de sección corresponden al perfil nominal. La masa refleja la geometría recortada.</p>' : ''}
      ${this._field('Inglete inicio', num('prop-miter-start', p.miterStartDeg, -60, 60, 1))}
      ${this._field('Inglete fin', num('prop-miter-end', p.miterEndDeg, -60, 60, 1))}
      ${this._field('Plano de corte', `<select id="prop-miter-axis"><option value="y" ${p.miterAxis !== 'x' ? 'selected' : ''}>Canto vertical (Y)</option><option value="x" ${p.miterAxis === 'x' ? 'selected' : ''}>Ancho horizontal (X)</option></select>`)}
      ${canCope ? `
        <div class="section-data-head">Cajeado ala superior · inicio / fin <span>mm</span></div>
        <div class="coordinate-grid">
          <label><span>L1</span><input id="prop-cope-st-l" type="number" min="0" step="1" value="${Number(p.copeStartTopL || 0)}" title="Longitud rebaje inicio (mm)"></label>
          <label><span>h1</span><input id="prop-cope-st-d" type="number" min="0" step="1" value="${Number(p.copeStartTopD || 0)}" title="Profundidad rebaje inicio (mm)"></label>
          <label><span>L2</span><input id="prop-cope-et-l" type="number" min="0" step="1" value="${Number(p.copeEndTopL || 0)}" title="Longitud rebaje fin (mm)"></label>
        </div>
        <div class="coordinate-grid">
          <label><span>h2</span><input id="prop-cope-et-d" type="number" min="0" step="1" value="${Number(p.copeEndTopD || 0)}" title="Profundidad rebaje fin (mm)"></label>
          <label><span>B1</span><input id="prop-cope-sb-l" type="number" min="0" step="1" value="${Number(p.copeStartBotL || 0)}" title="Longitud rebaje ala inf. inicio (mm)"></label>
          <label><span>d1</span><input id="prop-cope-sb-d" type="number" min="0" step="1" value="${Number(p.copeStartBotD || 0)}" title="Profundidad rebaje ala inf. inicio (mm)"></label>
        </div>
        <div class="coordinate-grid">
          <label><span>B2</span><input id="prop-cope-eb-l" type="number" min="0" step="1" value="${Number(p.copeEndBotL || 0)}" title="Longitud rebaje ala inf. fin (mm)"></label>
          <label><span>d2</span><input id="prop-cope-eb-d" type="number" min="0" step="1" value="${Number(p.copeEndBotD || 0)}" title="Profundidad rebaje ala inf. fin (mm)"></label>
        </div>
      ` : ''}
      <p class="section-source-note">Inglete (−60° a +60°) para diagonales y pares de cercha. Cajeado (L × h mm) para vigas secundarias enrasadas contra viga principal.</p>
      <button type="button" id="btn-apply-endcuts" class="prop-apply-btn">Aplicar cortes de extremo</button>`, false);
  }

  _axisPositionHtml(element) {
    const center = element.getInertiaPoint();
    const profiles = this.getProfiles().filter(profile => profile.id !== element.id);
    const anchors = selected => ['start','center','end'].map(at => `<option value="${at}" ${at === selected ? 'selected' : ''}>${{start:'Inicio',center:'Centro',end:'Fin'}[at]}</option>`).join('');
    return this._acc('Encaje por centro y ejes · 0,01 mm', `
      ${this._field('Punto C de esta pieza', `<select id="prop-axis-source">${anchors('center')}</select>`)}
      <div class="section-data-head">Coordenadas globales de C <span>mm</span></div>
      <div class="coordinate-grid">${['x','y','z'].map(axis => `<label><span>C${axis.toUpperCase()}</span><input id="prop-c${axis}" type="number" step="0.01" value="${(center[axis]*1000).toFixed(2)}"></label>`).join('')}</div>
      <button type="button" id="btn-apply-centroid" class="prop-apply-btn">Situar centro C</button>
      ${this._field('Perfil de referencia', `<select id="prop-axis-reference"><option value="">Seleccione un perfil</option>${profiles.map(profile => `<option value="${esc(profile.id)}">${esc(profile.designation)} · ${esc(profile.id)}</option>`).join('')}</select>`)}
      ${this._field('Punto C de referencia', `<select id="prop-axis-target">${anchors('center')}</select>`)}
      <div class="section-data-head">Separación global X / Y / Z <span>mm</span></div>
      <div class="coordinate-grid">${['x','y','z'].map(axis => `<label><span>${axis.toUpperCase()}</span><input id="prop-axis-gap-${axis}" type="number" step="0.01" value="0"></label>`).join('')}</div>
      <button type="button" id="btn-align-inertia" class="prop-apply-btn" disabled>Encajar centros C</button>`, false);
  }

  _selectionHtml() {
    return `${this._acc('Desplazar conjunto · milímetros', `<div class="coordinate-grid">${['x','y','z'].map(axis=>`<label><span>Δ${axis.toUpperCase()}</span><input id="prop-group-${axis}" type="number" step="0.01" value="0"></label>`).join('')}</div><button type="button" id="btn-move-selection" class="prop-apply-btn">Mover conjunto</button><p class="section-source-note">El desplazamiento se aplica por igual a todas las piezas y conserva el montaje. Clic normal para editar una pieza.</p>`, true)}
      <div class="prop-actions-row"><button id="btn-duplicate-element">Duplicar selección</button><button id="btn-delete-element" class="danger">Eliminar selección</button></div>`;
  }

  _voidHtml(element) {
    const layout = element.voidLayout;
    const field = (label, id, value, min = .01) => this._field(label,
      `<span class="input-unit"><input id="${id}" type="number" min="${min}" step="0.01" value="${value}"><em>mm</em></span>`);
    return this._acc('Viga VOID · huecos hexagonales', `
      ${field('Altura total', 'prop-void-height', layout.h)}
      ${field('Altura del hueco', 'prop-void-opening-height', layout.openingHeight)}
      ${field('Longitud del hueco', 'prop-void-opening-width', layout.openingWidth)}
      ${field('Paso entre centros', 'prop-void-pitch', layout.pitch)}
      ${field('Extremo macizo mínimo', 'prop-void-end-margin', layout.endMargin, 0)}
      ${this._field('Alvéolos cegados (cada extremo)', `<input id="prop-void-blind-ends" type="number" min="0" max="6" step="1" value="${layout.blindEndCount || 0}">`)}
      ${this._value('Huecos abiertos / cegados', `${layout.count} / ${layout.blindIndices?.length || 0}`)}
      ${this._value('Extremos macizos reales', `${fmt(layout.actualEndMargin)} mm`)}
      <p class="section-source-note">Alas y radios del IPE original. En apoyos y cargas puntuales (Nudos 12–15) los alvéolos extremos deben cegarse con chapa del mismo espesor que el alma.</p>
      <button type="button" id="btn-apply-void" class="prop-apply-btn">Aplicar geometría VOID</button>`, true);
  }

  _concreteFieldsHtml(element) {
    const kind = element.params.concreteKind === 'footing' ? 'footing' : 'column';
    const num = (id, val, min = 0) => `<span class="input-unit"><input id="${id}" type="number" min="${min}" step="any" value="${(Number(val) * 1000).toFixed(0)}"><em>mm</em></span>`;
    return this._acc(kind === 'footing' ? 'Zapata aislada H.A. · retacado y HL' : 'Soporte de Hormigón Armado', `
      ${this._field('Elemento H.A.', `<select id="prop-conc-kind"><option value="column" ${kind === 'column' ? 'selected' : ''}>Soporte / pilar H.A.</option><option value="footing" ${kind === 'footing' ? 'selected' : ''}>Zapata aislada + HL + retacado</option></select>`)}
      ${this._field('Ancho X', num('prop-conc-w', element.params.width || (kind === 'footing' ? 1.2 : 0.45), 100))}
      ${this._field('Fondo Z', num('prop-conc-d', element.params.depth || element.params.width || (kind === 'footing' ? 1.2 : 0.45), 100))}
      ${this._field('Altura Y', num('prop-conc-h', element.params.height || (kind === 'footing' ? 0.5 : 1.2), 100))}
      ${kind === 'footing' ? this._field('Hormigón limpieza HL', num('prop-conc-hl', element.params.blindingThickness ?? 0.1, 0)) : ''}
      ${this._field('Mortero retacado', num('prop-conc-grout', element.params.groutThickness ?? (kind === 'footing' ? 0.04 : 0), 0))}
      <p class="section-source-note">Práctica UPV: Soporte H.A. 450×450 (Nudos 1, 5) o 400×400 (Nudos 10, 17). Zapatas: HL ≥ 100 mm y mortero de retacado 30–50 mm.</p>
      <button type="button" id="btn-apply-concrete" class="prop-apply-btn">Aplicar elemento H.A.</button>`, true);
  }

  _rockerPinFieldsHtml(element) {
    const shape = element.params.pinShape === 'round' ? 'round' : 'square';
    const num = (id, val, min = 5) => `<span class="input-unit"><input id="${id}" type="number" min="${min}" step="any" value="${(Number(val) * 1000).toFixed(1)}"><em>mm</em></span>`;
    return this._acc('Apoyo articulado · cuadradillo / redondo', `
      ${this._field('Sección barra', `<select id="prop-pin-shape"><option value="square" ${shape === 'square' ? 'selected' : ''}>Cuadradillo macizo</option><option value="round" ${shape === 'round' ? 'selected' : ''}>Redondo macizo</option></select>`)}
      ${this._field(shape === 'round' ? 'Diámetro Ø' : 'Ancho / lado', num('prop-pin-w', element.params.width || 0.04, 15))}
      ${this._field('Longitud (> ala viga)', num('prop-pin-l', element.params.height || 0.26, 50))}
      ${shape === 'square' ? this._field('Altura barra', num('prop-pin-h', element.params.thickness || element.params.width || 0.04, 15)) : ''}
      ${this._field('Chapa de asiento', `<input id="prop-pin-seat" type="checkbox" ${element.params.seatPlate !== false ? 'checked' : ''}>`)}
      ${this._field('Espesor chapa asiento', num('prop-pin-seatt', element.params.seatThickness || 0.015, 6))}
      <p class="section-source-note">PPTX diap. 19 y 23 / Nudos 6, 7, 14, 17: cuadradillo o redondo de 40 mm y longitud superior al ala de la viga continua para permitir el giro.</p>
      <button type="button" id="btn-apply-rocker" class="prop-apply-btn">Aplicar apoyo</button>`, true);
  }

  _analysisHtml(element) {
    if (element.type !== 'profile') return `<div class="inspector-empty-pane"><i class="fa-solid fa-calculator"></i><b>Seleccione una barra o perfil</b><span>Para tornillos, placas y soldaduras use la pestaña Unión.</span></div>`;
    const input = element.analysisInput || {};
    return `
      <div class="calculation-intro"><span class="eyebrow">NIVEL 1 · BARRA</span><h3>Comprobación ELU / ELS</h3><p>Introduzca las solicitaciones de cálculo. Las fórmulas y las hipótesis quedarán trazadas en la memoria.</p></div>
      ${this._acc('Solicitaciones', `
        ${this._field('N<sub>Ed</sub> (+ comp.)', `<span class="input-unit"><input id="calc-ned" type="number" step="1" value="${input.NEd ?? 0}"><em>kN</em></span>`)}
        ${this._field('V<sub>Ed</sub>', `<span class="input-unit"><input id="calc-ved" type="number" step="1" value="${input.VEd ?? 0}"><em>kN</em></span>`)}
        ${this._field('M<sub>y,Ed</sub>', `<span class="input-unit"><input id="calc-myed" type="number" step="1" value="${input.MyEd ?? input.MEd ?? 0}"><em>kNm</em></span>`)}
        ${this._field('M<sub>z,Ed</sub>', `<span class="input-unit"><input id="calc-mzed" type="number" step="1" value="${input.MzEd ?? 0}"><em>kNm</em></span>`)}
        ${this._field('L<sub>cr,y</sub>', `<span class="input-unit"><input id="calc-lcry" type="number" step="1" value="${Math.round((input.LcrY ?? element.params.length) * 1000)}"><em>mm</em></span>`)}
        ${this._field('L<sub>cr,z</sub>', `<span class="input-unit"><input id="calc-lcrz" type="number" step="1" value="${Math.round((input.LcrZ ?? element.params.length) * 1000)}"><em>mm</em></span>`)}
        ${this._field('Límite flecha', `<select id="calc-deflection-limit">${[300,250,400,500].map(value => `<option value="${value}" ${Number(input.deflectionLimit ?? 300) === value ? 'selected' : ''}>L/${value}</option>`).join('')}</select>`)}
        ${this._field('Carga ELS q', `<span class="input-unit"><input id="calc-service-load" type="number" min="0" step="0.1" value="${input.serviceLoad ?? ''}" placeholder="opcional"><em>kN/m</em></span>`)}
        ${this._field('Flecha δEd', `<span class="input-unit"><input id="calc-delta-ed" type="number" min="0" step="0.1" value="${input.deltaEdMm ?? ''}" placeholder="alternativa"><em>mm</em></span>`)}
        <button id="btn-run-member-check" class="calculation-run"><i class="fa-solid fa-play"></i> Calcular y comprobar</button>`, true)}
      ${this._resultsHtml(element.analysisResults)}`;
  }

  _connectionHtml(element) {
    const input = element.connectionInput || {};
    if (element.type === 'weld') return `
      <div class="calculation-intro"><span class="eyebrow">NIVEL 2 · SOLDADURA</span><h3>Cordón · Código Estructural · Anejo 26</h3></div>
      ${this._acc('Datos del cordón', `
        ${this._field('F<sub>Ed</sub>', `<span class="input-unit"><input id="weld-fed" type="number" min="0" step="any" value="${input.FEd ?? ''}"><em>kN</em></span>`)}
        ${this._value('Garganta modelada', `${fmt((element.params.throat ?? element.params.radius ?? 0) * 1000,1)} mm`)}
        ${this._field('Longitud eficaz', `<span class="input-unit"><input id="weld-length" type="number" min="0.1" step="any" value="${input.lengthMm ?? ''}"><em>mm</em></span>`)}
        <button id="btn-run-weld-check" class="calculation-run">Comprobar soldadura</button>`, true)}${this._resultsHtml(element.analysisResults)}`;

    if (element.type === 'plate' || element.type === 'fastener') {
      const group = element.params.boltGroup || {};
      return `<div class="calculation-intro"><span class="eyebrow">NIVEL 2 · UNIÓN</span><h3>Grupo de tornillos</h3><p>${group.rows ? `Matriz ${group.rows}×${group.cols} · ${group.metric}` : 'Seleccione una placa con matriz o un tornillo.'}</p></div>
        ${this._acc('Acciones transferidas', `
          ${this._field('N<sub>Ed</sub>', `<span class="input-unit"><input id="bolt-ned" type="number" value="${input.NEd ?? 0}"><em>kN</em></span>`)}
          ${this._field('V<sub>Ed</sub>', `<span class="input-unit"><input id="bolt-ved" type="number" value="${input.VEd ?? 0}"><em>kN</em></span>`)}
          ${this._field('M<sub>Ed</sub>', `<span class="input-unit"><input id="bolt-med" type="number" value="${input.MEd ?? 0}"><em>kNm</em></span>`)}
          ${this._field('Espesor chapa', `<span class="input-unit"><input id="bolt-plate-t" type="number" value="${input.plateThicknessMm ?? ((element.params.thickness || .02)*1000)}"><em>mm</em></span>`)}
          <button id="btn-run-bolt-check" class="calculation-run">Comprobar Fv,Rd · Fb,Rd · Ft,Rd</button>`, true)}${this._resultsHtml(element.analysisResults)}
          ${element.params.assemblyId ? '<button id="btn-explode-assembly" class="secondary-wide">Vista explosionada 3D</button>' : ''}`;
    }
    return `<div class="inspector-empty-pane"><i class="fa-solid fa-link"></i><b>Transferencia automática de esfuerzos</b><span>Seleccione una placa, tornillo o soldadura perteneciente a una unión.</span>${element.params.assemblyId ? '<button id="btn-explode-assembly" class="secondary-wide">Vista explosionada 3D</button>' : ''}</div>`;
  }

  _resultsHtml(result) {
    if (!result) return `<div class="not-checked-card"><i class="fa-solid fa-circle-info"></i><div><b>Sin verificar</b><span>Ejecute el cálculo para obtener resistencias, esbeltez, coeficientes y ratios.</span></div></div>`;
    const checks = Array.isArray(result.checks) ? result.checks : [];
    const hasRatio = result.status !== 'NOT_CHECKED' && result.ratio != null && Number.isFinite(Number(result.ratio));
    return `<div class="result-summary ${result.status || 'NOT_CHECKED'}"><div class="result-gauge" style="--ratio:${hasRatio ? Math.min(1.25, Number(result.ratio)) : 0}"><b>${hasRatio ? `${fmt(Number(result.ratio)*100,0)}%` : '—'}</b><span>η</span></div><div><span>COMPROBACIÓN PARCIAL</span><h3>${STATUS_LABEL[result.status] || result.status}</h3><small>${esc(result.governing || 'Comprobación automática')}</small></div></div>
      <div class="check-list">${checks.map(check => `<div class="check-row ${check.status || 'NOT_CHECKED'}"><span class="check-dot"></span><div><b>${esc(check.label || check.id)}</b><small>${fmt(check.demand)} / ${fmt(check.resistance)} ${esc(check.unit || '')}</small></div><em>${Number.isFinite(Number(check.ratio)) ? fmt(check.ratio,3) : '—'}</em></div>`).join('')}</div>
      ${result.slenderness ? this._acc('Pandeo y esbeltez', `${this._value('λ̄y / λ̄z', `${fmt(result.slenderness.y,3)} / ${fmt(result.slenderness.z,3)}`)}${this._value('χy / χz', `${fmt(result.reduction?.y,3)} / ${fmt(result.reduction?.z,3)}`)}`, false) : ''}
      ${(result.warnings || []).map(warning => `<div class="calculation-warning">${esc(warning)}</div>`).join('')}`;
  }

  _wireEvents(element) {
    this.panel.querySelector('#btn-apply-weld')?.addEventListener('click', () => {
      const size = this.panel.querySelector('#prop-weld-size');
      if (!size.reportValidity()) return;
      if (element.setSpecification(Number(size.value) / 1000, this._valueOf('prop-weld-stage'))) {
        this.onPropertyChange?.(element);
        this.update(element);
      }
    });
    if (element.type === 'profile' && this.panel.querySelector('#prop-axis-source')) {
      this.panel.querySelector('#prop-axis-source').addEventListener('change', () => {
        const center = element.getInertiaPoint(this._valueOf('prop-axis-source'));
        for (const axis of ['x','y','z']) this.panel.querySelector(`#prop-c${axis}`).value = (center[axis] * 1000).toFixed(2);
      });
      this.panel.querySelector('#prop-axis-reference').addEventListener('change', event => { this.panel.querySelector('#btn-align-inertia').disabled = !event.target.value; });
      this.panel.querySelector('#btn-apply-centroid').addEventListener('click', () => {
        const center = element.getInertiaPoint(this._valueOf('prop-axis-source'));
        const target = center.clone();
        for (const axis of ['x','y','z']) target[axis] = this._numberOf(`prop-c${axis}`, center[axis] * 1000) / 1000;
        element.positionInertiaPoint(target, this._valueOf('prop-axis-source'));
        this.onPropertyChange?.(element); this.update(element);
      });
      this.panel.querySelector('#btn-align-inertia').addEventListener('click', () => {
        this.onAxisAlign?.(element, this._valueOf('prop-axis-reference'), this._valueOf('prop-axis-source'), this._valueOf('prop-axis-target'), ['x','y','z'].map(axis => this._numberOf(`prop-axis-gap-${axis}`, 0) / 1000));
        this.update(element);
      });
    }
    this.panel.querySelector('#prop-series')?.addEventListener('change', event => {
      const select = this.panel.querySelector('#prop-size');
      if (select) select.innerHTML = getSizes(event.target.value).map(item => `<option>${item}</option>`).join('');
    });
    this.panel.querySelector('#prop-fab-stage')?.addEventListener('change', event => {
      element.params.fabricationStage = event.target.value || undefined;
      if (!event.target.value) delete element.params.fabricationStage;
      element._applyUserData?.();
      this.onPropertyChange?.(element);
    });
    this.panel.querySelector('#btn-open-beam-cut')?.addEventListener('click', () => this.onCutProfile?.(element));
    this.panel.querySelector('#btn-apply-endcuts')?.addEventListener('click', () => {
      element.update({
        miterStartDeg: Math.max(-60, Math.min(60, this._numberOf('prop-miter-start', 0))),
        miterEndDeg: Math.max(-60, Math.min(60, this._numberOf('prop-miter-end', 0))),
        miterAxis: this._valueOf('prop-miter-axis') === 'x' ? 'x' : 'y',
        copeStartTopL: Math.max(0, this._numberOf('prop-cope-st-l', 0)),
        copeStartTopD: Math.max(0, this._numberOf('prop-cope-st-d', 0)),
        copeEndTopL: Math.max(0, this._numberOf('prop-cope-et-l', 0)),
        copeEndTopD: Math.max(0, this._numberOf('prop-cope-et-d', 0)),
        copeStartBotL: Math.max(0, this._numberOf('prop-cope-sb-l', 0)),
        copeStartBotD: Math.max(0, this._numberOf('prop-cope-sb-d', 0)),
        copeEndBotL: Math.max(0, this._numberOf('prop-cope-eb-l', 0)),
        copeEndBotD: Math.max(0, this._numberOf('prop-cope-eb-d', 0)),
      });
      this.onPropertyChange?.(element, { rebuild: true });
      this.update(element);
    });
    this.panel.querySelector('#btn-apply-profile')?.addEventListener('click', () => {
      element.steelGrade = this.panel.querySelector('#prop-steel-grade')?.value || element.steelGrade;
      const next = { ...element.params, series: this._valueOf('prop-series'), size: this._valueOf('prop-size'), length: this._numberOf('prop-length', element.params.length * 1000) / 1000, orientation: this._valueOf('prop-orientation'), sectionRotation: this._numberOf('prop-roll', 0), insertionPoint: this._valueOf('prop-insertion') };
      // Changing the source IPE generates proportionate openings for that size.
      if (next.series !== element.params.series || next.size !== element.params.size) {
        for (const key of ['voidHeight','voidOpeningHeight','voidOpeningWidth','voidPitch','voidEndMargin']) delete next[key];
        for (const key of ['voidHeight','voidOpeningHeight','voidOpeningWidth','voidPitch','voidEndMargin']) delete element.params[key];
      }
      element.update(next);
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#btn-apply-void')?.addEventListener('click', () => {
      const inputs = [...this.panel.querySelectorAll('input[id^="prop-void-"]')];
      if (inputs.some(input => !input.reportValidity())) return;
      element.update({ voidHeight: this._numberOf('prop-void-height', element.voidLayout.h),
        voidOpeningHeight: this._numberOf('prop-void-opening-height', element.voidLayout.openingHeight),
        voidOpeningWidth: this._numberOf('prop-void-opening-width', element.voidLayout.openingWidth),
        voidPitch: this._numberOf('prop-void-pitch', element.voidLayout.pitch),
        voidEndMargin: this._numberOf('prop-void-end-margin', element.voidLayout.endMargin),
        voidBlindEnds: Math.max(0, Math.floor(this._numberOf('prop-void-blind-ends', 0))) });
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#prop-concrete-grade')?.addEventListener('change', event => {
      element.update({ concreteGrade: event.target.value });
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#btn-apply-concrete')?.addEventListener('click', () => {
      const kind = this._valueOf('prop-conc-kind') || 'column';
      element.update({
        concreteKind: kind,
        width: Math.max(0.1, this._numberOf('prop-conc-w', 450) / 1000),
        depth: Math.max(0.1, this._numberOf('prop-conc-d', 450) / 1000),
        height: Math.max(0.1, this._numberOf('prop-conc-h', 1200) / 1000),
        blindingThickness: kind === 'footing' ? Math.max(0, this._numberOf('prop-conc-hl', 100) / 1000) : 0,
        groutThickness: Math.max(0, this._numberOf('prop-conc-grout', 0) / 1000),
      });
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#btn-apply-rocker')?.addEventListener('click', () => {
      const shape = this._valueOf('prop-pin-shape') || 'square';
      const w = Math.max(0.015, this._numberOf('prop-pin-w', 40) / 1000);
      element.update({
        pinShape: shape,
        width: w,
        height: Math.max(0.05, this._numberOf('prop-pin-l', 260) / 1000),
        thickness: shape === 'round' ? w : Math.max(0.015, this._numberOf('prop-pin-h', w * 1000) / 1000),
        seatPlate: this.panel.querySelector('#prop-pin-seat')?.checked !== false,
        seatThickness: Math.max(0.006, this._numberOf('prop-pin-seatt', 15) / 1000),
      });
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#btn-apply-plate')?.addEventListener('click', () => {
      const fields = ['prop-width', 'prop-height', 'prop-thickness', 'prop-bracket-depth', 'prop-stiffener-snipe', 'prop-sa-depth', 'prop-sa-slot-l', 'prop-sa-slot-d', 'prop-sa-slot-c', 'prop-sa-hole-d', 'prop-sa-hole-c']
        .map(id => this.panel.querySelector(`#${id}`)).filter(Boolean);
      if (fields.some(input => !input.value || !input.reportValidity())) return;
      if (element.params.subtype === 'support-bracket') element.params.legDepth = this._numberOf('prop-bracket-depth', element.params.width*650)/1000;
      if (element.params.subtype === 'stiffener') element.params.snipeMm = Math.max(0, this._numberOf('prop-stiffener-snipe', 0));
      if (element.params.subtype === 'slotted-angle') {
        const sa = id => this._numberOf(id, 0) / 1000;
        Object.assign(element.params, { legDepth: sa('prop-sa-depth'), slotLength: sa('prop-sa-slot-l'), slotDiameter: sa('prop-sa-slot-d'),
          slotCenter: sa('prop-sa-slot-c'), holeDiameter: sa('prop-sa-hole-d'), holeCenter: sa('prop-sa-hole-c') });
      }
      element.update({ ...element.params, width: this._numberOf('prop-width', element.params.width * 1000) / 1000, height: this._numberOf('prop-height', element.params.height * 1000) / 1000, thickness: this._numberOf('prop-thickness', element.params.thickness * 1000) / 1000 });
      this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#btn-edit-plate-contour')?.addEventListener('click', () => this.onEditPlateContour?.(element));
    this.panel.querySelector('#btn-add-plate-hole')?.addEventListener('click',()=>{
      this.panel.querySelector('#plate-hole-list').insertAdjacentHTML('beforeend',this._plateHoleRow());
    });
    this.panel.querySelector('#btn-add-plate-slot')?.addEventListener('click',()=>{
      this.panel.querySelector('#plate-hole-list').insertAdjacentHTML('beforeend',this._plateHoleRow({ slotLength: 0.036 }));
    });
    this.panel.querySelector('#plate-hole-list')?.addEventListener('click',event=>{
      event.target.closest('[data-remove-plate-hole]')?.closest('.plate-hole-row').remove();
    });
    this.panel.querySelector('#btn-apply-plate-holes')?.addEventListener('click',()=>{
      const list=this.panel.querySelector('#plate-hole-list');
      if([...list.querySelectorAll('input')].some(input=>!input.value.trim()||!input.reportValidity()))return;
      const holes = [...list.querySelectorAll('.plate-hole-row')].map(row => {
        const hole = {
          x: Number(row.querySelector('[data-hole-u]').value) / 1000,
          y: Number(row.querySelector('[data-hole-v]').value) / 1000,
          diameter: Number(row.querySelector('[data-hole-d]').value) / 1000,
        };
        if (row.querySelector('[data-slot-length]')) {
          hole.slotLength = Number(row.querySelector('[data-slot-length]').value) / 1000;
          hole.angle = Number(row.querySelector('[data-slot-angle]').value);
        }
        return hole;
      });
      const error=this.panel.querySelector('#plate-hole-error');
      if (holes.some(hole => hole.slotLength != null && hole.slotLength <= hole.diameter)) {
        error.hidden = false; error.textContent = 'La longitud total de una ranura debe superar su ancho.'; return;
      }
      const allHoles = [...(element.params.holes || []).filter(hole => hole.points?.length), ...holes];
      if (!plateHolesFit(allHoles, element.getFaceOutline(), element.getHoleBevelClearance())) {
        error.hidden = false; error.textContent = 'Revise la separación de los huecos al contorno, al bisel y entre sí.'; return;
      }
      element.update({ holes: allHoles });
      element.analysisResults = null;
      this.onPropertyChange?.(element,{rebuild:true});this.update(element);
    });
    this.panel.querySelector('#btn-apply-fastener')?.addEventListener('click', () => {
      if (!this.panel.querySelector('#prop-shank').reportValidity()) return;
      if (element.params.metric !== this._valueOf('prop-metric')) {
        element.params.components = Object.fromEntries(Object.entries(element.params.components || {}).map(([id, values]) =>
          [id, Object.fromEntries(Object.entries(values).filter(([key]) => !['thickness','acrossFlats','innerDiameter','outerDiameter'].includes(key)))]));
      }
      element.params.metric = this._valueOf('prop-metric'); element.params.boltClass = this._valueOf('prop-bolt-class'); element.params.shankLength = this._numberOf('prop-shank', 60);
      if (element.params.subtype === 'anchor') {
        element.params.anchorShape = this._valueOf('prop-anchor-shape') || 'J';
        element.params.projection = Math.max(20, this._numberOf('prop-anchor-proj', 80));
        const defaultHookRadius = Math.max(3 * (Number(element._metricData?.().d) || 16), 45);
        element.params.hookRadius = Math.max(20, this._numberOf('prop-anchor-hook', defaultHookRadius));
        element.params.doubleNut = Boolean(this.panel.querySelector('#prop-anchor-double')?.checked);
        element.params.levelingNut = Boolean(this.panel.querySelector('#prop-anchor-level')?.checked);
        element.params.groutGap = Math.max(10, this._numberOf('prop-anchor-gap', 25));
      }
      element.update(element.params); this.onPropertyChange?.(element, { rebuild: true }); this.update(element);
    });
    this.panel.querySelector('#prop-fastener-component')?.addEventListener('change', event => {
      this._fastenerComponent = event.target.value; this.update(element);
    });
    const updateComponentGap = () => {
      const gap = this.panel.querySelector('#prop-component-gap');
      if (gap) gap.value = (element.params.shankLength - this._numberOf('prop-component-y') - this._numberOf('prop-component-thickness') / 2).toFixed(2);
    };
    this.panel.querySelector('#prop-component-y')?.addEventListener('input', updateComponentGap);
    this.panel.querySelector('#prop-component-thickness')?.addEventListener('input', updateComponentGap);
    this.panel.querySelector('#prop-component-gap')?.addEventListener('input', () => {
      this.panel.querySelector('#prop-component-y').value = (element.params.shankLength - this._numberOf('prop-component-gap') - this._numberOf('prop-component-thickness') / 2).toFixed(2);
    });
    const applyComponent = event => {
      const inputs = [...this.panel.querySelectorAll('input[id^="prop-component-"][type="number"]')];
      if (inputs.some(input => !input.value.trim() || !input.validity.valid)) {
        if(event?.type==='click')inputs.find(input=>!input.validity.valid)?.reportValidity();
        return;
      }
      const component = element.getEditableBoltComponents().find(item => item.id === this._fastenerComponent);
      const values = { x: this._numberOf('prop-component-x'), y: this._numberOf('prop-component-y'),
        z: this._numberOf('prop-component-z'), rotation: this._numberOf('prop-component-rotation'), rx:this._numberOf('prop-component-rx'), rz:this._numberOf('prop-component-rz'),
        thickness: this._numberOf('prop-component-thickness'), enabled: this.panel.querySelector('#prop-component-enabled').checked };
      if (component.kind === 'nut') values.acrossFlats = this._numberOf('prop-component-across');
      else if(component.kind==='washer') { values.outerDiameter = this._numberOf('prop-component-outer'); values.innerDiameter = this._numberOf('prop-component-inner'); }
      const diameter = element._metricData().d;
      const error = this.panel.querySelector('#fastener-component-error');
      if (component.kind === 'washer' && (values.innerDiameter < diameter || values.outerDiameter <= values.innerDiameter)) {
        error.hidden = false; error.textContent = 'El agujero debe admitir el vástago y ser menor que el diámetro exterior.'; return;
      }
      if (component.kind === 'nut' && values.acrossFlats <= diameter * 1.1) {
        error.hidden = false; error.textContent = 'La anchura de la tuerca debe superar el diámetro de su agujero.'; return;
      }
      element.updateBoltComponent(component.id, values);
      error.hidden = true;
      this.panel.querySelector('#btn-remove-fastener-part').disabled=!values.enabled;
      this.panel.querySelector('#btn-restore-fastener-part').disabled=values.enabled;
      this.panel.querySelector('[data-part-status]').textContent=`${component.label} · ${values.enabled?'presente en el conjunto':'eliminada del conjunto'}`;
      if(component.kind==='bolt')this.panel.querySelector('#prop-shank').value=element.params.shankLength;
      this.onPropertyChange?.(element, { componentEdit: true });
    };
    this.panel.querySelector('#btn-apply-fastener-component')?.addEventListener('click', applyComponent);
    const togglePart=enabled=>{
      element.updateBoltComponent(this._fastenerComponent,{enabled,removed:!enabled});
      this.onPropertyChange?.(element,{componentEdit:true});this.update(element);
    };
    this.panel.querySelector('#btn-remove-fastener-part')?.addEventListener('click',()=>togglePart(false));
    this.panel.querySelector('#btn-restore-fastener-part')?.addEventListener('click',()=>togglePart(true));
    this.panel.querySelectorAll('input[id^="prop-component-"]').forEach(input => {
      // Commit a complete value on blur/Enter, rather than rebuilding the
      // assembly and adding undo records for every intermediate keystroke.
      input.addEventListener('change', applyComponent);
    });
    this.panel.querySelector('#prop-steel-grade')?.addEventListener('change', event => {
      if (element.type === 'plate') element.setSteelGrade(event.target.value);
      else {
        element.steelGrade = event.target.value;
        if (element.type === 'profile') element.update(element.params);
      }
      element.analysisResults = null;
      this.onPropertyChange?.(element, { rebuild: element.type === 'profile' }); this.update(element);
    });
    this.panel.querySelector('#btn-apply-transform')?.addEventListener('click', () => {
      element.setPosition(this._numberOf('prop-px',0) / 1000, this._numberOf('prop-py',0) / 1000, this._numberOf('prop-pz',0) / 1000);
      element.setRotation(this._numberOf('prop-rx',0), this._numberOf('prop-ry',0), this._numberOf('prop-rz',0));
      element.mesh.updateMatrixWorld(true); this.onPropertyChange?.(element); this.update(element);
    });
    const applyColor = value => { const next = hex(value, hex(element.color)); element.setColor(next); this.onColorChange?.(element,next); this.update(element); };
    this.panel.querySelectorAll('[data-color]').forEach(button => button.addEventListener('click', () => applyColor(button.dataset.color)));
    this.panel.querySelector('#color-picker-custom')?.addEventListener('change', event => applyColor(event.target.value));
    this.panel.querySelector('#color-hex-input')?.addEventListener('change', event => applyColor(event.target.value));
    this.panel.querySelector('#btn-delete-element')?.addEventListener('click', () => this.onDelete?.(element));
    this.panel.querySelector('#btn-move-selection')?.addEventListener('click', () => {
      this.onSelectionMove?.(['x','y','z'].map(axis=>this._numberOf(`prop-group-${axis}`,0)/1000));
      this.update(this.currentElement);
    });
    this.panel.querySelector('#btn-duplicate-element')?.addEventListener('click', () => this.onDuplicate?.(element));
    this.panel.querySelector('#btn-explode-assembly')?.addEventListener('click', () => this.onExplode?.(element));
    this.panel.querySelector('#btn-run-member-check')?.addEventListener('click', () => this.onCalculate?.(element, 'member', {
      NEd: this._numberOf('calc-ned',0), VEd: this._numberOf('calc-ved',0), MyEd: this._numberOf('calc-myed',0), MzEd: this._numberOf('calc-mzed',0),
      LcrY: this._numberOf('calc-lcry',element.params.length * 1000) / 1000, LcrZ: this._numberOf('calc-lcrz',element.params.length * 1000) / 1000, deflectionLimit: this._numberOf('calc-deflection-limit',300),
      serviceLoad: this._optionalNumberOf('calc-service-load'), deltaEdMm: this._optionalNumberOf('calc-delta-ed'), standard: this._valueOf('prop-standard') || 'CODIGO',
    }));
    this.panel.querySelector('#btn-run-bolt-check')?.addEventListener('click', () => this.onCalculate?.(element, 'bolt', {
      NEd: this._numberOf('bolt-ned',0), VEd: this._numberOf('bolt-ved',0), MEd: this._numberOf('bolt-med',0), plateThicknessMm: this._numberOf('bolt-plate-t',20), standard: this._valueOf('prop-standard') || 'CODIGO',
    }));
    this.panel.querySelector('#btn-run-weld-check')?.addEventListener('click', () => this.onCalculate?.(element, 'weld', {
      FEd: this._optionalNumberOf('weld-fed'), lengthMm: this._optionalNumberOf('weld-length'), standard: this._valueOf('prop-standard') || 'CODIGO',
    }));
  }

  updateCoords(element) {
    if (!element) return;
    const p = element.getPosition();
    ['x','y','z'].forEach((axis,index) => { const input = this.panel.querySelector(`#prop-p${axis}`); if (input) input.value = ([p.x,p.y,p.z][index] * 1000).toFixed(2); });
    if (element.getInertiaPoint) {
      const center = element.getInertiaPoint(this._valueOf('prop-axis-source'));
      for (const axis of ['x','y','z']) { const input = this.panel.querySelector(`#prop-c${axis}`); if (input) input.value = (center[axis] * 1000).toFixed(2); }
    }
  }

  _valueOf(id) { return this.panel.querySelector(`#${id}`)?.value; }
  _slottedAngleFields(element) {
    const l = element.getSlottedAngleLayout();
    const num = (id, value, label, min = 1) => this._field(label, `<span class="input-unit"><input id="${id}" type="number" min="${min}" step="any" value="${(value * 1000).toFixed(1)}"><em>mm</em></span>`);
    return `<p class="prop-component-help">Ancho = ala con ranura (horizontal). Alto = longitud de la pieza. Fondo = ala vertical con taladro. Los centros se miden desde la cara exterior del talón.</p>`
      + num('prop-sa-depth', l.depth, 'Fondo ala vertical')
      + num('prop-sa-slot-l', l.slotL, 'Ranura · longitud total')
      + num('prop-sa-slot-d', l.slotD, 'Ranura · ancho')
      + num('prop-sa-slot-c', l.slotC, 'Ranura · centro')
      + num('prop-sa-hole-d', l.holeD, 'Taladro · Ø')
      + num('prop-sa-hole-c', l.holeC, 'Taladro · centro');
  }

  _plateHoleRow(hole={}) {
    const slot = hole.slotLength > 0;
    return `<div class="plate-hole-row">
      <label>U (mm)<input type="number" data-hole-u aria-label="Centro U del hueco" step="0.01" value="${Number(hole.x || 0) * 1000}"></label>
      <label>V (mm)<input type="number" data-hole-v aria-label="Centro V del hueco" step="0.01" value="${Number(hole.y || 0) * 1000}"></label>
      <label>${slot ? 'Ancho' : 'Ø (mm)'}<input type="number" data-hole-d aria-label="${slot ? 'Ancho de la ranura' : 'Diámetro del taladro'}" min="0.1" step="0.01" value="${Number(hole.diameter || Number(hole.radius || 0) * 2 || .018) * 1000}"></label>
      <button type="button" data-remove-plate-hole aria-label="Quitar hueco">×</button>
      ${slot ? `<label class="plate-slot-field">Long. total (mm)<input type="number" data-slot-length min="0.2" step="0.01" value="${Number(hole.slotLength) * 1000}"></label>
      <label class="plate-slot-field">Giro (°)<input type="number" data-slot-angle step="any" value="${Number(hole.angle || 0)}"></label>` : ''}
    </div>`;
  }
  _optionalNumberOf(id) { const raw = this._valueOf(id); if (raw === undefined || raw === null || String(raw).trim() === '') return null; const value = Number(raw); return Number.isFinite(value) ? value : null; }
  _numberOf(id, fallback = 0) { const value = Number(this._valueOf(id)); return Number.isFinite(value) ? value : fallback; }
  _field(label, control) { return `<label class="prop-row"><span>${label}</span><span class="prop-control">${control}</span></label>`; }
  _value(label, value) { return `<div class="prop-row"><span>${label}</span><b class="prop-value">${value}</b></div>`; }
  _acc(label, body, open = false) { return `<details class="prop-accordion" ${open ? 'open' : ''}><summary>${label}<i class="fa-solid fa-chevron-down"></i></summary><div class="prop-rows">${body}</div></details>`; }
}
