const ASSET_BASE = import.meta.env.BASE_URL || '/';
const escapeAttribute = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

// Inner panel outlines in the original 256 × 256 cube artwork. The cuts in
// the outlines leave the corner guards and centre rib in their original metal.
const VIEW_CUBE_FACES = {
  top: 'M64 82 L120 54 L121 59 L126 61 L125 110 L120 110 L114 113 L65 88 L67 86 Z '
    + 'M131 61 L135 59 L136 55 L189 83 L185 86 L188 90 L139 113 L133 110 L131 110 Z',
  front: 'M57 100 L61 103 L64 101 L65 95 L113 120 L113 131 L121 136 '
    + 'L121 191 L117 190 L113 192 L112 196 L65 171 L65 162 L62 160 L57 157 Z',
  right: 'M133 136 L135 121 L189 95 L190 101 L193 104 L198 103 L198 158 '
    + 'L193 160 L189 163 L188 171 L136 198 L136 193 L133 192 Z',
};

/** Icon-first workshop ribbon: only elementary raw components, Pieza libre, weld, review & CAD tools. */
export class Ribbon {
  constructor(ribbonElement) {
    this.ribbon = ribbonElement;
    this.callbacks = {};
    this._feedbackTimers = new WeakMap();
    this._render();
  }

  on(action, callback) { this.callbacks[action] = callback; }
  _emit(action) { this.callbacks[action]?.(); }

  _render() {
    const groups = [
      {
        id: 'profiles', category: 'PERFILES', title: 'Perfiles', className: 'ribbon-group-profiles', items: [
          ['tool-select', 'select', 'Modificar', 'Seleccionar y editar elementos', 'Edita'],
          ['add-heb-col', 'heb', 'HEB', 'Crear pilar HEB 200 · 1000 mm'],
          ['add-ipe', 'ipe', 'IPE', 'Crear viga IPE 200 · 1000 mm'],
          ['add-void', 'void', 'VOID', 'Crear viga VOID alveolar · IPE 300 · 3000 mm (con opción de cegar alvéolos)'],
          ['add-angle', 'angle', 'L', 'Crear perfil angular L 80×8 · 1000 mm'],
          ['add-shs', 'shs', 'shs', 'Crear tubo SHS · 1000 mm'],
          ['add-chs', 'chs', 'chs', 'Crear tubo CHS (incl. Ø200) · 1000 mm'],
          ['add-upn', 'channel', 'UPN', 'Crear canal UPN · 1000 mm'],
        ],
      },
      {
        id: 'floors', category: 'CHAPAS', title: 'Chapas y H.A.', className: 'ribbon-group-floors', items: [
          ['add-concrete', 'concrete-ha', 'Hormigón H.A.', 'Crear bloque de hormigón armado (soporte H.A. o zapata) para montar el apoyo', 'HOR'],
        ],
      },
      {
        id: 'connections', category: 'UNIONES', title: 'Uniones', className: 'ribbon-group-connections', items: [
          ['add-baseplate', 'baseplate', 'Placa base', 'Crear placa base de anclaje', 'Base'],
          ['add-slotted-angle', 'slotted-angle', 'Pieza 02', 'Escuadra en L con ranura oval para juntas de dilatación · medidas editables en el inspector', 'OVAL'],
          ['add-gusset-sq', 'support-bracket', 'Cartabón de apoyo', 'Crear cartabón con ala de apoyo, alma inclinada y ala inferior', 'Apoyo'],
          ['add-cleat', 'cleat', 'Casquillo L', 'Crear casquillo angular', 'CAS'],
          ['add-neoprene', 'neoprene', 'Neopreno', 'Crear lámina/apoyo de neopreno zunchado', 'NEO'],
          ['add-anchor', 'anchor', 'Perno J', 'Colocar perno de anclaje en J/L con tuerca, contratuerca y tuerca de nivelación', 'Perno'],
          ['add-bolt-set', 'bolt-set', 'Tornillo completo', 'Colocar tornillo con tuerca y dos arandelas editables, con o sin superficie', 'TOR'],
        ],
      },
      {
        id: 'custom-part', category: 'PIEZA PERSONALIZADA', title: 'Personal', className: 'ribbon-group-custom-piece', items: [
          ['open-custom-part', 'custom-part', 'Pieza libre', 'Dibujar cualquier cartela, rigidizador, presilla, cubrejunta o cierre de alvéolo', 'Pieza'],
        ],
      },
      {
        id: 'weld', category: 'UNIONES', title: 'Soldadura', className: 'ribbon-group-weld', items: [
          ['tool-weld', 'weld', 'Soldadura', 'Soldar un tramo entre dos puntos o la junta completa con un clic · Mayús + clic para soldar completa', 'SOL'],
        ],
      },
      {
        id: 'styles', category: 'ESTILOS', title: 'Estilos', className: 'ribbon-group-style', items: [
          ['mode-pbr', 'material-pbr', 'Realismo', 'Vista realista del acero y hormigón', 'Real'],
          ['mode-clay', 'material-clay', 'Básico', 'Acabado técnico de taller', 'Mate'],
        ],
      },
      {
        id: 'extensions', category: 'HERRAMIENTAS', title: 'Herramientas', className: 'ribbon-group-tools', items: [
          ['open-render-studio', 'render-camera', 'Render', 'Capturar la vista actual y exportarla como imagen', 'Foto'],
          ['open-tutorial', 'aula', 'Aula ETSIE', 'Abrir el aula, guía técnica y cuestionario constructivo', 'Aula'],
          ['review-assembly', 'review-assembly', 'Revisar montaje', 'Comprobar el montaje según criterios constructivos y normativa (Anejo 26 · CTE DB-SE-A)', 'Mont'],
          ['open-beam-cut', 'section-cut', 'Cortar viga', 'Corte del perfil con vista previa · retranqueo, inglete o refuerzo longitudinal', 'Corte'],
        ],
      },
      {
        id: 'views', category: 'VISTAS', title: 'Vistas', className: 'ribbon-group-views', items: [
          ['view-iso', 'view-iso', '3D', 'Vista isométrica'],
          ['view-top', 'view-iso', 'Planta', 'Vista ortográfica en planta', 'Plan', 'top'],
          ['view-front', 'view-iso', 'Alzado', 'Vista ortográfica de alzado', 'Alz', 'front'],
          ['view-right', 'view-iso', 'Lateral', 'Vista ortográfica lateral', 'Lat', 'right'],
        ],
      },
      {
        id: 'measurements', category: 'MEDICIÓN', title: 'Medición', className: 'ribbon-group-measurements', items: [
          ['measure-dist', 'ruler', 'Distancia', 'Medir distancia, ΔX/ΔY/ΔZ y pendiente en milímetros', 'Dist'],
          ['measure-angle', 'protractor', 'Ángulo', 'Medir ángulo entre tres puntos', 'Áng'],
          ['measure-area', 'area', 'Área', 'Medir área y perímetro de una superficie'],
          ['report-pdf', 'report-pdf', 'Memoria PDF', 'Exportar memoria PDF', 'PDF'],
        ],
      },
    ];

    const categories = [
      ['TODOS', 'Todos'],
      ['PERFILES', 'Perfiles'],
      ['UNIONES', 'Uniones'],
      ['HERRAMIENTAS', 'Herramientas'],
      ['VISTAS', 'Vistas'],
      ['ESTILOS', 'Estilos'],
    ];
    const categoryGroups = {
      PERFILES: ['PERFILES', 'CHAPAS'],
      UNIONES: ['UNIONES', 'PIEZA PERSONALIZADA'],
      HERRAMIENTAS: ['HERRAMIENTAS', 'MEDICIÓN'],
      VISTAS: ['VISTAS'],
      ESTILOS: ['ESTILOS'],
    };

    this.ribbon.innerHTML = `
      <nav class="ribbon-category-bar" aria-label="Clasificar herramientas">
        ${categories.map(([key, label], index) => `<button type="button" class="ribbon-category-tab${index === 0 ? ' active' : ''}" data-ribbon-category="${key}" aria-pressed="${index === 0}">${label}</button>`).join('')}
      </nav>
      <div class="ribbon-content ribbon-workshop-content">
        <div class="ribbon-panel ribbon-workshop-panel" data-panel="edicion" role="toolbar" aria-label="Herramientas de estructuras">
          ${groups.map(group => `<section id="ribbon-group-${group.id}" class="ribbon-group-box ${group.className || ''}" data-ribbon-group="${group.category}" aria-label="${group.title}">
            <div class="ribbon-group-buttons">${group.items.map(item => this._rasterButton(...item)).join('')}</div>
          </section>`).join('')}
        </div>
      </div>`;

    this.ribbon.querySelectorAll('.ribbon-category-tab').forEach(button => button.addEventListener('click', () => {
      const category = button.dataset.ribbonCategory;
      const includedGroups = category === 'TODOS' ? null : categoryGroups[category] || [];
      this.ribbon.querySelectorAll('.ribbon-category-tab').forEach(tab => {
        const active = tab === button;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-pressed', String(active));
      });
      this.ribbon.querySelectorAll('.ribbon-group-box').forEach(group => {
        group.classList.toggle('ribbon-group-filtered', includedGroups !== null && !includedGroups.includes(group.dataset.ribbonGroup));
      });
      this.ribbon.querySelector('.ribbon-workshop-content')?.scrollTo({ left: 0, behavior: 'smooth' });
    }));

    this.ribbon.querySelectorAll('.ribbon-btn').forEach(button => button.addEventListener('click', () => {
      this._hideHoverTooltip();
      this._showClickFeedback(button);
      const action = button.dataset.action;
      if (action) this._emit(action);
    }));

    this._bindHoverTooltips();

    const gridSize = document.getElementById('grid-size-select');
    gridSize?.addEventListener('change', () => this._emit(`grid-size-${gridSize.value}`));
    const coordSpace = document.getElementById('coord-space-select');
    coordSpace?.addEventListener('change', () => this._emit(`coord-space-${coordSpace.value}`));
  }

  _rasterButton(action, asset, label, title = '', caption = label, viewFace = '') {
    const src = `${ASSET_BASE}ui-icons/${asset}.png`;
    const description = title || label;
    const artwork = `<img class="ribbon-raster-icon" src="${src}" alt="" draggable="false">`;
    const face = VIEW_CUBE_FACES[viewFace];
    const hatchId = `ribbon-view-hatch-${viewFace}`;
    const icon = face ? `
      <span class="ribbon-view-icon ribbon-raster-icon" aria-hidden="true">
        ${artwork}
        <svg class="ribbon-view-icon__overlay" viewBox="0 0 256 256" aria-hidden="true">
          <defs>
            <pattern id="${hatchId}" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
              <path d="M 0 0 V 20" fill="none" stroke="#71caff" stroke-width="7"/>
            </pattern>
          </defs>
          <path d="${face}" fill="#087dcc" fill-opacity=".72"/>
          <path d="${face}" fill="url(#${hatchId})"/>
        </svg>
      </span>` : artwork;
    return `<button type="button" class="ribbon-btn" data-action="${action}" data-tooltip-title="${escapeAttribute(label)}" data-tooltip-description="${escapeAttribute(description)}" aria-label="${escapeAttribute(label)}" aria-description="${escapeAttribute(description)}">
      ${icon}
      <span class="ribbon-tool-label">${caption}</span>
    </button>`;
  }

  _showClickFeedback(button) {
    button.classList.add('ribbon-click-feedback');
    clearTimeout(this._feedbackTimers.get(button));
    this._feedbackTimers.set(button, setTimeout(() => {
      button.classList.remove('ribbon-click-feedback');
      this._feedbackTimers.delete(button);
    }, 850));
  }

  _bindHoverTooltips() {
    const tooltip = document.createElement('div');
    tooltip.id = 'ribbon-hover-tooltip';
    tooltip.className = 'ribbon-hover-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('aria-hidden', 'true');
    tooltip.innerHTML = '<span class="ribbon-hover-tooltip__edge" aria-hidden="true"></span><span class="ribbon-hover-tooltip__copy"><strong class="ribbon-hover-tooltip__title"></strong><span class="ribbon-hover-tooltip__description"></span></span>';
    document.body.append(tooltip);
    this._hoverTooltip = tooltip;
    this._hoverTooltipTimer = null;
    this._hoverTooltipButton = null;

    this.ribbon.querySelectorAll('.ribbon-btn').forEach(button => {
      button.addEventListener('pointerenter', () => this._scheduleHoverTooltip(button));
      button.addEventListener('pointerleave', () => this._hideHoverTooltip());
      button.addEventListener('focus', () => this._scheduleHoverTooltip(button));
      button.addEventListener('blur', () => this._hideHoverTooltip());
    });
    window.addEventListener('resize', () => this._hideHoverTooltip(), { passive: true });
    window.addEventListener('blur', () => this._hideHoverTooltip());
  }

  _scheduleHoverTooltip(button) {
    this._hideHoverTooltip();
    this._hoverTooltipButton = button;
    this._hoverTooltipTimer = setTimeout(() => this._showHoverTooltip(button), 240);
  }

  _showHoverTooltip(button) {
    if (!button.isConnected || this._hoverTooltipButton !== button || !this._hoverTooltip) return;
    const title = button.dataset.tooltipTitle || button.getAttribute('aria-label') || 'Herramienta';
    const description = button.dataset.tooltipDescription || '';
    this._hoverTooltip.querySelector('.ribbon-hover-tooltip__title').textContent = title;
    const descriptionNode = this._hoverTooltip.querySelector('.ribbon-hover-tooltip__description');
    descriptionNode.textContent = description === title ? '' : description;
    descriptionNode.hidden = !descriptionNode.textContent;
    button.setAttribute('aria-describedby', this._hoverTooltip.id);
    this._hoverTooltip.setAttribute('aria-hidden', 'false');
    this._hoverTooltip.classList.add('is-visible');

    requestAnimationFrame(() => {
      if (this._hoverTooltipButton !== button || !this._hoverTooltip.classList.contains('is-visible')) return;
      const buttonRect = button.getBoundingClientRect();
      const tooltipRect = this._hoverTooltip.getBoundingClientRect();
      const margin = 12;
      const left = Math.max(margin, Math.min(window.innerWidth - tooltipRect.width - margin,
        buttonRect.left + (buttonRect.width - tooltipRect.width) / 2));
      let top = buttonRect.bottom + 9;
      if (top + tooltipRect.height > window.innerHeight - margin) top = buttonRect.top - tooltipRect.height - 9;
      top = Math.max(margin, Math.min(window.innerHeight - tooltipRect.height - margin, top));
      this._hoverTooltip.style.left = `${left}px`;
      this._hoverTooltip.style.top = `${top}px`;
    });
  }

  _hideHoverTooltip() {
    clearTimeout(this._hoverTooltipTimer);
    this._hoverTooltipTimer = null;
    this._hoverTooltipButton?.removeAttribute('aria-describedby');
    this._hoverTooltipButton = null;
    this._hoverTooltip?.classList.remove('is-visible');
    this._hoverTooltip?.setAttribute('aria-hidden', 'true');
  }

  setActiveButton(action) {
    this.ribbon.querySelectorAll('.ribbon-btn').forEach(button => {
      const active = button.dataset.action === action;
      button.classList.toggle('active', active);
      button.classList.toggle('is-powered', active && action === 'tool-weld');
      button.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.sb-tool').forEach(button => {
      const active = button.dataset.action === action || (action === 'tool-weld' && button.dataset.action === 'weld');
      button.classList.toggle('active', active);
      button.classList.toggle('is-powered', active && action === 'tool-weld');
    });
  }

  setActiveModeButton(mode) {
    this.ribbon.querySelectorAll('.ribbon-btn[data-action^="mode-"]').forEach(button => {
      button.classList.toggle('active', button.dataset.action === `mode-${mode}`);
    });
  }
}
