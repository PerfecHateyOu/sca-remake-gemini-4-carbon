import * as THREE from 'three';
import { CORE_REQUIRED_EMOTIONS } from '../core/quests';
import { ALL_REGION_IDS, REGIONS } from '../core/regions';
import { RESONANCE_STONES } from '../core/stones';
import {
  BEGINNING_BOSS_ID,
  BEGINNING_BOSS_POSITION,
  HOLLOW_MAESTRO_BOSS,
} from '../core/tutorialAndBoss';
import {
  EmotionId,
  GameSaveState,
  RegionId,
  StoneId,
} from '../core/types';
import {
  getTerrainHeight,
  LORE_MEMORIES,
  OPTIONAL_EAR_TRIALS,
  REGIONAL_SHRINES,
  SILENCE_ENCOUNTERS,
  THERMAL_UPDRAFTS,
  WORLD_NPCS,
} from '../core/worldData';

export type InteractableKind =
  | 'shrine'
  | 'conduit'
  | 'core_aspect'
  | 'npc'
  | 'silence'
  | 'boss'
  | 'memory'
  | 'ear_trial'
  | 'waystone';

export interface NearbyInteractable {
  kind: InteractableKind;
  id: string;
  label: string;
  sublabel: string;
  distance: number;
  position: THREE.Vector3;
  activeTriadStone?: StoneId;
}

interface WorldWave {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxRadius: number;
}

const ASPECT_COLORS: Record<EmotionId, string> = {
  joy: '#f2b84b',
  calm: '#5bc7c2',
  sorrow: '#7ea6db',
  courage: '#f27d3b',
  wonder: '#6be8dc',
  harmony: '#ffd166',
  longing: '#e89c38',
  serenity: '#a8cdfa',
};

const _tmpVec = new THREE.Vector3();

export class WorldEntities {
  private readonly root = new THREE.Group();

  private shrineCrystals = new Map<RegionId, THREE.Mesh>();
  private conduitCores = new Map<RegionId, THREE.Mesh>();
  private waystoneCrystals = new Map<RegionId, THREE.Mesh>();
  private coreAspectMeshes = new Map<EmotionId, { group: THREE.Group; orb: THREE.Mesh }>();

  private npcGroups = new Map<
    string,
    {
      group: THREE.Group;
      sprite: THREE.Sprite;
      currentBadgeText: string;
    }
  >();

  private silenceGroups = new Map<
    string,
    {
      group: THREE.Group;
      coreMesh: THREE.Mesh;
      shardMeshes: THREE.Mesh[];
      triadRings: Array<{ mesh: THREE.Mesh; worldX: number; worldZ: number; stone: StoneId }>;
    }
  >();

  private memoryMeshes = new Map<string, THREE.Group>();
  private earTrialMeshes = new Map<string, THREE.Group>();
  private updraftGroups = new Map<string, THREE.Group>();

  // Beginning Storyline Boss: The Hollow Maestro
  private bossGroup: THREE.Group | null = null;
  private bossBodyPivot: THREE.Group | null = null;
  private bossCoreMesh: THREE.Mesh | null = null;
  private bossRingA: THREE.Mesh | null = null;
  private bossRingB: THREE.Mesh | null = null;
  private bossAuraRing: THREE.Mesh | null = null;
  private bossShieldOrbitGroup: THREE.Group | null = null;
  private bossShieldMeshes: THREE.Mesh[] = [];
  private bossShieldsCount = 3;

  private activeWaves: WorldWave[] = [];
  private pulseGuideLine: THREE.Line | null = null;
  private pulseGuideTimer = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    this.buildShrinesConduitsWaystones();
    this.buildSoundCoreAspects();
    this.buildNpcs();
    this.buildSilences();
    this.buildBeginningBoss();
    this.buildLoreMemories();
    this.buildOptionalEarTrials();
    this.buildThermalUpdrafts();
  }

  private makeLabelSprite(title: string, glyph: string, accentHex: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 320, 96);
      ctx.fillStyle = 'rgba(15, 22, 30, 0.86)';
      ctx.beginPath();
      ctx.roundRect(12, 12, 296, 72, 22);
      ctx.fill();

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#f7f1e3';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, 160, 44);

      ctx.fillStyle = accentHex;
      ctx.font = '500 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(glyph, 160, 72);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      opacity: 0.94,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.85, 0.86, 1);
    sprite.renderOrder = 6;
    const worldPos = new THREE.Vector3();
    sprite.onBeforeRender = (_renderer, _scene, camera) => {
      sprite.getWorldPosition(worldPos);
      const dist = camera.position.distanceTo(worldPos);
      // Fade cleanly away when camera passes within 7m (prevents giant close-up label photobombing!) or beyond 68m
      const nearFade = THREE.MathUtils.smoothstep(dist, 5.2, 8.8);
      const farFade = 1 - THREE.MathUtils.smoothstep(dist, 54, 72);
      mat.opacity = 0.94 * nearFade * farFade;
    };
    return sprite;
  }

  private updateNpcSprite(npcId: string, title: string, glyph: string, accentHex: string): void {
    const entry = this.npcGroups.get(npcId);
    if (!entry) return;
    const nextKey = `${title}|${glyph}|${accentHex}`;
    if (entry.currentBadgeText === nextKey) return;
    entry.currentBadgeText = nextKey;

    const oldMat = entry.sprite.material as THREE.SpriteMaterial;
    oldMat.map?.dispose();
    oldMat.dispose();
    entry.group.remove(entry.sprite);

    const nextSprite = this.makeLabelSprite(title, glyph, accentHex);
    nextSprite.position.set(0, 3.1, 0);
    entry.group.add(nextSprite);
    entry.sprite = nextSprite;
  }

  private buildShrinesConduitsWaystones(): void {
    const stonePedestalMat = new THREE.MeshStandardMaterial({
      color: '#cfd6dc',
      roughness: 0.65,
      flatShading: true,
    });

    for (const regionId of ALL_REGION_IDS) {
      const reg = REGIONS[regionId];
      const shrineDef = REGIONAL_SHRINES[regionId];

      // 1. Signature Shrine
      const sy = getTerrainHeight(shrineDef.position.x, shrineDef.position.z);
      const sGroup = new THREE.Group();
      sGroup.position.set(shrineDef.position.x, sy, shrineDef.position.z);

      const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.45, 14), stonePedestalMat);
      dais.position.y = 0.22;
      sGroup.add(dais);

      // Ring of 7 mini Resonance Stones around the shrine!
      for (const st of RESONANCE_STONES) {
        const angle = ((st.id - 1) / 7) * Math.PI * 2 - Math.PI / 2;
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.28, 0.8 + st.id * 0.1, 6),
          new THREE.MeshStandardMaterial({
            color: st.color,
            emissive: st.color,
            emissiveIntensity: 0.25,
          })
        );
        pillar.position.set(Math.cos(angle) * 2.4, 0.6, Math.sin(angle) * 2.4);
        sGroup.add(pillar);
      }

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.85, 0),
        new THREE.MeshStandardMaterial({
          color: reg.palette.landmarkColor,
          emissive: reg.palette.landmarkColor,
          emissiveIntensity: 0.25,
          roughness: 0.2,
        })
      );
      crystal.position.y = 2.1;
      sGroup.add(crystal);
      this.shrineCrystals.set(regionId, crystal);
      this.root.add(sGroup);

      // 2. Regional Core Conduit
      const cy = getTerrainHeight(shrineDef.conduitPosition.x, shrineDef.conduitPosition.z);
      const cGroup = new THREE.Group();
      // Offset slightly forward from landmark trunk center so player can walk right up to it
      const offsetZ = regionId === 'sound_core' ? 0 : 7.5;
      const cz = shrineDef.conduitPosition.z - offsetZ;
      const cActualY = getTerrainHeight(shrineDef.conduitPosition.x, cz);
      cGroup.position.set(shrineDef.conduitPosition.x, Math.max(cy - 1.5, cActualY), cz);

      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(2.2, 2.7, 0.9, 12),
        new THREE.MeshStandardMaterial({ color: '#b8aa93', roughness: 0.5 })
      );
      basin.position.y = 0.45;
      cGroup.add(basin);

      const coreOrb = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.05, 1),
        new THREE.MeshStandardMaterial({
          color: '#7a8088',
          emissive: reg.palette.landmarkColor,
          emissiveIntensity: 0.15,
          roughness: 0.25,
        })
      );
      coreOrb.position.y = 2.2;
      cGroup.add(coreOrb);
      this.conduitCores.set(regionId, coreOrb);
      this.root.add(cGroup);

      // 3. Regional Waystone
      const wy = getTerrainHeight(reg.waystonePos.x, reg.waystonePos.z);
      const wGroup = new THREE.Group();
      wGroup.position.set(reg.waystonePos.x, wy, reg.waystonePos.z);
      const obelisk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.65, 2.8, 6),
        stonePedestalMat
      );
      obelisk.position.y = 1.4;
      wGroup.add(obelisk);
      const wGem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        new THREE.MeshBasicMaterial({ color: '#6b7580' })
      );
      wGem.position.y = 3.2;
      wGroup.add(wGem);
      this.waystoneCrystals.set(regionId, wGem);
      this.root.add(wGroup);
    }
  }

  private buildSoundCoreAspects(): void {
    const center = REGIONS.sound_core.center;
    CORE_REQUIRED_EMOTIONS.forEach((emotion, idx) => {
      const angle = (idx / CORE_REQUIRED_EMOTIONS.length) * Math.PI * 2 - Math.PI / 2;
      const ax = center.x + Math.cos(angle) * 14.5;
      const az = center.z + Math.sin(angle) * 14.5;
      const ay = getTerrainHeight(ax, az);

      const group = new THREE.Group();
      group.position.set(ax, ay, az);
      group.lookAt(center.x, ay, center.z);

      const body = new THREE.Mesh(
        new THREE.ConeGeometry(0.95, 2.6, 8),
        new THREE.MeshStandardMaterial({
          color: '#7c828d',
          roughness: 0.45,
          transparent: true,
          opacity: 0.88,
          flatShading: true,
        })
      );
      body.position.y = 1.3;
      group.add(body);

      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 12, 12),
        new THREE.MeshStandardMaterial({
          color: ASPECT_COLORS[emotion],
          emissive: ASPECT_COLORS[emotion],
          emissiveIntensity: 0.2,
        })
      );
      orb.position.y = 3.0;
      group.add(orb);

      const label = emotion.charAt(0).toUpperCase() + emotion.slice(1);
      const sprite = this.makeLabelSprite(`${label} Aspect`, '♪ Waiting', ASPECT_COLORS[emotion]);
      sprite.position.set(0, 4.1, 0);
      group.add(sprite);

      this.coreAspectMeshes.set(emotion, { group, orb });
      this.root.add(group);
    });
  }

  private buildNpcs(): void {
    for (const npc of WORLD_NPCS) {
      const y = getTerrainHeight(npc.position.x, npc.position.z);
      const group = new THREE.Group();
      group.position.set(npc.position.x, y, npc.position.z);

      if (npc.id === 'npc_moss_strider') {
        // Gentle four-legged woodland creature silhouette!
        const bodyMat = new THREE.MeshStandardMaterial({
          color: npc.cloakColor,
          roughness: 0.75,
          flatShading: true,
        });
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.0, 4, 8), bodyMat);
        torso.rotation.z = Math.PI / 2;
        torso.position.y = 1.35;
        group.add(torso);

        for (const [lx, lz] of [
          [-0.45, -0.3],
          [0.45, -0.3],
          [-0.45, 0.3],
          [0.45, 0.3],
        ]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 1.2, 5), bodyMat);
          leg.position.set(lx, 0.6, lz);
          group.add(leg);
        }

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.9, 6), bodyMat);
        neck.position.set(0.6, 1.9, 0);
        neck.rotation.z = -0.3;
        group.add(neck);
      } else {
        // Expressive woven-cloak NPC figure
        const cloak = new THREE.Mesh(
          new THREE.ConeGeometry(0.75, 1.75, 8),
          new THREE.MeshStandardMaterial({
            color: npc.cloakColor,
            roughness: 0.72,
            flatShading: true,
          })
        );
        cloak.position.y = 0.9;
        group.add(cloak);

        const scarf = new THREE.Mesh(
          new THREE.TorusGeometry(0.38, 0.11, 6, 12),
          new THREE.MeshStandardMaterial({ color: npc.accentColor, roughness: 0.5 })
        );
        scarf.rotation.x = Math.PI / 2;
        scarf.position.y = 1.62;
        group.add(scarf);

        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.34, 10, 10),
          new THREE.MeshStandardMaterial({ color: '#eed7c1', roughness: 0.6 })
        );
        head.position.y = 1.98;
        group.add(head);

        const hat = new THREE.Mesh(
          new THREE.ConeGeometry(0.46, 0.42, 8),
          new THREE.MeshStandardMaterial({ color: npc.accentColor, roughness: 0.6, flatShading: true })
        );
        hat.position.y = 2.32;
        group.add(hat);
      }

      const shortName = npc.name.split(' the ')[0];
      const sprite = this.makeLabelSprite(shortName, npc.initialGlyph, npc.accentColor);
      sprite.position.set(0, 3.1, 0);
      group.add(sprite);

      // Soft contact shadow disc so every NPC feels physically grounded
      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.95, 16),
        new THREE.MeshBasicMaterial({
          color: '#081018',
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.03;
      group.add(shadowDisc);

      this.npcGroups.set(npc.id, {
        group,
        sprite,
        currentBadgeText: `${shortName}|${npc.initialGlyph}|${npc.accentColor}`,
      });
      this.root.add(group);
    }
  }

  private buildSilences(): void {
    for (const sil of SILENCE_ENCOUNTERS) {
      const y = getTerrainHeight(sil.position.x, sil.position.z);
      const group = new THREE.Group();
      group.position.set(sil.position.x, y, sil.position.z);

      let coreMesh: THREE.Mesh;
      if (sil.kind === 'heart_wisp') {
        coreMesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.95, 1),
          new THREE.MeshStandardMaterial({
            color: '#cfd9e8',
            emissive: '#627c9e',
            emissiveIntensity: 0.35,
            transparent: true,
            opacity: 0.78,
          })
        );
        coreMesh.position.y = 1.6;
      } else if (sil.kind === 'harmony_mend') {
        coreMesh = new THREE.Mesh(
          new THREE.TorusGeometry(1.1, 0.18, 8, 18),
          new THREE.MeshStandardMaterial({
            color: '#767b85',
            emissive: '#353a42',
            emissiveIntensity: 0.3,
          })
        );
        coreMesh.position.y = 1.6;
      } else {
        coreMesh = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.35, 1),
          new THREE.MeshStandardMaterial({
            color: '#1e222b',
            emissive: '#2c3445',
            emissiveIntensity: 0.4,
            transparent: true,
            opacity: 0.82,
            flatShading: true,
          })
        );
        coreMesh.position.y = 1.8;
      }
      group.add(coreMesh);

      // Hush boundary ring on ground
      const hushRing = new THREE.Mesh(
        new THREE.RingGeometry(3.4, 3.8, 28),
        new THREE.MeshBasicMaterial({
          color: '#465066',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
        })
      );
      hushRing.rotation.x = -Math.PI / 2;
      hushRing.position.y = 0.15;
      group.add(hushRing);

      const shardMeshes: THREE.Mesh[] = [];
      if (sil.shardOffsets) {
        sil.shardOffsets.forEach((off) => {
          const sx = sil.position.x + off.x;
          const sz = sil.position.z + off.z;
          const sy = getTerrainHeight(sx, sz);
          const shard = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.55, 0),
            new THREE.MeshBasicMaterial({ color: '#ffd97d' })
          );
          shard.position.set(off.x, sy - y + 1.1, off.z);
          group.add(shard);
          shardMeshes.push(shard);
        });
      }

      const triadRings: Array<{ mesh: THREE.Mesh; worldX: number; worldZ: number; stone: StoneId }> = [];
      if (sil.triadOffsets) {
        sil.triadOffsets.forEach((off) => {
          const tx = sil.position.x + off.x;
          const tz = sil.position.z + off.z;
          const ty = getTerrainHeight(tx, tz);
          const stoneColor = RESONANCE_STONES[off.stone - 1].color;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(1.7, 2.25, 24),
            new THREE.MeshBasicMaterial({
              color: stoneColor,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.85,
            })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(off.x, ty - y + 0.18, off.z);
          group.add(ring);
          triadRings.push({ mesh: ring, worldX: tx, worldZ: tz, stone: off.stone });
        });
      }

      this.silenceGroups.set(sil.id, {
        group,
        coreMesh,
        shardMeshes,
        triadRings,
      });
      this.root.add(group);
    }
  }

  private buildLoreMemories(): void {
    for (const mem of LORE_MEMORIES) {
      const y = getTerrainHeight(mem.position.x, mem.position.z);
      const group = new THREE.Group();
      group.position.set(mem.position.x, y, mem.position.z);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({
          color: '#ffe596',
          emissive: '#f5b942',
          emissiveIntensity: 0.85,
          roughness: 0.15,
        })
      );
      gem.position.y = 1.65;
      group.add(gem);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.06, 6, 20),
        new THREE.MeshBasicMaterial({ color: '#fff2c2' })
      );
      halo.position.y = 1.65;
      group.add(halo);

      this.memoryMeshes.set(mem.id, group);
      this.root.add(group);
    }
  }

  private buildOptionalEarTrials(): void {
    for (const trial of OPTIONAL_EAR_TRIALS) {
      const y = getTerrainHeight(trial.position.x, trial.position.z);
      const group = new THREE.Group();
      group.position.set(trial.position.x, y, trial.position.z);

      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.65, 1.3, 8),
        new THREE.MeshStandardMaterial({ color: '#aebcc9', metalness: 0.55, roughness: 0.35 })
      );
      stand.position.y = 0.65;
      group.add(stand);

      const forkArch = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.1, 6, 16, Math.PI),
        new THREE.MeshBasicMaterial({ color: '#d9eeff' })
      );
      forkArch.rotation.z = Math.PI;
      forkArch.position.y = 1.9;
      group.add(forkArch);

      const badge = this.makeLabelSprite('Listening Stone', 'Optional Ear Trial', '#a8cdfa');
      badge.position.set(0, 2.9, 0);
      group.add(badge);

      this.earTrialMeshes.set(trial.id, group);
      this.root.add(group);
    }
  }

  private buildThermalUpdrafts(): void {
    for (const up of THERMAL_UPDRAFTS) {
      const y = getTerrainHeight(up.position.x, up.position.z);
      const group = new THREE.Group();
      group.position.set(up.position.x, y, up.position.z);

      for (let r = 0; r < 3; r++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(up.radius * (0.65 - r * 0.12), 0.12, 6, 24),
          new THREE.MeshBasicMaterial({
            color: '#ffb65c',
            transparent: true,
            opacity: 0.56 - r * 0.1,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 1.2 + r * 3.2;
        group.add(ring);
      }

      this.updraftGroups.set(up.id, group);
      this.root.add(group);
    }
  }

  private buildBeginningBoss(): void {
    const bx = BEGINNING_BOSS_POSITION.x;
    const bz = BEGINNING_BOSS_POSITION.z;
    const by = getTerrainHeight(bx, bz);

    const group = new THREE.Group();
    group.position.set(bx, by, bz);

    // Dark amethyst hush aura ring pressed onto the meadow floor
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 5.4, 40),
      new THREE.MeshBasicMaterial({
        color: '#8f64d6',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.09;
    group.add(aura);
    this.bossAuraRing = aura;

    const innerFloorDisc = new THREE.Mesh(
      new THREE.CircleGeometry(2.75, 28),
      new THREE.MeshBasicMaterial({
        color: '#171124',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    innerFloorDisc.rotation.x = -Math.PI / 2;
    innerFloorDisc.position.y = 0.06;
    group.add(innerFloorDisc);

    // Floating body pivot so the Maestro hovers ominously above the ground
    const bodyPivot = new THREE.Group();
    bodyPivot.position.y = 0.85;
    group.add(bodyPivot);
    this.bossBodyPivot = bodyPivot;

    const obsidianMat = new THREE.MeshStandardMaterial({
      color: '#1d1c2e',
      emissive: '#22153c',
      emissiveIntensity: 0.35,
      roughness: 0.52,
      metalness: 0.28,
      flatShading: true,
    });

    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: '#dfb057',
      emissive: '#785016',
      emissiveIntensity: 0.32,
      roughness: 0.3,
      metalness: 0.72,
    });

    // Sculpted towering cloak silhouette (~6.2m)
    const lowerCloak = new THREE.Mesh(new THREE.ConeGeometry(1.75, 4.1, 8), obsidianMat);
    lowerCloak.position.y = 2.05;
    lowerCloak.castShadow = true;
    bodyPivot.add(lowerCloak);

    // Sculpted mantle shoulders
    const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 0.95, 1.25, 8), obsidianMat);
    shoulders.position.y = 4.25;
    shoulders.castShadow = true;
    bodyPivot.add(shoulders);

    const collarRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.09, 6, 18), goldTrimMat);
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.y = 4.82;
    bodyPivot.add(collarRing);

    // Masked silent conductor visage & fractured crest
    const mask = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.68, 0),
      new THREE.MeshStandardMaterial({
        color: '#dcd6eb',
        emissive: '#593d8c',
        emissiveIntensity: 0.45,
        roughness: 0.25,
        flatShading: true,
      })
    );
    mask.scale.set(0.85, 1.22, 0.78);
    mask.position.y = 5.45;
    bodyPivot.add(mask);

    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.88, 1.15, 6), goldTrimMat);
    crown.position.y = 6.38;
    crown.rotation.y = Math.PI / 6;
    bodyPivot.add(crown);

    // Pulsing dissonant amethyst core heart embedded in chest
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.64, 0),
      new THREE.MeshStandardMaterial({
        color: '#c792ff',
        emissive: '#a25cff',
        emissiveIntensity: 1.35,
        roughness: 0.14,
        metalness: 0.2,
      })
    );
    core.position.set(0, 3.65, 0.62);
    bodyPivot.add(core);
    this.bossCoreMesh = core;

    // Twin tilted gyroscopic baton rings
    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(2.55, 0.085, 8, 36),
      new THREE.MeshStandardMaterial({
        color: '#b47cff',
        emissive: '#7f42d6',
        emissiveIntensity: 0.85,
        metalness: 0.5,
        roughness: 0.25,
      })
    );
    ringA.position.y = 3.75;
    ringA.rotation.x = Math.PI * 0.34;
    bodyPivot.add(ringA);
    this.bossRingA = ringA;

    const ringB = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.065, 8, 40), goldTrimMat);
    ringB.position.y = 3.75;
    ringB.rotation.set(Math.PI * 0.62, 0.4, 0);
    bodyPivot.add(ringB);
    this.bossRingB = ringB;

    // 3 Orbiting Dissonance Shield Shards (one shatters per cleared Boss Phase!)
    const shieldOrbit = new THREE.Group();
    shieldOrbit.position.y = 3.55;
    bodyPivot.add(shieldOrbit);
    this.bossShieldOrbitGroup = shieldOrbit;
    this.bossShieldMeshes = [];

    const shieldMat = new THREE.MeshStandardMaterial({
      color: '#d8b4ff',
      emissive: '#9b59ff',
      emissiveIntensity: 1.1,
      roughness: 0.18,
      metalness: 0.35,
      flatShading: true,
    });

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), shieldMat);
      shard.scale.set(0.8, 1.55, 0.8);
      shard.position.set(Math.cos(ang) * 3.4, Math.sin(ang * 2) * 0.25, Math.sin(ang) * 3.4);
      shieldOrbit.add(shard);
      this.bossShieldMeshes.push(shard);
    }

    // Floating floating title sprite high above the crown
    const label = this.makeLabelSprite('The Hollow Maestro', 'Act I Boss · Sentinel of the Hush', '#c792ff');
    label.scale.set(5.4, 1.62, 1);
    label.position.set(0, 8.75, 0);
    group.add(label);

    this.bossGroup = group;
    this.root.add(group);
  }

  public setBossShieldsVisible(shieldsRemaining: number): void {
    this.bossShieldsCount = Math.max(0, Math.min(3, shieldsRemaining));
    this.bossShieldMeshes.forEach((mesh, idx) => {
      mesh.visible = idx < this.bossShieldsCount;
    });
  }

  public getBeginningBossWorldPosition(): THREE.Vector3 {
    const by = getTerrainHeight(BEGINNING_BOSS_POSITION.x, BEGINNING_BOSS_POSITION.z);
    return new THREE.Vector3(BEGINNING_BOSS_POSITION.x, by + 2.5, BEGINNING_BOSS_POSITION.z);
  }

  public spawnWorldRipple(pos: THREE.Vector3, colorHex: string, maxRadius: number = 9): void {
    // Primary slender luminous acoustic wave ring
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 0.98, 36),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + 0.16, pos.z);
    this.root.add(mesh);
    this.activeWaves.push({
      mesh,
      age: 0,
      duration: 1.15,
      maxRadius,
    });

    // Secondary delicate harmonic echo ring trailing slightly slower
    const echoRing = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 0.84, 32),
      new THREE.MeshBasicMaterial({
        color: '#fff2cc',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    echoRing.rotation.x = -Math.PI / 2;
    echoRing.position.set(pos.x, pos.y + 0.24, pos.z);
    this.root.add(echoRing);
    this.activeWaves.push({
      mesh: echoRing,
      age: 0,
      duration: 1.4,
      maxRadius: maxRadius * 0.72,
    });
  }

  /**
   * Sends out a Harmonic Pulse ring and illuminates a temporary floating guide arc
   * toward the nearest unfound Lore Memory or unresolved Silence.
   */
  public triggerHarmonicPulse(playerPos: THREE.Vector3, state: GameSaveState): string {
    this.spawnWorldRipple(playerPos, '#7ee8e2', 32);

    let bestTarget: { x: number; z: number; label: string; dist: number } | null = null;

    for (const sil of SILENCE_ENCOUNTERS) {
      if (state.resolvedSilences.includes(sil.id)) continue;
      const d = Math.hypot(sil.position.x - playerPos.x, sil.position.z - playerPos.z);
      if (!bestTarget || d < bestTarget.dist) {
        bestTarget = { x: sil.position.x, z: sil.position.z, label: sil.name, dist: d };
      }
    }
    for (const mem of LORE_MEMORIES) {
      if (state.collectedMemories.includes(mem.id)) continue;
      const d = Math.hypot(mem.position.x - playerPos.x, mem.position.z - playerPos.z);
      if (!bestTarget || d < bestTarget.dist) {
        bestTarget = { x: mem.position.x, z: mem.position.z, label: mem.title, dist: d };
      }
    }

    if (this.pulseGuideLine) {
      this.pulseGuideLine.geometry.dispose();
      (this.pulseGuideLine.material as THREE.Material).dispose();
      this.root.remove(this.pulseGuideLine);
      this.pulseGuideLine = null;
    }

    if (!bestTarget) {
      return 'Every Silence and Lore Memory across the eight regions sings in harmony!';
    }

    const pts: THREE.Vector3[] = [];
    const steps = 16;
    const maxReach = Math.min(36, bestTarget.dist);
    const dirX = (bestTarget.x - playerPos.x) / Math.max(1, bestTarget.dist);
    const dirZ = (bestTarget.z - playerPos.z) / Math.max(1, bestTarget.dist);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wx = playerPos.x + dirX * maxReach * t;
      const wz = playerPos.z + dirZ * maxReach * t;
      const wy = getTerrainHeight(wx, wz) + 1.1 + Math.sin(t * Math.PI) * 2.2;
      pts.push(new THREE.Vector3(wx, wy, wz));
    }

    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: '#8cf7eb',
      transparent: true,
      opacity: 0.9,
    });
    this.pulseGuideLine = new THREE.Line(lineGeo, lineMat);
    this.pulseGuideTimer = 4.5;
    this.root.add(this.pulseGuideLine);

    return `Harmonic Pulse echoes toward ${bestTarget.label} (${Math.round(bestTarget.dist)}m away).`;
  }

  /**
   * Updates entity visibility, animations, auto-pickups (shards/waystones),
   * silence proximity intensity, and returns the closest interactable prompt.
   */
  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    isSprinting: boolean,
    state: GameSaveState,
    callbacks: {
      onCollectShard: (silenceId: string, shardIdx: number) => void;
      onDiscoverWaystone: (regionId: RegionId) => void;
      onAutoCollectMemory: (memoryId: string) => void;
    }
  ): {
    nearestInteractable: NearbyInteractable | null;
    nearSilenceIntensity01: number;
    activeUpdraftLift: number;
  } {
    const motionScale = state.accessibility.reduceMotion ? 0.15 : 1.0;
    let best: NearbyInteractable | null = null;
    const consider = (candidate: NearbyInteractable) => {
      if (!best || candidate.distance < best.distance) {
        best = candidate;
      }
    };

    // 1. Shrines, Conduits, Waystones
    for (const regionId of ALL_REGION_IDS) {
      const reg = REGIONS[regionId];
      const shrineDef = REGIONAL_SHRINES[regionId];

      const crystal = this.shrineCrystals.get(regionId);
      if (crystal) {
        const attuned = state.attunedShrines.includes(regionId);
        crystal.rotation.y += dt * (attuned ? 1.4 : 0.45) * motionScale;
        crystal.position.y = 2.1 + Math.sin(elapsed * 2 * motionScale) * 0.18;
        (crystal.material as THREE.MeshStandardMaterial).emissiveIntensity = attuned ? 0.85 : 0.25;

        const d = Math.hypot(playerPos.x - shrineDef.position.x, playerPos.z - shrineDef.position.z);
        if (d < 5.4) {
          consider({
            kind: 'shrine',
            id: regionId,
            label: shrineDef.name,
            sublabel: attuned
              ? `Replay or practice ${reg.emotionLabel} signature melody`
              : `Listen & attune ${reg.name}’s ${reg.emotionLabel} melody`,
            distance: d,
            position: new THREE.Vector3(
              shrineDef.position.x,
              getTerrainHeight(shrineDef.position.x, shrineDef.position.z) + 2,
              shrineDef.position.z
            ),
          });
        }
      }

      const conduit = this.conduitCores.get(regionId);
      if (conduit) {
        const restored = state.restoredConduits.includes(regionId);
        const offsetZ = regionId === 'sound_core' ? 0 : 7.5;
        const cz = shrineDef.conduitPosition.z - offsetZ;
        conduit.rotation.x += dt * (restored ? 1.2 : 0.25) * motionScale;
        conduit.rotation.y += dt * (restored ? 1.5 : 0.35) * motionScale;
        const mat = conduit.material as THREE.MeshStandardMaterial;
        mat.color.set(restored ? reg.palette.landmarkColor : '#7a8088');
        mat.emissiveIntensity = restored ? 0.9 : 0.18;

        const d = Math.hypot(playerPos.x - shrineDef.conduitPosition.x, playerPos.z - cz);
        if (d < 6.2) {
          consider({
            kind: 'conduit',
            id: regionId,
            label: shrineDef.conduitName,
            sublabel: restored
              ? `${reg.name} Conduit sings in ${reg.emotionLabel}`
              : `Awaken ${reg.name}’s Regional Conduit`,
            distance: d,
            position: new THREE.Vector3(
              shrineDef.conduitPosition.x,
              getTerrainHeight(shrineDef.conduitPosition.x, cz) + 2,
              cz
            ),
          });
        }
      }

      const wGem = this.waystoneCrystals.get(regionId);
      if (wGem) {
        const discovered = state.discoveredWaystones.includes(regionId);
        (wGem.material as THREE.MeshBasicMaterial).color.set(
          discovered ? '#7ee8e2' : '#6b7580'
        );
        wGem.rotation.y += dt * 0.9 * motionScale;
        const d = Math.hypot(playerPos.x - reg.waystonePos.x, playerPos.z - reg.waystonePos.z);
        if (d < 9.5 && !discovered) {
          callbacks.onDiscoverWaystone(regionId);
        }
        if (d < 4.5) {
          consider({
            kind: 'waystone',
            id: regionId,
            label: `${reg.name} Waystone`,
            sublabel: 'Open World Map & Regional Harmonic Status',
            distance: d,
            position: new THREE.Vector3(
              reg.waystonePos.x,
              getTerrainHeight(reg.waystonePos.x, reg.waystonePos.z) + 2,
              reg.waystonePos.z
            ),
          });
        }
      }
    }

    // 2. Sound Core 5 Hush Aspects
    for (const [emotion, entry] of this.coreAspectMeshes.entries()) {
      const answered = state.coreAspectsAnswered.includes(emotion);
      (entry.orb.material as THREE.MeshStandardMaterial).emissiveIntensity = answered ? 1.1 : 0.22;
      entry.orb.position.y = 3.0 + Math.sin(elapsed * 2.2 * motionScale) * 0.16;

      const d = Math.hypot(
        playerPos.x - entry.group.position.x,
        playerPos.z - entry.group.position.z
      );
      if (d < 4.8) {
        const title = emotion.charAt(0).toUpperCase() + emotion.slice(1);
        consider({
          kind: 'core_aspect',
          id: emotion,
          label: `${title} Hush Aspect`,
          sublabel: answered
            ? `${title} voice united in the Choir`
            : `Sing the ${title} melody to awaken this Aspect`,
          distance: d,
          position: entry.group.position.clone(),
        });
      }
    }

    // 3. NPCs
    for (const npc of WORLD_NPCS) {
      const entry = this.npcGroups.get(npc.id);
      if (!entry) continue;
      const helped = state.communicatedNpcs.includes(npc.id);
      const shortName = npc.name.split(' the ')[0];
      this.updateNpcSprite(
        npc.id,
        shortName,
        helped ? npc.restoredGlyph : npc.initialGlyph,
        npc.accentColor
      );

      const d = Math.hypot(playerPos.x - npc.position.x, playerPos.z - npc.position.z);
      if (d < 16) {
        // Gently face the traveler
        const targetAngle = Math.atan2(
          playerPos.x - npc.position.x,
          playerPos.z - npc.position.z
        );
        entry.group.rotation.y = targetAngle;
      }
      if (d < 4.8) {
        consider({
          kind: 'npc',
          id: npc.id,
          label: npc.name,
          sublabel: 'Communicate through Melody & Gesture',
          distance: d,
          position: entry.group.position.clone(),
        });
      }
    }

    // 4. Silences & Acoustic Ducking
    let nearSilenceIntensity01 = 0;
    for (const sil of SILENCE_ENCOUNTERS) {
      const entry = this.silenceGroups.get(sil.id);
      if (!entry) continue;

      const resolved = state.resolvedSilences.includes(sil.id);
      entry.group.visible = !resolved;
      if (resolved) continue;

      const d = Math.hypot(playerPos.x - sil.position.x, playerPos.z - sil.position.z);
      if (d < 26) {
        nearSilenceIntensity01 = Math.max(nearSilenceIntensity01, 1 - d / 26);
      }

      // Shy Heart-Wisp curls inward if the player sprints close to it!
      if (sil.kind === 'heart_wisp') {
        const startled = d < 9.5 && isSprinting;
        const targetScale = startled ? 0.42 : 1.0 + Math.sin(elapsed * 2.5 * motionScale) * 0.08;
        entry.coreMesh.scale.setScalar(targetScale);
      } else {
        entry.coreMesh.rotation.y += dt * 0.8 * motionScale;
      }

      // Collectible Harmony-Mend shards
      if (sil.shardOffsets) {
        const collected = state.collectedShards[sil.id] ?? [];
        entry.shardMeshes.forEach((mesh, idx) => {
          const isTaken = collected.includes(idx);
          mesh.visible = !isTaken;
          if (!isTaken) {
            mesh.rotation.y += dt * 1.8 * motionScale;
            const sx = sil.position.x + sil.shardOffsets![idx].x;
            const sz = sil.position.z + sil.shardOffsets![idx].z;
            if (Math.hypot(playerPos.x - sx, playerPos.z - sz) < 2.9) {
              callbacks.onCollectShard(sil.id, idx);
            }
          }
        });
      }

      // Triad Spatial Positioning detection
      let stoodTriadStone: StoneId | undefined;
      for (const tr of entry.triadRings) {
        const td = Math.hypot(playerPos.x - tr.worldX, playerPos.z - tr.worldZ);
        const inside = td < 2.5;
        tr.mesh.scale.setScalar(inside ? 1.16 : 1.0);
        if (inside) {
          stoodTriadStone = tr.stone;
        }
      }

      const interactRadius = sil.kind === 'triad_position' ? 16.5 : 5.6;
      if (d < interactRadius) {
        consider({
          kind: 'silence',
          id: sil.id,
          label: sil.name,
          sublabel:
            sil.kind === 'triad_position' && stoodTriadStone
              ? `Standing in Stone ${stoodTriadStone} Ring — Play Stone ${stoodTriadStone} or Interact`
              : 'Resolve Silence through Melody & Listening',
          distance: sil.kind === 'triad_position' ? Math.max(2.0, d * 0.35) : d,
          position: entry.group.position.clone(),
          activeTriadStone: stoodTriadStone,
        });
      }
    }

    // 4b. Beginning Storyline Boss: The Hollow Maestro
    if (this.bossGroup) {
      const bossDefeated = state.defeatedBosses.includes(BEGINNING_BOSS_ID);
      this.bossGroup.visible = !bossDefeated;
      if (!bossDefeated) {
        const bx = BEGINNING_BOSS_POSITION.x;
        const bz = BEGINNING_BOSS_POSITION.z;
        const d = Math.hypot(playerPos.x - bx, playerPos.z - bz);

        if (d < 30) {
          nearSilenceIntensity01 = Math.max(nearSilenceIntensity01, (1 - d / 30) * 0.92);
        }

        // Smoothly face the Traveler when approached
        if (d < 38) {
          const faceAngle = Math.atan2(playerPos.x - bx, playerPos.z - bz);
          this.bossGroup.rotation.y = faceAngle;
        }

        if (this.bossBodyPivot) {
          this.bossBodyPivot.position.y =
            0.85 + (state.accessibility.reduceMotion ? 0 : Math.sin(elapsed * 1.9) * 0.28);
        }
        if (this.bossCoreMesh) {
          this.bossCoreMesh.rotation.y += dt * 1.4 * motionScale;
          const corePulse = 1 + Math.sin(elapsed * 3.8 * motionScale) * 0.1;
          this.bossCoreMesh.scale.setScalar(corePulse);
        }
        if (this.bossRingA) {
          this.bossRingA.rotation.z += dt * 0.72 * motionScale;
          this.bossRingA.rotation.y += dt * 0.42 * motionScale;
        }
        if (this.bossRingB) {
          this.bossRingB.rotation.z -= dt * 0.56 * motionScale;
        }
        if (this.bossShieldOrbitGroup) {
          this.bossShieldOrbitGroup.rotation.y += dt * 1.05 * motionScale;
          this.bossShieldMeshes.forEach((m, i) => {
            m.rotation.y += dt * 2.1 * motionScale;
            m.position.y = Math.sin(elapsed * 2.5 + i * 2.1) * 0.35;
          });
        }
        if (this.bossAuraRing) {
          const auraScale = 1 + Math.sin(elapsed * 2.4 * motionScale) * 0.05;
          this.bossAuraRing.scale.setScalar(auraScale);
        }

        if (d < 8.6) {
          consider({
            kind: 'boss',
            id: BEGINNING_BOSS_ID,
            label: HOLLOW_MAESTRO_BOSS.name,
            sublabel: 'Confront the Sentinel of the Hush · 3-Phase Musical Boss',
            distance: Math.max(1.5, d * 0.45),
            position: this.bossGroup.position.clone().add(new THREE.Vector3(0, 3.2, 0)),
          });
        }
      }
    }

    // 5. Collectible Lore Memories
    for (const mem of LORE_MEMORIES) {
      const group = this.memoryMeshes.get(mem.id);
      if (!group) continue;
      const found = state.collectedMemories.includes(mem.id);
      group.visible = !found;
      if (found) continue;

      group.rotation.y += dt * 1.2 * motionScale;
      const d = Math.hypot(playerPos.x - mem.position.x, playerPos.z - mem.position.z);
      if (d < 2.5) {
        callbacks.onAutoCollectMemory(mem.id);
      } else if (d < 5.0) {
        consider({
          kind: 'memory',
          id: mem.id,
          label: mem.title,
          sublabel: 'Collect Resonance Lore Memory',
          distance: d,
          position: group.position.clone(),
        });
      }
    }

    // 6. Optional Ear-Training Trials
    for (const trial of OPTIONAL_EAR_TRIALS) {
      const group = this.earTrialMeshes.get(trial.id);
      if (!group) continue;
      const d = Math.hypot(playerPos.x - trial.position.x, playerPos.z - trial.position.z);
      if (d < 4.8) {
        const done = state.completedEarTrials.includes(trial.id);
        consider({
          kind: 'ear_trial',
          id: trial.id,
          label: trial.title,
          sublabel: done
            ? 'Optional Trial Complete — Replay anytime'
            : 'Optional Ear-Training Trial (Never gates story)',
          distance: d,
          position: group.position.clone(),
        });
      }
    }

    // 7. Thermal Updrafts
    let activeUpdraftLift = 0;
    for (const up of THERMAL_UPDRAFTS) {
      const group = this.updraftGroups.get(up.id);
      if (!group) continue;
      const isLit =
        !up.requiresCourageOrRestore ||
        state.communicatedNpcs.includes('npc_taro') ||
        state.communicatedNpcs.includes('npc_rhea') ||
        state.restoredConduits.includes(up.regionId);
      group.visible = isLit;
      if (!isLit) continue;

      group.rotation.y += dt * 2.2 * motionScale;
      const d = Math.hypot(playerPos.x - up.position.x, playerPos.z - up.position.z);
      if (d < up.radius) {
        activeUpdraftLift = Math.max(activeUpdraftLift, up.liftVelocity);
      }
    }

    // 8. Update 3D ground wave ripples
    for (let i = this.activeWaves.length - 1; i >= 0; i--) {
      const w = this.activeWaves[i];
      w.age += dt;
      const t = w.age / w.duration;
      if (t >= 1) {
        w.mesh.geometry.dispose();
        (w.mesh.material as THREE.Material).dispose();
        this.root.remove(w.mesh);
        this.activeWaves.splice(i, 1);
        continue;
      }
      const scale = 1 + t * w.maxRadius * (state.accessibility.reduceMotion ? 0.35 : 1);
      w.mesh.scale.setScalar(scale);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }

    if (this.pulseGuideLine) {
      this.pulseGuideTimer -= dt;
      if (this.pulseGuideTimer <= 0) {
        this.pulseGuideLine.geometry.dispose();
        (this.pulseGuideLine.material as THREE.Material).dispose();
        this.root.remove(this.pulseGuideLine);
        this.pulseGuideLine = null;
      } else {
        (this.pulseGuideLine.material as THREE.LineBasicMaterial).opacity = Math.min(
          0.9,
          this.pulseGuideTimer * 0.4
        );
      }
    }

    _tmpVec.copy(playerPos);
    return {
      nearestInteractable: best,
      nearSilenceIntensity01,
      activeUpdraftLift,
    };
  }
}
