// Distances and areas are expressed in the same units as the input coordinates.
const orientation = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function polygonArea(points) {
  if (points.length < 3) return 0;
  const origin = points[0];
  return Math.abs(points.slice(1, -1).reduce((area, point, index) =>
    area + orientation(origin, point, points[index + 2]), 0)) / 2;
}

function orientationSign(a, b, c) {
  const cross = orientation(a, b, c);
  const tolerance = 1e-10 * distance(a, b) * distance(a, c);
  return Math.abs(cross) <= tolerance ? 0 : Math.sign(cross);
}

function segmentsIntersect(a, b, c, d) {
  const abC = orientationSign(a, b, c);
  const abD = orientationSign(a, b, d);
  const cdA = orientationSign(c, d, a);
  const cdB = orientationSign(c, d, b);
  if (abC * abD < 0 && cdA * cdB < 0) return true;
  const onSegment = (start, end, point) => point.x >= Math.min(start.x, end.x) - 1e-8
    && point.x <= Math.max(start.x, end.x) + 1e-8
    && point.y >= Math.min(start.y, end.y) - 1e-8
    && point.y <= Math.max(start.y, end.y) + 1e-8;
  return (abC === 0 && onSegment(a, b, c)) || (abD === 0 && onSegment(a, b, d))
    || (cdA === 0 && onSegment(c, d, a)) || (cdB === 0 && onSegment(c, d, b));
}

export function validateOutline(points, { minEdge = 0.01, minArea = 0.01 } = {}) {
  if (points.length < 3) return 'El contorno necesita al menos tres vértices.';
  if (points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return 'Revise las coordenadas del contorno.';
  }
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    if (distance(a, b) < minEdge) return 'Hay lados menores de 0,01 mm.';
    if (orientationSign(a, b, c) === 0 &&
      (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0) {
      return 'Dos lados consecutivos retroceden sobre la misma línea.';
    }
    for (let j = i + 2; j < points.length; j += 1) {
      if (i === 0 && j === points.length - 1) continue;
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % points.length])) {
        return 'El contorno tiene lados que se cruzan o se tocan.';
      }
    }
  }
  return polygonArea(points) < minArea ? 'El área del contorno es insuficiente.' : '';
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx ** 2 + dy ** 2;
  if (!lengthSquared) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInOutline(point, outline) {
  let inside = false;
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function roundHoleFitsOutline(hole, outline, clearance = 0) {
  const radius = hole.radius ?? hole.diameter / 2;
  return Number.isFinite(radius) && radius > 0 && pointInOutline(hole, outline)
    && outline.every((a, i) => distanceToSegment(hole, a, outline[(i + 1) % outline.length]) > radius + clearance);
}

export function roundHolesFit(holes, outline, clearance = 0) {
  return holes.every((hole, index) => roundHoleFitsOutline(hole, outline, clearance) &&
    holes.slice(0, index).every(previous => distance(hole, previous) >
      (hole.radius ?? hole.diameter / 2) + (previous.radius ?? previous.diameter / 2) + clearance));
}

export function slotOutline({ x, y, diameter, slotLength, angle = 0 }) {
  if (!(diameter > 0) || !(slotLength > diameter)) return [];
  const radius = diameter / 2;
  const offset = (slotLength - diameter) / 2;
  const radians = angle * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const ring = [];
  for (const sign of [1, -1]) {
    for (let i = 0; i <= 16; i += 1) {
      const step = -Math.PI / 2 + i * Math.PI / 16 + (sign < 0 ? Math.PI : 0);
      const u = sign * offset + radius * Math.cos(step);
      const v = radius * Math.sin(step);
      ring.push({ x: x + u * cosine - v * sine, y: y + u * sine + v * cosine });
    }
  }
  return ring;
}

function polygonHoleFits(points, outline, clearance) {
  return points.every(point => pointInOutline(point, outline))
    && !ringsTouch(points, outline, clearance);
}

function ringsTouch(first, second, clearance) {
  return first.some((a, i) => second.some((c, j) => {
    const b = first[(i + 1) % first.length];
    const d = second[(j + 1) % second.length];
    return segmentsIntersect(a, b, c, d) || (clearance > 0 &&
      Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d),
        distanceToSegment(c, a, b), distanceToSegment(d, a, b)) <= clearance);
  }));
}

export function plateHolesFit(holes, outline, clearance = 0) {
  const polygons = [];
  const circles = [];
  for (const hole of holes) {
    if (!hole) return false;
    const points = hole.points?.length ? hole.points.map(point => ({ x: point.x ?? point[0], y: point.y ?? point[1] }))
      : slotOutline(hole);
    if (points.length) polygons.push(points);
    else circles.push(hole);
  }
  return roundHolesFit(circles, outline, clearance) && polygons.every((polygon, index) =>
    polygonHoleFits(polygon, outline, clearance) &&
    !polygons.slice(0, index).some(other => ringsTouch(polygon, other, clearance) ||
      pointInOutline(other[0], polygon) || pointInOutline(polygon[0], other)) &&
    !circles.some(circle => pointInOutline(circle, polygon) || polygon.some((a, i) =>
      distanceToSegment(circle, a, polygon[(i + 1) % polygon.length]) <= (circle.radius ?? circle.diameter / 2) + clearance)));
}

export function mirrorPlateHoles(holes) {
  return holes.map(hole => {
    if (hole?.points?.length) {
      return { ...hole, points: hole.points.map(point => ({
        x: -(point.x ?? point[0]), y: point.y ?? point[1],
      })).reverse() };
    }
    return { ...hole, x: -hole.x, ...(hole.slotLength > 0 ? { angle: -(hole.angle || 0) } : {}) };
  });
}
