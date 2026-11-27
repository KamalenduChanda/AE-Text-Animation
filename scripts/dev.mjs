import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function start(name, cmd, args) {
  const proc = spawn(cmd, args, {
    stdio: 'inherit',
    shell: isWin,
    env: process.env,
  });
  proc.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  return proc;
}

const server = start('server', npxCmd, ['tsx', 'watch', 'server/index.ts']);
const client = start('client', npxCmd, ['vite', '--port', '5173']);

function shutdown() {
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
