import {
  BaseError, createPublicClient, createWalletClient, decodeEventLog, encodeFunctionData, http,
  HttpRequestError, keccak256, parseAbi, TimeoutError, TransactionReceiptNotFoundError, type Address, type Hex,
} from 'viem';
import { hederaTestnet } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import type { Journal, Recovery } from './ledger';
import type { ExpectedPayment, Policy, Settlement } from './purchase';
import { address, amount } from './schemas';

const abi = parseAbi([
  'function pay(bytes32 commitment, address payee) payable',
  'event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount)',
]);
const chainId = String(hederaTestnet.id);
const weibarsPerTinybar = 10_000_000_000n;
const maxGas = 200_000n;
const maxGasFeeWeibars = 1_000_000_000_000_000_000n;
const bytes32 = /^0x[0-9a-f]{64}$/;
const maximumTinybars = (1n << 63n) - 1n;

export function hederaSettlement(config: {
  key: Hex; policy: Policy; runtimeCodeHash: Hex; ledger: Journal; run?: Omit<Recovery, 'payment'>;
}): Settlement {
  const { policy, ledger } = config;
  const account = privateKeyToAccount(config.key);
  const payer = account.address.toLowerCase();
  if (policy.chainId !== chainId || policy.payer !== payer ||
      !address.safeParse(policy.settlementContract).success || !address.safeParse(policy.payee).success ||
      policy.payee === payer || policy.payee === policy.settlementContract ||
      !amount.safeParse(policy.amountAtomic).success || !amount.safeParse(policy.budget).success ||
      BigInt(policy.amountAtomic) > BigInt(policy.budget) || BigInt(policy.amountAtomic) > maximumTinybars ||
      !bytes32.test(config.runtimeCodeHash)) throw new Error('SETTLEMENT_POLICY_MISMATCH');

  const contract = policy.settlementContract as Address;
  const payee = policy.payee as Address;
  const tinybars = BigInt(policy.amountAtomic);
  const transport = http(undefined, { timeout: 5_000, retryCount: 0 });
  const publicClient = createPublicClient({ chain: hederaTestnet, transport });
  const wallet = createWalletClient({ chain: hederaTestnet, account, transport });

  function assertPolicy(expected: ExpectedPayment) {
    if (expected.chainId !== chainId || expected.settlementContract !== contract || expected.payer !== payer ||
        expected.payee !== payee || expected.amountAtomic !== tinybars.toString() ||
        !bytes32.test(expected.commitment) || /^0x0+$/.test(expected.commitment)) throw new Error('SETTLEMENT_POLICY_MISMATCH');
  }

  async function verifyNetwork() {
    const [chain, code] = await Promise.all([publicClient.getChainId(), publicClient.getCode({ address: contract })]);
    if (chain !== hederaTestnet.id || !code || keccak256(code) !== config.runtimeCodeHash) {
      throw new Error('HEDERA_CONTRACT_MISMATCH');
    }
  }

  function assertUnexpired(expiresAt: number) {
    if (!Number.isSafeInteger(expiresAt) || Date.now() >= expiresAt) throw new Error('QUOTE_EXPIRED');
  }

  return {
    async submit(expected, quoteId, expiresAt) {
      assertPolicy(expected);
      assertUnexpired(expiresAt);
      const commitment = expected.commitment as Hex;
      if (await ledger.hashFor(commitment)) throw new Error('PAYMENT_ALREADY_RESERVED');
      await verifyNetwork();
      // Hashio accepts weibars. The EVM executes the call and emits msg.value in tinybars.
      const value = tinybars * weibarsPerTinybar;
      const data = encodeFunctionData({ abi, functionName: 'pay', args: [commitment, payee] });
      const [estimatedGas, gasPrice, nonce] = await Promise.all([
        publicClient.estimateGas({ account: account.address, to: contract, data, value }),
        publicClient.getGasPrice(),
        publicClient.getTransactionCount({ address: account.address, blockTag: 'pending' }),
      ]);
      const gas = (estimatedGas * 6n + 4n) / 5n;
      if (gas <= 0n || gas > maxGas) throw new Error('HEDERA_GAS_LIMIT_EXCEEDED');
      if (gasPrice <= 0n || gas * gasPrice > maxGasFeeWeibars) throw new Error('HEDERA_FEE_CAP_EXCEEDED');
      if (!Number.isSafeInteger(nonce) || nonce < 0) throw new Error('HEDERA_NONCE_INVALID');
      const serializedTransaction = await account.signTransaction({
        type: 'legacy', chainId: hederaTestnet.id, to: contract, nonce, gas, gasPrice, value, data,
      });
      const hash = keccak256(serializedTransaction);
      assertUnexpired(expiresAt);
      await ledger.reserve(quoteId, commitment, hash, config.run && { ...config.run, payment: expected });
      // Reconcile by the reserved hash after any uncertain response. Never sign a replacement.
      try {
        await wallet.sendRawTransaction({ serializedTransaction });
      } catch { return; }
    },

    async receipt(expected) {
      assertPolicy(expected);
      const hash = await ledger.hashFor(expected.commitment);
      if (!hash) throw new Error('PAYMENT_NOT_RESERVED');
      try {
        await verifyNetwork();
        const receipt = await publicClient.getTransactionReceipt({ hash });
        if (receipt.transactionHash !== hash || receipt.from.toLowerCase() !== payer ||
            receipt.to?.toLowerCase() !== contract || !receipt.blockHash || receipt.blockNumber == null ||
            receipt.blockNumber <= 0n || receipt.gasUsed <= 0n || receipt.gasUsed > maxGas) throw new Error('PAYMENT_MISMATCH');
        if (receipt.status === 'reverted') return { status: 'failed' };
        if (receipt.status !== 'success') throw new Error('PAYMENT_MISMATCH');
        const events = receipt.logs.flatMap((log) => {
          if (log.address.toLowerCase() !== contract) return [];
          try {
            const { args } = decodeEventLog({ abi, eventName: 'PaymentSettled', topics: log.topics, data: log.data, strict: true });
            return [{ log, args }];
          } catch { return []; }
        });
        if (events.length !== 1) throw new Error('PAYMENT_MISMATCH');
        const [{ log, args }] = events;
        if (log.removed || log.transactionHash !== hash || log.blockHash !== receipt.blockHash ||
            log.blockNumber !== receipt.blockNumber || args.commitment !== expected.commitment ||
            args.payer.toLowerCase() !== payer || args.payee.toLowerCase() !== payee ||
            args.amount !== tinybars) throw new Error('PAYMENT_MISMATCH');

        return {
          status: 'confirmed',
          payment: { ...expected, txHash: hash, gasUsed: receipt.gasUsed.toString(), blockNumber: receipt.blockNumber.toString() },
        };
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError ||
            (error instanceof BaseError && error.walk((cause) => cause instanceof HttpRequestError || cause instanceof TimeoutError))) {
          return { status: 'pending' };
        }
        throw error;
      }
    },
  };
}
