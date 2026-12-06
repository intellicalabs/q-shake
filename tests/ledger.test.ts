import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Ledger } from '../lib/ledger';

test('retains the prepared transaction hash across restarts and refuses duplicate quote or commitment', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'qh-ledger-'));
  try {
    const quote = Buffer.alloc(32, 1).toString('base64url');
    const commitment = `0x${'a'.repeat(64)}` as const;
    const hash = `0x${'b'.repeat(64)}` as const;
    const ledger = new Ledger(folder);
    await ledger.reserve(quote, commitment, hash);
    const reopened = new Ledger(folder);
    expect(await reopened.hashFor(commitment)).toBe(hash);
    await expect(reopened.reserve(quote, `0x${'c'.repeat(64)}`, hash)).rejects.toThrow('PAYMENT_ALREADY_RESERVED');
    await expect(reopened.reserve(Buffer.alloc(32, 2).toString('base64url'), commitment, hash)).rejects.toThrow('PAYMENT_ALREADY_RESERVED');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('restarts with the original run and receipt expectations until it is marked terminal', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'qh-ledger-'));
  try {
    const runId = Buffer.alloc(32, 3).toString('base64url');
    const quote = Buffer.alloc(32, 4).toString('base64url');
    const commitment = `0x${'a'.repeat(64)}` as const;
    const hash = `0x${'b'.repeat(64)}` as const;
    const recovery = {
      runId, mode: 'normal', identitySource: 'local', sessionExpiry: Date.now() + 300_000,
      payment: {
        commitment, chainId: '31337', settlementContract: `0x${'1'.repeat(40)}`,
        payer: `0x${'2'.repeat(40)}`, payee: `0x${'3'.repeat(40)}`, amountAtomic: '150',
      },
    } as const;
    await new Ledger(folder).reserve(quote, commitment, hash, recovery);
    const reopened = new Ledger(folder);
    expect(await reopened.unfinishedRuns()).toEqual([{ ...recovery, hash }]);
    await reopened.finish(runId);
    expect(await new Ledger(folder).unfinishedRuns()).toEqual([]);
    expect(await reopened.hashFor(commitment)).toBe(hash);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
