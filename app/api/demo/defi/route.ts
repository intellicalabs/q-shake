import { z } from 'zod';
import { json, localOnly, readSmallJSON } from '../../../../lib/demo-http';
import { runDefi } from '../../../../lib/demo-server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!localOnly(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const parsed = z.strictObject({ runId: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).safeParse(await readSmallJSON(request));
  if (!parsed.success) return json({ error: 'RUN_NOT_FOUND' }, 400);
  try {
    return json(await runDefi(parsed.data.runId));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'DEFI_EXECUTION_UNAVAILABLE' }, 409);
  }
}
