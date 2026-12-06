import type Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claudeDecision } from '../lib/decision';
import { acquireRun, useStore } from '../lib/hosted';
import { RedisLedger } from '../lib/ledger';
import { memoryRedis, type Redis } from '../lib/store';

function reply(text: string, stop: Anthropic.Beta.BetaMessage['stop_reason'] = 'end_turn') {
  return { stop_reason: stop, content: [{ type: 'text', text }] } as unknown as Anthropic.Beta.BetaMessage;
}

describe('Claude decision model', () => {
  it('returns a validated decision and sends the fixed request shape', async () => {
    const create = vi.fn<(body: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>>(async () => reply('{"shouldSwap":true,"reason":"Report is bullish and impact is low."}'));
    const decision = await claudeDecision(create).decide('{"report":"r"}');
    expect(decision).toEqual({ shouldSwap: true, reason: 'Report is bullish and impact is low.' });
    const body = create.mock.calls[0][0];
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.fallbacks).toBe('default');
    expect(body.output_config?.format?.type).toBe('json_schema');
    expect(body).not.toHaveProperty('tool_choice');
  });

  it.each([
    ['malformed JSON', reply('swap it')],
    ['extra fields', reply('{"shouldSwap":true,"reason":"x","amount":"5"}')],
    ['a refusal', reply('', 'refusal')],
    ['a truncated reply', reply('{"shouldSwap":tr', 'max_tokens')],
  ])('never trades on %s', async (_label, message) => {
    await expect(claudeDecision(async () => message).decide('{}')).rejects.toThrow('DEFI_MODEL_UNAVAILABLE');
  });

  it('maps API errors to an unavailable model', async () => {
    await expect(claudeDecision(async () => { throw new Error('529 overloaded'); }).decide('{}')).rejects.toThrow('DEFI_MODEL_UNAVAILABLE');
  });
});

describe('Redis payment journal', () => {
  const commitment = `0x${'a'.repeat(64)}` as const;
  const hash = `0x${'b'.repeat(64)}` as const;
  const quote = Buffer.alloc(32, 1).toString('base64url');

  it('reserves once and refuses a second quote or commitment', async () => {
    const ledger = new RedisLedger(memoryRedis(), 'test');
    await ledger.reserve(quote, commitment, hash);
    expect(await ledger.hashFor(commitment)).toBe(hash);
    await expect(ledger.reserve(quote, `0x${'c'.repeat(64)}`, hash)).rejects.toThrow('PAYMENT_ALREADY_RESERVED');
    await expect(ledger.reserve(Buffer.alloc(32, 2).toString('base64url'), commitment, hash)).rejects.toThrow('PAYMENT_ALREADY_RESERVED');
  });

  it('tracks and finishes recoverable runs', async () => {
    const ledger = new RedisLedger(memoryRedis(), 'test');
    const runId = Buffer.alloc(32, 3).toString('base64url');
    const recovery = { runId, mode: 'normal' as const, identitySource: 'ens' as const, sessionExpiry: Date.now() + 1_000,
      payment: { commitment, chainId: '296', settlementContract: `0x${'1'.repeat(40)}`, payer: `0x${'2'.repeat(40)}`, payee: `0x${'3'.repeat(40)}`, amountAtomic: '1000000' } };
    await ledger.reserve(quote, commitment, hash, recovery);
    expect(await ledger.unfinishedRuns()).toEqual([{ ...recovery, hash }]);
    await ledger.finish(runId);
    expect(await ledger.unfinishedRuns()).toEqual([]);
    expect(await ledger.hashFor(commitment)).toBe(hash);
  });
});

describe('hosted run limits', () => {
  const request = (ip: string) => new Request('https://example.test/api/demo/run', { method: 'POST', headers: { 'x-real-ip': ip } });
  afterEach(() => { delete process.env.QH_DAILY_RUN_LIMIT; });

  it('allows one run at a time and releases the lock', async () => {
    useStore(memoryRedis());
    const first = await acquireRun(request('1.1.1.1'), 'run');
    expect('release' in first).toBe(true);
    expect(await acquireRun(request('2.2.2.2'), 'run')).toEqual({ error: 'RUN_BUSY_OR_RATE_LIMITED' });
    if ('release' in first) await first.release();
    expect('release' in await acquireRun(request('2.2.2.2'), 'run')).toBe(true);
  });

  it('enforces the per-visitor hourly limit and the daily cap', async () => {
    useStore(memoryRedis());
    for (let index = 0; index < 6; index++) {
      const lock = await acquireRun(request('9.9.9.9'), 'run');
      if (!('release' in lock)) throw new Error(`run ${index} refused`);
      await lock.release();
    }
    expect(await acquireRun(request('9.9.9.9'), 'run')).toEqual({ error: 'RUN_BUSY_OR_RATE_LIMITED' });

    useStore(memoryRedis());
    process.env.QH_DAILY_RUN_LIMIT = '1';
    const one = await acquireRun(request('3.3.3.3'), 'run');
    if ('release' in one) await one.release();
    expect(await acquireRun(request('4.4.4.4'), 'run')).toEqual({ error: 'RUN_BUSY_OR_RATE_LIMITED' });
  });

  it('refuses every run when the store is unreachable', async () => {
    const broken: Redis = async () => { throw new Error('STORE_UNAVAILABLE'); };
    useStore(broken);
    expect(await acquireRun(request('5.5.5.5'), 'run')).toEqual({ error: 'STORE_UNAVAILABLE' });
  });
});

describe('Upstash credential discovery', () => {
  it('reads standard, prefixed and rediss:// forms', async () => {
    const { upstashCredentials } = await import('../lib/store');
    expect(upstashCredentials({ KV_REST_API_URL: 'https://a.upstash.io', KV_REST_API_TOKEN: 't1' })).toEqual({ url: 'https://a.upstash.io', token: 't1' });
    expect(upstashCredentials({ STORAGE_KV_REST_API_URL: 'https://b.upstash.io', STORAGE_KV_REST_API_TOKEN: 't2' })).toEqual({ url: 'https://b.upstash.io', token: 't2' });
    expect(upstashCredentials({ REDIS_URL: 'rediss://default:t3@c.upstash.io:6379' })).toEqual({ url: 'https://c.upstash.io', token: 't3' });
    expect(upstashCredentials({ REDIS_URL: 'redis://default:x@redis-123.cloud.redislabs.com:6379' })).toBeUndefined();
  });
});
