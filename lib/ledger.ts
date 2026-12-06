import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hex } from 'viem';
import { randomId } from './crypto';
import type { Mode } from './demo-types';
import type { ExpectedPayment } from './purchase';

const hexHash = /^0x[0-9a-f]{64}$/;
const quotePattern = /^[A-Za-z0-9_-]{43}$/;

export type Recovery = {
  runId: string;
  mode: Mode;
  identitySource: 'local' | 'ens';
  sessionExpiry: number;
  payment: ExpectedPayment;
};

function syncDirectory(path: string) {
  const directory = openSync(path, 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}

export class Ledger {
  constructor(private readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }

  reserve(quote: string, commitment: Hex, hash: Hex, recovery?: Recovery) {
    if (!quotePattern.test(quote) || !hexHash.test(commitment) || !hexHash.test(hash)) throw new Error('PAYMENT_ID_INVALID');
    if (recovery && (!quotePattern.test(recovery.runId) || recovery.payment.commitment !== commitment)) throw new Error('RECOVERY_CONTEXT_INVALID');
    const quotePath = join(this.directory, `quote-${quote}.json`);
    const commitmentPath = join(this.directory, `commitment-${commitment}.json`);
    if (existsSync(quotePath) || existsSync(commitmentPath)) throw new Error('PAYMENT_ALREADY_RESERVED');
    const pendingPath = join(this.directory, `prepare-${randomId()}.tmp`);
    const file = openSync(pendingPath, 'wx', 0o600);
    try {
      try {
        writeFileSync(file, JSON.stringify({ quote, commitment, hash, recovery }));
        fsyncSync(file);
      } finally { closeSync(file); }
      // A partial reservation fails closed. Broadcast requires both links.
      linkSync(pendingPath, quotePath);
      linkSync(pendingPath, commitmentPath);
      if (recovery) linkSync(pendingPath, this.runPath(recovery.runId));
      syncDirectory(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('PAYMENT_ALREADY_RESERVED');
      throw error;
    } finally {
      unlinkSync(pendingPath);
    }
  }

  private runPath(runId: string) {
    if (!quotePattern.test(runId)) throw new Error('RECOVERY_CONTEXT_INVALID');
    return join(this.directory, `run-${runId}.json`);
  }

  unfinishedRuns(): (Recovery & { hash: Hex })[] {
    return readdirSync(this.directory).flatMap((file) => {
      const runId = /^run-([A-Za-z0-9_-]{43})\.json$/.exec(file)?.[1];
      if (!runId) return [];
      const { recovery, commitment, hash } = JSON.parse(readFileSync(this.runPath(runId), 'utf8'));
      if (recovery?.runId !== runId || recovery.payment?.commitment !== commitment ||
          !Number.isSafeInteger(recovery.sessionExpiry) || !hexHash.test(hash)) throw new Error('RECOVERY_CONTEXT_INVALID');
      return [{ ...recovery, hash }];
    });
  }

  finish(runId: string) {
    try {
      unlinkSync(this.runPath(runId));
      syncDirectory(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  hashFor(commitment: string): Hex | undefined {
    if (!hexHash.test(commitment)) throw new Error('PAYMENT_ID_INVALID');
    try {
      const record = JSON.parse(readFileSync(join(this.directory, `commitment-${commitment}.json`), 'utf8'));
      if (record.commitment !== commitment || typeof record.hash !== 'string' || !hexHash.test(record.hash)) {
        throw new Error('PAYMENT_RECORD_INVALID');
      }
      return record.hash as Hex;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
}
