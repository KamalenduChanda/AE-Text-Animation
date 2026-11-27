import type {
  AnimationSpec,
  LayerEffectSpec,
  PreviewQuality,
} from '../types/animation';
import {
  evaluateSpecAtTime,
  type EvaluatedLayerState,
  type EvaluatedTextUnit,
} from './evaluator';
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

function renderTextLayer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  state: EvaluatedLayerState,
  renderScale: number,
  cache: RenderResourceCache
): void {
  const style = state.layer.textStyle;
  if (!style) return;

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

  // Group evaluated units into lines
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
    ctx.shadowColor = hexWithAlpha(
      String(glowEffect.params.color ?? '#38bdf8'),
      Math.min(1, intensity)
    );
    ctx.shadowBlur = radius * renderScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  const layerAlpha = Math.max(0, Math.min(1, state.opacity / 100));

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineUnits = lines[lineIdx];
    const lineY = -totalHeight / 2 + lineIdx * lineAdvance;

    // Measure each unit's horizontal advance using cached character widths
    const unitWidths: number[] = [];
    let totalLineWidth = 0;

    for (let i = 0; i < lineUnits.length; i++) {
      const u = lineUnits[i];
      const baseW = cache.measureCharacterWidth(ctx, fontSpec, u.text);
      const effectiveTracking = state.tracking + u.tracking;
      const trackingPx = (effectiveTracking / 1000) * style.fontSize;
      const advance = baseW + (i < lineUnits.length - 1 ? trackingPx : 0);
      unitWidths.push(baseW);
      totalLineWidth += advance;
    }

    let cursorX =
      style.textAlign === 'left'
        ? 0
        : style.textAlign === 'right'
          ? -totalLineWidth
          : -totalLineWidth / 2;

    for (let i = 0; i < lineUnits.length; i++) {
      const u = lineUnits[i];
      const charW = unitWidths[i];
      const effectiveTracking = state.tracking + u.tracking;
      const trackingPx = (effectiveTracking / 1000) * style.fontSize;
      const centerX = cursorX + charW / 2;

      if (!u.isWhitespace && u.opacity > 0.2 && u.scale > 0.1) {
        const unitAlpha = layerAlpha * Math.max(0, Math.min(1, u.opacity / 100));
        if (unitAlpha > 0.004) {
          ctx.save();
          ctx.globalAlpha = unitAlpha;

          const unitBlur = totalBlur + u.blur;
          if (unitBlur > 0.08) {
            ctx.filter = `blur(${(unitBlur * renderScale).toFixed(2)}px)`;
          } else {
            ctx.filter = 'none';
          }

          ctx.translate(centerX + u.xOffset, lineY + u.yOffset);
          if (u.rotation !== 0) {
            ctx.rotate((u.rotation * Math.PI) / 180);
          }
          if (u.scale !== 100) {
            const s = u.scale / 100;
            ctx.scale(s, s);
          }

          if (gradientEffect) {
            const grad = ctx.createLinearGradient(
              0,
              -style.fontSize * 0.5,
              0,
              style.fontSize * 0.5
            );
            grad.addColorStop(
              0,
              String(gradientEffect.params.startColor ?? style.fillColor)
            );
            grad.addColorStop(
              1,
              String(gradientEffect.params.endColor ?? '#818cf8')
            );
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = style.fillColor;
          }

          ctx.fillText(u.text, 0, 0);

          if (style.strokeWidth > 0) {
            ctx.strokeStyle = style.strokeColor;
            ctx.lineWidth = style.strokeWidth;
            ctx.strokeText(u.text, 0, 0);
          }

          ctx.restore();
        }
      }

      cursorX += charW + trackingPx;
    }
  }

  ctx.restore();
  ctx.filter = 'none';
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

  // Render layers bottom-to-top (or top-down depending on AE convention; here index 0 = top or bottom?
  // Let's use Painter's order: index 0 = back layer (e.g. accent plate), higher index = front text layer)
  for (const layerState of frame.layers) {
    if (!layerState.visible || layerState.opacity <= 0.1) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, layerState.opacity / 100));
    ctx.globalCompositeOperation = mapBlendMode(layerState.layer.blendMode);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.filter = 'none';

    if (layerState.layer.type === 'text') {
      renderTextLayer(ctx, layerState, uniformScale, cache);
    } else {
      renderShapeLayer(ctx, layerState, uniformScale);
    }

    ctx.restore();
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
