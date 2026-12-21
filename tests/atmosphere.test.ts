import { describe, expect, it } from 'vitest';
import {
  computeCelestialState,
  computeCompassMarkers,
  getCameraHeadingDegrees,
  getNextTimeOfDayPreset,
  getRoadProximity,
  getTerrainSurface,
  wrapAngleRad,
} from '../src/core/atmosphere';
import { WATER_LEVEL } from '../src/core/worldData';

describe('Atmosphere, Surface Detection & Horizon Compass Math', () => {
  it('identifies road proximity and acoustic terrain surfaces accurately', () => {
    // Directly on the south bridge into Sound Core (0, -20)
    expect(getRoadProximity(0, -20)).toBeGreaterThan(0.95);
    expect(getTerrainSurface(0, -20, 4.0, 'whispering_grove')).toBe('stone');

    // Underwater or shoreline shallows
    expect(getTerrainSurface(-200, 55, WATER_LEVEL - 0.1, 'stillwater_lake')).toBe('water');

    // Off-road Whispering Grove grass
    expect(getTerrainSurface(-140, -155, 3.5, 'whispering_grove')).toBe('grass');

    // Amber Dunes sand & Crystal Spires quartz
    expect(getTerrainSurface(350, -45, 5.0, 'amber_dunes')).toBe('sand');
    expect(getTerrainSurface(225, 125, 12.0, 'crystal_spires')).toBe('crystal');
  });

  it('computes coherent celestial lighting arcs across Dawn, Noon, Dusk, and Night', () => {
    const dawn = computeCelestialState(0.28);
    const noon = computeCelestialState(0.5);
    const dusk = computeCelestialState(0.74);
    const midnight = computeCelestialState(0.0);

    expect(dawn.periodLabel).toBe('Golden Dawn');
    expect(noon.periodLabel).toBe('Sunlit Day');
    expect(dusk.periodLabel).toBe('Amber Dusk');
    expect(midnight.periodLabel).toBe('Starlit Night');

    expect(noon.day01).toBeGreaterThan(0.95);
    expect(midnight.night01).toBeGreaterThan(0.95);
    expect(dusk.twilight01).toBeGreaterThan(0.6);

    // Cycle helper advances cleanly through all 4 sky presets
    const nextAfterDawn = getNextTimeOfDayPreset(0.28);
    expect(nextAfterDawn.label).toBe('Sunlit Day');
    const nextAfterNight = getNextTimeOfDayPreset(0.95);
    expect(nextAfterNight.label).toBe('Golden Dawn');
  });

  it('projects horizon compass markers accurately relative to camera heading', () => {
    // cameraYaw = 0 faces -Z (North, heading 0 deg)
    expect(Math.round(getCameraHeadingDegrees(0))).toBe(0);
    // cameraYaw = -PI/2 faces +X (East, heading 90 deg)
    expect(Math.round(getCameraHeadingDegrees(-Math.PI / 2))).toBe(90);

    const markers = computeCompassMarkers(0, 0, 0, [
      { id: 'north', label: 'North Shrine', kind: 'shrine', x: 0, z: -50, color: '#ffd166' },
      { id: 'east', label: 'East Spire', kind: 'landmark', x: 40, z: -40, color: '#6be8dc' },
      { id: 'south', label: 'Behind', kind: 'landmark', x: 0, z: 60, color: '#ffffff' },
    ]);

    expect(markers.length).toBe(2);
    const north = markers.find((m) => m.id === 'north')!;
    const east = markers.find((m) => m.id === 'east')!;
    expect(Math.abs(north.offsetNorm)).toBeLessThan(0.01);
    expect(north.distanceMeters).toBe(50);
    expect(east.offsetNorm).toBeGreaterThan(0.4); // to the right of center

    expect(wrapAngleRad(Math.PI * 3)).toBeCloseTo(Math.PI, 4);
  });
});
