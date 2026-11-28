import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns2,
  FileVideo,
  Film,
  Loader2,
  RefreshCw,
  ScanEye,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AnimationSpec,
  ExtractedFrame,
  PreviewSettings,
  ReferenceVideoMetadata,
  VideoAnalysisResult,
} from '../types/animation';
import {
  extractAdaptiveFrames,
  readVideoMetadata,
  validateVideoFile,
} from '../video/frameExtractor';
import {
  analyzeVideoWithGemini,
  deleteGeminiRemoteFile,
  pollGeminiFileUntilActive,
  uploadVideoViaGeminiFilesApi,
} from '../services/geminiClient';
import { reconstructSpecFromAnalysis } from '../engine/reconstructor';
import { ComparisonView } from './ComparisonView';
import type { CustomFontRecord } from '../storage/fontStorage';

export interface RecreateSessionState {
  file: File | null;
  videoUrl: string | null;
  frames: ExtractedFrame[];
}

interface RecreateWorkspaceProps {
  session: RecreateSessionState;
  onSetSession: React.Dispatch<React.SetStateAction<RecreateSessionState>>;
  referenceMeta?: ReferenceVideoMetadata;
  onUpdateReferenceMeta: (meta?: ReferenceVideoMetadata) => void;
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onApplyReconstructedSpec: (
    nextSpec: AnimationSpec,
    meta: ReferenceVideoMetadata
  ) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  previewSettings: PreviewSettings;
  onOpenStudio: () => void;
  onSavePreset?: () => void;
  customFonts?: CustomFontRecord[];
  onFontImported?: (rec: CustomFontRecord) => void;
}

type SubTab = 'upload' | 'inspector' | 'compare';

export const RecreateWorkspace: React.FC<RecreateWorkspaceProps> = ({
  session,
  onSetSession,
  referenceMeta,
  onUpdateReferenceMeta,
  spec,
  selectedLayerId,
  onSelectLayer,
  onApplyReconstructedSpec,
  onUpdateSpec,
  previewSettings,
  onOpenStudio,
  onSavePreset,
  customFonts = [],
  onFontImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const [subTab, setSubTab] = useState<SubTab>('upload');
  const [dragOver, setDragOver] = useState(false);
  const [showAdvancedAnalysis, setShowAdvancedAnalysis] = useState(false);
  const [showFullBreakdown, setShowFullBreakdown] = useState(false);

  const [useEntireVideo, setUseEntireVideo] = useState(true);
  const [rangeStart, setRangeStart] = useState(referenceMeta?.rangeStart ?? 0);
  const [rangeEnd, setRangeEnd] = useState(referenceMeta?.rangeEnd ?? 4);
  const [autoExtract, setAutoExtract] = useState(true);
  const [samplingDensity, setSamplingDensity] = useState<
    'sparse' | 'balanced' | 'dense'
  >(referenceMeta?.samplingDensity ?? 'balanced');
  const [analysisDetail, setAnalysisDetail] = useState<'low' | 'medium' | 'high'>(
    referenceMeta?.analysisDetail ?? 'medium'
  );
  const [motionDetection, setMotionDetection] = useState(
    referenceMeta?.motionDetectionEnabled ?? true
  );
  const [inputMethod, setInputMethod] = useState<
    'auto' | 'frames-only' | 'files-api'
  >('auto');

  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [filesApiStatus, setFilesApiStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLoadVideoFile = async (file: File) => {
    setErrorMsg(null);
    const check = validateVideoFile(file);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Unsupported video file.');
      return;
    }

    if (session.videoUrl) {
      URL.revokeObjectURL(session.videoUrl);
    }
    if (referenceMeta?.geminiFileName) {
      void deleteGeminiRemoteFile(referenceMeta.geminiFileName);
    }

    const url = URL.createObjectURL(file);
    try {
      const meta = await readVideoMetadata(url);
      const nextMeta: ReferenceVideoMetadata = {
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type || 'video/mp4',
        duration: Number(meta.duration.toFixed(3)),
        width: meta.width,
        height: meta.height,
        rangeStart: 0,
        rangeEnd: Number(meta.duration.toFixed(3)),
        analysisDetail,
        samplingDensity,
        motionDetectionEnabled: motionDetection,
      };
      onSetSession({ file, videoUrl: url, frames: [] });
      onUpdateReferenceMeta(nextMeta);
      setRangeStart(0);
      setRangeEnd(Number(meta.duration.toFixed(3)));
      setUseEntireVideo(true);
      setFilesApiStatus('');
    } catch (err) {
      URL.revokeObjectURL(url);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load video.');
    }
  };

  const handleRemoveReference = () => {
    if (session.videoUrl) {
      URL.revokeObjectURL(session.videoUrl);
    }
    if (referenceMeta?.geminiFileName) {
      void deleteGeminiRemoteFile(referenceMeta.geminiFileName);
    }
    onSetSession({ file: null, videoUrl: null, frames: [] });
    onUpdateReferenceMeta(undefined);
    setFilesApiStatus('');
    setErrorMsg(null);
  };

  const runExtractionOnly = async (): Promise<ExtractedFrame[]> => {
    if (!session.videoUrl || !referenceMeta) return [];
    const effectiveStart = useEntireVideo ? 0 : Math.max(0, rangeStart);
    const effectiveEnd = useEntireVideo
      ? referenceMeta.duration
      : Math.min(referenceMeta.duration, Math.max(effectiveStart + 0.1, rangeEnd));

    setStatusMessage('Running local browser video decode & adaptive frame extraction...');
    const frames = await extractAdaptiveFrames(
      session.videoUrl,
      {
        rangeStart: effectiveStart,
        rangeEnd: effectiveEnd,
        samplingDensity,
        analysisDetail,
        motionDetectionEnabled: motionDetection,
      },
      (pct, stage) => {
        setProgressPct(Math.round(pct * 0.45));
        setStatusMessage(stage);
      }
    );
    onSetSession((prev) => ({ ...prev, frames }));
    return frames;
  };

  const handleAnalyzeAndRecreate = async () => {
    if (!session.file || !session.videoUrl || !referenceMeta) {
      setErrorMsg('Please upload a reference video first.');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    setProgressPct(2);
    setFilesApiStatus('');

    const effectiveStart = useEntireVideo ? 0 : Math.max(0, rangeStart);
    const effectiveEnd = useEntireVideo
      ? referenceMeta.duration
      : Math.min(referenceMeta.duration, Math.max(effectiveStart + 0.1, rangeEnd));

    let remoteFileName: string | undefined;

    try {
      let extractedFrames = session.frames;
      if (autoExtract || extractedFrames.length === 0) {
        extractedFrames = await runExtractionOnly();
      }

      const useFilesApi =
        inputMethod === 'files-api' ||
        (inputMethod === 'auto' && session.file.size > 15 * 1024 * 1024);

      let videoFileUri: string | undefined;
      let videoMimeType: string | undefined;

      if (useFilesApi) {
        setStatusMessage('Uploading video via official Gemini Files API...');
        setFilesApiStatus('UPLOADING (0%)');
        const uploaded = await uploadVideoViaGeminiFilesApi(session.file, (pct) => {
          setProgressPct(45 + Math.round(pct * 0.25));
          setFilesApiStatus(`UPLOADING (${pct}%)`);
        });
        remoteFileName = uploaded.name;
        videoFileUri = uploaded.uri;
        videoMimeType = uploaded.mimeType;

        if (uploaded.state !== 'ACTIVE') {
          setFilesApiStatus(`PROCESSING (${uploaded.state})`);
          setStatusMessage('Waiting for Gemini Files API video processing...');
          const active = await pollGeminiFileUntilActive(uploaded.name, (state) => {
            setFilesApiStatus(`STATE: ${state}`);
          });
          videoFileUri = active.uri;
          videoMimeType = active.mimeType;
        } else {
          setFilesApiStatus('ACTIVE');
        }
      }

      setProgressPct(75);
      setStatusMessage(
        `Sending ${useFilesApi ? 'Gemini Files API video + ' : ''}${extractedFrames.length} adaptive frames to Gemini...`
      );

      const { analysis, remoteFileCleanedUp } = await analyzeVideoWithGemini({
        videoFileUri,
        videoMimeType,
        videoFileName: remoteFileName,
        cleanupRemoteFile: true,
        frames: extractedFrames,
        videoMeta: {
          duration: referenceMeta.duration,
          width: referenceMeta.width,
          height: referenceMeta.height,
          rangeStart: effectiveStart,
          rangeEnd: effectiveEnd,
          analysisDetail,
        },
      });

      if (remoteFileName) {
        setFilesApiStatus(
          remoteFileCleanedUp ? 'ANALYZED & REMOTE FILE CLEANED UP' : 'ANALYZED'
        );
      }

      setProgressPct(92);
      setStatusMessage('Reconstructing canonical AnimationSpec...');

      const reconstructed = reconstructSpecFromAnalysis(analysis, {
        width: referenceMeta.width,
        height: referenceMeta.height,
        duration: effectiveEnd - effectiveStart,
        fps: spec.composition.fps || 60,
        fileName: referenceMeta.fileName,
      });

      const updatedMeta: ReferenceVideoMetadata = {
        ...referenceMeta,
        rangeStart: effectiveStart,
        rangeEnd: effectiveEnd,
        analysisDetail,
        samplingDensity,
        motionDetectionEnabled: motionDetection,
        analyzedAt: new Date().toISOString(),
        analysis,
      };

      onApplyReconstructedSpec(reconstructed, updatedMeta);
      setProgressPct(100);
      setStatusMessage('Recreation complete! Loaded into Studio & Comparison.');
      setSubTab('compare');
    } catch (err) {
      if (remoteFileName) {
        void deleteGeminiRemoteFile(remoteFileName);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Video recreation failed.');
    } finally {
      setRunning(false);
    }
  };

  const analysis: VideoAnalysisResult | undefined = referenceMeta?.analysis;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3 overflow-hidden">
      {/* Workspace Header & Sub-Navigation */}
      <div className="flex items-center justify-between gap-3 flex-wrap bg-[#0d111a] border border-slate-800 rounded-xl px-3 py-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
            <Film className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Recreate Animation — AI Video Recreation Studio
            </h2>
            <p className="text-[11px] text-slate-400">
              Upload a motion reference (MP4, MOV, WebM), extract adaptive motion frames, reconstruct into the canonical engine, and compare frame-by-frame.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('upload')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium ${
              subTab === 'upload'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>1. Video & Controls</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('inspector')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium ${
              subTab === 'inspector'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ScanEye className="w-3.5 h-3.5" />
            <span>2. AI Analysis ({analysis ? 'Ready' : 'Pending'})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('compare')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium ${
              subTab === 'compare'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>3. Compare & Refine</span>
          </button>
        </div>
      </div>

      {/* Sub-tab 1: Upload + Video Analysis Controls + Filmstrip */}
      {subTab === 'upload' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-y-auto pr-1">
          {/* Left: Drag & Drop + Reference Video Player */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            {!session.videoUrl ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleLoadVideoFile(f);
                }}
                className={`flex-1 min-h-[280px] border-2 border-dashed rounded-xl flex flex-col items-center justify-center p-8 text-center transition-colors ${
                  dragOver
                    ? 'border-cyan-400 bg-cyan-500/10'
                    : 'border-slate-700 bg-[#0c1019] hover:border-slate-600'
                }`}
              >
                <FileVideo className="w-12 h-12 text-cyan-400 mb-3" />
                <h3 className="text-base font-semibold text-slate-100">
                  Drop your reference motion video here
                </h3>
                <p className="text-xs text-slate-400 mt-1 max-w-md">
                  Supports MP4, MOV, and WebM. Your video remains locally accessible in your browser for synchronized frame-by-frame comparison.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                >
                  Browse Video File
                </button>
              </div>
            ) : (
              <div className="bg-[#0b0f18] border border-slate-800 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileVideo className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {referenceMeta?.fileName}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {referenceMeta?.width}×{referenceMeta?.height} •{' '}
                      {referenceMeta?.duration.toFixed(2)}s •{' '}
                      {((referenceMeta?.fileSizeBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Replace</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveReference}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                <div className="bg-black rounded-lg overflow-hidden border border-slate-800 aspect-video">
                  <video
                    ref={previewVideoRef}
                    src={session.videoUrl}
                    controls
                    playsInline
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleLoadVideoFile(f);
                e.target.value = '';
              }}
            />

            {/* Extracted Adaptive Frame Filmstrip */}
            {session.frames.length > 0 && (
              <div className="bg-[#0b0f18] border border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-200">
                    Adaptive Extracted Frames ({session.frames.length})
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    Denser around detected motion & transitions
                  </span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {session.frames.map((fr) => (
                    <button
                      key={fr.id}
                      type="button"
                      onClick={() => {
                        if (previewVideoRef.current) {
                          previewVideoRef.current.currentTime = fr.timestamp;
                        }
                      }}
                      className="shrink-0 w-32 bg-slate-950 border border-slate-800 hover:border-cyan-500/60 rounded-lg overflow-hidden text-left"
                    >
                      <img
                        src={fr.dataUrl}
                        alt={`Frame at ${fr.timestamp}s`}
                        className="w-full h-18 object-cover bg-black"
                      />
                      <div className="p-1.5 flex items-center justify-between text-[10px]">
                        <span className="font-mono text-cyan-300">
                          {fr.timestamp.toFixed(2)}s
                        </span>
                        <span
                          className={`px-1 rounded text-[9px] ${
                            fr.reason === 'transition'
                              ? 'bg-rose-500/20 text-rose-300'
                              : fr.reason === 'motion-peak'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {fr.reason}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Simple Primary Action + Collapsible Advanced Analysis Controls */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="bg-[#0b0f18] border border-slate-800 rounded-xl p-4 space-y-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Analyze & Recreate with Gemini
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Automatically detects text movement, stagger timing, easing, colors, and effects to build an editable animation.
                </p>
              </div>

              <button
                type="button"
                disabled={!session.videoUrl || running}
                onClick={() => void handleAnalyzeAndRecreate()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:opacity-95 text-slate-950 font-semibold text-sm disabled:opacity-40 shadow-lg"
              >
                {running ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{running ? 'Analyzing Video...' : 'Recreate Animation'}</span>
              </button>

              {(running || progressPct > 0) && (
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 truncate">{statusMessage}</span>
                    <span className="font-mono text-cyan-400">{progressPct}%</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${progressPct}%` }}
                      className="h-full bg-gradient-to-r from-cyan-400 to-indigo-400 transition-all duration-200"
                    />
                  </div>
                  {filesApiStatus && (
                    <div className="text-[10px] font-mono text-emerald-300">
                      Gemini Files API: {filesApiStatus}
                    </div>
                  )}
                </div>
              )}

              {errorMsg && (
                <div className="bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5 text-xs text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {onSavePreset && (
                <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-300">
                      {analysis
                        ? 'Preset generated and ready to save'
                        : 'Save generated preset for reuse'}
                    </span>
                    {analysis && (
                      <span className="text-[10px] font-mono text-emerald-400">
                        Ready
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={running || (!analysis && spec.source !== 'ai-video-recreation')}
                      onClick={onSavePreset}
                      className="flex-1 min-w-[130px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:bg-slate-800 disabled:text-slate-500 transition-colors"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Save Preset</span>
                    </button>
                    {analysis && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSubTab('compare')}
                          className="py-2 px-2.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500/60 text-slate-200 text-xs font-medium"
                        >
                          Compare
                        </button>
                        <button
                          type="button"
                          onClick={onOpenStudio}
                          className="py-2 px-2.5 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-medium"
                        >
                          Open Studio
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Progressive Disclosure: Advanced Analysis Options */}
              <div className="border-t border-slate-800/80 pt-2.5">
                <button
                  type="button"
                  onClick={() => setShowAdvancedAnalysis((v) => !v)}
                  className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-white py-1"
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                    <span>Advanced Analysis Options</span>
                  </span>
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">
                    <span>{showAdvancedAnalysis ? 'Hide' : 'Auto settings active'}</span>
                    {showAdvancedAnalysis ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </span>
                </button>

                {showAdvancedAnalysis && (
                  <div className="mt-2.5 space-y-3 pt-2 border-t border-slate-800/60">
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useEntireVideo}
                          onChange={(e) => setUseEntireVideo(e.target.checked)}
                          className="accent-cyan-400"
                        />
                        <span>Analyze Entire Video</span>
                      </label>

                      {!useEntireVideo && referenceMeta && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-1">
                            <span className="text-[10px] text-slate-400">Start (sec)</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              max={referenceMeta.duration}
                              value={rangeStart}
                              onChange={(e) =>
                                setRangeStart(Math.max(0, Number(e.target.value) || 0))
                              }
                              className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[10px] text-slate-400">End (sec)</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0.1}
                              max={referenceMeta.duration}
                              value={rangeEnd}
                              onChange={(e) =>
                                setRangeEnd(
                                  Math.min(
                                    referenceMeta.duration,
                                    Math.max(rangeStart + 0.1, Number(e.target.value) || 1)
                                  )
                                )
                              }
                              className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-slate-400">Sampling Density</span>
                        <select
                          value={samplingDensity}
                          onChange={(e) =>
                            setSamplingDensity(
                              e.target.value as 'sparse' | 'balanced' | 'dense'
                            )
                          }
                          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs"
                        >
                          <option value="sparse">Sparse</option>
                          <option value="balanced">Balanced</option>
                          <option value="dense">Dense</option>
                        </select>
                      </label>

                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-slate-400">Analysis Detail</span>
                        <select
                          value={analysisDetail}
                          onChange={(e) =>
                            setAnalysisDetail(
                              e.target.value as 'low' | 'medium' | 'high'
                            )
                          }
                          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs"
                        >
                          <option value="low">Low (512px)</option>
                          <option value="medium">Medium (720px)</option>
                          <option value="high">High (960px)</option>
                        </select>
                      </label>

                      <label className="col-span-2 flex flex-col gap-1">
                        <span className="text-[10px] text-slate-400">Gemini Input Method</span>
                        <select
                          value={inputMethod}
                          onChange={(e) =>
                            setInputMethod(
                              e.target.value as 'auto' | 'frames-only' | 'files-api'
                            )
                          }
                          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs"
                        >
                          <option value="auto">
                            Auto (Frames + Gemini Files API for &gt;15MB)
                          </option>
                          <option value="frames-only">
                            Timestamped Adaptive Frames Only
                          </option>
                          <option value="files-api">
                            Always Gemini Files API + Frames
                          </option>
                        </select>
                      </label>

                      <label className="col-span-2 flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoExtract}
                          onChange={(e) => setAutoExtract(e.target.checked)}
                          className="accent-cyan-400"
                        />
                        <span>Automatic frame extraction</span>
                      </label>

                      <label className="col-span-2 flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={motionDetection}
                          onChange={(e) => setMotionDetection(e.target.checked)}
                          className="accent-cyan-400"
                        />
                        <span>Automatic motion & transition burst detection</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={!session.videoUrl || running}
                      onClick={() => void runExtractionOnly()}
                      className="w-full py-1.5 px-3 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-600 text-xs text-slate-200 disabled:opacity-40"
                    >
                      Preview Extracted Frames Only
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 2: 15-Point Gemini Analysis Inspector */}
      {subTab === 'inspector' && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-3">
          {!analysis ? (
            <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
              No Gemini video analysis yet. Upload a video and click "Recreate with Gemini" first.
            </div>
          ) : (
            <>
              <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Structured Animation Analysis
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-mono">
                      Overall Confidence: {Math.round(analysis.overallConfidence * 100)}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{analysis.summary}</p>
                </div>

                <div className="flex items-center gap-2">
                  {onSavePreset && (
                    <button
                      type="button"
                      onClick={onSavePreset}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Save Preset</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSubTab('compare')}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-medium"
                  >
                    Open Comparison
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold"
                  >
                    Edit in Studio
                  </button>
                </div>
              </div>

              {analysis.uncertainProperties.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200">
                  <div className="font-semibold flex items-center gap-1.5 mb-1">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <span>Uncertain / Estimated Properties Identified by Gemini</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                    {analysis.uncertainProperties.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Collapsible Detailed 15-Point Audit & Property Table */}
              <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-3">
                <button
                  type="button"
                  onClick={() => setShowFullBreakdown((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-semibold text-slate-200"
                >
                  <span>
                    Technical Breakdown ({analysis.layers.length} layer(s), 15-point analysis)
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-cyan-300">
                    <span>{showFullBreakdown ? 'Hide Details' : 'Show Details'}</span>
                    {showFullBreakdown ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </span>
                </button>
              </div>

              {showFullBreakdown && (
                <>
                  {/* 15 Analysis Observations Grid */}
                  <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      15-Point Video Motion Analysis
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                      {Object.entries(analysis.timelineObservations).map(([k, v]) => (
                        <div
                          key={k}
                          className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5"
                        >
                          <div className="text-[10px] font-semibold uppercase text-cyan-400 mb-1">
                            {k.replace(/([A-Z])/g, ' $1')}
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">{v}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Per-Layer & Per-Property Structured Table */}
                  {analysis.layers.map((layer, idx) => (
                    <div
                      key={idx}
                      className="bg-[#0d111a] border border-slate-800 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-100">
                            Layer {idx + 1}: {layer.layerName} — "{layer.textContent}"
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            Font: {layer.estimatedFontFamily} ({layer.estimatedFontWeight}) @{' '}
                            {layer.estimatedFontSize}px • Color {layer.textColor} • Sequencing:{' '}
                            {layer.sequencingMode} ({layer.sequencingOrder})
                          </p>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              <th className="py-1.5 pr-3">Property</th>
                              <th className="py-1.5 pr-3">Initial</th>
                              <th className="py-1.5 pr-3">Final</th>
                              <th className="py-1.5 pr-3">Start</th>
                              <th className="py-1.5 pr-3">End</th>
                              <th className="py-1.5 pr-3">Delay</th>
                              <th className="py-1.5 pr-3">Stagger</th>
                              <th className="py-1.5 pr-3">Easing</th>
                              <th className="py-1.5 pr-3">Target</th>
                              <th className="py-1.5">Confidence</th>
                            </tr>
                          </thead>
                          <tbody>
                            {layer.properties.map((p, pIdx) => (
                              <tr
                                key={p.id || pIdx}
                                className="border-b border-slate-800/50 text-slate-200"
                              >
                                <td className="py-1.5 pr-3 font-mono text-cyan-300">
                                  {p.property}
                                </td>
                                <td className="py-1.5 pr-3 font-mono">{p.initialValue}</td>
                                <td className="py-1.5 pr-3 font-mono">{p.finalValue}</td>
                                <td className="py-1.5 pr-3 font-mono">{p.startTime}s</td>
                                <td className="py-1.5 pr-3 font-mono">{p.endTime}s</td>
                                <td className="py-1.5 pr-3 font-mono">{p.delay}s</td>
                                <td className="py-1.5 pr-3 font-mono">{p.stagger}s</td>
                                <td className="py-1.5 pr-3">{p.easing?.type}</td>
                                <td className="py-1.5 pr-3">{p.animationTarget}</td>
                                <td className="py-1.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                                      p.confidenceLevel >= 0.75
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : p.confidenceLevel >= 0.5
                                          ? 'bg-amber-500/15 text-amber-300'
                                          : 'bg-rose-500/15 text-rose-300'
                                    }`}
                                  >
                                    {Math.round(p.confidenceLevel * 100)}%
                                    {p.isEstimated ? ' (Est.)' : ''}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Sub-tab 3: Reference Comparison Workspace */}
      {subTab === 'compare' && (
        <ComparisonView
          videoUrl={session.videoUrl}
          referenceMeta={referenceMeta}
          spec={spec}
          selectedLayerId={selectedLayerId}
          onSelectLayer={onSelectLayer}
          onUpdateSpec={onUpdateSpec}
          previewSettings={previewSettings}
          onSavePreset={onSavePreset}
          customFonts={customFonts}
          onFontImported={onFontImported}
        />
      )}
    </div>
  );
};
