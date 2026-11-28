import type {
  AnimationLayer,
  AnimationSpec,
  ChatMessage,
  DifferenceAnalysisResult,
  ExtractedFrame,
  ProjectVersion,
  ReferenceVideoMetadata,
  VideoAnalysisResult,
} from '../types/animation';
import { BUILT_IN_PRESETS } from '../engine/presets';
import { normalizeVideoAnalysisResult } from '../engine/reconstructor';
import { loadGeminiSettings } from '../storage/projectStorage';
import {
  runDirectBrowserChat,
  runDirectBrowserDiffAnalysis,
  runDirectBrowserFileDelete,
  runDirectBrowserFileStatus,
  runDirectBrowserFilesUpload,
  runDirectBrowserPromptGen,
  runDirectBrowserVideoAnalysis,
} from './browserGeminiFallback';

const STATIC_HOST_MISSING_KEY_MSG =
  'AI Helper is running without a backend server. Click "Open API Settings" below (or 0.0 FPS → Gemini API & Security) and paste your Gemini API key—or add your Render/Railway Backend API URL.';

const OFFLINE_AI_MSG =
  'You are currently offline. All Studio animations, 102+ styles, Favorites, Saved Presets, Custom Font uploads, Stock Video Export, and After Effects JSX exports work 100% offline. Connect to the internet to use Gemini AI.';

class BackendUnavailableError extends Error {
  constructor() {
    super(STATIC_HOST_MISSING_KEY_MSG);
    this.name = 'BackendUnavailableError';
  }
}

function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function shouldBypassRelativeBackend(): boolean {
  if (getApiBaseUrl()) return false;
  return (
    typeof window !== 'undefined' && window.location.protocol === 'file:'
  );
}

async function fetchBackendJson<T>(
  path: string,
  init: RequestInit | undefined,
  fallbackError: string
): Promise<T> {
  if (isOfflineNow() && !getApiBaseUrl()) {
    throw new Error(OFFLINE_AI_MSG);
  }
  if (shouldBypassRelativeBackend()) {
    throw new BackendUnavailableError();
  }
  const res = await fetch(apiUrl(path), init);
  return parseApiJson<T>(res, fallbackError);
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const ctype = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!ctype.includes('application/json') || text.trimStart().startsWith('<')) {
    if (res.status === 404 || res.status === 405 || res.status === 0) {
      throw new BackendUnavailableError();
    }
    throw new Error(fallbackError);
  }
  const data = JSON.parse(text) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const settings = loadGeminiSettings();
  const headers: Record<string, string> = {
    ...(extra ?? {}),
  };
  if (settings.apiKey.trim()) {
    headers['x-gemini-api-key'] = settings.apiKey.trim();
  }
  if (settings.model.trim()) {
    headers['x-gemini-model'] = settings.model.trim();
  }
  if (settings.appAccessToken?.trim()) {
    headers['x-app-access-token'] = settings.appAccessToken.trim();
  }
  return headers;
}

function getApiBaseUrl(): string {
  const raw = loadGeminiSettings().backendUrl?.trim() || '';
  return raw.replace(/\/+$/, '');
}

function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

export async function getGeminiServerStatus(): Promise<{
  serverKeyConfigured: boolean;
  accessTokenRequired: boolean;
  backendAvailable: boolean;
  defaultModel: string;
}> {
  if (shouldBypassRelativeBackend() || isOfflineNow()) {
    return {
      serverKeyConfigured: false,
      accessTokenRequired: false,
      backendAvailable: false,
      defaultModel: 'gemini-3-flash-preview',
    };
  }
  try {
    const res = await fetch(apiUrl('/api/gemini/status'));
    const ctype = res.headers.get('content-type') || '';
    if (!res.ok || !ctype.includes('application/json')) {
      return {
        serverKeyConfigured: false,
        accessTokenRequired: false,
        backendAvailable: false,
        defaultModel: 'gemini-3-flash-preview',
      };
    }
    const data = await res.json();
    return {
      serverKeyConfigured: Boolean(data.serverKeyConfigured),
      accessTokenRequired: Boolean(data.accessTokenRequired),
      backendAvailable: true,
      defaultModel: String(data.defaultModel || 'gemini-3-flash-preview'),
    };
  } catch {
    return {
      serverKeyConfigured: false,
      accessTokenRequired: false,
      backendAvailable: false,
      defaultModel: 'gemini-3-flash-preview',
    };
  }
}

export interface UploadedGeminiFile {
  name: string;
  uri: string;
  mimeType: string;
  state: string;
  sizeBytes: number;
}

export function uploadVideoViaGeminiFilesApi(
  file: File,
  onUploadProgress?: (pct: number) => void
): Promise<UploadedGeminiFile> {
  const settings = loadGeminiSettings();
  if (isOfflineNow() && !getApiBaseUrl()) {
    return Promise.reject(new Error(OFFLINE_AI_MSG));
  }
  if (shouldBypassRelativeBackend()) {
    if (settings.apiKey.trim()) {
      return runDirectBrowserFilesUpload(settings.apiKey.trim(), file);
    }
    return Promise.reject(new BackendUnavailableError());
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/gemini/files/upload'));

    const headers = buildHeaders();
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onUploadProgress) {
        onUploadProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      const ctype = xhr.getResponseHeader('content-type') || '';
      if (
        (!ctype.includes('application/json') || xhr.responseText.trimStart().startsWith('<')) &&
        (xhr.status === 404 || xhr.status === 405)
      ) {
        if (settings.apiKey.trim()) {
          void runDirectBrowserFilesUpload(settings.apiKey.trim(), file)
            .then(resolve)
            .catch(reject);
        } else {
          reject(new BackendUnavailableError());
        }
        return;
      }

      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data as UploadedGeminiFile);
        } else {
          reject(new Error(data.error || `Upload failed (HTTP ${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error during Gemini Files API upload.'));
    };

    const form = new FormData();
    form.append('video', file);
    xhr.send(form);
  });
}

export async function pollGeminiFileUntilActive(
  fileName: string,
  onStatusUpdate?: (state: string) => void
): Promise<{ name: string; uri: string; mimeType: string; state: string }> {
  const settings = loadGeminiSettings();
  for (let attempt = 0; attempt < 45; attempt++) {
    let data: { name: string; uri: string; mimeType: string; state: string; error?: string };
    try {
      data = await fetchBackendJson(
        `/api/gemini/files/status?name=${encodeURIComponent(fileName)}`,
        { headers: buildHeaders() },
        'Failed to poll Gemini file status.'
      );
    } catch (err) {
      if (err instanceof BackendUnavailableError && settings.apiKey.trim()) {
        data = await runDirectBrowserFileStatus(settings.apiKey.trim(), fileName);
      } else {
        throw err;
      }
    }
    onStatusUpdate?.(data.state);
    if (data.state === 'ACTIVE') return data;
    if (data.state === 'FAILED') {
      throw new Error(data.error || 'Gemini file processing failed.');
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Timed out waiting for Gemini Files API processing.');
}

export async function deleteGeminiRemoteFile(fileName: string): Promise<void> {
  if (!fileName || isOfflineNow()) return;
  const settings = loadGeminiSettings();
  if (shouldBypassRelativeBackend()) {
    if (settings.apiKey.trim()) {
      await runDirectBrowserFileDelete(settings.apiKey.trim(), fileName).catch(() => {});
    }
    return;
  }
  try {
    const res = await fetch(
      apiUrl(`/api/gemini/files?name=${encodeURIComponent(fileName)}`),
      {
        method: 'DELETE',
        headers: buildHeaders(),
      }
    );
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('application/json') && settings.apiKey.trim()) {
      await runDirectBrowserFileDelete(settings.apiKey.trim(), fileName);
    }
  } catch {
    // Non-fatal cleanup attempt
  }
}

export async function analyzeVideoWithGemini(payload: {
  videoFileUri?: string;
  videoMimeType?: string;
  videoFileName?: string;
  cleanupRemoteFile?: boolean;
  frames: ExtractedFrame[];
  videoMeta: {
    duration: number;
    width: number;
    height: number;
    rangeStart: number;
    rangeEnd: number;
    analysisDetail: string;
  };
}): Promise<{ analysis: VideoAnalysisResult; remoteFileCleanedUp: boolean }> {
  const settings = loadGeminiSettings();
  try {
    const out = await fetchBackendJson<{
      analysis: VideoAnalysisResult;
      remoteFileCleanedUp: boolean;
    }>(
      '/api/gemini/analyze-video',
      {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      },
      'Video analysis request failed.'
    );
    return {
      analysis: normalizeVideoAnalysisResult(out.analysis),
      remoteFileCleanedUp: out.remoteFileCleanedUp,
    };
  } catch (err) {
    if (err instanceof BackendUnavailableError && settings.apiKey.trim()) {
      const analysis = await runDirectBrowserVideoAnalysis({
        apiKey: settings.apiKey.trim(),
        model: settings.model,
        videoFileUri: payload.videoFileUri,
        videoMimeType: payload.videoMimeType,
        frames: payload.frames,
        videoMeta: payload.videoMeta,
      });
      return {
        analysis: normalizeVideoAnalysisResult(analysis),
        remoteFileCleanedUp: false,
      };
    }
    throw err;
  }
}

export async function analyzeDifferencesWithGemini(payload: {
  currentSpec: AnimationSpec;
  pairs: Array<{
    timestamp: number;
    referenceDataUrl: string;
    recreatedDataUrl: string;
  }>;
  referenceAnalysis?: VideoAnalysisResult;
}): Promise<DifferenceAnalysisResult> {
  const settings = loadGeminiSettings();
  let result: DifferenceAnalysisResult;
  try {
    result = await fetchBackendJson<DifferenceAnalysisResult>(
      '/api/gemini/analyze-differences',
      {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      },
      'Difference analysis failed.'
    );
  } catch (err) {
    if (err instanceof BackendUnavailableError && settings.apiKey.trim()) {
      result = await runDirectBrowserDiffAnalysis({
        apiKey: settings.apiKey.trim(),
        model: settings.model,
        currentSpec: payload.currentSpec,
        pairs: payload.pairs,
        referenceAnalysis: payload.referenceAnalysis,
      });
    } else {
      throw err;
    }
  }
  return {
    overallMatchScore: Number(result?.overallMatchScore) || 70,
    summary: String(result?.summary || ''),
    differences: Array.isArray(result?.differences) ? result.differences : [],
  };
}

export function normalizeCanonicalSpec(
  candidate: unknown,
  fallbackOrigin: AnimationSpec['source'] = 'ai-prompt'
): AnimationSpec {
  const raw = candidate as Partial<AnimationSpec>;
  if (!raw || !raw.composition || !Array.isArray(raw.layers)) {
    throw new Error('Invalid animation specification returned.');
  }

  const comp = raw.composition;
  const duration = Math.max(0.5, Number(comp.duration) || 4.0);
  const width = Math.max(120, Math.round(Number(comp.width) || 1920));
  const height = Math.max(120, Math.round(Number(comp.height) || 1080));

  const layers: AnimationLayer[] = raw.layers.map((l, idx) => ({
    id: l.id || `layer-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
    name: l.name || `Layer ${idx + 1}`,
    type: l.type === 'shape' || l.type === 'solid' ? l.type : 'text',
    enabled: l.enabled !== false,
    locked: Boolean(l.locked),
    inPoint: Number.isFinite(l.inPoint) ? Math.max(0, l.inPoint) : 0,
    outPoint: Number.isFinite(l.outPoint) ? Math.min(duration, l.outPoint) : duration,
    blendMode: l.blendMode || 'normal',
    baseTransform: {
      x: Number.isFinite(l.baseTransform?.x) ? l.baseTransform.x : width / 2,
      y: Number.isFinite(l.baseTransform?.y) ? l.baseTransform.y : height / 2,
      scaleX: Number.isFinite(l.baseTransform?.scaleX) ? l.baseTransform.scaleX : 100,
      scaleY: Number.isFinite(l.baseTransform?.scaleY) ? l.baseTransform.scaleY : 100,
      rotation: Number.isFinite(l.baseTransform?.rotation) ? l.baseTransform.rotation : 0,
      opacity: Number.isFinite(l.baseTransform?.opacity) ? l.baseTransform.opacity : 100,
      tracking: Number.isFinite(l.baseTransform?.tracking) ? l.baseTransform.tracking : 0,
      blur: Number.isFinite(l.baseTransform?.blur) ? Math.max(0, l.baseTransform.blur) : 0,
    },
    textStyle:
      l.type === 'shape' || l.type === 'solid'
        ? undefined
        : {
            text: l.textStyle?.text || 'MOTION TEXT',
            fontFamily: l.textStyle?.fontFamily || 'Montserrat',
            fontWeight: Number(l.textStyle?.fontWeight) || 700,
            fontSize: Math.max(12, Number(l.textStyle?.fontSize) || 96),
            fillColor: l.textStyle?.fillColor || '#ffffff',
            strokeColor: l.textStyle?.strokeColor || '#000000',
            strokeWidth: Number(l.textStyle?.strokeWidth) || 0,
            textAlign: l.textStyle?.textAlign || 'center',
            lineHeight: Number(l.textStyle?.lineHeight) || 1.15,
          },
    shapeStyle: l.shapeStyle,
    keyframes: l.keyframes ?? {},
    textAnimators: Array.isArray(l.textAnimators)
      ? l.textAnimators.map((a) => ({
          ...a,
          properties: Array.isArray(a?.properties) ? a.properties : [],
        }))
      : [],
    effects: Array.isArray(l.effects) ? l.effects : [],
  }));

  return {
    schemaVersion: 1,
    source: raw.source || fallbackOrigin,
    notes: raw.notes,
    composition: {
      id: comp.id || `comp-${Math.random().toString(36).slice(2, 7)}`,
      name: comp.name || 'Generated_Comp',
      width,
      height,
      fps: Math.max(24, Math.min(120, Math.round(Number(comp.fps) || 60))),
      duration,
      backgroundColor: comp.backgroundColor || '#090d16',
      backgroundGradient: comp.backgroundGradient,
    },
    layers,
  };
}

export async function generateSpecFromPrompt(
  prompt: string,
  composition: { width: number; height: number; fps: number; duration: number }
): Promise<AnimationSpec> {
  const settings = loadGeminiSettings();
  let specPayload: unknown;
  try {
    const data = await fetchBackendJson<{ spec: unknown }>(
      '/api/gemini/generate-from-prompt',
      {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prompt, composition }),
      },
      'Prompt generation failed.'
    );
    specPayload = data.spec;
  } catch (err) {
    if (err instanceof BackendUnavailableError && settings.apiKey.trim()) {
      specPayload = await runDirectBrowserPromptGen({
        apiKey: settings.apiKey.trim(),
        model: settings.model,
        prompt,
        composition,
      });
    } else {
      throw err;
    }
  }
  return normalizeCanonicalSpec(specPayload, 'ai-prompt');
}

export interface ChatAssistantResponse {
  reply: string;
  changeClassification: 'none' | 'minor' | 'major';
  summaryOfChanges: string;
  reason: string;
  proposedMode: 'patch' | 'replace' | 'newVersion';
  updatedSpec: AnimationSpec | null;
}

export async function sendAssistantChat(payload: {
  message: string;
  spec: AnimationSpec;
  selectedLayerId: string | null;
  referenceMetadata?: ReferenceVideoMetadata;
  versions: ProjectVersion[];
  chatHistory: ChatMessage[];
}): Promise<ChatAssistantResponse> {
  const settings = loadGeminiSettings();
  let data: Record<string, unknown>;
  try {
    data = await fetchBackendJson<Record<string, unknown>>(
      '/api/gemini/chat',
      {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: payload.message,
          projectContext: {
            spec: payload.spec,
            selectedLayerId: payload.selectedLayerId,
            referenceMetadata: payload.referenceMetadata,
            versions: payload.versions.map((v) => ({
              id: v.id,
              name: v.name,
              source: v.source,
            })),
            presetsSummary: BUILT_IN_PRESETS.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
            })),
          },
          chatHistory: payload.chatHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      },
      'Assistant request failed.'
    );
  } catch (err) {
    if (err instanceof BackendUnavailableError && settings.apiKey.trim()) {
      data = await runDirectBrowserChat({
        apiKey: settings.apiKey.trim(),
        model: settings.model,
        message: payload.message,
        spec: payload.spec,
        selectedLayerId: payload.selectedLayerId,
        referenceMetadata: payload.referenceMetadata,
        versions: payload.versions,
        chatHistory: payload.chatHistory,
      });
    } else {
      throw err;
    }
  }

  let normalizedSpec: AnimationSpec | null = null;
  if (data.updatedSpec) {
    normalizedSpec = normalizeCanonicalSpec(data.updatedSpec, payload.spec.source);
  }

  return {
    reply: String(data.reply || ''),
    changeClassification:
      data.changeClassification === 'major' || data.changeClassification === 'minor'
        ? data.changeClassification
        : 'none',
    summaryOfChanges: String(data.summaryOfChanges || ''),
    reason: String(data.reason || ''),
    proposedMode:
      data.proposedMode === 'replace' || data.proposedMode === 'newVersion'
        ? data.proposedMode
        : 'patch',
    updatedSpec: normalizedSpec,
  };
}

export interface GitStatusResponse {
  available: boolean;
  branch?: string;
  remoteUrl?: string;
  hasChanges?: boolean;
  changedFiles?: string[];
  reason?: string;
}

export async function getGitSyncStatus(): Promise<GitStatusResponse> {
  if (shouldBypassRelativeBackend() || isOfflineNow()) {
    return {
      available: false,
      reason: 'Git sync is disabled while running in Offline / Portable mode.',
    };
  }
  try {
    const res = await fetch(apiUrl('/api/system/git-status'), {
      headers: buildHeaders(),
    });
    const data = await parseApiJson<GitStatusResponse>(
      res,
      'Could not inspect git status.'
    );
    return data;
  } catch {
    return {
      available: false,
      reason: 'Git sync from AI Helper is available when running inside your local workspace.',
    };
  }
}

export async function pushGitUpdate(message?: string): Promise<{
  ok: boolean;
  branch: string;
  commitHash: string;
  committed: boolean;
  message: string;
  output: string;
}> {
  const res = await fetch(apiUrl('/api/system/git-push'), {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ message }),
  });
  return await parseApiJson(res, 'Git push failed.');
}
