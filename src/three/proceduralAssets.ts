import * as THREE from 'three';

export type DroneFinishId = 'titanium' | 'carbon' | 'gold' | 'ceramic';

export interface DroneFinishPalette {
  id: DroneFinishId;
  label: string;
  swatch: string;
  hullColor: number;
  hullMetalness: number;
  hullRoughness: number;
  chassisColor: number;
  accentColor: number;
  emissiveColor: number;
}

export const DRONE_FINISHES: Record<DroneFinishId, DroneFinishPalette> = {
  titanium: {
    id: 'titanium',
    label: 'Hyper Orange',
    swatch: '#FF6900',
    hullColor: 0x2a3140,
    hullMetalness: 0.88,
    hullRoughness: 0.24,
    chassisColor: 0x121620,
    accentColor: 0xff6900,
    emissiveColor: 0xff5a00,
  },
  carbon: {
    id: 'carbon',
    label: 'Stealth Carbon',
    swatch: '#38BDF8',
    hullColor: 0x161a22,
    hullMetalness: 0.55,
    hullRoughness: 0.48,
    chassisColor: 0x0b0e14,
    accentColor: 0x38bdf8,
    emissiveColor: 0x0ea5e9,
  },
  gold: {
    id: 'gold',
    label: 'Tony Gold',
    swatch: '#F59E0B',
    hullColor: 0xd4a146,
    hullMetalness: 0.94,
    hullRoughness: 0.18,
    chassisColor: 0x7c1d1d,
    accentColor: 0x38bdf8,
    emissiveColor: 0x38bdf8,
  },
  ceramic: {
    id: 'ceramic',
    label: 'Arctic Ceramic',
    swatch: '#E2E8F0',
    hullColor: 0xe6ecf5,
    hullMetalness: 0.18,
    hullRoughness: 0.16,
    chassisColor: 0x1e293b,
    accentColor: 0xff6900,
    emissiveColor: 0xff6900,
  },
};

/**
 * Generates procedural canyon runway / circuit floor albedo & roughness CanvasTextures
 */
export function createTerrainTextures(maxAnisotropy: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = 512;
  albedoCanvas.height = 512;
  const ctx = albedoCanvas.getContext('2d')!;

  // Rich basalt-sand dusk ground gradient
  ctx.fillStyle = '#1b202c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle mineral stone grain
  for (let i = 0; i < 4200; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 7) * 31) % 512;
    const shade = 24 + (i % 18);
    ctx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 14})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Architectural runway deck grid seams
  ctx.strokeStyle = 'rgba(255, 105, 0, 0.22)';
  ctx.lineWidth = 2;
  for (let p = 0; p <= 512; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  // Center lane directional chevrons
  ctx.strokeStyle = 'rgba(255, 138, 61, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.stroke();

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(8, 28);
  albedoMap.anisotropy = maxAnisotropy;

  // Linear roughness / bump canvas
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 256, 256);
  rctx.strokeStyle = '#606060';
  rctx.lineWidth = 3;
  for (let p = 0; p <= 256; p += 32) {
    rctx.beginPath();
    rctx.moveTo(p, 0);
    rctx.lineTo(p, 256);
    rctx.stroke();
    rctx.beginPath();
    rctx.moveTo(0, p);
    rctx.lineTo(256, p);
    rctx.stroke();
  }
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8, 28);
  roughnessMap.anisotropy = maxAnisotropy;

  return { albedoMap, roughnessMap };
}

/**
 * Generates soft radial contact shadow texture for grounding hero subjects
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface AeroDroneRig {
  group: THREE.Group;
  parts: Array<{
    mesh: THREE.Object3D;
    basePos: THREE.Vector3;
    explodeOffset: THREE.Vector3;
  }>;
  hullMat: THREE.MeshPhysicalMaterial;
  chassisMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  thrusterMat: THREE.MeshStandardMaterial;
  thrusterCones: THREE.Mesh[];
  applyFinish: (finishId: DroneFinishId) => void;
}

/**
 * Builds a composite 10-part procedural Stack Aero-Drone THREE.Group
 * with beveled ExtrudeGeometry hull, LatheGeometry twin turbine nacelles,
 * physical glass canopy, and exploded-view offsets.
 */
export function buildStackAeroDrone(isSoftwareGl: boolean): AeroDroneRig {
  const palette = DRONE_FINISHES.titanium;
  const group = new THREE.Group();
  const parts: AeroDroneRig['parts'] = [];

  const registerPart = (
    mesh: THREE.Object3D,
    explodeOffset: THREE.Vector3
  ) => {
    parts.push({
      mesh,
      basePos: mesh.position.clone(),
      explodeOffset,
    });
    group.add(mesh);
  };

  // Distinct PBR materials with >= 0.25 roughness/metalness contrast across adjacent parts
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: palette.hullColor,
    metalness: palette.hullMetalness,
    roughness: palette.hullRoughness,
    clearcoat: 0.7,
    clearcoatRoughness: 0.16,
    anisotropy: 0.65,
  });

  const chassisMat = new THREE.MeshStandardMaterial({
    color: palette.chassisColor,
    metalness: 0.25,
    roughness: 0.72,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: palette.accentColor,
    metalness: 0.45,
    roughness: 0.3,
    emissive: palette.emissiveColor,
    emissiveIntensity: 0.55,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1628,
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.55 : 0.96,
    ior: 1.52,
    thickness: 0.4,
    depthWrite: false,
  });

  const thrusterMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: palette.emissiveColor,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  });

  // 1. Primary Silhouette: Beveled Aerodynamic Fuselage Hull (ExtrudeGeometry)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 1.55);
  hullShape.lineTo(0.42, 0.55);
  hullShape.lineTo(0.56, -0.85);
  hullShape.lineTo(0.32, -1.25);
  hullShape.lineTo(-0.32, -1.25);
  hullShape.lineTo(-0.56, -0.85);
  hullShape.lineTo(-0.42, 0.55);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  hullGeo.center();
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.set(0, 0.34, 0);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  registerPart(hullMesh, new THREE.Vector3(0, 0, 0));

  // 2. Lower Matte Carbon Keel Subframe
  const keelGeo = new THREE.BoxGeometry(0.68, 0.16, 1.95);
  const keelMesh = new THREE.Mesh(keelGeo, chassisMat);
  keelMesh.position.set(0, 0.16, 0.06);
  keelMesh.castShadow = true;
  registerPart(keelMesh, new THREE.Vector3(0, -0.65, 0));

  // 3 & 4. Secondary Read: Twin Swept Delta Wings (ExtrudeGeometry)
  const buildWing = (side: 1 | -1) => {
    const wShape = new THREE.Shape();
    wShape.moveTo(0, 0.35);
    wShape.lineTo(side * 1.48, -0.58);
    wShape.lineTo(side * 1.38, -0.95);
    wShape.lineTo(0, -0.78);
    wShape.closePath();

    const wGeo = new THREE.ExtrudeGeometry(wShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    wGeo.rotateX(Math.PI / 2);
    const wing = new THREE.Mesh(wGeo, hullMat);
    wing.position.set(side * 0.34, 0.32, 0.18);
    wing.castShadow = true;
    wing.receiveShadow = true;
    return wing;
  };
  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);
  registerPart(leftWing, new THREE.Vector3(-0.85, 0.08, 0));
  registerPart(rightWing, new THREE.Vector3(0.85, 0.08, 0));

  // 5. Optical Glass Cockpit Canopy Dome
  const canopyGeo = new THREE.SphereGeometry(0.36, 28, 20);
  canopyGeo.scale(0.92, 0.62, 1.95);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(0, 0.56, -0.15);
  canopyMesh.renderOrder = 4;
  registerPart(canopyMesh, new THREE.Vector3(0, 0.85, -0.12));

  // 6. Dorsal Glowing Energy Spine Trim
  const spineGeo = new THREE.BoxGeometry(0.12, 0.08, 1.05);
  const spineMesh = new THREE.Mesh(spineGeo, accentMat);
  spineMesh.position.set(0, 0.54, 0.55);
  registerPart(spineMesh, new THREE.Vector3(0, 0.95, 0.35));

  // 7 & 8. Twin LatheGeometry Turbine Thruster Nacelles + Glowing Exhaust Cones
  const lathePts = [
    new THREE.Vector2(0.06, -0.45),
    new THREE.Vector2(0.18, -0.42),
    new THREE.Vector2(0.24, -0.05),
    new THREE.Vector2(0.22, 0.35),
    new THREE.Vector2(0.15, 0.45),
  ];
  const nacelleGeo = new THREE.LatheGeometry(lathePts, 24);
  nacelleGeo.rotateX(Math.PI / 2);
  const exhaustGeo = new THREE.ConeGeometry(0.14, 0.62, 18);
  exhaustGeo.rotateX(Math.PI / 2);

  const thrusterCones: THREE.Mesh[] = [];
  ([-1, 1] as const).forEach((side) => {
    const podGroup = new THREE.Group();
    const nacelle = new THREE.Mesh(nacelleGeo, chassisMat);
    nacelle.castShadow = true;
    podGroup.add(nacelle);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.028, 12, 24),
      accentMat
    );
    ring.position.z = 0.36;
    podGroup.add(ring);

    const flame = new THREE.Mesh(exhaustGeo, thrusterMat);
    flame.position.z = 0.72;
    podGroup.add(flame);
    thrusterCones.push(flame);

    podGroup.position.set(side * 0.44, 0.28, 0.98);
    registerPart(podGroup, new THREE.Vector3(side * 0.55, -0.1, 0.78));
  });

  // 9 & 10. Twin Angled Tail Stabilizer Fins + Nose Sensor Optics Pod
  const finGeo = new THREE.BoxGeometry(0.06, 0.48, 0.62);
  ([-1, 1] as const).forEach((side) => {
    const fin = new THREE.Mesh(finGeo, hullMat);
    fin.position.set(side * 0.56, 0.56, 0.72);
    fin.rotation.z = -side * 0.34;
    fin.castShadow = true;
    registerPart(fin, new THREE.Vector3(side * 0.65, 0.62, 0.35));
  });

  const nosePodGroup = new THREE.Group();
  const noseCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.16, 0.28, 16),
    chassisMat
  );
  noseCollar.rotation.x = Math.PI / 2;
  nosePodGroup.add(noseCollar);
  const noseEye = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 16, 16),
    accentMat
  );
  noseEye.position.z = -0.14;
  nosePodGroup.add(noseEye);
  nosePodGroup.position.set(0, 0.32, -1.48);
  registerPart(nosePodGroup, new THREE.Vector3(0, 0.05, -0.9));

  const applyFinish = (finishId: DroneFinishId) => {
    const p = DRONE_FINISHES[finishId];
    hullMat.color.setHex(p.hullColor);
    hullMat.metalness = p.hullMetalness;
    hullMat.roughness = p.hullRoughness;
    chassisMat.color.setHex(p.chassisColor);
    accentMat.color.setHex(p.accentColor);
    accentMat.emissive.setHex(p.emissiveColor);
    thrusterMat.emissive.setHex(p.emissiveColor);
  };

  return {
    group,
    parts,
    hullMat,
    chassisMat,
    accentMat,
    thrusterMat,
    thrusterCones,
    applyFinish,
  };
}

/**
 * Builds a composite 6-part Energy Ring Gate (collectible bonus & speed gate)
 * Grounded at bottom-center (y = 0)
 */
export function buildEnergyGate(): THREE.Group {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x222938,
    metalness: 0.35,
    roughness: 0.68,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.6,
    metalness: 0.2,
    roughness: 0.2,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xff6900,
    emissiveIntensity: 2.0,
    metalness: 0.3,
    roughness: 0.15,
  });

  // Base plinth (grounded at y=0)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.22, 6), stoneMat);
  base.position.y = 0.11;
  base.receiveShadow = true;
  group.add(base);

  // Twin side pylons
  ([-1, 1] as const).forEach((side) => {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.3, 0.32), stoneMat);
    pylon.position.set(side * 1.15, 1.25, 0);
    pylon.castShadow = true;
    group.add(pylon);
  });

  // Outer energy ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 14, 32), glowMat);
  ring.position.y = 1.45;
  ring.name = 'spinRing';
  group.add(ring);

  // Floating inner diamond crystal
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), coreMat);
  crystal.position.y = 1.45;
  crystal.name = 'crystalCore';
  group.add(crystal);

  return group;
}

/**
 * Builds a composite 6-part Hazard Sentinel Obstacle with visible windup telegraph ring
 * Grounded at bottom-center (y = 0)
 */
export function buildHazardSentinel(): {
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  rotor: THREE.Group;
} {
  const group = new THREE.Group();

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e222d,
    metalness: 0.8,
    roughness: 0.28,
  });
  const hazardTrimMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.4,
    roughness: 0.3,
    metalness: 0.2,
  });

  // Ground anchor pedestal
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.12, 0.35, 8), armorMat);
  base.position.y = 0.175;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Central spire column
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, 2.1, 8), armorMat);
  column.position.y = 1.35;
  column.castShadow = true;
  group.add(column);

  // Rotating hazard collar & 3 barrier fins
  const rotor = new THREE.Group();
  rotor.position.y = 1.45;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.09, 10, 24), hazardTrimMat);
  collar.rotation.x = Math.PI / 2;
  rotor.add(collar);

  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, 0.42), armorMat);
    blade.position.set(Math.cos(angle) * 0.78, 0, Math.sin(angle) * 0.78);
    blade.rotation.y = -angle;
    rotor.add(blade);
  }
  group.add(rotor);

  // Top beacon core
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), hazardTrimMat);
  beacon.position.y = 2.68;
  group.add(beacon);

  return { group, coreMat: hazardTrimMat, rotor };
}

/**
 * Creates InstancedMesh natural canyon mesa rocks lining the extended outdoor perimeter
 */
export function buildCanyonPerimeter(count = 76): THREE.InstancedMesh {
  const geo = new THREE.DodecahedronGeometry(1.0, 1);
  // Sculpt slightly flatter mesa top
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const noise = 0.85 + 0.25 * Math.sin(x * 3.1 + z * 2.7);
    pos.setXYZ(i, x * noise, y > 0 ? y * 1.45 : y * 0.55, z * noise);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const laneDist = 11.5 + ((i * 19) % 18);
    const zPos = 18 - (i / count) * 195;
    const sx = 2.4 + ((i * 13) % 10) * 0.38;
    const sy = 2.8 + ((i * 23) % 12) * 0.72;
    const sz = 2.4 + ((i * 17) % 9) * 0.42;

    dummy.position.set(side * laneDist, sy * 0.32, zPos);
    dummy.rotation.set(0, ((i * 37) % 360) * (Math.PI / 180), 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    // Warm canyon basalt & terracotta mineral variation
    const v = 0.16 + ((i * 7) % 10) * 0.015;
    tint.setRGB(v + 0.09, v + 0.03, v + 0.04);
    mesh.setColorAt(i, tint);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();

  return mesh;
}
