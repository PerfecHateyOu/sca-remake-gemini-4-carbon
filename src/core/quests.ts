import { EmotionId, NpcDef, NpcEmotionalResponse, QuestDef } from './types';

export const CORE_REQUIRED_EMOTIONS: readonly EmotionId[] = [
  'joy',
  'calm',
  'sorrow',
  'courage',
  'wonder',
] as const;

export const QUEST_DEFINITIONS: readonly QuestDef[] = [
  // MAIN QUEST CHAIN
  {
    id: 'mq_symphony',
    title: 'The Symphony of Unspoken Hearts',
    category: 'main',
    regionId: 'sound_core',
    giverNpcId: 'npc_lina',
    summary:
      'Restore the emotional voices of the five outer lands—Whispering Grove, Stillwater Lake, Rain Hollow, Ember Peaks, and Crystal Spires—by learning their signature melodies, communicating with their keepers, and awakening each Regional Conduit so the Sound Core may sing again.',
    xpReward: 250,
    steps: [
      {
        id: 'step_grove_wake',
        description: 'Follow Echo in Whispering Grove, attune the Shrine of Sunlit Buds, and greet Lina with Joy.',
        regionId: 'whispering_grove',
        targetPosition: { x: -124, z: -154 },
      },
      {
        id: 'step_outer_five',
        description: 'Explore the five outer regions in any order: attune each Shrine, communicate the needed emotion to Oren (Calm), Maren (Sorrow), Taro (Courage), and Vesper (Wonder), and restore all 5 Regional Conduits.',
        regionId: 'sound_core',
        targetPosition: { x: 0, z: -48 },
      },
      {
        id: 'step_core_convergence',
        description: 'Enter the Sound Core Sanctuary, answer the Five Hush Aspects with every emotion learned along the way, and sing Harmony at the Central Heart.',
        regionId: 'sound_core',
        targetPosition: { x: 0, z: 20 },
      },
    ],
  },
  {
    id: 'mq_epilogue',
    title: 'Echoes Beyond the Horizon',
    category: 'main',
    regionId: 'astral_observatory',
    giverNpcId: 'npc_kael',
    summary:
      'With the Sound Core awakened, cross the parted Mirage Veil into the Amber Dunes and ascend the Starlight Stairway to the Astral Observatory to unite Longing and Serenity.',
    xpReward: 300,
    instrumentReward: 'starlight_reed',
    steps: [
      {
        id: 'step_dunes_epilogue',
        description: 'Journey east to the Amber Dunes, learn Longing ("I remember you."), share it with Kael, and restore the Sunken Hourglass Conduit.',
        regionId: 'amber_dunes',
        targetPosition: { x: 350, z: -45 },
      },
      {
        id: 'step_astral_epilogue',
        description: 'Ascend north to the Astral Observatory, learn Serenity ("We are part of the same sky."), sing with Astronomer Lyra, and restore the Celestial Orrery.',
        regionId: 'astral_observatory',
        targetPosition: { x: 130, z: 350 },
      },
    ],
  },

  // 10 SIDE QUESTS ACROSS ALL REGIONS (Requirement: >= 8)
  {
    id: 'sq_grove_loom',
    title: 'The Unfinished Lullaby-Loom',
    category: 'side',
    regionId: 'whispering_grove',
    giverNpcId: 'npc_pip',
    summary: 'Help apprentice Pip mend the Sun-Root wind-harp near the Canopy Harp-Tree and celebrate with Whispering Grove’s Joy melody.',
    xpReward: 85,
    steps: [
      {
        id: 'sq1_mend',
        description: 'Gather the 3 Dew-Chimes and mend the Sun-Root Silence in Whispering Grove.',
        regionId: 'whispering_grove',
        targetPosition: { x: -158, z: -152 },
      },
      {
        id: 'sq1_sing',
        description: 'Play Joy ("Hello, friend! Let us rejoice together!") for Pip.',
        regionId: 'whispering_grove',
        targetPosition: { x: -152, z: -132 },
      },
    ],
  },
  {
    id: 'sq_lake_lanterns',
    title: 'Lanterns on the Mist',
    category: 'side',
    regionId: 'stillwater_lake',
    giverNpcId: 'npc_suki',
    summary: 'Calm the Trembling Reed Wisp along the north cove of Stillwater Lake and sing Dorian Calm with Lantern-Keeper Suki.',
    xpReward: 90,
    steps: [
      {
        id: 'sq2_wisp',
        description: 'Approach gently and soothe the Trembling Reed Wisp on Stillwater Lake’s north shore.',
        regionId: 'stillwater_lake',
        targetPosition: { x: -186, z: 88 },
      },
      {
        id: 'sq2_suki',
        description: 'Sing Calm ("Be still; you are safe here.") to Suki to release the drift-lanterns.',
        regionId: 'stillwater_lake',
        targetPosition: { x: -182, z: 82 },
      },
    ],
  },
  {
    id: 'sq_hollow_duet',
    title: 'Duet for Two Umbrellas',
    category: 'side',
    regionId: 'rain_hollow',
    giverNpcId: 'npc_nori',
    summary: 'Mend the Broken Chime-Arch in Rain Hollow’s amphitheater and share Sorrow with Nori so her estranged duet rings across the canyon again.',
    xpReward: 95,
    steps: [
      {
        id: 'sq3_arch',
        description: 'Collect the 3 fallen Silver Bells and restore the Broken Chime-Arch in Rain Hollow.',
        regionId: 'rain_hollow',
        targetPosition: { x: 174, z: -174 },
      },
      {
        id: 'sq3_nori',
        description: 'Play Sorrow ("I hear your grief; you do not carry it alone.") for Nori.',
        regionId: 'rain_hollow',
        targetPosition: { x: 174, z: -162 },
      },
    ],
  },
  {
    id: 'sq_moss_strider',
    title: 'The Shy Moss-Strider',
    category: 'side',
    regionId: 'rain_hollow',
    giverNpcId: 'npc_moss_strider',
    summary: 'A lost Moss-Strider trembles beneath the ferns between Rain Hollow and the southern meadows. Approach gently and reassure it with Stillwater’s Calm melody.',
    xpReward: 85,
    steps: [
      {
        id: 'sq4_soothe',
        description: 'Find the Shy Moss-Strider on the border trail and play Calm to soothe its fear.',
        regionId: 'rain_hollow',
        targetPosition: { x: 46, z: -124 },
      },
    ],
  },
  {
    id: 'sq_peaks_updrafts',
    title: 'Kindling the Sky-Path',
    category: 'side',
    regionId: 'ember_peaks',
    giverNpcId: 'npc_rhea',
    summary: 'Clear the Ash-Gale Triad on Ember Peaks’ western switchback and rally Scout Rhea with Courage to ignite permanent ridge updrafts.',
    xpReward: 95,
    steps: [
      {
        id: 'sq5_triad',
        description: 'Resolve the Ash-Gale Triad positioning silence on Ember Peaks.',
        regionId: 'ember_peaks',
        targetPosition: { x: -128, z: 212 },
      },
      {
        id: 'sq5_rhea',
        description: 'Sing Courage ("Stand tall—let us press onward together!") with Scout Rhea.',
        regionId: 'ember_peaks',
        targetPosition: { x: -138, z: 218 },
      },
    ],
  },
  {
    id: 'sq_crystal_prisms',
    title: 'The Refracted Star-Map',
    category: 'side',
    regionId: 'crystal_spires',
    giverNpcId: 'npc_orin',
    summary: 'Restore the Shattered Harmonic Lens in Crystal Spires and sing Lydian Wonder with Lapidary Orin to align the terrace prism beam.',
    xpReward: 95,
    steps: [
      {
        id: 'sq6_lens',
        description: 'Gather the 3 Prism Facets and mend the Shattered Harmonic Lens.',
        regionId: 'crystal_spires',
        targetPosition: { x: 234, z: 112 },
      },
      {
        id: 'sq6_orin',
        description: 'Play Wonder ("Look closely—what magic is hidden here?") for Lapidary Orin.',
        regionId: 'crystal_spires',
        targetPosition: { x: 194, z: 144 },
      },
    ],
  },
  {
    id: 'sq_compose_own',
    title: 'A Song of Your Own',
    category: 'side',
    regionId: 'sound_core',
    giverNpcId: 'npc_solen',
    summary: 'Use the Compose Studio to record and save an original 4–8 note phrase with its own emotion and meaning, then perform it for Wandering Lutist Solen at the Crossroads.',
    xpReward: 110,
    steps: [
      {
        id: 'sq7_compose',
        description: 'Compose and save a custom 4–8 note melody in the Compose Studio, then play it for Solen.',
        regionId: 'sound_core',
        targetPosition: { x: -24, z: -64 },
      },
    ],
  },
  {
    id: 'sq_fenn_voices',
    title: 'Voices Gathered on the Wind',
    category: 'side',
    regionId: 'sound_core',
    giverNpcId: 'npc_fenn',
    summary: 'Learn at least three regional signature melodies across your travels and demonstrate one to Master Luthier Fenn at the Crossroads to receive his Crystal Harp.',
    xpReward: 100,
    instrumentReward: 'crystal_harp',
    steps: [
      {
        id: 'sq8_fenn',
        description: 'After learning at least 3 regional melodies, share a melody with Master Fenn at the Crossroads.',
        regionId: 'sound_core',
        targetPosition: { x: 26, z: -62 },
      },
    ],
  },
  {
    id: 'sq_dunes_caravan',
    title: 'Caravan of Glass Memories',
    category: 'side',
    regionId: 'amber_dunes',
    giverNpcId: 'npc_zahra',
    summary: 'Unbury the Wind-Harp Triad in the eastern oasis of the Amber Dunes and sing Longing ("I remember you.") with Mirage-Watcher Zahra.',
    xpReward: 120,
    steps: [
      {
        id: 'sq9_oasis',
        description: 'Resolve the Buried Wind-Harp Triad in the Amber Dunes oasis.',
        regionId: 'amber_dunes',
        targetPosition: { x: 362, z: -62 },
      },
      {
        id: 'sq9_zahra',
        description: 'Sing Longing ("I remember you.") to Mirage-Watcher Zahra.',
        regionId: 'amber_dunes',
        targetPosition: { x: 368, z: -68 },
      },
    ],
  },
  {
    id: 'sq_astral_mirrors',
    title: 'Constellation Chorus',
    category: 'side',
    regionId: 'astral_observatory',
    giverNpcId: 'npc_elian',
    summary: 'Clear the Eclipsed Star-Bell at the Astral Observatory and sing Serenity ("We are part of the same sky.") with Star-Scribe Elian to illuminate the constellation mirrors.',
    xpReward: 130,
    steps: [
      {
        id: 'sq10_bell',
        description: 'Echo and clear the Eclipsed Star-Bell on the Observatory terrace.',
        regionId: 'astral_observatory',
        targetPosition: { x: 144, z: 326 },
      },
      {
        id: 'sq10_elian',
        description: 'Sing Serenity ("We are part of the same sky.") with Star-Scribe Elian.',
        regionId: 'astral_observatory',
        targetPosition: { x: 148, z: 332 },
      },
    ],
  },
];

export function getQuestDef(questId: string): QuestDef {
  const q = QUEST_DEFINITIONS.find((item) => item.id === questId);
  if (!q) throw new Error(`Unknown quest id: ${questId}`);
  return q;
}

/**
 * Pure evaluator for how an NPC responds when the player plays an emotional melody (or custom melody).
 * Never punishes wrong choices—always returns a gentle, informative, characterful response!
 */
export function evaluateNpcMelodyCommunication(params: {
  npc: NpcDef;
  playedEmotion: EmotionId;
  isCustomMelody: boolean;
  learnedCount: number;
  alreadyCommunicated: boolean;
}): NpcEmotionalResponse {
  const { npc, playedEmotion, isCustomMelody, learnedCount } = params;

  // Special case: Solen celebrates any custom-composed melody!
  if (npc.id === 'npc_solen') {
    if (isCustomMelody) {
      return {
        glyph: npc.restoredGlyph,
        caption: npc.rightEmotionCaption,
        replyNotes: [1, 3, 5, 6, 5],
        isExpectedMatch: true,
      };
    }
    return {
      glyph: '🎼 ?',
      caption:
        'Solen plucks a warm fifth—"That regional song is beautiful! Now try composing a 4–8 note phrase of your very own in the Compose Studio."',
      replyNotes: [1, 5],
      isExpectedMatch: false,
    };
  }

  // Special case: Master Fenn wants you to have learned >= 3 regional songs, then accepts any melody
  if (npc.id === 'npc_fenn') {
    if (learnedCount >= 3) {
      return {
        glyph: npc.restoredGlyph,
        caption: npc.rightEmotionCaption,
        replyNotes: [1, 3, 5, 7],
        isExpectedMatch: true,
      };
    }
    return {
      glyph: '🪕 …',
      caption: `Fenn listens fondly—"You carry ${learnedCount} regional voice${learnedCount === 1 ? '' : 's'} so far. Gather three across the valleys so I can tune this Crystal Harp true!"`,
      replyNotes: [1, 3],
      isExpectedMatch: false,
    };
  }

  if (npc.expectedEmotion && playedEmotion === npc.expectedEmotion) {
    return {
      glyph: npc.restoredGlyph,
      caption: npc.rightEmotionCaption,
      replyNotes: [...npc.greetingNotes, 5],
      isExpectedMatch: true,
    };
  }

  // Gentle informative response on mismatched emotion—never a penalty or failure!
  const customHint = npc.wrongEmotionHints[playedEmotion];
  return {
    glyph: '♪ …',
    caption: customHint ?? npc.defaultGentleHint,
    replyNotes: [npc.greetingNotes[0] ?? 1, npc.greetingNotes[1] ?? 2],
    isExpectedMatch: false,
  };
}
