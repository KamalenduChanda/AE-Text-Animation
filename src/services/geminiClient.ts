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
import { loadGeminiSettings } from '../storage/projectStorage';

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
  for (let attempt = 0; attempt < 45; attempt++) {
    const res = await fetch(
      apiUrl(`/api/gemini/files/status?name=${encodeURIComponent(fileName)}`),
      { headers: buildHeaders() }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to poll Gemini file status.');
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
  if (!fileName) return;
  try {
    await fetch(apiUrl(`/api/gemini/files?name=${encodeURIComponent(fileName)}`), {
      method: 'DELETE',
      headers: buildHeaders(),
    });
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
  const res = await fetch(apiUrl('/api/gemini/analyze-video'), {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Video analysis request failed.');
  }
  return data;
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
  const res = await fetch(apiUrl('/api/gemini/analyze-differences'), {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Difference analysis failed.');
  }
  return data as DifferenceAnalysisResult;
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
    textAnimators: Array.isArray(l.textAnimators) ? l.textAnimators : [],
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
  const res = await fetch(apiUrl('/api/gemini/generate-from-prompt'), {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prompt, composition }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Prompt generation failed.');
  }
  return normalizeCanonicalSpec(data.spec, 'ai-prompt');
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
  const res = await fetch(apiUrl('/api/gemini/chat'), {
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
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Assistant request failed.');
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
  const res = await fetch(apiUrl('/api/system/git-status'), {
    headers: buildHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    return { available: false, reason: data.error || 'Could not inspect git status.' };
  }
  return data as GitStatusResponse;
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
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Git push failed.');
  }
  return data;
}
