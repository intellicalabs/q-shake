import {
  BaseError, createPublicClient, createWalletClient, decodeEventLog, encodeFunctionData,
  http, HttpRequestError, InvalidParamsRpcError, InvalidRequestRpcError, keccak256, parseAbi, RpcRequestError,
  TimeoutError, TransactionReceiptNotFoundError, type Address, type Hex,
} from 'viem';
import { foundry } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import type { Ledger, Recovery } from './ledger';
import type { Policy, Settlement } from './purchase';

const abi = parseAbi([
  'function pay(bytes32 commitment, address payee) payable',
  'event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount)',
]);

export function anvilSettlement(config: {
  rpc: string; key: Hex; policy: Policy; runtimeCodeHash: Hex; ledger: Ledger; run?: Omit<Recovery, 'payment'>;
}): Settlement {
  const { policy } = config;
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(config.rpc) || policy.chainId !== String(foundry.id)) {
    throw new Error('ANVIL_LOOPBACK_REQUIRED');
  }
  const account = privateKeyToAccount(config.key);
  const contract = policy.settlementContract as Address;
  const publicClient = createPublicClient({ chain: foundry, transport: http(config.rpc, { timeout: 3_000, retryCount: 0 }) });
  const wallet = createWalletClient({ account, chain: foundry, transport: http(config.rpc, { timeout: 3_000, retryCount: 0 }) });
  const { ledger } = config;

  async function verifyNetwork() {
    const [chain, code] = await Promise.all([publicClient.getChainId(), publicClient.getCode({ address: contract })]);
    if (chain !== foundry.id || !code || keccak256(code) !== config.runtimeCodeHash) throw new Error('ANVIL_CONTRACT_MISMATCH');
  }

  return {
    async submit(expected, quoteId, expiresAt) {
      if (expected.chainId !== policy.chainId || expected.settlementContract !== contract ||
          expected.payer !== account.address.toLowerCase() || expected.payer !== policy.payer ||
          expected.payee !== policy.payee || expected.amountAtomic !== policy.amountAtomic ||
          BigInt(expected.amountAtomic) > BigInt(policy.budget)) throw new Error('SETTLEMENT_POLICY_MISMATCH');
      await verifyNetwork();
      const commitment = expected.commitment as Hex;
      const request = await wallet.prepareTransactionRequest({
        account, to: contract, value: BigInt(expected.amountAtomic),
        data: encodeFunctionData({ abi, functionName: 'pay', args: [commitment, expected.payee as Address] }),
      });
      const serialized = await wallet.signTransaction(request);
      const hash = keccak256(serialized);
      if (Date.now() >= expiresAt) throw new Error('QUOTE_EXPIRED');
      ledger.reserve(quoteId, commitment, hash, config.run && { ...config.run, payment: expected });
      // The hash is known before submission. A transport error leaves it available for receipt lookup.
      let submitted: Hex;
      try {
        submitted = await wallet.sendRawTransaction({ serializedTransaction: serialized });
      } catch (error) {
        const definitive = error instanceof BaseError && error.walk((cause) =>
          cause instanceof InvalidParamsRpcError || cause instanceof InvalidRequestRpcError ||
          (cause instanceof RpcRequestError && /insufficient funds|intrinsic gas too low/i.test(cause.details ?? '')));
        if (definitive) throw new Error('PAYMENT_SUBMISSION_REJECTED');
        return;
      }
      if (submitted !== hash) throw new Error('ANVIL_TRANSACTION_HASH_MISMATCH');
    },

    async receipt(expected) {
      const hash = ledger.hashFor(expected.commitment);
      if (!hash) throw new Error('PAYMENT_NOT_RESERVED');
      try {
        await verifyNetwork();
        const receipt = await publicClient.getTransactionReceipt({ hash });
        if (receipt.transactionHash !== hash || receipt.from.toLowerCase() !== expected.payer ||
            receipt.to?.toLowerCase() !== contract || receipt.blockNumber === null) throw new Error('PAYMENT_MISMATCH');
        if (receipt.status !== 'success') return { status: 'failed' };
        const events = receipt.logs.flatMap((log) => {
          if (log.address.toLowerCase() !== contract) return [];
          try {
            return [decodeEventLog({ abi, eventName: 'PaymentSettled', topics: log.topics, data: log.data, strict: true }).args];
          } catch { return []; }
        });
        if (events.length !== 1) throw new Error('PAYMENT_MISMATCH');
        const [event] = events;
        return {
          status: 'confirmed',
          payment: {
            chainId: String(foundry.id), settlementContract: contract, commitment: event.commitment,
            payer: event.payer.toLowerCase(), payee: event.payee.toLowerCase(), amountAtomic: event.amount.toString(),
            txHash: hash, gasUsed: receipt.gasUsed.toString(), blockNumber: receipt.blockNumber.toString(),
          },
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
