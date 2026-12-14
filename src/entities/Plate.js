import * as THREE from 'three';
import { BIMElement } from './BIMElement.js';
import { getPlateSteelStandard, normalizeSteelGrade } from './ProfileCatalog.js';
import { slotOutline } from '../core/PlanarOutline.js';

const STEEL_DENSITY = 7850;
const NEOPRENE_DENSITY = 1200;
const EPSILON = 1e-6;

const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Chapa estructural paramétrica.
 *
 * Plano local: XY. Espesor/eje normal: Z.
 * `gusset-custom` conserva los puntos proporcionados por el editor.
 * `holes`, `cornerRadius` y `edgeBevel` se expresan en metros.
 */
export class Plate extends BIMElement {
  constructor(subtype = 'base', width = 0.3, height = 0.3, thickness = 0.02, options = {}) {
    super('plate', { subtype, width, height, thickness, ...options });
    this.color = '#607d8b';
    this._computeProperties();
    this.buildMesh();
  }

  _outlinePoints() {
    const width = Math.max(EPSILON, finite(this.params.width, 0.3));
    const height = Math.max(EPSILON, finite(this.params.height, 0.3));
    const supplied = Array.isArray(this.params.points) ? this.params.points : [];
    if ((this.params.subtype === 'gusset-custom' || this.params.subtype === 'stiffener') && supplied.length >= 3) {
      return supplied.map(point => new THREE.Vector2(
        finite(Array.isArray(point) ? point[0] : point.x),
        finite(Array.isArray(point) ? point[1] : point.y),
      ));
    }
    if (this.params.subtype === 'stiffener' && Number(this.params.snipeMm) > 0) {
      // Rectangular web stiffener with sniped inner corners to clear rolled profile root fillet r.
      const s = clamp(Number(this.params.snipeMm) / 1000, 0.002, Math.min(width, height) * 0.35);
      const side = this.params.snipeSide === 'both' ? 'both' : 'left';
      const x0 = -width / 2, x1 = width / 2, y0 = -height / 2, y1 = height / 2;
      if (side === 'both') {
        return [
          new THREE.Vector2(x0 + s, y0), new THREE.Vector2(x1 - s, y0),
          new THREE.Vector2(x1, y0 + s), new THREE.Vector2(x1, y1 - s),
          new THREE.Vector2(x1 - s, y1), new THREE.Vector2(x0 + s, y1),
          new THREE.Vector2(x0, y1 - s), new THREE.Vector2(x0, y0 + s),
        ];
      }
      return [
        new THREE.Vector2(x0 + s, y0), new THREE.Vector2(x1, y0),
        new THREE.Vector2(x1, y1), new THREE.Vector2(x0 + s, y1),
        new THREE.Vector2(x0, y1 - s), new THREE.Vector2(x0, y0 + s),
      ];
    }
    if (this.params.subtype === 'gusset-triangle' || this.params.subtype === 'stiffener') {
      return [
        new THREE.Vector2(-width / 2, -height / 2),
        new THREE.Vector2(width / 2, -height / 2),
        new THREE.Vector2(-width / 2, height / 2),
      ];
    }
    return [
      new THREE.Vector2(-width / 2, -height / 2),
      new THREE.Vector2(width / 2, -height / 2),
      new THREE.Vector2(width / 2, height / 2),
      new THREE.Vector2(-width / 2, height / 2),
    ];
  }

  _shapeFromPoints(points, requestedRadius = 0) {
    const shape = new THREE.Shape();
    const radius = Math.max(0, finite(requestedRadius));
    if (points.length < 3) return shape;
    if (this.params.fabricationGeometry === 'inset-v1') return this._circularFillets(points, radius);
    const corners = points.map((current, index) => {
      const previous = points[(index - 1 + points.length) % points.length];
      const next = points[(index + 1) % points.length];
      const toPrevious = previous.clone().sub(current);
      const toNext = next.clone().sub(current);
      const offset = Math.min(radius, toPrevious.length() * 0.45, toNext.length() * 0.45);
      return {
        corner: current,
        start: current.clone().add(toPrevious.normalize().multiplyScalar(offset)),
        end: current.clone().add(toNext.normalize().multiplyScalar(offset)),
      };
    });
    shape.moveTo(corners[0].start.x, corners[0].start.y);
    corners.forEach(({ start, corner, end }) => {
      shape.lineTo(start.x, start.y);
      if (radius > EPSILON) shape.quadraticCurveTo(corner.x, corner.y, end.x, end.y);
      else shape.lineTo(end.x, end.y);
    });
    shape.closePath();
    return shape;
  }

  _circularFillets(points, radius) {
    const shape = new THREE.Shape();
    const corners = points.map((point, index) => {
      const before = points[(index - 1 + points.length) % points.length].clone().sub(point);
      const after = points[(index + 1) % points.length].clone().sub(point);
      const edgeLimit = 0.45 * Math.min(before.length(), after.length());
      const angle = before.angleTo(after);
      const turn = after.cross(before);
      if (radius <= EPSILON || Math.abs(turn) <= EPSILON ** 2 ||
        angle < 1e-5 || angle > Math.PI - 1e-5) return { start: point, end: point };
      before.normalize();
      after.normalize();
      const tangent = Math.min(edgeLimit, radius / Math.tan(angle / 2));
      const effectiveRadius = tangent * Math.tan(angle / 2);
      const center = before.clone().add(after).normalize()
        .multiplyScalar(effectiveRadius / Math.sin(angle / 2)).add(point);
      const start = point.clone().addScaledVector(before, tangent);
      const end = point.clone().addScaledVector(after, tangent);
      return { start, end, center, effectiveRadius, clockwise: turn < 0 };
    });
    shape.moveTo(corners[0].start.x, corners[0].start.y);
    for (const { start, end, center, effectiveRadius, clockwise } of corners) {
      shape.lineTo(start.x, start.y);
      if (!center) continue;
      const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
      const endAngle = Math.atan2(end.y - center.y, end.x - center.x);
      shape.absarc(center.x, center.y, effectiveRadius, startAngle, endAngle, clockwise);
    }
    shape.closePath();
    return shape;
  }

  getFaceOutline() {
    return this._shapeFromPoints(this._outlinePoints(), this.params.cornerRadius)
      .extractPoints(this.params.cornerRadius > EPSILON ? 8 : 4).shape;
  }

  getHoleOutlines() {
    return this._normalisedHoles().map(({ x, y, radius, points }) =>
      points.length >= 3 ? points : Array.from({ length: 32 }, (_, index) => {
        const angle = index * Math.PI / 16;
        return new THREE.Vector2(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
      }));
  }

  _normalisedHoles() {
    const holes = Array.isArray(this.params.holes) ? this.params.holes : [];
    return holes.map(hole => {
      const diameter = finite(hole?.diameter, 0);
      const points = Array.isArray(hole?.points) && hole.points.length
        ? hole.points.map(point => new THREE.Vector2(
          finite(Array.isArray(point) ? point[0] : point.x),
          finite(Array.isArray(point) ? point[1] : point.y),
        ))
        : slotOutline(hole || {}).map(point => new THREE.Vector2(point.x, point.y));
      return {
        x: finite(hole?.x),
        y: finite(hole?.y),
        radius: Math.max(0, finite(hole?.radius, diameter / 2)),
        points,
      };
    }).filter(hole => hole.radius > EPSILON || hole.points.length >= 3);
  }

  _addHoles(shape) {
    this._normalisedHoles().forEach(({ x, y, radius, points }) => {
      const hole = new THREE.Path();
      if (points.length >= 3) {
        const ordered = THREE.ShapeUtils.isClockWise(points) ? [...points].reverse() : points;
        hole.moveTo(ordered[0].x, ordered[0].y);
        ordered.slice(1).forEach(point => hole.lineTo(point.x, point.y));
        hole.closePath();
      } else {
        hole.absarc(x, y, radius, 0, Math.PI * 2, true);
      }
      shape.holes.push(hole);
    });
    return shape;
  }

  _computeProperties() {
    const width = Math.max(EPSILON, finite(this.params.width, 0.3));
    const thickness = Math.max(EPSILON, finite(this.params.thickness, 0.02));
    const subtype = this.params.subtype;
    let area;
    if (subtype === 'cleat' || subtype === 'slotted-angle') {
      const legDepth = Math.max(thickness, finite(this.params.legDepth, width));
      area = width * thickness + legDepth * thickness - thickness ** 2;
    } else {
      const shape = this._shapeFromPoints(this._outlinePoints(), this.params.cornerRadius);
      area = Math.abs(THREE.ShapeUtils.area(shape.extractPoints(12).shape));
      this._normalisedHoles().forEach(hole => {
        area -= hole.points.length >= 3
          ? Math.abs(THREE.ShapeUtils.area(hole.points))
          : Math.PI * hole.radius ** 2;
      });
      area = Math.max(0, area);
    }
    const names = {
      base: 'Placa Base',
      'support-bracket': 'Cartabón de apoyo',
      'gusset-square': 'Cartela Rectangular',
      'gusset-triangle': 'Cartela Triangular',
      'gusset-custom': 'Cartela Especial',
      stiffener: 'Rigidizador',
      'splice-plate': 'Cubrejunta',
      cleat: 'Casquillo L',
      'slotted-angle': 'Escuadra en L con ranura oval',
      neoprene: 'Apoyo Neopreno',
      'rocker-pin': this.params.pinShape === 'round' ? 'Redondo de apoyo articulado' : 'Cuadradillo de apoyo articulado',
      concrete: this.params.concreteKind === 'footing' ? 'Zapata aislada H.A.' : 'Soporte H.A.',
    };
    this.designation = this.params.customName?.trim?.() || names[subtype] || 'Chapa';
    this.area = area * 10000;
    if (subtype === 'support-bracket') {
      const depth = Math.max(thickness * 3, finite(this.params.legDepth, width * .65));
      area = width * depth * 1.28 + width * .64 * Math.max(0, finite(this.params.height) - 2 * thickness);
      this.area = area * 10000;
    } else if (subtype === 'concrete') {
      const depth = Math.max(0.05, finite(this.params.depth, width));
      const height = Math.max(0.05, finite(this.params.height, 1.2));
      this.params.materialKind = 'concrete';
      this.params.concreteGrade = this.params.concreteGrade || 'HA-25';
      this.area = width * depth * 10000;
      this.mass = width * depth * height * 2500;
      this.tw = width * 1000;
      this.tf = depth * 1000;
      this.color = this.params.concreteColor || '#b7b9b5';
      return;
    } else if (subtype === 'rocker-pin') {
      const pinW = Math.max(0.015, finite(this.params.width, 0.04));
      const pinL = Math.max(0.05, finite(this.params.height, 0.26));
      const pinH = Math.max(0.015, finite(this.params.thickness, pinW));
      const crossArea = this.params.pinShape === 'round' ? Math.PI * (pinW / 2) ** 2 : pinW * pinH;
      this.area = crossArea * 10000;
      this.mass = crossArea * pinL * STEEL_DENSITY;
      this.tw = pinW * 1000;
      this.tf = pinH * 1000;
      return;
    }
    this.mass = area * thickness * (subtype === 'neoprene' ? NEOPRENE_DENSITY : STEEL_DENSITY);
    this.tw = thickness * 1000;
    this.tf = thickness * 1000;
    if (subtype === 'neoprene') this.color = '#11131a';
    else if (subtype === 'cleat' || subtype === 'slotted-angle') this.color = '#546e7a';
  }

  _configureMesh(mesh, role) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.componentRole = role;
    return mesh;
  }

  _buildCleat(material) {
    const width = Math.max(EPSILON, finite(this.params.width, 0.08));
    const depth = Math.max(EPSILON, finite(this.params.legDepth, width));
    const height = Math.max(EPSILON, finite(this.params.height, 0.2));
    const thickness = clamp(finite(this.params.thickness, 0.008), EPSILON, Math.min(width, depth));
    const group = new THREE.Group();
    group.name = this.designation;
    const xLeg = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness), material), 'cleat-leg-x');
    xLeg.name = 'Ala de casquillo X';
    xLeg.position.set(width / 2 - thickness / 2, 0, 0);
    group.add(xLeg);
    const zLeg = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(thickness, height, depth), material), 'cleat-leg-z');
    zLeg.name = 'Ala de casquillo Z';
    zLeg.position.set(0, 0, depth / 2 - thickness / 2);
    group.add(zLeg);
    const heel = new THREE.Group();
    heel.name = 'PIVOT_TALON';
    heel.userData.componentRole = 'angle-heel-pivot';
    group.add(heel);
    return group;
  }

  /**
   * Pieza 02 · escuadra en L con ranura oval para juntas de dilatación.
   * Ala horizontal (ancho) con ranura oval alargada en X: permite el deslizamiento
   * de la viga; ala vertical (fondo) con taladro redondo fijo al soporte.
   * Parámetros (m): width, legDepth, height, thickness, slotLength, slotDiameter,
   * slotCenter (desde la cara exterior del talón), holeDiameter, holeCenter.
   */
  getSlottedAngleLayout() {
    const t = clamp(finite(this.params.thickness, 0.01), 0.001, 0.05);
    const width = Math.max(t * 3, finite(this.params.width, 0.12));
    const depth = Math.max(t * 3, finite(this.params.legDepth, 0.1));
    const height = Math.max(t * 2, finite(this.params.height, 0.1));
    const slotD = clamp(finite(this.params.slotDiameter, 0.018), 0.004, Math.max(0.004, height - 0.01));
    const slotL = clamp(finite(this.params.slotLength, 0.05), slotD * 1.2, Math.max(slotD * 1.2, width - t - 0.01));
    const holeD = clamp(finite(this.params.holeDiameter, 0.018), 0.004, Math.max(0.004, height - 0.01));
    const slotC = clamp(finite(this.params.slotCenter, width * 0.58), t + slotL / 2 + 0.004, Math.max(t + slotL / 2 + 0.004, width - slotL / 2 - 0.004));
    const holeC = clamp(finite(this.params.holeCenter, depth * 0.58), t + holeD / 2 + 0.004, Math.max(t + holeD / 2 + 0.004, depth - holeD / 2 - 0.004));
    return { t, width, depth, height, slotD, slotL, holeD, slotC, holeC };
  }

  _buildSlottedAngle(material) {
    const { t, width, depth, height, slotD, slotL, holeD, slotC, holeC } = this.getSlottedAngleLayout();
    const group = new THREE.Group();
    group.name = this.designation;
    // Ala X: plano XY (normal Z) entre x=-t/2 y x=width-t/2.
    const a = new THREE.Shape();
    a.moveTo(-t / 2, -height / 2); a.lineTo(width - t / 2, -height / 2);
    a.lineTo(width - t / 2, height / 2); a.lineTo(-t / 2, height / 2); a.closePath();
    const slot = new THREE.Path();
    const ring = slotOutline({ x: slotC - t / 2, y: 0, diameter: slotD, slotLength: slotL });
    const ordered = THREE.ShapeUtils.isClockWise(ring.map(p => new THREE.Vector2(p.x, p.y))) ? ring : [...ring].reverse();
    slot.moveTo(ordered[0].x, ordered[0].y); ordered.slice(1).forEach(p => slot.lineTo(p.x, p.y)); slot.closePath();
    a.holes.push(slot);
    const geoA = new THREE.ExtrudeGeometry(a, { depth: t, bevelEnabled: false, curveSegments: 12 });
    geoA.translate(0, 0, -t / 2);
    const legA = this._configureMesh(new THREE.Mesh(geoA, material), 'slotted-angle-seat');
    legA.name = 'Ala con ranura oval'; group.add(legA);
    // Ala Z: plano ZY (normal X) entre z=-t/2 y z=depth-t/2.
    const b = new THREE.Shape();
    b.moveTo(-t / 2, -height / 2); b.lineTo(depth - t / 2, -height / 2);
    b.lineTo(depth - t / 2, height / 2); b.lineTo(-t / 2, height / 2); b.closePath();
    const hole = new THREE.Path(); hole.absarc(holeC - t / 2, 0, holeD / 2, 0, Math.PI * 2, true); b.holes.push(hole);
    const geoB = new THREE.ExtrudeGeometry(b, { depth: t, bevelEnabled: false, curveSegments: 20 });
    geoB.translate(0, 0, -t / 2); geoB.rotateY(-Math.PI / 2);
    const legB = this._configureMesh(new THREE.Mesh(geoB, material), 'slotted-angle-wall');
    legB.name = 'Ala con taladro'; group.add(legB);
    const heel = new THREE.Group();
    heel.name = 'PIVOT_TALON'; heel.userData.componentRole = 'angle-heel-pivot';
    group.add(heel);
    return group;
  }

  _buildRockerPin(material) {
    // Apoyo articulado de viga continua sobre cuadradillo (40x40) o redondo macizo (Ø40) + placa base opcional.
    const pinW = Math.max(0.015, finite(this.params.width, 0.04));
    const pinL = Math.max(0.05, finite(this.params.height, 0.26));
    const pinH = Math.max(0.015, finite(this.params.thickness, pinW));
    const group = new THREE.Group();
    group.name = this.designation;
    const seatOn = this.params.seatPlate !== false;
    const seatT = seatOn ? Math.max(0.008, finite(this.params.seatThickness, 0.015)) : 0;
    const seatW = Math.max(pinW * 2.4, finite(this.params.seatWidth, pinW * 3));
    const seatL = Math.max(pinL + 0.03, finite(this.params.seatLength, pinL + 0.04));
    if (seatOn) {
      const plate = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(seatW, seatT, seatL), material), 'rocker-seat-plate');
      plate.name = 'Chapa de asiento';
      plate.position.y = seatT / 2;
      group.add(plate);
    }
    const barGeo = this.params.pinShape === 'round'
      ? new THREE.CylinderGeometry(pinW / 2, pinW / 2, pinL, 24)
      : new THREE.BoxGeometry(pinW, pinH, pinL);
    if (this.params.pinShape === 'round') barGeo.rotateX(Math.PI / 2);
    const bar = this._configureMesh(new THREE.Mesh(barGeo, material), 'rocker-bar');
    bar.name = this.params.pinShape === 'round' ? 'Redondo macizo' : 'Cuadradillo macizo';
    bar.position.y = seatT + (this.params.pinShape === 'round' ? pinW / 2 : pinH / 2);
    group.add(bar);
    return group;
  }

  _buildConcrete(material) {
    // Soporte H.A. (45x45 / 40x40) o Zapata aislada H.A. con Hormigon de Limpieza (HL 10cm) y Mortero de Retacado (4cm).
    const kind = this.params.concreteKind === 'footing' ? 'footing' : 'column';
    const w = Math.max(0.1, finite(this.params.width, kind === 'footing' ? 1.2 : 0.45));
    const d = Math.max(0.1, finite(this.params.depth, w));
    const h = Math.max(0.1, finite(this.params.height, kind === 'footing' ? 0.5 : 1.2));
    const hl = kind === 'footing' ? Math.max(0, finite(this.params.blindingThickness, 0.1)) : 0;
    const grout = Math.max(0, finite(this.params.groutThickness, kind === 'footing' ? 0.04 : 0));
    const group = new THREE.Group();
    group.name = this.designation;
    material.roughness = 0.94;
    material.metalness = 0.0;
    const bodyGeo = new THREE.BoxGeometry(w, h, d);
    // Scale UVs in physical metres (0.65 m per tile) so formwork joints never stretch on tall columns.
    const uvAttr = bodyGeo.attributes.uv;
    if (uvAttr && uvAttr.count >= 24) {
      const tile = 0.65;
      const faceDims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) {
        const [fw, fh] = faceDims[f];
        for (let k = 0; k < 4; k++) {
          const i = f * 4 + k;
          uvAttr.setXY(i, uvAttr.getX(i) * (fw / tile), uvAttr.getY(i) * (fh / tile));
        }
      }
      uvAttr.needsUpdate = true;
    }
    const body = this._configureMesh(new THREE.Mesh(bodyGeo, material), 'concrete-body');
    body.name = kind === 'footing' ? 'Zapata H.A.' : 'Soporte H.A.';
    body.position.y = hl + h / 2;
    // Subtle architectural chamfer edge crease for crisp visual reading.
    const edgeLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(bodyGeo, 25),
      new THREE.LineBasicMaterial({ color: 0x5c615b, transparent: true, opacity: 0.24 }),
    );
    edgeLines.name = '__ConcreteEdges';
    edgeLines.raycast = () => {};
    body.add(edgeLines);
    group.add(body);
    if (hl > 0.005) {
      const hlMat = material.clone();
      hlMat.color.set('#8f918c');
      const blinding = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, hl, d + 0.2), hlMat), 'concrete-blinding');
      blinding.name = 'Hormigón de limpieza (HL)';
      blinding.position.y = hl / 2;
      group.add(blinding);
    }
    if (grout > 0.003) {
      const groutMat = material.clone();
      groutMat.color.set('#d2cfc4');
      const gw = Math.min(w * 0.88, Math.max(0.32, finite(this.params.groutWidth, kind === 'footing' ? 0.48 : w * 0.9)));
      const gd = Math.min(d * 0.88, Math.max(0.32, finite(this.params.groutDepth, kind === 'footing' ? 0.48 : d * 0.9)));
      const groutMesh = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(gw, grout, gd), groutMat), 'concrete-grout');
      groutMesh.name = 'Mortero de retacado / nivelación';
      groutMesh.position.y = hl + h + grout / 2;
      group.add(groutMesh);
    }
    return group;
  }

  buildMesh() {
    const { subtype } = this.params;
    const width = Math.max(EPSILON, finite(this.params.width, 0.3));
    const height = Math.max(EPSILON, finite(this.params.height, 0.3));
    const thickness = Math.max(EPSILON, finite(this.params.thickness, 0.02));
    const material = this.createMaterial(this.color);
    if (subtype === 'neoprene') {
      material.roughness = 0.9;
      material.metalness = 0;
    }
    if (subtype === 'concrete') {
      this.mesh = this._buildConcrete(material);
    } else if (subtype === 'rocker-pin') {
      this.mesh = this._buildRockerPin(material);
    } else if (subtype === 'support-bracket') {
      const group = new THREE.Group();
      const depth = Math.max(thickness * 3, finite(this.params.legDepth, width * .65));
      const flange = (w, y, name) => {
        const part = this._configureMesh(new THREE.Mesh(new THREE.BoxGeometry(w, thickness, depth), material), name);
        part.position.set(-width / 2 + w / 2, y, 0); group.add(part);
      };
      flange(width, height / 2 - thickness / 2, 'Ala superior de apoyo');
      flange(width * .28, -height / 2 + thickness / 2, 'Ala inferior');
      const shape = new THREE.Shape();
      shape.moveTo(-width / 2, -height / 2 + thickness);
      shape.lineTo(-width / 2 + width * .28, -height / 2 + thickness);
      shape.lineTo(width / 2, height / 2 - thickness);
      shape.lineTo(-width / 2, height / 2 - thickness); shape.closePath();
      const web = new THREE.ExtrudeGeometry(shape, {depth: thickness, bevelEnabled:false}); web.translate(0,0,-thickness/2);
      group.add(this._configureMesh(new THREE.Mesh(web, material), 'Alma inclinada'));
      this.mesh = group;
    } else if (subtype === 'cleat') {
      this.mesh = this._buildCleat(material);
    } else if (subtype === 'slotted-angle') {
      this.mesh = this._buildSlottedAngle(material);
    } else {
      const holes = this._normalisedHoles();
      const cornerRadius = Math.max(0, finite(this.params.cornerRadius));
      const edgeBevel = this.getEdgeBevel();
      const isSimpleRectangle = !holes.length && cornerRadius <= EPSILON && edgeBevel <= EPSILON
        && !['gusset-triangle', 'gusset-custom', 'stiffener'].includes(subtype);
      let geometry;
      if (isSimpleRectangle) {
        geometry = new THREE.BoxGeometry(width, height, thickness);
      } else {
        const shape = this._addHoles(this._shapeFromPoints(this._outlinePoints(), cornerRadius));
        const inset = this.params.fabricationGeometry === 'inset-v1';
        const depth = inset ? thickness - 2 * edgeBevel : thickness;
        geometry = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: edgeBevel > EPSILON,
          bevelThickness: edgeBevel,
          bevelSize: edgeBevel,
          bevelOffset: inset ? -edgeBevel : 0,
          bevelSegments: edgeBevel > EPSILON ? 1 : 0,
          curveSegments: cornerRadius > EPSILON ? 8 : 4,
        });
        geometry.translate(0, 0, -depth / 2);
      }
      this.mesh = this._configureMesh(new THREE.Mesh(geometry, material), 'plate-body');
      this.mesh.name = this.designation;
    }
    this._applyUserData();
    this.mesh.userData.pivot = ['cleat', 'slotted-angle'].includes(subtype) ? 'angle-heel' : 'centroid';
    this.mesh.userData.localPlane = 'XY';
    this.mesh.userData.localNormal = 'Z';
    this.mesh.userData.holeCount = this._normalisedHoles().length;
    this.mesh.userData.fabrication = {
      cornerRadius: Math.max(0, finite(this.params.cornerRadius)),
      edgeBevel: Math.max(0, finite(this.params.edgeBevel)),
    };
  }

  update(params) {
    Object.assign(this.params, params);
    this._computeProperties();
    this.updateMesh();
  }

  getEdgeBevel() {
    const thickness = Math.max(EPSILON, finite(this.params.thickness, 0.02));
    return clamp(finite(this.params.edgeBevel), 0, Math.min(thickness * 0.35, 0.003));
  }

  getHoleBevelClearance() {
    // Both the outer edge and hole can move on the face. Three.js limits each
    // inset direction's displacement to sqrt(2) times the bevel size.
    return this.params.fabricationGeometry === 'inset-v1' ? 2 * Math.SQRT2 * this.getEdgeBevel() : 0;
  }

  hasValidBevelCap() {
    if (this.getEdgeBevel() <= EPSILON || this.params.fabricationGeometry !== 'inset-v1') return true;
    const geometry = this.mesh.geometry;
    if (!geometry) return false;
    geometry.computeBoundingBox();
    const capZ = geometry.boundingBox.max.z;
    const positions = geometry.getAttribute('position');
    let positiveArea = 0;
    for (let i = 0; i + 2 < positions.count; i += 3) {
      if ([0, 1, 2].some(offset => Math.abs(positions.getZ(i + offset) - capZ) > EPSILON)) continue;
      const signedAreaTwice = (positions.getX(i + 1) - positions.getX(i)) * (positions.getY(i + 2) - positions.getY(i))
        - (positions.getY(i + 1) - positions.getY(i)) * (positions.getX(i + 2) - positions.getX(i));
      if (signedAreaTwice < -1e-12) return false;
      positiveArea += signedAreaTwice;
    }
    return positiveArea > EPSILON ** 2;
  }

  setSteelGrade(grade, { keepStandard = false } = {}) {
    this.steelGrade = normalizeSteelGrade(grade);
    if (!keepStandard || this.params.subtype === 'gusset-custom') {
      const standard = getPlateSteelStandard(this.steelGrade);
      if (standard) this.params.materialStandard = standard;
      else if (!keepStandard) delete this.params.materialStandard;
    }
    if (this.mesh) {
      this.mesh.userData.steelGrade = this.steelGrade;
      this.mesh.userData.params = { ...this.params };
    }
  }
}
