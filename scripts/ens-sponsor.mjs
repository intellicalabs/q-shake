import { readFileSync } from 'node:fs';
import { zeroAddress } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import { pinFingerprint, sellerProfile, validateSellerRecordValues } from '../lib/ens-profile.mjs';
import { readSellerRecords, sepoliaClient } from '../lib/ens-rpc.mjs';

const command = process.argv[2];
const rpc = process.env.ENS_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';

async function run() {
  if (command === 'probe') {
    const client = sepoliaClient(rpc);
    const chainId = await client.getChainId();
    if (chainId !== sepolia.id) throw new Error('ENS_CHAIN_MISMATCH');
    const block = await client.getBlockNumber();
    const name = 'ur.integration-tests.eth';
    const universalResolver = sepolia.contracts.ensUniversalResolver.address;
    const [resolverCode, address, resolver, description] = await Promise.all([
      client.getCode({ address: universalResolver, blockNumber: block }),
      client.getEnsAddress({ name, blockNumber: block, strict: true }),
      client.getEnsResolver({ name, blockNumber: block }),
      client.getEnsText({ name, key: 'description', blockNumber: block, strict: true }),
    ]);
    if (!resolverCode || address !== '0x2222222222222222222222222222222222222222') throw new Error('ENS_FIXTURE_MISMATCH');
    return { chainId, block: block.toString(), universalResolver, fixture: { name, resolver, address, description } };
  }
  if (command !== 'records' && command !== 'verify') throw new Error('Usage: pnpm ens:sponsor <probe|records|verify>');

  const buyer = process.env.ENS_BUYER_NAME ? normalize(process.env.ENS_BUYER_NAME) : null;
  const seller = process.env.ENS_SELLER_NAME ? normalize(process.env.ENS_SELLER_NAME) : null;
  const buyerPin = readFileSync('local-data/buyer/ml-dsa65.pin');
  const sellerPin = readFileSync('local-data/seller/ml-dsa65.pin');
  const payee = readFileSync('local-data/anvil-payee.txt', 'utf8').trim();
  const profile = sellerProfile(sellerPin, payee, process.env.ENS_SELLER_ENDPOINT || null);
  const pins = { buyer: pinFingerprint(buyerPin), seller: pinFingerprint(sellerPin) };

  if (command === 'records') return {
    chainId: sepolia.id, buyer, seller, pins, sellerRecords: profile,
    missing: [
      !buyer && 'ENS_BUYER_NAME', !seller && 'ENS_SELLER_NAME',
      !profile['qhandshake.endpoint'] && 'ENS_SELLER_ENDPOINT',
    ].filter(Boolean),
  };
  if (!buyer || !seller || buyer === seller || !profile['qhandshake.endpoint'] || !process.env.ENS_RPC_URL) {
    throw new Error('ENS_CONFIG_INCOMPLETE');
  }
  if (pins.buyer !== process.env.BUYER_MLDSA_KEY_PIN || pins.seller !== process.env.SELLER_MLDSA_KEY_PIN) {
    throw new Error('ENS_PIN_CONFIG_MISMATCH');
  }
  const client = sepoliaClient(rpc);
  const chainId = await client.getChainId();
  if (chainId !== sepolia.id) throw new Error('ENS_CHAIN_MISMATCH');
  const block = await client.getBlockNumber();
  const [buyerAddress, sellerAddress, sellerResolver, records] = await Promise.all([
    client.getEnsAddress({ name: buyer, blockNumber: block, strict: true }),
    client.getEnsAddress({ name: seller, blockNumber: block, strict: true }),
    client.getEnsResolver({ name: seller, blockNumber: block }),
    readSellerRecords(client, seller, block),
  ]);
  if (!buyerAddress || !sellerAddress || buyerAddress === zeroAddress || sellerAddress === zeroAddress) {
    throw new Error('ENS_AGENT_ADDRESS_UNRESOLVED');
  }
  validateSellerRecordValues(records, profile, sellerPin);
  return {
    chainId, block: block.toString(),
    universalResolver: sepolia.contracts.ensUniversalResolver.address,
    buyer: { name: buyer, address: buyerAddress },
    seller: { name: seller, address: sellerAddress, resolver: sellerResolver, records },
  };
}

try {
  console.log(JSON.stringify(await run(), null, 2));
} catch (error) {
  // RPC errors may include private provider URLs. Output only a safe error name or local error code.
  const expected = error instanceof Error && /^(ENS_[A-Z_]+|Usage: pnpm ens:sponsor <probe\|records\|verify>)$/.test(error.message);
  if (error instanceof Error && error.code === 'ENOENT') {
    console.error('Local public pins or payee are missing. Run one local purchase to provision them.');
  } else {
    console.error(expected ? error.message : error instanceof Error ? error.name : 'ENS_PREFLIGHT_FAILED');
  }
  process.exitCode = 1;
}
