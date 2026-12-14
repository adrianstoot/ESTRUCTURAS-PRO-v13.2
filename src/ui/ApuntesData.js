/**
 * Ciencia estructural y criterios constructivos · Aula Virtual.
 * Contenido 100% científico, mecánico y normativo (Código Estructural · Anejo 26 EN 1993-1-8,
 * CTE DB-SE-A, Eurocódigo 3 y 4). Sin apuntes privados ni uniones prefabricadas:
 * solo teoría visual y acceso directo a las piezas elementales para que el alumno monte cada unión.
 */
const svg = body => `<svg viewBox="0 0 120 80" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const APUNTES_FILTERS = [
  ['all', 'Todo'],
  ['basas', 'Basas y H.A.'],
  ['nudos', 'Nudos y Soldadura'],
  ['soportes', 'Soportes y Vigas'],
  ['cerchas', 'Celosías y Juntas'],
  ['mixtos', 'Pórticos y Mixtos'],
];

export const APUNTES = [
  {
    id: 'basas', group: 'basas', color: '#c0762f', tag: 'BASAS · CTE DB-SE-A', title: 'Basa de pilar y cimentación H.A.',
    icon: svg('<rect x="8" y="68" width="104" height="6" fill="currentColor" fill-opacity=".12"/><rect x="14" y="54" width="92" height="14" fill="currentColor" fill-opacity=".2"/><rect x="28" y="48" width="64" height="6" fill="currentColor" fill-opacity=".3"/><path d="M52 8v40M68 8v40M60 8v40"/><path d="M36 48V28l16 20M84 48V28L68 48" stroke-width="1.8"/><path d="M38 46v18c0 4 4 4 4 0M82 46v18c0 4-4 4-4 0" stroke-width="1.8"/>'),
    rules: [
      'Capas de ejecución: hormigón de limpieza HL ≥ 100 mm, calzos 50 mm, zapata H.A. y mortero de retacado 30–50 mm',
      'Compresión centrada: pernos centrados · Flexocompresión: cartelas rigidizadoras y ≥ 4 pernos en J/L anclados',
      'Montaje y nivelación: tuerca inferior + arandela bajo placa, nivelación, tuerca + contratuerca y retacado final',
    ],
    action: { kind: 'tool', tool: 'add-concrete', label: 'Bloque H.A.' },
    action2: { kind: 'tool', tool: 'add-anchor', label: 'Perno J' },
  },
  {
    id: 'soportes', group: 'soportes', color: '#3b7ea1', tag: 'SOPORTES COMPUESTOS · EC3', title: 'Soportes empresillados (2UPN / 2L)',
    icon: svg('<path d="M22 14h18M22 14v52M22 66h18" stroke-width="2.6"/><path d="M98 14H80M98 14v52M98 66H80" stroke-width="2.6"/><rect x="28" y="10" width="64" height="7" fill="currentColor" fill-opacity=".28"/><rect x="28" y="63" width="64" height="7" fill="currentColor" fill-opacity=".28"/><path d="M44 40h32" stroke-dasharray="3 3" stroke-width="1.4"/>'),
    rules: [
      '2UPN abiertas: almas exteriores separadas una luz s y presillas soldadas en las caras abiertas solapando ≥ ½ del ala',
      'Presillas: mínimo 4 presillas (3 vanos libres) con paso L ≤ mín(50·iₓ cordón, 1000 mm) para trabajo solidario a pandeo',
      'Secuencia de soldeo en empalmes para controlar tensiones residuales: 1º almas → 2º alas → 3º presillas',
    ],
    action: { kind: 'tool', tool: 'add-upn', label: 'Perfil UPN' },
    action2: { kind: 'tool', tool: 'open-custom-part', label: 'Dibujar presilla' },
  },
  {
    id: 'cambios', group: 'soportes', color: '#7a5aa6', tag: 'CAMBIOS DE SECCIÓN', title: 'Cambio de perfil y rigidizadores',
    icon: svg('<path d="M44 6v28M76 6v28M36 6h16M68 6h16"/><rect x="28" y="34" width="64" height="6" fill="currentColor" fill-opacity=".25"/><path d="M36 40v34M84 40v34M28 74h16M76 74h16"/><path d="M44 40l-8 18M76 40l8 18" stroke-width="1.8"/>'),
    rules: [
      'Diferencia de canto ≤ 20 mm (2 cm): basta chapa intermedia de cabeza/base transmitiendo compresiones directamente',
      'Diferencia > 20 mm: chapa de transición + rigidizadores de alma (altura ≥ 0,75·H) o transición con ángulo α ≤ 30°',
      'Rigidizadores transversales de alma: recortar esquinas interiores (chaflán ≥ r + 4 mm) para salvar el radio de laminación',
    ],
    action: { kind: 'tool', tool: 'add-plate', label: 'Chapa transición' },
    action2: { kind: 'tool', tool: 'open-custom-part', label: 'Dibujar rigidizador' },
  },
  {
    id: 'nudos', group: 'nudos', color: '#b04a4a', tag: 'NUDOS · EN 1993-1-8', title: 'Rigidez de nudos: articulado vs. rígido',
    icon: svg('<path d="M50 6v68M62 6v68"/><path d="M62 24h50M62 52h50"/><path d="M50 24h12M50 52h12" stroke-width="2.6"/><path d="M62 52l16 14v-14" fill="currentColor" fill-opacity=".2"/><circle cx="24" cy="38" r="5" fill="currentColor"/><path d="M8 38h16M29 38h16" stroke-dasharray="3 3"/>'),
    rules: [
      'Unión nominalmente articulada: solo alma soldada (½·h_alma ≤ m ≤ ⅔·h_alma) y holgura 3–5 mm en alas para libre giro',
      'Unión semirrígida: m > ⅔·h_alma · Unión rígida: transmisión de momento soldando alas + alma + rigidizadores en pilar',
      'Casquillo angular de montaje provisional: facilita el posicionado en obra y se retira si no forma parte del cálculo',
    ],
    action: { kind: 'tool', tool: 'add-cleat', label: 'Casquillo L' },
    action2: { kind: 'tool', tool: 'tool-weld', label: 'Soldadura' },
  },
  {
    id: 'soldaduras', group: 'nudos', color: '#c44b2b', tag: 'SOLDADURA · ANEJO 26', title: 'Cordones, garganta a y control',
    icon: svg('<path d="M16 62h88M60 12v50"/><polygon points="60,46 76,62 60,62" fill="currentColor" fill-opacity=".3"/><polygon points="60,46 44,62 60,62" fill="currentColor" fill-opacity=".3"/><path d="M60 54l8-8M52 54l8 8" stroke-width="1.5"/>'),
    rules: [
      'Longitud eficaz mínima resistente: Leff ≥ máx(30 mm, 6·a) · Garganta mínima estructural a ≥ 3 mm',
      'Garganta máxima práctica: a ≤ 0,70·t_mín (≈ 0,60·e en taller) para evitar sobrecalentamiento y distorsión térmica',
      'Control de calidad: evitar mordeduras, falta de penetración, poros e inclusiones (END: PM, LP, ultrasonidos y RX)',
    ],
    action: { kind: 'tool', tool: 'tool-weld', label: 'Soldar cordón' },
  },
  {
    id: 'vigas-void', group: 'soportes', color: '#2b6b8f', tag: 'VIGAS ESPECIALES · EC3', title: 'Viga VOID, viga armada y apoyo continuo',
    icon: svg('<path d="M8 16h104M8 54h104"/><polygon points="20,35 28,23 40,23 48,35 40,47 28,47" fill="currentColor" fill-opacity=".35"/><polygon points="56,35 64,23 76,23 84,35 76,47 64,47"/><rect x="52" y="56" width="16" height="10" fill="currentColor" fill-opacity=".35"/><rect x="40" y="66" width="40" height="5"/>'),
    rules: [
      'Viga alveolar VOID: cegar los alvéolos en extremos, apoyos y bajo cargas puntuales con chapa del espesor del alma',
      'Apoyo de viga continua articulada: cuadradillo o redondo macizo de longitud superior al ala de la viga + rigidizador de alma',
      'Viga armada doble T: se monta a partir de chapas de alma y alas soldadas con rigidizadores transversales frente a abolladura',
    ],
    action: { kind: 'tool', tool: 'add-void', label: 'Viga VOID' },
    action2: { kind: 'tool', tool: 'open-custom-part', label: 'Cierre alvéolo' },
  },
  {
    id: 'embrochalamientos', group: 'nudos', color: '#5c6b78', tag: 'VIGA A VIGA', title: 'Embrochalamientos y cubrejuntas',
    icon: svg('<path d="M12 18h26M12 62h26M25 18v44" stroke-width="2.5"/><path d="M32 24h76M32 56h76" stroke-width="1.9"/><rect x="14" y="12" width="46" height="6" fill="currentColor" fill-opacity=".3"/><path d="M25 56h12" stroke-width="2.5"/>'),
    rules: [
      'Embrochalamiento rígido: continuidad de tracción mediante chapa superior sobre alas + rigidizador de compresión en el alma',
      'Embrochalamiento articulado: recorte/desmoche de alas de la viga secundaria y unión exclusiva de alma (½–⅔ h)',
      'Empalme de vigas en obra: cubrejuntas simétricas atornilladas o soldadas en alma y ambas alas',
    ],
    action: { kind: 'tool', tool: 'open-custom-part', label: 'Dibujar cubrejunta' },
    action2: { kind: 'tool', tool: 'add-bolt-set', label: 'Tornillo' },
  },
  {
    id: 'celosias', group: 'cerchas', color: '#8f6b18', tag: 'CELOSÍAS Y CERCHAS', title: 'Los 4 principios constructivos de celosías',
    icon: svg('<path d="M8 22h104M22 70L60 22l38 48"/><circle cx="60" cy="22" r="4.5" fill="currentColor"/><path d="M38 22h44l-12 24H50z" fill="currentColor" fill-opacity=".2"/>'),
    rules: [
      '1º Concurrencia: los ejes baricéntricos (CDG) de todas las barras de un nudo deben cortarse en un mismo punto',
      '2º Simetría: cargas contenidas en el plano de la cercha y perfiles simétricos respecto a dicho plano (ej. 2L, 2UPN)',
      '3º Cargas en nudos y detalle de cartela: la cartela de nudo nunca debe sobresalir por encima del cordón superior',
    ],
    action: { kind: 'tool', tool: 'add-angle', label: 'Perfil L' },
    action2: { kind: 'tool', tool: 'open-custom-part', label: 'Dibujar cartela' },
  },
  {
    id: 'polonceau', group: 'cerchas', color: '#9a7a1f', tag: 'APOYOS DE CERCHA', title: 'Apoyos fijo y móvil en cerchas',
    icon: svg('<path d="M8 64h104M8 64L60 12l52 52M60 12v52M34 38l26 26M86 38L60 64"/><rect x="4" y="66" width="16" height="5" fill="currentColor" fill-opacity=".4"/><polygon points="112,64 106,74 118,74" fill="currentColor"/>'),
    rules: [
      'Isostatismo térmico: un extremo se resuelve como apoyo fijo (soldado o taladro redondo) y el opuesto como apoyo móvil',
      'Apoyo móvil: lámina de neopreno zunchado + tornillo en agujero rasgado/coliso (Pieza 02) que permite dilatación libre',
      'Apoyo fijo: cartela de nudo + angular de asiento soldado y rigidizador de alma en el soporte metálico',
    ],
    action: { kind: 'tool', tool: 'add-neoprene', label: 'Neopreno' },
    action2: { kind: 'tool', tool: 'add-slotted-angle', label: 'Pieza 02' },
  },
  {
    id: 'juntas', group: 'cerchas', color: '#2f8f99', tag: 'JUNTAS DE DILATACIÓN', title: 'Juntas térmicas y Pieza 02 (coliso oval)',
    icon: svg('<path d="M12 68V18M42 68V18M78 68V18M108 68V18"/><path d="M12 26h30M78 26h30"/><path d="M48 44h24M48 44l5-4M48 44l5 4M72 44l-5-4M72 44l-5 4" stroke-width="1.8"/><rect x="44" y="56" width="32" height="10" rx="5" stroke-width="1.8"/><circle cx="60" cy="61" r="2.5" fill="currentColor"/>'),
    rules: [
      'Separación máxima entre juntas de dilatación ≤ 40 m · Doble pilar: separación libre ≥ 50 mm (en cimentación no hay junta)',
      'Único pilar (paralela o perpendicular al forjado): apoyo fijo a un lado y apoyo deslizante sobre neopreno al opuesto',
      'Pieza 02 (escuadra en L con hueco oval): el coliso permite el desplazamiento térmico longitudinal del tornillo',
    ],
    action: { kind: 'tool', tool: 'add-slotted-angle', label: 'Pieza 02' },
    action2: { kind: 'tool', tool: 'add-neoprene', label: 'Neopreno' },
  },
  {
    id: 'porticos', group: 'mixtos', color: '#3a8c6c', tag: 'PÓRTICOS · CTE DB-SE-AE', title: 'Pórticos simples y arriostramiento',
    icon: svg('<path d="M12 72V30L60 8l48 22v42"/><path d="M12 30l48 42M12 72l48-42" stroke-dasharray="3 3" stroke-width="1.4"/><circle cx="12" cy="72" r="3" fill="currentColor"/><circle cx="108" cy="72" r="3" fill="currentColor"/><circle cx="60" cy="8" r="3.5" fill="currentColor"/>'),
    rules: [
      'Estabilidad en el plano: pórtico de dintel recto (4 nudos) ≥ 1 nudo rígido; dintel quebrado (5 nudos) ≥ 2 nudos rígidos',
      'Estabilidad horizontal (DB-SE-AE): arriostrar en ≥ 2 direcciones no paralelas y en ≥ 3 planos triangulados no concurrentes',
      'Tipologías según vínculos: biarticulado, biempotrado o triarticulado (cumbrera articulada con bulón o chapas)',
    ],
    action: { kind: 'tool', tool: 'add-heb-col', label: 'Pilar HEB' },
    action2: { kind: 'tool', tool: 'add-ipe', label: 'Viga IPE' },
  },
  {
    id: 'forjados-mixtos', group: 'mixtos', color: '#476b85', tag: 'ESTRUCTURAS MIXTAS · EC4', title: 'Vigas mixtas y forjados colaborantes',
    icon: svg('<path d="M8 20h104M8 38l10-10h12l10 10h12l10-10h12l10 10h12l10-10"/><path d="M40 42h40M60 42v30M40 72h40"/><path d="M60 42V24M55 24h10" stroke-width="2.4"/>'),
    rules: [
      'Chapa grecada colaborante: entrega mínima ≥ 15 mm sobre ala de viga metálica y fijación previa al hormigonado',
      'Conectores de cabeza soldados (esbeltez h/d ≥ 2,5–4): absorben el rasante acero–hormigón garantizando sección compuesta',
      'Armadura de negativos sobre apoyos + mallazo de retracción/reparto (recubrimiento ≥ 20 mm) y soporte mixto',
    ],
    action: { kind: 'tool', tool: 'add-ipe', label: 'Viga IPE' },
    action2: { kind: 'tool', tool: 'add-concrete', label: 'Bloque H.A.' },
  },
  {
    id: 'perfiles', group: 'soportes', color: '#5d6b78', tag: 'PERFILES · EN 10025', title: 'Criterios de selección de perfiles',
    icon: svg('<path d="M10 10h22M21 10v26M10 36h22"/><path d="M44 10h22M55 10v26M44 36h22"/><path d="M78 10h22M78 10v26M78 36h22"/><circle cx="24" cy="60" r="10"/><rect x="52" y="50" width="20" height="20"/>'),
    rules: [
      'IPE / IPN: máxima inercia en eje fuerte respecto al peso → óptimos a flexión pura (vigas, brocales, dinteles)',
      'HEB / HEA / HEM: gran inercia en ambos ejes (b ≈ h) → óptimos a compresión y flexocompresión (soportes y pórticos)',
      'UPN, L, CHS y SHS: soportes compuestos con presillas (2UPN), barras de cercha (2L) y soportes tubulares (CHS/SHS)',
    ],
    action: { kind: 'tool', tool: 'add-heb-col', label: 'Pilar HEB' },
    action2: { kind: 'tool', tool: 'add-chs', label: 'Tubo CHS' },
  },
];

export const APUNTES_PAGES = {};
