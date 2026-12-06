import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hex } from 'viem';
import { randomId } from './crypto';
import type { Redis } from './store';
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

/** Durable payment journal. Reserve before broadcast; never pay the same quote or commitment twice. */
export interface Journal {
  reserve(quote: string, commitment: Hex, hash: Hex, recovery?: Recovery): Promise<void>;
  unfinishedRuns(): Promise<(Recovery & { hash: Hex })[]>;
  finish(runId: string): Promise<void>;
  hashFor(commitment: string): Promise<Hex | undefined>;
}

function checkReservation(quote: string, commitment: Hex, hash: Hex, recovery?: Recovery) {
  if (!quotePattern.test(quote) || !hexHash.test(commitment) || !hexHash.test(hash)) throw new Error('PAYMENT_ID_INVALID');
  if (recovery && (!quotePattern.test(recovery.runId) || recovery.payment.commitment !== commitment)) throw new Error('RECOVERY_CONTEXT_INVALID');
}

function checkRecord(record: { recovery?: Recovery; commitment?: string; hash?: string }, runId: string) {
  const { recovery, commitment, hash } = record;
  if (recovery?.runId !== runId || recovery.payment?.commitment !== commitment ||
      !Number.isSafeInteger(recovery.sessionExpiry) || typeof hash !== 'string' || !hexHash.test(hash)) throw new Error('RECOVERY_CONTEXT_INVALID');
  return { ...recovery, hash: hash as Hex };
}

function checkHash(record: { commitment?: string; hash?: string }, commitment: string) {
  if (record.commitment !== commitment || typeof record.hash !== 'string' || !hexHash.test(record.hash)) {
    throw new Error('PAYMENT_RECORD_INVALID');
  }
  return record.hash as Hex;
}

export class Ledger implements Journal {
  constructor(private readonly directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }

  async reserve(quote: string, commitment: Hex, hash: Hex, recovery?: Recovery) {
    checkReservation(quote, commitment, hash, recovery);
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

  async unfinishedRuns(): Promise<(Recovery & { hash: Hex })[]> {
    return readdirSync(this.directory).flatMap((file) => {
      const runId = /^run-([A-Za-z0-9_-]{43})\.json$/.exec(file)?.[1];
      if (!runId) return [];
      return [checkRecord(JSON.parse(readFileSync(this.runPath(runId), 'utf8')), runId)];
    });
  }

  async finish(runId: string) {
    try {
      unlinkSync(this.runPath(runId));
      syncDirectory(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  async hashFor(commitment: string): Promise<Hex | undefined> {
    if (!hexHash.test(commitment)) throw new Error('PAYMENT_ID_INVALID');
    try {
      return checkHash(JSON.parse(readFileSync(join(this.directory, `commitment-${commitment}.json`), 'utf8')), commitment);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
}

/**
 * Hosted journal on Redis. Commitment is reserved first and quote second with SET NX, so a partial
 * reservation fails closed exactly like the file journal: the commitment can never be paid again.
 */
export class RedisLedger implements Journal {
  constructor(private readonly redis: Redis, private readonly prefix: string) {}

  async reserve(quote: string, commitment: Hex, hash: Hex, recovery?: Recovery) {
    checkReservation(quote, commitment, hash, recovery);
    const record = JSON.stringify({ quote, commitment, hash, recovery });
    if (await this.redis(['SET', `${this.prefix}:commitment:${commitment}`, record, 'NX']) !== 'OK' ||
        await this.redis(['SET', `${this.prefix}:quote:${quote}`, record, 'NX']) !== 'OK') {
      throw new Error('PAYMENT_ALREADY_RESERVED');
    }
    if (recovery) {
      await this.redis(['SET', `${this.prefix}:run:${recovery.runId}`, record]);
      await this.redis(['SADD', `${this.prefix}:runs`, recovery.runId]);
    }
  }

  async unfinishedRuns(): Promise<(Recovery & { hash: Hex })[]> {
    const ids = await this.redis<string[]>(['SMEMBERS', `${this.prefix}:runs`]);
    const runs = [];
    for (const runId of ids) {
      if (!quotePattern.test(runId)) throw new Error('RECOVERY_CONTEXT_INVALID');
      const raw = await this.redis<string | null>(['GET', `${this.prefix}:run:${runId}`]);
      if (raw) runs.push(checkRecord(JSON.parse(raw), runId));
    }
    return runs;
  }

  async finish(runId: string) {
    if (!quotePattern.test(runId)) throw new Error('RECOVERY_CONTEXT_INVALID');
    await this.redis(['DEL', `${this.prefix}:run:${runId}`]);
    await this.redis(['SREM', `${this.prefix}:runs`, runId]);
  }

  async hashFor(commitment: string): Promise<Hex | undefined> {
    if (!hexHash.test(commitment)) throw new Error('PAYMENT_ID_INVALID');
    const raw = await this.redis<string | null>(['GET', `${this.prefix}:commitment:${commitment}`]);
    return raw ? checkHash(JSON.parse(raw), commitment) : undefined;
  }
}
