import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Sliders, Sparkles } from 'lucide-react';
import type {
  AnimationSpec,
  LibraryEntry,
  PreviewSettings,
} from '../types/animation';
import type { PreviewEngine } from '../engine/previewEngine';
import { PreviewCanvas } from './PreviewCanvas';
import { EffectControls } from './EffectControls';
import { SimpleControls } from './SimpleControls';
import { KeyframeTimeline } from './KeyframeTimeline';
import type { CustomFontRecord } from '../storage/fontStorage';

interface StudioWorkspaceProps {
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  previewSettings: PreviewSettings;
  headerFpsRef: React.RefObject<HTMLSpanElement | null>;
  headerOffscreenRef: React.RefObject<HTMLSpanElement | null>;
  onOpenPresets: () => void;
  onOpenPromptGen: () => void;
  replayToken?: number;
  savedPresets?: LibraryEntry[];
  favoriteIds?: string[];
  onToggleFavorite?: (styleId: string) => void;
  customFonts: CustomFontRecord[];
  onFontImported: (rec: CustomFontRecord) => void;
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  previewSettings,
  headerFpsRef,
  headerOffscreenRef,
  onOpenPresets,
  onOpenPromptGen,
  replayToken = 0,
  savedPresets = [],
  favoriteIds = [],
  onToggleFavorite,
  customFonts,
  onFontImported,
}) => {
  const engineRef = useRef<PreviewEngine | null>(null);
  const timelinePlayheadRef = useRef<HTMLDivElement | null>(null);
  const timelineTimecodeRef = useRef<HTMLSpanElement | null>(null);

  const [controlMode, setControlMode] = useState<'simple' | 'pro'>('simple');
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [localReplay, setLocalReplay] = useState(0);

  const getCurrentTime = () => engineRef.current?.getTime() ?? 0;

  const handleTimelineSeek = (time: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.getPlaying()) eng.pause();
    eng.seek(time);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 p-3 overflow-hidden">
      {/* Left: Progressive Controls (Simple by default, Pro on demand) */}
      <aside className="w-full max-h-[42vh] md:max-h-none md:w-[310px] lg:w-[340px] shrink-0 min-h-0 flex flex-col bg-[#0b0e16] border border-slate-800/90 rounded-xl p-2.5 overflow-hidden gap-2.5">
        <div className="grid grid-cols-2 gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setControlMode('simple')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              controlMode === 'simple'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Simple</span>
          </button>
          <button
            type="button"
            onClick={() => setControlMode('pro')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              controlMode === 'pro'
                ? 'bg-violet-500/20 text-violet-200 border border-violet-500/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Pro Controls</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {controlMode === 'simple' ? (
            <SimpleControls
              spec={spec}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onUpdateSpec={onUpdateSpec}
              onSwitchToPro={() => {
                setControlMode('pro');
                setTimelineExpanded(true);
              }}
              onOpenPresets={onOpenPresets}
              onOpenPromptGen={onOpenPromptGen}
              onReplayPreview={() => setLocalReplay((n) => n + 1)}
              savedPresets={savedPresets}
              favoriteIds={favoriteIds}
              onToggleFavorite={onToggleFavorite}
              customFonts={customFonts}
              onFontImported={onFontImported}
            />
          ) : (
            <EffectControls
              spec={spec}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onUpdateSpec={onUpdateSpec}
              getCurrentTime={getCurrentTime}
              customFonts={customFonts}
              onFontImported={onFontImported}
            />
          )}
        </div>
      </aside>

      {/* Center: Clean Generous Preview Viewport + Collapsible Timeline */}
      <main className="flex-1 min-w-[300px] min-h-[280px] flex flex-col gap-2.5 overflow-hidden">
        <div className="flex-1 min-h-0 flex flex-col">
          <PreviewCanvas
            spec={spec}
            previewSettings={previewSettings}
            externalEngineRef={engineRef}
            headerFpsRef={headerFpsRef}
            headerOffscreenRef={headerOffscreenRef}
            timelinePlayheadRef={timelinePlayheadRef}
            timelineTimecodeRef={timelineTimecodeRef}
            replayToken={replayToken + localReplay}
          />
        </div>

        {/* Collapsible Keyframe Timeline Bar */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setTimelineExpanded((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0d111a] border border-slate-800/90 hover:border-slate-700 text-xs text-slate-300"
          >
            <span className="flex items-center gap-1.5 font-medium">
              {timelineExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-cyan-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>Keyframe Timeline (Advanced)</span>
            </span>
            <span className="text-[11px] text-slate-400">
              {timelineExpanded ? 'Hide Timeline' : 'Expand to edit keyframes'}
            </span>
          </button>

          {timelineExpanded && (
            <div className="mt-2">
              <KeyframeTimeline
                spec={spec}
                selectedLayerId={selectedLayerId}
                onSelectLayer={onSelectLayer}
                onUpdateSpec={onUpdateSpec}
                onSeek={handleTimelineSeek}
                getCurrentTime={getCurrentTime}
                playheadRef={timelinePlayheadRef}
                timecodeRef={timelineTimecodeRef}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
