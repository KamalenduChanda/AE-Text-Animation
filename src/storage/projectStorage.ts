import type { PreviewSettings, ProjectState } from '../types/animation';
import { sanitizeForBackup } from '../export/backupExporter';

const ACTIVE_PROJECT_KEY = 'motioncraft_active_project_v1';
const PREVIEW_SETTINGS_KEY = 'motioncraft_preview_settings_v1';
const GEMINI_SETTINGS_KEY = 'motioncraft_gemini_api_settings_v1';

export interface GeminiClientSettings {
  apiKey: string;
  model: string;
  appAccessToken?: string;
  backendUrl?: string;
}

export function loadActiveProject(): ProjectState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectState;
    if (!parsed?.spec?.composition || !Array.isArray(parsed.spec.layers)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveActiveProject(project: ProjectState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      ACTIVE_PROJECT_KEY,
      JSON.stringify(sanitizeForBackup(project))
    );
  } catch {
    // Ignore storage quota warnings
  }
}

export function loadPreviewSettings(): PreviewSettings {
  const defaults: PreviewSettings = {
    quality: 'high',
    fpsTarget: 'adaptive',
    useOffscreenCanvas: true,
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(PREVIEW_SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<PreviewSettings>) };
  } catch {
    return defaults;
  }
}

export function savePreviewSettings(settings: PreviewSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function normalizeStoredGeminiModel(model?: string): string {
  const m = (model || '').trim();
  if (
    !m ||
    m === 'gemini-2.5-flash' ||
    m === 'gemini-2.0-flash' ||
    m === 'gemini-1.5-flash' ||
    m === 'gemini-3.8-flash'
  ) {
    return 'gemini-3-flash-preview';
  }
  if (m === 'gemini-2.5-pro' || m === 'gemini-1.5-pro') {
    return 'gemini-3.1-pro-preview';
  }
  return m;
}

export function loadGeminiSettings(): GeminiClientSettings {
  const defaults: GeminiClientSettings = {
    apiKey: '',
    model: 'gemini-3-flash-preview',
    appAccessToken: '',
    backendUrl: '',
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(GEMINI_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GeminiClientSettings>;
    return {
      ...defaults,
      ...parsed,
      model: normalizeStoredGeminiModel(parsed.model),
    };
  } catch {
    return defaults;
  }
}

export function saveGeminiSettings(settings: GeminiClientSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(GEMINI_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}
