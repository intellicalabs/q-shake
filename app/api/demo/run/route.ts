import { after } from 'next/server';
import { z } from 'zod';
import { allowed, json, privateHeaders, readSmallJSON } from '../../../../lib/demo-http';
import { startHostedRun, startRun, terminal } from '../../../../lib/demo-server';
import { modes } from '../../../../lib/demo-types';
import { acquireRun, hosted } from '../../../../lib/hosted';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(request: Request) {
  if (!allowed(request)) return json({ error: 'LOCAL_OPERATOR_REQUIRED' }, 403);
  const parsed = z.strictObject({ mode: z.enum(modes) }).safeParse(await readSmallJSON(request));
  if (!parsed.success) return json({ error: 'INVALID_DEMO_MODE' }, 400);
  if (!hosted()) {
    const runId = startRun(parsed.data.mode);
    return runId ? json({ runId }, 202) : json({ error: 'RUN_BUSY_OR_RATE_LIMITED' }, 429);
  }

  // Hosted: run inside this request and stream progress back, so no state has to cross instances mid-run.
  const lock = await acquireRun(request, 'run');
  if ('error' in lock) return json({ error: lock.error }, lock.error === 'STORE_UNAVAILABLE' ? 503 : 429);
  const { run, done } = startHostedRun(parsed.data.mode);
  const finished = done.finally(lock.release);
  after(() => finished.catch(() => undefined));
  const encoder = new TextEncoder();
  let cursor = 0;
  return new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown, id?: number) => {
        try {
          controller.enqueue(encoder.encode(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch { /* The browser left; the run continues and is saved. */ }
      };
      const flush = () => {
        for (const event of run.snapshot.events) {
          if (event.id <= cursor) continue;
          send('progress', event, event.id);
          cursor = event.id;
        }
      };
      send('started', { runId: run.snapshot.id });
      let settled = false;
      finished.then(() => { settled = true; }, () => { settled = true; });
      while (!settled) {
        flush();
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      flush();
      send(terminal(run.snapshot.state) ? 'complete' : 'failed', {});
      try { controller.close(); } catch { /* Already closed. */ }
    },
  }), { headers: { ...privateHeaders, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' } });
}
