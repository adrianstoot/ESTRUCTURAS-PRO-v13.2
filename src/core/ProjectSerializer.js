import { Profile } from '../entities/Profile.js';
import { Plate } from '../entities/Plate.js';
import { Fastener } from '../entities/Fastener.js';
import { Weld } from '../entities/Weld.js';
import { DetailPart } from '../entities/DetailPart.js';
import { normalizeSteelGrade, getProfileData } from '../entities/ProfileCatalog.js';
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

export function serializeBIMObject(object) {
  const mesh = object?.mesh;
  const state = {
    id: object.id, type: object.type, params: clone(object.params || {}),
    position: mesh?.position?.toArray?.() || [0, 0, 0],
    quaternion: mesh?.quaternion?.toArray?.() || [0, 0, 0, 1],
    scale: mesh?.scale?.toArray?.() || [1, 1, 1], visible: mesh?.visible !== false,
    color: object.color, colorCustomized: object._colorCustomized === true,
    steelGrade: object.steelGrade,
    analysisInput: clone(object.analysisInput), analysisResults: clone(object.analysisResults),
    connectionInput: clone(object.connectionInput) || null,
  };
  if (object.type === 'weld' && object.serializeEndpoints) state.weld = object.serializeEndpoints();
  return state;
}

export function createBIMObjectFromState(state = {}) {
  const p = state.params || {};
  let object = null;
  if (state.type === 'profile') object = new Profile(p.series, p.size, p.length, p.orientation, {
    ...p,
    sectionRotation: p.sectionRotation, insertionPoint: p.insertionPoint, role: p.role,
    assemblyId: p.assemblyId, templateInstanceId: p.templateInstanceId,
  });
  else if (state.type === 'plate') { object = new Plate(p.subtype, p.width, p.height, p.thickness); object.update(p); }
  else if (state.type === 'fastener') { object = new Fastener(p.subtype, p.metric, p.shankLength); object.update(p); }
  else if (state.type === 'detail-part') object = new DetailPart(p);
  else if (state.type === 'weld') object = Weld.fromState({
    ...p, ...state.weld, params: p,
  });
  if (!object) return null;
  object.params = { ...object.params, ...clone(p) };
  if (state.steelGrade) {
    if (object.type === 'plate') object.setSteelGrade(state.steelGrade, { keepStandard: true });
    else object.steelGrade = object.type === 'profile' ? normalizeSteelGrade(state.steelGrade) : state.steelGrade;
  }
  if (object.type === 'profile' && state.steelGrade) object.update(object.params);
  object.restoreId?.(state.id);
  if (state.color) {
    const defaultColor = object.color;
    const hadExplicitColor = object._colorCustomized === true;
    object.setColor(state.color);
    object._colorCustomized = typeof state.colorCustomized === 'boolean'
      ? state.colorCustomized
      : hadExplicitColor || String(state.color).toLowerCase() !== String(defaultColor).toLowerCase();
  }
  object.analysisInput = clone(state.analysisInput) || null;
  object.analysisResults = clone(state.analysisResults) || null;
  object.connectionInput = clone(state.connectionInput) || null;
  object._applyUserData?.();
  applyPose(object, state);
  return object;
}

export function restoreBIMObject(state, sceneManager) {
  const object = createBIMObjectFromState(state);
  if (!object) return null;
  sceneManager.addObject(object);
  return object;
}

function applyPose(object, state) {
  if (object.type !== 'weld') {
    if (state.position) object.mesh.position.fromArray(state.position);
    if (state.quaternion) object.mesh.quaternion.fromArray(state.quaternion);
    else if (state.rotation) object.mesh.rotation.set(...state.rotation);
    if (state.scale) object.mesh.scale.fromArray(state.scale);
  }
  object.mesh.visible = state.visible !== false;
  object.mesh.updateMatrixWorld(true);
  object._applyUserData?.();
  return object;
}

export function serializeProject(objects = [], metadata = {}) {
  return { format: 'estructuras-pro', version: '5.0', project: metadata.project || 'Sin título',
    date: metadata.date || new Date().toISOString(), settings: clone(metadata.settings || {}),
    objects: objects.map(serializeBIMObject) };
}

// Build the entire document off-scene. Invalid records must never clear a working model.
export function prepareProject(data) {
  if (!Array.isArray(data?.objects)) throw new Error('Falta la lista de piezas.');
  if (data.format && !['estructuras-pro','cometv'].includes(data.format)) throw new Error('Formato de proyecto no reconocido.');
  if (data.format === 'estructuras-pro' && data.version && (!Number.isFinite(Number(data.version)) || Number(data.version) > 5))
    throw new Error('El archivo necesita una versión posterior del editor.');
  const ids = new Set(), objects = [];
  try {
    for (const [i, record] of data.objects.entries()) {
      if (!record?.params || typeof record.params !== 'object' || Array.isArray(record.params))
        throw new Error('Datos incompletos en la pieza ' + (i + 1));
      for (const [key, count] of Object.entries({ position:3, rotation:3, quaternion:4, scale:3 })) {
        const v = record[key];
        if (v != null && (!Array.isArray(v) || v.length !== count || !v.every(Number.isFinite)))
          throw new Error('Transformación inválida en la pieza ' + (i + 1));
      }
      if (record.quaternion && Math.abs(Math.hypot(...record.quaternion)-1)>0.001)
        throw new Error('Rotación inválida en la pieza ' + (i + 1));
      if (record.id != null && (typeof record.id !== 'string' || !record.id.trim()))
        throw new Error('Identificador no válido en la pieza ' + (i+1));
      const state = clone(record);
      const p = state.params;
      if (state.type === 'profile' && (!getProfileData(p.series,p.size) || !Number.isFinite(p.length) || p.length <= 0))
        throw new Error('Perfil incompleto en la pieza ' + (i + 1));
      if (state.type === 'plate' && (![p.width,p.height,p.thickness].every(x=>Number.isFinite(x) && x>0)))
        throw new Error('Dimensiones inválidas en la pieza ' + (i + 1));
      if (state.scale?.some(x=>Math.abs(x-1)>1e-7)) {
        const axial = state.type==='profile' && state.scale.slice(0,2).every(x=>Math.abs(x-1)<1e-7);
        if ((!axial && (state.type !== 'plate' || !canResizePlate(p))) || state.scale.some(x=>x<=0))
          throw new Error('Escala incompatible en ' + (state.id || i+1) + '. Revisa sus dimensiones en el archivo original.');
        const [x,y,z] = state.scale;
        if (axial) p.length *= z;
        else { p.width *= x; p.height *= y; p.thickness *= z; }
        state.scale = [1,1,1];
        state.analysisResults = null;
      }
      if (state.type==='fastener' && (!p.subtype || !p.metric || !(p.shankLength>0)))
        throw new Error('Fijación incompleta en la pieza ' + (i+1));
      if (state.type==='weld') {
        const w = state.weld || p;
        const ends = [w.pointA || w.endpoints?.a,w.pointB || w.endpoints?.b];
        if (!ends.every(v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite)))
          throw new Error('Cordón incompleto en la pieza ' + (i+1));
      }
      const object = createBIMObjectFromState(state);
      if (!object) throw new Error('Tipo de pieza desconocido en la fila ' + (i+1));
      objects.push(object);
      if (ids.has(object.id)) throw new Error('Identificador repetido: ' + object.id);
      ids.add(object.id);
    }
    const byId = new Map(objects.map(o=>[o.id,o]));
    for (const o of objects) if (o.type === 'weld') o.updateFromBindings?.(id=>byId.get(id));
    return objects;
  } catch (error) {
    objects.forEach(o=>o._disposeMesh?.());
    throw error;
  }
}

export function canResizePlate(p) {
  return ['base','plate','neoprene'].includes(p.subtype) && !p.holes?.length && !p.points?.length
    && !p.cornerRadius && !p.edgeBevel;
}

export function restoreProject(data, sceneManager, { clear = true, prepared } = {}) {
  const restored = prepared ?? prepareProject(data);
  if (clear) sceneManager.objects.slice().forEach(object => sceneManager.removeObject(object));
  for (const o of restored) sceneManager.addObject(o);
  return restored;
}
