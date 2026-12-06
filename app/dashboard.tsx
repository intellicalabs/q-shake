'use client';

import { formatUnits } from 'viem/utils';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { modes, type DefiResult, type DemoEvent, type Mode, type Snapshot, type Stage, type SettlementSource } from '../lib/demo-types';
import { TopBar } from './top-bar';

const scenarios: Record<Mode, { label: string; detail: string }> = {
  normal: { label: 'Normal', detail: 'Run the signed purchase through settlement and encrypted delivery.' },
  intercept: { label: 'Intercept', detail: 'Capture the delivery packet and try to decrypt it using an unrelated key.' },
  impersonate: { label: 'Impersonate', detail: 'Check a replacement signature against the pinned seller key.' },
  tamper: { label: 'Tamper', detail: 'Change the signed amount and let the buyer verify the quote.' },
};

const pipeline = [
  { label: 'Discover', detail: 'Resolve service and pinned identity', done: 'authenticating' },
  { label: 'Secure', detail: 'Establish and confirm directional keys', done: 'secured' },
  { label: 'Authenticate', detail: 'Verify the signed quote and acceptance', done: 'quote_verified' },
  { label: 'Pay', detail: 'Match the payment receipt to the agreement', done: 'paid' },
  { label: 'Receive', detail: 'Decrypt the research briefing', done: 'delivered' },
] as const;
const terminal = (state?: Stage) => state === 'delivered' || state === 'rejected' || state === 'failed';

const readableError: Record<string, string> = {
  SELLER_SIGNATURE_INVALID: 'Pinned seller key rejected the replacement signature.',
  QUOTE_SIGNATURE_INVALID: 'Quote signature rejected the modified amount.',
  RUN_BUSY_OR_RATE_LIMITED: 'Another run is in progress or the run limit was reached. Try again in a minute.',
  STORE_UNAVAILABLE: 'The payment journal is unreachable, so no run was started.',
  HOSTED_CONFIG_INVALID: 'The hosted deployment is missing settlement configuration.',
  HOSTED_AGENT_SEED_INVALID: 'The hosted deployment is missing agent identity configuration.',
  DELIVERY_SESSION_LOST: 'The payment is confirmed. Restart discarded the encrypted delivery session.',
  PAYMENT_STATUS_UNCONFIRMED: 'The original payment could not be confirmed. No transaction was resubmitted.',
  PAYMENT_SUBMISSION_REJECTED: 'The settlement network rejected the transaction.',
  DEMO_RUNTIME_FAILED: 'The demo stopped. Check the local configuration and server.',
  DEMO_MODE_UNAVAILABLE: 'Choose local or ENS discovery.',
  ENS_PIN_MISMATCH: 'The ENS records did not match the pinned seller key.',
  ENS_PIN_CONFIG_MISMATCH: 'The configured key fingerprints did not match the provisioned pins.',
};

type Tone = 'ok' | 'pending' | 'fail' | 'idle';
const tagText: Record<Tone, string> = { ok: '[ OK ]', pending: '[ .. ]', fail: '[FAIL]', idle: '[ -- ]' };
const toneLabel: Record<Tone, string> = { ok: 'Verified', pending: 'In progress', fail: 'Stopped', idle: 'Waiting' };

function Tag({ tone }: { tone: Tone }) {
  return (
    <span className={`tag ${tone}`}>
      {tone === 'pending' ? <>[ ..<span className="cursor" aria-hidden="true">▌</span>]</> : tagText[tone]}
      <span className="sr-only"> {toneLabel[tone]}</span>
    </span>
  );
}

const short = (value: string) => value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value;

function CipherDump({ text }: { text: string }) {
  const width = 48;
  const rows: string[] = [];
  for (let index = 0; index < text.length; index += width) rows.push(text.slice(index, index + width));
  return (
    <pre className="packet cipher" tabIndex={0}>
      {rows.map((row, index) => (
        <span key={index}><span className="off">{(index * width).toString(16).padStart(6, '0')}</span>{row}{'\n'}</span>
      ))}
    </pre>
  );
}

export default function Dashboard(props: { buyerName: string; sellerName: string; identitySource: 'local' | 'ens'; settlementSource: SettlementSource; defiEnabled: boolean; decisionModel: string; initialView?: 'run' | 'result' }) {
  const [view, setView] = useState<'run' | 'result'>(props.initialView ?? 'run');
  const [mode, setMode] = useState<Mode>('normal');
  const [runId, setRunId] = useState<string>();
  const [events, setEvents] = useState<DemoEvent[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loading, setLoading] = useState(false);
  const [networkError, setNetworkError] = useState('');
  const [copyState, setCopyState] = useState(false);
  const [defi, setDefi] = useState<DefiResult>();
  const [deciding, setDeciding] = useState(false);
  const [defiError, setDefiError] = useState('');
  const [streamed, setStreamed] = useState(false);
  const state = snapshot?.state && terminal(snapshot.state) ? snapshot.state : events.at(-1)?.stage ?? snapshot?.state;
  const active = loading || Boolean(runId && !terminal(state));
  const error = networkError || snapshot?.error;
  const payment = snapshot?.payment;
  const confirmed = events.some((event) => event.stage === 'paid') && Boolean(payment?.txHash);
  const network = 'Hedera Testnet';
  const hederaReceipt = payment?.chainId === '296';
  const reached = pipeline.filter((step) => events.some((event) => event.stage === step.done)).length;
  const runRef = useRef<() => void>(() => {});

  function show(next: 'run' | 'result') {
    setView(next);
    window.history.replaceState(null, '', next === 'result' ? '/?view=result' : '/');
    window.scrollTo({ top: 0 });
  }

  useEffect(() => {
    if (!runId || streamed) return;
    const query = new URLSearchParams({ runId });
    const cancel = new AbortController();
    const stream = new EventSource(`/api/demo/events?${query}`);
    async function refresh() {
      try {
        const response = await fetch(`/api/demo/status?${query}`, { signal: cancel.signal, cache: 'no-store' });
        if (response.status === 404) {
          stream.close();
          setRunId(undefined);
          setNetworkError('Run view expired. The local payment journal retains transaction reservations.');
          return;
        }
        if (!response.ok) throw new Error('Status unavailable');
        const next = await response.json() as Snapshot;
        if (cancel.signal.aborted) return;
        setSnapshot(next);
        if (terminal(next.state)) {
          setEvents(next.events);
          stream.close();
        }
      } catch {
        if (!cancel.signal.aborted) setNetworkError('Could not refresh the demo status.');
      }
    }
    stream.addEventListener('progress', (message) => {
      const event = JSON.parse(message.data) as DemoEvent;
      setEvents((previous) => previous.some((item) => item.id === event.id) ? previous : [...previous, event]);
      if (event.stage === 'pending') void refresh();
    });
    stream.addEventListener('complete', () => {
      stream.close();
      void refresh();
    });
    stream.onerror = () => { void refresh(); };
    return () => { cancel.abort(); stream.close(); };
  }, [runId, streamed]);

  function reset() {
    setRunId(undefined);
    setEvents([]);
    setSnapshot(undefined);
    setNetworkError('');
    setCopyState(false);
    setDefi(undefined);
    setDefiError('');
    setStreamed(false);
  }

  // Hosted runs stream progress in the POST response; the saved snapshot is read once at the end.
  async function readRunStream(body: ReadableStream<Uint8Array>) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let id = '';
    let finished = false;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const name = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (!name || !data) continue;
          if (name === 'started') {
            id = (JSON.parse(data) as { runId: string }).runId;
            setRunId(id);
          } else if (name === 'progress') {
            const event = JSON.parse(data) as DemoEvent;
            setEvents((previous) => previous.some((item) => item.id === event.id) ? previous : [...previous, event]);
          } else {
            finished = true;
          }
        }
      }
    } catch { /* Fall through to the saved snapshot. */ }
    if (!id) throw new Error('Could not start the demo.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await fetch(`/api/demo/status?${new URLSearchParams({ runId: id })}`, { cache: 'no-store' });
      if (response.ok) {
        const next = await response.json() as Snapshot;
        setSnapshot(next);
        setEvents(next.events);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, finished ? 500 : 3_000));
    }
    setNetworkError('Connection lost before the result was saved. Refresh in a minute; the payment journal prevents any second payment.');
  }

  async function run() {
    reset();
    setLoading(true);
    try {
      const response = await fetch('/api/demo/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }),
      });
      if (response.ok && response.body && response.headers.get('content-type')?.startsWith('text/event-stream')) {
        setStreamed(true);
        await readRunStream(response.body);
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setRunId(data.runId);
    } catch (error) {
      setNetworkError(error instanceof Error ? error.message : 'Could not start the demo.');
    } finally { setLoading(false); }
  }
  useEffect(() => {
    runRef.current = () => { if (!active && !deciding) void run(); };
  });

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== 'r' || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if ((event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (view !== 'run') return;
      event.preventDefault();
      runRef.current();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  async function copyCommitment() {
    if (!payment) return;
    try {
      await navigator.clipboard.writeText(payment.commitment);
      setCopyState(true);
    } catch { setNetworkError('Clipboard unavailable. Select and copy the commitment.'); }
  }

  async function requestDecision() {
    setDeciding(true);
    setDefiError('');
    try {
      const response = await fetch('/api/demo/defi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setDefi(result);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      setDefiError(code === 'DEFI_MODEL_UNAVAILABLE'
        ? 'The on-device model is unavailable. No swap was submitted.'
        : `Could not complete the DeFi check (${code || 'network error'}).`);
    } finally { setDeciding(false); }
  }

  const steps: { label: string; detail: string; tone: Tone; elapsed?: number }[] = pipeline.map((step, index) => {
    const event = events.find((item) => item.stage === step.done);
    const current = (active || state === 'rejected' || state === 'failed') && index === reached;
    const tone: Tone = event ? 'ok' : current && terminal(state) ? 'fail' : current ? 'pending' : 'idle';
    return { label: step.label, detail: step.detail, tone, elapsed: event?.elapsedMs };
  });
  if (props.defiEnabled) {
    const tone: Tone = defi?.state === 'failed' || defiError ? 'fail'
      : deciding || defi?.state === 'pending' ? 'pending'
        : defi ? 'ok' : 'idle';
    steps.push({ label: 'Decide', detail: 'On-device model applies the execution policy', tone });
  }

  const outcomeTone = error ? 'fail' : state === 'delivered' ? 'ok' : active ? 'pending' : '';
  const outcome = error ? readableError[error] || error : state === 'delivered' ? 'Research delivered and authenticated.' :
    state === 'pending' ? 'Payment pending. Checking the original transaction.' : active ? 'Purchase in progress.' : 'Ready to run.';
  const hasResult = Boolean(payment || snapshot?.observation || snapshot?.report || terminal(state));
  const swapLinks = defi?.state === 'confirmed' && defi.txHash;

  const tabs = (['run', 'result'] as const).map((value) => (
    <button key={value} type="button" className={view === value ? 'nav-tab active' : 'nav-tab'} aria-current={view === value ? 'page' : undefined} onClick={() => show(value)}>
      {value === 'run' ? 'Run' : 'Result'}
    </button>
  ));

  return (
    <>
      <TopBar active={view} status={network} tabs={tabs} />

      {view === 'run' ? (
        <main className="page">
          <section aria-label="Agent handshake">
            <div className="label section-label">Agent handshake</div>
            <p className="handshake-line">
              <b title={props.buyerName}>{props.buyerName}</b> → <b title={props.sellerName}>{props.sellerName}</b>
              {' · '}{props.identitySource === 'ens' ? 'ENS Sepolia discovery' : 'Local identity records'} · pinned ML-DSA-65
            </p>
            <fieldset className="scenarios" disabled={active || deciding}>
              <legend className="sr-only">Security scenario</legend>
              {modes.map((value) => (
                <label key={value} className={mode === value ? 'selected' : ''}>
                  <input type="radio" name="scenario" value={value} checked={mode === value} onChange={() => setMode(value)} />
                  [ {scenarios[value].label.toUpperCase()} ]
                </label>
              ))}
            </fieldset>
            <p className="scenario-detail">{scenarios[mode].detail}</p>
            <button className="btn-primary" disabled={active || deciding} onClick={run} aria-keyshortcuts="R">
              <span>{active ? 'Purchase running…' : 'Run purchase'}</span><span className="key" aria-hidden="true">R</span>
            </button>
          </section>

          <ol className="tape" aria-label="Protocol progress" style={{ '--steps': steps.length } as CSSProperties}>
            {steps.map((step, index) => (
              <li key={step.label} className={step.tone === 'pending' ? 'current' : step.tone === 'fail' ? 'stopped' : ''}>
                <div className="tape-top">
                  <span className="tape-name"><span>{String(index + 1).padStart(2, '0')}</span>{step.label}</span>
                  <Tag tone={step.tone} />
                </div>
                <div className="tape-detail" title={step.detail}>{step.detail}</div>
                <div className="tape-time num">{step.elapsed !== undefined ? `+${step.elapsed} ms` : ' '}</div>
              </li>
            ))}
          </ol>

          <div className="outcome-row">
            <p className={`outcome ${outcomeTone}`} role="status">{outcome}</p>
            <div className="receipt-links">
              {(terminal(state) || (!runId && Boolean(networkError))) &&
                <button className="link" disabled={deciding} onClick={reset}>Clear run</button>}
              <button className="link" disabled={!hasResult} onClick={() => show('result')}>View result →</button>
            </div>
          </div>
        </main>
      ) : (
        <main className="page">
          {!hasResult && !defi ? (
            <section className="empty">
              <p>No result yet. Start a purchase on the Run tab.</p>
              <button className="btn-secondary" onClick={() => show('run')}>← Go to run</button>
            </section>
          ) : <>
            {props.defiEnabled && (
              <section className="section" aria-label="DeFi decision">
                <div className="label section-label">DeFi decision</div>
                {!defi ? (
                  <div>
                    <p className="muted" style={{ maxWidth: '62ch', margin: '0 0 24px' }}>
                      {props.decisionModel} combines the purchased report with a live SaucerSwap quote. Testnet only, capped at 0.02 HBAR plus gas.
                    </p>
                    <button className="btn-primary" disabled={state !== 'delivered' || deciding} onClick={requestDecision}>
                      {deciding ? 'Evaluating quote and receipt…' : 'Run DeFi agent'}
                    </button>
                    {state !== 'delivered' && <p className="guard muted">Available after the research is delivered.</p>}
                    <div aria-live="polite">{defiError && <p className="guard outcome fail">{defiError}</p>}</div>
                  </div>
                ) : (
                  <div className="decision" aria-live="polite">
                    <div>
                      <p className={defi.modelAction === 'swap' ? 'verdict' : 'verdict hold'}>{defi.modelAction === 'swap' ? 'SWAP' : 'HOLD'}</p>
                      <p className="trade num">0.02 HBAR → {defi.received ?? defi.quotedOutput} SAUCE</p>
                      <div className="label trade-meta">
                        {defi.received ? `quoted ${defi.quotedOutput} · ` : ''}min {defi.minOutput} SAUCE · impact {defi.impactBps} bps · quote block {defi.quoteBlock}
                      </div>
                      <div className="label trade-meta">Decided by {defi.model ?? props.decisionModel}</div>
                      <blockquote className="reason">{defi.reason}</blockquote>
                      <p className={`guard outcome ${defi.state === 'confirmed' ? 'ok' : defi.state === 'failed' ? 'fail' : defi.state === 'pending' ? 'pending' : ''}`}>
                        {defi.state === 'confirmed' ? 'Swap confirmed on Hedera Testnet.' : defi.state === 'pending'
                          ? 'Waiting for the original swap receipt.' : defi.state === 'failed' ? 'Swap reverted on Hedera Testnet.' : defi.guardrail ?? 'No swap submitted.'}
                      </p>
                      {defi.state === 'pending' && <button className="btn-secondary" disabled={deciding} onClick={requestDecision}>{deciding ? 'Checking…' : 'Check swap receipt'}</button>}
                      {defiError && <p className="guard outcome fail">{defiError}</p>}
                    </div>
                    <dl className="kv">
                      <div className="label kv-title">Execution policy</div>
                      <div><dt>Venue</dt><dd>SaucerSwap V1</dd></div>
                      <div><dt>Route</dt><dd>HBAR → SAUCE</dd></div>
                      <div><dt>Spend cap</dt><dd className="num">0.02 HBAR</dd></div>
                      <div><dt>Live quote</dt><dd className="num">{defi.quotedOutput} SAUCE</dd></div>
                      <div><dt>Min out</dt><dd className="num">{defi.minOutput} SAUCE</dd></div>
                      {defi.received && <div><dt>Actual out</dt><dd className="num">{defi.received} SAUCE</dd></div>}
                    </dl>
                  </div>
                )}
              </section>
            )}

            <section className="section" aria-label="Settlement receipts">
              <div className="label section-label">Settlement receipts</div>
              {!payment ? <p className="muted">A confirmed receipt appears after payment.</p> : <>
                <div className="receipts">
                  <div className="receipt">
                    <div className="receipt-head">
                      <span>Research payment · <span className="num">{formatUnits(BigInt(payment.amountAtomic), 8)} HBAR</span></span>
                      <span>{confirmed ? <><Tag tone="ok" /> Hedera Testnet</> : terminal(state) ? <><Tag tone="fail" /> Unverified</> : <><Tag tone="pending" /> Pending</>}</span>
                    </div>
                    <div className="receipt-hash">
                      <span className="label">Tx</span><span className="hash" title={payment.txHash}>{payment.txHash ? short(payment.txHash) : 'awaiting'}</span>
                    </div>
                    <div className="receipt-hash">
                      <span className="label">Commit</span><span className="hash" title={payment.commitment}>{short(payment.commitment)}</span>
                    </div>
                    <div className="receipt-links">
                      {confirmed && hederaReceipt && payment.txHash && /^0x[0-9a-f]{64}$/.test(payment.txHash) &&
                        <a className="link" href={`https://hashscan.io/testnet/transaction/${payment.txHash}`}>HashScan ↗</a>}
                      <button className="link" onClick={copyCommitment}>{copyState ? 'Copied' : 'Copy commitment'}</button>
                    </div>
                  </div>
                  <div className="receipt">
                    <div className="receipt-head">
                      <span>Swap{defi?.received ? <> · <span className="num">0.02 HBAR → {defi.received} SAUCE</span></> : ''}</span>
                      <span>{defi?.state === 'confirmed' ? <><Tag tone="ok" /> Confirmed</> : defi?.state === 'failed' ? <><Tag tone="fail" /> Reverted</> : defi?.state === 'pending' ? <><Tag tone="pending" /> Pending</> : <Tag tone="idle" />}</span>
                    </div>
                    <div className="receipt-hash">
                      <span className="label">Tx</span><span className="hash" title={defi?.txHash}>{defi?.txHash ? short(defi.txHash) : defi ? 'no swap submitted' : 'awaiting decision'}</span>
                    </div>
                    {swapLinks && <div className="receipt-links">
                      <a className="link" href={`https://hashscan.io/testnet/transaction/${defi.txHash}`}>HashScan ↗</a>
                      <a className="link" href={`https://testnet.mirrornode.hedera.com/api/v1/contracts/results/${defi.txHash}`}>Mirror ↗</a>
                    </div>}
                  </div>
                </div>
                {snapshot?.hasAgreement && <div className="receipt-actions">
                  <a className="btn-secondary" href={`/api/demo/agreement?runId=${runId}`}>Export agreement</a>
                </div>}
              </>}
            </section>

            <section className="section" aria-label="Protocol evidence">
              <div className="label section-label">Protocol evidence</div>
              <div className="evidence">
                <div>
                  <div className="label">What an eavesdropper sees</div>
                  {snapshot?.observation ? <CipherDump text={snapshot.observation.ciphertext} /> :
                    <p className="evidence-note">Run the Intercept scenario to capture the delivery packet.</p>}
                  {snapshot?.observation?.rejected && <p className="evidence-note fail">Unrelated key rejected by AES-256-GCM.</p>}
                </div>
                <div>
                  <div className="label">What the buyer decrypted</div>
                  {snapshot?.report ? <pre className="packet plain" tabIndex={0}>{snapshot.report}</pre> :
                    <p className="evidence-note">The research stays locked until the buyer verifies and decrypts delivery.</p>}
                </div>
              </div>
            </section>

            <section className="section" aria-label="Event log">
              <details className="log">
                <summary>
                  <span>Event log · {events.length} events{events.length ? ` · ${(events.at(-1)!.elapsedMs / 1000).toFixed(2)} s` : ''}</span>
                  <span className="toggle" aria-hidden="true">[ show ]</span>
                </summary>
                {events.length ? <ol>{events.map((event) => (
                  <li key={event.id}><time className="num">+{event.elapsedMs} ms</time><span className="stage">{event.stage.replace('_', ' ')}</span><span>{event.message}</span></li>
                ))}</ol> : <p className="muted" style={{ padding: '0 16px 12px' }}>Protocol events appear here during a run.</p>}
              </details>
            </section>
          </>}
        </main>
      )}

      <footer className="footer">
        <p>ML-KEM-768 · ML-DSA-65 · HKDF-SHA-256 · AES-256-GCM</p>
        <p className="caveat">Experimental protocol. Pinned initial trust, classical chain security, public payment metadata, no fair-exchange guarantee.</p>
      </footer>
    </>
  );
}
