import { MelodyJudgeSession, MelodyJudgeSnapshot } from './melodyJudge';
import { GameSaveState, MusicalModeId, RegionId, StoneId } from './types';

export interface StoryPrologueBeat {
  readonly index: number;
  readonly chapterTag: string;
  readonly title: string;
  readonly body: string;
  readonly lessonCallout: string;
  readonly emblemKind: 'core' | 'hush' | 'echo';
}

export const STORY_PROLOGUE_BEATS: readonly StoryPrologueBeat[] = [
  {
    index: 0,
    chapterTag: 'Prologue · I of III',
    title: 'A World That Speaks in Song',
    body: 'Before silence fell, the eight valleys of this world shared no spoken tongue. Travelers, weavers, and keepers greeted, comforted, and remembered one another by ringing the Seven Resonance Stones—each land tuned to its own emotional scale.',
    lessonCallout: 'Your Voice: Stones 1–7 play the active region’s musical mode. Order matters, never speed or timing.',
    emblemKind: 'core',
  },
  {
    index: 1,
    chapterTag: 'Prologue · II of III',
    title: 'The Great Hush & The Hollow Maestro',
    body: 'When the central Sound Core fractured, the Great Hush crept outward. Here in Whispering Grove, a towering sentinel of silence—the Hollow Maestro—has coiled around the Canopy Harp-Tree, choking the meadow’s melody of Joy.',
    lessonCallout: 'Your Mission: Learn Joy at the Shrine, comfort Lina, defeat the Hollow Maestro, and awaken the Harp-Tree.',
    emblemKind: 'hush',
  },
  {
    index: 2,
    chapterTag: 'Prologue · III of III',
    title: 'Echo Awakens Beside You',
    body: 'Echo, a lantern-spark from the sleeping Sound Core, now drifts at your shoulder. Follow Echo’s golden light across the meadow, listen closely to every chime, and let music mend what words never could.',
    lessonCallout: 'Controls Tip: Walk with WASD, drag or use ← / → to look, press F to recenter camera, and press K anytime for the Controls & Story Guide.',
    emblemKind: 'echo',
  },
];

export interface TutorialStepDef {
  readonly step: number;
  readonly badge: string;
  readonly title: string;
  readonly objective: string;
  readonly controlHint: string;
  readonly storyContext: string;
  readonly targetPos: { x: number; z: number } | null;
}

export const BEGINNING_BOSS_ID = 'boss_hollow_maestro';
export const BEGINNING_BOSS_POSITION = { x: -134, z: -158 } as const;

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    step: 0,
    badge: 'Lesson 1 of 6 · Movement',
    title: 'Walk & Look Toward the Harp-Tree',
    objective: 'Walk a few steps along the path and turn the camera toward the golden Canopy Harp-Tree.',
    controlHint: 'W A S D Move · Drag or ←/→ Look · Shift Sprint · F Recenter',
    storyContext: 'Echo hums ahead, guiding you into the quiet glade of Whispering Grove.',
    targetPos: { x: -105, z: -140 },
  },
  {
    step: 1,
    badge: 'Lesson 2 of 6 · Your Voice',
    title: 'Ring the Seven Resonance Stones',
    objective: 'Play any 3 notes on the Resonance Stones below (or jump with Space) to awaken your instrument.',
    controlHint: 'Keys 1–7 or Click Stones · Space Jump · R Toggle A–J Keys',
    storyContext: 'Whispering Grove is tuned to Joy (Major Ionian). Every note ripples across grass and water.',
    targetPos: { x: -124, z: -154 },
  },
  {
    step: 2,
    badge: 'Lesson 3 of 6 · Listening',
    title: 'Attune the Shrine of Sunlit Buds',
    objective: 'Approach the glowing stone circle ahead and press E to learn Whispering Grove’s Joy melody.',
    controlHint: 'Walk to Shrine → Press E · Space Replays Melody · Guiding Light Helps Anytime',
    storyContext: 'Each land’s Signature Shrine teaches one emotional phrase that every keeper understands.',
    targetPos: { x: -124, z: -154 },
  },
  {
    step: 3,
    badge: 'Lesson 4 of 6 · Nonverbal Speech',
    title: 'Speak Joy to Lina the Loom-Weaver',
    objective: 'Approach Lina beside the path, press E, and sing Joy to wake her silent wind-loom.',
    controlHint: 'Approach Lina → Press E → Click "Sing Joy" or Play 1–3–5–6–5',
    storyContext: 'In this world, melodies replace spoken words—sharing Joy tells Lina, "Hello, friend!"',
    targetPos: { x: -105, z: -140 },
  },
  {
    step: 4,
    badge: 'Lesson 5 of 6 · Act I Boss',
    title: 'Confront the Hollow Maestro',
    objective: 'Step up to the towering Hollow Maestro guarding the Harp-Tree and press E to shatter its 3 Hush Shields!',
    controlHint: 'Approach Boss → Press E · Listen (Space) & Answer 3 Musical Phases',
    storyContext: 'The Hollow Maestro is the Sentinel of the Hush sealing Whispering Grove’s song. Break its silence to unlock Level 2 Harmonic Pulse!',
    targetPos: { x: BEGINNING_BOSS_POSITION.x, z: BEGINNING_BOSS_POSITION.z },
  },
  {
    step: 5,
    badge: 'Lesson 6 of 6 · Restoration',
    title: 'Awaken the Canopy Harp-Tree Conduit',
    objective: 'With the Hollow Maestro purified, approach the Canopy Harp-Tree Conduit and press E to restore the Grove!',
    controlHint: 'Approach Harp-Tree Base → Press E · Press M for World Map',
    storyContext: 'Restoring the Grove’s Conduit sends a golden ley-beam toward the Sound Core and opens the five outer valleys.',
    targetPos: { x: -145, z: -162 },
  },
];

export interface ActiveStoryObjective {
  readonly isTutorial: boolean;
  readonly stepIndex: number;
  readonly totalSteps: number;
  readonly badge: string;
  readonly title: string;
  readonly objective: string;
  readonly controlHint: string;
  readonly storyContext: string;
  readonly targetPos: { x: number; z: number } | null;
}

/**
 * Pure selector computing the active newcomer tutorial lesson OR post-tutorial main storyline objective.
 */
export function getActiveStoryObjective(state: GameSaveState): ActiveStoryObjective {
  const step = Math.max(0, Math.min(6, state.onboardingStep));
  if (step < TUTORIAL_STEPS.length && !state.tutorialSkipped) {
    const def = TUTORIAL_STEPS[step];
    return {
      isTutorial: true,
      stepIndex: step,
      totalSteps: TUTORIAL_STEPS.length,
      badge: def.badge,
      title: def.title,
      objective: def.objective,
      controlHint: def.controlHint,
      storyContext: def.storyContext,
      targetPos: def.targetPos,
    };
  }

  // Post-tutorial storyline guidance
  const outerRemaining = (
    ['whispering_grove', 'stillwater_lake', 'rain_hollow', 'ember_peaks', 'crystal_spires'] as RegionId[]
  ).filter((r) => !state.restoredConduits.includes(r));

  if (outerRemaining.length > 0) {
    const restoredCount = 5 - outerRemaining.length;
    return {
      isTutorial: false,
      stepIndex: restoredCount,
      totalSteps: 5,
      badge: `Main Story · ${restoredCount}/5 Outer Conduits`,
      title: 'Restore the Five Outer Valleys',
      objective: `Travel freely to awaken the remaining Conduits (${outerRemaining.length} left), learn each land’s emotion, and soothe its keeper.`,
      controlHint: 'M World Map · Q Harmonic Pulse · K Story & Controls Guide',
      storyContext: 'Each awakened Conduit fires a harmonic ley-beam into the central Sound Core.',
      targetPos: { x: 0, z: -48 },
    };
  }

  if (!state.soundCoreCompleted) {
    return {
      isTutorial: false,
      stepIndex: state.coreAspectsAnswered.length,
      totalSteps: 5,
      badge: `Act II Climax · ${state.coreAspectsAnswered.length}/5 Aspects`,
      title: 'Enter the Sound Core Sanctuary',
      objective: 'Cross the southern causeway into the Sound Core, answer all five Hush Aspects, and sing Whole Harmony at the Altar.',
      controlHint: 'M Map · C Melody Codex · K Guide',
      storyContext: 'All five emotional voices—Joy, Calm, Sorrow, Courage, and Wonder—must unite as one chorus.',
      targetPos: { x: 0, z: 20 },
    };
  }

  if (!state.epilogueCompleted) {
    return {
      isTutorial: false,
      stepIndex:
        (state.restoredConduits.includes('amber_dunes') ? 1 : 0) +
        (state.restoredConduits.includes('astral_observatory') ? 1 : 0),
      totalSteps: 2,
      badge: 'Epilogue · Beyond the Horizon',
      title: 'Awaken Amber Dunes & Astral Observatory',
      objective: 'Journey past the parted Mirage Veil to the east and climb the Starlight Stairway north to complete the symphony.',
      controlHint: 'M Map · T Shift Sky · Z Zen View',
      storyContext: 'Longing and Serenity await beyond the horizon to unite every sky as one.',
      targetPos: state.restoredConduits.includes('amber_dunes')
        ? { x: 130, z: 350 }
        : { x: 350, z: -45 },
    };
  }

  return {
    isTutorial: false,
    stepIndex: 1,
    totalSteps: 1,
    badge: 'World Restored · Free Symphony',
    title: 'Every Valley Sings Together',
    objective: 'Explore freely, compose custom songs in the Studio (C), or complete optional Ear Trials and Side Quests.',
    controlHint: 'C Compose Studio · T Shift Sky · Z Zen View',
    storyContext: 'The Great Hush has lifted across all eight lands.',
    targetPos: null,
  };
}

// =============================================================================
// Beginning Storyline Boss: The Hollow Maestro (3-Phase Musical Encounter)
// =============================================================================

export interface BossPhaseDef {
  readonly phaseIndex: number;
  readonly name: string;
  readonly storyCaption: string;
  readonly telegraphCue: string;
  readonly notes: StoneId[];
  readonly breakCaption: string;
}

export interface BossDef {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly regionId: RegionId;
  readonly modeId: MusicalModeId;
  readonly position: { x: number; z: number };
  readonly xpReward: number;
  readonly introStory: string;
  readonly victoryTitle: string;
  readonly victoryStory: string;
  readonly phases: readonly BossPhaseDef[];
}

export const HOLLOW_MAESTRO_BOSS: BossDef = {
  id: BEGINNING_BOSS_ID,
  name: 'The Hollow Maestro',
  title: 'Sentinel of the First Hush · Act I Boss',
  regionId: 'whispering_grove',
  modeId: 'major',
  position: { x: BEGINNING_BOSS_POSITION.x, z: BEGINNING_BOSS_POSITION.z },
  xpReward: 130,
  introStory:
    'A towering conductor forged from forgotten silence stands before the Canopy Harp-Tree. Its three Dissonance Shields drink every stray note in the meadow—answer each musical phrase in order to shatter its silence!',
  victoryTitle: 'The Hollow Maestro Dissolves Into Golden Light',
  victoryStory:
    'As the final Major cadence rings out, the Maestro’s fractured baton shatters into warm chimes and bows before fading into the Harp-Tree’s canopy. The first seal of the Great Hush is broken—now awaken the Canopy Harp-Tree Conduit to open the five outer lands!',
  phases: [
    {
      phaseIndex: 0,
      name: 'Phase I · The Muffled Overture',
      storyCaption:
        'The Hollow Maestro sweeps its obsidian baton, sealing the air with a hollow triad. Echo flashes bright gold: answer its three-note call to crack the outer shield!',
      telegraphCue: 'Listen to the rising triad (3 notes) and ring it back on Stones 1–7.',
      notes: [1, 3, 5],
      breakCaption: 'First Hush Shield shattered! Warm sunlight pours through the Harp-Tree branches.',
    },
    {
      phaseIndex: 1,
      name: 'Phase II · The Silenced Loom',
      storyCaption:
        'The Maestro tightens its dark cloak around the grove, trying to erase Lina’s melody. Answer with Whispering Grove’s signature phrase of Joy!',
      telegraphCue: 'Ring the 5-note Joy phrase you learned at the Shrine.',
      notes: [1, 3, 5, 6, 5],
      breakCaption: 'Second Hush Shield broken! The Harp-Tree’s golden strings hum in resonance.',
    },
    {
      phaseIndex: 2,
      name: 'Phase III · Crescendo of the Sunlit Canopy',
      storyCaption:
        'Only the Maestro’s fractured heart remains. Echo weaves a radiant rising harmony—play the final 6-note cadence to purify the Sentinel of the Hush!',
      telegraphCue: 'Complete the rising 6-note crescendo to defeat the Hollow Maestro!',
      notes: [1, 3, 5, 7, 6, 5],
      breakCaption: 'Final Shield shattered! The Hollow Maestro bows and dissolves into sunlit harmony!',
    },
  ],
};

export interface BossEncounterSnapshot {
  readonly bossId: string;
  readonly bossName: string;
  readonly bossTitle: string;
  readonly modeId: MusicalModeId;
  readonly currentPhaseIndex: number;
  readonly totalPhases: number;
  readonly shieldsRemaining: number;
  readonly currentPhase: BossPhaseDef;
  readonly judgeSnapshot: MelodyJudgeSnapshot;
  readonly lastEventMessage: string;
  readonly isDefeated: boolean;
}

export interface BossSubmissionResult {
  readonly accepted: boolean;
  readonly phaseCleared: boolean;
  readonly bossDefeated: boolean;
  readonly snapshot: BossEncounterSnapshot;
}

/**
 * Pure, deterministic 3-phase musical boss state machine for The Hollow Maestro.
 * Accessible by design (no timers, Guiding Light support, Contour hints) while feeling
 * climactic through multi-phase shield breaks and storyline progression.
 */
export class BeginningBossSession {
  private readonly boss: BossDef;
  private phaseIndex = 0;
  private judge: MelodyJudgeSession;
  private guidingLight: boolean;
  private lastEventMessage: string;
  private defeated = false;

  constructor(boss: BossDef = HOLLOW_MAESTRO_BOSS, initialGuidingLight: boolean = false) {
    this.boss = boss;
    this.guidingLight = initialGuidingLight;
    this.judge = new MelodyJudgeSession(boss.phases[0].notes, {
      initialGuidingLight,
    });
    this.lastEventMessage = boss.phases[0].storyCaption;
  }

  public setGuidingLight(enabled: boolean): BossEncounterSnapshot {
    this.guidingLight = enabled;
    this.judge.setGuidingLight(enabled);
    return this.getSnapshot();
  }

  public toggleGuidingLight(): BossEncounterSnapshot {
    return this.setGuidingLight(!this.guidingLight);
  }

  public submitStone(stoneId: StoneId): BossSubmissionResult {
    if (this.defeated) {
      return {
        accepted: false,
        phaseCleared: false,
        bossDefeated: true,
        snapshot: this.getSnapshot(),
      };
    }

    const res = this.judge.submitStone(stoneId);
    if (!res.accepted) {
      this.lastEventMessage =
        'The Maestro’s shield shimmers gently—listen again (Space) or follow the Contour Assist below.';
      return {
        accepted: false,
        phaseCleared: false,
        bossDefeated: false,
        snapshot: this.getSnapshot(),
      };
    }

    if (res.completedNow) {
      const clearedPhase = this.boss.phases[this.phaseIndex];
      if (this.phaseIndex + 1 < this.boss.phases.length) {
        this.phaseIndex += 1;
        this.judge = new MelodyJudgeSession(this.boss.phases[this.phaseIndex].notes, {
          initialGuidingLight: this.guidingLight,
        });
        this.lastEventMessage = clearedPhase.breakCaption;
        return {
          accepted: true,
          phaseCleared: true,
          bossDefeated: false,
          snapshot: this.getSnapshot(),
        };
      } else {
        this.defeated = true;
        this.lastEventMessage = clearedPhase.breakCaption;
        return {
          accepted: true,
          phaseCleared: true,
          bossDefeated: true,
          snapshot: this.getSnapshot(),
        };
      }
    }

    this.lastEventMessage = this.boss.phases[this.phaseIndex].storyCaption;
    return {
      accepted: true,
      phaseCleared: false,
      bossDefeated: false,
      snapshot: this.getSnapshot(),
    };
  }

  public getSnapshot(): BossEncounterSnapshot {
    const phase = this.boss.phases[this.phaseIndex];
    const shieldsRemaining = this.defeated
      ? 0
      : this.boss.phases.length - this.phaseIndex;
    return {
      bossId: this.boss.id,
      bossName: this.boss.name,
      bossTitle: this.boss.title,
      modeId: this.boss.modeId,
      currentPhaseIndex: this.phaseIndex,
      totalPhases: this.boss.phases.length,
      shieldsRemaining,
      currentPhase: phase,
      judgeSnapshot: this.judge.getSnapshot(),
      lastEventMessage: this.lastEventMessage,
      isDefeated: this.defeated,
    };
  }
}

export interface ControlGroupDef {
  readonly category: string;
  readonly items: ReadonlyArray<{ readonly keys: string; readonly action: string }>;
}

export const CONTROLS_REFERENCE: readonly ControlGroupDef[] = [
  {
    category: 'Movement & Camera',
    items: [
      { keys: 'W A S D / ↑ ↓', action: 'Walk across the open world' },
      { keys: 'Shift', action: 'Sprint (or hold Space in midair to Glide once unlocked)' },
      { keys: 'Space', action: 'Jump · Double-Jump once Harmonic Leap unlocks' },
      { keys: 'Drag / ← →', action: 'Orbit camera smoothly around Traveler' },
      { keys: 'Mouse Wheel', action: 'Zoom camera closer or wider' },
      { keys: 'F', action: 'Recenter camera gently behind Traveler' },
    ],
  },
  {
    category: 'Resonance Stones & Music',
    items: [
      { keys: '1 – 7 / Click', action: 'Play the Seven Resonance Stones anytime' },
      { keys: 'R', action: 'Toggle Perform Mode (home row A S D F G H J plays Stones)' },
      { keys: 'E', action: 'Interact with Shrines, Keepers, Bosses, & Conduits' },
      { keys: 'Space (Encounter)', action: 'Replay the target melody or boss phrase' },
      { keys: 'Q', action: 'Harmonic Pulse (reveals nearby secrets at Lv.2)' },
    ],
  },
  {
    category: 'World, Story & Immersion',
    items: [
      { keys: 'K', action: 'Open Controls, Tutorial & Story Chronicle Guide' },
      { keys: 'M / J / C', action: 'World Map · Traveler’s Journal · Melody Codex & Studio' },
      { keys: 'T', action: 'Shift Sky Phase (Golden Dawn · Day · Amber Dusk · Night)' },
      { keys: 'Z', action: 'Toggle Zen Immersion View (hide/show HUD)' },
      { keys: 'V / Esc', action: 'Mute Audio · Pause & Accessibility Settings' },
    ],
  },
];
