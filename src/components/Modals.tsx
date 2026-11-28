import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyRound,
  Loader2,
  Play,
  Search,
  Sparkles,
  Star,
  Wand2,
  X,
} from 'lucide-react';
import type { AnimationSpec, LibraryEntry } from '../types/animation';
import {
  ALL_STYLE_PRESETS,
  BUILT_IN_PRESETS,
  STYLE_CATEGORIES,
  cloneSpec,
} from '../engine/presets';
import { renderSpecToCanvas } from '../engine/canvasRenderer';
import { RenderResourceCache } from '../engine/resourceCache';
import { generateSpecFromPrompt } from '../services/geminiClient';
import type { GeminiClientSettings } from '../storage/projectStorage';

const StyleMiniPreviewCanvas: React.FC<{ spec: AnimationSpec }> = ({ spec }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<RenderResourceCache | null>(null);

  useEffect(() => () => {
    cacheRef.current?.clear();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!cacheRef.current) cacheRef.current = new RenderResourceCache();
    const cache = cacheRef.current;
    let rafId = 0;
    let lastDraw = 0;
    const startMs = performance.now();
    const duration = Math.max(0.5, spec.composition.duration);

    const tick = (now: number) => {
      if (now - lastDraw >= 32) {
        lastDraw = now;
        const t = ((now - startMs) / 1000) % duration;
        renderSpecToCanvas(
          canvas,
          spec,
          t,
          { renderWidth: 320, renderHeight: 180, useOffscreenCanvas: false },
          cache
        );
      }
      rafId = requestAnimationFrame(tick);
    };

    renderSpecToCanvas(
      canvas,
      spec,
      Math.min(0.8, duration * 0.45),
      { renderWidth: 320, renderHeight: 180, useOffscreenCanvas: false },
      cache
    );
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [spec]);

  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={180}
      className="w-44 sm:w-52 aspect-video rounded-lg border border-slate-700 bg-black shrink-0"
    />
  );
};

export const PresetsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSelectPreset: (spec: AnimationSpec, name: string) => void;
  savedEntries?: LibraryEntry[];
  favoriteIds?: string[];
  onToggleFavorite?: (styleId: string) => void;
}> = ({
  open,
  onClose,
  onSelectPreset,
  savedEntries = [],
  favoriteIds = [],
  onToggleFavorite,
}) => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [previewId, setPreviewId] = useState<string | null>(null);

  const combinedList = useMemo(
    () => [
      ...savedEntries.map((entry) => ({
        id: `saved-${entry.id}`,
        name: entry.name,
        category: 'My Saved Presets',
        description:
          entry.description ||
          `Saved custom preset (${entry.category})`,
        spec: entry.spec,
      })),
      ...ALL_STYLE_PRESETS,
      ...BUILT_IN_PRESETS.map((p) => ({
        ...p,
        category: 'Featured Classics',
      })),
    ],
    [savedEntries]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return combinedList.filter((item) => {
      const catOk =
        selectedCategory === 'ALL'
          ? true
          : selectedCategory === 'FAVORITES'
            ? favoriteIds.includes(item.id)
            : item.category === selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [combinedList, query, selectedCategory, favoriteIds]);

  const previewTarget = useMemo(() => {
    if (previewId) {
      const found = combinedList.find((item) => item.id === previewId);
      if (found) return found;
    }
    return filtered[0] ?? combinedList[0];
  }, [previewId, combinedList, filtered]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0d111a] border border-slate-800 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[86vh]">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              102 Modern Text Animation Styles ({filtered.length} shown)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-800/80 space-y-2 shrink-0 bg-slate-950/60">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 102 styles (e.g. glitch, karaoke, 3D, neon, typewriter, liquid)..."
              className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500/60 outline-none rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedCategory === 'ALL'
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/45'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              All ({combinedList.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('FAVORITES')}
              className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedCategory === 'FAVORITES'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                  : 'bg-slate-900 text-amber-300 border-amber-500/30 hover:text-amber-200'
              }`}
            >
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span>Favorites ({favoriteIds.length})</span>
            </button>
            {savedEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCategory('My Saved Presets')}
                className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  selectedCategory === 'My Saved Presets'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/45'
                    : 'bg-slate-900 text-emerald-300 border-emerald-500/30 hover:text-emerald-200'
                }`}
              >
                My Saved Presets ({savedEntries.length})
              </button>
            )}
            {STYLE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  selectedCategory === cat
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/45'
                    : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedCategory('Featured Classics')}
              className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedCategory === 'Featured Classics'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/45'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              Featured Classics (4)
            </button>
          </div>
        </div>

        {previewTarget && (
          <div className="px-4 py-2.5 border-b border-slate-800/80 bg-[#080b12] flex flex-col sm:flex-row items-center gap-3 shrink-0">
            <StyleMiniPreviewCanvas spec={previewTarget.spec} />
            <div className="flex-1 min-w-0 space-y-1 text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-2">
                <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                  Live Preview (Hover cards below)
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {previewTarget.spec.composition.duration}s
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-100 truncate">
                {previewTarget.name}
              </div>
              <p className="text-[11px] text-slate-400 line-clamp-2">
                {previewTarget.description}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onToggleFavorite && (
                <button
                  type="button"
                  aria-label="Favorite previewed style"
                  onClick={() => onToggleFavorite(previewTarget.id)}
                  className={`p-1.5 rounded-lg border transition-colors ${
                    favoriteIds.includes(previewTarget.id)
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-amber-300'
                  }`}
                  title={
                    favoriteIds.includes(previewTarget.id)
                      ? 'Remove from Favorites'
                      : 'Add to Favorites'
                  }
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      favoriteIds.includes(previewTarget.id) ? 'fill-amber-400' : ''
                    }`}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onSelectPreset(cloneSpec(previewTarget.spec), previewTarget.name);
                  setQuery('');
                  setSelectedCategory('ALL');
                  onClose();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Use Style</span>
              </button>
            </div>
          </div>
        )}

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 overflow-y-auto flex-1">
          {filtered.length === 0 ? (
            <div className="col-span-full py-10 text-center space-y-2">
              <p className="text-xs text-slate-400">
                {selectedCategory === 'FAVORITES' && favoriteIds.length === 0
                  ? 'No favorite styles yet. Click the star icon on any style to add it to Favorites.'
                  : `No styles match "${query}" in ${selectedCategory === 'ALL' ? 'all categories' : selectedCategory}.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedCategory('ALL');
                }}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-medium hover:bg-cyan-500/30"
              >
                Show All {combinedList.length} Styles
              </button>
            </div>
          ) : (
            filtered.map((preset) => {
              const isFav = favoriteIds.includes(preset.id);
              return (
                <div
                  key={preset.id}
                  onMouseEnter={() => setPreviewId(preset.id)}
                  onFocus={() => setPreviewId(preset.id)}
                  className={`relative bg-slate-950/90 border rounded-xl transition-colors flex flex-col justify-between ${
                    previewTarget?.id === preset.id
                      ? 'border-cyan-500/60 bg-slate-900/80'
                      : 'border-slate-800 hover:border-cyan-500/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPreset(cloneSpec(preset.spec), preset.name);
                      setQuery('');
                      setSelectedCategory('ALL');
                      onClose();
                    }}
                    className="w-full h-full text-left p-3 pr-9 space-y-1.5 flex flex-col justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100 leading-snug">
                          {preset.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                        {preset.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-1 pt-1">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-cyan-300 truncate max-w-[175px]">
                        {preset.category}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {preset.spec.composition.duration}s
                      </span>
                    </div>
                  </button>
                  {onToggleFavorite && (
                    <button
                      type="button"
                      aria-label={`Favorite ${preset.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(preset.id);
                      }}
                      className={`absolute top-2.5 right-2.5 p-1 rounded hover:bg-slate-800 transition-colors ${
                        isFav
                          ? 'text-amber-400'
                          : 'text-slate-600 hover:text-amber-300'
                      }`}
                      title={isFav ? 'Remove from Favorites' : 'Add to Favorites'}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`}
                      />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const PromptGeneratorModal: React.FC<{
  open: boolean;
  onClose: () => void;
  currentComp: AnimationSpec['composition'];
  onGenerated: (spec: AnimationSpec, promptTitle: string) => void;
}> = ({ open, onClose, currentComp, onGenerated }) => {
  const [prompt, setPrompt] = useState(
    'Bold futuristic title "NEXT GEN MOTION" entering word-by-word from below with crisp cyan glow, slight overshoot, and soft blur fade.'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const spec = await generateSpecFromPrompt(prompt, {
        width: currentComp.width,
        height: currentComp.height,
        fps: currentComp.fps,
        duration: currentComp.duration,
      });
      onGenerated(spec, prompt.slice(0, 32));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0d111a] border border-slate-800 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Generate Animation from AI Text Prompt
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <p className="text-xs text-slate-400">
            Creates a canonical, editable AnimationSpec powered by the exact same preview renderer and Universal AE Export engine.
          </p>
          <textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 focus:border-violet-500 rounded-lg p-2.5 text-xs text-slate-100 outline-none"
            placeholder="Describe text, pacing, stagger, overshoot, colors, and effects..."
          />
          {error && (
            <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs disabled:opacity-40"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{loading ? 'Generating...' : 'Generate Canonical Spec'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const SaveLibraryModal: React.FC<{
  open: boolean;
  defaultName: string;
  defaultCategory?: string;
  onClose: () => void;
  onSave: (meta: { name: string; category: string; description: string }) => void;
}> = ({
  open,
  defaultName,
  defaultCategory = 'Kinetic Typography',
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(defaultName);
  const [category, setCategory] = useState(defaultCategory);
  const [description, setDescription] = useState('');

  React.useEffect(() => {
    if (open) {
      setName(defaultName);
      setCategory(defaultCategory);
    }
  }, [open, defaultName, defaultCategory]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0d111a] border border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Save Animation Preset
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave({ name, category, description });
            setDescription('');
            onClose();
          }}
          className="p-4 space-y-3 text-xs"
        >
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Animation Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 outline-none focus:border-cyan-500"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 outline-none"
            >
              <option value="Kinetic Typography">Kinetic Typography</option>
              <option value="Video Recreations">Video Recreations</option>
              <option value="Titles">Titles</option>
              <option value="Lower Thirds">Lower Thirds</option>
              <option value="Social / Reels">Social / Reels</option>
              <option value="Custom">Custom</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Description (optional)</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes on timing, easing, or target usage..."
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
            >
              Save Animation
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const ApiSettingsModal: React.FC<{
  open: boolean;
  settings: GeminiClientSettings;
  serverKeyConfigured: boolean;
  accessTokenRequired: boolean;
  backendAvailable: boolean;
  onClose: () => void;
  onSave: (next: GeminiClientSettings) => void;
}> = ({
  open,
  settings,
  serverKeyConfigured,
  accessTokenRequired,
  backendAvailable,
  onClose,
  onSave,
}) => {
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model || 'gemini-3-flash-preview');
  const [appAccessToken, setAppAccessToken] = useState(
    settings.appAccessToken || ''
  );
  const [backendUrl, setBackendUrl] = useState(settings.backendUrl || '');

  React.useEffect(() => {
    if (open) {
      setApiKey(settings.apiKey);
      setModel(settings.model || 'gemini-3-flash-preview');
      setAppAccessToken(settings.appAccessToken || '');
      setBackendUrl(settings.backendUrl || '');
    }
  }, [open, settings]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0d111a] border border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Gemini AI & API Security Settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave({
              apiKey: apiKey.trim(),
              model: model.trim() || 'gemini-3-flash-preview',
              appAccessToken: appAccessToken.trim(),
              backendUrl: backendUrl.trim(),
            });
            onClose();
          }}
          className="p-4 space-y-3 text-xs"
        >
          <div
            className={`p-2.5 rounded-lg border text-[11px] ${
              serverKeyConfigured
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : !backendAvailable
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-slate-900 border-slate-800 text-slate-300'
            }`}
          >
            {serverKeyConfigured
              ? 'Server GEMINI_API_KEY is secured in server .env (never exposed to browser or GitHub).'
              : !backendAvailable
                ? 'Static hosting mode (GitHub Pages): Studio, Stock Video Export, Font Import, Library & AE Exports work offline. Enter your Gemini API key below (kept strictly in your own browser) to run AI directly—or enter a Render/Railway Backend API URL.'
                : 'No server GEMINI_API_KEY in .env. Paste your Gemini API key below (kept in local browser settings only, never exported in JSON backups or Git).'}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Gemini API Key</span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={serverKeyConfigured ? 'Optional override...' : 'AIza...'}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-cyan-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">
              App Access Token {accessTokenRequired ? '(Required by server)' : '(Optional)'}
            </span>
            <input
              type="password"
              value={appAccessToken}
              onChange={(e) => setAppAccessToken(e.target.value)}
              placeholder="Matches server APP_ACCESS_TOKEN if configured"
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-cyan-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">
              Backend API URL (Optional — for GitHub Pages connecting to Render/Railway)
            </span>
            <input
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              placeholder="Leave blank on localhost or full-stack host"
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono text-slate-100 outline-none focus:border-cyan-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Gemini Model</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100 outline-none"
            >
              <option value="gemini-3-flash-preview">gemini-3-flash-preview (Recommended)</option>
              <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Fast)</option>
              <option value="gemini-3.8-flash">gemini-3.8-flash</option>
              <option value="gemini-3.1-pro-preview">gemini-3.1-pro-preview (Higher reasoning)</option>
            </select>
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
