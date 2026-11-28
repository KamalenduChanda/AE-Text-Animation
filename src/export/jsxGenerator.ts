import type {
  AnimationLayer,
  AnimationSpec,
  EasingSpec,
  Keyframe,
  LayerEffectSpec,
  TextAnimatorSpec,
} from '../types/animation';
import { easingToAeInfluence } from '../engine/easing';
import { evaluateKeyframes } from '../engine/evaluator';
import {
  buildExpressionSelectorCode,
  isExitAnimatorPolarity,
} from './expressionGenerator';

function hexToAeRgb(hex: string): [number, number, number] {
  const clean = (hex || '#ffffff').replace('#', '');
  if (clean.length === 3) {
    return [
      Number((parseInt(clean[0] + clean[0], 16) / 255).toFixed(4)),
      Number((parseInt(clean[1] + clean[1], 16) / 255).toFixed(4)),
      Number((parseInt(clean[2] + clean[2], 16) / 255).toFixed(4)),
    ];
  }
  if (clean.length >= 6) {
    return [
      Number((parseInt(clean.slice(0, 2), 16) / 255).toFixed(4)),
      Number((parseInt(clean.slice(2, 4), 16) / 255).toFixed(4)),
      Number((parseInt(clean.slice(4, 6), 16) / 255).toFixed(4)),
    ];
  }
  return [1, 1, 1];
}

function fmt(n: number): string {
  return Number.isFinite(n) ? Number(n.toFixed(4)).toString() : '0';
}

function es3String(s: string): string {
  return JSON.stringify(s);
}

function mapFontPostScriptHint(family: string, weight: number): string {
  const clean = family.replace(/\s+/g, '');
  if (weight >= 800) return `${clean}-ExtraBold`;
  if (weight >= 700) return `${clean}-Bold`;
  if (weight >= 600) return `${clean}-SemiBold`;
  if (weight >= 500) return `${clean}-Medium`;
  return `${clean}-Regular`;
}

function build1DKeyframesJsx(
  propExpr: string,
  keyframes: Keyframe[] | undefined
): string[] {
  if (!keyframes || keyframes.length === 0) return [];
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const lines: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const kf = sorted[i];
    lines.push(`    ${propExpr}.setValueAtTime(${fmt(kf.time)}, ${fmt(kf.value)});`);
  }
  lines.push(`    for (var kIdx = 1; kIdx <= ${propExpr}.numKeys; kIdx++) {`);
  lines.push(`      var inf = ${fmt(easingToAeInfluence(sorted[0].easing).inInfluence)};`);
  lines.push(`      var easeObj = new KeyframeEase(0, Math.max(0.1, Math.min(100, inf)));`);
  lines.push(`      ${propExpr}.setTemporalEaseAtKey(kIdx, [easeObj], [easeObj]);`);
  lines.push(`    }`);
  return lines;
}

function build2DKeyframesJsx(
  propExpr: string,
  kfsX: Keyframe[] | undefined,
  baseX: number,
  kfsY: Keyframe[] | undefined,
  baseY: number,
  isSpatialPosition: boolean
): string[] {
  const hasX = kfsX && kfsX.length > 0;
  const hasY = kfsY && kfsY.length > 0;
  if (!hasX && !hasY) return [];

  const timeSet = new Set<number>();
  (kfsX ?? []).forEach((k) => timeSet.add(Number(k.time.toFixed(4))));
  (kfsY ?? []).forEach((k) => timeSet.add(Number(k.time.toFixed(4))));
  const times = Array.from(timeSet).sort((a, b) => a - b);

  const lines: string[] = [];
  for (const t of times) {
    const vx = evaluateKeyframes(kfsX, baseX, t);
    const vy = evaluateKeyframes(kfsY, baseY, t);
    lines.push(`    ${propExpr}.setValueAtTime(${fmt(t)}, [${fmt(vx)}, ${fmt(vy)}]);`);
  }

  const refEasing: EasingSpec = kfsX?.[0]?.easing ?? kfsY?.[0]?.easing ?? { type: 'easeOut' };
  const { inInfluence, outInfluence } = easingToAeInfluence(refEasing);

  lines.push(`    for (var kIdx = 1; kIdx <= ${propExpr}.numKeys; kIdx++) {`);
  lines.push(`      var easeIn = new KeyframeEase(0, ${fmt(inInfluence)});`);
  lines.push(`      var easeOut = new KeyframeEase(0, ${fmt(outInfluence)});`);
  if (isSpatialPosition) {
    lines.push(`      ${propExpr}.setTemporalEaseAtKey(kIdx, [easeIn], [easeOut]);`);
  } else {
    lines.push(
      `      ${propExpr}.setTemporalEaseAtKey(kIdx, [easeIn, easeIn], [easeOut, easeOut]);`
    );
  }
  lines.push(`    }`);
  return lines;
}

function buildAnimatorJsx(
  layerVar: string,
  animator: TextAnimatorSpec,
  idx: number
): string[] {
  const lines: string[] = [];
  const animVar = `anim_${idx}`;
  const propsVar = `animProps_${idx}`;
  const selVar = `animSel_${idx}`;

  lines.push(`    var ${animVar} = ${layerVar}.Text.Animators.addProperty("ADBE Text Animator");`);
  lines.push(`    ${animVar}.name = ${es3String(animator.name)};`);
  lines.push(`    ${animVar}.enabled = ${animator.enabled ? 'true' : 'false'};`);
  lines.push(`    var ${propsVar} = ${animVar}.property("ADBE Text Animator Properties");`);

  const exitPolarity = isExitAnimatorPolarity(animator);

  const posX = animator.properties.find((p) => p.property === 'positionX');
  const posY = animator.properties.find((p) => p.property === 'positionY');
  if (posX || posY) {
    const dx = posX ? (exitPolarity ? posX.finalValue : posX.initialValue) : 0;
    const dy = posY ? (exitPolarity ? posY.finalValue : posY.initialValue) : 0;
    lines.push(`    var pProp_${idx} = ${propsVar}.addProperty("ADBE Text Position 3D");`);
    lines.push(`    pProp_${idx}.setValue([${fmt(dx)}, ${fmt(dy)}, 0]);`);
  }

  const scale = animator.properties.find((p) => p.property === 'scale');
  const scaleXProp = animator.properties.find((p) => p.property === 'scaleX');
  const scaleYProp = animator.properties.find((p) => p.property === 'scaleY');
  if (scale || scaleXProp || scaleYProp) {
    const uniform = scale ? (exitPolarity ? scale.finalValue : scale.initialValue) : 100;
    const sx = scaleXProp ? (exitPolarity ? scaleXProp.finalValue : scaleXProp.initialValue) : uniform;
    const sy = scaleYProp ? (exitPolarity ? scaleYProp.finalValue : scaleYProp.initialValue) : uniform;
    lines.push(`    var sProp_${idx} = ${propsVar}.addProperty("ADBE Text Scale 3D");`);
    lines.push(`    sProp_${idx}.setValue([${fmt(sx)}, ${fmt(sy)}, 100]);`);
  }

  const rot = animator.properties.find((p) => p.property === 'rotation');
  if (rot) {
    const rv = exitPolarity ? rot.finalValue : rot.initialValue;
    lines.push(`    var rProp_${idx} = ${propsVar}.addProperty("ADBE Text Rotation");`);
    lines.push(`    rProp_${idx}.setValue(${fmt(rv)});`);
  }

  const skewXProp = animator.properties.find((p) => p.property === 'skewX');
  if (skewXProp) {
    const skv = exitPolarity ? skewXProp.finalValue : skewXProp.initialValue;
    lines.push(`    var skProp_${idx} = ${propsVar}.addProperty("ADBE Text Skew");`);
    lines.push(`    skProp_${idx}.setValue(${fmt(skv)});`);
  }

  const fwProp = animator.properties.find((p) => p.property === 'fontWeight');
  if (fwProp) {
    lines.push(
      `    // Note: Font weight (${fmt(fwProp.initialValue)} -> ${fmt(fwProp.finalValue)}) requires variable font keyframes in AE.`
    );
  }

  const op = animator.properties.find((p) => p.property === 'opacity');
  if (op) {
    const ov = exitPolarity ? op.finalValue : op.initialValue;
    lines.push(`    var oProp_${idx} = ${propsVar}.addProperty("ADBE Text Opacity");`);
    lines.push(`    oProp_${idx}.setValue(${fmt(ov)});`);
  }

  const tr = animator.properties.find((p) => p.property === 'tracking');
  if (tr) {
    const tv = exitPolarity ? tr.finalValue : tr.initialValue;
    lines.push(`    var tProp_${idx} = ${propsVar}.addProperty("ADBE Text Tracking Amount");`);
    lines.push(`    tProp_${idx}.setValue(${fmt(tv)});`);
  }

  const bl = animator.properties.find((p) => p.property === 'blur');
  if (bl) {
    const bv = exitPolarity ? bl.finalValue : bl.initialValue;
    lines.push(`    var bProp_${idx} = ${propsVar}.addProperty("ADBE Text Blur");`);
    lines.push(`    bProp_${idx}.setValue([${fmt(bv)}, ${fmt(bv)}]);`);
  }

  // Add Expression Selector
  // AE Based On enum: 1 = Characters, 2 = Characters Excluding Spaces, 3 = Words, 4 = Lines
  const basedOn =
    animator.target === 'character'
      ? 2
      : animator.target === 'word'
        ? 3
        : animator.target === 'line'
          ? 4
          : 4;

  const selExpr = buildExpressionSelectorCode(animator);

  lines.push(
    `    var ${selVar} = ${animVar}.property("ADBE Text Selectors").addProperty("ADBE Text Expressible Selector");`
  );
  lines.push(`    ${selVar}.property("ADBE Text Expressible Based On").setValue(${basedOn});`);
  lines.push(
    `    ${selVar}.property("ADBE Text Expressible Amount").expression = ${es3String(selExpr)};`
  );

  return lines;
}

function buildEffectsJsx(layerVar: string, effects: LayerEffectSpec[]): string[] {
  const lines: string[] = [];
  let hasMotionBlur = false;

  effects.forEach((fx, i) => {
    if (!fx.enabled) return;
    if (fx.type === 'gaussianBlur') {
      const radius = Number(fx.params.radius ?? 8);
      lines.push(
        `    var fxBlur_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2");`
      );
      lines.push(`    fxBlur_${i}.property("ADBE Gaussian Blur 2-0001").setValue(${fmt(radius)});`);
    } else if (fx.type === 'dropShadow') {
      const rgb = hexToAeRgb(String(fx.params.color ?? '#000000'));
      const op = Math.round(Math.max(0, Math.min(1, Number(fx.params.opacity ?? 0.6))) * 255);
      const angle = Number(fx.params.angle ?? 135);
      const dist = Number(fx.params.distance ?? 14);
      const blur = Number(fx.params.blur ?? 20);
      lines.push(
        `    var fxShadow_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");`
      );
      lines.push(
        `    fxShadow_${i}.property("ADBE Drop Shadow-0001").setValue([${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 1]);`
      );
      lines.push(`    fxShadow_${i}.property("ADBE Drop Shadow-0002").setValue(${op});`);
      lines.push(`    fxShadow_${i}.property("ADBE Drop Shadow-0003").setValue(${fmt(angle)});`);
      lines.push(`    fxShadow_${i}.property("ADBE Drop Shadow-0004").setValue(${fmt(dist)});`);
      lines.push(`    fxShadow_${i}.property("ADBE Drop Shadow-0005").setValue(${fmt(blur)});`);
    } else if (fx.type === 'glow') {
      const intensity = Number(fx.params.intensity ?? 0.7);
      const radius = Number(fx.params.radius ?? 26);
      lines.push(
        `    var fxGlow_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Glo2");`
      );
      lines.push(`    fxGlow_${i}.property("ADBE Glo2-0002").setValue(${fmt(radius)});`);
      lines.push(`    fxGlow_${i}.property("ADBE Glo2-0003").setValue(${fmt(intensity)});`);
    } else if (fx.type === 'lightSweep') {
      lines.push(
        `    var fxSweep_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("CC Light Sweep");`
      );
    } else if (fx.type === 'echoTrail') {
      const copies = Number(fx.params.copies ?? 4);
      const interval = -Number(fx.params.interval ?? 0.06);
      lines.push(
        `    var fxEcho_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Echo");`
      );
      lines.push(`    fxEcho_${i}.property("ADBE Echo-0001").setValue(${fmt(interval)});`);
      lines.push(`    fxEcho_${i}.property("ADBE Echo-0002").setValue(${fmt(copies)});`);
    } else if (fx.type === 'pixelate') {
      const blocks = Math.max(8, Math.round(1920 / Math.max(4, Number(fx.params.maxBlock ?? 24))));
      lines.push(
        `    var fxMosaic_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Mosaic");`
      );
      lines.push(`    fxMosaic_${i}.property("ADBE Mosaic-0001").setValue(${blocks});`);
      lines.push(`    fxMosaic_${i}.property("ADBE Mosaic-0002").setValue(${Math.round(blocks * 0.5625)});`);
    } else if (fx.type === 'waveDistort') {
      const amp = Number(fx.params.amplitude ?? 18);
      lines.push(
        `    var fxWave_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Wave Warp");`
      );
      lines.push(`    fxWave_${i}.property("ADBE Wave Warp-0002").setValue(${fmt(amp)});`);
    } else if (fx.type === 'posterizeTime') {
      const fps = Number(fx.params.fps ?? 6);
      lines.push(
        `    var fxPost_${i} = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Posterize Time");`
      );
      lines.push(`    fxPost_${i}.property("ADBE Posterize Time-0001").setValue(${fmt(fps)});`);
    } else if (fx.type === 'motionBlur') {
      hasMotionBlur = true;
    } else {
      lines.push(`    // Canvas procedural effect "${fx.type}" requires manual styling or third-party plugin in AE.`);
    }
  });

  if (hasMotionBlur) {
    lines.push(`    ${layerVar}.motionBlur = true;`);
    lines.push(`    comp.motionBlur = true;`);
  }

  return lines;
}

function buildLayerJsx(
  layer: AnimationLayer,
  idx: number,
  compWidth: number,
  compHeight: number
): string[] {
  const lines: string[] = [];
  const layerVar = `layer_${idx}`;

  lines.push(`  // --- Layer ${idx + 1}: ${layer.name} (${layer.type}) ---`);
  lines.push(`  (function () {`);

  if (layer.type === 'text' && layer.textStyle) {
    const ts = layer.textStyle;
    const fillRgb = hexToAeRgb(ts.fillColor);
    const strokeRgb = hexToAeRgb(ts.strokeColor);
    const justConst =
      ts.textAlign === 'left'
        ? 'ParagraphJustification.LEFT_JUSTIFY'
        : ts.textAlign === 'right'
          ? 'ParagraphJustification.RIGHT_JUSTIFY'
          : 'ParagraphJustification.CENTER_JUSTIFY';
    const psFont = mapFontPostScriptHint(ts.fontFamily, ts.fontWeight);

    lines.push(`    var ${layerVar} = comp.layers.addText(${es3String(ts.text)});`);
    lines.push(`    ${layerVar}.name = ${es3String(layer.name)};`);
    lines.push(`    var textProp = ${layerVar}.property("Source Text");`);
    lines.push(`    var textDoc = textProp.value;`);
    lines.push(`    textDoc.fontSize = ${fmt(ts.fontSize)};`);
    lines.push(`    textDoc.fillColor = [${fillRgb[0]}, ${fillRgb[1]}, ${fillRgb[2]}];`);
    lines.push(`    textDoc.applyFill = true;`);
    if (ts.strokeWidth > 0) {
      lines.push(`    textDoc.applyStroke = true;`);
      lines.push(`    textDoc.strokeColor = [${strokeRgb[0]}, ${strokeRgb[1]}, ${strokeRgb[2]}];`);
      lines.push(`    textDoc.strokeWidth = ${fmt(ts.strokeWidth)};`);
    } else {
      lines.push(`    textDoc.applyStroke = false;`);
    }
    lines.push(`    textDoc.justification = ${justConst};`);
    lines.push(`    textDoc.tracking = ${fmt(layer.baseTransform.tracking)};`);
    lines.push(`    textDoc.leading = ${fmt(ts.fontSize * (ts.lineHeight || 1.15))};`);
    lines.push(`    try {`);
    lines.push(`      textDoc.font = ${es3String(psFont)};`);
    lines.push(`    } catch (fontErr) {`);
    lines.push(`      missingFonts.push(${es3String(`${ts.fontFamily} (${psFont})`)});`);
    lines.push(`    }`);
    lines.push(`    textProp.setValue(textDoc);`);

    // Center anchor point nicely to bounding box center when centered
    lines.push(`    var rect = ${layerVar}.sourceRectAtTime(${fmt(Math.min(layer.outPoint * 0.5, 0.5))}, false);`);
    lines.push(
      `    var anchorX = ${ts.textAlign === 'left' ? 'rect.left' : ts.textAlign === 'right' ? 'rect.left + rect.width' : 'rect.left + rect.width / 2'};`
    );
    lines.push(`    var anchorY = rect.top + rect.height / 2;`);
    lines.push(`    ${layerVar}.property("Anchor Point").setValue([anchorX, anchorY]);`);
  } else if (layer.type === 'shape' && layer.shapeStyle) {
    const ss = layer.shapeStyle;
    const fillRgb = hexToAeRgb(ss.fillColor);
    const strokeRgb = hexToAeRgb(ss.strokeColor);

    lines.push(`    var ${layerVar} = comp.layers.addShape();`);
    lines.push(`    ${layerVar}.name = ${es3String(layer.name)};`);
    lines.push(`    var contents = ${layerVar}.property("ADBE Root Vectors Group");`);
    lines.push(`    var grp = contents.addProperty("ADBE Vector Group");`);
    lines.push(`    var grpVectors = grp.property("ADBE Vectors Group");`);
    if (ss.kind === 'ellipse') {
      lines.push(`    var shapeGeom = grpVectors.addProperty("ADBE Vector Shape - Ellipse");`);
      lines.push(`    shapeGeom.property("ADBE Vector Ellipse Size").setValue([${fmt(ss.width)}, ${fmt(ss.height)}]);`);
    } else {
      lines.push(`    var shapeGeom = grpVectors.addProperty("ADBE Vector Shape - Rect");`);
      lines.push(`    shapeGeom.property("ADBE Vector Rect Size").setValue([${fmt(ss.width)}, ${fmt(ss.height)}]);`);
      if (ss.cornerRadius > 0) {
        lines.push(`    shapeGeom.property("ADBE Vector Rect Roundness").setValue(${fmt(ss.cornerRadius)});`);
      }
    }
    if (ss.kind !== 'line') {
      lines.push(`    var fillGeom = grpVectors.addProperty("ADBE Vector Graphic - Fill");`);
      lines.push(`    fillGeom.property("ADBE Vector Fill Color").setValue([${fillRgb[0]}, ${fillRgb[1]}, ${fillRgb[2]}, 1]);`);
    }
    if (ss.strokeWidth > 0 || ss.kind === 'line') {
      lines.push(`    var strokeGeom = grpVectors.addProperty("ADBE Vector Graphic - Stroke");`);
      lines.push(`    strokeGeom.property("ADBE Vector Stroke Color").setValue([${strokeRgb[0]}, ${strokeRgb[1]}, ${strokeRgb[2]}, 1]);`);
      lines.push(`    strokeGeom.property("ADBE Vector Stroke Width").setValue(${fmt(Math.max(2, ss.strokeWidth))});`);
    }
  } else {
    const solidRgb = hexToAeRgb('#1e293b');
    lines.push(
      `    var ${layerVar} = comp.layers.addSolid([${solidRgb[0]}, ${solidRgb[1]}, ${solidRgb[2]}], ${es3String(layer.name)}, ${compWidth}, ${compHeight}, 1);`
    );
  }

  lines.push(`    ${layerVar}.enabled = ${layer.enabled ? 'true' : 'false'};`);
  lines.push(`    ${layerVar}.locked = ${layer.locked ? 'true' : 'false'};`);
  lines.push(`    ${layerVar}.inPoint = ${fmt(layer.inPoint)};`);
  lines.push(`    ${layerVar}.outPoint = ${fmt(layer.outPoint)};`);

  const bt = layer.baseTransform;
  lines.push(`    var posProp = ${layerVar}.property("Position");`);
  lines.push(`    posProp.setValue([${fmt(bt.x)}, ${fmt(bt.y)}]);`);
  lines.push(
    ...build2DKeyframesJsx(
      'posProp',
      layer.keyframes.positionX,
      bt.x,
      layer.keyframes.positionY,
      bt.y,
      true
    )
  );

  lines.push(`    var scaleProp = ${layerVar}.property("Scale");`);
  lines.push(`    scaleProp.setValue([${fmt(bt.scaleX)}, ${fmt(bt.scaleY)}]);`);
  lines.push(
    ...build2DKeyframesJsx(
      'scaleProp',
      layer.keyframes.scaleX,
      bt.scaleX,
      layer.keyframes.scaleY,
      bt.scaleY,
      false
    )
  );

  lines.push(`    var rotProp = ${layerVar}.property("Rotation");`);
  lines.push(`    rotProp.setValue(${fmt(bt.rotation)});`);
  lines.push(...build1DKeyframesJsx('rotProp', layer.keyframes.rotation));

  lines.push(`    var opProp = ${layerVar}.property("Opacity");`);
  lines.push(`    opProp.setValue(${fmt(bt.opacity)});`);
  lines.push(...build1DKeyframesJsx('opProp', layer.keyframes.opacity));

  if (bt.blur > 0 || (layer.keyframes.blur && layer.keyframes.blur.length > 0)) {
    lines.push(
      `    var baseBlurFx = ${layerVar}.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2");`
    );
    lines.push(
      `    var baseBlurProp = baseBlurFx.property("ADBE Gaussian Blur 2-0001");`
    );
    lines.push(`    baseBlurProp.setValue(${fmt(bt.blur)});`);
    lines.push(...build1DKeyframesJsx('baseBlurProp', layer.keyframes.blur));
  }

  if (layer.type === 'text' && layer.textAnimators.length > 0) {
    layer.textAnimators.forEach((anim, aIdx) => {
      lines.push(...buildAnimatorJsx(layerVar, anim, aIdx));
    });
  }

  lines.push(...buildEffectsJsx(layerVar, layer.effects));
  lines.push(`  })();`);
  lines.push(``);
  return lines;
}

export function generateJSX(spec: AnimationSpec): string {
  const comp = spec.composition;
  const bgRgb = hexToAeRgb(comp.backgroundColor);

  const lines: string[] = [
    `// ============================================================================`,
    `// MotionCraft Studio — After Effects ExtendScript (.jsx)`,
    `// Generated dynamically from canonical AnimationSpec (Origin: ${spec.source})`,
    `// Composition: ${comp.name} (${comp.width}x${comp.height} @ ${comp.fps}fps, ${comp.duration}s)`,
    `// ============================================================================`,
    `(function () {`,
    `  if (!app.project) {`,
    `    app.newProject();`,
    `  }`,
    `  var missingFonts = [];`,
    `  app.beginUndoGroup("MotionCraft: ${comp.name.replace(/"/g, '\\"')}");`,
    `  try {`,
    `    var comp = app.project.items.addComp(`,
    `      ${es3String(comp.name)},`,
    `      ${Math.round(comp.width)},`,
    `      ${Math.round(comp.height)},`,
    `      1,`,
    `      ${fmt(comp.duration)},`,
    `      ${fmt(comp.fps)}`,
    `    );`,
    `    comp.bgColor = [${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}];`,
    ``,
    `    // Background Solid Layer`,
    `    var bgLayer = comp.layers.addSolid(`,
    `      [${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]}],`,
    `      "Background",`,
    `      ${Math.round(comp.width)},`,
    `      ${Math.round(comp.height)},`,
    `      1`,
    `    );`,
    `    bgLayer.locked = true;`,
  ];

  if (comp.backgroundGradient?.enabled) {
    const startRgb = hexToAeRgb(comp.backgroundGradient.startColor);
    const endRgb = hexToAeRgb(comp.backgroundGradient.endColor);
    const angleRad = ((comp.backgroundGradient.angle ?? 135) * Math.PI) / 180;
    const cx = comp.width / 2;
    const cy = comp.height / 2;
    const dist = Math.hypot(comp.width, comp.height) * 0.45;
    const sx = cx - Math.cos(angleRad) * dist;
    const sy = cy - Math.sin(angleRad) * dist;
    const ex = cx + Math.cos(angleRad) * dist;
    const ey = cy + Math.sin(angleRad) * dist;

    lines.push(
      `    var bgRamp = bgLayer.property("ADBE Effect Parade").addProperty("ADBE Ramp");`
    );
    lines.push(`    bgRamp.property("ADBE Ramp-0001").setValue([${fmt(sx)}, ${fmt(sy)}]);`);
    lines.push(`    bgRamp.property("ADBE Ramp-0002").setValue([${startRgb[0]}, ${startRgb[1]}, ${startRgb[2]}, 1]);`);
    lines.push(`    bgRamp.property("ADBE Ramp-0003").setValue([${fmt(ex)}, ${fmt(ey)}]);`);
    lines.push(`    bgRamp.property("ADBE Ramp-0004").setValue([${endRgb[0]}, ${endRgb[1]}, ${endRgb[2]}, 1]);`);
  }

  lines.push(``);

  // Add layers in painter order (later layers stacked above earlier layers in AE, so add bottom layers first -> AE prepends to index 1)
  spec.layers.forEach((layer, idx) => {
    lines.push(...buildLayerJsx(layer, idx, Math.round(comp.width), Math.round(comp.height)));
  });

  lines.push(`    comp.openInViewer();`);
  lines.push(`    if (missingFonts.length > 0) {`);
  lines.push(
    `      alert("Composition created, but these fonts were not found in After Effects (fallback applied):\\n" + missingFonts.join("\\n"));`
  );
  lines.push(`    }`);
  lines.push(`  } catch (err) {`);
  lines.push(`    alert("MotionCraft JSX Error: " + err.toString());`);
  lines.push(`  } finally {`);
  lines.push(`    app.endUndoGroup();`);
  lines.push(`  }`);
  lines.push(`})();`);

  return lines.join('\n');
}
