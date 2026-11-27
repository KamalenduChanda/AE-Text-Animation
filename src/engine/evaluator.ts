import type {
  AnimatableProperty,
  AnimationLayer,
  AnimationSpec,
  AnimatorOrder,
  AnimatorPropertySpec,
  EasingSpec,
  Keyframe,
  TextAnimatorSpec,
} from '../types/animation';
import { evaluateEasing } from './easing';

export interface EvaluatedLayerState {
  layer: AnimationLayer;
  visible: boolean;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number; // 0..100
  tracking: number;
  blur: number;
  units: EvaluatedTextUnit[];
}

export interface EvaluatedTextUnit {
  text: string;
  isWhitespace: boolean;
  charIndex: number; // index among non-whitespace chars
  wordIndex: number;
  lineIndex: number;
  xOffset: number;
  yOffset: number;
  scale: number; // percentage (100 = 1.0x)
  rotation: number;
  opacity: number; // 0..100
  tracking: number;
  blur: number;
}

export interface EvaluatedFrame {
  time: number;
  composition: AnimationSpec['composition'];
  layers: EvaluatedLayerState[];
}

export interface TokenizedUnit {
  text: string;
  isWhitespace: boolean;
  charIndex: number;
  wordIndex: number;
  lineIndex: number;
  charCount: number;
  wordCount: number;
  lineCount: number;
}

const tokenCache = new Map<string, TokenizedUnit[]>();

export function tokenizeTextUnits(text: string): TokenizedUnit[] {
  const cached = tokenCache.get(text);
  if (cached) return cached;

  const lines = text.split('\n');
  const rawUnits: Omit<TokenizedUnit, 'charCount' | 'wordCount' | 'lineCount'>[] = [];
  let charIdx = 0;
  let wordIdx = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    let inWord = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const isWs = /\s/.test(ch);
      if (isWs) {
        if (inWord) {
          wordIdx++;
          inWord = false;
        }
        rawUnits.push({
          text: ch,
          isWhitespace: true,
          charIndex: charIdx,
          wordIndex: wordIdx,
          lineIndex: lineIdx,
        });
      } else {
        inWord = true;
        rawUnits.push({
          text: ch,
          isWhitespace: false,
          charIndex: charIdx,
          wordIndex: wordIdx,
          lineIndex: lineIdx,
        });
        charIdx++;
      }
    }
    if (inWord) {
      wordIdx++;
    }
    if (lineIdx < lines.length - 1) {
      rawUnits.push({
        text: '\n',
        isWhitespace: true,
        charIndex: charIdx,
        wordIndex: wordIdx,
        lineIndex: lineIdx,
      });
    }
  }

  const charCount = Math.max(1, charIdx);
  const wordCount = Math.max(1, wordIdx);
  const lineCount = Math.max(1, lines.length);

  const result = rawUnits.map((u) => ({
    ...u,
    charCount,
    wordCount,
    lineCount,
  }));

  if (tokenCache.size > 200) {
    const firstKey = tokenCache.keys().next().value;
    if (firstKey !== undefined) tokenCache.delete(firstKey);
  }
  tokenCache.set(text, result);
  return result;
}

export function evaluateKeyframes(
  keyframes: Keyframe[] | undefined,
  baseValue: number,
  time: number
): number {
  if (!keyframes || keyframes.length === 0) return baseValue;
  if (keyframes.length === 1) return keyframes[0].value;

  const sorted =
    keyframes.length <= 1
      ? keyframes
      : [...keyframes].sort((a, b) => a.time - b.time);

  if (time <= sorted[0].time) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (time >= last.time) return last.value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (time >= a.time && time <= b.time) {
      const span = b.time - a.time;
      if (span <= 1e-6) return b.value;
      const rawT = (time - a.time) / span;
      const eased = evaluateEasing(rawT, a.easing);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return last.value;
}

export function getOrderedUnitIndex(
  index: number,
  count: number,
  order: AnimatorOrder
): number {
  if (count <= 1) return 0;
  switch (order) {
    case 'reverse':
      return count - 1 - index;
    case 'centerOut': {
      const mid = (count - 1) / 2;
      return Math.abs(index - mid);
    }
    case 'random': {
      // Deterministic pseudo-random permutation rank in [0, count - 1]
      const hash = Math.abs(Math.sin((index + 1) * 12.9898) * 43758.5453) % 1;
      return hash * (count - 1);
    }
    case 'forward':
    default:
      return index;
  }
}

export function computeAnimatorUnitTiming(
  startTime: number,
  endTime: number,
  delay: number,
  stagger: number,
  orderedIndex: number,
  count: number
): { unitStart: number; unitDuration: number } {
  const totalSpan = Math.max(0.04, endTime - startTime);
  const effectiveCount = Math.max(1, count);
  const totalStagger = Math.max(0, (effectiveCount - 1) * Math.max(0, stagger));
  const boundedStaggerBudget = Math.min(totalSpan * 0.72, totalStagger);
  const unitDuration = Math.max(0.08, totalSpan - boundedStaggerBudget);
  const unitStart = startTime + delay + orderedIndex * Math.max(0, stagger);
  return { unitStart, unitDuration };
}

export function evaluateAnimatorPropertyAtTime(
  prop: AnimatorPropertySpec,
  animator: TextAnimatorSpec,
  orderedIndex: number,
  unitCount: number,
  time: number
): number {
  const start = Number.isFinite(prop.startTime) ? prop.startTime : animator.startTime;
  const end = Number.isFinite(prop.endTime) ? prop.endTime : animator.endTime;
  const delay = Number.isFinite(prop.delay) ? prop.delay : animator.delay;
  const stagger = Number.isFinite(prop.stagger) ? prop.stagger : animator.stagger;

  const { unitStart, unitDuration } = computeAnimatorUnitTiming(
    start,
    end,
    delay,
    stagger,
    orderedIndex,
    unitCount
  );

  if (time <= unitStart) return prop.initialValue;
  if (time >= unitStart + unitDuration) return prop.finalValue;

  const rawT = (time - unitStart) / unitDuration;
  const easingSpec: EasingSpec =
    prop.easing ??
    (animator.overshoot > 0
      ? { type: 'overshoot', overshoot: animator.overshoot }
      : animator.easing);

  const effectiveEasing: EasingSpec =
    animator.overshoot > 0 && easingSpec.type !== 'overshoot' && easingSpec.type !== 'spring'
      ? { type: 'overshoot', overshoot: animator.overshoot }
      : easingSpec;

  const eased = evaluateEasing(rawT, effectiveEasing);
  return prop.initialValue + (prop.finalValue - prop.initialValue) * eased;
}

function resolveUnitSelector(
  unit: TokenizedUnit,
  target: TextAnimatorSpec['target']
): { index: number; count: number } {
  switch (target) {
    case 'character':
      return { index: unit.charIndex, count: unit.charCount };
    case 'word':
      return { index: unit.wordIndex, count: unit.wordCount };
    case 'line':
      return { index: unit.lineIndex, count: unit.lineCount };
    case 'whole':
    default:
      return { index: 0, count: 1 };
  }
}

export function evaluateLayerAtTime(
  layer: AnimationLayer,
  time: number
): EvaluatedLayerState {
  const visible =
    layer.enabled && time >= layer.inPoint - 1e-4 && time <= layer.outPoint + 1e-4;

  const evalProp = (key: AnimatableProperty, fallback: number): number =>
    evaluateKeyframes(layer.keyframes[key], fallback, time);

  const x = evalProp('positionX', layer.baseTransform.x);
  const y = evalProp('positionY', layer.baseTransform.y);
  const scaleX = evalProp('scaleX', layer.baseTransform.scaleX);
  const scaleY = evalProp('scaleY', layer.baseTransform.scaleY);
  const rotation = evalProp('rotation', layer.baseTransform.rotation);
  const opacity = Math.max(0, Math.min(100, evalProp('opacity', layer.baseTransform.opacity)));
  const tracking = evalProp('tracking', layer.baseTransform.tracking);
  const blur = Math.max(0, evalProp('blur', layer.baseTransform.blur));

  let units: EvaluatedTextUnit[] = [];

  if (layer.type === 'text' && layer.textStyle) {
    const tokenized = tokenizeTextUnits(layer.textStyle.text);
    const activeAnimators = layer.textAnimators.filter((a) => a.enabled);

    units = tokenized.map((tok) => {
      let xOffset = 0;
      let yOffset = 0;
      let unitScale = 100;
      let unitRot = 0;
      let unitOpacity = 100;
      let unitTracking = 0;
      let unitBlur = 0;

      if (!tok.isWhitespace && activeAnimators.length > 0) {
        for (const animator of activeAnimators) {
          for (const prop of animator.properties) {
            const target = prop.animationTarget || animator.target;
            const { index, count } = resolveUnitSelector(tok, target);
            const orderedIdx = getOrderedUnitIndex(index, count, animator.order);
            const val = evaluateAnimatorPropertyAtTime(
              prop,
              animator,
              orderedIdx,
              count,
              time
            );

            switch (prop.property) {
              case 'positionX':
                xOffset += val;
                break;
              case 'positionY':
                yOffset += val;
                break;
              case 'scale':
                unitScale *= Math.max(0, val) / 100;
                break;
              case 'rotation':
                unitRot += val;
                break;
              case 'opacity':
                unitOpacity *= Math.max(0, Math.min(100, val)) / 100;
                break;
              case 'tracking':
                unitTracking += val;
                break;
              case 'blur':
                unitBlur += Math.max(0, val);
                break;
            }
          }
        }
      }

      return {
        text: tok.text,
        isWhitespace: tok.isWhitespace,
        charIndex: tok.charIndex,
        wordIndex: tok.wordIndex,
        lineIndex: tok.lineIndex,
        xOffset,
        yOffset,
        scale: unitScale,
        rotation: unitRot,
        opacity: unitOpacity,
        tracking: unitTracking,
        blur: unitBlur,
      };
    });
  }

  return {
    layer,
    visible,
    x,
    y,
    scaleX,
    scaleY,
    rotation,
    opacity,
    tracking,
    blur,
    units,
  };
}

export function evaluateSpecAtTime(
  spec: AnimationSpec,
  time: number
): EvaluatedFrame {
  const clampedTime = Math.max(0, Math.min(spec.composition.duration, time));
  return {
    time: clampedTime,
    composition: spec.composition,
    layers: spec.layers.map((layer) => evaluateLayerAtTime(layer, clampedTime)),
  };
}
