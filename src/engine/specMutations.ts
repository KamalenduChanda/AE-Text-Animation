import type {
  AnimatableProperty,
  AnimationLayer,
  AnimationSpec,
  AnimatorPropertyKey,
  AnimatorPropertySpec,
  DifferenceRecommendation,
  EasingSpec,
  EffectType,
  Keyframe,
  LayerEffectSpec,
  ProjectState,
  TextAnimatorSpec,
} from '../types/animation';
import { BUILT_IN_PRESETS, cloneSpec } from './presets';

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createDefaultProjectState(): ProjectState {
  const now = new Date().toISOString();
  const baseSpec = cloneSpec(BUILT_IN_PRESETS[0].spec);
  return {
    id: uid('proj'),
    name: 'Kinetic Slide Project',
    createdAt: now,
    updatedAt: now,
    spec: baseSpec,
    selectedLayerId: baseSpec.layers[baseSpec.layers.length - 1]?.id ?? null,
    versions: [
      {
        id: uid('ver'),
        name: 'v1 — Initial Preset',
        createdAt: now,
        source: 'preset',
        spec: cloneSpec(baseSpec),
      },
    ],
    chatHistory: [],
  };
}

export interface HistoryStack {
  past: AnimationSpec[];
  future: AnimationSpec[];
}

export function pushHistory(
  history: HistoryStack,
  currentSpec: AnimationSpec,
  maxSteps = 40
): HistoryStack {
  const past = [...history.past, cloneSpec(currentSpec)];
  if (past.length > maxSteps) past.shift();
  return {
    past,
    future: [],
  };
}

export function undoSpec(
  history: HistoryStack,
  currentSpec: AnimationSpec
): { spec: AnimationSpec; history: HistoryStack } | null {
  if (history.past.length === 0) return null;
  const previous = history.past[history.past.length - 1];
  return {
    spec: cloneSpec(previous),
    history: {
      past: history.past.slice(0, -1),
      future: [cloneSpec(currentSpec), ...history.future],
    },
  };
}

export function redoSpec(
  history: HistoryStack,
  currentSpec: AnimationSpec
): { spec: AnimationSpec; history: HistoryStack } | null {
  if (history.future.length === 0) return null;
  const next = history.future[0];
  return {
    spec: cloneSpec(next),
    history: {
      past: [...history.past, cloneSpec(currentSpec)],
      future: history.future.slice(1),
    },
  };
}

export function updateLayerInSpec(
  spec: AnimationSpec,
  layerId: string,
  updater: (layer: AnimationLayer) => AnimationLayer
): AnimationSpec {
  return {
    ...spec,
    layers: spec.layers.map((layer) =>
      layer.id === layerId ? updater(layer) : layer
    ),
  };
}

export function addTextLayerToSpec(
  spec: AnimationSpec,
  text = 'NEW TEXT LAYER'
): { spec: AnimationSpec; newLayerId: string } {
  const id = uid('layer-text');
  const newLayer: AnimationLayer = {
    id,
    name: `Text Layer ${spec.layers.length + 1}`,
    type: 'text',
    enabled: true,
    locked: false,
    inPoint: 0,
    outPoint: spec.composition.duration,
    blendMode: 'normal',
    baseTransform: {
      x: Math.round(spec.composition.width / 2),
      y: Math.round(spec.composition.height / 2 + 120),
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      opacity: 100,
      tracking: 0,
      blur: 0,
    },
    textStyle: {
      text,
      fontFamily: 'Inter',
      fontWeight: 700,
      fontSize: 64,
      fillColor: '#e2e8f0',
      strokeColor: '#000000',
      strokeWidth: 0,
      textAlign: 'center',
      lineHeight: 1.15,
    },
    keyframes: {},
    textAnimators: [
      {
        id: uid('anim'),
        name: 'Slide & Fade In',
        enabled: true,
        target: 'word',
        order: 'forward',
        startTime: 0.2,
        endTime: Math.min(1.2, spec.composition.duration * 0.7),
        delay: 0,
        stagger: 0.08,
        easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
        overshoot: 0,
        properties: [
          {
            id: uid('prop-op'),
            property: 'opacity',
            initialValue: 0,
            finalValue: 100,
            startTime: 0.2,
            endTime: Math.min(1.0, spec.composition.duration * 0.6),
            easing: { type: 'easeOut' },
            delay: 0,
            stagger: 0.08,
            animationTarget: 'word',
            confidenceLevel: 1,
          },
          {
            id: uid('prop-py'),
            property: 'positionY',
            initialValue: 40,
            finalValue: 0,
            startTime: 0.2,
            endTime: Math.min(1.2, spec.composition.duration * 0.7),
            easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
            delay: 0,
            stagger: 0.08,
            animationTarget: 'word',
            confidenceLevel: 1,
          },
        ],
      },
    ],
    effects: [],
  };
  return {
    spec: {
      ...spec,
      layers: [...spec.layers, newLayer],
    },
    newLayerId: id,
  };
}

export function addShapeLayerToSpec(
  spec: AnimationSpec
): { spec: AnimationSpec; newLayerId: string } {
  const id = uid('layer-shape');
  const newLayer: AnimationLayer = {
    id,
    name: `Accent Shape ${spec.layers.length + 1}`,
    type: 'shape',
    enabled: true,
    locked: false,
    inPoint: 0,
    outPoint: spec.composition.duration,
    blendMode: 'normal',
    baseTransform: {
      x: Math.round(spec.composition.width / 2),
      y: Math.round(spec.composition.height / 2 + 95),
      scaleX: 100,
      scaleY: 100,
      rotation: 0,
      opacity: 100,
      tracking: 0,
      blur: 0,
    },
    shapeStyle: {
      kind: 'roundedRect',
      width: 420,
      height: 8,
      cornerRadius: 4,
      fillColor: '#38bdf8',
      strokeColor: '#38bdf8',
      strokeWidth: 0,
    },
    keyframes: {
      scaleX: [
        {
          id: uid('kf'),
          time: 0.15,
          value: 0,
          easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
        },
        {
          id: uid('kf'),
          time: Math.min(1.0, spec.composition.duration * 0.5),
          value: 100,
          easing: { type: 'easeInOut' },
        },
      ],
    },
    textAnimators: [],
    effects: [],
  };
  return {
    spec: {
      ...spec,
      layers: [newLayer, ...spec.layers],
    },
    newLayerId: id,
  };
}

export function upsertKeyframe(
  spec: AnimationSpec,
  layerId: string,
  property: AnimatableProperty,
  time: number,
  value: number,
  easing: EasingSpec = { type: 'easeOut' },
  keyframeId?: string
): AnimationSpec {
  const clampedTime = Math.max(0, Math.min(spec.composition.duration, Number(time.toFixed(3))));
  return updateLayerInSpec(spec, layerId, (layer) => {
    const existing = layer.keyframes[property] ? [...layer.keyframes[property]!] : [];
    const matchIdx = keyframeId
      ? existing.findIndex((k) => k.id === keyframeId)
      : existing.findIndex((k) => Math.abs(k.time - clampedTime) < 0.02);

    if (matchIdx >= 0) {
      existing[matchIdx] = {
        ...existing[matchIdx],
        time: clampedTime,
        value,
        easing,
      };
    } else {
      existing.push({
        id: keyframeId || uid('kf'),
        time: clampedTime,
        value,
        easing,
      });
    }
    existing.sort((a, b) => a.time - b.time);

    return {
      ...layer,
      keyframes: {
        ...layer.keyframes,
        [property]: existing,
      },
    };
  });
}

export function deleteKeyframe(
  spec: AnimationSpec,
  layerId: string,
  property: AnimatableProperty,
  keyframeId: string
): AnimationSpec {
  return updateLayerInSpec(spec, layerId, (layer) => {
    const list = (layer.keyframes[property] ?? []).filter((k) => k.id !== keyframeId);
    const nextKeyframes = { ...layer.keyframes };
    if (list.length === 0) {
      delete nextKeyframes[property];
    } else {
      nextKeyframes[property] = list;
    }
    return {
      ...layer,
      keyframes: nextKeyframes,
    };
  });
}

export function addTextAnimator(
  spec: AnimationSpec,
  layerId: string,
  name = 'Custom Animator'
): AnimationSpec {
  return updateLayerInSpec(spec, layerId, (layer) => {
    const newAnim: TextAnimatorSpec = {
      id: uid('anim'),
      name,
      enabled: true,
      target: 'character',
      order: 'forward',
      startTime: 0.2,
      endTime: Math.min(1.4, spec.composition.duration),
      delay: 0,
      stagger: 0.04,
      easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
      overshoot: 0,
      properties: [
        {
          id: uid('prop'),
          property: 'opacity',
          initialValue: 0,
          finalValue: 100,
          startTime: 0.2,
          endTime: Math.min(1.4, spec.composition.duration),
          easing: { type: 'easeOut' },
          delay: 0,
          stagger: 0.04,
          animationTarget: 'character',
          confidenceLevel: 1,
        },
        {
          id: uid('prop'),
          property: 'positionY',
          initialValue: 45,
          finalValue: 0,
          startTime: 0.2,
          endTime: Math.min(1.4, spec.composition.duration),
          easing: { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
          delay: 0,
          stagger: 0.04,
          animationTarget: 'character',
          confidenceLevel: 1,
        },
      ],
    };
    return {
      ...layer,
      textAnimators: [...layer.textAnimators, newAnim],
    };
  });
}

export function addAnimatorProperty(
  spec: AnimationSpec,
  layerId: string,
  animatorId: string,
  property: AnimatorPropertyKey
): AnimationSpec {
  const defaults: Record<AnimatorPropertyKey, { init: number; fin: number }> = {
    positionX: { init: -80, fin: 0 },
    positionY: { init: 60, fin: 0 },
    scale: { init: 30, fin: 100 },
    scaleX: { init: 45, fin: 100 },
    scaleY: { init: 25, fin: 100 },
    rotation: { init: -25, fin: 0 },
    skewX: { init: -28, fin: 0 },
    opacity: { init: 0, fin: 100 },
    blur: { init: 14, fin: 0 },
    tracking: { init: 180, fin: 0 },
    fontWeight: { init: 200, fin: 800 },
  };
  const d = defaults[property];
  return updateLayerInSpec(spec, layerId, (layer) => ({
    ...layer,
    textAnimators: layer.textAnimators.map((anim) => {
      if (anim.id !== animatorId) return anim;
      const newProp: AnimatorPropertySpec = {
        id: uid('prop'),
        property,
        initialValue: d.init,
        finalValue: d.fin,
        startTime: anim.startTime,
        endTime: anim.endTime,
        easing: anim.easing,
        delay: anim.delay,
        stagger: anim.stagger,
        animationTarget: anim.target,
        confidenceLevel: 1,
      };
      return {
        ...anim,
        properties: [...anim.properties, newProp],
      };
    }),
  }));
}

export function addEffectToLayer(
  spec: AnimationSpec,
  layerId: string,
  type: EffectType
): AnimationSpec {
  const defaultParams: Record<EffectType, Record<string, number | string | boolean>> = {
    gaussianBlur: { radius: 8 },
    dropShadow: { color: '#000000', opacity: 0.6, distance: 14, angle: 135, blur: 22 },
    glow: { color: '#38bdf8', intensity: 0.7, radius: 26 },
    motionBlur: { shutterAngle: 180 },
    gradientOverlay: { startColor: '#f8fafc', endColor: '#38bdf8' },
    rgbSplit: { offset: 12, pulse: 1 },
    glitchSlice: { slices: 10, amount: 34 },
    pixelate: { maxBlock: 28, duration: 1.6 },
    crtScanlines: {},
    extrude3d: { depth: 14, stepX: 1.4, stepY: 1.4, color: '#1e293b' },
    waveDistort: { amplitude: 20, frequency: 0.03, speed: 4.0, settle: false },
    lightSweep: { speed: 0.85, width: 0.18, color: 'rgba(255,255,255,0.85)' },
    echoTrail: { copies: 4, interval: 0.08 },
    posterizeTime: { fps: 6 },
    particleDissolve: { count: 70, color: '#fb923c', windX: 140, windY: -65, duration: 2.2 },
    strokeDraw: { startTime: 0.15, endTime: 1.8, strokeColor: '#f8fafc' },
    marquee: { speed: 220, alternate: false },
    orbitRing: { radius: 230, speed: 1.0 },
    karaokeBox: { pillColor: '#38bdf8', activeTextColor: '#090d16' },
    strobeInvert: { rate: 6 },
  };

  return updateLayerInSpec(spec, layerId, (layer) => {
    const newFx: LayerEffectSpec = {
      id: uid('fx'),
      type,
      enabled: true,
      params: { ...defaultParams[type] },
    };
    return {
      ...layer,
      effects: [...layer.effects, newFx],
    };
  });
}

export function scaleAnimationTiming(
  spec: AnimationSpec,
  factor: number
): AnimationSpec {
  const safeFactor = Math.max(0.2, Math.min(4.0, factor));
  const nextDuration = Number(
    Math.max(0.5, spec.composition.duration * safeFactor).toFixed(2)
  );

  return {
    ...spec,
    composition: {
      ...spec.composition,
      duration: nextDuration,
    },
    layers: spec.layers.map((layer) => {
      const nextKeyframes: Partial<Record<AnimatableProperty, Keyframe[]>> = {};
      for (const [k, kfs] of Object.entries(layer.keyframes)) {
        if (kfs) {
          nextKeyframes[k as AnimatableProperty] = kfs.map((kf) => ({
            ...kf,
            time: Number((kf.time * safeFactor).toFixed(3)),
          }));
        }
      }
      return {
        ...layer,
        inPoint: Number((layer.inPoint * safeFactor).toFixed(3)),
        outPoint: Number((layer.outPoint * safeFactor).toFixed(3)),
        keyframes: nextKeyframes,
        textAnimators: layer.textAnimators.map((anim) => ({
          ...anim,
          startTime: Number((anim.startTime * safeFactor).toFixed(3)),
          endTime: Number((anim.endTime * safeFactor).toFixed(3)),
          delay: Number((anim.delay * safeFactor).toFixed(3)),
          stagger: Number((anim.stagger * safeFactor).toFixed(3)),
          properties: anim.properties.map((p) => ({
            ...p,
            startTime: Number((p.startTime * safeFactor).toFixed(3)),
            endTime: Number((p.endTime * safeFactor).toFixed(3)),
            delay: Number((p.delay * safeFactor).toFixed(3)),
            stagger: Number((p.stagger * safeFactor).toFixed(3)),
          })),
        })),
      };
    }),
  };
}

export function applyDifferenceRecommendations(
  spec: AnimationSpec,
  recs: DifferenceRecommendation[]
): AnimationSpec {
  let next = cloneSpec(spec);

  for (const rec of recs) {
    const patch = rec.specPatch;
    if (!patch || typeof patch !== 'object') continue;

    if ('compositionUpdates' in patch && patch.compositionUpdates) {
      next.composition = { ...next.composition, ...patch.compositionUpdates };
    }

    const targetLayerId =
      ('layerId' in patch && patch.layerId) || next.layers[0]?.id;

    if (!targetLayerId) continue;

    next = updateLayerInSpec(next, targetLayerId, (layer) => {
      let updated = { ...layer };

      if ('layerTransformUpdates' in patch && patch.layerTransformUpdates) {
        updated.baseTransform = {
          ...updated.baseTransform,
          ...patch.layerTransformUpdates,
        };
      }

      if ('animatorUpdates' in patch && patch.animatorUpdates && updated.textAnimators[0]) {
        const animUpd = patch.animatorUpdates;
        updated.textAnimators = updated.textAnimators.map((anim, idx) =>
          idx === 0 ? { ...anim, ...animUpd } : anim
        );
      }

      if ('propertyUpdates' in patch && Array.isArray(patch.propertyUpdates)) {
        updated.textAnimators = updated.textAnimators.map((anim, idx) => {
          if (idx !== 0) return anim;
          const nextProps = anim.properties.map((p) => {
            const match = patch.propertyUpdates!.find(
              (u) => (u.id && u.id === p.id) || (u.property && u.property === p.property)
            );
            return match ? { ...p, ...match } : p;
          });
          return { ...anim, properties: nextProps };
        });
      }

      return updated;
    });
  }

  return next;
}

/**
 * Deterministic check to ensure major structural or destructive animation changes
 * always trigger confirmation before overwriting the active animation.
 */
export function isMajorSpecChange(
  prevSpec: AnimationSpec,
  nextSpec: AnimationSpec
): boolean {
  if (prevSpec.layers.length !== nextSpec.layers.length) return true;

  for (let i = 0; i < prevSpec.layers.length; i++) {
    const a = prevSpec.layers[i];
    const b = nextSpec.layers[i];
    if (!a || !b) return true;
    if (a.type !== b.type) return true;
    if (a.textStyle?.text !== b.textStyle?.text) return true;
    if (a.textAnimators.length !== b.textAnimators.length) return true;

    const aProps = a.textAnimators
      .flatMap((an) => an.properties.map((p) => p.property))
      .sort()
      .join(',');
    const bProps = b.textAnimators
      .flatMap((an) => an.properties.map((p) => p.property))
      .sort()
      .join(',');
    if (aProps !== bProps) return true;

    const aTargets = a.textAnimators.map((an) => an.target).join(',');
    const bTargets = b.textAnimators.map((an) => an.target).join(',');
    if (aTargets !== bTargets) return true;
  }

  return false;
}
