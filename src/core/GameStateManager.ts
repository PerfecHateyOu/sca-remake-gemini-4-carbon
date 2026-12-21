import {
  ComposeMelodyInput,
  ComposeValidationResult,
  createCustomMelody,
  getSignatureMelodyForRegion,
  SIGNATURE_MELODIES,
} from './melodies';
import {
  calculateLevelFromXp,
  computeUnlockedAbilities,
  computeUnlockedInstruments,
} from './progression';
import {
  CORE_REQUIRED_EMOTIONS,
  evaluateNpcMelodyCommunication,
  QUEST_DEFINITIONS,
} from './quests';
import {
  ALL_REGION_IDS,
  computeRegionRestorationPercent,
  isRegionUnlocked,
  isSoundCoreInnerUnlocked,
  OUTER_FIVE_REGIONS,
  POST_CORE_REGIONS,
  REGIONS,
} from './regions';
import { createInitialGameState } from './saveSystem';
import { BEGINNING_BOSS_ID } from './tutorialAndBoss';
import {
  EmotionId,
  GameSaveState,
  InstrumentId,
  MelodyDef,
  NpcEmotionalResponse,
  RegionId,
  TraversalAbilityId,
} from './types';
import {
  LORE_MEMORIES,
  OPTIONAL_EAR_TRIALS,
  SILENCE_ENCOUNTERS,
  WORLD_NPCS,
} from './worldData';

const REGION_MAIN_KEEPER_NPC: Partial<Record<RegionId, string>> = {
  whispering_grove: 'npc_lina',
  stillwater_lake: 'npc_oren',
  rain_hollow: 'npc_maren',
  ember_peaks: 'npc_taro',
  crystal_spires: 'npc_vesper',
  amber_dunes: 'npc_kael',
  astral_observatory: 'npc_lyra',
};

export interface StateChangeSummary {
  leveledUpTo?: number;
  newlyUnlockedInstruments: InstrumentId[];
  newlyUnlockedAbilities: TraversalAbilityId[];
  completedQuests: string[];
  triggeredSoundCoreEnding?: boolean;
  triggeredTrueCompletion?: boolean;
}

export class GameStateManager {
  private state: GameSaveState;
  private listeners: Array<(state: GameSaveState) => void> = [];

  constructor(initialState?: GameSaveState) {
    this.state = initialState ? structuredClone(initialState) : createInitialGameState();
    this.recalculateProgression();
  }

  public getState(): GameSaveState {
    return this.state;
  }

  public replaceState(nextState: GameSaveState): void {
    this.state = structuredClone(nextState);
    this.recalculateProgression();
    this.emit();
  }

  public subscribe(listener: (state: GameSaveState) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== listener);
    };
  }

  private emit(): void {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  public getAllAvailableMelodies(): MelodyDef[] {
    const sigs = this.state.learnedMelodies
      .map((id) => SIGNATURE_MELODIES[id])
      .filter((m): m is MelodyDef => Boolean(m));
    return [...sigs, ...this.state.customMelodies];
  }

  public isRegionAccessible(regionId: RegionId): boolean {
    return isRegionUnlocked(regionId, {
      learnedMelodies: this.state.learnedMelodies,
      restoredConduits: this.state.restoredConduits,
      soundCoreCompleted: this.state.soundCoreCompleted,
    });
  }

  public isCoreSanctuaryOpen(): boolean {
    return isSoundCoreInnerUnlocked({
      learnedMelodies: this.state.learnedMelodies,
      restoredConduits: this.state.restoredConduits,
      soundCoreCompleted: this.state.soundCoreCompleted,
    });
  }

  private grantXpAndSync(amount: number): StateChangeSummary {
    const prevLevel = this.state.level;
    const prevInstruments = new Set(this.state.unlockedInstruments);
    const prevAbilities = new Set(this.state.unlockedAbilities);

    this.state.xp += Math.max(0, amount);
    this.recalculateProgression();

    const newlyUnlockedInstruments = this.state.unlockedInstruments.filter(
      (id) => !prevInstruments.has(id)
    );
    const newlyUnlockedAbilities = this.state.unlockedAbilities.filter(
      (id) => !prevAbilities.has(id)
    );

    return {
      leveledUpTo: this.state.level > prevLevel ? this.state.level : undefined,
      newlyUnlockedInstruments,
      newlyUnlockedAbilities,
      completedQuests: [],
    };
  }

  private recalculateProgression(): void {
    this.state.level = calculateLevelFromXp(this.state.xp);
    this.state.unlockedAbilities = computeUnlockedAbilities(this.state.level);
    this.state.unlockedInstruments = computeUnlockedInstruments({
      level: this.state.level,
      restoredConduits: this.state.restoredConduits,
      completedEarTrialsCount: this.state.completedEarTrials.length,
      currentlyUnlocked: this.state.unlockedInstruments,
    });
    if (!this.state.unlockedInstruments.includes(this.state.equippedInstrument)) {
      this.state.equippedInstrument = 'warm_strings';
    }
  }

  public discoverWaystone(regionId: RegionId): boolean {
    if (this.state.discoveredWaystones.includes(regionId)) return false;
    this.state.discoveredWaystones.push(regionId);
    this.emit();
    return true;
  }

  /**
   * Attunes a region's Signature Shrine after the player echoes its signature melody.
   */
  public attuneShrine(regionId: RegionId): {
    learnedMelody: MelodyDef;
    alreadyAttuned: boolean;
    changes: StateChangeSummary;
  } {
    const melody = getSignatureMelodyForRegion(regionId);
    const alreadyAttuned = this.state.attunedShrines.includes(regionId);
    if (!alreadyAttuned) {
      this.state.attunedShrines.push(regionId);
    }
    if (!this.state.learnedMelodies.includes(melody.id)) {
      this.state.learnedMelodies.push(melody.id);
    }
    if (!this.state.discoveredWaystones.includes(regionId)) {
      this.state.discoveredWaystones.push(regionId);
    }
    if (regionId === 'whispering_grove' && this.state.onboardingStep < 3) {
      this.state.onboardingStep = 3;
    }

    const changes = this.grantXpAndSync(alreadyAttuned ? 0 : 75);
    this.syncQuests(changes);
    this.emit();
    return { learnedMelody: melody, alreadyAttuned, changes };
  }

  /**
   * Communicates a learned or custom melody to an NPC.
   */
  public communicateMelodyToNpc(
    npcId: string,
    melody: MelodyDef
  ): {
    response: NpcEmotionalResponse;
    changes: StateChangeSummary;
  } {
    const npc = WORLD_NPCS.find((n) => n.id === npcId);
    if (!npc) {
      throw new Error(`Unknown NPC: ${npcId}`);
    }

    // Activate available quest if this NPC is its giver
    if (npc.questId && this.state.questStates[npc.questId]?.status === 'available') {
      this.state.questStates[npc.questId].status = 'active';
    }

    const alreadyCommunicated = this.state.communicatedNpcs.includes(npcId);
    const response = evaluateNpcMelodyCommunication({
      npc,
      playedEmotion: melody.emotion,
      isCustomMelody: Boolean(melody.isCustom),
      learnedCount: this.state.learnedMelodies.length,
      alreadyCommunicated,
    });

    let xpGain = 0;
    if (response.isExpectedMatch && !alreadyCommunicated) {
      this.state.communicatedNpcs.push(npcId);
      xpGain = 55;
      if (npcId === 'npc_lina' && this.state.onboardingStep < 4) {
        this.state.onboardingStep = 4;
      }
    }

    const changes = this.grantXpAndSync(xpGain);
    this.syncQuests(changes);
    this.emit();
    return { response, changes };
  }

  /**
   * Answers one of the 5 Sound Core Hush Aspects during the Sound Core Climax.
   */
  public answerSoundCoreAspect(
    aspectEmotion: EmotionId,
    playedMelody: MelodyDef
  ): {
    matched: boolean;
    caption: string;
    allFiveAnswered: boolean;
  } {
    if (!this.isCoreSanctuaryOpen()) {
      return {
        matched: false,
        caption: 'The Sound Core Sanctuary still slumbers until all five outer lands are restored.',
        allFiveAnswered: false,
      };
    }

    if (playedMelody.emotion !== aspectEmotion) {
      const targetName = aspectEmotion.charAt(0).toUpperCase() + aspectEmotion.slice(1);
      return {
        matched: false,
        caption: `The ${targetName} Aspect listens gently and tilts its head—your ${playedMelody.emotionLabel} phrase is warm, yet this voice longs to hear ${targetName} acknowledged.`,
        allFiveAnswered: this.state.coreAspectsAnswered.length >= CORE_REQUIRED_EMOTIONS.length,
      };
    }

    if (!this.state.coreAspectsAnswered.includes(aspectEmotion)) {
      this.state.coreAspectsAnswered.push(aspectEmotion);
      this.grantXpAndSync(45);
    }

    const allFiveAnswered = CORE_REQUIRED_EMOTIONS.every((em) =>
      this.state.coreAspectsAnswered.includes(em)
    );

    this.emit();
    return {
      matched: true,
      caption: allFiveAnswered
        ? 'All five emotional voices ring together around the Gyro-Astrolabe! Step to the Altar of Whole Harmony to sing the unified chorus!'
        : `The ${playedMelody.emotionLabel} Aspect blossoms into golden light and joins the waiting choir! (${this.state.coreAspectsAnswered.length}/5 voices united)`,
      allFiveAnswered,
    };
  }

  /**
   * Checks whether a region's main Conduit is ready to be restored.
   */
  public canRestoreConduit(regionId: RegionId): {
    ready: boolean;
    reasonIfNot?: string;
  } {
    if (regionId === 'sound_core') {
      if (!this.isCoreSanctuaryOpen()) {
        return {
          ready: false,
          reasonIfNot: 'Restore the five outer regional conduits and learn their signature melodies first.',
        };
      }
      const allAspects = CORE_REQUIRED_EMOTIONS.every((e) =>
        this.state.coreAspectsAnswered.includes(e)
      );
      if (!allAspects) {
        return {
          ready: false,
          reasonIfNot: `Commune with all five Hush Aspects around the Sanctuary first (${this.state.coreAspectsAnswered.length}/5 answered).`,
        };
      }
      if (!this.state.attunedShrines.includes('sound_core')) {
        return {
          ready: false,
          reasonIfNot: 'Attune the Altar of Whole Harmony at the center of the Sound Core first.',
        };
      }
      return { ready: true };
    }

    if (!this.isRegionAccessible(regionId)) {
      return {
        ready: false,
        reasonIfNot: 'Complete the Sound Core convergence before awakening this far horizon.',
      };
    }

    if (!this.state.attunedShrines.includes(regionId)) {
      return {
        ready: false,
        reasonIfNot: `Attune ${REGIONS[regionId].name}’s Signature Shrine to learn its emotional voice first.`,
      };
    }

    const keeperId = REGION_MAIN_KEEPER_NPC[regionId];
    if (keeperId && !this.state.communicatedNpcs.includes(keeperId)) {
      const keeper = WORLD_NPCS.find((n) => n.id === keeperId);
      return {
        ready: false,
        reasonIfNot: `Share ${REGIONS[regionId].emotionLabel} with ${keeper?.name ?? 'the region keeper'} first.`,
      };
    }

    return { ready: true };
  }

  /**
   * Restores a Regional Conduit, triggering biome transformation (and Sound Core climax / post-Core unlock!).
   */
  public restoreConduit(regionId: RegionId): {
    success: boolean;
    reason?: string;
    changes: StateChangeSummary;
  } {
    const check = this.canRestoreConduit(regionId);
    if (!check.ready) {
      return {
        success: false,
        reason: check.reasonIfNot,
        changes: {
          newlyUnlockedInstruments: [],
          newlyUnlockedAbilities: [],
          completedQuests: [],
        },
      };
    }

    const already = this.state.restoredConduits.includes(regionId);
    if (!already) {
      this.state.restoredConduits.push(regionId);
    }
    if (regionId === 'whispering_grove' && this.state.onboardingStep < 6) {
      this.state.onboardingStep = 6;
    }

    let triggeredSoundCoreEnding = false;
    if (regionId === 'sound_core' && !this.state.soundCoreCompleted) {
      this.state.soundCoreCompleted = true;
      triggeredSoundCoreEnding = true;
      // Unlock Post-Core Main Epilogue & Post-Core Side Quests!
      for (const qId of ['mq_epilogue', 'sq_dunes_caravan', 'sq_astral_mirrors']) {
        if (this.state.questStates[qId]?.status === 'locked') {
          this.state.questStates[qId].status = qId === 'mq_epilogue' ? 'active' : 'available';
        }
      }
    }

    const changes = this.grantXpAndSync(already ? 0 : regionId === 'sound_core' ? 220 : 110);
    if (triggeredSoundCoreEnding) {
      changes.triggeredSoundCoreEnding = true;
    }
    this.syncQuests(changes);
    this.emit();
    return { success: true, changes };
  }

  public collectSilenceShard(silenceId: string, shardIndex: number): number {
    const current = this.state.collectedShards[silenceId] ?? [];
    if (!current.includes(shardIndex)) {
      this.state.collectedShards[silenceId] = [...current, shardIndex];
      this.emit();
    }
    return this.state.collectedShards[silenceId].length;
  }

  public areAllShardsCollected(silenceId: string): boolean {
    const def = SILENCE_ENCOUNTERS.find((s) => s.id === silenceId);
    if (!def || !def.shardOffsets || def.shardOffsets.length === 0) return true;
    const found = this.state.collectedShards[silenceId] ?? [];
    return found.length >= def.shardOffsets.length;
  }

  public resolveSilence(silenceId: string): StateChangeSummary {
    const def = SILENCE_ENCOUNTERS.find((s) => s.id === silenceId);
    if (!def) throw new Error(`Unknown silence encounter: ${silenceId}`);

    const already = this.state.resolvedSilences.includes(silenceId);
    if (!already) {
      this.state.resolvedSilences.push(silenceId);
    }
    const changes = this.grantXpAndSync(already ? 0 : def.xpReward);
    this.syncQuests(changes);
    this.emit();
    return changes;
  }

  public defeatBoss(bossId: string, xpReward: number): {
    alreadyDefeated: boolean;
    changes: StateChangeSummary;
  } {
    const alreadyDefeated = this.state.defeatedBosses.includes(bossId);
    if (!alreadyDefeated) {
      this.state.defeatedBosses.push(bossId);
    }
    if (bossId === BEGINNING_BOSS_ID && this.state.onboardingStep < 5) {
      this.state.onboardingStep = 5;
    }
    const changes = this.grantXpAndSync(alreadyDefeated ? 0 : xpReward);
    this.syncQuests(changes);
    this.emit();
    return { alreadyDefeated, changes };
  }

  public markStoryPrologueSeen(): void {
    if (!this.state.storyPrologueSeen) {
      this.state.storyPrologueSeen = true;
      this.emit();
    }
  }

  public setTutorialSkipped(skipped: boolean): void {
    this.state.tutorialSkipped = skipped;
    this.emit();
  }

  public advanceOnboardingStep(minStep: number): void {
    if (this.state.onboardingStep < minStep) {
      this.state.onboardingStep = minStep;
      this.emit();
    }
  }

  public collectMemory(memoryId: string): StateChangeSummary {
    const def = LORE_MEMORIES.find((m) => m.id === memoryId);
    if (!def) throw new Error(`Unknown memory id: ${memoryId}`);

    const already = this.state.collectedMemories.includes(memoryId);
    if (!already) {
      this.state.collectedMemories.push(memoryId);
    }
    const changes = this.grantXpAndSync(already ? 0 : def.xpReward);
    this.emit();
    return changes;
  }

  public completeEarTrial(trialId: string): StateChangeSummary {
    const def = OPTIONAL_EAR_TRIALS.find((t) => t.id === trialId);
    if (!def) throw new Error(`Unknown ear trial: ${trialId}`);

    const already = this.state.completedEarTrials.includes(trialId);
    if (!already) {
      this.state.completedEarTrials.push(trialId);
    }
    const changes = this.grantXpAndSync(already ? 0 : def.xpReward);
    this.emit();
    return changes;
  }

  public equipInstrument(instrumentId: InstrumentId): boolean {
    if (!this.state.unlockedInstruments.includes(instrumentId)) {
      return false;
    }
    this.state.equippedInstrument = instrumentId;
    this.emit();
    return true;
  }

  public saveCustomMelody(input: ComposeMelodyInput): ComposeValidationResult {
    const res = createCustomMelody(input);
    if (!res.valid || !res.melody) return res;

    const existingIdx = this.state.customMelodies.findIndex((m) => m.id === res.melody!.id);
    if (existingIdx >= 0) {
      this.state.customMelodies[existingIdx] = res.melody;
    } else {
      this.state.customMelodies.push(res.melody);
    }
    this.emit();
    return res;
  }

  public deleteCustomMelody(melodyId: string): boolean {
    const before = this.state.customMelodies.length;
    this.state.customMelodies = this.state.customMelodies.filter((m) => m.id !== melodyId);
    if (this.state.customMelodies.length !== before) {
      this.emit();
      return true;
    }
    return false;
  }

  public activateQuest(questId: string): void {
    const qState = this.state.questStates[questId];
    if (qState && qState.status === 'available') {
      qState.status = 'active';
      this.emit();
    }
  }

  private completeQuestInternal(questId: string, changes: StateChangeSummary): void {
    const qState = this.state.questStates[questId];
    if (!qState || qState.status === 'completed') return;

    const def = QUEST_DEFINITIONS.find((q) => q.id === questId);
    if (!def) return;

    qState.status = 'completed';
    qState.currentStepIndex = def.steps.length - 1;
    changes.completedQuests.push(questId);

    if (def.instrumentReward && !this.state.unlockedInstruments.includes(def.instrumentReward)) {
      this.state.unlockedInstruments.push(def.instrumentReward);
      changes.newlyUnlockedInstruments.push(def.instrumentReward);
    }

    const xpSummary = this.grantXpAndSync(def.xpReward);
    if (xpSummary.leveledUpTo) {
      changes.leveledUpTo = xpSummary.leveledUpTo;
    }
    for (const inst of xpSummary.newlyUnlockedInstruments) {
      if (!changes.newlyUnlockedInstruments.includes(inst)) {
        changes.newlyUnlockedInstruments.push(inst);
      }
    }
    for (const ab of xpSummary.newlyUnlockedAbilities) {
      if (!changes.newlyUnlockedAbilities.includes(ab)) {
        changes.newlyUnlockedAbilities.push(ab);
      }
    }
  }

  /**
   * Synchronizes all main & side quest step indices and completion flags from world state.
   */
  private syncQuests(changes: StateChangeSummary): void {
    // 1. Main Quest: mq_symphony
    const mq = this.state.questStates['mq_symphony'];
    if (mq && mq.status !== 'completed') {
      if (this.state.soundCoreCompleted) {
        this.completeQuestInternal('mq_symphony', changes);
      } else if (this.isCoreSanctuaryOpen()) {
        mq.currentStepIndex = 2;
      } else if (
        this.state.attunedShrines.includes('whispering_grove') &&
        this.state.communicatedNpcs.includes('npc_lina')
      ) {
        mq.currentStepIndex = 1;
      }
    }

    // 2. Post-Core Epilogue Quest: mq_epilogue
    const ep = this.state.questStates['mq_epilogue'];
    if (ep && ep.status !== 'locked' && ep.status !== 'completed') {
      const dunesDone = this.state.restoredConduits.includes('amber_dunes');
      const astralDone = this.state.restoredConduits.includes('astral_observatory');
      if (dunesDone && astralDone) {
        this.state.epilogueCompleted = true;
        changes.triggeredTrueCompletion = true;
        this.completeQuestInternal('mq_epilogue', changes);
      } else if (dunesDone) {
        ep.status = 'active';
        ep.currentStepIndex = 1;
      }
    }

    // 3. Side Quests
    const sideChecks: Array<{
      id: string;
      step1Done?: boolean;
      allDone: boolean;
    }> = [
      {
        id: 'sq_grove_loom',
        step1Done: this.state.resolvedSilences.includes('sil_grove_canopy'),
        allDone:
          this.state.resolvedSilences.includes('sil_grove_canopy') &&
          this.state.communicatedNpcs.includes('npc_pip'),
      },
      {
        id: 'sq_lake_lanterns',
        step1Done: this.state.resolvedSilences.includes('sil_lake_cove'),
        allDone:
          this.state.resolvedSilences.includes('sil_lake_cove') &&
          this.state.communicatedNpcs.includes('npc_suki'),
      },
      {
        id: 'sq_hollow_duet',
        step1Done: this.state.resolvedSilences.includes('sil_hollow_bridge'),
        allDone:
          this.state.resolvedSilences.includes('sil_hollow_bridge') &&
          this.state.communicatedNpcs.includes('npc_nori'),
      },
      {
        id: 'sq_moss_strider',
        allDone: this.state.communicatedNpcs.includes('npc_moss_strider'),
      },
      {
        id: 'sq_peaks_updrafts',
        step1Done: this.state.resolvedSilences.includes('sil_peaks_switchback'),
        allDone:
          this.state.resolvedSilences.includes('sil_peaks_switchback') &&
          this.state.communicatedNpcs.includes('npc_rhea'),
      },
      {
        id: 'sq_crystal_prisms',
        step1Done: this.state.resolvedSilences.includes('sil_crystal_spire'),
        allDone:
          this.state.resolvedSilences.includes('sil_crystal_spire') &&
          this.state.communicatedNpcs.includes('npc_orin'),
      },
      {
        id: 'sq_compose_own',
        allDone:
          this.state.customMelodies.length > 0 &&
          this.state.communicatedNpcs.includes('npc_solen'),
      },
      {
        id: 'sq_fenn_voices',
        allDone:
          this.state.learnedMelodies.length >= 3 &&
          this.state.communicatedNpcs.includes('npc_fenn'),
      },
      {
        id: 'sq_dunes_caravan',
        step1Done: this.state.resolvedSilences.includes('sil_dunes_oasis'),
        allDone:
          this.state.soundCoreCompleted &&
          this.state.resolvedSilences.includes('sil_dunes_oasis') &&
          this.state.communicatedNpcs.includes('npc_zahra'),
      },
      {
        id: 'sq_astral_mirrors',
        step1Done: this.state.resolvedSilences.includes('sil_astral_stairs'),
        allDone:
          this.state.soundCoreCompleted &&
          this.state.resolvedSilences.includes('sil_astral_stairs') &&
          this.state.communicatedNpcs.includes('npc_elian'),
      },
    ];

    for (const check of sideChecks) {
      const qs = this.state.questStates[check.id];
      if (!qs || qs.status === 'locked' || qs.status === 'completed') continue;
      if (check.allDone) {
        this.completeQuestInternal(check.id, changes);
      } else if (check.step1Done) {
        qs.status = 'active';
        qs.currentStepIndex = 1;
      }
    }
  }

  public getRegionRestoration(regionId: RegionId): number {
    const regionSilenceIds = SILENCE_ENCOUNTERS.filter((s) => s.regionId === regionId).map(
      (s) => s.id
    );
    const regionMemoryIds = LORE_MEMORIES.filter((m) => m.regionId === regionId).map((m) => m.id);
    const regionQuestIds = QUEST_DEFINITIONS.filter((q) => q.regionId === regionId).map(
      (q) => q.id
    );
    const completedRegionQuestIds = regionQuestIds.filter(
      (id) => this.state.questStates[id]?.status === 'completed'
    );

    return computeRegionRestorationPercent({
      regionId,
      attunedShrines: this.state.attunedShrines,
      restoredConduits: this.state.restoredConduits,
      resolvedSilences: this.state.resolvedSilences,
      regionSilenceIds,
      collectedMemories: this.state.collectedMemories,
      regionMemoryIds,
      completedRegionQuestIds,
      regionQuestIds,
    });
  }

  public getWorldCompletionSummary(): {
    averageRestorationPercent: number;
    outerFiveRestoredCount: number;
    postCoreRestoredCount: number;
    completedQuestsCount: number;
    totalQuestsCount: number;
    memoriesFound: number;
    totalMemories: number;
    silencesResolved: number;
    totalSilences: number;
    earTrialsCompleted: number;
    totalEarTrials: number;
    isMainStoryComplete: boolean;
    isPostCoreStoryComplete: boolean;
    isHundredPercentComplete: boolean;
  } {
    const regionScores = ALL_REGION_IDS.map((id) => this.getRegionRestoration(id));
    const averageRestorationPercent = Math.round(
      regionScores.reduce((acc, v) => acc + v, 0) / ALL_REGION_IDS.length
    );

    const outerFiveRestoredCount = OUTER_FIVE_REGIONS.filter((id) =>
      this.state.restoredConduits.includes(id)
    ).length;
    const postCoreRestoredCount = POST_CORE_REGIONS.filter((id) =>
      this.state.restoredConduits.includes(id)
    ).length;

    const completedQuestsCount = QUEST_DEFINITIONS.filter(
      (q) => this.state.questStates[q.id]?.status === 'completed'
    ).length;

    return {
      averageRestorationPercent,
      outerFiveRestoredCount,
      postCoreRestoredCount,
      completedQuestsCount,
      totalQuestsCount: QUEST_DEFINITIONS.length,
      memoriesFound: this.state.collectedMemories.length,
      totalMemories: LORE_MEMORIES.length,
      silencesResolved: this.state.resolvedSilences.length,
      totalSilences: SILENCE_ENCOUNTERS.length,
      earTrialsCompleted: this.state.completedEarTrials.length,
      totalEarTrials: OPTIONAL_EAR_TRIALS.length,
      isMainStoryComplete: this.state.soundCoreCompleted,
      isPostCoreStoryComplete: this.state.epilogueCompleted,
      isHundredPercentComplete:
        averageRestorationPercent === 100 &&
        completedQuestsCount === QUEST_DEFINITIONS.length,
    };
  }
}
