import './styles/main.css';
import { SoundEngine } from './audio/SoundEngine';
import { GameStateManager } from './core/GameStateManager';
import { REGIONS } from './core/regions';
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
      (msg) => this.ui.showToast(msg),
      (isDoubleLeap) => {
        if (this.stateMgr.getState().onboardingStep === 1) {
          this.stateMgr.getState().onboardingStep = 2;
          this.ui.renderCenterPrompts();
        }
        if (isDoubleLeap) {
          this.sound.playUiSound('confirm');
          this.entities.spawnWorldRipple(this.player.position, '#8cf7eb', 5.5);
        }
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
        this.player.teleportTo(fresh.playerPosition.x, fresh.playerPosition.z);
        this.compassFocusPos = null;
        this.refreshTerrainRestorationIfNeeded(true);
        saveGameToStorage(this.stateMgr.getState());
      },
      onContinueGame: () => {
        const saved = loadGameFromStorage();
        if (saved) {
          this.stateMgr.replaceState(saved);
          this.player.teleportTo(saved.playerPosition.x, saved.playerPosition.z);
          this.sound.setSettings(saved.audio);
          this.sound.setEquippedInstrument(saved.equippedInstrument);
          this.refreshTerrainRestorationIfNeeded(true);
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
      onFastTravelToWaystone: (regionId) => {
        const wp = REGIONS[regionId].waystonePos;
        this.player.teleportTo(wp.x + 2.2, wp.z + 2.2);
        this.sound.playUiSound('restore_bloom');
        this.entities.spawnWorldRipple(this.player.position, '#7ee8e2', 12);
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
        this.entities.spawnWorldRipple(this.player.position, colorHex, 6.5);
      },
    });

    this.stateMgr.subscribe(() => {
      this.refreshTerrainRestorationIfNeeded(false);
    });
    this.refreshTerrainRestorationIfNeeded(true);

    requestAnimationFrame(this.tick);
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
    const msg = this.entities.triggerHarmonicPulse(this.player.position, st);
    this.ui.showToast(msg);
  }

  private handleWorldSingMelody(melody: MelodyDef): void {
    const st = this.stateMgr.getState();
    this.sound.setEquippedInstrument(st.equippedInstrument);
    this.entities.spawnWorldRipple(this.player.position, '#ffd166', 14);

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
        this.entities.spawnWorldRipple(this.player.position, REGIONS[regId].palette.landmarkColor, 26);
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
    this.entities.spawnWorldRipple(this.player.position, '#ffe596', 9);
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
          this.ui.showToast(`Collected resonant chime-shard (${count}/3)!`);
          saveGameToStorage(st);
        },
        onDiscoverWaystone: (regionId) => {
          if (this.stateMgr.discoverWaystone(regionId)) {
            this.sound.playUiSound('confirm');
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
      this.getEchoGuidanceTarget()
    );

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
        this.ui.showToast(`Entering ${reg.name} — ${reg.emotionLabel} (${reg.landmarkName})`);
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
      this.sound.updateWorldAudio(dt, {
        regionId: st.currentRegion,
        restorationPercent: activeRestoration,
        nearSilence01: entityFrame.nearSilenceIntensity01,
        weather: REGIONS[st.currentRegion].weather,
      });

      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 12) {
        this.autoSaveTimer = 0;
        this.syncPlayerTransformIntoState();
        saveGameToStorage(st);
      }
    }

    this.worldScene.render();
    requestAnimationFrame(this.tick);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  new SoundCoreAdventureApp();
});
