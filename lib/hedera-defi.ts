import {
  createPublicClient, createWalletClient, decodeEventLog, encodeFunctionData, formatUnits, http, keccak256,
  parseAbi, toHex, TransactionReceiptNotFoundError, type Address, type Hex,
} from 'viem';
import { hederaTestnet } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import type { DefiResult } from './demo-types';
import type { DecisionModel } from './decision';
import type { Journal } from './ledger';

const router = toHex(19264, { size: 20 });
const sauce = toHex(1183558, { size: 20 });
const path = [toHex(15058, { size: 20 }), sauce];
const spendTinybars = 2_000_000n;
const spendWeibars = spendTinybars * 10_000_000_000n;
const maxGas = 1_100_000n;
const maxGasFee = 2_500_000_000_000_000_000n;
const outputDecimals = 6;
const abi = parseAbi([
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
const transport = http(undefined, { timeout: 7_000, retryCount: 0 });
const client = createPublicClient({ chain: hederaTestnet, transport });

async function quote(input: bigint, blockNumber: bigint) {
  const [quotedInput, output] = await client.readContract({
    address: router, abi, functionName: 'getAmountsOut', args: [input, path], blockNumber,
  });
  if (quotedInput !== input || output <= 0n) throw new Error('DEFI_QUOTE_INVALID');
  return output;
}

async function observe(hash: Hex, account: Address, minOutput: bigint, decision: DefiResult): Promise<DefiResult> {
  try {
    const receipt = await client.getTransactionReceipt({ hash });
    if (receipt.transactionHash !== hash || receipt.to?.toLowerCase() !== router ||
        receipt.from.toLowerCase() !== account.toLowerCase()) throw new Error('DEFI_RECEIPT_MISMATCH');
    if (receipt.status === 'reverted') return { ...decision, state: 'failed', txHash: hash };
    const received = receipt.logs.reduce((total, log) => {
      if (log.address.toLowerCase() !== sauce || log.removed) return total;
      try {
        const { args } = decodeEventLog({ abi, eventName: 'Transfer', data: log.data, topics: log.topics, strict: true });
        return args.to.toLowerCase() === account.toLowerCase() ? total + args.value : total;
      } catch { return total; }
    }, 0n);
    if (received < minOutput) throw new Error('DEFI_RECEIPT_MISMATCH');
    return { ...decision, state: 'confirmed', txHash: hash, received: formatUnits(received, outputDecimals) };
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return { ...decision, state: 'pending', txHash: hash };
    throw error;
  }
}

export async function evaluateHederaDefi(input: {
  key: Hex; runId: string; commitment: Hex; report: string; previous?: DefiResult;
  model: DecisionModel; journal: Journal;
}): Promise<DefiResult> {
  const account = privateKeyToAccount(input.key);
  const ledger = input.journal;
  const existing = await ledger.hashFor(input.commitment);
  if (existing) {
    if (!input.previous) throw new Error('DEFI_ALREADY_RESERVED');
    const minimum = BigInt(input.previous.minOutputAtomic);
    return observe(existing, account.address, minimum, input.previous);
  }

  if (await client.getChainId() !== hederaTestnet.id) throw new Error('DEFI_WRONG_NETWORK');
  const block = await client.getBlockNumber();
  const [output, halfOutput] = await Promise.all([quote(spendTinybars, block), quote(spendTinybars / 2n, block)]);
  const twiceHalf = halfOutput * 2n;
  const impactBps = output < twiceHalf ? Number((twiceHalf - output) * 10_000n / twiceHalf) : 0;
  const minimum = (output * 99n + 99n) / 100n;
  const decision = await input.model.decide(JSON.stringify({
    report: input.report,
    quote: {
      network: 'Hedera Testnet', venue: 'SaucerSwap V1', block: block.toString(), spendHbar: '0.02',
      expectedSauce: formatUnits(output, outputDecimals), impactBps,
    },
  }));
  const result: DefiResult = {
    state: 'hold', model: input.model.label, modelAction: decision.shouldSwap ? 'swap' : 'hold', reason: decision.reason,
    quotedOutput: formatUnits(output, outputDecimals), minOutput: formatUnits(minimum, outputDecimals),
    minOutputAtomic: minimum.toString(), quoteBlock: block.toString(), impactBps,
  };
  if (!decision.shouldSwap) return result;
  if (impactBps >= 100) return { ...result, guardrail: 'Price impact reached the 100 bps limit.' };

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 90);
  const data = encodeFunctionData({
    abi, functionName: 'swapExactETHForTokens', args: [minimum, path, account.address, deadline],
  });
  const [estimate, gasPrice, nonce] = await Promise.all([
    client.estimateGas({ account: account.address, to: router, value: spendWeibars, data }),
    client.getGasPrice(),
    client.getTransactionCount({ address: account.address, blockTag: 'pending' }),
  ]);
  const gas = (estimate * 11n + 9n) / 10n;
  if (gas <= 0n || gas > maxGas || gasPrice <= 0n || gas * gasPrice > maxGasFee) {
    return { ...result, guardrail: 'Estimated gas exceeds the Testnet fee cap.' };
  }
  const serializedTransaction = await account.signTransaction({
    type: 'legacy', chainId: hederaTestnet.id, nonce, gas, gasPrice, to: router, value: spendWeibars, data,
  });
  const hash = keccak256(serializedTransaction);
  await ledger.reserve(input.runId, input.commitment, hash);
  const wallet = createWalletClient({ account, chain: hederaTestnet, transport });
  try {
    await wallet.sendRawTransaction({ serializedTransaction });
  } catch {
    // An unclear relay response still requires reconciliation of the original hash.
  }
  try {
    return await observe(hash, account.address, minimum, result);
  } catch {
    // Preserve the hash and terms so the next receipt check can reconcile this reservation.
    return { ...result, state: 'pending', txHash: hash };
  }
}
