const HEB = [
  [-20, -17], [20, -17], [20, -11], [5, -11], [5, 11], [20, 11],
  [20, 17], [-20, 17], [-20, 11], [-5, 11], [-5, -11], [-20, -11],
];
const BASE = [[-41, -33], [41, -33], [41, 33], [-41, 33]];

function svgPoints(points) {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

// Orthographic projection shared by the structural diagrams.
const project = ([x, z], elevation) => [x * .88 - z * .84, x * .29 + z * .33 - elevation];

function member(outline, bottom, top, className = '') {
  const faces = outline.map(([x, z], i) => {
    const [nextX, nextZ] = outline[(i + 1) % outline.length];
    const points = [[x, z], [nextX, nextZ]];
    return { points, dx: nextX - x, dz: nextZ - z, depth: x + z + nextX + nextZ };
  });
  const sides = faces.filter(face => face.dz - face.dx > 0).sort((a, b) => a.depth - b.depth);
  return `<g class="${className}">${sides.map(face => {
    const [a, b] = face.points;
    const corners = [project(a, top), project(b, top), project(b, bottom), project(a, bottom)];
    return `<polygon class="${face.dz > 0 ? 'gi-steel-front' : 'gi-steel-side'}" points="${svgPoints(corners)}"/>`;
  }).join('')}<polygon class="gi-steel-top" points="${svgPoints(outline.map(p => project(p, top)))}"/></g>`;
}

const ground = `<path class="gi-grid" d="m-69 1 57 19 70-22m-115 8 56 19 70-22m-126-7 54-17 63 21m-88 13 54-17m-36 23 54-17M-46 17 10 0m-50 20 57-18m-38 25 56-18"/>`;

function holes(y) {
  return [[-30, -23], [30, -23], [-30, 23], [30, 23]].map(p => {
    const [x, cy] = project(p, y);
    return `<ellipse class="gi-hole" cx="${x}" cy="${cy}" rx="4.2" ry="2.3"/>`;
  }).join('');
}

function model({ base = false, column = true, anchor = false, highlight = '' } = {}) {
  const cut = base ? 5 : 0;
  const [x, y] = project([30, 23], cut);
  return `${ground}
    ${base ? `${member(BASE, 0, cut, highlight === 'base' ? 'gi-picked' : '')}${anchor ? holes(cut) : ''}` : ''}
    ${column ? member(HEB, cut, 63 + cut, highlight === 'column' ? 'gi-picked' : '') : ''}
    ${anchor ? `<g transform="translate(${x} ${y})" class="gi-picked">
      <path class="gi-ghost" d="M0 1v18c0 11 11 10 11 2v-3"/>
      <ellipse class="gi-steel-front" rx="8" ry="3.5"/>
      <polygon class="gi-steel-top" points="-6,-3 -2,-7 5,-6 7,-3 4,0 -3,1"/>
      <path class="gi-steel-top" d="M-2-5v-12h4v12z"/>
      <circle class="gi-target" cy="-15" r="17"/>
    </g>` : ''}`;
}

const click = `<path class="gi-pointer" d="M0 0v19l4-4 4 7 3-2-4-7h6z"/>
  <path class="gi-rays" d="M-2-5v-4m-5 5-3-3m3 8h-4"/>`;
const add = `<path class="gi-signal" stroke-width="2.2" d="M0-5v10M-5 0H5"/>`;
const check = `<path class="gi-check" stroke-width="3" d="m-8 0 5 5L8-7"/>`;
const arrow = `<path class="gi-arrow" d="M0 0h44m-7-7 7 7-7 7"/>`;

function button(icon) {
  return `<rect class="gi-card-shadow" x="22" y="33" width="72" height="70" rx="14"/>
    <rect class="gi-button" x="20" y="28" width="72" height="70" rx="14"/>
    <g transform="translate(56 62)">${icon}</g>
    <g transform="translate(79 85)">${click}</g>
    <g transform="translate(112 63)">${arrow}</g>`;
}

function mouse(kind) {
  return `<g transform="translate(52 64)">
    <path class="gi-mouse" d="M0-35c-15 0-22 11-22 24V9c0 16 10 24 22 24S22 25 22 9v-20c0-13-7-24-22-24Z"/>
    <path class="${kind === 'orbit' ? 'gi-mouse-active' : 'gi-mouse-line'}" d="M0-34C-13-34-21-23-21-11v8h21Z"/>
    <path class="gi-mouse-line" d="M0-34v31h21"/>
    <rect class="${kind === 'zoom' ? 'gi-mouse-active' : 'gi-mouse-line'}" x="-4" y="-23" width="8" height="16" rx="4"/>
    ${kind === 'zoom'
      ? `<path class="gi-signal" d="M32-27v41m-5-36 5-5 5 5m-10 31 5 5 5-5"/>`
      : `<path class="gi-signal" d="M-32 43h65m-5-5 5 5-5 5"/>`}
    </g>`;
}

const COLUMN_BUTTON = `<path class="gi-small-part" d="M-14-14h28v6H4V8h10v6h-28V8h10V-8h-10z"/>`;
const BASE_BUTTON = `<path class="gi-small-part" d="m-21 0 24-11L21-2v7L-3 15-21 7zm0 0L-3 8 21-2M-3 8v7"/>
  <path class="gi-signal" d="m-15 1 4-2m19 4 4-2"/>`;
const ANCHOR_BUTTON = `<path class="gi-small-part" stroke-width="5" fill="none" d="M-5-17V9c0 13 17 13 17 1V5"/>
  <path class="gi-signal" d="M-10-12h10m-10 4h10m-10 4h10"/>`;
const SELECT_BUTTON = `<g transform="translate(-5 -14) scale(1.3)">${click}</g>`;
const FIT_BUTTON = `<path class="gi-small-part" fill="none" d="M-16-5v-11h11m10 0h11v11m0 10v11H5m-10 0h-11V5"/><g class="gi-signal">${add}</g>`;

const illustration = {
  start: `<g transform="translate(168 100) scale(1.35)">${model({ base: true })}</g>
    <path class="gi-guide-mark" d="M66 33V17H82m157 0h16v16M66 93v16h16m157 0h16V93"/>`,
  column: `${button(COLUMN_BUTTON)}<g transform="translate(243 96)">${model({ highlight: 'column' })}</g>
    <g transform="translate(297 34)">${add}</g>`,
  base: `${button(BASE_BUTTON)}<g transform="translate(246 90)">${model({ base: true, column: false, highlight: 'base' })}</g>`,
  seat: `<g transform="translate(75 82) scale(.8)">${ground}${member(BASE, 0, 5)}${member(HEB, -32, 31, 'gi-before-seat')}</g>
    <path class="gi-signal" stroke-dasharray="3 3" d="M113 82V53m-5 5 5-5 5 5"/>
    <g transform="translate(135 61)">${arrow}</g>
    <g transform="translate(246 93)">${model({ base: true, highlight: 'column' })}</g>
    <path class="gi-signal" stroke-width="2.5" d="m213 92 34 12 35-11"/>`,
  anchor: `${button(ANCHOR_BUTTON)}<g transform="translate(243 93)">${model({ base: true, anchor: true })}</g>`,
  orbit: `${mouse('orbit')}<g transform="translate(218 92) scale(.93)">${model({ base: true })}</g>
    <path class="gi-orbit" d="M129 75c0-17 47-31 93-31s78 10 78 25"/>
    <path class="gi-signal" d="m291 65 9 5 6-7M129 83c0 15 46 27 93 27 35 0 63-4 77-13m-9-2 9 2-1 8"/>`,
  zoom: `${mouse('zoom')}<g transform="translate(225 94) scale(.8)">${model({ base: true, anchor: true })}</g>
    <path class="gi-guide-mark" d="M151 49V33h16m113 0h16v16m-145 43v16h16m113 0h16V92"/>`,
  select: `${button(SELECT_BUTTON)}<g transform="translate(242 96)">${model({ base: true, highlight: 'base' })}</g>
    <path class="gi-guide-mark" d="M173 90V75h15m107 0h15v15m-137 16v15h15m107 0h15v-15"/>`,
  properties: `<g transform="translate(95 96) scale(.88)">${model({ base: true, highlight: 'column' })}</g>
    <g transform="translate(157 60) scale(.58)">${arrow}</g>
    <g transform="translate(199 21)">
      <rect class="gi-button" width="99" height="86" rx="10"/>
      <path class="gi-panel-title" d="M1 22V10q0-9 9-9h79q9 0 9 9v12Z"/>
      <path class="gi-small-part" d="M8 7h15v3h-5v8h-5v-8H8z"/>
      <path class="gi-panel-lines" d="M31 12h41M41 37h43M41 51h43M41 68h43"/>
      <path class="gi-panel-lines" d="M12 37h20m-20 14h20m-20 17h20"/>
      <rect class="gi-target" x="37" y="60" width="52" height="16" rx="3"/>
    </g>`,
  fit: `${button(FIT_BUTTON)}<g transform="translate(237 94) scale(.74)">${model({ base: true, anchor: true })}</g>
    <path class="gi-guide-mark" d="M173 51V32h19m94 0h19v19m-132 40v19h19m94 0h19V91"/>`,
  plan: `${button(`<path class="gi-small-part" fill="none" d="m0-16 17 10v17L0 21l-17-10V-6Zm-17 10L0 4 17-6M0 4v17"/>
      <path class="gi-signal" stroke-width="2.6" d="M0-29v12m-5-5 5 5 5-5"/>`)}
    <g transform="translate(239 64)">
      <path class="gi-grid" d="M-61 0H61M0-57V57M-61-32H61m-122 64H61M-37-57V57m74-114V57"/>
      <rect class="gi-steel-front" x="-45" y="-35" width="90" height="70" rx="2"/>
      <g class="gi-picked"><polygon class="gi-steel-top" points="${svgPoints(HEB)}"/></g>
      <path class="gi-guide-mark" d="M-54-29v-15h15m78 0h15v15m-108 58v15h15m78 0h15V29"/>
    </g>`,
  complete: `<g transform="translate(160 94) scale(1.16)">${model({ base: true })}</g>
    <g transform="translate(241 42)"><circle class="gi-check-badge" r="18"/>${check}</g>`,
};

export function guideIllustration(kind) {
  return `<svg class="guide-illustration" viewBox="0 0 320 128" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${illustration[kind] || illustration.start}</svg>`;
}
