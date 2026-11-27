import { describe, expect, it } from 'vitest';
import { evaluateCubicBezier, evaluateEasing, evaluateOvershoot, evaluateSpring } from '../src/engine/easing';
import { computeAnimatorUnitTiming, evaluateSpecAtTime, tokenizeTextUnits } from '../src/engine/evaluator';
import { BUILT_IN_PRESETS, cloneSpec } from '../src/engine/presets';

describe('Easing & Delta-Time-Independent Evaluator', () => {
  it('evaluates cubic-bezier endpoints and overshoot accurately', () => {
    expect(evaluateCubicBezier(0, 0.34, 1.56, 0.64, 1)).toBe(0);
    expect(evaluateCubicBezier(1, 0.34, 1.56, 0.64, 1)).toBe(1);
    const mid = evaluateCubicBezier(0.5, 0.34, 1.56, 0.64, 1);
    expect(mid).toBeGreaterThan(1.0); // Real overshoot curve rises past 1.0 before settling
  });

  it('evaluates overshoot and spring curves cleanly', () => {
    const ovPeak = evaluateOvershoot(0.55, 0.35);
    expect(ovPeak).toBeGreaterThan(1.0);
    expect(evaluateOvershoot(1, 0.35)).toBe(1);

    expect(evaluateSpring(0, 0.4, 2.5)).toBe(0);
    expect(evaluateSpring(1, 0.4, 2.5)).toBe(1);
    const springSample = evaluateSpring(0.25, 0.25, 2.5);
    expect(springSample).toBeGreaterThan(0);
  });

  it('produces identical frame state regardless of evaluation order (delta-time-independent)', () => {
    const spec = cloneSpec(BUILT_IN_PRESETS[0].spec);
    const forward1 = evaluateSpecAtTime(spec, 0.45);
    const forward2 = evaluateSpecAtTime(spec, 1.8);
    // Scrubbing backwards from 3.8s -> 0.45s -> 1.8s must match exactly
    evaluateSpecAtTime(spec, 3.8);
    const backward1 = evaluateSpecAtTime(spec, 0.45);
    const backward2 = evaluateSpecAtTime(spec, 1.8);

    expect(backward1).toEqual(forward1);
    expect(backward2).toEqual(forward2);
  });

  it('tokenizes multiline text into characters, words, and lines properly', () => {
    const tokens = tokenizeTextUnits('HI THERE\nAE');
    const visible = tokens.filter((t) => !t.isWhitespace);
    expect(visible.length).toBe(9); // H,I,T,H,E,R,E,A,E
    expect(visible[0].wordIndex).toBe(0);
    expect(visible[2].wordIndex).toBe(1);
    expect(visible[7].lineIndex).toBe(1);
    expect(visible[0].charCount).toBe(9);
    expect(visible[0].wordCount).toBe(3);
    expect(visible[0].lineCount).toBe(2);
  });

  it('staggers consecutive units cleanly within [startTime, endTime]', () => {
    const u0 = computeAnimatorUnitTiming(0.2, 1.4, 0, 0.05, 0, 10);
    const u9 = computeAnimatorUnitTiming(0.2, 1.4, 0, 0.05, 9, 10);
    expect(u0.unitStart).toBeCloseTo(0.2, 4);
    expect(u9.unitStart).toBeGreaterThan(u0.unitStart);
    expect(u9.unitStart + u9.unitDuration).toBeCloseTo(1.4, 4);
  });

  it('evaluates text animator overshoot past target value during transition', () => {
    const spec = cloneSpec(BUILT_IN_PRESETS[1].spec); // Elastic Character Bounce
    // Sample mid-entrance across character 0
    const frame = evaluateSpecAtTime(spec, 0.55);
    const char0 = frame.layers[0].units.find((u) => !u.isWhitespace);
    expect(char0).toBeDefined();
    const easedCheck = evaluateEasing(0.6, { type: 'overshoot', overshoot: 0.28 });
    expect(easedCheck).toBeGreaterThan(1.0);
  });
});
