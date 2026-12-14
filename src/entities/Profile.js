import * as THREE from 'three';
import { BIMElement } from './BIMElement.js';
import { getProfileData, getEngineeringData } from './ProfileCatalog.js';
import { buildVoidGeometry } from './VoidGeometry.js';
import { applyBeamCuts, beamGeometryVolume, normalizeBeamCuts } from './BeamCuts.js';

/** Nominal section in XY, member length in local Z. Scene units: metres. */
export class Profile extends BIMElement {
  constructor(series = 'IPE', size = '200', length = 1, orientation = 'beam', options = {}) {
    super('profile', {
      series, size, length, orientation,
      sectionRotation: Number(options.sectionRotation ?? 0),
      insertionPoint: options.insertionPoint || 'center',
      showInertiaAxes: options.showInertiaAxes !== false,
      role: options.role || null, assemblyId: options.assemblyId || null,
      templateInstanceId: options.templateInstanceId || null,
      detailLevel: options.detailLevel || 'standard', endTreatment: options.endTreatment || 'square-cut',
      ...Object.fromEntries(['voidHeight', 'voidOpeningHeight', 'voidOpeningWidth', 'voidPitch', 'voidEndMargin', 'voidBlindEnds',
        'armadaH', 'armadaB', 'armadaTw', 'armadaTf', 'stiffenerCount', 'stiffenerT',
        'compositeGap', 'battenCount', 'battenHeight', 'battenThickness',
        'miterStartDeg', 'miterEndDeg',
        'copeStartTopL', 'copeStartTopD', 'copeStartBotL', 'copeStartBotD',
        'copeEndTopL', 'copeEndTopD', 'copeEndBotL', 'copeEndBotD']
        .filter(key => options[key] != null).map(key => [key, Number(options[key])])),
      ...(options.miterAxis ? { miterAxis: options.miterAxis } : {}),
      ...(Array.isArray(options.beamCuts) ? { beamCuts: normalizeBeamCuts(options.beamCuts) } : {}),
      ...(options.fabricationStage ? { fabricationStage: options.fabricationStage } : {}),
      ...(options.compositeArrangement ? { compositeArrangement: options.compositeArrangement } : {}),
      ...(Array.isArray(options.voidBlindIndices) ? { voidBlindIndices: options.voidBlindIndices } : {}),
    });
    this._computeProperties();
    this.buildMesh();
  }

  _computeProperties() {
    const eng = getEngineeringData(this.params.series, this.params.size, this.params.length, this.steelGrade, this.params);
    if (!eng) return;
    this.designation = eng.designation;
    this.area = eng.area;
    this.mass = eng.mass;
    this.tw = eng.tw;
    this.tf = eng.tf;
    this.engineeringData = eng;
    this.sectionGeometry = eng.sectionGeometry;
    this.axisData = eng.axisData;
    this.voidLayout = eng.voidLayout;
    this.compositeInfo = eng.compositeInfo || null;
    if (this.voidLayout) Object.assign(this.params, {
      voidHeight: this.voidLayout.h, voidOpeningHeight: this.voidLayout.openingHeight,
      voidOpeningWidth: this.voidLayout.openingWidth, voidPitch: this.voidLayout.pitch,
      voidEndMargin: this.voidLayout.endMargin, voidBlindEnds: this.voidLayout.blindEndCount,
    });
    if (this.compositeInfo) Object.assign(this.params, {
      compositeArrangement: this.compositeInfo.arrangement,
      compositeGap: this.compositeInfo.gapMm,
      battenCount: this.compositeInfo.battenCount,
      battenHeight: this.compositeInfo.battenHeight,
      battenThickness: this.compositeInfo.battenThickness,
    });
    if (this.params.series === 'ARMADA') Object.assign(this.params, {
      armadaH: eng.h, armadaB: eng.b, armadaTw: eng.tw, armadaTf: eng.tf,
      stiffenerCount: Number.isFinite(Number(this.params.stiffenerCount)) ? Number(this.params.stiffenerCount) : 2,
      stiffenerT: Number(this.params.stiffenerT) || 10,
    });
  }

  buildMesh() {
    const { series, size, length, orientation } = this.params;
    if (!getProfileData(series, size) || !this.sectionGeometry) return;
    const group = new THREE.Group();
    const sectionGroup = new THREE.Group();
    group.name = this.designation;
    sectionGroup.name = `${group.name} · sección`;
    const curveSegs = this.params.detailLevel === 'performance' ? 12 : 32;
    const mat = this.createMaterial(this.color);
    const shapes = this.sectionGeometry.shapes?.length ? this.sectionGeometry.shapes : [this.sectionGeometry.shape];
    const hasCope = this._hasEndCope();
    const hasMiter = Math.abs(Number(this.params.miterStartDeg) || 0) > 0.05 || Math.abs(Number(this.params.miterEndDeg) || 0) > 0.05;
    const beamCuts = normalizeBeamCuts(this.params.beamCuts);
    this.fabricationVolume = beamCuts.length ? 0 : null;
    shapes.forEach((shape, idx) => {
      const geoms = (series !== 'VOID' && shapes.length === 1 && hasCope)
        ? this._buildCopedZoneGeometries(shape, length, curveSegs)
        : [this._buildSingleZoneGeometry(shape, length, curveSegs, series)];

      geoms.forEach((geometry, zIdx) => {
        if (hasMiter) this._applyMiterCut(geometry, length);
        const retained = applyBeamCuts(geometry, beamCuts, length, this.sectionGeometry.bounds);
        if (retained !== geometry) geometry.dispose();
        if (!retained) return;
        if (beamCuts.length) this.fabricationVolume += beamGeometryVolume(retained);
        const solid = new THREE.Mesh(retained, mat);
        solid.name = shapes.length > 1
          ? `${this.designation} - cordón ${idx + 1}`
          : geoms.length > 1 ? `${this.designation} - tramo ${zIdx + 1}` : `${this.designation} - solid`;
        solid.userData.componentRole = 'profile-solid';
        solid.castShadow = solid.receiveShadow = true;
        sectionGroup.add(solid);
      });
    });

    // Composite battens (presillas) for 2UPN and 2L
    if (this.compositeInfo && this.compositeInfo.battenCount >= 2) {
      const ci = this.compositeInfo;
      const bH = ci.battenHeight / 1000;
      const bT = ci.battenThickness / 1000;
      const span = Math.max(0.01, length - bH);
      const step = span / Math.max(1, ci.battenCount - 1);
      const zStart = -length / 2 + bH / 2;
      if (series === '2UPN' && ci.gapMm >= 4) {
        const bW = ci.gapMm / 1000;
        const yOff = Math.max(0, this.sectionGeometry.h / 2000 - bT / 2);
        for (let i = 0; i < ci.battenCount; i++) {
          const z = zStart + i * step;
          for (const side of [-1, 1]) {
            const batten = new THREE.Mesh(new THREE.BoxGeometry(bW, bT, bH), mat);
            batten.position.set(0, side * yOff, z);
            batten.name = `Presilla ${i + 1}`;
            batten.userData.componentRole = 'batten';
            batten.castShadow = batten.receiveShadow = true;
            sectionGroup.add(batten);
          }
        }
      } else if (series === '2L' && ci.gapMm >= 2) {
        const spacerW = ci.gapMm / 1000;
        const spacerH = (this.sectionGeometry.h * 0.78) / 1000;
        for (let i = 0; i < ci.battenCount; i++) {
          const z = zStart + i * step;
          const batten = new THREE.Mesh(new THREE.BoxGeometry(spacerW, spacerH, bH), mat);
          batten.position.set(0, 0, z);
          batten.name = `Presilla separadora ${i + 1}`;
          batten.userData.componentRole = 'batten';
          batten.castShadow = batten.receiveShadow = true;
          sectionGroup.add(batten);
        }
      }
    }

    // Optional transverse web stiffeners for welded plate girder (ARMADA)
    if (series === 'ARMADA' && Number(this.params.stiffenerCount) > 0) {
      const count = Math.min(20, Math.max(0, Math.floor(Number(this.params.stiffenerCount))));
      const stT = Math.max(0.006, (Number(this.params.stiffenerT) || 10) / 1000);
      const wingW = Math.max(0.01, (this.sectionGeometry.b - this.sectionGeometry.tw) / 2000);
      const webH = Math.max(0.02, (this.sectionGeometry.h - 2 * this.sectionGeometry.tf) / 1000);
      const xCenter = (this.sectionGeometry.tw / 2000) + wingW / 2;
      for (let i = 0; i < count; i++) {
        const z = count === 1 ? 0 : -length / 2 + stT / 2 + (i * (length - stT)) / (count - 1);
        for (const side of [-1, 1]) {
          const stiff = new THREE.Mesh(new THREE.BoxGeometry(wingW, webH, stT), mat);
          stiff.position.set(side * xCenter, 0, z);
          stiff.name = `Rigidizador alma ${i + 1}`;
          stiff.userData.componentRole = 'web-stiffener';
          stiff.castShadow = stiff.receiveShadow = true;
          sectionGroup.add(stiff);
        }
      }
    }
    const roll = [0, 90, 180, 270].includes(Number(this.params.sectionRotation)) ? Number(this.params.sectionRotation) : 0;
    if (beamCuts.length) {
      for (const mesh of [...sectionGroup.children]) {
        if (mesh.userData.componentRole === 'profile-solid') continue;
        mesh.geometry.translate(mesh.position.x, mesh.position.y, mesh.position.z);
        const retained = applyBeamCuts(mesh.geometry, beamCuts, length, this.sectionGeometry.bounds);
        if (retained !== mesh.geometry) mesh.geometry.dispose();
        if (!retained) sectionGroup.remove(mesh);
        else {
          mesh.geometry = retained;
          mesh.position.set(0, 0, 0);
          this.fabricationVolume += beamGeometryVolume(retained);
        }
      }
      this.mass = this.fabricationVolume * 7850;
    }
    sectionGroup.rotation.z = THREE.MathUtils.degToRad(roll);
    this.sectionGroup = sectionGroup;
    this._applyInsertionOffset(sectionGroup);
    group.add(sectionGroup);
    for (const [name, end, z] of [['PIVOT_INICIO', 'start', -length / 2], ['PIVOT_FIN', 'end', length / 2]]) {
      const pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.z = z;
      pivot.userData = { componentRole: 'connection-pivot', end };
      group.add(pivot);
    }
    if (orientation === 'column') group.rotation.x = -Math.PI / 2;
    this.mesh = group;
    this._applyUserData();
    this.mesh.userData.pivot = 'member-insertion';
    this.mesh.userData.longitudinalAxis = 'local-z';
    this.mesh.userData.connectionPivots = ['PIVOT_INICIO', 'PIVOT_FIN'];
  }

  _applyInsertionOffset(sectionGroup) {
    const { bounds, centroid } = this.sectionGeometry;
    const angle = sectionGroup.rotation.z, c = Math.cos(angle), s = Math.sin(angle);
    const rotate = (x, y) => [x * c - y * s, x * s + y * c];
    const corners = [[bounds.minX, bounds.minY], [bounds.maxX, bounds.minY], [bounds.maxX, bounds.maxY], [bounds.minX, bounds.maxY]].map(([x, y]) => rotate(x, y));
    const minX = Math.min(...corners.map(p => p[0])), maxX = Math.max(...corners.map(p => p[0]));
    const minY = Math.min(...corners.map(p => p[1])), maxY = Math.max(...corners.map(p => p[1]));
    const point = this.params.insertionPoint || 'center';
    let x = 0, y = 0;
    if (point === 'centroid') [x, y] = rotate(centroid.x, centroid.y);
    else {
      if (point.includes('left')) x = minX;
      if (point.includes('right')) x = maxX;
      if (point.includes('top')) y = maxY;
      if (point.includes('bottom')) y = minY;
    }
    sectionGroup.position.set(-x / 1000, -y / 1000, 0);
  }

  getInertiaPoint(at = 'center') {
    const c = this.sectionGeometry.centroid;
    const z = at === 'start' ? -this.params.length / 2 : at === 'end' ? this.params.length / 2 : 0;
    this.sectionGroup.updateWorldMatrix(true, false);
    return this.sectionGroup.localToWorld(new THREE.Vector3(c.x / 1000, c.y / 1000, z));
  }

  positionInertiaPoint(worldPoint, at = 'center') {
    const delta = worldPoint.clone().sub(this.getInertiaPoint(at));
    const worldPosition = this.mesh.getWorldPosition(new THREE.Vector3()).add(delta);
    const localPosition = this.mesh.parent ? this.mesh.parent.worldToLocal(worldPosition) : worldPosition;
    this.setPosition(localPosition.x, localPosition.y, localPosition.z);
  }

  alignInertiaTo(target, sourceAt = 'center', targetAt = 'center', gap = [0, 0, 0]) {
    this.positionInertiaPoint(target.getInertiaPoint(targetAt).add(new THREE.Vector3(...gap)), sourceAt);
  }

  getInertiaReferences() {
    const { bounds: b, centroid: c } = this.sectionGeometry;
    this.sectionGroup.updateWorldMatrix(true, false);
    const world = (x, y, z) => this.sectionGroup.localToWorld(new THREE.Vector3(x / 1000, y / 1000, z));
    const points = [], segments = [];
    for (const [at, z] of [['start', -this.params.length / 2], ['center', 0], ['end', this.params.length / 2]]) {
      const center = world(c.x, c.y, z);
      points.push({ point: center, feature: `centroid-${at}`, axis: 'C', at });
      const x = [world(b.minX, c.y, z), world(b.maxX, c.y, z)];
      const y = [world(c.x, b.minY, z), world(c.x, b.maxY, z)];
      segments.push({ a: x[0], b: x[1], axis: 'x', at }, { a: y[0], b: y[1], axis: 'y', at });
    }
    segments.push({ a: points[0].point, b: points[2].point, axis: 'z', at: 'longitudinal' });
    return { points, segments };
  }

  _hasEndCope() {
    if (!['HEB', 'IPE', 'HEA', 'IPN', 'UPN'].includes(this.params.series)) return false;
    const p = this.params;
    return (Number(p.copeStartTopL) > 1 && Number(p.copeStartTopD) > 1)
      || (Number(p.copeStartBotL) > 1 && Number(p.copeStartBotD) > 1)
      || (Number(p.copeEndTopL) > 1 && Number(p.copeEndTopD) > 1)
      || (Number(p.copeEndBotL) > 1 && Number(p.copeEndBotD) > 1);
  }

  _buildSingleZoneGeometry(shape, length, curveSegs, series) {
    const geometry = series === 'VOID'
      ? buildVoidGeometry(this.sectionGeometry, this.voidLayout, curveSegs)
      : new THREE.ExtrudeGeometry(shape, { depth: length * 1000, bevelEnabled: false, curveSegments: curveSegs });
    geometry.scale(.001, .001, .001);
    geometry.translate(0, 0, -length / 2);
    const uv = geometry.getAttribute('uv');
    if (uv) {
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1000, uv.getY(i) / 1000);
      uv.needsUpdate = true;
    }
    return geometry;
  }

  /** Watertight coped cross-section (mm) with top and/or bottom flange cut back for beam-to-beam framing. */
  _copedSectionShape(topDepthMm = 0, botDepthMm = 0) {
    const eng = this.engineeringData || {};
    const h = Number(eng.h) || 200;
    const b = Number(eng.b) || 100;
    const tw = Number(eng.tw) || 8;
    const tf = Number(eng.tf) || 12;
    const topD = topDepthMm > 1 ? Math.min(h * 0.45, Math.max(tf, topDepthMm)) : 0;
    const botD = botDepthMm > 1 ? Math.min(h * 0.45, Math.max(tf, botDepthMm)) : 0;
    const yTop = h / 2 - topD;
    const yBot = -h / 2 + botD;
    const shape = new THREE.Shape();

    if (this.params.series === 'UPN') {
      const xL = -b / 2, xR = b / 2, xW = xL + tw;
      if (topD > 0 && botD > 0) {
        shape.moveTo(xL, yBot); shape.lineTo(xW, yBot); shape.lineTo(xW, yTop); shape.lineTo(xL, yTop);
      } else if (topD > 0) {
        shape.moveTo(xL, -h / 2); shape.lineTo(xR, -h / 2); shape.lineTo(xR, -h / 2 + tf);
        shape.lineTo(xW, -h / 2 + tf); shape.lineTo(xW, yTop); shape.lineTo(xL, yTop);
      } else {
        shape.moveTo(xL, yBot); shape.lineTo(xW, yBot); shape.lineTo(xW, h / 2 - tf);
        shape.lineTo(xR, h / 2 - tf); shape.lineTo(xR, h / 2); shape.lineTo(xL, h / 2);
      }
      shape.closePath();
      return shape;
    }

    // Doubly-symmetric I / H section (HEB, IPE, HEA, IPN)
    const hw = tw / 2, hb = b / 2;
    if (topD > 0 && botD > 0) {
      shape.moveTo(-hw, yBot); shape.lineTo(hw, yBot); shape.lineTo(hw, yTop); shape.lineTo(-hw, yTop);
    } else if (topD > 0) {
      shape.moveTo(-hb, -h / 2); shape.lineTo(hb, -h / 2); shape.lineTo(hb, -h / 2 + tf);
      shape.lineTo(hw, -h / 2 + tf); shape.lineTo(hw, yTop); shape.lineTo(-hw, yTop);
      shape.lineTo(-hw, -h / 2 + tf); shape.lineTo(-hb, -h / 2 + tf);
    } else {
      shape.moveTo(-hw, yBot); shape.lineTo(hw, yBot); shape.lineTo(hw, h / 2 - tf);
      shape.lineTo(hb, h / 2 - tf); shape.lineTo(hb, h / 2); shape.lineTo(-hb, h / 2);
      shape.lineTo(-hb, h / 2 - tf); shape.lineTo(-hw, h / 2 - tf);
    }
    shape.closePath();
    return shape;
  }

  _buildCopedZoneGeometries(fullShape, lengthM, curveSegs) {
    const Lmm = lengthM * 1000;
    const p = this.params;
    const stL = Math.max(0, Number(p.copeStartTopL) || 0), stD = stL > 1 ? Math.max(0, Number(p.copeStartTopD) || 0) : 0;
    const sbL = Math.max(0, Number(p.copeStartBotL) || 0), sbD = sbL > 1 ? Math.max(0, Number(p.copeStartBotD) || 0) : 0;
    const etL = Math.max(0, Number(p.copeEndTopL) || 0),   etD = etL > 1 ? Math.max(0, Number(p.copeEndTopD) || 0) : 0;
    const ebL = Math.max(0, Number(p.copeEndBotL) || 0),   ebD = ebL > 1 ? Math.max(0, Number(p.copeEndBotD) || 0) : 0;

    // Build sorted z-breakpoints along [0, Lmm]
    const cuts = new Set([0, Lmm]);
    const clampZ = v => Math.max(0, Math.min(Lmm, v));
    if (stL > 1 && stD > 1) cuts.add(clampZ(stL));
    if (sbL > 1 && sbD > 1) cuts.add(clampZ(sbL));
    if (etL > 1 && etD > 1) cuts.add(clampZ(Lmm - etL));
    if (ebL > 1 && ebD > 1) cuts.add(clampZ(Lmm - ebL));
    const zs = [...cuts].sort((a, b) => a - b);

    const out = [];
    for (let i = 0; i < zs.length - 1; i++) {
      const z0 = zs[i], z1 = zs[i + 1], dz = z1 - z0;
      if (dz < 1) continue;
      const zm = (z0 + z1) / 2;
      const topD = Math.max((zm < stL ? stD : 0), (zm > Lmm - etL ? etD : 0));
      const botD = Math.max((zm < sbL ? sbD : 0), (zm > Lmm - ebL ? ebD : 0));
      const shape = (topD > 1 || botD > 1) ? this._copedSectionShape(topD, botD) : fullShape;
      const g = new THREE.ExtrudeGeometry(shape, { depth: dz, bevelEnabled: false, curveSegments: curveSegs });
      g.scale(0.001, 0.001, 0.001);
      g.translate(0, 0, -lengthM / 2 + z0 / 1000);
      const uv = g.getAttribute('uv');
      if (uv) {
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / 1000, uv.getY(k) / 1000);
        uv.needsUpdate = true;
      }
      out.push(g);
    }
    return out.length ? out : [this._buildSingleZoneGeometry(fullShape, lengthM, curveSegs, this.params.series)];
  }

  /** Watertight end miter cut (corte a inglete) in local Z without CSG artifacts. */
  _applyMiterCut(geometry, lengthM) {
    const startDeg = THREE.MathUtils.clamp(Number(this.params.miterStartDeg) || 0, -60, 60);
    const endDeg = THREE.MathUtils.clamp(Number(this.params.miterEndDeg) || 0, -60, 60);
    if (Math.abs(startDeg) < 0.05 && Math.abs(endDeg) < 0.05) return;
    const tanStart = Math.tan(THREE.MathUtils.degToRad(startDeg));
    const tanEnd = Math.tan(THREE.MathUtils.degToRad(endDeg));
    const useX = this.params.miterAxis === 'x';
    const pos = geometry.attributes.position;
    const halfL = Math.max(1e-4, lengthM / 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const u = THREE.MathUtils.clamp((z + halfL) / (2 * halfL), 0, 1);
      const cross = useX ? x : y;
      const dz = (1 - u) * (cross * tanStart) + u * (cross * tanEnd);
      pos.setZ(i, z + dz);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  update(params) {
    const wasColumn = this.params.orientation === 'column';
    Object.assign(this.params, params);
    this._computeProperties();
    this.updateMesh();
    const isColumn = this.params.orientation === 'column';
    if (wasColumn !== isColumn) this.mesh?.rotateX(isColumn ? -Math.PI / 2 : Math.PI / 2);
  }
}
