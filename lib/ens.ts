import { normalize } from 'viem/ens';
import { sellerProfile, validateSellerRecordValues } from './ens-profile.mjs';
import { readSellerRecords, sepoliaClient } from './ens-rpc.mjs';
import type { Peer } from './handshake';

export function ensDiscovery(config: { rpc: string; seller: Peer; endpoint: string; payee: string }) {
  const client = sepoliaClient(config.rpc);
  const name = normalize(config.seller.name);
  const publicKey = config.seller.publicKey;
  const expected = sellerProfile(publicKey, config.payee, config.endpoint);

  return async () => {
    const records = await readSellerRecords(client, name);
    const payee = validateSellerRecordValues(records, expected, publicKey);
    return { name, keyId: expected['qhandshake.keyId'], publicKey, payee };
  };
}
