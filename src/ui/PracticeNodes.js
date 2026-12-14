// Coordinates mark the numbered callouts on practica-cercha.jpg (1250 × 736).
export const PRACTICE_NODES = [
  [237, 650, 'Base del soporte de hormigón', 'Cimentación', 'Identifica cómo llegan al apoyo los esfuerzos del soporte de H.A. y qué giro indica el esquema. Dibuja la entrega del soporte a cimentación. Incluye una interfaz metálica solo si interviene en tu solución.'],
  [594, 666, 'Base del soporte compuesto', 'Cimentación', 'Recoge los dos canales 2UPN300 en la base. Explica cómo se reparten las reacciones, cómo se colocan los anclajes y cómo se accede a ellos.'],
  [1138, 661, 'Base extrema con diagonal', 'Cimentación', 'Separa los caminos del HEB160 y de los dos angulares de la diagonal. Comprueba cómo entra la cartela y cómo llega la reacción a la cimentación.'],
  [49, 472, 'Encuentro IPE270 con pilar', 'Nivel inferior', 'Localiza el símbolo de rigidez y la llegada de la diagonal 2UPN80. Representa la transferencia de momento por alas y cortante por alma, y resuelve por separado la entrega de la diagonal.'],
  [245, 491, 'Vigas sobre soporte de H.A.', 'Nivel inferior', 'Distingue IPE270, viga armada de doble T y soporte. Explica qué piezas transmiten los esfuerzos entre vigas y cuáles llevan la reacción al hormigón.'],
  [440, 465, 'Montante sobre viga armada', 'Nivel inferior', 'Resuelve la llegada del HEB100 respetando la continuidad de la viga armada. Señala dónde entra la carga y si hace falta rigidizar el alma.'],
  [618, 487, 'Encuentro sobre dos UPN300', 'Nivel inferior', 'Lee el símbolo de continuidad y mantén la separación de los canales. Explica cómo el apoyo recoge la viga armada y qué se monta antes de cerrar las caras interiores.'],
  [761, 484, 'Montante con viga HEB200', 'Nivel inferior', 'Localiza el símbolo de rigidez. Identifica el camino de cortante y el par de fuerzas asociado al momento. Revisa el acceso a la unión de alas y alma.'],
  [952, 491, 'Cruce con diagonal de dos angulares', 'Nivel inferior', 'Dibuja los ejes de HEB200, HEB240, HEB120, el soporte Ø200 y la diagonal 2L. Decide qué piezas se conectan y qué cruces deben quedar separados.'],
  [1154, 481, 'Entrega de la viga HEB240', 'Nivel inferior', 'Lee el vínculo del HEB240 en su entrega derecha. Distingue el HEB160 inferior del soporte superior de H.A. y explica la transición entre acero y hormigón.'],
  [49, 322, 'IPE270 y arriostramiento 2UPN80', 'Nivel intermedio', 'Identifica qué extremo señala el círculo de articulación. Ajusta la cartela a ambos canales de la diagonal y reserva acceso alrededor de la unión del IPE270.'],
  [231, 329, 'Cruce en pilar HEB220', 'Nivel intermedio', 'Distingue IPE270, viga Void y diagonal 2UPN80. Lee cada símbolo por su extremo y justifica el orden de montaje de la cartela, las vigas y el arriostramiento.'],
  [409, 353, 'Montante rígido bajo viga Void', 'Nivel intermedio', 'Justifica cómo se introduce el momento del HEB100 en la viga. Localiza el alma maciza y explica si necesitas un rigidizador o un cierre local de hueco.'],
  [613, 318, 'Encuentro de viga Void con HEB100', 'Nivel intermedio', 'Identifica qué elemento continúa y dónde se introduce la reacción. Coloca el detalle respecto a los huecos del alma y revisa el acceso para montarlo.'],
  [783, 316, 'Montante bajo viga intermedia', 'Nivel intermedio', 'Lee el símbolo de la unión del HEB100. Señala la transferencia local y las caras que deben quedar libres para montar o inspeccionar el encuentro.'],
  [971, 338, 'Transición entre viga Void y HEB200', 'Nivel intermedio', 'Lee por separado los símbolos de los extremos de viga. Distingue el HEB100 superior y el HEB120 inferior y plantea la transferencia hacia ambos tramos del soporte.'],
  [1152, 321, 'HEB200 sobre soporte de H.A.', 'Nivel intermedio', 'Representa el asiento y la transmisión de la reacción al hormigón. Justifica qué pieza localiza la viga y cómo puede girar según el símbolo.'],
  [47, 174, 'IPE270 con montante HEB100', 'Nivel superior', 'Comprueba qué elemento continúa y qué extremo muestra el símbolo de rigidez. Explica cómo montas la unión y cómo accedes a las caras de trabajo.'],
  [226, 173, 'Apoyo móvil de la cercha', 'Cercha', 'Dibuja la reacción y la dirección libre del apoyo. Separa el asiento de la cercha de las entregas del IPE270 y la diagonal próximas. Explica la función del neopreno, la guía y los topes si los usas.'],
  [474, 181, 'Tramo horizontal de la cercha', 'Cercha', 'Identifica en el trazado qué miembros concurren en el cordón inferior. Justifica si mantienes su continuidad o planteas un empalme y cómo transfieres el axil.'],
  [730, 178, 'Cordón inferior con 2UPN80', 'Cercha', 'Relaciona la llegada de los dos canales con el cordón horizontal. Decide su posición respecto a la cartela y deja espacio de montaje entre canales.'],
  [969, 180, 'Apoyo fijo de la cercha', 'Cercha', 'Señala qué desplazamientos restringe el apoyo y distingue esa restricción del giro. Dibuja asiento y anclaje, coherentes con el apoyo móvil opuesto.'],
  [421, 76, 'Punto del faldón izquierdo', 'Cercha', 'Identifica en el esquema de despiece si aquí concurren barras o una correa. Conserva el camino de cargas del faldón y justifica cartela o fijación secundaria según corresponda.'],
  [600, 25, 'Cumbrera', 'Cercha', 'Relaciona los dos faldones y las barras que lleguen según el despiece. Decide qué conectas en taller y qué empalmas en obra. Revisa el acceso tras presentar ambas mitades.'],
].map(([x, y, title, family, prompt], index) => ({ number: index + 1, x, y, title, family, prompt }));

export const PRACTICE_BEHAVIORS = [
  ['articulado', 'Articulado'],
  ['rigido', 'Rígido'],
  ['continuo', 'Viga continua'],
  ['fijo', 'Apoyo fijo'],
  ['movil', 'Apoyo móvil'],
  ['combinado', 'Varios vínculos'],
];

export const PRACTICE_FIELDS = [
  { key: 'loadPath', label: 'Camino de cargas', placeholder: 'Qué esfuerzos llegan, por dónde pasan y qué giros o movimientos quedan libres.' },
  { key: 'solution', label: 'Piezas y unión', placeholder: 'Perfiles, cartelas o asiento. Indica qué caras reciben tornillos, soldaduras o apoyos.' },
  { key: 'assembly', label: 'Secuencia de montaje', placeholder: 'Qué preparas en taller, qué presentas en obra y cómo aseguras el acceso y el encaje.' },
];

export function normalizePracticeRecord(value) {
  const record = value && typeof value === 'object' ? value : {};
  const node = PRACTICE_NODES.find(entry => entry.number === Number(record.node));
  if (!node) return null;
  const cleanText = (text, max) => typeof text === 'string' ? text.trim().slice(0, max) : '';
  return {
    format: 'polonceau-practica-v1',
    node: node.number,
    student: cleanText(record.student, 100),
    behavior: PRACTICE_BEHAVIORS.some(([key]) => key === record.behavior) ? record.behavior : '',
    ...Object.fromEntries(PRACTICE_FIELDS.map(({ key }) => [key, cleanText(record[key], 1000)])),
  };
}

export function practiceProgress(record) {
  return record ? [record.behavior, ...PRACTICE_FIELDS.map(({ key }) => record[key])].filter(Boolean).length : 0;
}

export function normalizePracticeImage(value) {
  if (typeof value !== 'string' || value.length > 720000) return '';
  return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : '';
}

export const MAX_PRACTICE_IMAGES = 12;

export function normalizePracticeImages(value) {
  const views = Array.isArray(value) ? value.slice(0, MAX_PRACTICE_IMAGES) : [value];
  return [...new Set(views.map(normalizePracticeImage).filter(Boolean))];
}

export function normalizePracticeDraft(value) {
  const draft = value?.format === 'polonceau-draft-v1' ? value : {};
  const records = new Map();
  for (const raw of (Array.isArray(draft.records) ? draft.records.slice(0, 24) : [])) {
    const record = normalizePracticeRecord(raw);
    if (record) records.set(record.node, record);
  }
  const activeNode = PRACTICE_NODES.find(node => node.number === draft.activeNode)?.number || null;
  const images = new Map();
  for (const { number } of PRACTICE_NODES) {
    const views = normalizePracticeImages(draft.viewsByNode?.[number] ?? (number === activeNode ? draft.image : null));
    if (views.length) images.set(number, views);
  }
  return { activeNode, records, images, image: images.get(activeNode)?.[0] || '' };
}

export function createPracticeSheet(record, views, isDemo = false) {
  const node = PRACTICE_NODES[record.node - 1];
  const images = normalizePracticeImages(views);
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const behavior = PRACTICE_BEHAVIORS.find(([key]) => key === record.behavior)?.[1] || 'Pendiente';
  const student = record.student ? escape(record.student) : 'Sin indicar';
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Práctica 1 · Informe del nudo ${record.node}</title>
<style>
  :root { color-scheme: light; --ink: #153048; --muted: #435c72; --rule: #ccdae5; --wash: #edf4f9 }
  @page { size: A4; margin: 15mm 16mm }
  * { box-sizing: border-box }
  body { margin: 0; background: #e8eef3; color: var(--ink); font: 15px/1.53 system-ui, sans-serif }
  .toolbar { max-width: 860px; margin: 16px auto 10px; padding: 0 16px; display: flex; justify-content: flex-end }
  button { font: inherit; font-weight: 650; color: white; background: #175b86; border: 0; border-radius: 6px; padding: 9px 16px; cursor: pointer }
  .sheet { max-width: 860px; margin: 0 auto 32px; padding: clamp(20px,5vw,52px); background: white; box-shadow: 0 10px 40px #15304815 }
  .report-header { border-top: 5px solid #175b86; border-bottom: 1px solid var(--rule); padding: 19px 0 22px }
  .kicker { color: #155e87; font-size: 11px; font-weight: 750; letter-spacing: .13em; text-transform: uppercase }
  .brand { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 5px 16px }
  .subject { margin: 16px 0 3px; color: var(--muted); font-size: 13px }
  h1 { margin: 0; line-height: 1.14; font-size: clamp(24px,4vw,36px); letter-spacing: -.03em }
  .facts { display: grid; grid-template-columns: repeat(auto-fit,minmax(170px,1fr)); gap: 1px; margin: 14px 0 0; background: var(--rule); border: 1px solid var(--rule); break-inside: avoid }
  .facts div { padding: 9px 12px; background: var(--wash) }
  dt { color: var(--muted); font-size: 11px; font-weight: 700 }
  dd { margin: 1px 0 0; font-weight: 650; overflow-wrap: anywhere }
  h2 { font-size: 16px; margin: 0 0 5px; break-after: avoid }
  .report-part { padding: 13px 0; border-bottom: 1px solid var(--rule) }
  .report-part b { color: #24698f; margin-right: 7px; font-size: 11px; vertical-align: 1px; font-variant-numeric: tabular-nums }
  p.answer { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; orphans: 3; widows: 3 }
  .views { margin-top: 21px }
  .gallery { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px }
  figure { margin: 0; border: 1px solid var(--rule); break-inside: avoid }
  figure:only-child, figure:first-child:nth-last-child(n+3) { grid-column: 1/-1 }
  img { display: block; width: 100%; height: auto; max-height: 290px; object-fit: contain; background: var(--wash) }
  figure:only-child img, figure:first-child:nth-last-child(n+3) img { max-height: 390px }
  figcaption { padding: 6px 10px; color: var(--muted); font-size: 12px }
  .empty { color: var(--muted); font-size: 13px }
  footer { margin-top: 20px; padding-top: 9px; border-top: 1px solid var(--rule); color: var(--muted); font-size: 11px; break-inside: avoid }
  @media screen and (max-width:500px) { .gallery { grid-template-columns:1fr } }
  @media print {
    body { font-size: 10.5pt; background: white }
    .toolbar { display: none }
    .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none }
    h1 { font-size: 23pt }
    .gallery { display: block }
    .gallery:has(figure:nth-child(2):last-child) { display: grid; break-inside: avoid }
    figure { margin: 0 0 3mm }
    img, figure:only-child img, figure:first-child:nth-last-child(n+3) img { height: auto; max-height: 86mm }
    .facts div, img { print-color-adjust: exact; -webkit-print-color-adjust: exact }
  }
</style></head>
<body>
<div class="toolbar"><button type="button" id="print-report">Imprimir / Guardar PDF</button></div>
<article class="sheet">
<header class="report-header">
  <div class="brand"><span class="kicker">Estructuras Pro</span><span class="kicker">${isDemo ? 'Práctica 1 · Informe de ejemplo' : 'Práctica 1 · Informe final'}</span></div>
  <div class="subject">Cercha Polonceau compuesta · ${escape(node.family)}</div>
  <h1>Nudo ${record.node} · ${escape(node.title)}</h1>
</header>
<dl class="facts"><div><dt>Nombre y grupo</dt><dd>${student}</dd></div><div><dt>Vínculo propuesto</dt><dd>${escape(behavior)}</dd></div></dl>
<main>
${PRACTICE_FIELDS.map(({ key, label }, i) => `<section class="report-part"><h2><b>0${i + 1}</b>${escape(label)}</h2><p class="answer">${escape(record[key] || 'Pendiente')}</p></section>`).join('')}
<section class="views"><h2>Imágenes del nudo</h2>
${images.length ? `<div class="gallery">${images.map((image, i) => `<figure><img src="${image}" alt="Vista ${i + 1} del nudo ${record.node}"><figcaption>Figura ${i + 1} · Nudo ${record.node}</figcaption></figure>`).join('')}</div>` : '<p class="empty">La ficha no incluye imágenes adjuntas.</p>'}
</section></main>
<footer>Práctica 1 · Cercha Polonceau compuesta · Nudo ${record.node}</footer>
</article>
<script>document.getElementById('print-report').addEventListener('click', () => window.print());</script>
</body></html>`;
}
