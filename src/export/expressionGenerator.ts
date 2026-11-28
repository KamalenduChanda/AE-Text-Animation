import type {
  AnimationLayer,
  AnimationSpec,
  EasingSpec,
  GeneratedExpression,
  Keyframe,
  TextAnimatorSpec,
} from '../types/animation';
import { easingToBezierTuple } from '../engine/easing';

function fmt(n: number): string {
  return Number.isFinite(n) ? Number(n.toFixed(4)).toString() : '0';
}

function buildAeEasingHelperSnippet(easing: EasingSpec): string {
  if (easing.type === 'overshoot') {
    const ov = Math.max(0.05, easing.overshoot ?? 0.25);
    return [
      `var overshootAmt = ${fmt(ov)};`,
      `function evalCurve(p) {`,
      `  if (p <= 0) return 0;`,
      `  if (p >= 1) return 1;`,
      `  var s = 1.70158 * Math.max(0.1, overshootAmt * 4.2);`,
      `  var inv = p - 1;`,
      `  return 1 + inv * inv * ((s + 1) * inv + s);`,
      `}`,
    ].join('\n');
  }
  if (easing.type === 'spring') {
    const damping = Math.max(0.1, easing.damping ?? 0.42);
    const freq = Math.max(0.5, easing.frequency ?? 2.4);
    return [
      `var damping = ${fmt(damping)};`,
      `var freq = ${fmt(freq)};`,
      `function evalCurve(p) {`,
      `  if (p <= 0) return 0;`,
      `  if (p >= 1) return 1;`,
      `  var w = freq * Math.PI * 2;`,
      `  var wd = w * Math.sqrt(Math.max(0.01, 1 - damping * damping));`,
      `  var raw = 1 - Math.exp(-damping * w * p) * (Math.cos(wd * p) + ((damping * w) / wd) * Math.sin(wd * p));`,
      `  var tail = p > 0.92 ? (p - 0.92) / 0.08 : 0;`,
      `  return raw * (1 - tail) + tail;`,
      `}`,
    ].join('\n');
  }
  if (easing.type === 'linear') {
    return `function evalCurve(p) { return clamp(p, 0, 1); }`;
  }
  const [x1, y1, x2, y2] = easingToBezierTuple(easing);
  return [
    `// Cubic Bezier (${fmt(x1)}, ${fmt(y1)}, ${fmt(x2)}, ${fmt(y2)})`,
    `function bezSample(a1, a2, t) {`,
    `  var inv = 1 - t;`,
    `  return 3 * inv * inv * t * a1 + 3 * inv * t * t * a2 + t * t * t;`,
    `}`,
    `function evalCurve(x) {`,
    `  if (x <= 0) return 0;`,
    `  if (x >= 1) return 1;`,
    `  var lo = 0, hi = 1, t = x;`,
    `  for (var i = 0; i < 14; i++) {`,
    `    var sx = bezSample(${fmt(x1)}, ${fmt(x2)}, t);`,
    `    if (Math.abs(sx - x) < 0.0005) break;`,
    `    if (x > sx) lo = t; else hi = t;`,
    `    t = 0.5 * (lo + hi);`,
    `  }`,
    `  return bezSample(${fmt(y1)}, ${fmt(y2)}, t);`,
    `}`,
  ].join('\n');
}

function buildKeyframeTrackExpression(
  kfs: Keyframe[] | undefined,
  baseVal: number,
  axisComment: string
): string {
  if (!kfs || kfs.length === 0) {
    return `${axisComment}\n${fmt(baseVal)};`;
  }
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  const segLines = sorted.map(
    (k, i) => `  [${fmt(k.time)}, ${fmt(k.value)}]${i < sorted.length - 1 ? ',' : ''}`
  );
  const firstEasing = sorted[0].easing ?? { type: 'easeOut' as const };
  return [
    axisComment,
    `var keys = [`,
    ...segLines,
    `];`,
    buildAeEasingHelperSnippet(firstEasing),
    `function evalTrack(t) {`,
    `  if (t <= keys[0][0]) return keys[0][1];`,
    `  if (t >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];`,
    `  for (var i = 0; i < keys.length - 1; i++) {`,
    `    var t0 = keys[i][0], v0 = keys[i][1];`,
    `    var t1 = keys[i + 1][0], v1 = keys[i + 1][1];`,
    `    if (t >= t0 && t <= t1) {`,
    `      var span = Math.max(0.0001, t1 - t0);`,
    `      return v0 + (v1 - v0) * evalCurve((t - t0) / span);`,
    `    }`,
    `  }`,
    `  return keys[keys.length - 1][1];`,
    `}`,
    `evalTrack(time);`,
  ].join('\n');
}

function buildDualAxisExpression(
  kfsX: Keyframe[] | undefined,
  baseX: number,
  kfsY: Keyframe[] | undefined,
  baseY: number,
  label: string
): string {
  const hasX = kfsX && kfsX.length > 0;
  const hasY = kfsY && kfsY.length > 0;
  if (!hasX && !hasY) {
    return `// ${label} (static from current spec)\n[${fmt(baseX)}, ${fmt(baseY)}];`;
  }

  const exprX = buildKeyframeTrackExpression(kfsX, baseX, '// X Axis')
    .split('\n')
    .filter((l) => !l.endsWith('evalTrack(time);'))
    .map((l) => l.replace(/keys/g, 'keysX').replace(/evalCurve/g, 'evalCurveX').replace(/evalTrack/g, 'evalTrackX').replace(/bezSample/g, 'bezSampleX'))
    .join('\n');

  const exprY = buildKeyframeTrackExpression(kfsY, baseY, '// Y Axis')
    .split('\n')
    .filter((l) => !l.endsWith('evalTrack(time);'))
    .map((l) => l.replace(/keys/g, 'keysY').replace(/evalCurve/g, 'evalCurveY').replace(/evalTrack/g, 'evalTrackY').replace(/bezSample/g, 'bezSampleY'))
    .join('\n');

  const valX = hasX ? 'evalTrackX(time)' : fmt(baseX);
  const valY = hasY ? 'evalTrackY(time)' : fmt(baseY);

  return [
    `// ${label} — Generated from live AnimationSpec`,
    hasX ? exprX : `// Static X: ${fmt(baseX)}`,
    hasY ? exprY : `// Static Y: ${fmt(baseY)}`,
    `[${valX}, ${valY}];`,
  ].join('\n');
}

export function isExitAnimatorPolarity(animator: TextAnimatorSpec): boolean {
  const op = animator.properties.find((p) => p.property === 'opacity');
  if (op) return op.initialValue > op.finalValue;
  const sc = animator.properties.find((p) => p.property === 'scale');
  if (sc) return Math.abs(sc.initialValue - 100) < Math.abs(sc.finalValue - 100);
  const first = animator.properties[0];
  if (first) return Math.abs(first.initialValue) < Math.abs(first.finalValue);
  return false;
}

export function buildExpressionSelectorCode(
  animator: TextAnimatorSpec
): string {
  const effectiveEasing =
    animator.overshoot > 0
      ? ({ type: 'overshoot', overshoot: animator.overshoot } as EasingSpec)
      : animator.easing;
  const isExit = isExitAnimatorPolarity(animator);

  const orderLogic =
    animator.order === 'reverse'
      ? `var orderedIdx = Math.max(0, (textTotal - 1) - (textIndex - 1));`
      : animator.order === 'centerOut'
        ? `var mid = (textTotal - 1) / 2;\nvar orderedIdx = Math.abs((textIndex - 1) - mid);`
        : animator.order === 'random'
          ? `var hash = Math.abs(Math.sin(textIndex * 12.9898) * 43758.5453) % 1;\nvar orderedIdx = hash * Math.max(0, textTotal - 1);`
          : `var orderedIdx = textIndex - 1;`;

  return [
    `// Expression Selector — "${animator.name}" (${animator.target}, ${animator.order})`,
    `var startTime = ${fmt(animator.startTime)};`,
    `var endTime = ${fmt(animator.endTime)};`,
    `var delay = ${fmt(animator.delay)};`,
    `var stagger = ${fmt(animator.stagger)};`,
    buildAeEasingHelperSnippet(effectiveEasing),
    `var totalSpan = Math.max(0.04, endTime - startTime);`,
    `var totalStagger = Math.max(0, (textTotal - 1) * Math.max(0, stagger));`,
    `var boundedBudget = Math.min(totalSpan * 0.72, totalStagger);`,
    `var unitDur = Math.max(0.08, totalSpan - boundedBudget);`,
    orderLogic,
    `var unitStart = startTime + delay + orderedIdx * Math.max(0, stagger);`,
    `var rawP = clamp((time - unitStart) / unitDur, 0, 1);`,
    `var eased = evalCurve(rawP);`,
    isExit
      ? `// Exit polarity: 0% at rest -> 100% at exit pose\neased * 100;`
      : `// Entrance polarity: 100% at initial offset -> 0% at final rest pose\n(1 - eased) * 100;`,
  ].join('\n');
}

function buildTextAnimatorOffsetsCode(animator: TextAnimatorSpec): string {
  const posX = animator.properties.find((p) => p.property === 'positionX');
  const posY = animator.properties.find((p) => p.property === 'positionY');
  const scale = animator.properties.find((p) => p.property === 'scale');
  const scaleXProp = animator.properties.find((p) => p.property === 'scaleX');
  const scaleYProp = animator.properties.find((p) => p.property === 'scaleY');
  const rot = animator.properties.find((p) => p.property === 'rotation');
  const skewXProp = animator.properties.find((p) => p.property === 'skewX');
  const opacity = animator.properties.find((p) => p.property === 'opacity');
  const tracking = animator.properties.find((p) => p.property === 'tracking');
  const blur = animator.properties.find((p) => p.property === 'blur');

  const lines: string[] = [
    `// Text Animator Properties for "${animator.name}"`,
    `// Set these static offset values inside Animator > Properties, driven by Expression Selector:`,
  ];
  let emittedValue = false;
  if (posX || posY) {
    const dx = posX ? posX.initialValue - posX.finalValue : 0;
    const dy = posY ? posY.initialValue - posY.finalValue : 0;
    lines.push(`// Animator Position Offset: [${fmt(dx)}, ${fmt(dy)}]`);
    lines.push(`[${fmt(dx)}, ${fmt(dy)}];`);
    emittedValue = true;
  }
  if (scale || scaleXProp || scaleYProp) {
    const u = scale ? scale.initialValue : 100;
    const sx = scaleXProp ? scaleXProp.initialValue : u;
    const sy = scaleYProp ? scaleYProp.initialValue : u;
    lines.push(`// Animator Scale Initial (%): [${fmt(sx)}, ${fmt(sy)}]`);
    if (!emittedValue) {
      lines.push(`[${fmt(sx)}, ${fmt(sy)}];`);
      emittedValue = true;
    }
  }
  if (rot) {
    lines.push(`// Animator Rotation Offset (deg): ${fmt(rot.initialValue - rot.finalValue)}`);
    if (!emittedValue) {
      lines.push(`${fmt(rot.initialValue - rot.finalValue)};`);
      emittedValue = true;
    }
  }
  if (skewXProp) {
    lines.push(`// Animator Skew Initial (deg): ${fmt(skewXProp.initialValue - skewXProp.finalValue)}`);
    if (!emittedValue) {
      lines.push(`${fmt(skewXProp.initialValue - skewXProp.finalValue)};`);
      emittedValue = true;
    }
  }
  if (opacity) {
    lines.push(`// Animator Opacity (%): ${fmt(opacity.initialValue)}`);
    if (!emittedValue) {
      lines.push(`${fmt(opacity.initialValue)};`);
      emittedValue = true;
    }
  }
  if (tracking) {
    lines.push(`// Animator Tracking Amount: ${fmt(tracking.initialValue - tracking.finalValue)}`);
    if (!emittedValue) {
      lines.push(`${fmt(tracking.initialValue - tracking.finalValue)};`);
      emittedValue = true;
    }
  }
  if (blur) {
    lines.push(`// Animator Blur (px): [${fmt(blur.initialValue)}, ${fmt(blur.initialValue)}]`);
    if (!emittedValue) {
      lines.push(`[${fmt(blur.initialValue)}, ${fmt(blur.initialValue)}];`);
      emittedValue = true;
    }
  }
  if (!emittedValue) {
    lines.push(`[0, 0];`);
  }
  return lines.join('\n');
}

function getTrackParams(kfs: Keyframe[] | undefined, fallback: number): string {
  if (!kfs || kfs.length === 0) return `${fmt(fallback)} (static)`;
  return `${kfs.length} keyframes (${fmt(kfs[0].time)}s -> ${fmt(kfs[kfs.length - 1].time)}s)`;
}

export function generateLayerExpressions(
  spec: AnimationSpec,
  layer: AnimationLayer
): GeneratedExpression[] {
  const expressions: GeneratedExpression[] = [];

  if (layer.type === 'text' && layer.textStyle) {
    const escapedText = JSON.stringify(layer.textStyle.text);
    expressions.push({
      id: `${layer.id}-sourceText`,
      layerId: layer.id,
      layerName: layer.name,
      propertyName: 'Source Text',
      aePropertyPath: `${layer.name} > Text > Source Text`,
      code: [
        `// Source Text — "${layer.name}"`,
        `var baseText = ${escapedText};`,
        `baseText;`,
      ].join('\n'),
      notes:
        'Preserves canonical text content and allows dynamic expression overrides (e.g., slider-linked copy updates).',
      parameters: [
        { name: 'baseText', value: layer.textStyle.text, description: 'Text string rendered in comp' },
        { name: 'fontSize', value: `${layer.textStyle.fontSize}px`, description: 'Nominal font size' },
      ],
    });
  }

  expressions.push({
    id: `${layer.id}-position`,
    layerId: layer.id,
    layerName: layer.name,
    propertyName: 'Position',
    aePropertyPath: `${layer.name} > Transform > Position`,
    code: buildDualAxisExpression(
      layer.keyframes.positionX,
      layer.baseTransform.x,
      layer.keyframes.positionY,
      layer.baseTransform.y,
      `Position (${layer.name})`
    ),
    notes: 'Reproduces exact X/Y transform timing and easing from the canonical keyframes.',
    parameters: [
      { name: 'X Track', value: getTrackParams(layer.keyframes.positionX, layer.baseTransform.x), description: 'Horizontal position' },
      { name: 'Y Track', value: getTrackParams(layer.keyframes.positionY, layer.baseTransform.y), description: 'Vertical position' },
    ],
  });

  expressions.push({
    id: `${layer.id}-scale`,
    layerId: layer.id,
    layerName: layer.name,
    propertyName: 'Scale',
    aePropertyPath: `${layer.name} > Transform > Scale`,
    code: buildDualAxisExpression(
      layer.keyframes.scaleX,
      layer.baseTransform.scaleX,
      layer.keyframes.scaleY,
      layer.baseTransform.scaleY,
      `Scale (${layer.name})`
    ),
    notes: 'Outputs [scaleX%, scaleY%] matching After Effects Scale units.',
    parameters: [
      { name: 'scaleX', value: getTrackParams(layer.keyframes.scaleX, layer.baseTransform.scaleX), description: 'Horizontal scale %' },
      { name: 'scaleY', value: getTrackParams(layer.keyframes.scaleY, layer.baseTransform.scaleY), description: 'Vertical scale %' },
    ],
  });

  expressions.push({
    id: `${layer.id}-rotation`,
    layerId: layer.id,
    layerName: layer.name,
    propertyName: 'Rotation',
    aePropertyPath: `${layer.name} > Transform > Rotation`,
    code: buildKeyframeTrackExpression(
      layer.keyframes.rotation,
      layer.baseTransform.rotation,
      `// Rotation (${layer.name})`
    ),
    notes: 'Evaluates Z rotation in degrees.',
    parameters: [
      { name: 'rotation', value: getTrackParams(layer.keyframes.rotation, layer.baseTransform.rotation), description: 'Degrees' },
    ],
  });

  expressions.push({
    id: `${layer.id}-opacity`,
    layerId: layer.id,
    layerName: layer.name,
    propertyName: 'Opacity',
    aePropertyPath: `${layer.name} > Transform > Opacity`,
    code: buildKeyframeTrackExpression(
      layer.keyframes.opacity,
      layer.baseTransform.opacity,
      `// Opacity (${layer.name})`
    ),
    notes: 'Evaluates layer opacity (0-100%).',
    parameters: [
      { name: 'opacity', value: getTrackParams(layer.keyframes.opacity, layer.baseTransform.opacity), description: '0..100%' },
    ],
  });

  if (layer.type === 'text') {
    const animatorTrackingProp = layer.textAnimators
      .filter((a) => a.enabled)
      .flatMap((a) => a.properties)
      .find((p) => p.property === 'tracking');

    const trackingExpr = animatorTrackingProp
      ? [
          `// Tracking (${layer.name})`,
          `var baseTracking = ${fmt(layer.baseTransform.tracking)};`,
          `var animTrackingInit = ${fmt(animatorTrackingProp.initialValue)};`,
          `var animTrackingFinal = ${fmt(animatorTrackingProp.finalValue)};`,
          `baseTracking + linear(time, ${fmt(animatorTrackingProp.startTime)}, ${fmt(animatorTrackingProp.endTime)}, animTrackingInit, animTrackingFinal);`,
        ].join('\n')
      : buildKeyframeTrackExpression(
          layer.keyframes.tracking,
          layer.baseTransform.tracking,
          `// Tracking (${layer.name})`
        );

    expressions.push({
      id: `${layer.id}-tracking`,
      layerId: layer.id,
      layerName: layer.name,
      propertyName: 'Tracking',
      aePropertyPath: `${layer.name} > Text > Animator 1 > Tracking Amount`,
      code: trackingExpr,
      notes: 'Apply to a Text Animator Tracking Amount property (AE tracking units).',
      parameters: [
        { name: 'baseTracking', value: fmt(layer.baseTransform.tracking), description: 'Base layer tracking' },
        ...(animatorTrackingProp
          ? [
              {
                name: 'trackingRange',
                value: `${fmt(animatorTrackingProp.initialValue)} -> ${fmt(animatorTrackingProp.finalValue)}`,
                description: 'Animated tracking range',
              },
            ]
          : []),
      ],
    });

    const primaryAnimator =
      layer.textAnimators.find((a) => a.enabled) ?? layer.textAnimators[0];

    if (primaryAnimator) {
      expressions.push({
        id: `${layer.id}-textAnimator`,
        layerId: layer.id,
        layerName: layer.name,
        propertyName: 'Text Animator',
        aePropertyPath: `${layer.name} > Text > ${primaryAnimator.name} > Properties`,
        code: buildTextAnimatorOffsetsCode(primaryAnimator),
        notes: `Set these property offsets on "${primaryAnimator.name}" so the Expression Selector animates from initial pose to rest pose.`,
        parameters: primaryAnimator.properties.map((p) => ({
          name: p.property,
          value: `${fmt(p.initialValue)} -> ${fmt(p.finalValue)}`,
          description: `${p.animationTarget}, ${fmt(p.startTime)}s-${fmt(p.endTime)}s`,
        })),
      });

      expressions.push({
        id: `${layer.id}-expressionSelector`,
        layerId: layer.id,
        layerName: layer.name,
        propertyName: 'Expression Selector',
        aePropertyPath: `${layer.name} > Text > ${primaryAnimator.name} > Expression Selector 1 > Amount`,
        code: buildExpressionSelectorCode(primaryAnimator),
        notes: `Paste into Expression Selector > Amount. Set "Based On" in After Effects to "${primaryAnimator.target === 'character' ? 'Characters' : primaryAnimator.target === 'word' ? 'Words' : 'Lines'}".`,
        parameters: [
          { name: 'startTime', value: `${fmt(primaryAnimator.startTime)}s`, description: 'Animation start' },
          { name: 'endTime', value: `${fmt(primaryAnimator.endTime)}s`, description: 'Animation end' },
          { name: 'stagger', value: `${fmt(primaryAnimator.stagger)}s`, description: 'Per-unit stagger' },
          { name: 'overshoot', value: fmt(primaryAnimator.overshoot), description: 'Overshoot ratio' },
        ],
      });
    } else {
      // Still provide clean ready-to-use Text Animator + Expression Selector expressions derived from spec
      const fallbackAnimator: TextAnimatorSpec = {
        id: 'default-anim',
        name: 'Animator 1',
        enabled: true,
        target: 'word',
        order: 'forward',
        startTime: 0,
        endTime: Math.min(1.0, spec.composition.duration),
        delay: 0,
        stagger: 0.06,
        easing: { type: 'easeOut' },
        overshoot: 0,
        properties: [],
      };
      expressions.push({
        id: `${layer.id}-textAnimator`,
        layerId: layer.id,
        layerName: layer.name,
        propertyName: 'Text Animator',
        aePropertyPath: `${layer.name} > Text > Animator 1 > Properties`,
        code: buildTextAnimatorOffsetsCode(fallbackAnimator),
        notes: 'Layer currently uses whole-layer keyframes; add a Text Animator in AE if you want per-unit stagger.',
        parameters: [],
      });
      expressions.push({
        id: `${layer.id}-expressionSelector`,
        layerId: layer.id,
        layerName: layer.name,
        propertyName: 'Expression Selector',
        aePropertyPath: `${layer.name} > Text > Animator 1 > Expression Selector 1 > Amount`,
        code: buildExpressionSelectorCode(fallbackAnimator),
        notes: 'Staggered Expression Selector template synced to composition timing.',
        parameters: [
          { name: 'startTime', value: '0s', description: 'Animation start' },
          { name: 'endTime', value: `${fmt(fallbackAnimator.endTime)}s`, description: 'Animation end' },
        ],
      });
    }
  }

  return expressions;
}

export function generateAllExpressions(
  spec: AnimationSpec
): GeneratedExpression[] {
  return spec.layers.flatMap((layer) => generateLayerExpressions(spec, layer));
}
