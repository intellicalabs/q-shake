import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { loadEnvFile } from 'node:process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createPublicClient, createTestClient, createWalletClient, http, keccak256, parseEther } from 'viem';
import { foundry } from 'viem/chains';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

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

async function ephemeralPort() {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

preventRemoteBinding();
try { loadEnvFile('.env.local'); } catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const settlement = process.env.QH_SETTLEMENT || 'anvil';
if (!['anvil', 'hedera'].includes(settlement)) throw new Error('QH_SETTLEMENT must be anvil or hedera.');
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

let anvil;
let next;
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  next?.kill('SIGTERM');
  anvil?.kill('SIGTERM');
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
  if (settlement === 'hedera') {
    if (!await readOptional(join(directory, 'hedera-deployment.json'))) {
      throw new Error('Run pnpm hedera:testnet deploy before starting the Testnet demo.');
    }
    console.info('Hedera Testnet settlement. Simulated buyer.');
    if (!stopping) {
      const code = await startNext({ QH_HEDERA_LOCAL: '1' });
      if (!stopping && code !== 0) process.exitCode = code ?? 1;
    }
  } else {
    await startAnvil();
  }
} catch (error) {
  console.error(error.shortMessage ?? error.message);
  process.exitCode = 1;
  stop();
  if (anvil && anvil.exitCode === null && anvil.signalCode === null) {
    await new Promise((resolve) => anvil.once('close', resolve));
  }
} finally {
  await unlink(lockPath);
}

async function startAnvil() {
  const compiled = spawnSync('forge', ['build'], { stdio: 'inherit' });
  if (compiled.status !== 0) throw new Error('Foundry could not compile Settlement.');
  const artifact = JSON.parse(await readFile('out/Settlement.sol/Settlement.json', 'utf8'));
  const keyPath = join(directory, 'anvil-buyer.key');
  let key = await readOptional(keyPath);
  if (!key) {
    key = generatePrivateKey();
    await writeFile(keyPath, key, { mode: 0o600, flag: 'wx' });
  }
  const payeePath = join(directory, 'anvil-payee.txt');
  let payee = await readOptional(payeePath);
  if (!payee) {
    payee = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    await writeFile(payeePath, payee, { mode: 0o600, flag: 'wx' });
  }
  const account = privateKeyToAccount(key);
  const port = await ephemeralPort();
  anvil = spawn('anvil', [
    '--host', '127.0.0.1', '--port', String(port), '--chain-id', String(foundry.id),
    '--accounts', '0', '--quiet', '--state', join(directory, 'anvil-state.json'),
    '--state-interval', '1', '--preserve-historical-states',
  ], { stdio: ['ignore', 'ignore', 'inherit'] });
  const anvilDone = new Promise((resolve) => {
    anvil.once('close', resolve);
    anvil.once('error', () => resolve(1));
  });
  const rpc = `http://127.0.0.1:${port}`;
  const transport = http(rpc, { timeout: 1_000, retryCount: 0 });
  const client = createPublicClient({ chain: foundry, transport });
  let online = false;
  for (let attempt = 0; attempt < 40 && !stopping && anvil.exitCode === null; attempt++) {
    if (await client.getChainId().catch(() => undefined) === foundry.id) { online = true; break; }
    await delay(100);
  }
  if (!online) throw new Error('Local Anvil RPC did not start.');
  const codeHash = keccak256(artifact.deployedBytecode.object);
  const contractFile = join(directory, 'anvil-contract.txt');
  let contract = await readOptional(contractFile);
  let code = contract && await client.getCode({ address: contract });
  if (!code || codeHash !== keccak256(code)) {
    const testClient = createTestClient({ mode: 'anvil', chain: foundry, transport });
    await testClient.setBalance({ address: account.address, value: parseEther('100') });
    const wallet = createWalletClient({ account, chain: foundry, transport });
    const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode.object });
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 10_000 });
    if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error('Anvil settlement deployment failed.');
    contract = receipt.contractAddress.toLowerCase();
    code = await client.getCode({ address: contract });
    if (!code || codeHash !== keccak256(code)) throw new Error('Anvil settlement bytecode mismatch.');
    await writeFile(contractFile, contract, { mode: 0o600 });
    console.info(`Local Anvil deployed ${contract} in ${hash} (gas ${receipt.gasUsed}).`);
  }
  if (!stopping) {
    await writeFile(join(directory, 'anvil-rpc.txt'), rpc, { mode: 0o600 });
    console.info('Local settlement on Anvil. Test balances only.');
    const nextDone = startNext({
      QH_ANVIL_RPC: rpc, QH_ANVIL_CONTRACT: contract, QH_ANVIL_CODE_HASH: codeHash, QH_ANVIL_PAYEE: payee,
    });
    const code = await Promise.race([nextDone, anvilDone]);
    if (!stopping && code !== 0) process.exitCode = code ?? 1;
    stop();
    await Promise.all([nextDone, anvilDone]);
  } else {
    await anvilDone;
  }
}
