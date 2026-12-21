import { describe, expect, it } from 'vitest';
import { GameStateManager } from '../src/core/GameStateManager';
import { SIGNATURE_MELODIES } from '../src/core/melodies';
import { QUEST_DEFINITIONS } from '../src/core/quests';
import { LORE_MEMORIES, SILENCE_ENCOUNTERS } from '../src/core/worldData';

describe('Quests & Emotional Melody Communication', () => {
  it('includes the main quest chain plus 10 side quests distributed across regions', () => {
    const mainQuests = QUEST_DEFINITIONS.filter((q) => q.category === 'main');
    const sideQuests = QUEST_DEFINITIONS.filter((q) => q.category === 'side');
    expect(mainQuests.length).toBeGreaterThanOrEqual(2);
    expect(sideQuests.length).toBe(10);
  });

  it('gives gentle, informative responses on wrong emotional melody choices and advances on right choices across main quest moments', () => {
    const mgr = new GameStateManager();

    // Learn Joy, Calm, Sorrow, Courage, Wonder
    mgr.attuneShrine('whispering_grove');
    mgr.attuneShrine('stillwater_lake');
    mgr.attuneShrine('rain_hollow');
    mgr.attuneShrine('ember_peaks');
    mgr.attuneShrine('crystal_spires');

    const xpBeforeWrong = mgr.getState().xp;

    // Moment 1: Oren at Stillwater Lake needs Calm; try Joy first
    const wrongOren = mgr.communicateMelodyToNpc('npc_oren', SIGNATURE_MELODIES.melody_joy);
    expect(wrongOren.response.isExpectedMatch).toBe(false);
    expect(wrongOren.response.caption).toContain('stillness');
    expect(mgr.getState().xp).toBe(xpBeforeWrong); // No lost XP or punishment

    const rightOren = mgr.communicateMelodyToNpc('npc_oren', SIGNATURE_MELODIES.melody_calm);
    expect(rightOren.response.isExpectedMatch).toBe(true);
    expect(mgr.getState().communicatedNpcs).toContain('npc_oren');

    // Moment 2: Maren in Rain Hollow needs Sorrow; try Calm first
    const wrongMaren = mgr.communicateMelodyToNpc('npc_maren', SIGNATURE_MELODIES.melody_calm);
    expect(wrongMaren.response.isExpectedMatch).toBe(false);
    expect(wrongMaren.response.caption).toContain('grief');

    const rightMaren = mgr.communicateMelodyToNpc('npc_maren', SIGNATURE_MELODIES.melody_sorrow);
    expect(rightMaren.response.isExpectedMatch).toBe(true);

    // Moment 3: Taro in Ember Peaks needs Courage; try Calm first
    const wrongTaro = mgr.communicateMelodyToNpc('npc_taro', SIGNATURE_MELODIES.melody_calm);
    expect(wrongTaro.response.isExpectedMatch).toBe(false);
    expect(wrongTaro.response.caption).toContain('stillness');

    const rightTaro = mgr.communicateMelodyToNpc('npc_taro', SIGNATURE_MELODIES.melody_courage);
    expect(rightTaro.response.isExpectedMatch).toBe(true);

    // Moment 4: Vesper in Crystal Spires needs Wonder; try Courage first
    const wrongVesper = mgr.communicateMelodyToNpc('npc_vesper', SIGNATURE_MELODIES.melody_courage);
    expect(wrongVesper.response.isExpectedMatch).toBe(false);
    expect(wrongVesper.response.caption).toContain('curiosity');

    const rightVesper = mgr.communicateMelodyToNpc('npc_vesper', SIGNATURE_MELODIES.melody_wonder);
    expect(rightVesper.response.isExpectedMatch).toBe(true);
  });

  it('transitions cleanly through Main Quest, Side Quests, Post-Core Epilogue, and 100% World Completion', () => {
    const mgr = new GameStateManager();

    // Complete all 5 outer regions
    const outerPairs = [
      ['whispering_grove', 'npc_lina', SIGNATURE_MELODIES.melody_joy],
      ['stillwater_lake', 'npc_oren', SIGNATURE_MELODIES.melody_calm],
      ['rain_hollow', 'npc_maren', SIGNATURE_MELODIES.melody_sorrow],
      ['ember_peaks', 'npc_taro', SIGNATURE_MELODIES.melody_courage],
      ['crystal_spires', 'npc_vesper', SIGNATURE_MELODIES.melody_wonder],
    ] as const;

    for (const [regionId, npcId, melody] of outerPairs) {
      mgr.attuneShrine(regionId);
      mgr.communicateMelodyToNpc(npcId, melody);
      expect(mgr.restoreConduit(regionId).success).toBe(true);
    }

    expect(mgr.getState().questStates['mq_symphony'].currentStepIndex).toBe(2);

    // Sound Core Aspect checks wrong emotion gently before accepting right emotion
    const wrongAspect = mgr.answerSoundCoreAspect('sorrow', SIGNATURE_MELODIES.melody_joy);
    expect(wrongAspect.matched).toBe(false);

    for (const [, , melody] of outerPairs) {
      expect(mgr.answerSoundCoreAspect(melody.emotion, melody).matched).toBe(true);
    }

    mgr.attuneShrine('sound_core');
    mgr.restoreConduit('sound_core');

    expect(mgr.getState().questStates['mq_symphony'].status).toBe('completed');
    expect(mgr.getState().questStates['mq_epilogue'].status).toBe('active');

    // Post-Core Epilogue: Amber Dunes + Astral Observatory
    mgr.attuneShrine('amber_dunes');
    mgr.communicateMelodyToNpc('npc_kael', SIGNATURE_MELODIES.melody_longing);
    expect(mgr.restoreConduit('amber_dunes').success).toBe(true);

    mgr.attuneShrine('astral_observatory');
    mgr.communicateMelodyToNpc('npc_lyra', SIGNATURE_MELODIES.melody_serenity);
    const epilogueEnd = mgr.restoreConduit('astral_observatory');
    expect(epilogueEnd.success).toBe(true);
    expect(epilogueEnd.changes.triggeredTrueCompletion).toBe(true);
    expect(mgr.getState().questStates['mq_epilogue'].status).toBe('completed');

    // Resolve all silences, memories, and remaining side quests for 100% completion
    for (const s of SILENCE_ENCOUNTERS) {
      mgr.resolveSilence(s.id);
    }
    for (const m of LORE_MEMORIES) {
      mgr.collectMemory(m.id);
    }

    // Compose custom song for Solen's side quest
    const composed = mgr.saveCustomMelody({
      title: 'Morning Echo',
      emotion: 'joy',
      modeId: 'major',
      meaning: 'Thank you for listening.',
      notes: [1, 2, 3, 5],
    });
    expect(composed.valid).toBe(true);

    mgr.communicateMelodyToNpc('npc_pip', SIGNATURE_MELODIES.melody_joy);
    mgr.communicateMelodyToNpc('npc_suki', SIGNATURE_MELODIES.melody_calm);
    mgr.communicateMelodyToNpc('npc_nori', SIGNATURE_MELODIES.melody_sorrow);
    mgr.communicateMelodyToNpc('npc_moss_strider', SIGNATURE_MELODIES.melody_calm);
    mgr.communicateMelodyToNpc('npc_rhea', SIGNATURE_MELODIES.melody_courage);
    mgr.communicateMelodyToNpc('npc_orin', SIGNATURE_MELODIES.melody_wonder);
    mgr.communicateMelodyToNpc('npc_solen', composed.melody!);
    mgr.communicateMelodyToNpc('npc_fenn', SIGNATURE_MELODIES.melody_joy);
    mgr.communicateMelodyToNpc('npc_zahra', SIGNATURE_MELODIES.melody_longing);
    mgr.communicateMelodyToNpc('npc_elian', SIGNATURE_MELODIES.melody_serenity);

    const summary = mgr.getWorldCompletionSummary();
    expect(summary.completedQuestsCount).toBe(summary.totalQuestsCount);
    expect(summary.averageRestorationPercent).toBe(100);
    expect(summary.isHundredPercentComplete).toBe(true);
  });
});
