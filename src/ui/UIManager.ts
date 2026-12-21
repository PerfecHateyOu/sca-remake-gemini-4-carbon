import { SoundEngine, VisualSoundEvent } from '../audio/SoundEngine';
import {
  CompassTargetInput,
  computeCelestialState,
  computeCompassMarkers,
  wrapAngleRad,
} from '../core/atmosphere';
import { GameStateManager } from '../core/GameStateManager';
import {
  getSignatureMelodyForRegion,
  recognizePlayedMelody,
  SIGNATURE_MELODIES,
} from '../core/melodies';
import { MelodyJudgeSession } from '../core/melodyJudge';
import { MUSICAL_MODES } from '../core/modes';
import {
  ALL_INSTRUMENT_IDS,
  getXpProgressForLevel,
  INSTRUMENTS,
  TRAVERSAL_ABILITIES,
} from '../core/progression';
import { QUEST_DEFINITIONS } from '../core/quests';
import { ALL_REGION_IDS, REGIONS } from '../core/regions';
import { hasSavedGame, loadGameFromStorage } from '../core/saveSystem';
import { getStoneDef, keyToStoneId, RESONANCE_STONES } from '../core/stones';
import {
  BEGINNING_BOSS_ID,
  BeginningBossSession,
  CONTROLS_REFERENCE,
  getActiveStoryObjective,
  HOLLOW_MAESTRO_BOSS,
  STORY_PROLOGUE_BEATS,
} from '../core/tutorialAndBoss';
import {
  EmotionId,
  GraphicsQualityMode,
  MelodyDef,
  MusicalModeId,
  RegionId,
  StoneId,
  StoneShape,
} from '../core/types';
import {
  getTerrainHeight,
  LORE_MEMORIES,
  OPTIONAL_EAR_TRIALS,
  REGIONAL_SHRINES,
  SILENCE_ENCOUNTERS,
  WATER_LEVEL,
  WORLD_NPCS,
} from '../core/worldData';
import { NearbyInteractable } from '../world/WorldEntities';

export type ActiveModalKind =
  | 'title'
  | 'prologue'
  | 'none'
  | 'encounter'
  | 'boss'
  | 'dialogue'
  | 'map'
  | 'journal'
  | 'codex'
  | 'guide'
  | 'pause'
  | 'ending';

export interface UIActions {
  onStartNewGame: () => void;
  onContinueGame: () => void;
  onResetSaveData: () => void;
  onSaveNow: () => void;
  onInteractNearby: () => void;
  onTriggerPulse: () => void;
  onCycleTimeOfDay: () => void;
  onRecenterCamera: () => void;
  onFastTravelToWaystone: (regionId: RegionId) => void;
  onSetCompassFocus: (pos: { x: number; z: number } | null, label?: string) => void;
  onToggleTouchControls: () => boolean;
  isTouchControlsVisible: () => boolean;
  onGraphicsQualityChange: (mode: GraphicsQualityMode) => string;
  getGraphicsQualityLabel: () => string;
  onWorldSingMelody: (melody: MelodyDef) => void;
  onPlayerStoneWorldRipple: (colorHex: string) => void;
  onBossPhaseBreak: (shieldsRemaining: number) => void;
  onBossDefeated: () => { leveledUpTo?: number };
}

export function renderStoneShapeSvg(shape: StoneShape, color: string, size: number = 26): string {
  let inner = '';
  switch (shape) {
    case 'circle':
      inner = `<circle cx="16" cy="16" r="10.5" fill="${color}" stroke="#fff6e5" stroke-width="1.8" />`;
      break;
    case 'triangle':
      inner = `<polygon points="16,4.5 27.5,25.5 4.5,25.5" fill="${color}" stroke="#fff6e5" stroke-width="1.8" stroke-linejoin="round" />`;
      break;
    case 'square':
      inner = `<rect x="6" y="6" width="20" height="20" rx="2.5" fill="${color}" stroke="#fff6e5" stroke-width="1.8" />`;
      break;
    case 'diamond':
      inner = `<polygon points="16,3.8 28.2,16 16,28.2 3.8,16" fill="${color}" stroke="#fff6e5" stroke-width="1.8" stroke-linejoin="round" />`;
      break;
    case 'pentagon':
      inner = `<polygon points="16,4 27.6,12.4 23.2,26.2 8.8,26.2 4.4,12.4" fill="${color}" stroke="#fff6e5" stroke-width="1.8" stroke-linejoin="round" />`;
      break;
    case 'hexagon':
      inner = `<polygon points="16,3.8 26.8,10 26.8,22 16,28.2 5.2,22 5.2,10" fill="${color}" stroke="#fff6e5" stroke-width="1.8" stroke-linejoin="round" />`;
      break;
    case 'star':
      inner = `<polygon points="16,3.2 19.3,10.8 27.6,9.8 21.8,16.1 25.6,23.6 17.7,21.5 16,29 14.3,21.5 6.4,23.6 10.2,16.1 4.4,9.8 12.7,10.8" fill="${color}" stroke="#fff6e5" stroke-width="1.6" stroke-linejoin="round" />`;
      break;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">${inner}</svg>`;
}

interface EncounterContext {
  kind: 'shrine' | 'silence' | 'ear_trial';
  id: string;
  title: string;
  subtitle: string;
  modeId: MusicalModeId;
  judge: MelodyJudgeSession;
  onSuccess: () => void;
}

interface DialogueContext {
  kind: 'npc' | 'core_aspect';
  npcId?: string;
  aspectEmotion?: EmotionId;
  title: string;
  role: string;
  glyph: string;
  caption: string;
  hasResponded: boolean;
}

export class UIManager {
  private modal: ActiveModalKind = 'title';
  private performKeysActive = false;
  private zenModeActive = false;

  // Persistent DOM layers
  private readonly hudContainer: HTMLDivElement;
  private readonly compassBar: HTMLDivElement;
  private readonly compassTrack: HTMLDivElement;
  private readonly regionArrivalBanner: HTMLDivElement;
  private readonly zenRestoreBtn: HTMLButtonElement;
  private readonly centerPrompts: HTMLDivElement;
  private readonly interactBanner: HTMLDivElement;
  private readonly stoneDock: HTMLDivElement;
  private readonly modalHost: HTMLDivElement;
  private readonly atmosphereOverlay: HTMLElement | null;
  private stoneButtons: Map<StoneId, HTMLButtonElement> = new Map();

  // Sub-tabs & working drafts
  private journalTab: 'quests' | 'progression' | 'memories' = 'quests';
  private codexTab: 'codex' | 'compose' = 'codex';
  private guideTab: 'controls' | 'story' = 'controls';
  private selectedMapRegion: RegionId = 'whispering_grove';
  private confirmResetArmed = false;

  // Story Prologue & Tutorial Tracker state (starts compact on mobile screens so 3D vista stays wide open)
  private prologueBeatIndex = 0;
  private prologueOpenedFromReplay = false;
  private trackerCollapsed = typeof window !== 'undefined' && window.innerWidth < 760;
  private userToggledTracker = false;
  private tutorialStoneNotesPlayed = 0;

  // Compose Studio draft state
  private composeNotes: StoneId[] = [];
  private composeTitle = '';
  private composeMeaning = '';
  private composeEmotion: EmotionId = 'joy';
  private composeMode: MusicalModeId = 'major';
  private composeFeedback = '';

  // Active musical contexts
  private encounterCtx: EncounterContext | null = null;
  private dialogueCtx: DialogueContext | null = null;
  private bossSession: BeginningBossSession | null = null;
  private bossVictoryInfo: { leveledUpTo?: number } | null = null;
  private bossPhaseTimerId: number | null = null;
  private cancelSequencePlayback: (() => void) | null = null;
  private freePlayBuffer: StoneId[] = [];
  private toastMessage: string | null = null;
  private toastTimeoutId: number | null = null;
  private regionArrivalTimeoutId: number | null = null;
  private bloomFlashTimeoutId: number | null = null;
  private endingVariant: 'core' | 'epilogue' = 'core';

  private nearbyTarget: NearbyInteractable | null = null;

  constructor(
    private readonly uiRoot: HTMLElement,
    private readonly rippleLayer: HTMLElement,
    private readonly stateMgr: GameStateManager,
    private readonly sound: SoundEngine,
    private readonly actions: UIActions
  ) {
    this.atmosphereOverlay = document.getElementById('atmosphere-overlay');

    this.hudContainer = document.createElement('div');

    this.compassBar = document.createElement('div');
    this.compassBar.className = 'hud-compass';
    this.compassBar.setAttribute('aria-hidden', 'true');
    this.compassTrack = document.createElement('div');
    this.compassTrack.className = 'hud-compass-track';
    this.compassBar.appendChild(this.compassTrack);
    this.compassBar.style.display = 'none';

    this.regionArrivalBanner = document.createElement('div');
    this.regionArrivalBanner.className = 'region-arrival-banner';
    this.regionArrivalBanner.setAttribute('aria-live', 'polite');

    this.zenRestoreBtn = document.createElement('button');
    this.zenRestoreBtn.type = 'button';
    this.zenRestoreBtn.className = 'zen-restore-btn';
    this.zenRestoreBtn.innerHTML = 'Show HUD <span class="kbd-tag">Z</span>';
    this.zenRestoreBtn.addEventListener('click', () => this.toggleZenMode());

    this.centerPrompts = document.createElement('div');
    this.centerPrompts.className = 'hud-center-prompts';

    this.interactBanner = document.createElement('div');
    this.interactBanner.className = 'interact-prompt';
    this.interactBanner.style.display = 'none';
    this.interactBanner.addEventListener('click', () => this.actions.onInteractNearby());

    this.stoneDock = document.createElement('div');
    this.stoneDock.className = 'stone-dock';
    this.stoneDock.setAttribute('role', 'region');
    this.stoneDock.setAttribute('aria-label', 'Seven Resonance Stones');

    this.modalHost = document.createElement('div');

    this.uiRoot.append(
      this.hudContainer,
      this.compassBar,
      this.regionArrivalBanner,
      this.zenRestoreBtn,
      this.centerPrompts,
      this.interactBanner,
      this.stoneDock,
      this.modalHost
    );

    this.sound.onVisualSound((ev) => this.spawnVisualSoundRipple(ev));
    this.stateMgr.subscribe(() => {
      this.syncBodyAccessibilityClasses();
      this.renderHudAndStones();
      if (this.modal !== 'none' && this.modal !== 'encounter' && this.modal !== 'boss') {
        this.renderModal();
      }
    });

    this.syncBodyAccessibilityClasses();
    this.bindGlobalKeyboard();
    window.addEventListener('resize', () => {
      if (!this.userToggledTracker) {
        const shouldCollapse = window.innerWidth < 760;
        if (shouldCollapse !== this.trackerCollapsed) {
          this.trackerCollapsed = shouldCollapse;
          this.renderHudAndStones();
        }
      }
    });
    this.renderAll();
  }

  public getActiveModal(): ActiveModalKind {
    return this.modal;
  }

  public isMovementAllowed(): boolean {
    return this.modal === 'none' && !this.performKeysActive;
  }

  public startFromTitle(
    useContinue: boolean,
    options: { skipPrologue?: boolean } = {}
  ): void {
    this.sound.unlockAndInit();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (useContinue && hasSavedGame()) {
      this.actions.onContinueGame();
      this.modal = 'none';
      this.syncBodyState();
      this.renderAll();
      return;
    }

    this.tutorialStoneNotesPlayed = 0;
    this.actions.onStartNewGame();
    if (!options.skipPrologue && !this.stateMgr.getState().storyPrologueSeen) {
      this.prologueBeatIndex = 0;
      this.prologueOpenedFromReplay = false;
      this.modal = 'prologue';
    } else {
      this.stateMgr.markStoryPrologueSeen();
      this.modal = 'none';
      this.showRegionArrival(this.stateMgr.getState().currentRegion);
    }
    this.syncBodyState();
    this.renderAll();
  }

  public openPrologueReplay(): void {
    this.prologueBeatIndex = 0;
    this.prologueOpenedFromReplay = true;
    this.openModal('prologue');
  }

  private finishPrologue(): void {
    this.stateMgr.markStoryPrologueSeen();
    this.actions.onSaveNow();
    const wasReplay = this.prologueOpenedFromReplay;
    this.prologueOpenedFromReplay = false;
    this.closeModal();
    if (!wasReplay) {
      this.showRegionArrival(this.stateMgr.getState().currentRegion);
    }
  }

  public toggleZenMode(): void {
    this.zenModeActive = !this.zenModeActive;
    document.body.classList.toggle('hud-zen', this.zenModeActive);
    this.sound.playUiSound('tab');
  }

  public showRegionArrival(regionId: RegionId): void {
    const reg = REGIONS[regionId];
    const mode = MUSICAL_MODES[reg.modeId];
    this.regionArrivalBanner.innerHTML = `
      <div class="region-arrival-rule"></div>
      <div class="region-arrival-name">${reg.name}</div>
      <div class="region-arrival-sub">${reg.emotionLabel} · ${mode.displayName}</div>
    `;
    this.regionArrivalBanner.classList.add('visible');

    if (this.regionArrivalTimeoutId !== null) {
      window.clearTimeout(this.regionArrivalTimeoutId);
    }
    this.regionArrivalTimeoutId = window.setTimeout(() => {
      this.regionArrivalBanner.classList.remove('visible');
    }, 3700);
  }

  public updateAtmosphereVignette(nearSilence01: number): void {
    if (!this.atmosphereOverlay) return;
    const clamped = Math.max(0, Math.min(1, nearSilence01));
    this.atmosphereOverlay.style.setProperty('--hush-intensity', clamped.toFixed(3));
  }

  public triggerHarmonyScreenBloom(): void {
    if (!this.atmosphereOverlay) return;
    if (this.stateMgr.getState().accessibility.reduceMotion) return;
    this.atmosphereOverlay.classList.remove('bloom-flash');
    void this.atmosphereOverlay.offsetWidth;
    this.atmosphereOverlay.classList.add('bloom-flash');
    if (this.bloomFlashTimeoutId !== null) {
      window.clearTimeout(this.bloomFlashTimeoutId);
    }
    this.bloomFlashTimeoutId = window.setTimeout(() => {
      this.atmosphereOverlay?.classList.remove('bloom-flash');
    }, 1500);
  }

  public updateHorizonCompass(
    playerX: number,
    playerZ: number,
    cameraYaw: number,
    targets: CompassTargetInput[]
  ): void {
    if (this.modal !== 'none') {
      this.compassBar.style.display = 'none';
      return;
    }
    this.compassBar.style.display = 'flex';

    // Cardinal bearings relative to camera forward (-sin(yaw), -cos(yaw))
    const fovHalf = 1.18;
    const cardinals: Array<{ label: string; angle: number; isNorth?: boolean }> = [
      { label: 'N', angle: 0, isNorth: true },
      { label: 'NE', angle: Math.PI * 0.25 },
      { label: 'E', angle: Math.PI * 0.5 },
      { label: 'SE', angle: Math.PI * 0.75 },
      { label: 'S', angle: Math.PI },
      { label: 'SW', angle: -Math.PI * 0.75 },
      { label: 'W', angle: -Math.PI * 0.5 },
      { label: 'NW', angle: -Math.PI * 0.25 },
    ];
    // Player forward heading clockwise from North (-Z):
    const headingRad = wrapAngleRad(-cameraYaw);

    let html = '<div class="compass-center-notch"></div>';
    for (const c of cardinals) {
      const rel = wrapAngleRad(c.angle - headingRad);
      if (Math.abs(rel) <= fovHalf) {
        const pct = 50 + (rel / fovHalf) * 48;
        html += `<span class="compass-cardinal ${c.isNorth ? 'north' : ''}" style="left:${pct.toFixed(1)}%">${c.label}</span>`;
      }
    }

    const projected = computeCompassMarkers(playerX, playerZ, cameraYaw, targets, fovHalf);
    for (const p of projected) {
      const pct = 50 + p.offsetNorm * 46;
      const showDist = p.kind === 'focus' || p.distanceMeters < 48;
      html += `<div class="compass-pip ${p.kind}" style="left:${pct.toFixed(1)}%">
        <span class="compass-pip-dot" style="background:${p.color};"></span>
        ${showDist ? `<span class="compass-pip-dist">${p.distanceMeters}m</span>` : ''}
      </div>`;
    }

    this.compassTrack.innerHTML = html;
  }

  public updateObjectiveDistance(playerX: number, playerZ: number): void {
    if (this.modal !== 'none') return;
    const distEl = this.hudContainer.querySelector('#hud-tracker-dist');
    if (!distEl) return;
    const obj = getActiveStoryObjective(this.stateMgr.getState());
    if (!obj.targetPos) {
      distEl.textContent = '';
      return;
    }
    const meters = Math.round(Math.hypot(obj.targetPos.x - playerX, obj.targetPos.z - playerZ));
    distEl.textContent = meters <= 5 ? 'Here' : `${meters}m`;
  }

  private syncBodyState(): void {
    const stateValue =
      this.modal === 'title'
        ? 'title'
        : this.modal === 'pause'
        ? 'paused'
        : this.modal === 'ending'
        ? 'ending'
        : 'playing';
    document.body.dataset.state = stateValue;
    document.body.classList.toggle(
      'touch-ui-active',
      this.modal === 'none' && this.actions.isTouchControlsVisible()
    );
  }

  private syncBodyAccessibilityClasses(): void {
    const acc = this.stateMgr.getState().accessibility;
    document.body.classList.toggle('reduce-motion', acc.reduceMotion);
  }

  public showToast(msg: string, durationMs: number = 4200): void {
    this.toastMessage = msg;
    if (this.toastTimeoutId !== null) {
      window.clearTimeout(this.toastTimeoutId);
    }
    this.renderCenterPrompts();
    this.toastTimeoutId = window.setTimeout(() => {
      this.toastMessage = null;
      this.renderCenterPrompts();
    }, durationMs);
  }

  public setNearbyInteractable(target: NearbyInteractable | null): void {
    const prevKey = this.nearbyTarget
      ? `${this.nearbyTarget.kind}:${this.nearbyTarget.id}:${this.nearbyTarget.sublabel}`
      : '';
    const nextKey = target ? `${target.kind}:${target.id}:${target.sublabel}` : '';
    this.nearbyTarget = target;
    if (prevKey !== nextKey) {
      this.renderInteractBanner();
    }
  }

  private spawnVisualSoundRipple(ev: VisualSoundEvent): void {
    if (ev.stoneId && !ev.hideStoneSlotFlash) {
      const btn = this.stoneButtons.get(ev.stoneId);
      if (btn) {
        btn.classList.add('active-flash');
        window.setTimeout(() => btn.classList.remove('active-flash'), 240);
      }
    }

    const item = document.createElement('div');
    item.className = 'sound-ripple-item';

    // Horizontal & vertical screen coordinates reflect pitch stone position so pitch contour is visual!
    let xPct = 50;
    let yPct = 44;
    if (ev.stoneId && !ev.hideStoneSlotFlash) {
      const def = getStoneDef(ev.stoneId);
      xPct = 20 + def.xNorm * 60;
      yPct = 66 - (ev.stoneId - 1) * 4.2;
    } else if (ev.source === 'npc') {
      xPct = 56 + (Math.random() - 0.5) * 14;
      yPct = 36;
    } else if (ev.source === 'echo') {
      xPct = 44 + (Math.random() - 0.5) * 12;
      yPct = 34;
    }

    item.style.left = `${xPct}%`;
    item.style.top = `${yPct}%`;
    const size = this.stateMgr.getState().accessibility.highContrastRipples ? 54 : 42;
    item.innerHTML = `
      ${renderStoneShapeSvg(ev.shape, ev.color, size)}
      <span class="sound-ripple-label">${ev.label}</span>
    `;

    this.rippleLayer.appendChild(item);
    window.setTimeout(() => {
      item.remove();
    }, 1050);
  }

  private bindGlobalKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const activeEl = document.activeElement;
      const isTyping =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement;

      if (isTyping) {
        if (e.key === 'Escape') {
          (activeEl as HTMLElement).blur();
        }
        return;
      }

      if (this.modal === 'title') {
        if ((e.key === 'Enter' || e.code === 'Space') && !e.repeat) {
          e.preventDefault();
          this.startFromTitle(hasSavedGame());
        }
        return;
      }

      if (this.modal === 'prologue') {
        if (e.key === 'Escape') {
          e.preventDefault();
          this.finishPrologue();
          return;
        }
        if ((e.key === 'Enter' || e.code === 'Space' || e.key === 'ArrowRight') && !e.repeat) {
          e.preventDefault();
          if (this.prologueBeatIndex < STORY_PROLOGUE_BEATS.length - 1) {
            this.prologueBeatIndex += 1;
            this.sound.playUiSound('tab');
            this.renderModal();
          } else {
            this.finishPrologue();
          }
          return;
        }
        if (e.key === 'ArrowLeft' && !e.repeat && this.prologueBeatIndex > 0) {
          e.preventDefault();
          this.prologueBeatIndex -= 1;
          this.sound.playUiSound('tab');
          this.renderModal();
        }
        return;
      }

      // Escape closes active modal or toggles Pause/Settings
      if (e.key === 'Escape') {
        e.preventDefault();
        if (this.modal === 'none') {
          this.openModal('pause');
        } else {
          this.closeModal();
        }
        return;
      }

      // Space replays melody during encounters/boss OR continues/replays dialogue!
      if (
        e.code === 'Space' &&
        (this.modal === 'encounter' || this.modal === 'boss' || this.modal === 'dialogue')
      ) {
        e.preventDefault();
        if (this.modal === 'encounter') {
          this.replayEncounterTargetMelody();
        } else if (this.modal === 'boss') {
          if (this.bossVictoryInfo) {
            this.closeModal();
          } else {
            this.replayBossPhaseMelody();
          }
        } else if (this.modal === 'dialogue') {
          this.handleDialogueSpaceAction();
        }
        return;
      }

      // Stone keys: 1-7 ALWAYS play stones; A S D F G H J play stones whenever in Perform Mode, Encounter, Boss, Dialogue, or Compose Studio!
      const allowLetters =
        this.performKeysActive ||
        this.modal === 'encounter' ||
        this.modal === 'boss' ||
        this.modal === 'dialogue' ||
        (this.modal === 'codex' && this.codexTab === 'compose');

      // Also allow G H J in free roam since W A S D doesn't use G H J!
      const isGHJ = ['g', 'h', 'j', 'G', 'H', 'J'].includes(e.key);
      const stoneId = keyToStoneId(e.key, allowLetters || (this.modal === 'none' && isGHJ));
      if (stoneId !== null && !e.repeat) {
        e.preventDefault();
        this.handlePlayerStoneInput(stoneId);
        return;
      }

      if (e.repeat) return;

      // Global shortcuts when not in encounter/dialogue/boss
      const upper = e.key.toUpperCase();
      if (upper === 'E' && this.modal === 'none') {
        e.preventDefault();
        this.actions.onInteractNearby();
        return;
      }
      if (upper === 'F' && this.modal === 'none' && !allowLetters) {
        e.preventDefault();
        this.actions.onRecenterCamera();
        this.sound.playUiSound('tab');
        return;
      }
      if (upper === 'R' && this.modal === 'none') {
        e.preventDefault();
        this.performKeysActive = !this.performKeysActive;
        this.sound.playUiSound('tab');
        this.renderHudAndStones();
        this.showToast(
          this.performKeysActive
            ? 'Perform Mode ON: Home-row keys A S D F G H J now play Stones 1–7.'
            : 'Perform Mode OFF: W A S D moves freely (keys 1–7 still play Stones anytime).'
        );
        return;
      }
      if (upper === 'Q' && this.modal === 'none') {
        e.preventDefault();
        this.actions.onTriggerPulse();
        return;
      }
      if (upper === 'K') {
        e.preventDefault();
        this.toggleModal('guide');
        return;
      }
      if (upper === 'M') {
        e.preventDefault();
        this.toggleModal('map');
        return;
      }
      if (upper === 'J' && !allowLetters) {
        e.preventDefault();
        this.toggleModal('journal');
        return;
      }
      if (upper === 'C') {
        e.preventDefault();
        this.toggleModal('codex');
        return;
      }
      if (upper === 'T' && this.modal === 'none') {
        e.preventDefault();
        this.actions.onCycleTimeOfDay();
        return;
      }
      if (upper === 'Z' && this.modal === 'none') {
        e.preventDefault();
        this.toggleZenMode();
        return;
      }
      if (upper === 'V') {
        e.preventDefault();
        this.toggleMute();
      }
    });
  }

  public openModal(kind: ActiveModalKind): void {
    this.stopSequencePlayback();
    if (this.bossPhaseTimerId !== null) {
      window.clearTimeout(this.bossPhaseTimerId);
      this.bossPhaseTimerId = null;
    }
    this.confirmResetArmed = false;
    this.modal = kind;
    this.syncBodyState();
    if (kind === 'map') {
      this.selectedMapRegion = this.stateMgr.getState().currentRegion;
    }
    if (kind !== 'none' && kind !== 'title') {
      this.sound.playUiSound('open');
    }
    this.renderAll();
  }

  public closeModal(): void {
    this.stopSequencePlayback();
    if (this.bossPhaseTimerId !== null) {
      window.clearTimeout(this.bossPhaseTimerId);
      this.bossPhaseTimerId = null;
    }
    this.encounterCtx = null;
    this.dialogueCtx = null;
    this.bossSession = null;
    this.bossVictoryInfo = null;
    this.confirmResetArmed = false;
    this.modal = 'none';
    this.syncBodyState();
    this.sound.playUiSound('close');
    this.renderAll();
  }

  private toggleModal(kind: 'map' | 'journal' | 'codex' | 'guide' | 'pause'): void {
    if (this.modal === kind) {
      this.closeModal();
    } else {
      this.openModal(kind);
    }
  }

  private stopSequencePlayback(): void {
    if (this.cancelSequencePlayback) {
      this.cancelSequencePlayback();
      this.cancelSequencePlayback = null;
    }
  }

  private toggleMute(): void {
    const st = this.stateMgr.getState();
    st.audio.muted = !st.audio.muted;
    this.sound.setSettings(st.audio);
    this.actions.onSaveNow();
    this.renderHudAndStones();
    if (this.modal === 'pause' || this.modal === 'title') {
      this.renderModal();
    }
  }

  private toggleGlobalGuidingLight(): void {
    const st = this.stateMgr.getState();
    st.accessibility.guidingLight = !st.accessibility.guidingLight;
    if (this.encounterCtx) {
      this.encounterCtx.judge.setGuidingLight(st.accessibility.guidingLight);
    }
    if (this.bossSession) {
      this.bossSession.setGuidingLight(st.accessibility.guidingLight);
    }
    this.actions.onSaveNow();
    this.renderHudAndStones();
    if (this.modal !== 'none') {
      this.renderModal();
    }
  }

  /**
   * Unified stone trigger called by 1-7, A-J, mouse click, touch tap, or Tab + Enter!
   */
  public handlePlayerStoneInput(stoneId: StoneId): void {
    const state = this.stateMgr.getState();
    const stoneDef = getStoneDef(stoneId);

    // Advance newcomer Lesson 2 after ringing 3 Resonance Stone notes!
    if (state.onboardingStep === 1 && this.modal === 'none') {
      this.tutorialStoneNotesPlayed += 1;
      if (this.tutorialStoneNotesPlayed >= 3) {
        this.stateMgr.advanceOnboardingStep(2);
        this.showToast('Your instrument rings across the meadow! Now follow Echo to the Shrine of Sunlit Buds.', 4200);
      }
    }

    // Determine active musical mode
    let activeMode: MusicalModeId = REGIONS[state.currentRegion].modeId;
    if (this.encounterCtx) {
      activeMode = this.encounterCtx.modeId;
    } else if (this.modal === 'boss' && this.bossSession) {
      activeMode = HOLLOW_MAESTRO_BOSS.modeId;
    } else if (this.modal === 'codex' && this.codexTab === 'compose') {
      activeMode = this.composeMode;
    }

    this.sound.setEquippedInstrument(state.equippedInstrument);
    this.sound.playStone(stoneId, activeMode, { source: 'player' });
    this.actions.onPlayerStoneWorldRipple(stoneDef.color);

    // 0. Beginning Storyline Boss Battle (The Hollow Maestro — 3 Phases!)
    if (this.modal === 'boss' && this.bossSession) {
      if (this.bossVictoryInfo) return;
      const res = this.bossSession.submitStone(stoneId);
      if (!res.accepted) {
        this.sound.playUiSound('gentle_miss');
        this.renderHudAndStones();
        this.renderModal();
        return;
      }

      if (res.bossDefeated) {
        this.sound.playUiSound('restore_bloom');
        this.triggerHarmonyScreenBloom();
        this.actions.onBossPhaseBreak(0);
        this.bossVictoryInfo = this.actions.onBossDefeated();
        this.renderHudAndStones();
        this.renderModal();
        return;
      }

      if (res.phaseCleared) {
        this.sound.playUiSound('restore_bloom');
        this.triggerHarmonyScreenBloom();
        this.actions.onBossPhaseBreak(res.snapshot.shieldsRemaining);
        this.renderHudAndStones();
        this.renderModal();
        if (this.bossPhaseTimerId !== null) {
          window.clearTimeout(this.bossPhaseTimerId);
        }
        this.bossPhaseTimerId = window.setTimeout(() => {
          this.bossPhaseTimerId = null;
          if (this.modal === 'boss' && this.bossSession && !this.bossVictoryInfo) {
            this.replayBossPhaseMelody();
          }
        }, 850);
        return;
      }

      this.renderHudAndStones();
      this.renderModal();
      return;
    }

    // 1. Active Encounter Judging (Shrine / Silence / Optional Ear-Training Trial)
    if (this.modal === 'encounter' && this.encounterCtx) {
      const res = this.encounterCtx.judge.submitStone(stoneId);
      if (!res.accepted) {
        this.sound.playUiSound('gentle_miss');
      }
      this.renderHudAndStones();
      this.renderModal();

      if (res.completedNow) {
        const finishFn = this.encounterCtx.onSuccess;
        window.setTimeout(() => {
          this.sound.playUiSound('restore_bloom');
          this.triggerHarmonyScreenBloom();
          finishFn();
        }, 280);
      }
      return;
    }

    // 2. Compose Studio Recording
    if (this.modal === 'codex' && this.codexTab === 'compose') {
      if (this.composeNotes.length < 8) {
        this.composeNotes.push(stoneId);
        this.composeFeedback = '';
      } else {
        this.composeFeedback = 'Maximum 8 notes reached—save your phrase or undo to adjust!';
      }
      this.renderModal();
      return;
    }

    // 3. Spatial Triad Positioning Silence in Free Roam!
    if (
      this.modal === 'none' &&
      this.nearbyTarget?.kind === 'silence' &&
      this.nearbyTarget.activeTriadStone === stoneId
    ) {
      // Open & immediately advance the Triad encounter or let them complete it directly
      this.openSilenceEncounter(this.nearbyTarget.id, stoneId);
      return;
    }

    // 4. Sliding-Window Melody Recognition (works in Free Roam AND inside NPC Dialogue!)
    this.freePlayBuffer.push(stoneId);
    if (this.freePlayBuffer.length > 10) {
      this.freePlayBuffer.shift();
    }

    const available = this.stateMgr.getAllAvailableMelodies();
    const recognized = recognizePlayedMelody(this.freePlayBuffer, available);
    if (recognized) {
      this.freePlayBuffer = [];
      if (this.modal === 'dialogue' && this.dialogueCtx) {
        this.performMelodyInDialogue(recognized);
      } else if (this.modal === 'none') {
        this.actions.onWorldSingMelody(recognized);
      }
    }
  }

  public openShrineEncounter(regionId: RegionId): void {
    const reg = REGIONS[regionId];
    const shrine = REGIONAL_SHRINES[regionId];
    const melody = getSignatureMelodyForRegion(regionId);
    const judge = new MelodyJudgeSession(melody.notes, {
      initialGuidingLight: this.stateMgr.getState().accessibility.guidingLight,
    });

    this.encounterCtx = {
      kind: 'shrine',
      id: regionId,
      title: shrine.name,
      subtitle: `Listen to ${reg.name}’s ${reg.emotionLabel} phrase in ${
        MUSICAL_MODES[reg.modeId].displayName
      }, then echo the stones in order (timing never matters).`,
      modeId: reg.modeId,
      judge,
      onSuccess: () => {
        const { learnedMelody, alreadyAttuned } = this.stateMgr.attuneShrine(regionId);
        this.actions.onSaveNow();
        this.closeModal();
        this.showToast(
          alreadyAttuned
            ? `Re-attuned "${learnedMelody.title}" (${learnedMelody.emotionLabel}).`
            : `Learned "${learnedMelody.title}" (${learnedMelody.emotionLabel}) — "${learnedMelody.meaning}"! Added to Melody Codex.`
        );
      },
    };

    this.openModal('encounter');
    this.replayEncounterTargetMelody();
  }

  public openSilenceEncounter(silenceId: string, initialStone?: StoneId): void {
    const def = SILENCE_ENCOUNTERS.find((s) => s.id === silenceId);
    if (!def) return;

    if (def.kind === 'harmony_mend' && !this.stateMgr.areAllShardsCollected(silenceId)) {
      const got = (this.stateMgr.getState().collectedShards[silenceId] ?? []).length;
      const total = def.shardOffsets?.length ?? 3;
      this.showToast(
        `${def.name}: Gather the glowing chime-shards around this site first (${got}/${total} found).`
      );
      return;
    }

    const reg = REGIONS[def.regionId];
    const judge = new MelodyJudgeSession(def.notes, {
      initialGuidingLight: this.stateMgr.getState().accessibility.guidingLight,
    });

    if (initialStone) {
      judge.submitStone(initialStone);
    }

    this.encounterCtx = {
      kind: 'silence',
      id: silenceId,
      title: def.name,
      subtitle: def.hintCaption,
      modeId: reg.modeId,
      judge,
      onSuccess: () => {
        const changes = this.stateMgr.resolveSilence(silenceId);
        this.actions.onSaveNow();
        this.closeModal();
        const levelMsg = changes.leveledUpTo ? ` Reached Resonance Level ${changes.leveledUpTo}!` : '';
        this.showToast(`Silence lifted at ${def.name}! Sound returns to ${reg.name}.${levelMsg}`);
      },
    };

    this.openModal('encounter');
    if (!initialStone) {
      this.replayEncounterTargetMelody();
    }
  }

  public openOptionalEarTrial(trialId: string): void {
    const trial = OPTIONAL_EAR_TRIALS.find((t) => t.id === trialId);
    if (!trial) return;

    const judge = new MelodyJudgeSession(trial.notes, {
      initialGuidingLight: this.stateMgr.getState().accessibility.guidingLight,
      isOptionalEarTrial: true,
    });

    this.encounterCtx = {
      kind: 'ear_trial',
      id: trialId,
      title: trial.title,
      subtitle: trial.description,
      modeId: trial.modeId,
      judge,
      onSuccess: () => {
        const changes = this.stateMgr.completeEarTrial(trialId);
        this.actions.onSaveNow();
        this.closeModal();
        const unlockMsg =
          changes.newlyUnlockedInstruments.length > 0
            ? ' Unlocked Starlight Reed instrument voice!'
            : '';
        this.showToast(`Completed ${trial.title}! (+${trial.xpReward} Resonance XP)${unlockMsg}`);
      },
    };

    this.openModal('encounter');
    this.replayEncounterTargetMelody();
  }

  private replayEncounterTargetMelody(): void {
    if (!this.encounterCtx) return;
    this.stopSequencePlayback();
    const snap = this.encounterCtx.judge.getSnapshot();
    this.cancelSequencePlayback = this.sound.playMelodySequence(
      snap.targetNotes,
      this.encounterCtx.modeId,
      {
        source: this.encounterCtx.kind === 'shrine' ? 'shrine' : 'echo',
        hideStoneSlotFlash: snap.hidePlaybackStoneFlashes,
      }
    );
  }

  public openBossEncounter(): void {
    const state = this.stateMgr.getState();
    this.bossSession = new BeginningBossSession(
      HOLLOW_MAESTRO_BOSS,
      state.accessibility.guidingLight
    );
    this.bossVictoryInfo = null;
    this.actions.onBossPhaseBreak(HOLLOW_MAESTRO_BOSS.phases.length);
    this.openModal('boss');
    this.replayBossPhaseMelody();
  }

  private replayBossPhaseMelody(): void {
    if (!this.bossSession) return;
    this.stopSequencePlayback();
    const snap = this.bossSession.getSnapshot();
    this.cancelSequencePlayback = this.sound.playMelodySequence(
      snap.currentPhase.notes,
      snap.modeId,
      {
        source: 'shrine',
        stepMs: 370,
        hideStoneSlotFlash: false,
      }
    );
  }

  public openNpcDialogue(npcId: string): void {
    const npc = WORLD_NPCS.find((n) => n.id === npcId);
    if (!npc) return;
    const state = this.stateMgr.getState();
    const helped = state.communicatedNpcs.includes(npc.id);

    if (npc.questId) {
      this.stateMgr.activateQuest(npc.questId);
    }

    this.dialogueCtx = {
      kind: 'npc',
      npcId: npc.id,
      title: npc.name,
      role: `${npc.role} · ${REGIONS[npc.regionId].name}`,
      glyph: helped ? npc.restoredGlyph : npc.initialGlyph,
      caption: helped ? npc.restoredCaption : npc.idleCaption,
      hasResponded: false,
    };

    this.openModal('dialogue');
    this.sound.playNpcReply(npc, npc.greetingNotes, REGIONS[npc.regionId].modeId);
  }

  public openCoreAspectDialogue(aspectEmotion: EmotionId): void {
    const state = this.stateMgr.getState();
    const answered = state.coreAspectsAnswered.includes(aspectEmotion);
    const label = aspectEmotion.charAt(0).toUpperCase() + aspectEmotion.slice(1);

    this.dialogueCtx = {
      kind: 'core_aspect',
      aspectEmotion,
      title: `The ${label} Aspect`,
      role: 'Guardian of the Sound Core Sanctuary',
      glyph: answered ? '✦ ♪' : '◇ …',
      caption: answered
        ? `This Aspect resonates warmly with ${label}, ready for the unified Chorus at the Altar.`
        : `A silent robed guardian holds an unspoken memory of ${label}. Sing the matching melody you learned on your journey to invite it into the choir.`,
      hasResponded: false,
    };

    this.openModal('dialogue');
  }

  private handleDialogueSpaceAction(): void {
    if (!this.dialogueCtx) return;
    if (this.dialogueCtx.hasResponded) {
      this.closeModal();
      return;
    }
    if (this.dialogueCtx.kind === 'npc' && this.dialogueCtx.npcId) {
      const npc = WORLD_NPCS.find((n) => n.id === this.dialogueCtx!.npcId);
      if (npc) {
        this.sound.playNpcReply(npc, npc.greetingNotes, REGIONS[npc.regionId].modeId);
      }
    }
  }

  private performMelodyInDialogue(melody: MelodyDef): void {
    if (!this.dialogueCtx) return;
    this.stopSequencePlayback();

    const state = this.stateMgr.getState();
    this.sound.setEquippedInstrument(state.equippedInstrument);

    // Play the player's chosen melody in their equipped instrument voice!
    this.cancelSequencePlayback = this.sound.playMelodySequence(melody.notes, melody.modeId, {
      source: 'player',
      stepMs: 250,
      onComplete: () => {
        if (!this.dialogueCtx) return;

        if (this.dialogueCtx.kind === 'npc' && this.dialogueCtx.npcId) {
          const npc = WORLD_NPCS.find((n) => n.id === this.dialogueCtx!.npcId)!;
          const { response, changes } = this.stateMgr.communicateMelodyToNpc(npc.id, melody);
          this.dialogueCtx.glyph = response.glyph;
          this.dialogueCtx.caption = response.caption;
          this.dialogueCtx.hasResponded = true;

          this.sound.playNpcReply(npc, response.replyNotes, REGIONS[npc.regionId].modeId);
          this.actions.onSaveNow();
          this.renderModal();

          if (changes.completedQuests.length > 0) {
            const qTitle =
              QUEST_DEFINITIONS.find((q) => q.id === changes.completedQuests[0])?.title ?? 'Quest';
            this.showToast(`Quest Completed: ${qTitle}!`);
          }
        } else if (this.dialogueCtx.kind === 'core_aspect' && this.dialogueCtx.aspectEmotion) {
          const res = this.stateMgr.answerSoundCoreAspect(
            this.dialogueCtx.aspectEmotion,
            melody
          );
          this.dialogueCtx.glyph = res.matched ? '✦ ♫' : '◇ ?';
          this.dialogueCtx.caption = res.caption;
          this.dialogueCtx.hasResponded = true;
          if (res.matched) {
            this.sound.playUiSound('restore_bloom');
          } else {
            this.sound.playUiSound('gentle_miss');
          }
          this.actions.onSaveNow();
          this.renderModal();
        }
      },
    });
  }

  public showEndingScreen(variant: 'core' | 'epilogue'): void {
    this.endingVariant = variant;
    this.openModal('ending');
    this.sound.playUiSound('restore_bloom');
  }

  public renderAll(): void {
    this.syncBodyState();
    this.renderHudAndStones();
    this.renderCenterPrompts();
    this.renderInteractBanner();
    this.renderModal();
  }

  public renderHudAndStones(): void {
    if (this.modal === 'title' || this.modal === 'prologue') {
      this.hudContainer.innerHTML = '';
      this.compassBar.style.display = 'none';
      this.stoneDock.style.display = 'none';
      return;
    }

    const state = this.stateMgr.getState();
    const reg = REGIONS[state.currentRegion];
    const restPct = this.stateMgr.getRegionRestoration(state.currentRegion);
    const xpInfo = getXpProgressForLevel(state.xp);
    const todLabel = computeCelestialState(state.timeOfDay).periodLabel;
    const activeObj = getActiveStoryObjective(state);
    const trackerClass = activeObj.isTutorial
      ? activeObj.stepIndex === 4
        ? 'boss-step'
        : ''
      : 'story-mode';
    const stepPct = Math.round(
      ((activeObj.isTutorial ? activeObj.stepIndex + 1 : activeObj.stepIndex) /
        Math.max(1, activeObj.totalSteps)) *
        100
    );

    this.hudContainer.innerHTML = `
      <header class="hud-top">
        <div class="hud-left-stack">
          <div class="hud-region-card">
            <div class="hud-region-header">
              <span class="hud-region-name">${reg.name}</span>
              <button type="button" class="hud-sky-btn" id="hud-btn-sky" title="Shift Sky Phase (Press T)">
                ${reg.emotionLabel} · ${todLabel} <span class="kbd-tag">T</span>
              </button>
            </div>
            <div class="hud-progress-row">
              <span>Harmony</span>
              <div class="progress-track"><div class="progress-fill" style="width:${restPct}%"></div></div>
              <span>${restPct}%</span>
            </div>
            <div class="hud-progress-row">
              <span>Lv.${xpInfo.level}</span>
              <div class="progress-track"><div class="progress-fill gold" style="width:${Math.round(
                xpInfo.progress01 * 100
              )}%"></div></div>
              <span>${state.xp} XP</span>
            </div>
          </div>

          <section class="hud-story-tracker ${trackerClass}" aria-label="Story & Newcomer Guide">
            <div class="hud-tracker-top">
              <span class="hud-tracker-badge">${activeObj.badge}</span>
              <span class="hud-tracker-meta-right">
                <span class="hud-tracker-dist" id="hud-tracker-dist"></span>
                <button type="button" class="hud-tracker-collapse" id="hud-btn-tracker-toggle" title="${
                  this.trackerCollapsed ? 'Expand Guide' : 'Minimize Guide'
                }">
                  ${this.trackerCollapsed ? '+' : '–'}
                </button>
              </span>
            </div>
            <div class="hud-tracker-title">${activeObj.title}</div>
            ${
              this.trackerCollapsed
                ? ''
                : `
              <div class="hud-tracker-desc">${activeObj.objective}</div>
              <div class="hud-tracker-story">${activeObj.storyContext}</div>
              <div class="hud-tracker-controls">${activeObj.controlHint}</div>
              <div class="hud-tracker-footer">
                <div class="progress-track" style="max-width:110px;">
                  <div class="progress-fill ${activeObj.isTutorial ? '' : 'gold'}" style="width:${Math.min(
                    100,
                    stepPct
                  )}%"></div>
                </div>
                <div class="hud-tracker-links">
                  <button type="button" class="hud-tracker-link" id="hud-btn-open-story">Story &amp; Keys (K)</button>
                  ${
                    activeObj.isTutorial
                      ? `<button type="button" class="hud-tracker-link" id="hud-btn-skip-tut">Skip</button>`
                      : ''
                  }
                </div>
              </div>
            `
            }
          </section>
        </div>

        <nav class="hud-nav-buttons" aria-label="Game Menus">
          <button type="button" class="hud-nav-btn" id="hud-btn-guide" title="Controls & Story Chronicle">Guide <span class="kbd-tag">K</span></button>
          <button type="button" class="hud-nav-btn" id="hud-btn-map">Map <span class="kbd-tag">M</span></button>
          <button type="button" class="hud-nav-btn" id="hud-btn-journal">Journal <span class="kbd-tag">J</span></button>
          <button type="button" class="hud-nav-btn" id="hud-btn-codex">Codex <span class="kbd-tag">C</span></button>
          <button type="button" class="hud-nav-btn" id="hud-btn-pulse" title="Harmonic Pulse (Unlocks at Level 2)">
            Pulse <span class="kbd-tag">Q</span>
          </button>
          <button type="button" class="hud-nav-btn" id="hud-btn-zen" title="Toggle Immersion / Zen View">
            Zen <span class="kbd-tag">Z</span>
          </button>
          <button type="button" class="hud-nav-btn" id="hud-btn-mute">
            ${state.audio.muted ? 'Muted' : 'Sound'} <span class="kbd-tag">V</span>
          </button>
          <button type="button" class="hud-nav-btn" id="hud-btn-pause">Menu <span class="kbd-tag">Esc</span></button>
        </nav>
      </header>
    `;

    this.hudContainer.querySelector('#hud-btn-sky')?.addEventListener('click', () => this.actions.onCycleTimeOfDay());
    this.hudContainer.querySelector('#hud-btn-tracker-toggle')?.addEventListener('click', () => {
      this.userToggledTracker = true;
      this.trackerCollapsed = !this.trackerCollapsed;
      this.sound.playUiSound('tab');
      this.renderHudAndStones();
    });
    this.hudContainer.querySelector('#hud-btn-open-story')?.addEventListener('click', () => {
      this.guideTab = 'story';
      this.openModal('guide');
    });
    this.hudContainer.querySelector('#hud-btn-skip-tut')?.addEventListener('click', () => {
      this.stateMgr.setTutorialSkipped(true);
      this.actions.onSaveNow();
      this.sound.playUiSound('tab');
      this.showToast('Tutorial skipped—press K anytime for Controls, Story Chronicle, or to re-enable lessons.');
    });

    this.hudContainer.querySelector('#hud-btn-guide')?.addEventListener('click', () => this.toggleModal('guide'));
    this.hudContainer.querySelector('#hud-btn-map')?.addEventListener('click', () => this.toggleModal('map'));
    this.hudContainer.querySelector('#hud-btn-journal')?.addEventListener('click', () => this.toggleModal('journal'));
    this.hudContainer.querySelector('#hud-btn-codex')?.addEventListener('click', () => this.toggleModal('codex'));
    this.hudContainer.querySelector('#hud-btn-pulse')?.addEventListener('click', () => this.actions.onTriggerPulse());
    this.hudContainer.querySelector('#hud-btn-zen')?.addEventListener('click', () => this.toggleZenMode());
    this.hudContainer.querySelector('#hud-btn-mute')?.addEventListener('click', () => this.toggleMute());
    this.hudContainer.querySelector('#hud-btn-pause')?.addEventListener('click', () => this.toggleModal('pause'));

    // Render Seven Resonance Stones Dock
    this.stoneDock.style.display =
      this.modal === 'map' ||
      this.modal === 'journal' ||
      this.modal === 'guide' ||
      this.modal === 'pause' ||
      this.modal === 'ending'
        ? 'none'
        : 'flex';

    const highlightedStone =
      this.modal === 'encounter' && this.encounterCtx
        ? this.encounterCtx.judge.getSnapshot().highlightedStone
        : this.modal === 'boss' && this.bossSession && !this.bossVictoryInfo
        ? this.bossSession.getSnapshot().judgeSnapshot.highlightedStone
        : null;
    const guidingActive =
      this.modal === 'encounter' && this.encounterCtx
        ? this.encounterCtx.judge.getSnapshot().guidingLightActive
        : this.modal === 'boss' && this.bossSession
        ? this.bossSession.getSnapshot().judgeSnapshot.guidingLightActive
        : state.accessibility.guidingLight;

    const currentInst = INSTRUMENTS[state.equippedInstrument];

    this.stoneDock.innerHTML = `
      <div class="stone-dock-toolbar">
        <span>Voice: <strong>${currentInst.name}</strong> · ${MUSICAL_MODES[reg.modeId].displayName}</span>
        <div class="stone-toolbar-controls">
          <button type="button" class="pill-toggle" id="btn-cycle-instrument" title="Cycle Unlocked Instrument Voices">
            Switch Voice (${state.unlockedInstruments.length})
          </button>
          <button type="button" class="pill-toggle ${this.performKeysActive ? 'active' : ''}" id="btn-perform-toggle">
            Keys A–J: ${this.performKeysActive || this.modal !== 'none' ? 'Active' : 'Free-Roam (R)'}
          </button>
          <button type="button" class="pill-toggle ${guidingActive ? 'active' : ''}" id="btn-guiding-toggle">
            Guiding Light: ${guidingActive ? 'On' : 'Off'}
          </button>
        </div>
      </div>
      <div class="stones-row" id="stones-buttons-row"></div>
    `;

    this.stoneDock.querySelector('#btn-cycle-instrument')?.addEventListener('click', () => {
      const unlocked = state.unlockedInstruments;
      if (unlocked.length <= 1) {
        this.showToast('Restore regions or gain Resonance XP to unlock Ocarina, Celesta, Crystal Harp, and Starlight Reed!');
        return;
      }
      const nextIdx = (unlocked.indexOf(state.equippedInstrument) + 1) % unlocked.length;
      const nextVoice = unlocked[nextIdx];
      this.stateMgr.equipInstrument(nextVoice);
      this.sound.setEquippedInstrument(nextVoice);
      this.sound.playStone(5, reg.modeId, { source: 'player' });
      this.actions.onSaveNow();
      this.showToast(`Equipped Instrument Voice: ${INSTRUMENTS[nextVoice].name}`);
    });

    this.stoneDock.querySelector('#btn-perform-toggle')?.addEventListener('click', () => {
      this.performKeysActive = !this.performKeysActive;
      this.renderHudAndStones();
    });

    this.stoneDock.querySelector('#btn-guiding-toggle')?.addEventListener('click', () => {
      if (this.modal === 'encounter' && this.encounterCtx) {
        const snap = this.encounterCtx.judge.toggleGuidingLight();
        state.accessibility.guidingLight = snap.guidingLightActive;
        this.actions.onSaveNow();
        this.renderHudAndStones();
        this.renderModal();
      } else if (this.modal === 'boss' && this.bossSession) {
        const snap = this.bossSession.toggleGuidingLight();
        state.accessibility.guidingLight = snap.judgeSnapshot.guidingLightActive;
        this.actions.onSaveNow();
        this.renderHudAndStones();
        this.renderModal();
      } else {
        this.toggleGlobalGuidingLight();
      }
    });

    const row = this.stoneDock.querySelector('#stones-buttons-row')!;
    this.stoneButtons.clear();

    for (const st of RESONANCE_STONES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isGuided = highlightedStone === st.id;
      btn.className = `stone-btn ${isGuided ? 'guiding-highlight' : ''}`;
      btn.style.setProperty('--stone-elev', `${Math.round(st.elevationPx * 0.45)}px`);
      btn.setAttribute('aria-label', st.ariaDescription);
      btn.id = `resonance-stone-${st.id}`;

      btn.innerHTML = `
        ${isGuided ? '<span class="stone-guide-badge">Next ↓</span>' : ''}
        ${renderStoneShapeSvg(st.shape, st.color, 26)}
        <span class="stone-keys-label">${st.numberKey}·${st.letterKey}</span>
      `;

      btn.addEventListener('click', () => {
        this.handlePlayerStoneInput(st.id);
      });

      this.stoneButtons.set(st.id, btn);
      row.appendChild(btn);
    }
  }

  public renderCenterPrompts(): void {
    if (this.modal !== 'none') {
      this.centerPrompts.innerHTML = '';
      return;
    }

    // Keep the top-center horizon completely clean except for transient event toasts
    this.centerPrompts.innerHTML = this.toastMessage
      ? `<div class="toast-banner">${this.toastMessage}</div>`
      : '';
  }

  private renderInteractBanner(): void {
    if (this.modal !== 'none' || !this.nearbyTarget) {
      this.interactBanner.style.display = 'none';
      return;
    }
    this.interactBanner.style.display = 'flex';
    this.interactBanner.innerHTML = `
      <span class="kbd-tag">E</span>
      <div>
        <div class="interact-prompt-title">${this.nearbyTarget.label}</div>
        <div class="interact-prompt-sub">${this.nearbyTarget.sublabel}</div>
      </div>
    `;
  }

  private renderModal(): void {
    this.modalHost.innerHTML = '';

    switch (this.modal) {
      case 'none':
        return;
      case 'title':
        this.renderTitleScreen();
        return;
      case 'prologue':
        this.renderPrologueModal();
        return;
      case 'encounter':
        this.renderEncounterModal();
        return;
      case 'boss':
        this.renderBossModal();
        return;
      case 'dialogue':
        this.renderDialogueModal();
        return;
      case 'map':
        this.renderMapModal();
        return;
      case 'journal':
        this.renderJournalModal();
        return;
      case 'codex':
        this.renderCodexModal();
        return;
      case 'guide':
        this.renderGuideModal();
        return;
      case 'pause':
        this.renderPauseSettingsModal();
        return;
      case 'ending':
        this.renderEndingModal();
        return;
    }
  }

  private renderTitleScreen(): void {
    const saveExists = hasSavedGame();
    const savedPreview = saveExists ? loadGameFromStorage() : null;

    const crestSvg = `
      <svg class="title-crest" viewBox="0 0 80 80" fill="none" aria-hidden="true">
        <circle cx="40" cy="40" r="35" stroke="#f2c166" stroke-width="1.3" stroke-opacity="0.65" />
        <ellipse cx="40" cy="40" rx="34" ry="13" transform="rotate(-28 40 40)" stroke="#69d8d1" stroke-width="1.4" stroke-opacity="0.82" />
        <ellipse cx="40" cy="40" rx="34" ry="13" transform="rotate(28 40 40)" stroke="#f2c166" stroke-width="1.2" stroke-opacity="0.72" />
        <polygon points="40,14 54,40 40,66 26,40" fill="rgba(105,216,209,0.22)" stroke="#ffe5a3" stroke-width="1.8" stroke-linejoin="round" />
        <circle cx="40" cy="40" r="5.5" fill="#fff2cb" />
        <circle cx="40" cy="5" r="2.2" fill="#f2c166" />
        <circle cx="71" cy="24" r="2" fill="#69d8d1" />
        <circle cx="9" cy="56" r="2" fill="#69d8d1" />
      </svg>
    `;

    const wrap = document.createElement('div');
    wrap.className = 'title-screen';
    wrap.innerHTML = `
      <main class="title-stage">
        ${crestSvg}
        <h1 class="title-wordmark">Project SCA</h1>
        <div class="title-subword">Sound Core Adventure</div>
        <p class="title-tagline">
          Walk eight seamless lands with Echo, awaken the Seven Resonance Stones, and answer silence with melody.
        </p>
        <div class="title-actions">
          ${
            saveExists && savedPreview
              ? `<button type="button" class="btn-primary" id="btn-title-continue" data-start="true">
                  Continue Journey · Lv.${savedPreview.level} ${REGIONS[savedPreview.currentRegion].name}
                </button>`
              : ''
          }
          <button
            type="button"
            class="${saveExists ? 'btn-secondary' : 'btn-primary'}"
            id="btn-title-new"
            ${saveExists ? '' : 'data-start="true"'}
          >
            ${saveExists ? 'New Journey' : 'Begin Journey'}
          </button>
          <div class="title-actions-row">
            <button type="button" class="btn-secondary" id="btn-title-settings">
              Settings
            </button>
            ${
              saveExists
                ? `<button type="button" class="btn-danger" id="btn-title-reset">
                    ${this.confirmResetArmed ? 'Confirm Erase' : 'Reset Save'}
                  </button>`
                : ''
            }
          </div>
        </div>
      </main>
      <footer class="title-footer-hint">
        <span>
          <strong>WASD</strong> Move · <strong>Drag</strong> Look · <strong>F</strong> Recenter · <strong>1–7</strong> Stones · <strong>E</strong> Interact · <strong>K</strong> Story &amp; Guide · <strong>Z</strong> Zen View
        </span>
        <span>Press <strong>Enter</strong> to Step Into the Grove</span>
      </footer>
    `;

    wrap.querySelector('#btn-title-continue')?.addEventListener('click', () => {
      this.startFromTitle(true);
    });

    wrap.querySelector('#btn-title-new')?.addEventListener('click', () => {
      this.startFromTitle(false);
    });

    wrap.querySelector('#btn-title-settings')?.addEventListener('click', () => {
      this.sound.unlockAndInit();
      this.openModal('pause');
    });

    wrap.querySelector('#btn-title-reset')?.addEventListener('click', () => {
      if (!this.confirmResetArmed) {
        this.confirmResetArmed = true;
        this.renderModal();
        return;
      }
      this.actions.onResetSaveData();
      this.confirmResetArmed = false;
      this.renderModal();
    });

    this.modalHost.appendChild(wrap);
  }

  private renderPrologueModal(): void {
    const beat = STORY_PROLOGUE_BEATS[this.prologueBeatIndex] ?? STORY_PROLOGUE_BEATS[0];
    const isFirst = this.prologueBeatIndex === 0;
    const isLast = this.prologueBeatIndex === STORY_PROLOGUE_BEATS.length - 1;

    let emblemSvg = '';
    if (beat.emblemKind === 'core') {
      emblemSvg = `
        <svg class="prologue-emblem" viewBox="0 0 84 84" fill="none" aria-hidden="true">
          <circle cx="42" cy="42" r="36" stroke="#f2c166" stroke-width="1.5" stroke-opacity="0.7" />
          <ellipse cx="42" cy="42" rx="34" ry="14" transform="rotate(-26 42 42)" stroke="#69d8d1" stroke-width="1.6" />
          <ellipse cx="42" cy="42" rx="34" ry="14" transform="rotate(26 42 42)" stroke="#f2c166" stroke-width="1.4" />
          <polygon points="42,14 56,42 42,70 28,42" fill="rgba(105,216,209,0.22)" stroke="#ffe5a3" stroke-width="1.8" />
          <circle cx="42" cy="42" r="6" fill="#fff4d2" />
        </svg>`;
    } else if (beat.emblemKind === 'hush') {
      emblemSvg = `
        <svg class="prologue-emblem" viewBox="0 0 84 84" fill="none" aria-hidden="true">
          <circle cx="42" cy="42" r="35" stroke="#b47cff" stroke-width="1.5" stroke-dasharray="6 5" />
          <polygon points="42,10 62,36 42,74 22,36" fill="rgba(143,100,214,0.24)" stroke="#d6b2ff" stroke-width="1.8" />
          <polygon points="42,24 51,38 42,54 33,38" fill="#c792ff" opacity="0.88" />
          <circle cx="15" cy="42" r="4" fill="#d6b2ff" />
          <circle cx="69" cy="42" r="4" fill="#d6b2ff" />
          <circle cx="42" cy="11" r="4" fill="#f2c166" />
        </svg>`;
    } else {
      emblemSvg = `
        <svg class="prologue-emblem" viewBox="0 0 84 84" fill="none" aria-hidden="true">
          <circle cx="42" cy="42" r="34" stroke="#69d8d1" stroke-width="1.4" stroke-opacity="0.65" />
          <circle cx="42" cy="42" r="24" stroke="#f2c166" stroke-width="1.6" />
          <polygon points="42,20 53,42 42,64 31,42" fill="#fff2cb" stroke="#f2c166" stroke-width="1.6" />
          <circle cx="42" cy="42" r="5" fill="#69d8d1" />
        </svg>`;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel prologue-panel" role="dialog" aria-labelledby="prologue-title">
        ${emblemSvg}
        <div class="prologue-chapter-tag">${beat.chapterTag}</div>
        <h2 class="prologue-title" id="prologue-title">${beat.title}</h2>
        <p class="prologue-body">${beat.body}</p>
        <div class="prologue-callout">${beat.lessonCallout}</div>

        <div class="prologue-dots" aria-label="Prologue Progress">
          ${STORY_PROLOGUE_BEATS.map(
            (b) =>
              `<button type="button" class="prologue-dot ${
                b.index === this.prologueBeatIndex ? 'active' : ''
              }" data-pdot="${b.index}" aria-label="Chapter ${b.index + 1}"></button>`
          ).join('')}
        </div>

        <div class="prologue-actions">
          <button type="button" class="btn-subtle" id="btn-prologue-skip">Skip Prologue (Esc)</button>
          <div style="display:flex; gap:10px;">
            ${
              !isFirst
                ? `<button type="button" class="btn-secondary" id="btn-prologue-prev">Back</button>`
                : ''
            }
            <button type="button" class="btn-primary" id="btn-prologue-next">
              ${isLast ? 'Step Into Whispering Grove →' : 'Continue →'}
            </button>
          </div>
        </div>
      </section>
    `;

    overlay.querySelector('#btn-prologue-skip')?.addEventListener('click', () => this.finishPrologue());
    overlay.querySelector('#btn-prologue-prev')?.addEventListener('click', () => {
      if (this.prologueBeatIndex > 0) {
        this.prologueBeatIndex -= 1;
        this.sound.playUiSound('tab');
        this.renderModal();
      }
    });
    overlay.querySelector('#btn-prologue-next')?.addEventListener('click', () => {
      if (!isLast) {
        this.prologueBeatIndex += 1;
        this.sound.playUiSound('tab');
        this.renderModal();
      } else {
        this.finishPrologue();
      }
    });
    overlay.querySelectorAll<HTMLButtonElement>('[data-pdot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pdot'));
        if (Number.isFinite(idx)) {
          this.prologueBeatIndex = idx;
          this.sound.playUiSound('tab');
          this.renderModal();
        }
      });
    });

    this.modalHost.appendChild(overlay);
  }

  private renderBossModal(): void {
    if (!this.bossSession) return;
    const snap = this.bossSession.getSnapshot();
    const isVictory = Boolean(this.bossVictoryInfo) || snap.isDefeated;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    if (isVictory) {
      const levelBonus = this.bossVictoryInfo?.leveledUpTo
        ? `Reached Resonance Level ${this.bossVictoryInfo.leveledUpTo} · Unlocked Harmonic Pulse (Q)!`
        : 'Whispering Grove’s Canopy Harp-Tree Conduit is now unsealed!';
      overlay.innerHTML = `
        <section class="modal-panel boss-panel victory" role="dialog" aria-labelledby="boss-title">
          <div class="boss-victory-box">
            <div class="boss-badge" style="background:rgba(242,193,102,0.2); border-color:rgba(242,193,102,0.55); color:#fff3d1;">
              Act I Boss Purified · Victory
            </div>
            <h2 class="modal-title" id="boss-title" style="font-size:26px; margin:6px 0 10px;">
              ${HOLLOW_MAESTRO_BOSS.victoryTitle}
            </h2>
            <p class="prologue-body" style="font-size:14.5px; margin-bottom:8px;">
              ${HOLLOW_MAESTRO_BOSS.victoryStory}
            </p>
            <div class="boss-victory-reward">
              <span>+${HOLLOW_MAESTRO_BOSS.xpReward} Resonance XP</span>
              <span>·</span>
              <span>${levelBonus}</span>
            </div>
            <div>
              <button type="button" class="btn-primary" id="btn-boss-finish">
                Continue to the Canopy Harp-Tree Conduit (Space)
              </button>
            </div>
          </div>
        </section>
      `;

      overlay.querySelector('#btn-boss-finish')?.addEventListener('click', () => this.closeModal());
      this.modalHost.appendChild(overlay);
      return;
    }

    const jSnap = snap.judgeSnapshot;
    const slotsHtml = jSnap.targetNotes
      .map((stoneId, idx) => {
        const matched = idx < jSnap.matchedCount;
        const isGuidedNext = idx === jSnap.matchedCount && jSnap.guidingLightActive;
        const st = getStoneDef(stoneId);
        if (matched) {
          return `<div class="note-slot matched" title="Matched Stone ${stoneId}">
            ${renderStoneShapeSvg(st.shape, st.color, 22)}
          </div>`;
        }
        if (isGuidedNext) {
          return `<div class="note-slot" style="border-color:#f2c166;" title="Guiding Light: Stone ${stoneId}">
            ${renderStoneShapeSvg(st.shape, st.color, 20)}
          </div>`;
        }
        return `<div class="note-slot">♪</div>`;
      })
      .join('');

    let contourMsg = '';
    if (jSnap.contourHint === 'rises') {
      contourMsg = 'Contour Assist: ↑ The next note RISES to a higher stone.';
    } else if (jSnap.contourHint === 'falls') {
      contourMsg = 'Contour Assist: ↓ The next note FALLS to a lower stone.';
    } else if (jSnap.contourHint === 'stays') {
      contourMsg = 'Contour Assist: → The next note STAYS on the same stone.';
    }

    const shieldsHtml = [0, 1, 2]
      .map((idx) => {
        const broken = idx < snap.currentPhaseIndex;
        return `<span class="boss-shield-pip ${broken ? 'shattered' : ''}">
          ${broken ? '✦ Broken' : `◆ Shield ${idx + 1}`}
        </span>`;
      })
      .join('');

    overlay.innerHTML = `
      <section class="modal-panel boss-panel" role="dialog" aria-labelledby="boss-title">
        <div class="modal-header">
          <div>
            <div class="boss-badge">${snap.bossTitle}</div>
            <h2 class="modal-title" id="boss-title">${snap.bossName}</h2>
            <div class="modal-subtitle">${snap.currentPhase.telegraphCue}</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-boss-close">Step Back (Esc)</button>
        </div>

        <div class="boss-shields-bar">
          <span class="boss-phase-label">${snap.currentPhase.name}</span>
          <div class="boss-shield-pips" aria-label="Boss Dissonance Shields Remaining">${shieldsHtml}</div>
        </div>

        <div class="boss-story-box">${snap.lastEventMessage}</div>

        <div class="encounter-slots">${slotsHtml}</div>

        ${contourMsg ? `<div class="assist-banner">${contourMsg}</div>` : ''}
        ${
          jSnap.missCount >= 3 && jSnap.guidingLightActive
            ? `<div class="assist-banner">Echo’s Guiding Light highlighted Stone ${jSnap.highlightedStone} below to help shatter the shield.</div>`
            : ''
        }

        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-top:12px;">
          <button type="button" class="btn-primary" id="btn-boss-replay">
            Replay Maestro’s Phrase (Space)
          </button>
          <button type="button" class="btn-secondary" id="btn-boss-guide">
            Guiding Light: ${jSnap.guidingLightActive ? 'On' : 'Off'}
          </button>
        </div>
        <p style="text-align:center; font-size:12px; color:var(--text-muted); margin:10px 0 0;">
          Play on Stones 1–7, keys A S D F G H J, or click/tap below to shatter all 3 Dissonance Shields.
        </p>
      </section>
    `;

    overlay.querySelector('#btn-boss-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelector('#btn-boss-replay')?.addEventListener('click', () => this.replayBossPhaseMelody());
    overlay.querySelector('#btn-boss-guide')?.addEventListener('click', () => {
      const next = this.bossSession!.toggleGuidingLight();
      this.stateMgr.getState().accessibility.guidingLight = next.judgeSnapshot.guidingLightActive;
      this.actions.onSaveNow();
      this.renderHudAndStones();
      this.renderModal();
    });

    this.modalHost.appendChild(overlay);
  }

  private renderGuideModal(): void {
    const state = this.stateMgr.getState();
    const summary = this.stateMgr.getWorldCompletionSummary();
    const bossDone = state.defeatedBosses.includes(BEGINNING_BOSS_ID);
    const groveDone = state.restoredConduits.includes('whispering_grove');

    let bodyHtml = '';
    if (this.guideTab === 'controls') {
      bodyHtml = `
        <div class="guide-controls-grid">
          ${CONTROLS_REFERENCE.map(
            (group) => `
            <div class="item-card">
              <div class="item-card-title">${group.category}</div>
              <div>
                ${group.items
                  .map(
                    (it) => `
                  <div class="guide-key-row">
                    <span class="guide-key-pill">${it.keys}</span>
                    <span style="color:var(--text-secondary); text-align:right;">${it.action}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
          ).join('')}
        </div>

        <div class="item-card highlighted">
          <div class="item-card-title">
            <span>Newcomer Quick Actions</span>
            <span class="item-card-meta">${
              state.onboardingStep >= 6
                ? 'Tutorial Complete'
                : state.tutorialSkipped
                ? 'Tutorial Paused'
                : `Lesson ${state.onboardingStep + 1} of 6`
            }</span>
          </div>
          <div class="item-card-desc">
            Camera feels off-axis? Press <strong>F</strong> anytime to swing smoothly behind the Traveler. Auto-Follow Camera &amp; Look Sensitivity can also be adjusted in Settings (Esc).
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
            <button type="button" class="btn-primary" id="btn-guide-prologue">Replay Story Prologue</button>
            <button type="button" class="btn-secondary" id="btn-guide-toggle-tut">
              ${state.tutorialSkipped ? 'Resume Newcomer Tutorial' : 'Restart Tutorial Lessons'}
            </button>
            <button type="button" class="btn-secondary" id="btn-guide-recenter">Recenter Camera (F)</button>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="story-act-list">
          <div class="story-act-card ${groveDone ? 'done' : ''}">
            <div class="item-card-title">
              <span>Act I · Whispering Grove &amp; The Hollow Maestro</span>
              <span class="item-card-meta">${groveDone ? 'Completed' : bossDone ? 'Boss Defeated' : 'In Progress'}</span>
            </div>
            <div class="item-card-desc" style="margin-top:5px;">
              Long ago, the eight lands communicated without spoken words—only melody and emotion. After the Great Hush silenced the Sound Core, a dark sentinel named <strong>The Hollow Maestro</strong> coiled around Whispering Grove’s Canopy Harp-Tree. Learn <em>Joy</em> at the Shrine of Sunlit Buds, wake Lina’s wind-loom, shatter the Maestro’s three Dissonance Shields, and awaken the Grove’s Conduit.
            </div>
          </div>

          <div class="story-act-card ${summary.outerFiveRestoredCount >= 5 ? 'done' : ''}">
            <div class="item-card-title">
              <span>Act II · The Five Outer Valleys &amp; Emotional Voices</span>
              <span class="item-card-meta">${summary.outerFiveRestoredCount} / 5 Conduits Restored</span>
            </div>
            <div class="item-card-desc" style="margin-top:5px;">
              Roam freely across five interconnected biomes in any order: <strong>Whispering Grove</strong> (Joy · Major), <strong>Stillwater Lake</strong> (Calm · Dorian), <strong>Rain Hollow</strong> (Sorrow · Natural Minor), <strong>Ember Peaks</strong> (Courage · Mixolydian), and <strong>Crystal Spires</strong> (Wonder · Lydian). Each valley’s keeper responds uniquely to the emotional melody you sing.
            </div>
          </div>

          <div class="story-act-card ${state.soundCoreCompleted ? 'done' : ''}">
            <div class="item-card-title">
              <span>Act III · The Sound Core &amp; Far Horizons</span>
              <span class="item-card-meta">${
                state.epilogueCompleted
                  ? 'True Symphony Complete'
                  : state.soundCoreCompleted
                  ? 'Epilogue Unlocked'
                  : 'Awaiting Five Voices'
              }</span>
            </div>
            <div class="item-card-desc" style="margin-top:5px;">
              Once all five outer ley-beams ignite the central <strong>Sound Core</strong>, cross the southern bridge to answer the five Hush Aspects and sing <em>Whole Harmony</em>. Doing so parts the Mirage Veil to the <strong>Amber Dunes</strong> (Longing) and raises the Starlight Stairway to the <strong>Astral Observatory</strong> (Serenity).
            </div>
          </div>
        </div>
      `;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Controls and Story Chronicle Guide">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Traveler’s Guide &amp; Story Chronicle</h2>
            <div class="modal-subtitle">Master controls, camera comfort, and the nonverbal musical story of Project SCA</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-guide-close">Close (K)</button>
        </div>

        <div class="tab-bar">
          <button type="button" class="tab-btn ${this.guideTab === 'controls' ? 'active' : ''}" data-gtab="controls">
            Controls &amp; Tutorial
          </button>
          <button type="button" class="tab-btn ${this.guideTab === 'story' ? 'active' : ''}" data-gtab="story">
            Story Chronicle (Acts I–III)
          </button>
        </div>

        ${bodyHtml}
      </section>
    `;

    overlay.querySelector('#btn-guide-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelectorAll<HTMLButtonElement>('[data-gtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.guideTab = btn.getAttribute('data-gtab') as 'controls' | 'story';
        this.sound.playUiSound('tab');
        this.renderModal();
      });
    });

    overlay.querySelector('#btn-guide-prologue')?.addEventListener('click', () => {
      this.openPrologueReplay();
    });
    overlay.querySelector('#btn-guide-toggle-tut')?.addEventListener('click', () => {
      if (state.tutorialSkipped) {
        this.stateMgr.setTutorialSkipped(false);
      } else {
        state.onboardingStep = 0;
        this.tutorialStoneNotesPlayed = 0;
        this.stateMgr.setTutorialSkipped(false);
      }
      this.actions.onSaveNow();
      this.closeModal();
      this.showToast('Newcomer tutorial active in the top-left guide card!');
    });
    overlay.querySelector('#btn-guide-recenter')?.addEventListener('click', () => {
      this.actions.onRecenterCamera();
      this.closeModal();
    });

    this.modalHost.appendChild(overlay);
  }

  private renderEncounterModal(): void {
    if (!this.encounterCtx) return;
    const snap = this.encounterCtx.judge.getSnapshot();

    const slotsHtml = snap.targetNotes
      .map((stoneId, idx) => {
        const matched = idx < snap.matchedCount;
        const isGuidedNext = idx === snap.matchedCount && snap.guidingLightActive;
        const st = getStoneDef(stoneId);
        if (matched) {
          return `<div class="note-slot matched" title="Matched Stone ${stoneId}">
            ${renderStoneShapeSvg(st.shape, st.color, 22)}
          </div>`;
        }
        if (isGuidedNext) {
          return `<div class="note-slot" style="border-color:#f2c166;" title="Guiding Light: Stone ${stoneId}">
            ${renderStoneShapeSvg(st.shape, st.color, 20)}
          </div>`;
        }
        return `<div class="note-slot">♪</div>`;
      })
      .join('');

    let contourMsg = '';
    if (snap.contourHint === 'rises') {
      contourMsg = 'Contour Assist: ↑ The next note RISES to a higher stone.';
    } else if (snap.contourHint === 'falls') {
      contourMsg = 'Contour Assist: ↓ The next note FALLS to a lower stone.';
    } else if (snap.contourHint === 'stays') {
      contourMsg = 'Contour Assist: → The next note STAYS on the same stone.';
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-labelledby="enc-title">
        <div class="modal-header">
          <div>
            ${
              snap.isOptionalEarTrial
                ? `<div class="optional-badge">${snap.trialBadgeLabel} · Never Gates Story</div>`
                : ''
            }
            <h2 class="modal-title" id="enc-title">${this.encounterCtx.title}</h2>
            <div class="modal-subtitle">${this.encounterCtx.subtitle}</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-enc-close">Step Back (Esc)</button>
        </div>

        <div class="encounter-slots">${slotsHtml}</div>

        ${contourMsg ? `<div class="assist-banner">${contourMsg}</div>` : ''}
        ${
          snap.missCount >= 3 && snap.guidingLightActive
            ? `<div class="assist-banner">Guiding Light gently highlighted Stone ${snap.highlightedStone} below to help you continue.</div>`
            : ''
        }

        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-top:14px;">
          <button type="button" class="btn-primary" id="btn-enc-replay">
            Replay Melody (Space)
          </button>
          <button type="button" class="btn-secondary" id="btn-enc-guide">
            Guiding Light: ${snap.guidingLightActive ? 'On' : 'Off'}
          </button>
        </div>
        <p style="text-align:center; font-size:12px; color:var(--text-muted); margin:12px 0 0;">
          Play on Stones 1–7, keys A S D F G H J, Tab + Enter, or click/tap below. Order matters, never speed or rhythm.
        </p>
      </section>
    `;

    overlay.querySelector('#btn-enc-close')?.addEventListener('click', () => this.closeModal());
    overlay
      .querySelector('#btn-enc-replay')
      ?.addEventListener('click', () => this.replayEncounterTargetMelody());
    overlay.querySelector('#btn-enc-guide')?.addEventListener('click', () => {
      const next = this.encounterCtx!.judge.toggleGuidingLight();
      this.stateMgr.getState().accessibility.guidingLight = next.guidingLightActive;
      this.renderHudAndStones();
      this.renderModal();
    });

    this.modalHost.appendChild(overlay);
  }

  private renderDialogueModal(): void {
    if (!this.dialogueCtx) return;
    const availableMelodies = this.stateMgr.getAllAvailableMelodies();

    const cardsHtml =
      availableMelodies.length === 0
        ? `<div class="item-card">
            <div class="item-card-title">No Melodies Attuned Yet</div>
            <div class="item-card-desc">
              Visit a nearby Regional Signature Shrine (like Whispering Grove’s Shrine of Sunlit Buds) to learn your first emotional melody!
            </div>
          </div>`
        : availableMelodies
            .map(
              (m) => `
            <div class="item-card">
              <div class="item-card-title">
                <span>${m.title}</span>
                <span class="item-card-meta">${m.emotionLabel}${m.isCustom ? ' · Custom' : ''}</span>
              </div>
              <div class="item-card-desc">“${m.meaning}”</div>
              <div style="font-family:var(--font-mono); font-size:11.5px; color:var(--text-muted);">
                Stones: ${m.notes.join(' – ')}
              </div>
              <button type="button" class="btn-primary" data-sing-melody="${m.id}" style="margin-top:auto;">
                Sing ${m.emotionLabel}
              </button>
            </div>
          `
            )
            .join('');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-labelledby="dlg-title">
        <div class="modal-header">
          <div>
            <h2 class="modal-title" id="dlg-title">${this.dialogueCtx.title}</h2>
            <div class="modal-subtitle">${this.dialogueCtx.role}</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-dlg-close">
            ${this.dialogueCtx.hasResponded ? 'Continue (Space)' : 'Leave Gently (Esc)'}
          </button>
        </div>

        <div class="npc-dialogue-box">
          <div class="npc-glyph-avatar" aria-label="Expressive Glyph">${this.dialogueCtx.glyph}</div>
          <div style="font-size:14.5px; line-height:1.52;">${this.dialogueCtx.caption}</div>
        </div>

        <div style="font-size:13px; color:var(--text-secondary); margin-bottom:10px;">
          Choose a learned melody below—or play its stone notes live on <strong>1–7 / A–J</strong>:
        </div>
        <div class="card-grid">${cardsHtml}</div>
      </section>
    `;

    overlay.querySelector('#btn-dlg-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelectorAll<HTMLButtonElement>('[data-sing-melody]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sing-melody');
        const found = availableMelodies.find((m) => m.id === id);
        if (found) {
          this.performMelodyInDialogue(found);
        }
      });
    });

    this.modalHost.appendChild(overlay);
  }

  private renderMapModal(): void {
    const state = this.stateMgr.getState();
    const selReg = REGIONS[this.selectedMapRegion];
    const selRest = this.stateMgr.getRegionRestoration(this.selectedMapRegion);
    const selUnlocked = this.stateMgr.isRegionAccessible(this.selectedMapRegion);
    const waystoneDiscovered = state.discoveredWaystones.includes(this.selectedMapRegion);
    const canFastTravel =
      selUnlocked &&
      waystoneDiscovered &&
      state.unlockedAbilities.includes('waystone_song');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Open World Map">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Topographic World Map</h2>
            <div class="modal-subtitle">
              Click any region on the map to inspect its landmark, mode, restoration, or Waystone.
            </div>
          </div>
          <button type="button" class="btn-subtle" id="btn-map-close">Close (M)</button>
        </div>

        <div class="map-layout">
          <canvas id="world-map-canvas" class="world-map-canvas" width="440" height="440"></canvas>
          <div class="item-card">
            <div class="item-card-title">
              <span>${selReg.name}</span>
              <span class="item-card-meta">${selReg.emotionLabel}</span>
            </div>
            <div style="font-size:12px; color:var(--accent-teal);">
              ${MUSICAL_MODES[selReg.modeId].displayName} · ${selRest}% Restored
            </div>
            <div class="item-card-desc">
              <strong>${selReg.landmarkName}:</strong> ${selReg.landmarkDescription}
            </div>
            <div class="item-card-desc">
              ${
                selUnlocked
                  ? selReg.restorationDescription
                  : selReg.unlockRule === 'requires_outer_five'
                  ? 'Locked Sanctuary: Restore all five outer regional conduits and learn their signature melodies first.'
                  : 'Sleeping Horizon: Opens after uniting every voice at the Sound Core climax.'
              }
            </div>
            <button type="button" class="btn-secondary" id="btn-map-compass">
              Point Echo Toward ${selReg.name}
            </button>
            <button type="button" class="btn-primary" id="btn-map-travel" ${
              canFastTravel ? '' : 'disabled'
            }>
              ${
                canFastTravel
                  ? 'Sing Waystone Travel'
                  : !waystoneDiscovered
                  ? 'Discover Regional Waystone First'
                  : 'Waystone Song Unlocks at Lv.5'
              }
            </button>
          </div>
        </div>
      </section>
    `;

    overlay.querySelector('#btn-map-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelector('#btn-map-compass')?.addEventListener('click', () => {
      this.actions.onSetCompassFocus(selReg.waystonePos, selReg.name);
      this.closeModal();
      this.showToast(`Echo now leans toward ${selReg.name} (${selReg.landmarkName}).`);
    });
    overlay.querySelector('#btn-map-travel')?.addEventListener('click', () => {
      if (!canFastTravel) return;
      this.actions.onFastTravelToWaystone(this.selectedMapRegion);
      this.closeModal();
    });

    this.modalHost.appendChild(overlay);

    const canvas = overlay.querySelector('#world-map-canvas') as HTMLCanvasElement;
    this.drawWorldMapCanvas(canvas);
    canvas.addEventListener('click', (ev) => {
      const rect = canvas.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / rect.width;
      const nz = (ev.clientY - rect.top) / rect.height;
      const wx = (nx - 0.5) * 900;
      const wz = (nz - 0.5) * 900;

      let closest: RegionId = this.selectedMapRegion;
      let bestD = Infinity;
      for (const rId of ALL_REGION_IDS) {
        const c = REGIONS[rId].center;
        const d = Math.hypot(wx - c.x, wz - c.z);
        if (d < bestD) {
          bestD = d;
          closest = rId;
        }
      }
      this.selectedMapRegion = closest;
      this.sound.playUiSound('tab');
      this.renderModal();
    });
  }

  private drawWorldMapCanvas(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const state = this.stateMgr.getState();

    // Sample terrain height & biome restoration across a crisp grid
    const step = 5;
    for (let py = 0; py < H; py += step) {
      for (let px = 0; px < W; px += step) {
        const wx = (px / W - 0.5) * 900;
        const wz = (py / H - 0.5) * 900;
        const h = getTerrainHeight(wx, wz);
        if (h < WATER_LEVEL) {
          ctx.fillStyle = '#255e69';
        } else {
          let bestReg: RegionId = 'whispering_grove';
          let bestS = Infinity;
          for (const id of ALL_REGION_IDS) {
            const d = Math.hypot(wx - REGIONS[id].center.x, wz - REGIONS[id].center.z) / REGIONS[id].radius;
            if (d < bestS) {
              bestS = d;
              bestReg = id;
            }
          }
          const rest = this.stateMgr.getRegionRestoration(bestReg);
          ctx.fillStyle = rest >= 50 ? REGIONS[bestReg].palette.restoredGround : REGIONS[bestReg].palette.mutedGround;
        }
        ctx.fillRect(px, py, step, step);
      }
    }

    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx / 900) + 0.5) * W,
      ((wz / 900) + 0.5) * H,
    ];

    // Draw unresolved Silence markers
    for (const sil of SILENCE_ENCOUNTERS) {
      if (state.resolvedSilences.includes(sil.id)) continue;
      const [sx, sy] = toPx(sil.position.x, sil.position.z);
      ctx.fillStyle = 'rgba(20, 24, 34, 0.85)';
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw 8 Region Centers & Labels
    for (const id of ALL_REGION_IDS) {
      const reg = REGIONS[id];
      const [cx, cy] = toPx(reg.center.x, reg.center.z);
      const unlocked = this.stateMgr.isRegionAccessible(id);
      const selected = id === this.selectedMapRegion;

      ctx.beginPath();
      ctx.arc(cx, cy, selected ? 13 : 9, 0, Math.PI * 2);
      ctx.fillStyle = unlocked ? reg.palette.landmarkColor : '#4f5661';
      ctx.fill();
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.strokeStyle = selected ? '#ffffff' : '#111820';
      ctx.stroke();

      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff8ea';
      ctx.fillText(reg.name, cx, cy - 15);
    }

    // Draw Player Position Arrow
    const [px, py] = toPx(state.playerPosition.x, state.playerPosition.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#101820';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private renderJournalModal(): void {
    const state = this.stateMgr.getState();
    const summary = this.stateMgr.getWorldCompletionSummary();

    let bodyHtml = '';
    if (this.journalTab === 'quests') {
      bodyHtml = `<div class="card-grid">
        ${QUEST_DEFINITIONS.map((q) => {
          const qs = state.questStates[q.id] ?? { status: 'locked', currentStepIndex: 0 };
          const step = q.steps[Math.min(q.steps.length - 1, qs.currentStepIndex)];
          return `
            <div class="item-card ${qs.status === 'active' ? 'highlighted' : ''}">
              <div class="item-card-title">
                <span>${q.title}</span>
                <span class="item-card-meta">${q.category.toUpperCase()} · ${qs.status}</span>
              </div>
              <div style="font-size:12px; color:var(--accent-teal);">${REGIONS[q.regionId].name} · +${q.xpReward} XP</div>
              <div class="item-card-desc">${q.summary}</div>
              ${
                qs.status !== 'locked' && qs.status !== 'completed' && step
                  ? `<div style="font-size:12px; color:#fff2cc; margin-top:4px;">Current: ${step.description}</div>`
                  : ''
              }
            </div>
          `;
        }).join('')}
      </div>`;
    } else if (this.journalTab === 'progression') {
      const xpInfo = getXpProgressForLevel(state.xp);
      bodyHtml = `
        <div class="item-card" style="margin-bottom:14px;">
          <div class="item-card-title">
            <span>Resonance Level ${state.level}</span>
            <span class="item-card-meta">${state.xp} Total XP · World ${summary.averageRestorationPercent}% Restored</span>
          </div>
          <div class="progress-track" style="height:9px;">
            <div class="progress-fill gold" style="width:${Math.round(xpInfo.progress01 * 100)}%"></div>
          </div>
          <div class="item-card-desc">
            Quests: ${summary.completedQuestsCount}/${summary.totalQuestsCount} ·
            Silences Lifted: ${summary.silencesResolved}/${summary.totalSilences} ·
            Memories: ${summary.memoriesFound}/${summary.totalMemories} ·
            Optional Ear Trials: ${summary.earTrialsCompleted}/${summary.totalEarTrials}
          </div>
        </div>

        <h3 style="font-size:15px; margin:12px 0 8px;">Instrument Voices (Changes Stones Everywhere)</h3>
        <div class="card-grid" style="margin-bottom:16px;">
          ${ALL_INSTRUMENT_IDS.map((instId) => {
            const def = INSTRUMENTS[instId];
            const unlocked = state.unlockedInstruments.includes(instId);
            const equipped = state.equippedInstrument === instId;
            return `
              <div class="item-card ${equipped ? 'highlighted' : ''}">
                <div class="item-card-title">
                  <span>${def.name}</span>
                  <span class="item-card-meta">${equipped ? 'Equipped' : unlocked ? 'Unlocked' : 'Locked'}</span>
                </div>
                <div class="item-card-desc">${def.description}</div>
                <div style="font-size:11.5px; color:var(--text-muted);">${
                  unlocked ? def.worldAbilityDescription : def.unlockCondition
                }</div>
                ${
                  unlocked
                    ? `<button type="button" class="${
                        equipped ? 'btn-secondary' : 'btn-primary'
                      }" data-equip-inst="${instId}">
                        ${equipped ? 'Test Voice Chime' : 'Equip Voice'}
                      </button>`
                    : ''
                }
              </div>
            `;
          }).join('')}
        </div>

        <h3 style="font-size:15px; margin:12px 0 8px;">Exploration &amp; Harmonic Traversal Abilities</h3>
        <div class="card-grid">
          ${Object.values(TRAVERSAL_ABILITIES)
            .map((ab) => {
              const unlocked = state.unlockedAbilities.includes(ab.id);
              return `
              <div class="item-card ${unlocked ? 'highlighted' : ''}">
                <div class="item-card-title">
                  <span>${ab.name}</span>
                  <span class="item-card-meta">${unlocked ? ab.keyHint : `Unlocks Lv.${ab.requiredLevel}`}</span>
                </div>
                <div class="item-card-desc">${ab.description}</div>
              </div>
            `;
            })
            .join('')}
        </div>
      `;
    } else {
      bodyHtml = `<div class="card-grid">
        ${LORE_MEMORIES.map((mem) => {
          const found = state.collectedMemories.includes(mem.id);
          return `
            <div class="item-card ${found ? 'highlighted' : ''}">
              <div class="item-card-title">
                <span>${found ? mem.title : 'Unfound Echo Memory'}</span>
                <span class="item-card-meta">${REGIONS[mem.regionId].name}</span>
              </div>
              <div class="item-card-desc">
                ${
                  found
                    ? mem.excerpt
                    : `Hidden somewhere in ${REGIONS[mem.regionId].name}. Use Harmonic Pulse (Q) at Level 2+ to sense its echo.`
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>`;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Traveler Journal">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Traveler’s Journal</h2>
            <div class="modal-subtitle">Quests, Instrument Voices, Traversal Abilities, and Collected Lore</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-journal-close">Close (J)</button>
        </div>

        <div class="tab-bar">
          <button type="button" class="tab-btn ${this.journalTab === 'quests' ? 'active' : ''}" data-jtab="quests">
            Quests (${summary.completedQuestsCount}/${summary.totalQuestsCount})
          </button>
          <button type="button" class="tab-btn ${this.journalTab === 'progression' ? 'active' : ''}" data-jtab="progression">
            Instruments &amp; Abilities
          </button>
          <button type="button" class="tab-btn ${this.journalTab === 'memories' ? 'active' : ''}" data-jtab="memories">
            Memories &amp; Lore (${summary.memoriesFound}/${summary.totalMemories})
          </button>
        </div>

        ${bodyHtml}
      </section>
    `;

    overlay.querySelector('#btn-journal-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelectorAll<HTMLButtonElement>('[data-jtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.journalTab = btn.getAttribute('data-jtab') as 'quests' | 'progression' | 'memories';
        this.sound.playUiSound('tab');
        this.renderModal();
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-equip-inst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const instId = btn.getAttribute('data-equip-inst') as typeof state.equippedInstrument;
        this.stateMgr.equipInstrument(instId);
        this.sound.setEquippedInstrument(instId);
        this.sound.playMelodySequence([1, 3, 5], REGIONS[state.currentRegion].modeId, {
          source: 'player',
          stepMs: 180,
        });
        this.actions.onSaveNow();
        this.renderModal();
      });
    });

    this.modalHost.appendChild(overlay);
  }

  private renderCodexModal(): void {
    const state = this.stateMgr.getState();

    let contentHtml = '';
    if (this.codexTab === 'codex') {
      contentHtml = `<div class="card-grid">
        ${ALL_REGION_IDS.map((regId) => {
          const reg = REGIONS[regId];
          const mel = getSignatureMelodyForRegion(regId);
          const mode = MUSICAL_MODES[mel.modeId];
          const learned = state.learnedMelodies.includes(mel.id);
          return `
            <div class="item-card ${learned ? 'highlighted' : ''}">
              <div class="item-card-title">
                <span>${learned ? mel.title : `${reg.name} Voice`}</span>
                <span class="item-card-meta">${mel.emotionLabel}</span>
              </div>
              <div style="font-size:12px; color:var(--accent-teal);">${mode.displayName}</div>
              <div class="item-card-desc">
                ${
                  learned
                    ? `<strong>Meaning:</strong> “${mel.meaning}”<br/>${mel.usageHint}`
                    : `Attune ${REGIONAL_SHRINES[regId].name} in ${reg.name} to learn this regional phrase.`
                }
              </div>
              ${
                learned
                  ? `<div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; margin:4px 0;">
                      ${mel.notes
                        .map((n) => {
                          const st = getStoneDef(n);
                          return `<span title="Stone ${n}">${renderStoneShapeSvg(st.shape, st.color, 18)}</span>`;
                        })
                        .join('')}
                      <span style="font-family:var(--font-mono); font-size:11.5px; margin-left:4px;">[${mel.notes.join(
                        '-'
                      )}]</span>
                    </div>
                    <div style="display:flex; gap:6px; margin-top:auto;">
                      <button type="button" class="btn-secondary" data-preview-mel="${mel.id}">Listen</button>
                      <button type="button" class="btn-primary" data-world-mel="${mel.id}">Sing in World</button>
                    </div>`
                  : ''
              }
            </div>
          `;
        }).join('')}
      </div>`;
    } else {
      const draftChips =
        this.composeNotes.length === 0
          ? `<span style="color:var(--text-muted); font-size:13px;">Tap Stones 1–7 below (or press 1–7 / A–J) to record 4 to 8 notes...</span>`
          : this.composeNotes
              .map((n) => {
                const st = getStoneDef(n);
                return `<div class="note-slot matched" style="width:36px; height:36px;">
                  ${renderStoneShapeSvg(st.shape, st.color, 18)}
                </div>`;
              })
              .join('');

      contentHtml = `
        <div class="item-card" style="margin-bottom:14px;">
          <div class="item-card-title">
            <span>Record Personal Phrase (${this.composeNotes.length}/8 Notes · Min 4)</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn-subtle" id="btn-comp-undo">Undo</button>
              <button type="button" class="btn-subtle" id="btn-comp-clear">Clear</button>
              <button type="button" class="btn-secondary" id="btn-comp-preview" ${
                this.composeNotes.length === 0 ? 'disabled' : ''
              }>Preview</button>
            </div>
          </div>

          <div class="encounter-slots" style="margin:10px 0; min-height:42px;">${draftChips}</div>

          <div class="form-row">
            <label class="form-field">
              <span>Phrase Name</span>
              <input type="text" id="inp-comp-title" maxlength="44" placeholder="e.g., Dawn Lantern Call" value="${this.escapeAttr(
                this.composeTitle
              )}" />
            </label>
            <label class="form-field">
              <span>Spoken Meaning</span>
              <input type="text" id="inp-comp-meaning" maxlength="88" placeholder="e.g., Walk beside me in peace." value="${this.escapeAttr(
                this.composeMeaning
              )}" />
            </label>
          </div>

          <div class="form-row">
            <label class="form-field">
              <span>Emotion Carried</span>
              <select id="sel-comp-emotion">
                ${(['joy', 'calm', 'sorrow', 'courage', 'wonder', 'harmony', 'longing', 'serenity'] as EmotionId[])
                  .map(
                    (em) =>
                      `<option value="${em}" ${this.composeEmotion === em ? 'selected' : ''}>${
                        em.charAt(0).toUpperCase() + em.slice(1)
                      }</option>`
                  )
                  .join('')}
              </select>
            </label>
            <label class="form-field">
              <span>Modal Tuning</span>
              <select id="sel-comp-mode">
                ${Object.values(MUSICAL_MODES)
                  .map(
                    (m) =>
                      `<option value="${m.id}" ${this.composeMode === m.id ? 'selected' : ''}>${
                        m.displayName
                      }</option>`
                  )
                  .join('')}
              </select>
            </label>
          </div>

          ${
            this.composeFeedback
              ? `<div class="assist-banner">${this.composeFeedback}</div>`
              : ''
          }

          <button type="button" class="btn-primary" id="btn-comp-save">
            Save Phrase Locally to Codex
          </button>
        </div>

        <h3 style="font-size:15px; margin:10px 0 8px;">Your Saved Custom Melodies (${
          state.customMelodies.length
        })</h3>
        <div class="card-grid">
          ${
            state.customMelodies.length === 0
              ? `<div class="item-card"><div class="item-card-desc">Record 4–8 notes above to save your own playable melodies! Lutist Solen at the Crossroads loves hearing original songs.</div></div>`
              : state.customMelodies
                  .map(
                    (cm) => `
                  <div class="item-card highlighted">
                    <div class="item-card-title">
                      <span>${this.escapeHtml(cm.title)}</span>
                      <span class="item-card-meta">${cm.emotionLabel}</span>
                    </div>
                    <div class="item-card-desc">“${this.escapeHtml(cm.meaning)}”</div>
                    <div style="font-family:var(--font-mono); font-size:11.5px;">Stones: [${cm.notes.join(
                      '-'
                    )}]</div>
                    <div style="display:flex; gap:6px; margin-top:auto;">
                      <button type="button" class="btn-primary" data-world-custom="${cm.id}">Sing in World</button>
                      <button type="button" class="btn-danger" data-del-custom="${cm.id}">Delete</button>
                    </div>
                  </div>
                `
                  )
                  .join('')
          }
        </div>
      `;
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Melody Codex and Compose Studio">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Melody Codex &amp; Compose Studio</h2>
            <div class="modal-subtitle">Every learned regional emotion and your own custom 4–8 note phrases</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-codex-close">Close (C)</button>
        </div>

        <div class="tab-bar">
          <button type="button" class="tab-btn ${this.codexTab === 'codex' ? 'active' : ''}" data-ctab="codex">
            Regional Signature Codex (${state.learnedMelodies.length}/8)
          </button>
          <button type="button" class="tab-btn ${this.codexTab === 'compose' ? 'active' : ''}" data-ctab="compose">
            Compose Studio (${state.customMelodies.length} Saved)
          </button>
        </div>

        ${contentHtml}
      </section>
    `;

    overlay.querySelector('#btn-codex-close')?.addEventListener('click', () => this.closeModal());
    overlay.querySelectorAll<HTMLButtonElement>('[data-ctab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.codexTab = btn.getAttribute('data-ctab') as 'codex' | 'compose';
        this.sound.playUiSound('tab');
        this.renderModal();
      });
    });

    // Codex Tab actions
    overlay.querySelectorAll<HTMLButtonElement>('[data-preview-mel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mel = SIGNATURE_MELODIES[btn.getAttribute('data-preview-mel')!];
        if (mel) {
          this.stopSequencePlayback();
          this.cancelSequencePlayback = this.sound.playMelodySequence(mel.notes, mel.modeId, {
            source: 'player',
          });
        }
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-world-mel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mel = SIGNATURE_MELODIES[btn.getAttribute('data-world-mel')!];
        if (mel) {
          this.closeModal();
          this.actions.onWorldSingMelody(mel);
        }
      });
    });

    // Compose Studio Tab bindings
    overlay.querySelector('#inp-comp-title')?.addEventListener('input', (e) => {
      this.composeTitle = (e.target as HTMLInputElement).value;
    });
    overlay.querySelector('#inp-comp-meaning')?.addEventListener('input', (e) => {
      this.composeMeaning = (e.target as HTMLInputElement).value;
    });
    overlay.querySelector('#sel-comp-emotion')?.addEventListener('change', (e) => {
      this.composeEmotion = (e.target as HTMLSelectElement).value as EmotionId;
    });
    overlay.querySelector('#sel-comp-mode')?.addEventListener('change', (e) => {
      this.composeMode = (e.target as HTMLSelectElement).value as MusicalModeId;
    });

    overlay.querySelector('#btn-comp-undo')?.addEventListener('click', () => {
      this.composeNotes.pop();
      this.renderModal();
    });
    overlay.querySelector('#btn-comp-clear')?.addEventListener('click', () => {
      this.composeNotes = [];
      this.composeFeedback = '';
      this.renderModal();
    });
    overlay.querySelector('#btn-comp-preview')?.addEventListener('click', () => {
      if (this.composeNotes.length > 0) {
        this.stopSequencePlayback();
        this.cancelSequencePlayback = this.sound.playMelodySequence(
          this.composeNotes,
          this.composeMode,
          { source: 'player', stepMs: 280 }
        );
      }
    });

    overlay.querySelector('#btn-comp-save')?.addEventListener('click', () => {
      const res = this.stateMgr.saveCustomMelody({
        title: this.composeTitle,
        meaning: this.composeMeaning,
        emotion: this.composeEmotion,
        modeId: this.composeMode,
        notes: this.composeNotes,
      });
      if (!res.valid) {
        this.composeFeedback = res.error ?? 'Phrase requires 4–8 notes.';
        this.sound.playUiSound('gentle_miss');
        this.renderModal();
        return;
      }
      this.composeNotes = [];
      this.composeTitle = '';
      this.composeMeaning = '';
      this.composeFeedback = `Saved "${res.melody!.title}" to your Codex! Play it anywhere in the world.`;
      this.sound.playUiSound('confirm');
      this.actions.onSaveNow();
      this.renderModal();
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-world-custom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-world-custom');
        const found = state.customMelodies.find((m) => m.id === id);
        if (found) {
          this.closeModal();
          this.actions.onWorldSingMelody(found);
        }
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-del-custom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-custom')!;
        this.stateMgr.deleteCustomMelody(id);
        this.actions.onSaveNow();
        this.renderModal();
      });
    });

    this.modalHost.appendChild(overlay);
  }

  private renderPauseSettingsModal(): void {
    const state = this.stateMgr.getState();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Pause and Accessibility Settings">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Settings &amp; Accessibility</h2>
            <div class="modal-subtitle">Audio synthesis mix, Guiding Light, Reduce Motion, and Local Save controls</div>
          </div>
          <button type="button" class="btn-subtle" id="btn-pause-resume">Resume</button>
        </div>

        <div class="setting-row">
          <span>Mute All Audio (True Hardware Gate)</span>
          <button type="button" class="pill-toggle ${state.audio.muted ? 'active' : ''}" id="set-mute">
            ${state.audio.muted ? 'Muted (Click to Unmute)' : 'Sound Active'}
          </button>
        </div>

        <div class="setting-row">
          <label for="rng-master">Master Volume (${Math.round(state.audio.masterVolume * 100)}%)</label>
          <input id="rng-master" type="range" min="0" max="100" value="${Math.round(
            state.audio.masterVolume * 100
          )}" />
        </div>
        <div class="setting-row">
          <label for="rng-music">Regional Ambient Bed (${Math.round(state.audio.musicVolume * 100)}%)</label>
          <input id="rng-music" type="range" min="0" max="100" value="${Math.round(
            state.audio.musicVolume * 100
          )}" />
        </div>
        <div class="setting-row">
          <label for="rng-stone">Resonance Stones &amp; Voices (${Math.round(
            state.audio.stoneVolume * 100
          )}%)</label>
          <input id="rng-stone" type="range" min="0" max="100" value="${Math.round(
            state.audio.stoneVolume * 100
          )}" />
        </div>
        <div class="setting-row">
          <label for="rng-sfx">Weather &amp; World SFX (${Math.round(state.audio.sfxVolume * 100)}%)</label>
          <input id="rng-sfx" type="range" min="0" max="100" value="${Math.round(
            state.audio.sfxVolume * 100
          )}" />
        </div>

        <div class="setting-row">
          <span>Guiding Light Next-Stone Highlight</span>
          <button type="button" class="pill-toggle ${
            state.accessibility.guidingLight ? 'active' : ''
          }" id="set-guide">
            ${state.accessibility.guidingLight ? 'Enabled' : 'Auto after 3 Misses'}
          </button>
        </div>

        <div class="setting-row">
          <span>Reduce Motion (Respects OS Preference)</span>
          <button type="button" class="pill-toggle ${
            state.accessibility.reduceMotion ? 'active' : ''
          }" id="set-motion">
            ${state.accessibility.reduceMotion ? 'Reduced Motion On' : 'Standard Motion'}
          </button>
        </div>

        <div class="setting-row">
          <span>Auto-Follow Camera While Turning</span>
          <button type="button" class="pill-toggle ${
            state.controls.autoFollowCamera ? 'active' : ''
          }" id="set-autofollow">
            ${state.controls.autoFollowCamera ? 'Enabled (Smooth)' : 'Manual Orbit Only'}
          </button>
        </div>

        <div class="setting-row">
          <label for="rng-cam-sens">Camera Look Sensitivity (${state.controls.cameraSensitivity.toFixed(
            1
          )}×)</label>
          <input id="rng-cam-sens" type="range" min="50" max="180" value="${Math.round(
            state.controls.cameraSensitivity * 100
          )}" />
        </div>

        <div class="setting-row">
          <div>
            <div>Graphics Quality</div>
            <div style="font-size:11.5px; color:var(--text-muted);">
              Active: ${this.actions.getGraphicsQualityLabel()}
            </div>
          </div>
          <div class="quality-selector" role="group" aria-label="Graphics Quality">
            ${(
              [
                ['auto', 'Auto'],
                ['high', 'High'],
                ['balanced', 'Balanced'],
                ['performance', 'Saver'],
              ] as Array<[GraphicsQualityMode, string]>
            )
              .map(
                ([mode, label]) => `
                <button type="button" class="pill-toggle ${
                  (state.controls.graphicsQuality ?? 'auto') === mode ? 'active' : ''
                }" data-gfx-mode="${mode}">${label}</button>
              `
              )
              .join('')}
          </div>
        </div>

        <div class="setting-row">
          <span>On-Screen Touch Controls</span>
          <button type="button" class="pill-toggle ${
            this.actions.isTouchControlsVisible() ? 'active' : ''
          }" id="set-touch">
            ${this.actions.isTouchControlsVisible() ? 'Visible' : 'Hidden'}
          </button>
        </div>

        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:18px;">
          <button type="button" class="btn-primary" id="btn-set-save">Save Journey Now</button>
          <button type="button" class="btn-secondary" id="btn-set-guide">Controls &amp; Story Guide (K)</button>
          <button type="button" class="btn-secondary" id="btn-set-prologue">Replay Story Prologue</button>
          ${
            state.soundCoreCompleted
              ? `<button type="button" class="btn-secondary" id="btn-set-ending">View Completion Summary</button>`
              : ''
          }
          <button type="button" class="btn-secondary" id="btn-set-title">Return to Title Screen</button>
          <button type="button" class="btn-danger" id="btn-set-reset">
            ${this.confirmResetArmed ? 'Confirm Reset Save Data' : 'Reset Save Data'}
          </button>
        </div>
      </section>
    `;

    overlay.querySelector('#btn-pause-resume')?.addEventListener('click', () => this.closeModal());
    overlay.querySelector('#set-mute')?.addEventListener('click', () => this.toggleMute());
    overlay.querySelector('#set-guide')?.addEventListener('click', () => this.toggleGlobalGuidingLight());

    overlay.querySelector('#set-motion')?.addEventListener('click', () => {
      state.accessibility.reduceMotion = !state.accessibility.reduceMotion;
      this.syncBodyAccessibilityClasses();
      this.actions.onSaveNow();
      this.renderModal();
    });

    overlay.querySelector('#set-autofollow')?.addEventListener('click', () => {
      state.controls.autoFollowCamera = !state.controls.autoFollowCamera;
      this.actions.onSaveNow();
      this.renderModal();
    });

    overlay.querySelector('#rng-cam-sens')?.addEventListener('input', (e) => {
      state.controls.cameraSensitivity = Number((e.target as HTMLInputElement).value) / 100;
      this.actions.onSaveNow();
    });
    overlay.querySelector('#rng-cam-sens')?.addEventListener('change', () => this.renderModal());

    overlay.querySelectorAll<HTMLButtonElement>('[data-gfx-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-gfx-mode') as GraphicsQualityMode;
        state.controls.graphicsQuality = mode;
        const activeLabel = this.actions.onGraphicsQualityChange(mode);
        this.actions.onSaveNow();
        this.sound.playUiSound('tab');
        this.showToast(`Graphics Quality: ${activeLabel}.`, 2400);
        this.renderModal();
      });
    });

    overlay.querySelector('#set-touch')?.addEventListener('click', () => {
      this.actions.onToggleTouchControls();
      this.syncBodyState();
      this.renderModal();
    });

    const bindSlider = (id: string, key: 'masterVolume' | 'musicVolume' | 'stoneVolume' | 'sfxVolume') => {
      overlay.querySelector(id)?.addEventListener('input', (e) => {
        const val = Number((e.target as HTMLInputElement).value) / 100;
        state.audio[key] = val;
        this.sound.setSettings(state.audio);
        this.actions.onSaveNow();
      });
      overlay.querySelector(id)?.addEventListener('change', () => this.renderModal());
    };
    bindSlider('#rng-master', 'masterVolume');
    bindSlider('#rng-music', 'musicVolume');
    bindSlider('#rng-stone', 'stoneVolume');
    bindSlider('#rng-sfx', 'sfxVolume');

    overlay.querySelector('#btn-set-save')?.addEventListener('click', () => {
      this.actions.onSaveNow();
      this.sound.playUiSound('confirm');
      this.showToast('Journey saved to localStorage.');
    });

    overlay.querySelector('#btn-set-guide')?.addEventListener('click', () => {
      this.guideTab = 'controls';
      this.openModal('guide');
    });

    overlay.querySelector('#btn-set-prologue')?.addEventListener('click', () => {
      this.openPrologueReplay();
    });

    overlay.querySelector('#btn-set-ending')?.addEventListener('click', () => {
      this.showEndingScreen(state.epilogueCompleted ? 'epilogue' : 'core');
    });

    overlay.querySelector('#btn-set-title')?.addEventListener('click', () => {
      this.actions.onSaveNow();
      this.openModal('title');
    });

    overlay.querySelector('#btn-set-reset')?.addEventListener('click', () => {
      if (!this.confirmResetArmed) {
        this.confirmResetArmed = true;
        this.renderModal();
        return;
      }
      this.actions.onResetSaveData();
      this.openModal('title');
    });

    this.modalHost.appendChild(overlay);
  }

  private renderEndingModal(): void {
    const state = this.stateMgr.getState();
    const summary = this.stateMgr.getWorldCompletionSummary();
    const isEpilogue = this.endingVariant === 'epilogue' || state.epilogueCompleted;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay full-center';
    overlay.innerHTML = `
      <section class="modal-panel" role="dialog" aria-label="Sound Core Awakening Finale" style="text-align:center;">
        <div class="title-eyebrow">
          ${
            summary.isHundredPercentComplete
              ? '100% True Harmonic Completion'
              : isEpilogue
              ? 'Horizon Epilogue Complete'
              : 'The Sound Core Awakens'
          }
        </div>
        <h2 class="modal-title" style="font-size:28px; margin-bottom:10px;">
          ${
            isEpilogue
              ? 'Every Valley Sings Beneath One Shared Sky'
              : 'The Chorus of the Whole Heart Rings Out'
          }
        </h2>
        <p style="font-size:15px; line-height:1.6; color:var(--text-secondary); max-width:580px; margin:0 auto 18px;">
          ${
            isEpilogue
              ? 'From Whispering Grove to the Amber Dunes and the Astral Observatory, Joy, Calm, Sorrow, Courage, Wonder, Harmony, Longing ("I remember you."), and Serenity ("We are part of the same sky.") now weave together without a single word spoken in anger.'
              : 'As Joy, Calm, Sorrow, Courage, and Wonder unite inside the Gyro-Astrolabe Sanctuary, golden resonance sweeps across the world. Beyond the eastern Mirage Veil, the Amber Dunes awaken—and to the north, the Starlight Stairway rises toward the Astral Observatory!'
          }
        </p>

        <div class="card-grid" style="text-align:left; margin-bottom:20px;">
          <div class="item-card highlighted">
            <div class="item-card-title">World Restoration</div>
            <div class="item-card-desc">${summary.averageRestorationPercent}% Across All 8 Regions</div>
          </div>
          <div class="item-card highlighted">
            <div class="item-card-title">Stories &amp; Quests</div>
            <div class="item-card-desc">${summary.completedQuestsCount} / ${summary.totalQuestsCount} Quests Completed</div>
          </div>
          <div class="item-card highlighted">
            <div class="item-card-title">Musical Vocabulary</div>
            <div class="item-card-desc">${state.learnedMelodies.length}/8 Signature Melodies · ${
      state.customMelodies.length
    } Custom Composed</div>
          </div>
          <div class="item-card highlighted">
            <div class="item-card-title">Lore &amp; Resonance</div>
            <div class="item-card-desc">Level ${state.level} · ${summary.memoriesFound}/${
      summary.totalMemories
    } Memories Found</div>
          </div>
        </div>

        <button type="button" class="btn-primary" id="btn-ending-continue">
          ${
            isEpilogue
              ? 'Continue Free Roam &amp; Compose in the Restored World'
              : 'Continue Journey into the Amber Dunes &amp; Astral Observatory'
          }
        </button>
      </section>
    `;

    overlay.querySelector('#btn-ending-continue')?.addEventListener('click', () => {
      this.closeModal();
    });

    this.modalHost.appendChild(overlay);
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private escapeAttr(str: string): string {
    return this.escapeHtml(str);
  }
}
