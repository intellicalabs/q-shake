import { createHash } from 'node:crypto';
import { z } from 'zod';
import { address, parse } from './schemas';
import { upstash, type Redis } from './store';

/** Hosted mode (Vercel): secrets from env, shared state in Redis, public routes with rate limits. */
export const hosted = () => process.env.QH_HOSTED === '1';

const hex32 = z.custom<`0x${string}`>((value) => typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value));

let client: Redis | undefined;
export function store(): Redis {
  return client ??= upstash();
}
/** Test hook: swap the store for an in-memory one. */
export function useStore(redis: Redis) {
  client = redis;
}

export function hostedSecrets() {
  const key = (process.env.HEDERA_BUYER_KEY ?? '').trim().replace(/^0x/i, '');
  return {
    buyerKey: parse(hex32, `0x${key}`, 'HOSTED_CONFIG_INVALID'),
    sellerAddress: parse(address, process.env.HEDERA_SELLER_ADDRESS?.trim().toLowerCase(), 'HOSTED_CONFIG_INVALID'),
    contract: parse(address, process.env.HEDERA_SETTLEMENT_CONTRACT?.trim().toLowerCase(), 'HOSTED_CONFIG_INVALID'),
    runtimeCodeHash: parse(hex32, process.env.HEDERA_SETTLEMENT_CODE_HASH?.trim(), 'HOSTED_CONFIG_INVALID'),
    ensPayee: parse(address, process.env.ENS_PAYEE_ADDRESS?.trim().toLowerCase(), 'HOSTED_CONFIG_INVALID'),
  };
}

const lockKey = 'qh:lock';
const lockMs = 240_000;
const perVisitorPerHour = 6;

function visitor(request: Request) {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  // Only a hash is stored, never the raw address.
  return createHash('sha256').update(`qh-visitor:${ip}`).digest('base64url').slice(0, 22);
}

/**
 * One purchase or swap at a time across all instances, a per-visitor hourly limit, and a daily cap.
 * Any store failure refuses the run. Returns a release function, or the refusal code.
 */
export async function acquireRun(request: Request, kind: 'run' | 'defi'): Promise<{ release: () => Promise<void> } | { error: string }> {
  const redis = store();
  const token = createHash('sha256').update(`${Date.now()}:${Math.random()}`).digest('hex');
  try {
    if (await redis(['SET', lockKey, token, 'NX', 'PX', lockMs]) !== 'OK') return { error: 'RUN_BUSY_OR_RATE_LIMITED' };
    const release = async () => {
      try {
        if (await redis<string | null>(['GET', lockKey]) === token) await redis(['DEL', lockKey]);
      } catch { /* The lock expires on its own. */ }
    };
    if (kind === 'run') {
      const hour = Math.floor(Date.now() / 3_600_000);
      const visitorKey = `qh:visitor:${visitor(request)}:${hour}`;
      const visits = await redis<number>(['INCR', visitorKey]);
      await redis(['EXPIRE', visitorKey, 3_600]);
      const day = new Date().toISOString().slice(0, 10);
      const dailyKey = `qh:day:${day}`;
      const today = await redis<number>(['INCR', dailyKey]);
      await redis(['EXPIRE', dailyKey, 172_800]);
      const limit = Number(process.env.QH_DAILY_RUN_LIMIT || 50);
      if (visits > perVisitorPerHour || !Number.isSafeInteger(limit) || today > limit) {
        await release();
        return { error: 'RUN_BUSY_OR_RATE_LIMITED' };
      }
    }
    return { release };
  } catch {
    return { error: 'STORE_UNAVAILABLE' };
  }
}

const runTtlSeconds = 3_600;
export async function saveRun<T>(id: string, run: T) {
  await store()(['SET', `qh:run:${id}`, JSON.stringify(run), 'EX', runTtlSeconds]);
}
export async function loadRun<T>(id: string): Promise<T | undefined> {
  const raw = await store()<string | null>(['GET', `qh:run:${id}`]);
  return raw ? JSON.parse(raw) as T : undefined;
}
