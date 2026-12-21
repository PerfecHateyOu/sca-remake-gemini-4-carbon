import {
  InstrumentDef,
  InstrumentId,
  RegionId,
  TraversalAbilityDef,
  TraversalAbilityId,
} from './types';

export const LEVEL_XP_THRESHOLDS: readonly number[] = [
  0,    // Level 1
  120,  // Level 2 -> Unlocks Ocarina + Harmonic Pulse
  300,  // Level 3 -> Unlocks Celesta + Resonance Glide
  540,  // Level 4 -> Unlocks Crystal Harp + Harmonic Leap
  840,  // Level 5 -> Unlocks Waystone Song fast-travel
  1200, // Level 6 -> Unlocks Starlight Reed
  1650, // Level 7 -> Master Resonance Weaver
] as const;

export const INSTRUMENTS: Record<InstrumentId, InstrumentDef> = {
  warm_strings: {
    id: 'warm_strings',
    name: 'Warm Strings',
    subtitle: 'Bowed Cedar & Amber Rosin',
    description: 'Gentle bowed chamber strings with warm low-mid resonance, carried from the beginning of your journey.',
    unlockCondition: 'Carried from the start of your journey.',
    unlockLevel: 1,
    worldAbilityDescription: 'Steady harmonic sustain that comforts nearby spirits and Echo.',
  },
  ocarina: {
    id: 'ocarina',
    name: 'Ocarina',
    subtitle: 'Sun-Baked Clay Vessel Flute',
    description: 'Pure, singing woodwind tone with a soft breathy chiff born from the winds of Whispering Grove.',
    unlockCondition: 'Reach Resonance Level 2 or restore Whispering Grove.',
    unlockLevel: 2,
    unlockRegion: 'whispering_grove',
    worldAbilityDescription: 'Carries softly on the breeze, coaxing wind-buds and shy woodland creatures from afar.',
  },
  celesta: {
    id: 'celesta',
    name: 'Celesta',
    subtitle: 'Bell-Glass & Felt Hammers',
    description: 'Luminous bell-plate harmonics inspired by the water-chimes of Stillwater Lake.',
    unlockCondition: 'Reach Resonance Level 3 or restore Stillwater Lake.',
    unlockLevel: 3,
    unlockRegion: 'stillwater_lake',
    worldAbilityDescription: 'Ripples clearly across water and rain, illuminating hidden mist stepping-stones.',
  },
  crystal_harp: {
    id: 'crystal_harp',
    name: 'Crystal Harp',
    subtitle: 'Quartz Tines & Silver Frame',
    description: 'Plucked crystalline overtones that shimmer with long iridescent tails from Crystal Spires.',
    unlockCondition: 'Reach Resonance Level 4, complete Instrument-Maker Fenn’s quest, or restore Crystal Spires.',
    unlockLevel: 4,
    unlockRegion: 'crystal_spires',
    worldAbilityDescription: 'High overtones resonate crystal prisms and distant Echo Memories at wider range.',
  },
  starlight_reed: {
    id: 'starlight_reed',
    name: 'Starlight Reed',
    subtitle: 'Desert Amber & Astral Brass',
    description: 'Expressive double-reed and celestial choir overtones uniting Longing and Serenity.',
    unlockCondition: 'Reach Resonance Level 6, complete 2 Optional Ear-Training Trials, or restore a post-Core region.',
    unlockLevel: 6,
    unlockRegion: 'amber_dunes',
    worldAbilityDescription: 'Awakens starlight harmonies and causes Echo to sing fifth-interval counter-melodies.',
  },
};

export const ALL_INSTRUMENT_IDS: readonly InstrumentId[] = [
  'warm_strings',
  'ocarina',
  'celesta',
  'crystal_harp',
  'starlight_reed',
] as const;

export const TRAVERSAL_ABILITIES: Record<TraversalAbilityId, TraversalAbilityDef> = {
  harmonic_pulse: {
    id: 'harmonic_pulse',
    name: 'Harmonic Pulse',
    requiredLevel: 2,
    keyHint: 'Q',
    description: 'Send a gentle acoustic ring across the terrain that points toward the nearest unresolved Silence or hidden Lore Memory.',
  },
  resonance_glide: {
    id: 'resonance_glide',
    name: 'Resonance Glide',
    requiredLevel: 3,
    keyHint: 'Hold Space in mid-air',
    description: 'Unfurl your woven cloak on cushions of sound to glide across valleys and ride Ember Peaks thermal updrafts.',
  },
  harmonic_leap: {
    id: 'harmonic_leap',
    name: 'Harmonic Leap',
    requiredLevel: 4,
    keyHint: 'Space mid-air (Double Chime)',
    description: 'Strike a resonant mid-air chord for a second upward boost to reach high crystal terraces and aqueduct arches.',
  },
  waystone_song: {
    id: 'waystone_song',
    name: 'Waystone Attunement',
    requiredLevel: 5,
    keyHint: 'World Map (M)',
    description: 'Travel swiftly along ley-harmonics to any Regional Waystone you have physically discovered.',
  },
};

export function calculateLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 1;
  for (let i = 0; i < LEVEL_XP_THRESHOLDS.length; i++) {
    if (safeXp >= LEVEL_XP_THRESHOLDS[i]) {
      level = i + 1;
    }
  }
  return level;
}

export function getXpProgressForLevel(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  progress01: number;
} {
  const level = calculateLevelFromXp(xp);
  const baseThreshold = LEVEL_XP_THRESHOLDS[level - 1] ?? 0;
  const nextThreshold = LEVEL_XP_THRESHOLDS[level] ?? null;
  if (nextThreshold === null) {
    return {
      level,
      currentLevelXp: xp - baseThreshold,
      nextLevelXp: null,
      progress01: 1,
    };
  }
  const span = Math.max(1, nextThreshold - baseThreshold);
  return {
    level,
    currentLevelXp: xp - baseThreshold,
    nextLevelXp: span,
    progress01: Math.min(1, Math.max(0, (xp - baseThreshold) / span)),
  };
}

export function computeUnlockedAbilities(level: number): TraversalAbilityId[] {
  return (Object.values(TRAVERSAL_ABILITIES) as TraversalAbilityDef[])
    .filter((ab) => level >= ab.requiredLevel)
    .map((ab) => ab.id);
}

export function computeUnlockedInstruments(params: {
  level: number;
  restoredConduits: readonly RegionId[];
  completedEarTrialsCount: number;
  currentlyUnlocked: readonly InstrumentId[];
}): InstrumentId[] {
  const set = new Set<InstrumentId>(['warm_strings', ...params.currentlyUnlocked]);

  if (params.level >= 2 || params.restoredConduits.includes('whispering_grove')) {
    set.add('ocarina');
  }
  if (params.level >= 3 || params.restoredConduits.includes('stillwater_lake')) {
    set.add('celesta');
  }
  if (params.level >= 4 || params.restoredConduits.includes('crystal_spires')) {
    set.add('crystal_harp');
  }
  if (
    params.level >= 6 ||
    params.completedEarTrialsCount >= 2 ||
    params.restoredConduits.includes('amber_dunes') ||
    params.restoredConduits.includes('astral_observatory')
  ) {
    set.add('starlight_reed');
  }

  return ALL_INSTRUMENT_IDS.filter((id) => set.has(id));
}
