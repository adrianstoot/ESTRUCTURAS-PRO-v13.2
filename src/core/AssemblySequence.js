import * as THREE from 'three';

export const ASSEMBLY_PHASES = Object.freeze([
  { id: 1, short: '1 · Cimentación',  title: 'Zapata y hormigón de limpieza (HL)', stage: 'foundation' },
  { id: 2, short: '2 · Pernos J/L',   title: 'Replanteo de pernos y tuercas de nivelación', stage: 'field' },
  { id: 3, short: '3 · Taller',       title: 'Placa base, pilares, cartelas y soldaduras de taller', stage: 'shop' },
  { id: 4, short: '4 · Retacado',     title: 'Mortero de retacado y apoyos de neopreno', stage: 'field' },
  { id: 5, short: '5 · Obra',         title: 'Vigas, diagonales, tornillería y soldaduras de obra', stage: 'field' },
]);

export const STAGE_COLORS = Object.freeze({
  foundation: '#9ea39d',
  shop: '#3c7da6',
  field: '#d4822a',
});

/**
 * Infer whether a BIM element is built in the fabrication shop ('shop'),
 * erected/bolted on site ('field'), or cast-in-place concrete ('foundation').
 */
export function inferFabricationStage(obj) {
  if (!obj) return 'shop';
  const explicit = obj.params?.fabricationStage;
  if (explicit === 'shop' || explicit === 'field' || explicit === 'foundation') return explicit;
  if (obj.type === 'plate' && obj.params?.subtype === 'concrete') return 'foundation';
  if (obj.type === 'plate' && ['neoprene', 'rocker-pin'].includes(obj.params?.subtype)) return 'field';
  if (obj.type === 'fastener') return 'field';
  if (obj.type === 'weld') return 'shop';
  if (obj.type === 'profile') {
    return obj.params?.orientation === 'column' ? 'shop' : 'field';
  }
  return 'shop';
}

/**
 * Assign real steelwork construction sequence phase (1..5) to any BIM element.
 */
export function getAssemblyPhase(obj) {
  if (!obj) return 5;
  const stage = inferFabricationStage(obj);
  if (obj.type === 'plate' && obj.params?.subtype === 'concrete') return 1;
  if (obj.type === 'fastener' && obj.params?.subtype === 'anchor') return 2;
  if (obj.type === 'plate' && ['neoprene', 'rocker-pin'].includes(obj.params?.subtype)) return 4;
  if (obj.type === 'weld') return stage === 'field' ? 5 : 3;
  if (obj.type === 'fastener') return 5;
  if (obj.type === 'plate') {
    if (stage === 'field') return 5;
    return 3;
  }
  if (obj.type === 'profile') {
    if (obj.params?.orientation === 'column' || stage === 'shop') return 3;
    return 5;
  }
  return stage === 'shop' ? 3 : 5;
}

/**
 * Apply interactive assembly sequence visibility (up to maxPhase 1..5)
 * and optional Taller (blue) vs Obra (amber) color coding.
 */
export function applyAssemblySequence(objects = [], maxPhase = 5, { colorByStage = false, sceneManager = null } = {}) {
  const limit = Math.max(1, Math.min(5, Math.round(Number(maxPhase) || 5)));
  const summary = { visible: 0, total: 0, shop: 0, field: 0, foundation: 0 };

  for (const obj of objects) {
    if (!obj?.mesh) continue;
    summary.total++;
    const stage = inferFabricationStage(obj);
    summary[stage] = (summary[stage] || 0) + 1;
    const phase = getAssemblyPhase(obj);
    const show = phase <= limit;
    obj.mesh.visible = show;
    if (show) summary.visible++;

    // Concrete footings split HL+zapata (Phase 1) from mortero de retacado (Phase 4).
    if (obj.type === 'plate' && obj.params?.subtype === 'concrete') {
      obj.mesh.traverse(child => {
        if (child.userData?.componentRole === 'concrete-grout') {
          child.visible = limit >= 4;
        }
      });
    }

    if (colorByStage && show) {
      const tint = new THREE.Color(STAGE_COLORS[stage] || STAGE_COLORS.shop);
      obj.mesh.traverse(child => {
        if (!child.isMesh || !child.material || !child.material.color) return;
        child.material.color.copy(tint);
        child.material.needsUpdate = true;
      });
    } else if (!colorByStage && sceneManager) {
      sceneManager._applyVisualModeToObject?.(obj);
    }
  }
  return summary;
}

/**
 * Restore all objects to full visibility and normal visual mode when closing Sequence bar.
 */
export function resetAssemblySequence(objects = [], sceneManager = null) {
  for (const obj of objects) {
    if (!obj?.mesh) continue;
    obj.mesh.visible = true;
    if (obj.type === 'plate' && obj.params?.subtype === 'concrete') {
      obj.mesh.traverse(child => {
        if (child.userData?.componentRole === 'concrete-grout') child.visible = true;
      });
    }
    sceneManager?._applyVisualModeToObject?.(obj);
  }
}
