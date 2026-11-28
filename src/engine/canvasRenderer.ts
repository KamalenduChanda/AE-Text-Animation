import type {
  AnimationSpec,
  LayerEffectSpec,
  PreviewQuality,
} from '../types/animation';
import {
  evaluateLayerAtTime,
  evaluateSpecAtTime,
  type EvaluatedLayerState,
  type EvaluatedTextUnit,
} from './evaluator';
import {
  applyRevealMaskClip,
  compositePostEffects,
  hasPostRasterEffect,
} from './canvasEffects';
import { RenderResourceCache } from './resourceCache';

export interface RenderOptions {
  renderWidth: number;
  renderHeight: number;
  useOffscreenCanvas: boolean;
  transparentBackground?: boolean;
  showSafeGuides?: boolean;
}

export function getPreviewScaleFactor(quality: PreviewQuality): number {
  switch (quality) {
    case 'low':
      return 0.5;
    case 'medium':
      return 0.75;
    case 'high':
    default:
      return 1.0;
  }
}

export function computePreviewDimensions(
  compWidth: number,
  compHeight: number,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  quality: PreviewQuality
): { width: number; height: number } {
  const safeCssW = Math.max(160, cssWidth);
  const safeCssH = Math.max(90, cssHeight);
  const qualityScale = getPreviewScaleFactor(quality);
  const dprCap = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
  const effectiveDpr = Math.min(Math.max(1, dpr || 1), dprCap);

  const targetW = Math.round(safeCssW * effectiveDpr * qualityScale);
  const targetH = Math.round(safeCssH * effectiveDpr * qualityScale);

  // Never exceed export composition resolution unless user has giant viewport on high quality
  const maxW = Math.round(compWidth * (quality === 'high' ? 1.25 : qualityScale));
  const maxH = Math.round(compHeight * (quality === 'high' ? 1.25 : qualityScale));

  const compAspect = compWidth / Math.max(1, compHeight);
  let w = Math.min(targetW, maxW);
  let h = Math.round(w / compAspect);
  if (h > Math.min(targetH, maxH)) {
    h = Math.min(targetH, maxH);
    w = Math.round(h * compAspect);
  }

  return {
    width: Math.max(64, w),
    height: Math.max(36, h),
  };
}

function mapBlendMode(
  mode: EvaluatedLayerState['layer']['blendMode']
): GlobalCompositeOperation {
  switch (mode) {
    case 'screen':
      return 'screen';
    case 'add':
      return 'lighter';
    case 'multiply':
      return 'multiply';
    default:
      return 'source-over';
  }
}

function applyLayerEffects(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  effects: LayerEffectSpec[],
  baseBlur: number,
  renderScale: number
): {
  totalBlur: number;
  glowEffect?: LayerEffectSpec;
  gradientEffect?: LayerEffectSpec;
} {
  let totalBlur = baseBlur;
  let glowEffect: LayerEffectSpec | undefined;
  let gradientEffect: LayerEffectSpec | undefined;

  for (const fx of effects) {
    if (!fx.enabled) continue;
    if (fx.type === 'gaussianBlur') {
      totalBlur += Number(fx.params.radius ?? 0);
    } else if (fx.type === 'dropShadow') {
      const dist = Number(fx.params.distance ?? 12);
      const angleRad = (Number(fx.params.angle ?? 135) * Math.PI) / 180;
      const blur = Number(fx.params.blur ?? 18);
      const opacity = Math.max(0, Math.min(1, Number(fx.params.opacity ?? 0.55)));
      const color = String(fx.params.color ?? '#000000');
      ctx.shadowOffsetX = Math.cos(angleRad) * dist * renderScale;
      ctx.shadowOffsetY = Math.sin(angleRad) * dist * renderScale;
      ctx.shadowBlur = Math.max(0, blur * renderScale);
      ctx.shadowColor = hexWithAlpha(color, opacity);
    } else if (fx.type === 'glow') {
      glowEffect = fx;
    } else if (fx.type === 'gradientOverlay') {
      gradientEffect = fx;
    }
  }

  return { totalBlur, glowEffect, gradientEffect };
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

function renderShapeLayer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  state: EvaluatedLayerState,
  renderScale: number
): void {
  const shape = state.layer.shapeStyle;
  if (!shape) return;

  const { totalBlur, glowEffect, gradientEffect } = applyLayerEffects(
    ctx,
    state.layer.effects,
    state.blur,
    renderScale
  );

  if (totalBlur > 0.05) {
    ctx.filter = `blur(${(totalBlur * renderScale).toFixed(2)}px)`;
  }

  ctx.save();
  ctx.translate(state.x, state.y);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(state.scaleX / 100, state.scaleY / 100);

  if (glowEffect) {
    const intensity = Number(glowEffect.params.intensity ?? 0.7);
    const radius = Number(glowEffect.params.radius ?? 28);
    ctx.shadowColor = hexWithAlpha(
      String(glowEffect.params.color ?? '#38bdf8'),
      Math.min(1, intensity)
    );
    ctx.shadowBlur = radius * renderScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  const hw = shape.width / 2;
  const hh = shape.height / 2;

  if (gradientEffect) {
    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, String(gradientEffect.params.startColor ?? shape.fillColor));
    grad.addColorStop(1, String(gradientEffect.params.endColor ?? '#818cf8'));
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = shape.fillColor;
  }

  ctx.beginPath();
  if (shape.kind === 'ellipse') {
    ctx.ellipse(0, 0, Math.abs(hw), Math.abs(hh), 0, 0, Math.PI * 2);
  } else if (shape.kind === 'roundedRect') {
    const r = Math.min(shape.cornerRadius, Math.abs(hw), Math.abs(hh));
    ctx.roundRect(-hw, -hh, shape.width, shape.height, r);
  } else if (shape.kind === 'line') {
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
  } else {
    ctx.rect(-hw, -hh, shape.width, shape.height);
  }

  if (shape.kind !== 'line') {
    ctx.fill();
  }
  if (shape.strokeWidth > 0) {
    ctx.strokeStyle = shape.strokeColor;
    ctx.lineWidth = shape.strokeWidth;
    ctx.stroke();
  }

  ctx.restore();
  ctx.filter = 'none';
}

function drawTextUnitGlyph(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  u: EvaluatedTextUnit,
  state: EvaluatedLayerState,
  charW: number,
  renderScale: number,
  totalBlur: number,
  layerAlpha: number,
  baseFontSpec: string,
  gradientEffect?: LayerEffectSpec,
  extrudeFx?: LayerEffectSpec,
  strokeFx?: LayerEffectSpec,
  karaokeFx?: LayerEffectSpec
): void {
  const style = state.layer.textStyle!;
  const drawText = u.displayChar ?? u.text;
  const weight = u.fontWeight ?? style.fontWeight;
  const family = u.ransomFont ?? style.fontFamily;
  const unitFont =
    u.fontWeight !== undefined || u.ransomFont !== undefined
      ? `${weight} ${style.fontSize}px "${family}", Inter, sans-serif`
      : baseFontSpec;

  const totalScaleX = (u.scale / 100) * (u.scaleX / 100);
  const totalScaleY = (u.scale / 100) * (u.scaleY / 100);
  if (u.opacity <= 0.2 || totalScaleX <= 0.002 || totalScaleY <= 0.002) return;

  const unitAlpha = layerAlpha * Math.max(0, Math.min(1, u.opacity / 100));
  if (unitAlpha <= 0.004) return;

  ctx.save();
  ctx.globalAlpha = unitAlpha;
  ctx.font = unitFont;

  const unitBlur = totalBlur + u.blur;
  ctx.filter = unitBlur > 0.08 ? `blur(${(unitBlur * renderScale).toFixed(2)}px)` : 'none';

  if (u.rotation !== 0) ctx.rotate((u.rotation * Math.PI) / 180);
  if (u.skewX !== 0) ctx.transform(1, 0, Math.tan((u.skewX * Math.PI) / 180), 1, 0, 0);
  if (totalScaleX !== 1 || totalScaleY !== 1) ctx.scale(totalScaleX, totalScaleY);

  // Ransom cutout box or Karaoke pill highlight behind glyph
  if (u.ransomBg) {
    const padX = Math.max(6, style.fontSize * 0.14);
    const boxW = Math.max(charW, style.fontSize * 0.52) + padX * 2;
    const boxH = style.fontSize * 1.18;
    ctx.fillStyle = u.ransomBg;
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
  } else if (u.highlightActive) {
    const pillColor = String(karaokeFx?.params.pillColor ?? '#38bdf8');
    const padX = Math.max(4, style.fontSize * 0.1);
    const boxW = Math.max(charW, style.fontSize * 0.4) + padX * 2;
    const boxH = style.fontSize * 1.16;
    ctx.fillStyle = pillColor;
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
      ctx.fill();
    } else {
      ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
    }
  }

  // 3D Extruded shadow / long pull
  if (extrudeFx) {
    const depth = Math.min(28, Math.max(2, Number(extrudeFx.params.depth ?? 12)));
    const stepX = Number(extrudeFx.params.stepX ?? 1.3);
    const stepY = Number(extrudeFx.params.stepY ?? 1.5);
    ctx.fillStyle = String(extrudeFx.params.color ?? '#1e293b');
    for (let d = depth; d >= 1; d--) {
      ctx.fillText(drawText, d * stepX, d * stepY);
    }
  }

  if (gradientEffect) {
    const grad = ctx.createLinearGradient(0, -style.fontSize * 0.5, 0, style.fontSize * 0.5);
    grad.addColorStop(0, String(gradientEffect.params.startColor ?? style.fillColor));
    grad.addColorStop(1, String(gradientEffect.params.endColor ?? '#818cf8'));
    ctx.fillStyle = grad;
  } else if (u.ransomColor) {
    ctx.fillStyle = u.ransomColor;
  } else if (u.highlightActive && karaokeFx?.params.activeTextColor) {
    ctx.fillStyle = String(karaokeFx.params.activeTextColor);
  } else {
    ctx.fillStyle = style.fillColor;
  }

  if (strokeFx) {
    const sStart = Number(strokeFx.params.startTime ?? 0.15);
    const sEnd = Number(strokeFx.params.endTime ?? 1.8);
    const p = Math.max(0, Math.min(1, (state.effectiveTime - sStart) / Math.max(0.1, sEnd - sStart)));
    const dashMax = style.fontSize * 3.2;
    ctx.save();
    ctx.setLineDash([Math.max(2, dashMax * p), dashMax]);
    ctx.strokeStyle = String(strokeFx.params.strokeColor ?? style.fillColor);
    ctx.lineWidth = Math.max(2, style.fontSize * 0.04);
    ctx.strokeText(drawText, 0, 0);
    ctx.restore();
    if (p > 0.65) {
      ctx.save();
      ctx.globalAlpha = unitAlpha * ((p - 0.65) / 0.35);
      ctx.fillText(drawText, 0, 0);
      ctx.restore();
    }
  } else {
    ctx.fillText(drawText, 0, 0);
  }

  if (style.strokeWidth > 0 && !strokeFx) {
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = style.strokeWidth;
    ctx.strokeText(drawText, 0, 0);
  }

  if (u.cursorAfter) {
    ctx.fillStyle = style.fillColor;
    ctx.fillRect(charW * 0.5 + 3, -style.fontSize * 0.45, Math.max(3, style.fontSize * 0.06), style.fontSize * 0.9);
  }

  ctx.restore();
}

function renderTextLayer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  state: EvaluatedLayerState,
  renderScale: number,
  cache: RenderResourceCache,
  compWidth: number,
  skipEcho = false
): void {
  const style = state.layer.textStyle;
  if (!style) return;

  const enabledFx = state.layer.effects.filter((fx) => fx.enabled);
  const echoFx = !skipEcho ? enabledFx.find((fx) => fx.type === 'echoTrail') : undefined;
  if (echoFx) {
    const copies = Math.min(8, Math.max(1, Number(echoFx.params.copies ?? 4)));
    const dt = Number(echoFx.params.interval ?? 0.065);
    for (let c = copies; c >= 1; c--) {
      const ghostState = evaluateLayerAtTime(state.layer, Math.max(0, state.effectiveTime - c * dt));
      if (ghostState.visible) {
        ctx.save();
        ctx.globalAlpha = (1 - c / (copies + 1)) * 0.36;
        renderTextLayer(ctx, ghostState, renderScale, cache, compWidth, true);
        ctx.restore();
      }
    }
  }

  const fontSpec = `${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", Inter, sans-serif`;
  ctx.font = fontSpec;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const { totalBlur, glowEffect, gradientEffect } = applyLayerEffects(
    ctx,
    state.layer.effects,
    state.blur,
    renderScale
  );

  const extrudeFx = enabledFx.find((fx) => fx.type === 'extrude3d');
  const strokeFx = enabledFx.find((fx) => fx.type === 'strokeDraw');
  const karaokeFx = enabledFx.find((fx) => fx.type === 'karaokeBox');
  const orbitFx = enabledFx.find((fx) => fx.type === 'orbitRing');
  const marqueeFx = enabledFx.find((fx) => fx.type === 'marquee');

  const lines: EvaluatedTextUnit[][] = [];
  let currentLine: EvaluatedTextUnit[] = [];
  for (const unit of state.units) {
    if (unit.text === '\n') {
      lines.push(currentLine);
      currentLine = [];
    } else {
      currentLine.push(unit);
    }
  }
  lines.push(currentLine);

  const lineAdvance = style.fontSize * (style.lineHeight || 1.15);
  const totalHeight = (lines.length - 1) * lineAdvance;

  ctx.save();
  ctx.translate(state.x, state.y);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(state.scaleX / 100, state.scaleY / 100);

  if (glowEffect) {
    const intensity = Number(glowEffect.params.intensity ?? 0.75);
    const radius = Number(glowEffect.params.radius ?? 26);
    ctx.shadowColor = hexWithAlpha(String(glowEffect.params.color ?? '#38bdf8'), Math.min(1, intensity));
    ctx.shadowBlur = radius * renderScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  const layerAlpha = Math.max(0, Math.min(1, state.opacity / 100));

  if (orbitFx) {
    const radius = Number(orbitFx.params.radius ?? 230);
    const speed = Number(orbitFx.params.speed ?? 1.1);
    const flatUnits = lines.flat().filter((u) => u.text !== '\n');
    const step = (Math.PI * 2) / Math.max(1, flatUnits.length);
    const rotOffset = state.effectiveTime * speed;
    for (let i = 0; i < flatUnits.length; i++) {
      const u = flatUnits[i];
      if (u.isWhitespace) continue;
      const angle = i * step + rotOffset - Math.PI / 2;
      const charW = cache.measureCharacterWidth(ctx, fontSpec, u.displayChar ?? u.text);
      ctx.save();
      ctx.translate(Math.cos(angle) * radius + u.xOffset, Math.sin(angle) * radius + u.yOffset);
      ctx.rotate(angle + Math.PI / 2);
      drawTextUnitGlyph(ctx, u, state, charW, renderScale, totalBlur, layerAlpha, fontSpec, gradientEffect, extrudeFx, strokeFx, karaokeFx);
      ctx.restore();
    }
    ctx.restore();
    ctx.filter = 'none';
    return;
  }

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineUnits = lines[lineIdx];
    const lineY = -totalHeight / 2 + lineIdx * lineAdvance;

    const getUnitFont = (u: EvaluatedTextUnit): string =>
      u.fontWeight !== undefined || u.ransomFont !== undefined
        ? `${u.fontWeight ?? style.fontWeight} ${style.fontSize}px "${u.ransomFont ?? style.fontFamily}", Inter, sans-serif`
        : fontSpec;

    const unitWidths: number[] = [];
    let totalLineWidth = 0;
    for (let i = 0; i < lineUnits.length; i++) {
      const u = lineUnits[i];
      const baseW = cache.measureCharacterWidth(ctx, getUnitFont(u), u.displayChar ?? u.text);
      const effectiveTracking = state.tracking + u.tracking;
      const trackingPx = (effectiveTracking / 1000) * style.fontSize;
      unitWidths.push(baseW);
      totalLineWidth += baseW + (i < lineUnits.length - 1 ? trackingPx : 0);
    }

    const drawLineAt = (startX: number) => {
      let cursorX = startX;
      for (let i = 0; i < lineUnits.length; i++) {
        const u = lineUnits[i];
        const charW = unitWidths[i];
        const effectiveTracking = state.tracking + u.tracking;
        const trackingPx = (effectiveTracking / 1000) * style.fontSize;
        if (!u.isWhitespace) {
          ctx.save();
          ctx.translate(cursorX + charW / 2 + u.xOffset, lineY + u.yOffset);
          drawTextUnitGlyph(ctx, u, state, charW, renderScale, totalBlur, layerAlpha, fontSpec, gradientEffect, extrudeFx, strokeFx, karaokeFx);
          ctx.restore();
        }
        cursorX += charW + trackingPx;
      }
    };

    if (marqueeFx) {
      const baseSpeed = Number(marqueeFx.params.speed ?? 210);
      const dir = lineIdx % 2 === 1 && marqueeFx.params.alternate ? -1 : 1;
      const period = Math.max(compWidth * 0.65, totalLineWidth + style.fontSize * 1.4);
      const shift = (((state.effectiveTime * baseSpeed * dir) % period) + period) % period;
      for (let rep = -1; rep <= 2; rep++) {
        drawLineAt(-totalLineWidth / 2 - shift + rep * period);
      }
    } else {
      const startX =
        style.textAlign === 'left'
          ? 0
          : style.textAlign === 'right'
            ? -totalLineWidth
            : -totalLineWidth / 2;
      drawLineAt(startX);
    }
  }

  ctx.restore();
  ctx.filter = 'none';
}

function drawLayerToContext(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  layerState: EvaluatedLayerState,
  uniformScale: number,
  compW: number,
  compH: number,
  cache: RenderResourceCache
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, layerState.opacity / 100));
  ctx.globalCompositeOperation = mapBlendMode(layerState.layer.blendMode);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.filter = 'none';

  const drawContent = () => {
    if (layerState.layer.type === 'text') {
      renderTextLayer(ctx, layerState, uniformScale, cache, compW);
    } else {
      renderShapeLayer(ctx, layerState, uniformScale);
    }
  };

  if (layerState.revealMaskType !== 'none') {
    if (layerState.revealMaskType === 'mirrorFloor') {
      drawContent();
      ctx.save();
      const reflectY = layerState.y + (layerState.layer.textStyle?.fontSize ?? 100) * 0.65;
      ctx.translate(0, reflectY * 2);
      ctx.scale(1, -1);
      ctx.globalAlpha *= 0.24;
      drawContent();
      ctx.restore();
    } else if (layerState.revealMaskType === 'xrayScan') {
      const scanX = compW * (0.12 + layerState.revealProgress * 0.76);
      ctx.save();
      ctx.globalAlpha *= 0.25;
      drawContent();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(scanX - compW * 0.14, 0, compW * 0.28, compH);
      ctx.clip();
      drawContent();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.fillRect(scanX - 2, layerState.y - 140, 4, 280);
      ctx.restore();
    } else {
      ctx.save();
      applyRevealMaskClip(ctx, layerState.revealMaskType, layerState.revealProgress, layerState, compW, compH);
      drawContent();
      ctx.restore();
    }
  } else {
    drawContent();
  }

  ctx.restore();
}

export function renderSpecToContext(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  spec: AnimationSpec,
  time: number,
  options: RenderOptions,
  cache: RenderResourceCache
): void {
  const { renderWidth, renderHeight, transparentBackground, showSafeGuides } = options;
  const compW = Math.max(1, spec.composition.width);
  const compH = Math.max(1, spec.composition.height);
  const scaleX = renderWidth / compW;
  const scaleY = renderHeight / compH;
  const uniformScale = (scaleX + scaleY) * 0.5;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, renderWidth, renderHeight);

  if (!transparentBackground) {
    const bgSurface = cache.getBackgroundSurface(
      renderWidth,
      renderHeight,
      spec.composition.backgroundColor,
      spec.composition.backgroundGradient,
      options.useOffscreenCanvas
    );
    if (bgSurface) {
      ctx.drawImage(bgSurface, 0, 0);
    } else {
      ctx.fillStyle = spec.composition.backgroundColor || '#090d16';
      ctx.fillRect(0, 0, renderWidth, renderHeight);
    }
  }

  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  const frame = evaluateSpecAtTime(spec, time);

  for (const layerState of frame.layers) {
    if (!layerState.visible || layerState.opacity <= 0.1) continue;

    if (hasPostRasterEffect(layerState.layer.effects)) {
      const layerPass = cache.getEffectSurface(`layer_${layerState.layer.id}`, renderWidth, renderHeight);
      const passCtx = layerPass?.getContext('2d') as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null;
      if (layerPass && passCtx) {
        passCtx.save();
        passCtx.setTransform(1, 0, 0, 1, 0, 0);
        passCtx.clearRect(0, 0, renderWidth, renderHeight);
        passCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        drawLayerToContext(passCtx, layerState, uniformScale, compW, compH, cache);
        passCtx.restore();

        compositePostEffects(
          ctx,
          layerPass,
          layerState.layer.effects,
          layerState.effectiveTime,
          renderWidth,
          renderHeight,
          cache
        );
        continue;
      }
    }

    drawLayerToContext(ctx, layerState, uniformScale, compW, compH, cache);
  }

  if (showSafeGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = Math.max(1, 1 / uniformScale);
    ctx.setLineDash([8 / uniformScale, 6 / uniformScale]);
    ctx.strokeRect(compW * 0.1, compH * 0.1, compW * 0.8, compH * 0.8);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.15)';
    ctx.strokeRect(compW * 0.05, compH * 0.05, compW * 0.9, compH * 0.9);
    ctx.restore();
  }

  ctx.restore();
}

export function renderSpecToCanvas(
  canvas: HTMLCanvasElement,
  spec: AnimationSpec,
  time: number,
  options: RenderOptions,
  cache: RenderResourceCache
): boolean {
  if (canvas.width !== options.renderWidth) canvas.width = options.renderWidth;
  if (canvas.height !== options.renderHeight) canvas.height = options.renderHeight;

  const targetCtx = canvas.getContext('2d');
  if (!targetCtx) return false;

  const { surface, isOffscreen } = cache.getStagingSurface(
    options.renderWidth,
    options.renderHeight,
    options.useOffscreenCanvas
  );

  if (surface && isOffscreen) {
    const offCtx = surface.getContext('2d') as OffscreenCanvasRenderingContext2D | null;
    if (offCtx) {
      renderSpecToContext(offCtx, spec, time, options, cache);
      targetCtx.save();
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.clearRect(0, 0, options.renderWidth, options.renderHeight);
      targetCtx.drawImage(surface, 0, 0);
      targetCtx.restore();
      return true;
    }
  }

  renderSpecToContext(targetCtx, spec, time, options, cache);
  return false;
}

export function captureSpecThumbnail(
  spec: AnimationSpec,
  time?: number,
  width = 480,
  height = 270
): string {
  if (typeof document === 'undefined' || typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return '';
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const cache = new RenderResourceCache();
    const sampleTime =
      time ?? Math.min(spec.composition.duration * 0.55, Math.max(0.5, spec.composition.duration * 0.45));

    renderSpecToCanvas(
      canvas,
      spec,
      sampleTime,
      {
        renderWidth: width,
        renderHeight: height,
        useOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      },
      cache
    );

    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return '';
  }
}
