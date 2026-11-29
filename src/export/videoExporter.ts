import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { AnimationSpec } from '../types/animation';
import { renderSpecToCanvas } from '../engine/canvasRenderer';
import { RenderResourceCache } from '../engine/resourceCache';
import { buildZipBlob, type ZipFileEntry } from './zipBuilder';

export type VideoBackgroundMode = 'composition' | 'solid' | 'transparent';
export type VideoFormatChoice = 'mp4' | 'png-sequence' | 'webm';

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
  extension: 'webm' | 'mp4' | 'zip';
  width: number;
  height: number;
  fps: number;
  duration: number;
  hasAlpha: boolean;
  frameCount?: number;
  previewPosterUrl?: string;
  note?: string;
}

export function pickSupportedVideoMime(
  preferredFormat: 'webm' | 'mp4',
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

function buildExportSpec(
  spec: AnimationSpec,
  options: StockVideoExportOptions
): AnimationSpec {
  if (options.backgroundMode !== 'solid') return spec;
  return {
    ...spec,
    composition: {
      ...spec.composition,
      backgroundColor: options.customBackgroundColor || '#000000',
      backgroundGradient: undefined,
    },
  };
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PNG frame.'));
          return;
        }
        void blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(reject);
      },
      'image/png'
    );
  });
}

async function pickSupportedAvcCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const candidates = ['avc1.4d002a', 'avc1.640028', 'avc1.42E01F', 'avc1.42001E'];
  for (const codec of candidates) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (check.supported) return codec;
    } catch {
      // Try next H.264 profile
    }
  }
  return null;
}

async function exportPngSequenceArchive(
  exportSpec: AnimationSpec,
  width: number,
  height: number,
  fps: 30 | 60,
  duration: number,
  transparentBg: boolean,
  options: StockVideoExportOptions,
  note?: string
): Promise<StockVideoExportResult> {
  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const cache = new RenderResourceCache();
  const entries: ZipFileEntry[] = [];
  let previewPosterUrl = '';
  const midFrame = Math.floor(totalFrames * 0.45);

  try {
    for (let i = 0; i < totalFrames; i++) {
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
      if (i === midFrame) {
        previewPosterUrl = canvas.toDataURL('image/png');
      }
      const pngBytes = await canvasToPngBytes(canvas);
      const padded = String(i).padStart(4, '0');
      entries.push({ name: `frame_${padded}.png`, data: pngBytes });
      options.onProgress?.(
        Math.min(97, Math.round(((i + 1) / totalFrames) * 95)),
        `Encoding PNG frame ${i + 1} / ${totalFrames}`
      );
    }
  } finally {
    cache.clear();
  }

  options.onProgress?.(98, 'Packaging PNG Sequence (.zip)...');
  const blob = buildZipBlob(entries);
  options.onProgress?.(100, 'PNG Sequence ready for After Effects & Premiere Pro');

  return {
    blob,
    mimeType: 'application/zip',
    extension: 'zip',
    width,
    height,
    fps,
    duration,
    hasAlpha: transparentBg,
    frameCount: totalFrames,
    previewPosterUrl,
    note:
      note ??
      'Extract this ZIP and import frame_0000.png with "PNG Sequence" checked in After Effects or Premiere Pro for full lossless alpha transparency.',
  };
}

async function exportH264Mp4Muxed(
  exportSpec: AnimationSpec,
  rawWidth: number,
  rawHeight: number,
  fps: 30 | 60,
  duration: number,
  options: StockVideoExportOptions
): Promise<StockVideoExportResult> {
  // H.264 requires even pixel dimensions
  const width = Math.max(128, rawWidth & ~1);
  const height = Math.max(128, rawHeight & ~1);
  const bitrate = width >= 1920 ? 14_000_000 : 8_000_000;
  const codec = await pickSupportedAvcCodec(width, height, fps, bitrate);
  if (!codec || typeof VideoFrame === 'undefined') {
    throw new Error('WEBCODECS_H264_UNAVAILABLE');
  }

  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const cache = new RenderResourceCache();

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  const frameDurationUs = Math.round(1_000_000 / fps);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) {
        throw new Error('Video export cancelled.');
      }
      if (encodeError) throw encodeError;

      const t = Math.min(duration, i / fps);
      renderSpecToCanvas(
        canvas,
        exportSpec,
        t,
        {
          renderWidth: width,
          renderHeight: height,
          useOffscreenCanvas: false,
          transparentBackground: false,
        },
        cache
      );

      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      encoder.encode(frame, { keyFrame: i % fps === 0 });
      frame.close();

      if (encoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 4));
      }

      options.onProgress?.(
        Math.min(97, Math.round(((i + 1) / totalFrames) * 96)),
        `Encoding H.264 frame ${i + 1} / ${totalFrames}`
      );
    }

    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    cache.clear();
  }

  options.onProgress?.(100, 'Standard H.264 MP4 ready for Premiere Pro & After Effects');

  return {
    blob: new Blob([target.buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    extension: 'mp4',
    width,
    height,
    fps,
    duration,
    hasAlpha: false,
    frameCount: totalFrames,
  };
}

export async function exportSpecToStockVideo(
  spec: AnimationSpec,
  options: StockVideoExportOptions
): Promise<StockVideoExportResult> {
  const width = Math.max(128, Math.round(options.width));
  const height = Math.max(128, Math.round(options.height));
  const fps = options.fps;
  const duration = Math.max(0.5, spec.composition.duration);
  const transparentBg = options.backgroundMode === 'transparent';
  const exportSpec = buildExportSpec(spec, options);

  if (options.format === 'png-sequence') {
    return exportPngSequenceArchive(
      exportSpec,
      width,
      height,
      fps,
      duration,
      transparentBg,
      options
    );
  }

  if (options.format === 'mp4') {
    if (transparentBg) {
      return exportPngSequenceArchive(
        exportSpec,
        width,
        height,
        fps,
        duration,
        true,
        options,
        'Standard MP4 (H.264) does not carry alpha transparency; exported a lossless PNG Sequence (.zip) with Alpha that imports natively into After Effects & Premiere Pro.'
      );
    }
    try {
      return await exportH264Mp4Muxed(
        exportSpec,
        width,
        height,
        fps,
        duration,
        options
      );
    } catch (err) {
      if (err instanceof Error && err.message !== 'WEBCODECS_H264_UNAVAILABLE') {
        throw err;
      }
    }
  }

  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const preferredRec: 'webm' | 'mp4' = options.format === 'mp4' ? 'mp4' : 'webm';
  const { mimeType, extension, note } = pickSupportedVideoMime(
    preferredRec,
    transparentBg
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const cache = new RenderResourceCache();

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
    note:
      extension === 'webm'
        ? note ??
          'Note: WebM requires the free fnord WebM plug-in in After Effects & Premiere Pro; use MP4 (H.264) or PNG Sequence (.zip) for plugin-free Adobe import.'
        : note,
  };
}
