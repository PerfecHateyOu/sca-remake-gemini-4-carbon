import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '../src/core/saveSystem';
import {
  BEGINNING_BOSS_ID,
  BeginningBossSession,
  CONTROLS_REFERENCE,
  getActiveStoryObjective,
  HOLLOW_MAESTRO_BOSS,
  STORY_PROLOGUE_BEATS,
  TUTORIAL_STEPS,
} from '../src/core/tutorialAndBoss';

describe('Newcomer Tutorial, Storyline Guide & Beginning Boss (The Hollow Maestro)', () => {
  it('provides a complete 3-beat prologue, 6-step newcomer tutorial, and categorized controls guide', () => {
    expect(STORY_PROLOGUE_BEATS.length).toBe(3);
    expect(TUTORIAL_STEPS.length).toBe(6);
    expect(CONTROLS_REFERENCE.length).toBeGreaterThanOrEqual(3);

    const state = createInitialGameState();
    const step0 = getActiveStoryObjective(state);
    expect(step0.isTutorial).toBe(true);
    expect(step0.stepIndex).toBe(0);
    expect(step0.title).toContain('Walk');

    // Step 4 points directly to the Beginning Boss
    state.onboardingStep = 4;
    const bossStep = getActiveStoryObjective(state);
    expect(bossStep.isTutorial).toBe(true);
    expect(bossStep.title).toContain('Hollow Maestro');
    expect(bossStep.targetPos).toEqual(HOLLOW_MAESTRO_BOSS.position);

    // Skipping tutorial transitions cleanly to Main Story guidance
    state.tutorialSkipped = true;
    const postTut = getActiveStoryObjective(state);
    expect(postTut.isTutorial).toBe(false);
    expect(postTut.badge).toContain('Main Story');
  });

  it('progresses The Hollow Maestro cleanly across all 3 musical shield phases without punishing misses', () => {
    const boss = new BeginningBossSession(HOLLOW_MAESTRO_BOSS, false);
    expect(boss.getSnapshot().bossId).toBe(BEGINNING_BOSS_ID);
    expect(boss.getSnapshot().shieldsRemaining).toBe(3);
    expect(boss.getSnapshot().currentPhaseIndex).toBe(0);

    // Gentle miss does not reset or fail the player; after 3 misses Guiding Light assists
    expect(boss.submitStone(7).accepted).toBe(false);
    expect(boss.submitStone(7).accepted).toBe(false);
    const thirdMiss = boss.submitStone(7);
    expect(thirdMiss.accepted).toBe(false);
    expect(thirdMiss.snapshot.judgeSnapshot.guidingLightActive).toBe(true);

    // Phase I: [1, 3, 5]
    expect(boss.submitStone(1).accepted).toBe(true);
    expect(boss.submitStone(3).accepted).toBe(true);
    const p1 = boss.submitStone(5);
    expect(p1.phaseCleared).toBe(true);
    expect(p1.bossDefeated).toBe(false);
    expect(p1.snapshot.shieldsRemaining).toBe(2);
    expect(p1.snapshot.currentPhaseIndex).toBe(1);

    // Phase II: [1, 3, 5, 6, 5] (Whispering Grove's Joy melody!)
    for (const n of [1, 3, 5, 6] as const) {
      expect(boss.submitStone(n).accepted).toBe(true);
    }
    const p2 = boss.submitStone(5);
    expect(p2.phaseCleared).toBe(true);
    expect(p2.bossDefeated).toBe(false);
    expect(p2.snapshot.shieldsRemaining).toBe(1);
    expect(p2.snapshot.currentPhaseIndex).toBe(2);

    // Phase III: [1, 3, 5, 7, 6, 5]
    for (const n of [1, 3, 5, 7, 6] as const) {
      expect(boss.submitStone(n).accepted).toBe(true);
    }
    const p3 = boss.submitStone(5);
    expect(p3.phaseCleared).toBe(true);
    expect(p3.bossDefeated).toBe(true);
    expect(p3.snapshot.shieldsRemaining).toBe(0);
    expect(p3.snapshot.isDefeated).toBe(true);
  });
});
