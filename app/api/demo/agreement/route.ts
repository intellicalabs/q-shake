import { json, localOnly, privateHeaders, requestedRun } from '../../../../lib/demo-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  if (!localOnly(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const run = requestedRun(request);
  if (!run?.agreement || !run.snapshot.payment?.txHash) return json({ error: 'AGREEMENT_UNAVAILABLE' }, 404);
  return Response.json({ commitment: run.snapshot.payment.commitment, agreement: run.agreement }, {
    headers: { ...privateHeaders, 'Content-Disposition': 'attachment; filename="q-handshake-agreement.json"' },
  });
}
