import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Gamepad2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  buildCanyonPerimeter,
  buildEnergyGate,
  buildHazardSentinel,
  buildStackAeroDrone,
  createContactShadowTexture,
  createTerrainTextures,
  DRONE_FINISHES,
  type DroneFinishId,
} from '../three/proceduralAssets';
import { gameAudio } from '../three/gameAudio';

type ExperienceMode = 'game' | 'inspector';
type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
type LightingPresetId = 'dusk' | 'studio' | 'night';
type CameraPresetId = 'hero' | 'cockpit' | 'blueprint' | 'thrusters';

interface HudSnapshot {
  score: number;
  highScore: number;
  combo: number;
  shields: number;
  speedKmh: number;
  boostCharge: number;
  gatesCleared: number;
}

const HIGH_SCORE_KEY = 'stack_runner_3d_best_v1';

const LIGHTING_PRESETS: Record<
  LightingPresetId,
  {
    label: string;
    bg: number;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    rimColor: number;
    rimIntensity: number;
  }
> = {
  dusk: {
    label: 'Golden Dusk',
    bg: 0x151b2b,
    fogDensity: 0.0115,
    sunColor: 0xffcb96,
    sunIntensity: 2.7,
    sunPos: [14, 20, 12],
    hemiSky: 0x88b4e8,
    hemiGround: 0x3b2c24,
    hemiIntensity: 0.72,
    rimColor: 0x38bdf8,
    rimIntensity: 0.95,
  },
  studio: {
    label: 'Studio Lab',
    bg: 0x1c2230,
    fogDensity: 0.0075,
    sunColor: 0xfff8ee,
    sunIntensity: 2.6,
    sunPos: [10, 22, 14],
    hemiSky: 0xdbeafe,
    hemiGround: 0x334155,
    hemiIntensity: 0.95,
    rimColor: 0xff6900,
    rimIntensity: 1.1,
  },
  night: {
    label: 'Cyber Night',
    bg: 0x0a0f1d,
    fogDensity: 0.013,
    sunColor: 0x7dd3fc,
    sunIntensity: 2.2,
    sunPos: [-12, 18, 10],
    hemiSky: 0x38bdf8,
    hemiGround: 0x2e1a12,
    hemiIntensity: 0.65,
    rimColor: 0xff6900,
    rimIntensity: 1.5,
  },
};

const CAMERA_PRESETS: Record<
  CameraPresetId,
  {
    label: string;
    pos: [number, number, number];
    target: [number, number, number];
  }
> = {
  hero: { label: 'Hero', pos: [4.6, 2.55, 5.4], target: [0, 0.85, 0] },
  cockpit: { label: 'Cockpit', pos: [1.9, 1.55, -3.1], target: [0, 0.9, 0.1] },
  blueprint: { label: 'Blueprint', pos: [0.01, 7.6, 0.4], target: [0, 0.5, 0] },
  thrusters: { label: 'Thrusters', pos: [-3.1, 1.5, 4.4], target: [0, 0.8, 0.5] },
};

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(
      gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || ''
    );
    return /swiftshader|llvmpipe|softpipe|mesa offscreen|angle.*basic render|microsoft basic render/i.test(
      rendererStr
    );
  } catch {
    return false;
  }
}

export function Arena3DStudio() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<ExperienceMode>('game');
  const [phase, setPhase] = useState<GamePhase>('title');
  const [finishId, setFinishId] = useState<DroneFinishId>('titanium');
  const [lightingId, setLightingId] = useState<LightingPresetId>('dusk');
  const [cameraPresetId, setCameraPresetId] = useState<CameraPresetId>('hero');
  const [explodeTarget, setExplodeTarget] = useState(0);
  const [autoSpin, setAutoSpin] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [muted, setMuted] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>(() => {
    let savedBest = 0;
    try {
      savedBest = Number(localStorage.getItem(HIGH_SCORE_KEY) || '0') || 0;
    } catch {
      savedBest = 0;
    }
    return {
      score: 0,
      highScore: savedBest,
      combo: 1,
      shields: 3,
      speedKmh: 180,
      boostCharge: 100,
      gatesCleared: 0,
    };
  });

  // Live bridge refs so Three.js loop stays independent of React renders
  const modeRef = useRef<ExperienceMode>(mode);
  const phaseRef = useRef<GamePhase>(phase);
  const finishRef = useRef<DroneFinishId>(finishId);
  const lightingRef = useRef<LightingPresetId>(lightingId);
  const explodeTargetRef = useRef<number>(explodeTarget);
  const autoSpinRef = useRef<boolean>(autoSpin);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.hero.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.hero.target),
  });

  // Input state: separate continuous held controls from edge-triggered actions
  const heldKeysRef = useRef({ left: false, right: false });
  const touchSteerRef = useRef({ left: false, right: false });
  const pendingBoostRef = useRef(false);
  const resetRunRequestRef = useRef(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    finishRef.current = finishId;
  }, [finishId]);
  useEffect(() => {
    lightingRef.current = lightingId;
  }, [lightingId]);
  useEffect(() => {
    explodeTargetRef.current = explodeTarget;
  }, [explodeTarget]);
  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  const startNewRun = useCallback(() => {
    gameAudio.playStart();
    resetRunRequestRef.current = true;
    setMode('game');
    setPhase('playing');
  }, []);

  const togglePause = useCallback(() => {
    setPhase((prev) => {
      if (prev === 'playing') {
        gameAudio.playClick();
        return 'paused';
      }
      if (prev === 'paused') {
        gameAudio.playClick();
        return 'playing';
      }
      return prev;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      gameAudio.muted = next;
      return next;
    });
  }, []);

  const handleSelectCameraPreset = useCallback((id: CameraPresetId) => {
    gameAudio.playClick();
    setCameraPresetId(id);
    const preset = CAMERA_PRESETS[id];
    cameraGoalRef.current.pos.set(...preset.pos);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  }, []);

  const handleSwitchMode = useCallback((nextMode: ExperienceMode) => {
    gameAudio.playClick();
    setMode(nextMode);
    if (nextMode === 'inspector') {
      const preset = CAMERA_PRESETS.hero;
      cameraGoalRef.current.pos.set(...preset.pos);
      cameraGoalRef.current.target.set(...preset.target);
      cameraGoalRef.current.active = true;
      setCameraPresetId('hero');
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    } else {
      setExplodeTarget(0);
    }
  }, []);

  // Keyboard listener (respecting input separation + Esc pause + H hide dock + window.blur safety)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        heldKeysRef.current.left = true;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        heldKeysRef.current.right = true;
      } else if (e.code === 'Space') {
        if (modeRef.current === 'game') {
          e.preventDefault();
          if (phaseRef.current === 'title' || phaseRef.current === 'gameover') {
            startNewRun();
          } else if (phaseRef.current === 'playing' && !e.repeat) {
            pendingBoostRef.current = true;
          }
        }
      } else if (e.code === 'Enter') {
        if (
          modeRef.current === 'game' &&
          (phaseRef.current === 'title' || phaseRef.current === 'gameover')
        ) {
          e.preventDefault();
          startNewRun();
        }
      } else if (e.code === 'Escape') {
        if (modeRef.current === 'game') {
          togglePause();
        }
      } else if (e.code === 'KeyH' && modeRef.current === 'inspector') {
        setDockOpen((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        heldKeysRef.current.left = false;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        heldKeysRef.current.right = false;
      }
    };

    const onBlur = () => {
      heldKeysRef.current.left = false;
      heldKeysRef.current.right = false;
      touchSteerRef.current.left = false;
      touchSteerRef.current.right = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [startNewRun, togglePause]);

  // Core Three.js Engine Lifecycle — mounted once inside isolated empty div
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Renderer setup & software-GL capability probe
    const probeCanvas = document.createElement('canvas');
    const probeGl =
      probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    const isSoftwareGl = probeGl ? detectSoftwareGl(probeGl) : false;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );

    const initWidth = Math.max(container.clientWidth, 320);
    const initHeight = Math.max(container.clientHeight, 320);
    renderer.setSize(initWidth, initHeight, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // 2. Scene, Fog & IBL Environment (RoomEnvironment on every device)
    const scene = new THREE.Scene();
    const initLightCfg = LIGHTING_PRESETS[lightingRef.current];
    const bgColor = new THREE.Color(initLightCfg.bg);
    scene.background = bgColor;
    const fog = new THREE.FogExp2(initLightCfg.bg, initLightCfg.fogDensity);
    scene.fog = fog;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();

    // 3. Camera & OrbitControls (for Inspector mode)
    const camera = new THREE.PerspectiveCamera(
      52,
      initWidth / initHeight,
      0.1,
      260
    );
    camera.position.set(0, 3.2, 8.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 15.5;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(0, 0.85, 0);
    controls.enabled = modeRef.current === 'inspector';

    const onControlsStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', onControlsStart);

    // 4. Three-point Outdoor / Studio Lighting Rig
    const sunLight = new THREE.DirectionalLight(
      initLightCfg.sunColor,
      initLightCfg.sunIntensity
    );
    sunLight.position.set(...initLightCfg.sunPos);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 70;
      const d = 18;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(
      initLightCfg.hemiSky,
      initLightCfg.hemiGround,
      initLightCfg.hemiIntensity
    );
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(
      initLightCfg.rimColor,
      initLightCfg.rimIntensity
    );
    rimLight.position.set(-10, 7, -14);
    scene.add(rimLight);

    // 5. Terrain Runway Deck + Canyon Mesa Perimeter
    const maxAniso = isSoftwareGl
      ? 1
      : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const { albedoMap, roughnessMap } = createTerrainTextures(maxAniso);

    const groundGeo = new THREE.PlaneGeometry(240, 260);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: albedoMap,
      roughnessMap,
      roughness: 0.86,
      metalness: 0.14,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(0, 0, -70);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // Architectural runway lane guard strips
    const railGeo = new THREE.BoxGeometry(0.24, 0.36, 220);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xff6900,
      emissive: 0xff5a00,
      emissiveIntensity: 0.8,
      roughness: 0.35,
      metalness: 0.5,
    });
    ([-8.4, 8.4] as const).forEach((xPos) => {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(xPos, 0.18, -68);
      scene.add(rail);
    });

    const canyonRocks = buildCanyonPerimeter(isSoftwareGl ? 42 : 76);
    scene.add(canyonRocks);

    // 6. Hero Subject: Composite Stack Aero-Drone + Contact Shadow
    const droneRig = buildStackAeroDrone(isSoftwareGl);
    droneRig.applyFinish(finishRef.current);
    droneRig.group.position.set(0, 0.72, 0);
    scene.add(droneRig.group);

    const contactShadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 4.4),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.02, 0);
    scene.add(shadowPlane);

    // 7. Pooled Gameplay Entities (Energy Gates & Hazard Sentinels)
    const gameplayGroup = new THREE.Group();
    scene.add(gameplayGroup);

    const LANES = [-5.4, -2.7, 0, 2.7, 5.4];
    const GATE_COUNT = 5;
    const HAZARD_COUNT = 7;

    interface GateEntity {
      group: THREE.Group;
      collected: boolean;
      spinRing: THREE.Object3D | undefined;
      crystalCore: THREE.Object3D | undefined;
    }
    const gates: GateEntity[] = [];
    for (let i = 0; i < GATE_COUNT; i++) {
      const g = buildEnergyGate();
      g.position.set(LANES[i % LANES.length], 0, -28 - i * 30);
      gameplayGroup.add(g);
      gates.push({
        group: g,
        collected: false,
        spinRing: g.getObjectByName('spinRing'),
        crystalCore: g.getObjectByName('crystalCore'),
      });
    }

    interface HazardEntity {
      group: THREE.Group;
      coreMat: THREE.MeshStandardMaterial;
      rotor: THREE.Group;
      hit: boolean;
    }
    const hazards: HazardEntity[] = [];
    for (let i = 0; i < HAZARD_COUNT; i++) {
      const h = buildHazardSentinel();
      h.group.position.set(LANES[(i * 2 + 1) % LANES.length], 0, -42 - i * 24);
      gameplayGroup.add(h.group);
      hazards.push({ ...h, hit: false });
    }

    // 8. Pooled InstancedMesh Spark Particles (zero allocations in frame loop)
    const SPARK_POOL = 96;
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL);
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(sparkMesh);

    interface SparkParticle {
      active: boolean;
      life: number;
      maxLife: number;
      pos: THREE.Vector3;
      vel: THREE.Vector3;
      color: THREE.Color;
    }
    const sparks: SparkParticle[] = Array.from({ length: SPARK_POOL }, () => ({
      active: false,
      life: 0,
      maxLife: 0.45,
      pos: new THREE.Vector3(0, -100, 0),
      vel: new THREE.Vector3(),
      color: new THREE.Color(0xff6900),
    }));
    let sparkCursor = 0;

    // Pre-allocated scratch helpers (zero per-frame heap allocation)
    const scratchDummy = new THREE.Object3D();
    const scratchColor = new THREE.Color();
    const scratchCamPos = new THREE.Vector3();
    const scratchLookAt = new THREE.Vector3();

    const spawnBurst = (
      x: number,
      y: number,
      z: number,
      hex: number,
      count: number,
      speed = 9
    ) => {
      scratchColor.setHex(hex);
      for (let i = 0; i < count; i++) {
        const sp = sparks[sparkCursor % SPARK_POOL];
        sparkCursor++;
        sp.active = true;
        sp.life = 0;
        sp.maxLife = 0.28 + Math.random() * 0.28;
        sp.pos.set(x, y, z);
        const theta = Math.random() * Math.PI * 2;
        const phi = (Math.random() - 0.3) * Math.PI;
        const spd = speed * (0.4 + Math.random() * 0.85);
        sp.vel.set(
          Math.cos(theta) * Math.cos(phi) * spd,
          Math.abs(Math.sin(phi)) * spd + 1.4,
          Math.sin(theta) * Math.cos(phi) * spd
        );
        sp.color.copy(scratchColor);
      }
    };

    // Hide all sparks initially
    for (let i = 0; i < SPARK_POOL; i++) {
      scratchDummy.position.set(0, -100, 0);
      scratchDummy.scale.setScalar(0.001);
      scratchDummy.updateMatrix();
      sparkMesh.setMatrixAt(i, scratchDummy.matrix);
      sparkMesh.setColorAt(i, sparks[i].color);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

    // 9. Simulation State
    const sim = {
      elapsed: 0,
      droneX: 0,
      droneVx: 0,
      speed: 24,
      boostTimer: 0,
      boostCharge: 100,
      hitstopTimer: 0,
      shakeIntensity: 0,
      invulnTimer: 0,
      score: 0,
      highScore: (() => {
        try {
          return Number(localStorage.getItem(HIGH_SCORE_KEY) || '0') || 0;
        } catch {
          return 0;
        }
      })(),
      combo: 1,
      shields: 3,
      gatesCleared: 0,
      explodeCurrent: 0,
      lastHudSync: 0,
      appliedFinish: finishRef.current,
      appliedLighting: lightingRef.current,
    };

    const pickFreeLane = (avoidX: number) => {
      const candidates = LANES.filter((l) => Math.abs(l - avoidX) > 1.2);
      return candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
    };

    const resetGameplayRun = () => {
      sim.droneX = 0;
      sim.droneVx = 0;
      sim.speed = 24;
      sim.boostTimer = 0;
      sim.boostCharge = 100;
      sim.hitstopTimer = 0;
      sim.shakeIntensity = 0;
      sim.invulnTimer = 0;
      sim.score = 0;
      sim.combo = 1;
      sim.shields = 3;
      sim.gatesCleared = 0;

      gates.forEach((g, idx) => {
        g.collected = false;
        g.group.visible = true;
        g.group.position.set(
          LANES[(idx * 2) % LANES.length],
          0,
          -34 - idx * 32
        );
      });
      hazards.forEach((h, idx) => {
        h.hit = false;
        const gateLane = gates[idx % gates.length].group.position.x;
        h.group.position.set(
          pickFreeLane(gateLane),
          0,
          -48 - idx * 26
        );
      });

      setHud({
        score: 0,
        highScore: sim.highScore,
        combo: 1,
        shields: 3,
        speedKmh: 180,
        boostCharge: 100,
        gatesCleared: 0,
      });
    };

    // 10. ResizeObserver
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // 11. Main Loop (with software-GL fenceSync pacing)
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastTime = performance.now();

    const glCtx = renderer.getContext();
    const isWebGL2 =
      typeof WebGL2RenderingContext !== 'undefined' &&
      glCtx instanceof WebGL2RenderingContext;

    const scheduleNext = (fn: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(fn);
        return;
      }
      // Pace software WebGL cleanly via WebGL2 fenceSync + 80ms breathe
      if (isWebGL2) {
        const gl2 = glCtx as WebGL2RenderingContext;
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl2.flush();
          const poll = () => {
            if (disposed) {
              gl2.deleteSync(sync);
              return;
            }
            const status = gl2.clientWaitSync(sync, 0, 0);
            if (status === gl2.TIMEOUT_EXPIRED) {
              timerId = window.setTimeout(poll, 16);
            } else {
              gl2.deleteSync(sync);
              timerId = window.setTimeout(fn, 80);
            }
          };
          timerId = window.setTimeout(poll, 16);
          return;
        }
      }
      timerId = window.setTimeout(fn, 90);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      // Apply finish & lighting preset changes immediately
      if (sim.appliedFinish !== finishRef.current) {
        sim.appliedFinish = finishRef.current;
        droneRig.applyFinish(sim.appliedFinish);
      }
      if (sim.appliedLighting !== lightingRef.current) {
        sim.appliedLighting = lightingRef.current;
        const cfg = LIGHTING_PRESETS[sim.appliedLighting];
        bgColor.setHex(cfg.bg);
        fog.color.setHex(cfg.bg);
        fog.density = cfg.fogDensity;
        sunLight.color.setHex(cfg.sunColor);
        sunLight.intensity = cfg.sunIntensity;
        sunLight.position.set(...cfg.sunPos);
        hemiLight.color.setHex(cfg.hemiSky);
        hemiLight.groundColor.setHex(cfg.hemiGround);
        hemiLight.intensity = cfg.hemiIntensity;
        rimLight.color.setHex(cfg.rimColor);
        rimLight.intensity = cfg.rimIntensity;
      }

      if (resetRunRequestRef.current) {
        resetRunRequestRef.current = false;
        resetGameplayRun();
      }

      const activeMode = modeRef.current;
      const activePhase = phaseRef.current;

      // Toggle OrbitControls & Gameplay props visibility per mode
      const isInspector = activeMode === 'inspector';
      controls.enabled = isInspector;
      gameplayGroup.visible = !isInspector;

      // Smooth Exploded-View interpolation
      const desiredExplode = isInspector ? explodeTargetRef.current : 0;
      sim.explodeCurrent = THREE.MathUtils.damp(
        sim.explodeCurrent,
        desiredExplode,
        7,
        dt
      );
      for (let i = 0; i < droneRig.parts.length; i++) {
        const part = droneRig.parts[i];
        part.mesh.position.set(
          part.basePos.x + part.explodeOffset.x * sim.explodeCurrent,
          part.basePos.y + part.explodeOffset.y * sim.explodeCurrent,
          part.basePos.z + part.explodeOffset.z * sim.explodeCurrent
        );
      }

      // Hitstop freeze frame for visceral impact feel
      if (sim.hitstopTimer > 0) {
        sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
      } else {
        sim.elapsed += dt;

        if (isInspector) {
          // 3D SCENE INSPECTOR MODE
          droneRig.group.position.x = THREE.MathUtils.damp(
            droneRig.group.position.x,
            0,
            6,
            dt
          );
          droneRig.group.position.y = 0.85 + Math.sin(sim.elapsed * 2.0) * 0.08;
          droneRig.group.position.z = 0;
          droneRig.group.rotation.x = THREE.MathUtils.damp(
            droneRig.group.rotation.x,
            0,
            6,
            dt
          );
          droneRig.group.rotation.z = THREE.MathUtils.damp(
            droneRig.group.rotation.z,
            0,
            6,
            dt
          );
          if (autoSpinRef.current) {
            droneRig.group.rotation.y += dt * 0.45;
          }
          droneRig.group.scale.set(1, 1, 1);
          shadowPlane.position.set(0, 0.02, 0);

          // Animate gentle exhaust pulse
          const idleFlame = 0.85 + Math.sin(sim.elapsed * 14) * 0.1;
          droneRig.thrusterCones.forEach((c) => c.scale.set(1, 1, idleFlame));

          // Smooth camera preset transition
          if (cameraGoalRef.current.active) {
            camera.position.x = THREE.MathUtils.damp(
              camera.position.x,
              cameraGoalRef.current.pos.x,
              5.5,
              dt
            );
            camera.position.y = THREE.MathUtils.damp(
              camera.position.y,
              cameraGoalRef.current.pos.y,
              5.5,
              dt
            );
            camera.position.z = THREE.MathUtils.damp(
              camera.position.z,
              cameraGoalRef.current.pos.z,
              5.5,
              dt
            );
            controls.target.x = THREE.MathUtils.damp(
              controls.target.x,
              cameraGoalRef.current.target.x,
              5.5,
              dt
            );
            controls.target.y = THREE.MathUtils.damp(
              controls.target.y,
              cameraGoalRef.current.target.y,
              5.5,
              dt
            );
            controls.target.z = THREE.MathUtils.damp(
              controls.target.z,
              cameraGoalRef.current.target.z,
              5.5,
              dt
            );
            if (
              camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04
            ) {
              cameraGoalRef.current.active = false;
            }
          }
          camera.fov = THREE.MathUtils.damp(camera.fov, 46, 6, dt);
          camera.updateProjectionMatrix();
          controls.update();
        } else if (activePhase === 'title') {
          // LIVE ATMOSPHERIC TITLE SCREEN ORBIT
          droneRig.group.position.set(
            0,
            0.95 + Math.sin(sim.elapsed * 2.2) * 0.12,
            0
          );
          droneRig.group.rotation.set(
            Math.sin(sim.elapsed * 1.4) * 0.05,
            Math.sin(sim.elapsed * 0.6) * 0.25,
            Math.cos(sim.elapsed * 1.1) * 0.08
          );
          droneRig.group.scale.set(1, 1, 1);
          shadowPlane.position.set(0, 0.02, 0);

          // Scroll ground subtly for atmospheric motion
          albedoMap.offset.y -= dt * 0.9;
          roughnessMap.offset.y -= dt * 0.9;

          // Cinematic slow sweeping camera framing hero lower-center so title sits over calm sky
          const orbitAngle = Math.sin(sim.elapsed * 0.35) * 0.55;
          camera.position.set(
            Math.sin(orbitAngle) * 7.2,
            3.35 + Math.sin(sim.elapsed * 0.5) * 0.25,
            Math.cos(orbitAngle) * 7.2
          );
          camera.lookAt(0, 1.55, -2.5);
          camera.fov = THREE.MathUtils.damp(camera.fov, 50, 5, dt);
          camera.updateProjectionMatrix();
        } else if (activePhase === 'playing') {
          // ACTIVE 3D RUNNER GAMEPLAY
          const steerInput =
            (heldKeysRef.current.right || touchSteerRef.current.right ? 1 : 0) -
            (heldKeysRef.current.left || touchSteerRef.current.left ? 1 : 0);

          // Edge-triggered Boost
          if (pendingBoostRef.current) {
            pendingBoostRef.current = false;
            if (sim.boostCharge >= 35 && sim.boostTimer <= 0) {
              sim.boostTimer = 1.35;
              sim.boostCharge = Math.max(0, sim.boostCharge - 45);
              sim.shakeIntensity = Math.max(sim.shakeIntensity, 0.16);
              gameAudio.playBoost();
              spawnBurst(
                sim.droneX,
                0.7,
                1.2,
                DRONE_FINISHES[sim.appliedFinish].emissiveColor,
                18,
                11
              );
            }
          }

          if (sim.boostTimer > 0) {
            sim.boostTimer = Math.max(0, sim.boostTimer - dt);
          } else {
            sim.boostCharge = Math.min(100, sim.boostCharge + dt * 15);
          }

          if (sim.invulnTimer > 0) {
            sim.invulnTimer = Math.max(0, sim.invulnTimer - dt);
          }

          // Progressive difficulty ramp + boost surge
          const baseSpeed = Math.min(48, 24 + sim.gatesCleared * 1.15);
          const targetSpeed = sim.boostTimer > 0 ? baseSpeed * 1.65 : baseSpeed;
          sim.speed = THREE.MathUtils.damp(sim.speed, targetSpeed, 6, dt);

          // Smooth lateral steering physics
          const targetVx = steerInput * 13.5;
          sim.droneVx = THREE.MathUtils.damp(sim.droneVx, targetVx, 11, dt);
          sim.droneX = THREE.MathUtils.clamp(
            sim.droneX + sim.droneVx * dt,
            -6.7,
            6.7
          );

          // Drone visual banking, hover & squash/stretch on boost
          droneRig.group.position.set(
            sim.droneX,
            0.82 + Math.sin(sim.elapsed * 5.2) * 0.08,
            0
          );
          droneRig.group.rotation.y = THREE.MathUtils.damp(
            droneRig.group.rotation.y,
            -sim.droneVx * 0.022,
            10,
            dt
          );
          droneRig.group.rotation.z = THREE.MathUtils.damp(
            droneRig.group.rotation.z,
            -sim.droneVx * 0.045,
            10,
            dt
          );
          droneRig.group.rotation.x = THREE.MathUtils.damp(
            droneRig.group.rotation.x,
            sim.boostTimer > 0 ? -0.11 : 0.02,
            8,
            dt
          );

          const stretchZ = sim.boostTimer > 0 ? 1.18 : 1.0;
          const squashXY = sim.boostTimer > 0 ? 0.93 : 1.0;
          droneRig.group.scale.set(
            THREE.MathUtils.damp(droneRig.group.scale.x, squashXY, 10, dt),
            THREE.MathUtils.damp(droneRig.group.scale.y, squashXY, 10, dt),
            THREE.MathUtils.damp(droneRig.group.scale.z, stretchZ, 10, dt)
          );

          // Invulnerability flicker
          droneRig.group.visible =
            sim.invulnTimer <= 0 || Math.floor(sim.invulnTimer * 18) % 2 === 0;

          shadowPlane.position.set(sim.droneX, 0.02, 0);

          // Thruster flame flare
          const flameLen =
            (sim.boostTimer > 0 ? 2.15 : 1.0) +
            Math.sin(sim.elapsed * 26) * 0.16;
          droneRig.thrusterCones.forEach((c) => c.scale.set(1, 1, flameLen));

          // Scroll runway texture matching speed
          const uvDelta = sim.speed * dt * 0.115;
          albedoMap.offset.y -= uvDelta;
          roughnessMap.offset.y -= uvDelta;

          // Accumulate distance score
          sim.score += sim.speed * dt * (sim.boostTimer > 0 ? 2.2 : 1.0);

          // Update Energy Gates
          for (let i = 0; i < gates.length; i++) {
            const gate = gates[i];
            gate.group.position.z += sim.speed * dt;
            if (gate.spinRing) gate.spinRing.rotation.z += dt * 1.9;
            if (gate.crystalCore) {
              gate.crystalCore.rotation.y += dt * 3.1;
              gate.crystalCore.position.y =
                1.45 + Math.sin(sim.elapsed * 4 + i) * 0.12;
            }

            // Generous hitbox check for collecting Energy Gate
            if (
              !gate.collected &&
              Math.abs(gate.group.position.z) < 1.55 &&
              Math.abs(gate.group.position.x - sim.droneX) < 1.85
            ) {
              gate.collected = true;
              gate.group.visible = false;
              sim.gatesCleared += 1;
              sim.combo = Math.min(12, sim.combo + 1);
              sim.score += 120 * sim.combo;
              sim.boostCharge = Math.min(100, sim.boostCharge + 26);
              gameAudio.playCollect(sim.combo);
              spawnBurst(gate.group.position.x, 1.3, 0, 0x38bdf8, 20, 10);
              spawnBurst(gate.group.position.x, 1.3, 0, 0xff6900, 12, 8);
            }

            // Recycle gate far ahead
            if (gate.group.position.z > 14) {
              let minZ = -120;
              for (let j = 0; j < gates.length; j++) {
                if (gates[j].group.position.z < minZ) {
                  minZ = gates[j].group.position.z;
                }
              }
              gate.group.position.z = minZ - (26 + Math.random() * 14);
              gate.group.position.x =
                LANES[Math.floor(Math.random() * LANES.length)];
              gate.collected = false;
              gate.group.visible = true;
            }
          }

          // Update Hazard Sentinels
          for (let i = 0; i < hazards.length; i++) {
            const haz = hazards[i];
            haz.group.position.z += sim.speed * dt;
            haz.rotor.rotation.y += dt * 4.5;

            // Telegraph pulse increases as sentinel approaches player
            const proximity = THREE.MathUtils.clamp(
              1 - Math.abs(haz.group.position.z) / 36,
              0,
              1
            );
            haz.coreMat.emissiveIntensity =
              1.1 + proximity * 2.2 + Math.sin(sim.elapsed * 16) * 0.35;

            // Collision check (generous fair radius)
            if (
              !haz.hit &&
              Math.abs(haz.group.position.z) < 1.35 &&
              Math.abs(haz.group.position.x - sim.droneX) < 1.42
            ) {
              haz.hit = true;
              if (sim.boostTimer > 0) {
                // Boost-smashing through a sentinel shatters it for bonus!
                sim.score += 180;
                sim.shakeIntensity = 0.25;
                gameAudio.playCollect(sim.combo + 2);
                spawnBurst(haz.group.position.x, 1.2, 0, 0xff6900, 26, 13);
                haz.group.position.z = -155 - Math.random() * 20;
                haz.hit = false;
              } else if (sim.invulnTimer <= 0) {
                sim.shields = Math.max(0, sim.shields - 1);
                sim.combo = 1;
                sim.hitstopTimer = 0.055; // 55ms impact hitstop
                sim.shakeIntensity = 0.45;
                sim.invulnTimer = 1.4;
                gameAudio.playHit();
                spawnBurst(sim.droneX, 1.0, 0, 0xef4444, 28, 12);

                if (sim.shields <= 0) {
                  const finalScore = Math.floor(sim.score);
                  if (finalScore > sim.highScore) {
                    sim.highScore = finalScore;
                    try {
                      localStorage.setItem(HIGH_SCORE_KEY, String(finalScore));
                    } catch {
                      // ignore storage error
                    }
                  }
                  droneRig.group.visible = true;
                  setHud({
                    score: finalScore,
                    highScore: sim.highScore,
                    combo: 1,
                    shields: 0,
                    speedKmh: Math.round(sim.speed * 7.5),
                    boostCharge: Math.round(sim.boostCharge),
                    gatesCleared: sim.gatesCleared,
                  });
                  setPhase('gameover');
                }
              }
            }

            // Recycle hazard far ahead
            if (haz.group.position.z > 14) {
              let minZ = -135;
              for (let j = 0; j < hazards.length; j++) {
                if (hazards[j].group.position.z < minZ) {
                  minZ = hazards[j].group.position.z;
                }
              }
              haz.group.position.z = minZ - (20 + Math.random() * 14);
              haz.group.position.x =
                LANES[Math.floor(Math.random() * LANES.length)];
              haz.hit = false;
            }
          }

          // Camera shake decay & dynamic chase camera
          sim.shakeIntensity = THREE.MathUtils.damp(
            sim.shakeIntensity,
            0,
            8.5,
            dt
          );
          const shakeX = (Math.random() - 0.5) * sim.shakeIntensity;
          const shakeY = (Math.random() - 0.5) * sim.shakeIntensity;

          scratchCamPos.set(
            sim.droneX * 0.58 + shakeX,
            3.35 + shakeY,
            7.4 + (sim.boostTimer > 0 ? 0.85 : 0)
          );
          camera.position.lerp(scratchCamPos, 1 - Math.exp(-8 * dt));
          scratchLookAt.set(sim.droneX * 0.35, 1.2, -10);
          camera.lookAt(scratchLookAt);

          const targetFov = sim.boostTimer > 0 ? 64 : 53;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
          camera.updateProjectionMatrix();

          // Sync HUD at ~12Hz so React never causes frame jitter
          if (now - sim.lastHudSync > 85) {
            sim.lastHudSync = now;
            const roundedScore = Math.floor(sim.score);
            const best = Math.max(sim.highScore, roundedScore);
            setHud({
              score: roundedScore,
              highScore: best,
              combo: sim.combo,
              shields: sim.shields,
              speedKmh: Math.round(sim.speed * 7.5),
              boostCharge: Math.round(sim.boostCharge),
              gatesCleared: sim.gatesCleared,
            });
          }
        }
      }

      // Update Pooled InstancedMesh Sparks
      let anySparkUpdated = false;
      for (let i = 0; i < SPARK_POOL; i++) {
        const sp = sparks[i];
        if (!sp.active) continue;
        anySparkUpdated = true;
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sp.active = false;
          scratchDummy.position.set(0, -100, 0);
          scratchDummy.scale.setScalar(0.001);
          scratchDummy.updateMatrix();
          sparkMesh.setMatrixAt(i, scratchDummy.matrix);
        } else {
          sp.pos.addScaledVector(sp.vel, dt);
          sp.vel.y -= 14 * dt;
          const t = 1 - sp.life / sp.maxLife;
          scratchDummy.position.copy(sp.pos);
          scratchDummy.rotation.set(sp.life * 8, sp.life * 6, 0);
          scratchDummy.scale.setScalar(Math.max(0.01, t * 1.15));
          scratchDummy.updateMatrix();
          sparkMesh.setMatrixAt(i, scratchDummy.matrix);
          sparkMesh.setColorAt(i, sp.color);
        }
      }
      if (anySparkUpdated) {
        sparkMesh.instanceMatrix.needsUpdate = true;
        if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
      }

      renderer.render(scene, camera);
      scheduleNext(tick);
    };

    scheduleNext(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      envRT.dispose();
      pmrem.dispose();
      albedoMap.dispose();
      roughnessMap.dispose();
      contactShadowTex.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => m.dispose());
          } else if (mat) {
            mat.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full min-h-0 overflow-hidden bg-[#151b2b] select-none">
      {/* Isolated Full-Bleed WebGL Canvas Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* TOP BAR: Mode Switcher + Mute/Pause Controls (Zero backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 bg-[#0e131e]/92 border border-slate-700/80 rounded-xl p-1">
          <button
            type="button"
            onClick={() => handleSwitchMode('game')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'game'
                ? 'bg-[#FF6900] text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            <span>Tony Runner 3D</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('inspector')}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'inspector'
                ? 'bg-[#FF6900] text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>3D Scene Studio</span>
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {mode === 'game' && (phase === 'playing' || phase === 'paused') && (
            <button
              type="button"
              onClick={togglePause}
              aria-label={phase === 'paused' ? 'Resume game' : 'Pause game'}
              className="min-w-[38px] min-h-[38px] rounded-xl bg-[#0e131e]/92 border border-slate-700/80 text-slate-200 hover:text-white hover:border-slate-500 flex items-center justify-center cursor-pointer"
            >
              {phase === 'paused' ? (
                <Play className="w-4 h-4" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute game audio' : 'Mute game audio'}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-[#0e131e]/92 border border-slate-700/80 text-slate-200 hover:text-white hover:border-slate-500 flex items-center justify-center cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#FF6900]" />
            )}
          </button>
        </div>
      </div>

      {/* GAMEPLAY HUD (Low-occlusion perimeter readouts only, pointer-events-none) */}
      {mode === 'game' && (phase === 'playing' || phase === 'paused') && (
        <>
          <div className="pointer-events-none absolute top-16 left-3 sm:left-4 z-10 flex flex-col gap-1">
            <div className="bg-[#0e131e]/85 border border-slate-700/70 rounded-xl px-3.5 py-2">
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Score
              </div>
              <div className="font-display text-2xl font-bold text-white tabular-nums leading-tight">
                {hud.score.toLocaleString()}
              </div>
              <div className="mt-1 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-300">
                <span className="text-[#FF6900] font-semibold">
                  x{hud.combo} Combo
                </span>
                <span>{hud.speedKmh} km/h</span>
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute top-16 right-3 sm:right-4 z-10 flex flex-col items-end gap-2">
            <div className="bg-[#0e131e]/85 border border-slate-700/70 rounded-xl px-3.5 py-2 min-w-[144px]">
              <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <Shield className="w-3 h-3 text-sky-400" />
                  Hull Shields
                </span>
                <span className="font-mono tabular-nums text-white">
                  {hud.shields}/3
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 mb-2.5">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className={`h-2 rounded-sm ${
                      idx < hud.shields ? 'bg-sky-400' : 'bg-slate-800'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-1">
                <span className="inline-flex items-center gap-1">
                  <Zap className="w-3 h-3 text-[#FF6900]" />
                  Boost
                </span>
                <span className="font-mono tabular-nums text-slate-200">
                  {hud.boostCharge}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-sm bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${hud.boostCharge}%` }}
                  className="h-full bg-[#FF6900] transition-all duration-100"
                />
              </div>
            </div>
          </div>

          {/* Mobile / Touch Steer + Boost Controls (thumb zone) */}
          {phase === 'playing' && (
            <div className="md:hidden absolute bottom-4 left-3 right-3 z-20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Steer left"
                  onPointerDown={() => {
                    touchSteerRef.current.left = true;
                  }}
                  onPointerUp={() => {
                    touchSteerRef.current.left = false;
                  }}
                  onPointerLeave={() => {
                    touchSteerRef.current.left = false;
                  }}
                  onPointerCancel={() => {
                    touchSteerRef.current.left = false;
                  }}
                  className="w-14 h-14 rounded-2xl bg-[#0e131e]/90 border border-slate-600/80 active:bg-[#FF6900] text-white flex items-center justify-center"
                >
                  <ArrowLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  aria-label="Steer right"
                  onPointerDown={() => {
                    touchSteerRef.current.right = true;
                  }}
                  onPointerUp={() => {
                    touchSteerRef.current.right = false;
                  }}
                  onPointerLeave={() => {
                    touchSteerRef.current.right = false;
                  }}
                  onPointerCancel={() => {
                    touchSteerRef.current.right = false;
                  }}
                  className="w-14 h-14 rounded-2xl bg-[#0e131e]/90 border border-slate-600/80 active:bg-[#FF6900] text-white flex items-center justify-center"
                >
                  <ArrowRight className="w-6 h-6" />
                </button>
              </div>

              <button
                type="button"
                aria-label="Activate thruster boost"
                onPointerDown={() => {
                  pendingBoostRef.current = true;
                }}
                disabled={hud.boostCharge < 35}
                className="h-14 px-5 rounded-2xl bg-[#FF6900] disabled:bg-slate-800/90 disabled:text-slate-500 text-white font-display font-semibold text-sm inline-flex items-center gap-1.5"
              >
                <Zap className="w-4 h-4" />
                Boost
              </button>
            </div>
          )}
        </>
      )}

      {/* TITLE SCREEN OVERLAY (Atmospheric live 3D visible behind, zero backdrop-blur) */}
      {mode === 'game' && phase === 'title' && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-between pt-16 sm:pt-20 pb-8 px-4">
          <div className="flex flex-col items-center text-center">
            {/* Custom Geometric SVG Title Lockup */}
            <svg
              viewBox="0 0 360 72"
              className="w-[260px] sm:w-[340px] h-auto"
              role="img"
              aria-label="Tony Runner 3D"
            >
              <polygon
                points="22,12 42,12 30,58 10,58"
                fill="#FF6900"
              />
              <polygon
                points="46,12 58,12 46,58 34,58"
                fill="#38BDF8"
              />
              <text
                x="72"
                y="40"
                fill="#FFFFFF"
                fontFamily="Space Grotesk, sans-serif"
                fontWeight="700"
                fontSize="28"
                letterSpacing="2"
              >
                TONY RUNNER
              </text>
              <text
                x="74"
                y="58"
                fill="#94A3B8"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="500"
                fontSize="11"
                letterSpacing="3.5"
              >
                HYPERCORE 3D CANYON
              </text>
            </svg>
            {hud.highScore > 0 && (
              <div className="mt-1 text-xs font-mono tabular-nums text-amber-300">
                Best Run · {hud.highScore.toLocaleString()}
              </div>
            )}
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={startNewRun}
              className="min-h-[48px] px-8 py-3 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white font-display font-semibold text-base inline-flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Launch Flight
            </button>
            <p className="text-xs text-slate-300 bg-[#0e131e]/85 border border-slate-700/70 rounded-lg px-3 py-1.5 text-center">
              A/D or ←/→ Steer · Space Boost · Esc Pause
            </p>
          </div>
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {mode === 'game' && phase === 'paused' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0e14]/65 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111622] border border-slate-700/80 p-6 text-center space-y-5 shadow-2xl">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Flight Paused
              </h2>
              <p className="text-xs text-slate-400 mt-1 tabular-nums">
                Score {hud.score.toLocaleString()} · Gates {hud.gatesCleared}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="min-h-[44px] w-full rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Resume
              </button>
              <button
                type="button"
                onClick={startNewRun}
                className="min-h-[44px] w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Restart Run
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('inspector')}
                className="min-h-[42px] w-full rounded-xl border border-slate-700 hover:border-slate-500 text-slate-300 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />
                Inspect Drone in 3D Scene Studio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER OVERLAY */}
      {mode === 'game' && phase === 'gameover' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0b0e14]/72 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111622] border border-slate-700/80 p-6 text-center space-y-5 shadow-2xl">
            <div>
              <div className="text-xs font-mono uppercase tracking-widest text-red-400 mb-1">
                Shields Depleted
              </div>
              <h2 className="font-display text-2xl font-bold text-white">
                Flight Complete
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-800">
              <div>
                <div className="text-[10px] uppercase text-slate-400">Score</div>
                <div className="font-display text-lg font-bold text-white tabular-nums">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">Best</div>
                <div className="font-display text-lg font-bold text-[#FF6900] tabular-nums">
                  {hud.highScore.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-400">Gates</div>
                <div className="font-display text-lg font-bold text-sky-400 tabular-nums">
                  {hud.gatesCleared}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={startNewRun}
                className="min-h-[46px] w-full rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Fly Again
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('inspector')}
                className="min-h-[42px] w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />
                Customize Drone in 3D Studio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3D SCENE INSPECTOR: FLOATING COLLAPSIBLE BOTTOM DOCK (Toggle via H or button) */}
      {mode === 'inspector' && (
        <div className="pointer-events-none absolute bottom-4 sm:bottom-5 left-3 right-3 z-20 flex flex-col items-center">
          <div className="pointer-events-auto w-full max-w-2xl">
            <div className="flex justify-center mb-1.5">
              <button
                type="button"
                onClick={() => setDockOpen((v) => !v)}
                className="px-3 py-1 rounded-lg bg-[#0e131e]/92 border border-slate-700/80 text-xs font-medium text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#FF6900]" />
                <span>{dockOpen ? 'Hide Controls' : 'Show 3D Controls'}</span>
                {dockOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {dockOpen && (
              <div className="rounded-2xl bg-[#0e131e]/94 border border-slate-700/80 p-3.5 sm:p-4 shadow-2xl space-y-3">
                {/* Row 1: Material Swatches + Lighting Presets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                      Alloy Finish
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(Object.keys(DRONE_FINISHES) as DroneFinishId[]).map(
                        (id) => {
                          const item = DRONE_FINISHES[id];
                          const active = finishId === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                gameAudio.playClick();
                                setFinishId(id);
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-slate-800 border-[#FF6900] text-white'
                                  : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:text-white'
                              }`}
                            >
                              <span
                                style={{ backgroundColor: item.swatch }}
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                              />
                              <span>{item.label}</span>
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                      Environment Lighting
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        Object.keys(LIGHTING_PRESETS) as LightingPresetId[]
                      ).map((id) => {
                        const active = lightingId === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              gameAudio.playClick();
                              setLightingId(id);
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#FF6900] border-[#FF6900] text-white'
                                : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:text-white'
                            }`}
                          >
                            {LIGHTING_PRESETS[id].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 2: Exploded View Slider + Camera Presets + Spin */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-800">
                  <div className="sm:col-span-5 flex items-center gap-2.5">
                    <label
                      htmlFor="explode-slider"
                      className="text-[11px] font-medium text-slate-300 whitespace-nowrap"
                    >
                      Explode
                    </label>
                    <input
                      id="explode-slider"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={explodeTarget}
                      onChange={(e) => setExplodeTarget(Number(e.target.value))}
                      className="flex-1 accent-[#FF6900] cursor-pointer"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 w-9 text-right">
                      {Math.round(explodeTarget * 100)}%
                    </span>
                  </div>

                  <div className="sm:col-span-7 flex flex-wrap items-center justify-start sm:justify-end gap-1.5">
                    {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map(
                      (id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleSelectCameraPreset(id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                            cameraPresetId === id
                              ? 'bg-slate-700 border-sky-400 text-white'
                              : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:text-white'
                          }`}
                        >
                          {CAMERA_PRESETS[id].label}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => setAutoSpin((s) => !s)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                        autoSpin
                          ? 'bg-slate-800 border-[#FF6900]/70 text-[#FF6900]'
                          : 'bg-slate-900/80 border-slate-700/80 text-slate-400'
                      }`}
                    >
                      Spin {autoSpin ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
