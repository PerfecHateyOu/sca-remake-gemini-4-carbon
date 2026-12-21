import { GraphicsQualityMode, RegionId } from './types';

export type DeviceTier = 'software' | 'mobile' | 'desktop';
export type EffectiveQuality = 'high' | 'balanced' | 'performance';

export interface DeviceEnvironmentSnapshot {
  isSoftwareGl: boolean;
  isCoarsePointer: boolean;
  maxTouchPoints: number;
  minScreenDim: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export interface PerformanceProfile {
  deviceTier: DeviceTier;
  requestedMode: GraphicsQualityMode;
  effectiveQuality: EffectiveQuality;
  maxPixelRatio: number;
  enablePostBloom: boolean;
  enableShadows: boolean;
  shadowMapSize: number;
  shadowFrustumExtent: number;
  grassTuftCount: number;
  grassMaxCapacity: number;
  grassRadius: number;
  flowerCount: number;
  flowerMaxCapacity: number;
  weatherParticleCount: number;
  weatherMaxCapacity: number;
  ambientLifeCount: number;
  terrainSegments: number;
  treeCount: number;
  label: string;
}

export const TERRAIN_HEIGHT_MIN = -12;
export const TERRAIN_HEIGHT_MAX = 68;
export const TERRAIN_WORLD_SIZE = 920;

export function detectDeviceTier(env: DeviceEnvironmentSnapshot): DeviceTier {
  if (env.isSoftwareGl) {
    return 'software';
  }
  const isMobileViewport = env.minScreenDim > 0 && env.minScreenDim <= 920;
  const isTouchPrimary = env.isCoarsePointer || (env.maxTouchPoints > 0 && isMobileViewport);
  const lowPowerHints =
    (typeof env.deviceMemory === 'number' && env.deviceMemory > 0 && env.deviceMemory <= 4) ||
    (typeof env.hardwareConcurrency === 'number' &&
      env.hardwareConcurrency > 0 &&
      env.hardwareConcurrency <= 4);

  if (isTouchPrimary) {
    return 'mobile';
  }
  if (isMobileViewport && lowPowerHints) {
    return 'mobile';
  }
  return 'desktop';
}

export function resolvePerformanceProfile(
  requestedMode: GraphicsQualityMode,
  deviceTier: DeviceTier,
  rawDevicePixelRatio: number = 1
): PerformanceProfile {
  const safeDpr = Math.max(1, Math.min(3, Number.isFinite(rawDevicePixelRatio) ? rawDevicePixelRatio : 1));

  // Determine effective tier from requested mode + hardware class
  let effectiveQuality: EffectiveQuality;
  if (requestedMode === 'auto') {
    if (deviceTier === 'desktop') effectiveQuality = 'high';
    else if (deviceTier === 'mobile') effectiveQuality = 'balanced';
    else effectiveQuality = 'balanced';
  } else {
    effectiveQuality = requestedMode;
  }

  // Max GPU buffer capacities allocated once at startup so live quality switching never reallocates
  const grassMaxCapacity = deviceTier === 'mobile' ? 4800 : deviceTier === 'software' ? 4600 : 7200;
  const flowerMaxCapacity = deviceTier === 'mobile' ? 460 : deviceTier === 'software' ? 420 : 720;
  const weatherMaxCapacity = deviceTier === 'mobile' ? 360 : 650;

  if (deviceTier === 'software') {
    const tuftCount =
      effectiveQuality === 'performance' ? 2400 : effectiveQuality === 'high' ? 4600 : 4200;
    return {
      deviceTier,
      requestedMode,
      effectiveQuality,
      maxPixelRatio: 1,
      enablePostBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      shadowFrustumExtent: 38,
      grassTuftCount: tuftCount,
      grassMaxCapacity,
      grassRadius: effectiveQuality === 'performance' ? 26 : 31,
      flowerCount: effectiveQuality === 'performance' ? 200 : 380,
      flowerMaxCapacity,
      weatherParticleCount: effectiveQuality === 'performance' ? 160 : 240,
      weatherMaxCapacity,
      ambientLifeCount: 150,
      terrainSegments: 144,
      treeCount: 165,
      label: `Software (${effectiveQuality})`,
    };
  }

  if (deviceTier === 'mobile') {
    if (effectiveQuality === 'high') {
      return {
        deviceTier,
        requestedMode,
        effectiveQuality,
        maxPixelRatio: Math.min(safeDpr, 1.75),
        enablePostBloom: false, // Multi-pass bloom FBOs stay off on mobile to hold 60fps & prevent thermal throttling
        enableShadows: true,
        shadowMapSize: 512,
        shadowFrustumExtent: 36,
        grassTuftCount: 4800,
        grassMaxCapacity,
        grassRadius: 32,
        flowerCount: 460,
        flowerMaxCapacity,
        weatherParticleCount: 360,
        weatherMaxCapacity,
        ambientLifeCount: 180,
        terrainSegments: 136,
        treeCount: 155,
        label: 'Mobile High',
      };
    }
    if (effectiveQuality === 'performance') {
      return {
        deviceTier,
        requestedMode,
        effectiveQuality,
        maxPixelRatio: Math.min(safeDpr, 1.15),
        enablePostBloom: false,
        enableShadows: false,
        shadowMapSize: 512,
        shadowFrustumExtent: 30,
        grassTuftCount: 2600,
        grassMaxCapacity,
        grassRadius: 25,
        flowerCount: 220,
        flowerMaxCapacity,
        weatherParticleCount: 180,
        weatherMaxCapacity,
        ambientLifeCount: 110,
        terrainSegments: 120,
        treeCount: 125,
        label: 'Mobile Battery Saver',
      };
    }
    // Mobile Balanced (default Auto on phones & tablets)
    return {
      deviceTier,
      requestedMode,
      effectiveQuality,
      maxPixelRatio: Math.min(safeDpr, 1.5),
      enablePostBloom: false,
      enableShadows: true,
      shadowMapSize: 512,
      shadowFrustumExtent: 32,
      grassTuftCount: 4200,
      grassMaxCapacity,
      grassRadius: 30,
      flowerCount: 380,
      flowerMaxCapacity,
      weatherParticleCount: 280,
      weatherMaxCapacity,
      ambientLifeCount: 150,
      terrainSegments: 136,
      treeCount: 150,
      label: 'Mobile Balanced',
    };
  }

  // Desktop GPU tiers
  if (effectiveQuality === 'performance') {
    return {
      deviceTier,
      requestedMode,
      effectiveQuality,
      maxPixelRatio: Math.min(safeDpr, 1.25),
      enablePostBloom: false,
      enableShadows: false,
      shadowMapSize: 512,
      shadowFrustumExtent: 36,
      grassTuftCount: 3200,
      grassMaxCapacity,
      grassRadius: 28,
      flowerCount: 280,
      flowerMaxCapacity,
      weatherParticleCount: 240,
      weatherMaxCapacity,
      ambientLifeCount: 140,
      terrainSegments: 144,
      treeCount: 150,
      label: 'Desktop Performance',
    };
  }

  if (effectiveQuality === 'balanced') {
    return {
      deviceTier,
      requestedMode,
      effectiveQuality,
      maxPixelRatio: Math.min(safeDpr, 1.5),
      enablePostBloom: false,
      enableShadows: true,
      shadowMapSize: 1024,
      shadowFrustumExtent: 44,
      grassTuftCount: 5200,
      grassMaxCapacity,
      grassRadius: 34,
      flowerCount: 500,
      flowerMaxCapacity,
      weatherParticleCount: 420,
      weatherMaxCapacity,
      ambientLifeCount: 220,
      terrainSegments: 168,
      treeCount: 185,
      label: 'Desktop Balanced',
    };
  }

  // Desktop High (default Auto on desktop)
  return {
    deviceTier,
    requestedMode,
    effectiveQuality: 'high',
    maxPixelRatio: Math.min(safeDpr, 2.0),
    enablePostBloom: true,
    enableShadows: true,
    shadowMapSize: 1024,
    shadowFrustumExtent: 52,
    grassTuftCount: 7200,
    grassMaxCapacity,
    grassRadius: 38,
    flowerCount: 720,
    flowerMaxCapacity,
    weatherParticleCount: 650,
    weatherMaxCapacity,
    ambientLifeCount: 300,
    terrainSegments: 184,
    treeCount: 210,
    label: 'Desktop High',
  };
}

export interface GrassBiomeSuitability {
  /** 0..1 probability/height mask (0 = bare ground / road / water / cliff) */
  density: number;
  /** 0..1 warmth blend (0 = cool moss/teal grass, 0.3 = sunlit emerald, 1 = golden dry dune grass) */
  warmth: number;
  /** Regional height multiplier */
  heightScale: number;
}

/**
 * Pure biome + road + water + elevation grass suitability function baked into the terrain DataTexture.
 */
export function computeGrassBiomeSuitability(
  regionId: RegionId,
  x: number,
  z: number,
  terrainY: number,
  roadProximity: number,
  waterLevel: number
): GrassBiomeSuitability {
  if (terrainY < waterLevel + 0.25) {
    return { density: 0, warmth: 0.2, heightScale: 0.8 };
  }

  // Keep central Sound Core stone plaza and immediate Canopy Harp-Tree trunk base clear
  const distToCorePlaza = Math.hypot(x, z - 20);
  if (distToCorePlaza < 19.5) {
    return { density: 0, warmth: 0.5, heightScale: 0.8 };
  }
  const distToHarpTree = Math.hypot(x + 145, z + 162);
  if (distToHarpTree < 9.5) {
    return { density: 0, warmth: 0.3, heightScale: 0.9 };
  }

  let baseDensity = 0.85;
  let warmth = 0.3;
  let heightScale = 1.0;

  switch (regionId) {
    case 'whispering_grove':
      baseDensity = 1.0;
      warmth = 0.32;
      heightScale = 1.08;
      break;
    case 'stillwater_lake':
      baseDensity = 0.92;
      warmth = 0.14;
      heightScale = 1.12;
      break;
    case 'rain_hollow':
      baseDensity = 0.96;
      warmth = 0.06;
      heightScale = 1.15;
      break;
    case 'sound_core':
      baseDensity = 0.82;
      warmth = 0.48;
      heightScale = 0.92;
      break;
    case 'crystal_spires':
      baseDensity = 0.46;
      warmth = 0.16;
      heightScale = 0.84;
      break;
    case 'astral_observatory':
      baseDensity = 0.34;
      warmth = 0.08;
      heightScale = 0.78;
      break;
    case 'amber_dunes':
      baseDensity = 0.16;
      warmth = 0.95;
      heightScale = 0.82;
      break;
    case 'ember_peaks':
      baseDensity = 0.08;
      warmth = 0.86;
      heightScale = 0.72;
      break;
  }

  // Shoreline taper near water edge (0.25m..1.1m above water)
  const shoreFade = Math.min(1, Math.max(0, (terrainY - (waterLevel + 0.25)) / 0.9));

  // Mountain elevation taper (rocky crags above y=17 thin out cleanly)
  const altFade =
    terrainY <= 17 ? 1 : Math.max(0, 1 - (terrainY - 17) / 10);

  // Soft grassy verge around dirt/stone roads (clear down the center, wispy along shoulder)
  const roadFade =
    roadProximity <= 0.14
      ? 1
      : Math.max(0, 1 - (roadProximity - 0.14) / 0.32);

  // Smooth fade around Sound Core plaza rim
  const plazaFade =
    distToCorePlaza < 24 ? (distToCorePlaza - 19.5) / 4.5 : 1;

  const density = Math.max(
    0,
    Math.min(1, baseDensity * shoreFade * altFade * roadFade * plazaFade)
  );

  return { density, warmth, heightScale };
}

/**
 * Packs a world terrain Y value into two 8-bit channels (RG16) for artifact-free bilinear
 * height lookup on every WebGL2 GPU (including iOS/Android mobile and SwiftShader).
 */
export function encodeHeight16(
  y: number,
  minY: number = TERRAIN_HEIGHT_MIN,
  maxY: number = TERRAIN_HEIGHT_MAX
): [number, number] {
  const norm = Math.max(0, Math.min(1, (y - minY) / (maxY - minY)));
  const packed = Math.round(norm * 65535);
  const hi = (packed >> 8) & 0xff;
  const lo = packed & 0xff;
  return [hi, lo];
}

export function decodeHeight16(
  hiByte: number,
  loByte: number,
  minY: number = TERRAIN_HEIGHT_MIN,
  maxY: number = TERRAIN_HEIGHT_MAX
): number {
  const packed = ((hiByte & 0xff) << 8) | (loByte & 0xff);
  return minY + (packed / 65535) * (maxY - minY);
}
