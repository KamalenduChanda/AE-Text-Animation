import { describe, expect, it } from 'vitest';
import { reconstructSpecFromAnalysis } from '../src/engine/reconstructor';
import { evaluateSpecAtTime } from '../src/engine/evaluator';
import type { VideoAnalysisResult } from '../src/types/animation';

describe('Video Analysis Reconstructor', () => {
  it('converts Gemini VideoAnalysisResult into canonical editable AnimationSpec and normalizes units', () => {
    const mockAnalysis: VideoAnalysisResult = {
      summary: 'Word-staggered rise with subtle glow and fade exit.',
      overallConfidence: 0.82,
      uncertainProperties: ['Exact blur radius at t=0.0s'],
      background: {
        primaryColor: '#090d16',
        secondaryColor: '#1e1b4b',
        hasGradient: true,
        gradientAngle: 135,
        description: 'Dark navy gradient',
      },
      compositionEstimate: { duration: 3.6, fps: 60 },
      timelineObservations: {
        textAppearance: 'Words slide up from +60px and fade in',
        textDisappearance: 'Soft fade out at 2.8s',
        sequencing: 'Word-by-word forward',
        positionAndDirection: 'Upward Y translation',
        scaleAndRotation: 'Slight scale pop 85% to 100%',
        opacity: '0 to 100%',
        blur: '12px to 0px',
        trackingAndLetterSpacing: 'Static',
        easing: 'Cubic bezier ease out',
        overshoot: 'None',
        staggerTiming: '0.09s per word',
        transitionDuration: '0.9s',
        backgroundAndColor: 'White text on dark navy gradient',
        visualEffects: 'Subtle cyan glow and drop shadow',
        startAndEndTimes: '0.15s to 1.05s entrance, 2.8s to 3.4s exit',
      },
      layers: [
        {
          layerName: 'Main Title',
          textContent: 'STUDIO RECREATE',
          estimatedFontFamily: 'Montserrat',
          estimatedFontWeight: 800,
          estimatedFontSize: 110,
          textColor: '#ffffff',
          textAlign: 'center',
          sequencingMode: 'word',
          sequencingOrder: 'forward',
          appearanceDescription: 'Slide up',
          disappearanceDescription: 'Fade out',
          movementDirection: 'Bottom to center',
          visualEffects: ['Drop shadow', 'Cyan glow'],
          animationStartTime: 0.15,
          animationEndTime: 1.05,
          transitionDuration: 0.9,
          staggerTiming: 0.09,
          overshootAmount: 0,
          properties: [
            {
              id: 'p1',
              property: 'opacity',
              initialValue: 0,
              finalValue: 1, // Fractional 0..1 from AI should normalize to 100!
              startTime: 0.15,
              endTime: 1.0,
              easing: { type: 'easeOut' },
              delay: 0,
              stagger: 0.09,
              animationTarget: 'word',
              confidenceLevel: 0.9,
            },
            {
              id: 'p2',
              property: 'scale',
              initialValue: 0.85,
              finalValue: 1.0, // Fractional 0..1 scale should normalize to 85 -> 100!
              startTime: 0.15,
              endTime: 1.05,
              easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
              delay: 0,
              stagger: 0.09,
              animationTarget: 'word',
              confidenceLevel: 0.72,
              isEstimated: true,
              uncertaintyNote: 'Scale slight, estimated from bounding box growth.',
            },
            {
              id: 'p3',
              property: 'opacity',
              initialValue: 100,
              finalValue: 0,
              startTime: 2.8,
              endTime: 3.4,
              easing: { type: 'easeInOut' },
              delay: 0,
              stagger: 0.06,
              animationTarget: 'word',
              confidenceLevel: 0.85,
            },
          ],
        },
      ],
    };

    const spec = reconstructSpecFromAnalysis(mockAnalysis, {
      width: 1920,
      height: 1080,
      duration: 3.6,
      fps: 60,
      fileName: 'hero_reference.mp4',
    });

    expect(spec.source).toBe('ai-video-recreation');
    expect(spec.composition.name).toBe('hero_reference');
    expect(spec.composition.backgroundGradient?.enabled).toBe(true);
    expect(spec.layers.length).toBe(1);

    const layer = spec.layers[0];
    expect(layer.effects.some((e) => e.type === 'dropShadow')).toBe(true);
    expect(layer.effects.some((e) => e.type === 'glow')).toBe(true);
    expect(layer.textAnimators.length).toBe(2); // Entrance + Exit grouped cleanly!

    const entranceScale = layer.textAnimators[0].properties.find(
      (p) => p.property === 'scale'
    );
    expect(entranceScale?.initialValue).toBe(85);
    expect(entranceScale?.finalValue).toBe(100);
    expect(entranceScale?.isEstimated).toBe(true);

    const atStart = evaluateSpecAtTime(spec, 0);
    const atHold = evaluateSpecAtTime(spec, 2.0);
    const atEnd = evaluateSpecAtTime(spec, 3.6);

    const startUnit = atStart.layers[0].units.find((u) => !u.isWhitespace)!;
    const holdUnit = atHold.layers[0].units.find((u) => !u.isWhitespace)!;
    const endUnit = atEnd.layers[0].units.find((u) => !u.isWhitespace)!;

    expect(startUnit.opacity).toBe(0);
    expect(holdUnit.opacity).toBe(100);
    expect(endUnit.opacity).toBe(0);
  });

  it('coerces non-array Gemini outputs (object properties, string visualEffects, string easing, single-object layers) without throwing', () => {
    const looseAiPayload = {
      summary: 'Loose JSON test',
      overallConfidence: 0.75,
      uncertainProperties: 'Exact blur radius',
      layers: {
        layerName: 'Hero',
        textContent: 'HELLO',
        visualEffects: 'Glow, Drop Shadow',
        properties: {
          opacity: { initialValue: 0, finalValue: 100, startTime: 0.1, endTime: 0.8, easing: 'easeOut' },
          positionY: { initialValue: 40, finalValue: 0, startTime: 0.1, endTime: 0.9, easing: 'overshoot' },
        },
      },
    } as unknown as VideoAnalysisResult;

    const spec = reconstructSpecFromAnalysis(looseAiPayload, {
      width: 1920,
      height: 1080,
      duration: 3.0,
    });

    expect(spec.layers.length).toBe(1);
    expect(spec.layers[0].effects.some((e) => e.type === 'glow')).toBe(true);
    expect(spec.layers[0].effects.some((e) => e.type === 'dropShadow')).toBe(true);
    expect(spec.layers[0].textAnimators[0].properties.length).toBe(2);
    expect(spec.layers[0].textAnimators[0].properties[1].easing.type).toBe('overshoot');
  });
});
