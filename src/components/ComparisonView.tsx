import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Layers,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  AnimationSpec,
  DifferenceAnalysisResult,
  PreviewSettings,
  ReferenceVideoMetadata,
} from '../types/animation';
import { renderSpecToCanvas } from '../engine/canvasRenderer';
import { RenderResourceCache } from '../engine/resourceCache';
import { captureVideoFrameDataUrl } from '../video/frameExtractor';
import { analyzeDifferencesWithGemini } from '../services/geminiClient';
import { applyDifferenceRecommendations } from '../engine/specMutations';
import { EffectControls } from './EffectControls';
import { SimpleControls } from './SimpleControls';
import type { CustomFontRecord } from '../storage/fontStorage';

interface ComparisonViewProps {
  videoUrl: string | null;
  referenceMeta?: ReferenceVideoMetadata;
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  previewSettings: PreviewSettings;
  onSavePreset?: () => void;
  customFonts?: CustomFontRecord[];
  onFontImported?: (rec: CustomFontRecord) => void;
}

type CompareMode = 'side-by-side' | 'overlay' | 'opacity-slider';

export const ComparisonView: React.FC<ComparisonViewProps> = ({
  videoUrl,
  referenceMeta,
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  previewSettings,
  onSavePreset,
  customFonts = [],
  onFontImported,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recreatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef(new RenderResourceCache());
  const rafRef = useRef<number | null>(null);

  const [mode, setMode] = useState<CompareMode>('side-by-side');
  const [overlayOpacity, setOverlayOpacity] = useState(0.55);
  const [transparentRecreated, setTransparentRecreated] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [syncTime, setSyncTime] = useState(0);

  const [analyzingDiff, setAnalyzingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<DifferenceAnalysisResult | null>(
    null
  );
  const [fineTuneMode, setFineTuneMode] = useState<'simple' | 'pro'>('simple');

  const rangeStart = referenceMeta?.rangeStart ?? 0;
  const maxDuration = useMemo(() => {
    const refSpan = referenceMeta
      ? Math.max(0.5, referenceMeta.rangeEnd - referenceMeta.rangeStart)
      : spec.composition.duration;
    return Math.max(spec.composition.duration, refSpan);
  }, [referenceMeta, spec.composition.duration]);

  const drawRecreatedAt = (localTime: number) => {
    const canvas = recreatedCanvasRef.current;
    if (!canvas) return;
    const scale =
      previewSettings.quality === 'low'
        ? 0.45
        : previewSettings.quality === 'medium'
          ? 0.7
          : 1.0;
    const rw = Math.max(320, Math.round(960 * scale));
    const rh = Math.max(
      180,
      Math.round((rw * spec.composition.height) / Math.max(1, spec.composition.width))
    );

    renderSpecToCanvas(
      canvas,
      spec,
      Math.max(0, Math.min(spec.composition.duration, localTime)),
      {
        renderWidth: rw,
        renderHeight: rh,
        useOffscreenCanvas: previewSettings.useOffscreenCanvas,
        transparentBackground:
          mode !== 'side-by-side' && transparentRecreated,
      },
      cacheRef.current
    );
  };

  useEffect(() => {
    drawRecreatedAt(syncTime);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, mode, transparentRecreated, previewSettings]);

  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = () => {
      const video = videoRef.current;
      let t = syncTime;
      if (video && videoUrl) {
        t = Math.max(0, video.currentTime - rangeStart);
        if (video.ended || t >= maxDuration - 0.02) {
          video.currentTime = rangeStart;
          t = 0;
          if (video.paused) {
            void video.play().catch(() => {});
          }
        }
      } else {
        t = (syncTime + 1 / 60) % maxDuration;
      }
      setSyncTime(t);
      drawRecreatedAt(t);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, videoUrl, rangeStart, maxDuration, spec, mode, transparentRecreated]);

  const seekBoth = (localTime: number) => {
    const clamped = Math.max(0, Math.min(maxDuration, localTime));
    setSyncTime(clamped);
    if (videoRef.current && videoUrl) {
      videoRef.current.currentTime = rangeStart + clamped;
    }
    drawRecreatedAt(clamped);
  };

  const togglePlayBoth = async () => {
    const video = videoRef.current;
    if (isPlaying) {
      video?.pause();
      setIsPlaying(false);
    } else {
      if (video && videoUrl) {
        if (Math.abs(video.currentTime - (rangeStart + syncTime)) > 0.08) {
          video.currentTime = rangeStart + syncTime;
        }
        try {
          await video.play();
        } catch {
          // Ignore autoplay restriction if muted flag overridden
        }
      }
      setIsPlaying(true);
    }
  };

  const stepFrame = (delta: number) => {
    if (isPlaying) {
      videoRef.current?.pause();
      setIsPlaying(false);
    }
    const fps = spec.composition.fps || 60;
    seekBoth(syncTime + delta / fps);
  };

  const handleAnalyseDifferences = async () => {
    if (!videoRef.current || !videoUrl) {
      setDiffError('Upload a reference video first to compare visual frames.');
      return;
    }
    setAnalyzingDiff(true);
    setDiffError(null);
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    }

    try {
      const sampleFractions = [0.05, 0.25, 0.5, 0.8];
      const times = Array.from(
        new Set([
          Number(syncTime.toFixed(2)),
          ...sampleFractions.map((f) =>
            Number((spec.composition.duration * f).toFixed(2))
          ),
        ])
      ).slice(0, 4);

      const offCanvas = document.createElement('canvas');
      offCanvas.width = 640;
      offCanvas.height = Math.max(
        180,
        Math.round((640 * spec.composition.height) / Math.max(1, spec.composition.width))
      );
      const localCache = new RenderResourceCache();

      const pairs: Array<{
        timestamp: number;
        referenceDataUrl: string;
        recreatedDataUrl: string;
      }> = [];

      for (const t of times) {
        const refDataUrl = await captureVideoFrameDataUrl(
          videoRef.current,
          rangeStart + t,
          640
        );
        renderSpecToCanvas(
          offCanvas,
          spec,
          t,
          {
            renderWidth: offCanvas.width,
            renderHeight: offCanvas.height,
            useOffscreenCanvas: false,
            transparentBackground: false,
          },
          localCache
        );
        const recDataUrl = offCanvas.toDataURL('image/jpeg', 0.8);
        pairs.push({
          timestamp: t,
          referenceDataUrl: refDataUrl,
          recreatedDataUrl: recDataUrl,
        });
      }

      // Restore playhead position
      seekBoth(syncTime);

      const result = await analyzeDifferencesWithGemini({
        currentSpec: spec,
        pairs,
        referenceAnalysis: referenceMeta?.analysis,
      });
      setDiffResult(result);
    } catch (err) {
      setDiffError(err instanceof Error ? err.message : 'Difference analysis failed.');
    } finally {
      setAnalyzingDiff(false);
    }
  };

  const applyAllFixes = () => {
    if (!diffResult) return;
    const updated = applyDifferenceRecommendations(spec, diffResult.differences);
    onUpdateSpec(updated, true);
  };

  const frameNumber = Math.round(syncTime * (spec.composition.fps || 60));

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 overflow-hidden">
      {/* Main Comparison Stage & AI Difference Inspector */}
      <div className="flex-1 min-w-0 flex flex-col gap-3 overflow-y-auto pr-1">
        {/* Toolbar */}
        <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setMode('side-by-side')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                mode === 'side-by-side'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Side-by-Side</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('overlay')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                mode === 'overlay'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Overlay</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('opacity-slider')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                mode === 'opacity-slider'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Opacity Slider</span>
            </button>
          </div>

          {mode !== 'side-by-side' && (
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-2 text-slate-300">
                <span>Recreated Opacity {Math.round(overlayOpacity * 100)}%</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={overlayOpacity}
                  onChange={(e) => setOverlayOpacity(parseFloat(e.target.value))}
                  className="w-28 accent-cyan-400"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transparentRecreated}
                  onChange={(e) => setTransparentRecreated(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Transparent BG</span>
              </label>
            </div>
          )}

          <div className="flex items-center gap-2">
            {onSavePreset && (
              <button
                type="button"
                onClick={onSavePreset}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save Preset</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAnalyseDifferences}
              disabled={analyzingDiff || !videoUrl}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-500 hover:opacity-95 text-slate-950 font-semibold text-xs disabled:opacity-40"
            >
              {analyzingDiff ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{analyzingDiff ? 'Analysing Differences...' : 'Analyse Differences'}</span>
            </button>
          </div>
        </div>

        {/* Visual Comparison Viewport */}
        {!videoUrl ? (
          <div className="bg-[#0d111a] border border-dashed border-slate-700 rounded-xl p-10 text-center text-sm text-slate-400">
            Upload a reference video (MP4, MOV, or WebM) in the Upload & Analyze tab to unlock side-by-side, overlay, and frame-by-frame comparison.
          </div>
        ) : (
          <div className="bg-[#080a0f] border border-slate-800 rounded-xl p-3 space-y-3">
            {mode === 'side-by-side' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Original Reference Video
                  </div>
                  <div className="bg-black rounded-lg overflow-hidden border border-slate-800 aspect-video flex items-center justify-center">
                    <video
                      ref={videoRef}
                      src={videoUrl}
                      muted
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-cyan-400 uppercase tracking-wider">
                    Recreated Animation (Canonical Engine)
                  </div>
                  <div className="bg-black rounded-lg overflow-hidden border border-slate-800 aspect-video flex items-center justify-center">
                    <canvas
                      ref={recreatedCanvasRef}
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="relative bg-black rounded-lg overflow-hidden border border-slate-800 aspect-video max-h-[420px] mx-auto w-full">
                <video
                  ref={videoRef}
                  src={videoUrl}
                  muted
                  playsInline
                  className="absolute inset-0 w-full h-full object-contain"
                />
                <canvas
                  ref={recreatedCanvasRef}
                  style={{ opacity: mode === 'overlay' ? 0.6 : overlayOpacity }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
                <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 border border-slate-700 text-[10px] text-slate-200">
                  {mode === 'overlay'
                    ? 'Overlay Blend (60%)'
                    : `Opacity Compare: ${Math.round(overlayOpacity * 100)}%`}
                </div>
              </div>
            )}

            {/* Synchronized Transport & Frame-by-Frame Stepping */}
            <div className="flex flex-col gap-2 pt-1 border-t border-slate-800/80">
              <input
                type="range"
                min={0}
                max={maxDuration}
                step={0.001}
                value={syncTime}
                onChange={(e) => {
                  if (isPlaying) {
                    videoRef.current?.pause();
                    setIsPlaying(false);
                  }
                  seekBoth(parseFloat(e.target.value));
                }}
                aria-label="Synchronized Comparison Scrubber"
                className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded cursor-pointer"
              />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => seekBoth(0)}
                    className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
                    title="Reset to start"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrame(-1)}
                    className="flex items-center gap-0.5 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 hover:border-slate-700 text-xs"
                    title="Step backward 1 frame"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>-1f</span>
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayBoth}
                    className="flex items-center gap-1.5 px-3 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause Sync</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Play Sync</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrame(1)}
                    className="flex items-center gap-0.5 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200 hover:border-slate-700 text-xs"
                    title="Step forward 1 frame"
                  >
                    <span>+1f</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="font-mono text-xs text-slate-300">
                  t = {syncTime.toFixed(3)}s | Frame #{frameNumber} @{' '}
                  {spec.composition.fps}fps
                </div>
              </div>
            </div>
          </div>
        )}

        {/* AI Difference Analysis Output */}
        {diffError && (
          <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-lg p-3 text-xs">
            {diffError}
          </div>
        )}

        {diffResult && (
          <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-3 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  AI Visual Difference Analysis
                </span>
                <span className="px-2 py-0.5 rounded-full text-xs font-mono font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  Match Score: {Math.round(diffResult.overallMatchScore)}%
                </span>
              </div>
              {diffResult.differences.some((d) => d.specPatch) && (
                <button
                  type="button"
                  onClick={applyAllFixes}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 text-xs font-medium"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Apply Recommended Fixes</span>
                </button>
              )}
            </div>

            <p className="text-xs text-slate-300">{diffResult.summary}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {diffResult.differences.map((d) => (
                <div
                  key={d.id}
                  className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">{d.area}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-semibold ${
                        d.severity === 'high'
                          ? 'bg-rose-500/15 text-rose-300'
                          : d.severity === 'medium'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {d.severity}
                    </span>
                  </div>
                  <p className="text-slate-400 text-[11px]">{d.observation}</p>
                  <p className="text-cyan-300 text-[11px]">Fix: {d.suggestedFix}</p>
                  {d.specPatch && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSpec(applyDifferenceRecommendations(spec, [d]), true)
                      }
                      className="mt-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] hover:bg-cyan-500/25"
                    >
                      Apply This Fix
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right Quick-Adjust Controls alongside Comparison */}
      <aside className="w-full lg:w-[320px] shrink-0 bg-[#0b0e16] border border-slate-800 rounded-xl p-2.5 overflow-hidden flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Fine-Tune Match
          </span>
          <div className="flex bg-slate-950 border border-slate-800 rounded p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setFineTuneMode('simple')}
              className={`px-2 py-0.5 rounded ${
                fineTuneMode === 'simple'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => setFineTuneMode('pro')}
              className={`px-2 py-0.5 rounded ${
                fineTuneMode === 'pro'
                  ? 'bg-violet-500/20 text-violet-300'
                  : 'text-slate-400'
              }`}
            >
              Pro
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">
          {fineTuneMode === 'simple' ? (
            <SimpleControls
              spec={spec}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onUpdateSpec={onUpdateSpec}
              onSwitchToPro={() => setFineTuneMode('pro')}
              customFonts={customFonts}
              onFontImported={onFontImported}
            />
          ) : (
            <EffectControls
              spec={spec}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onUpdateSpec={onUpdateSpec}
              getCurrentTime={() => syncTime}
              compact
              customFonts={customFonts}
              onFontImported={onFontImported}
            />
          )}
        </div>
      </aside>
    </div>
  );
};
