import { expect, test } from 'vitest';
import { identity } from '../lib/crypto';
import { executePurchase, verifyAgreement, type PurchaseOptions, type Settlement } from '../lib/purchase';

const buyer = { ...identity(), name: 'buyer.local' };
const seller = { ...identity(), name: 'seller.local' };
const policy = {
  amountAtomic: '100', budget: '150', chainId: '31337',
  payer: '0x0000000000000000000000000000000000000001',
  payee: '0x0000000000000000000000000000000000000002',
  settlementContract: '0x0000000000000000000000000000000000000003',
} as const;

function setup(mode: PurchaseOptions['mode'] = 'normal') {
  let submissions = 0;
  let receiptStatus: 'confirmed' | 'failed' | 'pending' = 'confirmed';
  let wrongAmount = false;
  const settlement: Settlement = {
    async submit() { submissions += 1; },
    async receipt(expected) {
      return receiptStatus === 'confirmed'
        ? { status: 'confirmed', payment: { ...expected, amountAtomic: wrongAmount ? '99' : expected.amountAtomic } }
        : { status: receiptStatus };
    },
  };
  const input: PurchaseOptions = {
    buyer, seller, buyerPin: buyer.publicKey, sellerPin: seller.publicKey, policy, mode, settlement,
    discover: async () => ({ name: seller.name, keyId: seller.keyId, publicKey: seller.publicKey, payee: policy.payee }),
    consumeSession: () => true,
    emit: () => {},
  };
  return {
    input, submissions: () => submissions,
    receiptStatus: (status: typeof receiptStatus) => { receiptStatus = status; },
    wrongAmount: () => { wrongAmount = true; },
  };
}

test('confirms payment before returning report and independently verifies agreement', async () => {
  const { input, submissions } = setup();
  const result = await executePurchase(input);
  expect(result.state).toBe('delivered');
  if (result.state !== 'delivered') throw new Error('Missing delivery');
  expect(result.report).toContain('Synthetic research');
  expect(verifyAgreement(result.agreement, buyer.publicKey, seller.publicKey)).toBe(result.payment.commitment);
  expect(submissions()).toBe(1);
});

test('passive observer sees ciphertext and failed authentication while buyer receives report', async () => {
  const { input } = setup('intercept');
  const result = await executePurchase(input);
  expect(result.state).toBe('delivered');
  if (result.state !== 'delivered') throw new Error('Missing delivery');
  expect(result.observation?.rejected).toBe(true);
  expect(result.observation?.ciphertext).not.toContain('Synthetic research');
});

test.each([
  ['impersonate', 'SELLER_SIGNATURE_INVALID'],
  ['tamper', 'QUOTE_SIGNATURE_INVALID'],
] as const)('%s fails verification before submission', async (mode, code) => {
  const { input, submissions } = setup(mode);
  await expect(executePurchase(input)).rejects.toThrow(code);
  expect(submissions()).toBe(0);
});

test('rejects an expired quote before submitting payment', async () => {
  const { input, submissions } = setup();
  const now = Date.now();
  input.now = () => now;
  input.emit = (stage) => {
    if (stage === 'secured') {
      let calls = 0;
      input.now = () => now + (calls++ < 1 ? 0 : 120_001);
    }
  };
  await expect(executePurchase(input)).rejects.toThrow('QUOTE_EXPIRED');
  expect(submissions()).toBe(0);
});

test('rejects an ENS key that differs from independently pinned key', async () => {
  const { input, submissions } = setup();
  input.sellerPin = identity().publicKey;
  await expect(executePurchase(input)).rejects.toThrow('SELLER_PIN_MISMATCH');
  expect(submissions()).toBe(0);
});

test('rejects a consumed signed hello', async () => {
  const { input, submissions } = setup();
  input.consumeSession = () => false;
  await expect(executePurchase(input)).rejects.toThrow('SESSION_REPLAY');
  expect(submissions()).toBe(0);
});

test('withholds the report while a payment is pending, then reconciles without resubmitting', async () => {
  const { input, receiptStatus, submissions } = setup();
  receiptStatus('pending');
  const result = await executePurchase(input);
  expect(result.state).toBe('pending');
  if (result.state !== 'pending') throw new Error('Missing reconciliation handle');
  expect(result).not.toHaveProperty('report');
  receiptStatus('confirmed');
  expect((await result.reconcile()).state).toBe('delivered');
  expect(submissions()).toBe(1);
});

test('withholds the report on a failed receipt', async () => {
  const { input, receiptStatus } = setup();
  receiptStatus('failed');
  await expect(executePurchase(input)).rejects.toThrow('PAYMENT_FAILED');
});

test('withholds the report on an event with mismatched value', async () => {
  const { input, wrongAmount } = setup();
  wrongAmount();
  await expect(executePurchase(input)).rejects.toThrow('PAYMENT_MISMATCH');
});

test('signs Hedera Testnet amounts explicitly as HBAR tinybars', async () => {
  const { input } = setup();
  input.policy = { ...input.policy, chainId: '296', amountAtomic: '1000000', budget: '2000000' };
  const result = await executePurchase(input);
  if (result.state !== 'delivered') throw new Error('Missing delivery');
  expect(result.agreement.quote).toMatchObject({ asset: 'hbar', chainId: '296', amountAtomic: '1000000' });
});
