import { describe, expect, it } from 'vitest';
import { GameStateManager } from '../src/core/GameStateManager';
import { createCustomMelody, recognizePlayedMelody, SIGNATURE_MELODIES } from '../src/core/melodies';
import { calculateLevelFromXp, computeUnlockedAbilities } from '../src/core/progression';

describe('RPG Progression, Instruments, Abilities & Compose Studio', () => {
  it('unlocks Resonance levels, traversal abilities, and instrument voices through XP and restoration', () => {
    expect(calculateLevelFromXp(0)).toBe(1);
    expect(calculateLevelFromXp(125)).toBe(2);
    expect(calculateLevelFromXp(310)).toBe(3);
    expect(calculateLevelFromXp(560)).toBe(4);
    expect(calculateLevelFromXp(850)).toBe(5);

    expect(computeUnlockedAbilities(1)).toEqual([]);
    expect(computeUnlockedAbilities(2)).toContain('harmonic_pulse');
    expect(computeUnlockedAbilities(3)).toContain('resonance_glide');
    expect(computeUnlockedAbilities(4)).toContain('harmonic_leap');
    expect(computeUnlockedAbilities(5)).toContain('waystone_song');

    const mgr = new GameStateManager();
    expect(mgr.getState().unlockedInstruments).toEqual(['warm_strings']);
    expect(mgr.equipInstrument('crystal_harp')).toBe(false);

    // Restoring Whispering Grove unlocks Ocarina even if XP were low
    const { learnedMelody: joy } = mgr.attuneShrine('whispering_grove');
    mgr.communicateMelodyToNpc('npc_lina', joy);
    mgr.restoreConduit('whispering_grove');

    expect(mgr.getState().unlockedInstruments).toContain('ocarina');
    expect(mgr.equipInstrument('ocarina')).toBe(true);
    expect(mgr.getState().equippedInstrument).toBe('ocarina');

    // Completing 2 Optional Ear-Training Trials unlocks Starlight Reed bonus voice
    mgr.completeEarTrial('trial_grove');
    mgr.completeEarTrial('trial_lake');
    expect(mgr.getState().unlockedInstruments).toContain('starlight_reed');
    expect(mgr.equipInstrument('starlight_reed')).toBe(true);
  });

  it('validates 4-8 note custom melodies in Compose Studio and recognizes free-played phrases', () => {
    const tooShort = createCustomMelody({
      title: 'Tiny',
      emotion: 'joy',
      modeId: 'major',
      meaning: 'Too brief',
      notes: [1, 2, 3],
    });
    expect(tooShort.valid).toBe(false);

    const tooLong = createCustomMelody({
      title: 'Overflow',
      emotion: 'joy',
      modeId: 'major',
      meaning: 'Too long',
      notes: [1, 2, 3, 4, 5, 6, 7, 6, 5],
    });
    expect(tooLong.valid).toBe(false);

    const validPhrase = createCustomMelody({
      title: 'Lantern Call',
      emotion: 'calm',
      modeId: 'dorian',
      meaning: 'Walk beside me in peace.',
      notes: [1, 5, 4, 3, 2, 1],
    });
    expect(validPhrase.valid).toBe(true);
    expect(validPhrase.melody?.notes).toEqual([1, 5, 4, 3, 2, 1]);

    // Sliding-window recognizer finds melodies played after warm-up notes
    const available = [SIGNATURE_MELODIES.melody_joy, validPhrase.melody!];
    const matchedJoy = recognizePlayedMelody([7, 2, 1, 3, 5, 6, 5], available);
    expect(matchedJoy?.id).toBe('melody_joy');

    const matchedCustom = recognizePlayedMelody([4, 1, 5, 4, 3, 2, 1], available);
    expect(matchedCustom?.title).toBe('Lantern Call');
  });
});
