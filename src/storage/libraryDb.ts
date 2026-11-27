import type {
  LibraryEntry,
  ProjectState,
} from '../types/animation';
import { generateAllExpressions } from '../export/expressionGenerator';
import { generateJSX } from '../export/jsxGenerator';
import { sanitizeForBackup } from '../export/backupExporter';
import { captureSpecThumbnail } from '../engine/canvasRenderer';
import { cloneSpec } from '../engine/presets';

const DB_NAME = 'motioncraft_library_db';
const STORE_NAME = 'entries';
const LS_FALLBACK_KEY = 'motioncraft_library_fallback_v1';

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallback(): LibraryEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as LibraryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(entries: LibraryEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function listLibraryEntries(): Promise<LibraryEntry[]> {
  const db = await openLibraryDb();
  if (!db) {
    return readFallback().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as LibraryEntry[]) || [];
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(items);
    };
    req.onerror = () => resolve(readFallback());
  });
}

export async function saveLibraryEntry(entry: LibraryEntry): Promise<LibraryEntry> {
  const sanitized = sanitizeForBackup(entry);
  const db = await openLibraryDb();
  if (!db) {
    const list = readFallback().filter((e) => e.id !== sanitized.id);
    list.unshift(sanitized);
    writeFallback(list);
    return sanitized;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(sanitized);
    tx.oncomplete = () => resolve(sanitized);
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save library entry.'));
  });
}

export async function deleteLibraryEntry(id: string): Promise<void> {
  const db = await openLibraryDb();
  if (!db) {
    writeFallback(readFallback().filter((e) => e.id !== id));
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete library entry.'));
  });
}

export async function renameLibraryEntry(
  id: string,
  newName: string
): Promise<LibraryEntry | null> {
  const all = await listLibraryEntries();
  const target = all.find((e) => e.id === id);
  if (!target) return null;
  const updated: LibraryEntry = {
    ...target,
    name: newName.trim() || target.name,
    updatedAt: new Date().toISOString(),
  };
  await saveLibraryEntry(updated);
  return updated;
}

export async function duplicateLibraryEntry(
  id: string
): Promise<LibraryEntry | null> {
  const all = await listLibraryEntries();
  const target = all.find((e) => e.id === id);
  if (!target) return null;
  const now = new Date().toISOString();
  const copy: LibraryEntry = {
    ...sanitizeForBackup(target),
    id: uid('lib'),
    name: `${target.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    spec: cloneSpec(target.spec),
  };
  await saveLibraryEntry(copy);
  return copy;
}

export function createLibraryEntryFromProject(
  project: ProjectState,
  meta: { name: string; category: string; description: string }
): LibraryEntry {
  const now = new Date().toISOString();
  const spec = cloneSpec(project.spec);
  const thumbnail = captureSpecThumbnail(spec);
  return sanitizeForBackup({
    id: uid('lib'),
    name: meta.name.trim() || project.name,
    category: meta.category.trim() || 'Custom',
    description: meta.description.trim(),
    createdAt: now,
    updatedAt: now,
    previewThumbnail: thumbnail,
    spec,
    referenceMetadata: project.referenceMetadata,
    chatHistory: project.chatHistory,
    expressionsSnapshot: generateAllExpressions(spec),
    jsxSnapshot: generateJSX(spec),
  });
}

export function exportLibraryEntriesJson(entries: LibraryEntry[]): string {
  return JSON.stringify(
    {
      libraryFormat: 'motioncraft-animation-library',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      entries: entries.map((e) => sanitizeForBackup(e)),
    },
    null,
    2
  );
}

export function parseImportedLibraryEntries(jsonText: string): LibraryEntry[] {
  const parsed = JSON.parse(jsonText) as
    | { libraryFormat?: string; entries?: LibraryEntry[] }
    | LibraryEntry;

  const list = Array.isArray((parsed as { entries?: LibraryEntry[] }).entries)
    ? (parsed as { entries: LibraryEntry[] }).entries
    : (parsed as LibraryEntry).spec
      ? [parsed as LibraryEntry]
      : null;

  if (!list || list.length === 0) {
    throw new Error('Invalid library JSON file. Expected entries containing valid AnimationSpec.');
  }

  const now = new Date().toISOString();
  return list.map((item) => {
    if (!item.spec || !item.spec.composition || !Array.isArray(item.spec.layers)) {
      throw new Error(`Invalid entry "${item.name ?? 'unknown'}": missing animation specification.`);
    }
    const sanitized = sanitizeForBackup(item);
    return {
      ...sanitized,
      id: uid('lib'),
      createdAt: sanitized.createdAt || now,
      updatedAt: now,
      expressionsSnapshot:
        sanitized.expressionsSnapshot?.length > 0
          ? sanitized.expressionsSnapshot
          : generateAllExpressions(sanitized.spec),
      jsxSnapshot: sanitized.jsxSnapshot || generateJSX(sanitized.spec),
    };
  });
}
