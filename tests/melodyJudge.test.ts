import { describe, expect, it } from 'vitest';
import { getContourBetween, MelodyJudgeSession } from '../src/core/melodyJudge';
import { keyToStoneId, RESONANCE_STONES } from '../src/core/stones';

describe('Seven Resonance Stones & Melody Judging', () => {
  it('defines exactly seven stones with unique colors, shapes, positions, and keys', () => {
    expect(RESONANCE_STONES).toHaveLength(7);

    const colors = new Set(RESONANCE_STONES.map((s) => s.color));
    const shapes = new Set(RESONANCE_STONES.map((s) => s.shape));
    const xPositions = new Set(RESONANCE_STONES.map((s) => s.xNorm));
    const elevations = new Set(RESONANCE_STONES.map((s) => s.elevationPx));
    const numKeys = new Set(RESONANCE_STONES.map((s) => s.numberKey));
    const letterKeys = new Set(RESONANCE_STONES.map((s) => s.letterKey));

    expect(colors.size).toBe(7);
    expect(shapes.size).toBe(7);
    expect(xPositions.size).toBe(7);
    expect(elevations.size).toBe(7);
    expect(numKeys.size).toBe(7);
    expect(letterKeys.size).toBe(7);
  });

  it('maps both number keys 1-7 and letter keys A S D F G H J to Stones 1-7', () => {
    expect(['1', '2', '3', '4', '5', '6', '7'].map((k) => keyToStoneId(k))).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(['a', 's', 'd', 'f', 'g', 'h', 'j'].map((k) => keyToStoneId(k))).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(keyToStoneId('a', false)).toBeNull();
    expect(keyToStoneId('4', false)).toBe(4);
  });

  it('judges melodies strictly by stone order and never by timing or rhythm', () => {
    const target = [1, 3, 5, 6, 5] as const;

    const fastSession = new MelodyJudgeSession(target);
    fastSession.submitStone(1, 0);
    fastSession.submitStone(3, 2);
    fastSession.submitStone(5, 3);
    fastSession.submitStone(6, 4);
    const fastFinal = fastSession.submitStone(5, 5);

    const irregularSlowSession = new MelodyJudgeSession(target);
    irregularSlowSession.submitStone(1, 0);
    irregularSlowSession.submitStone(3, 45_000);
    irregularSlowSession.submitStone(5, 45_003);
    irregularSlowSession.submitStone(6, 900_000);
    const slowFinal = irregularSlowSession.submitStone(5, 3_600_000);

    expect(fastFinal.completedNow).toBe(true);
    expect(slowFinal.completedNow).toBe(true);
    expect(fastFinal.snapshot.isComplete).toBe(true);
    expect(slowFinal.snapshot.isComplete).toBe(true);
  });

  it('never loses matched note progress when a wrong note is played', () => {
    const judge = new MelodyJudgeSession([1, 4, 5, 7]);
    judge.submitStone(1);
    judge.submitStone(4);
    expect(judge.getSnapshot().matchedCount).toBe(2);

    const miss = judge.submitStone(2); // Expected 5
    expect(miss.accepted).toBe(false);
    expect(miss.snapshot.matchedCount).toBe(2);
    expect(miss.snapshot.matchedNotes).toEqual([1, 4]);

    // Resuming from stone 5 completes smoothly
    judge.submitStone(5);
    const done = judge.submitStone(7);
    expect(done.completedNow).toBe(true);
  });

  it('reveals rises/falls/stays contour hints after 2 misses and turns on Guiding Light automatically after 3 misses', () => {
    // Melody with rises (2 -> 5), stays (5 -> 5), and falls (5 -> 3)
    const judge = new MelodyJudgeSession([2, 5, 5, 3], { initialGuidingLight: false });

    judge.submitStone(2); // Matched [2], next expected is 5 (rises from 2)
    expect(judge.getSnapshot().contourHint).toBeNull();
    expect(judge.getSnapshot().guidingLightActive).toBe(false);

    // Miss 1: still no contour hint or Guiding Light
    judge.submitStone(1);
    expect(judge.getSnapshot().missCount).toBe(1);
    expect(judge.getSnapshot().contourHint).toBeNull();
    expect(judge.getSnapshot().guidingLightActive).toBe(false);

    // Miss 2: contour hint activates ('rises' from 2 to 5), Guiding Light still off
    judge.submitStone(4);
    expect(judge.getSnapshot().missCount).toBe(2);
    expect(judge.getSnapshot().contourHint).toBe('rises');
    expect(judge.getSnapshot().guidingLightActive).toBe(false);
    expect(judge.getSnapshot().highlightedStone).toBeNull();

    // Miss 3: Guiding Light automatically turns on and highlights Stone 5!
    judge.submitStone(3);
    expect(judge.getSnapshot().missCount).toBe(3);
    expect(judge.getSnapshot().guidingLightActive).toBe(true);
    expect(judge.getSnapshot().highlightedStone).toBe(5);

    // Match 5 -> next expected is 5 ('stays' from 5 to 5)
    judge.submitStone(5);
    expect(judge.getSnapshot().contourHint).toBe('stays');
    expect(judge.getSnapshot().highlightedStone).toBe(5);

    // Match second 5 -> next expected is 3 ('falls' from 5 to 3)
    judge.submitStone(5);
    expect(judge.getSnapshot().contourHint).toBe('falls');
    expect(judge.getSnapshot().highlightedStone).toBe(3);
  });

  it('allows Guiding Light to be manually toggled on and off at any time', () => {
    const judge = new MelodyJudgeSession([3, 6, 5], { initialGuidingLight: false });
    expect(judge.getSnapshot().highlightedStone).toBeNull();

    const toggledOn = judge.toggleGuidingLight();
    expect(toggledOn.guidingLightActive).toBe(true);
    expect(toggledOn.highlightedStone).toBe(3);

    const toggledOff = judge.toggleGuidingLight();
    expect(toggledOff.guidingLightActive).toBe(false);
    expect(toggledOff.highlightedStone).toBeNull();
  });

  it('labels Optional Ear-Training Trials as optional and hides playback flashes while keeping assists available', () => {
    const trialJudge = new MelodyJudgeSession([1, 4, 5, 1], {
      initialGuidingLight: false,
      isOptionalEarTrial: true,
    });

    const initial = trialJudge.getSnapshot();
    expect(initial.isOptionalEarTrial).toBe(true);
    expect(initial.trialBadgeLabel).toContain('Optional');
    expect(initial.hidePlaybackStoneFlashes).toBe(true);

    trialJudge.submitStone(1);
    trialJudge.submitStone(2); // miss 1
    trialJudge.submitStone(3); // miss 2 -> contour hint available!
    expect(trialJudge.getSnapshot().contourHint).toBe('rises');

    trialJudge.submitStone(2); // miss 3 -> Guiding Light still auto-assists!
    expect(trialJudge.getSnapshot().guidingLightActive).toBe(true);
    expect(trialJudge.getSnapshot().highlightedStone).toBe(4);
    expect(getContourBetween(4, 4)).toBe('stays');
  });
});
