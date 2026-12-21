import { QUEST_DEFINITIONS } from './quests';
import { BEGINNING_BOSS_ID } from './tutorialAndBoss';
import { GameSaveState } from './types';
import { getTerrainHeight } from './worldData';

export const SAVE_STORAGE_KEY = 'sca_remake_gemini4_carbon_save_v1';
export const SAVE_SCHEMA_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

export function detectPrefersReducedMotion(): boolean {
  if (typeof globalThis !== 'undefined' && 'matchMedia' in globalThis && typeof globalThis.matchMedia === 'function') {
    try {
      return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }
  return false;
}

export function createInitialGameState(options: { prefersReducedMotion?: boolean } = {}): GameSaveState {
  const startX = -88;
  const startZ = -112;
  const startY = getTerrainHeight(startX, startZ);
  const reduceMotion = options.prefersReducedMotion ?? detectPrefersReducedMotion();

  const questStates: GameSaveState['questStates'] = {};
  for (const q of QUEST_DEFINITIONS) {
    if (q.id === 'mq_symphony') {
      questStates[q.id] = { status: 'active', currentStepIndex: 0 };
    } else if (
      q.id === 'mq_epilogue' ||
      q.id === 'sq_dunes_caravan' ||
      q.id === 'sq_astral_mirrors'
    ) {
      questStates[q.id] = { status: 'locked', currentStepIndex: 0 };
    } else {
      questStates[q.id] = { status: 'available', currentStepIndex: 0 };
    }
  }

  return {
    version: SAVE_SCHEMA_VERSION,
    savedAt: Date.now(),
    playTimeSeconds: 0,
    timeOfDay: 0.34, // Warm morning sunlight in Whispering Grove
    playerPosition: { x: startX, y: startY, z: startZ },
    playerYaw: Math.PI * 0.75,
    currentRegion: 'whispering_grove',
    onboardingStep: 0,
    storyPrologueSeen: false,
    tutorialSkipped: false,
    xp: 0,
    level: 1,
    equippedInstrument: 'warm_strings',
    unlockedInstruments: ['warm_strings'],
    unlockedAbilities: [],
    learnedMelodies: [],
    customMelodies: [],
    attunedShrines: [],
    restoredConduits: [],
    resolvedSilences: [],
    defeatedBosses: [],
    collectedShards: {},
    collectedMemories: [],
    completedEarTrials: [],
    discoveredWaystones: ['whispering_grove'],
    questStates,
    communicatedNpcs: [],
    coreAspectsAnswered: [],
    soundCoreCompleted: false,
    epilogueCompleted: false,
    audio: {
      masterVolume: 0.8,
      musicVolume: 0.7,
      stoneVolume: 0.9,
      sfxVolume: 0.75,
      muted: false,
    },
    accessibility: {
      guidingLight: false,
      reduceMotion,
      highContrastRipples: true,
    },
    controls: {
      autoFollowCamera: true,
      cameraSensitivity: 1.0,
      graphicsQuality: 'auto',
    },
  };
}

export function serializeGameState(state: GameSaveState): string {
  const payload: GameSaveState = {
    ...state,
    version: SAVE_SCHEMA_VERSION,
    savedAt: Date.now(),
  };
  return JSON.stringify(payload);
}

export function deserializeGameState(
  rawJson: string,
  options: { prefersReducedMotion?: boolean } = {}
): GameSaveState | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<GameSaveState>;
    if (!parsed || typeof parsed !== 'object') return null;
    const base = createInitialGameState(options);

    const mergedQuests: GameSaveState['questStates'] = { ...base.questStates };
    if (parsed.questStates && typeof parsed.questStates === 'object') {
      for (const [k, val] of Object.entries(parsed.questStates)) {
        if (val && typeof val === 'object' && typeof val.status === 'string') {
          mergedQuests[k] = {
            status: val.status,
            currentStepIndex: Number.isFinite(val.currentStepIndex) ? val.currentStepIndex : 0,
          };
        }
      }
    }

    return {
      ...base,
      ...parsed,
      version: SAVE_SCHEMA_VERSION,
      playerPosition:
        parsed.playerPosition &&
        Number.isFinite(parsed.playerPosition.x) &&
        Number.isFinite(parsed.playerPosition.y) &&
        Number.isFinite(parsed.playerPosition.z)
          ? { ...parsed.playerPosition }
          : base.playerPosition,
      unlockedInstruments: Array.isArray(parsed.unlockedInstruments) && parsed.unlockedInstruments.length > 0
        ? [...parsed.unlockedInstruments]
        : base.unlockedInstruments,
      unlockedAbilities: Array.isArray(parsed.unlockedAbilities)
        ? [...parsed.unlockedAbilities]
        : base.unlockedAbilities,
      learnedMelodies: Array.isArray(parsed.learnedMelodies) ? [...parsed.learnedMelodies] : [],
      customMelodies: Array.isArray(parsed.customMelodies) ? [...parsed.customMelodies] : [],
      attunedShrines: Array.isArray(parsed.attunedShrines) ? [...parsed.attunedShrines] : [],
      restoredConduits: Array.isArray(parsed.restoredConduits) ? [...parsed.restoredConduits] : [],
      resolvedSilences: Array.isArray(parsed.resolvedSilences) ? [...parsed.resolvedSilences] : [],
      defeatedBosses: Array.isArray(parsed.defeatedBosses)
        ? [...parsed.defeatedBosses]
        : Array.isArray(parsed.restoredConduits) && parsed.restoredConduits.includes('whispering_grove')
          ? [BEGINNING_BOSS_ID]
          : [],
      storyPrologueSeen: Boolean(parsed.storyPrologueSeen),
      tutorialSkipped: Boolean(parsed.tutorialSkipped),
      collectedShards:
        parsed.collectedShards && typeof parsed.collectedShards === 'object'
          ? { ...parsed.collectedShards }
          : {},
      collectedMemories: Array.isArray(parsed.collectedMemories) ? [...parsed.collectedMemories] : [],
      completedEarTrials: Array.isArray(parsed.completedEarTrials) ? [...parsed.completedEarTrials] : [],
      discoveredWaystones:
        Array.isArray(parsed.discoveredWaystones) && parsed.discoveredWaystones.length > 0
          ? [...parsed.discoveredWaystones]
          : base.discoveredWaystones,
      questStates: mergedQuests,
      communicatedNpcs: Array.isArray(parsed.communicatedNpcs) ? [...parsed.communicatedNpcs] : [],
      coreAspectsAnswered: Array.isArray(parsed.coreAspectsAnswered) ? [...parsed.coreAspectsAnswered] : [],
      audio: {
        ...base.audio,
        ...(parsed.audio ?? {}),
      },
      accessibility: {
        ...base.accessibility,
        ...(parsed.accessibility ?? {}),
      },
      controls: {
        ...base.controls,
        ...(parsed.controls ?? {}),
      },
    };
  } catch {
    return null;
  }
}

export function hasSavedGame(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  const raw = storage.getItem(SAVE_STORAGE_KEY);
  if (!raw) return false;
  return deserializeGameState(raw) !== null;
}

export function saveGameToStorage(
  state: GameSaveState,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_STORAGE_KEY, serializeGameState(state));
    return true;
  } catch {
    return false;
  }
}

export function loadGameFromStorage(
  storage: StorageLike | null = getDefaultStorage(),
  options: { prefersReducedMotion?: boolean } = {}
): GameSaveState | null {
  if (!storage) return null;
  const raw = storage.getItem(SAVE_STORAGE_KEY);
  if (!raw) return null;
  return deserializeGameState(raw, options);
}

export function resetSavedGame(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  storage.removeItem(SAVE_STORAGE_KEY);
}
