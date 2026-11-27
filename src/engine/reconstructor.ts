import type {
  AnimationLayer,
  AnimationSpec,
  AnimatorPropertyKey,
  AnimatorPropertySpec,
  AnimatorTarget,
  EasingSpec,
  LayerEffectSpec,
  TextAnimatorSpec,
  VideoAnalysisResult,
} from '../types/animation';

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizePropertyUnits(
  key: AnimatorPropertyKey,
  val: number
): number {
  if (!Number.isFinite(val)) return key === 'opacity' || key === 'scale' ? 100 : 0;
  if (key === 'blur') {
    return Math.max(0, Math.min(200, val));
  }
  return val;
}

function normalizeScalePair(
  initVal: number,
  finalVal: number
): { initialValue: number; finalValue: number } {
  const maxAbs = Math.max(Math.abs(initVal), Math.abs(finalVal));
  if (maxAbs > 0 && maxAbs <= 3.5) {
    return {
      initialValue: Number((initVal * 100).toFixed(2)),
      finalValue: Number((finalVal * 100).toFixed(2)),
    };
  }
  return {
    initialValue: Math.max(0, Math.min(500, initVal)),
    finalValue: Math.max(0, Math.min(500, finalVal)),
  };
}

function normalizeOpacityPair(
  initVal: number,
  finalVal: number
): { initialValue: number; finalValue: number } {
  const maxAbs = Math.max(Math.abs(initVal), Math.abs(finalVal));
  if (maxAbs > 0 && maxAbs <= 1.0) {
    return {
      initialValue: Number((initVal * 100).toFixed(2)),
      finalValue: Number((finalVal * 100).toFixed(2)),
    };
  }
  return {
    initialValue: Math.max(0, Math.min(100, initVal)),
    finalValue: Math.max(0, Math.min(100, finalVal)),
  };
}

function sanitizeEasing(easing?: EasingSpec, fallbackOvershoot = 0): EasingSpec {
  if (!easing || !easing.type) {
    return fallbackOvershoot > 0
      ? { type: 'overshoot', overshoot: fallbackOvershoot }
      : { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] };
  }
  return easing;
}

function buildEffectsFromDescriptions(descriptions: string[]): LayerEffectSpec[] {
  const effects: LayerEffectSpec[] = [];
  const lower = descriptions.map((d) => d.toLowerCase()).join(' | ');

  if (lower.includes('shadow')) {
    effects.push({
      id: uid('fx-shadow'),
      type: 'dropShadow',
      enabled: true,
      params: {
        color: '#000000',
        opacity: 0.55,
        distance: 12,
        angle: 135,
        blur: 20,
      },
    });
  }
  if (lower.includes('glow') || lower.includes('neon') || lower.includes('bloom')) {
    effects.push({
      id: uid('fx-glow'),
      type: 'glow',
      enabled: true,
      params: {
        color: '#38bdf8',
        intensity: 0.7,
        radius: 26,
      },
    });
  }
  if (lower.includes('motion blur')) {
    effects.push({
      id: uid('fx-mblur'),
      type: 'motionBlur',
      enabled: true,
      params: {
        shutterAngle: 180,
      },
    });
  }
  return effects;
}

export function reconstructSpecFromAnalysis(
  analysis: VideoAnalysisResult,
  videoMeta?: {
    width?: number;
    height?: number;
    duration?: number;
    fps?: number;
    fileName?: string;
  }
): AnimationSpec {
  const compWidth =
    videoMeta?.width && videoMeta.width >= 320
      ? videoMeta.width >= 1080
        ? videoMeta.width
        : videoMeta.height && videoMeta.height > videoMeta.width
          ? 1080
          : 1920
      : 1920;

  const compHeight =
    videoMeta?.height && videoMeta.width
      ? Math.round((compWidth * videoMeta.height) / Math.max(1, videoMeta.width))
      : 1080;

  const duration = Math.max(
    1.0,
    Number(
      (
        videoMeta?.duration ||
        analysis.compositionEstimate?.duration ||
        4.0
      ).toFixed(2)
    )
  );

  const compFps = Math.max(
    24,
    Math.min(120, Math.round(videoMeta?.fps || analysis.compositionEstimate?.fps || 60))
  );

  const analyzedLayers =
    analysis.layers && analysis.layers.length > 0
      ? analysis.layers
      : [
          {
            layerName: 'Recreated Title',
            textContent: 'RECREATED TEXT',
            estimatedFontFamily: 'Montserrat',
            estimatedFontWeight: 700,
            estimatedFontSize: 96,
            textColor: '#ffffff',
            textAlign: 'center' as const,
            sequencingMode: 'word' as AnimatorTarget,
            sequencingOrder: 'forward' as const,
            appearanceDescription: analysis.timelineObservations?.textAppearance || 'Fade and slide in',
            disappearanceDescription: analysis.timelineObservations?.textDisappearance || 'Hold',
            movementDirection: analysis.timelineObservations?.positionAndDirection || 'Bottom to center',
            visualEffects: [],
            animationStartTime: 0.15,
            animationEndTime: Math.min(1.4, duration * 0.6),
            transitionDuration: 0.9,
            staggerTiming: 0.08,
            overshootAmount: 0,
            properties: [],
          },
        ];

  const layers: AnimationLayer[] = analyzedLayers.map((al, index) => {
    const layerCount = analyzedLayers.length;
    const verticalOffset =
      layerCount === 1
        ? 0
        : (index - (layerCount - 1) / 2) * (compHeight * 0.14);

    const fontSize = Math.max(
      24,
      Math.min(260, Math.round(al.estimatedFontSize || (index === 0 ? 96 : 56)))
    );

    const normalizedProps: AnimatorPropertySpec[] = (al.properties || []).map((p) => {
      let initialValue = p.initialValue;
      let finalValue = p.finalValue;

      if (p.property === 'scale') {
        const pair = normalizeScalePair(initialValue, finalValue);
        initialValue = pair.initialValue;
        finalValue = pair.finalValue;
      } else if (p.property === 'opacity') {
        const pair = normalizeOpacityPair(initialValue, finalValue);
        initialValue = pair.initialValue;
        finalValue = pair.finalValue;
      } else {
        initialValue = normalizePropertyUnits(p.property, initialValue);
        finalValue = normalizePropertyUnits(p.property, finalValue);
      }

      const startTime = Math.max(
        0,
        Math.min(duration - 0.05, Number.isFinite(p.startTime) ? p.startTime : al.animationStartTime ?? 0.15)
      );
      const endTime = Math.max(
        startTime + 0.05,
        Math.min(duration, Number.isFinite(p.endTime) ? p.endTime : al.animationEndTime ?? 1.2)
      );

      return {
        id: p.id || uid('prop'),
        property: p.property,
        initialValue,
        finalValue,
        startTime,
        endTime,
        easing: sanitizeEasing(p.easing, al.overshootAmount),
        delay: Math.max(0, Number.isFinite(p.delay) ? p.delay : 0),
        stagger: Math.max(0, Number.isFinite(p.stagger) ? p.stagger : al.staggerTiming ?? 0.05),
        animationTarget: p.animationTarget || al.sequencingMode || 'word',
        confidenceLevel: Math.max(0, Math.min(1, p.confidenceLevel ?? analysis.overallConfidence ?? 0.7)),
        isEstimated: p.isEstimated ?? (p.confidenceLevel !== undefined && p.confidenceLevel < 0.65),
        uncertaintyNote: p.uncertaintyNote,
      };
    });

    // If Gemini returned empty property list, build a sensible fallback from the layer summary
    if (normalizedProps.length === 0) {
      const sTime = Math.max(0, al.animationStartTime ?? 0.15);
      const eTime = Math.max(sTime + 0.1, Math.min(duration, al.animationEndTime ?? 1.2));
      normalizedProps.push(
        {
          id: uid('prop-op'),
          property: 'opacity',
          initialValue: 0,
          finalValue: 100,
          startTime: sTime,
          endTime: eTime,
          easing: sanitizeEasing(undefined, al.overshootAmount),
          delay: 0,
          stagger: al.staggerTiming ?? 0.06,
          animationTarget: al.sequencingMode || 'word',
          confidenceLevel: 0.6,
          isEstimated: true,
          uncertaintyNote: 'Synthesized default opacity reveal from layer summary.',
        },
        {
          id: uid('prop-py'),
          property: 'positionY',
          initialValue: 50,
          finalValue: 0,
          startTime: sTime,
          endTime: eTime,
          easing: sanitizeEasing(undefined, al.overshootAmount),
          delay: 0,
          stagger: al.staggerTiming ?? 0.06,
          animationTarget: al.sequencingMode || 'word',
          confidenceLevel: 0.55,
          isEstimated: true,
          uncertaintyNote: 'Synthesized slide offset from layer summary.',
        }
      );
    }

    // Group properties into entrance vs exit animators cleanly if any property clearly represents exit (opacity 100 -> 0 or later time window)
    const entranceProps: AnimatorPropertySpec[] = [];
    const exitProps: AnimatorPropertySpec[] = [];

    for (const prop of normalizedProps) {
      const looksLikeExit =
        (prop.property === 'opacity' && prop.initialValue > prop.finalValue && prop.startTime > duration * 0.45) ||
        (prop.startTime > duration * 0.55 && entranceProps.some((e) => e.property === prop.property));
      if (looksLikeExit) {
        exitProps.push(prop);
      } else {
        entranceProps.push(prop);
      }
    }

    const animators: TextAnimatorSpec[] = [];

    if (entranceProps.length > 0) {
      const minStart = Math.min(...entranceProps.map((p) => p.startTime));
      const maxEnd = Math.max(...entranceProps.map((p) => p.endTime));
      const avgStagger =
        entranceProps.reduce((acc, p) => acc + p.stagger, 0) / entranceProps.length;

      animators.push({
        id: uid('anim-in'),
        name: 'Recreated Entrance',
        enabled: true,
        target: al.sequencingMode || entranceProps[0].animationTarget || 'word',
        order: al.sequencingOrder || 'forward',
        startTime: minStart,
        endTime: maxEnd,
        delay: 0,
        stagger: Number(avgStagger.toFixed(3)),
        easing: entranceProps[0].easing,
        overshoot: Math.max(0, Math.min(1, al.overshootAmount ?? 0)),
        properties: entranceProps,
      });
    }

    if (exitProps.length > 0) {
      const minStart = Math.min(...exitProps.map((p) => p.startTime));
      const maxEnd = Math.max(...exitProps.map((p) => p.endTime));
      const avgStagger =
        exitProps.reduce((acc, p) => acc + p.stagger, 0) / exitProps.length;

      animators.push({
        id: uid('anim-out'),
        name: 'Recreated Exit',
        enabled: true,
        target: exitProps[0].animationTarget || al.sequencingMode || 'word',
        order: 'reverse',
        startTime: minStart,
        endTime: maxEnd,
        delay: 0,
        stagger: Number(avgStagger.toFixed(3)),
        easing: exitProps[0].easing,
        overshoot: 0,
        properties: exitProps,
      });
    }

    return {
      id: uid(`layer-${index + 1}`),
      name: al.layerName || `Recreated Layer ${index + 1}`,
      type: 'text',
      enabled: true,
      locked: false,
      inPoint: 0,
      outPoint: duration,
      blendMode: 'normal',
      baseTransform: {
        x: Math.round(compWidth / 2),
        y: Math.round(compHeight / 2 + verticalOffset),
        scaleX: 100,
        scaleY: 100,
        rotation: 0,
        opacity: 100,
        tracking: 0,
        blur: 0,
      },
      textStyle: {
        text: al.textContent || 'RECREATED TEXT',
        fontFamily: al.estimatedFontFamily || 'Montserrat',
        fontWeight: al.estimatedFontWeight || 700,
        fontSize,
        fillColor: al.textColor || '#ffffff',
        strokeColor: '#000000',
        strokeWidth: 0,
        textAlign: al.textAlign || 'center',
        lineHeight: 1.15,
      },
      keyframes: {},
      textAnimators: animators,
      effects: buildEffectsFromDescriptions(al.visualEffects || []),
    };
  });

  const cleanCompName = (videoMeta?.fileName || 'Recreated_Animation')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .slice(0, 40);

  return {
    schemaVersion: 1,
    source: 'ai-video-recreation',
    notes: analysis.summary,
    composition: {
      id: uid('comp'),
      name: cleanCompName || 'Recreated_Animation',
      width: compWidth,
      height: compHeight,
      fps: compFps,
      duration,
      backgroundColor: analysis.background?.primaryColor || '#090d16',
      backgroundGradient: analysis.background?.hasGradient
        ? {
            enabled: true,
            startColor: analysis.background.primaryColor || '#090d16',
            endColor: analysis.background.secondaryColor || '#1e293b',
            angle: analysis.background.gradientAngle ?? 135,
          }
        : undefined,
    },
    layers,
  };
}
