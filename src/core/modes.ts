import { MusicalModeDef, MusicalModeId, StoneId } from './types';

export const MUSICAL_MODES: Record<MusicalModeId, MusicalModeDef> = {
  major: {
    id: 'major',
    displayName: 'Major (Ionian) Mode',
    emotion: 'joy',
    rootHz: 261.63, // C4
    rootNoteName: 'C',
    semitones: [0, 2, 4, 5, 7, 9, 11],
    noteNames: ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'],
    characterSummary: 'Warm, open, sunlit intervals celebrating shared presence and greeting.',
  },
  dorian: {
    id: 'dorian',
    displayName: 'Dorian Mode',
    emotion: 'calm',
    rootHz: 293.66, // D4
    rootNoteName: 'D',
    semitones: [0, 2, 3, 5, 7, 9, 10],
    noteNames: ['D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'],
    characterSummary: 'Soft minor third balanced by a luminous raised sixth, steady as mirror-still water.',
  },
  minor: {
    id: 'minor',
    displayName: 'Natural Minor (Aeolian) Mode',
    emotion: 'sorrow',
    rootHz: 220.0, // A3
    rootNoteName: 'A',
    semitones: [0, 2, 3, 5, 7, 8, 10],
    noteNames: ['A3', 'B3', 'C4', 'D4', 'E4', 'F4', 'G4'],
    characterSummary: 'Tender lowered third, sixth, and seventh that hold grief gently without judgment.',
  },
  mixolydian: {
    id: 'mixolydian',
    displayName: 'Mixolydian Mode',
    emotion: 'courage',
    rootHz: 196.0, // G3
    rootNoteName: 'G',
    semitones: [0, 2, 4, 5, 7, 9, 10],
    noteNames: ['G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F4'],
    characterSummary: 'Bright major triad propelled by an earthen flat seventh—the stride of steady bravery.',
  },
  lydian: {
    id: 'lydian',
    displayName: 'Lydian Mode',
    emotion: 'wonder',
    rootHz: 349.23, // F4
    rootNoteName: 'F',
    semitones: [0, 2, 4, 6, 7, 9, 11],
    noteNames: ['F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5'],
    characterSummary: 'Soaring raised fourth degree (#4) lifting phrases upward like refracted crystal light.',
  },
  harmony: {
    id: 'harmony',
    displayName: 'Unified Harmonic Mode',
    emotion: 'harmony',
    rootHz: 261.63, // C4
    rootNoteName: 'C',
    semitones: [0, 2, 4, 5, 7, 9, 11],
    noteNames: ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'],
    characterSummary: 'Full-spectrum resonant tuning where every regional voice joins in sympathetic consonance.',
  },
  phrygian: {
    id: 'phrygian',
    displayName: 'Phrygian Mode',
    emotion: 'longing',
    rootHz: 329.63, // E4
    rootNoteName: 'E',
    semitones: [0, 1, 3, 5, 7, 8, 10],
    noteNames: ['E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5'],
    characterSummary: 'Signature half-step sigh between first and flat-second degrees carrying memory across distance.',
  },
  harmonic_minor: {
    id: 'harmonic_minor',
    displayName: 'Harmonic Minor Mode',
    emotion: 'serenity',
    rootHz: 261.63, // C4
    rootNoteName: 'C',
    semitones: [0, 2, 3, 5, 7, 8, 11],
    noteNames: ['C4', 'D4', 'Eb4', 'F4', 'G4', 'Ab4', 'B4'],
    characterSummary: 'Contemplative minor sixth paired with a starlit leading seventh resolving toward the heavens.',
  },
};

export function getStoneFrequencyHz(stoneId: StoneId, modeId: MusicalModeId): number {
  const mode = MUSICAL_MODES[modeId];
  const semitone = mode.semitones[stoneId - 1];
  return Number((mode.rootHz * Math.pow(2, semitone / 12)).toFixed(3));
}

export function getStoneNoteLabel(stoneId: StoneId, modeId: MusicalModeId): string {
  return MUSICAL_MODES[modeId].noteNames[stoneId - 1];
}
