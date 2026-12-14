import * as THREE from 'three';
import { Plate } from '../entities/Plate.js';
import { normalizeSteelGrade, PLATE_STEEL_GRADES } from '../entities/ProfileCatalog.js';
import { ClashDetector } from '../core/ClashDetector.js';
import { mirrorPlateHoles, plateHolesFit, polygonArea, validateOutline } from '../core/PlanarOutline.js';

const TYPES = [
  ['custom', 'Pieza personalizada'],
  ['beam-stiffener', 'Rigidizador de viga'],
  ['column-stiffener', 'Rigidizador de pilar'],
  ['gusset', 'Cartela de arriostramiento / cercha'],
  ['support-gusset', 'Cartela de apoyo'],
  ['base-stiffener', 'Rigidizador de placa base'],
  ['void-infill', 'Chapa cierre de alvéolo VOID'],
  ['connection-plate', 'Chapa de unión'],
  ['cover-plate', 'Cubrejunta / tapajuntas'],
  ['batten', 'Presilla de perfil compuesto'],
  ['continuity-plate', 'Chapa de continuidad'],
  ['bearing-plate', 'Chapa de asiento / transición'],
];

const PART_TEMPLATES = [
  ['stiffener-auto', 'Rigidizador de alma (auto)'],
  ['gusset-tri', 'Cartela triangular'],
  ['gusset-trap', 'Cartela trapezoidal (α ≤ 30°)'],
  ['gusset-truss', 'Cartela de cercha'],
  ['base-rib', 'Rigidizador de basa (45°)'],
  ['void-hex', 'Chapa cierre alvéolo VOID'],
  ['splice-bolts', 'Cubrejunta taladrada (2×2)'],
  ['slot-plate', 'Chapa con 2 colisos'],
  ['l-plate', 'Chapa en L / escuadra'],
  ['batten-rect', 'Presilla rectangular'],
];

/** Builds millimeter outline + optional holes (in metres!) for structural steel templates. */
export function buildPartTemplate(kind, { width = 220, height = 180, chamfer = 20, selected = null } = {}) {
  const W = Math.max(20, Number(width) || 220);
  const H = Math.max(20, Number(height) || 180);
  const c = Math.max(0, Math.min(Math.min(W, H) * 0.42, Number(chamfer) || 0));
  const hw = W / 2, hh = H / 2;

  if (kind === 'stiffener-auto') {
    const eng = selected?.type === 'profile' ? selected.engineeringData : null;
    const sw = eng ? Math.max(25, (eng.b - eng.tw) / 2) : Math.min(W, 95);
    const sh = eng ? Math.max(40, eng.h - 2 * eng.tf) : H;
    const sn = eng ? Math.max(0, Math.min(Math.min(sw, sh) * 0.35, Math.round((eng.r || 0) + (eng.r ? 4 : 0)))) : Math.max(12, c);
    const x0 = -sw / 2, x1 = sw / 2, y0 = -sh / 2, y1 = sh / 2;
    const pts = sn > 0
      ? [{ x: x0 + sn, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0 + sn, y: y1 }, { x: x0, y: y1 - sn }, { x: x0, y: y0 + sn }]
      : [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    return {
      points: pts, holes: [], role: 'beam-stiffener',
      name: eng ? `Rigidizador ${selected.designation}` : 'Rigidizador de alma',
      thickness: eng ? Math.max(8, Math.ceil((eng.tf || 10) / 2) * 2) : 10,
    };
  }
  if (kind === 'gusset-tri') {
    const pts = c > 2
      ? [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: -hh + c }, { x: -hw + c, y: hh }, { x: -hw, y: hh }]
      : [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: -hw, y: hh }];
    return { points: pts, holes: [], role: 'gusset', name: 'Cartela triangular', thickness: 12 };
  }
  if (kind === 'gusset-trap') {
    const topW = Math.max(W * 0.38, W - Math.max(c * 2, H * 0.52));
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: topW / 2, y: hh }, { x: -topW / 2, y: hh }],
      holes: [], role: 'column-stiffener', name: 'Cartela trapezoidal (α ≤ 30°)', thickness: 12,
    };
  }
  if (kind === 'gusset-truss') {
    const neck = Math.max(30, H * 0.34);
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: -hh + neck }, { x: hw * 0.25, y: hh }, { x: -hw * 0.25, y: hh }, { x: -hw, y: -hh + neck }],
      holes: [], role: 'gusset', name: 'Cartela de cercha', thickness: 12,
    };
  }
  if (kind === 'base-rib') {
    const sn = Math.max(15, c || 25);
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: -hh + Math.max(25, H * 0.22) }, { x: -hw + sn, y: hh }, { x: -hw, y: hh }],
      holes: [], role: 'base-stiffener', name: 'Rigidizador de placa base', thickness: 12,
    };
  }
  if (kind === 'void-hex') {
    const vl = selected?.voidLayout;
    const ow = vl ? vl.openingWidth : Math.max(W, 240);
    const oh = vl ? vl.openingHeight : Math.max(H, 200);
    const a = ow / 2, b = oh / 2;
    return {
      points: [{ x: -a, y: 0 }, { x: -a / 2, y: -b }, { x: a / 2, y: -b }, { x: a, y: 0 }, { x: a / 2, y: b }, { x: -a / 2, y: b }],
      holes: [], role: 'void-infill', name: 'Chapa cierre alvéolo VOID',
      thickness: selected?.tw ? Math.max(6, Math.round(selected.tw)) : 8,
    };
  }
  if (kind === 'splice-bolts') {
    const dx = Math.max(25, hw - 42) / 1000, dy = Math.max(25, hh - 42) / 1000;
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }],
      holes: [
        { x: -dx, y: -dy, diameter: 0.018 }, { x: dx, y: -dy, diameter: 0.018 },
        { x: dx, y: dy, diameter: 0.018 }, { x: -dx, y: dy, diameter: 0.018 },
      ],
      role: 'cover-plate', name: 'Cubrejunta atornillada', thickness: 12,
    };
  }
  if (kind === 'slot-plate') {
    const slotL = Math.min(0.056, Math.max(0.036, (W * 0.28) / 1000));
    const dy = Math.max(0.028, (hh - 36) / 1000);
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }],
      holes: [
        { x: 0, y: -dy, diameter: 0.018, slotLength: slotL, angle: 0 },
        { x: 0, y: dy, diameter: 0.018, slotLength: slotL, angle: 0 },
      ],
      role: 'connection-plate', name: 'Chapa con 2 colisos (junta dilatación)', thickness: 12,
    };
  }
  if (kind === 'l-plate') {
    const legW = Math.max(30, W * 0.42), legH = Math.max(30, H * 0.42);
    return {
      points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: -hh + legH }, { x: -hw + legW, y: -hh + legH }, { x: -hw + legW, y: hh }, { x: -hw, y: hh }],
      holes: [], role: 'connection-plate', name: 'Chapa en L', thickness: 12,
    };
  }
  // batten-rect
  return {
    points: [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }],
    holes: [], role: 'batten', name: 'Presilla rectangular', thickness: 10,
  };
}
const ORTHO_VIEWS = [
  ['top', 'Planta'], ['front', 'Alzado frontal'], ['right', 'Alzado lateral derecho'],
  ['left', 'Alzado lateral izquierdo'], ['back', 'Alzado posterior'],
];

function injectStyle() {
  if (document.getElementById('custom-part-editor-style')) return;
  const style = document.createElement('style');
  style.id = 'custom-part-editor-style';
  style.textContent = `
    .part-editor-overlay{z-index:1600;background:rgba(32,42,48,.34);backdrop-filter:blur(5px)}
    .part-editor{width:min(1300px,calc(100vw - 36px));height:min(820px,calc(100vh - 36px));display:grid;grid-template-rows:54px 1fr 54px;background:#faf9f5;border:1px solid #d4d7d2;border-radius:12px;overflow:hidden;box-shadow:0 24px 72px rgba(24,36,44,.22);color:#26333b;font-family:Inter,'Segoe UI',sans-serif}
    .part-editor>header,.part-editor>footer{display:flex;align-items:center;justify-content:space-between;padding:0 18px;background:#f3f2ec;border-bottom:1px solid #dddfd9}
    .part-editor>footer{border-top:1px solid #dddfd9;border-bottom:0;gap:10px}
    .part-editor h2{font-size:15px;margin:1px 0 0;font-weight:700;color:#202d35}.part-editor header span{font-size:9px;font-weight:750;letter-spacing:.12em;color:#3277a0}
    .part-editor button{border:1px solid #cfd3ce;border-radius:6px;background:#ffffff;color:#2c3a43;min-height:30px;padding:0 12px;font:600 11px/1 Inter,'Segoe UI',sans-serif;cursor:pointer;transition:background .12s,border-color .12s,color .12s}
    .part-editor button:hover{background:#f0f4f6;border-color:#93b3c4;color:#1b3646}
    .part-editor>header [data-close]{min-width:30px;padding:0 9px;font-size:17px;border-color:transparent;background:transparent;color:#5f6f78}
    .part-editor>header [data-close]:hover{background:#e7e9e4;border-color:#cfd3ce;color:#202d35}
    .part-editor>footer>div:last-child{display:flex;gap:6px;white-space:nowrap}
    .part-editor [data-create]{background:#2b75a1;border-color:#236389;color:#ffffff;font-weight:700}
    .part-editor [data-create]:hover{background:#23658c;border-color:#1c5374;color:#ffffff}
    .part-editor [data-create]:disabled{opacity:.42;cursor:not-allowed}
    .part-editor__body{min-height:0;display:grid;grid-template-columns:minmax(420px,1fr) 270px}
    .part-editor__drawing{position:relative;min-width:0;min-height:0;display:grid;place-items:center;overflow:hidden;background:#eceee9;padding:12px}
    .part-editor canvas{display:block;width:100%;height:100%;background:#ffffff;border-radius:8px;box-shadow:inset 0 0 0 1px #cfd5d8;cursor:crosshair;touch-action:none}
    .part-editor__hint{position:absolute;left:22px;bottom:20px;max-width:calc(100% - 44px);background:rgba(255,255,255,.94);color:#475863;border:1px solid #d3d8d9;border-radius:7px;padding:6px 11px;font:500 10.5px/1.35 Inter,'Segoe UI',sans-serif;box-shadow:0 3px 12px rgba(24,36,44,.08);pointer-events:none}
    .part-editor__viewtools{position:absolute;right:22px;top:20px;display:flex;gap:4px;z-index:1}
    .part-editor__viewtools button{min-width:30px;min-height:28px;padding:0 9px;background:rgba(255,255,255,.95);border-color:#cfd6d8;color:#2c3b44;font-size:11px;box-shadow:0 2px 8px rgba(24,36,44,.08)}
    .part-editor__cadbar{position:absolute;left:22px;top:20px;display:flex;flex-wrap:wrap;gap:4px;z-index:1;max-width:calc(100% - 210px);padding:4px;border-radius:8px;background:rgba(255,255,255,.94);border:1px solid #d4d8d7;box-shadow:0 3px 12px rgba(24,36,44,.09)}
    .part-editor__cadbar button{min-height:26px;padding:0 9px;background:transparent;border-color:transparent;color:#3d4d57;font-size:10.5px;border-radius:5px}
    .part-editor__cadbar button:hover{background:#eef3f6;border-color:#c6d5de;color:#1e3a4a}
    .part-editor__cadbar button.active{background:#2b75a1;border-color:#236389;color:#ffffff;font-weight:700}
    .part-editor__quick-pills{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0 8px}
    .part-editor__quick-pills button{min-height:23px;padding:0 7px;font:600 10px 'JetBrains Mono',monospace;background:#f4f5f1;border-color:#d4d8d4;color:#354650}
    .part-editor__quick-pills button:hover{background:#e4eff5;border-color:#8cb3c8;color:#1c4760}
    .part-editor__tools{overflow:auto;padding:14px;background:#faf9f5;border-left:1px solid #dddfd9;display:flex;flex-direction:column;gap:12px}
    .part-editor__simple-card{padding:12px;border:1px solid #e1e3dd;border-radius:9px;background:#fff}
    .part-editor__simple-title{display:flex;justify-content:space-between;align-items:center;margin:0 0 11px;font-size:10px;font-weight:750;letter-spacing:.08em;text-transform:uppercase;color:#52636d}
    .part-editor__tools .part-editor__simple-card label{display:grid;grid-template-columns:1fr 112px;align-items:center;gap:8px;margin:9px 0;font-size:11px;color:#4a5a63}
    .part-editor__tools .part-editor__simple-card input,.part-editor__tools .part-editor__simple-card select{height:32px}
    .part-editor__thickness{display:flex;gap:5px;margin-top:8px}
    .part-editor__thickness button{flex:1;min-width:0;padding:0 4px;min-height:25px;font:600 10px 'JetBrains Mono',monospace}
    .part-editor__measurements{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .part-editor__measurement{padding:10px;border:1px solid #e1e3dd;border-radius:8px;background:#fff}
    .part-editor__measurement span{display:block;color:#74838c;font-size:9px;letter-spacing:.06em;text-transform:uppercase}
    .part-editor__measurement b{display:block;margin-top:5px;color:#202d35;font:650 12px 'JetBrains Mono',monospace}
    .part-editor__queue{min-height:80px}
    .part-editor__queue-list{display:flex;flex-direction:column;gap:6px;max-height:230px;overflow:auto}
    .part-editor__queue-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 9px;border:1px solid #e1e3dd;border-radius:7px;background:#f8f9f6}
    .part-editor__queue-item strong{display:block;color:#2d3b44;font-size:10.5px;font-weight:650}
    .part-editor__queue-item small{display:block;margin-top:3px;color:#75838a;font:9.5px 'JetBrains Mono',monospace}
    .part-editor__queue-item button{flex:0 0 25px;min-height:25px;padding:0;border-color:#e4cccc;color:#a34848}
    .part-editor__queue-empty{margin:0;color:#7a878e;font-size:10.5px}
    .part-editor__add{width:100%;margin-top:10px}
    .part-editor [hidden]{display:none!important}
    .part-editor__group{flex:none;border:1px solid #e1e3dd;border-radius:8px;background:#ffffff;overflow:hidden}
    .part-editor__group>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;padding:9px 11px;font:700 10px/1 Inter,'Segoe UI',sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#3a4b55;background:#f5f5f0;cursor:pointer;user-select:none}
    .part-editor__group>summary::-webkit-details-marker{display:none}
    .part-editor__group>summary::after{content:'▾';font-size:10px;color:#7a8992;transition:transform .14s}
    .part-editor__group:not([open])>summary::after{transform:rotate(-90deg)}
    .part-editor__group-body{padding:9px 11px 10px}
    .part-editor__tools label{display:grid;grid-template-columns:1fr 122px;align-items:center;gap:8px;margin:6px 0;font-size:11px;color:#4a5a63}
    .part-editor__tools input,.part-editor__tools select{width:100%;min-width:0;height:28px;box-sizing:border-box;background:#ffffff;border:1px solid #cfd5d3;border-radius:5px;color:#223038;padding:0 7px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .part-editor__tools input:focus,.part-editor__tools select:focus{outline:2px solid #b5d5e6;border-color:#3a82ab}
    .part-editor__plane{padding:7px 9px;border:1px solid #dde3e5;border-radius:6px;background:#f7f9fa;color:#51626c;font-size:10px;line-height:1.45;margin-top:6px}
    .part-editor__coords{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0}.part-editor__coords label{display:grid;grid-template-columns:22px 1fr;gap:5px;align-items:center;margin:0}
    .part-editor__coord-actions{display:flex;gap:5px;margin-top:6px}.part-editor__coord-actions button{flex:1;min-height:27px;padding:0 7px;font-size:10.5px}
    .part-editor__tools [data-update-coordinate]:disabled,.part-editor__tools [data-chamfer-vertex]:disabled,.part-editor__tools [data-delete-vertex]:disabled{opacity:.4;cursor:not-allowed}
    .part-editor__tools .part-editor__snap-toggle{grid-template-columns:1fr 22px}.part-editor__tools .part-editor__snap-toggle input{width:15px;height:15px;justify-self:center;accent-color:#2b75a1}
    .part-editor__tpl-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0}.part-editor__tpl-grid label{display:flex;flex-direction:column;gap:3px;margin:0;font-size:9.5px;color:#62717a}.part-editor__tpl-grid input{height:26px}
    .part-editor__hole-chip{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;margin:4px 0;background:#f7f8f5;border:1px solid #dcded8;border-radius:5px;font:10px 'JetBrains Mono',monospace;color:#2f3e47}
    .part-editor__hole-chip button{min-height:20px;padding:0 6px;font-size:11px;border-color:#dfb8b8;background:#fff4f4;color:#a13c3c}
    .part-editor__mode-pill{display:flex;gap:4px;margin:4px 0 6px}.part-editor__mode-pill button{flex:1;min-height:26px;font-size:10px;padding:0 6px}.part-editor__mode-pill button.active{background:#2b75a1;border-color:#236389;color:#ffffff;font-weight:700}
    .part-editor__stats{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:2px}
    .part-editor__stat{padding:7px 9px;background:#ffffff;border:1px solid #e1e3dd;border-radius:7px}
    .part-editor__stat b{display:block;color:#202d35;font:650 11.5px 'JetBrains Mono',monospace}
    .part-editor__stat span{font-size:8.5px;letter-spacing:.05em;color:#74838c}
    .part-editor__toolbar{display:flex;gap:6px}.part-editor__status{font:600 10.5px 'JetBrains Mono',monospace;color:#54656f}
    .part-editor__feedback{display:grid;gap:2px;max-width:40ch;text-align:center;padding:0 8px}
    .part-editor__clash{font:600 10.5px/1.3 Inter,'Segoe UI',sans-serif;color:#9b5418}
    .part-editor [data-create].is-warning{background:#b4651c;border-color:#965011;color:#fff}
    .part-editor [data-sketch-close]{padding:0 10px}
    :root[data-theme="dark"] .part-editor{color-scheme:dark;background:#17232e;border-color:#3b4e5e;color:#eff5fa;box-shadow:0 24px 72px #080f17aa}
    :root[data-theme="dark"] .part-editor :is(header,footer,.part-editor__group>summary){background:#202f3b;border-color:#3b4e5e;color:#e4eef6}
    :root[data-theme="dark"] .part-editor h2{color:#eff5fa}
    :root[data-theme="dark"] .part-editor header span{color:#91c9ef}
    :root[data-theme="dark"] .part-editor__drawing{background:#101b24}
    :root[data-theme="dark"] .part-editor canvas{background:#15232c;box-shadow:inset 0 0 0 1px #3b4e5e}
    :root[data-theme="dark"] :is(.part-editor__tools,.part-editor__group,.part-editor__stat){background:#17232e;border-color:#3b4e5e}
    :root[data-theme="dark"] .part-editor :is(.part-editor__simple-card,.part-editor__measurement,.part-editor__queue-item){background:#17232e;border-color:#3b4e5e}
    :root[data-theme="dark"] .part-editor__simple-title,:root[data-theme="dark"] .part-editor__queue-item strong,:root[data-theme="dark"] .part-editor__measurement b{color:#e4eef6}
    :root[data-theme="dark"] .part-editor :is(.part-editor__cadbar,.part-editor__hint,.part-editor__plane,.part-editor__hole-chip){background:#202f3b;border-color:#42596b;color:#d4e4ef}
    :root[data-theme="dark"] .part-editor :is(label,.part-editor__status,.part-editor__stat span),
    :root[data-theme="dark"] .part-editor__group>summary::after{color:#aec2d0}
    :root[data-theme="dark"] .part-editor__stat b{color:#eff5fa}
    :root[data-theme="dark"] .part-editor__tools :is(input,select){background:#101b24;border-color:#4b6172;color:#e4eef6}
    :root[data-theme="dark"] .part-editor__tools :is(input,select):focus{outline-color:#80b5d7;border-color:#80b5d7}
    :root[data-theme="dark"] .part-editor button{background:#233545;border-color:#42596b;color:#dcebf5}
    :root[data-theme="dark"] .part-editor :is(header [data-close],.part-editor__cadbar button){background:transparent;border-color:transparent}
    :root[data-theme="dark"] .part-editor button:hover{background:#2b4153;border-color:#6e9bb8;color:#f4faff}
    :root[data-theme="dark"] .part-editor :is([data-create],.part-editor__cadbar button.active,.part-editor__mode-pill button.active){background:#2b75a1;border-color:#69a1c4;color:#fff}
    :root[data-theme="dark"] .part-editor [data-create]:hover{background:#23658c}
    :root[data-theme="dark"] .part-editor .part-editor__hole-chip button{background:#472d2f;border-color:#794347;color:#ffb8b4}
    :root[data-theme="dark"] .part-editor__clash{color:#ffcb98}
    :root[data-theme="dark"] .part-editor [data-create].is-warning{background:#995114;border-color:#c3844c;color:#fff}
    @media(max-width:900px){.part-editor{width:100vw;height:100dvh;border-radius:0;grid-template-rows:54px 1fr auto}.part-editor__body{grid-template-columns:1fr;grid-template-rows:minmax(180px,42dvh) minmax(0,1fr)}.part-editor__tools{border-left:0;border-top:1px solid #dddfd9}.part-editor>footer{display:grid;grid-template-columns:1fr auto;padding:8px 12px}.part-editor__toolbar{grid-column:1/-1;flex-wrap:wrap}.part-editor__feedback{text-align:left;padding:0}.part-editor__status:empty{display:none}}
    @media(max-width:400px){.part-editor>footer{grid-template-columns:1fr}.part-editor__toolbar{grid-column:auto}.part-editor footer>div:last-child{justify-self:end}}
  `;
  document.head.appendChild(style);
}

/** Draws millimetre-accurate plate outlines directly over the current orthographic model view. */
export class CustomPartEditor {
  constructor(sceneManager, options = {}) {
    this.sceneManager = sceneManager;
    this.onCreate = options.onCreate || (() => {});
    this.toast = options.toast || (() => {});
    injectStyle();
  }

  open(selected = null, { edit = false } = {}) {
    const editing = edit && selected?.params.subtype === 'gusset-custom' && selected.params.points?.length >= 3 ? selected : null;
    document.querySelector('.part-editor-overlay')?._closePartEditor?.();
    const cameraState = this._captureCameraState();
    this._stopCameraMotion();
    const activeView = ORTHO_VIEWS.some(([view]) => view === this.sceneManager.activeView)
      ? this.sceneManager.activeView
      : 'front';
    this.sceneManager.setCameraView(activeView, { fit: false });
    if (editing) this._alignToPlate(editing);
    if (selected) this.sceneManager.focusOnObject?.(selected, { animate: false, padding: 1.2 });
    else if (this.sceneManager.objects.length) {
      this.sceneManager.fitAll?.(1.2);
    } else {
      this.sceneManager.camera.position.add(cameraState.target);
      this.sceneManager.orbitControls.target.copy(cameraState.target);
      this.sceneManager.camera.updateMatrixWorld(true);
      this.sceneManager.orbitControls.update();
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay part-editor-overlay';
    overlay.innerHTML = `
      <section class="part-editor" role="dialog" aria-modal="true" aria-labelledby="part-editor-title">
        <header>
          <div><span>CREADOR DE PIEZAS</span><h2 id="part-editor-title">${editing ? 'Editar pieza' : 'Nueva pieza'}</h2></div>
          <button type="button" data-close aria-label="Cerrar editor">×</button>
        </header>
        <div class="part-editor__body">
          <div class="part-editor__drawing">
            <canvas width="1200" height="800" aria-label="Dibujar el contorno de una pieza sobre la vista ortográfica del modelo"></canvas>
            <div class="part-editor__cadbar" aria-label="Modos de dibujo CAD">
              <button type="button" data-cad-mode="contour" class="active">Polígono</button>
              <button type="button" data-cad-mode="rect">Rectángulo</button>
              <button type="button" data-cad-mode="tri">Cartela triangular</button>
            </div>
            <div class="part-editor__viewtools" aria-label="Navegación del plano"><button type="button" data-zoom-out title="Alejar">−</button><button type="button" data-zoom-in title="Acercar">+</button><button type="button" data-fit title="Encuadrar la pieza seleccionada">Encuadrar</button></div>
            <div class="part-editor__hint">Dibuja el contorno · doble clic o Enter para cerrarlo</div>
          </div>
          <aside class="part-editor__tools">
            <section class="part-editor__simple-card">
              <h3 class="part-editor__simple-title">Pieza actual</h3>
              <label>Tipo<select name="role">${TYPES.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>
              <label>Acero<select name="grade">${PLATE_STEEL_GRADES.map(grade => `<option>${grade}</option>`).join('')}</select></label>
              <label>Espesor (mm)<input name="thickness" type="number" min="0.1" max="200" step="any" value="12" aria-label="Espesor en milímetros"></label>
              <div class="part-editor__thickness" aria-label="Espesores habituales">${[6, 8, 10, 12, 15, 20, 25].map(t => `<button type="button" data-set-thick="${t}">${t}</button>`).join('')}</div>
            </section>
            <section class="part-editor__measurements" data-current-card hidden aria-label="Medidas de la pieza actual">
              <div class="part-editor__measurement"><span>Ancho</span><b data-width>—</b></div>
              <div class="part-editor__measurement"><span>Alto</span><b data-height>—</b></div>
              <div class="part-editor__measurement"><span>Espesor</span><b data-current-thickness>—</b></div>
            </section>
            <section class="part-editor__simple-card part-editor__queue">
              <h3 class="part-editor__simple-title"><span>Inventario de piezas</span><span data-queue-count>0</span></h3>
              <div class="part-editor__queue-list" data-queue-list></div>
              <p class="part-editor__queue-empty" data-queue-empty>El inventario está vacío.</p>
            </section>
            <div hidden data-legacy-controls>
              <select data-work-view>${editing ? '<option value="local">Plano de la pieza</option>' : ORTHO_VIEWS.map(([value, label]) => `<option value="${value}" ${value === activeView ? 'selected' : ''}>${label}</option>`).join('')}</select>
              <div data-plane></div><div data-offset-pills></div>
              <input name="planeOffset" type="number" value="0"><select name="snap"><option value="1" selected>1</option></select><input name="geometrySnap" type="checkbox" checked>
              <input data-coordinate-u><input data-coordinate-v><button data-add-coordinate></button><button data-update-coordinate></button>
              <input data-polar-l><input data-polar-a><button data-add-polar></button><button data-chamfer-vertex></button><button data-delete-vertex></button><button data-mirror></button><button data-mirror-h></button>
              <select data-tpl-kind>${PART_TEMPLATES.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select>
              <input data-tpl-w value="220"><input data-tpl-h value="180"><input data-tpl-c value="18"><input data-rot-angle value="90">
              <button data-apply-template></button><button data-rotate-angle></button><button data-template></button>
              <input data-hole-d value="18"><input data-slot-l value="46"><input data-slot-a value="0"><div data-hole-list></div>
              <input name="name" value="Pieza personalizada">
              <input name="color" type="color" value="#586672"><input name="bevel" type="number" min="0" max="3" step="any" value="0"><input name="radius" type="number" min="0" max="100" step="any" value="0">
              <span data-points></span><span data-area></span><span data-mass></span><span data-cursor></span><span data-snap></span>
            </div>
          </aside>
        </div>
        <footer>
          <div class="part-editor__toolbar">
            <button type="button" data-undo>Deshacer punto</button>
            <button type="button" data-clear>Limpiar</button>
            <button type="button" data-sketch-close disabled>Cerrar contorno</button>
          </div>
          <div class="part-editor__feedback"><span class="part-editor__status" data-status role="status"></span><span class="part-editor__clash" data-clash role="status" hidden></span></div>
          <div><button type="button" data-close>Cancelar</button><button type="button" data-create disabled>${editing ? 'Guardar contorno' : 'Añadir pieza'}</button><button type="button" data-finish disabled>Cargar al modelo (0)</button></div>
        </footer>
      </section>`;
    document.body.appendChild(overlay);
    overlay.tabIndex = -1;
    this._wire(overlay, selected, cameraState, editing);
  }

  _alignToPlate(plate) {
    const scene = this.sceneManager;
    const rotation = plate.mesh.getWorldQuaternion(new THREE.Quaternion());
    const center = plate.mesh.getWorldPosition(new THREE.Vector3());
    scene.camera.up.set(0, 1, 0).applyQuaternion(rotation);
    scene.camera.position.copy(center).add(new THREE.Vector3(0, 0, 2).applyQuaternion(rotation));
    scene.orbitControls.target.copy(center);
    scene.orbitControls.update();
    scene.camera.updateMatrixWorld(true);
  }

  _captureCameraState() {
    const scene = this.sceneManager;
    const camera = scene.camera;
    return {
      camera, mode: scene._cameraMode, activeView: scene.activeView,
      position: camera.position.clone(), quaternion: camera.quaternion.clone(), up: camera.up.clone(),
      zoom: camera.zoom, target: scene.orbitControls.target.clone(),
      enableRotate: scene.orbitControls.enableRotate,
    };
  }

  _stopCameraMotion() {
    const scene = this.sceneManager;
    scene.cancelCameraMotion?.();
    if (scene._cameraAnim) cancelAnimationFrame(scene._cameraAnim);
    if (scene._focusAnimFrame) cancelAnimationFrame(scene._focusAnimFrame);
    if (scene._viewFitFrame) cancelAnimationFrame(scene._viewFitFrame);
    scene._cameraAnim = null;
    scene._focusAnimFrame = null;
    scene._viewFitFrame = null;
  }

  _restoreCameraState(state) {
    if (!state) return;
    const scene = this.sceneManager;
    this._stopCameraMotion();
    scene._cameraMode = state.mode;
    scene.camera = state.camera;
    scene.camera.position.copy(state.position);
    scene.camera.quaternion.copy(state.quaternion);
    scene.camera.up.copy(state.up);
    if (Number.isFinite(state.zoom)) scene.camera.zoom = state.zoom;
    scene.camera.updateProjectionMatrix();
    scene.camera.updateMatrixWorld(true);
    scene.orbitControls.object = scene.camera;
    scene.orbitControls.target.copy(state.target);
    scene.orbitControls.enableRotate = state.enableRotate;
    scene.orbitControls.update();
    if (scene.transformControls) scene.transformControls.camera = scene.camera;
    scene.activeView = state.activeView;
    scene.gridManager?.updateForCamera(scene.camera, scene.renderer.domElement.clientHeight, state.target);
    scene._updateZoomLabel?.();
    scene._notifyCameraViewChanged?.();
  }

  _wire(overlay, selected, cameraState, editing) {
    const canvas = overlay.querySelector('canvas');
    const context = canvas.getContext('2d');
    const scale = editing ? editing.mesh.getWorldScale(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1);
    const points = editing ? editing.params.points.map(point => ({
      x: (point.x ?? point[0]) * scale.x * 1000,
      y: (point.y ?? point[1]) * scale.y * 1000,
    })) : [];
    let closed = Boolean(editing);
    let pointer = null;
    const scene = this.sceneManager;
    const rendererCanvas = scene.renderer.domElement;
    let camera = scene.camera;
    const raycaster = new THREE.Raycaster();
    const planeOrigin = new THREE.Vector3();
    const planeRight = new THREE.Vector3();
    const planeUp = new THREE.Vector3();
    const planeNormal = new THREE.Vector3();
    const workPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);

    if (selected?.mesh) {
      selected.mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(selected.mesh);
      if (!box.isEmpty()) box.getCenter(planeOrigin);
    } else {
      planeOrigin.copy(scene.orbitControls.target);
    }
    workPlane.setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);

    const imageRect = { x: 0, y: 0, width: 0, height: 0 };
    const sceneSnapshot = document.createElement('canvas');
    const darkSketch = document.documentElement.dataset.theme === 'dark';
    const sketchBackground = darkSketch ? '#15232c' : '#eef3f5';
    const majorGrid = darkSketch ? 'rgba(144,193,221,.34)' : 'rgba(22,79,112,.33)';
    const minorGrid = darkSketch ? 'rgba(144,193,221,.16)' : 'rgba(32,88,115,.12)';
    sceneSnapshot.width = rendererCanvas.width;
    sceneSnapshot.height = rendererCanvas.height;
    const snapshotContext = sceneSnapshot.getContext('2d');
    let aspectLabel = '';
    overlay.querySelector('[data-plane]').textContent = '';

    const read = (name) => overlay.querySelector(`[name="${name}"]`);
    if (editing) {
      read('role').value = editing.params.role || 'custom';
      read('name').value = editing.designation;
      read('thickness').value = (editing.params.thickness * scale.z * 1000).toFixed(3);
      read('bevel').value = ((editing.params.edgeBevel || 0) * 1000).toFixed(3);
      read('radius').value = ((editing.params.cornerRadius || 0) * 1000).toFixed(3);
      const grade = normalizeSteelGrade(editing.steelGrade);
      if (![...read('grade').options].some(option => option.value === grade)) {
        read('grade').add(new Option(grade, grade));
      }
      read('grade').value = grade;
      read('color').value = editing.color;
    }
    const basePlaneOrigin = planeOrigin.clone();
    let selectedPointIndex = -1;
    const featureCache = new WeakMap();
    const fitImageRect = () => {
      const scale = Math.min(canvas.width / rendererCanvas.width, canvas.height / rendererCanvas.height);
      const width = rendererCanvas.width * scale;
      const height = rendererCanvas.height * scale;
      imageRect.x = (canvas.width - width) / 2;
      imageRect.y = (canvas.height - height) / 2;
      imageRect.width = width;
      imageRect.height = height;
    };
    const screenToNdc = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const px = (clientX - rect.left) / rect.width * canvas.width;
      const py = (clientY - rect.top) / rect.height * canvas.height;
      if (px < imageRect.x || px > imageRect.x + imageRect.width || py < imageRect.y || py > imageRect.y + imageRect.height) return null;
      return new THREE.Vector2(
        ((px - imageRect.x) / imageRect.width) * 2 - 1,
        -((py - imageRect.y) / imageRect.height) * 2 + 1,
      );
    };
    const screenForWorld = (worldPoint) => {
      const projected = worldPoint.clone().project(camera);
      return {
        x: imageRect.x + (projected.x + 1) * 0.5 * imageRect.width,
        y: imageRect.y + (1 - projected.y) * 0.5 * imageRect.height,
        depth: projected.z,
      };
    };
    const syncPlaneBasis = () => {
      camera = scene.camera;
      camera.updateMatrixWorld(true);
      const rotation = editing?.mesh.getWorldQuaternion(new THREE.Quaternion()) || camera.quaternion;
      planeRight.set(1, 0, 0).applyQuaternion(rotation).normalize();
      planeUp.set(0, 1, 0).applyQuaternion(rotation).normalize();
      planeNormal.crossVectors(planeRight, planeUp).normalize();
      if (editing) editing.mesh.getWorldPosition(planeOrigin);
      else if (selected?.mesh) {
        selected.mesh.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(selected.mesh);
        if (!box.isEmpty()) box.getCenter(planeOrigin);
      } else planeOrigin.copy(scene.orbitControls.target);
      basePlaneOrigin.copy(planeOrigin);
      aspectLabel = overlay.querySelector('[data-work-view]').selectedOptions[0]?.textContent || 'Vista ortogonal';
      const reference = selected ? ` · referencia: ${selected.designation || selected.type}` : ' · sin elemento de referencia';
      overlay.querySelector('[data-plane]').textContent = `${aspectLabel}${reference} · origen en el centro de la referencia · espesor perpendicular al plano · escala real en mm.`;
      workPlane.setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);
    };
    const pointWorld = (point) => planeOrigin.clone()
      .addScaledVector(planeRight, point.x / 1000)
      .addScaledVector(planeUp, point.y / 1000);
    const pointCanvas = (point) => screenForWorld(pointWorld(point));
    const snapTargets = [];
    const projectedEdges = [];
    let visibilityRoots = [];
    const collectSnapGeometry = () => {
      snapTargets.length = 0;
      projectedEdges.length = 0;
      // Snap to ALL visible objects in the scene (not only the single selected object),
      // so students can trace gussets/stiffeners cleanly between columns, beams and diagonals!
      const roots = scene.objects.filter((object) => object?.mesh && object !== editing).map((object) => object.mesh);
      const visible = (object) => {
        for (let current = object; current; current = current.parent) if (!current.visible) return false;
        return true;
      };
      visibilityRoots = (scene.getSelectableObjects?.() || roots).filter(visible);
      const seenVertices = new Set();
      roots.forEach((root) => {
        root.updateWorldMatrix(true, true);
        root.traverse((child) => {
        if (!child.isMesh || !child.geometry?.attributes?.position || !visible(child)) return;
        let features = featureCache.get(child.geometry);
        if (!features) {
          const edgeGeometry = new THREE.EdgesGeometry(child.geometry, 12);
          const positions = edgeGeometry.attributes.position;
          const edges = [];
          const vertices = new Map();
          if (positions) {
            for (let i = 0; i + 1 < positions.count; i += 2) {
              const a = new THREE.Vector3().fromBufferAttribute(positions, i);
              const b = new THREE.Vector3().fromBufferAttribute(positions, i + 1);
              if (a.distanceToSquared(b) < 1e-16) continue;
              edges.push([a, b]);
              for (const point of [a, b]) {
                const key = `${Math.round(point.x * 1e6)}:${Math.round(point.y * 1e6)}:${Math.round(point.z * 1e6)}`;
                if (!vertices.has(key)) vertices.set(key, point.clone());
              }
            }
          }
          edgeGeometry.dispose();
          features = { edges, vertices: [...vertices.values()] };
          featureCache.set(child.geometry, features);
        }
        const world = (point) => point.clone().applyMatrix4(child.matrixWorld);
        for (const [localA, localB] of features.edges) {
          const start = world(localA);
          const end = world(localB);
          const a = screenForWorld(start);
          const b = screenForWorld(end);
          if (a.depth < -1 || a.depth > 1 || b.depth < -1 || b.depth > 1) continue;
          const aUV = { x: start.clone().sub(planeOrigin).dot(planeRight) * 1000, y: start.clone().sub(planeOrigin).dot(planeUp) * 1000 };
          const bUV = { x: end.clone().sub(planeOrigin).dot(planeRight) * 1000, y: end.clone().sub(planeOrigin).dot(planeUp) * 1000 };
          projectedEdges.push({ a, b, aUV, bUV, aWorld: start, bWorld: end });
          // Midpoint snap target for every visible background edge
          const midWorld = start.clone().add(end).multiplyScalar(0.5);
          const midScreen = screenForWorld(midWorld);
          if (midScreen.depth >= -1 && midScreen.depth <= 1 && Math.hypot(b.x - a.x, b.y - a.y) > 10) {
            snapTargets.push({ screen: midScreen, uv: { x: (aUV.x + bUV.x) / 2, y: (aUV.y + bUV.y) / 2 }, world: midWorld, kind: 'PUNTO MEDIO' });
          }
        }
        for (const localVertex of features.vertices) {
          const vertex = world(localVertex);
          const screen = screenForWorld(vertex);
          if (screen.depth < -1 || screen.depth > 1) continue;
          const key = `${Math.round(screen.x * 100)}:${Math.round(screen.y * 100)}:${Math.round(screen.depth * 1e6)}`;
          if (seenVertices.has(key)) continue;
          seenVertices.add(key);
          const delta = vertex.clone().sub(planeOrigin);
          snapTargets.push({ screen, uv: { x: delta.dot(planeRight) * 1000, y: delta.dot(planeUp) * 1000 }, world: vertex, kind: 'VÉRTICE' });
        }
        });
      });
      const referenceObjects = scene.objects.filter(object => object !== editing);
      for (const object of referenceObjects) {
        if (!object.getInertiaReferences || !visible(object.mesh)) continue;
        const references = object.getInertiaReferences();
        for (const ref of references.points) {
          const screen = screenForWorld(ref.point);
          if (screen.depth < -1 || screen.depth > 1) continue;
          const delta = ref.point.clone().sub(planeOrigin);
          snapTargets.push({ screen, uv: { x: delta.dot(planeRight) * 1000, y: delta.dot(planeUp) * 1000 }, world: ref.point, kind: 'CENTRO C' });
        }
        for (const ref of references.segments) {
          const a = screenForWorld(ref.a), b = screenForWorld(ref.b);
          if (a.depth < -1 || a.depth > 1 || b.depth < -1 || b.depth > 1) continue;
          const toUV = point => { const delta = point.clone().sub(planeOrigin); return { x: delta.dot(planeRight) * 1000, y: delta.dot(planeUp) * 1000 }; };
          projectedEdges.push({ a, b, aUV: toUV(ref.a), bUV: toUV(ref.b), aWorld: ref.a, bWorld: ref.b, kind: `EJE ${ref.axis.toUpperCase()}` });
        }
      }
    };
    const updatePlaneOffset = () => {
      planeOrigin.copy(basePlaneOrigin).addScaledVector(planeNormal, (Number(read('planeOffset')?.value) || 0) / 1000);
      workPlane.setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);
      collectSnapGeometry();
      draw();
    };

    const setSnapshotDimensions = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      if (sceneSnapshot.width !== rendererCanvas.width || sceneSnapshot.height !== rendererCanvas.height) {
        sceneSnapshot.width = rendererCanvas.width;
        sceneSnapshot.height = rendererCanvas.height;
      }
      fitImageRect();
    };
    const refreshImageRect = () => {
      fitImageRect();
    };
    const refreshSceneSnapshot = () => {
      try {
        scene.renderer.render(scene.scene, camera);
        snapshotContext.clearRect(0, 0, sceneSnapshot.width, sceneSnapshot.height);
        snapshotContext.drawImage(rendererCanvas, 0, 0);
      } catch {
        snapshotContext.fillStyle = sketchBackground;
        snapshotContext.fillRect(0, 0, sceneSnapshot.width, sceneSnapshot.height);
      }
    };

    const bounds = () => {
      if (!points.length) return { width: 0, height: 0, minX: 0, minY: 0, centerX: 0, centerY: 0 };
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const minX = Math.min(...xs); const maxX = Math.max(...xs);
      const minY = Math.min(...ys); const maxY = Math.max(...ys);
      return { minX, minY, width: maxX - minX, height: maxY - minY, centerX: (minX + maxX) / 2, centerY: (minY + maxY) / 2 };
    };
    const clashDetector = new ClashDetector(scene, { tolerance: 0.00005, includeInvisible: true });
    // Store holes in sketch mm coordinates relative to the centroid-centered plate (metres in Plate).
    let holes = editing?.params.holes ? structuredClone(editing.params.holes) : [];
    let drawMode = 'contour'; // 'contour' | 'rect' | 'tri' | 'chamfer' | 'hole' | 'slot'
    let shapeAnchor = null;   // first corner for 2-click rect / right-triangle gusset
    let dragVertexIndex = -1;
    let pointerUV = null;
    let lastSnapKind = 'REJILLA';
    let alignGuideX = null;
    let alignGuideY = null;
    const setDrawMode = (mode) => {
      drawMode = mode;
      shapeAnchor = null;
      overlay.querySelectorAll('[data-draw-mode], [data-cad-mode]').forEach(b => {
        const m = b.dataset.cadMode || b.dataset.drawMode;
        b.classList.toggle('active', m === drawMode);
      });
    };
    const holeListEl = overlay.querySelector('[data-hole-list]');
    const renderHoleList = () => {
      if (!holeListEl) return;
      holeListEl.innerHTML = holes.map((h, i) => {
        const label = h.slotLength > 0
          ? `Coliso ${Math.round(h.slotLength * 1000)}×${Math.round((h.diameter || 0.018) * 1000)} (${(h.x * 1000).toFixed(0)}, ${(h.y * 1000).toFixed(0)})`
          : `Ø${Math.round((h.diameter || (h.radius || 0.009) * 2) * 1000)} (${(h.x * 1000).toFixed(0)}, ${(h.y * 1000).toFixed(0)})`;
        return `<div class="part-editor__hole-chip"><span>${label}</span><button type="button" data-del-hole="${i}" aria-label="Eliminar hueco">×</button></div>`;
      }).join('');
    };
    holeListEl?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-hole]');
      if (!btn) return;
      holes.splice(Number(btn.dataset.delHole), 1);
      renderHoleList(); draw();
    });
    renderHoleList();
    const warn = overlay.querySelector('[data-clash]');
    const createButton = overlay.querySelector('[data-create]');
    const primaryLabel = createButton.textContent.trim();
    const finishButton = overlay.querySelector('[data-finish]');
    const queueListEl = overlay.querySelector('[data-queue-list]');
    const queuedPieces = [];
    let nextPieceNumber = 1;
    let committed = false;
    if (editing) {
      finishButton.hidden = true;
      overlay.querySelector('[data-current-card]').hidden = true;
      overlay.querySelector('.part-editor__queue').hidden = true;
      overlay.querySelector('[data-set-thick]')?.closest('.part-editor__thickness')?.setAttribute('hidden', '');
      overlay.querySelector('.part-editor__simple-title').textContent = 'Pieza';
    }
    let preview = null;
    let previewKey = '';
    let geometryIssue = '';
    let acknowledged = false;
    let clashes = [];
    const resetPreview = () => {
      preview?._disposeMesh();
      preview = null;
      geometryIssue = '';
      acknowledged = false;
      clashes = [];
    };
    const renderQueue = () => {
      overlay.querySelector('[data-queue-count]').textContent = String(queuedPieces.length);
      overlay.querySelector('[data-queue-empty]').hidden = queuedPieces.length > 0;
      finishButton.hidden = editing || queuedPieces.length === 0;
      finishButton.textContent = `Cargar al modelo (${queuedPieces.length})`;
      finishButton.disabled = editing || queuedPieces.length === 0;
      queueListEl.innerHTML = queuedPieces.map((item, index) => `
        <div class="part-editor__queue-item">
          <div><strong>${index + 1}. ${item.name}</strong><small>${item.width.toFixed(0)} × ${item.height.toFixed(0)} × ${item.thickness.toFixed(1)} mm</small></div>
          <button type="button" data-remove-prepared="${index}" aria-label="Quitar ${item.name}">×</button>
        </div>`).join('');
    };
    queueListEl.addEventListener('click', event => {
      const button = event.target.closest('[data-remove-prepared]');
      if (!button) return;
      const [removed] = queuedPieces.splice(Number(button.dataset.removePrepared), 1);
      removed?.plate?._disposeMesh();
      renderQueue();
      draw();
    });
    renderQueue();
    const updatePreview = () => {
      const thickness = read('thickness').valueAsNumber;
      const bevel = read('bevel').valueAsNumber || 0;
      const radius = read('radius').valueAsNumber || 0;
      const key = JSON.stringify([points, closed, thickness, bevel, radius, holes, planeOrigin.toArray()]);
      if (key === previewKey) return;
      previewKey = key;
      resetPreview();
      const outlineError = closed ? validateOutline(points) : '';
      if (!closed) return;
      geometryIssue = outlineError;
      if (outlineError) return;
      if (!read('thickness').validity.valid || !(thickness > 0)) {
        geometryIssue = 'Espesor fuera de rango.';
        return;
      }
      const maxBevel = Math.min(3, thickness * 0.35 / scale.z);
      if (!read('bevel').validity.valid || bevel > maxBevel + 1e-9) {
        geometryIssue = `Bisel máximo de ${maxBevel.toLocaleString('es-ES', { maximumFractionDigits: 2 })} mm para esta chapa.`;
        return;
      }
      if (!read('radius').validity.valid) {
        geometryIssue = 'Radio fuera de rango.';
        return;
      }
      const box = bounds();
      const centerX = editing ? 0 : box.centerX;
      const centerY = editing ? 0 : box.centerY;
      const local = points.map(point => ({
        x: (point.x - centerX) / (1000 * scale.x),
        y: (point.y - centerY) / (1000 * scale.y),
      }));
      preview = new Plate('gusset-custom', box.width / (1000 * Math.abs(scale.x)), box.height / (1000 * Math.abs(scale.y)), thickness / (1000 * Math.abs(scale.z)), {
        points: local,
        edgeBevel: Math.max(0, bevel / 1000),
        cornerRadius: Math.max(0, radius / 1000),
        holes,
        fabricationGeometry: editing ? editing.params.fabricationGeometry : 'inset-v1',
        workPlane: { origin: planeOrigin.toArray(), normal: planeNormal.toArray(), u: planeRight.toArray(), v: planeUp.toArray(), drawingUnits: 'mm' },
      });
      preview.mesh.position.copy(planeOrigin)
        .addScaledVector(planeRight, centerX / 1000)
        .addScaledVector(planeUp, centerY / 1000);
      preview.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(planeRight, planeUp, planeNormal));
      preview.mesh.scale.copy(scale);
      preview.mesh.updateMatrixWorld(true);
      if (holes.length && !plateHolesFit(holes, preview.getFaceOutline(), preview.getHoleBevelClearance())) {
        geometryIssue = 'Revise el margen de los huecos al contorno y el bisel.';
        return;
      }
      if (!preview.hasValidBevelCap()) {
        geometryIssue = 'Reduzca el bisel para que no deforme el contorno.';
        return;
      }
      clashes = clashDetector.detect(preview, {
        objects: scene.objects.filter(object => object !== editing),
        refinePlates: true,
        excludeTypes: ['weld', 'fastener'],
      });
    };
    const drawGrid = () => {
      const selectedStep = Number(read('snap').value);
      const snap = selectedStep > 0 ? selectedStep : 10;
      const origin = screenForWorld(planeOrigin);
      const oneMm = screenForWorld(planeOrigin.clone().addScaledVector(planeRight, 0.001));
      const pxPerMm = Math.hypot(oneMm.x - origin.x, oneMm.y - origin.y);
      const factor = Math.max(1, Math.ceil(8 / Math.max(0.001, snap * pxPerMm)));
      const stepMm = snap * factor;
      const stepPx = stepMm * pxPerMm;
      if (!Number.isFinite(stepPx) || stepPx < 1 || stepPx > 2000) return;
      const left = imageRect.x; const top = imageRect.y;
      const right = left + imageRect.width; const bottom = top + imageRect.height;
      const ox = origin.x; const oy = origin.y;
      const firstX = ox + Math.ceil((left - ox) / stepPx) * stepPx;
      const firstY = oy + Math.ceil((top - oy) / stepPx) * stepPx;
      context.lineWidth = 1;
      for (let x = firstX, i = Math.ceil((left - ox) / stepPx); x < right; x += stepPx, i += 1) {
        context.strokeStyle = i % 10 === 0 ? majorGrid : minorGrid;
        context.beginPath(); context.moveTo(x, top); context.lineTo(x, bottom); context.stroke();
      }
      for (let y = firstY, i = Math.ceil((top - oy) / stepPx); y < bottom; y += stepPx, i += 1) {
        context.strokeStyle = i % 10 === 0 ? majorGrid : minorGrid;
        context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
      }
      context.setLineDash([5, 4]);
      context.strokeStyle = darkSketch ? '#71b9e8' : 'rgba(0,105,165,.75)';
      context.beginPath(); context.moveTo(ox, top); context.lineTo(ox, bottom); context.moveTo(left, oy); context.lineTo(right, oy); context.stroke();
      context.setLineDash([]);
      context.fillStyle = darkSketch ? '#a7d8f6' : '#143c54'; context.beginPath(); context.arc(ox, oy, 4, 0, Math.PI * 2); context.fill();
    };
    const updateStats = (validationMessage = '') => {
      const box = bounds();
      updatePreview();
      const valid = Boolean(preview && !geometryIssue);
      const areaMm2 = polygonArea(points);
      const thickMm = Math.max(0.1, Number(read('thickness').value) || 12);
      const massKg = areaMm2 * thickMm * 7.85e-6;
      overlay.querySelector('[data-points]').textContent = String(points.length);
      overlay.querySelector('[data-width]').textContent = `${box.width.toFixed(1)} mm`;
      overlay.querySelector('[data-height]').textContent = `${box.height.toFixed(1)} mm`;
      overlay.querySelector('[data-area]').textContent = `${areaMm2.toFixed(1)} mm²`;
      const currentCard = overlay.querySelector('[data-current-card]');
      if (currentCard) currentCard.hidden = editing || !valid;
      const currentThickness = overlay.querySelector('[data-current-thickness]');
      if (currentThickness) currentThickness.textContent = `${thickMm.toFixed(1)} mm`;
      const massEl = overlay.querySelector('[data-mass]');
      if (massEl) massEl.textContent = `${massKg.toFixed(2)} kg`;
      createButton.disabled = !valid;
      finishButton.disabled = editing || queuedPieces.length === 0;
      finishButton.textContent = `Cargar al modelo (${queuedPieces.length})`;
      overlay.querySelector('[data-update-coordinate]').disabled = selectedPointIndex < 0 || selectedPointIndex >= points.length;
      overlay.querySelector('[data-chamfer-vertex]').disabled = selectedPointIndex < 0 || points.length < 3;
      overlay.querySelector('[data-delete-vertex]').disabled = selectedPointIndex < 0 || points.length <= (closed ? 3 : 1);
      overlay.querySelector('[data-work-view]').disabled = Boolean(editing || points.length || queuedPieces.length);
      overlay.querySelector('[data-sketch-close]').disabled = closed || points.length < 3;
      overlay.querySelector('[data-mirror]').disabled = !points.length;
      overlay.querySelector('[data-mirror-h]').disabled = !points.length;
      const status = closed ? (geometryIssue || 'Contorno válido.')
        : selectedPointIndex >= 0 ? `Vértice ${selectedPointIndex + 1} seleccionado.` : '';
      overlay.querySelector('[data-status]').textContent = validationMessage || status;
      warn.hidden = !valid || !clashes.length;
      const names = clashes.slice(0, 2).map(({ other }) => other.designation || other.type);
      const count = clashes.length > names.length ? ` +${clashes.length - names.length}` : '';
      const clashLabel = clashes.some(clash => clash.confirmed) ? 'Solape de placas' : 'Posible interferencia';
      warn.textContent = warn.hidden ? '' : `${clashLabel} · ${names.join(', ')}${count}`;
      createButton.classList.toggle('is-warning', !warn.hidden);
      createButton.textContent = !warn.hidden && acknowledged ? 'Confirmar con aviso' : primaryLabel;
      overlay.dispatchEvent(new CustomEvent('part-outline-changed', {
        bubbles: true, detail: { points: points.map(point => ({ x: point.x, y: point.y })), closed, valid },
      }));
    };
    const draw = () => {
      updatePreview();
      refreshImageRect();
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = darkSketch ? '#101b24' : '#e6edf0';
      context.fillRect(0, 0, canvas.width, canvas.height);
      try {
        context.drawImage(sceneSnapshot, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
      } catch {
        context.fillStyle = sketchBackground; context.fillRect(imageRect.x, imageRect.y, imageRect.width, imageRect.height);
      }
      context.save();
      context.beginPath(); context.rect(imageRect.x, imageRect.y, imageRect.width, imageRect.height); context.clip();
      context.fillStyle = darkSketch ? 'rgba(13,25,34,.18)' : 'rgba(226,238,244,.18)'; context.fillRect(imageRect.x, imageRect.y, imageRect.width, imageRect.height);
      drawGrid();
      queuedPieces.forEach((item, index) => {
        if (item.points.length < 3) return;
        const projected = item.points.map(pointCanvas);
        context.beginPath();
        context.moveTo(projected[0].x, projected[0].y);
        projected.slice(1).forEach(point => context.lineTo(point.x, point.y));
        context.closePath();
        context.fillStyle = index % 2 ? 'rgba(35,151,126,.13)' : 'rgba(26,125,177,.13)';
        context.strokeStyle = index % 2 ? '#27a183' : '#2585b6';
        context.lineWidth = Math.max(2, canvas.width / 800);
        context.fill(); context.stroke();
        const center = projected.reduce((sum, point) => ({ x: sum.x + point.x / projected.length, y: sum.y + point.y / projected.length }), { x: 0, y: 0 });
        const tag = `PIEZA ${index + 1}`;
        context.font = `700 ${Math.max(10, Math.round(canvas.width / 110))}px Inter, sans-serif`;
        const tagWidth = context.measureText(tag).width + 12;
        context.fillStyle = darkSketch ? 'rgba(13,25,34,.88)' : 'rgba(255,255,255,.92)';
        context.fillRect(center.x - tagWidth / 2, center.y - 10, tagWidth, 20);
        context.fillStyle = darkSketch ? '#d7effc' : '#264756';
        context.textAlign = 'center'; context.textBaseline = 'middle';
        context.fillText(tag, center.x, center.y);
      });
      if (points.length) {
        context.beginPath();
        const addPath = (ring, project, closeRing) => {
          const first = project(ring[0]);
          context.moveTo(first.x, first.y);
          ring.slice(1).forEach(point => {
            const projected = project(point);
            context.lineTo(projected.x, projected.y);
          });
          if (closeRing) context.closePath();
        };
        if (preview && !geometryIssue) {
          const project = point => screenForWorld(new THREE.Vector3(point.x, point.y, 0).applyMatrix4(preview.mesh.matrixWorld));
          addPath(preview.getFaceOutline(), project, true);
          preview.getHoleOutlines().forEach(ring => addPath(ring, project, true));
        } else {
          addPath(points, pointCanvas, closed);
          if (!closed && pointer) context.lineTo(pointer.x, pointer.y);
        }
        context.fillStyle = closed ? 'rgba(26,125,177,.34)' : 'rgba(26,125,177,.18)';
        context.fill('evenodd');
        context.strokeStyle = geometryIssue ? (darkSketch ? '#f8908b' : '#b53532')
          : clashes.length > 0 ? (darkSketch ? '#ffae6b' : '#a64e05') : (darkSketch ? '#67c3f6' : '#0879b7');
        context.lineWidth = Math.max(2, canvas.width / 700); context.stroke();
        // Edge length (mm) labels + midpoint insert handles (+)
        const edgeCount = closed ? points.length : Math.max(0, points.length - 1);
        context.font = `600 ${Math.max(10, Math.round(canvas.width / 100))}px 'JetBrains Mono', monospace`;
        context.textAlign = 'center'; context.textBaseline = 'middle';
        for (let i = 0; i < edgeCount; i++) {
          const a = points[i], b = points[(i + 1) % points.length];
          const lenMm = Math.hypot(b.x - a.x, b.y - a.y);
          const sa = pointCanvas(a), sb = pointCanvas(b);
          const pxLen = Math.hypot(sb.x - sa.x, sb.y - sa.y);
          const mx = (sa.x + sb.x) / 2, my = (sa.y + sb.y) / 2;
          if (pxLen > 36) {
            const label = `${lenMm.toFixed(lenMm % 1 ? 1 : 0)} mm`;
            const tw = context.measureText(label).width + 8;
            context.fillStyle = 'rgba(18,32,45,.86)';
            context.fillRect(mx - tw / 2, my - 9, tw, 18);
            context.fillStyle = '#e8f5ff';
            context.fillText(label, mx, my);
          }
          if (closed && pxLen > 24) {
            context.beginPath(); context.arc(mx, my + (pxLen > 36 ? 14 : 0), 4, 0, Math.PI * 2);
            context.fillStyle = '#ffffff'; context.fill();
            context.strokeStyle = '#0c7fb8'; context.lineWidth = 1.5; context.stroke();
          }
        }
        // Live rubber-band length & angle readout while sketching open contour
        if (!closed && points.length && pointer && pointerUV) {
          const prev = points.at(-1);
          const dx = pointerUV.x - prev.x, dy = pointerUV.y - prev.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.5) {
            const ang = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
            const prevScreen = pointCanvas(prev);
            const rx = (prevScreen.x + pointer.x) / 2, ry = (prevScreen.y + pointer.y) / 2 - 14;
            const txt = `${dist.toFixed(1)} mm · ${ang.toFixed(1)}°`;
            const tw = context.measureText(txt).width + 10;
            context.fillStyle = 'rgba(202,90,14,.92)';
            context.fillRect(rx - tw / 2, ry - 9, tw, 18);
            context.fillStyle = '#ffffff';
            context.fillText(txt, rx, ry);
          }
        }
        // Interior angle labels at closed corners (helps verify α ≤ 30° & 45°/90° cuts)
        if (closed && points.length >= 3 && points.length <= 12) {
          context.font = `600 ${Math.max(9, Math.round(canvas.width / 120))}px 'JetBrains Mono', monospace`;
          for (let i = 0; i < points.length; i++) {
            const prev = points[(i - 1 + points.length) % points.length];
            const curr = points[i];
            const next = points[(i + 1) % points.length];
            const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
            const v2x = next.x - curr.x, v2y = next.y - curr.y;
            const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
            if (l1 < 5 || l2 < 5) continue;
            const cos = THREE.MathUtils.clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
            const deg = Math.acos(cos) * 180 / Math.PI;
            if (Math.abs(deg - 90) < 0.4) continue; // skip obvious 90° corners to keep view clean
            const p = pointCanvas(curr);
            context.fillStyle = 'rgba(20,54,78,.86)';
            context.fillText(`${deg.toFixed(1)}°`, p.x, p.y - 13);
          }
        }
        points.forEach((point, index) => {
          const p = pointCanvas(point);
          context.beginPath(); context.arc(p.x, p.y, index === selectedPointIndex ? 8 : index === 0 ? 6 : 4.5, 0, Math.PI * 2);
          context.fillStyle = index === selectedPointIndex ? '#37b6ff' : index === 0 ? '#ff9f2e' : '#f7fbff'; context.fill();
          context.strokeStyle = '#185a86'; context.lineWidth = 2; context.stroke();
        });
      }
      // Live preview for 2-click Rectangle / Right-Triangle Gusset
      if ((drawMode === 'rect' || drawMode === 'tri') && shapeAnchor && pointerUV) {
        const previewPts = drawMode === 'rect'
          ? [shapeAnchor, { x: pointerUV.x, y: shapeAnchor.y }, pointerUV, { x: shapeAnchor.x, y: pointerUV.y }]
          : [shapeAnchor, { x: pointerUV.x, y: shapeAnchor.y }, { x: shapeAnchor.x, y: pointerUV.y }];
        context.save();
        context.beginPath();
        previewPts.forEach((pt, idx) => { const s = pointCanvas(pt); idx ? context.lineTo(s.x, s.y) : context.moveTo(s.x, s.y); });
        context.closePath();
        context.fillStyle = 'rgba(14,165,233,.24)'; context.fill();
        context.setLineDash([6, 4]); context.strokeStyle = '#0284c7'; context.lineWidth = 2; context.stroke();
        const dw = Math.abs(pointerUV.x - shapeAnchor.x), dh = Math.abs(pointerUV.y - shapeAnchor.y);
        const mid = pointCanvas({ x: (shapeAnchor.x + pointerUV.x) / 2, y: (shapeAnchor.y + pointerUV.y) / 2 });
        context.setLineDash([]);
        context.font = `600 11px 'JetBrains Mono', monospace`; context.textAlign = 'center';
        context.fillStyle = 'rgba(18,32,45,.9)'; context.fillRect(mid.x - 58, mid.y - 10, 116, 20);
        context.fillStyle = '#fff'; context.fillText(`${dw.toFixed(0)} × ${dh.toFixed(0)} mm`, mid.x, mid.y);
        context.restore();
      }
      // Smart horizontal / vertical alignment guides to existing sketch vertices
      if (pointer && (alignGuideX != null || alignGuideY != null)) {
        context.save();
        context.setLineDash([4, 4]); context.strokeStyle = 'rgba(14,165,233,.7)'; context.lineWidth = 1;
        if (alignGuideX != null) { context.beginPath(); context.moveTo(alignGuideX, imageRect.y); context.lineTo(alignGuideX, imageRect.y + imageRect.height); context.stroke(); }
        if (alignGuideY != null) { context.beginPath(); context.moveTo(imageRect.x, alignGuideY); context.lineTo(imageRect.x + imageRect.width, alignGuideY); context.stroke(); }
        context.restore();
      }
      if (pointer) {
        // Distinct CAD snap glyph at cursor
        context.save();
        context.strokeStyle = lastSnapKind === 'VÉRTICE' ? '#16a34a' : lastSnapKind === 'PUNTO MEDIO' ? '#d97706' : lastSnapKind === 'CENTRO C' ? '#0284c7' : '#e6543d';
        context.lineWidth = 2;
        if (lastSnapKind === 'VÉRTICE') {
          context.strokeRect(pointer.x - 6, pointer.y - 6, 12, 12);
        } else if (lastSnapKind === 'PUNTO MEDIO') {
          context.beginPath(); context.moveTo(pointer.x, pointer.y - 7); context.lineTo(pointer.x + 7, pointer.y + 6); context.lineTo(pointer.x - 7, pointer.y + 6); context.closePath(); context.stroke();
        } else {
          context.beginPath(); context.arc(pointer.x, pointer.y, 5.5, 0, Math.PI * 2);
          context.fillStyle = drawMode === 'contour' ? '#e6543d' : '#0ea5e9'; context.fill(); context.strokeStyle = '#fff'; context.stroke();
        }
        context.restore();
      }
      context.restore();
      updateStats();
    };

    const fromEvent = (event, constrain = true) => {
      const ndc = screenToNdc(event.clientX, event.clientY);
      if (!ndc) return null;
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.ray.intersectPlane(workPlane, new THREE.Vector3());
      if (!hit) return null;
      const delta = hit.sub(planeOrigin);
      let point = { x: delta.dot(planeRight) * 1000, y: delta.dot(planeUp) * 1000 };
      let snapKind = 'LIBRE';
      const rect = canvas.getBoundingClientRect();
      const mouseX = (event.clientX - rect.left) / rect.width * canvas.width;
      const mouseY = (event.clientY - rect.top) / rect.height * canvas.height;
      const pixelScale = canvas.width / Math.max(1, rect.width);
      let closest = null;
      const limit = 12 * pixelScale;
      if (!closed && points.length >= 3) {
        const first = pointCanvas(points[0]);
        if (Math.hypot(first.x - mouseX, first.y - mouseY) <= 11 * pixelScale) {
          closest = { uv: points[0], kind: 'CIERRE' };
        }
      }
      if (!closest && read('geometrySnap').checked && !event.altKey) {
        const candidates = [];
        for (const target of snapTargets) {
          const distance = Math.hypot(target.screen.x - mouseX, target.screen.y - mouseY);
          if (distance < limit) candidates.push({ ...target, score: distance - 3 * pixelScale });
        }
        for (const edge of projectedEdges) {
          const dx = edge.b.x - edge.a.x; const dy = edge.b.y - edge.a.y;
          const length2 = dx * dx + dy * dy;
          if (length2 < 1e-8) continue;
          const t = THREE.MathUtils.clamp(((mouseX - edge.a.x) * dx + (mouseY - edge.a.y) * dy) / length2, 0, 1);
          const sx = edge.a.x + dx * t; const sy = edge.a.y + dy * t;
          const distance = Math.hypot(sx - mouseX, sy - mouseY);
          if (distance < limit) {
            candidates.push({
              score: distance,
              world: edge.aWorld.clone().lerp(edge.bWorld, t),
              screen: { x: sx, y: sy, depth: edge.a.depth + (edge.b.depth - edge.a.depth) * t },
              uv: { x: edge.aUV.x + (edge.bUV.x - edge.aUV.x) * t, y: edge.aUV.y + (edge.bUV.y - edge.aUV.y) * t },
              kind: edge.kind || 'ARISTA',
            });
          }
        }
        candidates.sort((a, b) => a.score - b.score || a.screen.depth - b.screen.depth);
        closest = candidates.slice(0, 8).find(candidate => {
          if (candidate.kind.startsWith('EJE ') || candidate.kind === 'CENTRO C') return true;
          const x = ((candidate.screen.x - imageRect.x) / imageRect.width) * 2 - 1;
          const y = 1 - ((candidate.screen.y - imageRect.y) / imageRect.height) * 2;
          raycaster.setFromCamera(new THREE.Vector2(x, y), camera);
          const hits = raycaster.intersectObjects(visibilityRoots, true);
          const visibleHits = scene.visibleSectionHits?.(hits) || hits;
          const front = visibleHits.find(hit => {
            for (let object = hit.object; object; object = object.parent) if (!object.visible) return false;
            return true;
          });
          return !front || raycaster.ray.origin.distanceTo(candidate.world) <= front.distance + 0.00005;
        });
      }
      if (closest) {
        point = { ...closest.uv };
        snapKind = closest.kind;
      } else {
        const step = Number(read('snap').value);
        if (step > 0 && !event.altKey) {
          point.x = Math.round(point.x / step) * step;
          point.y = Math.round(point.y / step) * step;
          snapKind = 'REJILLA';
        }
      }
      if (constrain && event.shiftKey && points.length && snapKind !== 'CIERRE') {
        const previous = points.at(-1);
        const dx = point.x - previous.x, dy = point.y - previous.y;
        const r = Math.hypot(dx, dy);
        // Snap to nearest 45-degree increment (0°, 45°, 90°, 135°, ...) for crisp gussets & orthogonal lines
        const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        point.x = previous.x + Math.cos(snappedAngle) * r;
        point.y = previous.y + Math.sin(snappedAngle) * r;
        snapKind = Math.abs(Math.sin(snappedAngle * 2)) < 0.01 ? 'ESCUADRA' : '45°';
      }
      alignGuideX = null; alignGuideY = null;
      if (!closest && !event.altKey && points.length) {
        const tol = 6 * pixelScale;
        for (const existing of points) {
          const sc = pointCanvas(existing);
          if (Math.abs(sc.x - mouseX) < tol) { point.x = existing.x; alignGuideX = sc.x; snapKind = 'ALINEADO U'; }
          if (Math.abs(sc.y - mouseY) < tol) { point.y = existing.y; alignGuideY = sc.y; snapKind = alignGuideX != null ? 'ALINEADO U/V' : 'ALINEADO V'; }
        }
      }
      lastSnapKind = snapKind;
      pointerUV = point;
      overlay.querySelector('[data-cursor]').textContent = `${point.x.toFixed(2)} / ${point.y.toFixed(2)}`;
      overlay.querySelector('[data-snap]').textContent = snapKind;
      return point;
    };
    const closePolygon = () => {
      if (points.length < 3) return;
      if (points.length > 3 && Math.hypot(points[0].x - points.at(-1).x, points[0].y - points.at(-1).y) < 0.01) points.pop();
      closed = true;
      draw();
    };

    const setCoordinateFields = (point) => {
      overlay.querySelector('[data-coordinate-u]').value = Number(point.x).toFixed(2);
      overlay.querySelector('[data-coordinate-v]').value = Number(point.y).toFixed(2);
    };
    const pointAtScreen = (clientX, clientY, toleranceCss = 12) => {
      const rect = canvas.getBoundingClientRect();
      const x = (clientX - rect.left) / rect.width * canvas.width;
      const y = (clientY - rect.top) / rect.height * canvas.height;
      const limit = toleranceCss * canvas.width / Math.max(1, rect.width);
      let nearest = -1;
      let distance = limit;
      points.forEach((point, index) => {
        const screen = pointCanvas(point);
        const candidate = Math.hypot(screen.x - x, screen.y - y);
        if (candidate < distance) { nearest = index; distance = candidate; }
      });
      return nearest;
    };

    const hitPlane = (ndc) => {
      if (!ndc) return null;
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray.intersectPlane(workPlane, new THREE.Vector3());
    };
    const translateView = (delta) => {
      camera.position.add(delta);
      scene.orbitControls.target.add(delta);
      camera.updateMatrixWorld(true);
      scene.orbitControls.update();
      collectSnapGeometry();
      refreshSceneSnapshot();
      draw();
    };
    let panState = null;
    let suppressClick = false;
    const edgeMidpointAtScreen = (clientX, clientY) => {
      if (!closed || points.length < 3) return -1;
      const rect = canvas.getBoundingClientRect();
      const x = (clientX - rect.left) / rect.width * canvas.width;
      const y = (clientY - rect.top) / rect.height * canvas.height;
      const limit = 10 * canvas.width / Math.max(1, rect.width);
      for (let i = 0; i < points.length; i++) {
        const sa = pointCanvas(points[i]), sb = pointCanvas(points[(i + 1) % points.length]);
        const pxLen = Math.hypot(sb.x - sa.x, sb.y - sa.y);
        if (pxLen <= 24) continue;
        const mx = (sa.x + sb.x) / 2, my = (sa.y + sb.y) / 2 + (pxLen > 36 ? 14 : 0);
        if (Math.hypot(mx - x, my - y) <= limit) return i;
      }
      return -1;
    };

    canvas.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && drawMode === 'contour') {
        const hitVertex = pointAtScreen(event.clientX, event.clientY);
        if (hitVertex >= 0 && (closed || points.length < 3 || hitVertex > 0)) {
          dragVertexIndex = hitVertex;
          selectedPointIndex = hitVertex;
          setCoordinateFields(points[hitVertex]);
          canvas.setPointerCapture(event.pointerId);
          return;
        }
      }
      if (event.button !== 1) return;
      const ndc = screenToNdc(event.clientX, event.clientY);
      const hit = hitPlane(ndc);
      if (!hit) return;
      panState = { id: event.pointerId, last: hit, moved: false };
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    canvas.addEventListener('pointermove', (event) => {
      if (dragVertexIndex >= 0) {
        const pt = fromEvent(event, false);
        if (pt) {
          points[dragVertexIndex] = pt;
          setCoordinateFields(pt);
          suppressClick = true;
          draw();
        }
        return;
      }
      if (!panState || panState.id !== event.pointerId) return;
      const current = hitPlane(screenToNdc(event.clientX, event.clientY));
      if (!current) return;
      const delta = panState.last.clone().sub(current);
      if (delta.lengthSq() > 1e-12) {
        panState.moved = true;
        translateView(delta);
      }
      panState.last.copy(current);
    });
    const endPan = (event) => {
      if (dragVertexIndex >= 0) { dragVertexIndex = -1; return; }
      if (!panState || panState.id !== event.pointerId) return;
      suppressClick = false; // The middle button never draws a contour vertex.
      panState = null;
    };
    canvas.addEventListener('pointerup', endPan);
    canvas.addEventListener('pointercancel', endPan);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('wheel', (event) => {
      const ndc = screenToNdc(event.clientX, event.clientY);
      const before = hitPlane(ndc);
      if (!before) return;
      event.preventDefault();
      scene.stepZoom(event.deltaY < 0 ? 1.2 : 1 / 1.2);
      camera.updateMatrixWorld(true);
      const after = hitPlane(ndc);
      if (after) translateView(before.sub(after));
      else { collectSnapGeometry(); refreshSceneSnapshot(); draw(); }
    }, { passive: false });
    overlay.querySelector('[data-zoom-in]').addEventListener('click', () => { scene.stepZoom(1.25); collectSnapGeometry(); refreshSceneSnapshot(); draw(); });
    overlay.querySelector('[data-zoom-out]').addEventListener('click', () => { scene.stepZoom(1 / 1.25); collectSnapGeometry(); refreshSceneSnapshot(); draw(); });
    overlay.querySelector('[data-fit]').addEventListener('click', () => { if (selected) scene.focusOnObject(selected, { animate: false }); collectSnapGeometry(); refreshSceneSnapshot(); draw(); });

    const rectObserver = new ResizeObserver(() => { setSnapshotDimensions(); collectSnapGeometry(); draw(); });
    rectObserver.observe(canvas);
      overlay._disposePartEditor = () => {
        rectObserver.disconnect();
        resetPreview();
        if (!committed) queuedPieces.forEach(item => item.plate?._disposeMesh());
      };
    canvas.addEventListener('pointermove', (event) => {
      const point = fromEvent(event);
      pointer = point ? pointCanvas(point) : null;
      draw();
    });
    canvas.addEventListener('pointerleave', () => { pointer = null; draw(); });
    const chamferVertexAt = (idx) => {
      if (idx < 0 || points.length < 3) return;
      const chamfer = Math.max(2, Number(overlay.querySelector('[data-tpl-c]').value) || 18);
      const n = points.length;
      const prev = points[(idx - 1 + n) % n];
      const curr = points[idx];
      const next = points[(idx + 1) % n];
      const v1 = { x: prev.x - curr.x, y: prev.y - curr.y };
      const v2 = { x: next.x - curr.x, y: next.y - curr.y };
      const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y);
      const d = Math.min(chamfer, l1 * 0.45, l2 * 0.45);
      if (d < 1) return;
      const pA = { x: curr.x + (v1.x / l1) * d, y: curr.y + (v1.y / l1) * d };
      const pB = { x: curr.x + (v2.x / l2) * d, y: curr.y + (v2.y / l2) * d };
      points.splice(idx, 1, pA, pB);
      selectedPointIndex = -1; draw();
    };

    canvas.addEventListener('click', (event) => {
      if (suppressClick) { suppressClick = false; return; }
      if (event.detail > 1) return;
      if (drawMode === 'rect' || drawMode === 'tri') {
        const pt = fromEvent(event, false);
        if (!pt) return;
        if (!shapeAnchor) {
          shapeAnchor = pt;
          updateStats(drawMode === 'rect' ? 'Primera esquina fijada · clic en la esquina opuesta.' : 'Esquina a 90° fijada · clic en la punta opuesta de la cartela.');
          draw(); return;
        }
        if (Math.abs(pt.x - shapeAnchor.x) < 2 || Math.abs(pt.y - shapeAnchor.y) < 2) return;
        const nextPts = drawMode === 'rect'
          ? [shapeAnchor, { x: pt.x, y: shapeAnchor.y }, pt, { x: shapeAnchor.x, y: pt.y }]
          : [shapeAnchor, { x: pt.x, y: shapeAnchor.y }, { x: shapeAnchor.x, y: pt.y }];
        points.splice(0, points.length, ...nextPts);
        holes.length = 0; closed = true; shapeAnchor = null; selectedPointIndex = -1;
        renderHoleList(); setDrawMode('contour'); draw(); return;
      }
      if (drawMode === 'chamfer') {
        const idx = pointAtScreen(event.clientX, event.clientY, 16);
        if (idx >= 0) chamferVertexAt(idx);
        else updateStats('Haz clic directamente sobre un vértice del contorno para recortar el chaflán.');
        return;
      }
      if (drawMode === 'hole' || drawMode === 'slot') {
        if (!closed) { updateStats('Cierre el contorno antes de colocar taladros o colisos.'); return; }
        const pt = fromEvent(event, false);
        if (!pt) return;
        const box = bounds();
        const centerX = editing ? 0 : box.centerX;
        const centerY = editing ? 0 : box.centerY;
        const dMm = Math.max(4, Number(overlay.querySelector('[data-hole-d]').value) || 18);
        const hole = { x: (pt.x - centerX) / (1000 * scale.x), y: (pt.y - centerY) / (1000 * scale.y), diameter: dMm / 1000 };
        if (drawMode === 'slot') {
          hole.slotLength = Math.max(dMm * 1.25, Number(overlay.querySelector('[data-slot-l]').value) || 46) / 1000;
          hole.angle = Number(overlay.querySelector('[data-slot-a]').value) || 0;
        }
        holes.push(hole);
        renderHoleList();
        draw();
        return;
      }
      const midIdx = edgeMidpointAtScreen(event.clientX, event.clientY);
      if (midIdx >= 0) {
        const a = points[midIdx], b = points[(midIdx + 1) % points.length];
        const inserted = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        points.splice(midIdx + 1, 0, inserted);
        selectedPointIndex = midIdx + 1;
        setCoordinateFields(inserted);
        draw();
        return;
      }
      if (points.length >= 3) {
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width * canvas.width;
        const y = (event.clientY - rect.top) / rect.height * canvas.height;
        const firstScreen = pointCanvas(points[0]);
        const closeTolerance = 11 * canvas.width / Math.max(1, rect.width);
        if (!closed && Math.hypot(x - firstScreen.x, y - firstScreen.y) <= closeTolerance) { closePolygon(); return; }
      }
      const existingPoint = pointAtScreen(event.clientX, event.clientY);
      if (existingPoint >= 0) {
        selectedPointIndex = existingPoint;
        setCoordinateFields(points[existingPoint]);
        draw();
        return;
      }
      if (closed) { selectedPointIndex = -1; draw(); return; }
      const point = fromEvent(event);
      if (!point) return;
      const prior = points.at(-1);
      if (prior && Math.hypot(prior.x - point.x, prior.y - point.y) < 0.01) return;
      points.push(point);
      selectedPointIndex = -1;
      setCoordinateFields(point);
      draw();
    });
    canvas.addEventListener('dblclick', (event) => { event.preventDefault(); closePolygon(); });
    read('snap').addEventListener('change', () => draw());
    read('geometrySnap').addEventListener('change', () => draw());
    read('planeOffset')?.addEventListener('change', updatePlaneOffset);
    for (const name of ['thickness', 'bevel', 'radius']) read(name).addEventListener('input', draw);
    overlay.querySelector('[data-sketch-close]').addEventListener('click', closePolygon);
    overlay.querySelector('[data-work-view]').addEventListener('change', (event) => {
      if (points.length) { event.target.value = scene.activeView; return; }
      this._stopCameraMotion();
      scene.setCameraView(event.target.value, { fit: false });
      camera = scene.camera;
      if (selected) scene.focusOnObject(selected, { animate: false, padding: 1.2 });
      else if (scene.objects.length) scene.fitAll(1.2);
      else {
        camera.position.add(cameraState.target);
        scene.orbitControls.target.copy(cameraState.target);
        camera.updateMatrixWorld(true);
        scene.orbitControls.update();
      }
      syncPlaneBasis();
      updatePlaneOffset();
      refreshSceneSnapshot();
    });
    overlay.querySelector('[data-add-coordinate]').addEventListener('click', () => {
      if (closed) { updateStats('El contorno está cerrado; abra con Deshacer punto antes de añadir otro vértice.'); return; }
      const x = Number(overlay.querySelector('[data-coordinate-u]').value);
      const y = Number(overlay.querySelector('[data-coordinate-v]').value);
      if (!Number.isFinite(x) || !Number.isFinite(y)
        || !overlay.querySelector('[data-coordinate-u]').value.trim()
        || !overlay.querySelector('[data-coordinate-v]').value.trim()) return;
      points.push({ x, y });
      selectedPointIndex = -1;
      draw();
    });
    overlay.querySelector('[data-update-coordinate]').addEventListener('click', () => {
      if (selectedPointIndex < 0 || selectedPointIndex >= points.length) return;
      const x = Number(overlay.querySelector('[data-coordinate-u]').value);
      const y = Number(overlay.querySelector('[data-coordinate-v]').value);
      if (!Number.isFinite(x) || !Number.isFinite(y)
        || !overlay.querySelector('[data-coordinate-u]').value.trim()
        || !overlay.querySelector('[data-coordinate-v]').value.trim()) return;
      points[selectedPointIndex] = { x, y };
      draw();
    });
    overlay.querySelector('[data-undo]').addEventListener('click', () => {
      if (closed) closed = false;
      else if (selectedPointIndex >= 0) points.splice(selectedPointIndex, 1);
      else points.pop();
      selectedPointIndex = -1;
      draw();
    });
    overlay.querySelector('[data-clear]').addEventListener('click', () => { points.length = 0; holes.length = 0; closed = false; selectedPointIndex = -1; pointer = null; renderHoleList(); draw(); });
    overlay.querySelector('[data-template]').addEventListener('click', () => {
      points.splice(0, points.length, { x: -200, y: -150 }, { x: 200, y: -150 }, { x: 0, y: 150 });
      holes.length = 0; closed = true; renderHoleList(); draw();
    });
    overlay.querySelector('[data-apply-template]').addEventListener('click', () => {
      const kind = overlay.querySelector('[data-tpl-kind]').value;
      const tpl = buildPartTemplate(kind, {
        width: Number(overlay.querySelector('[data-tpl-w]').value) || 220,
        height: Number(overlay.querySelector('[data-tpl-h]').value) || 180,
        chamfer: Number(overlay.querySelector('[data-tpl-c]').value) || 18,
        selected,
      });
      points.splice(0, points.length, ...tpl.points);
      holes = structuredClone(tpl.holes || []);
      read('role').value = tpl.role;
      read('name').value = tpl.name;
      if (tpl.thickness) read('thickness').value = tpl.thickness;
      closed = true; selectedPointIndex = -1;
      renderHoleList(); draw();
    });
    overlay.querySelector('[data-rotate-angle]').addEventListener('click', () => {
      if (!points.length) return;
      const deg = Number(overlay.querySelector('[data-rot-angle]').value) || 90;
      const rad = deg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
      const box = bounds();
      points.forEach(p => {
        const dx = p.x - box.centerX, dy = p.y - box.centerY;
        p.x = Number((box.centerX + dx * c - dy * s).toFixed(2));
        p.y = Number((box.centerY + dx * s + dy * c).toFixed(2));
      });
      holes.forEach(h => {
        const ox = h.x, oy = h.y;
        h.x = ox * c - oy * s; h.y = ox * s + oy * c;
        if (h.slotLength > 0) h.angle = ((h.angle || 0) + deg) % 360;
      });
      renderHoleList(); draw();
    });
    overlay.querySelectorAll('[data-set-thick]').forEach(btn => btn.addEventListener('click', () => {
      read('thickness').value = btn.dataset.setThick; draw();
    }));
    const offsetPills = overlay.querySelector('[data-offset-pills]');
    if (offsetPills && selected?.type === 'profile' && selected.engineeringData) {
      const halfB = Number((selected.engineeringData.b / 2).toFixed(1));
      const halfTw = Number((selected.engineeringData.tw / 2).toFixed(1));
      offsetPills.innerHTML = [
        [0, 'Centro 0'], [halfTw, `+Alma ${halfTw}`], [-halfTw, `-Alma ${halfTw}`],
        [halfB, `+Ala ${halfB}`], [-halfB, `-Ala ${halfB}`],
      ].map(([v, l]) => `<button type="button" data-set-off="${v}">${l}</button>`).join('');
      offsetPills.addEventListener('click', e => {
        const btn = e.target.closest('[data-set-off]');
        if (!btn || !read('planeOffset')) return;
        read('planeOffset').value = btn.dataset.setOff;
        updatePlaneOffset();
      });
    }
    overlay.querySelector('[data-add-polar]').addEventListener('click', () => {
      if (closed) { updateStats('El contorno está cerrado; abra con Deshacer punto antes de añadir otro vértice.'); return; }
      const len = Number(overlay.querySelector('[data-polar-l]').value);
      const deg = Number(overlay.querySelector('[data-polar-a]').value);
      if (!Number.isFinite(len) || len <= 0 || !Number.isFinite(deg)) return;
      const base = points.length ? points.at(-1) : { x: 0, y: 0 };
      const rad = deg * Math.PI / 180;
      const next = { x: Number((base.x + Math.cos(rad) * len).toFixed(2)), y: Number((base.y + Math.sin(rad) * len).toFixed(2)) };
      points.push(next); selectedPointIndex = -1; setCoordinateFields(next); draw();
    });
    overlay.querySelector('[data-chamfer-vertex]').addEventListener('click', () => chamferVertexAt(selectedPointIndex));
    overlay.querySelector('[data-delete-vertex]').addEventListener('click', () => {
      if (selectedPointIndex < 0 || points.length <= (closed ? 3 : 1)) return;
      points.splice(selectedPointIndex, 1);
      selectedPointIndex = -1; draw();
    });
    overlay.querySelectorAll('[data-draw-mode], [data-cad-mode]').forEach(btn => btn.addEventListener('click', () => {
      setDrawMode(btn.dataset.cadMode || btn.dataset.drawMode);
      draw();
    }));
    overlay.querySelector('[data-mirror]').addEventListener('click', () => {
      points.forEach(point => { point.x = -point.x; });
      holes = mirrorPlateHoles(holes);
      if (selectedPointIndex >= 0) setCoordinateFields(points[selectedPointIndex]);
      pointer = null;
      renderHoleList(); draw();
    });
    overlay.querySelector('[data-mirror-h]').addEventListener('click', () => {
      points.forEach(point => { point.y = -point.y; });
      holes = holes.map(h => ({ ...h, y: -h.y, ...(h.slotLength > 0 ? { angle: -(h.angle || 0) } : {}) }));
      if (selectedPointIndex >= 0) setCoordinateFields(points[selectedPointIndex]);
      pointer = null;
      renderHoleList(); draw();
    });

    const close = () => {
      if (!overlay.isConnected) return;
      overlay._disposePartEditor?.();
      overlay.remove();
      this._restoreCameraState(cameraState);
    };
    overlay._closePartEditor = close;
    overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
    overlay.addEventListener('click', (event) => { if (event.target === overlay) close(); });
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
      if (event.key === 'Backspace' && !event.target.matches('input,select')) { event.preventDefault(); if (closed) closed = false; else if (selectedPointIndex >= 0) points.splice(selectedPointIndex, 1); else points.pop(); selectedPointIndex = -1; draw(); }
      if (event.key === 'Enter' && !event.target.matches('input,select,button')) { event.preventDefault(); closePolygon(); }
    });
    createButton.addEventListener('click', () => {
      updateStats();
      if (createButton.disabled) return;
      if (clashes.length && !acknowledged) {
        acknowledged = true;
        updateStats('Revise el encaje o confirme para continuar.');
        return;
      }
      const plate = editing || preview;
      if (!plate) return;
      const role = read('role').value || 'custom';
      if (editing) {
        const customName = read('name').value.trim() || editing.designation || 'Pieza personalizada';
        editing.update({ ...preview.params, role, customName });
        editing.analysisResults = null;
        plate.setSteelGrade(read('grade').value);
        plate.setColor(read('color').value);
        close();
        this.onCreate(plate, { edited: true });
        this.toast('Contorno guardado');
        return;
      }

      const size = bounds();
      const typeLabel = read('role').selectedOptions[0]?.textContent?.trim() || 'Pieza personalizada';
      const customName = `${typeLabel} ${nextPieceNumber++}`;
      Object.assign(plate.params, { role, customName });
      plate.designation = customName;
      plate.mesh.name = customName;
      Object.assign(plate.mesh.userData, { designation: customName });
      plate.setSteelGrade(read('grade').value);
      plate.setColor(read('color').value);
      queuedPieces.push({
        plate, name: customName, role,
        width: size.width, height: size.height,
        thickness: Number(read('thickness').value) || 12,
        points: points.map(point => ({ x: point.x, y: point.y })),
      });
      preview = null;
      previewKey = '';
      points.length = 0;
      holes.length = 0;
      closed = false;
      shapeAnchor = null;
      selectedPointIndex = -1;
      pointer = null;
      geometryIssue = '';
      acknowledged = false;
      clashes = [];
      renderQueue();
      draw();
    });
    finishButton.addEventListener('click', () => {
      if (editing || queuedPieces.length === 0) return;
      const pieces = queuedPieces.map(item => item.plate);
      pieces.forEach(piece => scene.addObject(piece));
      committed = true;
      close();
      this.onCreate(pieces);
      this.toast(`${pieces.length} ${pieces.length === 1 ? 'pieza creada' : 'piezas creadas'}`);
    });

    syncPlaneBasis();
    setSnapshotDimensions();
    collectSnapGeometry();
    refreshSceneSnapshot();
    draw();
    overlay.focus({ preventScroll: true });
  }
}
