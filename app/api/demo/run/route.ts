import { z } from 'zod';
import { json, localOnly, readSmallJSON } from '../../../../lib/demo-http';
import { startRun } from '../../../../lib/demo-server';
import { modes } from '../../../../lib/demo-types';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!localOnly(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const parsed = z.strictObject({ mode: z.enum(modes) }).safeParse(await readSmallJSON(request));
  if (!parsed.success) return json({ error: 'INVALID_DEMO_MODE' }, 400);
  const runId = startRun(parsed.data.mode);
  return runId ? json({ runId }, 202) : json({ error: 'RUN_BUSY_OR_RATE_LIMITED' }, 429);
}
