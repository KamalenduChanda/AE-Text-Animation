import type { ExtractedFrame } from '../types/animation';

export interface MotionSample {
  timestamp: number;
  motionScore: number; // 0..1 normalized MAD against previous sample
}

export interface AdaptiveSelectionConfig {
  rangeStart: number;
  rangeEnd: number;
  samplingDensity: 'sparse' | 'balanced' | 'dense';
  analysisDetail: 'low' | 'medium' | 'high';
  motionDetectionEnabled: boolean;
}

export function getMaxFrameBudget(
  density: 'sparse' | 'balanced' | 'dense',
  detail: 'low' | 'medium' | 'high'
): number {
  const densityBase = density === 'sparse' ? 8 : density === 'balanced' ? 16 : 26;
  const detailBonus = detail === 'low' ? 0 : detail === 'medium' ? 4 : 8;
  return densityBase + detailBonus;
}

/**
 * Pure algorithm that selects optimal timestamps from coarse motion samples.
 * Packs denser frames around motion bursts and scene transitions while
 * avoiding redundant identical frames in long static sections.
 */
export function selectAdaptiveTimestamps(
  samples: MotionSample[],
  config: AdaptiveSelectionConfig
): Array<{ timestamp: number; motionScore: number; reason: ExtractedFrame['reason'] }> {
  const start = Math.max(0, config.rangeStart);
  const end = Math.max(start + 0.05, config.rangeEnd);
  const span = end - start;
  const budget = getMaxFrameBudget(config.samplingDensity, config.analysisDetail);

  const selected: Array<{
    timestamp: number;
    motionScore: number;
    reason: ExtractedFrame['reason'];
  }> = [];

  const minGap =
    config.samplingDensity === 'dense'
      ? 0.045
      : config.samplingDensity === 'balanced'
        ? 0.08
        : 0.14;

  const addCandidate = (
    ts: number,
    motionScore: number,
    reason: ExtractedFrame['reason']
  ) => {
    const clamped = Math.max(start, Math.min(end, Number(ts.toFixed(3))));
    const tooClose = selected.some((s) => Math.abs(s.timestamp - clamped) < minGap);
    if (!tooClose) {
      selected.push({ timestamp: clamped, motionScore, reason });
    }
  };

  // Always include start and end anchors
  addCandidate(start, samples[0]?.motionScore ?? 0, 'anchor');
  addCandidate(end, samples[samples.length - 1]?.motionScore ?? 0, 'anchor');

  if (config.motionDetectionEnabled && samples.length > 2) {
    const scores = samples.map((s) => s.motionScore);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const variance =
      scores.reduce((acc, v) => acc + (v - mean) ** 2, 0) / scores.length;
    const std = Math.sqrt(variance);
    const transitionThresh = Math.max(0.14, mean + std * 1.4);
    const motionThresh = Math.max(0.025, mean + std * 0.35);

    // 1. Prioritize transition peaks (abrupt visual changes / appearances)
    const ranked = [...samples].sort((a, b) => b.motionScore - a.motionScore);
    for (const s of ranked) {
      if (selected.length >= Math.floor(budget * 0.72)) break;
      if (s.motionScore >= transitionThresh) {
        addCandidate(s.timestamp, s.motionScore, 'transition');
        // Add tight before/after bracket frames around transition
        addCandidate(s.timestamp - minGap * 1.1, s.motionScore * 0.7, 'motion-peak');
        addCandidate(s.timestamp + minGap * 1.1, s.motionScore * 0.7, 'motion-peak');
      } else if (s.motionScore >= motionThresh) {
        addCandidate(s.timestamp, s.motionScore, 'motion-peak');
      }
    }

    // 2. Pack intermediate frames inside active motion intervals
    const activeIntervals = samples.filter((s) => s.motionScore >= motionThresh);
    for (const s of activeIntervals) {
      if (selected.length >= budget - 2) break;
      addCandidate(s.timestamp - minGap * 1.25, s.motionScore * 0.6, 'motion-peak');
      addCandidate(s.timestamp + minGap * 1.25, s.motionScore * 0.6, 'motion-peak');
    }
  }

  // 3. Fill remaining budget with representative coverage across the timeline
  const remaining = Math.max(0, budget - selected.length);
  if (remaining > 0) {
    const steps = remaining + 1;
    for (let i = 1; i <= remaining; i++) {
      const t = start + (span * i) / steps;
      const nearest = samples.reduce(
        (best, cur) =>
          Math.abs(cur.timestamp - t) < Math.abs(best.timestamp - t) ? cur : best,
        samples[0] ?? { timestamp: t, motionScore: 0 }
      );
      addCandidate(t, nearest?.motionScore ?? 0, 'uniform');
    }
  }

  selected.sort((a, b) => a.timestamp - b.timestamp);
  return selected.slice(0, budget);
}

export function validateVideoFile(file: File): { valid: boolean; error?: string } {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const validExts = ['mp4', 'mov', 'webm'];
  const validMimes = ['video/mp4', 'video/quicktime', 'video/webm'];
  if (!validExts.includes(ext) && !validMimes.includes(file.type)) {
    return {
      valid: false,
      error: `Unsupported video format (${file.type || ext}). Supported formats: MP4, MOV, WebM.`,
    };
  }
  return { valid: true };
}

export function seekVideoElement(
  video: HTMLVideoElement,
  targetTime: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(0, Math.min(video.duration || targetTime, targetTime));
    if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
      resolve();
      return;
    }

    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(); // Resolve gracefully if browser stalls slightly on keyframe seek
    }, 3000);

    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Failed to seek video frame during extraction.'));
    };

    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = clamped;
  });
}

export function readVideoMetadata(
  srcUrl: string
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const onLoaded = () => {
      cleanup();
      resolve({
        duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
      });
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Browser could not decode video metadata. Try MP4 (H.264) or WebM.'));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onErr);
      video.src = '';
    };

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onErr);
    video.src = srcUrl;
  });
}

export async function extractAdaptiveFrames(
  videoSrcUrl: string,
  config: AdaptiveSelectionConfig,
  onProgress?: (pct: number, stage: string) => void
): Promise<ExtractedFrame[]> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoSrcUrl;

  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onErr);
      resolve();
    };
    const onErr = () => {
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onErr);
      reject(new Error('Could not decode video stream for frame extraction.'));
    };
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onErr);
  });

  const start = Math.max(0, config.rangeStart);
  const end = Math.min(video.duration || config.rangeEnd, Math.max(start + 0.1, config.rangeEnd));
  const span = end - start;

  // Step 1: Coarse motion/transition scan on compact 96x54 canvas
  const scanCanvas = document.createElement('canvas');
  scanCanvas.width = 96;
  scanCanvas.height = 54;
  const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });

  const coarseCount = Math.min(
    75,
    Math.max(12, Math.round(span * (config.samplingDensity === 'dense' ? 8 : 5)))
  );
  const samples: MotionSample[] = [];
  let prevData: Uint8ClampedArray | null = null;

  if (scanCtx && config.motionDetectionEnabled) {
    for (let i = 0; i < coarseCount; i++) {
      const t = start + (span * i) / Math.max(1, coarseCount - 1);
      await seekVideoElement(video, t);
      scanCtx.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);
      const data = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height).data;

      let motionScore = 0;
      if (prevData) {
        let diffSum = 0;
        // Sample luminance differences across RGB channels
        for (let p = 0; p < data.length; p += 4) {
          diffSum +=
            Math.abs(data[p] - prevData[p]) +
            Math.abs(data[p + 1] - prevData[p + 1]) +
            Math.abs(data[p + 2] - prevData[p + 2]);
        }
        motionScore = diffSum / ((data.length / 4) * 3 * 255);
      }
      prevData = new Uint8ClampedArray(data);
      samples.push({ timestamp: t, motionScore });
      onProgress?.(Math.round(((i + 1) / coarseCount) * 45), 'Detecting motion & transitions');
    }
  } else {
    for (let i = 0; i < coarseCount; i++) {
      const t = start + (span * i) / Math.max(1, coarseCount - 1);
      samples.push({ timestamp: t, motionScore: 0 });
    }
  }

  // Step 2: Select adaptive non-uniform timestamps
  const chosen = selectAdaptiveTimestamps(samples, {
    ...config,
    rangeStart: start,
    rangeEnd: end,
  });

  // Step 3: Render full-clarity analysis frames
  const targetW = config.analysisDetail === 'high' ? 960 : config.analysisDetail === 'medium' ? 720 : 512;
  const aspect = (video.videoWidth || 16) / Math.max(1, video.videoHeight || 9);
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = targetW;
  frameCanvas.height = Math.max(120, Math.round(targetW / aspect));
  const frameCtx = frameCanvas.getContext('2d');

  const extracted: ExtractedFrame[] = [];
  for (let i = 0; i < chosen.length; i++) {
    const item = chosen[i];
    await seekVideoElement(video, item.timestamp);
    if (frameCtx) {
      frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
      const dataUrl = frameCanvas.toDataURL(
        'image/jpeg',
        config.analysisDetail === 'high' ? 0.86 : 0.76
      );
      extracted.push({
        id: `frame-${i}-${Math.round(item.timestamp * 1000)}`,
        timestamp: item.timestamp,
        dataUrl,
        motionScore: Number(item.motionScore.toFixed(4)),
        reason: item.reason,
      });
    }
    onProgress?.(
      45 + Math.round(((i + 1) / Math.max(1, chosen.length)) * 55),
      `Extracting keyframe ${i + 1}/${chosen.length} (${item.timestamp.toFixed(2)}s)`
    );
  }

  video.src = '';
  return extracted;
}

export async function captureVideoFrameDataUrl(
  video: HTMLVideoElement,
  time: number,
  maxWidth = 640
): Promise<string> {
  await seekVideoElement(video, time);
  const aspect = (video.videoWidth || 16) / Math.max(1, video.videoHeight || 9);
  const w = Math.min(maxWidth, video.videoWidth || maxWidth);
  const h = Math.max(90, Math.round(w / aspect));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(video, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.8);
}
