// Minimal Upstash Redis REST client for hosted mode. Every failure surfaces as STORE_UNAVAILABLE,
// so callers fail closed instead of running without the payment journal or rate limits.
export type RedisCommand = (string | number)[];
export type Redis = <T = unknown>(command: RedisCommand) => Promise<T>;

export function upstash(env: NodeJS.ProcessEnv = process.env): Redis {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return async <T>(command: RedisCommand) => {
    if (!url || !token) throw new Error('STORE_UNAVAILABLE');
    let body: { result?: T; error?: string };
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error('STORE_UNAVAILABLE');
      body = await response.json();
    } catch {
      throw new Error('STORE_UNAVAILABLE');
    }
    if (body.error !== undefined) throw new Error('STORE_UNAVAILABLE');
    return body.result as T;
  };
}

/** In-memory stand-in with the same command semantics, for tests and local hosted-mode checks. */
export function memoryRedis(): Redis {
  const values = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  return async <T>([name, ...args]: RedisCommand) => {
    const [key, value, ...flags] = args.map(String);
    switch (String(name).toUpperCase()) {
      case 'SET': {
        if (flags.map((flag) => flag.toUpperCase()).includes('NX') && values.has(key)) return null as T;
        values.set(key, value);
        return 'OK' as T;
      }
      case 'GET': return (values.get(key) ?? null) as T;
      case 'DEL': return (values.delete(key) ? 1 : 0) as T;
      case 'INCR': {
        const next = Number(values.get(key) ?? 0) + 1;
        values.set(key, String(next));
        return next as T;
      }
      case 'EXPIRE': case 'PEXPIRE': return 1 as T;
      case 'SADD': { const set = sets.get(key) ?? new Set(); set.add(value); sets.set(key, set); return 1 as T; }
      case 'SREM': return (sets.get(key)?.delete(value) ? 1 : 0) as T;
      case 'SMEMBERS': return [...(sets.get(key) ?? [])] as T;
      default: throw new Error(`UNSUPPORTED_COMMAND_${name}`);
    }
  };
}
