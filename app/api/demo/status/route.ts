import { allowed, json, requestedRun } from '../../../../lib/demo-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!allowed(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  try {
    const run = await requestedRun(request);
    return run ? json(run.snapshot) : json({ error: 'RUN_NOT_FOUND' }, 404);
  } catch {
    return json({ error: 'STORE_UNAVAILABLE' }, 503);
  }
}
