import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  computeCelestialState,
  getRoadProximity,
  WORLD_ROAD_SEGMENTS,
} from '../core/atmosphere';
import { REGIONS } from '../core/regions';
import { RegionId, WeatherType } from '../core/types';
import { getRegionAtPosition, getTerrainHeight, WATER_LEVEL } from '../core/worldData';

export interface SimpleCollider {
  x: number;
  z: number;
  radius: number;
}

// Pre-allocated scratch objects to guarantee zero per-frame allocations
const _scratchColorA = new THREE.Color();
const _scratchColorB = new THREE.Color();
const _scratchZenith = new THREE.Color();
const _scratchHorizon = new THREE.Color();
const _scratchGround = new THREE.Color();
const _scratchSunColor = new THREE.Color();

const _skyDayZenith = new THREE.Color('#2c6ea8');
const _skyDayHorizon = new THREE.Color('#a8d8eb');
const _skySunsetZenith = new THREE.Color('#2d315c');
const _skySunsetHorizon = new THREE.Color('#e88d67');
const _skyNightZenith = new THREE.Color('#070d1c');
const _skyNightHorizon = new THREE.Color('#172742');
const _sunWarmDay = new THREE.Color('#fff1d4');
const _sunAmberDusk = new THREE.Color('#ff9d57');
const _moonCoolNight = new THREE.Color('#8eb4e6');

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createTerrainReliefTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const wave =
          Math.sin((x / size) * Math.PI * 8) * Math.cos((y / size) * Math.PI * 8) * 18 +
          Math.sin(((x + y) / size) * Math.PI * 16) * 10;
        const grain = (rand() - 0.5) * 34;
        const v = Math.max(0, Math.min(255, Math.round(128 + wave + grain)));
        img.data[idx] = v;
        img.data[idx + 1] = v;
        img.data[idx + 2] = v;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.needsUpdate = true;
  return tex;
}

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface ResonanceBurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  color: THREE.Color;
}

export class WorldScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly colliders: SimpleCollider[] = [];
  public readonly isSoftwareGl: boolean;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private baseBloomStrength = 0.36;
  private resonanceBloomBoost = 0;

  private terrainGeo!: THREE.PlaneGeometry;
  private terrainMesh!: THREE.Mesh;
  private waterMesh!: THREE.Mesh;
  private waterMaterial!: THREE.ShaderMaterial;

  private skyDomeMesh!: THREE.Mesh;
  private skyMaterial!: THREE.ShaderMaterial;
  private cloudGroup: THREE.Group = new THREE.Group();
  private skyBirdsGroup: THREE.Group = new THREE.Group();

  private ambientLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private fog!: THREE.FogExp2;
  private starPoints!: THREE.Points;

  // Dynamic landmark animation parts
  private harpStrings: THREE.Mesh[] = [];
  private coreRings: THREE.Mesh[] = [];
  private coreLeyBeams: Map<RegionId, THREE.Mesh> = new Map();
  private bellPavilionRings: THREE.Mesh[] = [];
  private beaconFlame!: THREE.Mesh;
  private orbitingCrystals: THREE.Group = new THREE.Group();
  private dunesWindSails: THREE.Group[] = [];
  private astralOrreryRings: THREE.Mesh[] = [];
  private mirageGateMesh!: THREE.Mesh;
  private starlightBridgeGroup: THREE.Group = new THREE.Group();

  // Swaying wind shader uniform shared across grass & canopies
  private readonly windUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 },
  };

  // Road lantern emissive material that lights up at dusk/night
  private roadLanternGlowMat!: THREE.MeshStandardMaterial;

  // Regional weather particle cloud following camera
  private weatherPoints!: THREE.Points;
  private weatherPositions!: Float32Array;
  private readonly weatherCount = 650;

  // Ambient fireflies / pollen / floating motes
  private ambientLifePoints!: THREE.Points;
  private ambientLifeBase!: Float32Array;

  // Pooled zero-GC Resonance note burst particles
  private readonly burstCapacity = 96;
  private burstPool: ResonanceBurstParticle[] = [];
  private burstCursor = 0;
  private burstPoints!: THREE.Points;
  private burstPosAttr!: THREE.BufferAttribute;
  private burstColAttr!: THREE.BufferAttribute;

  // Active harmonic wave intensity for Harp-Tree shimmer & world glow
  private worldResonanceEnergy = 0;

  constructor(container: HTMLElement) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#9ab8c4', 0.0022);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color('#8ecae6');

    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.3,
      980
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // WebGL context loss resilience
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    // Procedural Studio Environment Reflections (PMREM RoomEnvironment) on every device
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    const softSpriteTex = createSoftParticleTexture();

    this.setupLightingAndSky(softSpriteTex);
    this.buildContinuousTerrain();
    this.buildWaterPlane();
    this.buildAllEightLandmarks();
    this.buildRoadLanterns();
    this.buildInstancedBiomeFlora();
    this.buildSwayingMeadowGrass();
    this.buildCloudsAndSkyBirds();
    this.buildWeatherParticles(softSpriteTex);
    this.buildAmbientLife(softSpriteTex);
    this.buildResonanceBurstPool(softSpriteTex);

    if (!this.isSoftwareGl) {
      this.setupPostProcessing();
    }

    window.addEventListener('resize', this.handleResize);
  }

  private setupPostProcessing(): void {
    this.composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      this.baseBloomStrength,
      0.55,
      0.84
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
  };

  /**
   * Software-WebGL safe frame scheduler using WebGL2 fenceSync + 80ms breath on SwiftShader,
   * and native requestAnimationFrame on GPUs.
   */
  public scheduleNextFrame(cb: (now: number) => void): number {
    if (!this.isSoftwareGl) {
      return requestAnimationFrame(cb);
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          window.setTimeout(() => cb(performance.now()), 80);
        }
      };
      return window.setTimeout(poll, 5);
    }
    return window.setTimeout(() => cb(performance.now()), 80);
  }

  private setupLightingAndSky(softSpriteTex: THREE.CanvasTexture): void {
    this.ambientLight = new THREE.HemisphereLight('#d6eeff', '#4b5a4d', 0.85);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 1.55);
    this.sunLight.position.set(140, 210, -110);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.width = 1024;
      this.sunLight.shadow.mapSize.height = 1024;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 260;
      const d = 52;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cool sky rim light from opposite side for rich 3D silhouette separation
    this.rimLight = new THREE.DirectionalLight('#8ac4eb', 0.42);
    this.rimLight.position.set(-120, 90, 120);
    this.scene.add(this.rimLight);

    // Custom Atmospheric Sky Dome Shader (gradient + sun disc/halo + moon glow + harmonic aurora)
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color('#2c6ea8') },
        uHorizonColor: { value: new THREE.Color('#a8d8eb') },
        uGroundColor: { value: new THREE.Color('#475c55') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, -0.4).normalize() },
        uMoonDir: { value: new THREE.Vector3(-0.5, -0.7, 0.4).normalize() },
        uSunColor: { value: new THREE.Color('#fff2cc') },
        uAuroraIntensity: { value: 0.15 },
        uAuroraColor: { value: new THREE.Color('#69e5d6') },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uSunColor;
        uniform float uAuroraIntensity;
        uniform vec3 uAuroraColor;
        uniform float uTime;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;

          // Smooth vertical atmospheric gradient
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.58))
            : mix(uHorizonColor, uGroundColor, pow(clamp(-h, 0.0, 1.0), 0.45));

          // Warm Mie atmospheric scatter & crisp sun disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 7.0) * 0.34 + pow(sunDot, 48.0) * 0.45;
          float sunDisc = smoothstep(0.9986, 0.9995, sunDot);
          float sunAbove = smoothstep(-0.14, 0.08, uSunDir.y);
          col += uSunColor * (sunHalo + sunDisc * 1.65) * sunAbove;

          // Cool luminous moon halo & silver disc at night
          float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonHalo = pow(moonDot, 16.0) * 0.22;
          float moonDisc = smoothstep(0.9991, 0.9996, moonDot);
          float moonAbove = smoothstep(-0.08, 0.12, uMoonDir.y);
          col += vec3(0.78, 0.89, 1.0) * (moonHalo + moonDisc * 1.15) * moonAbove;

          // Subtle shimmering harmonic aurora ribbon across upper sky
          if (uAuroraIntensity > 0.01 && h > 0.08) {
            float wave = sin(dir.x * 5.0 + uTime * 0.18 + sin(dir.z * 3.5 - uTime * 0.12));
            float band = smoothstep(0.18, 0.52, h) * (1.0 - smoothstep(0.55, 0.92, h));
            float curtain = pow(max(0.0, 0.5 + 0.5 * wave), 3.0) * band;
            float shimmer = 0.72 + 0.28 * sin(dir.x * 16.0 - uTime * 0.65);
            col += uAuroraColor * curtain * shimmer * uAuroraIntensity * 0.48;
          }

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(850, 32, 20), this.skyMaterial);
    this.skyDomeMesh.frustumCulled = false;
    this.scene.add(this.skyDomeMesh);

    // Procedural twinkling star dome with soft circular sprite texture
    const starCount = 1100;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.88 + 0.1);
      const r = 770;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      // Subtle star temperature variation (gold, blue-white, warm ivory)
      const tint = Math.random();
      if (tint < 0.25) {
        starCol[i * 3] = 1.0;
        starCol[i * 3 + 1] = 0.9;
        starCol[i * 3 + 2] = 0.72;
      } else if (tint < 0.65) {
        starCol[i * 3] = 0.9;
        starCol[i * 3 + 1] = 0.95;
        starCol[i * 3 + 2] = 1.0;
      } else {
        starCol[i * 3] = 0.72;
        starCol[i * 3 + 1] = 0.88;
        starCol[i * 3 + 2] = 1.0;
      }
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 3.4,
      map: softSpriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.2,
      sizeAttenuation: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starPoints);
  }

  private buildContinuousTerrain(): void {
    const size = 920;
    const segs = 184;
    this.terrainGeo = new THREE.PlaneGeometry(size, size, segs, segs);
    this.terrainGeo.rotateX(-Math.PI / 2);

    const pos = this.terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);
    }
    this.terrainGeo.computeVertexNormals();
    this.terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const reliefTex = createTerrainReliefTexture();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    reliefTex.anisotropy = Math.min(8, maxAniso);

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      bumpMap: reliefTex,
      bumpScale: 0.24,
      roughnessMap: reliefTex,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.22,
      flatShading: true,
    });

    this.terrainMesh = new THREE.Mesh(this.terrainGeo, mat);
    this.terrainMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(this.terrainMesh);

    const zeroRestoration: Record<RegionId, number> = {
      whispering_grove: 0,
      stillwater_lake: 0,
      rain_hollow: 0,
      ember_peaks: 0,
      crystal_spires: 0,
      sound_core: 0,
      amber_dunes: 0,
      astral_observatory: 0,
    };
    this.refreshTerrainColors(zeroRestoration);
  }

  /**
   * Updates regional vertex colors in-place whenever restoration % changes.
   */
  public refreshTerrainColors(restorationByRegion: Record<RegionId, number>): void {
    const pos = this.terrainGeo.attributes.position as THREE.BufferAttribute;
    const colAttr = this.terrainGeo.attributes.color as THREE.BufferAttribute;
    const pathTint = new THREE.Color('#cdb994');

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const regionId = getRegionAtPosition(x, z);
      const reg = REGIONS[regionId];
      const rest01 = (restorationByRegion[regionId] ?? 0) / 100;

      _scratchColorA.set(reg.palette.mutedGround);
      _scratchColorB.set(reg.palette.restoredGround);
      // Keep even 0%-restored lands atmospherically tinted (warm quiet sage/slate) so they never wash out grey
      const effectiveBlend = 0.36 + rest01 * 0.64;
      _scratchColorA.lerp(_scratchColorB, effectiveBlend);

      // Subtle micro-variation so large meadows look painterly and organic
      const patch = Math.sin(x * 0.08) * Math.cos(z * 0.08) * 0.055;
      _scratchColorA.offsetHSL(patch * 0.15, patch * 0.35, -0.06 + patch * 0.55);

      if (y > 10) {
        _scratchColorB.set(reg.palette.restoredAccent);
        _scratchColorA.lerp(_scratchColorB, Math.min(0.28, (y - 10) * 0.018));
      } else if (y < WATER_LEVEL + 0.45) {
        _scratchColorB.set('#46686e');
        _scratchColorA.lerp(_scratchColorB, 0.52);
      }

      const roadW = getRoadProximity(x, z, 5.5);
      if (roadW > 0.05) {
        _scratchColorA.lerp(pathTint, roadW * 0.52);
      }

      colAttr.setXYZ(i, _scratchColorA.r, _scratchColorA.g, _scratchColorA.b);
    }
    colAttr.needsUpdate = true;
  }

  private buildWaterPlane(): void {
    const waterGeo = new THREE.PlaneGeometry(920, 920, 48, 48);
    waterGeo.rotateX(-Math.PI / 2);

    this.waterMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#1c4e61') },
        uShallowColor: { value: new THREE.Color('#4eb4b8') },
        uSkyColor: { value: new THREE.Color('#a8d8eb') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, -0.4).normalize() },
        uSunColor: { value: new THREE.Color('#fff2cc') },
        uFogColor: { value: new THREE.Color('#9ab8c4') },
        uFogDensity: { value: 0.0022 },
        uRippleOrigin: { value: new THREE.Vector2(-135, -145) },
        uRippleAge: { value: 10.0 },
        uRippleColor: { value: new THREE.Color('#7ee8e2') },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          float wave = sin(p.x * 0.14 + uTime * 1.1) * 0.05 + cos(p.z * 0.12 - uTime * 0.85) * 0.05;
          p.y += wave;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec2 uRippleOrigin;
        uniform float uRippleAge;
        uniform vec3 uRippleColor;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          // Analytic gentle wave normal perturbation
          float nx = cos(p.x * 0.28 + uTime * 1.35) * 0.08 + sin((p.x + p.y) * 0.19 - uTime * 0.9) * 0.05;
          float nz = sin(p.y * 0.26 - uTime * 1.15) * 0.08 + cos((p.x - p.y) * 0.21 + uTime * 0.8) * 0.05;
          vec3 N = normalize(vec3(nx, 1.0, nz));
          vec3 V = normalize(cameraPosition - vWorldPos);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          float shimmerPattern = 0.5 + 0.5 * sin(p.x * 0.45 + uTime * 1.2) * cos(p.y * 0.42 - uTime * 1.0);
          vec3 baseCol = mix(uDeepColor, uShallowColor, 0.35 + shimmerPattern * 0.28);
          vec3 col = mix(baseCol, uSkyColor, clamp(fresnel * 0.72 + 0.12, 0.0, 0.88));

          // Sun specular sparkle on ripples
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 68.0) * smoothstep(-0.08, 0.18, uSunDir.y);
          col += uSunColor * spec * 1.1;

          // Audio-reactive expanding ring across water surface
          if (uRippleAge < 3.0) {
            float d = length(p - uRippleOrigin);
            float radius = uRippleAge * 16.0;
            float ring = exp(-pow(abs(d - radius) * 0.65, 2.0)) * (1.0 - uRippleAge / 3.0);
            col += uRippleColor * ring * 0.85;
          }

          // Exponential horizon fog continuity
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, 0.86);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    this.waterMesh.position.y = WATER_LEVEL;
    this.scene.add(this.waterMesh);
  }

  private addCollider(x: number, z: number, radius: number): void {
    this.colliders.push({ x, z, radius });
  }

  private buildAllEightLandmarks(): void {
    const cast = !this.isSoftwareGl;

    // 1. WHISPERING GROVE — The Canopy Harp-Tree (-145, -162)
    {
      const gx = -145;
      const gz = -162;
      const gy = getTerrainHeight(gx, gz);
      const group = new THREE.Group();
      group.position.set(gx, gy, gz);

      const barkMat = new THREE.MeshStandardMaterial({
        color: '#5c4536',
        roughness: 0.88,
        metalness: 0.02,
        flatShading: true,
      });
      const rootRing = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 10.5, 2.6, 10), barkMat);
      rootRing.position.y = 1.0;
      rootRing.castShadow = cast;
      rootRing.receiveShadow = cast;
      group.add(rootRing);

      const leftTrunk = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 44, 8), barkMat);
      leftTrunk.position.set(-5.5, 21, 0);
      leftTrunk.rotation.z = -0.18;
      leftTrunk.castShadow = cast;
      group.add(leftTrunk);

      const rightTrunk = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 44, 8), barkMat);
      rightTrunk.position.set(5.5, 21, 0);
      rightTrunk.rotation.z = 0.18;
      rightTrunk.castShadow = cast;
      group.add(rightTrunk);

      const crownArch = new THREE.Mesh(
        new THREE.TorusGeometry(9.2, 1.5, 7, 18, Math.PI),
        barkMat
      );
      crownArch.position.set(0, 41, 0);
      crownArch.castShadow = cast;
      group.add(crownArch);

      // Golden Harp Light-Strings (audio-reactive glow!)
      for (let s = -3; s <= 3; s++) {
        const stringMat = new THREE.MeshStandardMaterial({
          color: '#ffe591',
          emissive: '#ffcf5c',
          emissiveIntensity: 0.9,
          roughness: 0.2,
          metalness: 0.5,
        });
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 34, 6), stringMat);
        str.position.set(s * 1.9, 24, 0);
        group.add(str);
        this.harpStrings.push(str);
      }

      // Lush multi-tone canopy blossoms
      const leafMat = new THREE.MeshStandardMaterial({
        color: '#5ba85a',
        emissive: '#2f5222',
        emissiveIntensity: 0.18,
        roughness: 0.78,
        flatShading: true,
      });
      const blossomMat = new THREE.MeshStandardMaterial({
        color: '#f2c15a',
        emissive: '#b87d1a',
        emissiveIntensity: 0.35,
        roughness: 0.6,
        flatShading: true,
      });
      const crownPositions: Array<[number, number, number, number, boolean]> = [
        [-11.5, 44, 0, 10.5, false],
        [11.5, 44, 0, 10.5, false],
        [0, 51, -2, 12.5, false],
        [0, 47, 6.5, 9.2, false],
        [-7, 47, 5, 5.2, true],
        [7.5, 48, -4, 5.5, true],
      ];
      for (const [cx, cy, cz, cr, isBlossom] of crownPositions) {
        const fol = new THREE.Mesh(
          new THREE.IcosahedronGeometry(cr, 1),
          isBlossom ? blossomMat : leafMat
        );
        fol.position.set(cx, cy, cz);
        fol.castShadow = cast;
        group.add(fol);
      }

      this.scene.add(group);
      this.addCollider(gx - 5, gz, 3.8);
      this.addCollider(gx + 5, gz, 3.8);
    }

    // 2. STILLWATER LAKE — The Bell-Glass Pavilion (-235, 55)
    {
      const lx = -235;
      const lz = 55;
      const ly = getTerrainHeight(lx, lz);
      const group = new THREE.Group();
      group.position.set(lx, ly, lz);

      const jadeMat = new THREE.MeshPhysicalMaterial({
        color: '#4fc4be',
        roughness: 0.16,
        metalness: 0.18,
        clearcoat: 0.8,
        flatShading: true,
      });
      const pillarMat = new THREE.MeshStandardMaterial({ color: '#ddeae8', roughness: 0.48 });

      const base = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10, 2.2, 8), pillarMat);
      base.position.y = 1.1;
      base.receiveShadow = cast;
      group.add(base);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 44, 8), pillarMat);
      mast.position.y = 23;
      mast.castShadow = cast;
      group.add(mast);

      for (let tier = 0; tier < 3; tier++) {
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(9.5 - tier * 2.3, 4.5, 8),
          jadeMat
        );
        roof.position.y = 14 + tier * 11;
        roof.castShadow = cast;
        group.add(roof);

        const bellRing = new THREE.Mesh(
          new THREE.TorusGeometry(6.5 - tier * 1.4, 0.34, 10, 28),
          new THREE.MeshStandardMaterial({
            color: '#9cf7f2',
            emissive: '#60e6df',
            emissiveIntensity: 0.85,
            metalness: 0.5,
            roughness: 0.2,
          })
        );
        bellRing.rotation.x = Math.PI / 2;
        bellRing.position.y = 11.5 + tier * 11;
        group.add(bellRing);
        this.bellPavilionRings.push(bellRing);
      }

      this.scene.add(group);
      this.addCollider(lx, lz, 4.2);
    }

    // 3. RAIN HOLLOW — The Weeping Aqueduct (162, -188)
    {
      const rx = 162;
      const rz = -188;
      const ry = getTerrainHeight(rx, rz);
      const group = new THREE.Group();
      group.position.set(rx, ry, rz);
      group.rotation.y = -0.45;

      const stoneMat = new THREE.MeshStandardMaterial({
        color: '#526887',
        roughness: 0.72,
        metalness: 0.08,
        flatShading: true,
      });

      for (const px of [-16, 0, 16]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(4.4, 46, 4.8), stoneMat);
        col.position.set(px, 23, 0);
        col.castShadow = cast;
        group.add(col);
      }
      const topSpan = new THREE.Mesh(new THREE.BoxGeometry(40, 4.5, 5.6), stoneMat);
      topSpan.position.set(0, 47, 0);
      topSpan.castShadow = cast;
      group.add(topSpan);

      const curtainMat = new THREE.MeshBasicMaterial({
        color: '#a3cbf5',
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (const cx of [-8, 8]) {
        const curtain = new THREE.Mesh(new THREE.PlaneGeometry(11, 44), curtainMat);
        curtain.position.set(cx, 22, 0);
        group.add(curtain);
      }

      this.scene.add(group);
      this.addCollider(rx, rz, 3.2);
    }

    // 4. EMBER PEAKS — The Great Beacon Forge-Spire (-115, 268)
    {
      const ex = -115;
      const ez = 268;
      const ey = getTerrainHeight(ex, ez);
      const group = new THREE.Group();
      group.position.set(ex, ey, ez);

      const basaltMat = new THREE.MeshStandardMaterial({
        color: '#6b3f32',
        roughness: 0.84,
        flatShading: true,
      });
      const brassMat = new THREE.MeshStandardMaterial({
        color: '#e09d48',
        metalness: 0.82,
        roughness: 0.24,
      });

      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 8.5, 54, 8), basaltMat);
      tower.position.y = 27;
      tower.castShadow = cast;
      group.add(tower);

      const brazierBowl = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 4.0, 5.5, 8), brassMat);
      brazierBowl.position.y = 55;
      group.add(brazierBowl);

      this.beaconFlame = new THREE.Mesh(
        new THREE.OctahedronGeometry(4.8, 1),
        new THREE.MeshStandardMaterial({
          color: '#ffae42',
          emissive: '#ff7b24',
          emissiveIntensity: 1.5,
          roughness: 0.2,
        })
      );
      this.beaconFlame.position.y = 61;
      this.beaconFlame.scale.set(0.6, 0.9, 0.6);
      group.add(this.beaconFlame);

      this.scene.add(group);
      this.addCollider(ex, ez, 8.2);
    }

    // 5. CRYSTAL SPIRES — The Grand Prism Monolith (238, 134)
    {
      const cx = 238;
      const cz = 134;
      const cy = getTerrainHeight(cx, cz);
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const crystalMat = new THREE.MeshPhysicalMaterial({
        color: '#72f0e6',
        emissive: '#22757a',
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.15,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.88,
        flatShading: true,
      });

      const spires = [
        [0, 30, 0, 3.8, 60, 0, 0],
        [-6, 20, 4, 2.5, 40, 0.12, -0.18],
        [6, 22, -3, 2.6, 44, -0.1, 0.16],
        [2, 16, 6, 2.1, 32, 0.2, 0.08],
      ];
      for (const [sx, sy, sz, sr, sh, rx, rz] of spires) {
        const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.4, sr, sh, 6), crystalMat);
        needle.position.set(sx, sy, sz);
        needle.rotation.set(rx, 0, rz);
        needle.castShadow = cast;
        group.add(needle);
      }

      this.orbitingCrystals.position.set(0, 38, 0);
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), crystalMat);
        shard.position.set(Math.cos(ang) * 11, Math.sin(ang * 2) * 2.5, Math.sin(ang) * 11);
        this.orbitingCrystals.add(shard);
      }
      group.add(this.orbitingCrystals);

      this.scene.add(group);
      this.addCollider(cx, cz, 6.2);
    }

    // 6. THE SOUND CORE — The Gyro-Astrolabe Sanctuary (0, 20)
    {
      const sx = 0;
      const sz = 20;
      const sy = getTerrainHeight(sx, sz);
      const group = new THREE.Group();
      group.position.set(sx, sy, sz);

      const daisMat = new THREE.MeshStandardMaterial({
        color: '#dfd6c3',
        roughness: 0.52,
        metalness: 0.1,
        flatShading: true,
      });
      const dais = new THREE.Mesh(new THREE.CylinderGeometry(28, 31, 1.4, 24), daisMat);
      dais.position.y = 0.4;
      dais.receiveShadow = cast;
      group.add(dais);

      for (let i = 0; i < 6; i++) {
        if (i === 4) continue; // Leave south causeway open
        const ang = (i / 6) * Math.PI * 2;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 18, 8), daisMat);
        pillar.position.set(Math.cos(ang) * 25, 9, Math.sin(ang) * 25);
        pillar.castShadow = cast;
        group.add(pillar);
      }

      const ringColors = ['#ffd166', '#7ee8e2', '#f5a962'];
      const radii = [18, 24, 30];
      for (let r = 0; r < 3; r++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radii[r], 0.7, 12, 56),
          new THREE.MeshStandardMaterial({
            color: ringColors[r],
            emissive: ringColors[r],
            emissiveIntensity: 0.72,
            metalness: 0.85,
            roughness: 0.2,
          })
        );
        ring.position.y = 38;
        ring.rotation.set(r * 0.6, r * 0.8, 0);
        group.add(ring);
        this.coreRings.push(ring);
      }

      this.scene.add(group);

      const outerIds: RegionId[] = [
        'whispering_grove',
        'stillwater_lake',
        'rain_hollow',
        'ember_peaks',
        'crystal_spires',
      ];
      for (const regId of outerIds) {
        const reg = REGIONS[regId];
        const start = new THREE.Vector3(reg.center.x, 38, reg.center.z);
        const end = new THREE.Vector3(0, 45, 20);
        const dist = start.distanceTo(end);
        const beamGeo = new THREE.CylinderGeometry(0.42, 0.42, dist, 6);
        beamGeo.rotateX(Math.PI / 2);
        const beamMat = new THREE.MeshBasicMaterial({
          color: reg.palette.landmarkColor,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.copy(start).lerp(end, 0.5);
        beam.lookAt(end);
        beam.visible = false;
        this.scene.add(beam);
        this.coreLeyBeams.set(regId, beam);
      }
    }

    // 7. THE AMBER DUNES — The Sunken Hourglass Obelisk (356, -42) + Mirage Sand-Veil Gate
    {
      const dx = 356;
      const dz = -42;
      const dy = getTerrainHeight(dx, dz);
      const group = new THREE.Group();
      group.position.set(dx, dy, dz);

      const obsidianMat = new THREE.MeshStandardMaterial({
        color: '#342d28',
        roughness: 0.28,
        metalness: 0.65,
        flatShading: true,
      });
      const amberMat = new THREE.MeshStandardMaterial({
        color: '#ffbe55',
        emissive: '#ff9626',
        emissiveIntensity: 1.25,
        roughness: 0.15,
      });

      const lowerCone = new THREE.Mesh(new THREE.ConeGeometry(8, 28, 6), obsidianMat);
      lowerCone.position.y = 14;
      group.add(lowerCone);

      const upperCone = new THREE.Mesh(new THREE.ConeGeometry(8, 28, 6), obsidianMat);
      upperCone.rotation.x = Math.PI;
      upperCone.position.y = 42;
      group.add(upperCone);

      const amberCore = new THREE.Mesh(new THREE.OctahedronGeometry(3.6, 0), amberMat);
      amberCore.position.y = 28;
      group.add(amberCore);

      for (let i = 0; i < 2; i++) {
        const sailGroup = new THREE.Group();
        sailGroup.position.set(i === 0 ? -13 : 13, 12, 6);
        const sailMat = new THREE.MeshStandardMaterial({
          color: '#f5be6b',
          side: THREE.DoubleSide,
          roughness: 0.55,
        });
        for (let b = 0; b < 4; b++) {
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.6), sailMat);
          blade.rotation.z = (b / 4) * Math.PI * 2;
          blade.position.set(
            Math.cos(blade.rotation.z) * 2.4,
            Math.sin(blade.rotation.z) * 2.4,
            0
          );
          sailGroup.add(blade);
        }
        group.add(sailGroup);
        this.dunesWindSails.push(sailGroup);
      }

      group.rotation.z = 0.08;
      this.scene.add(group);
      this.addCollider(dx, dz, 6.8);

      const gateY = getTerrainHeight(248, -45);
      this.mirageGateMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(48, 26),
        new THREE.MeshBasicMaterial({
          color: '#f2c179',
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.mirageGateMesh.rotation.y = Math.PI / 2;
      this.mirageGateMesh.position.set(248, gateY + 12, -45);
      this.scene.add(this.mirageGateMesh);
    }

    // 8. THE ASTRAL OBSERVATORY — The Celestial Orrery Dome (134, 356) + Starlight Bridge
    {
      const ax = 134;
      const az = 356;
      const ay = getTerrainHeight(ax, az);
      const group = new THREE.Group();
      group.position.set(ax, ay, az);

      const silverMat = new THREE.MeshStandardMaterial({
        color: '#cddfff',
        metalness: 0.85,
        roughness: 0.2,
      });

      for (let rib = 0; rib < 6; rib++) {
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(20, 0.45, 8, 32, Math.PI),
          silverMat
        );
        arch.rotation.y = (rib / 6) * Math.PI;
        arch.position.y = 14;
        group.add(arch);
      }

      for (let r = 0; r < 2; r++) {
        const orrery = new THREE.Mesh(
          new THREE.TorusGeometry(10 + r * 4.5, 0.36, 8, 36),
          new THREE.MeshStandardMaterial({
            color: r === 0 ? '#e3f0ff' : '#ffd984',
            emissive: r === 0 ? '#9dc4ff' : '#ffbf47',
            emissiveIntensity: 0.95,
            metalness: 0.5,
            roughness: 0.2,
          })
        );
        orrery.position.y = 26;
        orrery.rotation.x = 0.5 + r * 0.6;
        group.add(orrery);
        this.astralOrreryRings.push(orrery);
      }

      this.scene.add(group);

      for (let step = 0; step < 7; step++) {
        const t = step / 6;
        const bx = 92 + t * 26;
        const bz = 242 + t * 54;
        const by = getTerrainHeight(bx, bz) + 0.25;
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(3.8, 3.8, 0.45, 6),
          new THREE.MeshStandardMaterial({
            color: '#b8d8ff',
            emissive: '#80b4ff',
            emissiveIntensity: 0.9,
            transparent: true,
            opacity: 0.78,
          })
        );
        pad.position.set(bx, by, bz);
        this.starlightBridgeGroup.add(pad);
      }
      this.starlightBridgeGroup.visible = false;
      this.scene.add(this.starlightBridgeGroup);
    }
  }

  /**
   * Places carved stone way-lanterns along the radiating ancient footpaths.
   * Their amber cores softly ignite at dusk and glow warmly through starlit night.
   */
  private buildRoadLanterns(): void {
    const postGeo = new THREE.CylinderGeometry(0.11, 0.18, 2.3, 6);
    const capGeo = new THREE.ConeGeometry(0.42, 0.36, 6);
    const orbGeo = new THREE.OctahedronGeometry(0.2, 0);

    const postMat = new THREE.MeshStandardMaterial({
      color: '#7c786e',
      roughness: 0.84,
      flatShading: true,
    });
    this.roadLanternGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffd98a',
      emissive: '#ffae38',
      emissiveIntensity: 0.6,
      roughness: 0.2,
    });

    const placements: Array<{ x: number; y: number; z: number }> = [];
    for (const seg of WORLD_ROAD_SEGMENTS) {
      const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
      const count = Math.max(2, Math.floor(len / 44));
      const perpX = -(seg.bz - seg.az) / len;
      const perpZ = (seg.bx - seg.ax) / len;

      for (let i = 1; i < count; i++) {
        const t = i / count;
        const side = i % 2 === 0 ? 1 : -1;
        const lx = seg.ax + (seg.bx - seg.ax) * t + perpX * side * 5.6;
        const lz = seg.az + (seg.bz - seg.az) * t + perpZ * side * 5.6;
        const ly = getTerrainHeight(lx, lz);
        if (ly < WATER_LEVEL + 0.35) continue;
        placements.push({ x: lx, y: ly, z: lz });
      }
    }

    const posts = new THREE.InstancedMesh(postGeo, postMat, placements.length);
    const caps = new THREE.InstancedMesh(capGeo, postMat, placements.length);
    const orbs = new THREE.InstancedMesh(orbGeo, this.roadLanternGlowMat, placements.length);
    const dummy = new THREE.Object3D();

    placements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 1.15, p.z);
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 2.55, p.z);
      dummy.updateMatrix();
      caps.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 2.25, p.z);
      dummy.updateMatrix();
      orbs.setMatrixAt(idx, dummy.matrix);
    });

    posts.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    orbs.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    caps.computeBoundingSphere();
    orbs.computeBoundingSphere();

    this.scene.add(posts, caps, orbs);
  }

  private injectWindSway(mat: THREE.MeshStandardMaterial, amplitude: number): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.windUniforms.uTime;
      shader.uniforms.uWindStrength = this.windUniforms.uWindStrength;
      shader.vertexShader =
        `uniform float uTime;\nuniform float uWindStrength;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayH = max(0.0, position.y);
        vec4 instWorld = vec4(0.0);
        #ifdef USE_INSTANCING
          instWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float phase = uTime * 1.65 + instWorld.x * 0.14 + instWorld.z * 0.14;
        transformed.x += sin(phase) * ${amplitude.toFixed(3)} * swayH * uWindStrength;
        transformed.z += cos(phase * 0.82) * ${(amplitude * 0.7).toFixed(3)} * swayH * uWindStrength;
        `
      );
    };
  }

  /**
   * Populates multi-tier trees, crystal clusters, and monolith rocks across all 8 biomes
   * using InstancedMesh batches with subtle wind sway and per-instance tinting.
   */
  private buildInstancedBiomeFlora(): void {
    const dummy = new THREE.Object3D();
    const cast = !this.isSoftwareGl;

    // Batch 1: Multi-tier Woodland & Valley Trees (210 instances)
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.56, 3.8, 6);
    const crownLowerGeo = new THREE.IcosahedronGeometry(2.45, 0);
    const crownUpperGeo = new THREE.IcosahedronGeometry(1.65, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#5f4636',
      roughness: 0.9,
      flatShading: true,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#5ca35d',
      roughness: 0.78,
      flatShading: true,
    });
    this.injectWindSway(crownMat, 0.045);

    const count = 210;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crownsLower = new THREE.InstancedMesh(crownLowerGeo, crownMat, count);
    const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, count);
    trunks.castShadow = cast;
    crownsLower.castShadow = cast;
    crownsUpper.castShadow = cast;

    let placed = 0;
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let guard = 0;
    while (placed < count && guard < 2200) {
      guard++;
      const x = (rand() - 0.5) * 760;
      const z = (rand() - 0.5) * 760;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.85) continue;
      if (getRoadProximity(x, z, 6.2) > 0.1) continue;
      const reg = getRegionAtPosition(x, z);
      if (reg === 'sound_core' && Math.hypot(x, z - 20) < 55) continue;
      if (reg === 'amber_dunes') continue;
      // Keep Whispering Grove spawn vista clean toward the Harp-Tree
      if (Math.hypot(x + 105, z + 128) < 16) continue;

      const scale = 0.8 + rand() * 1.05;
      const rotY = rand() * Math.PI * 2;
      dummy.position.set(x, y + 1.8 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + 4.1 * scale, z);
      dummy.scale.set(scale * 1.05, scale * 0.92, scale * 1.05);
      dummy.updateMatrix();
      crownsLower.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x + Math.cos(rotY) * 0.45, y + 5.7 * scale, z + Math.sin(rotY) * 0.45);
      dummy.scale.set(scale * 0.92, scale * 0.95, scale * 0.92);
      dummy.updateMatrix();
      crownsUpper.setMatrixAt(placed, dummy.matrix);

      const c = _scratchColorA.set(REGIONS[reg].palette.restoredGround);
      c.offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.08);
      crownsLower.setColorAt(placed, c);
      _scratchColorB.copy(c).offsetHSL(0.015, 0.06, 0.07);
      crownsUpper.setColorAt(placed, _scratchColorB);
      placed++;
    }
    trunks.count = placed;
    crownsLower.count = placed;
    crownsUpper.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crownsLower.instanceMatrix.needsUpdate = true;
    crownsUpper.instanceMatrix.needsUpdate = true;
    if (crownsLower.instanceColor) crownsLower.instanceColor.needsUpdate = true;
    if (crownsUpper.instanceColor) crownsUpper.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crownsLower.computeBoundingSphere();
    crownsUpper.computeBoundingSphere();
    this.scene.add(trunks, crownsLower, crownsUpper);

    // Batch 2: Accent Stones, Crystals & Sandstone Pillars (200 instances)
    const rockGeo = new THREE.OctahedronGeometry(1.5, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      roughness: 0.62,
      metalness: 0.12,
      flatShading: true,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 200);
    let rPlaced = 0;
    guard = 0;
    while (rPlaced < 200 && guard < 1800) {
      guard++;
      const x = (rand() - 0.5) * 800;
      const z = (rand() - 0.5) * 800;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;
      if (getRoadProximity(x, z, 6.0) > 0.12) continue;
      const reg = getRegionAtPosition(x, z);
      if (Math.hypot(x, z - 20) < 42) continue;

      const tall =
        reg === 'crystal_spires' || reg === 'ember_peaks'
          ? 2.4 + rand() * 2.4
          : 0.8 + rand() * 1.15;
      const wide = 0.7 + rand() * 0.95;
      dummy.position.set(x, y + tall * 0.5, z);
      dummy.scale.set(wide, tall, wide);
      dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI, (rand() - 0.5) * 0.25);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced, dummy.matrix);

      _scratchColorA
        .set(REGIONS[reg].palette.restoredAccent)
        .lerp(_scratchColorB.set('#6e757c'), 0.42);
      rocks.setColorAt(rPlaced, _scratchColorA);
      rPlaced++;
    }
    rocks.count = rPlaced;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.computeBoundingSphere();
    this.scene.add(rocks);
  }

  /**
   * Instanced wind-swept multi-blade grass clusters and regional wildflower blooms across the meadows.
   */
  private buildSwayingMeadowGrass(): void {
    // Build a graceful 3-blade fanning grass tuft (low-profile, slender, organic)
    const verts: number[] = [];
    const normals: number[] = [];
    const bladeAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    for (let b = 0; b < bladeAngles.length; b++) {
      const ang = bladeAngles[b];
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const px = -sa;
      const pz = ca;
      const w = 0.095;
      const h = 0.54 + (b % 2) * 0.14;
      const lean = 0.18;
      // Base left, base right, tip leaning outward
      const x0 = ca * 0.05 - px * w;
      const z0 = sa * 0.05 - pz * w;
      const x1 = ca * 0.05 + px * w;
      const z1 = sa * 0.05 + pz * w;
      const xt = ca * (0.05 + lean);
      const zt = sa * (0.05 + lean);
      verts.push(x0, 0, z0, x1, 0, z1, xt, h, zt);
      normals.push(0, 1, 0, 0, 1, 0, ca * 0.3, 0.95, sa * 0.3);
    }
    const tuftGeo = new THREE.BufferGeometry();
    tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    tuftGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));

    const tuftMat = new THREE.MeshStandardMaterial({
      color: '#7da86b',
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    this.injectWindSway(tuftMat, 0.26);

    const flowerGeo = new THREE.DodecahedronGeometry(0.11, 0);
    flowerGeo.translate(0, 0.56, 0);
    const flowerMat = new THREE.MeshStandardMaterial({
      color: '#ffe184',
      emissive: '#b57f1b',
      emissiveIntensity: 0.28,
      roughness: 0.62,
      envMapIntensity: 0.3,
      flatShading: true,
    });
    this.injectWindSway(flowerMat, 0.26);

    const grassCount = 920;
    const flowerCount = 220;
    const grassMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, grassCount);
    const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    const dummy = new THREE.Object3D();

    let seed = 8821;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const focusHubs: Array<[number, number, number]> = [
      [-118, -138, 74], // Whispering Grove
      [-172, 48, 56], // Stillwater Lake shore
      [0, -56, 52], // Crossroads
      [148, -172, 54], // Rain Hollow lilies
      [212, 122, 48], // Crystal meadow
    ];

    let gPlaced = 0;
    let fPlaced = 0;
    let guard = 0;
    while (gPlaced < grassCount && guard < 4800) {
      guard++;
      const hub = focusHubs[guard % focusHubs.length];
      const ang = rand() * Math.PI * 2;
      const rad = Math.sqrt(rand()) * hub[2];
      const x = hub[0] + Math.cos(ang) * rad;
      const z = hub[1] + Math.sin(ang) * rad;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.35) continue;
      if (getRoadProximity(x, z, 4.4) > 0.22) continue;

      const reg = getRegionAtPosition(x, z);
      const scale = 0.72 + rand() * 0.65;
      dummy.position.set(x, y - 0.03, z);
      dummy.scale.set(scale, scale * (0.78 + rand() * 0.42), scale);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(gPlaced, dummy.matrix);

      _scratchColorA.set(REGIONS[reg].palette.restoredGround);
      _scratchColorA.offsetHSL((rand() - 0.5) * 0.04, -0.05, -0.02 + rand() * 0.08);
      grassMesh.setColorAt(gPlaced, _scratchColorA);
      gPlaced++;

      if (fPlaced < flowerCount && rand() < 0.26) {
        flowerMesh.setMatrixAt(fPlaced, dummy.matrix);
        _scratchColorB.set(REGIONS[reg].palette.restoredAccent);
        flowerMesh.setColorAt(fPlaced, _scratchColorB);
        fPlaced++;
      }
    }

    grassMesh.count = gPlaced;
    flowerMesh.count = fPlaced;
    grassMesh.instanceMatrix.needsUpdate = true;
    flowerMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
    grassMesh.computeBoundingSphere();
    flowerMesh.computeBoundingSphere();
    this.scene.add(grassMesh, flowerMesh);
  }

  /**
   * Builds soft high-altitude stylized clouds and soaring sky-birds circling the landmarks.
   */
  private buildCloudsAndSkyBirds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.72,
      flatShading: true,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);

    let seed = 319;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let c = 0; c < 22; c++) {
      const cluster = new THREE.Group();
      const angle = (c / 22) * Math.PI * 2 + rand() * 0.25;
      const dist = 120 + rand() * 340;
      cluster.position.set(
        Math.cos(angle) * dist,
        92 + rand() * 48,
        Math.sin(angle) * dist
      );
      cluster.userData = {
        driftSpeed: 1.4 + rand() * 2.2,
        baseY: cluster.position.y,
      };

      const puffs = 3 + Math.floor(rand() * 3);
      for (let p = 0; p < puffs; p++) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        const sx = 12 + rand() * 16;
        const sy = 4.5 + rand() * 4.5;
        const sz = 9 + rand() * 12;
        puff.scale.set(sx, sy, sz);
        puff.position.set((p - 1.5) * 11, (rand() - 0.5) * 3, (rand() - 0.5) * 8);
        cluster.add(puff);
      }
      this.cloudGroup.add(cluster);
    }
    this.scene.add(this.cloudGroup);

    // Stylized harmonic sky-birds gliding in wide circles above Whispering Grove & Sound Core
    const wingGeo = new THREE.PlaneGeometry(1.15, 0.42);
    const birdMat = new THREE.MeshBasicMaterial({
      color: '#fff6de',
      side: THREE.DoubleSide,
    });
    const birdCenters: Array<[number, number, number, number]> = [
      [-145, 58, -162, 24],
      [-145, 62, -162, 31],
      [-145, 54, -162, 19],
      [0, 68, 20, 38],
      [0, 74, 20, 44],
      [-235, 48, 55, 28],
    ];
    birdCenters.forEach(([cx, cy, cz, rad], idx) => {
      const bird = new THREE.Group();
      const leftWing = new THREE.Mesh(wingGeo, birdMat);
      leftWing.position.x = -0.55;
      const rightWing = new THREE.Mesh(wingGeo, birdMat);
      rightWing.position.x = 0.55;
      bird.add(leftWing, rightWing);
      bird.userData = { cx, cy, cz, rad, phase: idx * 1.35, speed: 0.22 + (idx % 3) * 0.05 };
      this.skyBirdsGroup.add(bird);
    });
    this.scene.add(this.skyBirdsGroup);
  }

  private buildWeatherParticles(softSpriteTex: THREE.CanvasTexture): void {
    this.weatherPositions = new Float32Array(this.weatherCount * 3);
    for (let i = 0; i < this.weatherCount; i++) {
      this.weatherPositions[i * 3] = (Math.random() - 0.5) * 90;
      this.weatherPositions[i * 3 + 1] = Math.random() * 34;
      this.weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.weatherPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#cfe8ff',
      size: 0.52,
      map: softSpriteTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.weatherPoints = new THREE.Points(geo, mat);
    this.scene.add(this.weatherPoints);
  }

  private buildAmbientLife(softSpriteTex: THREE.CanvasTexture): void {
    const count = 300;
    const pos = new Float32Array(count * 3);
    this.ambientLifeBase = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 760;
      const z = (Math.random() - 0.5) * 760;
      const y = Math.max(WATER_LEVEL + 1.2, getTerrainHeight(x, z) + 1.3 + Math.random() * 4.8);
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      this.ambientLifeBase[i * 3] = x;
      this.ambientLifeBase[i * 3 + 1] = y;
      this.ambientLifeBase[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#ffe999',
      size: 0.9,
      map: softSpriteTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ambientLifePoints = new THREE.Points(geo, mat);
    this.scene.add(this.ambientLifePoints);
  }

  private buildResonanceBurstPool(softSpriteTex: THREE.CanvasTexture): void {
    const posArr = new Float32Array(this.burstCapacity * 3);
    const colArr = new Float32Array(this.burstCapacity * 3);
    for (let i = 0; i < this.burstCapacity; i++) {
      posArr[i * 3 + 1] = -9999;
      this.burstPool.push({
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 10,
        life: 1,
        color: new THREE.Color('#ffd166'),
      });
    }
    const geo = new THREE.BufferGeometry();
    this.burstPosAttr = new THREE.BufferAttribute(posArr, 3);
    this.burstColAttr = new THREE.BufferAttribute(colArr, 3);
    geo.setAttribute('position', this.burstPosAttr);
    geo.setAttribute('color', this.burstColAttr);
    const mat = new THREE.PointsMaterial({
      size: 0.44,
      map: softSpriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.burstPoints = new THREE.Points(geo, mat);
    this.burstPoints.frustumCulled = false;
    this.scene.add(this.burstPoints);
  }

  /**
   * Emits a pooled audio-reactive burst of glowing musical motes, water wave ripple,
   * Harp-Tree resonance shimmer, and subtle bloom swell when a note or melody is played.
   */
  public triggerWorldResonance(
    origin: THREE.Vector3,
    colorHex: string,
    intensity: number = 1.0
  ): void {
    this.worldResonanceEnergy = Math.min(1.5, this.worldResonanceEnergy + 0.55 * intensity);
    this.resonanceBloomBoost = Math.min(0.45, this.resonanceBloomBoost + 0.16 * intensity);

    // Inject wave ring into water shader
    this.waterMaterial.uniforms.uRippleOrigin.value.set(origin.x, origin.z);
    this.waterMaterial.uniforms.uRippleAge.value = 0.0;
    this.waterMaterial.uniforms.uRippleColor.value.set(colorHex);

    const spawnCount = Math.min(24, Math.round(9 * intensity));
    for (let i = 0; i < spawnCount; i++) {
      const p = this.burstPool[this.burstCursor];
      this.burstCursor = (this.burstCursor + 1) % this.burstCapacity;
      const ang = (i / spawnCount) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (1.4 + Math.random() * 2.6) * Math.sqrt(intensity);
      p.x = origin.x + Math.cos(ang) * 0.4;
      p.y = origin.y + 1.1 + Math.random() * 0.8;
      p.z = origin.z + Math.sin(ang) * 0.4;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.6 + Math.random() * 2.4;
      p.vz = Math.sin(ang) * spd;
      p.age = 0;
      p.life = 0.95 + Math.random() * 0.65;
      p.color.set(colorHex);
    }
  }

  /**
   * Computes a sweeping panoramic camera tour framing Whispering Grove's Canopy Harp-Tree
   * and distant Sound Core astrolabe during the Title Screen.
   */
  public applyTitleCameraTour(elapsed: number, reduceMotion: boolean): void {
    const t = reduceMotion ? 0.25 : elapsed * 0.085;
    const camX = -112 + Math.cos(t) * 24;
    const camZ = -102 + Math.sin(t) * 16;
    const groundY = getTerrainHeight(camX, camZ);
    const camY = Math.max(groundY + 10.5, 16.5 + Math.sin(t * 1.4) * 2.4);

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(-142, 23, -158);
  }

  public update(
    dt: number,
    elapsed: number,
    params: {
      timeOfDay: number;
      activeRegion: RegionId;
      regionRestoration: number;
      restoredConduits: readonly RegionId[];
      soundCoreCompleted: boolean;
      playerPos: THREE.Vector3;
      reduceMotion: boolean;
    }
  ): void {
    const motionScale = params.reduceMotion ? 0.15 : 1.0;
    this.windUniforms.uTime.value = elapsed * motionScale;
    this.windUniforms.uWindStrength.value =
      params.activeRegion === 'ember_peaks' ? 1.65 : 1.0;

    // 1. Celestial Day/Night Cycle & Atmospheric Sky Dome
    const cel = computeCelestialState(params.timeOfDay);
    const reg = REGIONS[params.activeRegion];
    const rest01 = params.regionRestoration / 100;

    _scratchZenith
      .copy(_skyDayZenith)
      .lerp(_skySunsetZenith, cel.twilight01 * 0.82)
      .lerp(_skyNightZenith, cel.night01 * 0.92);

    _scratchHorizon
      .set(reg.palette.skyTint)
      .lerp(_skyDayHorizon, 0.34)
      .lerp(_skySunsetHorizon, cel.twilight01 * 0.86)
      .lerp(_skyNightHorizon, cel.night01 * 0.88);

    _scratchGround
      .set(reg.palette.fogMuted)
      .lerp(_scratchHorizon, 0.42 + rest01 * 0.25);

    _scratchSunColor
      .copy(_sunWarmDay)
      .lerp(_sunAmberDusk, cel.twilight01 * 0.9)
      .lerp(_moonCoolNight, cel.night01 * 0.78);

    (this.scene.background as THREE.Color).copy(_scratchHorizon);
    this.fog.color.copy(_scratchHorizon).lerp(_scratchGround, 0.24);
    this.fog.density =
      reg.weather === 'lake_mist'
        ? 0.0028
        : reg.weather === 'gentle_rain'
        ? 0.0026
        : 0.00175;

    // Update sky dome uniforms & follow camera position
    this.skyDomeMesh.position.set(params.playerPos.x, 0, params.playerPos.z);
    this.skyMaterial.uniforms.uZenithColor.value.copy(_scratchZenith);
    this.skyMaterial.uniforms.uHorizonColor.value.copy(_scratchHorizon);
    this.skyMaterial.uniforms.uGroundColor.value.copy(_scratchGround);
    this.skyMaterial.uniforms.uSunDir.value.set(cel.sunDir.x, cel.sunDir.y, cel.sunDir.z);
    this.skyMaterial.uniforms.uMoonDir.value.set(cel.moonDir.x, cel.moonDir.y, cel.moonDir.z);
    this.skyMaterial.uniforms.uSunColor.value.copy(_scratchSunColor);
    this.skyMaterial.uniforms.uTime.value = elapsed * motionScale;

    const auroraTarget =
      params.activeRegion === 'astral_observatory' || params.activeRegion === 'crystal_spires'
        ? Math.max(0.62, cel.night01 * 0.95)
        : cel.night01 * 0.72 + cel.twilight01 * 0.18 + rest01 * 0.16;
    this.skyMaterial.uniforms.uAuroraIntensity.value = auroraTarget;
    this.skyMaterial.uniforms.uAuroraColor.value.set(
      cel.night01 > 0.5 ? '#5ae8d8' : reg.palette.restoredAccent
    );

    // Modulate IBL & directional lighting realistically with day/dusk/night!
    this.scene.environmentIntensity = 0.1 + cel.day01 * 0.44 + cel.twilight01 * 0.16;

    const sunDist = 110;
    this.sunLight.position.set(
      params.playerPos.x + cel.sunDir.x * sunDist,
      params.playerPos.y + Math.max(24, cel.sunDir.y * sunDist + 28),
      params.playerPos.z + cel.sunDir.z * sunDist
    );
    this.sunLight.target.position.copy(params.playerPos);
    this.sunLight.color.copy(_scratchSunColor);
    this.sunLight.intensity = 0.24 + cel.day01 * 1.18 + cel.twilight01 * 0.35;
    this.ambientLight.intensity = 0.24 + cel.day01 * 0.48 + cel.twilight01 * 0.16;
    this.ambientLight.color.copy(_scratchHorizon);
    this.ambientLight.groundColor.set(cel.night01 > 0.5 ? '#162030' : '#4a5c4b');

    // Warm road lanterns glow brightly as dusk/night falls
    this.roadLanternGlowMat.emissiveIntensity = 0.3 + cel.night01 * 1.65 + cel.twilight01 * 0.85;

    // Update animated water shader uniforms
    this.waterMaterial.uniforms.uTime.value = elapsed * motionScale;
    this.waterMaterial.uniforms.uSkyColor.value.copy(_scratchHorizon);
    this.waterMaterial.uniforms.uSunDir.value.set(cel.sunDir.x, cel.sunDir.y, cel.sunDir.z);
    this.waterMaterial.uniforms.uSunColor.value.copy(_scratchSunColor);
    this.waterMaterial.uniforms.uFogColor.value.copy(this.fog.color);
    this.waterMaterial.uniforms.uFogDensity.value = this.fog.density;
    this.waterMaterial.uniforms.uRippleAge.value = Math.min(
      10,
      this.waterMaterial.uniforms.uRippleAge.value + dt
    );

    const starMat = this.starPoints.material as THREE.PointsMaterial;
    starMat.opacity =
      params.activeRegion === 'astral_observatory'
        ? Math.max(0.65, 0.95 - cel.day01 * 0.35)
        : THREE.MathUtils.clamp(0.92 - cel.day01 * 0.88, 0.03, 0.95);
    this.starPoints.position.set(params.playerPos.x, 0, params.playerPos.z);

    // 2. Landmark animations & audio-reactive shimmer
    this.worldResonanceEnergy = Math.max(0, this.worldResonanceEnergy - dt * 1.15);
    this.resonanceBloomBoost = Math.max(0, this.resonanceBloomBoost - dt * 0.85);
    if (this.bloomPass) {
      this.bloomPass.strength =
        this.baseBloomStrength + cel.night01 * 0.14 + this.resonanceBloomBoost;
    }

    this.harpStrings.forEach((str, idx) => {
      const m = str.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity =
        0.7 +
        Math.sin(elapsed * 2.2 + idx * 0.7) * 0.18 +
        this.worldResonanceEnergy * 0.9;
    });

    const restoredCount = params.restoredConduits.length;
    const coreSpeed = (0.14 + restoredCount * 0.07) * motionScale;
    this.coreRings.forEach((ring, idx) => {
      ring.rotation.x += dt * coreSpeed * (idx % 2 === 0 ? 1 : -0.7);
      ring.rotation.y += dt * coreSpeed * 0.85;
    });

    for (const [rId, beam] of this.coreLeyBeams.entries()) {
      beam.visible = params.restoredConduits.includes(rId);
    }

    if (params.restoredConduits.includes('stillwater_lake')) {
      this.bellPavilionRings.forEach((r, i) => {
        r.position.y = 11.5 + i * 11 + Math.sin(elapsed * 1.8 * motionScale + i) * 0.35;
      });
    }

    const emberLit = params.restoredConduits.includes('ember_peaks');
    this.beaconFlame.visible = true;
    const pulse = 1 + Math.sin(elapsed * 5 * motionScale) * 0.12;
    this.beaconFlame.scale.setScalar((emberLit ? 1.25 : 0.45) * pulse);
    const flameMat = this.beaconFlame.material as THREE.MeshStandardMaterial;
    flameMat.color.set(emberLit ? '#ffb84d' : '#7a6258');
    flameMat.emissiveIntensity = emberLit ? 1.6 : 0.25;

    this.orbitingCrystals.rotation.y +=
      dt * (params.restoredConduits.includes('crystal_spires') ? 0.65 : 0.12) * motionScale;

    for (const sail of this.dunesWindSails) {
      sail.rotation.z +=
        dt * (params.restoredConduits.includes('amber_dunes') ? 1.6 : 0.2) * motionScale;
    }

    for (let i = 0; i < this.astralOrreryRings.length; i++) {
      this.astralOrreryRings[i].rotation.y +=
        dt *
        (params.restoredConduits.includes('astral_observatory') ? 0.55 : 0.08) *
        (i === 0 ? 1 : -1) *
        motionScale;
    }

    this.mirageGateMesh.visible = !params.soundCoreCompleted;
    this.starlightBridgeGroup.visible = params.soundCoreCompleted;

    // 3. Drift high clouds & glide sky-birds
    if (!params.reduceMotion) {
      this.cloudGroup.children.forEach((c) => {
        c.position.x += (c.userData.driftSpeed as number) * dt;
        if (c.position.x > 460) c.position.x = -460;
      });
      this.skyBirdsGroup.children.forEach((bird) => {
        const u = bird.userData as {
          cx: number;
          cy: number;
          cz: number;
          rad: number;
          phase: number;
          speed: number;
        };
        const a = elapsed * u.speed + u.phase;
        bird.position.set(
          u.cx + Math.cos(a) * u.rad,
          u.cy + Math.sin(a * 2.0) * 1.8,
          u.cz + Math.sin(a) * u.rad
        );
        bird.rotation.y = -a;
        const flap = Math.sin(elapsed * 6.5 + u.phase) * 0.42;
        if (bird.children[0]) bird.children[0].rotation.z = flap;
        if (bird.children[1]) bird.children[1].rotation.z = -flap;
      });
    }

    // 4. Regional Weather particles around player
    this.updateWeather(dt, reg.weather, params.playerPos, motionScale);

    // 5. Ambient fireflies / pollen motes (brighter & golden at dusk/night)
    const lifeMat = this.ambientLifePoints.material as THREE.PointsMaterial;
    lifeMat.opacity = 0.55 + cel.night01 * 0.4 + cel.twilight01 * 0.25;
    if (!params.reduceMotion) {
      const lifeAttr = this.ambientLifePoints.geometry.attributes
        .position as THREE.BufferAttribute;
      for (let i = 0; i < lifeAttr.count; i++) {
        const bx = this.ambientLifeBase[i * 3];
        const by = this.ambientLifeBase[i * 3 + 1];
        const bz = this.ambientLifeBase[i * 3 + 2];
        if ((bx - params.playerPos.x) ** 2 + (bz - params.playerPos.z) ** 2 > 190 * 190) continue;
        lifeAttr.setXYZ(
          i,
          bx + Math.sin(elapsed * 0.9 + i) * 1.1,
          by + Math.cos(elapsed * 1.3 + i * 0.7) * 0.65,
          bz + Math.cos(elapsed * 0.8 + i) * 1.1
        );
      }
      lifeAttr.needsUpdate = true;
    }

    // 6. Update pooled Resonance note burst particles
    let burstDirty = false;
    for (let i = 0; i < this.burstCapacity; i++) {
      const p = this.burstPool[i];
      if (p.age >= p.life) continue;
      burstDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        this.burstPosAttr.setXYZ(i, 0, -9999, 0);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - dt * 1.4;
      p.vz *= 1 - dt * 1.4;
      p.vy *= 1 - dt * 0.6;
      this.burstPosAttr.setXYZ(i, p.x, p.y, p.z);
      const fade = 1 - p.age / p.life;
      this.burstColAttr.setXYZ(i, p.color.r * fade, p.color.g * fade, p.color.b * fade);
    }
    if (burstDirty) {
      this.burstPosAttr.needsUpdate = true;
      this.burstColAttr.needsUpdate = true;
    }
  }

  private updateWeather(
    dt: number,
    weather: WeatherType,
    center: THREE.Vector3,
    motionScale: number
  ): void {
    const mat = this.weatherPoints.material as THREE.PointsMaterial;
    const posAttr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;

    let vx = 0;
    let vy = -2.0;
    switch (weather) {
      case 'gentle_rain':
        mat.color.set('#a8d0ff');
        mat.opacity = 0.68;
        mat.size = 0.44;
        vy = -19.0 * motionScale;
        vx = -2.2 * motionScale;
        break;
      case 'lake_mist':
        mat.color.set('#d4f5f5');
        mat.opacity = 0.44;
        mat.size = 0.78;
        vy = 0.45 * motionScale;
        vx = 1.1 * motionScale;
        break;
      case 'ember_wind':
        mat.color.set('#ff9e44');
        mat.opacity = 0.68;
        mat.size = 0.56;
        vy = 3.4 * motionScale;
        vx = 3.5 * motionScale;
        break;
      case 'sand_shimmer':
        mat.color.set('#f5c97a');
        mat.opacity = 0.52;
        mat.size = 0.52;
        vy = 0.6 * motionScale;
        vx = -5.5 * motionScale;
        break;
      case 'prism_aurora':
      case 'starlight':
        mat.color.set('#b8f2ff');
        mat.opacity = 0.52;
        mat.size = 0.62;
        vy = 0.75 * motionScale;
        vx = 0.6 * motionScale;
        break;
      default:
        mat.color.set('#fff0b3');
        mat.opacity = 0.36;
        mat.size = 0.52;
        vy = -0.55 * motionScale;
        vx = 0.85 * motionScale;
        break;
    }

    const half = 45;
    for (let i = 0; i < this.weatherCount; i++) {
      let px = this.weatherPositions[i * 3] + vx * dt;
      let py = this.weatherPositions[i * 3 + 1] + vy * dt;
      let pz = this.weatherPositions[i * 3 + 2];

      if (px - center.x > half) px -= half * 2;
      if (px - center.x < -half) px += half * 2;
      if (pz - center.z > half) pz -= half * 2;
      if (pz - center.z < -half) pz += half * 2;
      if (py - center.y > 26) py = center.y - 2;
      if (py - center.y < -2) py = center.y + 26;

      this.weatherPositions[i * 3] = px;
      this.weatherPositions[i * 3 + 1] = py;
      this.weatherPositions[i * 3 + 2] = pz;
    }
    posAttr.needsUpdate = true;
  }

  public render(): void {
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
