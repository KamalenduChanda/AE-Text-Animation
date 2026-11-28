import type {
  AnimatableProperty,
  AnimationLayer,
  AnimationSpec,
  AnimatorOrder,
  AnimatorPropertySpec,
  EasingSpec,
  Keyframe,
  RevealMaskType,
  TextAnimatorSpec,
} from '../types/animation';
import { evaluateEasing } from './easing';

export interface EvaluatedLayerState {
  layer: AnimationLayer;
  visible: boolean;
  effectiveTime: number;
  revealProgress: number;
  revealMaskType: RevealMaskType;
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
  displayChar?: string;
  isWhitespace: boolean;
  charIndex: number; // index among non-whitespace chars
  wordIndex: number;
  lineIndex: number;
  xOffset: number;
  yOffset: number;
  scale: number; // uniform percentage (100 = 1.0x)
  scaleX: number; // horizontal multiplier percentage (100 = 1.0x)
  scaleY: number; // vertical multiplier percentage (100 = 1.0x)
  rotation: number;
  skewX: number; // degrees
  opacity: number; // 0..100
  tracking: number;
  blur: number;
  fontWeight?: number;
  cursorAfter?: boolean;
  highlightActive?: boolean;
  ransomFont?: string;
  ransomBg?: string;
  ransomColor?: string;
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

const CIPHER_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*+=';
const RANSOM_FONTS = ['Georgia', 'Courier New', 'Impact', 'Arial Black', 'Trebuchet MS'];
const RANSOM_SWATCHES: Array<[string, string]> = [
  ['#fef3c7', '#111827'],
  ['#ef4444', '#ffffff'],
  ['#111827', '#f9fafb'],
  ['#fde047', '#0f172a'],
  ['#e2e8f0', '#090d16'],
];

function hashSeed(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function resolveCounterText(rawText: string, progress: number): string {
  const p = Math.max(0, Math.min(1, progress));
  const eased = 1 - Math.pow(1 - p, 3);
  return rawText.replace(/\d[\d,.]*/g, (match) => {
    const clean = match.replace(/,/g, '');
    const target = Number.parseFloat(clean);
    if (!Number.isFinite(target)) return match;
    const decMatch = clean.match(/\.(\d+)/);
    const decimals = decMatch ? decMatch[1].length : 0;
    const scaled = target * eased;
    const formatted = decimals > 0 ? scaled.toFixed(decimals) : Math.round(scaled).toString();
    if (!match.includes(',')) return formatted;
    const [intPart, decPart] = formatted.split('.');
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return decPart !== undefined ? `${withCommas}.${decPart}` : withCommas;
  });
}

function getEffectiveLayerTime(layer: AnimationLayer, time: number): number {
  const posterize = layer.effects.find((e) => e.enabled && e.type === 'posterizeTime');
  if (!posterize) return time;
  const stepFps = Math.max(1, Number(posterize.params.fps ?? 6));
  return Math.max(0, Math.floor(time * stepFps + 1e-6) / stepFps);
}

function computeRevealProgress(layer: AnimationLayer, evalTime: number): {
  type: RevealMaskType;
  progress: number;
} {
  const type = layer.revealMask?.type ?? 'none';
  if (type === 'none') return { type, progress: 1 };
  const start = layer.revealMask?.startTime ?? layer.inPoint;
  const end = layer.revealMask?.endTime ?? Math.min(layer.outPoint, start + 1.1);
  if (end <= start) return { type, progress: 1 };
  const raw = Math.max(0, Math.min(1, (evalTime - start) / (end - start)));
  const progress = 1 - Math.pow(1 - raw, 3);
  return { type, progress };
}

export function evaluateLayerAtTime(
  layer: AnimationLayer,
  time: number
): EvaluatedLayerState {
  const visible =
    layer.enabled && time >= layer.inPoint - 1e-4 && time <= layer.outPoint + 1e-4;
  const evalTime = getEffectiveLayerTime(layer, time);
  const reveal = computeRevealProgress(layer, evalTime);

  const evalProp = (key: AnimatableProperty, fallback: number): number =>
    evaluateKeyframes(layer.keyframes[key], fallback, evalTime);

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
    const activeAnimators = layer.textAnimators.filter((a) => a.enabled);
    const revealAnimator = activeAnimators.find(
      (a) => a.textRevealMode && a.textRevealMode !== 'none'
    );
    let sourceText = layer.textStyle.text;
    if (revealAnimator?.textRevealMode === 'counterRoll') {
      const spanStart = revealAnimator.startTime + revealAnimator.delay;
      const span = Math.max(0.1, revealAnimator.endTime - spanStart);
      const globalT = Math.max(0, Math.min(1, (evalTime - spanStart) / span));
      sourceText = resolveCounterText(sourceText, globalT);
    }

    const tokenized = tokenizeTextUnits(sourceText);
    const nonWsCount = tokenized.filter((t) => !t.isWhitespace).length;
    let lastTypewriterIdx = -1;

    units = tokenized.map((tok, rawIdx) => {
      let xOffset = 0;
      let yOffset = 0;
      let unitScale = 100;
      let unitScaleX = 100;
      let unitScaleY = 100;
      let unitRot = 0;
      let unitSkewX = 0;
      let unitOpacity = 100;
      let unitTracking = 0;
      let unitBlur = 0;
      let unitWeight: number | undefined;
      let displayChar: string | undefined;
      let highlightActive = false;
      let ransomFont: string | undefined;
      let ransomBg: string | undefined;
      let ransomColor: string | undefined;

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
              evalTime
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
              case 'scaleX':
                unitScaleX *= Math.max(0, val) / 100;
                break;
              case 'scaleY':
                unitScaleY *= Math.max(0, val) / 100;
                break;
              case 'rotation':
                unitRot += val;
                break;
              case 'skewX':
                unitSkewX += val;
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
              case 'fontWeight':
                unitWeight = Math.max(100, Math.min(900, Math.round(val)));
                break;
            }
          }
        }
      }

      if (revealAnimator && revealAnimator.textRevealMode) {
        const mode = revealAnimator.textRevealMode;
        const { index, count } = resolveUnitSelector(tok, revealAnimator.target);
        const orderedIdx = getOrderedUnitIndex(index, count, revealAnimator.order);
        const { unitStart, unitDuration } = computeAnimatorUnitTiming(
          revealAnimator.startTime,
          revealAnimator.endTime,
          revealAnimator.delay,
          revealAnimator.stagger,
          orderedIdx,
          count
        );
        const unitT = Math.max(0, Math.min(1, (evalTime - unitStart) / unitDuration));

        if (mode === 'typewriterCursor' && !tok.isWhitespace) {
          if (unitT < 0.5) {
            unitOpacity = 0;
          } else {
            lastTypewriterIdx = rawIdx;
          }
        } else if (mode === 'cipherScramble' && !tok.isWhitespace && unitT > 0.02 && unitT < 0.96) {
          const tick = Math.floor(evalTime * 20) + tok.charIndex * 7;
          displayChar = CIPHER_GLYPHS[Math.abs(tick) % CIPHER_GLYPHS.length];
        } else if ((mode === 'odometerRoll' || mode === 'splitFlap') && !tok.isWhitespace && unitT > 0.01 && unitT < 0.95) {
          const steps = 8;
          const stepIdx = Math.floor(unitT * steps);
          if (stepIdx < steps - 1) {
            const baseCode = tok.text.charCodeAt(0);
            const isDigit = baseCode >= 48 && baseCode <= 57;
            if (isDigit) {
              displayChar = String((baseCode - 48 + (steps - stepIdx)) % 10);
            } else {
              displayChar = CIPHER_GLYPHS[(baseCode + stepIdx * 3) % CIPHER_GLYPHS.length];
            }
          }
          if (mode === 'odometerRoll') {
            yOffset += ((unitT * steps) % 1 - 0.5) * -22 * (1 - unitT);
          } else {
            unitScaleY *= 0.25 + 0.75 * Math.abs(Math.cos(unitT * Math.PI * steps));
          }
        } else if (mode === 'karaokeHighlight' && !tok.isWhitespace) {
          const spanStart = revealAnimator.startTime + revealAnimator.delay;
          const span = Math.max(0.1, revealAnimator.endTime - spanStart);
          if (evalTime >= spanStart) {
            const gT = Math.max(0, Math.min(0.999, (evalTime - spanStart) / span));
            const activeWord = Math.floor(gT * Math.max(1, tok.wordCount));
            highlightActive = tok.wordIndex === activeWord;
          }
        } else if (mode === 'ransomCollage' && !tok.isWhitespace) {
          const seed = tok.charIndex * 19 + Math.floor(evalTime * 3);
          ransomFont = RANSOM_FONTS[Math.floor(hashSeed(seed) * RANSOM_FONTS.length)];
          const [bg, fg] = RANSOM_SWATCHES[Math.floor(hashSeed(seed + 7) * RANSOM_SWATCHES.length)];
          ransomBg = bg;
          ransomColor = fg;
          unitRot += (hashSeed(seed + 13) - 0.5) * 18;
          unitScale *= 0.92 + hashSeed(seed + 23) * 0.22;
        } else if (mode === 'boilingLine' && !tok.isWhitespace) {
          const step = Math.floor(evalTime * 10);
          const s1 = hashSeed(step * 31 + tok.charIndex * 11) - 0.5;
          const s2 = hashSeed(step * 47 + tok.charIndex * 17) - 0.5;
          const s3 = hashSeed(step * 59 + tok.charIndex * 29) - 0.5;
          xOffset += s1 * 3.5;
          yOffset += s2 * 3.5;
          unitRot += s3 * 3.2;
        }
      }

      return {
        text: tok.text,
        displayChar,
        isWhitespace: tok.isWhitespace,
        charIndex: tok.charIndex,
        wordIndex: tok.wordIndex,
        lineIndex: tok.lineIndex,
        xOffset,
        yOffset,
        scale: unitScale,
        scaleX: unitScaleX,
        scaleY: unitScaleY,
        rotation: unitRot,
        skewX: unitSkewX,
        opacity: unitOpacity,
        tracking: unitTracking,
        blur: unitBlur,
        fontWeight: unitWeight,
        highlightActive,
        ransomFont,
        ransomBg,
        ransomColor,
      };
    });

    if (revealAnimator?.textRevealMode === 'typewriterCursor' && nonWsCount > 0) {
      const blinkOn = Math.floor(evalTime * 3.2) % 2 === 0;
      if (blinkOn && lastTypewriterIdx >= 0 && units[lastTypewriterIdx]) {
        units[lastTypewriterIdx].cursorAfter = true;
      } else if (blinkOn && lastTypewriterIdx < 0) {
        const firstVisible = units.find((u) => !u.isWhitespace);
        if (firstVisible) firstVisible.cursorAfter = false;
      }
    }
  }

  return {
    layer,
    visible,
    effectiveTime: evalTime,
    revealProgress: reveal.progress,
    revealMaskType: reveal.type,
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
