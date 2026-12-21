import { ContourHint, StoneId } from './types';

export function getContourBetween(fromStone: StoneId, toStone: StoneId): ContourHint {
  if (toStone > fromStone) return 'rises';
  if (toStone < fromStone) return 'falls';
  return 'stays';
}

export interface MelodyJudgeOptions {
  initialGuidingLight?: boolean;
  isOptionalEarTrial?: boolean;
}

export interface MelodyJudgeSnapshot {
  targetNotes: readonly StoneId[];
  matchedNotes: readonly StoneId[];
  matchedCount: number;
  totalNotes: number;
  isComplete: boolean;
  missCount: number;
  guidingLightActive: boolean;
  highlightedStone: StoneId | null;
  contourHint: ContourHint | null;
  isOptionalEarTrial: boolean;
  trialBadgeLabel: string | null;
  hidePlaybackStoneFlashes: boolean;
}

export interface StoneSubmitResult {
  accepted: boolean;
  completedNow: boolean;
  playedStone: StoneId;
  expectedStone: StoneId;
  snapshot: MelodyJudgeSnapshot;
}

/**
 * Pure, timing-independent melody judge for the Seven Resonance Stones.
 * - Judges strictly by stone order, never rhythm or timing intervals.
 * - Preserves matched prefix on wrong notes (zero lost progress).
 * - Shows melodic contour ('rises' | 'falls' | 'stays') after 2 misses.
 * - Activates Guiding Light automatically after 3 misses (and supports manual toggle anytime).
 * - Supports Optional Ear-Training Trials that hide playback flashes while keeping assists available.
 */
export class MelodyJudgeSession {
  private readonly target: readonly StoneId[];
  private matchedIndex = 0;
  private misses = 0;
  private lastWrongStone: StoneId | null = null;
  private guidingLight: boolean;
  private manuallyToggledOffAfterAuto = false;
  private readonly earTrial: boolean;

  constructor(targetNotes: readonly StoneId[], options: MelodyJudgeOptions = {}) {
    if (targetNotes.length === 0) {
      throw new Error('Target melody must contain at least one stone.');
    }
    this.target = [...targetNotes];
    this.guidingLight = Boolean(options.initialGuidingLight);
    this.earTrial = Boolean(options.isOptionalEarTrial);
  }

  /**
   * Submits a stone input. Notice _ignoredTimestampMs is unused because judging
   * never checks timing, tempo, or rhythm accuracy.
   */
  public submitStone(stoneId: StoneId, _ignoredTimestampMs?: number): StoneSubmitResult {
    if (this.isComplete()) {
      const snap = this.getSnapshot();
      return {
        accepted: true,
        completedNow: false,
        playedStone: stoneId,
        expectedStone: this.target[this.target.length - 1],
        snapshot: snap,
      };
    }

    const expected = this.target[this.matchedIndex];
    if (stoneId === expected) {
      this.matchedIndex += 1;
      const completedNow = this.matchedIndex >= this.target.length;
      return {
        accepted: true,
        completedNow,
        playedStone: stoneId,
        expectedStone: expected,
        snapshot: this.getSnapshot(),
      };
    }

    // Wrong stone: no lost progress on already-matched prefix!
    this.misses += 1;
    this.lastWrongStone = stoneId;
    if (this.misses >= 3 && !this.manuallyToggledOffAfterAuto) {
      this.guidingLight = true;
    }

    return {
      accepted: false,
      completedNow: false,
      playedStone: stoneId,
      expectedStone: expected,
      snapshot: this.getSnapshot(),
    };
  }

  public setGuidingLight(enabled: boolean): MelodyJudgeSnapshot {
    this.guidingLight = enabled;
    if (!enabled && this.misses >= 3) {
      this.manuallyToggledOffAfterAuto = true;
    } else if (enabled) {
      this.manuallyToggledOffAfterAuto = false;
    }
    return this.getSnapshot();
  }

  public toggleGuidingLight(): MelodyJudgeSnapshot {
    return this.setGuidingLight(!this.guidingLight);
  }

  public resetAttempt(preserveGuidingLight: boolean = true): MelodyJudgeSnapshot {
    this.matchedIndex = 0;
    this.misses = 0;
    this.lastWrongStone = null;
    this.manuallyToggledOffAfterAuto = false;
    if (!preserveGuidingLight) {
      this.guidingLight = false;
    }
    return this.getSnapshot();
  }

  public isComplete(): boolean {
    return this.matchedIndex >= this.target.length;
  }

  public getContourHint(): ContourHint | null {
    if (this.isComplete() || this.misses < 2) {
      return null;
    }
    const nextExpected = this.target[this.matchedIndex];
    if (this.matchedIndex > 0) {
      const prevMatched = this.target[this.matchedIndex - 1];
      return getContourBetween(prevMatched, nextExpected);
    }
    if (this.lastWrongStone !== null) {
      return getContourBetween(this.lastWrongStone, nextExpected);
    }
    return 'stays';
  }

  public getHighlightedStone(): StoneId | null {
    if (this.isComplete() || !this.guidingLight) {
      return null;
    }
    return this.target[this.matchedIndex];
  }

  public getSnapshot(): MelodyJudgeSnapshot {
    return {
      targetNotes: this.target,
      matchedNotes: this.target.slice(0, this.matchedIndex),
      matchedCount: this.matchedIndex,
      totalNotes: this.target.length,
      isComplete: this.isComplete(),
      missCount: this.misses,
      guidingLightActive: this.guidingLight,
      highlightedStone: this.getHighlightedStone(),
      contourHint: this.getContourHint(),
      isOptionalEarTrial: this.earTrial,
      trialBadgeLabel: this.earTrial ? 'Optional Ear-Training Trial' : null,
      hidePlaybackStoneFlashes: this.earTrial,
    };
  }
}
