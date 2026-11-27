import React, { useMemo, useRef, useState } from 'react';
import { Diamond, Plus, Trash2 } from 'lucide-react';
import type {
  AnimatableProperty,
  AnimationSpec,
  EasingType,
  Keyframe,
} from '../types/animation';
import { deleteKeyframe, upsertKeyframe } from '../engine/specMutations';
import { evaluateLayerAtTime } from '../engine/evaluator';

interface KeyframeTimelineProps {
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  onSeek: (time: number) => void;
  getCurrentTime: () => number;
  playheadRef: React.RefObject<HTMLDivElement | null>;
  timecodeRef: React.RefObject<HTMLSpanElement | null>;
}

const TRACK_PROPERTIES: Array<{ key: AnimatableProperty; label: string }> = [
  { key: 'positionX', label: 'Position X' },
  { key: 'positionY', label: 'Position Y' },
  { key: 'scaleX', label: 'Scale X' },
  { key: 'scaleY', label: 'Scale Y' },
  { key: 'rotation', label: 'Rotation' },
  { key: 'opacity', label: 'Opacity' },
  { key: 'tracking', label: 'Tracking' },
  { key: 'blur', label: 'Blur' },
];

export const KeyframeTimeline: React.FC<KeyframeTimelineProps> = ({
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  onSeek,
  getCurrentTime,
  playheadRef,
  timecodeRef,
}) => {
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const duration = Math.max(0.5, spec.composition.duration);

  const selectedLayer =
    spec.layers.find((l) => l.id === selectedLayerId) ?? spec.layers[0] ?? null;

  const [selectedKf, setSelectedKf] = useState<{
    layerId: string;
    property: AnimatableProperty;
    keyframeId: string;
  } | null>(null);

  const activeKeyframeObj: Keyframe | null = useMemo(() => {
    if (!selectedKf || !selectedLayer || selectedKf.layerId !== selectedLayer.id) {
      return null;
    }
    return (
      selectedLayer.keyframes[selectedKf.property]?.find(
        (k) => k.id === selectedKf.keyframeId
      ) ?? null
    );
  }, [selectedKf, selectedLayer]);

  const timeFromClientX = (clientX: number): number => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((ratio * duration).toFixed(3));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onSeek(timeFromClientX(e.clientX));
    const onMove = (ev: PointerEvent) => {
      onSeek(timeFromClientX(ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startDragKeyframe = (
    e: React.PointerEvent<HTMLButtonElement>,
    layerId: string,
    property: AnimatableProperty,
    kf: Keyframe
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedKf({ layerId, property, keyframeId: kf.id });
    onSeek(kf.time);

    const onMove = (ev: PointerEvent) => {
      const nextTime = timeFromClientX(ev.clientX);
      onUpdateSpec(
        upsertKeyframe(spec, layerId, property, nextTime, kf.value, kf.easing, kf.id),
        false
      );
      onSeek(nextTime);
    };
    const onUp = (ev: PointerEvent) => {
      const finalTime = timeFromClientX(ev.clientX);
      onUpdateSpec(
        upsertKeyframe(spec, layerId, property, finalTime, kf.value, kf.easing, kf.id),
        true
      );
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const ticks = useMemo(() => {
    const count = 8;
    return Array.from({ length: count + 1 }, (_, i) => (duration * i) / count);
  }, [duration]);

  const addKeyAtCurrent = (prop: AnimatableProperty) => {
    if (!selectedLayer) return;
    const t = getCurrentTime();
    const evalState = evaluateLayerAtTime(selectedLayer, t);
    const valMap: Record<AnimatableProperty, number> = {
      positionX: evalState.x,
      positionY: evalState.y,
      scaleX: evalState.scaleX,
      scaleY: evalState.scaleY,
      rotation: evalState.rotation,
      opacity: evalState.opacity,
      tracking: evalState.tracking,
      blur: evalState.blur,
    };
    onUpdateSpec(
      upsertKeyframe(spec, selectedLayer.id, prop, t, valMap[prop], {
        type: 'easeOut',
      }),
      true
    );
  };

  return (
    <div className="bg-[#0d111a] border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
      {/* Timeline Toolbar & Selected Keyframe Inspector */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 flex items-center justify-between gap-2 flex-wrap bg-[#0b0e16]">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Timeline & Keyframes
          </span>
          <span
            ref={timecodeRef}
            className="font-mono text-xs text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded"
          >
            0.000s
          </span>
          <span className="text-[10px] text-slate-500">
            Duration: {duration.toFixed(2)}s ({spec.composition.fps} fps)
          </span>
        </div>

        {activeKeyframeObj && selectedKf && (
          <div className="flex items-center gap-2 bg-slate-900 border border-slate-700/80 rounded px-2 py-0.5 text-[11px]">
            <span className="font-mono text-cyan-300">{selectedKf.property}</span>
            <label className="flex items-center gap-1">
              <span className="text-slate-400">t:</span>
              <input
                type="number"
                step={0.05}
                min={0}
                max={duration}
                value={activeKeyframeObj.time}
                onChange={(e) =>
                  onUpdateSpec(
                    upsertKeyframe(
                      spec,
                      selectedKf.layerId,
                      selectedKf.property,
                      Number(e.target.value) || 0,
                      activeKeyframeObj.value,
                      activeKeyframeObj.easing,
                      activeKeyframeObj.id
                    )
                  )
                }
                className="w-14 bg-slate-950 border border-slate-800 rounded px-1 py-0.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex items-center gap-1">
              <span className="text-slate-400">val:</span>
              <input
                type="number"
                step={1}
                value={activeKeyframeObj.value}
                onChange={(e) =>
                  onUpdateSpec(
                    upsertKeyframe(
                      spec,
                      selectedKf.layerId,
                      selectedKf.property,
                      activeKeyframeObj.time,
                      Number(e.target.value) || 0,
                      activeKeyframeObj.easing,
                      activeKeyframeObj.id
                    )
                  )
                }
                className="w-16 bg-slate-950 border border-slate-800 rounded px-1 py-0.5 font-mono text-[11px]"
              />
            </label>
            <select
              value={activeKeyframeObj.easing.type}
              onChange={(e) =>
                onUpdateSpec(
                  upsertKeyframe(
                    spec,
                    selectedKf.layerId,
                    selectedKf.property,
                    activeKeyframeObj.time,
                    activeKeyframeObj.value,
                    { type: e.target.value as EasingType },
                    activeKeyframeObj.id
                  )
                )
              }
              className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 text-[11px]"
            >
              <option value="cubicBezier">Cubic Bezier</option>
              <option value="easeOut">Ease Out</option>
              <option value="easeIn">Ease In</option>
              <option value="easeInOut">Ease In-Out</option>
              <option value="overshoot">Overshoot</option>
              <option value="spring">Spring</option>
              <option value="linear">Linear</option>
            </select>
            <button
              type="button"
              onClick={() => {
                onUpdateSpec(
                  deleteKeyframe(
                    spec,
                    selectedKf.layerId,
                    selectedKf.property,
                    selectedKf.keyframeId
                  )
                );
                setSelectedKf(null);
              }}
              className="text-rose-400 hover:text-rose-300"
              title="Delete selected keyframe"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Split: Left Labels / Right Scrubbable Tracks */}
      <div className="flex max-h-56 overflow-y-auto">
        {/* Left Track Labels */}
        <div className="w-44 shrink-0 border-r border-slate-800 bg-[#0b0f18] select-none">
          <div className="h-6 px-2.5 border-b border-slate-800 flex items-center text-[10px] text-slate-500">
            Layer / Property
          </div>
          {spec.layers.map((layer) => (
            <React.Fragment key={layer.id}>
              <button
                type="button"
                onClick={() => onSelectLayer(layer.id)}
                className={`w-full h-7 px-2.5 border-b border-slate-800/70 flex items-center justify-between text-left text-[11px] ${
                  selectedLayer?.id === layer.id
                    ? 'bg-cyan-500/10 text-cyan-200 font-semibold'
                    : 'text-slate-300 hover:bg-slate-900/70'
                }`}
              >
                <span className="truncate">{layer.name}</span>
                <span className="text-[9px] font-mono text-slate-500">
                  {layer.inPoint.toFixed(1)}–{layer.outPoint.toFixed(1)}s
                </span>
              </button>

              {selectedLayer?.id === layer.id &&
                TRACK_PROPERTIES.map((tp) => {
                  const count = layer.keyframes[tp.key]?.length ?? 0;
                  return (
                    <div
                      key={tp.key}
                      className="h-6 px-3 border-b border-slate-800/40 flex items-center justify-between text-[10px] text-slate-400 bg-slate-950/40"
                    >
                      <span>{tp.label}</span>
                      <button
                        type="button"
                        onClick={() => addKeyAtCurrent(tp.key)}
                        className="flex items-center gap-0.5 text-slate-500 hover:text-cyan-300"
                        title={`Add ${tp.label} keyframe at playhead`}
                      >
                        <Plus className="w-2.5 h-2.5" />
                        {count > 0 && (
                          <span className="font-mono text-[9px] text-cyan-400">
                            {count}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
            </React.Fragment>
          ))}
        </div>

        {/* Right Track Canvas Area */}
        <div
          ref={trackAreaRef}
          className="relative flex-1 min-w-[320px] bg-[#090c14] select-none"
        >
          {/* Time Ruler */}
          <div
            onPointerDown={handleRulerPointerDown}
            className="h-6 border-b border-slate-800 bg-[#0d111a] relative cursor-ew-resize"
          >
            {ticks.map((t, idx) => (
              <div
                key={idx}
                style={{ left: `${(t / duration) * 100}%` }}
                className="absolute top-0 bottom-0 border-l border-slate-800 text-[9px] font-mono text-slate-500 pl-1 flex items-center pointer-events-none"
              >
                {idx < ticks.length - 1 ? `${t.toFixed(1)}s` : ''}
              </div>
            ))}
          </div>

          {/* Layer Bars & Keyframe Diamonds */}
          {spec.layers.map((layer) => {
            const leftPct = (layer.inPoint / duration) * 100;
            const widthPct = Math.max(
              2,
              ((layer.outPoint - layer.inPoint) / duration) * 100
            );
            return (
              <React.Fragment key={layer.id}>
                <div
                  onClick={() => onSelectLayer(layer.id)}
                  className="h-7 border-b border-slate-800/70 relative flex items-center cursor-pointer"
                >
                  <div
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute h-4 rounded border ${
                      selectedLayer?.id === layer.id
                        ? 'bg-cyan-500/20 border-cyan-500/40'
                        : 'bg-slate-800/60 border-slate-700/60'
                    }`}
                  >
                    {/* Show Text Animator bars inside layer bar */}
                    {layer.textAnimators
                      .filter((a) => a.enabled)
                      .map((anim) => {
                        const aLeft =
                          ((anim.startTime + anim.delay - layer.inPoint) /
                            Math.max(0.1, layer.outPoint - layer.inPoint)) *
                          100;
                        const aWidth =
                          ((anim.endTime - anim.startTime) /
                            Math.max(0.1, layer.outPoint - layer.inPoint)) *
                          100;
                        return (
                          <div
                            key={anim.id}
                            title={`${anim.name}: ${anim.startTime.toFixed(2)}s - ${anim.endTime.toFixed(2)}s`}
                            style={{
                              left: `${Math.max(0, Math.min(96, aLeft))}%`,
                              width: `${Math.max(3, Math.min(100 - aLeft, aWidth))}%`,
                            }}
                            className="absolute top-0.5 bottom-0.5 rounded-sm bg-violet-500/50 border border-violet-400/60"
                          />
                        );
                      })}
                  </div>
                </div>

                {selectedLayer?.id === layer.id &&
                  TRACK_PROPERTIES.map((tp) => {
                    const kfs = layer.keyframes[tp.key] ?? [];
                    return (
                      <div
                        key={tp.key}
                        className="h-6 border-b border-slate-800/40 relative flex items-center bg-slate-950/20"
                        onDoubleClick={(e) => {
                          const t = timeFromClientX(e.clientX);
                          const evalState = evaluateLayerAtTime(layer, t);
                          const mapVal: Record<AnimatableProperty, number> = {
                            positionX: evalState.x,
                            positionY: evalState.y,
                            scaleX: evalState.scaleX,
                            scaleY: evalState.scaleY,
                            rotation: evalState.rotation,
                            opacity: evalState.opacity,
                            tracking: evalState.tracking,
                            blur: evalState.blur,
                          };
                          onUpdateSpec(
                            upsertKeyframe(spec, layer.id, tp.key, t, mapVal[tp.key]),
                            true
                          );
                        }}
                      >
                        {kfs.map((kf) => {
                          const left = (kf.time / duration) * 100;
                          const isSelected =
                            selectedKf?.layerId === layer.id &&
                            selectedKf.property === tp.key &&
                            selectedKf.keyframeId === kf.id;
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              onPointerDown={(e) =>
                                startDragKeyframe(e, layer.id, tp.key, kf)
                              }
                              style={{ left: `${left}%` }}
                              title={`${tp.label}: ${kf.value} @ ${kf.time.toFixed(2)}s`}
                              className={`absolute -translate-x-1/2 p-0.5 cursor-ew-resize ${
                                isSelected
                                  ? 'text-amber-400 scale-125'
                                  : 'text-cyan-400 hover:text-cyan-200'
                              }`}
                            >
                              <Diamond className="w-3 h-3 fill-current" />
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
              </React.Fragment>
            );
          })}

          {/* High-Frequency DOM-Updated Playhead Line (no React re-render per frame!) */}
          <div
            ref={playheadRef}
            style={{ left: '0%' }}
            className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none z-20"
          >
            <div className="w-2.5 h-2.5 -translate-x-1/2 bg-rose-500 rotate-45 -mt-0.5 rounded-[1px]" />
          </div>
        </div>
      </div>
    </div>
  );
};
