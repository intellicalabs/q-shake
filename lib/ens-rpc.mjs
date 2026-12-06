// @ts-check
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import { sellerRecordKeys } from './ens-profile.mjs';

/** @param {string} rpc */
export function sepoliaClient(rpc) {
  const url = URL.parse(rpc);
  if (!url || url.protocol !== 'https:') throw new Error('ENS_RPC_INVALID');
  return createPublicClient({ chain: sepolia, transport: http(url.href, { timeout: 6000, retryCount: 0 }), ccipRead: false });
}

/**
 * @param {ReturnType<typeof sepoliaClient>} client
 * @param {string} seller
 * @param {bigint} [blockNumber]
 */
export async function readSellerRecords(client, seller, blockNumber) {
  if (await client.getChainId() !== sepolia.id) throw new Error('ENS_CHAIN_MISMATCH');
  const name = normalize(seller);
  const height = blockNumber ?? await client.getBlockNumber();
  const [endpoint, service, suite, sigKey, keyId, payee] = await Promise.all(sellerRecordKeys.map((key) =>
    client.getEnsText({ name, key, blockNumber: height, strict: true })));
  return {
    'qhandshake.endpoint': endpoint,
    'qhandshake.service': service,
    'qhandshake.suite': suite,
    'qhandshake.sigKey': sigKey,
    'qhandshake.keyId': keyId,
    'qhandshake.payee': payee,
  };
}
