import { getRun } from './demo-server';

export const privateHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: privateHeaders });
}

export function localOnly(request: Request) {
  const host = request.headers.get('host');
  if (!host || !/^(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$/.test(host) ||
      request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  return origin ? origin === `http://${host}` : request.method === 'GET';
}

export function requestedRun(request: Request) {
  const id = new URL(request.url).searchParams.get('runId');
  return id && /^[A-Za-z0-9_-]{43}$/.test(id) ? getRun(id) : undefined;
}

export async function readSmallJSON(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return undefined;
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256) {
        await reader.cancel();
        return undefined;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    return undefined;
  } finally { reader.releaseLock(); }
}
