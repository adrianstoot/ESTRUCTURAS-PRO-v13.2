import { Vector2 } from 'three';

function polygonClearance(point, outline) {
  let inside = false;
  let distance = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j];
    const b = outline[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const span2 = dx ** 2 + dy ** 2;
    const t = span2 ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / span2)) : 0;
    distance = Math.min(distance, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + dx * (point.y - a.y) / dy) inside = !inside;
  }
  return inside ? distance : -distance;
}

/** Evaluates the actual host contour in plate-local metres before creating holes. */
export function checkBoltPlateLayout(plate, coordinates, metric, { inspectExistingHoles = true } = {}) {
  if (!plate || plate.type !== 'plate' || ['cleat', 'neoprene', 'support-bracket', 'slotted-angle', 'concrete', 'rocker-pin'].includes(plate.params.subtype)) {
    return { error: 'Selecciona una chapa plana de acero.' };
  }
  const contour = plate._shapeFromPoints(plate._outlinePoints(), plate.params.cornerRadius).getPoints(32);
  const holes = inspectExistingHoles ? plate._normalisedHoles() : [];
  const holeRadius = metric.holeD / 2000;
  const washerRadius = metric.washerOD / 2000;
  let edge = Infinity;
  let pitch = Infinity;
  for (const [index, point] of coordinates.entries()) {
    const clearance = polygonClearance(point, contour);
    if (clearance < holeRadius + 1e-6) return { error: `El taladro ${index + 1} corta el borde o cae fuera de la chapa.` };
    if (clearance < washerRadius) return { error: `La arandela ${index + 1} sobresale de la chapa.` };
    for (const hole of holes) {
      const clearanceToHole = hole.points.length >= 3
        ? -polygonClearance(new Vector2(point.x, point.y), hole.points)
        : Math.hypot(point.x - hole.x, point.y - hole.y) - hole.radius;
      if (clearanceToHole < washerRadius + 1e-6) return { error: `El tornillo ${index + 1} invade un hueco existente.` };
    }
    for (let j = 0; j < index; j += 1) {
      const separation = Math.hypot(point.x - coordinates[j].x, point.y - coordinates[j].y);
      if (separation < washerRadius * 2) return { error: 'Las arandelas se solapan. Aumenta el paso.' };
      pitch = Math.min(pitch, separation);
    }
    edge = Math.min(edge, clearance);
  }
  return { edge, pitch };
}
