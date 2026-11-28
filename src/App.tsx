import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnimationSpec,
  ChatMessage,
  LibraryEntry,
  PreviewSettings,
  ProjectState,
  ProjectVersion,
  ReferenceVideoMetadata,
} from './types/animation';
import {
  createDefaultProjectState,
  pushHistory,
  redoSpec,
  undoSpec,
  type HistoryStack,
} from './engine/specMutations';
import { cloneSpec } from './engine/presets';
import {
  loadActiveProject,
  loadGeminiSettings,
  loadPreviewSettings,
  saveActiveProject,
  saveGeminiSettings,
  savePreviewSettings,
  type GeminiClientSettings,
} from './storage/projectStorage';
import {
  createLibraryEntryFromProject,
  deleteLibraryEntry,
  duplicateLibraryEntry,
  listLibraryEntries,
  parseImportedLibraryEntries,
  renameLibraryEntry,
  saveLibraryEntry,
} from './storage/libraryDb';
import { getGeminiServerStatus } from './services/geminiClient';
import {
  restoreSavedCustomFonts,
  type CustomFontRecord,
} from './storage/fontStorage';
import {
  loadFavoriteStyleIds,
  toggleFavoriteStyleId,
} from './storage/favoriteStorage';
import { HeaderBar, type WorkspaceTab } from './components/HeaderBar';
import { StudioWorkspace } from './components/StudioWorkspace';
import {
  RecreateWorkspace,
  type RecreateSessionState,
} from './components/RecreateWorkspace';
import { ExportWorkspace } from './components/ExportWorkspace';
import { LibraryWorkspace } from './components/LibraryWorkspace';
import { ChatAssistant } from './components/ChatAssistant';
import {
  ApiSettingsModal,
  PresetsModal,
  PromptGeneratorModal,
  SaveLibraryModal,
} from './components/Modals';

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export const App: React.FC = () => {
  const [project, setProject] = useState<ProjectState>(
    () => loadActiveProject() ?? createDefaultProjectState()
  );
  const [history, setHistory] = useState<HistoryStack>({ past: [], future: [] });
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [chatOpen, setChatOpen] = useState(false);

  const [previewSettings, setPreviewSettings] = useState<PreviewSettings>(() =>
    loadPreviewSettings()
  );
  const [geminiSettings, setGeminiSettings] = useState<GeminiClientSettings>(() =>
    loadGeminiSettings()
  );
  const [serverKeyConfigured, setServerKeyConfigured] = useState(false);
  const [accessTokenRequired, setAccessTokenRequired] = useState(false);
  const [backendAvailable, setBackendAvailable] = useState(true);

  const [recreateSession, setRecreateSession] = useState<RecreateSessionState>({
    file: null,
    videoUrl: null,
    frames: [],
  });

  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    loadFavoriteStyleIds()
  );
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [promptGenOpen, setPromptGenOpen] = useState(false);
  const [saveLibOpen, setSaveLibOpen] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [replayToken, setReplayToken] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Refs updated directly by PreviewEngine at 60-120fps without React re-renders
  const headerFpsRef = useRef<HTMLSpanElement | null>(null);
  const headerOffscreenRef = useRef<HTMLSpanElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  useEffect(() => {
    saveActiveProject(project);
  }, [project]);

  useEffect(() => {
    savePreviewSettings(previewSettings);
  }, [previewSettings]);

  useEffect(() => {
    void listLibraryEntries().then(setLibraryEntries);
    void restoreSavedCustomFonts().then(setCustomFonts);
    void getGeminiServerStatus()
      .then((res) => {
        setServerKeyConfigured(res.serverKeyConfigured);
        setAccessTokenRequired(res.accessTokenRequired);
        setBackendAvailable(res.backendAvailable);
      })
      .catch(() => {
        setServerKeyConfigured(false);
        setAccessTokenRequired(false);
        setBackendAvailable(false);
      });
  }, []);

  const handleFontImported = useCallback(
    (rec: CustomFontRecord) => {
      setCustomFonts((prev) => [
        rec,
        ...prev.filter((f) => f.fontFamily.toLowerCase() !== rec.fontFamily.toLowerCase()),
      ]);
      showToast(`Imported font "${rec.fontFamily}"`);
    },
    [showToast]
  );

  const updateSpec = useCallback(
    (nextSpec: AnimationSpec, recordHistory = true) => {
      setProject((prev) => {
        if (recordHistory) {
          setHistory((h) => pushHistory(h, prev.spec));
        }
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          spec: nextSpec,
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setProject((prev) => {
      const res = undoSpec(history, prev.spec);
      if (!res) return prev;
      setHistory(res.history);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        spec: res.spec,
      };
    });
  }, [history]);

  const handleRedo = useCallback(() => {
    setProject((prev) => {
      const res = redoSpec(history, prev.spec);
      if (!res) return prev;
      setHistory(res.history);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        spec: res.spec,
      };
    });
  }, [history]);

  // Keyboard Undo / Redo shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleApplyPresetOrPrompt = (nextSpec: AnimationSpec, label: string) => {
    setProject((prev) => {
      setHistory((h) => pushHistory(h, prev.spec));
      const now = new Date().toISOString();
      const ver: ProjectVersion = {
        id: uid('ver'),
        name: `${label} (${prev.versions.length + 1})`,
        createdAt: now,
        source: nextSpec.source,
        spec: cloneSpec(nextSpec),
      };
      return {
        ...prev,
        name: label,
        updatedAt: now,
        spec: nextSpec,
        selectedLayerId: nextSpec.layers[nextSpec.layers.length - 1]?.id ?? null,
        versions: [...prev.versions, ver],
      };
    });
    setActiveTab('studio');
    setReplayToken((n) => n + 1);
    showToast(`Loaded "${label}" into Studio`);
  };

  const handleToggleFavoriteStyle = (styleId: string) => {
    setFavoriteIds((prev) => {
      const next = toggleFavoriteStyleId(prev, styleId);
      showToast(
        next.includes(styleId)
          ? 'Added style to Favorites'
          : 'Removed style from Favorites'
      );
      return next;
    });
  };

  const handleApplyReconstructed = (
    nextSpec: AnimationSpec,
    meta: ReferenceVideoMetadata
  ) => {
    setProject((prev) => {
      setHistory((h) => pushHistory(h, prev.spec));
      const now = new Date().toISOString();
      const ver: ProjectVersion = {
        id: uid('ver'),
        name: `Video Recreation (${meta.fileName})`,
        createdAt: now,
        source: 'ai-video-recreation',
        spec: cloneSpec(nextSpec),
      };
      return {
        ...prev,
        name: nextSpec.composition.name,
        updatedAt: now,
        spec: nextSpec,
        selectedLayerId: nextSpec.layers[0]?.id ?? null,
        referenceMetadata: meta,
        versions: [...prev.versions, ver],
      };
    });
    showToast('AI Video Recreation reconstructed into canonical engine');
  };

  const handleSaveToLibrary = async (meta: {
    name: string;
    category: string;
    description: string;
  }) => {
    const entry = createLibraryEntryFromProject(project, meta);
    await saveLibraryEntry(entry);
    setLibraryEntries(await listLibraryEntries());
    showToast(`Saved "${entry.name}" to Personal Library`);
  };

  const handleReopenFromLibrary = (entry: LibraryEntry) => {
    const now = new Date().toISOString();
    const specCopy = cloneSpec(entry.spec);
    setProject((prev) => {
      setHistory((h) => pushHistory(h, prev.spec));
      return {
        id: uid('proj'),
        name: entry.name,
        createdAt: entry.createdAt,
        updatedAt: now,
        spec: specCopy,
        selectedLayerId: specCopy.layers[0]?.id ?? null,
        referenceMetadata: entry.referenceMetadata,
        versions: [
          {
            id: uid('ver'),
            name: `Loaded: ${entry.name}`,
            createdAt: now,
            source: specCopy.source,
            spec: cloneSpec(specCopy),
          },
        ],
        chatHistory: [...(entry.chatHistory ?? [])],
      };
    });
    setActiveTab('studio');
    showToast(`Opened "${entry.name}" in Studio`);
  };

  const hasGeminiConfigured =
    Boolean(geminiSettings.apiKey.trim()) || serverKeyConfigured;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b10] text-slate-100 overflow-hidden">
      <HeaderBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        projectName={project.name}
        onRenameProject={(name) =>
          setProject((prev) => ({
            ...prev,
            name,
            updatedAt: new Date().toISOString(),
          }))
        }
        versions={project.versions}
        onSwitchVersion={(verId) => {
          const found = project.versions.find((v) => v.id === verId);
          if (!found) return;
          updateSpec(cloneSpec(found.spec), true);
          showToast(`Switched to version "${found.name}"`);
        }}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        undoCount={history.past.length}
        redoCount={history.future.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        previewSettings={previewSettings}
        onChangePreviewSettings={setPreviewSettings}
        fpsBadgeRef={headerFpsRef}
        offscreenBadgeRef={headerOffscreenRef}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        onOpenPresets={() => setPresetsOpen(true)}
        onOpenPromptGen={() => setPromptGenOpen(true)}
        onOpenSaveLibrary={() => setSaveLibOpen(true)}
        onOpenApiSettings={() => setApiSettingsOpen(true)}
        hasGeminiConfigured={hasGeminiConfigured}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Main Active Workspace */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'studio' && (
            <StudioWorkspace
              spec={project.spec}
              selectedLayerId={project.selectedLayerId}
              onSelectLayer={(id) =>
                setProject((prev) => ({ ...prev, selectedLayerId: id }))
              }
              onUpdateSpec={updateSpec}
              previewSettings={previewSettings}
              headerFpsRef={headerFpsRef}
              headerOffscreenRef={headerOffscreenRef}
              onOpenPresets={() => setPresetsOpen(true)}
              onOpenPromptGen={() => setPromptGenOpen(true)}
              replayToken={replayToken}
              savedPresets={libraryEntries}
              favoriteIds={favoriteIds}
              onToggleFavorite={handleToggleFavoriteStyle}
              customFonts={customFonts}
              onFontImported={handleFontImported}
            />
          )}

          {activeTab === 'recreate' && (
            <RecreateWorkspace
              session={recreateSession}
              onSetSession={setRecreateSession}
              referenceMeta={project.referenceMetadata}
              onUpdateReferenceMeta={(meta) =>
                setProject((prev) => ({ ...prev, referenceMetadata: meta }))
              }
              spec={project.spec}
              selectedLayerId={project.selectedLayerId}
              onSelectLayer={(id) =>
                setProject((prev) => ({ ...prev, selectedLayerId: id }))
              }
              onApplyReconstructedSpec={handleApplyReconstructed}
              onUpdateSpec={updateSpec}
              previewSettings={previewSettings}
              onOpenStudio={() => setActiveTab('studio')}
              onSavePreset={() => setSaveLibOpen(true)}
              customFonts={customFonts}
              onFontImported={handleFontImported}
            />
          )}

          {activeTab === 'export' && (
            <ExportWorkspace
              project={project}
              onImportProjectBackup={(restored) => {
                setHistory((h) => pushHistory(h, project.spec));
                setProject(restored);
                setActiveTab('studio');
                showToast(`Imported backup "${restored.name}"`);
              }}
            />
          )}

          {activeTab === 'library' && (
            <LibraryWorkspace
              entries={libraryEntries}
              onOpenSaveModal={() => setSaveLibOpen(true)}
              onReopenEntry={handleReopenFromLibrary}
              onRenameEntry={async (id, name) => {
                await renameLibraryEntry(id, name);
                setLibraryEntries(await listLibraryEntries());
              }}
              onDuplicateEntry={async (id) => {
                await duplicateLibraryEntry(id);
                setLibraryEntries(await listLibraryEntries());
                showToast('Duplicated library animation');
              }}
              onDeleteEntry={async (id) => {
                await deleteLibraryEntry(id);
                setLibraryEntries(await listLibraryEntries());
                showToast('Deleted library entry');
              }}
              onImportEntriesJson={async (jsonText) => {
                const imported = parseImportedLibraryEntries(jsonText);
                for (const item of imported) {
                  await saveLibraryEntry(item);
                }
                setLibraryEntries(await listLibraryEntries());
                showToast(`Imported ${imported.length} library animation(s)`);
              }}
            />
          )}
        </div>

        {/* Persistent Connected AI Motion Graphics Chat Assistant */}
        {chatOpen && (
          <ChatAssistant
            project={project}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onAppendChatMessage={(msg: ChatMessage) =>
              setProject((prev) => ({
                ...prev,
                chatHistory: [...prev.chatHistory, msg],
              }))
            }
            onUpdateChatMessageStatus={(msgId, status) =>
              setProject((prev) => ({
                ...prev,
                chatHistory: prev.chatHistory.map((m) =>
                  m.id === msgId ? { ...m, changeStatus: status } : m
                ),
              }))
            }
            onClearChatHistory={() =>
              setProject((prev) => ({ ...prev, chatHistory: [] }))
            }
            onApplySpecChange={(nextSpec) => {
              updateSpec(nextSpec, true);
              showToast('Assistant updated animation specification');
            }}
            onCreateNewVersion={(nextSpec, versionName) => {
              setProject((prev) => {
                setHistory((h) => pushHistory(h, prev.spec));
                const now = new Date().toISOString();
                const ver: ProjectVersion = {
                  id: uid('ver'),
                  name: versionName,
                  createdAt: now,
                  source: 'chat-assistant',
                  spec: cloneSpec(nextSpec),
                };
                return {
                  ...prev,
                  updatedAt: now,
                  spec: nextSpec,
                  selectedLayerId:
                    nextSpec.layers[0]?.id ?? prev.selectedLayerId,
                  versions: [...prev.versions, ver],
                };
              });
              showToast(`Created new version "${versionName}"`);
            }}
            onOpenApiSettings={() => setApiSettingsOpen(true)}
            onClose={() => setChatOpen(false)}
          />
        )}
      </div>

      {/* Modals */}
      <PresetsModal
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        onSelectPreset={handleApplyPresetOrPrompt}
        savedEntries={libraryEntries}
        favoriteIds={favoriteIds}
        onToggleFavorite={handleToggleFavoriteStyle}
      />

      <PromptGeneratorModal
        open={promptGenOpen}
        onClose={() => setPromptGenOpen(false)}
        currentComp={project.spec.composition}
        onGenerated={handleApplyPresetOrPrompt}
      />

      <SaveLibraryModal
        open={saveLibOpen}
        defaultName={
          activeTab === 'recreate' && project.referenceMetadata?.fileName
            ? `Video Preset - ${project.referenceMetadata.fileName.replace(/\.[^.]+$/, '')}`
            : project.name
        }
        defaultCategory={
          activeTab === 'recreate' || project.spec.source === 'ai-video-recreation'
            ? 'Video Recreations'
            : 'Kinetic Typography'
        }
        onClose={() => setSaveLibOpen(false)}
        onSave={(meta) => void handleSaveToLibrary(meta)}
      />

      <ApiSettingsModal
        open={apiSettingsOpen}
        settings={geminiSettings}
        serverKeyConfigured={serverKeyConfigured}
        accessTokenRequired={accessTokenRequired}
        backendAvailable={backendAvailable}
        onClose={() => setApiSettingsOpen(false)}
        onSave={(next) => {
          setGeminiSettings(next);
          saveGeminiSettings(next);
          void getGeminiServerStatus().then((res) => {
            setServerKeyConfigured(res.serverKeyConfigured);
            setAccessTokenRequired(res.accessTokenRequired);
            setBackendAvailable(res.backendAvailable);
          });
          showToast('Saved Gemini API settings');
        }}
      />

      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-900 border border-cyan-500/40 text-xs font-medium text-cyan-200 shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
