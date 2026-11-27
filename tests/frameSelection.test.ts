import { describe, expect, it } from 'vitest';
import { selectAdaptiveTimestamps, type MotionSample } from '../src/video/frameExtractor';

describe('Adaptive Motion-Burst Frame Selection', () => {
  it('packs denser frames around motion bursts and transitions rather than uniform 1 FPS', () => {
    // 10-second video with mostly static frames except a burst between 2.4s and 3.1s
    const samples: MotionSample[] = [];
    for (let i = 0; i <= 50; i++) {
      const t = (i / 50) * 10;
      const inBurst = t >= 2.4 && t <= 3.1;
      const isTransition = Math.abs(t - 2.4) < 0.15;
      samples.push({
        timestamp: t,
        motionScore: isTransition ? 0.35 : inBurst ? 0.12 : 0.002,
      });
    }

    const selected = selectAdaptiveTimestamps(samples, {
      rangeStart: 0,
      rangeEnd: 10,
      samplingDensity: 'balanced',
      analysisDetail: 'medium',
      motionDetectionEnabled: true,
    });

    expect(selected.length).toBeGreaterThan(8);
    expect(selected.length).toBeLessThanOrEqual(20); // Budget for balanced + medium

    const burstFrames = selected.filter(
      (f) => f.timestamp >= 2.2 && f.timestamp <= 3.3
    );
    const staticHoldFrames = selected.filter(
      (f) => f.timestamp >= 5.0 && f.timestamp <= 8.5
    );

    // Denser concentration in the 1.1s motion burst than in a 3.5s static hold
    expect(burstFrames.length).toBeGreaterThan(staticHoldFrames.length);
    expect(selected.some((f) => f.reason === 'transition')).toBe(true);
    expect(selected[0].timestamp).toBe(0);
    expect(selected[selected.length - 1].timestamp).toBe(10);
  });
});
