import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { privateKeyToAccount } from 'viem/accounts';
import { normalize } from 'viem/ens';
import { z } from 'zod';
import { agentFromSeed, provisionAgent } from './agent-keys';
import { randomId, sha256 } from './crypto';
import type { DefiResult, Mode, SettlementSource, Snapshot, Stage } from './demo-types';
import { ensDiscovery } from './ens';
import { sessionTtl } from './handshake';
import { Ledger, RedisLedger, type Journal, type Recovery } from './ledger';
import { executePurchase } from './purchase';
import { address, HEDERA_TESTNET_CHAIN_ID, name, parse, type Agreement } from './schemas';
import { hederaSettlement } from './hedera';
import { evaluateHederaDefi } from './hedera-defi';
import { appleDecision, claudeDecision } from './decision';
import { hosted, hostedSecrets, loadRun, saveRun, store } from './hosted';

const data = join(process.cwd(), 'local-data');
const hex = z.custom<`0x${string}`>((value) => typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value));
export type Run = { snapshot: Snapshot; agreement?: Agreement; defi?: DefiResult; started: number };
const shared = globalThis as typeof globalThis & { qHandshakeDemo?: ReturnType<typeof createState> };
function createState() {
  return { runs: new Map<string, Run>(), replay: new Map<string, number>(), active: false, lastRun: 0 };
}
const state = shared.qHandshakeDemo ??= createState();

function settlementSource(): SettlementSource {
  return 'hedera';
}

export function publicConfig() {
  const identitySource = process.env.DEMO_MODE === 'ens' ? 'ens' : 'local';
  return {
    identitySource,
    settlementSource: settlementSource(),
    defiEnabled: (process.env.QH_HEDERA_LOCAL === '1' || hosted()) && process.env.QH_HEDERA_DEFI === '1',
    decisionModel: hosted() ? 'Claude Opus 5.5' : 'Apple on-device model',
    buyerName: identitySource === 'ens' ? process.env.ENS_BUYER_NAME || 'Buyer' : 'buyer.local',
    sellerName: identitySource === 'ens' ? process.env.ENS_SELLER_NAME || 'Seller' : 'seller.local',
  } as const;
}

function paymentLedger(): Journal {
  return hosted() ? new RedisLedger(store(), 'qh:hedera-payments') : new Ledger(join(data, `${settlementSource()}-payments`));
}

function swapJournal(): Journal {
  return hosted() ? new RedisLedger(store(), 'qh:hedera-swaps') : new Ledger(join(data, 'hedera-swaps'));
}

function hederaKey(role: 'buyer' | 'seller') {
  if (hosted()) {
    if (role === 'seller') throw new Error('HOSTED_SELLER_KEY_UNUSED');
    return hostedSecrets().buyerKey;
  }
  const raw = readFileSync(join(data, `hedera-${role}.key`), 'utf8').trim().replace(/^0x/i, '');
  return parse(hex, `0x${raw}`, 'HEDERA_SIGNER_INVALID');
}

function hederaPaymentConfig(run?: Omit<Recovery, 'payment'>) {
  const deployment = hosted()
    ? { address: hostedSecrets().contract, runtimeCodeHash: hostedSecrets().runtimeCodeHash }
    : parse(z.object({ address, runtimeCodeHash: hex }),
      JSON.parse(readFileSync(join(data, 'hedera-deployment.json'), 'utf8')), 'HEDERA_DEPLOYMENT_INVALID');
  const key = hederaKey('buyer');
  const tinybars = z.string().refine((value) => /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= (1n << 63n) - 1n);
  const policy = {
    chainId: HEDERA_TESTNET_CHAIN_ID,
    settlementContract: deployment.address,
    payer: privateKeyToAccount(key).address.toLowerCase(),
    payee: hosted() ? hostedSecrets().sellerAddress : privateKeyToAccount(hederaKey('seller')).address.toLowerCase(),
    amountAtomic: parse(tinybars, process.env.HEDERA_DEMO_PRICE_TINYBARS || '1000000', 'HEDERA_PRICE_INVALID'),
    budget: parse(tinybars, process.env.HEDERA_DEMO_MAX_TINYBARS || '10000000', 'HEDERA_BUDGET_INVALID'),
  };
  const settlement = hederaSettlement({ key, policy, ledger: paymentLedger(), run, runtimeCodeHash: deployment.runtimeCodeHash });
  return { policy, settlement };
}

function paymentConfig(run?: Omit<Recovery, 'payment'>) {
  return hederaPaymentConfig(run);
}

function configuration(run: Omit<Recovery, 'payment'>) {
  const mode = process.env.DEMO_MODE ?? 'local';
  if (mode !== 'local' && mode !== 'ens') throw new Error('DEMO_MODE_UNAVAILABLE');
  const info = publicConfig();
  const requiredName = (value?: string) => normalize(parse(name, value, 'ENS_CONFIG_INVALID'));
  const buyerName = mode === 'ens' ? requiredName(process.env.ENS_BUYER_NAME) : info.buyerName;
  const sellerName = mode === 'ens' ? requiredName(process.env.ENS_SELLER_NAME) : info.sellerName;
  if (buyerName === sellerName) throw new Error('IDENTITIES_MUST_DIFFER');

  const buyer = hosted() ? agentFromSeed(process.env.BUYER_MLDSA_SEED, buyerName) : provisionAgent(data, 'buyer', buyerName);
  const seller = hosted() ? agentFromSeed(process.env.SELLER_MLDSA_SEED, sellerName) : provisionAgent(data, 'seller', sellerName);
  if (mode === 'ens' && (sha256(buyer.pin) !== process.env.BUYER_MLDSA_KEY_PIN ||
      sha256(seller.pin) !== process.env.SELLER_MLDSA_KEY_PIN)) throw new Error('ENS_PIN_CONFIG_MISMATCH');
  const { policy, settlement } = paymentConfig(run);
  const peer = { name: sellerName, publicKey: seller.pin, keyId: sha256(seller.pin) };
  const ens = mode === 'ens' ? ensDiscovery({
    rpc: process.env.ENS_RPC_URL ?? '', endpoint: process.env.ENS_SELLER_ENDPOINT ?? '', seller: peer,
    // The published qhandshake.payee record. The file name predates Hedera-only settlement.
    payee: hosted() ? hostedSecrets().ensPayee
      : parse(address, readFileSync(join(data, 'anvil-payee.txt'), 'utf8').trim(), 'ENS_PAYEE_INVALID'),
  }) : undefined;
  // ENS authenticates the seller profile. The quote separately binds the operator-pinned Testnet recipient.
  const discover = async () => ({ ...(ens ? await ens() : peer), payee: policy.payee });
  return { buyer: buyer.agent, seller: seller.agent, buyerPin: buyer.pin, sellerPin: seller.pin, policy, settlement, discover };
}

function consumeSession(id: string, expiry: number) {
  const now = Date.now();
  for (const [key, expiresAt] of state.replay) if (expiresAt <= now) state.replay.delete(key);
  if (state.replay.has(id) || state.replay.size >= 512) return false;
  state.replay.set(id, expiry);
  return true;
}

export function terminal(state: Stage) {
  return state === 'delivered' || state === 'rejected' || state === 'failed';
}

function record(run: Run, stage: Stage, message: string) {
  run.snapshot.state = stage;
  run.snapshot.events.push({ id: run.snapshot.events.length + 1, stage, message, elapsedMs: Date.now() - run.started });
}

function safeError(error: unknown) {
  return error instanceof Error && /^[A-Z][A-Z0-9_]{3,60}$/.test(error.message) ? error.message : 'DEMO_RUNTIME_FAILED';
}

async function finish(id: string) {
  // The original quote and commitment reservations outlive this recovery index.
  try { await paymentLedger().finish(id); } catch { /* Next startup can reconcile the original hash again. */ }
}

function resumeUnfinished() {
  // Hosted runs reconcile inside their own request; the journal still blocks any second payment.
  if (state.active || process.env.QH_HEDERA_LOCAL !== '1' || hosted()) return;
  state.active = true;
  void (async () => {
    try {
      const unfinished = await paymentLedger().unfinishedRuns();
      for (const entry of unfinished) {
        const { runId: id, mode, identitySource, payment, hash, sessionExpiry } = entry;
        const run: Run = {
          started: Date.now(), snapshot: {
            id, mode, identitySource, state: 'pending', events: [], hasAgreement: false, payment: { ...payment, txHash: hash },
          },
        };
        state.runs.set(id, run);
        record(run, 'pending', 'Recovering the original transaction after restart.');
        let error = 'PAYMENT_STATUS_UNCONFIRMED';
        try {
          const { settlement } = paymentConfig();
          while (true) {
            const receipt = await settlement.receipt(payment);
            if (receipt.status === 'confirmed') {
              const observed = receipt.payment;
              if (Object.entries(payment).some(([field, value]) => observed[field as keyof typeof payment] !== value)) {
                throw new Error('PAYMENT_MISMATCH');
              }
              run.snapshot.payment = observed;
              record(run, 'paid', 'Recovered receipt matches the reserved payment.');
              error = 'DELIVERY_SESSION_LOST';
              break;
            }
            if (receipt.status === 'failed') { error = 'PAYMENT_FAILED'; break; }
            if (Date.now() >= sessionExpiry) break;
            await delay(1_000);
          }
        } catch (cause) {
          error = safeError(cause);
        }
        run.snapshot.error = error;
        record(run, 'failed', error);
        await finish(id);
      }
    } finally {
      state.active = false;
    }
  })();
}

export function getRun(id: string) {
  if (!state.runs.has(id)) resumeUnfinished();
  return state.runs.get(id);
}

export async function findRun(id: string): Promise<Run | undefined> {
  return hosted() ? loadRun<Run>(id) : getRun(id);
}

export async function runDefi(id: string) {
  const run = await findRun(id);
  const { payment, report } = run?.snapshot ?? {};
  if (!publicConfig().defiEnabled || settlementSource() !== 'hedera' ||
      run?.snapshot.state !== 'delivered' || payment?.chainId !== HEDERA_TESTNET_CHAIN_ID ||
      !payment.txHash || !report) throw new Error('DEFI_DELIVERED_REPORT_REQUIRED');
  if (run.defi && run.defi.state !== 'pending') return run.defi;
  if (!hosted() && state.active) throw new Error('DEFI_RUN_BUSY');
  state.active = true;
  try {
    run.defi = await evaluateHederaDefi({
      key: hederaKey('buyer'), runId: id,
      commitment: parse(hex, payment.commitment, 'DEFI_COMMITMENT_INVALID'), report, previous: run.defi,
      model: hosted() ? claudeDecision() : appleDecision(data), journal: swapJournal(),
    });
    if (hosted()) await saveRun(id, run);
    return run.defi;
  } catch (error) {
    const code = safeError(error);
    throw new Error(code === 'DEMO_RUNTIME_FAILED' ? 'DEFI_EXECUTION_UNAVAILABLE' : code);
  } finally {
    state.active = false;
  }
}

function newRun(mode: Mode, now: number): Run {
  return {
    started: now, snapshot: {
      id: randomId(), mode, state: 'resolving', events: [], hasAgreement: false, identitySource: publicConfig().identitySource,
    },
  };
}

/** Runs one purchase to a terminal state, recording events on the run as they happen. */
async function runPurchase(run: Run) {
  const { id, mode } = run.snapshot;
  const emit = (stage: Stage, message: string) => record(run, stage, message);
  let dispose: (() => void) | undefined;
  let options: ReturnType<typeof configuration> | undefined;
  try {
    options = configuration({ runId: id, mode, identitySource: run.snapshot.identitySource, sessionExpiry: run.started + sessionTtl });
    let result = await executePurchase({ ...options, mode, consumeSession, emit });
    while (result.state === 'pending') {
      dispose = result.dispose;
      run.snapshot.payment = result.payment;
      await delay(1_000);
      result = await result.reconcile();
    }
    run.agreement = result.agreement;
    Object.assign(run.snapshot, { payment: result.payment, report: result.report, observation: result.observation, hasAgreement: true });
  } catch (error) {
    const message = safeError(error);
    const rejection = /SIGNATURE_INVALID|PIN_MISMATCH|TRANSCRIPT_MISMATCH|QUOTE_|BUDGET_EXCEEDED|DISCOVERY_MISMATCH|SESSION_REPLAY/.test(message);
    run.snapshot.error = message;
    emit(rejection ? 'rejected' : 'failed', message);
  } finally {
    dispose?.();
    options?.buyer.secretKey.fill(0);
    options?.seller.secretKey.fill(0);
    await finish(id);
  }
}

export function startRun(mode: Mode) {
  resumeUnfinished();
  const now = Date.now();
  if (state.active || now - state.lastRun < 1_000) return undefined;
  state.lastRun = now;
  state.active = true;
  const run = newRun(mode, now);
  const id = run.snapshot.id;
  state.runs.set(id, run);
  if (state.runs.size > 24) state.runs.delete(state.runs.keys().next().value!);
  queueMicrotask(async () => {
    try { await runPurchase(run); } finally { state.active = false; }
  });
  return id;
}

/**
 * Hosted: the caller holds the cross-instance lock and streams `run.snapshot.events` while `done`
 * settles. The terminal run is saved to Redis so status, agreement and DeFi requests can find it.
 */
export function startHostedRun(mode: Mode) {
  const run = newRun(mode, Date.now());
  const done = runPurchase(run).then(() => saveRun(run.snapshot.id, run));
  return { run, done };
}
