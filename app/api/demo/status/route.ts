import { json, localOnly, requestedRun } from '../../../../lib/demo-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  if (!localOnly(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const run = requestedRun(request);
  return run ? json(run.snapshot) : json({ error: 'RUN_NOT_FOUND' }, 404);
}
