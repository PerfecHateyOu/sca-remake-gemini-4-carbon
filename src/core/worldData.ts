import {
  ALL_REGION_IDS,
  REGIONS,
} from './regions';
import {
  EarTrialDef,
  LoreMemoryDef,
  NpcDef,
  RegionId,
  SilenceEncounterDef,
} from './types';

export const WORLD_HALF_EXTENT = 455;
export const WATER_LEVEL = -0.45;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function radialWeight(x: number, z: number, cx: number, cz: number, innerR: number, outerR: number): number {
  const d = Math.hypot(x - cx, z - cz);
  return 1 - smoothstep(innerR, outerR, d);
}

/**
 * Pure deterministic terrain heightfield shared identically by 3D mesh generation,
 * entity placement, collision physics, and 2D topographic map rendering.
 */
export function getTerrainHeight(x: number, z: number): number {
  // Gentle multi-octave rolling hills base
  let h =
    Math.sin(x * 0.014) * Math.cos(z * 0.014) * 2.1 +
    Math.sin((x + z) * 0.031) * 0.75 +
    Math.cos((x - z) * 0.052) * 0.35 +
    1.6;

  // 1. Whispering Grove: sheltered sunlit glade with raised Harp-Tree knoll
  const groveW = radialWeight(x, z, -135, -145, 25, 115);
  h = h * (1 - groveW * 0.55) + groveW * 2.2;
  const harpKnoll = radialWeight(x, z, -145, -162, 6, 32);
  h += harpKnoll * 3.2;

  // 2. Stillwater Lake: annular lagoon (r = 19..52) around dry central island & eastern causeway
  const lakeBasin =
    radialWeight(x, z, -235, 55, 40, 54) - radialWeight(x, z, -235, 55, 15, 22);
  h -= Math.max(0, lakeBasin) * 3.1;
  const lakeIsland = radialWeight(x, z, -235, 55, 12, 21);
  h = Math.max(h, lakeIsland * 2.6 + (1 - lakeIsland) * h);
  // Walkable stepping-stone causeway from (-165, 50) to (-235, 55)
  if (x >= -238 && x <= -162) {
    const bridgeZ = 55 - ((x + 235) / 70) * 5;
    const dz = Math.abs(z - bridgeZ);
    if (dz < 8.5) {
      const bridgeFactor = 1 - smoothstep(4.2, 8.5, dz);
      h = Math.max(h, 0.75 * bridgeFactor + h * (1 - bridgeFactor));
    }
  }

  // 3. Rain Hollow: sunken acoustic amphitheater ringed by protective canyon shoulders
  const hollowBowl = radialWeight(x, z, 155, -180, 34, 88);
  const hollowRim = radialWeight(x, z, 155, -180, 72, 122) - radialWeight(x, z, 155, -180, 48, 74);
  // Leave smooth northwest entrance gap toward Sound Core
  const entranceAngle = Math.atan2(z - -180, x - 155);
  const isEntranceGap = entranceAngle > 2.05 || entranceAngle < -2.75 ? 1 : 0;
  h = h * (1 - hollowBowl * 0.65) + hollowBowl * 1.4;
  if (!isEntranceGap) {
    h += Math.max(0, hollowRim) * 8.5;
  }

  // 4. Ember Peaks: elevated volcanic mesa with broad walkable southern ramp
  const peaksPlateau = radialWeight(x, z, -115, 250, 38, 118);
  h += peaksPlateau * 13.5;
  const forgeSummit = radialWeight(x, z, -115, 268, 10, 34);
  h += forgeSummit * 4.8;

  // 5. Crystal Spires: tiered mineral plateau
  const crystalPlateau = radialWeight(x, z, 225, 125, 36, 112);
  h += crystalPlateau * 8.5;
  const prismApex = radialWeight(x, z, 238, 134, 8, 28);
  h += prismApex * 3.8;

  // 6. The Sound Core: elevated central sanctuary encircled by shallow harmonic moat + south bridge
  const coreMoat = radialWeight(x, z, 0, 20, 44, 72) - radialWeight(x, z, 0, 20, 32, 44);
  const isSouthBridge = Math.abs(x) < 11 && z < 20 && z > -78;
  if (!isSouthBridge) {
    h -= Math.max(0, coreMoat) * 1.8;
  }
  const coreDais = radialWeight(x, z, 0, 20, 24, 42);
  h = h * (1 - coreDais) + coreDais * 6.8;
  if (isSouthBridge && z >= -68 && z <= 20) {
    const t = smoothstep(-68, -14, z);
    const bridgeH = 2.2 + t * 4.6;
    const edgeW = 1 - smoothstep(6.5, 11, Math.abs(x));
    h = Math.max(h, bridgeH * edgeW + h * (1 - edgeW));
  }

  // 7. The Amber Dunes: rolling wind-sculpted desert sand waves
  const dunesW = radialWeight(x, z, 350, -45, 45, 118);
  const sandWave = Math.sin(x * 0.055 + z * 0.03) * 2.4 + 3.2;
  h = h * (1 - dunesW * 0.5) + dunesW * sandWave;

  // 8. The Astral Observatory: high northern starlit summit plateau with southwest approach ramp
  const astralPlateau = radialWeight(x, z, 130, 350, 36, 108);
  h += astralPlateau * 16.5;

  // Gentle outer world rim rise near boundary so the horizon feels naturally cradled
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > 405) {
    h += smoothstep(405, 455, edgeDist) * 18;
  }

  return Number(h.toFixed(3));
}

/**
 * Determines which of the 8 regions owns a given (x, z) world coordinate.
 */
export function getRegionAtPosition(x: number, z: number): RegionId {
  let bestRegion: RegionId = 'whispering_grove';
  let bestScore = Infinity;

  for (const id of ALL_REGION_IDS) {
    const reg = REGIONS[id];
    const dist = Math.hypot(x - reg.center.x, z - reg.center.z);
    const normalized = dist / reg.radius;
    if (normalized < bestScore) {
      bestScore = normalized;
      bestRegion = id;
    }
  }
  return bestRegion;
}

export interface ShrinePlacement {
  regionId: RegionId;
  name: string;
  position: { x: number; z: number };
  conduitPosition: { x: number; z: number };
  conduitName: string;
}

export const REGIONAL_SHRINES: Record<RegionId, ShrinePlacement> = {
  whispering_grove: {
    regionId: 'whispering_grove',
    name: 'Shrine of Sunlit Buds',
    position: { x: -124, z: -154 },
    conduitPosition: { x: -145, z: -162 },
    conduitName: 'Canopy Harp-Tree Conduit',
  },
  stillwater_lake: {
    regionId: 'stillwater_lake',
    name: 'Lotus Mirror Shrine',
    position: { x: -175, z: 62 },
    conduitPosition: { x: -235, z: 55 },
    conduitName: 'Bell-Glass Pavilion Conduit',
  },
  rain_hollow: {
    regionId: 'rain_hollow',
    name: 'Rain-Lily Shrine',
    position: { x: 136, z: -168 },
    conduitPosition: { x: 162, z: -188 },
    conduitName: 'Weeping Aqueduct Conduit',
  },
  ember_peaks: {
    regionId: 'ember_peaks',
    name: 'Hearth-Ember Shrine',
    position: { x: -102, z: 226 },
    conduitPosition: { x: -115, z: 268 },
    conduitName: 'Great Beacon Conduit',
  },
  crystal_spires: {
    regionId: 'crystal_spires',
    name: 'Refraction Shrine',
    position: { x: 204, z: 116 },
    conduitPosition: { x: 238, z: 134 },
    conduitName: 'Grand Prism Conduit',
  },
  sound_core: {
    regionId: 'sound_core',
    name: 'Altar of Whole Harmony',
    position: { x: 0, z: 8 },
    conduitPosition: { x: 0, z: 20 },
    conduitName: 'The Central Sound Core Heart',
  },
  amber_dunes: {
    regionId: 'amber_dunes',
    name: 'Shrine of Shifting Glass',
    position: { x: 326, z: -54 },
    conduitPosition: { x: 356, z: -42 },
    conduitName: 'Sunken Hourglass Conduit',
  },
  astral_observatory: {
    regionId: 'astral_observatory',
    name: 'Zenith Starlight Shrine',
    position: { x: 118, z: 332 },
    conduitPosition: { x: 134, z: 356 },
    conduitName: 'Celestial Orrery Conduit',
  },
};

export const WORLD_NPCS: readonly NpcDef[] = [
  // 1. Whispering Grove
  {
    id: 'npc_lina',
    name: 'Lina the Loom-Weaver',
    role: 'Keeper of the Grove Loom',
    regionId: 'whispering_grove',
    position: { x: -112, z: -136 },
    cloakColor: '#4d9e5f',
    accentColor: '#f5c249',
    voicePitchHz: 392.0,
    voiceTimbre: 'woodwind',
    initialGlyph: '🌱 ?',
    restoredGlyph: '☀️ ♪',
    idleCaption: 'Lina touches her silent wind-loom and gestures warmly toward the Canopy Harp-Tree, waiting for a joyful greeting.',
    restoredCaption: 'Lina’s wind-loom hums in Major thirds! She waves toward the northern and eastern trails.',
    expectedEmotion: 'joy',
    questId: 'mq_symphony',
    wrongEmotionHints: {
      calm: 'Lina folds her hands gently—stillness is lovely, yet the sleeping sun-buds long for bright Joy to wake!',
      sorrow: 'Lina offers a sympathetic smile—no tears are needed here in the sunlit clearing, only a joyful hello.',
    },
    defaultGentleHint: 'Lina tilts her head toward the golden sun-buds—try singing Whispering Grove’s Joy melody!',
    rightEmotionCaption: 'Lina’s eyes light up! She strums a bright Major chord on her loom, awakening the Grove path.',
    greetingNotes: [1, 3, 5],
  },
  {
    id: 'npc_pip',
    name: 'Pip the Seed-Gatherer',
    role: 'Apprentice Botanist',
    regionId: 'whispering_grove',
    position: { x: -152, z: -132 },
    cloakColor: '#6ab04c',
    accentColor: '#ffeaa7',
    voicePitchHz: 523.25,
    voiceTimbre: 'marimba',
    initialGlyph: '🍃 !',
    restoredGlyph: '🌼 ♫',
    idleCaption: 'Pip points at wind-reed spools scattered around the mossy rocks and hops hopefully.',
    restoredCaption: 'Pip spins two reed spools like maracas as pollen motes dance overhead!',
    expectedEmotion: 'joy',
    questId: 'sq_grove_loom',
    wrongEmotionHints: {
      courage: 'Pip puffs out his chest playfully, then giggles—a cheerful greeting fits these tiny sprouts best!',
    },
    defaultGentleHint: 'Gather the 3 Wind-Reed Spools nearby, then sing Joy to celebrate with Pip!',
    rightEmotionCaption: 'Pip leaps in delight and hangs the reed spools so the whole glade chimes!',
    greetingNotes: [3, 5, 6],
  },

  // 2. Stillwater Lake
  {
    id: 'npc_oren',
    name: 'Oren the Reed-Ferryman',
    role: 'Guardian of the Mist Causeway',
    regionId: 'stillwater_lake',
    position: { x: -162, z: 50 },
    cloakColor: '#3b7d8c',
    accentColor: '#7ee8e2',
    voicePitchHz: 293.66,
    voiceTimbre: 'bell',
    initialGlyph: '〰️ 💧',
    restoredGlyph: '🪷 ♪',
    idleCaption: 'Oren grips his trembling oar at the water’s edge; restless ripples shake the submerged stepping-stones.',
    restoredCaption: 'Oren breathes in slow Dorian rhythm beside the mirror-calm causeway.',
    expectedEmotion: 'calm',
    questId: 'mq_symphony',
    wrongEmotionHints: {
      joy: 'Oren smiles faintly and motions softly downward—"Too bright for trembling water; the lake needs stillness first."',
      courage: 'Oren steadies his oar—"Bravery pushes hard, yet fighting the waves only stirs them further. Speak peace."',
      sorrow: 'Oren nods kindly—"Not grief, traveler—only anxious ripples longing for Calm."',
    },
    defaultGentleHint: 'Oren places a palm over his racing heart. Attune the Lotus Mirror Shrine and sing Calm to steady the water.',
    rightEmotionCaption: 'Oren exhales deeply. A jade lotus glyph blooms, and the Pavilion stepping-stones rise smoothly from the mist!',
    greetingNotes: [1, 2, 5],
  },
  {
    id: 'npc_suki',
    name: 'Suki the Lantern-Keeper',
    role: 'Tender of Drift-Lotuses',
    regionId: 'stillwater_lake',
    position: { x: -182, z: 82 },
    cloakColor: '#2c6975',
    accentColor: '#a8f0ec',
    voicePitchHz: 440.0,
    voiceTimbre: 'bell',
    initialGlyph: '🏮 ?',
    restoredGlyph: '🏮 ✨',
    idleCaption: 'Suki cradles an unlit water-lantern, gazing toward the silent mist pockets along the shore.',
    restoredCaption: 'Suki’s floating lanterns drift peacefully across the jade water.',
    expectedEmotion: 'calm',
    questId: 'sq_lake_lanterns',
    wrongEmotionHints: {
      wonder: 'Suki admires the sparkle, then gestures gently to the water—the nesting birds need quiet Calm.',
    },
    defaultGentleHint: 'Clear the shore hush and sing Calm to help Suki launch the drift-lanterns.',
    rightEmotionCaption: 'Suki sets the glowing lotus afloat; gentle bell-ripples answer across the cove!',
    greetingNotes: [5, 3, 2, 1],
  },

  // 3. Rain Hollow
  {
    id: 'npc_maren',
    name: 'Maren the Stonecarver',
    role: 'Keeper of the Weeping Arch',
    regionId: 'rain_hollow',
    position: { x: 148, z: -178 },
    cloakColor: '#48597a',
    accentColor: '#9cc2f5',
    voicePitchHz: 220.0,
    voiceTimbre: 'cello',
    initialGlyph: '💧 …',
    restoredGlyph: '🌧️ ♪',
    idleCaption: 'Maren kneels silently before an unfinished memorial chime, shoulders bowed beneath the silver rain.',
    restoredCaption: 'Maren’s memorial chime rings softly with every raindrop falling from the Weeping Aqueduct.',
    expectedEmotion: 'sorrow',
    questId: 'mq_symphony',
    wrongEmotionHints: {
      joy: 'Maren places a gentle hand over her heart—"Cheer feels too distant when a loss has not yet been heard."',
      calm: 'Maren gazes at the rain—"Quiet is kind, traveler, yet grief asks first to be witnessed, not hushed."',
      courage: 'Maren shakes her head softly—"I cannot march forward until I honor the voice that came before."',
    },
    defaultGentleHint: 'Maren touches the rain-wet stone. Listen at the Rain-Lily Shrine and share Sorrow so she is not alone.',
    rightEmotionCaption: 'Maren lifts her eyes with quiet gratitude, striking a warm bass tone that resonates the Weeping Aqueduct!',
    greetingNotes: [6, 5, 3],
  },
  {
    id: 'npc_nori',
    name: 'Nori of the East Terrace',
    role: 'Umbrella Maker',
    regionId: 'rain_hollow',
    position: { x: 174, z: -162 },
    cloakColor: '#5c6f94',
    accentColor: '#c7dcff',
    voicePitchHz: 329.63,
    voiceTimbre: 'cello',
    initialGlyph: '☂️ ↔',
    restoredGlyph: '☂️ ♥',
    idleCaption: 'Nori looks wistfully across the rain basin toward her brother’s terrace, holding half a duet.',
    restoredCaption: 'Nori hums the reunited umbrella duet across the canyon!',
    expectedEmotion: 'sorrow',
    questId: 'sq_hollow_duet',
    wrongEmotionHints: {
      joy: 'Nori lowers her umbrella shyly—"Before we can laugh again, help us admit how much the silence hurt."',
    },
    defaultGentleHint: 'Share Sorrow to bridge the silence between Nori and Bram, then celebrate their reunion!',
    rightEmotionCaption: 'Nori bows deeply and sings her half of the family duet across the wet stone!',
    greetingNotes: [3, 2, 1],
  },
  {
    id: 'npc_moss_strider',
    name: 'Shy Moss-Strider',
    role: 'Lost Reedland Creature',
    regionId: 'rain_hollow',
    position: { x: 46, z: -124 },
    cloakColor: '#558b6e',
    accentColor: '#a3e4d7',
    voicePitchHz: 349.23,
    voiceTimbre: 'woodwind',
    initialGlyph: '🦌 !',
    restoredGlyph: '🦌 💚',
    idleCaption: 'The long-legged Moss-Strider shivers under a dripping fern between the Hollow and the meadows.',
    restoredCaption: 'The Moss-Strider purrs like a low bassoon and nibbles glowing dew-ferns!',
    expectedEmotion: 'calm',
    questId: 'sq_moss_strider',
    wrongEmotionHints: {
      courage: 'The Moss-Strider startles slightly at the bold horn-interval—a gentle Calm lullaby will reassure it!',
      joy: 'Its ears perk up, though its knees still tremble—try soothing it with Stillwater’s Calm melody.',
    },
    defaultGentleHint: 'Approach gently and sing Calm ("Be still; you are safe here") to soothe the frightened creature.',
    rightEmotionCaption: 'The Moss-Strider folds its front legs peacefully and chimes a soft woodwind thank-you!',
    greetingNotes: [1, 3, 2],
  },

  // 4. Ember Peaks
  {
    id: 'npc_taro',
    name: 'Taro the Bridge-Keeper',
    role: 'Warden of the Wind-Braziers',
    regionId: 'ember_peaks',
    position: { x: -108, z: 238 },
    cloakColor: '#b35432',
    accentColor: '#ffb142',
    voicePitchHz: 196.0,
    voiceTimbre: 'reed',
    initialGlyph: '🔥 ?',
    restoredGlyph: '🔥 ▲',
    idleCaption: 'Taro looks up at the towering wind-swept Beacon Spire, hesitating before the cold brass brazier.',
    restoredCaption: 'Taro tends the roaring harmonic brazier as warm updrafts lift travelers skyward!',
    expectedEmotion: 'courage',
    questId: 'mq_symphony',
    wrongEmotionHints: {
      calm: 'Taro relaxes his shoulders—"Peaceful indeed, friend, yet stillness alone won’t carry us up the gale-ridge!"',
      sorrow: 'Taro pats his brass hammer kindly—"No need for sorrow—I only need the spark to take the climb!"',
      joy: 'Taro grins—"A fine greeting! Now sing something bold enough to wake the mountain forge!"',
    },
    defaultGentleHint: 'Learn Hearthfire Stride at the Hearth-Ember Shrine and sing Courage to rally Taro!',
    rightEmotionCaption: 'Taro stands tall and strikes the brass anvil! Warm thermal updrafts roar upward toward the Beacon Spire!',
    greetingNotes: [1, 4, 5],
  },
  {
    id: 'npc_rhea',
    name: 'Scout Rhea',
    role: 'High-Ridge Pathfinder',
    regionId: 'ember_peaks',
    position: { x: -138, z: 218 },
    cloakColor: '#c96a38',
    accentColor: '#ffd166',
    voicePitchHz: 293.66,
    voiceTimbre: 'reed',
    initialGlyph: '🪁 ?',
    restoredGlyph: '🪁 ↑',
    idleCaption: 'Rhea points her wind-staff toward the unlit ridge braziers overlooking the northern valley.',
    restoredCaption: 'Rhea salutes as golden ember-columns lift gliders over the cliffs!',
    expectedEmotion: 'courage',
    questId: 'sq_peaks_updrafts',
    wrongEmotionHints: {
      wonder: 'Rhea squints at the horizon—"Curious winds up here, yes—give them a fearless Courage call!"',
    },
    defaultGentleHint: 'Clear the ridge silence and sing Courage with Rhea to kindle the sky-path updrafts.',
    rightEmotionCaption: 'Rhea raises her staff and the ridge wind-columns flare with warm harmonic lift!',
    greetingNotes: [1, 5, 7],
  },

  // 5. Crystal Spires
  {
    id: 'npc_vesper',
    name: 'Vesper the Star-Child',
    role: 'Apprentice of Refractions',
    regionId: 'crystal_spires',
    position: { x: 216, z: 126 },
    cloakColor: '#3c8d9e',
    accentColor: '#8cf7eb',
    voicePitchHz: 523.25,
    voiceTimbre: 'bell',
    initialGlyph: '✦ ?',
    restoredGlyph: '✦ ♫',
    idleCaption: 'Vesper peers into a frosted floating quartz prism, tapping gently and wondering how light hides inside.',
    restoredCaption: 'Vesper dances beneath rainbow refractions streaming from the Grand Prism Monolith!',
    expectedEmotion: 'wonder',
    questId: 'mq_symphony',
    wrongEmotionHints: {
      courage: 'Vesper giggles and covers the crystal—"Force can’t open a prism! You have to ask it with curiosity."',
      sorrow: 'Vesper tilts their head—"The crystal isn’t sad—it’s waiting for someone to marvel at its secret!"',
      calm: 'Vesper whispers—"It’s already fast asleep! Sing Lydian Wonder to make its facets sparkle!"',
    },
    defaultGentleHint: 'Attune the Refraction Shrine and sing Wonder ("Look closely—what magic is hidden here?") to Vesper.',
    rightEmotionCaption: 'Vesper gasps in awe as the quartz facets clear into aquamarine glass, bridging the Grand Prism!',
    greetingNotes: [1, 4, 5, 7],
  },
  {
    id: 'npc_orin',
    name: 'Lapidary Orin',
    role: 'Acoustic Crystal Tuner',
    regionId: 'crystal_spires',
    position: { x: 194, z: 144 },
    cloakColor: '#487eb0',
    accentColor: '#a8fff6',
    voicePitchHz: 349.23,
    voiceTimbre: 'bell',
    initialGlyph: '💎 ?',
    restoredGlyph: '💎 ✨',
    idleCaption: 'Orin adjusts brass calipers beside misaligned acoustic prisms on the upper terrace.',
    restoredCaption: 'Orin’s aligned prisms cast a shimmering harmonic beam across the plateau!',
    expectedEmotion: 'wonder',
    questId: 'sq_crystal_prisms',
    wrongEmotionHints: {
      joy: 'Orin bows politely—"Bright indeed! Yet only the raised fourth of Wonder bends these crystal angles."',
    },
    defaultGentleHint: 'Resolve the prism silence nearby, then play Wonder with Orin to align the star-beam.',
    rightEmotionCaption: 'Orin’s tuning fork rings in pure Lydian consonance as the hidden prism beam locks into place!',
    greetingNotes: [1, 3, 4, 5],
  },

  // 6. Crossroads / Sound Core Outer Ring
  {
    id: 'npc_solen',
    name: 'Solen the Wandering Lutist',
    role: 'Collector of Personal Songs',
    regionId: 'sound_core',
    position: { x: -24, z: -64 },
    cloakColor: '#8c7848',
    accentColor: '#ffe082',
    voicePitchHz: 261.63,
    voiceTimbre: 'marimba',
    initialGlyph: '🎼 +',
    restoredGlyph: '🎼 ★',
    idleCaption: 'Solen cradles a fretless gourd-lute by the Core Causeway, inviting you to compose a phrase that is uniquely yours.',
    restoredCaption: 'Solen strums your custom traveler melody softly for passersby at the Crossroads!',
    questId: 'sq_compose_own',
    wrongEmotionHints: {},
    defaultGentleHint: 'Open the Compose Studio (C), save your own 4–8 note melody, and play it near Solen!',
    rightEmotionCaption: 'Solen closes his eyes, repeats your original melody’s cadence in warm harmony, and bows deeply!',
    greetingNotes: [1, 5, 3, 5],
  },
  {
    id: 'npc_fenn',
    name: 'Fenn the Instrument-Maker',
    role: 'Master Luthier',
    regionId: 'sound_core',
    position: { x: 26, z: -62 },
    cloakColor: '#6d7856',
    accentColor: '#d4f5a2',
    voicePitchHz: 246.94,
    voiceTimbre: 'marimba',
    initialGlyph: '🪕 ?',
    restoredGlyph: '🪕 ✨',
    idleCaption: 'Fenn polishes a silver harp frame at the Crossroads camp, listening for voices gathered from three different lands.',
    restoredCaption: 'Fenn’s workshop rings with newly strung quartz and cedar instruments!',
    expectedEmotion: 'joy',
    questId: 'sq_fenn_voices',
    wrongEmotionHints: {},
    defaultGentleHint: 'Learn at least three regional melodies across the world, then share any song with Master Fenn!',
    rightEmotionCaption: 'Fenn’s eyes gleam as he strings a resonant Crystal Harp frame in tribute to your travels!',
    greetingNotes: [1, 3, 5, 7],
  },

  // 7. The Amber Dunes (Post-Core)
  {
    id: 'npc_kael',
    name: 'Kael the Sand-Archivist',
    role: 'Keeper of the Sunken Caravan',
    regionId: 'amber_dunes',
    position: { x: 338, z: -42 },
    cloakColor: '#c48337',
    accentColor: '#ffd27d',
    voicePitchHz: 329.63,
    voiceTimbre: 'reed',
    initialGlyph: '⏳ …',
    restoredGlyph: '⏳ ☀',
    idleCaption: 'Kael traces weathered glyphs on the Sunken Hourglass Stele, longing to bridge the years since his caravan parted.',
    restoredCaption: 'Kael smiles peacefully as golden wind-harps spin memory-songs across the saffron dunes.',
    expectedEmotion: 'longing',
    questId: 'mq_epilogue',
    wrongEmotionHints: {
      sorrow: 'Kael touches the warm amber stone—"Not pure grief, traveler—it is tender memory that still reaches across time."',
      joy: 'Kael nods warmly—"Gladness will come, once we whisper that those who walked here are still remembered."',
    },
    defaultGentleHint: 'Attune the Shrine of Shifting Glass and sing Longing ("I remember you.") with Kael.',
    rightEmotionCaption: 'Kael presses his palm to his chest as Phrygian wind-harps rise out of the dunes, singing "I remember you."',
    greetingNotes: [1, 2, 4, 5],
  },
  {
    id: 'npc_zahra',
    name: 'Zahra the Mirage-Watcher',
    role: 'Oasis Wind-Harpist',
    regionId: 'amber_dunes',
    position: { x: 368, z: -68 },
    cloakColor: '#b56e2b',
    accentColor: '#7ef2d4',
    voicePitchHz: 392.0,
    voiceTimbre: 'reed',
    initialGlyph: '🏜️ ?',
    restoredGlyph: '🏜️ ♫',
    idleCaption: 'Zahra listens beside half-buried glass wind-sails near the eastern oasis.',
    restoredCaption: 'Zahra’s oasis wind-harps shimmer with amber memory-ribbons!',
    expectedEmotion: 'longing',
    questId: 'sq_dunes_caravan',
    wrongEmotionHints: {},
    defaultGentleHint: 'Clear the oasis silence and sing Longing ("I remember you.") to wake Zahra’s ancestral stele.',
    rightEmotionCaption: 'Golden silhouettes of the ancient caravan shimmer momentarily in the sunlit dust as Zahra chimes back!',
    greetingNotes: [5, 4, 2, 1],
  },

  // 8. The Astral Observatory (Post-Core)
  {
    id: 'npc_lyra',
    name: 'Astronomer Lyra',
    role: 'Watcher of the Celestial Orrery',
    regionId: 'astral_observatory',
    position: { x: 126, z: 344 },
    cloakColor: '#364f80',
    accentColor: '#c2deff',
    voicePitchHz: 261.63,
    voiceTimbre: 'bell',
    initialGlyph: '🌙 …',
    restoredGlyph: '🌌 ★',
    idleCaption: 'Lyra gazes upward beneath the still silver ribs of the Celestial Orrery, waiting for a song as vast and peaceful as starlight.',
    restoredCaption: 'Lyra’s Orrery rotates gently overhead, linking every region’s light under one shared sky.',
    expectedEmotion: 'serenity',
    questId: 'mq_epilogue',
    wrongEmotionHints: {
      wonder: 'Lyra smiles at the stars—"Curiosity brought us up the mountain; now Serenity lets us rest inside the whole."',
      longing: 'Lyra gestures across the valley below—"Across every distance, look up—we already share one canopy."',
    },
    defaultGentleHint: 'Attune the Zenith Starlight Shrine and sing Serenity ("We are part of the same sky.") with Lyra.',
    rightEmotionCaption: 'Lyra raises her silver astrolabe! Starlight beams link the Orrery to the Sound Core below in tranquil Harmonic Minor!',
    greetingNotes: [1, 3, 5, 7],
  },
  {
    id: 'npc_elian',
    name: 'Star-Scribe Elian',
    role: 'Cartographer of Constellations',
    regionId: 'astral_observatory',
    position: { x: 148, z: 332 },
    cloakColor: '#486299',
    accentColor: '#e0eeff',
    voicePitchHz: 440.0,
    voiceTimbre: 'bell',
    initialGlyph: '🔭 ?',
    restoredGlyph: '🔭 ✦',
    idleCaption: 'Elian tends two silver armillary mirrors awaiting alignment with the stars.',
    restoredCaption: 'Elian charts glowing harmonic constellations stretching across the summit dome!',
    expectedEmotion: 'serenity',
    questId: 'sq_astral_mirrors',
    wrongEmotionHints: {},
    defaultGentleHint: 'Resolve the summit silence and sing Serenity to lock Elian’s constellation mirrors.',
    rightEmotionCaption: 'Silver light bridges both armillary mirrors, projecting constellations across the night terrace!',
    greetingNotes: [5, 6, 7, 5],
  },
];

export const SILENCE_ENCOUNTERS: readonly SilenceEncounterDef[] = [
  // Whispering Grove (2)
  {
    id: 'sil_grove_brook',
    regionId: 'whispering_grove',
    name: 'Cradle Brook Hush',
    kind: 'echo_listen',
    position: { x: -96, z: -124 },
    notes: [1, 3, 5],
    xpReward: 45,
    hintCaption: 'Listen to the three muffled chime-ripples inside the brook hush, then echo them on your stones.',
  },
  {
    id: 'sil_grove_canopy',
    regionId: 'whispering_grove',
    name: 'Sun-Root Mend',
    kind: 'harmony_mend',
    position: { x: -158, z: -152 },
    notes: [1, 2, 3, 5],
    shardOffsets: [
      { x: -12, z: -9 },
      { x: 13, z: -7 },
      { x: 4, z: 14 },
    ],
    xpReward: 65,
    hintCaption: 'Gather the 3 scattered Dew-Chimes around the roots to mend the wind-harp, then play its waking phrase.',
  },

  // Stillwater Lake (2)
  {
    id: 'sil_lake_pier',
    regionId: 'stillwater_lake',
    name: 'Mist-Pier Triad',
    kind: 'triad_position',
    position: { x: -174, z: 30 },
    notes: [1, 3, 5],
    triadOffsets: [
      { x: -10, z: -6, stone: 1 },
      { x: 11, z: -5, stone: 3 },
      { x: 1, z: 11, stone: 5 },
    ],
    xpReward: 70,
    hintCaption: 'Step into each glowing water-ring in turn and strike the stone humming at that spot.',
  },
  {
    id: 'sil_lake_cove',
    regionId: 'stillwater_lake',
    name: 'Trembling Reed Wisp',
    kind: 'heart_wisp',
    position: { x: -186, z: 88 },
    notes: [1, 2, 3, 5, 6, 5],
    requiredEmotion: 'calm',
    xpReward: 70,
    hintCaption: 'Approach gently without sprinting and sing Calm ("Be still; you are safe here.") to comfort the shy wisp.',
  },

  // Rain Hollow (2)
  {
    id: 'sil_hollow_basin',
    regionId: 'rain_hollow',
    name: 'Raindrop Echo Sphere',
    kind: 'echo_listen',
    position: { x: 134, z: -188 },
    notes: [6, 5, 3, 2, 1],
    xpReward: 75,
    hintCaption: 'Listen closely through the silver rain and echo the descending five-note sigh.',
  },
  {
    id: 'sil_hollow_bridge',
    regionId: 'rain_hollow',
    name: 'Broken Chime-Arch',
    kind: 'harmony_mend',
    position: { x: 174, z: -174 },
    notes: [3, 5, 6, 5, 3],
    shardOffsets: [
      { x: -11, z: 8 },
      { x: 10, z: 9 },
      { x: 0, z: -12 },
    ],
    xpReward: 80,
    hintCaption: 'Collect the 3 fallen Silver Bells around the amphitheater, then sing the arch back to resonance.',
  },

  // Ember Peaks (2)
  {
    id: 'sil_peaks_switchback',
    regionId: 'ember_peaks',
    name: 'Ash-Gale Triad',
    kind: 'triad_position',
    position: { x: -128, z: 212 },
    notes: [1, 4, 5],
    triadOffsets: [
      { x: -11, z: -8, stone: 1 },
      { x: 12, z: -4, stone: 4 },
      { x: -1, z: 12, stone: 5 },
    ],
    xpReward: 80,
    hintCaption: 'Stand inside each brass wind-ring on the ridge and strike its matching stone against the gale.',
  },
  {
    id: 'sil_peaks_summit',
    regionId: 'ember_peaks',
    name: 'Faltering Spark Wisp',
    kind: 'heart_wisp',
    position: { x: -96, z: 256 },
    notes: [1, 4, 5, 7, 5, 4, 5],
    requiredEmotion: 'courage',
    xpReward: 85,
    hintCaption: 'A tiny ember-spirit cowers from the high wind. Sing Courage to help it shine brightly again!',
  },

  // Crystal Spires (2)
  {
    id: 'sil_crystal_terrace',
    regionId: 'crystal_spires',
    name: 'Opaque Quartz Pocket',
    kind: 'echo_listen',
    position: { x: 192, z: 136 },
    notes: [1, 3, 4, 5, 7],
    xpReward: 80,
    hintCaption: 'Listen for the bright Lydian #4 interval trapped inside the frosted crystal and echo it back.',
  },
  {
    id: 'sil_crystal_spire',
    regionId: 'crystal_spires',
    name: 'Shattered Harmonic Lens',
    kind: 'harmony_mend',
    position: { x: 234, z: 112 },
    notes: [1, 4, 5, 4, 7, 5],
    shardOffsets: [
      { x: -12, z: -6 },
      { x: 11, z: -9 },
      { x: 5, z: 12 },
    ],
    xpReward: 85,
    hintCaption: 'Gather the 3 Prism Facets nearby to restore the lens, then play its shimmering chord.',
  },

  // Sound Core Outer Meadow (1)
  {
    id: 'sil_core_crossroads',
    regionId: 'sound_core',
    name: 'Crossroads Concord Triad',
    kind: 'triad_position',
    position: { x: 0, z: -84 },
    notes: [1, 3, 5],
    triadOffsets: [
      { x: -12, z: -6, stone: 1 },
      { x: 12, z: -6, stone: 3 },
      { x: 0, z: 12, stone: 5 },
    ],
    xpReward: 75,
    hintCaption: 'Walk each point of the Crossroads triangle and sound the root, third, and fifth in turn.',
  },

  // Amber Dunes — Post-Core (2)
  {
    id: 'sil_dunes_oasis',
    regionId: 'amber_dunes',
    name: 'Buried Wind-Harp Triad',
    kind: 'triad_position',
    position: { x: 362, z: -62 },
    notes: [1, 2, 5],
    triadOffsets: [
      { x: -11, z: -7, stone: 1 },
      { x: 12, z: -5, stone: 2 },
      { x: 0, z: 12, stone: 5 },
    ],
    xpReward: 95,
    hintCaption: 'Stand at each sandstone pillar in the oasis and play the Phrygian intervals to lift the sand.',
  },
  {
    id: 'sil_dunes_mirage',
    regionId: 'amber_dunes',
    name: 'Wandering Mirage Wisp',
    kind: 'heart_wisp',
    position: { x: 336, z: -22 },
    notes: [1, 2, 4, 5, 2, 1],
    requiredEmotion: 'longing',
    xpReward: 95,
    hintCaption: 'Approach softly across the dune crest and sing Longing ("I remember you.") so the mirage feels remembered.',
  },

  // Astral Observatory — Post-Core (2)
  {
    id: 'sil_astral_stairs',
    regionId: 'astral_observatory',
    name: 'Eclipsed Star-Bell',
    kind: 'echo_listen',
    position: { x: 144, z: 326 },
    notes: [1, 3, 5, 6, 7, 5],
    xpReward: 100,
    hintCaption: 'Listen to the celestial Harmonic Minor cadence beneath the dome and echo every star-tone.',
  },
  {
    id: 'sil_astral_zenith',
    regionId: 'astral_observatory',
    name: 'Night-Sky Wisp',
    kind: 'heart_wisp',
    position: { x: 114, z: 356 },
    notes: [1, 3, 5, 6, 7, 5],
    requiredEmotion: 'serenity',
    xpReward: 100,
    hintCaption: 'Approach with calm steps and sing Serenity ("We are part of the same sky.") beneath the stars.',
  },
];

export const LORE_MEMORIES: readonly LoreMemoryDef[] = [
  {
    id: 'mem_grove_1',
    regionId: 'whispering_grove',
    title: 'Memory I: Before Spoken Words',
    position: { x: -168, z: -138 },
    excerpt: 'Long ago, travellers from eight valleys met beneath the Harp-Tree. Though none shared a tongue, seven resonant stones let any heart say "Welcome."',
    xpReward: 40,
  },
  {
    id: 'mem_grove_2',
    regionId: 'whispering_grove',
    title: 'Memory II: The First Unheard Note',
    position: { x: -116, z: -176 },
    excerpt: 'The Great Hush did not arrive as a storm. It began the day people hurried past one another too quickly to finish listening to a greeting.',
    xpReward: 40,
  },
  {
    id: 'mem_lake_1',
    regionId: 'stillwater_lake',
    title: 'Memory III: Lessons of Dorian Water',
    position: { x: -242, z: 60 },
    excerpt: 'Ferrymen tuned the Bell-Glass Pavilion to Dorian mode—neither purely bright nor purely dark, like water holding both sky and shadow in balance.',
    xpReward: 40,
  },
  {
    id: 'mem_lake_2',
    regionId: 'stillwater_lake',
    title: 'Memory IV: Why Ripples Tremble',
    position: { x: -180, z: 20 },
    excerpt: 'When fear entered the valleys, people shouted louder hoping to be understood. Only those who sang softly saw the water grow clear again.',
    xpReward: 40,
  },
  {
    id: 'mem_hollow_1',
    regionId: 'rain_hollow',
    title: 'Memory V: The Gift of Minor Mode',
    position: { x: 176, z: -196 },
    excerpt: 'Some once asked why the Sound Core kept Sorrow among its chords. The stonecarvers answered: "A world that forbids tears forgets how to comfort."',
    xpReward: 45,
  },
  {
    id: 'mem_hollow_2',
    regionId: 'rain_hollow',
    title: 'Memory VI: Echoes Under the Viaduct',
    position: { x: 126, z: -158 },
    excerpt: 'Rain Hollow was carved so two strangers standing twenty paces apart could share a quiet lament without ever needing to explain why.',
    xpReward: 45,
  },
  {
    id: 'mem_peaks_1',
    regionId: 'ember_peaks',
    title: 'Memory VII: Courage Is Not Noise',
    position: { x: -136, z: 266 },
    excerpt: 'On Ember Peaks, bravery was never measured by blades. It was the willingness to kindle a beacon for travellers you might never meet.',
    xpReward: 45,
  },
  {
    id: 'mem_peaks_2',
    regionId: 'ember_peaks',
    title: 'Memory VIII: The Warm Updrafts',
    position: { x: -86, z: 234 },
    excerpt: 'When Mixolydian horns rang from the Forge-Spire, even rising warm air learned rhythm—lifting cloaked messengers effortlessly between ridges.',
    xpReward: 45,
  },
  {
    id: 'mem_crystal_1',
    regionId: 'crystal_spires',
    title: 'Memory IX: The Raised Fourth',
    position: { x: 248, z: 144 },
    excerpt: 'Children in Crystal Spires loved the fourth stone tuned a half-step skyward. It sounded like a question that delighted in not knowing everything yet.',
    xpReward: 45,
  },
  {
    id: 'mem_crystal_2',
    regionId: 'crystal_spires',
    title: 'Memory X: Light Frozen Into Quartz',
    position: { x: 204, z: 96 },
    excerpt: 'When the Hush fell, unasked questions crystallized into frosted stone, waiting patiently for curiosity to thaw them into rainbows.',
    xpReward: 45,
  },
  {
    id: 'mem_core_1',
    regionId: 'sound_core',
    title: 'Memory XI: Why the Core Slept',
    position: { x: -34, z: -38 },
    excerpt: 'The Sound Core never broke. Its five guardians drew inward to protect the world’s songs until one listener could hold Joy and Sorrow together.',
    xpReward: 50,
  },
  {
    id: 'mem_core_2',
    regionId: 'sound_core',
    title: 'Memory XII: Echo’s Origin',
    position: { x: 34, z: -38 },
    excerpt: 'Before going quiet, the Core spun its last waking overtone into a small lantern-spirit named Echo, promising: "Find someone gentle enough to listen."',
    xpReward: 50,
  },
  {
    id: 'mem_dunes_1',
    regionId: 'amber_dunes',
    title: 'Memory XIII: Songs Across Distance',
    position: { x: 374, z: -32 },
    excerpt: 'Desert caravans tuned glass harps to Phrygian half-steps so wind blowing west to the Core would carry three words: "I remember you."',
    xpReward: 55,
  },
  {
    id: 'mem_dunes_2',
    regionId: 'amber_dunes',
    title: 'Memory XIV: Amber Preserves Warmth',
    position: { x: 318, z: -76 },
    excerpt: 'Longing is the bridge between Joy and Sorrow—proof that distance cannot erase those who shaped our song.',
    xpReward: 55,
  },
  {
    id: 'mem_astral_1',
    regionId: 'astral_observatory',
    title: 'Memory XV: Harmonic Minor Stars',
    position: { x: 152, z: 364 },
    excerpt: 'High above cloud and dune, astronomers heard the seventh degree rise toward the tonic like dusk resolving quietly into starlight.',
    xpReward: 60,
  },
  {
    id: 'mem_astral_2',
    regionId: 'astral_observatory',
    title: 'Memory XVI: One Shared Canopy',
    position: { x: 108, z: 342 },
    excerpt: '"Different modes, different valleys, different hearts—yet every note vibrates the same air, and we are part of the same sky."',
    xpReward: 60,
  },
];

export const OPTIONAL_EAR_TRIALS: readonly EarTrialDef[] = [
  {
    id: 'trial_grove',
    regionId: 'whispering_grove',
    title: 'Optional Ear-Training Trial: Sunbeam Intervals',
    position: { x: -134, z: -112 },
    modeId: 'major',
    notes: [1, 3, 2, 5, 1],
    xpReward: 60,
    description: 'Optional listening practice: stone flashes are hidden during playback, while contour hints and Guiding Light remain freely available.',
  },
  {
    id: 'trial_lake',
    regionId: 'stillwater_lake',
    title: 'Optional Ear-Training Trial: Dorian Reflections',
    position: { x: -172, z: 82 },
    modeId: 'dorian',
    notes: [1, 3, 5, 6, 5],
    xpReward: 65,
    description: 'Optional listening practice in Dorian mode. Never gates story progress or region restoration.',
  },
  {
    id: 'trial_hollow',
    regionId: 'rain_hollow',
    title: 'Optional Ear-Training Trial: Raindrop Cadence',
    position: { x: 120, z: -182 },
    modeId: 'minor',
    notes: [5, 3, 2, 3, 1],
    xpReward: 70,
    description: 'Optional listening practice in Natural Minor. Guiding Light and contour assists remain available anytime.',
  },
  {
    id: 'trial_peaks',
    regionId: 'ember_peaks',
    title: 'Optional Ear-Training Trial: Ridge Horn Call',
    position: { x: -84, z: 214 },
    modeId: 'mixolydian',
    notes: [1, 5, 4, 7, 5],
    xpReward: 75,
    description: 'Optional listening practice in Mixolydian mode.',
  },
  {
    id: 'trial_crystal',
    regionId: 'crystal_spires',
    title: 'Optional Ear-Training Trial: Prism Overtones',
    position: { x: 184, z: 102 },
    modeId: 'lydian',
    notes: [1, 4, 5, 7, 5, 1],
    xpReward: 80,
    description: 'Optional listening practice featuring Lydian’s raised fourth degree.',
  },
];

export interface ThermalUpdraftDef {
  id: string;
  regionId: RegionId;
  position: { x: number; z: number };
  radius: number;
  liftVelocity: number;
  requiresCourageOrRestore: boolean;
}

export const THERMAL_UPDRAFTS: readonly ThermalUpdraftDef[] = [
  {
    id: 'updraft_peaks_lower',
    regionId: 'ember_peaks',
    position: { x: -112, z: 204 },
    radius: 7.5,
    liftVelocity: 13.5,
    requiresCourageOrRestore: false,
  },
  {
    id: 'updraft_peaks_mid',
    regionId: 'ember_peaks',
    position: { x: -106, z: 242 },
    radius: 8.0,
    liftVelocity: 15.0,
    requiresCourageOrRestore: true,
  },
  {
    id: 'updraft_peaks_ridge',
    regionId: 'ember_peaks',
    position: { x: -136, z: 224 },
    radius: 7.5,
    liftVelocity: 14.5,
    requiresCourageOrRestore: true,
  },
  {
    id: 'updraft_crystal_overlook',
    regionId: 'crystal_spires',
    position: { x: 214, z: 104 },
    radius: 7.0,
    liftVelocity: 13.0,
    requiresCourageOrRestore: false,
  },
];
