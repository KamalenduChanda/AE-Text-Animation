import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Diamond,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AnimatableProperty,
  AnimationLayer,
  AnimationSpec,
  AnimatorOrder,
  AnimatorPropertyKey,
  AnimatorTarget,
  EasingType,
  EffectType,
} from '../types/animation';
import {
  addAnimatorProperty,
  addEffectToLayer,
  addShapeLayerToSpec,
  addTextAnimator,
  addTextLayerToSpec,
  updateLayerInSpec,
  upsertKeyframe,
} from '../engine/specMutations';
import { evaluateLayerAtTime } from '../engine/evaluator';
import { cloneSpec } from '../engine/presets';
import type { CustomFontRecord } from '../storage/fontStorage';
import { FontImportControl } from './FontImportControl';

interface EffectControlsProps {
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  getCurrentTime: () => number;
  compact?: boolean;
  customFonts?: CustomFontRecord[];
  onFontImported?: (record: CustomFontRecord) => void;
}

const FONT_OPTIONS = [
  'Montserrat',
  'Inter',
  'Space Grotesk',
  'Playfair Display',
  'Roboto',
  'Arial',
  'Helvetica',
  'Georgia',
  'Impact',
  'Verdana',
  'Times New Roman',
];

const ANIMATOR_PROPERTY_OPTIONS: Array<{ value: AnimatorPropertyKey; label: string }> = [
  { value: 'positionX', label: 'Position X' },
  { value: 'positionY', label: 'Position Y' },
  { value: 'scale', label: 'Scale (%)' },
  { value: 'scaleX', label: 'Scale X (%)' },
  { value: 'scaleY', label: 'Scale Y (%)' },
  { value: 'rotation', label: 'Rotation (°)' },
  { value: 'skewX', label: 'Skew X (°)' },
  { value: 'opacity', label: 'Opacity (%)' },
  { value: 'blur', label: 'Blur (px)' },
  { value: 'tracking', label: 'Tracking' },
  { value: 'fontWeight', label: 'Font Weight' },
];

export const EffectControls: React.FC<EffectControlsProps> = ({
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  getCurrentTime,
  compact = false,
  customFonts = [],
  onFontImported,
}) => {
  const allFontOptions = Array.from(
    new Set([...customFonts.map((f) => f.fontFamily), ...FONT_OPTIONS])
  );
  const selectedLayer =
    spec.layers.find((l) => l.id === selectedLayerId) ?? spec.layers[0] ?? null;

  const currentTime = getCurrentTime();
  const evalLayer = selectedLayer
    ? evaluateLayerAtTime(selectedLayer, currentTime)
    : null;

  const handleUpdateLayer = (
    updater: (layer: AnimationLayer) => AnimationLayer,
    recordHistory = true
  ) => {
    if (!selectedLayer) return;
    onUpdateSpec(updateLayerInSpec(spec, selectedLayer.id, updater), recordHistory);
  };

  const handleAddKeyframeAtPlayhead = (prop: AnimatableProperty, val: number) => {
    if (!selectedLayer) return;
    const t = getCurrentTime();
    onUpdateSpec(
      upsertKeyframe(spec, selectedLayer.id, prop, t, val, { type: 'easeOut' }),
      true
    );
  };

  const duplicateLayer = (layer: AnimationLayer) => {
    const copy = JSON.parse(JSON.stringify(layer)) as AnimationLayer;
    copy.id = `layer-${Math.random().toString(36).slice(2, 9)}`;
    copy.name = `${layer.name} Copy`;
    const next = cloneSpec(spec);
    next.layers.push(copy);
    onUpdateSpec(next, true);
    onSelectLayer(copy.id);
  };

  const deleteLayer = (id: string) => {
    if (spec.layers.length <= 1) return;
    const next: AnimationSpec = {
      ...spec,
      layers: spec.layers.filter((l) => l.id !== id),
    };
    onUpdateSpec(next, true);
    if (selectedLayerId === id) {
      onSelectLayer(next.layers[0]?.id ?? '');
    }
  };

  const moveLayer = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= spec.layers.length) return;
    const layers = [...spec.layers];
    const [moved] = layers.splice(index, 1);
    layers.splice(target, 0, moved);
    onUpdateSpec({ ...spec, layers }, true);
  };

  return (
    <div className="flex flex-col gap-3 text-xs overflow-y-auto pr-1 h-full">
      {/* Composition Settings */}
      {!compact && (
        <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Composition Settings
            </h3>
            <span className="text-[10px] text-slate-500 font-mono">
              Origin: {spec.source}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Comp Name</span>
              <input
                value={spec.composition.name}
                onChange={(e) =>
                  onUpdateSpec(
                    {
                      ...spec,
                      composition: { ...spec.composition, name: e.target.value },
                    },
                    false
                  )
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-100 outline-none focus:border-cyan-500"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Export Width</span>
              <input
                type="number"
                min={320}
                max={4096}
                value={spec.composition.width}
                onChange={(e) =>
                  onUpdateSpec({
                    ...spec,
                    composition: {
                      ...spec.composition,
                      width: Math.max(320, Number(e.target.value) || 1920),
                    },
                  })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Export Height</span>
              <input
                type="number"
                min={240}
                max={4096}
                value={spec.composition.height}
                onChange={(e) =>
                  onUpdateSpec({
                    ...spec,
                    composition: {
                      ...spec.composition,
                      height: Math.max(240, Number(e.target.value) || 1080),
                    },
                  })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Export FPS</span>
              <input
                type="number"
                min={12}
                max={120}
                value={spec.composition.fps}
                onChange={(e) =>
                  onUpdateSpec({
                    ...spec,
                    composition: {
                      ...spec.composition,
                      fps: Math.max(12, Math.min(120, Number(e.target.value) || 60)),
                    },
                  })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Duration (sec)</span>
              <input
                type="number"
                min={0.5}
                max={60}
                step={0.1}
                value={spec.composition.duration}
                onChange={(e) =>
                  onUpdateSpec({
                    ...spec,
                    composition: {
                      ...spec.composition,
                      duration: Math.max(0.5, Number(e.target.value) || 4),
                    },
                  })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Background</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={spec.composition.backgroundColor}
                  onChange={(e) =>
                    onUpdateSpec({
                      ...spec,
                      composition: {
                        ...spec.composition,
                        backgroundColor: e.target.value,
                      },
                    })
                  }
                  className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                />
                <input
                  value={spec.composition.backgroundColor}
                  onChange={(e) =>
                    onUpdateSpec({
                      ...spec,
                      composition: {
                        ...spec.composition,
                        backgroundColor: e.target.value,
                      },
                    })
                  }
                  className="flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-[11px]"
                />
              </div>
            </label>

            <label className="flex items-center gap-2 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(spec.composition.backgroundGradient?.enabled)}
                onChange={(e) =>
                  onUpdateSpec({
                    ...spec,
                    composition: {
                      ...spec.composition,
                      backgroundGradient: {
                        enabled: e.target.checked,
                        startColor:
                          spec.composition.backgroundGradient?.startColor ??
                          spec.composition.backgroundColor,
                        endColor:
                          spec.composition.backgroundGradient?.endColor ?? '#1e293b',
                        angle: spec.composition.backgroundGradient?.angle ?? 135,
                      },
                    },
                  })
                }
                className="accent-cyan-400"
              />
              <span className="text-[11px] text-slate-300">Gradient Ramp</span>
            </label>

            {spec.composition.backgroundGradient?.enabled && (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Gradient Start</span>
                  <input
                    type="color"
                    value={spec.composition.backgroundGradient.startColor}
                    onChange={(e) =>
                      onUpdateSpec({
                        ...spec,
                        composition: {
                          ...spec.composition,
                          backgroundGradient: {
                            ...spec.composition.backgroundGradient!,
                            startColor: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Gradient End</span>
                  <input
                    type="color"
                    value={spec.composition.backgroundGradient.endColor}
                    onChange={(e) =>
                      onUpdateSpec({
                        ...spec,
                        composition: {
                          ...spec.composition,
                          backgroundGradient: {
                            ...spec.composition.backgroundGradient!,
                            endColor: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                  />
                </label>
              </>
            )}
          </div>
        </section>
      )}

      {/* Layer Stack */}
      <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Layers ({spec.layers.length})
          </h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const res = addTextLayerToSpec(spec);
                onUpdateSpec(res.spec, true);
                onSelectLayer(res.newLayerId);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 text-[11px]"
            >
              <Plus className="w-3 h-3" />
              <span>Text</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const res = addShapeLayerToSpec(spec);
                onUpdateSpec(res.spec, true);
                onSelectLayer(res.newLayerId);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 text-[11px]"
            >
              <Plus className="w-3 h-3" />
              <span>Shape</span>
            </button>
          </div>
        </div>

        <div className="space-y-1 max-h-40 overflow-y-auto">
          {spec.layers.map((layer, idx) => {
            const active = selectedLayer?.id === layer.id;
            return (
              <div
                key={layer.id}
                onClick={() => onSelectLayer(layer.id)}
                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border cursor-pointer transition-colors ${
                  active
                    ? 'bg-cyan-500/12 border-cyan-500/40 text-slate-100'
                    : 'bg-slate-950/70 border-slate-800/80 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] uppercase font-mono px-1 py-0.5 rounded bg-slate-800 text-slate-400">
                    {layer.type === 'text' ? 'T' : 'S'}
                  </span>
                  <span className="truncate font-medium text-[11px]">{layer.name}</span>
                </div>

                <div
                  className="flex items-center gap-0.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSpec(
                        updateLayerInSpec(spec, layer.id, (l) => ({
                          ...l,
                          enabled: !l.enabled,
                        }))
                      )
                    }
                    className="p-1 text-slate-400 hover:text-white"
                    title="Toggle visibility"
                  >
                    {layer.enabled ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3 text-slate-600" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSpec(
                        updateLayerInSpec(spec, layer.id, (l) => ({
                          ...l,
                          locked: !l.locked,
                        }))
                      )
                    }
                    className="p-1 text-slate-400 hover:text-white"
                    title="Toggle lock"
                  >
                    {layer.locked ? (
                      <Lock className="w-3 h-3 text-amber-400" />
                    ) : (
                      <Unlock className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => moveLayer(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                    title="Move back"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveLayer(idx, 1)}
                    disabled={idx === spec.layers.length - 1}
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                    title="Move forward"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateLayer(layer)}
                    className="p-1 text-slate-400 hover:text-white"
                    title="Duplicate layer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteLayer(layer.id)}
                    disabled={spec.layers.length <= 1}
                    className="p-1 text-slate-400 hover:text-rose-400 disabled:opacity-25"
                    title="Delete layer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Selected Layer Controls */}
      {selectedLayer && (
        <>
          {/* Text or Shape Style */}
          {selectedLayer.type === 'text' && selectedLayer.textStyle && (
            <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Text & Typography
                </h3>
                <input
                  value={selectedLayer.name}
                  onChange={(e) =>
                    handleUpdateLayer((l) => ({ ...l, name: e.target.value }), false)
                  }
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-200 w-32 outline-none"
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-400">Text Content (supports multiline)</span>
                <textarea
                  rows={2}
                  value={selectedLayer.textStyle.text}
                  onChange={(e) =>
                    handleUpdateLayer((l) => ({
                      ...l,
                      textStyle: { ...l.textStyle!, text: e.target.value },
                    }))
                  }
                  className="bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded px-2 py-1.5 text-xs text-slate-100 outline-none resize-y"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Font Family</span>
                  <select
                    value={selectedLayer.textStyle.fontFamily}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        textStyle: { ...l.textStyle!, fontFamily: e.target.value },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-100 outline-none"
                  >
                    {!allFontOptions.includes(selectedLayer.textStyle.fontFamily) && (
                      <option value={selectedLayer.textStyle.fontFamily}>
                        {selectedLayer.textStyle.fontFamily}
                      </option>
                    )}
                    {allFontOptions.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Weight</span>
                  <select
                    value={selectedLayer.textStyle.fontWeight}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        textStyle: {
                          ...l.textStyle!,
                          fontWeight: Number(e.target.value),
                        },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-100 outline-none"
                  >
                    <option value={400}>400 Regular</option>
                    <option value={500}>500 Medium</option>
                    <option value={600}>600 SemiBold</option>
                    <option value={700}>700 Bold</option>
                    <option value={800}>800 ExtraBold</option>
                    <option value={900}>900 Black</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Font Size (px)</span>
                  <input
                    type="number"
                    min={12}
                    max={400}
                    value={selectedLayer.textStyle.fontSize}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        textStyle: {
                          ...l.textStyle!,
                          fontSize: Math.max(12, Number(e.target.value) || 72),
                        },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Align</span>
                  <select
                    value={selectedLayer.textStyle.textAlign}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        textStyle: {
                          ...l.textStyle!,
                          textAlign: e.target.value as 'left' | 'center' | 'right',
                        },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-100 outline-none"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Fill Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={selectedLayer.textStyle.fillColor}
                      onChange={(e) =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          textStyle: { ...l.textStyle!, fillColor: e.target.value },
                        }))
                      }
                      className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                    />
                    <input
                      value={selectedLayer.textStyle.fillColor}
                      onChange={(e) =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          textStyle: { ...l.textStyle!, fillColor: e.target.value },
                        }))
                      }
                      className="flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-[11px]"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Stroke Width / Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={selectedLayer.textStyle.strokeWidth}
                      onChange={(e) =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          textStyle: {
                            ...l.textStyle!,
                            strokeWidth: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="w-14 bg-slate-950 border border-slate-800 rounded px-1.5 py-1 font-mono text-xs"
                    />
                    <input
                      type="color"
                      value={selectedLayer.textStyle.strokeColor}
                      onChange={(e) =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          textStyle: { ...l.textStyle!, strokeColor: e.target.value },
                        }))
                      }
                      className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                    />
                  </div>
                </label>
              </div>

              <FontImportControl
                onFontImported={(rec) => {
                  onFontImported?.(rec);
                  handleUpdateLayer((l) => ({
                    ...l,
                    textStyle: { ...l.textStyle!, fontFamily: rec.fontFamily },
                  }));
                }}
              />
            </section>
          )}

          {selectedLayer.type === 'shape' && selectedLayer.shapeStyle && (
            <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Shape Properties
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Kind</span>
                  <select
                    value={selectedLayer.shapeStyle.kind}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        shapeStyle: {
                          ...l.shapeStyle!,
                          kind: e.target.value as 'rectangle' | 'roundedRect' | 'ellipse' | 'line',
                        },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs"
                  >
                    <option value="roundedRect">Rounded Rect</option>
                    <option value="rectangle">Rectangle</option>
                    <option value="ellipse">Ellipse</option>
                    <option value="line">Line</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Fill Color</span>
                  <input
                    type="color"
                    value={selectedLayer.shapeStyle.fillColor}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        shapeStyle: { ...l.shapeStyle!, fillColor: e.target.value },
                      }))
                    }
                    className="w-full h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Width</span>
                  <input
                    type="number"
                    value={selectedLayer.shapeStyle.width}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        shapeStyle: { ...l.shapeStyle!, width: Number(e.target.value) || 100 },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">Height</span>
                  <input
                    type="number"
                    value={selectedLayer.shapeStyle.height}
                    onChange={(e) =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        shapeStyle: { ...l.shapeStyle!, height: Number(e.target.value) || 10 },
                      }))
                    }
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs"
                  />
                </label>
              </div>
            </section>
          )}

          {/* Layer Transform + Quick Keyframe Buttons */}
          <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Transform & Keyframes
              </h3>
              <span className="text-[10px] text-slate-500 font-mono">
                Click ◆ to keyframe at {currentTime.toFixed(2)}s
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { prop: 'positionX' as const, label: 'Position X', val: selectedLayer.baseTransform.x, evalVal: evalLayer?.x ?? selectedLayer.baseTransform.x, step: 1 },
                  { prop: 'positionY' as const, label: 'Position Y', val: selectedLayer.baseTransform.y, evalVal: evalLayer?.y ?? selectedLayer.baseTransform.y, step: 1 },
                  { prop: 'scaleX' as const, label: 'Scale X (%)', val: selectedLayer.baseTransform.scaleX, evalVal: evalLayer?.scaleX ?? selectedLayer.baseTransform.scaleX, step: 1 },
                  { prop: 'scaleY' as const, label: 'Scale Y (%)', val: selectedLayer.baseTransform.scaleY, evalVal: evalLayer?.scaleY ?? selectedLayer.baseTransform.scaleY, step: 1 },
                  { prop: 'rotation' as const, label: 'Rotation (°)', val: selectedLayer.baseTransform.rotation, evalVal: evalLayer?.rotation ?? selectedLayer.baseTransform.rotation, step: 1 },
                  { prop: 'opacity' as const, label: 'Opacity (%)', val: selectedLayer.baseTransform.opacity, evalVal: evalLayer?.opacity ?? selectedLayer.baseTransform.opacity, step: 1 },
                  { prop: 'tracking' as const, label: 'Tracking', val: selectedLayer.baseTransform.tracking, evalVal: evalLayer?.tracking ?? selectedLayer.baseTransform.tracking, step: 2 },
                  { prop: 'blur' as const, label: 'Layer Blur', val: selectedLayer.baseTransform.blur, evalVal: evalLayer?.blur ?? selectedLayer.baseTransform.blur, step: 0.5 },
                ]
              ).map((item) => {
                const keyCount = selectedLayer.keyframes[item.prop]?.length ?? 0;
                const mapToBase = (nextNum: number) => {
                  handleUpdateLayer((l) => {
                    const bt = { ...l.baseTransform };
                    if (item.prop === 'positionX') bt.x = nextNum;
                    else if (item.prop === 'positionY') bt.y = nextNum;
                    else if (item.prop === 'scaleX') bt.scaleX = nextNum;
                    else if (item.prop === 'scaleY') bt.scaleY = nextNum;
                    else if (item.prop === 'rotation') bt.rotation = nextNum;
                    else if (item.prop === 'opacity') bt.opacity = Math.max(0, Math.min(100, nextNum));
                    else if (item.prop === 'tracking') bt.tracking = nextNum;
                    else if (item.prop === 'blur') bt.blur = Math.max(0, nextNum);
                    return { ...l, baseTransform: bt };
                  });
                };

                return (
                  <div key={item.prop} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => handleAddKeyframeAtPlayhead(item.prop, item.evalVal)}
                        title={`Add/Update ${item.label} keyframe at ${currentTime.toFixed(2)}s`}
                        className={`flex items-center gap-0.5 text-[10px] px-1 rounded ${
                          keyCount > 0
                            ? 'text-cyan-400 hover:bg-cyan-500/15'
                            : 'text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        <Diamond className="w-2.5 h-2.5 fill-current" />
                        {keyCount > 0 && <span className="font-mono">{keyCount}</span>}
                      </button>
                    </div>
                    <input
                      type="number"
                      step={item.step}
                      value={Number(item.val.toFixed(2))}
                      onChange={(e) => mapToBase(Number(e.target.value) || 0)}
                      className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Text Animators Builder (Effect Controls for character/word/line animations) */}
          {selectedLayer.type === 'text' && (
            <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Text Animators ({selectedLayer.textAnimators.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSpec(addTextAnimator(spec, selectedLayer.id), true)
                  }
                  className="flex items-center gap-1 px-2 py-1 rounded bg-violet-500/15 border border-violet-500/30 text-violet-300 hover:bg-violet-500/25 text-[11px]"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Animator</span>
                </button>
              </div>

              {selectedLayer.textAnimators.length === 0 && (
                <p className="text-[11px] text-slate-500 italic">
                  No text animators yet. Add one for staggered character/word/line motion.
                </p>
              )}

              {selectedLayer.textAnimators.map((anim) => (
                <div
                  key={anim.id}
                  className="bg-slate-950/80 border border-slate-800 rounded-lg p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={anim.enabled}
                        onChange={(e) =>
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id ? { ...a, enabled: e.target.checked } : a
                            ),
                          }))
                        }
                        className="accent-violet-400"
                      />
                      <input
                        value={anim.name}
                        onChange={(e) =>
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id ? { ...a, name: e.target.value } : a
                            ),
                          }), false)
                        }
                        className="bg-transparent border-b border-transparent focus:border-violet-400 text-xs font-semibold text-slate-100 outline-none w-36 truncate"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          textAnimators: l.textAnimators.filter((a) => a.id !== anim.id),
                        }))
                      }
                      className="text-slate-500 hover:text-rose-400"
                      title="Delete animator"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Target</span>
                      <select
                        value={anim.target}
                        onChange={(e) => {
                          const t = e.target.value as AnimatorTarget;
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    target: t,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      animationTarget: t,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="character">Character</option>
                        <option value="word">Word</option>
                        <option value="line">Line</option>
                        <option value="whole">Whole</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Order</span>
                      <select
                        value={anim.order}
                        onChange={(e) =>
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? { ...a, order: e.target.value as AnimatorOrder }
                                : a
                            ),
                          }))
                        }
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="forward">Forward</option>
                        <option value="reverse">Reverse</option>
                        <option value="centerOut">Center Out</option>
                        <option value="random">Random</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Start (s)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        value={anim.startTime}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    startTime: v,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      startTime: v,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">End (s)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={anim.endTime}
                        onChange={(e) => {
                          const v = Math.max(anim.startTime + 0.05, Number(e.target.value) || 1);
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    endTime: v,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      endTime: v,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Stagger (s)</span>
                      <input
                        type="number"
                        step={0.01}
                        min={0}
                        value={anim.stagger}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    stagger: v,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      stagger: v,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Delay (s)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        value={anim.delay}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    delay: v,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      delay: v,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 font-mono text-[11px]"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Easing</span>
                      <select
                        value={anim.easing.type}
                        onChange={(e) => {
                          const et = e.target.value as EasingType;
                          const nextEasing =
                            et === 'cubicBezier'
                              ? { type: et, bezier: [0.16, 1, 0.3, 1] as [number, number, number, number] }
                              : et === 'overshoot'
                                ? { type: et, overshoot: Math.max(0.2, anim.overshoot || 0.25) }
                                : et === 'spring'
                                  ? { type: et, damping: 0.42, frequency: 2.5 }
                                  : { type: et };
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    easing: nextEasing,
                                    overshoot:
                                      et === 'overshoot'
                                        ? Math.max(0.2, a.overshoot || 0.25)
                                        : et === 'spring'
                                          ? a.overshoot
                                          : 0,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      easing: nextEasing,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="bg-slate-900 border border-slate-800 rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="cubicBezier">Cubic Bezier</option>
                        <option value="easeOut">Ease Out</option>
                        <option value="easeIn">Ease In</option>
                        <option value="easeInOut">Ease In-Out</option>
                        <option value="overshoot">Overshoot</option>
                        <option value="spring">Spring</option>
                        <option value="linear">Linear</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">
                        Overshoot ({Math.round(anim.overshoot * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={0.8}
                        step={0.02}
                        value={anim.overshoot}
                        onChange={(e) => {
                          const ov = parseFloat(e.target.value);
                          handleUpdateLayer((l) => ({
                            ...l,
                            textAnimators: l.textAnimators.map((a) =>
                              a.id === anim.id
                                ? {
                                    ...a,
                                    overshoot: ov,
                                    easing:
                                      ov > 0
                                        ? { type: 'overshoot', overshoot: ov }
                                        : a.easing.type === 'overshoot'
                                          ? { type: 'easeOut' }
                                          : a.easing,
                                    properties: a.properties.map((p) => ({
                                      ...p,
                                      easing:
                                        ov > 0
                                          ? { type: 'overshoot', overshoot: ov }
                                          : p.easing.type === 'overshoot'
                                            ? { type: 'easeOut' }
                                            : p.easing,
                                    })),
                                  }
                                : a
                            ),
                          }));
                        }}
                        className="accent-violet-400 mt-1.5"
                      />
                    </label>
                  </div>

                  {/* Animated Property Deltas */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-400 font-medium">
                        Animator Properties
                      </span>
                      <select
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          onUpdateSpec(
                            addAnimatorProperty(
                              spec,
                              selectedLayer.id,
                              anim.id,
                              e.target.value as AnimatorPropertyKey
                            ),
                            true
                          );
                        }}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-violet-300"
                      >
                        <option value="">+ Property</option>
                        {ANIMATOR_PROPERTY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {anim.properties.map((prop) => (
                      <div
                        key={prop.id}
                        className="bg-slate-900/70 border border-slate-800 rounded p-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-cyan-300">
                              {prop.property}
                            </span>
                            {prop.confidenceLevel < 1 && (
                              <span
                                className={`text-[9px] px-1 py-0.5 rounded font-mono ${
                                  prop.confidenceLevel >= 0.75
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : prop.confidenceLevel >= 0.5
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                }`}
                                title={prop.uncertaintyNote || 'AI confidence score'}
                              >
                                {Math.round(prop.confidenceLevel * 100)}% conf
                              </span>
                            )}
                            {prop.isEstimated && (
                              <span title={prop.uncertaintyNote || 'Estimated value'}>
                                <AlertTriangle className="w-3 h-3 text-amber-400" />
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateLayer((l) => ({
                                ...l,
                                textAnimators: l.textAnimators.map((a) =>
                                  a.id === anim.id
                                    ? {
                                        ...a,
                                        properties: a.properties.filter(
                                          (p) => p.id !== prop.id
                                        ),
                                      }
                                    : a
                                ),
                              }))
                            }
                            className="text-slate-500 hover:text-rose-400 text-[10px]"
                          >
                            Remove
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9px] text-slate-400">Initial</span>
                            <input
                              type="number"
                              step={prop.property === 'blur' ? 0.5 : 1}
                              value={prop.initialValue}
                              onChange={(e) => {
                                const v = Number(e.target.value) || 0;
                                handleUpdateLayer((l) => ({
                                  ...l,
                                  textAnimators: l.textAnimators.map((a) =>
                                    a.id === anim.id
                                      ? {
                                          ...a,
                                          properties: a.properties.map((p) =>
                                            p.id === prop.id
                                              ? { ...p, initialValue: v }
                                              : p
                                          ),
                                        }
                                      : a
                                  ),
                                }));
                              }}
                              className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 font-mono text-[11px]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9px] text-slate-400">Final</span>
                            <input
                              type="number"
                              step={prop.property === 'blur' ? 0.5 : 1}
                              value={prop.finalValue}
                              onChange={(e) => {
                                const v = Number(e.target.value) || 0;
                                handleUpdateLayer((l) => ({
                                  ...l,
                                  textAnimators: l.textAnimators.map((a) =>
                                    a.id === anim.id
                                      ? {
                                          ...a,
                                          properties: a.properties.map((p) =>
                                            p.id === prop.id
                                              ? { ...p, finalValue: v }
                                              : p
                                          ),
                                        }
                                      : a
                                  ),
                                }));
                              }}
                              className="bg-slate-950 border border-slate-800 rounded px-1.5 py-0.5 font-mono text-[11px]"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Effects Stack */}
          <section className="bg-[#0e121c] border border-slate-800/90 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-cyan-400" />
                <span>Effects ({selectedLayer.effects.length})</span>
              </h3>
              <select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  onUpdateSpec(
                    addEffectToLayer(spec, selectedLayer.id, e.target.value as EffectType),
                    true
                  );
                }}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-cyan-300"
              >
                <option value="">+ Add Effect</option>
                <option value="gaussianBlur">Gaussian Blur</option>
                <option value="dropShadow">Drop Shadow</option>
                <option value="glow">Glow</option>
                <option value="motionBlur">Motion Blur</option>
                <option value="gradientOverlay">Gradient Overlay</option>
                <option value="rgbSplit">RGB Chromatic Split</option>
                <option value="glitchSlice">Glitch Slice</option>
                <option value="pixelate">Pixelate Mosaic</option>
                <option value="crtScanlines">CRT Scanlines</option>
                <option value="extrude3d">3D Extrusion</option>
                <option value="waveDistort">Wave / Liquid Distort</option>
                <option value="lightSweep">Light Sweep</option>
                <option value="echoTrail">Echo Trail</option>
                <option value="posterizeTime">Posterize Time (Low FPS)</option>
                <option value="particleDissolve">Particle / Sand Dissolve</option>
                <option value="strokeDraw">Stroke Draw-On</option>
                <option value="marquee">Marquee Ticker</option>
                <option value="orbitRing">Orbiting Ring</option>
                <option value="karaokeBox">Karaoke Highlight Pill</option>
                <option value="strobeInvert">Strobe Invert</option>
              </select>
            </div>

            {selectedLayer.effects.map((fx) => (
              <div
                key={fx.id}
                className="bg-slate-950/80 border border-slate-800 rounded p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fx.enabled}
                      onChange={(e) =>
                        handleUpdateLayer((l) => ({
                          ...l,
                          effects: l.effects.map((item) =>
                            item.id === fx.id ? { ...item, enabled: e.target.checked } : item
                          ),
                        }))
                      }
                      className="accent-cyan-400"
                    />
                    <span className="font-semibold text-[11px] text-slate-200">
                      {fx.type}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateLayer((l) => ({
                        ...l,
                        effects: l.effects.filter((item) => item.id !== fx.id),
                      }))
                    }
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {Object.entries(fx.params).map(([pk, pv]) => (
                    <label key={pk} className="flex flex-col gap-0.5">
                      <span className="text-[9px] text-slate-400 capitalize">{pk}</span>
                      {typeof pv === 'string' && pv.startsWith('#') ? (
                        <input
                          type="color"
                          value={pv}
                          onChange={(e) =>
                            handleUpdateLayer((l) => ({
                              ...l,
                              effects: l.effects.map((item) =>
                                item.id === fx.id
                                  ? {
                                      ...item,
                                      params: { ...item.params, [pk]: e.target.value },
                                    }
                                  : item
                              ),
                            }))
                          }
                          className="w-full h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
                        />
                      ) : (
                        <input
                          type="number"
                          step={pk === 'opacity' || pk === 'intensity' ? 0.05 : 1}
                          value={Number(pv)}
                          onChange={(e) =>
                            handleUpdateLayer((l) => ({
                              ...l,
                              effects: l.effects.map((item) =>
                                item.id === fx.id
                                  ? {
                                      ...item,
                                      params: {
                                        ...item.params,
                                        [pk]: Number(e.target.value) || 0,
                                      },
                                    }
                                  : item
                              ),
                            }))
                          }
                          className="bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5 font-mono text-[11px]"
                        />
                      )}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
};
