import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Grid,
  Pause,
  Play,
  Repeat,
  RotateCcw,
} from 'lucide-react';
import type {
  AnimationSpec,
  PreviewSettings,
  PreviewTelemetry,
} from '../types/animation';
import { PreviewEngine } from '../engine/previewEngine';

interface PreviewCanvasProps {
  spec: AnimationSpec;
  previewSettings: PreviewSettings;
  onChangePreviewSettings?: (next: PreviewSettings) => void;
  externalEngineRef?: React.MutableRefObject<PreviewEngine | null>;
  headerFpsRef?: React.RefObject<HTMLSpanElement | null>;
  headerOffscreenRef?: React.RefObject<HTMLSpanElement | null>;
  onTimeScrubbed?: (time: number) => void;
  timelinePlayheadRef?: React.RefObject<HTMLDivElement | null>;
  timelineTimecodeRef?: React.RefObject<HTMLSpanElement | null>;
  compact?: boolean;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  spec,
  previewSettings,
  onChangePreviewSettings,
  externalEngineRef,
  headerFpsRef,
  headerOffscreenRef,
  onTimeScrubbed,
  timelinePlayheadRef,
  timelineTimecodeRef,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PreviewEngine | null>(null);

  // Direct DOM refs so 60-120fps telemetry NEVER triggers React re-renders
  const localFpsRef = useRef<HTMLSpanElement | null>(null);
  const localFrameTimeRef = useRef<HTMLSpanElement | null>(null);
  const localResRef = useRef<HTMLSpanElement | null>(null);
  const localTimeRef = useRef<HTMLSpanElement | null>(null);
  const localScrubberRef = useRef<HTMLInputElement | null>(null);
  const visibilityBadgeRef = useRef<HTMLSpanElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [showSafeGuides, setShowSafeGuides] = useState(false);

  const durationRef = useRef(spec.composition.duration);
  durationRef.current = spec.composition.duration;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleTelemetry = (tel: PreviewTelemetry) => {
      const fpsStr = `${tel.actualFps.toFixed(1)} FPS`;
      if (localFpsRef.current) localFpsRef.current.textContent = fpsStr;
      if (headerFpsRef?.current) headerFpsRef.current.textContent = fpsStr;
      if (localFrameTimeRef.current) {
        localFrameTimeRef.current.textContent = `${tel.frameTimeMs.toFixed(1)} ms`;
      }
      if (localResRef.current) {
        localResRef.current.textContent = `Preview ${tel.renderWidth}×${tel.renderHeight}`;
      }
      if (headerOffscreenRef?.current) {
        headerOffscreenRef.current.textContent = tel.offscreenActive
          ? 'OffscreenCanvas: Active'
          : 'Canvas 2D Direct';
      }
      if (visibilityBadgeRef.current) {
        visibilityBadgeRef.current.style.display = tel.pausedByVisibility
          ? 'inline-flex'
          : 'none';
      }

      const tc = `${tel.currentTime.toFixed(2)}s / ${durationRef.current.toFixed(2)}s`;
      if (localTimeRef.current) localTimeRef.current.textContent = tc;
      if (timelineTimecodeRef?.current) {
        timelineTimecodeRef.current.textContent = `${tel.currentTime.toFixed(3)}s`;
      }
      if (localScrubberRef.current) {
        localScrubberRef.current.value = String(tel.currentTime);
      }
      if (timelinePlayheadRef?.current) {
        const pct =
          durationRef.current > 0
            ? (tel.currentTime / durationRef.current) * 100
            : 0;
        timelinePlayheadRef.current.style.left = `${Math.min(100, Math.max(0, pct))}%`;
      }
    };

    const engine = new PreviewEngine(
      canvas,
      containerRef.current,
      spec,
      previewSettings,
      {
        onTelemetry: handleTelemetry,
        onPlayStateChange: setIsPlaying,
      }
    );

    engineRef.current = engine;
    if (externalEngineRef) externalEngineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
      if (externalEngineRef) externalEngineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setSpec(spec);
  }, [spec]);

  useEffect(() => {
    engineRef.current?.setSettings(previewSettings);
  }, [previewSettings]);

  useEffect(() => {
    engineRef.current?.setRenderFlags({ loop, showSafeGuides });
  }, [loop, showSafeGuides]);

  const stepFrame = (deltaFrames: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.getPlaying()) eng.pause();
    const frameDur = 1 / Math.max(1, spec.composition.fps);
    const nextTime = Math.max(
      0,
      Math.min(spec.composition.duration, eng.getTime() + deltaFrames * frameDur)
    );
    eng.seek(nextTime);
    onTimeScrubbed?.(nextTime);
  };

  const handleScrub = (nextTime: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.getPlaying()) eng.pause();
    eng.seek(nextTime);
    onTimeScrubbed?.(nextTime);
  };

  const aspectRatio = `${spec.composition.width} / ${spec.composition.height}`;

  return (
    <div className="flex flex-col bg-[#080a0f] border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Viewport Header */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 bg-[#0d111a] flex items-center justify-between gap-2 text-[11px] flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-200">
            {spec.composition.name}
          </span>
          <span className="text-slate-500 font-mono">
            Export {spec.composition.width}×{spec.composition.height} @{' '}
            {spec.composition.fps}fps
          </span>
          <span
            ref={localResRef}
            className="text-cyan-400/90 font-mono bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded"
          >
            Preview --
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            ref={visibilityBadgeRef}
            style={{ display: 'none' }}
            className="items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]"
          >
            Paused (Tab Inactive)
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-emerald-400">
            <Cpu className="w-3 h-3" />
            <span ref={localFpsRef}>0.0 FPS</span>
          </span>
          <span ref={localFrameTimeRef} className="font-mono text-slate-400">
            0.0 ms
          </span>
          <span className="text-slate-500 hidden sm:inline">
            (
            {previewSettings.fpsTarget === 'adaptive'
              ? 'Adaptive — Display/HW limited'
              : `${previewSettings.fpsTarget} FPS cap`}
            )
          </span>
        </div>
      </div>

      {/* Canvas Stage */}
      <div
        ref={containerRef}
        className={`relative w-full flex items-center justify-center bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px] ${
          compact ? 'min-h-[220px] max-h-[340px]' : 'min-h-[280px] flex-1'
        } p-3 overflow-hidden`}
      >
        <div
          className="relative shadow-2xl ring-1 ring-slate-700/80 rounded overflow-hidden max-w-full max-h-full"
          style={{ aspectRatio, width: '100%', maxHeight: compact ? '310px' : '54vh' }}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block object-contain bg-black"
          />
        </div>
      </div>

      {/* Transport & Quick Preview Controls */}
      <div className="px-3 py-2 border-t border-slate-800/80 bg-[#0d111a] flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={localScrubberRef}
            type="range"
            min={0}
            max={spec.composition.duration}
            step={0.001}
            defaultValue={0}
            onChange={(e) => handleScrub(parseFloat(e.target.value))}
            aria-label="Composition Scrubber"
            className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleScrub(0)}
              title="Jump to Start"
              className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Previous Frame (-1f)"
              className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.togglePlay()}
              className="flex items-center gap-1.5 px-3 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Play</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Next Frame (+1f)"
              className="p-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <span
              ref={localTimeRef}
              className="ml-2 font-mono text-xs text-slate-300"
            >
              0.00s / {spec.composition.duration.toFixed(2)}s
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              title="Toggle Loop Playback"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
                loop
                  ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <Repeat className="w-3 h-3" />
              <span>Loop</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSafeGuides((v) => !v)}
              title="Toggle Title/Action Safe Guides"
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
                showSafeGuides
                  ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <Grid className="w-3 h-3" />
              <span>Guides</span>
            </button>
            {onChangePreviewSettings && (
              <label className="flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-slate-900 border border-slate-800 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={previewSettings.useOffscreenCanvas}
                  onChange={(e) =>
                    onChangePreviewSettings({
                      ...previewSettings,
                      useOffscreenCanvas: e.target.checked,
                    })
                  }
                  className="accent-cyan-400"
                />
                <span>OffscreenCanvas</span>
              </label>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
