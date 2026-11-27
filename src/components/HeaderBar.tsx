import React from 'react';
import {
  BookmarkPlus,
  Film,
  KeyRound,
  Layers,
  Library,
  MessageSquare,
  Redo2,
  Share2,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import type {
  PreviewFpsTarget,
  PreviewQuality,
  PreviewSettings,
  ProjectVersion,
} from '../types/animation';

export type WorkspaceTab = 'studio' | 'recreate' | 'export' | 'library';

interface HeaderBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  projectName: string;
  onRenameProject: (name: string) => void;
  versions: ProjectVersion[];
  onSwitchVersion: (versionId: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  previewSettings: PreviewSettings;
  onChangePreviewSettings: (next: PreviewSettings) => void;
  fpsBadgeRef: React.RefObject<HTMLSpanElement | null>;
  offscreenBadgeRef: React.RefObject<HTMLSpanElement | null>;
  chatOpen: boolean;
  onToggleChat: () => void;
  onOpenPresets: () => void;
  onOpenPromptGen: () => void;
  onOpenSaveLibrary: () => void;
  onOpenApiSettings: () => void;
  hasGeminiConfigured: boolean;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onTabChange,
  projectName,
  onRenameProject,
  versions,
  onSwitchVersion,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  previewSettings,
  onChangePreviewSettings,
  fpsBadgeRef,
  offscreenBadgeRef,
  chatOpen,
  onToggleChat,
  onOpenPresets,
  onOpenPromptGen,
  onOpenSaveLibrary,
  onOpenApiSettings,
  hasGeminiConfigured,
}) => {
  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: 'studio', label: 'Studio', icon: <Layers className="w-3.5 h-3.5" /> },
    {
      id: 'recreate',
      label: 'Recreate Animation',
      icon: <Film className="w-3.5 h-3.5" />,
    },
    { id: 'export', label: 'Export', icon: <Share2 className="w-3.5 h-3.5" /> },
    { id: 'library', label: 'Library', icon: <Library className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="min-h-14 border-b border-slate-800/90 bg-[#0d1018] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 select-none flex-wrap xl:flex-nowrap">
      {/* Left: Brand + Project + Undo/Redo */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-slate-800 shrink-0">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center text-slate-950 font-black text-xs shadow-sm">
            MC
          </div>
          <div className="hidden 2xl:block leading-tight whitespace-nowrap">
            <div className="text-xs font-semibold text-slate-100 tracking-tight">
              MotionCraft Studio
            </div>
            <div className="text-[10px] text-slate-400">
              Canonical Engine + AE Export
            </div>
          </div>
        </div>

        <input
          value={projectName}
          onChange={(e) => onRenameProject(e.target.value)}
          aria-label="Project Name"
          className="bg-slate-900/70 border border-slate-800 hover:border-slate-700 focus:border-cyan-500 rounded px-2 py-1 text-xs font-medium text-slate-100 w-32 sm:w-40 truncate outline-none"
        />

        {versions.length > 0 && (
          <select
            aria-label="Project Versions"
            onChange={(e) => {
              if (e.target.value) onSwitchVersion(e.target.value);
            }}
            value=""
            className="hidden lg:block bg-slate-900/70 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300 outline-none max-w-28 whitespace-nowrap"
            title="Switch to a saved version snapshot"
          >
            <option value="">Versions ({versions.length})</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}

        <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={`Undo (${undoCount})`}
            className="p-1.5 rounded bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={`Redo (${redoCount})`}
            className="p-1.5 rounded bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-35 disabled:pointer-events-none"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center: Primary Workspaces */}
      <nav className="flex items-center bg-slate-950/80 border border-slate-800/90 rounded-lg p-0.5 gap-0.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-inner'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 border border-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Performance HUD + Creation & Assistant Triggers */}
      <div className="flex items-center gap-1.5">
        {/* Live FPS & Preview Quality HUD */}
        <div
          className="hidden md:flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-md px-2 py-1 text-[11px]"
          title="Actual measured browser preview FPS (hardware and display refresh rate dependent; never guaranteed)"
        >
          <span
            ref={fpsBadgeRef}
            className="font-mono font-semibold text-emerald-400 min-w-[58px]"
          >
            0.0 FPS
          </span>
          <span
            ref={offscreenBadgeRef}
            className="hidden 2xl:inline-block text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800"
          >
            OffscreenCanvas
          </span>
          <select
            aria-label="Preview FPS Target"
            value={previewSettings.fpsTarget}
            onChange={(e) =>
              onChangePreviewSettings({
                ...previewSettings,
                fpsTarget: e.target.value as PreviewFpsTarget,
              })
            }
            className="bg-slate-900 border border-slate-700/80 rounded px-1.5 py-0.5 text-[10px] text-slate-200 outline-none"
            title="Select 30, 60, or Adaptive preview target (display/hardware dependent)"
          >
            <option value="adaptive">Adaptive</option>
            <option value="60">60 FPS</option>
            <option value="30">30 FPS</option>
          </select>
          <select
            aria-label="Preview Quality"
            value={previewSettings.quality}
            onChange={(e) =>
              onChangePreviewSettings({
                ...previewSettings,
                quality: e.target.value as PreviewQuality,
              })
            }
            className="bg-slate-900 border border-slate-700/80 rounded px-1.5 py-0.5 text-[10px] text-slate-200 outline-none"
            title="Preview resolution quality (separate from Export Composition resolution)"
          >
            <option value="low">Low Res</option>
            <option value="medium">Med Res</option>
            <option value="high">High Res</option>
          </select>
        </div>

        <button
          type="button"
          onClick={onOpenPresets}
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 whitespace-nowrap"
          title="Load a built-in canonical animation preset"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden xl:inline">Presets</span>
        </button>

        <button
          type="button"
          onClick={onOpenPromptGen}
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 whitespace-nowrap"
          title="Generate a canonical animation from an AI text prompt"
        >
          <Wand2 className="w-3.5 h-3.5 text-violet-400" />
          <span className="hidden xl:inline">AI Prompt</span>
        </button>

        <button
          type="button"
          onClick={onOpenSaveLibrary}
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 whitespace-nowrap"
          title="Save current animation to Personal Animation Library"
        >
          <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden xl:inline">Save</span>
        </button>

        <button
          type="button"
          onClick={onOpenApiSettings}
          className={`flex items-center gap-1 px-2 py-1.5 rounded border text-xs whitespace-nowrap ${
            hasGeminiConfigured
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
          }`}
          title="Configure Gemini API Key & Model"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">
            {hasGeminiConfigured ? 'Gemini Ready' : 'API Key'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleChat}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium whitespace-nowrap ${
            chatOpen
              ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
              : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
          }`}
          title="Toggle AI Motion Graphics Chat Assistant"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Assistant</span>
        </button>
      </div>
    </header>
  );
};
