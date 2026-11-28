import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  Film,
  HardDrive,
  KeyRound,
  Layers,
  Library,
  MessageSquare,
  Redo2,
  Settings2,
  Share2,
  Sparkles,
  Undo2,
  WifiOff,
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
  onOpenSaveLibrary,
  onOpenApiSettings,
  hasGeminiConfigured,
}) => {
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const isFileProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'file:';
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncOnline = () =>
      setIsOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  useEffect(() => {
    if (!settingsMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setSettingsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [settingsMenuOpen]);

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: 'studio', label: 'Studio', icon: <Layers className="w-3.5 h-3.5" /> },
    {
      id: 'recreate',
      label: 'Recreate from Video',
      icon: <Film className="w-3.5 h-3.5" />,
    },
    { id: 'export', label: 'Export to AE', icon: <Share2 className="w-3.5 h-3.5" /> },
    { id: 'library', label: 'Saved', icon: <Library className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="min-h-13 border-b border-slate-800/90 bg-[#0d1018] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 select-none flex-wrap lg:flex-nowrap relative z-30">
      {/* Left: Brand + Project + Undo/Redo */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-slate-800 shrink-0">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center text-slate-950 font-black text-xs shadow-sm">
            MC
          </div>
          <span className="hidden xl:inline text-xs font-semibold text-slate-100 whitespace-nowrap">
            MotionCraft
          </span>
        </div>

        <input
          value={projectName}
          onChange={(e) => onRenameProject(e.target.value)}
          aria-label="Project Name"
          className="bg-slate-900/60 border border-slate-800 hover:border-slate-700 focus:border-cyan-500 rounded px-2 py-1 text-xs font-medium text-slate-100 w-32 sm:w-40 truncate outline-none"
        />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={`Undo (${undoCount})`}
            className="p-1.5 rounded bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={`Redo (${redoCount})`}
            className="p-1.5 rounded bg-slate-900/80 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-35"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center: Clean Primary Navigation */}
      <nav className="flex items-center bg-slate-950/80 border border-slate-800/90 rounded-lg p-0.5 gap-0.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 border border-transparent'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Clean Actions + Settings Popover */}
      <div className="flex items-center gap-1.5" ref={menuRef}>
        <button
          type="button"
          onClick={onOpenPresets}
          className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>Presets</span>
        </button>

        <button
          type="button"
          onClick={onOpenSaveLibrary}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs text-slate-200 whitespace-nowrap"
        >
          <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" />
          <span>Save</span>
        </button>

        {isFileProtocol || isOffline ? (
          <span
            className="hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-medium text-emerald-300 whitespace-nowrap"
            title="Running 100% locally & offline — animations, 102 styles, custom fonts, Stock Video & AE exports work without internet"
          >
            {isFileProtocol ? (
              <HardDrive className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            <span>Offline Mode</span>
          </span>
        ) : (
          <a
            href="./MotionCraft-Studio-Offline.html"
            download="MotionCraft-Studio-Offline.html"
            className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-xs text-emerald-200 whitespace-nowrap"
            title="Download single-file portable HTML to double-click and run offline on any PC"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Offline App</span>
          </a>
        )}

        {/* Compact Live FPS + Preview/API Settings Trigger */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setSettingsMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-xs whitespace-nowrap"
            title="Preview Quality, FPS Target, Versions & API Key"
          >
            <span
              ref={fpsBadgeRef}
              className="font-mono text-[11px] font-semibold text-emerald-400"
            >
              0.0 FPS
            </span>
            <Settings2 className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {settingsMenuOpen && (
            <div className="absolute right-0 mt-2 w-72 rounded-xl bg-[#0e131e] border border-slate-700/90 shadow-2xl p-3 space-y-3 text-xs z-50">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-semibold text-slate-200">
                  Preview & Studio Settings
                </span>
                <span
                  ref={offscreenBadgeRef}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-slate-800"
                >
                  OffscreenCanvas
                </span>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-400">
                  Preview FPS Target (Hardware/Display Limited)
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
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="adaptive">Adaptive (60–120+ Hz Display)</option>
                  <option value="60">60 FPS Cap</option>
                  <option value="30">30 FPS Cap</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-400">
                  Preview Resolution Quality
                </span>
                <select
                  aria-label="Preview Quality"
                  value={previewSettings.quality}
                  onChange={(e) =>
                    onChangePreviewSettings({
                      ...previewSettings,
                      quality: e.target.value as PreviewQuality,
                    })
                  }
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="low">Low (Fastest)</option>
                  <option value="medium">Medium</option>
                  <option value="high">High (Sharpest)</option>
                </select>
              </label>

              <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                <span className="text-[11px] text-slate-300">
                  Use OffscreenCanvas Acceleration
                </span>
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
              </label>

              {versions.length > 0 && (
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-slate-400">
                    Saved Versions ({versions.length})
                  </span>
                  <select
                    aria-label="Project Versions"
                    onChange={(e) => {
                      if (e.target.value) {
                        onSwitchVersion(e.target.value);
                        setSettingsMenuOpen(false);
                      }
                    }}
                    value=""
                    className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="">Switch to version...</option>
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                onClick={() => {
                  setSettingsMenuOpen(false);
                  onOpenApiSettings();
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs ${
                  hasGeminiConfigured
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Gemini API &amp; Security</span>
                </span>
                <span className="text-[10px] font-semibold">
                  {hasGeminiConfigured ? 'Ready' : 'Setup'}
                </span>
              </button>

              {!isFileProtocol && (
                <a
                  href="./MotionCraft-Studio-Offline.html"
                  download="MotionCraft-Studio-Offline.html"
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs"
                >
                  <span className="flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Download Offline Portable App</span>
                  </span>
                  <span className="text-[10px] font-mono">.html</span>
                </a>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleChat}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
            chatOpen
              ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
              : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-700'
          }`}
          title="Open AI Motion Helper"
        >
          <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
          <span>AI Helper</span>
        </button>
      </div>
    </header>
  );
};
