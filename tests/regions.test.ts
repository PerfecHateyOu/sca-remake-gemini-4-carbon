import { describe, expect, it } from 'vitest';
import { GameStateManager } from '../src/core/GameStateManager';
import { getSignatureMelodyForRegion, SIGNATURE_MELODIES } from '../src/core/melodies';
import { MUSICAL_MODES } from '../src/core/modes';
import {
  ALL_REGION_IDS,
  isRegionUnlocked,
  OUTER_FIVE_REGIONS,
  REGIONS,
} from '../src/core/regions';

describe('Eight Regions, Modal Identities & Unlock Order', () => {
  it('preserves all eight required region identities, modes, and post-Core signature meanings', () => {
    expect(ALL_REGION_IDS).toHaveLength(8);

    expect(REGIONS.whispering_grove.emotion).toBe('joy');
    expect(REGIONS.whispering_grove.modeId).toBe('major');

    expect(REGIONS.stillwater_lake.emotion).toBe('calm');
    expect(MUSICAL_MODES[REGIONS.stillwater_lake.modeId].displayName).toContain('Dorian');

    expect(REGIONS.rain_hollow.emotion).toBe('sorrow');
    expect(REGIONS.rain_hollow.modeId).toBe('minor');

    expect(REGIONS.ember_peaks.emotion).toBe('courage');
    expect(MUSICAL_MODES[REGIONS.ember_peaks.modeId].displayName).toContain('Mixolydian');

    expect(REGIONS.crystal_spires.emotion).toBe('wonder');
    expect(REGIONS.crystal_spires.modeId).toBe('lydian');

    expect(REGIONS.sound_core.emotion).toBe('harmony');

    expect(REGIONS.amber_dunes.emotion).toBe('longing');
    expect(REGIONS.amber_dunes.modeId).toBe('phrygian');
    expect(SIGNATURE_MELODIES.melody_longing.meaning).toBe('I remember you.');

    expect(REGIONS.astral_observatory.emotion).toBe('serenity');
    expect(REGIONS.astral_observatory.modeId).toBe('harmonic_minor');
    expect(SIGNATURE_MELODIES.melody_serenity.meaning).toBe('We are part of the same sky.');
  });

  it('allows the five outer regions in any flexible order while gating the Sound Core until all five are restored', () => {
    const mgr = new GameStateManager();

    // All 5 outer regions are freely accessible from the start
    for (const regionId of OUTER_FIVE_REGIONS) {
      expect(mgr.isRegionAccessible(regionId)).toBe(true);
    }
    expect(mgr.isRegionAccessible('sound_core')).toBe(false);
    expect(mgr.isRegionAccessible('amber_dunes')).toBe(false);
    expect(mgr.isRegionAccessible('astral_observatory')).toBe(false);

    // Restore outer regions in a non-linear order: Crystal Spires -> Rain Hollow -> Ember Peaks -> Stillwater Lake -> Whispering Grove
    const customOrder = [
      ['crystal_spires', 'npc_vesper'],
      ['rain_hollow', 'npc_maren'],
      ['ember_peaks', 'npc_taro'],
      ['stillwater_lake', 'npc_oren'],
      ['whispering_grove', 'npc_lina'],
    ] as const;

    for (let i = 0; i < customOrder.length; i++) {
      const [regId, keeperId] = customOrder[i];
      const { learnedMelody } = mgr.attuneShrine(regId);
      mgr.communicateMelodyToNpc(keeperId, learnedMelody);
      const res = mgr.restoreConduit(regId);
      expect(res.success).toBe(true);

      if (i < customOrder.length - 1) {
        expect(mgr.isCoreSanctuaryOpen()).toBe(false);
      }
    }

    // Now Sound Core opens, while post-Core regions remain gated until the Core climax completes!
    expect(mgr.isCoreSanctuaryOpen()).toBe(true);
    expect(mgr.isRegionAccessible('sound_core')).toBe(true);
    expect(mgr.isRegionAccessible('amber_dunes')).toBe(false);
    expect(mgr.isRegionAccessible('astral_observatory')).toBe(false);
  });

  it('unlocks Amber Dunes and Astral Observatory only after completing the Sound Core climax', () => {
    const mgr = new GameStateManager();

    const outerKeepers = [
      ['whispering_grove', 'npc_lina'],
      ['stillwater_lake', 'npc_oren'],
      ['rain_hollow', 'npc_maren'],
      ['ember_peaks', 'npc_taro'],
      ['crystal_spires', 'npc_vesper'],
    ] as const;

    for (const [regId, npcId] of outerKeepers) {
      const { learnedMelody } = mgr.attuneShrine(regId);
      mgr.communicateMelodyToNpc(npcId, learnedMelody);
      mgr.restoreConduit(regId);
    }

    // Answer all 5 emotional Hush Aspects at the Sound Core
    for (const [regId] of outerKeepers) {
      const melody = getSignatureMelodyForRegion(regId);
      const ans = mgr.answerSoundCoreAspect(melody.emotion, melody);
      expect(ans.matched).toBe(true);
    }

    mgr.attuneShrine('sound_core');
    const climax = mgr.restoreConduit('sound_core');
    expect(climax.success).toBe(true);
    expect(climax.changes.triggeredSoundCoreEnding).toBe(true);

    // Post-Core lands now open!
    expect(mgr.isRegionAccessible('amber_dunes')).toBe(true);
    expect(mgr.isRegionAccessible('astral_observatory')).toBe(true);
    expect(
      isRegionUnlocked('amber_dunes', {
        learnedMelodies: mgr.getState().learnedMelodies,
        restoredConduits: mgr.getState().restoredConduits,
        soundCoreCompleted: true,
      })
    ).toBe(true);
  });

  it('tracks region restoration percentage accurately from 0% to 100%', () => {
    const mgr = new GameStateManager();
    expect(mgr.getRegionRestoration('whispering_grove')).toBe(0);

    const { learnedMelody } = mgr.attuneShrine('whispering_grove');
    expect(mgr.getRegionRestoration('whispering_grove')).toBe(25);

    mgr.communicateMelodyToNpc('npc_lina', learnedMelody);
    mgr.restoreConduit('whispering_grove');
    expect(mgr.getRegionRestoration('whispering_grove')).toBe(50);

    mgr.resolveSilence('sil_grove_brook');
    mgr.resolveSilence('sil_grove_canopy');
    mgr.communicateMelodyToNpc('npc_pip', learnedMelody); // completes sq_grove_loom
    mgr.collectMemory('mem_grove_1');
    mgr.collectMemory('mem_grove_2');

    expect(mgr.getRegionRestoration('whispering_grove')).toBe(100);
  });
});
