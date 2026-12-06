import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { privateKeyToAccount } from 'viem/accounts';
import { normalize } from 'viem/ens';
import { z } from 'zod';
import { provisionAgent } from './agent-keys';
import { anvilSettlement } from './anvil';
import { randomId, sha256 } from './crypto';
import type { Mode, Snapshot, Stage } from './demo-types';
import { ensDiscovery } from './ens';
import { sessionTtl } from './handshake';
import { Ledger, type Recovery } from './ledger';
import { executePurchase } from './purchase';
import { address, amount, name, parse, type Agreement } from './schemas';

const data = join(process.cwd(), 'local-data');
const hex = z.custom<`0x${string}`>((value) => typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value));
type Run = { snapshot: Snapshot; agreement?: Agreement; started: number };
const shared = globalThis as typeof globalThis & { qHandshakeDemo?: ReturnType<typeof createState> };
function createState() {
  return { runs: new Map<string, Run>(), replay: new Map<string, number>(), active: false, lastRun: 0 };
}
const state = shared.qHandshakeDemo ??= createState();

export function publicConfig() {
  const identitySource = process.env.DEMO_MODE === 'ens' ? 'ens' : 'local';
  return {
    identitySource,
    buyerName: identitySource === 'ens' ? process.env.ENS_BUYER_NAME || 'Buyer' : 'buyer.local',
    sellerName: identitySource === 'ens' ? process.env.ENS_SELLER_NAME || 'Seller' : 'seller.local',
  } as const;
}

function paymentLedger() { return new Ledger(join(data, 'payments')); }

function paymentConfig(run?: Omit<Recovery, 'payment'>) {
  const key = parse(hex, readFileSync(join(data, 'anvil-buyer.key'), 'utf8'), 'ANVIL_SIGNER_INVALID');
  const policy = {
    chainId: '31337',
    settlementContract: parse(address, process.env.QH_ANVIL_CONTRACT, 'ANVIL_CONFIG_INVALID'),
    payer: privateKeyToAccount(key).address.toLowerCase(),
    payee: parse(address, process.env.QH_ANVIL_PAYEE, 'ANVIL_CONFIG_INVALID'),
    amountAtomic: parse(amount, process.env.DEMO_PRICE_ATOMIC || '1000000000000000', 'PRICE_INVALID'),
    budget: parse(amount, process.env.DEMO_MAX_SPEND_ATOMIC || '10000000000000000', 'BUDGET_INVALID'),
  };
  const settlement = anvilSettlement({
    rpc: process.env.QH_ANVIL_RPC ?? '', key, policy, ledger: paymentLedger(), run,
    runtimeCodeHash: parse(hex, process.env.QH_ANVIL_CODE_HASH, 'ANVIL_CONFIG_INVALID'),
  });
  return { policy, settlement };
}

function configuration(run: Omit<Recovery, 'payment'>) {
  const mode = process.env.DEMO_MODE ?? 'local';
  if (mode !== 'local' && mode !== 'ens') throw new Error('DEMO_MODE_UNAVAILABLE');
  const info = publicConfig();
  const requiredName = (value?: string) => normalize(parse(name, value, 'ENS_CONFIG_INVALID'));
  const buyerName = mode === 'ens' ? requiredName(process.env.ENS_BUYER_NAME) : info.buyerName;
  const sellerName = mode === 'ens' ? requiredName(process.env.ENS_SELLER_NAME) : info.sellerName;
  if (buyerName === sellerName) throw new Error('IDENTITIES_MUST_DIFFER');

  const buyer = provisionAgent(data, 'buyer', buyerName);
  const seller = provisionAgent(data, 'seller', sellerName);
  if (mode === 'ens' && (sha256(buyer.pin) !== process.env.BUYER_MLDSA_KEY_PIN ||
      sha256(seller.pin) !== process.env.SELLER_MLDSA_KEY_PIN)) throw new Error('ENS_PIN_CONFIG_MISMATCH');
  const { policy, settlement } = paymentConfig(run);
  const peer = { name: sellerName, publicKey: seller.pin, keyId: sha256(seller.pin) };
  const discover = mode === 'ens' ? ensDiscovery({
    rpc: process.env.ENS_RPC_URL ?? '', endpoint: process.env.ENS_SELLER_ENDPOINT ?? '', seller: peer, payee: policy.payee,
  }) : async () => ({ ...peer, payee: policy.payee });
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

function finish(id: string) {
  // The original quote and commitment reservations outlive this recovery index.
  try { paymentLedger().finish(id); } catch { /* Next startup can reconcile the original hash again. */ }
}

function resumeUnfinished() {
  if (state.active || !process.env.QH_ANVIL_RPC) return;
  const unfinished = paymentLedger().unfinishedRuns();
  if (unfinished.length === 0) return;
  state.active = true;
  void (async () => {
    try {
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
        finish(id);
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

export function startRun(mode: Mode) {
  resumeUnfinished();
  const now = Date.now();
  if (state.active || now - state.lastRun < 1_000) return undefined;
  state.lastRun = now;
  state.active = true;
  const id = randomId();
  const run: Run = {
    started: now, snapshot: {
      id, mode, state: 'resolving', events: [], hasAgreement: false, identitySource: publicConfig().identitySource,
    },
  };
  state.runs.set(id, run);
  if (state.runs.size > 24) state.runs.delete(state.runs.keys().next().value!);
  const emit = (stage: Stage, message: string) => record(run, stage, message);

  queueMicrotask(async () => {
    let dispose: (() => void) | undefined;
    let options: ReturnType<typeof configuration> | undefined;
    try {
      options = configuration({ runId: id, mode, identitySource: run.snapshot.identitySource, sessionExpiry: now + sessionTtl });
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
      finish(id);
      state.active = false;
    }
  });
  return id;
}
