import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { join } from 'node:path';

const directory = join(process.cwd(), 'local-data');
const [command, ...args] = process.argv.slice(2);
if (command !== 'dev' && command !== 'start') throw new Error('Expected dev or start');

function preventRemoteBinding() {
  for (const arg of args) {
    if (arg === '-H' || arg.startsWith('-H=') || /^-H.+/.test(arg) || arg.startsWith('--hostname')) {
      throw new Error('Q-Handshake binds to loopback only.');
    }
  }
}

async function readOptional(path) {
  try { return await readFile(path, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

preventRemoteBinding();
try { loadEnvFile('.env.local'); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (process.env.QH_SETTLEMENT && process.env.QH_SETTLEMENT !== 'hedera') {
  throw new Error('Q-Handshake settles on Hedera Testnet only. Unset QH_SETTLEMENT or set it to hedera.');
}
process.umask(0o077);
await mkdir(directory, { recursive: true, mode: 0o700 });
const lockPath = join(directory, 'demo.pid');
const { open, unlink } = await import('node:fs/promises');
let lock;
try {
  lock = await open(lockPath, 'wx', 0o600);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('A local demo owns local-data/demo.pid. Check the recorded process before clearing a stale lock.');
  process.exit(1);
}
await lock.writeFile(String(process.pid));
await lock.close();

let next;
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  next?.kill('SIGTERM');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
function startNext(env) {
  next = spawn('next', [command, ...args, '--hostname', '127.0.0.1'], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  return new Promise((resolve) => {
    next.once('close', resolve);
    next.once('error', () => resolve(1));
  });
}

try {
  if (!await readOptional(join(directory, 'hedera-deployment.json'))) {
    throw new Error('Run pnpm hedera:testnet deploy before starting the Testnet demo.');
  }
  console.info('Hedera Testnet settlement. Simulated buyer.');
  if (!stopping) {
    const code = await startNext({ QH_HEDERA_LOCAL: '1' });
    if (!stopping && code !== 0) process.exitCode = code ?? 1;
  }
} catch (error) {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
  stop();
} finally {
  await unlink(lockPath);
}
