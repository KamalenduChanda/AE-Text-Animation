import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createGeminiRouter } from './geminiRoutes.js';
import { createGitSyncRouter } from './gitRoutes.js';
import {
  createRateLimiter,
  securityHeadersMiddleware,
  strictCorsMiddleware,
} from './security.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use('/api', strictCorsMiddleware);
app.use(
  '/api',
  createRateLimiter({ windowMs: 60_000, maxRequests: 120, label: 'api-general' })
);
app.use(express.json({ limit: '60mb' }));
app.use(express.urlencoded({ extended: true, limit: '60mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'motioncraft-studio-api',
    version: '1.0.0',
    security: {
      corsRestricted: true,
      rateLimiting: true,
      accessTokenEnabled: Boolean(process.env.APP_ACCESS_TOKEN?.trim()),
      serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  });
});

app.get('/api/docs', (_req, res) => {
  res.json({
    service: 'AE Text Animation & MotionCraft Studio API',
    version: 'v1',
    authentication: {
      serverManagedKey: 'Set GEMINI_API_KEY in server .env (never exposed to browser or GitHub).',
      optionalAccessToken:
        'Set APP_ACCESS_TOKEN in server .env and pass Authorization: Bearer <token> or x-app-access-token.',
    },
    endpoints: [
      { method: 'GET', path: '/api/health', description: 'Service and security health status' },
      { method: 'GET', path: '/api/gemini/status', description: 'Check server key & access token status' },
      { method: 'POST', path: '/api/gemini/files/upload', description: 'Upload video via Gemini Files API' },
      { method: 'GET', path: '/api/gemini/files/status', description: 'Poll Gemini Files API processing status' },
      { method: 'DELETE', path: '/api/gemini/files', description: 'Delete temporary remote Gemini file' },
      { method: 'POST', path: '/api/gemini/analyze-video', description: 'Run 15-point structured motion analysis' },
      { method: 'POST', path: '/api/gemini/analyze-differences', description: 'Compare reference vs recreated frames' },
      { method: 'POST', path: '/api/gemini/generate-from-prompt', description: 'Generate canonical AnimationSpec from prompt' },
      { method: 'POST', path: '/api/gemini/chat', description: 'AI Motion Graphics Chat Assistant' },
    ],
  });
});

const geminiRouter = createGeminiRouter();
app.use('/api/gemini', geminiRouter);
app.use('/api/v1/gemini', geminiRouter);
app.use('/api/system', createGitSyncRouter());

// Serve built frontend in production when dist exists
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[MotionCraft Server] Listening on http://localhost:${PORT}`);
});
