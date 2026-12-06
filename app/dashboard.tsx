'use client';

import Link from 'next/link';
import { formatUnits } from 'viem/utils';
import { useEffect, useState } from 'react';
import { modes, type DefiResult, type DemoEvent, type Mode, type Snapshot, type Stage, type SettlementSource } from '../lib/demo-types';

const scenarios: Record<Mode, { label: string; detail: string }> = {
  normal: { label: 'Secure purchase', detail: 'Run the signed purchase through settlement and encrypted delivery.' },
  intercept: { label: 'Passive interception', detail: 'Capture the delivery packet and try to decrypt it using an unrelated key.' },
  impersonate: { label: 'Seller impersonation', detail: 'Check a replacement signature against the pinned seller key.' },
  tamper: { label: 'Quote tampering', detail: 'Change the signed amount and let the buyer verify the quote.' },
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
  RUN_BUSY_OR_RATE_LIMITED: 'A run is active or cooling down. Try again in a moment.',
  DELIVERY_SESSION_LOST: 'The payment is confirmed. Restart discarded the encrypted delivery session.',
  PAYMENT_STATUS_UNCONFIRMED: 'The original payment could not be confirmed. No transaction was resubmitted.',
  PAYMENT_SUBMISSION_REJECTED: 'The settlement network rejected the transaction.',
  DEMO_RUNTIME_FAILED: 'The demo stopped. Check the local configuration and server.',
  DEMO_MODE_UNAVAILABLE: 'Choose local or ENS discovery.',
  ENS_PIN_MISMATCH: 'The ENS records did not match the pinned seller key.',
  ENS_PIN_CONFIG_MISMATCH: 'The configured key fingerprints did not match the provisioned pins.',
};

export default function Dashboard(props: { buyerName: string; sellerName: string; identitySource: 'local' | 'ens'; settlementSource: SettlementSource; defiEnabled: boolean }) {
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
  const state = snapshot?.state && terminal(snapshot.state) ? snapshot.state : events.at(-1)?.stage ?? snapshot?.state;
  const active = loading || Boolean(runId && !terminal(state));
  const error = networkError || snapshot?.error;
  const payment = snapshot?.payment;
  const confirmed = events.some((event) => event.stage === 'paid') && Boolean(payment?.txHash);
  const network = { anvil: 'Local Anvil settlement', hedera: 'Hedera Testnet · Simulated buyer' }[props.settlementSource];
  const hederaReceipt = payment?.chainId === '296';
  const reached = pipeline.filter((step) => events.some((event) => event.stage === step.done)).length;

  useEffect(() => {
    if (!runId) return;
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
  }, [runId]);

  function reset() {
    setRunId(undefined);
    setEvents([]);
    setSnapshot(undefined);
    setNetworkError('');
    setCopyState(false);
    setDefi(undefined);
    setDefiError('');
  }

  async function run() {
    reset();
    setLoading(true);
    try {
      const response = await fetch('/api/demo/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setRunId(data.runId);
    } catch (error) {
      setNetworkError(error instanceof Error ? error.message : 'Could not start the demo.');
    } finally { setLoading(false); }
  }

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

  return (
    <>
      <header className="top">
        <div className="shell top-inner">
          <div className="brand"><span aria-hidden="true" className="mark">Q<span>/</span>H</span> Q-Handshake</div>
          <span className="local"><i /> {network}</span>
        </div>
      </header>
      <main className="shell">
        <section className="intro">
          <h1>Private research,<br />public settlement.</h1>
          <p>Two autonomous agents discover, sign and settle a fixed-price research purchase over an authenticated post-quantum channel.</p>
        </section>
        <section className="workspace" aria-label="Purchase console">
          <div className="panel agent-panel">
            <h2>Agent identities</h2>
            <dl className="identities">
              <div><dt>Buyer</dt><dd title={props.buyerName}>{props.buyerName}</dd></div>
              <div><dt>Seller</dt><dd title={props.sellerName}>{props.sellerName}</dd></div>
            </dl>
            <p className="muted note">{props.identitySource === 'ens' ? 'ENS Sepolia discovery configured' : 'Local identity records'} · Pinned ML-DSA-65 keys</p>
            <button className="run" disabled={active || deciding} onClick={run}>
              <span>{active ? 'Purchase running…' : 'Run purchase'}</span><span aria-hidden="true">↗</span>
            </button>
            <p className="muted note">Deterministic policy · Synthetic data</p>
            <Link className="quiet" href="/seller">Public seller profile</Link>
          </div>

          <div className="panel pipeline-panel">
            <h2>Protocol pipeline</h2>
            <ol className="pipeline">
              {pipeline.map((step, index) => {
                const complete = events.some((event) => event.stage === step.done);
                const current = (active || state === 'rejected' || state === 'failed') && index === reached;
                return (
                  <li key={step.label} className={complete ? 'verified' : current && terminal(state) ? 'rejected' : current ? 'current' : ''}>
                    <span className="step-number" aria-hidden="true">{complete ? '✓' : String(index + 1).padStart(2, '0')}</span>
                    <div><strong>{step.label}</strong><small>{step.detail}</small></div>
                    <span className="sr-only">{complete ? 'Verified' : current && terminal(state) ? 'Stopped' : current ? 'In progress' : 'Waiting'}</span>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="panel packet-panel">
            <h2>Packet inspector</h2>
            <div className="packet">
              <h3>Observed ciphertext</h3>
              {snapshot?.observation ? <pre tabIndex={0}>{snapshot.observation.ciphertext}</pre> :
                <p className="muted">Select passive interception to inspect the captured packet.</p>}
              {snapshot?.observation?.rejected && <p className="rejection-text">Unrelated key rejected by AES-GCM.</p>}
            </div>
            <div className="packet plaintext">
              <h3>Buyer plaintext</h3>
              {snapshot?.report ? <pre tabIndex={0}>{snapshot.report}</pre> :
                <p className="muted">The research stays locked until the buyer verifies and decrypts delivery.</p>}
            </div>
          </div>
        </section>

        <section className="details" aria-label="Run details">
          <div className="panel">
            <fieldset disabled={active || deciding}>
              <legend>Security playground</legend>
              <div className="modes">{modes.map((value) => (
                <label key={value} className={mode === value ? 'selected' : ''}>
                  <input type="radio" name="scenario" value={value} checked={mode === value} onChange={() => setMode(value)} />
                  {scenarios[value].label}
                </label>
              ))}</div>
            </fieldset>
            <p className="muted scenario-description">{scenarios[mode].detail}</p>
            <p className={error ? 'outcome rejection-text' : state === 'delivered' ? 'outcome success-text' : 'outcome muted'} role="status">
              {error ? readableError[error] || error : state === 'delivered' ? 'Research delivered and authenticated.' :
                state === 'pending' ? 'Payment pending. Checking the original transaction.' : active ? 'Purchase in progress.' : 'Ready to run.'}
            </p>
            {(terminal(state) || (!runId && Boolean(networkError))) && <button className="quiet" disabled={deciding} onClick={reset}>Clear run view</button>}
          </div>
          <div className="panel receipt">
            <h2>Settlement receipt</h2>
            {!payment && <p className="muted">A confirmed receipt appears after payment.</p>}
            {payment && <dl>
              <div><dt>Status</dt><dd className={confirmed ? 'success-text' : terminal(state) ? 'rejection-text' : 'pending-text'}>{confirmed ? (hederaReceipt ? 'Confirmed on Hedera Testnet' : 'Confirmed on local Anvil') : terminal(state) ? 'Receipt unverified' : 'Pending receipt'}</dd></div>
              <div><dt>Amount</dt><dd>{hederaReceipt ? `${formatUnits(BigInt(payment.amountAtomic), 8)} HBAR` : `${payment.amountAtomic} wei`}</dd></div>
              {payment.gasUsed && <div><dt>Gas used</dt><dd>{payment.gasUsed}</dd></div>}
              {payment.txHash && <div><dt>Transaction</dt><dd className="hash">{payment.txHash}</dd></div>}
              <div><dt>Commitment</dt><dd className="hash">{payment.commitment}</dd></div>
            </dl>}
            {confirmed && hederaReceipt && <p className="note muted">Simulated buyer, real testnet settlement.</p>}
            {payment && <div className="actions">
              {confirmed && hederaReceipt && payment.txHash && /^0x[0-9a-f]{64}$/.test(payment.txHash) &&
                <a className="quiet" href={`https://hashscan.io/testnet/transaction/${payment.txHash}`}>View on HashScan</a>}
              <button className="quiet" onClick={copyCommitment}>{copyState ? 'Copied' : 'Copy commitment'}</button>
              {snapshot?.hasAgreement && <a className="quiet" href={`/api/demo/agreement?runId=${runId}`}>Export agreement</a>}
            </div>}
          </div>
        </section>
        {props.defiEnabled && <section className="panel timeline receipt" aria-label="DeFi decision">
          <h2>DeFi decision</h2>
          <p className="muted">Apple’s on-device model combines the purchased report with a live SaucerSwap quote. Testnet only, capped at 0.02 HBAR plus gas.</p>
          <div className="actions">
            <button className="quiet" disabled={state !== 'delivered' || deciding || Boolean(defi && defi.state !== 'pending')} onClick={requestDecision}>
              {deciding ? 'Evaluating quote and receipt…' : defi?.state === 'pending' ? 'Check swap receipt' : 'Run DeFi agent'}
            </button>
          </div>
          <div aria-live="polite">
            {defiError && <p className="rejection-text">{defiError}</p>}
            {defi && <>
              <p><strong>Model decision: {defi.modelAction === 'swap' ? 'Swap HBAR for SAUCE' : 'Hold HBAR'}</strong></p>
              <p>{defi.reason}</p>
              <dl>
                <div><dt>Live quote</dt><dd>0.02 HBAR for {defi.quotedOutput} SAUCE</dd></div>
                <div><dt>Quote block</dt><dd>{defi.quoteBlock}</dd></div>
                <div><dt>Estimated price impact</dt><dd>{defi.impactBps} bps</dd></div>
                <div><dt>Minimum output</dt><dd>{defi.minOutput} SAUCE</dd></div>
                {defi.received && <div><dt>Actual output</dt><dd>{defi.received} SAUCE</dd></div>}
                {defi.txHash && <div><dt>Swap transaction</dt><dd className="hash">{defi.txHash}</dd></div>}
              </dl>
              <p className={defi.state === 'confirmed' ? 'success-text' : 'muted'}>
                {defi.state === 'confirmed' ? 'Swap confirmed on Hedera Testnet.' : defi.state === 'pending'
                  ? 'Waiting for the original swap receipt.' : defi.state === 'failed' ? 'Swap reverted on Hedera Testnet.' : defi.guardrail ?? 'No swap submitted.'}
              </p>
              {defi.state === 'confirmed' && <div className="actions">
                <a className="quiet" href={`https://hashscan.io/testnet/transaction/${defi.txHash}`}>Swap on HashScan</a>
                <a className="quiet" href={`https://testnet.mirrornode.hedera.com/api/v1/contracts/results/${defi.txHash}`}>Mirror receipt</a>
              </div>}
            </>}
          </div>
        </section>}
        <section className="panel timeline" aria-label="Event timeline">
          <h2>Event timeline</h2>
          {events.length ? <ol>{events.map((event) => (
            <li key={event.id}><time>{event.elapsedMs} ms</time><span>{event.message}</span></li>
          ))}</ol> : <p className="muted">Protocol events appear here during a run.</p>}
        </section>
        <footer className="security">
          <p><strong>ML-KEM-768</strong> establishes a shared secret. <strong>ML-DSA-65</strong> signs messages and terms. <strong>HKDF-SHA-256</strong> derives directional keys. <strong>AES-256-GCM</strong> protects payloads.</p>
          <p>Experimental protocol. Initial trust uses pinned keys. Chain security is classical, payment metadata is public, and delivery has no fair-exchange guarantee.</p>
        </footer>
      </main>
    </>
  );
}
