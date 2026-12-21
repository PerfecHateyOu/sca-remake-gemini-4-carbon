import { EmotionId, MelodyDef, MusicalModeId, RegionId, StoneId } from './types';

export const SIGNATURE_MELODIES: Record<string, MelodyDef> = {
  melody_joy: {
    id: 'melody_joy',
    title: 'Sunlit Greeting',
    regionId: 'whispering_grove',
    emotion: 'joy',
    emotionLabel: 'Joy',
    modeId: 'major',
    meaning: 'Hello, friend! Let us rejoice together!',
    usageHint: 'Greet shy villagers, awaken sleeping sun-buds, and celebrate shared reunions.',
    notes: [1, 3, 5, 6, 5],
  },
  melody_calm: {
    id: 'melody_calm',
    title: 'Mirror-Water Breath',
    regionId: 'stillwater_lake',
    emotion: 'calm',
    emotionLabel: 'Calm',
    modeId: 'dorian',
    meaning: 'Be still; you are safe here.',
    usageHint: 'Soothe anxious hearts, steady restless water currents, and calm frightened creatures.',
    notes: [1, 2, 3, 5, 6, 5],
  },
  melody_sorrow: {
    id: 'melody_sorrow',
    title: 'Gentle Rain Remembrance',
    regionId: 'rain_hollow',
    emotion: 'sorrow',
    emotionLabel: 'Sorrow',
    modeId: 'minor',
    meaning: 'I hear your grief; you do not carry it alone.',
    usageHint: 'Offer quiet empathy to those mourning a loss and resonate weeping stone arches.',
    notes: [6, 5, 3, 2, 3, 1],
  },
  melody_courage: {
    id: 'melody_courage',
    title: 'Hearthfire Stride',
    regionId: 'ember_peaks',
    emotion: 'courage',
    emotionLabel: 'Courage',
    modeId: 'mixolydian',
    meaning: 'Stand tall—let us press onward together!',
    usageHint: 'Rally hesitant companions and ignite dormant wind-braziers into rising thermal updrafts.',
    notes: [1, 4, 5, 7, 5, 4, 5],
  },
  melody_wonder: {
    id: 'melody_wonder',
    title: 'Prism Awakening',
    regionId: 'crystal_spires',
    emotion: 'wonder',
    emotionLabel: 'Wonder',
    modeId: 'lydian',
    meaning: 'Look closely—what magic is hidden here?',
    usageHint: 'Spark curiosity with scholars and refract crystal prism bridges into alignment.',
    notes: [1, 3, 4, 5, 7, 5],
  },
  melody_harmony: {
    id: 'melody_harmony',
    title: 'Chorus of the Whole Heart',
    regionId: 'sound_core',
    emotion: 'harmony',
    emotionLabel: 'Harmony',
    modeId: 'harmony',
    meaning: 'Every feeling belongs in our song.',
    usageHint: 'Unite all five emotional voices at the Sound Core and awaken ancient horizon gates.',
    notes: [1, 3, 5, 4, 6, 7, 5],
  },
  melody_longing: {
    id: 'melody_longing',
    title: 'Dune-Wind Echo',
    regionId: 'amber_dunes',
    emotion: 'longing',
    emotionLabel: 'Longing',
    modeId: 'phrygian',
    meaning: 'I remember you.',
    usageHint: 'Answer ancestral memory steles and connect separated travellers across the Amber Dunes.',
    notes: [1, 2, 4, 5, 2, 1],
  },
  melody_serenity: {
    id: 'melody_serenity',
    title: 'Starlight Canopy',
    regionId: 'astral_observatory',
    emotion: 'serenity',
    emotionLabel: 'Serenity',
    modeId: 'harmonic_minor',
    meaning: 'We are part of the same sky.',
    usageHint: 'Align celestial armillary mirrors and bring peaceful closure beneath the stars.',
    notes: [1, 3, 5, 6, 7, 5],
  },
};

export function getSignatureMelodyForRegion(regionId: RegionId): MelodyDef {
  const found = Object.values(SIGNATURE_MELODIES).find((m) => m.regionId === regionId);
  if (!found) {
    throw new Error(`Missing signature melody for region ${regionId}`);
  }
  return found;
}

export function getMelodyByEmotion(emotion: EmotionId): MelodyDef {
  const found = Object.values(SIGNATURE_MELODIES).find((m) => m.emotion === emotion);
  if (!found) {
    throw new Error(`Missing signature melody for emotion ${emotion}`);
  }
  return found;
}

export interface ComposeMelodyInput {
  id?: string;
  title: string;
  emotion: EmotionId;
  emotionLabel?: string;
  modeId: MusicalModeId;
  meaning: string;
  notes: StoneId[];
  createdAt?: number;
}

export interface ComposeValidationResult {
  valid: boolean;
  error?: string;
  melody?: MelodyDef;
}

/**
 * Validates and constructs a player-composed melody from the Compose Studio.
 * Enforces the 4-8 note phrase rule and valid Stones 1..7.
 */
export function createCustomMelody(input: ComposeMelodyInput): ComposeValidationResult {
  if (!Array.isArray(input.notes) || input.notes.length < 4 || input.notes.length > 8) {
    return {
      valid: false,
      error: 'A composed phrase must contain between 4 and 8 notes.',
    };
  }
  const allValidStones = input.notes.every(
    (n) => Number.isInteger(n) && n >= 1 && n <= 7
  );
  if (!allValidStones) {
    return {
      valid: false,
      error: 'Every note must be played on Resonance Stones 1 through 7.',
    };
  }

  const trimmedTitle = input.title.trim() || 'Traveler Phrase';
  const trimmedMeaning = input.meaning.trim() || 'A personal feeling shared without words.';
  const emotionLabel =
    input.emotionLabel?.trim() ||
    input.emotion.charAt(0).toUpperCase() + input.emotion.slice(1);

  const melody: MelodyDef = {
    id: input.id || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: trimmedTitle.slice(0, 48),
    regionId: 'custom',
    emotion: input.emotion,
    emotionLabel,
    modeId: input.modeId,
    meaning: trimmedMeaning.slice(0, 96),
    usageHint: 'Composed in your personal Compose Studio. Play it anywhere in the world!',
    notes: [...input.notes],
    isCustom: true,
    createdAt: input.createdAt ?? Date.now(),
  };

  return { valid: true, melody };
}

/**
 * Checks whether the tail of a free-played stone buffer matches any learned Codex or custom melody.
 * Checks order only, never timing!
 */
export function recognizePlayedMelody(
  recentNotes: readonly StoneId[],
  availableMelodies: readonly MelodyDef[]
): MelodyDef | null {
  if (recentNotes.length === 0) return null;

  // Prefer longest exact suffix match if multiple share a suffix
  const sorted = [...availableMelodies].sort((a, b) => b.notes.length - a.notes.length);
  for (const melody of sorted) {
    const len = melody.notes.length;
    if (recentNotes.length < len) continue;
    let matches = true;
    const offset = recentNotes.length - len;
    for (let i = 0; i < len; i++) {
      if (recentNotes[offset + i] !== melody.notes[i]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return melody;
    }
  }
  return null;
}
