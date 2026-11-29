import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  Film,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { ProjectState } from '../types/animation';
import { generateJSX } from '../export/jsxGenerator';
import { generateAllExpressions } from '../export/expressionGenerator';
import { generateContextualGuide } from '../export/guideGenerator';
import {
  exportProjectBackupJson,
  importProjectBackupJson,
} from '../export/backupExporter';
import { validateExport } from '../export/validator';
import {
  exportSpecToStockVideo,
  type StockVideoExportResult,
  type VideoBackgroundMode,
  type VideoFormatChoice,
} from '../export/videoExporter';

interface ExportWorkspaceProps {
  project: ProjectState;
  onImportProjectBackup: (imported: ProjectState) => void;
}

type ExportSubTab = 'jsx' | 'video' | 'expressions' | 'guide' | 'backup';

const STOCK_BG_SWATCHES = [
  { color: '#000000', label: 'Black' },
  { color: '#ffffff', label: 'White' },
  { color: '#00ff00', label: 'Green Screen' },
  { color: '#0047ff', label: 'Blue Screen' },
];

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ExportWorkspace: React.FC<ExportWorkspaceProps> = ({
  project,
  onImportProjectBackup,
}) => {
  const [subTab, setSubTab] = useState<ExportSubTab>('jsx');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [showValidationDetails, setShowValidationDetails] = useState(false);
  const [showRawJsx, setShowRawJsx] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Stock Video Export state
  const [videoBgMode, setVideoBgMode] =
    useState<VideoBackgroundMode>('composition');
  const [videoCustomBg, setVideoCustomBg] = useState('#00ff00');
  const [videoResolution, setVideoResolution] = useState<
    'comp' | '1080p' | '720p' | 'vertical' | 'square'
  >('comp');
  const [videoFps, setVideoFps] = useState<30 | 60>(60);
  const [videoFormat, setVideoFormat] = useState<VideoFormatChoice>('mp4');
  const [videoExporting, setVideoExporting] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoStatusLabel, setVideoStatusLabel] = useState('');
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<{
    url: string;
    meta: StockVideoExportResult;
  } | null>(null);
  const abortCtrlRef = useRef<AbortController | null>(null);

  // Always generated fresh from latest live canonical AnimationSpec
  const jsxCode = useMemo(() => generateJSX(project.spec), [project.spec]);
  const expressions = useMemo(
    () => generateAllExpressions(project.spec),
    [project.spec]
  );
  const validation = useMemo(
    () => validateExport(project.spec, jsxCode, expressions),
    [project.spec, jsxCode, expressions]
  );
  const guide = useMemo(
    () => generateContextualGuide(project.spec, validation),
    [project.spec, validation]
  );
  const backupJson = useMemo(
    () => exportProjectBackupJson(project),
    [project]
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Fallback
    }
  };

  const handleImportJsonFile = async (file: File) => {
    setImportError(null);
    try {
      const text = await file.text();
      const restored = importProjectBackupJson(text);
      onImportProjectBackup(restored);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import JSON.');
    }
  };

  const safeFileBase =
    project.spec.composition.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'MotionCraft';

  const resolveVideoDims = (): { width: number; height: number } => {
    switch (videoResolution) {
      case '1080p':
        return { width: 1920, height: 1080 };
      case '720p':
        return { width: 1280, height: 720 };
      case 'vertical':
        return { width: 1080, height: 1920 };
      case 'square':
        return { width: 1080, height: 1080 };
      case 'comp':
      default:
        return {
          width: project.spec.composition.width,
          height: project.spec.composition.height,
        };
    }
  };

  const handleRenderStockVideo = async () => {
    setVideoError(null);
    setVideoExporting(true);
    setVideoProgress(0);
    setVideoStatusLabel('Preparing export canvas...');

    if (videoResult?.url) {
      URL.revokeObjectURL(videoResult.url);
      setVideoResult(null);
    }

    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    const { width, height } = resolveVideoDims();

    try {
      const res = await exportSpecToStockVideo(project.spec, {
        width,
        height,
        fps: videoFps,
        format: videoFormat,
        backgroundMode: videoBgMode,
        customBackgroundColor: videoCustomBg,
        signal: ctrl.signal,
        onProgress: (pct, label) => {
          setVideoProgress(pct);
          setVideoStatusLabel(label);
        },
      });
      const url = URL.createObjectURL(res.blob);
      setVideoResult({ url, meta: res });
    } catch (err) {
      setVideoError(
        err instanceof Error ? err.message : 'Stock video export failed.'
      );
    } finally {
      setVideoExporting(false);
      abortCtrlRef.current = null;
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3 overflow-hidden">
      {/* Live Validation & Compatibility Banner */}
      <div
        className={`rounded-xl border p-3 flex flex-col gap-2 shrink-0 ${
          !validation.valid
            ? 'bg-rose-500/10 border-rose-500/40'
            : validation.fullyCompatible
              ? 'bg-emerald-500/10 border-emerald-500/35'
              : 'bg-amber-500/10 border-amber-500/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {!validation.valid ? (
              <ShieldAlert className="w-5 h-5 text-rose-400" />
            ) : validation.fullyCompatible ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            )}
            <div>
              <div className="text-xs font-semibold text-slate-100">
                Export Validation: {validation.statusLabel}
              </div>
              <div className="text-[11px] text-slate-300">
                Live verified against current canonical spec (Origin:{' '}
                <span className="font-mono">{project.spec.source}</span>,{' '}
                {project.spec.layers.length} layer(s), {expressions.length}{' '}
                expression(s))
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            {validation.issues.length > 0 && (
              <button
                type="button"
                onClick={() => setShowValidationDetails((v) => !v)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                <span>
                  {showValidationDetails
                    ? 'Hide Notes'
                    : `View ${validation.issues.length} Note(s)`}
                </span>
                {showValidationDetails ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {(showValidationDetails || !validation.valid) && validation.issues.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 pt-1">
            {validation.issues.map((issue) => (
              <div
                key={issue.id}
                className={`px-2.5 py-1.5 rounded border text-[11px] ${
                  issue.severity === 'error'
                    ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                    : 'bg-slate-950/70 border-amber-500/30 text-amber-200'
                }`}
              >
                <span className="font-semibold uppercase mr-1.5">
                  [{issue.severity}]
                </span>
                <span>{issue.message}</span>
                {issue.detail && (
                  <p className="text-[10px] text-slate-400 mt-0.5">{issue.detail}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1 bg-[#0d111a] border border-slate-800 rounded-lg p-1">
          <button
            type="button"
            onClick={() => setSubTab('jsx')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
              subTab === 'jsx'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>After Effects JSX</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('video')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
              subTab === 'video'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Stock Video</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('expressions')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
              subTab === 'expressions'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>AE Expressions ({expressions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('guide')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
              subTab === 'guide'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Installation Guide</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('backup')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
              subTab === 'backup'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Project Backup (.json)</span>
          </button>
        </div>
      </div>

      {/* Sub-Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        {subTab === 'jsx' && (
          <div className="bg-[#0b0f18] border border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap bg-[#0e131f]">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  1-Click After Effects Script ({safeFileBase}.jsx)
                </h3>
                <p className="text-xs text-slate-400">
                  Creates the full editable composition in After Effects: layers, fonts, keyframes, easing, Text Animators, and effects.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopy('jsx', jsxCode)}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
                >
                  {copiedId === 'jsx' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'jsx' ? 'Copied' : 'Copy JSX'}</span>
                </button>
                <button
                  type="button"
                  disabled={!validation.valid}
                  onClick={() =>
                    downloadTextFile(
                      `${safeFileBase}.jsx`,
                      jsxCode,
                      'application/javascript'
                    )
                  }
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .jsx Script</span>
                </button>
              </div>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-2.5 bg-slate-950/40 border-b border-slate-800/80 text-xs">
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="font-semibold text-cyan-300">Step 1</div>
                <p className="text-slate-300 text-[11px] mt-0.5">
                  Click <strong>Download .jsx Script</strong> above.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="font-semibold text-cyan-300">Step 2</div>
                <p className="text-slate-300 text-[11px] mt-0.5">
                  In After Effects, choose <strong>File &gt; Scripts &gt; Run Script File...</strong>
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <div className="font-semibold text-cyan-300">Step 3</div>
                <p className="text-slate-300 text-[11px] mt-0.5">
                  Select <strong>{safeFileBase}.jsx</strong> and your composition opens ready to edit.
                </p>
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center justify-between bg-[#0b0f18]">
              <button
                type="button"
                onClick={() => setShowRawJsx((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white"
              >
                {showRawJsx ? (
                  <ChevronDown className="w-3.5 h-3.5 text-cyan-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{showRawJsx ? 'Hide Script Code' : 'View Script Code'}</span>
              </button>
              <span className="text-[11px] font-mono text-slate-500">
                {jsxCode.split('\n').length} lines (ExtendScript ES3)
              </span>
            </div>

            {showRawJsx && (
              <pre className="p-4 text-[11px] font-mono text-slate-200 overflow-auto max-h-[420px] leading-relaxed bg-[#07090e] border-t border-slate-800">
                {jsxCode}
              </pre>
            )}
          </div>
        )}

        {subTab === 'video' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pb-4">
            <div className="lg:col-span-5 bg-[#0b0f18] border border-slate-800 rounded-xl p-4 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Download as Stock Video
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Renders your animation directly from the canonical Canvas engine with custom solid, chroma-key green, or transparent alpha background.
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Video Background
                </span>
                <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBgMode('composition');
                      if (videoFormat === 'png-sequence') setVideoFormat('mp4');
                    }}
                    className={`py-1.5 rounded font-medium ${
                      videoBgMode === 'composition'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Comp BG
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBgMode('solid');
                      if (videoFormat === 'png-sequence') setVideoFormat('mp4');
                    }}
                    className={`py-1.5 rounded font-medium ${
                      videoBgMode === 'solid'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Solid / Chroma
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoBgMode('transparent');
                      if (videoFormat === 'mp4') setVideoFormat('png-sequence');
                    }}
                    className={`py-1.5 rounded font-medium ${
                      videoBgMode === 'transparent'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Transparent
                  </button>
                </div>

                {videoBgMode === 'solid' && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {STOCK_BG_SWATCHES.map((sw) => (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() => setVideoCustomBg(sw.color)}
                        className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                          videoCustomBg.toLowerCase() === sw.color
                            ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-800 bg-slate-950 text-slate-300'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-600"
                          style={{ backgroundColor: sw.color }}
                        />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                    <input
                      type="color"
                      value={videoCustomBg}
                      onChange={(e) => setVideoCustomBg(e.target.value)}
                      title="Pick custom background color"
                      className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                    />
                  </div>
                )}

                {videoBgMode === 'transparent' && (
                  <p className="text-[11px] text-cyan-300/90 bg-cyan-500/10 border border-cyan-500/25 rounded-lg p-2">
                    Transparent exports default to <strong>PNG Sequence (.zip)</strong> with full RGBA alpha—supported natively in both <strong>After Effects</strong> and <strong>Premiere Pro</strong> with zero plugins.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="col-span-2 flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Resolution</span>
                  <select
                    value={videoResolution}
                    onChange={(e) =>
                      setVideoResolution(
                        e.target.value as
                          | 'comp'
                          | '1080p'
                          | '720p'
                          | 'vertical'
                          | 'square'
                      )
                    }
                    className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value="comp">
                      Composition Native ({project.spec.composition.width}×
                      {project.spec.composition.height})
                    </option>
                    <option value="1080p">1920×1080 (Full HD 16:9)</option>
                    <option value="720p">1280×720 (HD 16:9)</option>
                    <option value="vertical">1080×1920 (Reels / Shorts)</option>
                    <option value="square">1080×1080 (Square)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Frame Rate</span>
                  <select
                    value={videoFps}
                    onChange={(e) =>
                      setVideoFps(Number(e.target.value) === 30 ? 30 : 60)
                    }
                    className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value={60}>60 FPS</option>
                    <option value={30}>30 FPS</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Format</span>
                  <select
                    value={videoFormat}
                    onChange={(e) =>
                      setVideoFormat(e.target.value as VideoFormatChoice)
                    }
                    className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value="mp4">MP4 (H.264 — AE &amp; Premiere Pro)</option>
                    <option value="png-sequence">
                      PNG Sequence (.zip — AE / Premiere Alpha)
                    </option>
                    <option value="webm">WebM (Web / OBS — Plugin in AE)</option>
                  </select>
                </label>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={videoExporting}
                  onClick={() => void handleRenderStockVideo()}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:opacity-95 text-slate-950 font-semibold text-xs disabled:opacity-40"
                >
                  {videoExporting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Film className="w-4 h-4" />
                  )}
                  <span>
                    {videoExporting ? 'Rendering Video...' : 'Render Stock Video'}
                  </span>
                </button>
                {videoExporting && (
                  <button
                    type="button"
                    onClick={() => abortCtrlRef.current?.abort()}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {(videoExporting || videoProgress > 0) && (
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 truncate">{videoStatusLabel}</span>
                    <span className="font-mono text-cyan-400">{videoProgress}%</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${videoProgress}%` }}
                      className="h-full bg-cyan-400 transition-all duration-150"
                    />
                  </div>
                </div>
              )}

              {videoError && (
                <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {videoError}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 bg-[#0b0f18] border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Rendered Video Preview & Download
                </h4>
                {videoResult && (
                  <a
                    href={videoResult.url}
                    download={
                      videoResult.meta.extension === 'zip'
                        ? `${safeFileBase}_png_sequence.zip`
                        : `${safeFileBase}.${videoResult.meta.extension}`
                    }
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      Download .{videoResult.meta.extension} (
                      {(videoResult.meta.blob.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </a>
                )}
              </div>

              {!videoResult ? (
                <div className="flex-1 min-h-[260px] border border-dashed border-slate-800 rounded-xl flex flex-col items-center justify-center text-center p-6 text-xs text-slate-400">
                  <Film className="w-10 h-10 text-slate-600 mb-2" />
                  <p>
                    Click <strong>Render Stock Video</strong> on the left to generate an Adobe-compatible <strong>MP4 (H.264)</strong> or <strong>PNG Sequence (.zip)</strong> with Alpha.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-lg overflow-hidden border border-slate-800 aspect-video bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:16px_16px] flex items-center justify-center">
                    {videoResult.meta.extension === 'zip' ? (
                      videoResult.meta.previewPosterUrl ? (
                        <img
                          src={videoResult.meta.previewPosterUrl}
                          alt="PNG sequence sample frame"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-xs text-slate-300">
                          PNG Sequence ready ({videoResult.meta.frameCount} frames)
                        </span>
                      )
                    ) : (
                      <video
                        src={videoResult.url}
                        controls
                        loop
                        autoPlay
                        muted
                        className="w-full h-full object-contain"
                      />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center justify-between flex-wrap gap-2">
                    <span className="font-mono">
                      {videoResult.meta.width}×{videoResult.meta.height} @{' '}
                      {videoResult.meta.fps}fps • {videoResult.meta.duration}s
                      {videoResult.meta.frameCount
                        ? ` • ${videoResult.meta.frameCount} frames`
                        : ''}{' '}
                      • {videoResult.meta.hasAlpha ? 'Transparent Alpha' : 'Opaque'}
                    </span>
                    {videoResult.meta.note && (
                      <span className="text-amber-300">{videoResult.meta.note}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === 'expressions' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-4">
            {expressions.map((expr) => (
              <div
                key={expr.id}
                className="bg-[#0b0f18] border border-slate-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="px-3 py-2 border-b border-slate-800 bg-[#0e131f] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-cyan-300">
                        {expr.propertyName}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {expr.layerName}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-amber-300/90 truncate mt-0.5">
                      Paste at: {expr.aePropertyPath}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopy(expr.id, expr.code)}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200 hover:bg-slate-800 shrink-0"
                  >
                    {copiedId === expr.id ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedId === expr.id ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <pre className="p-3 text-[11px] font-mono text-slate-200 bg-[#07090e] overflow-x-auto max-h-56 leading-relaxed">
                  {expr.code}
                </pre>

                <div className="px-3 py-2 border-t border-slate-800/80 text-[11px] text-slate-400 space-y-1">
                  <p>{expr.notes}</p>
                  {expr.parameters.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {expr.parameters.map((p, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300"
                          title={p.description}
                        >
                          {p.name}: {p.value}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'guide' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-4">
            <div className="bg-[#0b0f18] border border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-cyan-300">
                Option 1: Running the After Effects JSX Script
              </h3>
              <ol className="space-y-2.5">
                {guide.jsxSteps.map((s) => (
                  <li
                    key={s.step}
                    className="bg-slate-950/70 border border-slate-800 rounded-lg p-3"
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      {s.step}. {s.title}
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                      {s.detail}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="bg-[#0b0f18] border border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-violet-300">
                Option 2: Installing Individual AE Expressions
              </h3>
              <ol className="space-y-2.5">
                {guide.expressionSteps.map((s) => (
                  <li
                    key={s.step}
                    className="bg-slate-950/70 border border-slate-800 rounded-lg p-3"
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      {s.step}. {s.title}
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                      {s.detail}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="lg:col-span-2 bg-[#0b0f18] border border-slate-800 rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-amber-300">
                Contextual Troubleshooting Notes
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {guide.troubleshootingNotes.map((n, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-950/70 border border-slate-800 rounded-lg p-3"
                  >
                    <div className="text-xs font-semibold text-slate-200">
                      {n.issue}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      {n.resolution}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'backup' && (
          <div className="bg-[#0b0f18] border border-slate-800 rounded-xl overflow-hidden flex flex-col h-full">
            <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap bg-[#0e131f]">
              <div>
                <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Full Project Backup (.json) — Private API Keys Excluded</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Exports canonical AnimationSpec, project settings, text, keyframes, parameters, reference analysis metadata, versions, and chat history.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Backup JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${safeFileBase}.motioncraft.json`,
                      backupJson,
                      'application/json'
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Backup .json</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportJsonFile(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {importError && (
              <div className="m-3 p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {importError}
              </div>
            )}

            <pre className="p-4 text-[11px] font-mono text-slate-300 overflow-auto flex-1 bg-[#07090e]">
              {backupJson}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
