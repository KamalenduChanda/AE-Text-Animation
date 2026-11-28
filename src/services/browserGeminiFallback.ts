import type {
  AnimationSpec,
  ChatMessage,
  DifferenceAnalysisResult,
  ExtractedFrame,
  ProjectVersion,
  ReferenceVideoMetadata,
  VideoAnalysisResult,
} from '../types/animation';
import { BUILT_IN_PRESETS } from '../engine/presets';

const FALLBACK_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
];

function normalizeModel(raw?: string): string {
  const m = (raw || '').trim();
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

function parseJsonSafe<T>(rawText: string | undefined): T {
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
    if (fenced) return JSON.parse(fenced[1]) as T;
    const first = trimmed.indexOf('{');
    const last = trimmed.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(trimmed.slice(first, last + 1)) as T;
    }
    throw new Error('Could not parse structured JSON from Gemini response.');
  }
}

function dataUrlToInlinePart(dataUrl: string) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return {
    inlineData: {
      mimeType: match[1],
      data: match[2],
    },
  };
}

function isRetryable(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  return /NOT_FOUND|404|no longer available|503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|aborted|timeout/i.test(
    msg
  );
}

async function generateBrowserWithFallback(
  apiKey: string,
  preferredModel: string,
  contents: unknown[],
  config: Record<string, unknown>
) {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  const candidates = Array.from(
    new Set([normalizeModel(preferredModel), ...FALLBACK_MODELS])
  );

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      return await ai.models.generateContent({
        model,
        contents: contents as never,
        config: {
          ...config,
          abortSignal: AbortSignal.timeout(i === 0 ? 18_000 : 22_000),
        } as never,
      });
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err)) throw err;
    }
  }
  throw lastErr;
}

export async function runDirectBrowserChat(params: {
  apiKey: string;
  model: string;
  message: string;
  spec: AnimationSpec;
  selectedLayerId: string | null;
  referenceMetadata?: ReferenceVideoMetadata;
  versions: ProjectVersion[];
  chatHistory: ChatMessage[];
}) {
  const { ThinkingLevel } = await import('@google/genai');
  const systemInstruction = `You are an expert AI Motion Graphics Copilot & After Effects Technical Director inside MotionCraft Studio.
You understand the user's complete live project state:
- Current AnimationSpec (composition, text, keyframes, baseTransform, textAnimators, effects)
- Selected layer ID: ${params.selectedLayerId ?? 'none'}
- Reference video analysis (if present)
- Saved versions & available presets

CRITICAL RULES:
- Preserve schemaVersion: 1 and valid layer/animator/keyframe structures.
- Classify every proposed spec change:
  - "none": informational question or advice only (omit updatedSpec).
  - "minor": small numeric adjustments (e.g. slower/faster, tweak overshoot/stagger/opacity, add subtle effect).
  - "major": structural changes, replacing animation style, swapping properties, replacing layers/text.
- IMPORTANT: Whenever changeClassification is "major" (or proposedMode is "replace" or "newVersion"), ask the user for confirmation before overwriting.

Respond ONLY with valid JSON:
{
  "reply": "Clear, helpful response in markdown.",
  "changeClassification": "none" | "minor" | "major",
  "summaryOfChanges": "Short summary of what changed or empty string if none.",
  "reason": "Why this is minor/major/none.",
  "proposedMode": "patch" | "replace" | "newVersion",
  "updatedSpec": null | { ...full valid AnimationSpec matching current spec structure... }
}`;

  const projectContext = {
    spec: params.spec,
    selectedLayerId: params.selectedLayerId,
    referenceMetadata: params.referenceMetadata,
    versions: params.versions.map((v) => ({
      id: v.id,
      name: v.name,
      source: v.source,
    })),
    presetsSummary: BUILT_IN_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
    })),
  };

  const historyText = params.chatHistory
    .slice(-10)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n');

  const response = await generateBrowserWithFallback(
    params.apiKey,
    params.model,
    [
      systemInstruction,
      `PROJECT CONTEXT:\n${JSON.stringify(projectContext)}`,
      historyText ? `RECENT CHAT HISTORY:\n${historyText}` : '',
      `USER MESSAGE: ${params.message.trim()}`,
    ].filter(Boolean),
    {
      responseMimeType: 'application/json',
      temperature: 0.3,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    }
  );

  return parseJsonSafe<Record<string, unknown>>(response.text);
}

export async function runDirectBrowserPromptGen(params: {
  apiKey: string;
  model: string;
  prompt: string;
  composition: { width: number; height: number; fps: number; duration: number };
}) {
  const { ThinkingLevel } = await import('@google/genai');
  const systemPrompt = `Create a canonical AnimationSpec JSON for MotionCraft Studio.
Respond ONLY with valid JSON matching schemaVersion: 1, source: "ai-prompt", composition (${params.composition.width}x${params.composition.height} @ ${params.composition.fps}fps, ${params.composition.duration}s), and layers array with baseTransform, textStyle, keyframes, textAnimators, and effects.`;

  const response = await generateBrowserWithFallback(
    params.apiKey,
    params.model,
    [systemPrompt, `User creative prompt: ${params.prompt.trim()}`],
    {
      responseMimeType: 'application/json',
      temperature: 0.4,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    }
  );

  return parseJsonSafe<Record<string, unknown>>(response.text);
}

export async function runDirectBrowserFilesUpload(
  apiKey: string,
  file: File
): Promise<{
  name: string;
  uri: string;
  mimeType: string;
  state: string;
  sizeBytes: number;
}> {
  const { GoogleGenAI, FileState } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  const mimeType = file.type || 'video/mp4';
  const uploaded = await ai.files.upload({
    file,
    config: { mimeType, displayName: file.name },
  });
  return {
    name: uploaded.name || '',
    uri: uploaded.uri || '',
    mimeType: uploaded.mimeType || mimeType,
    state: uploaded.state || FileState.PROCESSING,
    sizeBytes: file.size,
  };
}

export async function runDirectBrowserFileStatus(
  apiKey: string,
  fileName: string
): Promise<{ name: string; uri: string; mimeType: string; state: string; error?: string }> {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  const f = await ai.files.get({ name: fileName });
  return {
    name: f.name || fileName,
    uri: f.uri || '',
    mimeType: f.mimeType || 'video/mp4',
    state: f.state || 'PROCESSING',
    error: f.error?.message,
  };
}

export async function runDirectBrowserFileDelete(
  apiKey: string,
  fileName: string
): Promise<void> {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  await ai.files.delete({ name: fileName });
}

export async function runDirectBrowserVideoAnalysis(params: {
  apiKey: string;
  model: string;
  videoFileUri?: string;
  videoMimeType?: string;
  frames: ExtractedFrame[];
  videoMeta: {
    duration: number;
    width: number;
    height: number;
    rangeStart: number;
    rangeEnd: number;
    analysisDetail: string;
  };
}): Promise<VideoAnalysisResult> {
  const { createPartFromUri, ThinkingLevel } = await import('@google/genai');
  const contents: unknown[] = [];
  if (params.videoFileUri && params.videoMimeType) {
    contents.push(createPartFromUri(params.videoFileUri, params.videoMimeType));
  }
  contents.push(
    `Extracted ${params.frames.length} adaptive timestamped frames from range ${params.videoMeta.rangeStart}s to ${params.videoMeta.rangeEnd}s (${params.videoMeta.width}x${params.videoMeta.height}, duration ${params.videoMeta.duration}s):`
  );

  for (const f of params.frames) {
    contents.push(
      `[Frame at t=${f.timestamp.toFixed(3)}s | reason=${f.reason} | motionScore=${f.motionScore.toFixed(3)}]`
    );
    const part = dataUrlToInlinePart(f.dataUrl);
    if (part) contents.push(part);
  }

  contents.push(`Analyze all 15 motion dimensions (text appearance, disappearance, char/word/line sequencing, position & direction, scale & rotation, opacity, blur, tracking, easing, overshoot, stagger timing, transition duration, background & color, visual effects, start & end times).
Return ONLY valid JSON with:
- summary: string
- overallConfidence: number (0..1)
- uncertainProperties: string[] (MUST be a JSON array of strings)
- background: { primaryColor: "#hex", secondaryColor: "#hex", hasGradient: boolean, gradientAngle: number, description: string }
- compositionEstimate: { duration: number, fps: number }
- timelineObservations: { textAppearance, textDisappearance, sequencing, positionAndDirection, scaleAndRotation, opacity, blur, trackingAndLetterSpacing, easing, overshoot, staggerTiming, transitionDuration, backgroundAndColor, visualEffects, startAndEndTimes }
- layers: ARRAY of objects, each with { layerName, textContent, estimatedFontFamily, estimatedFontWeight, estimatedFontSize, textColor, textAlign, sequencingMode, sequencingOrder, animationStartTime, animationEndTime, transitionDuration, staggerTiming, overshootAmount, visualEffects: string[], properties: ARRAY of objects [{ property, initialValue, finalValue, startTime, endTime, easing: { type }, delay, stagger, animationTarget, confidenceLevel, isEstimated, uncertaintyNote }] }.`);

  const response = await generateBrowserWithFallback(
    params.apiKey,
    params.model,
    contents,
    {
      responseMimeType: 'application/json',
      temperature: 0.2,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    }
  );

  return parseJsonSafe<VideoAnalysisResult>(response.text);
}

export async function runDirectBrowserDiffAnalysis(params: {
  apiKey: string;
  model: string;
  currentSpec: AnimationSpec;
  pairs: Array<{
    timestamp: number;
    referenceDataUrl: string;
    recreatedDataUrl: string;
  }>;
  referenceAnalysis?: VideoAnalysisResult;
}): Promise<DifferenceAnalysisResult> {
  const contents: unknown[] = [
    `Compare ORIGINAL REFERENCE frames against RECREATED ANIMATION frames at identical timestamps.`,
    `Current AnimationSpec:\n${JSON.stringify(params.currentSpec)}`,
  ];
  if (params.referenceAnalysis) {
    contents.push(`Reference analysis:\n${JSON.stringify(params.referenceAnalysis)}`);
  }
  for (const pair of params.pairs) {
    contents.push(`--- t=${pair.timestamp.toFixed(3)}s ---`);
    contents.push('ORIGINAL REFERENCE:');
    const refPart = dataUrlToInlinePart(pair.referenceDataUrl);
    if (refPart) contents.push(refPart);
    contents.push('RECREATED ANIMATION:');
    const recPart = dataUrlToInlinePart(pair.recreatedDataUrl);
    if (recPart) contents.push(recPart);
  }
  contents.push(
    `Return JSON: { overallMatchScore: number, summary: string, differences: [{ id, area, observation, severity: "low"|"medium"|"high", suggestedFix, specPatch }] }.`
  );

  const response = await generateBrowserWithFallback(
    params.apiKey,
    params.model,
    contents,
    {
      responseMimeType: 'application/json',
      temperature: 0.2,
    }
  );

  return parseJsonSafe<DifferenceAnalysisResult>(response.text);
}
