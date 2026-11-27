import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { appAccessAuthMiddleware, redactSecrets } from './security.js';

function isLocalhostRequest(req: Request): boolean {
  const remote = req.socket.remoteAddress || '';
  return (
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote === '::ffff:127.0.0.1' ||
    process.env.ENABLE_LOCAL_GIT_PUSH === 'true'
  );
}

function getRepoRoot(): string {
  return process.cwd();
}

function hasGitRepo(root: string): boolean {
  return fs.existsSync(path.join(root, '.git'));
}

export function createGitSyncRouter(): express.Router {
  const router = express.Router();

  router.use(appAccessAuthMiddleware);

  router.get('/git-status', (req: Request, res: Response) => {
    const root = getRepoRoot();
    if (!hasGitRepo(root)) {
      res.json({
        available: false,
        reason: 'Not running inside a local Git workspace.',
      });
      return;
    }
    if (!isLocalhostRequest(req)) {
      res.json({
        available: false,
        reason: 'Git sync is restricted to local workspace sessions for security.',
      });
      return;
    }

    try {
      const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      const remoteUrl = execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      const porcelain = execFileSync('git', ['status', '--porcelain'], {
        cwd: root,
        encoding: 'utf8',
      })
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      res.json({
        available: true,
        branch,
        remoteUrl,
        hasChanges: porcelain.length > 0,
        changedFiles: porcelain,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Git status failed.';
      res.status(500).json({ available: false, reason: redactSecrets(msg) });
    }
  });

  router.post('/git-push', (req: Request, res: Response) => {
    const root = getRepoRoot();
    if (!isLocalhostRequest(req)) {
      res.status(403).json({
        error:
          'Direct Git push is restricted to localhost studio sessions for server security.',
      });
      return;
    }
    if (!hasGitRepo(root)) {
      res.status(400).json({
        error: 'No .git repository found in the current workspace.',
      });
      return;
    }

    const rawMessage = String((req.body as { message?: string })?.message || '').trim();
    const safeMsg = (
      rawMessage || `AI Helper sync update (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`
    )
      .replace(/["`$\\]/g, '')
      .slice(0, 140);

    try {
      const branch =
        execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
          cwd: root,
          encoding: 'utf8',
        }).trim() || 'main';

      execFileSync('git', ['add', '-A'], { cwd: root, encoding: 'utf8' });
      // Enforce secret scan before committing
      execFileSync('node', ['scripts/check-secrets.mjs'], {
        cwd: root,
        encoding: 'utf8',
      });

      const status = execFileSync('git', ['status', '--porcelain'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();

      let committed = false;
      if (status) {
        execFileSync('git', ['commit', '-m', safeMsg], {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, SKIP_AUTO_PUSH: '1' },
        });
        committed = true;
      }

      const pushOutput = execFileSync('git', ['push', '-u', 'origin', branch], {
        cwd: root,
        encoding: 'utf8',
      }).trim();

      const commitHash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();

      res.json({
        ok: true,
        branch,
        commitHash,
        committed,
        message: safeMsg,
        output: redactSecrets(pushOutput || `Pushed ${commitHash} to origin/${branch}`),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Git push failed.';
      res.status(500).json({ error: redactSecrets(msg) });
    }
  });

  return router;
}
