import { RegionDef, RegionId } from './types';

export const OUTER_FIVE_REGIONS: readonly RegionId[] = [
  'whispering_grove',
  'stillwater_lake',
  'rain_hollow',
  'ember_peaks',
  'crystal_spires',
] as const;

export const POST_CORE_REGIONS: readonly RegionId[] = [
  'amber_dunes',
  'astral_observatory',
] as const;

export const ALL_REGION_IDS: readonly RegionId[] = [
  'whispering_grove',
  'stillwater_lake',
  'rain_hollow',
  'ember_peaks',
  'crystal_spires',
  'sound_core',
  'amber_dunes',
  'astral_observatory',
] as const;

export const REGIONS: Record<RegionId, RegionDef> = {
  whispering_grove: {
    id: 'whispering_grove',
    order: 1,
    name: 'Whispering Grove',
    emotion: 'joy',
    emotionLabel: 'Joy',
    modeId: 'major',
    signatureMelodyId: 'melody_joy',
    center: { x: -135, z: -145 },
    radius: 120,
    waystonePos: { x: -118, z: -128 },
    landmarkName: 'The Canopy Harp-Tree',
    landmarkDescription: 'A 56-meter twin-trunked ancient tree strung with resonant sun-vines visible across the southern valley.',
    weather: 'clear_breeze',
    unlockRule: 'open',
    palette: {
      mutedGround: '#5f685c',
      restoredGround: '#4a8f53',
      mutedAccent: '#7b8075',
      restoredAccent: '#f2b84b',
      fogMuted: '#889288',
      fogRestored: '#c8e4b8',
      skyTint: '#8ecae6',
      landmarkColor: '#d99b38',
    },
    restorationDescription: 'Emerald moss unfurls, marigold canopy blossoms open, wind-ribbons dance in the breeze, and Major-mode birdsong chimes return.',
  },
  stillwater_lake: {
    id: 'stillwater_lake',
    order: 2,
    name: 'Stillwater Lake',
    emotion: 'calm',
    emotionLabel: 'Calm',
    modeId: 'dorian',
    signatureMelodyId: 'melody_calm',
    center: { x: -235, z: 55 },
    radius: 120,
    waystonePos: { x: -174, z: 42 },
    landmarkName: 'The Bell-Glass Pavilion',
    landmarkDescription: 'A tall jade-and-timber spire rising from the lake basin with suspended concentric water-bells.',
    weather: 'lake_mist',
    unlockRule: 'open',
    palette: {
      mutedGround: '#5a6870',
      restoredGround: '#3d848c',
      mutedAccent: '#77858c',
      restoredAccent: '#69d2cd',
      fogMuted: '#808f96',
      fogRestored: '#b2e0e4',
      skyTint: '#7db8c9',
      landmarkColor: '#5bc7c2',
    },
    restorationDescription: 'Slate water clears into jade glass, floating lotus lanterns ignite, mist softens into silver dew, and Dorian water-bells resonate.',
  },
  rain_hollow: {
    id: 'rain_hollow',
    order: 3,
    name: 'Rain Hollow',
    emotion: 'sorrow',
    emotionLabel: 'Sorrow',
    modeId: 'minor',
    signatureMelodyId: 'melody_sorrow',
    center: { x: 155, z: -180 },
    radius: 120,
    waystonePos: { x: 128, z: -154 },
    landmarkName: 'The Weeping Aqueduct',
    landmarkDescription: 'A towering broken stone viaduct archway curtain-veiled in silver rain-threads over an acoustic amphitheater.',
    weather: 'gentle_rain',
    unlockRule: 'open',
    palette: {
      mutedGround: '#4a4f59',
      restoredGround: '#48607d',
      mutedAccent: '#656b77',
      restoredAccent: '#8bb3e8',
      fogMuted: '#616875',
      fogRestored: '#8ba4c4',
      skyTint: '#627c9e',
      landmarkColor: '#7ea6db',
    },
    restorationDescription: 'Cold charcoal stone warms to twilight indigo, silver rain-lilies open along the canyon pools, and tender Aeolian cello harmonies sing with the rain.',
  },
  ember_peaks: {
    id: 'ember_peaks',
    order: 4,
    name: 'Ember Peaks',
    emotion: 'courage',
    emotionLabel: 'Courage',
    modeId: 'mixolydian',
    signatureMelodyId: 'melody_courage',
    center: { x: -115, z: 250 },
    radius: 125,
    waystonePos: { x: -95, z: 215 },
    landmarkName: 'The Great Beacon Forge-Spire',
    landmarkDescription: 'A 68-meter terracotta-and-basalt ridge tower crowned with a brass resonator brazier.',
    weather: 'ember_wind',
    unlockRule: 'open',
    palette: {
      mutedGround: '#635651',
      restoredGround: '#a85a3a',
      mutedAccent: '#7d6e68',
      restoredAccent: '#f59b42',
      fogMuted: '#82736d',
      fogRestored: '#e8b589',
      skyTint: '#d98f6c',
      landmarkColor: '#f27d3b',
    },
    restorationDescription: 'Ash-grey ridges glow with warm copper veins, wind-braziers ignite rising thermal updrafts, and noble Mixolydian horn pulses echo.',
  },
  crystal_spires: {
    id: 'crystal_spires',
    order: 5,
    name: 'Crystal Spires',
    emotion: 'wonder',
    emotionLabel: 'Wonder',
    modeId: 'lydian',
    signatureMelodyId: 'melody_wonder',
    center: { x: 225, z: 125 },
    radius: 120,
    waystonePos: { x: 188, z: 108 },
    landmarkName: 'The Grand Prism Monolith',
    landmarkDescription: 'A soaring cluster of tilted translucent quartz needles refracting sky light across the eastern plateau.',
    weather: 'prism_aurora',
    unlockRule: 'open',
    palette: {
      mutedGround: '#626b70',
      restoredGround: '#4e8c9e',
      mutedAccent: '#838d91',
      restoredAccent: '#7ef2e6',
      fogMuted: '#899399',
      fogRestored: '#bcefeb',
      skyTint: '#84d2e6',
      landmarkColor: '#6be8dc',
    },
    restorationDescription: 'Frosted mineral columns clarify into opal and aquamarine prisms, orbiting chime-shards awaken, and sparkling Lydian harmonics shimmer.',
  },
  sound_core: {
    id: 'sound_core',
    order: 6,
    name: 'The Sound Core',
    emotion: 'harmony',
    emotionLabel: 'Harmony',
    modeId: 'harmony',
    signatureMelodyId: 'melody_harmony',
    center: { x: 0, z: 20 },
    radius: 95,
    waystonePos: { x: 0, z: -48 },
    landmarkName: 'The Gyro-Astrolabe Sanctuary',
    landmarkDescription: 'Massive concentric brass-and-light rings suspended above the central basin, visible as a compass from every land.',
    weather: 'harmonic_glow',
    unlockRule: 'requires_outer_five',
    palette: {
      mutedGround: '#595d66',
      restoredGround: '#7a8856',
      mutedAccent: '#7b808c',
      restoredAccent: '#ffd97d',
      fogMuted: '#7e838f',
      fogRestored: '#f2e3b6',
      skyTint: '#b5d6d6',
      landmarkColor: '#ffd166',
    },
    restorationDescription: 'All five regional conduits weave golden light into the Gyro-Astrolabe rings, awakening the full-world Harmonic Chorus and unsealing the far horizons.',
  },
  amber_dunes: {
    id: 'amber_dunes',
    order: 7,
    name: 'The Amber Dunes',
    emotion: 'longing',
    emotionLabel: 'Longing',
    modeId: 'phrygian',
    signatureMelodyId: 'melody_longing',
    center: { x: 350, z: -45 },
    radius: 115,
    waystonePos: { x: 305, z: -40 },
    landmarkName: 'The Sunken Hourglass Obelisk',
    landmarkDescription: 'A tilted obsidian-and-amber sundial monument rising out of rippled saffron dunes beyond the eastern mirage gate.',
    weather: 'sand_shimmer',
    unlockRule: 'requires_sound_core',
    palette: {
      mutedGround: '#786e60',
      restoredGround: '#cf9146',
      mutedAccent: '#918677',
      restoredAccent: '#ffbe5c',
      fogMuted: '#998e7e',
      fogRestored: '#f0cfa1',
      skyTint: '#e3b276',
      landmarkColor: '#e89c38',
    },
    restorationDescription: 'Bleached dust deepens to burnished saffron and oasis turquoise, buried wind-harps spin in the breeze, and Phrygian desert strings sing of memory.',
  },
  astral_observatory: {
    id: 'astral_observatory',
    order: 8,
    name: 'The Astral Observatory',
    emotion: 'serenity',
    emotionLabel: 'Serenity',
    modeId: 'harmonic_minor',
    signatureMelodyId: 'melody_serenity',
    center: { x: 130, z: 350 },
    radius: 110,
    waystonePos: { x: 112, z: 302 },
    landmarkName: 'The Celestial Orrery Dome',
    landmarkDescription: 'An open-ribbed silver armillary dome crowning the northern starlit summit.',
    weather: 'starlight',
    unlockRule: 'requires_sound_core',
    palette: {
      mutedGround: '#4a5061',
      restoredGround: '#374d78',
      mutedAccent: '#697187',
      restoredAccent: '#b8d8ff',
      fogMuted: '#636b80',
      fogRestored: '#9bb8e8',
      skyTint: '#48639c',
      landmarkColor: '#a8cdfa',
    },
    restorationDescription: 'Tarnished silver arches gleam under living constellations, the great Orrery rotates in polyrhythmic poise, and Harmonic Minor star-chimes ring.',
  },
};

export interface RegionUnlockCheckInput {
  learnedMelodies: readonly string[];
  restoredConduits: readonly RegionId[];
  soundCoreCompleted: boolean;
}

export function isSoundCoreInnerUnlocked(input: RegionUnlockCheckInput): boolean {
  return OUTER_FIVE_REGIONS.every((regionId) => {
    const def = REGIONS[regionId];
    return (
      input.learnedMelodies.includes(def.signatureMelodyId) &&
      input.restoredConduits.includes(regionId)
    );
  });
}

export function isRegionUnlocked(regionId: RegionId, input: RegionUnlockCheckInput): boolean {
  const region = REGIONS[regionId];
  switch (region.unlockRule) {
    case 'open':
      return true;
    case 'requires_outer_five':
      return isSoundCoreInnerUnlocked(input);
    case 'requires_sound_core':
      return input.soundCoreCompleted;
  }
}

export function getMissingOuterRegionsForCore(input: RegionUnlockCheckInput): RegionId[] {
  return OUTER_FIVE_REGIONS.filter((regionId) => {
    const def = REGIONS[regionId];
    return (
      !input.learnedMelodies.includes(def.signatureMelodyId) ||
      !input.restoredConduits.includes(regionId)
    );
  });
}

export interface RegionRestorationInput {
  regionId: RegionId;
  attunedShrines: readonly RegionId[];
  restoredConduits: readonly RegionId[];
  resolvedSilences: readonly string[];
  regionSilenceIds: readonly string[];
  collectedMemories: readonly string[];
  regionMemoryIds: readonly string[];
  completedRegionQuestIds: readonly string[];
  regionQuestIds: readonly string[];
}

/**
 * Computes 0..100 integer restoration percentage for a single region.
 * Weights:
 * - Signature Shrine attuned: 25%
 * - Regional Conduit / Climax restored: 25%
 * - Regional Silence encounters resolved: 25%
 * - Regional Quests completed: 15%
 * - Regional Lore Memories found: 10%
 */
export function computeRegionRestorationPercent(input: RegionRestorationInput): number {
  let score = 0;

  if (input.attunedShrines.includes(input.regionId)) {
    score += 25;
  }
  if (input.restoredConduits.includes(input.regionId)) {
    score += 25;
  }

  if (input.regionSilenceIds.length === 0) {
    score += 25;
  } else {
    const done = input.regionSilenceIds.filter((id) => input.resolvedSilences.includes(id)).length;
    score += (done / input.regionSilenceIds.length) * 25;
  }

  if (input.regionQuestIds.length === 0) {
    score += 15;
  } else {
    const done = input.regionQuestIds.filter((id) => input.completedRegionQuestIds.includes(id)).length;
    score += (done / input.regionQuestIds.length) * 15;
  }

  if (input.regionMemoryIds.length === 0) {
    score += 10;
  } else {
    const done = input.regionMemoryIds.filter((id) => input.collectedMemories.includes(id)).length;
    score += (done / input.regionMemoryIds.length) * 10;
  }

  return Math.min(100, Math.round(score));
}
