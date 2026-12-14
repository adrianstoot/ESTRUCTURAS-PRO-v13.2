/**
 * Revisión constructiva del montaje — Construcción IV / Estructuras II (ETSIE-UPV).
 * Integra la teoría y normativa de los apuntes oficiales de clase, Cuaderno 1,
 * Detalles Bloques 1 y 2, PPTX Tipología Estructural, Código Estructural (Anejo 26)
 * y CTE DB-SE-A.
 *
 * Hallazgo: { level: 'error'|'warn'|'info'|'ok', rule, ref, message, objects: [] }
 */
import * as THREE from 'three';
import { FASTENER_METRICS } from '../entities/Fastener.js';

const CHANGE_LIMIT = 0.02; // Apuntes Tema 5-8: diferencia ≤ 2 cm → bastan las chapas de transición
const EXPANSION_MIN_GAP = 0.05; // PPTX diap. 40 y 44: separación mínima entre pilares en junta = 5 cm

const boxOf = object => {
  try { return object.getBoundingBox?.() || null; } catch { return null; }
};
const overlapXZ = (a, b, margin = 0) =>
  a.min.x <= b.max.x + margin && a.max.x >= b.min.x - margin && a.min.z <= b.max.z + margin && a.max.z >= b.min.z - margin;
const label = o => o.params?.role || o.designation || o.type;

function isColumnLike(profile, box) {
  if (profile.params?.orientation === 'column') return true;
  if (!box) return false;
  const h = box.max.y - box.min.y;
  const w = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  return h > 2 * w;
}

function isDiagonalLike(profile) {
  if (!profile?.mesh) return false;
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(profile.mesh.getWorldQuaternion(new THREE.Quaternion())).normalize();
  const absY = Math.abs(dir.y);
  return absY > 0.22 && absY < 0.96; // ~13° to 74° inclination
}

export function reviewAssembly(objects = []) {
  const all = objects.filter(o => o?.mesh && o.mesh.visible !== false);
  const findings = [];
  const add = (level, rule, ref, message, objs = []) => findings.push({ level, rule, ref, message, objects: objs });

  const profiles = all.filter(o => o.type === 'profile');
  const plates = all.filter(o => o.type === 'plate');
  const fasteners = all.filter(o => o.type === 'fastener');
  const welds = all.filter(o => o.type === 'weld');
  const boxes = new Map(all.map(o => [o, boxOf(o)]));

  const columns = profiles.filter(p => isColumnLike(p, boxes.get(p)));
  const beams = profiles.filter(p => !isColumnLike(p, boxes.get(p)) && !isDiagonalLike(p));
  const diagonals = profiles.filter(p => !isColumnLike(p, boxes.get(p)) && isDiagonalLike(p));
  const basePlates = plates.filter(p => ['base', 'bearing-plate'].includes(p.params?.subtype));
  const stiffeners = plates.filter(p => ['stiffener', 'gusset-triangle', 'gusset-custom', 'gusset-square'].includes(p.params?.subtype));
  const concretes = plates.filter(p => p.params?.subtype === 'concrete');

  // 1 · Basas y zapatas H.A. (Detalles p.2-3, Cuaderno-1 p.2-3, Tema 1-4 p.17-18)
  for (const column of columns) {
    const b = boxes.get(column); if (!b) continue;
    const footingUnder = concretes.find(c => {
      const cb = boxes.get(c);
      return cb && overlapXZ(cb, b, 0.05) && Math.abs(cb.max.y - b.min.y) < 0.08;
    });
    const isGroundOrFooting = b.min.y <= 0.5 || Boolean(footingUnder);
    if (!isGroundOrFooting) continue;

    const plate = basePlates.find(p => {
      const pb = boxes.get(p);
      return pb && overlapXZ(pb, b, 0.03) && Math.abs(pb.max.y - b.min.y) < 0.05;
    });
    if (!plate) {
      add('warn', 'Basa sin placa', 'Detalles · basa de pilar',
        `${label(column)} arranca sin placa base: añade placa base, mortero de retacado (3–5 cm) y pernos de anclaje en J/L.`,
        [column]);
      continue;
    }
    const pb = boxes.get(plate);
    const anchors = fasteners.filter(f => {
      const fb = boxes.get(f);
      return fb && overlapXZ(fb, pb, 0.03) && fb.max.y >= pb.min.y - 0.02 && fb.min.y <= pb.max.y + 0.45;
    });
    if (anchors.length < 2) {
      add('warn', 'Pernos de anclaje', 'Cuaderno 1 · Nudos 1–3',
        `La placa de ${label(column)} tiene ${anchors.length} perno(s): se requieren al menos 2 pernos de anclaje (4 en basas a flexión).`,
        [plate]);
    } else if (anchors.length < 4) {
      add('info', 'Pernos de anclaje', 'Detalles · compresión y flexión',
        `La placa de ${label(column)} lleva ${anchors.length} pernos (válido a compresión centrada). Si trabaja a flexión, añade cartelas y 4+ pernos.`,
        [plate]);
    } else {
      add('ok', 'Basa anclada', 'Cuaderno 1 · Nudos 1–3',
        `${label(column)}: placa base con ${anchors.length} pernos de anclaje.`,
        [plate]);
    }

    const plateThickMm = (plate.params?.thickness || 0.02) * 1000;
    const colTf = column.tf || 12;
    if (plateThickMm < colTf * 1.15) {
      add('warn', 'Espesor de placa base', 'Tema 4 · basas',
        `Placa base de ${plateThickMm.toFixed(0)} mm para ${label(column)} (tf = ${colTf.toFixed(1)} mm): conviene espesor superior al ala del soporte.`,
        [plate, column]);
    }

    const stiffened = stiffeners.some(p => {
      const sb = boxes.get(p);
      return sb && overlapXZ(sb, pb, 0.06) && Math.abs(sb.min.y - pb.max.y) < 0.04;
    });
    if (!stiffened) {
      add('info', 'Cartelas de basa', 'Detalles · cartela rigidizadora',
        `${label(column)}: sin cartelas sobre la placa base. Son obligatorias si el empotramiento trabaja a flexión (Nudos 2 y 3).`,
        [plate]);
    }
  }

  // 1b · Comprobación de zapatas H.A. (HL ≥ 10 cm, mortero retacado 3–5 cm)
  for (const conc of concretes) {
    if (conc.params?.concreteKind !== 'footing') continue;
    const hlMm = (conc.params.blindingThickness || 0) * 1000;
    const groutMm = (conc.params.groutThickness || 0) * 1000;
    if (hlMm < 99) {
      add('warn', 'Hormigón de limpieza (HL)', 'Cuaderno 1 · Nudos 1–3',
        `${label(conc)}: hormigón de limpieza de ${hlMm.toFixed(0)} mm (< 100 mm exigidos por criterio constructivo).`,
        [conc]);
    }
    if (groutMm < 25 || groutMm > 60) {
      add('info', 'Mortero de retacado', 'Tema 4 · montaje de basas',
        `${label(conc)}: espesor de retacado ${groutMm.toFixed(0)} mm (recomendado 30–50 mm para nivelación con tuerca inferior).`,
        [conc]);
    }
  }

  // 2 · Cambios de perfil en pilares apilados (Tema 5-8, Defectos p.10-12, PPTX diap. 27-28)
  for (let i = 0; i < columns.length; i++) {
    for (let j = 0; j < columns.length; j++) {
      if (i === j) continue;
      const lower = boxes.get(columns[i]), upper = boxes.get(columns[j]);
      if (!lower || !upper || Math.abs(lower.max.y - upper.min.y) > 0.06 || !overlapXZ(lower, upper, 0.02)) continue;
      const dx = Math.abs((lower.max.x - lower.min.x) - (upper.max.x - upper.min.x));
      const dz = Math.abs((lower.max.z - lower.min.z) - (upper.max.z - upper.min.z));
      const diff = Math.max(dx, dz);
      if (diff < 0.001) continue;
      const between = plates.filter(p => {
        const pb = boxes.get(p);
        return pb && pb.min.y > lower.max.y - 0.05 && pb.max.y < upper.min.y + 0.05 && overlapXZ(pb, lower, 0.03);
      });
      const nearStiffeners = stiffeners.filter(p => {
        const sb = boxes.get(p);
        return sb && overlapXZ(sb, lower, 0.05) && sb.max.y >= lower.max.y - 0.35 && sb.min.y <= upper.min.y + 0.35;
      });
      if (diff <= CHANGE_LIMIT + 0.0005) {
        add(between.length ? 'ok' : 'warn', 'Cambio de perfil ≤ 2 cm', 'Tema 5-8 · cambios de perfiles',
          between.length
            ? `Cambio ${label(columns[i])} → ${label(columns[j])} (${(diff * 1000).toFixed(0)} mm ≤ 20 mm): resuelto con chapa de cabeza/base.`
            : `Cambio ${label(columns[i])} → ${label(columns[j])} (${(diff * 1000).toFixed(0)} mm ≤ 20 mm): añade chapa de transición entre ambos soportes.`,
          [columns[i], columns[j]]);
      } else {
        add(between.length && nearStiffeners.length ? 'ok' : between.length ? 'info' : 'error',
          'Cambio de perfil > 2 cm', 'Criterio constructivo · α ≤ 30° y 0,75·H',
          `Cambio fuerte ${label(columns[i])} → ${label(columns[j])} (${(diff * 1000).toFixed(0)} mm > 20 mm): exige chapa de transición + rigidizadores de alma (altura ≥ 0,75·H, transición α ≤ 30°)${nearStiffeners.length ? '' : ' — faltan rigidizadores'}.`,
          [columns[i], columns[j]]);
      }
    }
  }

  // 3 · Soportes compuestos 2UPN montados por el alumno con presillas (Tema 5, PPTX diap. 19-20)
  const upnCols = columns.filter(p => p.params?.series === 'UPN');
  const checkedUpnPairs = new Set();
  for (let i = 0; i < upnCols.length; i++) {
    for (let j = i + 1; j < upnCols.length; j++) {
      const a = boxes.get(upnCols[i]), b = boxes.get(upnCols[j]);
      if (!a || !b) continue;
      const overlapY = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
      if (overlapY < 0.4) continue;
      const centerDist = Math.hypot(
        ((a.min.x + a.max.x) - (b.min.x + b.max.x)) / 2,
        ((a.min.z + a.max.z) - (b.min.z + b.max.z)) / 2,
      );
      if (centerDist < 0.04 || centerDist > 0.75) continue;
      const pairKey = `${upnCols[i].id}:${upnCols[j].id}`;
      if (checkedUpnPairs.has(pairKey)) continue;
      checkedUpnPairs.add(pairKey);
      const unionBox = a.clone().union(b);
      const battens = plates.filter(pl => {
        if (['concrete', 'neoprene'].includes(pl.params?.subtype)) return false;
        const pb = boxes.get(pl);
        return pb && unionBox.clone().expandByScalar(0.03).intersectsBox(pb)
          && pb.min.y >= unionBox.min.y - 0.03 && pb.max.y <= unionBox.max.y + 0.03
          && (pb.max.y - pb.min.y) < overlapY * 0.45;
      });
      // Group front/back pairs by vertical Y level (presillas van a pares en caras opuestas)
      const levels = [];
      for (const bt of battens) {
        const midY = (boxes.get(bt).min.y + boxes.get(bt).max.y) / 2;
        if (!levels.some(y => Math.abs(y - midY) < 0.06)) levels.push(midY);
      }
      levels.sort((u, v) => u - v);
      const iMinMm = Math.min(upnCols[i].engineeringData?.iy || 2, upnCols[i].engineeringData?.iz || 2) * 10;
      const maxBayMm = Math.min(1000, 50 * iMinMm);
      if (levels.length < 4) {
        add('warn', 'Soporte 2UPN · presillas insuficientes', 'Criterio soportes compuestos · mín. 4 presillas',
          `Pareja ${label(upnCols[i])} + ${label(upnCols[j])}: detectados ${levels.length} nivel(es) de presillas. Se exigen mínimo 4 presillas (3 vanos libres) solapando ≥ ½ del ala.`,
          [upnCols[i], upnCols[j]]);
      } else {
        const maxGapMm = Math.max(...levels.slice(1).map((y, idx) => (y - levels[idx]) * 1000));
        if (maxGapMm > maxBayMm + 15) {
          add('warn', 'Separación de presillas L > 50·ix', 'Criterio soportes compuestos · L ≤ 50·ix',
            `Pareja 2UPN: paso máximo entre presillas ${maxGapMm.toFixed(0)} mm > límite ${maxBayMm.toFixed(0)} mm (mín. entre 50·iₓ y 1000 mm).`,
            [upnCols[i], upnCols[j]]);
        } else {
          add('ok', 'Soporte compuesto 2UPN empresillado', 'Criterio L ≤ 50·ix',
            `Pareja 2UPN con ${levels.length} niveles de presillas (paso máx. ${maxGapMm.toFixed(0)} mm ≤ ${maxBayMm.toFixed(0)} mm).`,
            [upnCols[i], upnCols[j]]);
        }
      }
    }
  }

  // 4 · Vigas VOID alveolares: cegado de alvéolos en extremos y apoyos (Detalles-Cuadernillo p.4-8, B1-2 p.2,12)
  for (const voidBeam of profiles.filter(p => p.params?.series === 'VOID' && p.voidLayout)) {
    const vb = boxes.get(voidBeam);
    const hasSupportOrLoad = [...columns, ...concretes, ...plates.filter(p => p.params?.subtype === 'rocker-pin')]
      .some(other => {
        const ob = boxes.get(other);
        return ob && vb && ob.clone().expandByScalar(0.06).intersectsBox(vb);
      });
    const blindCount = voidBeam.voidLayout.blindIndices?.length || 0;
    if (hasSupportOrLoad && blindCount === 0 && voidBeam.voidLayout.count > 0) {
      add('warn', 'Viga VOID · alvéolos sin cegar', 'Cuaderno 1 · Nudos 12–15',
        `${label(voidBeam)} apoya o recibe carga puntual con todos sus alvéolos abiertos: ciega los alvéolos extremos en el inspector (o añade chapa hexagonal de cierre).`,
        [voidBeam]);
    } else if (blindCount > 0) {
      add('ok', 'Viga VOID · alvéolos cegados', 'Cuaderno 1 · Nudos 12–15',
        `${label(voidBeam)}: ${blindCount} alvéolo(s) cegado(s) en extremos para resistir cortante en apoyos.`,
        [voidBeam]);
    }
  }

  // 5 · Uniones viga-pilar: clasificación articulada (½h ≤ m ≤ 2/3h) vs rígida + rigidizadores de alma (PPTX diap. 11–16, 25)
  for (const beam of beams) {
    const bb = boxes.get(beam); if (!bb) continue;
    const beamH = beam.engineeringData?.h || (bb.max.y - bb.min.y) * 1000;
    const beamClearWebMm = beam.sectionGeometry?.clearDepth || Math.max(40, beamH - 2 * (beam.tf || 10));
    for (const col of columns) {
      const cb = boxes.get(col); if (!cb) continue;
      if (!cb.clone().expandByScalar(0.03).intersectsBox(bb)) continue;
      const jointWelds = welds.filter(w => {
        const ids = [w.params?.joint?.aId, w.params?.joint?.bId, w.params?.a?.objectId, w.params?.b?.objectId].filter(Boolean);
        return ids.includes(beam.id) && ids.includes(col.id);
      });
      if (!jointWelds.length) continue;
      const verticalWelds = jointWelds.filter(w => w.pointA && w.pointB && Math.abs(w.pointA.y - w.pointB.y) > 0.7 * w.pointA.distanceTo(w.pointB));
      const horizWelds = jointWelds.filter(w => w.pointA && w.pointB && Math.abs(w.pointA.y - w.pointB.y) < 0.3 * w.pointA.distanceTo(w.pointB));
      if (horizWelds.length >= 2) {
        // Nudo rígido (alas soldadas) → comprobar rigidizadores en alma del pilar
        const colStiff = stiffeners.filter(s => {
          const sb = boxes.get(s);
          return sb && cb.clone().expandByScalar(0.02).intersectsBox(sb) && sb.min.y >= bb.min.y - 0.06 && sb.max.y <= bb.max.y + 0.06;
        });
        if (colStiff.length < 2) {
          add('warn', 'Nudo rígido sin rigidizadores', 'PPTX diap. 25 / Tema 1-4 p.11',
            `Encuentro rígido ${label(beam)}–${label(col)} con alas soldadas y ${colStiff.length} rigidizador(es): coloca rigidizadores de alma alineados con las alas de tracción y compresión.`,
            [beam, col]);
        } else {
          add('ok', 'Nudo rígido rigidizado', 'PPTX diap. 25 · nudos rígidos',
            `Encuentro ${label(beam)}–${label(col)}: alas soldadas y ${colStiff.length} rigidizadores de alma en el soporte.`,
            [beam, col]);
        }
      } else if (verticalWelds.length > 0 && horizWelds.length === 0) {
        const maxM = Math.max(...verticalWelds.map(w => (w.getLength?.() || 0) * 1000));
        const lo = beamClearWebMm * 0.45, hi = beamClearWebMm * (2 / 3) + 4;
        if (maxM <= hi && maxM >= lo) {
          add('ok', 'Nudo articulado (½–⅔ h)', 'PPTX diap. 16 · articulación de alma',
            `Encuentro ${label(beam)}–${label(col)}: soldadura de alma m = ${maxM.toFixed(0)} mm dentro del rango articulado ½–⅔ h_alma (${(beamClearWebMm * 0.5).toFixed(0)}–${(beamClearWebMm * 2 / 3).toFixed(0)} mm).`,
            [beam, col]);
        } else if (maxM > hi) {
          add('info', 'Nudo semirrígido (m > ⅔ h)', 'PPTX diap. 16 · clasificación rigidez',
            `Encuentro ${label(beam)}–${label(col)}: soldadura de alma m = ${maxM.toFixed(0)} mm > ⅔ h_alma (${(beamClearWebMm * 2 / 3).toFixed(0)} mm). Se comporta como semirrígido; si buscas articulación pura, acorta a ½–⅔ h.`,
            [beam, col]);
        }
      }
    }
  }

  // 6 · Soldaduras: pareja, longitud mínima Anejo 26 y garganta máxima g ≤ 0,7·tmin (PPTX diap. 12, Anejo 26)
  for (const weld of welds) {
    const status = weld.getJointStatus?.();
    if (status && status !== 'confirmed') {
      add('warn', 'Soldadura sin pareja', 'Anejo 26 · uniones soldadas',
        `Cordón ${label(weld)}: ${status === 'missing' ? 'falta una de las piezas' : status === 'changed' ? 'las piezas se han movido, vuelve a colocarlo' : 'sin pareja de piezas comprobada'}.`,
        [weld]);
    }
    const length = weld.getLength?.() ?? 0;
    const throat = weld.params?.throat || weld.params?.radius || 0.005;
    const min = Math.max(0.03, 6 * throat);
    if (length > 0 && length < min) {
      add('error', 'Cordón corto', 'Anejo 26 · Leff ≥ máx(30 mm, 6a)',
        `Cordón de ${(length * 1000).toFixed(0)} mm con garganta a = ${(throat * 1000).toFixed(1)} mm: mínimo ${(min * 1000).toFixed(0)} mm para ser eficaz.`,
        [weld]);
    }
    if (throat * 1000 < 2.9) {
      add('warn', 'Garganta mínima a ≥ 3 mm', 'Código Estructural · Anejo 26',
        `Cordón con garganta a = ${(throat * 1000).toFixed(1)} mm (< 3 mm mínimos recomendados en soldadura estructural).`,
        [weld]);
    }
    const hostA = all.find(o => o.id === (weld.params?.joint?.aId || weld.params?.a?.objectId));
    const hostB = all.find(o => o.id === (weld.params?.joint?.bId || weld.params?.b?.objectId));
    const tMin = Math.min(
      Number(hostA?.tw || hostA?.params?.thickness * 1000 || Infinity),
      Number(hostB?.tw || hostB?.params?.thickness * 1000 || Infinity),
    );
    if (Number.isFinite(tMin) && tMin > 0 && throat * 1000 > 0.72 * tMin) {
      add('warn', 'Garganta excesiva (a > 0,7·t)', 'PPTX diap. 12 / Anejo 26',
        `Cordón con a = ${(throat * 1000).toFixed(1)} mm sobre espesor mínimo ${tMin.toFixed(1)} mm (máx. ≈ ${(0.7 * tMin).toFixed(1)} mm; criterio práctico a_máx ≈ 0,6·e).`,
        [weld]);
    }
  }

  // 7 · Juntas de dilatación: Pieza 02, doble pilar ≥ 5 cm y neopreno (PPTX diap. 38–48, Cuaderno-1 p.13)
  const neoprenes = plates.filter(p => p.params?.subtype === 'neoprene');
  for (const piece of plates.filter(p => p.params?.subtype === 'slotted-angle')) {
    const l = piece.getSlottedAngleLayout();
    const travelMm = (l.slotL - l.slotD) * 1000;
    if (l.slotL < l.slotD * 2) {
      add('warn', 'Ranura oval corta', 'CT4 · juntas de dilatación',
        `La ranura de ${label(piece)} deja solo ${travelMm.toFixed(0)} mm de recorrido: alárgala al menos a 2×Ø del tornillo.`,
        [piece]);
    } else {
      add('ok', 'Apoyo deslizante · Pieza 02', 'CT4 · juntas de dilatación',
        `Pieza 02 con recorrido libre de ${travelMm.toFixed(0)} mm en el coliso horizontal.`,
        [piece]);
    }
    const pb = boxes.get(piece);
    const hasNeopreneNearby = pb && neoprenes.some(n => boxes.get(n) && boxes.get(n).clone().expandByScalar(0.25).intersectsBox(pb));
    if (!hasNeopreneNearby) {
      add('info', 'Apoyo móvil sin neopreno', 'Cuaderno 1 · Nudo 19 / PPTX diap. 42',
        `${label(piece)} no tiene lámina de neopreno cercana: en apoyos deslizantes de junta de dilatación (Nudo 19) suele apoyarse la viga sobre neopreno zunchado.`,
        [piece]);
    }
  }

  // Doble pilar en junta de dilatación: separación mínima 5 cm (PPTX diap. 40 y 44)
  for (let i = 0; i < columns.length; i++) {
    for (let j = i + 1; j < columns.length; j++) {
      const a = boxes.get(columns[i]), b = boxes.get(columns[j]);
      if (!a || !b) continue;
      if (Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) < 0.3) continue; // not side by side vertically
      const gapX = Math.max(0, Math.max(a.min.x - b.max.x, b.min.x - a.max.x));
      const gapZ = Math.max(0, Math.max(a.min.z - b.max.z, b.min.z - a.max.z));
      const clearGap = Math.hypot(gapX, gapZ);
      if (clearGap > 0.002 && clearGap < EXPANSION_MIN_GAP - 0.002) {
        add('warn', 'Junta doble pilar < 5 cm', 'PPTX diap. 40 y 44 · juntas',
          `Separación entre ${label(columns[i])} y ${label(columns[j])} = ${(clearGap * 1000).toFixed(0)} mm (< 50 mm mínimos en juntas de dilatación con doble pilar).`,
          [columns[i], columns[j]]);
      }
    }
  }

  // 8 · Apoyos articulados sobre cuadradillo / redondo (PPTX diap. 19 y 23, Cuaderno-1 Nudos 6,7,14,17)
  for (const pin of plates.filter(p => p.params?.subtype === 'rocker-pin')) {
    const pb = boxes.get(pin); if (!pb) continue;
    const pinLengthMm = (pin.params.height || 0.26) * 1000;
    const supportedBeam = beams.find(b => {
      const bb = boxes.get(b);
      return bb && overlapXZ(bb, pb, 0.03) && Math.abs(bb.min.y - pb.max.y) < 0.05;
    });
    if (supportedBeam) {
      const flangeB = supportedBeam.engineeringData?.b || 150;
      if (pinLengthMm < flangeB) {
        add('warn', 'Cuadradillo más corto que el ala', 'PPTX diap. 19 · viga continua',
          `${label(pin)} (L = ${pinLengthMm.toFixed(0)} mm) es menor que el ala de ${label(supportedBeam)} (b = ${flangeB.toFixed(0)} mm): debe sobresalir del ala.`,
          [pin, supportedBeam]);
      } else {
        add('ok', 'Apoyo de viga continua', 'PPTX diap. 19 y 23 · Nudos 6, 7, 14',
          `${label(pin)} (L = ${pinLengthMm.toFixed(0)} mm > b = ${flangeB.toFixed(0)} mm) correctamente dimensionado bajo ${label(supportedBeam)}.`,
          [pin, supportedBeam]);
      }
    }
  }

  // 9 · Principios constructivos de celosías / cerchas (Cuaderno-1 p.20, Detalles B1-2 p.4-5)
  if (diagonals.length > 0) {
    for (const gusset of plates.filter(p => ['gusset-triangle', 'gusset-custom', 'gusset-square'].includes(p.params?.subtype))) {
      const gb = boxes.get(gusset); if (!gb) continue;
      const topChord = beams.find(b => {
        const bb = boxes.get(b);
        return bb && bb.clone().expandByScalar(0.04).intersectsBox(gb);
      });
      if (topChord) {
        const tb = boxes.get(topChord);
        if (gb.max.y > tb.max.y + 0.008) {
          add('warn', 'Cartela sobresale del cordón', 'Detalles B1-2 p.5 · celosías',
            `${label(gusset)} sobresale ${((gb.max.y - tb.max.y) * 1000).toFixed(0)} mm por encima de ${label(topChord)}: en cerchas la cartela no debe sobresalir del cordón superior.`,
            [gusset, topChord]);
        }
      }
    }
  }

  // 10 · Tornillería y conectores (CTE DB-SE-A §8, CT4 p.13)
  for (const bolt of fasteners) {
    const fb = boxes.get(bolt); if (!fb) continue;
    const host = [...plates, ...profiles].some(h => {
      const hb = boxes.get(h);
      return hb && hb.intersectsBox(fb);
    });
    if (!host) {
      add('warn', 'Fijación suelta', 'CTE DB-SE-A §8',
        `${label(bolt)} no toca ninguna chapa, perfil ni soporte.`,
        [bolt]);
    }
    if (bolt.params?.subtype === 'stud') {
      const d = bolt.tw || 20;
      const h = Number(bolt.params.shankLength) || 100;
      if (h / d < 2.5) {
        add('warn', 'Esbeltez de conector (h/d < 2,5)', 'CT4 p.13 / Eurocódigo 4',
          `${label(bolt)}: relación h/d = ${(h / d).toFixed(1)} (< 2,5 mínimo en forjados compuestos; recomendado ≥ 4).`,
          [bolt]);
      }
    }

    // 11 · Accesibilidad de llave de apriete frente a alma/alas de perfiles (EN 1090-2)
    if (bolt.params?.subtype === 'bolt' || bolt.params?.subtype === 'anchor') {
      const mData = FASTENER_METRICS[bolt.params?.metric] || FASTENER_METRICS.M16;
      const wrenchRadiusM = (mData.s * 0.92) / 1000;
      const boltOrigin = bolt.mesh.getWorldPosition(new THREE.Vector3());
      for (const prof of profiles) {
        const pb = boxes.get(prof);
        const eng = prof.engineeringData;
        if (!pb || !eng || !prof.sectionGroup) continue;
        if (!pb.clone().expandByScalar(wrenchRadiusM + 0.015).intersectsBox(fb)) continue;
        prof.sectionGroup.updateWorldMatrix(true, false);
        const loc = prof.sectionGroup.worldToLocal(boltOrigin.clone());
        const halfL = (Number(prof.params?.length) || 1) / 2;
        if (Math.abs(loc.z) > halfL + 0.04) continue;
        const halfB = (eng.b || 100) / 2000;
        const halfH = (eng.h || 200) / 2000;
        const halfTw = (eng.tw || 8) / 2000;
        const tfM = (eng.tf || 12) / 1000;
        const insideFlangeSpan = Math.abs(loc.x) <= halfB + 0.005 && Math.abs(loc.y) <= halfH + 0.005;
        if (!insideFlangeSpan) continue;
        const clearWeb = Math.abs(loc.x) - halfTw;
        const clearFlange = (halfH - tfM) - Math.abs(loc.y);
        const minClearM = Math.min(clearWeb > 0.001 ? clearWeb : Infinity, clearFlange > 0.001 ? clearFlange : Infinity);
        if (Number.isFinite(minClearM) && minClearM < wrenchRadiusM) {
          add('warn', 'Accesibilidad de llave comprometida', 'EN 1090-2 · espacio de apriete',
            `${label(bolt)} queda a ${(minClearM * 1000).toFixed(0)} mm del alma/ala de ${label(prof)} (mín. recomendado ~${Math.round(wrenchRadiusM * 1000)} mm para girar la llave/vaso).`,
            [bolt, prof]);
          break;
        }
      }
    }
  }

  // 12 · Recorte de acuerdo r en rigidizadores contra perfiles laminados (paso de antorcha y radio r)
  const rolledProfiles = profiles.filter(p => (p.engineeringData?.r || 0) >= 6);
  const checkedStiffeners = plates.filter(p =>
    p.params?.subtype === 'stiffener'
    || ['beam-stiffener', 'column-stiffener', 'continuity-plate'].includes(p.params?.role)
  );
  for (const stiff of checkedStiffeners) {
    const sb = boxes.get(stiff); if (!sb) continue;
    const hostRolled = rolledProfiles.find(p => {
      const pb = boxes.get(p);
      return pb && pb.clone().expandByScalar(0.015).intersectsBox(sb);
    });
    if (!hostRolled) continue;
    const rMm = Math.round(hostRolled.engineeringData.r);
    const snipeMm = Number(stiff.params?.snipeMm || 0);
    const pts = Array.isArray(stiff.params?.points) ? stiff.params.points : [];
    const hasCustomSnipe = pts.length >= 5;
    if (snipeMm < rMm * 0.75 && !hasCustomSnipe) {
      add('warn', 'Rigidizador sin recorte de acuerdo r', 'Ejecución · acuerdo de laminación y antorcha',
        `${label(stiff)} junto a ${label(hostRolled)} (radio r = ${rMm} mm) no tiene chaflán de acuerdo ≥ ${rMm} mm: apoyaría sobre el radio del perfil e impediría el paso de la antorcha.`,
        [stiff, hostRolled]);
    }
  }

  // 13 · Accesibilidad de antorcha de soldadura en ángulos agudos (< 60°)
  for (const weld of welds) {
    const ang = Number(weld.params?.joint?.includedAngleDeg);
    if (weld.params?.fillet !== false && Number.isFinite(ang) && ang > 1 && ang < 60) {
      add('warn', 'Ángulo agudo para antorcha (< 60°)', 'CTE DB-SE-A §8.6.2 · EN 1090-2',
        `${label(weld)}: ángulo entre caras de ${ang.toFixed(0)}° (< 60°); la antorcha no alcanza la raíz del cordón con garantía de fusión.`,
        [weld]);
    }
  }

  if (!findings.length) {
    add('ok', 'Sin hallazgos', 'Código Estructural · CTE DB-SE-A',
      all.length ? 'El montaje cumple todas las reglas constructivas revisadas.' : 'El modelo está vacío: coloca perfiles y uniones para revisarlos.',
      []);
  }
  return findings;
}

export function summariseFindings(findings) {
  const count = level => findings.filter(f => f.level === level).length;
  return { errors: count('error'), warnings: count('warn'), infos: count('info'), ok: count('ok') };
}
