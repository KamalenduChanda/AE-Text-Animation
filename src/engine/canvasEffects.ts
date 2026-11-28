import type { LayerEffectSpec, RevealMaskType } from '../types/animation';
import type { EvaluatedLayerState } from './evaluator';
import type { RenderResourceCache } from './resourceCache';

export function hasPostRasterEffect(effects: LayerEffectSpec[]): boolean {
  return effects.some(
    (fx) =>
      fx.enabled &&
      (fx.type === 'rgbSplit' ||
        fx.type === 'glitchSlice' ||
        fx.type === 'pixelate' ||
        fx.type === 'waveDistort' ||
        fx.type === 'lightSweep' ||
        fx.type === 'crtScanlines' ||
        fx.type === 'particleDissolve' ||
        fx.type === 'strobeInvert')
  );
}

export function applyRevealMaskClip(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  maskType: RevealMaskType,
  progress: number,
  state: EvaluatedLayerState,
  compW: number,
  compH: number
): void {
  const p = Math.max(0, Math.min(1, progress));
  const style = state.layer.textStyle;
  const approxH = style ? style.fontSize * 1.65 : compH * 0.4;

  ctx.beginPath();
  if (maskType === 'boxClip') {
    const h = approxH * p;
    ctx.rect(0, state.y - approxH / 2 + (approxH - h), compW, Math.max(1, h + 16));
  } else if (maskType === 'splitCenter') {
    const halfW = (compW * 0.55) * p;
    ctx.rect(compW * 0.5 - halfW, 0, Math.max(2, halfW * 2), compH);
  } else if (maskType === 'tornEdge') {
    const edgeX = compW * p;
    ctx.moveTo(0, 0);
    for (let y = 0; y <= compH; y += 28) {
      const jag = Math.sin(y * 0.17 + 1.3) * 18 + Math.cos(y * 0.43) * 10;
      ctx.lineTo(Math.max(0, edgeX + jag), y);
    }
    ctx.lineTo(0, compH);
    ctx.closePath();
  } else if (maskType === 'spotlight') {
    const radius = 120 + p * Math.max(compW, compH) * 0.65;
    const cx = compW * (0.2 + p * 0.35);
    ctx.arc(cx, state.y, radius, 0, Math.PI * 2);
  } else if (maskType === 'frostedWipe') {
    const strips = 18;
    const sw = compW / strips;
    for (let i = 0; i < strips; i++) {
      const localP = Math.max(0, Math.min(1, p * 1.4 - (i / strips) * 0.4));
      const w = sw * localP;
      ctx.rect(i * sw, 0, w, compH);
    }
  } else {
    ctx.rect(0, 0, compW, compH);
  }
  ctx.clip();
}

function drawTintedCopy(
  sourceCanvas: HTMLCanvasElement | OffscreenCanvas,
  cache: RenderResourceCache,
  color: string,
  w: number,
  h: number
): HTMLCanvasElement | OffscreenCanvas | null {
  const tintSurf = cache.getEffectSurface('rgbTint', w, h);
  if (!tintSurf) return null;
  const tctx = tintSurf.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!tctx) return null;

  tctx.setTransform(1, 0, 0, 1, 0, 0);
  tctx.clearRect(0, 0, w, h);
  tctx.globalCompositeOperation = 'source-over';
  tctx.drawImage(sourceCanvas, 0, 0);
  tctx.globalCompositeOperation = 'source-atop';
  tctx.fillStyle = color;
  tctx.fillRect(0, 0, w, h);
  tctx.globalCompositeOperation = 'source-over';
  return tintSurf;
}

export function compositePostEffects(
  targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  layerCanvas: HTMLCanvasElement | OffscreenCanvas,
  effects: LayerEffectSpec[],
  time: number,
  renderW: number,
  renderH: number,
  cache: RenderResourceCache
): void {
  const enabled = effects.filter((e) => e.enabled);
  const pixelateFx = enabled.find((e) => e.type === 'pixelate');
  const waveFx = enabled.find((e) => e.type === 'waveDistort');
  const glitchFx = enabled.find((e) => e.type === 'glitchSlice');
  const rgbFx = enabled.find((e) => e.type === 'rgbSplit');
  const sweepFx = enabled.find((e) => e.type === 'lightSweep');
  const crtFx = enabled.find((e) => e.type === 'crtScanlines');
  const particleFx = enabled.find((e) => e.type === 'particleDissolve');
  const strobeFx = enabled.find((e) => e.type === 'strobeInvert');

  let activeCanvas: HTMLCanvasElement | OffscreenCanvas = layerCanvas;

  // 1. Pixelate downscale -> upsample crisp
  if (pixelateFx) {
    const startBlock = Number(pixelateFx.params.maxBlock ?? 28);
    const dur = Math.max(0.2, Number(pixelateFx.params.duration ?? 1.4));
    const p = Math.max(0, Math.min(1, time / dur));
    const blockSize = Math.max(1, Math.round(startBlock * (1 - p) + 1));
    if (blockSize > 2) {
      const tinyW = Math.max(12, Math.round(renderW / blockSize));
      const tinyH = Math.max(8, Math.round(renderH / blockSize));
      const tiny = cache.getEffectSurface('pixelTiny', tinyW, tinyH);
      const out = cache.getEffectSurface('pixelOut', renderW, renderH);
      if (tiny && out) {
        const tinyCtx = tiny.getContext('2d') as CanvasRenderingContext2D | null;
        const outCtx = out.getContext('2d') as CanvasRenderingContext2D | null;
        if (tinyCtx && outCtx) {
          tinyCtx.clearRect(0, 0, tinyW, tinyH);
          tinyCtx.imageSmoothingEnabled = false;
          tinyCtx.drawImage(activeCanvas, 0, 0, tinyW, tinyH);
          outCtx.clearRect(0, 0, renderW, renderH);
          outCtx.imageSmoothingEnabled = false;
          outCtx.drawImage(tiny, 0, 0, renderW, renderH);
          outCtx.imageSmoothingEnabled = true;
          activeCanvas = out;
        }
      }
    }
  }

  // 2. Wave / Liquid / Acid distortion
  if (waveFx) {
    const amp = Number(waveFx.params.amplitude ?? 18);
    const freq = Number(waveFx.params.frequency ?? 0.035);
    const speed = Number(waveFx.params.speed ?? 4.5);
    const decay = waveFx.params.settle ? Math.max(0, 1 - time / 1.8) : 1;
    const effAmp = amp * decay;
    if (effAmp > 0.3) {
      const waveSurf = cache.getEffectSurface('waveOut', renderW, renderH);
      if (waveSurf) {
        const wctx = waveSurf.getContext('2d') as CanvasRenderingContext2D | null;
        if (wctx) {
          wctx.clearRect(0, 0, renderW, renderH);
          const strips = 48;
          const sh = renderH / strips;
          for (let i = 0; i < strips; i++) {
            const sy = i * sh;
            const dx = Math.sin(sy * freq + time * speed) * effAmp;
            wctx.drawImage(activeCanvas, 0, sy, renderW, sh + 0.5, dx, sy, renderW, sh + 0.5);
          }
          activeCanvas = waveSurf;
        }
      }
    }
  }

  // 3. Light sweep specular streak masked onto activeCanvas
  if (sweepFx) {
    const speed = Number(sweepFx.params.speed ?? 0.85);
    const width = Number(sweepFx.params.width ?? 0.16);
    const sweepSurf = cache.getEffectSurface('sweepOut', renderW, renderH);
    if (sweepSurf) {
      const sctx = sweepSurf.getContext('2d') as CanvasRenderingContext2D | null;
      if (sctx) {
        sctx.clearRect(0, 0, renderW, renderH);
        sctx.drawImage(activeCanvas, 0, 0);
        sctx.globalCompositeOperation = 'source-atop';
        const pos = ((time * speed) % 1.6) - 0.3;
        const x0 = pos * renderW;
        const x1 = x0 + width * renderW;
        const grad = sctx.createLinearGradient(x0, 0, x1, renderH * 0.25);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, String(sweepFx.params.color ?? 'rgba(255,255,255,0.85)'));
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, renderW, renderH);
        sctx.globalCompositeOperation = 'source-over';
        activeCanvas = sweepSurf;
      }
    }
  }

  targetCtx.save();
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);

  // 4. RGB Chromatic Split
  if (rgbFx) {
    const maxOffset = Number(rgbFx.params.offset ?? 10);
    const burst = Math.abs(Math.sin(time * 9)) * (Number(rgbFx.params.pulse ?? 1) > 0 ? 1 : 0.65);
    const dx = Math.max(2, maxOffset * Math.max(0.35, burst)) * (renderW / 1920);
    const redCopy = drawTintedCopy(activeCanvas, cache, '#ef4444', renderW, renderH);
    const cyanCopy = drawTintedCopy(activeCanvas, cache, '#22d3ee', renderW, renderH);
    if (redCopy && cyanCopy) {
      targetCtx.save();
      targetCtx.globalAlpha = 0.72;
      targetCtx.globalCompositeOperation = 'screen';
      targetCtx.drawImage(redCopy, -dx, 0);
      targetCtx.drawImage(cyanCopy, dx, 0);
      targetCtx.restore();
    }
  }

  // 5. Glitch Slice
  if (glitchFx) {
    const slices = Number(glitchFx.params.slices ?? 10);
    const jitter = Number(glitchFx.params.amount ?? 34) * (renderW / 1920);
    const seedTick = Math.floor(time * 16);
    targetCtx.drawImage(activeCanvas, 0, 0);
    for (let i = 0; i < slices; i++) {
      const hFrac = 0.03 + (((seedTick * 17 + i * 31) % 7) / 100);
      const yFrac = ((seedTick * 23 + i * 47) % 70) / 100 + 0.15;
      const sy = Math.floor(yFrac * renderH);
      const sh = Math.max(4, Math.floor(hFrac * renderH));
      const shift = Math.sin(seedTick * 3.7 + i * 2.1) * jitter;
      targetCtx.drawImage(activeCanvas, 0, sy, renderW, sh, shift, sy, renderW, sh);
    }
  } else {
    targetCtx.drawImage(activeCanvas, 0, 0);
  }

  // 6. Particle / Sand / Ember Dissolve overlay
  if (particleFx) {
    const count = Number(particleFx.params.count ?? 70);
    const color = String(particleFx.params.color ?? '#f97316');
    const windX = Number(particleFx.params.windX ?? 120);
    const windY = Number(particleFx.params.windY ?? -45);
    const progress = Math.max(0, Math.min(1, time / Math.max(0.5, Number(particleFx.params.duration ?? 2.2))));
    targetCtx.save();
    targetCtx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const s1 = Math.abs(Math.sin(i * 19.31));
      const s2 = Math.abs(Math.cos(i * 43.17));
      const life = (progress + s1) % 1;
      const px = renderW * (0.24 + s1 * 0.52) + life * windX * (renderW / 1920);
      const py = renderH * (0.38 + s2 * 0.24) + life * windY * (renderH / 1080);
      const r = Math.max(1.2, (1 - life) * 4.5 * (renderW / 1920));
      targetCtx.globalAlpha = (1 - life) * 0.85;
      targetCtx.beginPath();
      targetCtx.arc(px, py, r, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.restore();
  }

  // 7. CRT Scanlines
  if (crtFx) {
    const gap = Math.max(3, Math.round(4 * (renderH / 1080)));
    targetCtx.save();
    targetCtx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    for (let y = 0; y < renderH; y += gap * 2) {
      targetCtx.fillRect(0, y, renderW, gap);
    }
    targetCtx.restore();
  }

  // 8. Hard-Cut Strobe Color Invert
  if (strobeFx) {
    const rate = Number(strobeFx.params.rate ?? 7);
    if (Math.floor(time * rate) % 2 === 1) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'difference';
      targetCtx.fillStyle = '#ffffff';
      targetCtx.fillRect(0, 0, renderW, renderH);
      targetCtx.restore();
    }
  }

  targetCtx.restore();
}
