import React, { useRef } from 'react';
import type { AnimationSpec, PreviewSettings } from '../types/animation';
import type { PreviewEngine } from '../engine/previewEngine';
import { PreviewCanvas } from './PreviewCanvas';
import { EffectControls } from './EffectControls';
import { KeyframeTimeline } from './KeyframeTimeline';

interface StudioWorkspaceProps {
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  previewSettings: PreviewSettings;
  onChangePreviewSettings: (next: PreviewSettings) => void;
  headerFpsRef: React.RefObject<HTMLSpanElement | null>;
  headerOffscreenRef: React.RefObject<HTMLSpanElement | null>;
}

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  previewSettings,
  onChangePreviewSettings,
  headerFpsRef,
  headerOffscreenRef,
}) => {
  const engineRef = useRef<PreviewEngine | null>(null);
  const timelinePlayheadRef = useRef<HTMLDivElement | null>(null);
  const timelineTimecodeRef = useRef<HTMLSpanElement | null>(null);

  const getCurrentTime = () => engineRef.current?.getTime() ?? 0;

  const handleTimelineSeek = (time: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.getPlaying()) eng.pause();
    eng.seek(time);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 p-3 overflow-hidden">
      {/* Left: Effect Controls & Layer Builder */}
      <aside className="w-full max-h-[38vh] md:max-h-none md:w-[300px] lg:w-[330px] xl:w-[360px] shrink-0 min-h-0 flex flex-col bg-[#0b0e16] border border-slate-800/90 rounded-xl p-2.5 overflow-hidden">
        <EffectControls
          spec={spec}
          selectedLayerId={selectedLayerId}
          onSelectLayer={onSelectLayer}
          onUpdateSpec={onUpdateSpec}
          getCurrentTime={getCurrentTime}
        />
      </aside>

      {/* Center: Preview Viewport + Keyframe Timeline */}
      <main className="flex-1 min-w-[300px] min-h-[280px] flex flex-col gap-3 overflow-hidden">
        <div className="flex-1 min-h-0 flex flex-col">
          <PreviewCanvas
            spec={spec}
            previewSettings={previewSettings}
            onChangePreviewSettings={onChangePreviewSettings}
            externalEngineRef={engineRef}
            headerFpsRef={headerFpsRef}
            headerOffscreenRef={headerOffscreenRef}
            timelinePlayheadRef={timelinePlayheadRef}
            timelineTimecodeRef={timelineTimecodeRef}
          />
        </div>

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
      </main>
    </div>
  );
};
