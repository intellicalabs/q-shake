import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { identity, randomId } from './crypto';

export function provisionAgent(root: string, role: 'buyer' | 'seller', name: string) {
  const directory = join(root, role);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const seedPath = join(directory, 'ml-dsa65.key');
  const pinPath = join(directory, 'ml-dsa65.pin');

  function provision(path: string, bytes: Buffer | Uint8Array) {
    const pending = join(directory, randomId());
    const file = openSync(pending, 'wx', 0o600);
    try {
      try { writeFileSync(file, bytes); fsyncSync(file); } finally { closeSync(file); }
      try { linkSync(pending, path); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally {
      unlinkSync(pending);
    }
  }

  let stored: Buffer;
  try { stored = readFileSync(seedPath); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const seed = randomBytes(32);
    try { provision(seedPath, seed); } finally { seed.fill(0); }
    stored = readFileSync(seedPath);
  }
  let agent: ReturnType<typeof identity>;
  try { agent = identity(stored); } finally { stored.fill(0); }
  try { readFileSync(pinPath); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    provision(pinPath, agent.publicKey);
  }
  return { agent: { name, ...agent }, pin: readFileSync(pinPath) };
}

/** Hosted mode: rebuild a provisioned identity from its base64 seed in an env var. Writes nothing to disk. */
export function agentFromSeed(seedBase64: string | undefined, name: string) {
  const seed = Buffer.from((seedBase64 ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim(), 'base64');
  if (seed.length !== 32) {
    seed.fill(0);
    throw new Error('HOSTED_AGENT_SEED_INVALID');
  }
  let agent: ReturnType<typeof identity>;
  try { agent = identity(seed); } finally { seed.fill(0); }
  return { agent: { name, ...agent }, pin: Buffer.from(agent.publicKey) };
}
