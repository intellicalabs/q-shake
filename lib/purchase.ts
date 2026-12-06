import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { canonical, createChannels, identity, open, randomId, seal, sha256, sign, verify, VERSION } from './crypto';
import type { Mode, Observation, Payment, Stage } from './demo-types';
import {
  confirmChannels, destroyChannels, finishHandshake, respondToHandshake, startHandshake,
  type Agent, type ConsumeSession, type Peer,
} from './handshake';
import { agreementSchema, amount, HEDERA_TESTNET_CHAIN_ID, parse, serviceDescription, serviceId, signedQuote, type Agreement, type Quote } from './schemas';

const report = 'Synthetic research briefing\n\nScope: private agent commerce.\n\nFinding: publish a salted agreement commitment and settlement metadata. Deliver the research through the authenticated encrypted channel.\n\nDataset: deterministic demonstration data.';
const marketReport = 'Synthetic research briefing\n\nMarket: HBAR / SAUCE\n\nSignal: positive relative momentum for SAUCE in the synthetic sample. Risk: moderate. A small Testnet position is reasonable if a fresh public quote shows low price impact.\n\nDataset: deterministic demonstration data.';
const quoteTtl = 120_000;
export type ExpectedPayment = Pick<Payment, 'commitment' | 'chainId' | 'settlementContract' | 'payer' | 'payee' | 'amountAtomic'>;
export type Policy = Omit<ExpectedPayment, 'commitment'> & { budget: string };
export type Receipt = { status: 'pending' | 'failed' } | { status: 'confirmed'; payment: Payment };
export type Settlement = {
  submit: (expected: ExpectedPayment, quoteId: string, expiresAt: number) => Promise<void>;
  receipt: (expected: ExpectedPayment) => Promise<Receipt>;
};
export type PurchaseOptions = {
  buyer: Agent;
  seller: Agent;
  buyerPin: Uint8Array;
  sellerPin: Uint8Array;
  policy: Policy;
  mode: Mode;
  settlement: Settlement;
  discover: () => Promise<Peer & { payee: string }>;
  consumeSession: ConsumeSession;
  emit: (stage: Stage, detail: string) => void;
  now?: () => number;
};

type Delivered = { state: 'delivered'; report: string; agreement: Agreement; payment: Payment; observation?: Observation };
type Pending = {
  state: 'pending'; agreement: Agreement; payment: ExpectedPayment; reconcile: () => Promise<Delivered | Pending>;
  dispose: () => void; expiresAt: number;
};

export function verifyAgreement(input: unknown, buyerKey: Uint8Array, sellerKey: Uint8Array) {
  const agreement = parse(agreementSchema, input, 'AGREEMENT_INVALID');
  if (agreement.buyerKeyId !== sha256(buyerKey) || agreement.sellerKeyId !== sha256(sellerKey) ||
      agreement.quote.buyerKeyId !== agreement.buyerKeyId || agreement.quote.sellerKeyId !== agreement.sellerKeyId) {
    throw new Error('AGREEMENT_KEYS_INVALID');
  }
  if (!verify('quote', agreement.quote, agreement.sellerSignature, sellerKey) ||
      !verify('acceptance', agreement.quote, agreement.buyerSignature, buyerKey)) throw new Error('AGREEMENT_SIGNATURE_INVALID');
  return `0x${sha256(`Q-Handshake/v1/commitment/agreement\0${canonical(agreement)}`)}`;
}

function matchPin(key: Uint8Array, pin: Uint8Array, error: string) {
  if (key.length !== pin.length || !timingSafeEqual(key, pin)) throw new Error(error);
}

function inspect(packet: ReturnType<typeof seal>) {
  const unrelatedSecret = randomBytes(32);
  const observer = createChannels(unrelatedSecret, packet, 'buyer');
  unrelatedSecret.fill(0);
  observer.receive.sequence = BigInt(packet.sequence);
  try {
    open(observer.receive, 'delivery', packet);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'AEAD_AUTHENTICATION_FAILED') throw error;
    return { ciphertext: packet.ciphertext, rejected: true };
  } finally {
    destroyChannels(observer);
  }
  throw new Error('UNEXPECTED_OBSERVER_DECRYPTION');
}

function validateQuote(quote: Quote, expected: Omit<Quote, 'quoteId' | 'expiresAt'>, policy: Policy, now: number) {
  if (quote.expiresAt <= now || quote.expiresAt > now + quoteTtl) throw new Error('QUOTE_EXPIRED');
  if (BigInt(quote.amountAtomic) > BigInt(policy.budget)) throw new Error('BUDGET_EXCEEDED');
  if (canonical(quote) !== canonical({ ...expected, quoteId: quote.quoteId, expiresAt: quote.expiresAt })) {
    throw new Error('QUOTE_POLICY_MISMATCH');
  }
}

export async function executePurchase(options: PurchaseOptions): Promise<Delivered | Pending> {
  const { buyer, seller, buyerPin, sellerPin, policy, emit, mode, settlement } = options;
  const now = () => options.now?.() ?? Date.now();
  emit('resolving', 'Resolving seller service, recipient and public key.');
  const discovered = await options.discover();
  matchPin(discovered.publicKey, sellerPin, 'SELLER_PIN_MISMATCH');
  matchPin(buyer.publicKey, buyerPin, 'BUYER_PIN_MISMATCH');
  if (discovered.keyId !== sha256(sellerPin) || discovered.name !== seller.name || discovered.payee !== policy.payee) {
    throw new Error('DISCOVERY_MISMATCH');
  }
  const pinnedBuyer = { name: buyer.name, keyId: sha256(buyerPin), publicKey: buyerPin };
  emit('authenticating', 'Verifying pinned identities and signed handshake messages.');
  const started = startHandshake(buyer, discovered, now());
  let sellerChannel: ReturnType<typeof createChannels> | undefined;
  let buyerChannel: ReturnType<typeof createChannels> | undefined;
  let keepChannels = false;
  const dispose = () => {
    started.kemSecret.fill(0);
    if (buyerChannel) destroyChannels(buyerChannel);
    if (sellerChannel) destroyChannels(sellerChannel);
  };
  try {
    const response = respondToHandshake(seller, pinnedBuyer, started.hello, now(), options.consumeSession);
    sellerChannel = response.channels;
    const hello = { ...response.hello };
    if (mode === 'impersonate') {
      const testIdentity = identity();
      try {
        hello.signature = sign('server-hello', hello.body, testIdentity.secretKey);
      } finally {
        testIdentity.secretKey.fill(0);
      }
    }
    buyerChannel = finishHandshake(started, pinnedBuyer, discovered, hello, now());
    confirmChannels(buyerChannel, sellerChannel);
    emit('secured', 'Both agents confirmed the encrypted channel and transcript.');
    const { sessionId, transcriptHash } = buyerChannel.send;
    const { budget, ...price } = policy;
    const asset = price.chainId === HEDERA_TESTNET_CHAIN_ID ? 'hbar' : 'native';
    const terms = {
      ...price, version: VERSION, sessionId, buyerKeyId: pinnedBuyer.keyId, sellerKeyId: discovered.keyId,
      serviceId, serviceDescriptionHash: sha256(serviceDescription), asset, transcriptHash,
    } as const;
    parse(amount, budget, 'BUDGET_INVALID');
    const quote: Quote = {
      ...terms, quoteId: randomId(), expiresAt: Math.min(now() + quoteTtl, started.hello.body.expiresAt),
    };
    const sellerSignature = sign('quote', quote, seller.secretKey);
    const offered = mode === 'tamper' ? { ...quote, amountAtomic: (quote.amountAtomic === '1' ? '2' : (BigInt(quote.amountAtomic) - 1n).toString()) } : quote;
    const packet = seal(sellerChannel.send, 'quote', { quote: offered, sellerSignature });
    const received = parse(signedQuote, open(buyerChannel.receive, 'quote', packet), 'QUOTE_INVALID');
    if (!verify('quote', received.quote, received.sellerSignature, discovered.publicKey)) throw new Error('QUOTE_SIGNATURE_INVALID');
    validateQuote(received.quote, terms, policy, now());
    const agreement = parse(agreementSchema, {
      ...received, buyerSignature: sign('acceptance', received.quote, buyer.secretKey),
      buyerKeyId: pinnedBuyer.keyId, sellerKeyId: discovered.keyId, salt: randomId(),
    }, 'AGREEMENT_INVALID');
    const commitment = verifyAgreement(agreement, buyerPin, sellerPin);
    const accepted = open(sellerChannel.receive, 'acceptance', seal(buyerChannel.send, 'acceptance', agreement));
    if (verifyAgreement(accepted, pinnedBuyer.publicKey, seller.publicKey) !== commitment) throw new Error('AGREEMENT_MISMATCH');
    emit('quote_verified', 'Both signatures verified. Fixed quote passed the spending policy.');
    const payment = { ...price, commitment };
    emit('paying', 'Reserving the commitment and submitting settlement.');
    if (now() >= quote.expiresAt) throw new Error('QUOTE_EXPIRED');
    await settlement.submit(payment, quote.quoteId, quote.expiresAt);
    const expiry = started.hello.body.expiresAt;
    let result: Delivered | undefined;
    async function reconcile(): Promise<Delivered | Pending> {
      if (result) return result;
      if (now() >= expiry || !buyerChannel || !sellerChannel) throw new Error('SESSION_EXPIRED');
      const receipt = await settlement.receipt(payment);
      if (result) return result;
      if (now() >= expiry || buyerChannel.receive.closed) throw new Error('SESSION_EXPIRED');
      if (receipt.status === 'failed') throw new Error('PAYMENT_FAILED');
      if (receipt.status !== 'confirmed') return { state: 'pending', agreement, payment, reconcile, dispose, expiresAt: expiry };
      if (Object.entries(payment).some(([key, value]) => receipt.payment[key as keyof ExpectedPayment] !== value)) {
        throw new Error('PAYMENT_MISMATCH');
      }
      emit('paid', 'Receipt and settlement event match the signed agreement.');
      const delivery = seal(sellerChannel.send, 'delivery', { report: payment.chainId === HEDERA_TESTNET_CHAIN_ID ? marketReport : report });
      const observation = mode === 'intercept' ? inspect(delivery) : undefined;
      const delivered = parse(z.strictObject({ report: z.string().min(1).max(4096) }),
        open(buyerChannel.receive, 'delivery', delivery), 'DELIVERY_INVALID');
      result = { state: 'delivered', agreement, payment: receipt.payment, report: delivered.report, observation };
      emit('delivered', 'Buyer authenticated and decrypted the research briefing.');
      dispose();
      return result;
    }
    const outcome = await reconcile();
    if (outcome.state === 'pending') {
      keepChannels = true;
      emit('pending', 'Awaiting confirmed receipt. Reconciliation does not resubmit payment.');
    }
    return outcome;
  } finally {
    if (!keepChannels) dispose();
  }
}
