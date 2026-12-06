import { z } from 'zod';
import { allowed, json, readSmallJSON } from '../../../../lib/demo-http';
import { runDefi } from '../../../../lib/demo-server';
import { acquireRun, hosted } from '../../../../lib/hosted';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request) {
  if (!allowed(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const parsed = z.strictObject({ runId: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).safeParse(await readSmallJSON(request));
  if (!parsed.success) return json({ error: 'RUN_NOT_FOUND' }, 400);
  const lock = hosted() ? await acquireRun(request, 'defi') : { release: async () => {} };
  if ('error' in lock) return json({ error: lock.error }, lock.error === 'STORE_UNAVAILABLE' ? 503 : 429);
  try {
    return json(await runDefi(parsed.data.runId));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'DEFI_EXECUTION_UNAVAILABLE' }, 409);
  } finally {
    await lock.release();
  }
}
