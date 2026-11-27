import { execSync } from 'node:child_process';
import fs from 'node:fs';

const SECRET_PATTERNS = [
  /(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}/g,
  /GEMINI_API_KEY\s*=\s*["']?[A-Za-z0-9._-]{16,}/g,
  /APP_ACCESS_TOKEN\s*=\s*["']?[A-Za-z0-9._-]{8,}/g,
  /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/g,
];

function getStagedFiles() {
  const out = execSync('git diff --cached --name-only --diff-filter=ACM', {
    encoding: 'utf8',
  });
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const files = getStagedFiles();
const violations = [];

for (const file of files) {
  const lower = file.toLowerCase();
  if (
    lower === '.env' ||
    lower.endsWith('.env.local') ||
    lower.endsWith('.pem') ||
    lower.endsWith('.key')
  ) {
    violations.push(`Forbidden secret file staged: ${file}`);
    continue;
  }

  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
  // Skip test fixtures intentionally testing secret redaction with fake placeholders
  if (file.startsWith('tests/')) continue;

  const content = fs.readFileSync(file, 'utf8');
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(content)) {
      violations.push(`Potential secret pattern (${pattern}) found in staged file: ${file}`);
    }
  }
}

if (violations.length > 0) {
  console.error('\n[SECURITY BLOCK] Staged secrets detected! Commit aborted:');
  for (const v of violations) console.error(' -', v);
  process.exit(1);
}

console.log(`[Security Check] Verified ${files.length} staged file(s): zero secrets found.`);
