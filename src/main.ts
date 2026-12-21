import './styles/main.css';
import { SoundEngine } from './audio/SoundEngine';
import { CompassTargetInput, getNextTimeOfDayPreset } from './core/atmosphere';
import { GameStateManager } from './core/GameStateManager';
import { ALL_REGION_IDS, REGIONS } from './core/regions';
import {
  createInitialGameState,
  loadGameFromStorage,
  resetSavedGame,
  saveGameToStorage,
} from './core/saveSystem';
import { EmotionId, MelodyDef, RegionId } from './core/types';
import {
  getRegionAtPosition,
  LORE_MEMORIES,
  REGIONAL_SHRINES,
  SILENCE_ENCOUNTERS,
  WORLD_NPCS,
} from './core/worldData';
import { TouchControls } from './ui/TouchControls';
import { UIManager } from './ui/UIManager';
import { PlayerController } from './world/PlayerController';
import { NearbyInteractable, WorldEntities } from './world/WorldEntities';
import { WorldScene } from './world/WorldScene';

class SoundCoreAdventureApp {
  private readonly sound = new SoundEngine();
  private readonly stateMgr: GameStateManager;
  private readonly worldScene: WorldScene;
  private readonly entities: WorldEntities;
  private readonly player: PlayerController;
  private readonly touchControls: TouchControls;
  private readonly ui: UIManager;

  private lastFrameTime = performance.now();
  private elapsedSeconds = 0;
  private autoSaveTimer = 0;
  private compassUpdateTimer = 0;
  private onboardingWalkAccum = 0;
  private latestNearby: NearbyInteractable | null = null;
  private compassFocusPos: { x: number; z: number } | null = null;
  private lastRestoredSignature = '';

  constructor() {
    const canvasRoot = document.getElementById('canvas-root')!;
    const rippleLayer = document.getElementById('sound-ripple-layer')!;
    const uiRoot = document.getElementById('ui-root')!;

    const existingSave = loadGameFromStorage();
    this.stateMgr = new GameStateManager(existingSave ?? createInitialGameState());

    this.worldScene = new WorldScene(canvasRoot);
    this.entities = new WorldEntities(this.worldScene.scene);

    this.player = new PlayerController(
      this.worldScene.scene,
      this.worldScene.renderer.domElement,
      {
        onBoundaryNotice: (msg) => this.ui.showToast(msg),
        onJumpChime: (isDoubleLeap) => {
          if (this.stateMgr.getState().onboardingStep === 1) {
            this.stateMgr.getState().onboardingStep = 2;
            this.ui.renderCenterPrompts();
          }
          if (isDoubleLeap) {
            this.sound.playUiSound('confirm');
            this.entities.spawnWorldRipple(this.player.position, '#8cf7eb', 5.8);
            this.worldScene.triggerWorldResonance(this.player.position, '#8cf7eb', 0.85);
          }
        },
        onFootstep: (surface, isSprinting) => {
          if (this.ui.getActiveModal() !== 'none') return;
          this.sound.playFootstep(surface, isSprinting);
          if (surface === 'water') {
            this.entities.spawnWorldRipple(this.player.position, '#7ee8e2', isSprinting ? 3.2 : 2.1);
          }
        },
        onLand: (surface, impactSpeed) => {
          if (this.ui.getActiveModal() !== 'none') return;
          this.sound.playLanding(surface, impactSpeed);
          if (surface === 'water' || impactSpeed > 9.5) {
            this.entities.spawnWorldRipple(
              this.player.position,
              surface === 'water' ? '#8bf2eb' : '#f2d99a',
              surface === 'water' ? 4.4 : 2.8
            );
          }
        },
      }
    );

    const initPos = this.stateMgr.getState().playerPosition;
    this.player.teleportTo(initPos.x, initPos.z);
    this.player.yaw = this.stateMgr.getState().playerYaw;

    this.sound.setSettings(this.stateMgr.getState().audio);
    this.sound.setEquippedInstrument(this.stateMgr.getState().equippedInstrument);

    let touchSprintActive = false;
    this.touchControls = new TouchControls(uiRoot, {
      onMove: (nx, ny) => this.player.setTouchMove(nx, ny),
      onJumpState: (held) => this.player.setTouchJump(held),
      onToggleSprint: () => {
        touchSprintActive = !touchSprintActive;
        this.player.setTouchSprint(touchSprintActive);
        return touchSprintActive;
      },
      onInteract: () => this.handleInteractNearby(),
      onPulse: () => this.handleHarmonicPulse(),
    });

    this.ui = new UIManager(uiRoot, rippleLayer, this.stateMgr, this.sound, {
      onStartNewGame: () => {
        const fresh = createInitialGameState();
        // Preserve user's current audio & accessibility choices when starting a new game
        fresh.audio = { ...this.stateMgr.getState().audio };
        fresh.accessibility = { ...this.stateMgr.getState().accessibility };
        this.stateMgr.replaceState(fresh);
        this.player.clearHeldInputs();
        this.player.teleportTo(fresh.playerPosition.x, fresh.playerPosition.z);
        this.player.yaw = Math.PI * 1.25;
        this.player.cameraYaw = 0.85; // Frame the Canopy Harp-Tree & Shrine ahead!
        this.player.cameraPitch = 0.22;
        this.player.snapCamera(this.worldScene.camera);
        this.compassFocusPos = null;
        this.refreshTerrainRestorationIfNeeded(true);
        saveGameToStorage(this.stateMgr.getState());
        this.sound.playRegionWelcomeChord(REGIONS[fresh.currentRegion].modeId);
        this.ui.showRegionArrival(fresh.currentRegion);
      },
      onContinueGame: () => {
        const saved = loadGameFromStorage();
        if (saved) {
          this.stateMgr.replaceState(saved);
          this.player.clearHeldInputs();
          this.player.teleportTo(saved.playerPosition.x, saved.playerPosition.z);
          this.player.yaw = saved.playerYaw;
          this.player.cameraPitch = 0.26;
          this.player.snapCamera(this.worldScene.camera);
          this.sound.setSettings(saved.audio);
          this.sound.setEquippedInstrument(saved.equippedInstrument);
          this.refreshTerrainRestorationIfNeeded(true);
          this.sound.playRegionWelcomeChord(REGIONS[saved.currentRegion].modeId);
          this.ui.showRegionArrival(saved.currentRegion);
        }
      },
      onResetSaveData: () => {
        resetSavedGame();
        const fresh = createInitialGameState();
        this.stateMgr.replaceState(fresh);
        this.player.teleportTo(fresh.playerPosition.x, fresh.playerPosition.z);
        this.refreshTerrainRestorationIfNeeded(true);
      },
      onSaveNow: () => {
        this.syncPlayerTransformIntoState();
        saveGameToStorage(this.stateMgr.getState());
      },
      onInteractNearby: () => this.handleInteractNearby(),
      onTriggerPulse: () => this.handleHarmonicPulse(),
      onCycleTimeOfDay: () => {
        const st = this.stateMgr.getState();
        const nextPreset = getNextTimeOfDayPreset(st.timeOfDay);
        st.timeOfDay = nextPreset.timeOfDay;
        this.sound.playUiSound('confirm');
        this.ui.renderHudAndStones();
        this.ui.showToast(`Sky shifted to ${nextPreset.label}.`, 2600);
        saveGameToStorage(st);
      },
      onFastTravelToWaystone: (regionId) => {
        const wp = REGIONS[regionId].waystonePos;
        this.player.teleportTo(wp.x + 2.2, wp.z + 2.2);
        this.player.snapCamera(this.worldScene.camera);
        this.sound.playUiSound('restore_bloom');
        this.sound.playRegionWelcomeChord(REGIONS[regionId].modeId);
        this.entities.spawnWorldRipple(this.player.position, '#7ee8e2', 13);
        this.worldScene.triggerWorldResonance(this.player.position, '#7ee8e2', 1.2);
        this.ui.triggerHarmonyScreenBloom();
        this.ui.showRegionArrival(regionId);
        this.ui.showToast(`Waystone Song carried you to ${REGIONS[regionId].name}.`);
        this.syncPlayerTransformIntoState();
        saveGameToStorage(this.stateMgr.getState());
      },
      onSetCompassFocus: (pos) => {
        this.compassFocusPos = pos;
      },
      onToggleTouchControls: () => {
        const next = !this.touchControls.isVisible();
        this.touchControls.setVisible(next);
        return next;
      },
      isTouchControlsVisible: () => this.touchControls.isVisible(),
      onWorldSingMelody: (melody) => this.handleWorldSingMelody(melody),
      onPlayerStoneWorldRipple: (colorHex) => {
        this.entities.spawnWorldRipple(this.player.position, colorHex, 6.8);
        this.worldScene.triggerWorldResonance(this.player.position, colorHex, 0.85);
        this.player.pulseResonance(colorHex);
      },
    });

    this.stateMgr.subscribe(() => {
      this.refreshTerrainRestorationIfNeeded(false);
    });
    this.refreshTerrainRestorationIfNeeded(true);

    // Optional URL param ?autostart=1 to step directly into the world
    if (new URLSearchParams(window.location.search).get('autostart') === '1') {
      this.ui.startFromTitle(false);
    }

    this.worldScene.scheduleNextFrame(this.tick);
  }

  private refreshTerrainRestorationIfNeeded(force: boolean): void {
    const map: Record<RegionId, number> = {
      whispering_grove: this.stateMgr.getRegionRestoration('whispering_grove'),
      stillwater_lake: this.stateMgr.getRegionRestoration('stillwater_lake'),
      rain_hollow: this.stateMgr.getRegionRestoration('rain_hollow'),
      ember_peaks: this.stateMgr.getRegionRestoration('ember_peaks'),
      crystal_spires: this.stateMgr.getRegionRestoration('crystal_spires'),
      sound_core: this.stateMgr.getRegionRestoration('sound_core'),
      amber_dunes: this.stateMgr.getRegionRestoration('amber_dunes'),
      astral_observatory: this.stateMgr.getRegionRestoration('astral_observatory'),
    };
    const sig = Object.values(map).join(',');
    if (force || sig !== this.lastRestoredSignature) {
      this.lastRestoredSignature = sig;
      this.worldScene.refreshTerrainColors(map);
    }
  }

  private syncPlayerTransformIntoState(): void {
    const st = this.stateMgr.getState();
    st.playerPosition = {
      x: Number(this.player.position.x.toFixed(2)),
      y: Number(this.player.position.y.toFixed(2)),
      z: Number(this.player.position.z.toFixed(2)),
    };
    st.playerYaw = Number(this.player.yaw.toFixed(3));
  }

  private handleHarmonicPulse(): void {
    const st = this.stateMgr.getState();
    if (!st.unlockedAbilities.includes('harmonic_pulse')) {
      this.ui.showToast('Harmonic Pulse unlocks at Resonance Level 2 (120 XP)!');
      return;
    }
    this.sound.playUiSound('pulse');
    this.worldScene.triggerWorldResonance(this.player.position, '#7cebe4', 1.35);
    this.player.pulseResonance('#7cebe4');
    const msg = this.entities.triggerHarmonicPulse(this.player.position, st);
    this.ui.showToast(msg);
  }

  private handleWorldSingMelody(melody: MelodyDef): void {
    const st = this.stateMgr.getState();
    this.sound.setEquippedInstrument(st.equippedInstrument);
    this.entities.spawnWorldRipple(this.player.position, '#ffd166', 14);
    this.worldScene.triggerWorldResonance(this.player.position, '#ffd166', 1.25);
    this.player.pulseResonance('#ffd166');

    this.sound.playMelodySequence(melody.notes, melody.modeId, {
      source: 'player',
      stepMs: 260,
      onComplete: () => {
        // Check if standing gently near a shy Heart-Wisp Silence!
        for (const sil of SILENCE_ENCOUNTERS) {
          if (
            sil.kind === 'heart_wisp' &&
            !st.resolvedSilences.includes(sil.id) &&
            sil.requiredEmotion === melody.emotion
          ) {
            const d = Math.hypot(
              this.player.position.x - sil.position.x,
              this.player.position.z - sil.position.z
            );
            if (d < 9.5 && !this.player.isSprinting) {
              this.stateMgr.resolveSilence(sil.id);
              this.sound.playUiSound('restore_bloom');
              this.entities.spawnWorldRipple(this.player.position, '#7ee8e2', 16);
              this.worldScene.triggerWorldResonance(this.player.position, '#7ee8e2', 1.45);
              this.ui.triggerHarmonyScreenBloom();
              this.ui.showToast(`Your ${melody.emotionLabel} song comforted ${sil.name}!`);
              saveGameToStorage(this.stateMgr.getState());
              return;
            }
          }
        }
        // Check if standing near an NPC!
        for (const npc of WORLD_NPCS) {
          const d = Math.hypot(
            this.player.position.x - npc.position.x,
            this.player.position.z - npc.position.z
          );
          if (d < 8.5) {
            const { response } = this.stateMgr.communicateMelodyToNpc(npc.id, melody);
            this.sound.playNpcReply(npc, response.replyNotes, REGIONS[npc.regionId].modeId);
            this.worldScene.triggerWorldResonance(this.player.position, '#f7d07a', 1.0);
            this.ui.showToast(`${npc.name}: ${response.caption}`);
            saveGameToStorage(this.stateMgr.getState());
            return;
          }
        }
        this.ui.showToast(`Sang "${melody.title}" (${melody.emotionLabel}) — “${melody.meaning}”`);
      },
    });
  }

  private handleInteractNearby(): void {
    if (!this.latestNearby) return;
    const target = this.latestNearby;

    switch (target.kind) {
      case 'shrine':
        this.ui.openShrineEncounter(target.id as RegionId);
        break;
      case 'conduit': {
        const regId = target.id as RegionId;
        const res = this.stateMgr.restoreConduit(regId);
        if (!res.success) {
          this.sound.playUiSound('gentle_miss');
          this.ui.showToast(res.reason ?? 'Not ready to restore this Conduit yet.');
          return;
        }
        this.sound.playUiSound('restore_bloom');
        this.sound.playRegionWelcomeChord(REGIONS[regId].modeId);
        this.entities.spawnWorldRipple(this.player.position, REGIONS[regId].palette.landmarkColor, 26);
        this.worldScene.triggerWorldResonance(
          this.player.position,
          REGIONS[regId].palette.landmarkColor,
          1.7
        );
        this.ui.triggerHarmonyScreenBloom();
        this.syncPlayerTransformIntoState();
        saveGameToStorage(this.stateMgr.getState());

        if (res.changes.triggeredSoundCoreEnding) {
          this.ui.showEndingScreen('core');
        } else if (res.changes.triggeredTrueCompletion) {
          this.ui.showEndingScreen('epilogue');
        } else {
          const instMsg =
            res.changes.newlyUnlockedInstruments.length > 0
              ? ` Unlocked new instrument voice!`
              : '';
          this.ui.showToast(
            `${REGIONS[regId].name} Conduit Restored! ${REGIONS[regId].restorationDescription}${instMsg}`,
            5500
          );
        }
        break;
      }
      case 'core_aspect':
        this.ui.openCoreAspectDialogue(target.id as EmotionId);
        break;
      case 'npc':
        this.ui.openNpcDialogue(target.id);
        break;
      case 'silence':
        this.ui.openSilenceEncounter(target.id, target.activeTriadStone);
        break;
      case 'memory':
        this.collectLoreMemoryWithToast(target.id);
        break;
      case 'ear_trial':
        this.ui.openOptionalEarTrial(target.id);
        break;
      case 'waystone':
        this.ui.openModal('map');
        break;
    }
  }

  private collectLoreMemoryWithToast(memoryId: string): void {
    const def = LORE_MEMORIES.find((m) => m.id === memoryId);
    if (!def) return;
    this.stateMgr.collectMemory(memoryId);
    this.sound.playUiSound('restore_bloom');
    this.entities.spawnWorldRipple(this.player.position, '#ffe596', 9.5);
    this.worldScene.triggerWorldResonance(this.player.position, '#ffe596', 1.15);
    saveGameToStorage(this.stateMgr.getState());
    this.ui.showToast(`Collected ${def.title} — “${def.excerpt}”`, 6000);
  }

  private getEchoGuidanceTarget(): { x: number; z: number } | null {
    const st = this.stateMgr.getState();
    if (st.onboardingStep <= 2) {
      return REGIONAL_SHRINES.whispering_grove.position;
    }
    if (st.onboardingStep === 3) {
      return WORLD_NPCS[0].position; // Lina
    }
    if (st.onboardingStep === 4) {
      return REGIONAL_SHRINES.whispering_grove.conduitPosition;
    }
    return this.compassFocusPos;
  }

  private buildCompassTargets(): CompassTargetInput[] {
    const st = this.stateMgr.getState();
    const targets: CompassTargetInput[] = [];

    const echoFocus = this.getEchoGuidanceTarget();
    if (echoFocus) {
      targets.push({
        id: 'echo_focus',
        label: 'Focus',
        x: echoFocus.x,
        z: echoFocus.z,
        kind: 'focus',
        color: '#f7d277',
      });
    }

    // Current region's Shrine (if unattuned) and Conduit (if unrestored)
    const curShrine = REGIONAL_SHRINES[st.currentRegion];
    if (!st.attunedShrines.includes(st.currentRegion)) {
      targets.push({
        id: `shrine_${st.currentRegion}`,
        label: curShrine.name,
        x: curShrine.position.x,
        z: curShrine.position.z,
        kind: 'shrine',
        color: '#78ebe3',
      });
    } else if (!st.restoredConduits.includes(st.currentRegion)) {
      targets.push({
        id: `conduit_${st.currentRegion}`,
        label: REGIONS[st.currentRegion].landmarkName,
        x: curShrine.conduitPosition.x,
        z: curShrine.conduitPosition.z,
        kind: 'landmark',
        color: REGIONS[st.currentRegion].palette.landmarkColor,
      });
    }

    // Nearest unresolved Silence within 120m
    let nearestSil: (typeof SILENCE_ENCOUNTERS)[number] | null = null;
    let nearestSilDist = 120;
    for (const sil of SILENCE_ENCOUNTERS) {
      if (st.resolvedSilences.includes(sil.id)) continue;
      const d = Math.hypot(
        sil.position.x - this.player.position.x,
        sil.position.z - this.player.position.z
      );
      if (d < nearestSilDist) {
        nearestSilDist = d;
        nearestSil = sil;
      }
    }
    if (nearestSil) {
      targets.push({
        id: nearestSil.id,
        label: nearestSil.name,
        x: nearestSil.position.x,
        z: nearestSil.position.z,
        kind: 'silence',
        color: '#c88cff',
      });
    }

    // Nearest neighboring unlocked landmark
    let nearestRegId: RegionId | null = null;
    let nearestRegDist = Infinity;
    for (const rId of ALL_REGION_IDS) {
      if (rId === st.currentRegion || !this.stateMgr.isRegionAccessible(rId)) continue;
      const c = REGIONS[rId].center;
      const d = Math.hypot(c.x - this.player.position.x, c.z - this.player.position.z);
      if (d < nearestRegDist) {
        nearestRegDist = d;
        nearestRegId = rId;
      }
    }
    if (nearestRegId) {
      const reg = REGIONS[nearestRegId];
      targets.push({
        id: `landmark_${nearestRegId}`,
        label: reg.name,
        x: reg.center.x,
        z: reg.center.z,
        kind: 'landmark',
        color: reg.palette.landmarkColor,
      });
    }

    return targets;
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsedSeconds += dt;

    const st = this.stateMgr.getState();
    const inGame = this.ui.getActiveModal() !== 'title';

    if (inGame) {
      st.playTimeSeconds += dt;
      // Gentle 12-minute day/night cycle
      st.timeOfDay = (st.timeOfDay + dt / 720) % 1;
    }

    this.player.movementEnabled = this.ui.isMovementAllowed();

    const entityFrame = this.entities.update(
      dt,
      this.elapsedSeconds,
      this.player.position,
      this.player.isSprinting,
      st,
      {
        onCollectShard: (silenceId, shardIdx) => {
          const count = this.stateMgr.collectSilenceShard(silenceId, shardIdx);
          this.sound.playUiSound('confirm');
          this.worldScene.triggerWorldResonance(this.player.position, '#7cebe4', 0.9);
          this.ui.showToast(`Collected resonant chime-shard (${count}/3)!`);
          saveGameToStorage(st);
        },
        onDiscoverWaystone: (regionId) => {
          if (this.stateMgr.discoverWaystone(regionId)) {
            this.sound.playUiSound('confirm');
            this.worldScene.triggerWorldResonance(this.player.position, '#f7d277', 1.1);
            this.ui.showToast(`Discovered ${REGIONS[regionId].name} Waystone!`);
            saveGameToStorage(st);
          }
        },
        onAutoCollectMemory: (memoryId) => {
          this.collectLoreMemoryWithToast(memoryId);
        },
      }
    );

    this.latestNearby = entityFrame.nearestInteractable;
    this.ui.setNearbyInteractable(this.latestNearby);

    const moveStats = this.player.update(
      dt,
      this.elapsedSeconds,
      this.worldScene.camera,
      this.worldScene.colliders,
      st,
      entityFrame.activeUpdraftLift,
      this.getEchoGuidanceTarget(),
      inGame
    );

    if (!inGame) {
      this.worldScene.applyTitleCameraTour(this.elapsedSeconds, st.accessibility.reduceMotion);
    }

    // Advance organic step 0 onboarding after walking 9 meters
    if (inGame && st.onboardingStep === 0 && moveStats.movedDistance > 0) {
      this.onboardingWalkAccum += moveStats.movedDistance;
      if (this.onboardingWalkAccum >= 9) {
        st.onboardingStep = 1;
        this.ui.renderCenterPrompts();
      }
    }

    // Detect seamless region transitions across the continuous open world
    const nextRegion = getRegionAtPosition(this.player.position.x, this.player.position.z);
    if (nextRegion !== st.currentRegion) {
      st.currentRegion = nextRegion;
      this.ui.renderHudAndStones();
      if (inGame) {
        const reg = REGIONS[nextRegion];
        this.sound.playRegionWelcomeChord(reg.modeId);
        this.ui.showRegionArrival(nextRegion);
      }
    }

    const activeRestoration = this.stateMgr.getRegionRestoration(st.currentRegion);

    this.worldScene.update(dt, this.elapsedSeconds, {
      timeOfDay: st.timeOfDay,
      activeRegion: st.currentRegion,
      regionRestoration: activeRestoration,
      restoredConduits: st.restoredConduits,
      soundCoreCompleted: st.soundCoreCompleted,
      playerPos: this.player.position,
      reduceMotion: st.accessibility.reduceMotion,
    });

    if (inGame) {
      this.ui.updateAtmosphereVignette(entityFrame.nearSilenceIntensity01);

      this.compassUpdateTimer += dt;
      if (this.compassUpdateTimer >= 0.065) {
        this.compassUpdateTimer = 0;
        this.ui.updateHorizonCompass(
          this.player.position.x,
          this.player.position.z,
          this.player.yaw,
          this.buildCompassTargets()
        );
      }

      this.sound.updateWorldAudio(dt, {
        regionId: st.currentRegion,
        restorationPercent: activeRestoration,
        nearSilence01: entityFrame.nearSilenceIntensity01,
        weather: REGIONS[st.currentRegion].weather,
        isGliding: this.player.isGliding,
        inUpdraft: entityFrame.activeUpdraftLift > 0,
      });

      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 12) {
        this.autoSaveTimer = 0;
        this.syncPlayerTransformIntoState();
        saveGameToStorage(st);
      }
    } else {
      this.ui.updateAtmosphereVignette(0);
    }

    this.worldScene.render();
    this.worldScene.scheduleNextFrame(this.tick);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  new SoundCoreAdventureApp();
});
