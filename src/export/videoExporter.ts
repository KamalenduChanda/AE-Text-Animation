import type { AnimationSpec } from '../types/animation';
import { renderSpecToCanvas } from '../engine/canvasRenderer';
import { RenderResourceCache } from '../engine/resourceCache';

export type VideoBackgroundMode = 'composition' | 'solid' | 'transparent';
export type VideoFormatChoice = 'webm' | 'mp4';

export interface StockVideoExportOptions {
  width: number;
  height: number;
  fps: 30 | 60;
  format: VideoFormatChoice;
  backgroundMode: VideoBackgroundMode;
  customBackgroundColor: string;
  signal?: AbortSignal;
  onProgress?: (pct: number, label: string) => void;
}

export interface StockVideoExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'webm' | 'mp4';
  width: number;
  height: number;
  fps: number;
  duration: number;
  hasAlpha: boolean;
  note?: string;
}

export function pickSupportedVideoMime(
  preferredFormat: VideoFormatChoice,
  requireAlpha: boolean
): { mimeType: string; extension: 'webm' | 'mp4'; note?: string } {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder API is not supported in this browser.');
  }

  let note: string | undefined;
  const webmCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ];

  if (requireAlpha) {
    if (preferredFormat === 'mp4') {
      note =
        'MP4 does not support transparent alpha backgrounds in browser recording; exported as transparent WebM (VP9/VP8) instead.';
    }
    for (const mime of webmCandidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime, extension: 'webm', note };
      }
    }
  }

  if (preferredFormat === 'mp4') {
    for (const mime of mp4Candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime, extension: 'mp4' };
      }
    }
    note =
      'This browser does not support direct MP4 MediaRecorder encoding; exported as high-bitrate WebM instead.';
  }

  for (const mime of webmCandidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return { mimeType: mime, extension: 'webm', note };
    }
  }

  return { mimeType: '', extension: 'webm', note };
}

export async function exportSpecToStockVideo(
  spec: AnimationSpec,
  options: StockVideoExportOptions
): Promise<StockVideoExportResult> {
  const width = Math.max(128, Math.round(options.width));
  const height = Math.max(128, Math.round(options.height));
  const fps = options.fps;
  const duration = Math.max(0.5, spec.composition.duration);
  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const transparentBg = options.backgroundMode === 'transparent';

  const { mimeType, extension, note } = pickSupportedVideoMime(
    options.format,
    transparentBg
  );

  const exportSpec: AnimationSpec =
    options.backgroundMode === 'solid'
      ? {
          ...spec,
          composition: {
            ...spec.composition,
            backgroundColor: options.customBackgroundColor || '#000000',
            backgroundGradient: undefined,
          },
        }
      : spec;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const cache = new RenderResourceCache();

  // Render initial frame cleanly before starting capture
  renderSpecToCanvas(
    canvas,
    exportSpec,
    0,
    {
      renderWidth: width,
      renderHeight: height,
      useOffscreenCanvas: false,
      transparentBackground: transparentBg,
    },
    cache
  );

  const stream = canvas.captureStream(fps);
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond: width >= 1920 ? 12_000_000 : 6_000_000,
  };
  if (mimeType) recorderOptions.mimeType = mimeType;

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stoppedPromise = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () =>
      reject(new Error('Video recording failed during export.'));
  });

  const frameIntervalMs = 1000 / fps;
  recorder.start(Math.max(100, Math.round(frameIntervalMs * 4)));

  try {
    const startPerf = performance.now();
    for (let i = 0; i <= totalFrames; i++) {
      if (options.signal?.aborted) {
        throw new Error('Video export cancelled.');
      }

      const t = Math.min(duration, i / fps);
      renderSpecToCanvas(
        canvas,
        exportSpec,
        t,
        {
          renderWidth: width,
          renderHeight: height,
          useOffscreenCanvas: false,
          transparentBackground: transparentBg,
        },
        cache
      );

      const track = stream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      if (track && typeof track.requestFrame === 'function') {
        track.requestFrame();
      }

      options.onProgress?.(
        Math.min(99, Math.round((i / totalFrames) * 100)),
        `Rendering frame ${i} / ${totalFrames} (${t.toFixed(2)}s)`
      );

      // Pace frames accurately at target FPS so MediaRecorder timestamps match composition duration
      const targetPerf = startPerf + (i + 1) * frameIntervalMs;
      const waitMs = Math.max(0, targetPerf - performance.now());
      await new Promise((r) => setTimeout(r, waitMs));
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stoppedPromise;
  } finally {
    stream.getTracks().forEach((tr) => tr.stop());
    cache.clear();
  }

  options.onProgress?.(100, 'Video ready for download');

  const finalMime =
    recorder.mimeType || mimeType || (extension === 'mp4' ? 'video/mp4' : 'video/webm');
  const blob = new Blob(chunks, { type: finalMime });

  return {
    blob,
    mimeType: finalMime,
    extension,
    width,
    height,
    fps,
    duration,
    hasAlpha: transparentBg && extension === 'webm',
    note,
  };
}
