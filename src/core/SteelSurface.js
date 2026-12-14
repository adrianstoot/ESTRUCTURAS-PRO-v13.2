import * as THREE from 'three';

let sharedConcreteTexture = null;
let sharedConcreteBump = null;
let sharedFastenerBasicTexture = null;
let sharedThreadTexture = null;
let sharedWeldRippleTexture = null;

/** High-detail architectural concrete ("hormigón visto") texture with formwork seams, aggregate and pores. */
export function concreteTexture() {
  if (sharedConcreteTexture) return sharedConcreteTexture;
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm-cool architectural grey base
  ctx.fillStyle = '#babcb6';
  ctx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Broad mottled cement-paste hydration clouds
  for (let i = 0; i < 65; i++) {
    const x = rand() * size, y = rand() * size;
    const rad = 32 + rand() * 88;
    const bright = rand() > 0.48;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, bright ? 'rgba(218,220,214,0.22)' : 'rgba(132,136,130,0.20)');
    g.addColorStop(1, 'rgba(186,188,182,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Subtle horizontal formwork board variations + thin panel seams
  const bands = [0, 128, 256, 384];
  for (const by of bands) {
    const shade = (rand() - 0.5) * 10;
    ctx.fillStyle = shade > 0 ? `rgba(230,232,226,${shade * 0.012})` : `rgba(110,114,108,${-shade * 0.012})`;
    ctx.fillRect(0, by, size, 128);
    // Thin crisp formwork joint shadow + light lip
    ctx.fillStyle = 'rgba(84,87,82,0.34)';
    ctx.fillRect(0, by, size, 1.5);
    ctx.fillStyle = 'rgba(235,236,230,0.26)';
    ctx.fillRect(0, by + 1.5, size, 1);
  }
  // Vertical panel seam
  ctx.fillStyle = 'rgba(92,95,90,0.24)';
  ctx.fillRect(256, 0, 1.5, size);

  // Formwork tie-rod cones (discreet architectural detail)
  for (const [tx, ty] of [[128, 64], [384, 64], [128, 320], [384, 320]]) {
    ctx.fillStyle = 'rgba(72,75,70,0.36)';
    ctx.beginPath(); ctx.arc(tx, ty, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(154,157,151,0.75)';
    ctx.beginPath(); ctx.arc(tx + 0.8, ty + 0.8, 3.2, 0, Math.PI * 2); ctx.fill();
  }

  // Fine siliceous & limestone mineral aggregate
  for (let i = 0; i < 18000; i++) {
    const x = rand() * size, y = rand() * size;
    const r = rand() < 0.82 ? 1.1 : rand() < 0.96 ? 2.1 : 3.2;
    const v = Math.round(126 + rand() * 98);
    ctx.fillStyle = `rgba(${v},${v + 1},${v - 2},${0.22 + rand() * 0.28})`;
    ctx.fillRect(x, y, r, r);
  }

  // Micro air-void pores (bug holes)
  for (let i = 0; i < 120; i++) {
    const x = rand() * size, y = rand() * size;
    const r = 0.8 + rand() * 1.9;
    ctx.fillStyle = `rgba(62,65,61,${0.25 + rand() * 0.25})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  sharedConcreteTexture = new THREE.CanvasTexture(canvas);
  sharedConcreteTexture.wrapS = sharedConcreteTexture.wrapT = THREE.RepeatWrapping;
  sharedConcreteTexture.repeat.set(1.5, 1.5);
  sharedConcreteTexture.colorSpace = THREE.SRGBColorSpace;
  sharedConcreteTexture.anisotropy = 8;
  return sharedConcreteTexture;
}

/** Matching greyscale bump map for concrete micro-roughness and formwork seams. */
export function concreteBumpTexture() {
  if (sharedConcreteBump) return sharedConcreteBump;
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#888888';
  ctx.fillRect(0, 0, size, size);
  let seed = 2027;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 12000; i++) {
    const v = Math.round(92 + rand() * 96);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  for (const by of [0, 64, 128, 192]) {
    ctx.fillStyle = '#3c3c3c';
    ctx.fillRect(0, by, size, 1.5);
  }
  ctx.fillStyle = '#484848';
  ctx.fillRect(128, 0, 1.5, size);
  sharedConcreteBump = new THREE.CanvasTexture(canvas);
  sharedConcreteBump.wrapS = sharedConcreteBump.wrapT = THREE.RepeatWrapping;
  sharedConcreteBump.repeat.set(1.5, 1.5);
  sharedConcreteBump.anisotropy = 4;
  return sharedConcreteBump;
}

/** Crisp brushed / lathe-turned satin metallic texture for bolt heads, nuts, shanks and washers. */
export function fastenerBasicTexture() {
  if (sharedFastenerBasicTexture) return sharedFastenerBasicTexture;
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#cfd6de';
  ctx.fillRect(0, 0, size, size);
  let seed = 4242;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let y = 0; y < size; y++) {
    const v = Math.round(196 + (rand() - 0.5) * 34);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size, y = rand() * size;
    const v = rand() > 0.5 ? 242 : 142;
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.28)`;
    ctx.fillRect(x, y, 8 + rand() * 24, 1);
  }
  sharedFastenerBasicTexture = new THREE.CanvasTexture(canvas);
  sharedFastenerBasicTexture.wrapS = sharedFastenerBasicTexture.wrapT = THREE.RepeatWrapping;
  sharedFastenerBasicTexture.repeat.set(2, 2);
  sharedFastenerBasicTexture.colorSpace = THREE.SRGBColorSpace;
  sharedFastenerBasicTexture.anisotropy = 4;
  return sharedFastenerBasicTexture;
}

/** High-contrast helical V-thread metallic texture so bolt and anchor threads are unmistakably readable. */
export function threadTexture() {
  if (sharedThreadTexture) return sharedThreadTexture;
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grooves = 16;
  const pitchPx = size / grooves;
  for (let y = 0; y < size; y++) {
    const phase = (y % pitchPx) / pitchPx;
    // Asymmetric V-thread shading: sharp bright crest, deep dark shadowed root
    let lum;
    if (phase < 0.22) lum = 68 + (phase / 0.22) * 145;
    else if (phase < 0.48) lum = 213 + Math.sin(((phase - 0.22) / 0.26) * Math.PI) * 32;
    else if (phase < 0.78) lum = 213 - ((phase - 0.48) / 0.30) * 168;
    else lum = 45 + ((phase - 0.78) / 0.22) * 23;
    const v = Math.round(Math.max(32, Math.min(248, lum)));
    ctx.fillStyle = `rgb(${v},${Math.min(252, v + 4)},${Math.min(255, v + 9)})`;
    ctx.fillRect(0, y, size, 1);
  }
  // Fine horizontal machining streaks along crests
  let seed = 8891;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 650; i++) {
    const v = rand() > 0.5 ? 250 : 38;
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.fillRect(rand() * size, rand() * size, 10 + rand() * 30, 1);
  }
  sharedThreadTexture = new THREE.CanvasTexture(canvas);
  sharedThreadTexture.wrapS = sharedThreadTexture.wrapT = THREE.RepeatWrapping;
  sharedThreadTexture.repeat.set(1, 2.2);
  sharedThreadTexture.colorSpace = THREE.SRGBColorSpace;
  sharedThreadTexture.anisotropy = 8;
  return sharedThreadTexture;
}

/** Realistic scalloped TIG/MAG weld-bead ripple texture ("escamas de soldadura"). */
export function weldRippleTexture() {
  if (sharedWeldRippleTexture) return sharedWeldRippleTexture;
  if (typeof document === 'undefined') return null;
  const w = 256, h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Heat-tinted gunmetal weld base
  ctx.fillStyle = '#5c666f';
  ctx.fillRect(0, 0, w, h);

  // Overlapping crescent weld ripples along bead length (u = X, cross = Y)
  const step = 18;
  for (let x = -step; x <= w + step; x += step) {
    // Dark valley behind each ripple
    ctx.strokeStyle = 'rgba(28,34,40,0.62)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(x - 3, h / 2, h * 0.58, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.stroke();

    // Bright metallic crown of the solidified puddle
    ctx.strokeStyle = 'rgba(202,212,222,0.58)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(x + 2, h / 2, h * 0.58, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // Subtle warm bronze/blue tempering sheen on crown
    ctx.strokeStyle = 'rgba(182,158,128,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x + 5, h / 2, h * 0.58, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  }

  // Subtle slag-free micro-pitting
  let seed = 7711;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 1600; i++) {
    const v = rand() > 0.5 ? 195 : 42;
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.16)`;
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }

  sharedWeldRippleTexture = new THREE.CanvasTexture(canvas);
  sharedWeldRippleTexture.wrapS = sharedWeldRippleTexture.wrapT = THREE.RepeatWrapping;
  sharedWeldRippleTexture.repeat.set(3, 1);
  sharedWeldRippleTexture.colorSpace = THREE.SRGBColorSpace;
  sharedWeldRippleTexture.anisotropy = 8;
  return sharedWeldRippleTexture;
}

const steelUniforms = new WeakMap();
/** Continuous hot-rolled finish in part-local metres, independent of UV seams. */
export function applyContinuousSteel(material, enabled, frame = new THREE.Matrix4(), {
  faceMode = 0,
  partId = '',
  surfaceStrength = 1,
  section = null,
  painted = null,
} = {}) {
  material.customProgramCacheKey = () => enabled ? 'hot-rolled-steel-v1' : 'standard-surface';
  if (!enabled) {
    // Release cached variants on a switch to plain shading. Three otherwise
    // restores the old program with the standard material's uniform table.
    if (steelUniforms.delete(material)) material.dispose();
    material.onBeforeCompile = () => {};
    return;
  }

  // A stable origin for each member, including all its individual cut zones.
  let seed = 2166136261;
  for (const character of String(partId)) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  const offset = new THREE.Vector3(seed & 1023, (seed >>> 10) & 1023, seed >>> 20).multiplyScalar(.001);
  const normalFrame = new THREE.Matrix3().getNormalMatrix(frame);
  const isISection = ['IPE', 'HEA', 'HEB', 'IPN', 'ARMADA', 'VOID'].includes(section?.series);
  const dimensions = isISection
    ? new THREE.Vector4(section.b / 2, section.h / 2, section.tw / 2, section.tf).multiplyScalar(.001)
    : new THREE.Vector4(0, 0, 0, 0);

  const uniforms = steelUniforms.get(material) || {};
  const values = {
    steelFrame: frame, steelNormalFrame: normalFrame, steelOffset: offset, steelSection: dimensions,
    steelPainted: painted ? 1 : 0, steelFinish: painted !== null, steelFaceMode: faceMode,
    steelSurfaceStrength: THREE.MathUtils.clamp(surfaceStrength, 0, 1),
  };
  for (const [key, value] of Object.entries(values)) (uniforms[key] ??= {}).value = value;
  steelUniforms.set(material, uniforms);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec3 vSteelPosition;
      varying vec3 vSteelNormal;
      uniform mat4 steelFrame;
      uniform mat3 steelNormalFrame;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vSteelPosition = (steelFrame * vec4(position, 1.0)).xyz;
      vSteelNormal = steelNormalFrame * normal;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 vSteelPosition;
      varying vec3 vSteelNormal;
      uniform vec3 steelOffset;
      uniform vec4 steelSection;
      uniform float steelPainted;
      uniform bool steelFinish;
      uniform float steelFaceMode;
      uniform float steelSurfaceStrength;

      // Hash four lattice corners at once. Integer mixing avoids sine bands
      // and the loss of precision of floating point hashes on long members.
      vec4 steelCorners(uvec4 n) {
        n = (n ^ (n >> 16u)) * 0x7feb352du;
        n = (n ^ (n >> 15u)) * 0x846ca68bu;
        return vec4(n ^ (n >> 16u)) * (2.0 / 4294967296.0) - 1.0;
      }

      float steelNoise(vec3 point) {
        vec3 footprint = fwidth(point);
        float weight = 1.0 - smoothstep(.5, 2.8, max(max(footprint.x, footprint.y), footprint.z));
        if (weight <= 0.0) return 0.0;
        uvec3 p = uvec3(ivec3(floor(point)));
        uint base = p.x + 65537u * p.y + 2654435761u * p.z;
        uvec4 corners = base + uvec4(0u, 1u, 65537u, 65538u);
        vec3 t = fract(point);
        t = t * t * (3.0 - 2.0 * t);
        vec4 plane = mix(steelCorners(corners), steelCorners(corners + 2654435761u), t.z);
        vec2 line = mix(plane.xy, plane.zw, t.y);
        return mix(line.x, line.y, t.x) * weight;
      }

      vec3 steelMicroNormal(vec3 surfPosition, vec3 surfaceNormal, float height, float side) {
        vec3 sigmaX = dFdx(surfPosition);
        vec3 sigmaY = dFdy(surfPosition);
        vec3 tangentX = cross(sigmaY, surfaceNormal);
        vec3 tangentY = cross(surfaceNormal, sigmaX);
        float determinant = dot(sigmaX, tangentX) * side;
        vec3 gradient = sign(determinant) * (dFdx(height) * tangentX + dFdy(height) * tangentY);
        return normalize(max(abs(determinant), 1e-12) * surfaceNormal - gradient);
      }
    `).replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 nSteel = normalize(vSteelNormal);
      float cut = steelFaceMode == 1.0 ? abs(nSteel.z)
                : steelFaceMode == 2.0 ? 1.0 - abs(nSteel.z) : 0.0;
      vec3 point = vSteelPosition + steelOffset;
      // Mill scale, fine lengthwise roll marks, then submillimetre grain.
      vec3 rotated = point + 0.37 * point.yzx - 0.28 * point.zxy;
      float scale = .8 * steelNoise(rotated * 44.0) + .78 * steelNoise(point * 128.0);
      float roll = steelNoise(point * mix(vec3(980.0, 980.0, 95.0), vec3(2050.0, 155.0, 620.0), cut));
      float grain = .43 * steelNoise(point * 410.0) + steelNoise(rotated * 920.0) + 1.22 * steelNoise(point * 2220.0)
                  + .9 * steelNoise(rotated * 5400.0);
      float steelShade = scale * .103 + roll * (.096 + .23 * cut) + grain * .225;
      steelShade *= steelSurfaceStrength * mix(1.0, .46, steelPainted);
      diffuseColor.rgb *= clamp(1.0 + steelShade, .50, 1.64);
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor - .26 * steelShade, .16, .95);
    `).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      float steelRelief = .000042 * grain + .000023 * roll + .000065 * scale;
      normal = steelMicroNormal(-vViewPosition, normal, steelRelief * steelSurfaceStrength, faceDirection);
    `).replace('#include <opaque_fragment>', `
      // Neutral mill scale and the brighter, freshly sawn cross-section.
      vec3 steelTint = mix(vec3(1.12, .95, .84), vec3(1.0), steelPainted);
      float brightness = 1.0 + cut * mix(1.10, .42, steelPainted);
      if (steelSection.x > 0.0) {
        // Ambient occlusion from the actual web and flange clearances, also
        // present when the directional light is behind the member.
        vec2 xy = abs(vSteelPosition.xy);
        vec2 clearance = vec2(xy.x - steelSection.z, steelSection.y - steelSection.w - xy.y);
        float reach = max(steelSection.x - steelSection.z, .001);
        float inside = max(0.0, -nSteel.y * sign(vSteelPosition.y));
        float web = (1.0 - smoothstep(0.0, reach, clearance.x)) * abs(nSteel.x);
        float recess = exp(-max(clearance.y, 0.0) / (.47 * reach));
        float shade = inside * (.59 + .22 * exp(-max(clearance.x, 0.0) / (.42 * reach)))
                    + web * (.04 + .76 * recess);
        brightness *= 1.0 - min(shade, .82) * mix(1.0, .93, steelPainted) * (1.0 - cut);
        float fillet = 2.0 * abs(nSteel.x * nSteel.y);
        brightness += .23 * fillet * fillet;
        float flangeEnd = abs(nSteel.x) * smoothstep(.96, 1.0, xy.x / steelSection.x);
        brightness += flangeEnd * mix(.51, .12, steelPainted);
        // A sub-millimetre rolled lip, filtered out at model scale.
        float edge = min(steelSection.x - xy.x + abs(nSteel.x) * .005,
                         steelSection.y - xy.y + abs(nSteel.y) * .005);
        float px = max(fwidth(edge), .00001);
        float glint = (1.0 - smoothstep(0.0, .0011 + px, edge)) * min(1.0, .0011 / px);
        brightness += glint * (1.0 - cut) * mix(1.15, .55, steelPainted);
      }
      // Technical layer colors, galvanized fasteners and hot welds have
      // their own calibration. Only the rolled finish needs this adjustment.
      if (steelFinish) {
        if (steelPainted > .5) {
          // Compress the illumination relative to the chosen pigment so that
          // a dark primer stays deep and pale paints still read as pale.
          float peak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
          float pigment = max(.08, max(max(diffuse.r, diffuse.g), diffuse.b));
          outgoingLight = mix(outgoingLight, vec3(peak), .064 + .057 * cut) / (.63 + .73 * peak / pigment);
        }
        outgoingLight *= mix(vec3(1.0), steelTint * brightness, steelSurfaceStrength);
      }
      #include <opaque_fragment>
    `);
  };
}
