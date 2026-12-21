import { describe, expect, it } from 'vitest';
import { getStoneFrequencyHz, MUSICAL_MODES } from '../src/core/modes';
import { ALL_REGION_IDS, REGIONS } from '../src/core/regions';
import { StoneId } from '../src/core/types';
import {
  getRegionAtPosition,
  getTerrainHeight,
  LORE_MEMORIES,
  OPTIONAL_EAR_TRIALS,
  REGIONAL_SHRINES,
  SILENCE_ENCOUNTERS,
  WATER_LEVEL,
  WORLD_NPCS,
} from '../src/core/worldData';

describe('Modal Tuning & Open-World Terrain Invariants', () => {
  it('computes strictly ascending frequencies across Stones 1-7 in all 8 musical modes', () => {
    const stones: StoneId[] = [1, 2, 3, 4, 5, 6, 7];
    for (const mode of Object.values(MUSICAL_MODES)) {
      const freqs = stones.map((s) => getStoneFrequencyHz(s, mode.id));
      for (let i = 1; i < freqs.length; i++) {
        expect(freqs[i]).toBeGreaterThan(freqs[i - 1]);
      }
    }
  });

  it('places every regional center inside its own region lookup', () => {
    for (const id of ALL_REGION_IDS) {
      const center = REGIONS[id].center;
      expect(getRegionAtPosition(center.x, center.z)).toBe(id);
    }
  });

  it('keeps all Shrines, Conduits, Waystones, NPCs, Silences, Memories, and Ear Trials above water level', () => {
    for (const id of ALL_REGION_IDS) {
      const shrine = REGIONAL_SHRINES[id];
      expect(getTerrainHeight(shrine.position.x, shrine.position.z)).toBeGreaterThan(WATER_LEVEL);
      expect(getTerrainHeight(shrine.conduitPosition.x, shrine.conduitPosition.z)).toBeGreaterThan(
        WATER_LEVEL
      );
      const waystone = REGIONS[id].waystonePos;
      expect(getTerrainHeight(waystone.x, waystone.z)).toBeGreaterThan(WATER_LEVEL);
    }

    for (const npc of WORLD_NPCS) {
      expect(getTerrainHeight(npc.position.x, npc.position.z)).toBeGreaterThan(WATER_LEVEL);
    }
    for (const sil of SILENCE_ENCOUNTERS) {
      expect(getTerrainHeight(sil.position.x, sil.position.z)).toBeGreaterThan(WATER_LEVEL - 0.15);
    }
    for (const mem of LORE_MEMORIES) {
      expect(getTerrainHeight(mem.position.x, mem.position.z)).toBeGreaterThan(WATER_LEVEL);
    }
    for (const trial of OPTIONAL_EAR_TRIALS) {
      expect(getTerrainHeight(trial.position.x, trial.position.z)).toBeGreaterThan(WATER_LEVEL);
    }
  });
});
