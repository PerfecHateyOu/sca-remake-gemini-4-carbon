import { describe, expect, it } from 'vitest';
import { GameStateManager } from '../src/core/GameStateManager';
import {
  createInitialGameState,
  hasSavedGame,
  loadGameFromStorage,
  resetSavedGame,
  SAVE_STORAGE_KEY,
  saveGameToStorage,
  StorageLike,
} from '../src/core/saveSystem';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('Save System Round-Trip & Resilience', () => {
  it('saves, detects, reloads, and resets full game state including custom melodies and settings', () => {
    const storage = new MemoryStorage();
    expect(hasSavedGame(storage)).toBe(false);

    const initial = createInitialGameState({ prefersReducedMotion: true });
    expect(initial.accessibility.reduceMotion).toBe(true);

    const mgr = new GameStateManager(initial);
    const { learnedMelody } = mgr.attuneShrine('whispering_grove');
    mgr.communicateMelodyToNpc('npc_lina', learnedMelody);
    mgr.restoreConduit('whispering_grove');
    mgr.equipInstrument('ocarina');
    mgr.saveCustomMelody({
      id: 'custom_test_1',
      title: 'Campfire Echo',
      emotion: 'courage',
      modeId: 'mixolydian',
      meaning: 'Stay warm on the climb.',
      notes: [1, 4, 5, 4, 1],
    });

    const state = mgr.getState();
    state.playerPosition = { x: -140.5, y: 4.2, z: -158.25 };
    state.audio.muted = true;
    state.audio.masterVolume = 0.45;
    state.accessibility.guidingLight = true;

    expect(saveGameToStorage(state, storage)).toBe(true);
    expect(hasSavedGame(storage)).toBe(true);

    const loaded = loadGameFromStorage(storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.playerPosition).toEqual({ x: -140.5, y: 4.2, z: -158.25 });
    expect(loaded!.equippedInstrument).toBe('ocarina');
    expect(loaded!.learnedMelodies).toContain('melody_joy');
    expect(loaded!.restoredConduits).toContain('whispering_grove');
    expect(loaded!.customMelodies).toHaveLength(1);
    expect(loaded!.customMelodies[0].title).toBe('Campfire Echo');
    expect(loaded!.audio.muted).toBe(true);
    expect(loaded!.audio.masterVolume).toBe(0.45);
    expect(loaded!.accessibility.guidingLight).toBe(true);
    expect(loaded!.accessibility.reduceMotion).toBe(true);

    resetSavedGame(storage);
    expect(hasSavedGame(storage)).toBe(false);
    expect(loadGameFromStorage(storage)).toBeNull();
  });

  it('handles corrupted storage JSON gracefully without crashing', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, '{not-valid-json');
    expect(hasSavedGame(storage)).toBe(false);
    expect(loadGameFromStorage(storage)).toBeNull();
  });
});
