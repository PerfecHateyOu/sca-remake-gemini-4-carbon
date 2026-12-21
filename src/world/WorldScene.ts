import * as THREE from 'three';
import { REGIONS } from '../core/regions';
import { RegionId, WeatherType } from '../core/types';
import { getRegionAtPosition, getTerrainHeight, WATER_LEVEL } from '../core/worldData';

export interface SimpleCollider {
  x: number;
  z: number;
  radius: number;
}

// Pre-allocated scratch colors/vectors to avoid per-frame allocations
const _scratchColorA = new THREE.Color();
const _scratchColorB = new THREE.Color();
const _scratchSkyDay = new THREE.Color('#8ecae6');
const _scratchSkySunset = new THREE.Color('#e08e6d');
const _scratchSkyNight = new THREE.Color('#141e33');

export class WorldScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly colliders: SimpleCollider[] = [];

  private terrainGeo!: THREE.PlaneGeometry;
  private terrainMesh!: THREE.Mesh;
  private waterMesh!: THREE.Mesh;

  private ambientLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private fog!: THREE.FogExp2;
  private starPoints!: THREE.Points;

  // Dynamic landmark animation parts
  private coreRings: THREE.Mesh[] = [];
  private coreLeyBeams: Map<RegionId, THREE.Mesh> = new Map();
  private bellPavilionRings: THREE.Mesh[] = [];
  private beaconFlame!: THREE.Mesh;
  private orbitingCrystals: THREE.Group = new THREE.Group();
  private dunesWindSails: THREE.Group[] = [];
  private astralOrreryRings: THREE.Mesh[] = [];
  private mirageGateMesh!: THREE.Mesh;
  private starlightBridgeGroup: THREE.Group = new THREE.Group();

  // Regional weather particle cloud following camera
  private weatherPoints!: THREE.Points;
  private weatherPositions!: Float32Array;
  private readonly weatherCount = 600;

  // Ambient fireflies / pollen / floating motes
  private ambientLifePoints!: THREE.Points;
  private ambientLifeBase!: Float32Array;

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#9ab8c4', 0.0024);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color('#8ecae6');

    this.camera = new THREE.PerspectiveCamera(
      58,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.3,
      950
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.setupLightingAndSky();
    this.buildContinuousTerrain();
    this.buildWaterPlane();
    this.buildAllEightLandmarks();
    this.buildInstancedBiomeFlora();
    this.buildWeatherParticles();
    this.buildAmbientLife();

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private setupLightingAndSky(): void {
    this.ambientLight = new THREE.HemisphereLight('#dff3ff', '#5d6b58', 0.92);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 1.45);
    this.sunLight.position.set(140, 210, -110);
    this.scene.add(this.sunLight);

    // Procedural star dome visible at dusk/night and high in Astral Observatory
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.88 + 0.12);
      const r = 760;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#e8f1ff',
      size: 2.3,
      transparent: true,
      opacity: 0.15,
      sizeAttenuation: false,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starPoints);
  }

  private isNearPath(x: number, z: number): number {
    // Radiating ancient stone/sandstone footpaths from Crossroads (0, -58) to each region
    const hubs: Array<[number, number, number, number]> = [
      [0, -58, -115, -135], // to Whispering Grove
      [-115, -135, -165, 48], // Grove to Stillwater Lake
      [0, -58, -162, 50], // Crossroads to Stillwater Lake
      [0, -58, 136, -166], // Crossroads to Rain Hollow
      [0, -58, -104, 218], // Crossroads to Ember Peaks
      [0, -58, 196, 114], // Crossroads to Crystal Spires
      [0, -58, 0, 14], // Grand South Bridge into Sound Core
      [196, 114, 326, -46], // Crystal Spires / East road to Amber Dunes
      [0, 20, 116, 328], // North Starlight road to Astral Observatory
    ];

    let maxRoad = 0;
    for (const [ax, az, bx, bz] of hubs) {
      const abx = bx - ax;
      const abz = bz - az;
      const lenSq = abx * abx + abz * abz;
      const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / lenSq));
      const px = ax + abx * t;
      const pz = az + abz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < 5.5) {
        maxRoad = Math.max(maxRoad, 1 - d / 5.5);
      }
    }
    return maxRoad;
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

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });

    this.terrainMesh = new THREE.Mesh(this.terrainGeo, mat);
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
    const pathTint = new THREE.Color('#c9b896');

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const regionId = getRegionAtPosition(x, z);
      const reg = REGIONS[regionId];
      const rest01 = (restorationByRegion[regionId] ?? 0) / 100;

      _scratchColorA.set(reg.palette.mutedGround);
      _scratchColorB.set(reg.palette.restoredGround);
      _scratchColorA.lerp(_scratchColorB, rest01);

      // Subtle elevation highlight
      if (y > 10) {
        _scratchColorB.set(reg.palette.restoredAccent);
        _scratchColorA.lerp(_scratchColorB, Math.min(0.32, (y - 10) * 0.02));
      } else if (y < WATER_LEVEL + 0.35) {
        _scratchColorB.set('#5e7c82');
        _scratchColorA.lerp(_scratchColorB, 0.45);
      }

      const roadW = this.isNearPath(x, z);
      if (roadW > 0.05) {
        _scratchColorA.lerp(pathTint, roadW * 0.55);
      }

      colAttr.setXYZ(i, _scratchColorA.r, _scratchColorA.g, _scratchColorA.b);
    }
    colAttr.needsUpdate = true;
  }

  private buildWaterPlane(): void {
    const waterGeo = new THREE.PlaneGeometry(920, 920, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: '#3e8c96',
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.78,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.scene.add(this.waterMesh);
  }

  private addCollider(x: number, z: number, radius: number): void {
    this.colliders.push({ x, z, radius });
  }

  private buildAllEightLandmarks(): void {
    // 1. WHISPERING GROVE — The Canopy Harp-Tree (-145, -162)
    {
      const gx = -145;
      const gz = -162;
      const gy = getTerrainHeight(gx, gz);
      const group = new THREE.Group();
      group.position.set(gx, gy, gz);

      const barkMat = new THREE.MeshStandardMaterial({ color: '#5c4738', roughness: 0.85, flatShading: true });
      const leftTrunk = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 44, 8), barkMat);
      leftTrunk.position.set(-5.5, 21, 0);
      leftTrunk.rotation.z = -0.18;
      group.add(leftTrunk);

      const rightTrunk = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.6, 44, 8), barkMat);
      rightTrunk.position.set(5.5, 21, 0);
      rightTrunk.rotation.z = 0.18;
      group.add(rightTrunk);

      const crownArch = new THREE.Mesh(new THREE.TorusGeometry(9.2, 1.5, 7, 18, Math.PI), barkMat);
      crownArch.position.set(0, 41, 0);
      group.add(crownArch);

      // Golden Harp Light-Strings
      const stringMat = new THREE.MeshBasicMaterial({ color: '#ffe184' });
      for (let s = -3; s <= 3; s++) {
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 34, 5), stringMat);
        str.position.set(s * 1.9, 24, 0);
        group.add(str);
      }

      // Canopy blossoms
      const leafMat = new THREE.MeshStandardMaterial({
        color: '#5fa85b',
        emissive: '#385c27',
        emissiveIntensity: 0.22,
        flatShading: true,
      });
      const crownPositions = [
        [-11, 44, 0, 10],
        [11, 44, 0, 10],
        [0, 51, -2, 12],
        [0, 47, 6, 9],
      ];
      for (const [cx, cy, cz, cr] of crownPositions) {
        const fol = new THREE.Mesh(new THREE.IcosahedronGeometry(cr, 1), leafMat);
        fol.position.set(cx, cy, cz);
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

      const jadeMat = new THREE.MeshStandardMaterial({
        color: '#57c4be',
        roughness: 0.25,
        metalness: 0.2,
        flatShading: true,
      });
      const pillarMat = new THREE.MeshStandardMaterial({ color: '#d8e8e6', roughness: 0.5 });

      const base = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10, 2.2, 8), pillarMat);
      base.position.y = 1.1;
      group.add(base);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 44, 8), pillarMat);
      mast.position.y = 23;
      group.add(mast);

      for (let tier = 0; tier < 3; tier++) {
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(9.5 - tier * 2.3, 4.5, 8),
          jadeMat
        );
        roof.position.y = 14 + tier * 11;
        group.add(roof);

        const bellRing = new THREE.Mesh(
          new THREE.TorusGeometry(6.5 - tier * 1.4, 0.32, 8, 24),
          new THREE.MeshBasicMaterial({ color: '#9cf7f2' })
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
        color: '#566b8a',
        roughness: 0.8,
        flatShading: true,
      });

      for (const px of [-16, 0, 16]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(4.4, 46, 4.8), stoneMat);
        col.position.set(px, 23, 0);
        group.add(col);
      }
      const topSpan = new THREE.Mesh(new THREE.BoxGeometry(40, 4.5, 5.6), stoneMat);
      topSpan.position.set(0, 47, 0);
      group.add(topSpan);

      // Shimmering silver rain curtains inside arches
      const curtainMat = new THREE.MeshBasicMaterial({
        color: '#a3cbf5',
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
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
        color: '#6e4234',
        roughness: 0.82,
        flatShading: true,
      });
      const brassMat = new THREE.MeshStandardMaterial({
        color: '#d99543',
        metalness: 0.55,
        roughness: 0.35,
      });

      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 8.5, 54, 8), basaltMat);
      tower.position.y = 27;
      group.add(tower);

      const brazierBowl = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 4.0, 5.5, 8), brassMat);
      brazierBowl.position.y = 55;
      group.add(brazierBowl);

      this.beaconFlame = new THREE.Mesh(
        new THREE.OctahedronGeometry(4.8, 1),
        new THREE.MeshBasicMaterial({ color: '#ff9838' })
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

      const crystalMat = new THREE.MeshStandardMaterial({
        color: '#6be8dc',
        emissive: '#22757a',
        emissiveIntensity: 0.45,
        roughness: 0.16,
        metalness: 0.15,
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
        roughness: 0.55,
        flatShading: true,
      });
      const dais = new THREE.Mesh(new THREE.CylinderGeometry(28, 31, 1.4, 24), daisMat);
      dais.position.y = 0.4;
      group.add(dais);

      // 6 outer harmonic arches
      for (let i = 0; i < 6; i++) {
        if (i === 4) continue; // Leave south causeway open
        const ang = (i / 6) * Math.PI * 2;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 18, 8), daisMat);
        pillar.position.set(Math.cos(ang) * 25, 9, Math.sin(ang) * 25);
        group.add(pillar);
      }

      // Giant Concentric Gyro-Astrolabe Rings overhead (visible from the entire world!)
      const ringColors = ['#ffd166', '#7ee8e2', '#f5a962'];
      const radii = [18, 24, 30];
      for (let r = 0; r < 3; r++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radii[r], 0.65, 10, 48),
          new THREE.MeshStandardMaterial({
            color: ringColors[r],
            emissive: ringColors[r],
            emissiveIntensity: 0.4,
            metalness: 0.6,
            roughness: 0.25,
          })
        );
        ring.position.y = 38;
        ring.rotation.set(r * 0.6, r * 0.8, 0);
        group.add(ring);
        this.coreRings.push(ring);
      }

      this.scene.add(group);

      // Ley-beams connecting each of the 5 outer landmarks to the Sound Core sky-heart when restored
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
        const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, dist, 6);
        beamGeo.rotateX(Math.PI / 2);
        const beamMat = new THREE.MeshBasicMaterial({
          color: reg.palette.landmarkColor,
          transparent: true,
          opacity: 0.55,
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
        color: '#3a322d',
        roughness: 0.35,
        metalness: 0.4,
        flatShading: true,
      });
      const amberMat = new THREE.MeshBasicMaterial({ color: '#ffae42' });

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

      // Spinning wind-harp sails
      for (let i = 0; i < 2; i++) {
        const sailGroup = new THREE.Group();
        sailGroup.position.set(i === 0 ? -13 : 13, 12, 6);
        const sailMat = new THREE.MeshStandardMaterial({
          color: '#f5be6b',
          side: THREE.DoubleSide,
          roughness: 0.6,
        });
        for (let b = 0; b < 4; b++) {
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.6), sailMat);
          blade.rotation.z = (b / 4) * Math.PI * 2;
          blade.position.set(Math.cos(blade.rotation.z) * 2.4, Math.sin(blade.rotation.z) * 2.4, 0);
          sailGroup.add(blade);
        }
        group.add(sailGroup);
        this.dunesWindSails.push(sailGroup);
      }

      group.rotation.z = 0.08;
      this.scene.add(group);
      this.addCollider(dx, dz, 6.8);

      // Mirage Sand-Veil Gate at eastern approach (248, -45)
      const gateY = getTerrainHeight(248, -45);
      this.mirageGateMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(48, 26),
        new THREE.MeshBasicMaterial({
          color: '#f2c179',
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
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
        color: '#c7dcff',
        metalness: 0.65,
        roughness: 0.25,
      });

      for (let rib = 0; rib < 6; rib++) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(20, 0.45, 8, 32, Math.PI), silverMat);
        arch.rotation.y = (rib / 6) * Math.PI;
        arch.position.y = 14;
        group.add(arch);
      }

      for (let r = 0; r < 2; r++) {
        const orrery = new THREE.Mesh(
          new THREE.TorusGeometry(10 + r * 4.5, 0.35, 8, 36),
          new THREE.MeshBasicMaterial({ color: r === 0 ? '#e3f0ff' : '#ffd984' })
        );
        orrery.position.y = 26;
        orrery.rotation.x = 0.5 + r * 0.6;
        group.add(orrery);
        this.astralOrreryRings.push(orrery);
      }

      this.scene.add(group);

      // Luminous Starlight Bridge platforms materializing after Sound Core completion
      for (let step = 0; step < 7; step++) {
        const t = step / 6;
        const bx = 92 + t * 26;
        const bz = 242 + t * 54;
        const by = getTerrainHeight(bx, bz) + 0.25;
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(3.8, 3.8, 0.45, 6),
          new THREE.MeshBasicMaterial({
            color: '#b8d8ff',
            transparent: true,
            opacity: 0.72,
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
   * Populates trees, crystal clusters, reeds, rocks, and pillars across all 8 biomes
   * using shared InstancedMesh batches for high laptop frame rates.
   */
  private buildInstancedBiomeFlora(): void {
    const dummy = new THREE.Object3D();

    // Batch 1: Woodland & Valley Trees (160 instances)
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 3.8, 6);
    const crownGeo = new THREE.IcosahedronGeometry(2.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#634b3b', roughness: 0.9, flatShading: true });
    const crownMat = new THREE.MeshStandardMaterial({ color: '#569458', roughness: 0.8, flatShading: true });

    const count = 160;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);

    let placed = 0;
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let guard = 0;
    while (placed < count && guard < 1500) {
      guard++;
      const x = (rand() - 0.5) * 760;
      const z = (rand() - 0.5) * 760;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.8) continue;
      if (this.isNearPath(x, z) > 0.15) continue;
      const reg = getRegionAtPosition(x, z);
      if (reg === 'sound_core' && Math.hypot(x, z - 20) < 55) continue;
      if (reg === 'amber_dunes') continue;

      const scale = 0.8 + rand() * 0.95;
      dummy.position.set(x, y + 1.8 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + 4.3 * scale, z);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);

      const c = _scratchColorA.set(REGIONS[reg].palette.restoredGround);
      crowns.setColorAt(placed, c);
      placed++;
    }
    trunks.count = placed;
    crowns.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    this.scene.add(trunks);
    this.scene.add(crowns);

    // Batch 2: Accent Stones, Crystals & Sandstone Pillars (180 instances)
    const rockGeo = new THREE.OctahedronGeometry(1.5, 0);
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.65, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 180);
    let rPlaced = 0;
    guard = 0;
    while (rPlaced < 180 && guard < 1500) {
      guard++;
      const x = (rand() - 0.5) * 800;
      const z = (rand() - 0.5) * 800;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.3) continue;
      if (this.isNearPath(x, z) > 0.18) continue;
      const reg = getRegionAtPosition(x, z);
      if (Math.hypot(x, z - 20) < 42) continue;

      const tall = reg === 'crystal_spires' || reg === 'ember_peaks' ? 2.4 + rand() * 2.2 : 0.8 + rand() * 1.1;
      const wide = 0.7 + rand() * 0.9;
      dummy.position.set(x, y + tall * 0.55, z);
      dummy.scale.set(wide, tall, wide);
      dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI, (rand() - 0.5) * 0.25);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced, dummy.matrix);

      _scratchColorA.set(REGIONS[reg].palette.restoredAccent).lerp(_scratchColorB.set('#6e757c'), 0.45);
      rocks.setColorAt(rPlaced, _scratchColorA);
      rPlaced++;
    }
    rocks.count = rPlaced;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);
  }

  private buildWeatherParticles(): void {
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
      size: 0.34,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(geo, mat);
    this.scene.add(this.weatherPoints);
  }

  private buildAmbientLife(): void {
    const count = 240;
    const pos = new Float32Array(count * 3);
    this.ambientLifeBase = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 760;
      const z = (Math.random() - 0.5) * 760;
      const y = Math.max(WATER_LEVEL + 1.2, getTerrainHeight(x, z) + 1.5 + Math.random() * 4.5);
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
      size: 0.55,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.ambientLifePoints = new THREE.Points(geo, mat);
    this.scene.add(this.ambientLifePoints);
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

    // 1. Day/Night cycle lighting & sky
    const sunAngle = (params.timeOfDay - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle); // -1 midnight .. +1 noon
    const day01 = THREE.MathUtils.clamp((sunElev + 0.25) / 1.15, 0, 1);
    const twilight01 = 1 - Math.min(1, Math.abs(sunElev) * 2.6);

    const reg = REGIONS[params.activeRegion];
    const rest01 = params.regionRestoration / 100;

    _scratchColorA.set(reg.palette.skyTint).lerp(_scratchSkyDay, 0.35);
    _scratchColorA.lerp(_scratchSkySunset, twilight01 * 0.6);
    _scratchColorA.lerp(_scratchSkyNight, 1 - day01);

    (this.scene.background as THREE.Color).copy(_scratchColorA);

    _scratchColorB.set(reg.palette.fogMuted).lerp(_scratchColorA, 0.55 + rest01 * 0.25);
    this.fog.color.copy(_scratchColorB);
    this.fog.density = reg.weather === 'lake_mist' ? 0.0033 : reg.weather === 'gentle_rain' ? 0.0031 : 0.0021;

    this.sunLight.position.set(
      params.playerPos.x + Math.cos(sunAngle) * 180,
      Math.max(28, Math.sin(sunAngle) * 210 + 40),
      params.playerPos.z - 95
    );
    this.sunLight.intensity = 0.32 + day01 * 1.25;
    this.ambientLight.intensity = 0.45 + day01 * 0.55;

    const starMat = this.starPoints.material as THREE.PointsMaterial;
    starMat.opacity =
      params.activeRegion === 'astral_observatory'
        ? Math.max(0.55, 0.92 - day01 * 0.4)
        : THREE.MathUtils.clamp(0.88 - day01 * 0.85, 0.04, 0.9);
    this.starPoints.position.set(params.playerPos.x, 0, params.playerPos.z);

    // 2. Landmark animations & post-Core horizon gates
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
    (this.beaconFlame.material as THREE.MeshBasicMaterial).color.set(
      emberLit ? '#ffb03b' : '#7a6258'
    );

    this.orbitingCrystals.rotation.y +=
      dt * (params.restoredConduits.includes('crystal_spires') ? 0.65 : 0.12) * motionScale;

    for (const sail of this.dunesWindSails) {
      sail.rotation.z +=
        dt * (params.restoredConduits.includes('amber_dunes') ? 1.6 : 0.2) * motionScale;
    }

    for (let i = 0; i < this.astralOrreryRings.length; i++) {
      this.astralOrreryRings[i].rotation.y +=
        dt * (params.restoredConduits.includes('astral_observatory') ? 0.55 : 0.08) * (i === 0 ? 1 : -1) * motionScale;
    }

    // Mirage Gate parts and Starlight Stairway materializes after Sound Core climax!
    this.mirageGateMesh.visible = !params.soundCoreCompleted;
    this.starlightBridgeGroup.visible = params.soundCoreCompleted;

    // 3. Regional Weather particles around player
    this.updateWeather(dt, reg.weather, params.playerPos, motionScale);

    // 4. Ambient fireflies / pollen motes
    if (!params.reduceMotion) {
      const lifeAttr = this.ambientLifePoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < lifeAttr.count; i++) {
        const bx = this.ambientLifeBase[i * 3];
        const by = this.ambientLifeBase[i * 3 + 1];
        const bz = this.ambientLifeBase[i * 3 + 2];
        if ((bx - params.playerPos.x) ** 2 + (bz - params.playerPos.z) ** 2 > 190 * 190) continue;
        lifeAttr.setXYZ(
          i,
          bx + Math.sin(elapsed * 0.9 + i) * 0.9,
          by + Math.cos(elapsed * 1.3 + i * 0.7) * 0.55,
          bz + Math.cos(elapsed * 0.8 + i) * 0.9
        );
      }
      lifeAttr.needsUpdate = true;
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
        mat.opacity = 0.65;
        mat.size = 0.36;
        vy = -19.0 * motionScale;
        vx = -2.2 * motionScale;
        break;
      case 'lake_mist':
        mat.color.set('#d4f5f5');
        mat.opacity = 0.42;
        mat.size = 0.55;
        vy = 0.45 * motionScale;
        vx = 1.1 * motionScale;
        break;
      case 'ember_wind':
        mat.color.set('#ff9e44');
        mat.opacity = 0.58;
        mat.size = 0.44;
        vy = 3.2 * motionScale;
        vx = 3.5 * motionScale;
        break;
      case 'sand_shimmer':
        mat.color.set('#f5c97a');
        mat.opacity = 0.5;
        mat.size = 0.42;
        vy = 0.6 * motionScale;
        vx = -5.5 * motionScale;
        break;
      case 'prism_aurora':
      case 'starlight':
        mat.color.set('#b8f2ff');
        mat.opacity = 0.45;
        mat.size = 0.46;
        vy = 0.7 * motionScale;
        vx = 0.6 * motionScale;
        break;
      default:
        mat.color.set('#fff0b3');
        mat.opacity = 0.28;
        mat.size = 0.38;
        vy = -0.6 * motionScale;
        vx = 0.8 * motionScale;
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
    this.renderer.render(this.scene, this.camera);
  }
}
