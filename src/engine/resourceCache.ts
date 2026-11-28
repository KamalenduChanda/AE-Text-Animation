export interface TextLayoutChar {
  char: string;
  x: number;
  width: number;
  unitIndex: number;
}

export interface TextLayoutLine {
  lineIndex: number;
  yOffset: number;
  width: number;
  chars: TextLayoutChar[];
}

export interface CachedTextMetrics {
  charWidths: Map<string, number>;
  spaceWidth: number;
  ascent: number;
  descent: number;
}

export function createOffscreenSurface(
  width: number,
  height: number
): HTMLCanvasElement | OffscreenCanvas | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }
  return null;
}

export function isOffscreenCanvasSupported(): boolean {
  return typeof OffscreenCanvas !== 'undefined';
}

export class RenderResourceCache {
  private fontMetricsCache = new Map<string, CachedTextMetrics>();
  private backgroundCacheKey = '';
  private backgroundSurface: HTMLCanvasElement | OffscreenCanvas | null = null;
  private stagingSurface: HTMLCanvasElement | OffscreenCanvas | null = null;
  private stagingW = 0;
  private stagingH = 0;
  private stagingOffscreen = false;
  private effectSurfaces = new Map<string, HTMLCanvasElement | OffscreenCanvas>();

  getEffectSurface(
    key: string,
    width: number,
    height: number
  ): HTMLCanvasElement | OffscreenCanvas | null {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const existing = this.effectSurfaces.get(key);
    if (existing && existing.width === w && existing.height === h) {
      return existing;
    }
    const created = createOffscreenSurface(w, h);
    if (created) {
      this.effectSurfaces.set(key, created);
    }
    return created;
  }

  getStagingSurface(
    width: number,
    height: number,
    preferOffscreen: boolean
  ): { surface: HTMLCanvasElement | OffscreenCanvas | null; isOffscreen: boolean } {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const canOffscreen = preferOffscreen && isOffscreenCanvasSupported();

    if (
      this.stagingSurface &&
      this.stagingW === w &&
      this.stagingH === h &&
      this.stagingOffscreen === canOffscreen
    ) {
      return { surface: this.stagingSurface, isOffscreen: this.stagingOffscreen };
    }

    if (canOffscreen) {
      this.stagingSurface = new OffscreenCanvas(w, h);
      this.stagingOffscreen = true;
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      this.stagingSurface = c;
      this.stagingOffscreen = false;
    } else {
      this.stagingSurface = null;
      this.stagingOffscreen = false;
    }

    this.stagingW = w;
    this.stagingH = h;
    return { surface: this.stagingSurface, isOffscreen: this.stagingOffscreen };
  }

  getBackgroundSurface(
    width: number,
    height: number,
    bgColor: string,
    gradient:
      | { enabled: boolean; startColor: string; endColor: string; angle: number }
      | undefined,
    preferOffscreen: boolean
  ): HTMLCanvasElement | OffscreenCanvas | null {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const key = `${w}x${h}|${bgColor}|${
      gradient?.enabled
        ? `${gradient.startColor}-${gradient.endColor}-${gradient.angle}`
        : 'solid'
    }|${preferOffscreen}`;

    if (this.backgroundCacheKey === key && this.backgroundSurface) {
      return this.backgroundSurface;
    }

    const surface = preferOffscreen
      ? createOffscreenSurface(w, h)
      : typeof document !== 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: w, height: h })
        : null;

    if (!surface) return null;
    const ctx = surface.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) return null;

    if (gradient?.enabled) {
      const rad = ((gradient.angle ?? 135) * Math.PI) / 180;
      const cx = w / 2;
      const cy = h / 2;
      const halfLen = Math.hypot(w, h) / 2;
      const dx = Math.cos(rad) * halfLen;
      const dy = Math.sin(rad) * halfLen;
      const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
      grad.addColorStop(0, gradient.startColor);
      grad.addColorStop(1, gradient.endColor);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = bgColor || '#090d16';
    }
    ctx.fillRect(0, 0, w, h);

    this.backgroundCacheKey = key;
    this.backgroundSurface = surface;
    return surface;
  }

  measureCharacterWidth(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    fontSpec: string,
    ch: string
  ): number {
    let entry = this.fontMetricsCache.get(fontSpec);
    if (!entry) {
      if (this.fontMetricsCache.size > 80) {
        const firstKey = this.fontMetricsCache.keys().next().value;
        if (firstKey !== undefined) this.fontMetricsCache.delete(firstKey);
      }
      ctx.font = fontSpec;
      const sample = ctx.measureText('Mg');
      entry = {
        charWidths: new Map<string, number>(),
        spaceWidth: ctx.measureText(' ').width,
        ascent: sample.actualBoundingBoxAscent || 0,
        descent: sample.actualBoundingBoxDescent || 0,
      };
      this.fontMetricsCache.set(fontSpec, entry);
    }

    if (ch === ' ') return entry.spaceWidth;
    let w = entry.charWidths.get(ch);
    if (w === undefined) {
      ctx.font = fontSpec;
      w = ctx.measureText(ch).width;
      entry.charWidths.set(ch, w);
    }
    return w;
  }

  clear(): void {
    this.fontMetricsCache.clear();
    this.backgroundCacheKey = '';
    this.backgroundSurface = null;
    this.stagingSurface = null;
    this.effectSurfaces.clear();
  }
}
