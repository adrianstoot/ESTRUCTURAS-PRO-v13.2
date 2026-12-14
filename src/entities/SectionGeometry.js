import * as THREE from 'three';

// Cross-section coordinates: x = width, y = depth. All values here are mm.
// Keep the bounding-box origin used by existing projects; C is independent
// of that insertion point, especially for channels and angles.
const cache = new Map();
const GL = [
  [.09501250983763744, .1894506104550685], [.2816035507792589, .1826034150449236],
  [.4580167776572274, .16915651939500254], [.6178762444026438, .14959598881657673],
  [.755404408355003, .12462897125553388], [.8656312023878318, .09515851168249278],
  [.9445750230732326, .06225352393864789], [.9894009349916499, .027152459411754095],
];

// EN profile dimensions: ArcelorMittal European Sections catalogue, pp.113,
// 123–129. The remaining small angles use their existing nominal root radius.
const ANGLE_ROOT = {35:5, 40:6, 45:7, 50:7, 60:8, 70:9, 80:10, 90:11, 100:12, 120:13, 150:16, 200:18};

function filletedPolygon(shape, vertices, radii) {
  const corners = vertices.map((v, i) => {
    const point = new THREE.Vector2(...v);
    const previous = new THREE.Vector2(...vertices[(i + vertices.length - 1) % vertices.length]);
    const next = new THREE.Vector2(...vertices[(i + 1) % vertices.length]);
    const incoming = point.clone().sub(previous).normalize();
    const outgoing = next.clone().sub(point).normalize();
    const turn = Math.atan2(incoming.cross(outgoing), incoming.dot(outgoing));
    const r = radii[i] || 0;
    const distance = r * Math.tan(Math.abs(turn) / 2);
    const a = point.clone().addScaledVector(incoming, -distance);
    const b = point.clone().addScaledVector(outgoing, distance);
    const center = a.clone().addScaledVector(new THREE.Vector2(-incoming.y, incoming.x), Math.sign(turn) * r);
    return { a, b, center, r, turn };
  });
  shape.moveTo(corners[0].a.x, corners[0].a.y);
  for (const { a, b, center, r, turn } of corners) {
    shape.lineTo(a.x, a.y);
    if (r > 0) shape.absarc(center.x, center.y, r, Math.atan2(a.y - center.y, a.x - center.x), Math.atan2(b.y - center.y, b.x - center.x), turn < 0);
    else shape.lineTo(b.x, b.y);
  }
  shape.closePath();
}

function roundRect(path, b, h, r) {
  const B = b / 2, H = h / 2;
  path.moveTo(-B + r, -H);
  path.lineTo(B - r, -H);
  path.absarc(B - r, -H + r, r, -Math.PI / 2, 0, false);
  path.lineTo(B, H - r);
  path.absarc(B - r, H - r, r, 0, Math.PI / 2, false);
  path.lineTo(-B + r, H);
  path.absarc(-B + r, H - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-B, -H + r);
  path.absarc(-B + r, -H + r, r, Math.PI, Math.PI * 1.5, false);
  path.closePath();
}

// Green's theorem + Gauss-Legendre integration over the actual line/arc
// curves. No triangulation, Float32 mesh rounding or guessed centroid.
function pathIntegrals(path) {
  const result = [0, 0, 0, 0, 0, 0]; // A, Qx, Qy, Ix0, Iy0, Ixy0
  for (const curve of path.curves) {
    let delta = 0;
    if (curve.isEllipseCurve) {
      const full = Math.PI * 2;
      delta = curve.aEndAngle - curve.aStartAngle;
      const same = Math.abs(delta) < Number.EPSILON;
      while (delta < 0) delta += full;
      while (delta > full) delta -= full;
      if (delta < Number.EPSILON) delta = same ? 0 : full;
      if (curve.aClockwise && !same) delta = delta === full ? -full : delta - full;
    }
    const spans = curve.isEllipseCurve ? Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 4))) : 1;
    for (let span = 0; span < spans; span++) {
      for (const [node, weight] of GL) for (const sign of [-1, 1]) {
        const t = (span + (1 + sign * node) / 2) / spans;
        const point = curve.getPoint(t);
        let dx, dy;
        if (curve.isLineCurve) {
          dx = curve.v2.x - curve.v1.x;
          dy = curve.v2.y - curve.v1.y;
        } else if (curve.isEllipseCurve) {
          const angle = curve.aStartAngle + t * delta;
          const rotation = curve.aRotation || 0;
          const vx = -curve.xRadius * Math.sin(angle) * delta;
          const vy = curve.yRadius * Math.cos(angle) * delta;
          dx = vx * Math.cos(rotation) - vy * Math.sin(rotation);
          dy = vx * Math.sin(rotation) + vy * Math.cos(rotation);
        } else {
          throw new Error('Unsupported profile contour curve');
        }
        const { x, y } = point;
        const factors = [(x * dy - y * dx) / 2, x * x * dy / 2,
          -y * y * dx / 2, -y * y * y * dx / 3, x * x * x * dy / 3, x * x * y * dy / 2];
        factors.forEach((value, i) => { result[i] += value * weight / (2 * spans); });
      }
    }
  }
  return result;
}

function sectionMoments(shapes) {
  const list = Array.isArray(shapes) ? shapes : [shapes];
  const sums = [0, 0, 0, 0, 0, 0];
  for (const shape of list) {
    [shape, ...shape.holes].forEach((path, index) => {
      const values = pathIntegrals(path);
      const direction = Math.sign(values[0]) * (index === 0 ? 1 : -1);
      values.forEach((value, i) => { sums[i] += value * direction; });
    });
  }
  const [area, qx, qy, ix0, iy0, ixy0] = sums;
  const cx = qx / area, cy = qy / area;
  const Ix = ix0 - area * cy * cy, Iy = iy0 - area * cx * cx;
  const rawIxy = ixy0 - area * cx * cy;
  const Ixy = Math.abs(rawIxy) < Math.max(Ix, Iy) * 1e-12 ? 0 : rawIxy;
  const radius = Math.hypot((Ix - Iy) / 2, Ixy);
  const theta = radius < Math.max(Ix, Iy) * 1e-12 ? 0 : .5 * Math.atan2(-2 * Ixy, Ix - Iy) || 0;
  return { area, cx: Math.abs(cx) < 1e-10 ? 0 : cx, cy: Math.abs(cy) < 1e-10 ? 0 : cy,
    Ix, Iy, Ixy, Iu: (Ix + Iy) / 2 + radius, Iv: (Ix + Iy) / 2 - radius, theta };
}

export function getSectionGeometry(series, dims) {
  if (!dims) return null;
  const key = `${series}:${JSON.stringify(dims)}`;
  if (cache.has(key)) return cache.get(key);
  const h = dims.h || dims.d || dims.a, b = dims.b || dims.d || dims.a;
  const tw = dims.tw || dims.t, tf = dims.tf || dims.t;
  const shape = new THREE.Shape();
  let shapes = null;
  let totalB = b;
  const H = h / 2, B = b / 2;
  let r = dims.r || 0, ri = 0, r2 = 0, clearDepth = h - 2 * tf - 2 * r;
  if (series === '2UPN') {
    const arrangement = dims.compositeArrangement === 'closed' ? 'closed' : 'open';
    // gap = clear distance between webs (e.g. 300 mm for "2UPN300 abiertas s/almas 300mm").
    const gap = Math.max(0, Number(dims.compositeGap ?? (arrangement === 'closed' ? Math.max(0, 2 * b - 2 * tw) : h)));
    r = Math.min(r, (b - tw) * .9, (H - tf) * .9);
    const slope = .08;
    r2 = dims.r2 || Math.round(r) / 2;
    const inner = xLocal => H - tf + slope * xLocal;
    clearDepth = 2 * (inner(-B + tw) - r * (Math.sqrt(1 + slope * slope) - slope));
    // Single UPN points in local [-B, B], web at x=-B..-B+tw, toes at +B.
    const baseVerts = [[-B,-H],[B,-H],[B,-inner(B)],[-B+tw,-inner(-B+tw)],[-B+tw,inner(-B+tw)],[B,inner(B)],[B,H],[-B,H]];
    const radii = [0,0,r2,r,r,r2,0,0];
    const sLeft = new THREE.Shape();
    const sRight = new THREE.Shape();
    if (arrangement === 'open') {
      // Webs inside facing gap, flanges pointing OUTWARD (2UPN abiertas s/almas = gap).
      // Right UPN web inner face at +gap/2 => local -B goes to +gap/2 => shift +gap/2 + B.
      // Left UPN mirrored around X=0: web inner face at -gap/2, flanges pointing -X.
      const shift = gap / 2 + B;
      filletedPolygon(sRight, baseVerts.map(([vx, vy]) => [vx + shift, vy]), radii);
      const leftVerts = baseVerts.map(([vx, vy]) => [-(vx + shift), vy]).reverse();
      const leftRadii = [...radii].reverse();
      filletedPolygon(sLeft, leftVerts, leftRadii);
      totalB = gap + 2 * b;
    } else {
      // Closed box (cajón): toes facing inward, webs on outside. Distance between web inner faces = max(gap, 2*(b-tw)).
      const webInnerHalf = Math.max(gap / 2, b - tw);
      // Left UPN web outer at -(webInnerHalf + tw), toes pointing +X.
      const leftShift = -(webInnerHalf + tw) + B;
      filletedPolygon(sLeft, baseVerts.map(([vx, vy]) => [vx + leftShift, vy]), radii);
      const rightVerts = baseVerts.map(([vx, vy]) => [-(vx + leftShift), vy]).reverse();
      filletedPolygon(sRight, rightVerts, [...radii].reverse());
      totalB = 2 * (webInnerHalf + tw);
    }
    shapes = [sLeft, sRight];
  } else if (series === '2L') {
    // Two equal angles back-to-back with clear gusset gap (default 12 mm).
    const gap = Math.max(0, Number(dims.compositeGap ?? 12));
    r = Math.min(dims.r || ANGLE_ROOT[h] || tw, (b - tw) * .8, (h - tw) * .8);
    r2 = r / 2;
    const baseVerts = [[-B,-H],[B,-H],[B,-H+tw],[-B+tw,-H+tw],[-B+tw,H],[-B,H]];
    const radii = [0,0,r2,r,r2,0];
    const shift = gap / 2 + B;
    const sRight = new THREE.Shape();
    const sLeft = new THREE.Shape();
    filletedPolygon(sRight, baseVerts.map(([vx, vy]) => [vx + shift, vy]), radii);
    filletedPolygon(sLeft, baseVerts.map(([vx, vy]) => [-(vx + shift), vy]).reverse(), [...radii].reverse());
    shapes = [sLeft, sRight];
    totalB = gap + 2 * b;
  } else if (series === 'ARMADA') {
    // Welded plate girder (Viga Armada doble T): sharp welded corners (r = 0).
    r = 0; clearDepth = h - 2 * tf;
    const x = tw / 2, yi = H - tf;
    shape.moveTo(-B, -H); shape.lineTo(B, -H); shape.lineTo(B, -yi);
    shape.lineTo(x, -yi); shape.lineTo(x, yi); shape.lineTo(B, yi);
    shape.lineTo(B, H); shape.lineTo(-B, H); shape.lineTo(-B, yi);
    shape.lineTo(-x, yi); shape.lineTo(-x, -yi); shape.lineTo(-B, -yi);
    shape.closePath();
  } else if (series === 'CHS') {
    shape.absarc(0, 0, H, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, H - tw, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  } else if (series === 'SHS') {
    r = tw * 1.5;
    ri = tw;
    roundRect(shape, b, h, r);
    const hole = new THREE.Path();
    roundRect(hole, b - 2 * tw, h - 2 * tw, ri);
    shape.holes.push(hole);
  } else if (series === 'L') {
    r = Math.min(dims.r || ANGLE_ROOT[h] || tw, (b - tw) * .8, (h - tw) * .8);
    r2 = r / 2;
    filletedPolygon(shape, [[-B,-H],[B,-H],[B,-H+tw],[-B+tw,-H+tw],[-B+tw,H],[-B,H]], [0,0,r2,r,r2,0]);
  } else if (series === 'UPN') {
    r = Math.min(r, (b - tw) * .9, (H - tf) * .9);
    const x = -B + tw, slope = .08;
    r2 = dims.r2 || Math.round(r) / 2;
    const inner = x => H - tf + slope * x;
    clearDepth = 2 * (inner(x) - r * (Math.sqrt(1 + slope * slope) - slope));
    filletedPolygon(shape, [[-B,-H],[B,-H],[B,-inner(B)],[x,-inner(x)],[x,inner(x)],[B,inner(B)],[B,H],[-B,H]], [0,0,r2,r,r,r2,0,0]);
  } else if (series === 'IPN') {
    const x = tw / 2, slope = .14;
    r2 = dims.r2 || Number((r * .6).toFixed(1));
    const inner = x => H - tf + slope * (Math.abs(x) - b / 4);
    clearDepth = 2 * (inner(x) - r * (Math.sqrt(1 + slope * slope) - slope));
    filletedPolygon(shape, [[-B,-H],[B,-H],[B,-inner(B)],[x,-inner(x)],[x,inner(x)],[B,inner(B)],[B,H],[-B,H],[-B,inner(B)],[-x,inner(x)],[-x,-inner(x)],[-B,-inner(B)]], [0,0,r2,r,r,r2,0,0,r2,r,r,r2]);
  } else {
    r = Math.min(r, (B - tw / 2) * .99, (H - tf) * .99);
    const x = tw / 2, yi = H - tf;
    shape.moveTo(-B, -H);
    shape.lineTo(B, -H);
    shape.lineTo(B, -yi);
    shape.lineTo(x + r, -yi);
    shape.absarc(x + r, -yi + r, r, -Math.PI / 2, Math.PI, true);
    shape.lineTo(x, yi - r);
    shape.absarc(x + r, yi - r, r, Math.PI, Math.PI / 2, true);
    shape.lineTo(B, yi);
    shape.lineTo(B, H);
    shape.lineTo(-B, H);
    shape.lineTo(-B, yi);
    shape.lineTo(-x - r, yi);
    shape.absarc(-x - r, yi - r, r, Math.PI / 2, 0, true);
    shape.lineTo(-x, -yi + r);
    shape.absarc(-x - r, -yi + r, r, 0, -Math.PI / 2, true);
    shape.lineTo(-B, -yi);
    shape.closePath();
  }
  const activeShapes = shapes || [shape];
  const moments = sectionMoments(activeShapes);
  const halfTotalB = totalB / 2;
  const dimensions = series === 'CHS'
    ? [['D', h, 'Diámetro exterior'], ['d', h - 2 * tw, 'Diámetro interior'], ['t', tw, 'Espesor']]
    : series === '2UPN'
      ? [['h', h, 'Canto del cordón UPN'], ['B', totalB, 'Anchura total del soporte'], ['s', Number(dims.compositeGap ?? h), 'Separación entre almas'], ['b₁', b, 'Ala de cada UPN'], ['tw', tw, 'Espesor de alma'], ['tf', tf, 'Espesor de ala']]
      : series === '2L'
        ? [['h', h, 'Ala vertical'], ['B', totalB, 'Anchura total 2L'], ['s', Number(dims.compositeGap ?? 12), 'Holgura para cartela'], ['t', tw, 'Espesor de angular']]
        : [['h', h, 'Altura exterior'], ['b', b, 'Anchura exterior'],
          ...(series === 'L' ? [['t', tw, 'Espesor'], ['r1', r, 'Radio de acuerdo'], ['r2', r2, 'Radio de punta']]
            : series === 'SHS' ? [['t', tw, 'Espesor'], ['hi', h - 2 * tw, 'Altura interior'], ['bi', b - 2 * tw, 'Anchura interior'], ['re', r, 'Radio exterior modelado'], ['ri', ri, 'Radio interior modelado']]
              : [['tw', tw, 'Espesor del alma'], ['tf', tf, 'Espesor del ala'], ['d', clearDepth, 'Altura libre entre acuerdos'], ['r', r, 'Radio de acuerdo'], ...(r2 ? [['r2',r2,'Radio de punta']] : [])])];
  const result = { series, shape: activeShapes[0], shapes: activeShapes, h, b: totalB, singleB: b, tw, tf, r, ri, r2, clearDepth, dimensions,
    bounds: { minX: -halfTotalB, maxX: halfTotalB, minY: -H, maxY: H },
    centroid: { x: moments.cx, y: moments.cy }, moments,
    contours: activeShapes.flatMap(s => [s, ...s.holes].map(path => path.getPoints(64))),
    modelNote: shapes ? 'Perfil compuesto · inercias exactas por teorema de Steiner sobre ambos cordones.' : 'Dimensiones nominales · contorno con radios y huecos.',
  };
  cache.set(key, result);
  return result;
}

export function getSectionAxisData(section, catalog = {}) {
  const m = section.moments;
  // x-x (horizontal) = catalog y-y; y-y (vertical) = catalog z-z.
  // The model's centroid and moments remain separate from tabulated values.
  return { ...m, ix: Math.sqrt(m.Ix / m.area), iy: Math.sqrt(m.Iy / m.area),
    Wx: m.Ix / Math.max(section.h / 2 - m.cy, section.h / 2 + m.cy),
    Wy: m.Iy / Math.max(section.b / 2 - m.cx, section.b / 2 + m.cx),
    catalogIx: catalog.Iy ? catalog.Iy * 1e4 : null,
    catalogIy: catalog.Iz ? catalog.Iz * 1e4 : null,
    left: m.cx + section.b / 2, right: section.b / 2 - m.cx,
    bottom: m.cy + section.h / 2, top: section.h / 2 - m.cy,
  };
}
