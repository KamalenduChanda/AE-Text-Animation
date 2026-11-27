import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import {
  FileState,
  GoogleGenAI,
  ThinkingLevel,
  createPartFromUri,
  type Part,
} from '@google/genai';
import {
  DIFFERENCE_ANALYSIS_SCHEMA,
  VIDEO_ANALYSIS_PROMPT,
  VIDEO_ANALYSIS_SCHEMA,
} from './geminiSchemas.js';
import {
  appAccessAuthMiddleware,
  createRateLimiter,
  redactSecrets,
} from './security.js';

const uploadDir = path.join(os.tmpdir(), 'motioncraft-uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/octet-stream',
]);
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm']);

const upload = multer({
  dest: uploadDir,
  limits: {
    fileSize: 512 * 1024 * 1024, // 512 MB max upload
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_VIDEO_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Allowed video formats: MP4, MOV, WebM.'));
    }
  },
});

const DEFAULT_GEMINI_MODEL = 'gemini-3-flash-preview';
const FALLBACK_GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
];

function normalizeGeminiModel(raw?: string): string {
  const m = (raw || '').trim();
  if (
    !m ||
    m === 'gemini-2.5-flash' ||
    m === 'gemini-2.0-flash' ||
    m === 'gemini-1.5-flash' ||
    m === 'gemini-3.8-flash'
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  if (m === 'gemini-2.5-pro' || m === 'gemini-1.5-pro') {
    return 'gemini-3.1-pro-preview';
  }
  return m;
}

function isRetryableModelError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  return /NOT_FOUND|404|no longer available|503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|aborted|timeout/i.test(
    msg
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'],
  config: Parameters<GoogleGenAI['models']['generateContent']>[0]['config']
) {
  const candidates = Array.from(
    new Set([primaryModel, ...FALLBACK_GEMINI_MODELS])
  );

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const timeoutMs = i === 0 ? 18_000 : 22_000;
    try {
      return await ai.models.generateContent({
        model: candidate,
        contents,
        config: {
          ...config,
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

function resolveClient(req: Request): {
  ai: GoogleGenAI;
  model: string;
} {
  const headerKey = req.header('x-gemini-api-key')?.trim();
  const envKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey = headerKey || envKey;
  if (!apiKey) {
    throw Object.assign(
      new Error(
        'Gemini API key not configured. Enter your key in API Settings or set GEMINI_API_KEY in .env.'
      ),
      { statusCode: 400 }
    );
  }
  const model = normalizeGeminiModel(
    req.header('x-gemini-model') || process.env.GEMINI_MODEL
  );

  return {
    ai: new GoogleGenAI({ apiKey }),
    model,
  };
}

function dataUrlToInlinePart(dataUrl: string): Part | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return {
    inlineData: {
      mimeType: match[1],
      data: match[2],
    },
  };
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
    if (fenced) {
      return JSON.parse(fenced[1]) as T;
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Could not parse structured JSON from Gemini response.');
  }
}

function sendRouteError(res: Response, err: unknown): void {
  const rawMessage =
    err instanceof Error ? err.message : 'Unexpected Gemini API error.';
  let statusCode =
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode?: number }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 500;
  if (statusCode === 500) {
    if (rawMessage.includes('"code":503') || rawMessage.includes('UNAVAILABLE')) {
      statusCode = 503;
    } else if (rawMessage.includes('"code":429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
      statusCode = 429;
    }
  }
  res.status(statusCode).json({ error: redactSecrets(rawMessage) });
}

const aiRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  label: 'gemini-ai',
});

export function createGeminiRouter(): express.Router {
  const router = express.Router();

  router.use(appAccessAuthMiddleware);

  router.get('/status', (_req: Request, res: Response) => {
    res.json({
      serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      accessTokenRequired: Boolean(process.env.APP_ACCESS_TOKEN?.trim()),
      defaultModel: normalizeGeminiModel(process.env.GEMINI_MODEL),
    });
  });

  // Upload large reference video via official Gemini Files API
  router.post(
    '/files/upload',
    aiRateLimiter,
    upload.single('video'),
    async (req: Request, res: Response) => {
      const tempPath = req.file?.path;
      try {
        if (!req.file) {
          res.status(400).json({ error: 'No video file received.' });
          return;
        }
        const { ai } = resolveClient(req);
        const mimeType =
          req.file.mimetype && req.file.mimetype !== 'application/octet-stream'
            ? req.file.mimetype
            : req.file.originalname.toLowerCase().endsWith('.mov')
              ? 'video/quicktime'
              : req.file.originalname.toLowerCase().endsWith('.webm')
                ? 'video/webm'
                : 'video/mp4';

        const uploaded = await ai.files.upload({
          file: req.file.path,
          config: {
            mimeType,
            displayName: req.file.originalname,
          },
        });

        res.json({
          name: uploaded.name,
          uri: uploaded.uri,
          mimeType: uploaded.mimeType ?? mimeType,
          state: uploaded.state ?? FileState.PROCESSING,
          sizeBytes: req.file.size,
        });
      } catch (err) {
        sendRouteError(res, err);
      } finally {
        if (tempPath && fs.existsSync(tempPath)) {
          fs.unlink(tempPath, () => {});
        }
      }
    }
  );

  // Check Gemini Files API processing state
  router.get('/files/status', async (req: Request, res: Response) => {
    try {
      const name = String(req.query.name ?? '').trim();
      if (!name) {
        res.status(400).json({ error: 'Missing file name parameter.' });
        return;
      }
      const { ai } = resolveClient(req);
      const file = await ai.files.get({ name });
      res.json({
        name: file.name,
        uri: file.uri,
        mimeType: file.mimeType,
        state: file.state,
        error: file.error?.message,
      });
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  // Delete temporary remote file from Gemini Files API
  router.delete('/files', async (req: Request, res: Response) => {
    try {
      const name = String(req.query.name ?? req.body?.name ?? '').trim();
      if (!name) {
        res.status(400).json({ error: 'Missing file name to delete.' });
        return;
      }
      const { ai } = resolveClient(req);
      await ai.files.delete({ name });
      res.json({ deleted: true, name });
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  // Analyze video and/or adaptive extracted timestamped frames
  router.post('/analyze-video', aiRateLimiter, async (req: Request, res: Response) => {
    const {
      videoFileUri,
      videoMimeType,
      videoFileName,
      cleanupRemoteFile = true,
      frames = [],
      videoMeta = {},
    } = req.body as {
      videoFileUri?: string;
      videoMimeType?: string;
      videoFileName?: string;
      cleanupRemoteFile?: boolean;
      frames?: Array<{
        timestamp: number;
        dataUrl: string;
        reason?: string;
        motionScore?: number;
      }>;
      videoMeta?: {
        duration?: number;
        width?: number;
        height?: number;
        rangeStart?: number;
        rangeEnd?: number;
        analysisDetail?: string;
      };
    };

    let remoteCleaned = false;
    try {
      const { ai, model } = resolveClient(req);
      const contents: Array<Part | string> = [];

      if (videoFileUri && videoMimeType) {
        if (videoFileName) {
          let fileInfo = await ai.files.get({ name: videoFileName });
          let attempts = 0;
          while (fileInfo.state === FileState.PROCESSING && attempts < 18) {
            await new Promise((r) => setTimeout(r, 2000));
            fileInfo = await ai.files.get({ name: videoFileName });
            attempts++;
          }
          if (fileInfo.state === FileState.FAILED) {
            throw new Error(
              fileInfo.error?.message || 'Gemini Files API failed to process the video.'
            );
          }
        }
        contents.push(createPartFromUri(videoFileUri, videoMimeType));
      }

      if (Array.isArray(frames) && frames.length > 0) {
        if (frames.length > 45) {
          res.status(400).json({ error: 'Too many frames provided (max 45 adaptive frames).' });
          return;
        }
        contents.push(
          `Extracted ${frames.length} adaptive timestamped frames from range ${
            videoMeta.rangeStart ?? 0
          }s to ${videoMeta.rangeEnd ?? videoMeta.duration ?? 'end'}s (detail: ${
            videoMeta.analysisDetail ?? 'medium'
          }, video size: ${videoMeta.width ?? 1920}x${videoMeta.height ?? 1080}, total duration: ${
            videoMeta.duration ?? 'unknown'
          }s):`
        );
        for (const f of frames) {
          contents.push(
            `[Frame at t=${Number(f.timestamp).toFixed(3)}s | reason=${
              f.reason ?? 'sample'
            } | motionScore=${Number(f.motionScore ?? 0).toFixed(3)}]`
          );
          const part = dataUrlToInlinePart(f.dataUrl);
          if (part) contents.push(part);
        }
      }

      if (contents.length === 0) {
        res.status(400).json({
          error: 'No video URI or extracted frames provided for analysis.',
        });
        return;
      }

      contents.push(VIDEO_ANALYSIS_PROMPT);

      const response = await generateWithFallback(
        ai,
        model,
        contents,
        {
          responseMimeType: 'application/json',
          responseSchema: VIDEO_ANALYSIS_SCHEMA,
          temperature: 0.2,
        }
      );

      const analysis = parseJsonSafe<Record<string, unknown>>(response.text);

      if (cleanupRemoteFile && videoFileName) {
        try {
          await ai.files.delete({ name: videoFileName });
          remoteCleaned = true;
        } catch {
          remoteCleaned = false;
        }
      }

      res.json({
        analysis,
        remoteFileCleanedUp: remoteCleaned,
      });
    } catch (err) {
      if (cleanupRemoteFile && videoFileName) {
        try {
          const { ai } = resolveClient(req);
          await ai.files.delete({ name: videoFileName });
        } catch {
          // Ignore cleanup errors on failure path
        }
      }
      sendRouteError(res, err);
    }
  });

  // Visual Difference Analysis comparing Reference Video frames vs Recreated Canvas frames
  router.post('/analyze-differences', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      const { ai, model } = resolveClient(req);
      const { currentSpec, pairs = [], referenceAnalysis } = req.body as {
        currentSpec: unknown;
        pairs: Array<{
          timestamp: number;
          referenceDataUrl: string;
          recreatedDataUrl: string;
        }>;
        referenceAnalysis?: unknown;
      };

      if (!Array.isArray(pairs) || pairs.length === 0) {
        res.status(400).json({
          error: 'At least one synchronized reference/recreated frame pair is required.',
        });
        return;
      }

      const contents: Array<Part | string> = [
        `Compare the ORIGINAL REFERENCE frames against the RECREATED ANIMATION frames at identical timestamps.`,
        `Current canonical AnimationSpec:\n${JSON.stringify(currentSpec)}`,
      ];

      if (referenceAnalysis) {
        contents.push(
          `Original reference analysis context:\n${JSON.stringify(referenceAnalysis)}`
        );
      }

      for (const pair of pairs) {
        contents.push(`--- Timestamp t=${Number(pair.timestamp).toFixed(3)}s ---`);
        contents.push(`ORIGINAL REFERENCE at t=${Number(pair.timestamp).toFixed(3)}s:`);
        const refPart = dataUrlToInlinePart(pair.referenceDataUrl);
        if (refPart) contents.push(refPart);
        contents.push(`RECREATED ANIMATION at t=${Number(pair.timestamp).toFixed(3)}s:`);
        const recPart = dataUrlToInlinePart(pair.recreatedDataUrl);
        if (recPart) contents.push(recPart);
      }

      contents.push(
        `Identify visual differences in timing, easing, overshoot, stagger, position, scale, blur, tracking, font size/weight, and colors.
Provide an overallMatchScore (0-100), summary, and concrete differences with specPatch updates referencing valid layerId(s) from the current AnimationSpec.`
      );

      const response = await generateWithFallback(
        ai,
        model,
        contents,
        {
          responseMimeType: 'application/json',
          responseSchema: DIFFERENCE_ANALYSIS_SCHEMA,
          temperature: 0.2,
        }
      );

      const result = parseJsonSafe<Record<string, unknown>>(response.text);
      res.json(result);
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  // Generate a canonical AnimationSpec from a text prompt
  router.post('/generate-from-prompt', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      const { ai, model } = resolveClient(req);
      const { prompt, composition } = req.body as {
        prompt: string;
        composition?: { width?: number; height?: number; fps?: number; duration?: number };
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt cannot be empty.' });
        return;
      }

      const systemPrompt = `You are a Motion Graphics Director creating a canonical AnimationSpec JSON for a 60-120fps Canvas 2D & After Effects motion engine.
Respond ONLY with valid JSON conforming strictly to this TypeScript structure:
{
  "schemaVersion": 1,
  "source": "ai-prompt",
  "notes": "string",
  "composition": {
    "id": "string",
    "name": "string",
    "width": ${composition?.width ?? 1920},
    "height": ${composition?.height ?? 1080},
    "fps": ${composition?.fps ?? 60},
    "duration": ${composition?.duration ?? 4.0},
    "backgroundColor": "#hex",
    "backgroundGradient": { "enabled": true, "startColor": "#hex", "endColor": "#hex", "angle": 135 }
  },
  "layers": [
    {
      "id": "layer-1",
      "name": "string",
      "type": "text" | "shape",
      "enabled": true,
      "locked": false,
      "inPoint": 0,
      "outPoint": 4.0,
      "blendMode": "normal",
      "baseTransform": { "x": 960, "y": 540, "scaleX": 100, "scaleY": 100, "rotation": 0, "opacity": 100, "tracking": 0, "blur": 0 },
      "textStyle": { "text": "string", "fontFamily": "Montserrat|Inter|Space Grotesk|Playfair Display|Roboto", "fontWeight": 700, "fontSize": 104, "fillColor": "#ffffff", "strokeColor": "#000000", "strokeWidth": 0, "textAlign": "center", "lineHeight": 1.15 },
      "keyframes": { "positionX": [], "positionY": [], "scaleX": [], "scaleY": [], "rotation": [], "opacity": [] },
      "textAnimators": [
        {
          "id": "anim-1",
          "name": "string",
          "enabled": true,
          "target": "character" | "word" | "line" | "whole",
          "order": "forward" | "reverse" | "centerOut" | "random",
          "startTime": 0.15,
          "endTime": 1.3,
          "delay": 0,
          "stagger": 0.05,
          "easing": { "type": "cubicBezier", "bezier": [0.16, 1, 0.3, 1] },
          "overshoot": 0,
          "properties": [
            { "id": "p1", "property": "positionY"|"positionX"|"scale"|"rotation"|"opacity"|"blur"|"tracking", "initialValue": 60, "finalValue": 0, "startTime": 0.15, "endTime": 1.3, "easing": { "type": "cubicBezier", "bezier": [0.16, 1, 0.3, 1] }, "delay": 0, "stagger": 0.05, "animationTarget": "word", "confidenceLevel": 1 }
          ]
        }
      ],
      "effects": []
    }
  ]
}
Units: opacity 0..100, scale 0..500, blur 0..50 px, tracking -200..400, position in comp pixels (center is width/2, height/2).`;

      const response = await generateWithFallback(
        ai,
        model,
        [systemPrompt, `User creative prompt: ${prompt.trim()}`],
        {
          responseMimeType: 'application/json',
          temperature: 0.4,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        }
      );

      const spec = parseJsonSafe<Record<string, unknown>>(response.text);
      res.json({ spec });
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  // AI Motion Graphics Chat Assistant
  router.post('/chat', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      const { ai, model } = resolveClient(req);
      const { message, projectContext, chatHistory = [] } = req.body as {
        message: string;
        projectContext: {
          spec: unknown;
          selectedLayerId?: string | null;
          referenceMetadata?: unknown;
          versions?: Array<{ id: string; name: string; source: string }>;
          presetsSummary?: Array<{ id: string; name: string; category: string }>;
        };
        chatHistory?: Array<{ role: string; content: string }>;
      };

      if (!message || !message.trim()) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      const systemInstruction = `You are an expert AI Motion Graphics Copilot & After Effects Technical Director inside MotionCraft Studio.
You understand the user's complete live project state:
- Current AnimationSpec (composition, text, keyframes, baseTransform, textAnimators, effects)
- Selected layer ID: ${projectContext.selectedLayerId ?? 'none'}
- Reference video analysis (if present)
- Saved versions & available presets

You can:
1. Answer technical questions, explain After Effects expressions, explain JSX scripts, and guide users through AE setup.
2. Modify the current animation, generate alternative versions, or add/change effects by returning an updated canonical AnimationSpec.

CRITICAL RULES:
- Preserve schemaVersion: 1 and valid layer/animator/keyframe structures.
- NEVER change fields unrelated to the user's request unless needed.
- Classify every proposed spec change:
  - "none": informational question or advice only (omit updatedSpec).
  - "minor": small numeric adjustments (e.g. slightly slower/faster, tweak overshoot/stagger/opacity, add subtle effect).
  - "major": structural changes, replacing animation style, swapping properties (e.g. "recreate using opacity and position instead of scale"), replacing layers/text, or creating a fundamentally new animation.
- IMPORTANT: Whenever changeClassification is "major" (or if proposedMode is "replace" or "newVersion"), phrase your "reply" clearly asking the user for confirmation before overwriting or creating a new version!

Respond ONLY with valid JSON:
{
  "reply": "Clear, helpful response in markdown.",
  "changeClassification": "none" | "minor" | "major",
  "summaryOfChanges": "Short summary of what changed or empty string if none.",
  "reason": "Why this is minor/major/none.",
  "proposedMode": "patch" | "replace" | "newVersion",
  "updatedSpec": null | { ...full valid AnimationSpec matching current spec structure... }
}`;

      const historyText = chatHistory
        .slice(-10)
        .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
        .join('\n');

      const response = await generateWithFallback(
        ai,
        model,
        [
          systemInstruction,
          `PROJECT CONTEXT:\n${JSON.stringify(projectContext)}`,
          historyText ? `RECENT CHAT HISTORY:\n${historyText}` : '',
          `USER MESSAGE: ${message.trim()}`,
        ].filter(Boolean),
        {
          responseMimeType: 'application/json',
          temperature: 0.3,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        }
      );

      const parsed = parseJsonSafe<Record<string, unknown>>(response.text);
      res.json(parsed);
    } catch (err) {
      sendRouteError(res, err);
    }
  });

  return router;
}
