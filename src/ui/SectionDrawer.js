import * as THREE from 'three';

/**
 * SectionDrawer v5.0 — Technical 2D cross-section diagrams
 *   · Background grid (10 mm) + frame + section axes (x horizontal / y vertical)
 *   · External & internal dimension lines (h, b, tw, tf, r, Ø)
 *   · CDG marker with crosshair
 *   · Theme-aware palette (dark / light)
 *   · Legend row with dominant ratios at the bottom
 */
export class SectionDrawer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this._light = false;
  }

  setTheme(light) { this._light = !!light; }

  _palette() {
    return this._light
      ? { bg:'#ffffff', grid:'rgba(80,90,120,0.10)', frame:'rgba(80,90,120,0.25)',
          fill:'rgba(61,111,255,0.14)', stroke:'#3d6fff',
          dim:'rgba(170,130,0,0.85)', dimLine:'rgba(170,130,0,0.35)',
          axisY:'rgba(15,140,130,0.9)', axisZ:'rgba(180,60,170,0.9)',
          cdg:'#c0383b', label:'#1f2636', legend:'rgba(20,30,60,0.6)' }
      : { bg:'#12151e', grid:'rgba(255,255,255,0.05)', frame:'rgba(255,255,255,0.12)',
          fill:'rgba(79,127,255,0.16)', stroke:'#6b93ff',
          dim:'#facc15', dimLine:'rgba(250,204,21,0.35)',
          axisY:'rgba(45,212,191,0.9)', axisZ:'rgba(232,121,249,0.9)',
          cdg:'#ff7070', label:'#9aa0bc', legend:'rgba(190,200,220,0.8)' };
  }

  clear() {
    if (!this.canvas) return;

    // Reassigning the backing-store dimensions clears every pixel and resets
    // the complete 2D state (transform, clip, dash, alpha and compositing).
    // This prevents dimensions from a previous profile leaking into the next.
    const w = this.width = this.canvas.clientWidth || 112;
    const h = this.height = this.canvas.clientHeight || 112;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) return;

    const ctx = this.ctx;
    const p = this._palette();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, w, h);
    this._drawGrid(p);
    ctx.strokeStyle = p.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  _drawGrid(p) {
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    const step = 12;
    ctx.beginPath();
    for (let x = step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  }

  draw(bimElement) {
    this.clear();
    if (!bimElement || !this.ctx) return;

    const { type } = bimElement;
    if (type === 'profile') {
      this._drawProfile(bimElement);
      return;
    }
    // Preserve the established non-profile drawings on their original layout.
    const { width, height } = this;
    this.ctx.save();
    if (type === 'plate') this._drawPlate(bimElement);
    else if (type === 'fastener') this._drawFastener(bimElement);
    else if (type === 'weld') this._drawWeld();
    else if (type === 'detail-part') this._drawDetailPart(bimElement);
    if (type === 'profile') this._drawLegend(bimElement);
    this.ctx.restore(); this.width = width; this.height = height;
  }

  _drawProfile(element) {
    const section = element.sectionGeometry;
    if (!section) return;
    const ctx = this.ctx, p = this._palette(), w = this.width, h = this.height;
    const compact = w < 220;
    const margin = compact ? 20 : 76;
    const scale = Math.min((w - margin * 2) / section.b, (h - margin * 2) / section.h);
    const cx = w / 2 - (compact ? 2 : 0), cy = h / 2 - (compact ? 2 : 0);
    const screen = (x, y) => [cx + x * scale, cy - y * scale];
    const line = (a, b, color, dash = []) => {
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.setLineDash([]);
    };
    const text = (label, x, y, color = p.label, align = 'center') => {
      ctx.font = `600 ${compact ? 8 : 11}px Inter, Arial, sans-serif`;
      ctx.textAlign = align; ctx.textBaseline = 'middle';
      const width = ctx.measureText(label).width;
      ctx.fillStyle = p.bg;
      ctx.fillRect(x - (align === 'center' ? width / 2 : 0) - 2, y - 6, width + 4, 12);
      ctx.fillStyle = color; ctx.fillText(label, x, y);
    };
    ctx.beginPath();
    for (const contour of section.contours) {
      contour.forEach((point, i) => { const xy = screen(point.x, point.y); if (i === 0) ctx.moveTo(...xy); else ctx.lineTo(...xy); });
      ctx.closePath();
    }
    ctx.fillStyle = this._light ? '#e4ecf1' : '#26384a';
    ctx.strokeStyle = this._light ? '#394e60' : '#adc4d8'; ctx.lineWidth = compact ? 1.2 : 1.5;
    ctx.fill('evenodd'); ctx.stroke();
    const { bounds: b, centroid: c } = section;
    const C = screen(c.x, c.y);
    const [left, top] = screen(b.minX, b.maxY), [right, bottom] = screen(b.maxX, b.minY);
    const axisX = this._light ? '#22668b' : '#72b9e1', axisY = this._light ? '#a45020' : '#f2b184';
    line([left - 5, C[1]], [right + 5, C[1]], axisX, [5, 3]);
    line([C[0], top - 5], [C[0], bottom + 5], axisY, [5, 3]);
    text('x', right + 9, C[1], axisX); text('y', C[0], top - 10, axisY);
    ctx.fillStyle = this._light ? '#172d3d' : '#f1f6fa';
    ctx.beginPath(); ctx.arc(...C, compact ? 2 : 3, 0, Math.PI * 2); ctx.fill();
    if (!compact) text('C', C[0] + 10, C[1] - 10);
    const number = value => Number(value.toFixed(2)).toLocaleString('es-ES');
    const dimV = (x, y1, y2, symbol, value) => {
      const color = this._light ? '#667986' : '#90a6b8';
      line([x, y1], [x, y2], color);
      line([x - 3, y1 - 2], [x + 3, y1 + 2], color);
      line([x - 3, y2 - 2], [x + 3, y2 + 2], color);
      ctx.save(); ctx.translate(x + (compact ? 7 : 13), (y1 + y2) / 2); ctx.rotate(-Math.PI / 2);
      text(compact ? symbol : `${symbol} = ${number(value)} mm`, 0, 0, color); ctx.restore();
    };
    const dimH = (x1, x2, y, symbol, value) => {
      const color = this._light ? '#667986' : '#90a6b8';
      line([x1, y], [x2, y], color);
      line([x1 - 2, y - 3], [x1 + 2, y + 3], color);
      line([x2 - 2, y - 3], [x2 + 2, y + 3], color);
      text(compact ? symbol : `${symbol} = ${number(value)} mm`, (x1 + x2) / 2, y + (compact ? 7 : 13), color);
    };
    if (section.series === 'CHS') {
      dimH(left, right, bottom + (compact ? 7 : 25), 'D', section.h);
      if (!compact) dimH(screen(-section.h / 2 + section.tw, 0)[0], screen(section.h / 2 - section.tw, 0)[0], C[1] + 20, 'd', section.h - 2 * section.tw);
    } else {
      dimV(right + (compact ? 7 : 28), top, bottom, 'h', section.h);
      dimH(left, right, bottom + (compact ? 7 : 28), 'b', section.b);
      if (!compact && !['L', 'SHS', '2UPN', '2L'].includes(section.series)) {
        const d = section.clearDepth;
        dimV(left - 28, cy - d * scale / 2, cy + d * scale / 2, 'd', d);
        const webX = section.series === 'UPN' ? -section.b / 2 + section.tw / 2 : 0;
        dimH(screen(webX - section.tw / 2, 0)[0], screen(webX + section.tw / 2, 0)[0], cy + 30, 'tw', section.tw);
        const flangeX = section.series === 'IPN' ? section.b / 4 : section.series === 'UPN' ? 0 : section.b / 2;
        const flangeTop = screen(flangeX, section.h / 2);
        const flangeInner = screen(flangeX, section.h / 2 - section.tf);
        line(flangeTop, [right + 52, flangeTop[1]], this._light ? '#bcc8cf' : '#4b6172', [2, 3]);
        line(flangeInner, [right + 52, flangeInner[1]], this._light ? '#bcc8cf' : '#4b6172', [2, 3]);
        dimV(right + 52, flangeTop[1], flangeInner[1], 'tf', section.tf);
      }
    }
    if (!compact) {
      const label = ['L', 'SHS', 'CHS', '2L'].includes(section.series) ? 't' : section.series === 'ARMADA' ? 'tw' : 'r';
      const value = label === 't' ? section.tw : section.r;
      let target;
      if (label === 'r') {
        const path = element.sectionGeometry.shape;
        const arc = path.curves.find(curve => curve.isEllipseCurve && Math.abs(curve.xRadius - section.r) < 1e-8 && curve.aY > 0 && curve.aX > -section.b / 2);
        const point = arc?.getPoint(.5);
        target = point ? screen(point.x, point.y) : screen(section.tw / 2, section.h / 2 - section.tf - section.r);
      } else if (section.series === 'L') target = screen(-section.b / 2 + section.tw / 2, section.h / 4);
      else if (section.series === 'CHS') target = screen(section.h / 2 - section.tw / 2, 0);
      else target = screen(section.b / 2 - section.tw / 2, section.h / 4);
      line(target, [right + 16, top - 24], p.legend);
      text(`${label} = ${number(value)} mm`, right, top - 32, p.legend);
      if (Math.abs(section.moments.Ixy) > 1e-6) {
        const angle = section.moments.theta, radius = Math.min(section.b, section.h) * scale * .42;
        for (const [name, alpha] of [['u', angle], ['v', angle + Math.PI / 2]]) {
          const dx = Math.cos(alpha) * radius, dy = -Math.sin(alpha) * radius;
          line([C[0] - dx, C[1] - dy], [C[0] + dx, C[1] + dy], '#86719a', [3, 4]);
          text(name, C[0] + dx + 8, C[1] + dy, '#86719a');
        }
      }
      text('Sección local · cotas en mm', w / 2, 20, p.legend);
    }
  }

  _drawPlate(el) {
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    const p = this._palette();
    const subtype = el.params.subtype || 'base';
    const compact = w < 220;
    const widthMM = Math.max(1, Number(el.params.width || 0.3) * 1000);
    const heightMM = Math.max(1, Number(el.params.height || 0.3) * 1000);
    const depthMM = Math.max(1, Number(el.params.depth || el.params.legDepth || el.params.width || 0.3) * 1000);
    const thicknessMM = Math.max(0, Number(el.params.thickness || 0.01) * 1000);
    const seatWidthMM = Math.max(widthMM * 2.4, Number(el.params.seatWidth || 0) * 1000 || widthMM * 3);
    const drawingWidthMM = subtype === 'rocker-pin' && el.params.seatPlate !== false ? seatWidthMM : widthMM;
    const drawingHeightMM = ['cleat', 'concrete'].includes(subtype) ? depthMM : heightMM;
    const padX = compact ? 25 : 74;
    const padY = compact ? 24 : 70;
    const scale = Math.max(0.001, Math.min((w - padX * 2) / drawingWidthMM, (h - padY * 2) / drawingHeightMM));
    const cx = w / 2, cy = h / 2;
    const W = drawingWidthMM * scale, H = drawingHeightMM * scale;
    const left = cx - W / 2, right = cx + W / 2, top = cy - H / 2, bottom = cy + H / 2;
    const fill = subtype === 'neoprene'
      ? (this._light ? 'rgba(49,72,86,0.16)' : 'rgba(148,163,184,0.18)')
      : subtype === 'concrete'
        ? (this._light ? 'rgba(128,133,126,0.18)' : 'rgba(148,148,136,0.2)')
        : p.fill;
    const stroke = subtype === 'neoprene' ? (this._light ? '#526c7c' : '#a9bdca')
      : subtype === 'concrete' ? (this._light ? '#69716b' : '#c1c3ba') : p.stroke;
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = compact ? 1.5 : 2;
    ctx.lineJoin = 'round';

    const point = (x, y) => [cx + x * 1000 * scale, cy - y * 1000 * scale];
    const trace = points => {
      if (!points?.length) return;
      ctx.beginPath();
      points.forEach((item, index) => {
        const [x, y] = point(item.x ?? item[0], item.y ?? item[1]);
        if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    };
    const line = (x1, y1, x2, y2, color = stroke, lineWidth = 1.2) => {
      ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    const label = (text, x, y, align = 'center') => {
      ctx.save(); ctx.font = `650 ${compact ? 8 : 10}px Inter,Arial,sans-serif`;
      ctx.textAlign = align; ctx.textBaseline = 'middle';
      const textW = ctx.measureText(text).width;
      ctx.fillStyle = p.bg;
      ctx.fillRect(x - (align === 'center' ? textW / 2 : align === 'right' ? textW : 0) - 2, y - 6, textW + 4, 12);
      ctx.fillStyle = p.dim; ctx.fillText(text, x, y); ctx.restore();
    };
    const capsule = (x, y, length, diameter, angle = 0) => {
      const radius = Math.max(1.4, diameter / 2);
      const halfStraight = Math.max(0, length / 2 - radius);
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.beginPath(); ctx.moveTo(-halfStraight, -radius); ctx.lineTo(halfStraight, -radius);
      ctx.arc(halfStraight, 0, radius, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(-halfStraight, radius); ctx.arc(-halfStraight, 0, radius, Math.PI / 2, Math.PI * 1.5);
      ctx.closePath(); ctx.fillStyle = p.bg; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = compact ? 1.2 : 1.6; ctx.stroke();
      ctx.restore();
    };

    if (subtype === 'support-bracket') {
      const t = Math.max(2, thicknessMM * scale);
      const foot = W * 0.28;
      ctx.beginPath();
      ctx.moveTo(left, bottom - t); ctx.lineTo(left + foot, bottom - t);
      ctx.lineTo(right, top + t); ctx.lineTo(left, top + t); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillRect(left, top, W, t); ctx.strokeRect(left, top, W, t);
      ctx.fillRect(left, bottom - t, foot, t); ctx.strokeRect(left, bottom - t, foot, t);
    } else if (subtype === 'cleat') {
      const aw = W, ad = H;
      const ax = cx - aw / 2, ay = cy - ad / 2, t = Math.max(2, thicknessMM * scale);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + t, ay); ctx.lineTo(ax + t, ay + ad - t);
      ctx.lineTo(ax + aw, ay + ad - t); ctx.lineTo(ax + aw, ay + ad); ctx.lineTo(ax, ay + ad); ctx.closePath();
      ctx.fill(); ctx.stroke();
      const legLabel = compact ? '' : `L · ${Number(el.params.height * 1000).toLocaleString('es-ES')} mm`;
      if (legLabel) label(legLabel, cx, Math.max(12, ay - 12));
    } else if (subtype === 'slotted-angle') {
      // True face view of the sliding leg: the capsule is drawn from the actual
      // slot length, width and centre; an L-section inset identifies the return.
      ctx.fillRect(left, top, W, H); ctx.strokeRect(left, top, W, H);
      const layout = el.getSlottedAngleLayout?.() || {};
      const slotLength = Number(layout.slotL || el.params.slotLength || 0.05) * 1000;
      const slotDiameter = Number(layout.slotD || el.params.slotDiameter || 0.018) * 1000;
      const slotCenter = Number(layout.slotC || el.params.slotCenter || widthMM * 0.58 / 1000) * 1000;
      const slotX = left + W * slotCenter / widthMM;
      capsule(slotX, cy, Math.max(slotDiameter * scale * 1.25, slotLength * scale), Math.max(4, slotDiameter * scale));
      const insetX = right - Math.max(17, compact ? 18 : 32);
      const insetY = bottom - Math.max(15, compact ? 17 : 30);
      const insetLeg = Math.max(8, compact ? 10 : 20), insetT = Math.max(2, compact ? 3 : 5);
      ctx.fillStyle = p.bg; ctx.strokeStyle = p.frame; ctx.lineWidth = 1;
      ctx.fillRect(insetX - 3, insetY - insetLeg - 3, insetLeg + 8, insetLeg + 8);
      ctx.strokeRect(insetX - 3, insetY - insetLeg - 3, insetLeg + 8, insetLeg + 8);
      ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(insetX, insetY - insetLeg); ctx.lineTo(insetX + insetT, insetY - insetLeg);
      ctx.lineTo(insetX + insetT, insetY - insetT); ctx.lineTo(insetX + insetLeg, insetY - insetT);
      ctx.lineTo(insetX + insetLeg, insetY); ctx.lineTo(insetX, insetY); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(insetX + insetT / 2, insetY - insetLeg / 2, compact ? 2 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = p.bg; ctx.fill(); ctx.strokeStyle = stroke; ctx.stroke();
    } else if (subtype === 'rocker-pin') {
      const round = el.params.pinShape === 'round';
      const pinW = Math.max(1, Number(el.params.width || .04) * 1000) * scale;
      const pinH = Math.max(1, Number(el.params.thickness || el.params.width || .04) * 1000) * scale;
      const seatW = Math.max(pinW * 2.4, Number(el.params.seatWidth || (Number(el.params.width || .04) * 3)) * 1000 * scale);
      const seatH = Math.max(2, Number(el.params.seatThickness || .015) * 1000 * scale);
      const pinLen = Math.max(8, Number(el.params.height || .26) * 1000 * scale);
      const sy = cy + pinLen / 2;
      ctx.fillRect(cx - seatW / 2, sy + seatH / 2, seatW, seatH); ctx.strokeRect(cx - seatW / 2, sy + seatH / 2, seatW, seatH);
      ctx.fillStyle = this._light ? '#d9e3e8' : '#8298a7';
      if (round) { ctx.beginPath(); ctx.ellipse(cx, sy - pinLen / 2, Math.max(3, pinW / 2), pinLen / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else { ctx.fillRect(cx - pinW / 2, sy - pinLen / 2, pinW, pinLen); ctx.strokeRect(cx - pinW / 2, sy - pinLen / 2, pinW, pinLen); }
    } else if (subtype === 'concrete') {
      const concreteDepthMM = Math.max(1, Number(el.params.depth || el.params.width || .3) * 1000);
      const depthScale = Math.max(0.001, Math.min((w - padX * 2) / widthMM, (h - padY * 2) / concreteDepthMM));
      const bw = widthMM * depthScale, bd = concreteDepthMM * depthScale;
      ctx.fillStyle = fill; ctx.strokeStyle = stroke;
      ctx.fillRect(cx - bw / 2, cy - bd / 2, bw, bd); ctx.strokeRect(cx - bw / 2, cy - bd / 2, bw, bd);
      ctx.save(); ctx.setLineDash([3, 3]); line(cx - bw / 2, cy, cx + bw / 2, cy, stroke, 1); line(cx, cy - bd / 2, cx, cy + bd / 2, stroke, 1); ctx.restore();
    } else {
      const outline = el._outlinePoints?.() || [
        { x: -widthMM / 2000, y: -heightMM / 2000 }, { x: widthMM / 2000, y: -heightMM / 2000 },
        { x: widthMM / 2000, y: heightMM / 2000 }, { x: -widthMM / 2000, y: heightMM / 2000 },
      ];
      trace(outline);
      const holes = el._normalisedHoles?.() || [];
      holes.forEach(hole => {
        ctx.beginPath();
        if (hole.points?.length >= 3) {
          hole.points.forEach((pt, index) => { const [x, y] = point(pt.x, pt.y); if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
          ctx.closePath();
        } else {
          const [x, y] = point(hole.x, hole.y);
          ctx.arc(x, y, Math.max(2, hole.radius * 1000 * scale), 0, Math.PI * 2);
        }
        ctx.fillStyle = p.bg; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = compact ? 1.1 : 1.5; ctx.stroke();
      });
    }

    if (!['rocker-pin', 'concrete', 'cleat', 'slotted-angle'].includes(subtype)) {
      const axisColor = this._light ? 'rgba(37,103,127,.55)' : 'rgba(108,186,211,.48)';
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = axisColor; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(Math.max(5, left - 12), cy); ctx.lineTo(Math.min(w - 5, right + 12), cy);
      ctx.moveTo(cx, Math.max(5, top - 12)); ctx.lineTo(cx, Math.min(h - 5, bottom + 12)); ctx.stroke(); ctx.restore();
      this._drawCDG(cx, cy, p);
    }
    const number = value => Number(value).toLocaleString('es-ES', { maximumFractionDigits: 1 });
    const heightSymbol = subtype === 'cleat' ? 'p' : subtype === 'concrete' ? 'd' : subtype === 'rocker-pin' ? 'L' : 'h';
    const hLabel = compact ? heightSymbol : `${heightSymbol} ${number(drawingHeightMM)} mm`;
    const widthSymbol = subtype === 'rocker-pin' ? 'bₛ' : 'b';
    const widthValue = subtype === 'rocker-pin' ? drawingWidthMM : widthMM;
    const bLabel = compact ? widthSymbol : `${widthSymbol} ${number(widthValue)} mm`;
    this._dimV(Math.min(w - 14, right + (compact ? 8 : 18)), top, bottom, hLabel, p);
    this._dimH(left, right, Math.min(h - (compact ? 18 : 54), bottom + (compact ? 10 : 25)), bLabel, p, false);
    if (!compact && thicknessMM > 0) label(`t ${number(thicknessMM)} mm`, Math.max(18, left), Math.max(15, top - 14), 'left');
    if (subtype === 'slotted-angle') {
      const layout = el.getSlottedAngleLayout?.() || {};
      if (!compact) {
        const slot = Number(layout.slotL || el.params.slotLength || .05) * 1000;
        const diameter = Number(layout.slotD || el.params.slotDiameter || .018) * 1000;
        label(`Ranura ${number(slot)} × ${number(diameter)} mm`, cx, Math.min(h - 22, bottom + 45));
      }
    }
  }

  _drawFastener(el) {
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    const p = this._palette();
    const subtype = el.params.subtype || 'bolt';
    const compact = w < 220;
    const data = el._metricData?.() || {};
    const diameter = Number(data.d) || 16;
    const acrossFlats = Number(data.s) || diameter * 1.5;
    const headHeight = Number(data.headH) || diameter * 0.625;
    const nutHeight = Number(data.nutH) || diameter * 0.8;
    const washerOD = Number(data.washerOD) || diameter * 1.8;
    const washerT = Number(data.washerT) || diameter * 0.18;
    const shankLength = Math.max(1, Number(el.params.shankLength) || (subtype === 'anchor' ? 450 : 60));
    const projection = Number(el.params.projection) || Math.max(3.5 * diameter, 70);
    const hookR = Number(el.params.hookRadius) || Math.max(3 * diameter, 45);
    const isAnchor = subtype === 'anchor';
    const topView = subtype === 'nut' || subtype === 'washer';
    const maximumHeight = isAnchor ? shankLength + projection + hookR : shankLength + headHeight + nutHeight + washerT * 2;
    const maximumWidth = isAnchor ? Math.max(2 * hookR + 20, washerOD * 2.2) : Math.max(acrossFlats, washerOD) * 1.8;
    const marginX = compact ? 20 : 54, marginY = compact ? 18 : 46;
    const scale = Math.min((w - marginX * 2) / maximumWidth, (h - marginY * 2) / maximumHeight);
    const cx = w / 2, topY = marginY;
    const stroke = this._light ? '#596d7b' : '#d7e2ea';
    const metal = this._light ? '#8799a2' : '#617888';
    const thread = this._light ? '#82691e' : '#e9b837';
    const fill = this._light ? 'rgba(84,108,122,.24)' : 'rgba(185,202,214,.32)';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    const polygon = points => { ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = compact ? 1.4 : 2; ctx.stroke(); };
    const hexSide = (x, y, across, height) => {
      const half = Math.max(4, across * scale / 2), tall = Math.max(4, height * scale);
      polygon([[x-half*.82,y],[x+half*.82,y],[x+half,y+tall*.22],[x+half,y+tall*.78],[x+half*.82,y+tall],[x-half*.82,y+tall],[x-half,y+tall*.78],[x-half,y+tall*.22]]);
      line(x-half*.72,y+tall*.2,x+half*.72,y+tall*.2,stroke,.8);
      line(x-half*.72,y+tall*.8,x+half*.72,y+tall*.8,stroke,.8);
      return { half, tall };
    };
    const line = (x1,y1,x2,y2,color=stroke,width=1.2) => { ctx.strokeStyle=color; ctx.lineWidth=width; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); };
    const metricRing = (x,y,outer,inner) => { ctx.beginPath(); ctx.arc(x,y,Math.max(3,outer*scale/2),0,Math.PI*2); ctx.fillStyle=fill; ctx.fill(); ctx.strokeStyle=stroke; ctx.lineWidth=compact?1.4:2; ctx.stroke(); ctx.beginPath(); ctx.arc(x,y,Math.max(1.5,inner*scale/2),0,Math.PI*2); ctx.fillStyle=p.bg; ctx.fill(); ctx.stroke(); };

    if (topView) {
      if (subtype === 'washer') metricRing(cx, this.height / 2, washerOD, Number(data.washerID) || diameter * 1.1);
      else {
        const radius = acrossFlats / Math.sqrt(3) * scale;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; const x = cx + radius * Math.cos(a), y = h / 2 + radius * Math.sin(a); i ? ctx.lineTo(x,y) : ctx.moveTo(x,y); }
        ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); ctx.strokeStyle=stroke; ctx.lineWidth=compact?1.5:2; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx,h/2,Math.max(2,diameter*scale*.55),0,Math.PI*2); ctx.fillStyle=p.bg; ctx.fill(); ctx.stroke();
      }
      return;
    }

    if (isAnchor) {
      const plateY = topY + projection * scale;
      const x = cx;
      const embedBottom = plateY + shankLength * scale;
      const bendStart = embedBottom - hookR * scale;
      const footTip = Number(el.params.anchorShape === 'L' ? hookR * 1.2 : hookR * 1.6) * scale;
      const washerWidth = Math.max(7, washerOD * scale), nutWidth = Math.max(7, acrossFlats * scale);
      ctx.fillStyle = this._light ? 'rgba(75,100,115,.14)' : 'rgba(170,190,204,.16)';
      ctx.fillRect(Math.max(6,cx-washerWidth),plateY-2,Math.min(w-12,washerWidth*2),4);
      line(Math.max(6,cx-washerWidth),plateY,Math.min(w-6,cx+washerWidth),plateY,metal,1.3);
      ctx.fillStyle = fill; ctx.strokeStyle = stroke;
      line(x,topY,x,bendStart,stroke,Math.max(1.7,diameter*scale*.22));
      if (el.params.anchorShape === 'L') {
        const r = hookR * .75 * scale;
        ctx.beginPath(); ctx.moveTo(x,bendStart); ctx.bezierCurveTo(x,bendStart+r*.65,x+r*.35,bendStart+r,x+r,bendStart+r); ctx.lineTo(x+r+footTip,bendStart+r); ctx.strokeStyle=stroke; ctx.lineWidth=Math.max(1.8,diameter*scale*.22); ctx.stroke();
      } else {
        const r = hookR * scale;
        ctx.beginPath(); ctx.moveTo(x,bendStart); ctx.bezierCurveTo(x,bendStart+r*.62,x+r*.38,bendStart+r,x+r,bendStart+r); ctx.bezierCurveTo(x+r*1.62,bendStart+r,x+r*2,bendStart+r*.62,x+r*2,bendStart); ctx.lineTo(x+r*2,bendStart-footTip); ctx.strokeStyle=stroke; ctx.lineWidth=Math.max(1.8,diameter*scale*.22); ctx.stroke();
      }
      for (let y=topY+2;y<plateY-2;y+=Math.max(3,2.5*scale)) line(x-2,y+2,x+2,y,thread,compact?.8:1);
      hexSide(x,plateY-(washerT+nutHeight)*scale,acrossFlats,nutHeight);
      ctx.fillStyle=metal; ctx.fillRect(x-washerWidth/2,plateY-washerT*scale,washerWidth,Math.max(2,washerT*scale)); ctx.strokeStyle=stroke; ctx.strokeRect(x-washerWidth/2,plateY-washerT*scale,washerWidth,Math.max(2,washerT*scale));
      if (!compact) {
        this._dimV(Math.min(w-12,x+Math.max(12,hookR*2*scale)+13),plateY,embedBottom,`L ${shankLength} mm`,p);
        this._dimV(Math.max(12,x-washerWidth-16),topY,plateY,`p ${projection} mm`,p);
        ctx.fillStyle=p.dim; ctx.font='600 8px JetBrains Mono,monospace'; ctx.textAlign='left'; ctx.fillText(`Ø ${diameter} mm`,Math.max(8,x+7),topY+8);
      }
      return;
    }

    const x = cx;
    const headY = topY + 2;
    const head = hexSide(x,headY,acrossFlats,headHeight);
    const shaftTop = headY + head.tall;
    const shaftBottom = shaftTop + shankLength * scale;
    const shaftW = Math.max(2,diameter * scale * .24);
    ctx.fillStyle=metal; ctx.fillRect(x-shaftW/2,shaftTop,shaftW,Math.max(4,shankLength*scale)); ctx.strokeStyle=stroke; ctx.strokeRect(x-shaftW/2,shaftTop,shaftW,Math.max(4,shankLength*scale));
    const threadLength=Math.min(shankLength*.65,Number(el.params.threadLength)||Math.max(2.5*diameter,35));
    const threadStart=shaftBottom-threadLength*scale;
    for(let y=threadStart;y<shaftBottom-1;y+=Math.max(3,(Number(data.pitch)||2)*scale)) line(x-shaftW/2-2,y+2,x+shaftW/2+2,y,thread,compact?.8:1);
    if (el.params.includeWashers) {
      const washerW=Math.max(7,washerOD*scale); ctx.fillStyle=metal; ctx.fillRect(x-washerW/2,shaftBottom-washerT*scale,washerW,Math.max(2,washerT*scale)); ctx.strokeStyle=stroke; ctx.strokeRect(x-washerW/2,shaftBottom-washerT*scale,washerW,Math.max(2,washerT*scale));
    }
    if (el.params.includeNut || el.params.assemblyMode === 'through-bolt') hexSide(x,shaftBottom-(nutHeight+washerT)*scale,acrossFlats,nutHeight);
    if (!compact) {
      this._dimV(Math.min(w-12,x+head.half+15),headY,shaftBottom,`L ${shankLength} mm`,p);
      ctx.fillStyle=p.dim; ctx.font='600 8px JetBrains Mono,monospace'; ctx.textAlign='left'; ctx.fillText(`M${diameter}`,Math.max(8,x+head.half+6),headY+8);
    }
  }

  _drawDetailPart(element) {
    const ctx = this.ctx, w = this.width, h = this.height, p = this._palette();
    const bounds = new THREE.Box3();
    bounds.setFromObject(element.mesh, true);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new THREE.Vector3());
    const compact = w < 220, margin = compact ? 25 : 72;
    const scale = Math.max(.001, Math.min((w - margin * 2) / Math.max(size.x, size.z, size.y), (h - margin * 2) / Math.max(size.x, size.y)));
    const cx = w/2, cy=h/2;
    const values = [];
    element.mesh.updateMatrixWorld(true);
    element.mesh.traverse?.(mesh => {
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
      const attr = mesh.geometry.attributes.position;
      mesh.updateMatrixWorld(true);
      for (let i=0;i<attr.count;i++) {
        const v = new THREE.Vector3().fromBufferAttribute(attr,i).applyMatrix4(mesh.matrixWorld);
        values.push({x:v.x,y:v.y});
      }
    });
    if (values.length < 3) return;
    values.sort((a,b)=>a.x-b.x || a.y-b.y);
    const cross=(o,a,b)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
    const lower=[],upper=[];
    for(const v of values){while(lower.length>=2&&cross(lower.at(-2),lower.at(-1),v)<=0)lower.pop();lower.push(v);}
    for(const v of values.slice().reverse()){while(upper.length>=2&&cross(upper.at(-2),upper.at(-1),v)<=0)upper.pop();upper.push(v);}
    const hull=lower.slice(0,-1).concat(upper.slice(0,-1));
    const cxWorld=(bounds.min.x+bounds.max.x)/2, cyWorld=(bounds.min.y+bounds.max.y)/2;
    ctx.beginPath();
    hull.forEach((v,i)=>{const x=cx+(v.x-cxWorld)*scale,y=cy-(v.y-cyWorld)*scale;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
    ctx.closePath();ctx.fillStyle=p.fill;ctx.fill();ctx.strokeStyle=p.stroke;ctx.lineWidth=compact?1.5:2;ctx.stroke();
    const label=(symbol,value,x1,y1,x2,y2)=>compact?this._dimH(x1,x2,y2,symbol,p):this._dimH(x1,x2,y2,`${symbol} ${Number(value*1000).toLocaleString('es-ES',{maximumFractionDigits:1})} mm`,p);
    const left=cx-(bounds.max.x-bounds.min.x)*scale/2,right=cx+(bounds.max.x-bounds.min.x)*scale/2,top=cy-(bounds.max.y-bounds.min.y)*scale/2,bottom=cy+(bounds.max.y-bounds.min.y)*scale/2;
    label('X',size.x,left,top,right,Math.min(h-12,bottom+12));
    this._dimV(Math.min(w-12,right+(compact?7:18)),top,bottom,compact?'Y':`Y ${Number(size.y*1000).toLocaleString('es-ES',{maximumFractionDigits:1})} mm`,p);
  }

  _drawWeld() {
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    const cx = w / 2, cy = h / 2;

    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    const zigzag = [0, 10, -10, 10, -10, 10, 0];
    zigzag.forEach((dy, i) => {
      const x = cx - 30 + i * 10;
      const y = cy + dy;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  // ─── HELPERS ───────────────────────────────────────────────────
  _drawAxes(cx, cy, H, B, p) {
    const ctx = this.ctx;

    ctx.save();
    ctx.strokeStyle = p.axisZ;
    ctx.setLineDash([8, 4, 2, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - B/2 - 16, cy);
    ctx.lineTo(cx + B/2 + 16, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.axisZ;
    ctx.font = '700 9px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('z', cx + B/2 + 18, cy + 3);
    ctx.textAlign = 'right';
    ctx.fillText('z', cx - B/2 - 18, cy + 3);

    ctx.strokeStyle = p.axisY;
    ctx.setLineDash([8, 4, 2, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, cy - H/2 - 16);
    ctx.lineTo(cx, cy + H/2 + 16);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.axisY;
    ctx.textAlign = 'center';
    ctx.fillText('y', cx, cy - H/2 - 18);
    ctx.fillText('y', cx, cy + H/2 + 24);
    ctx.restore();
  }

  _drawCDG(cx, cy, p) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = p.cdg;
    ctx.lineWidth = 1.2;
    const s = 5;
    ctx.beginPath(); ctx.moveTo(cx - s, cy); ctx.lineTo(cx + s, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - s); ctx.lineTo(cx, cy + s); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = p.cdg;
    ctx.font = '500 8px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('CDG', cx + 6, cy - 5);
    ctx.restore();
  }

  _dimV(x, y1, y2, label, p, _invert = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = p.dimLine;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke();
    // Extension ticks
    ctx.strokeStyle = p.dim;
    ctx.beginPath();
    ctx.moveTo(x - 3, y1); ctx.lineTo(x + 3, y1);
    ctx.moveTo(x - 3, y2); ctx.lineTo(x + 3, y2);
    ctx.stroke();
    // Arrows
    const a = 3;
    ctx.beginPath(); ctx.moveTo(x - a, y1 + a); ctx.lineTo(x, y1); ctx.lineTo(x + a, y1 + a); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - a, y2 - a); ctx.lineTo(x, y2); ctx.lineTo(x + a, y2 - a); ctx.stroke();
    // Rotated text
    ctx.translate(x + 10, (y1 + y2) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = p.dim;
    ctx.font = '600 8.5px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  _dimH(x1, x2, y, label, p, above = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = p.dimLine;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
    ctx.strokeStyle = p.dim;
    ctx.beginPath();
    ctx.moveTo(x1, y - 3); ctx.lineTo(x1, y + 3);
    ctx.moveTo(x2, y - 3); ctx.lineTo(x2, y + 3);
    ctx.stroke();
    const a = 3;
    ctx.beginPath(); ctx.moveTo(x1 + a, y - a); ctx.lineTo(x1, y); ctx.lineTo(x1 + a, y + a); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2 - a, y - a); ctx.lineTo(x2, y); ctx.lineTo(x2 - a, y + a); ctx.stroke();
    ctx.fillStyle = p.dim;
    ctx.font = '600 8.5px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, (x1 + x2) / 2, y + (above ? -5 : 11));
    ctx.restore();
  }

  _drawLabel(text) {
    if (!text) return;
    const ctx = this.ctx;
    const availableWidth = this.width - 14;
    ctx.fillStyle = this._palette().stroke;
    ctx.font = '650 9px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    if (ctx.measureText(text).width > availableWidth) {
      const characters = Array.from(text);
      do characters.pop();
      while (characters.length && ctx.measureText(`${characters.join('')}…`).width > availableWidth);
      text = `${characters.join('').trimEnd()}…`;
    }
    ctx.fillText(text, this.width / 2, 15, availableWidth);
  }

  _drawLegend(el) {
    if (!el?.engineeringData) return;
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    const p = this._palette();
    const eng = el.engineeringData;

    const pieces = [];
    if (eng.area) pieces.push(`A ${(eng.area * 100).toFixed(0)} mm²`);
    if (eng.Iy)   pieces.push(`Iy ${(eng.Iy * 10000).toFixed(0)} mm⁴`);
    if (eng.Iz)   pieces.push(`Iz ${(eng.Iz * 10000).toFixed(0)} mm⁴`);
    if (eng.sectionClass) pieces.push(`Clase ${eng.sectionClass}`);

    if (!pieces.length) return;
    ctx.fillStyle = p.legend;
    ctx.font = '500 8.5px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(pieces.join('  ·  '), w / 2, h - 8);
  }
}
