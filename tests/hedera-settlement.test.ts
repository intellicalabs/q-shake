import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  decodeFunctionData, encodeAbiParameters, encodeEventTopics, keccak256,
  parseAbi, parseTransaction, recoverTransactionAddress, type Hex, type TransactionSerialized,
} from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hederaSettlement } from '../lib/hedera';
import { Ledger } from '../lib/ledger';
import type { Policy } from '../lib/purchase';

// Public fixture key used only with the intercepted RPC transport.
const key = `0x${'01'.repeat(32)}` as const;
const policy: Policy = {
  chainId: '296',
  payer: '0x1a642f0e3c3af545e7acbd38b07251b3990914f1',
  payee: '0x1234567890123456789012345678901234567890',
  settlementContract: '0x2345678901234567890123456789012345678901',
  amountAtomic: '12500000',
  budget: '25000000',
};
const commitment = `0x${'ab'.repeat(32)}` as const;
const quoteId = 'q'.repeat(43);
const expected = {
  commitment, chainId: policy.chainId, payer: policy.payer, payee: policy.payee,
  settlementContract: policy.settlementContract, amountAtomic: policy.amountAtomic,
};
const code = '0x60006000';
const blockHash = `0x${'cd'.repeat(32)}`;
const abi = parseAbi([
  'function pay(bytes32 commitment, address payee) payable',
  'event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount)',
]);

let directory: string;
let ledger: Ledger;
let sent: Hex[];
let methods: string[];
let result: unknown;
let responseOverrides: Map<string, unknown>;
let dropSubmission: boolean;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'qh-hedera-'));
  ledger = new Ledger(directory);
  sent = [];
  methods = [];
  result = null;
  responseOverrides = new Map();
  dropSubmission = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('https://testnet.hashio.io/api');
    const { id, method, params } = JSON.parse(init.body as string);
    methods.push(method);
    const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id, result });
    if (responseOverrides.has(method)) return reply(responseOverrides.get(method));
    switch (method) {
      case 'eth_chainId': return reply('0x128');
      case 'eth_getCode': return reply(code);
      case 'eth_getTransactionCount': return reply('0x2');
      case 'eth_gasPrice': return reply('0x1a0c4506c00');
      case 'eth_estimateGas': return reply('0x10000');
      case 'eth_sendRawTransaction': {
        const raw = params[0] as Hex;
        const hash = keccak256(raw);
        expect(await ledger.hashFor(commitment)).toBe(hash);
        sent.push(raw);
        if (dropSubmission) throw new Error('connection dropped');
        return reply(hash);
      }
      case 'eth_getTransactionReceipt': {
        expect(params).toEqual([await ledger.hashFor(commitment)]);
        return reply(result);
      }
      default: throw new Error(`Unexpected RPC method ${method}`);
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(directory, { recursive: true, force: true });
});

function adapter(settlementPolicy = policy) {
  return hederaSettlement({ key, policy: settlementPolicy, runtimeCodeHash: keccak256(code), ledger });
}

async function submit() {
  const settlement = adapter();
  await settlement.submit(expected, quoteId, Date.now() + 10_000);
  const hash = await ledger.hashFor(commitment);
  if (!hash) throw new Error('Hedera transaction was not reserved');
  return { settlement, hash };
}

function confirmedReceipt(hash: Hex, status = '0x1', eventAmount = 12_500_000n) {
  const location = { transactionHash: hash, transactionIndex: '0x0', blockNumber: '0x100', blockHash };
  return {
    ...location, status, type: '0x0', from: policy.payer, to: policy.settlementContract, contractAddress: null,
    cumulativeGasUsed: '0x8650', gasUsed: '0x8650', effectiveGasPrice: '0x1a0c4506c00',
    logsBloom: `0x${'00'.repeat(256)}`,
    logs: [{
      ...location, logIndex: '0x0', address: policy.settlementContract, removed: false,
      topics: encodeEventTopics({
        abi, eventName: 'PaymentSettled',
        args: { commitment, payer: policy.payer as Hex, payee: policy.payee as Hex },
      }),
      data: encodeAbiParameters([{ type: 'uint256' }], [eventAmount]),
    }],
  };
}

describe('Hedera Testnet settlement', () => {
  it('journals the signed chain-296 payment before sending the exact value in weibars', async () => {
    const { hash } = await submit();
    expect(sent).toHaveLength(1);
    const [raw] = sent;
    const transaction = parseTransaction(raw);
    expect(transaction).toMatchObject({
      chainId: 296, to: policy.settlementContract, nonce: 2, type: 'legacy',
      value: 125_000_000_000_000_000n, gasPrice: 1_790_000_000_000n,
    });
    expect(await recoverTransactionAddress({ serializedTransaction: raw as TransactionSerialized })).toBe('0x1a642f0E3c3aF545E7AcBD38b07251B3990914F1');
    expect(decodeFunctionData({ abi, data: transaction.data! })).toEqual({
      functionName: 'pay', args: [commitment, policy.payee],
    });
    expect(hash).toBe(keccak256(raw));
  });

  it('confirms the signed quote only when the successful contract event reports the exact tinybars', async () => {
    const { settlement, hash } = await submit();
    result = confirmedReceipt(hash);
    expect(await settlement.receipt(expected)).toEqual({
      status: 'confirmed',
      payment: { ...expected, txHash: hash, gasUsed: '34384', blockNumber: '256' },
    });
    result = confirmedReceipt(hash, '0x1', 125_000_000_000_000_000n);
    await expect(settlement.receipt(expected)).rejects.toThrow('PAYMENT_MISMATCH');
    result = confirmedReceipt(hash, '0x0');
    expect(await settlement.receipt(expected)).toEqual({ status: 'failed' });
  });

  it('reconciles an ambiguous submission using its persisted hash without broadcasting a second payment', async () => {
    dropSubmission = true;
    const { settlement, hash } = await submit();
    expect(await settlement.receipt(expected)).toEqual({ status: 'pending' });
    await expect(settlement.submit(expected, quoteId, Date.now() + 10_000)).rejects.toThrow('PAYMENT_ALREADY_RESERVED');
    expect(sent).toHaveLength(1);
    result = confirmedReceipt(hash);
    expect(await adapter().receipt(expected)).toMatchObject({ status: 'confirmed', payment: { txHash: hash } });
  });

  it.each([
    ['eth_chainId', '0x127', 'HEDERA_CONTRACT_MISMATCH'],
    ['eth_getCode', '0x6000', 'HEDERA_CONTRACT_MISMATCH'],
    ['eth_estimateGas', '0x50000', 'HEDERA_GAS_LIMIT_EXCEEDED'],
    ['eth_gasPrice', '0x4000000000000', 'HEDERA_FEE_CAP_EXCEEDED'],
  ])('withholds submission on unsafe %s data', async (method, response, error) => {
    responseOverrides.set(method, response);
    await expect(adapter().submit(expected, quoteId, Date.now() + 10_000)).rejects.toThrow(error);
    expect(await ledger.hashFor(commitment)).toBeUndefined();
    expect(methods).not.toContain('eth_sendRawTransaction');
  });

  it('rejects an expired quote without reserving funds', async () => {
    await expect(adapter().submit(expected, quoteId, Date.now() - 1)).rejects.toThrow('QUOTE_EXPIRED');
    expect(await ledger.hashFor(commitment)).toBeUndefined();
    expect(methods).toEqual([]);
  });

  it('rejects terms outside local policy before the RPC is contacted', async () => {
    await expect(adapter().submit({ ...expected, payee: policy.payer }, quoteId, Date.now() + 10_000))
      .rejects.toThrow('SETTLEMENT_POLICY_MISMATCH');
    await expect(adapter().receipt({ ...expected, amountAtomic: '1' })).rejects.toThrow('SETTLEMENT_POLICY_MISMATCH');
    expect(methods).toEqual([]);
  });
});
