import { execSync } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function run(cmd, extraEnv = {}) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...extraEnv } });
}

const commitMsg =
  process.argv.slice(2).join(' ').trim() ||
  `Update AE Text Animation Studio (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`;

// 1. Verify code quality & tests before pushing
run(`${npmCmd} run typecheck`);
run(`${npmCmd} test`);

// 2. Stage all non-ignored updates (.env is blocked by .gitignore + check-secrets)
run('git add -A');

// 3. Scan staged changes for secrets before committing
run('node scripts/check-secrets.mjs');

// 4. Commit if there are staged changes
const status = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
if (status) {
  const safeMsg = commitMsg.replace(/"/g, '\\"');
  run(`git commit -m "${safeMsg}"`, { SKIP_AUTO_PUSH: '1' });
} else {
  console.log('\n[Sync] Working tree clean; pushing existing commits if ahead...');
}

// 5. Push to GitHub origin main
run('git push -u origin main');
console.log('\n[Sync] Successfully pushed latest updates to GitHub (origin/main).');
