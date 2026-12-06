import { allowed, json, privateHeaders, requestedRun } from '../../../../lib/demo-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!allowed(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const run = await requestedRun(request).catch(() => undefined);
  if (!run?.agreement || !run.snapshot.payment?.txHash) return json({ error: 'AGREEMENT_UNAVAILABLE' }, 404);
  return Response.json({ commitment: run.snapshot.payment.commitment, agreement: run.agreement }, {
    headers: { ...privateHeaders, 'Content-Disposition': 'attachment; filename="q-handshake-agreement.json"' },
  });
}
