import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Sliders,
  Sparkles,
  Star,
  Type,
  Wand2,
} from 'lucide-react';
import type {
  AnimationLayer,
  AnimationSpec,
  AnimatorTarget,
  LibraryEntry,
} from '../types/animation';
import {
  ALL_STYLE_PRESETS,
  BUILT_IN_PRESETS,
  STYLE_CATEGORIES,
  cloneSpec,
} from '../engine/presets';
import {
  addEffectToLayer,
  scaleAnimationTiming,
  updateLayerInSpec,
} from '../engine/specMutations';
import type { CustomFontRecord } from '../storage/fontStorage';
import { FontImportControl } from './FontImportControl';

interface SimpleControlsProps {
  spec: AnimationSpec;
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateSpec: (next: AnimationSpec, recordHistory?: boolean) => void;
  onSwitchToPro: () => void;
  onOpenPresets?: () => void;
  onOpenPromptGen?: () => void;
  onReplayPreview?: () => void;
  savedPresets?: LibraryEntry[];
  favoriteIds?: string[];
  onToggleFavorite?: (styleId: string) => void;
  customFonts?: CustomFontRecord[];
  onFontImported?: (record: CustomFontRecord) => void;
}

const SIMPLE_FONTS = [
  'Montserrat',
  'Inter',
  'Space Grotesk',
  'Playfair Display',
  'Roboto',
  'Arial',
];

const BG_SWATCHES = [
  { color: '#090d16', label: 'Studio Dark' },
  { color: '#000000', label: 'Pure Black' },
  { color: '#ffffff', label: 'Pure White' },
  { color: '#00ff00', label: 'Green Screen' },
  { color: '#0047ff', label: 'Blue Screen' },
];

export const SimpleControls: React.FC<SimpleControlsProps> = ({
  spec,
  selectedLayerId,
  onSelectLayer,
  onUpdateSpec,
  onSwitchToPro,
  onOpenPresets,
  onOpenPromptGen,
  onReplayPreview,
  savedPresets = [],
  favoriteIds = [],
  onToggleFavorite,
  customFonts = [],
  onFontImported,
}) => {
  const [keepMyText, setKeepMyText] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const textLayers = spec.layers.filter((l) => l.type === 'text');
  const activeTextLayer: AnimationLayer | undefined =
    textLayers.find((l) => l.id === selectedLayerId) ?? textLayers[0];

  const allSwitchableStyles = useMemo(
    () => [
      ...BUILT_IN_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        category: 'Featured Classics',
        spec: p.spec,
      })),
      ...ALL_STYLE_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        spec: p.spec,
      })),
      ...savedPresets.map((entry) => ({
        id: `saved-${entry.id}`,
        name: entry.name,
        category: 'My Saved Presets',
        spec: entry.spec,
      })),
    ],
    [savedPresets]
  );

  const visibleSwitchableStyles = useMemo(() => {
    if (favoritesOnly && favoriteIds.length > 0) {
      const favs = allSwitchableStyles.filter((s) =>
        favoriteIds.includes(s.id)
      );
      if (favs.length > 0) return favs;
    }
    return allSwitchableStyles;
  }, [allSwitchableStyles, favoritesOnly, favoriteIds]);

  const activeStyleIndex = useMemo(() => {
    const idx = visibleSwitchableStyles.findIndex(
      (s) => s.spec.composition.name === spec.composition.name
    );
    return idx >= 0 ? idx : 0;
  }, [visibleSwitchableStyles, spec.composition.name]);

  const activeStyleItem = visibleSwitchableStyles[activeStyleIndex];

  const groupedStyles = useMemo(() => {
    const order = [
      ...(savedPresets.length > 0 ? ['My Saved Presets'] : []),
      'Featured Classics',
      ...STYLE_CATEGORIES,
    ];
    return order
      .map((cat) => ({
        category: cat,
        items: visibleSwitchableStyles.filter((item) => item.category === cat),
      }))
      .filter((g) => g.items.length > 0);
  }, [visibleSwitchableStyles, savedPresets.length]);

  const applyPresetAndPreview = (presetSpec: AnimationSpec) => {
    const cloned = cloneSpec(presetSpec);
    if (keepMyText && activeTextLayer?.textStyle) {
      const targetText = cloned.layers.find((l) => l.type === 'text');
      if (targetText?.textStyle) {
        targetText.textStyle = {
          ...targetText.textStyle,
          text: activeTextLayer.textStyle.text,
          fontFamily: activeTextLayer.textStyle.fontFamily,
        };
      }
    }
    onUpdateSpec(cloned, true);
    const firstText = cloned.layers.find((l) => l.type === 'text');
    if (firstText) onSelectLayer(firstText.id);
    onReplayPreview?.();
  };

  const stepStyle = (delta: number) => {
    if (visibleSwitchableStyles.length === 0) return;
    const nextIdx =
      (activeStyleIndex + delta + visibleSwitchableStyles.length) %
      visibleSwitchableStyles.length;
    applyPresetAndPreview(visibleSwitchableStyles[nextIdx].spec);
  };

  const primaryAnimator = activeTextLayer?.textAnimators[0];

  const updatePrimaryLayer = (
    updater: (l: AnimationLayer) => AnimationLayer
  ) => {
    if (!activeTextLayer) return;
    onUpdateSpec(updateLayerInSpec(spec, activeTextLayer.id, updater), true);
  };

  const hasShadow = Boolean(
    activeTextLayer?.effects.some((e) => e.type === 'dropShadow' && e.enabled)
  );
  const hasGlow = Boolean(
    activeTextLayer?.effects.some((e) => e.type === 'glow' && e.enabled)
  );

  const toggleEffect = (type: 'dropShadow' | 'glow') => {
    if (!activeTextLayer) return;
    const existing = activeTextLayer.effects.find((e) => e.type === type);
    if (existing) {
      updatePrimaryLayer((l) => ({
        ...l,
        effects: l.effects.map((fx) =>
          fx.id === existing.id ? { ...fx, enabled: !fx.enabled } : fx
        ),
      }));
    } else {
      onUpdateSpec(addEffectToLayer(spec, activeTextLayer.id, type), true);
    }
  };

  const allFontOptions = Array.from(
    new Set([
      ...customFonts.map((f) => f.fontFamily),
      ...SIMPLE_FONTS,
      ...(activeTextLayer?.textStyle?.fontFamily
        ? [activeTextLayer.textStyle.fontFamily]
        : []),
    ])
  );

  const setSolidBackground = (hex: string) => {
    onUpdateSpec(
      {
        ...spec,
        composition: {
          ...spec.composition,
          backgroundColor: hex,
          backgroundGradient: spec.composition.backgroundGradient
            ? { ...spec.composition.backgroundGradient, enabled: false }
            : undefined,
        },
      },
      true
    );
  };

  return (
    <div className="flex flex-col gap-3.5 text-xs overflow-y-auto pr-1 h-full">
      {/* 1. Quick Presets */}
      <section className="bg-[#0e131e] border border-slate-800/90 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>1. Pick a Style</span>
          </span>
          {onOpenPromptGen && (
            <button
              type="button"
              onClick={onOpenPromptGen}
              className="flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200"
            >
              <Wand2 className="w-3 h-3" />
              <span>AI Prompt</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {BUILT_IN_PRESETS.map((preset) => {
            const isActive =
              spec.composition.name === preset.spec.composition.name;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPresetAndPreview(preset.spec)}
                className={`text-left px-2.5 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                    : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-medium text-[11px] truncate">
                  {preset.name}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {preset.category}
                </div>
              </button>
            );
          })}
        </div>

        {/* Switch & Auto-Preview any Animation Style */}
        <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-medium text-slate-300">
              Switch Style &amp; Live Preview
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Filter favorites only"
                disabled={favoriteIds.length === 0}
                onClick={() => setFavoritesOnly((v) => !v)}
                className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                  favoritesOnly && favoriteIds.length > 0
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-amber-200 disabled:opacity-40'
                }`}
                title="Show only your starred favorite styles"
              >
                <Star
                  className={`w-2.5 h-2.5 ${
                    favoriteIds.length > 0 ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
                <span>Favorites ({favoriteIds.length})</span>
              </button>
              <label
                className="flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer select-none"
                title="Keep your current headline & font while switching animation styles"
              >
                <input
                  type="checkbox"
                  checked={keepMyText}
                  onChange={(e) => setKeepMyText(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Keep text</span>
              </label>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous animation style"
              onClick={() => stepStyle(-1)}
              className="p-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500/60 text-slate-200 shrink-0"
              title="Previous style & play preview"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <select
              aria-label="Select animation style to preview"
              value={activeStyleItem?.id ?? ''}
              onChange={(e) => {
                const chosen = visibleSwitchableStyles.find(
                  (item) => item.id === e.target.value
                );
                if (chosen) applyPresetAndPreview(chosen.spec);
              }}
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-cyan-500/60 rounded px-2 py-1 text-[11px] text-slate-100 outline-none"
            >
              {groupedStyles.map((group) => (
                <optgroup key={group.category} label={group.category}>
                  {group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {favoriteIds.includes(item.id) ? `★ ${item.name}` : item.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <button
              type="button"
              aria-label="Next animation style"
              onClick={() => stepStyle(1)}
              className="p-1.5 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500/60 text-slate-200 shrink-0"
              title="Next style & play preview"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {onToggleFavorite && activeStyleItem && (
              <button
                type="button"
                aria-label="Toggle favorite style"
                onClick={() => onToggleFavorite(activeStyleItem.id)}
                className={`p-1.5 rounded border shrink-0 transition-colors ${
                  favoriteIds.includes(activeStyleItem.id)
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-amber-300'
                }`}
                title={
                  favoriteIds.includes(activeStyleItem.id)
                    ? 'Remove from Favorites'
                    : 'Add style to Favorites'
                }
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    favoriteIds.includes(activeStyleItem.id) ? 'fill-amber-400' : ''
                  }`}
                />
              </button>
            )}

            {onReplayPreview && (
              <button
                type="button"
                aria-label="Replay style preview"
                onClick={onReplayPreview}
                className="p-1.5 rounded bg-cyan-500/20 border border-cyan-500/40 hover:bg-cyan-500/30 text-cyan-200 shrink-0"
                title="Replay live preview from start"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {onOpenPresets && (
          <button
            type="button"
            onClick={onOpenPresets}
            className="w-full py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Browse All 102 Styles</span>
          </button>
        )}
      </section>

      {/* 2. Text Content & Font */}
      {activeTextLayer && activeTextLayer.textStyle && (
        <section className="bg-[#0e131e] border border-slate-800/90 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-cyan-400" />
              <span>2. Edit Your Text</span>
            </span>
            {textLayers.length > 1 && (
              <select
                value={activeTextLayer.id}
                onChange={(e) => onSelectLayer(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-200"
              >
                {textLayers.map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    {tl.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <textarea
            rows={2}
            value={activeTextLayer.textStyle.text}
            onChange={(e) =>
              updatePrimaryLayer((l) => ({
                ...l,
                textStyle: { ...l.textStyle!, text: e.target.value },
              }))
            }
            placeholder="Type your headline..."
            className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-100 outline-none resize-none"
          />

          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Font</span>
              <select
                value={activeTextLayer.textStyle.fontFamily}
                onChange={(e) =>
                  updatePrimaryLayer((l) => ({
                    ...l,
                    textStyle: { ...l.textStyle!, fontFamily: e.target.value },
                  }))
                }
                className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100 outline-none"
              >
                {allFontOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Text Color</span>
              <input
                type="color"
                value={activeTextLayer.textStyle.fillColor}
                onChange={(e) =>
                  updatePrimaryLayer((l) => ({
                    ...l,
                    textStyle: { ...l.textStyle!, fillColor: e.target.value },
                  }))
                }
                className="w-full h-8 rounded-lg bg-transparent border border-slate-700 cursor-pointer"
              />
            </label>
          </div>

          <FontImportControl
            onFontImported={(rec) => {
              onFontImported?.(rec);
              updatePrimaryLayer((l) => ({
                ...l,
                textStyle: { ...l.textStyle!, fontFamily: rec.fontFamily },
              }));
            }}
          />

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-400">Text Size</span>
              <span className="font-mono text-slate-200">
                {activeTextLayer.textStyle.fontSize}px
              </span>
            </div>
            <input
              type="range"
              min={32}
              max={200}
              step={2}
              value={activeTextLayer.textStyle.fontSize}
              onChange={(e) =>
                updatePrimaryLayer((l) => ({
                  ...l,
                  textStyle: {
                    ...l.textStyle!,
                    fontSize: Number(e.target.value),
                  },
                }))
              }
              className="accent-cyan-400"
            />
          </label>
        </section>
      )}

      {/* 3. Animation Feel */}
      <section className="bg-[#0e131e] border border-slate-800/90 rounded-xl p-3 space-y-3">
        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-violet-400" />
          <span>3. Motion & Timing</span>
        </span>

        {/* Speed / Total Duration */}
        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-400">Total Duration</span>
            <span className="font-mono text-cyan-300">
              {spec.composition.duration.toFixed(1)}s
            </span>
          </div>
          <input
            type="range"
            min={1.5}
            max={8.0}
            step={0.1}
            value={spec.composition.duration}
            onChange={(e) => {
              const targetDur = parseFloat(e.target.value);
              const factor = targetDur / Math.max(0.5, spec.composition.duration);
              onUpdateSpec(scaleAnimationTiming(spec, factor), true);
            }}
            className="accent-cyan-400"
          />
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>Snappy</span>
            <span>Balanced</span>
            <span>Slow & Cinematic</span>
          </div>
        </label>

        {primaryAnimator && (
          <>
            {/* Animate By */}
            <div className="space-y-1">
              <span className="text-[11px] text-slate-400">Animate By</span>
              <div className="grid grid-cols-4 gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                {(
                  [
                    { id: 'character', label: 'Letters' },
                    { id: 'word', label: 'Words' },
                    { id: 'line', label: 'Lines' },
                    { id: 'whole', label: 'All' },
                  ] as Array<{ id: AnimatorTarget; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updatePrimaryLayer((l) => ({
                        ...l,
                        textAnimators: l.textAnimators.map((a, idx) =>
                          idx === 0
                            ? {
                                ...a,
                                target: opt.id,
                                properties: a.properties.map((p) => ({
                                  ...p,
                                  animationTarget: opt.id,
                                })),
                              }
                            : a
                        ),
                      }))
                    }
                    className={`py-1 rounded text-[11px] font-medium transition-colors ${
                      primaryAnimator.target === opt.id
                        ? 'bg-violet-500/25 text-violet-200 border border-violet-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Stagger */}
            <label className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Stagger Wave</span>
                <span className="font-mono text-slate-300">
                  {Math.round(primaryAnimator.stagger * 1000)} ms
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.25}
                step={0.01}
                value={primaryAnimator.stagger}
                onChange={(e) => {
                  const st = parseFloat(e.target.value);
                  updatePrimaryLayer((l) => ({
                    ...l,
                    textAnimators: l.textAnimators.map((a, idx) =>
                      idx === 0
                        ? {
                            ...a,
                            stagger: st,
                            properties: a.properties.map((p) => ({
                              ...p,
                              stagger: st,
                            })),
                          }
                        : a
                    ),
                  }));
                }}
                className="accent-violet-400"
              />
            </label>

            {/* Bounce / Overshoot */}
            <label className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Bounce / Overshoot</span>
                <span className="font-mono text-slate-300">
                  {Math.round(primaryAnimator.overshoot * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.02}
                value={primaryAnimator.overshoot}
                onChange={(e) => {
                  const ov = parseFloat(e.target.value);
                  updatePrimaryLayer((l) => ({
                    ...l,
                    textAnimators: l.textAnimators.map((a, idx) =>
                      idx === 0
                        ? {
                            ...a,
                            overshoot: ov,
                            easing:
                              ov > 0
                                ? { type: 'overshoot', overshoot: ov }
                                : { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
                            properties: a.properties.map((p) => ({
                              ...p,
                              easing:
                                ov > 0
                                  ? { type: 'overshoot', overshoot: ov }
                                  : { type: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
                            })),
                          }
                        : a
                    ),
                  }));
                }}
                className="accent-violet-400"
              />
            </label>
          </>
        )}
      </section>

      {/* 4. Background & Quick Polish */}
      <section className="bg-[#0e131e] border border-slate-800/90 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            4. Background & Effects
          </span>
          <input
            type="color"
            value={spec.composition.backgroundColor}
            onChange={(e) => setSolidBackground(e.target.value)}
            title="Custom background color"
            className="w-8 h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {BG_SWATCHES.map((sw) => (
            <button
              key={sw.color}
              type="button"
              onClick={() => setSolidBackground(sw.color)}
              title={`${sw.label} (${sw.color})`}
              className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] ${
                spec.composition.backgroundColor.toLowerCase() === sw.color &&
                !spec.composition.backgroundGradient?.enabled
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-600"
                style={{ backgroundColor: sw.color }}
              />
              <span>{sw.label}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => toggleEffect('dropShadow')}
            className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
              hasShadow
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {hasShadow ? '✓ Drop Shadow' : '+ Drop Shadow'}
          </button>
          <button
            type="button"
            onClick={() => toggleEffect('glow')}
            className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
              hasGlow
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {hasGlow ? '✓ Soft Glow' : '+ Soft Glow'}
          </button>
        </div>
      </section>

      <button
        type="button"
        onClick={onSwitchToPro}
        className="mt-auto py-2 px-3 rounded-lg bg-slate-900/90 border border-slate-800 hover:border-slate-700 text-[11px] text-slate-300 hover:text-white text-center transition-colors"
      >
        Need layers, keyframes & custom curves? Switch to Pro Controls →
      </button>
    </div>
  );
};
