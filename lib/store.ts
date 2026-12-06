// Minimal Upstash Redis REST client for hosted mode. Every failure surfaces as STORE_UNAVAILABLE,
// so callers fail closed instead of running without the payment journal or rate limits.
export type RedisCommand = (string | number)[];
export type Redis = <T = unknown>(command: RedisCommand) => Promise<T>;

/**
 * Finds Upstash REST credentials under the names the Vercel integration may use: KV_REST_API_*,
 * UPSTASH_REDIS_REST_*, either with a custom prefix, or derived from an Upstash rediss:// URL.
 */
export function upstashCredentials(env: Record<string, string | undefined> = process.env): { url: string; token: string } | undefined {
  for (const [urlName, tokenName] of [['KV_REST_API_URL', 'KV_REST_API_TOKEN'], ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']]) {
    for (const name of Object.keys(env).sort()) {
      if (name !== urlName && !name.endsWith(`_${urlName}`)) continue;
      const url = env[name];
      const token = env[name.slice(0, name.length - urlName.length) + tokenName];
      if (url?.startsWith('https://') && token) return { url, token };
    }
  }
  for (const name of Object.keys(env).sort()) {
    if (!/(^|_)(REDIS_URL|KV_URL)$/.test(name)) continue;
    try {
      const parsed = new URL(env[name] ?? '');
      if (parsed.protocol === 'rediss:' && parsed.hostname.endsWith('.upstash.io') && parsed.password) {
        return { url: `https://${parsed.hostname}`, token: decodeURIComponent(parsed.password) };
      }
    } catch { /* Not a URL. */ }
  }
  return undefined;
}

export function upstash(env: Record<string, string | undefined> = process.env): Redis {
  const credentials = upstashCredentials(env);
  const url = credentials?.url;
  const token = credentials?.token;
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
