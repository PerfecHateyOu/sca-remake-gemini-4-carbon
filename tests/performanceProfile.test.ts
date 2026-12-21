import { describe, expect, it } from 'vitest';
import {
  computeGrassBiomeSuitability,
  decodeHeight16,
  detectDeviceTier,
  encodeHeight16,
  resolvePerformanceProfile,
} from '../src/core/performanceProfile';
import { WATER_LEVEL } from '../src/core/worldData';

describe('Performance Profile & Mobile Optimization', () => {
  it('classifies software WebGL, mobile touch devices, and desktop GPUs accurately', () => {
    expect(
      detectDeviceTier({
        isSoftwareGl: true,
        isCoarsePointer: false,
        maxTouchPoints: 0,
        minScreenDim: 1080,
      })
    ).toBe('software');

    expect(
      detectDeviceTier({
        isSoftwareGl: false,
        isCoarsePointer: true,
        maxTouchPoints: 5,
        minScreenDim: 390,
      })
    ).toBe('mobile');

    expect(
      detectDeviceTier({
        isSoftwareGl: false,
        isCoarsePointer: false,
        maxTouchPoints: 0,
        minScreenDim: 900,
      })
    ).toBe('desktop');
  });

  it('disables multi-pass bloom and caps DPR on mobile auto while preserving high-res desktop', () => {
    const mobileAuto = resolvePerformanceProfile('auto', 'mobile', 3.0);
    expect(mobileAuto.effectiveQuality).toBe('balanced');
    expect(mobileAuto.enablePostBloom).toBe(false);
    expect(mobileAuto.maxPixelRatio).toBeLessThanOrEqual(1.5);
    expect(mobileAuto.shadowMapSize).toBe(512);
    expect(mobileAuto.grassTuftCount).toBeGreaterThanOrEqual(3000);

    const mobilePerf = resolvePerformanceProfile('performance', 'mobile', 3.0);
    expect(mobilePerf.enableShadows).toBe(false);
    expect(mobilePerf.maxPixelRatio).toBeLessThanOrEqual(1.15);
    expect(mobilePerf.grassTuftCount).toBeLessThan(mobileAuto.grassTuftCount);

    const desktopAuto = resolvePerformanceProfile('auto', 'desktop', 2.0);
    expect(desktopAuto.effectiveQuality).toBe('high');
    expect(desktopAuto.enablePostBloom).toBe(true);
    expect(desktopAuto.maxPixelRatio).toBe(2.0);
    expect(desktopAuto.grassTuftCount).toBeGreaterThan(mobileAuto.grassTuftCount);
  });

  it('computes realistic biome grass masks that stay clear of water, roads, and steep peaks', () => {
    const grove = computeGrassBiomeSuitability('whispering_grove', -92, -118, 4.5, 0, WATER_LEVEL);
    expect(grove.density).toBeGreaterThan(0.9);

    const underwater = computeGrassBiomeSuitability(
      'stillwater_lake',
      -200,
      50,
      WATER_LEVEL - 0.5,
      0,
      WATER_LEVEL
    );
    expect(underwater.density).toBe(0);

    const onRoad = computeGrassBiomeSuitability('whispering_grove', -92, -118, 4.5, 0.85, WATER_LEVEL);
    expect(onRoad.density).toBe(0);

    const desert = computeGrassBiomeSuitability('amber_dunes', 280, -30, 5.0, 0, WATER_LEVEL);
    expect(desert.density).toBeLessThan(0.25);
    expect(desert.warmth).toBeGreaterThan(0.8);

    const corePlaza = computeGrassBiomeSuitability('sound_core', 2, 20, 2.0, 0, WATER_LEVEL);
    expect(corePlaza.density).toBe(0);
  });

  it('packs and unpacks terrain height in 16-bit RG bytes with sub-centimeter precision', () => {
    for (const y of [-10.5, -1.2, 0.0, 3.456, 18.92, 54.3]) {
      const [hi, lo] = encodeHeight16(y);
      const decoded = decodeHeight16(hi, lo);
      expect(Math.abs(decoded - y)).toBeLessThan(0.005);
    }
  });
});
