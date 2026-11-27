import type {
  AnimationSpec,
  PreviewSettings,
  PreviewTelemetry,
} from '../types/animation';
import {
  computePreviewDimensions,
  renderSpecToCanvas,
} from './canvasRenderer';
import { isOffscreenCanvasSupported, RenderResourceCache } from './resourceCache';

export interface PreviewEngineCallbacks {
  onTelemetry?: (telemetry: PreviewTelemetry) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
}

export class PreviewEngine {
  private canvas: HTMLCanvasElement;
  private container: HTMLElement | null;
  private spec: AnimationSpec;
  private settings: PreviewSettings;
  private callbacks: PreviewEngineCallbacks;
  private cache = new RenderResourceCache();

  private isPlaying = false;
  private loop = true;
  private currentTime = 0;
  private anchorPerfMs = 0;
  private anchorSpecTime = 0;

  private rafId: number | null = null;
  private lastDrawPerfMs = 0;
  private frameTimestamps: number[] = [];
  private lastFrameDurationMs = 0;
  private pausedByVisibility = false;
  private offscreenActive = false;
  private transparentBackground = false;
  private showSafeGuides = false;

  private cssWidth = 640;
  private cssHeight = 360;
  private renderWidth = 640;
  private renderHeight = 360;

  private resizeObserver: ResizeObserver | null = null;
  private dprMediaQuery: MediaQueryList | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    container: HTMLElement | null,
    initialSpec: AnimationSpec,
    initialSettings: PreviewSettings,
    callbacks: PreviewEngineCallbacks = {}
  ) {
    this.canvas = canvas;
    this.container = container;
    this.spec = initialSpec;
    this.settings = initialSettings;
    this.callbacks = callbacks;

    this.updateDimensions();
    this.setupListeners();
    this.renderSingleFrame(this.currentTime);
  }

  private setupListeners(): void {
    if (typeof ResizeObserver !== 'undefined' && this.container) {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateDimensions();
        if (!this.isPlaying) {
          this.renderSingleFrame(this.currentTime);
        }
      });
      this.resizeObserver.observe(this.container);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.attachDprListener();
  }

  private attachDprListener(): void {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    if (this.dprMediaQuery) {
      this.dprMediaQuery.removeEventListener('change', this.handleDprChange);
    }
    this.dprMediaQuery = window.matchMedia(
      `(resolution: ${window.devicePixelRatio}dppx)`
    );
    this.dprMediaQuery.addEventListener('change', this.handleDprChange);
  }

  private handleDprChange = (): void => {
    this.attachDprListener();
    this.updateDimensions();
    if (!this.isPlaying) {
      this.renderSingleFrame(this.currentTime);
    }
  };

  private handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      this.pausedByVisibility = true;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.isPlaying) {
        // Freeze anchor cleanly without jumping when returning
        this.currentTime = this.computeTimeAtPerf(performance.now());
        this.anchorSpecTime = this.currentTime;
      }
      this.emitTelemetry();
    } else {
      this.pausedByVisibility = false;
      if (this.isPlaying) {
        this.anchorPerfMs = performance.now();
        this.anchorSpecTime = this.currentTime;
        this.lastDrawPerfMs = 0;
        this.frameTimestamps = [];
        this.scheduleNextTick();
      } else {
        this.renderSingleFrame(this.currentTime);
      }
    }
  };

  public updateDimensions(): void {
    if (this.container) {
      const rect = this.container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.cssWidth = rect.width;
        this.cssHeight = rect.height;
      }
    }
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dims = computePreviewDimensions(
      this.spec.composition.width,
      this.spec.composition.height,
      this.cssWidth,
      this.cssHeight,
      dpr,
      this.settings.quality
    );
    this.renderWidth = dims.width;
    this.renderHeight = dims.height;
  }

  public setSpec(spec: AnimationSpec): void {
    this.spec = spec;
    this.updateDimensions();
    if (this.currentTime > spec.composition.duration) {
      this.currentTime = 0;
      this.anchorSpecTime = 0;
      this.anchorPerfMs = performance.now();
    }
    if (!this.isPlaying) {
      this.renderSingleFrame(this.currentTime);
    }
  }

  public setSettings(settings: PreviewSettings): void {
    this.settings = settings;
    this.updateDimensions();
    if (!this.isPlaying) {
      this.renderSingleFrame(this.currentTime);
    }
    this.emitTelemetry();
  }

  public setRenderFlags(flags: {
    transparentBackground?: boolean;
    showSafeGuides?: boolean;
    loop?: boolean;
  }): void {
    if (flags.transparentBackground !== undefined) {
      this.transparentBackground = flags.transparentBackground;
    }
    if (flags.showSafeGuides !== undefined) {
      this.showSafeGuides = flags.showSafeGuides;
    }
    if (flags.loop !== undefined) {
      this.loop = flags.loop;
    }
    if (!this.isPlaying) {
      this.renderSingleFrame(this.currentTime);
    }
  }

  public seek(time: number): void {
    const duration = Math.max(0.05, this.spec.composition.duration);
    const clamped = Math.max(0, Math.min(duration, time));
    this.currentTime = clamped;
    this.anchorSpecTime = clamped;
    this.anchorPerfMs = performance.now();
    this.renderSingleFrame(clamped);
    this.emitTelemetry();
  }

  public getTime(): number {
    return this.currentTime;
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  public play(): void {
    if (this.isPlaying) return;
    const duration = Math.max(0.05, this.spec.composition.duration);
    if (!this.loop && this.currentTime >= duration - 1e-3) {
      this.currentTime = 0;
    }
    this.isPlaying = true;
    this.anchorSpecTime = this.currentTime;
    this.anchorPerfMs = performance.now();
    this.lastDrawPerfMs = 0;
    this.frameTimestamps = [];
    this.callbacks.onPlayStateChange?.(true);
    if (!this.pausedByVisibility) {
      this.scheduleNextTick();
    }
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.currentTime = this.computeTimeAtPerf(performance.now());
    this.isPlaying = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.callbacks.onPlayStateChange?.(false);
    this.renderSingleFrame(this.currentTime);
    this.emitTelemetry();
  }

  public togglePlay(): void {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  private computeTimeAtPerf(nowMs: number): number {
    const duration = Math.max(0.05, this.spec.composition.duration);
    const elapsedSec = Math.max(0, (nowMs - this.anchorPerfMs) / 1000);
    const raw = this.anchorSpecTime + elapsedSec;
    if (this.loop) {
      return raw % duration;
    }
    return Math.min(duration, raw);
  }

  private scheduleNextTick(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    if (!this.isPlaying || this.pausedByVisibility) return;

    const targetFps =
      this.settings.fpsTarget === '30'
        ? 30
        : this.settings.fpsTarget === '60'
          ? 60
          : null;

    if (targetFps !== null && this.lastDrawPerfMs > 0) {
      const minInterval = 1000 / targetFps - 1.5;
      if (nowMs - this.lastDrawPerfMs < minInterval) {
        this.scheduleNextTick();
        return;
      }
    }

    this.lastDrawPerfMs = nowMs;
    const t = this.computeTimeAtPerf(nowMs);
    this.currentTime = t;

    const startDraw = performance.now();
    this.renderSingleFrame(t);
    this.lastFrameDurationMs = performance.now() - startDraw;

    // Record timestamp for accurate rolling FPS measurement
    this.frameTimestamps.push(nowMs);
    while (
      this.frameTimestamps.length > 1 &&
      nowMs - this.frameTimestamps[0] > 750
    ) {
      this.frameTimestamps.shift();
    }

    this.emitTelemetry();

    if (!this.loop && t >= this.spec.composition.duration - 1e-4) {
      this.pause();
      return;
    }

    this.scheduleNextTick();
  };

  public renderSingleFrame(time: number): void {
    this.offscreenActive = renderSpecToCanvas(
      this.canvas,
      this.spec,
      time,
      {
        renderWidth: this.renderWidth,
        renderHeight: this.renderHeight,
        useOffscreenCanvas:
          this.settings.useOffscreenCanvas && isOffscreenCanvasSupported(),
        transparentBackground: this.transparentBackground,
        showSafeGuides: this.showSafeGuides,
      },
      this.cache
    );
  }

  private emitTelemetry(): void {
    if (!this.callbacks.onTelemetry) return;

    let actualFps = 0;
    if (this.isPlaying && this.frameTimestamps.length >= 2) {
      const spanMs =
        this.frameTimestamps[this.frameTimestamps.length - 1] -
        this.frameTimestamps[0];
      if (spanMs > 0) {
        actualFps = ((this.frameTimestamps.length - 1) * 1000) / spanMs;
      }
    }

    const targetFpsLabel =
      this.settings.fpsTarget === 'adaptive'
        ? 'Adaptive (Display-Dependent)'
        : `${this.settings.fpsTarget} FPS Target`;

    this.callbacks.onTelemetry({
      actualFps: Number(actualFps.toFixed(1)),
      frameTimeMs: Number(this.lastFrameDurationMs.toFixed(2)),
      targetFpsLabel,
      renderWidth: this.renderWidth,
      renderHeight: this.renderHeight,
      offscreenActive: this.offscreenActive,
      pausedByVisibility: this.pausedByVisibility,
      currentTime: this.currentTime,
    });
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.dprMediaQuery) {
      this.dprMediaQuery.removeEventListener('change', this.handleDprChange);
      this.dprMediaQuery = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.cache.clear();
  }
}
