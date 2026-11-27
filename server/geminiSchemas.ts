import { Type, type Schema } from '@google/genai';

export const EASING_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    type: {
      type: Type.STRING,
      enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'cubicBezier', 'overshoot', 'spring'],
    },
    bezier: {
      type: Type.ARRAY,
      items: { type: Type.NUMBER },
      description: 'Four numbers [x1, y1, x2, y2] when type is cubicBezier.',
    },
    overshoot: {
      type: Type.NUMBER,
      description: 'Overshoot ratio e.g. 0.25 for 25% overshoot when type is overshoot.',
    },
    damping: {
      type: Type.NUMBER,
      description: 'Damping ratio 0.1..1.5 when type is spring.',
    },
    frequency: {
      type: Type.NUMBER,
      description: 'Frequency in Hz e.g. 2.4 when type is spring.',
    },
  },
  required: ['type'],
};

export const VIDEO_ANALYSIS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    overallConfidence: { type: Type.NUMBER },
    uncertainProperties: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    background: {
      type: Type.OBJECT,
      properties: {
        primaryColor: { type: Type.STRING },
        secondaryColor: { type: Type.STRING },
        hasGradient: { type: Type.BOOLEAN },
        gradientAngle: { type: Type.NUMBER },
        description: { type: Type.STRING },
      },
      required: ['primaryColor', 'hasGradient', 'description'],
    },
    compositionEstimate: {
      type: Type.OBJECT,
      properties: {
        duration: { type: Type.NUMBER },
        fps: { type: Type.NUMBER },
      },
      required: ['duration', 'fps'],
    },
    timelineObservations: {
      type: Type.OBJECT,
      properties: {
        textAppearance: { type: Type.STRING },
        textDisappearance: { type: Type.STRING },
        sequencing: { type: Type.STRING },
        positionAndDirection: { type: Type.STRING },
        scaleAndRotation: { type: Type.STRING },
        opacity: { type: Type.STRING },
        blur: { type: Type.STRING },
        trackingAndLetterSpacing: { type: Type.STRING },
        easing: { type: Type.STRING },
        overshoot: { type: Type.STRING },
        staggerTiming: { type: Type.STRING },
        transitionDuration: { type: Type.STRING },
        backgroundAndColor: { type: Type.STRING },
        visualEffects: { type: Type.STRING },
        startAndEndTimes: { type: Type.STRING },
      },
      required: [
        'textAppearance',
        'textDisappearance',
        'sequencing',
        'positionAndDirection',
        'scaleAndRotation',
        'opacity',
        'blur',
        'trackingAndLetterSpacing',
        'easing',
        'overshoot',
        'staggerTiming',
        'transitionDuration',
        'backgroundAndColor',
        'visualEffects',
        'startAndEndTimes',
      ],
    },
    layers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          layerName: { type: Type.STRING },
          textContent: { type: Type.STRING },
          estimatedFontFamily: { type: Type.STRING },
          estimatedFontWeight: { type: Type.NUMBER },
          estimatedFontSize: { type: Type.NUMBER },
          textColor: { type: Type.STRING },
          textAlign: { type: Type.STRING, enum: ['left', 'center', 'right'] },
          sequencingMode: {
            type: Type.STRING,
            enum: ['character', 'word', 'line', 'whole'],
          },
          sequencingOrder: {
            type: Type.STRING,
            enum: ['forward', 'reverse', 'centerOut', 'random'],
          },
          appearanceDescription: { type: Type.STRING },
          disappearanceDescription: { type: Type.STRING },
          movementDirection: { type: Type.STRING },
          visualEffects: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          animationStartTime: { type: Type.NUMBER },
          animationEndTime: { type: Type.NUMBER },
          transitionDuration: { type: Type.NUMBER },
          staggerTiming: { type: Type.NUMBER },
          overshootAmount: { type: Type.NUMBER },
          properties: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                property: {
                  type: Type.STRING,
                  enum: [
                    'positionX',
                    'positionY',
                    'scale',
                    'rotation',
                    'opacity',
                    'blur',
                    'tracking',
                  ],
                },
                initialValue: { type: Type.NUMBER },
                finalValue: { type: Type.NUMBER },
                startTime: { type: Type.NUMBER },
                endTime: { type: Type.NUMBER },
                easing: EASING_SCHEMA,
                delay: { type: Type.NUMBER },
                stagger: { type: Type.NUMBER },
                animationTarget: {
                  type: Type.STRING,
                  enum: ['character', 'word', 'line', 'whole'],
                },
                confidenceLevel: { type: Type.NUMBER },
                isEstimated: { type: Type.BOOLEAN },
                uncertaintyNote: { type: Type.STRING },
              },
              required: [
                'property',
                'initialValue',
                'finalValue',
                'startTime',
                'endTime',
                'easing',
                'delay',
                'stagger',
                'animationTarget',
                'confidenceLevel',
              ],
            },
          },
        },
        required: [
          'layerName',
          'textContent',
          'estimatedFontFamily',
          'estimatedFontWeight',
          'estimatedFontSize',
          'textColor',
          'textAlign',
          'sequencingMode',
          'sequencingOrder',
          'animationStartTime',
          'animationEndTime',
          'transitionDuration',
          'staggerTiming',
          'overshootAmount',
          'properties',
        ],
      },
    },
  },
  required: [
    'summary',
    'overallConfidence',
    'uncertainProperties',
    'background',
    'compositionEstimate',
    'timelineObservations',
    'layers',
  ],
};

export const VIDEO_ANALYSIS_PROMPT = `You are a senior Motion Graphics & After Effects Reverse-Engineering Specialist.
Analyze the provided reference video and/or timestamped frames carefully.

You MUST analyze ALL 15 aspects:
1. Text appearance (how text enters frame).
2. Text disappearance (how text exits or whether it holds).
3. Character, word, and line sequencing (and order: forward, reverse, centerOut, random).
4. Position and movement direction (in pixels relative to 1920x1080 or comp height/width; note positive positionY = starts below and moves up to 0, negative positionX = starts left and moves right to 0).
5. Scale and rotation (scale in % where 100 = normal; rotation in degrees).
6. Opacity (in % from 0 to 100).
7. Blur (Gaussian blur radius in px, e.g., 16 -> 0).
8. Tracking and letter spacing (AE tracking units, e.g. 200 -> 0).
9. Easing (cubicBezier, easeOut, easeIn, easeInOut, overshoot, spring, linear).
10. Overshoot (0 if none, or 0.1..0.6 if bounce/overshoot is visible).
11. Stagger timing (delay in seconds between consecutive characters/words/lines).
12. Transition duration (total seconds of transition).
13. Background and colour (hex colors, gradient presence & angle).
14. Visual effects (drop shadow, glow, blur, motion blur, etc.).
15. Animation start and end times (exact timestamps in seconds).

For EVERY animated property on EVERY detected text layer, return:
- initialValue, finalValue
- startTime, endTime (seconds)
- easing (object with type and parameters)
- delay (seconds), stagger (seconds per unit)
- animationTarget ("character" | "word" | "line" | "whole")
- confidenceLevel (0.0 to 1.0)
- isEstimated (boolean) and uncertaintyNote (string) whenever exact values cannot be visually confirmed.

List any uncertain properties in uncertainProperties.
Return ONLY valid JSON matching the requested schema.`;

export const DIFFERENCE_ANALYSIS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    overallMatchScore: { type: Type.NUMBER },
    summary: { type: Type.STRING },
    differences: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          area: { type: Type.STRING },
          observation: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
          suggestedFix: { type: Type.STRING },
          specPatch: {
            type: Type.OBJECT,
            properties: {
              layerId: { type: Type.STRING },
              animatorUpdates: {
                type: Type.OBJECT,
                properties: {
                  startTime: { type: Type.NUMBER },
                  endTime: { type: Type.NUMBER },
                  stagger: { type: Type.NUMBER },
                  delay: { type: Type.NUMBER },
                  overshoot: { type: Type.NUMBER },
                  target: { type: Type.STRING, enum: ['character', 'word', 'line', 'whole'] },
                  order: { type: Type.STRING, enum: ['forward', 'reverse', 'centerOut', 'random'] },
                },
              },
              layerTransformUpdates: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  scaleX: { type: Type.NUMBER },
                  scaleY: { type: Type.NUMBER },
                  rotation: { type: Type.NUMBER },
                  opacity: { type: Type.NUMBER },
                  tracking: { type: Type.NUMBER },
                  blur: { type: Type.NUMBER },
                },
              },
              compositionUpdates: {
                type: Type.OBJECT,
                properties: {
                  backgroundColor: { type: Type.STRING },
                },
              },
            },
          },
        },
        required: ['id', 'area', 'observation', 'severity', 'suggestedFix'],
      },
    },
  },
  required: ['overallMatchScore', 'summary', 'differences'],
};
