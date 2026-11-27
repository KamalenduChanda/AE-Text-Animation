import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LibraryEntry } from '../types/animation';
import { exportLibraryEntriesJson } from '../storage/libraryDb';

interface LibraryWorkspaceProps {
  entries: LibraryEntry[];
  onOpenSaveModal: () => void;
  onReopenEntry: (entry: LibraryEntry) => void;
  onRenameEntry: (id: string, name: string) => Promise<void>;
  onDuplicateEntry: (id: string) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onImportEntriesJson: (jsonText: string) => Promise<void>;
}

function downloadJson(filename: string, json: string): void {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const LibraryWorkspace: React.FC<LibraryWorkspaceProps> = ({
  entries,
  onOpenSaveModal,
  onReopenEntry,
  onRenameEntry,
  onDuplicateEntry,
  onDeleteEntry,
  onImportEntriesJson,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(() => {
    const cats = new Set<string>(['All']);
    entries.forEach((e) => {
      if (e.category) cats.add(e.category);
    });
    return Array.from(cats);
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (selectedCategory !== 'All' && e.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const textMatch = e.spec.layers.some((l) =>
        l.textStyle?.text.toLowerCase().includes(q)
      );
      return (
        e.name.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        textMatch
      );
    });
  }, [entries, search, selectedCategory]);

  const handleImportFile = async (file: File) => {
    setImportError(null);
    try {
      const txt = await file.text();
      await onImportEntriesJson(txt);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 p-3 overflow-hidden">
      {/* Header Toolbar */}
      <div className="bg-[#0d111a] border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Personal Animation Library ({entries.length})
          </h2>
          <p className="text-[11px] text-slate-400">
            Saved locally with full canonical specs, JSX, AE expressions, thumbnails, reference metadata, and chat history. Works 100% offline without Gemini.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search saved animations..."
              className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500 w-48 sm:w-56"
            />
          </div>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>

          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() =>
              downloadJson(
                'motioncraft-library-bundle.json',
                exportLibraryEntriesJson(entries)
              )
            }
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export All</span>
          </button>

          <button
            type="button"
            onClick={onOpenSaveModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Save Current Animation</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
              selectedCategory === cat
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-medium'
                : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {importError && (
        <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 shrink-0">
          {importError}
        </div>
      )}

      {/* Grid of Saved Animations */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="bg-[#0b0f18] border border-dashed border-slate-800 rounded-xl p-12 text-center space-y-2">
            <p className="text-sm text-slate-300 font-medium">
              {entries.length === 0
                ? 'Your Personal Animation Library is empty.'
                : 'No animations match your current search/category.'}
            </p>
            <p className="text-xs text-slate-500">
              Save any preset, manual keyframe edit, chat-modified sequence, or Gemini video recreation here for instant offline reuse and export.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pb-4">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="bg-[#0b0f18] border border-slate-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-black relative border-b border-slate-800 overflow-hidden">
                  {entry.previewThumbnail ? (
                    <img
                      src={entry.previewThumbnail}
                      alt={entry.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                      {entry.spec.composition.name}
                    </div>
                  )}
                  <div className="absolute top-2 left-2 flex gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-slate-950/85 border border-slate-700 text-[10px] text-cyan-300 font-medium">
                      {entry.category}
                    </span>
                    {entry.referenceMetadata && (
                      <span className="px-2 py-0.5 rounded bg-violet-950/85 border border-violet-500/40 text-[10px] text-violet-200">
                        Video Ref
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-3 flex-1 flex flex-col gap-2">
                  {renamingId === entry.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void onRenameEntry(entry.id, renameDraft).then(() =>
                          setRenamingId(null)
                        );
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        className="flex-1 bg-slate-950 border border-cyan-500 rounded px-2 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 rounded bg-cyan-500 text-slate-950 font-semibold text-xs"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-100 truncate">
                        {entry.name}
                      </h3>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {entry.spec.composition.duration}s •{' '}
                        {entry.spec.layers.length}L
                      </span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400 line-clamp-2 min-h-[2rem]">
                    {entry.description ||
                      `Origin: ${entry.spec.source} • ${entry.expressionsSnapshot.length} AE expressions & runnable JSX included.`}
                  </p>

                  <div className="text-[10px] text-slate-500 flex items-center gap-2">
                    <span>Chat mods: {entry.chatHistory.length}</span>
                    <span>•</span>
                    <span>
                      Saved {new Date(entry.updatedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="pt-2 mt-auto border-t border-slate-800/80 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => onReopenEntry(entry)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/25 text-xs font-medium"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Open in Editor</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(entry.id);
                          setRenameDraft(entry.name);
                        }}
                        title="Rename"
                        className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDuplicateEntry(entry.id)}
                        title="Duplicate"
                        className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadJson(
                            `${entry.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.library.json`,
                            exportLibraryEntriesJson([entry])
                          )
                        }
                        title="Export entry JSON"
                        className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteEntry(entry.id)}
                        title="Delete"
                        className="p-1.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
