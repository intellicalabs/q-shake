import { json, localOnly, privateHeaders, requestedRun } from '../../../../lib/demo-http';
import { terminal } from '../../../../lib/demo-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  if (!localOnly(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const run = requestedRun(request);
  if (!run) return json({ error: 'RUN_NOT_FOUND' }, 404);

  const last = request.headers.get('last-event-id');
  let cursor = last && /^[0-9]{1,4}$/.test(last) ? Number(last) : 0;
  const encoder = new TextEncoder();
  let ticker: ReturnType<typeof setInterval> | undefined;
  let abort: (() => void) | undefined;
  function stop() {
    clearInterval(ticker);
    if (abort) request.signal.removeEventListener('abort', abort);
  }

  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => { stop(); controller.close(); };
      request.signal.addEventListener('abort', abort, { once: true });
      if (request.signal.aborted) { abort(); return; }
      let heartbeat = Date.now();
      const flush = () => {
        for (const event of run.snapshot.events) {
          if (event.id <= cursor) continue;
          controller.enqueue(encoder.encode(`id: ${event.id}\nevent: progress\ndata: ${JSON.stringify(event)}\n\n`));
          cursor = event.id;
        }
        if (terminal(run.snapshot.state)) {
          controller.enqueue(encoder.encode('event: complete\ndata: {}\n\n'));
          abort?.();
        } else if (Date.now() - heartbeat >= 10_000) {
          heartbeat = Date.now();
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        }
      };
      ticker = setInterval(flush, 200);
      flush();
    },
    cancel: stop,
  }), {
    headers: { ...privateHeaders, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' },
  });
}
