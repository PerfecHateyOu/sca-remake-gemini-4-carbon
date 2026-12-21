export type StoneId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type StoneShape =
  | 'circle'
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'star';

export interface ResonanceStoneDef {
  id: StoneId;
  name: string;
  color: string;
  glowColor: string;
  shape: StoneShape;
  numberKey: string;
  letterKey: string;
  /** Horizontal normalized slot 0..1 */
  xNorm: number;
  /** Vertical pitch step elevation in px so pitch height is visible without colour or sound */
  elevationPx: number;
  ariaDescription: string;
}

export type MusicalModeId =
  | 'major'
  | 'dorian'
  | 'minor'
  | 'mixolydian'
  | 'lydian'
  | 'harmony'
  | 'phrygian'
  | 'harmonic_minor';

export interface MusicalModeDef {
  id: MusicalModeId;
  displayName: string;
  emotion: EmotionId;
  rootHz: number;
  rootNoteName: string;
  semitones: readonly [number, number, number, number, number, number, number];
  noteNames: readonly [string, string, string, string, string, string, string];
  characterSummary: string;
}

export type RegionId =
  | 'whispering_grove'
  | 'stillwater_lake'
  | 'rain_hollow'
  | 'ember_peaks'
  | 'crystal_spires'
  | 'sound_core'
  | 'amber_dunes'
  | 'astral_observatory';

export type EmotionId =
  | 'joy'
  | 'calm'
  | 'sorrow'
  | 'courage'
  | 'wonder'
  | 'harmony'
  | 'longing'
  | 'serenity';

export type WeatherType = 'clear_breeze' | 'lake_mist' | 'gentle_rain' | 'ember_wind' | 'prism_aurora' | 'harmonic_glow' | 'sand_shimmer' | 'starlight';

export interface RegionPalette {
  mutedGround: string;
  restoredGround: string;
  mutedAccent: string;
  restoredAccent: string;
  fogMuted: string;
  fogRestored: string;
  skyTint: string;
  landmarkColor: string;
}

export interface RegionDef {
  id: RegionId;
  order: number;
  name: string;
  emotion: EmotionId;
  emotionLabel: string;
  modeId: MusicalModeId;
  signatureMelodyId: string;
  center: { x: number; z: number };
  radius: number;
  waystonePos: { x: number; z: number };
  landmarkName: string;
  landmarkDescription: string;
  weather: WeatherType;
  unlockRule: 'open' | 'requires_outer_five' | 'requires_sound_core';
  palette: RegionPalette;
  restorationDescription: string;
}

export interface MelodyDef {
  id: string;
  title: string;
  regionId: RegionId | 'custom';
  emotion: EmotionId;
  emotionLabel: string;
  modeId: MusicalModeId;
  meaning: string;
  usageHint: string;
  notes: StoneId[];
  isCustom?: boolean;
  createdAt?: number;
}

export type ContourHint = 'rises' | 'falls' | 'stays';

export type InstrumentId =
  | 'warm_strings'
  | 'ocarina'
  | 'celesta'
  | 'crystal_harp'
  | 'starlight_reed';

export interface InstrumentDef {
  id: InstrumentId;
  name: string;
  subtitle: string;
  description: string;
  unlockCondition: string;
  unlockLevel?: number;
  unlockRegion?: RegionId;
  worldAbilityDescription: string;
}

export type TraversalAbilityId =
  | 'harmonic_pulse'
  | 'resonance_glide'
  | 'harmonic_leap'
  | 'waystone_song';

export interface TraversalAbilityDef {
  id: TraversalAbilityId;
  name: string;
  requiredLevel: number;
  keyHint: string;
  description: string;
}

export type SilenceKind = 'echo_listen' | 'triad_position' | 'heart_wisp' | 'harmony_mend';

export interface SilenceEncounterDef {
  id: string;
  regionId: RegionId;
  name: string;
  kind: SilenceKind;
  position: { x: number; z: number };
  notes: StoneId[];
  requiredEmotion?: EmotionId;
  triadOffsets?: Array<{ x: number; z: number; stone: StoneId }>;
  shardOffsets?: Array<{ x: number; z: number }>;
  xpReward: number;
  hintCaption: string;
}

export interface LoreMemoryDef {
  id: string;
  regionId: RegionId;
  title: string;
  position: { x: number; z: number };
  excerpt: string;
  xpReward: number;
}

export interface EarTrialDef {
  id: string;
  regionId: RegionId;
  title: string;
  position: { x: number; z: number };
  modeId: MusicalModeId;
  notes: StoneId[];
  xpReward: number;
  description: string;
}

export interface NpcEmotionalResponse {
  glyph: string;
  caption: string;
  replyNotes: StoneId[];
  isExpectedMatch: boolean;
}

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  regionId: RegionId;
  position: { x: number; z: number };
  cloakColor: string;
  accentColor: string;
  voicePitchHz: number;
  voiceTimbre: 'woodwind' | 'marimba' | 'cello' | 'bell' | 'reed';
  initialGlyph: string;
  restoredGlyph: string;
  idleCaption: string;
  restoredCaption: string;
  /** Optional emotional melody expected during an active quest step */
  expectedEmotion?: EmotionId;
  questId?: string;
  wrongEmotionHints: Partial<Record<EmotionId, string>>;
  defaultGentleHint: string;
  rightEmotionCaption: string;
  greetingNotes: StoneId[];
}

export type QuestStatus = 'locked' | 'available' | 'active' | 'completed';

export interface QuestStepDef {
  id: string;
  description: string;
  regionId: RegionId;
  targetPosition?: { x: number; z: number };
}

export interface QuestDef {
  id: string;
  title: string;
  category: 'main' | 'side';
  regionId: RegionId;
  giverNpcId?: string;
  summary: string;
  xpReward: number;
  instrumentReward?: InstrumentId;
  steps: QuestStepDef[];
}

export interface AudioSettings {
  masterVolume: number;
  musicVolume: number;
  stoneVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface AccessibilitySettings {
  guidingLight: boolean;
  reduceMotion: boolean;
  highContrastRipples: boolean;
}

export type GraphicsQualityMode = 'auto' | 'high' | 'balanced' | 'performance';

export interface ControlSettings {
  autoFollowCamera: boolean;
  cameraSensitivity: number; // 0.5..1.8
  graphicsQuality: GraphicsQualityMode;
}

export interface GameSaveState {
  version: number;
  savedAt: number;
  playTimeSeconds: number;
  timeOfDay: number; // 0..1 where 0.25 = dawn, 0.5 = noon, 0.75 = dusk, 0/1 = midnight
  playerPosition: { x: number; y: number; z: number };
  playerYaw: number;
  currentRegion: RegionId;

  // Tutorial / Onboarding & Story milestones
  onboardingStep: number; // 0..6 (6 = newcomer tutorial complete)
  storyPrologueSeen: boolean;
  tutorialSkipped: boolean;

  // RPG Progression
  xp: number;
  level: number;
  equippedInstrument: InstrumentId;
  unlockedInstruments: InstrumentId[];
  unlockedAbilities: TraversalAbilityId[];

  // Musical Knowledge
  learnedMelodies: string[];
  customMelodies: MelodyDef[];

  // World Restoration & Boss State
  attunedShrines: RegionId[];
  restoredConduits: RegionId[];
  resolvedSilences: string[];
  defeatedBosses: string[];
  collectedShards: Record<string, number[]>;
  collectedMemories: string[];
  completedEarTrials: string[];
  discoveredWaystones: RegionId[];

  // Story & Quest Progression
  questStates: Record<string, { status: QuestStatus; currentStepIndex: number }>;
  communicatedNpcs: string[];
  coreAspectsAnswered: EmotionId[];
  soundCoreCompleted: boolean;
  epilogueCompleted: boolean;

  // Settings
  audio: AudioSettings;
  accessibility: AccessibilitySettings;
  controls: ControlSettings;
}
