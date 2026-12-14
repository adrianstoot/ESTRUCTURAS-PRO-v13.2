// The cards share one axonometric view. In model space X runs along the beam,
// Z across the flange and Y down from the datum of each assembly.
const iso = (x, z, y) => [x - z, x * .26 + z * .42 + y];
const points = vertices => vertices.map(p => p.map(n => +n.toFixed(2)).join(',')).join(' ');
const group = (transform, content) => `<g transform="${transform}">${content}</g>`;
const at = (x, y, content) => group(`translate(${x} ${y})`, content);
const poly = (vertices, fill, edge = '#213e5c', width = .7) =>
  `<polygon points="${points(vertices)}" fill="${fill}" stroke="${edge}" stroke-width="${width}"/>`;
const face = (vertices, ...style) => poly(vertices.map(p => iso(...p)), ...style);
const line = (d, color, width = 1, dash = '') =>
  `<path d="${d}" stroke="${color}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const edge = (a, b, color = '#efffff', width = 1) =>
  line(`M${points([iso(...a), iso(...b)])}`, color, width);
const ellipse = (x, y, rx, ry, fill) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const repeat = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('');

const teal = '#008f9d', orange = '#ff811b', navy = '#193b5c';
const finishes = {
  paper: ['#f5fbff', '#e7f2f9', '#d2e6f4'],
  night: ['#22598b', '#11385d', '#09243e'],
  top: ['#a4bdd3', '#fafdff', '#c4d6e5', '#f6fcff'],
  steel: ['#94b4cc', '#4f7597', '#284968'],
  web: ['#142c46', '#25435f', '#527b9c', '#87a8c0', '#31516d'],
  end: ['#f1fbff', '#99b9d1', '#d8e9f4', '#7998b7'],
  polished: ['#234967', '#d1e4f2', '#8baec8', '#214562', '#94b0c9'],
  enamel: ['#5ddae1', '#11a6be', '#027596'],
  amber: ['#ffd573', orange, '#ed460d'],
};

function definitions(art) {
  return Object.entries(finishes).map(([id, colors]) => {
    if (!art.includes(`url(#${id})`)) return '';
    const x2 = id === 'web' ? 0 : '100%';
    const y2 = id === 'polished' ? 0 : '100%';
    return `<linearGradient id="${id}" x2="${x2}" y2="${y2}">${colors.map((c, i) =>
      `<stop offset="${i / (colors.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  }).join('') + `<radialGradient id="shadow"><stop stop-color="#153653" stop-opacity=".36"/>
    <stop offset="1" stop-color="#193b5c" stop-opacity="0"/></radialGradient>
    <pattern id="grid" width="64" height="32" patternUnits="userSpaceOnUse">
      <path d="M0 0 64 32M0 32 64 0" stroke="currentColor" stroke-width=".75"/>
    </pattern>`;
}

function background(dark) {
  return `<rect width="320" height="140" fill="url(#${dark ? 'night' : 'paper'})"/>
    <g color="${dark ? '#83ceff' : '#679bc3'}" opacity="${dark ? .24 : .22}">
      <rect width="320" height="140" fill="url(#grid)"/>
      ${line('M32 11v10m-5-5h10M288 11v10m-5-5h10M32 107v10m-5-5h10M288 107v10m-5-5h10', 'currentColor', 1.5)}
    </g>`;
}

function plate(x0, x1, z0, z1, y, thickness, top = 'url(#top)', end = 'url(#end)') {
  const a = [x0,z0,y], b = [x1,z0,y], c = [x1,z1,y], d = [x0,z1,y];
  const low = ([x,z]) => [x,z,y + thickness];
  return face([d,c,low(c),low(d)], 'url(#steel)') +
    face([b,c,low(c),low(b)], end) + face([a,b,c,d], top) + edge(d,c) + edge(c,b);
}

function column(y0, y1, r = 34, t = 5, end = 'url(#end)') {
  const a = r - t, s = t * .38;
  const flange = x => plate(x, x+t, -r, r, y0, y1-y0,'url(#top)',end);
  return flange(-r) + plate(-a,a,-s,s,y0,y1-y0) +
    face([[a-13,s,y0],[a,s,y0],[a,s,y1],[a-13,s,y1]], '#15375444','none') +
    flange(a) + edge([-a,r,y0],[-a,r,y1],'#a9c7df') + edge([r,r,y0],[r,r,y1]) +
    face([[-r,-r],[-a,-r],[-a,-s],[a,-s],[a,-r],[r,-r],[r,r],[a,r],[a,s],[-a,s],[-a,r],[-r,r]]
      .map(([x,z]) => [x,z,y0]), 'url(#top)', '#517394');
}

function beam(start, end, r = 21, h = 32, notch = 0, web = 'url(#web)') {
  const t = Math.max(3, h * .14), s = t * .4, cut = end - notch;
  const y = notch ? -h * .48 : -h+t;
  return plate(start,end,-r,r,h-t,t) +
    face([[start,s,h-t],[end,s,h-t],[end,r,h-t],[start,r,h-t]], '#31547360','none') +
    face([[start,s,-h+t],[cut,s,-h+t],[cut,s,y],[end,s,y],[end,s,h-t],[start,s,h-t]], web) +
    face([[end,-s,y],[end,s,y],[end,s,h-t],[end,-s,h-t]], 'url(#end)') +
    edge([end,s,y],[end,s,h-t]) + plate(start,cut,-r,r,-h,t) +
    (notch ? face([[cut,s,y],[cut,-s,y],[end,-s,y],[end,s,y]],'url(#amber)',orange,1.3) +
      edge([cut,s,-h+t],[cut,s,y],orange,3) : '');
}

// Hex head seen in plan. Also used for the anchor nuts and exploded bolt.
function hex(y, r, thickness, fill = 'url(#top)') {
  const p = [[-r,0],[-r/2,-r*.46],[r/2,-r*.46],[r,0],[r/2,r*.46],[-r/2,r*.46]];
  return at(0, y, [3,4,5].map((i,j) => {
    const a = p[i], b = p[(i+1)%6];
    return poly([a,b,[b[0],b[1]+thickness],[a[0],a[1]+thickness]], ['#294866','url(#steel)','#a2bfd4'][j]);
  }).join('') + poly(p, fill));
}

function cylinder(y, r, h) {
  return `<path d="M${-r} ${y}v${h}q${r} ${r*.9} ${r*2} 0v${-h}" fill="url(#polished)" stroke="${navy}" stroke-width=".7"/>` +
    ellipse(0,y,r,r*.44,'url(#top)');
}

function anchor(x,z) {
  return at(...iso(x,z,0), ellipse(2,1,13,6,'url(#shadow)') +
    cylinder(-2,9,2) + hex(-8,7.6,6) + cylinder(-14,4,6) +
    line('M-3.5-12q3.5 2 7 0m-7 2q3.5 2 7 0',navy,.75));
}

function base() {
  return at(160,84, ellipse(0,14,132,46,'url(#shadow)') +
    plate(-58,58,-58,58,0,9,'url(#enamel)') + anchor(-44,-44) +
    ellipse(3,1,72,23,'url(#shadow)') + column(-98,0,29) +
    anchor(-44,44) + anchor(44,-44) + anchor(44,44));
}

function starter() {
  return at(160,91, ellipse(0,13,121,34,'url(#shadow)') +
    plate(-47,47,-47,47,0,7) + ellipse(4,1,69,21,'url(#shadow)') +
    column(-62,0,27,5,'url(#enamel)'));
}

function endPlate() {
  const bolts = [-33,33].map(z => [-31,0,31].map(y =>
    at(...iso(50,z,y), ellipse(2,2,8,7,'#102b4999') +
      group('rotate(113) scale(.86 1.37)', cylinder(-2,7,2) + hex(-6,6,4)))
  ).join('')).join('');
  return plate(44,50,-43,43,-42,84,'url(#enamel)','url(#enamel)') +
    edge([50,43,-42],[50,43,42],'#a2f5fa') + bolts;
}

function weld(a,b) {
  return edge(a,b,'#c24d0d',5) + edge(a,b,'#ff912a',3.6) +
    edge(a,b,'#ffe898',1.4);
}

function connection(kind) {
  const full = kind === 'all', hinge = kind === 'hinge';
  const x = full ? 50 : 44;
  const joint = column(-110,130,44,7) + (full ? endPlate() : '') + beam(x,182,21,32);
  const seams = hinge ? weld([x,2,-23],[x,2,24]) :
    weld([x,-21,-32],[x,21,-32]) + weld([x,2,27],[x,21,27]);
  const spark = at(...iso(x,hinge ? 2 : 19,hinge ? -8 : -32),
    ellipse(0,0,10,10,'#ff9b3944') + line('M-6-4l-10-6m17 2 2-10m4 13 9-7m-24 13-16 3',orange,2) +
    poly([[-8,0],[-2,-2],[0,-10],[2,-2],[10,0],[2,2],[0,9],[-2,2]],'#fff9cd','none'));
  if (full) return at(98,49, joint + edge([50,-21,-32],[50,21,-32],orange,3));
  const detail = joint + seams + spark;
  return hinge ? group('translate(262 43) scale(-1.06 1.06)',detail) : at(82,46,detail);
}

function profiles() {
  return group('translate(269 56) scale(-1 1)', ellipse(110,52,135,23,'url(#shadow)') +
    beam(0,72,18,36) + at(134,9,beam(0,72,30,30,0,'url(#enamel)')));
}

function measure() {
  return at(62,50, ellipse(100,58,112,23,'url(#shadow)') + beam(0,194,16,24) +
    line('M16-21V-46M210 29V4M16-40 210 10.44',teal,1.8) +
    [0,194].map(i => at(...iso(i,-16,-33.28), ellipse(0,0,4.3,4.3,orange) +
      ellipse(0,0,2,2,'white'))).join(''));
}

function cuts() {
  return group('translate(73 47) scale(.92)', ellipse(102,61,126,25,'url(#shadow)') +
    beam(0,183,25,33,58) + `<g stroke-dasharray="4 4">${face([[125,-25,-33],[183,-25,-33],
      [183,25,-33],[125,25,-33]],'#ff942c26',orange,1.6)}</g>` +
    line('M158 25v29m-8-8 8 8 8-8',orange,3));
}

function sections() {
  return group('translate(80 48) scale(.92)', ellipse(86,57,120,23,'url(#shadow)') + beam(0,88,21,31) +
    face([[88,-48,-44],[88,48,-44],[88,48,44],[88,-48,44]],'#38cddd60',teal,1.8) +
    face([[-21,-31],[21,-31],[21,-27],[2,-27],[2,27],[21,27],[21,31],[-21,31],[-21,27],[-2,27],[-2,-27],[-21,-27]]
      .map(([z,y]) => [88,z,y]), 'url(#amber)',orange,1.5) +
    `<g opacity=".34">${beam(123,181,21,31)}</g>`);
}

function controls() {
  const mouse = `<rect x="-33" y="-49" width="72" height="106" rx="34" fill="url(#steel)" stroke="${navy}"/>
    <rect x="-36" y="-54" width="69" height="103" rx="33" fill="url(#top)" stroke="#6688a1"/>
    <path d="M-36-11v-10q0-34 34-33v43Z" fill="url(#enamel)"/>
    ${line('M-2-54V-11M-36-11H33',navy,2)}
    <rect x="-8" y="-44" width="12" height="26" rx="6" fill="${navy}"/>
    <rect x="-6" y="-41" width="8" height="18" rx="4" fill="url(#amber)"/>
    ${line('M-4-36h4m-4 4h4m-4 4h4','#fcdda0',1.5)}`;
  return ellipse(162,113,77,19,'url(#shadow)') +
    line('M56 77C52 47 164 21 233 33',teal,3,'7 7') +
    group('translate(160 66) rotate(25)', mouse) +
    line('M234 33C316 46 220 112 100 104Q62 102 56 86',teal,3.8) +
    poly([[65,83],[54,72],[47,89]],teal,'none') +
    poly([[230,25],[247,35],[228,40]],teal,'none');
}

function precision() {
  const axis = (degrees, length, color) => group(`rotate(${degrees})`,
    line(`M0 0H${length - 13}`, '#ffffffac',7) + line(`M0 0H${length - 12}`, color,4.6) +
    at(length,0,poly([[0,0],[-18,-8],[-18,8]],color,'none') +
      poly([[0,0],[-18,0],[-18,8]],'#09203c40','none')));
  return at(160,77, ellipse(0,30,103,23,'url(#shadow)') + column(-33,23,36,6) +
    line('M-88 2A90 29 0 0 0 88 2','#079bb4',2,'5 5') +
    axis(-90,71,'#10a487') + axis(15,116,orange) + axis(157,111,'#0071db') +
    ellipse(0,0,10,10,navy) + ellipse(0,0,7,7,'white') + ellipse(0,0,3.8,3.8,teal));
}

function parts() {
  const shape = [[0,0],[65,0],[181,43],[181,68],[165,84],[18,84],[0,66]];
  const vertices = shape.map(([x,y],i) =>
    at(x,y,ellipse(0,0,5,5,i === 1 ? orange : teal) + ellipse(0,0,2.6,2.6,'white'))).join('');
  return ellipse(156,109,117,25,'url(#shadow)') + group('translate(66 14) skewY(7)',
    at(0,7,poly(shape,'url(#steel)')) +
    line('M18 84v7M165 84v7M181 68v7',navy) + poly(shape,'url(#top)',teal,2.4) +
    vertices + line('M-20 0H-9M-20 84H-9M-15 0V84M0-10V-6M65-10V-6M0-9H65',teal,1.3));
}

function bolts() {
  const washer = at(0,121, cylinder(0,26,6) + ellipse(0,0,13,6,navy) + ellipse(0,2,11,4,'#e1f3fc'));
  const nut = hex(150,25,19,'url(#amber)') + ellipse(0,150,13,6,navy) +
    ellipse(0,153,11,3,'#7899b8');
  return ellipse(158,108,119,24,'url(#shadow)') +
    group('translate(75 33) rotate(-68)',line('M0 91V200',teal,1.6,'4 5') +
      cylinder(15,12,80) + repeat(11, i =>
        at(0,47 + 4.3*i,line('M-12 0Q-2 8 12 3',navy,2.8) + line('M-12-1Q-2 7 12 2','#cfdee9',1.3))) +
      hex(0,26,18) + line('M-14 3Q0-3 14 3','#ffffff',1.5) + washer + nut +
      line('M-34 18h-10m10 78h-10m4-81v84',teal,1.7) +
      ellipse(-40,18,3.4,3.4,orange) + ellipse(-40,96,3.4,3.4,orange));
}

function aula() {
  const paper = `<path d="M0 0Q40-20 96-9V77Q40 67 0 87Z" fill="url(#top)" stroke="#6588a9"/>
    <path d="M0 0Q40-20 96-9V73Q40 63 0 83Z" fill="#fafdff" stroke="#90afc9"/>`;
  const cover = `<path d="M0 0Q40-20 102-8V82Q40 72 0 92Z" fill="url(#enamel)" stroke="${navy}"/>`;
  const spread = page => page + group('scale(-1 1)', page);
  const truss = 'M-84 56V24L-49 10-14 24V61M-84 24H-14M-78 24l9-6 10 6 10-14 10 14 10-6 9 6';
  return at(160,31,ellipse(0,78,127,23,'url(#shadow)') + spread(cover) + spread(paper) +
    line(truss,navy,2.8) + line('M-90 56h12M-20 61h12M-84 63Q-51 59-14 68',teal,2) +
    at(31,26,beam(0,38,12,21)) +
    line('M16 62Q50 52 83 56M16 70Q50 60 65 63','#7d9bb5',2.4) +
    poly([[63,-12],[75,-12],[75,12],[69,6],[63,12]],'url(#amber)','none'));
}

function render() {
  const body = `<rect x="98" y="31" width="25" height="13" rx="4" fill="url(#amber)" stroke="${navy}"/>
    <path d="M97 38H131L140 23H180L191 38H224Q233 38 233 47V101Q233 110 224 110H97Q88 110 88 101V47Q88 38 97 38Z"
      fill="url(#steel)" stroke="${navy}" stroke-width="2"/>
    <path d="M89 53H233V95H89Z" fill="${navy}"/>
    <rect x="94" y="46" width="27" height="58" rx="7" fill="url(#web)"/>
    <rect x="202" y="43" width="18" height="6" rx="2" fill="#deeffc"/>
    <path d="M147 32H174" stroke="#d2dfeb" stroke-width="4"/>`;
  const lens = at(165,76, [navy,'url(#polished)',navy,'url(#enamel)',navy,'url(#web)'].map((fill,i) =>
    ellipse(0,0,38-4*i,38-4*i,fill)).join('') +
    ellipse(0,0,10,10,'#09223b') + ellipse(-9,-9,6.8,6.8,'#ccfbff') +
    ellipse(9,8,2.9,2.9,'#7cd4ff'));
  return ellipse(160,111,98,17,'url(#shadow)') + body + lens +
    line('M56 43V23H76M244 23H264V43M56 97V117H76M244 117H264V97',teal,3.5);
}

function delivery() {
  const sheet = `<rect width="146" height="98" rx="6" fill="#fdfefe" stroke="#6792b0" stroke-width="1.5"/>`;
  const thumbnails = at(23,48,group('scale(.43)', beam(0,74,20,33))) +
    at(104,55,group('scale(.35)', column(-54,24)));
  return ellipse(159,112,120,21,'url(#shadow)') +
    group('translate(97 10) rotate(9)',sheet) + at(83,22,sheet +
      line('M14 15H84',navy,5) + line('M118 15H132',orange,5) +
      `<rect x="12" y="27" width="56" height="45" fill="#e1eff8" rx="3"/>
       <rect x="76" y="27" width="56" height="45" fill="#e1eff8" rx="3"/>` +
      thumbnails + line('M13 82H58M77 82H110','#86a7c0',3.3)) +
    ellipse(224,97,28,28,'white') + ellipse(224,97,24,24,'url(#enamel)') +
    line('M212 96l8 8 16-17','white',5);
}

const drawings = {
  all: () => connection('all'), starter, controls, profiles, precision, sections, parts,
  weld: () => connection('weld'), hinge: () => connection('hinge'),
  base, bolts, measure, cuts, aula, render, delivery,
};

// A card may occur more than once in the document (e.g. search and resume).
let serial = 0;
export function tutorialArtwork(id) {
  const key = Object.hasOwn(drawings, id) ? id : 'all';
  const art = background(key === 'all') + drawings[key]();
  const prefix = `tutorial-art-${++serial}-`;
  return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 320 140" preserveAspectRatio="xMidYMid meet"
    fill="none" stroke-linecap="round" stroke-linejoin="round"><defs>${definitions(art)}</defs>${art}</svg>`
    .replaceAll('id="', `id="${prefix}`).replaceAll('url(#', `url(#${prefix}`);
}
