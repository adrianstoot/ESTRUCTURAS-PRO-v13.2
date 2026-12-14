import { PracticeWorksheet } from './PracticeWorksheet.js';
import { icon } from './icons.js';
import { APUNTES, APUNTES_FILTERS, APUNTES_PAGES } from './ApuntesData.js';

const PRACTICE_REFERENCE = {
  id: 'practice-plan',
  title: 'Práctica 1 · Cercha Polonceau compuesta',
  topic: 'Plano de alzado aportado',
  src: './tutorial/aula-v6/practica-cercha.jpg'
};
const PROFILE_TABLES = [
  { id: 'profile-table-1', title: 'Características de perfiles laminados normalizados', topic: 'Prontuario original · perfiles', src: './tutorial/aula-v6/tablas/perfiles-01.jpg' },
  { id: 'profile-table-2', title: 'Cuadro de perfiles circulares', topic: 'Prontuario original · tubos', src: './tutorial/aula-v6/tablas/perfiles-02.jpg' },
  { id: 'profile-table-3', title: 'Características de perfiles 2UPN', topic: 'Prontuario original · perfiles compuestos', src: './tutorial/aula-v6/tablas/perfiles-03.jpg' }
];
const GALLERY_ITEMS = [
  ['Nudo acartelado de cumbrera en cercha tipo Belga', 'Cerchas'],
  ['Nudo acartelado de cumbrera en cercha tipo Belga', 'Cerchas'],
  ['Media viga de celosía de cordones no paralelos para montaje por cumbrera', 'Cerchas · montaje'],
  ['Viga de celosía con nudos acartelados y apoyo para correas', 'Cerchas · apoyos'],
  ['Viga de celosía acartelada preparada para montaje · 1', 'Cerchas · montaje'],
  ['Viga de celosía acartelada preparada para montaje · 2', 'Cerchas · montaje'],
  ['Cercha tubular con nudos a tope y cordón superior para losa', 'Cerchas tubulares'],
  ['Cercha tipo Belga con nudos acartelados', 'Cerchas'],
  ['Viga de celosía a dos aguas con tirante poligonal en arco', 'Cerchas'],
  ['Nave con arriostramiento en Cruz de San Andrés', 'Arriostramientos'],
  ['Cercha Polonceau compuesta con nudos acartelados', 'Cerchas'],
  ['Cercha Pratt, pórticos y forjados de losa alveolar', 'Cerchas · forjados'],
  ['Variante Pratt con vigas de celosía tridimensionales', 'Cerchas espaciales'],
  ['Cercha Pratt acartelada integrada en forjado de losa alveolar', 'Cerchas · forjados'],
  ['Cercha de cordones paralelos en arco · variante Pratt', 'Cerchas'],
  ['Vigas Warren principal y secundaria para cubierta inclinada', 'Cerchas'],
  ['Cercha Pratt con nudos a tope', 'Cerchas'],
  ['Montaje sobre pilares de una cercha Pratt', 'Cerchas · montaje'],
  ['Montaje de dos vigas de celosía con correas', 'Cerchas · montaje'],
  ['Nudo de estructura espacial', 'Estructuras espaciales'],
  ['Estructura espacial', 'Estructuras espaciales'],
  ['Nudo de apoyo de estructura espacial', 'Estructuras espaciales · apoyos'],
  ['Nudo atornillado de cumbrera en pórtico a dos aguas', 'Pórticos · uniones'],
  ['Nudo intermedio reforzado en pórtico de dintel quebrado', 'Pórticos · uniones'],
  ['Cumbrera atornillada con correas y chapa de cubierta', 'Pórticos · cubierta'],
  ['Nudo atornillado en pórtico de dintel quebrado, con correas y apoyo de cerramiento', 'Pórticos · uniones'],
  ['Nudo de pórtico simple con ménsula para puente grúa', 'Pórticos · puente grúa'],
  ['Nudo de esquina atornillado con correas y apoyo de cerramiento', 'Pórticos · uniones'],
  ['Montaje de pórticos múltiples de dintel quebrado', 'Pórticos · montaje'],
  ['Pórtico simple con correas y arriostramientos', 'Pórticos · estabilidad'],
  ['Apoyo articulado · estación de autobuses', 'Apoyos'],
  ['Apoyo móvil de puente', 'Apoyos'],
  ['Apoyo articulado', 'Apoyos'],
  ['Forjado compuesto con chapa nervada entre vigas', 'Forjados compuestos'],
  ['Montaje de forjado colaborante', 'Forjados compuestos · montaje'],
].map(([title, topic], index) => ({
  id: `aula-foto-${String(index + 1).padStart(2, '0')}`,
  title: `Fotografía ${index + 1} · ${title}`,
  topic,
  src: `./tutorial/aula-v6/fotos/foto-${String(index + 1).padStart(2, '0')}.jpg`
}));
const ALL_REFERENCE_ITEMS = [PRACTICE_REFERENCE, ...PROFILE_TABLES, ...GALLERY_ITEMS, ...Object.values(APUNTES_PAGES)];

export class TutorialModule {
  constructor({ attachProject, capturePracticeImage, getRenderShots, onPracticeChange, onOpenPreset, onRunTool } = {}) {
    this.onOpenPreset = onOpenPreset; this.onRunTool = onRunTool;
    this.overlay = document.getElementById('tut-overlay');
    this.content = this.overlay?.querySelector('.tut-content');
    this.closeBtn = document.getElementById('tut-close-btn');
    this.tabs = document.querySelectorAll('.tut-tab');
    this.panes = document.querySelectorAll('.tut-pane');
    this.activePane = Array.from(this.panes).find(pane => !pane.classList.contains('hidden'));
    this.progFill = document.getElementById('tut-prog-fill');
    this.scoreText = document.getElementById('tut-score');

    // Quiz state
    this.currentQ = 0;
    this.score = 0;

    this.questions = [
      {
        topic: "Clasificación de secciones",
        q: "Según el Anejo 22 (EN 1993-1-1), ¿qué caracteriza a una sección de Clase 1?",
        opts: [
          "Puede formar una rótula plástica con capacidad de rotación suficiente",
          "Solo alcanza el momento elástico antes de abollar",
          "Debe calcularse siempre con propiedades efectivas",
          "No puede trabajar a compresión"
        ],
        ans: 0,
        explanation: "Una sección Clase 1 puede desarrollar una rótula plástica y mantener la rotación exigida por un análisis plástico."
      },
      {
        topic: "Clasificación de secciones",
        q: "En una sección de Clase 4 sometida a compresión o flexión, el pandeo local se considera mediante:",
        opts: [
          "El área y módulo resistentes brutos sin reducción",
          "Propiedades eficaces, como Aeff o Weff",
          "Un aumento del límite elástico",
          "La reducción exclusiva del módulo E"
        ],
        ans: 1,
        explanation: "Las secciones Clase 4 requieren propiedades eficaces que descuentan las zonas esbeltas afectadas por pandeo local."
      },
      {
        topic: "Clasificación de secciones",
        q: "El parámetro ε = √(235/fy) interviene en los límites ancho/espesor. Si aumenta fy manteniendo la geometría:",
        opts: [
          "ε aumenta y la clasificación mejora",
          "ε disminuye y la clasificación puede ser más desfavorable",
          "ε no cambia",
          "La sección pasa automáticamente a Clase 1"
        ],
        ans: 1,
        explanation: "Al aumentar fy disminuye ε; para la misma relación c/t, los límites de clasificación resultan más exigentes."
      },
      {
        topic: "Clasificación de secciones",
        q: "¿Qué módulo resistente corresponde normalmente al cálculo de My,Rd?",
        opts: [
          "Wpl,y en Clases 1-2; Wel,y en Clase 3; Weff,y en Clase 4",
          "Wel,y en todas las clases",
          "Wpl,y únicamente en Clase 1 y cero en las demás",
          "Iy directamente, sin dividir por una distancia"
        ],
        ans: 0,
        explanation: "El Anejo 22 selecciona el módulo plástico, elástico o eficaz según la clase de la sección."
      },
      {
        topic: "Pandeo",
        q: "Para una barra biarticulada, E = 210 000 MPa, I = 80·10⁶ mm⁴ y Lcr = 4 000 mm. ¿Cuál es aproximadamente Ncr = π²EI/Lcr²?",
        opts: ["1,04 MN", "10,36 MN", "103,6 MN", "0,104 MN"],
        ans: 1,
        explanation: "Ncr = π²·210000·80·10⁶/4000² ≈ 10,36·10⁶ N = 10,36 MN."
      },
      {
        topic: "Pandeo",
        q: "Para una sección de Clase 1-3, la esbeltez adimensional de pandeo por flexión se expresa como:",
        opts: [
          "λ̄ = √(A·fy/Ncr)",
          "λ̄ = NEd/Ncr",
          "λ̄ = Lcr/I",
          "λ̄ = √(Ncr/(A·fy))"
        ],
        ans: 0,
        explanation: "La esbeltez adimensional compara la resistencia de la sección A·fy con la carga crítica elástica Ncr."
      },
      {
        topic: "Pandeo",
        q: "La resistencia de cálculo a pandeo de una barra comprimida de Clase 1-3 es:",
        opts: [
          "Nb,Rd = A·fy·γM1",
          "Nb,Rd = χ·A·fy/γM1",
          "Nb,Rd = Ncr/χ",
          "Nb,Rd = χ·E·I/Lcr"
        ],
        ans: 1,
        explanation: "El coeficiente reductor χ recoge la pérdida de resistencia por esbeltez e imperfecciones: Nb,Rd = χAfy/γM1."
      },
      {
        topic: "Pandeo",
        q: "En un perfil HEB comprimido, ¿por qué deben comprobarse los ejes y-y y z-z por separado?",
        opts: [
          "Porque fy cambia con el eje",
          "Porque I, Lcr y la curva de pandeo pueden ser distintos en cada eje",
          "Porque γM1 vale siempre 1,0 en y-y y 1,25 en z-z",
          "Porque solo el eje fuerte puede pandear"
        ],
        ans: 1,
        explanation: "La inercia, la longitud eficaz y la curva de pandeo pueden diferir; suele gobernar el eje con menor resistencia, pero debe verificarse."
      },
      {
        topic: "Vuelco lateral",
        q: "El vuelco lateral de una viga flectada combina principalmente:",
        opts: [
          "Desplazamiento lateral del ala comprimida y torsión de la sección",
          "Aplastamiento del alma y tracción de los tornillos",
          "Pandeo local exclusivo del ala traccionada",
          "Retracción térmica y fluencia"
        ],
        ans: 0,
        explanation: "El pandeo lateral-torsional aparece cuando la zona comprimida puede desplazarse lateralmente y la sección gira."
      },
      {
        topic: "Vuelco lateral",
        q: "Una viga con arriostramiento lateral continuo y eficaz del ala comprimida:",
        opts: [
          "Siempre tiene χLT = 0",
          "Puede considerar no relevante el vuelco lateral si el arriostramiento se justifica",
          "Debe duplicar MEd",
          "Solo puede comprobarse como sección Clase 4"
        ],
        ans: 1,
        explanation: "Un arriostramiento continuo adecuado puede impedir el modo lateral-torsional, pero su eficacia debe estar justificada."
      },
      {
        topic: "ELU / ELS",
        q: "¿Qué pareja relaciona correctamente los estados límite?",
        opts: [
          "ELU: resistencia y estabilidad; ELS: flecha, vibración y uso",
          "ELU: confort; ELS: rotura",
          "ELU: solo soldaduras; ELS: solo perfiles",
          "ELU y ELS son comprobaciones idénticas"
        ],
        ans: 0,
        explanation: "ELU controla seguridad frente a rotura o inestabilidad; ELS controla funcionamiento, deformaciones y confort."
      },
      {
        topic: "ELU / ELS",
        q: "Si el aprovechamiento η = Ed/Rd vale 1,08, la interpretación correcta es:",
        opts: [
          "Cumple con una reserva del 8 %",
          "No cumple: la solicitación supera la resistencia",
          "Cumple únicamente en ELS",
          "No puede interpretarse porque η siempre debe ser negativo"
        ],
        ans: 1,
        explanation: "La condición de resistencia es η ≤ 1,00. Un valor 1,08 supera la capacidad en un 8 %."
      },
      {
        topic: "ELU / ELS",
        q: "Para estimar de forma coherente la flecha de una viga no basta con conocer MEd. También se necesita:",
        opts: [
          "El modelo de apoyos, la distribución de carga y la rigidez E·I",
          "Solo el color del material",
          "Únicamente la resistencia última fu",
          "El diámetro de los tornillos de la unión"
        ],
        ans: 0,
        explanation: "La deformada depende de apoyos, cargas de servicio, longitud y rigidez flexional; MEd de ELU por sí solo no define la flecha."
      },
      {
        topic: "Uniones atornilladas",
        q: "Para un tornillo métrico M16 de rosca normal, el área resistente a tracción As es aproximadamente:",
        opts: ["84,3 mm²", "157 mm²", "201 mm²", "245 mm²"],
        ans: 1,
        explanation: "El área resistente de la rosca de un M16 es As = 157 mm²; 201 mm² es aproximadamente el área bruta del vástago."
      },
      {
        topic: "Uniones atornilladas",
        q: "Para un M16 8.8 no avellanado, con k2 = 0,9 y γM2 = 1,25, ¿cuál es Ft,Rd = k2·fub·As/γM2?",
        opts: ["45,2 kN", "67,8 kN", "90,4 kN", "120,6 kN"],
        ans: 2,
        explanation: "Ft,Rd = 0,9·800·157/1,25 = 90 432 N ≈ 90,4 kN."
      },
      {
        topic: "Uniones atornilladas",
        q: "En la resistencia a cortante Fv,Rd de un tornillo, si el plano de corte atraviesa la rosca se utiliza normalmente:",
        opts: [
          "El área resistente As",
          "Siempre el área bruta πd²/4",
          "El área de la chapa",
          "El módulo resistente del perfil"
        ],
        ans: 0,
        explanation: "Cuando la rosca queda en el plano de corte se emplea As; si el plano atraviesa el vástago liso puede emplearse el área bruta."
      },
      {
        topic: "Uniones atornilladas",
        q: "La resistencia a aplastamiento Fb,Rd = k1·αb·fu·d·t/γM2 depende de:",
        opts: [
          "Distancias a borde, separaciones, fu de la chapa, diámetro y espesor",
          "Solo de fy del tornillo",
          "Únicamente de E y ν",
          "La longitud total de la viga"
        ],
        ans: 0,
        explanation: "Los coeficientes k1 y αb incorporan bordes, separaciones y relación de resistencias; además intervienen fu, d y t."
      },
      {
        topic: "Uniones atornilladas",
        q: "La interacción simplificada de Anejo 26 (EN 1993-1-8) para un tornillo sometido a cortante y tracción es:",
        opts: [
          "Fv,Ed/Fv,Rd + Ft,Ed/(1,4·Ft,Rd) ≤ 1",
          "Fv,Ed + Ft,Ed ≤ 1 kN",
          "Fv,Rd/Fv,Ed − Ft,Rd/Ft,Ed ≤ 0",
          "(Fv,Ed·Ft,Ed)² ≤ 1"
        ],
        ans: 0,
        explanation: "La comprobación combina los dos aprovechamientos e incluye el factor 1,4 en el término de tracción."
      },
      {
        topic: "Grupos de tornillos",
        q: "En una matriz de tornillos, un momento Mx que abre la unión se reparte elásticamente como una tracción adicional:",
        opts: [
          "Igual en todos los tornillos, independientemente de su posición",
          "Proporcional a yi/Σy²",
          "Proporcional a 1/yi",
          "Solo en el tornillo más próximo al centro"
        ],
        ans: 1,
        explanation: "En el reparto elástico, Ft,i incluye Mx·yi/Σy²; los tornillos más alejados del centro reciben mayor incremento."
      },
      {
        topic: "Soldaduras",
        q: "En el método simplificado para un cordón de ángulo, la resistencia total se obtiene con:",
        opts: [
          "fvw,d = fu/(√3·βw·γM2) y Fw,Rd = fvw,d·a·Leff",
          "Fw,Rd = E·I/L²",
          "Fw,Rd = fy·d²",
          "Fw,Rd = fu/(a·Leff)"
        ],
        ans: 0,
        explanation: "La resistencia por unidad de longitud es fvw,d·a; multiplicarla por Leff proporciona la resistencia del cordón comprobado."
      },
      {
        topic: "Soldaduras",
        q: "Según Anejo 26 (EN 1993-1-8), un cordón resistente con garganta a debe tener una longitud eficaz no inferior a:",
        opts: [
          "max(30 mm, 6a)",
          "2a",
          "10 mm sin depender de a",
          "La mitad del diámetro del tornillo"
        ],
        ans: 0,
        explanation: "Los cordones con Leff menor que 30 mm o menor que 6a no deben considerarse resistentes; gobierna el mayor límite."
      }
    ];

    this._initEvents();
    this._initGallery();
    this._initProfileTables();
    this._initApuntes();
    const practicePane = document.getElementById('tut-practice');
    this.practiceWorksheet = practicePane ? new PracticeWorksheet(practicePane, {
      attachProject, capturePracticeImage, getRenderShots, onPracticeChange,
      previewImage: (src, title, trigger) => this._previewImage(src, title, trigger),
    }) : null;
    this.loadProgress();
  }

  _initEvents() {
    if(!this.overlay) return;

    for (const slot of this.overlay.querySelectorAll('[data-aula-icon]')) {
      slot.innerHTML = icon(slot.dataset.aulaIcon, 16, { stroke: 1.9 });
    }

    this.closeBtn?.addEventListener('click', () => this.hide());

    this.tabs.forEach(tab => tab.addEventListener('click', () => this._activateTab(tab.dataset.tab)));

    this.lightbox = document.getElementById('tut-lightbox');
    this.lightboxImage = document.getElementById('tut-lightbox-image');
    this.lightboxCaption = document.getElementById('tut-lightbox-caption');
    document.getElementById('tut-lightbox-close')?.addEventListener('click', () => this._closeLightbox());
    this.lightbox?.addEventListener('click', event => {
      if (event.target === this.lightbox) this._closeLightbox();
    });
    this.overlay.addEventListener('click', event => {
      const trigger = event.target.closest('[data-gallery-image], [data-aula-editor]');
      if (!trigger) return;
      if (trigger.dataset.galleryImage) this._openLightbox(trigger.dataset.galleryImage, trigger);
      if (trigger.hasAttribute('data-aula-editor')) this.hide();
    });
    document.addEventListener('keydown', event => {
      if (this.overlay.classList.contains('hidden') || event.defaultPrevented) return;
      const lightboxOpen = this.lightbox && !this.lightbox.classList.contains('hidden');
      if (event.key === 'Escape') {
        event.preventDefault();
        if (lightboxOpen) this._closeLightbox();
        else this.hide();
      }
      if (event.key === 'Tab') {
        const scope = lightboxOpen ? this.lightbox : this.overlay;
        const controls = [...scope.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')]
          .filter(control => control.tabIndex !== -1 && control.getClientRects().length > 0);
        const active = document.activeElement;
        const edge = event.shiftKey ? controls[0] : controls.at(-1);
        if (!scope.contains(active) || active === edge) {
          event.preventDefault();
          (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
        }
      }
    });
  }

  _activateTab(id, { focus = false } = {}) {
    const pane = [...this.panes].find(candidate => candidate.id === id);
    if (!pane) return;
    for (const tab of this.tabs) {
      const active = tab.dataset.tab === id;
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    for (const candidate of this.panes) candidate.classList.toggle('hidden', candidate !== pane);
    const changed = this.activePane !== pane;
    this.activePane = pane;
    if (changed) this.content.scrollTop = 0;
    if (id === 'tut-quiz' && this.renderedQuestion !== this.currentQ) this.loadQuiz();
    if (focus) this._focusPane();
  }

  _focusPane() {
    const heading = this.activePane?.querySelector('h2');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }

  _initGallery() {
    const gallery = document.getElementById('tut-gallery-grid');
    if (!gallery) return;
    const fragment = document.createDocumentFragment();
    for (const item of GALLERY_ITEMS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'tut-gallery-card';
      card.dataset.galleryImage = item.id;
      card.setAttribute('aria-label', `Ampliar ${item.title}`);
      const image = document.createElement('img');
      image.src = item.src;
      image.alt = item.title;
      image.loading = 'lazy';
      const caption = document.createElement('span');
      caption.className = 'tut-gallery-caption';
      const title = document.createElement('b');
      title.textContent = item.title;
      const topic = document.createElement('small');
      topic.textContent = item.topic;
      caption.append(title, topic);
      card.append(image, caption);
      fragment.append(card);
    }
    gallery.replaceChildren(fragment);
    const practiceImage = document.getElementById('tut-practice-reference');
    if (practiceImage) practiceImage.src = PRACTICE_REFERENCE.src;
  }

  _initApuntes() {
    const host = document.getElementById('tut-apuntes-grid');
    if (!host) return;
    const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const action = a => a ? `<button type="button" class="apunte-action" data-apunte-action="${a.kind}" data-category="${a.category || ''}" data-id="${a.id || a.tool || ''}">${esc(a.label)}</button>` : '';
    // Clean single-row category pills right above the visual cards (no nested windows)
    let filterBar = document.getElementById('tut-apuntes-filters');
    if (!filterBar) {
      filterBar = document.createElement('div');
      filterBar.id = 'tut-apuntes-filters';
      filterBar.className = 'apunte-filter-bar';
      host.parentElement?.insertBefore(filterBar, host);
    }
    filterBar.innerHTML = APUNTES_FILTERS.map(([id, label], idx) =>
      `<button type="button" class="apunte-filter-pill${idx === 0 ? ' active' : ''}" data-apunte-filter="${id}">${esc(label)}</button>`
    ).join('');
    const renderCards = (group = 'all') => {
      const items = group === 'all' ? APUNTES : APUNTES.filter(item => item.group === group);
      host.innerHTML = items.map(item => `<article class="apunte-card" style="--apunte:${item.color}">
        <div class="apunte-visual">${item.icon}</div>
        <div class="apunte-main"><span class="apunte-tag">${esc(item.tag)}</span><h3>${esc(item.title)}</h3>
          <ul>${item.rules.map(rule => `<li>${esc(rule)}</li>`).join('')}</ul>
          <div class="apunte-actions">${action(item.action)}${action(item.action2)}</div></div></article>`).join('');
    };
    renderCards('all');
    filterBar.addEventListener('click', event => {
      const pill = event.target.closest('[data-apunte-filter]');
      if (!pill) return;
      filterBar.querySelectorAll('.apunte-filter-pill').forEach(b => b.classList.toggle('active', b === pill));
      renderCards(pill.dataset.apunteFilter);
    });
    host.addEventListener('click', event => {
      const button = event.target.closest('[data-apunte-action]');
      if (!button) return;
      if (button.dataset.apunteAction === 'preset') this.onOpenPreset?.(button.dataset.category, button.dataset.id);
      else this.onRunTool?.(button.dataset.id);
    });
  }

  _initProfileTables() {
    const container = document.getElementById('tut-profile-table-grid');
    if (!container) return;
    const fragment = document.createDocumentFragment();
    for (const item of PROFILE_TABLES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'tut-reference-card';
      card.dataset.galleryImage = item.id;
      card.setAttribute('aria-label', `Ampliar ${item.title}`);
      const image = document.createElement('img');
      image.src = item.src;
      image.alt = item.title;
      image.loading = 'lazy';
      const caption = document.createElement('span');
      caption.textContent = item.title;
      card.append(image, caption);
      fragment.append(card);
    }
    container.replaceChildren(fragment);
  }

  _openLightbox(id, trigger = document.activeElement) {
    const item = ALL_REFERENCE_ITEMS.find(entry => entry.id === id);
    if (item) this._previewImage(item.src, `${item.title} · ${item.topic}`, trigger);
  }

  _previewImage(src, title, trigger) {
    if (!this.lightbox || !this.lightboxImage) return;
    this.lightboxImage.src = src;
    this.lightboxImage.alt = title;
    if (this.lightboxCaption) this.lightboxCaption.textContent = title;
    this.lightboxTrigger = trigger;
    this.lightbox.classList.remove('hidden');
    document.getElementById('tut-lightbox-close')?.focus();
  }

  _closeLightbox() {
    this.lightbox?.classList.add('hidden');
    this.lightboxImage?.removeAttribute('src');
    if (!this.overlay?.classList.contains('hidden')) this.lightboxTrigger?.focus({ preventScroll: true });
    this.lightboxTrigger = null;
  }

  exportPracticeDraft() {
    return this.practiceWorksheet?.exportDraft() || null;
  }

  restorePracticeProject(project) {
    this.practiceWorksheet?.restoreProject(project);
  }

  beginDemo() { this.practiceWorksheet?.beginDemo(); }
  endDemo() { this.practiceWorksheet?.endDemo(); }

  show() {
    if (!this.overlay?.classList.contains('hidden')) return;
    this.returnFocus = document.activeElement;
    this._activateTab('tut-practice');
    this.content.scrollTop = 0;
    this.practiceWorksheet?.refreshShots({ resetStatus: true });
    this.overlay.classList.remove('hidden');
    this._focusPane();
  }

  hide() {
    if (this.overlay?.classList.contains('hidden') !== false) return;
    this.overlay.classList.add('hidden');
    this._closeLightbox();
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }

  loadQuiz() {
    const qLabel = document.getElementById('q-title');
    const qText = document.getElementById('q-text');
    const qOpts = document.getElementById('q-options');
    const qFeed = document.getElementById('q-feedback');
    if (!qLabel || !qText || !qOpts || !qFeed) return;
    this.renderedQuestion = this.currentQ;

    if (this.currentQ >= this.questions.length) {
      const perfect = this.score === this.questions.length;
      qLabel.innerText = perfect ? '¡Dominio completo!' : 'Test finalizado';
      qText.innerText = `Resultado: ${this.score} de ${this.questions.length} respuestas correctas.`;
      qOpts.innerHTML = '';
      qFeed.style.color = perfect ? 'var(--success)' : 'var(--warning)';
      qFeed.innerText = perfect
        ? 'Has resuelto correctamente todo el banco ETSIE.'
        : 'Puedes repetir el test para consolidar los temas pendientes. ';

      const retryBtn = document.createElement('button');
      retryBtn.className = 'q-btn-next';
      retryBtn.innerText = 'Repetir test';
      retryBtn.onclick = () => {
        this.currentQ = 0;
        this.score = 0;
        this.saveProgress();
        this.loadQuiz();
      };
      qFeed.appendChild(retryBtn);
      return;
    }

    qFeed.innerText = '';
    const q = this.questions[this.currentQ];
    const topicPrefix = q.topic ? `${q.topic} · ` : '';
    qLabel.innerText = `${topicPrefix}Pregunta ${this.currentQ + 1} de ${this.questions.length}`;
    qText.innerText = q.q;

    qOpts.innerHTML = '';
    q.opts.forEach((txt, i) => {
      const btn = document.createElement('button');
      btn.className = 'q-opt';
      btn.innerText = txt;
      btn.onclick = () => this.answerQuiz(i, btn);
      qOpts.appendChild(btn);
    });
  }

  answerQuiz(idx, btn) {
    const opts = document.querySelectorAll('.q-opt');
    const question = this.questions[this.currentQ];
    const qFeed = document.getElementById('q-feedback');
    if (!question || !qFeed || btn.disabled) return;

    opts.forEach(option => { option.disabled = true; });
    const correctIdx = question.ans;
    const explanation = question.explanation ? ` ${question.explanation}` : '';

    if (idx === correctIdx) {
      btn.classList.add('correct');
      qFeed.style.color = 'var(--success)';
      qFeed.innerText = `¡Correcto!${explanation}`;
      this.score++;
    } else {
      btn.classList.add('wrong');
      opts[correctIdx]?.classList.add('correct');
      qFeed.style.color = 'var(--danger)';
      qFeed.innerText = `Incorrecto.${explanation}`;
    }

    const nxtBtn = document.createElement('button');
    nxtBtn.className = 'q-btn-next';
    nxtBtn.innerText = 'Siguiente';
    nxtBtn.onclick = () => {
      this.currentQ++;
      this.saveProgress();
      this.loadQuiz();
      (document.querySelector('.q-opt') || document.querySelector('.q-btn-next'))?.focus();
    };
    qFeed.appendChild(nxtBtn);
    nxtBtn.focus();
  }

  saveProgress() {
    localStorage.setItem('comet_upv_score', this.score);
    localStorage.setItem('comet_upv_q', this.currentQ);
    this.updateBar();
  }

  loadProgress() {
    const savedScore = Number.parseInt(localStorage.getItem('comet_upv_score'), 10);
    const savedQuestion = Number.parseInt(localStorage.getItem('comet_upv_q'), 10);

    this.currentQ = Number.isInteger(savedQuestion) && savedQuestion >= 0
      ? Math.min(savedQuestion, this.questions.length)
      : 0;
    this.score = Number.isInteger(savedScore) && savedScore >= 0
      ? Math.min(savedScore, this.currentQ, this.questions.length)
      : 0;

    this.updateBar();
  }

  updateBar() {
    if(!this.progFill) return;
    const pct = (this.score / this.questions.length) * 100;
    this.progFill.style.width = `${pct}%`;
    this.scoreText.innerText = `${this.score} / ${this.questions.length} pts`;
  }
}
