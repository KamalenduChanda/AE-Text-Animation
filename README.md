# AE Text Animation & MotionCraft Studio

AI-powered Motion Graphics Studio featuring a 60–120 FPS Canvas 2D / `OffscreenCanvas` preview engine, Gemini Video Recreation Studio (`Recreate Animation`), AI Motion Graphics Chat Assistant, Universal After Effects Export (`.jsx` ExtendScript, AE Expressions, Contextual Guide, sanitized `.json` backups), and an offline Personal Animation Library.

## Key Capabilities

- **Preview Performance Engine**: `requestAnimationFrame` loop targeting 30, 60, or hardware-dependent Adaptive refresh rates (`60–120+ FPS`), `OffscreenCanvas` background/staging buffers, cached character metrics, delta-time-independent evaluation, visibility pause, and DPR/ResizeObserver scaling.
- **AI Video Recreation Studio (`Recreate Animation`)**: Upload MP4/MOV/WebM, run local motion/transition burst detection and adaptive timestamped frame extraction, analyze via Gemini Files API (with automatic upload/status polling/cleanup) across 15 motion dimensions, reconstruct into the canonical editable `AnimationSpec`, and refine in Side-by-Side / Overlay / Opacity Slider / Frame-by-Frame Comparison with **Analyse Differences**.
- **AI Motion Graphics Chat Assistant**: Context-aware assistant connected to the live composition, keyframes, reference analysis, and versions, with Undo/Redo and confirmation prompts before applying major structural edits.
- **Universal Export System**: Generates live After Effects ExtendScript (`.jsx`), individual AE expressions (`Source Text`, `Position`, `Scale`, `Rotation`, `Opacity`, `Tracking`, `Text Animator`, `Expression Selector`), contextual installation guides, and API-key-sanitized JSON backups with syntax & compatibility validation.
- **Personal Animation Library**: Local IndexedDB library supporting thumbnails, search, categories, rename, duplicate, export/import, and offline reopening without Gemini.

## Secure Backend API (`/api`)

All Gemini API requests run through the hardened Express backend (`server/index.ts`, `server/geminiRoutes.ts`, `server/security.ts`) so your `GEMINI_API_KEY` stays server-side in `.env` and is **never** committed to GitHub or included in exported backups:

- **Strict CORS Policy**: Allows configured `ALLOWED_ORIGINS` and local dev/preview origins; rejects unauthorized cross-origin calls.
- **Rate Limiting**: Sliding-window per-IP throttling (`429 Retry-After`) on `/api/*` and `/api/gemini/*`.
- **Optional App Access Token**: Set `APP_ACCESS_TOKEN` in `.env` when hosting publicly to require `Authorization: Bearer <token>` or `x-app-access-token` using timing-safe comparison.
- **Security Headers & Secret Redaction**: Sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, validates video upload MIME/extensions, and strips any key patterns from error messages and project backups.

### API Endpoints

- `GET /api/health` — Service & security configuration status
- `GET /api/docs` — API endpoint catalog
- `GET /api/gemini/status` — Check server key & access-token status
- `POST /api/gemini/files/upload` — Upload video to Gemini Files API
- `GET /api/gemini/files/status` — Poll Gemini Files API processing status
- `DELETE /api/gemini/files` — Clean up remote uploaded file
- `POST /api/gemini/analyze-video` — 15-point structured motion analysis
- `POST /api/gemini/analyze-differences` — Compare reference vs recreated frames
- `POST /api/gemini/generate-from-prompt` — Generate canonical `AnimationSpec`
- `POST /api/gemini/chat` — AI Motion Graphics Chat Assistant

## Local Setup

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY inside .env (never commit .env)
npm run dev
```

On Windows PowerShell, use `npm.cmd`:

```powershell
npm.cmd run dev
```

## Syncing Updates to GitHub

A pre-commit secret guard (`scripts/check-secrets.mjs`) blocks accidental commits of `.env` or API keys. To run typecheck, tests, security scan, commit, and push updates in one step:

```powershell
npm.cmd run push -- "Describe your update"
```

You can also click **Push** inside the **AI Helper** panel (or ask `"push update to github"`) when running locally.

## Deploy Live (Render / Railway / Docker)

The repository includes `render.yaml`, `railway.toml`, and `Dockerfile` for full-stack deployment (serving the frontend + secure Express Gemini backend proxy):

- **Render**: Create a **Blueprint** or **Web Service** connected to `https://github.com/KamalenduChanda/AE-Text-Animation`, set `GEMINI_API_KEY` (and optional `APP_ACCESS_TOKEN`) in Render Environment Variables, and deploy (`npm ci && npm run build`, `npm start`).
- **Railway**: Connect the GitHub repo, set `GEMINI_API_KEY` and optional `APP_ACCESS_TOKEN`, and deploy automatically using `railway.toml`.
