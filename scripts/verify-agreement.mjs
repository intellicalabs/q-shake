import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import canonicalize from 'canonicalize';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

export function verifyExport(exported, buyerKey, sellerKey) {
  const sha256 = (data) => createHash('sha256').update(data).digest('hex');
  const { agreement, commitment } = exported;
  const { quote, buyerKeyId, sellerKeyId, buyerSignature, sellerSignature, salt } = agreement;
  const fields = 'amountAtomic asset buyerKeyId chainId expiresAt payee payer quoteId sellerKeyId serviceDescriptionHash serviceId sessionId settlementContract transcriptHash version'.split(' ');
  if (quote.asset === 'hbar') {
    if (quote.chainId !== '296' || !/^[1-9][0-9]{0,18}$/.test(quote.amountAtomic) ||
        BigInt(quote.amountAtomic) > (1n << 63n) - 1n) throw new Error('Hedera quote context mismatch');
  } else if (quote.asset !== 'native' || quote.chainId === '296') {
    throw new Error('Agreement asset invalid');
  }
  const canonicalBytes = (value, length) => {
    if (typeof value !== 'string') throw new Error('Invalid agreement encoding');
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.length !== length || bytes.toString('base64url') !== value) throw new Error('Invalid agreement encoding');
    return bytes;
  };
  if (Object.keys(agreement).sort().join(' ') !== 'buyerKeyId buyerSignature quote salt sellerKeyId sellerSignature' ||
      Object.keys(quote).sort().join(' ') !== fields.sort().join(' ') || quote.version !== 1 ||
      buyerKey.length !== 1952 || sellerKey.length !== 1952 ||
      buyerKeyId !== sha256(buyerKey) || sellerKeyId !== sha256(sellerKey) ||
      quote.buyerKeyId !== buyerKeyId || quote.sellerKeyId !== sellerKeyId) throw new Error('Agreement context mismatch');
  canonicalBytes(salt, 32);
  const serialized = canonicalize(quote);
  const verify = (purpose, signature, key) => ml_dsa65.verify(
    canonicalBytes(signature, 3309), Buffer.from(`Q-Handshake/v1/sign/${purpose}\0${serialized}`), key,
  );
  if (!verify('quote', sellerSignature, sellerKey) || !verify('acceptance', buyerSignature, buyerKey)) {
    throw new Error('Agreement signature invalid');
  }
  const actual = `0x${sha256(`Q-Handshake/v1/commitment/agreement\0${canonicalize(agreement)}`)}`;
  if (actual !== commitment) throw new Error('Commitment mismatch');
  return actual;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , file, buyerPin = 'local-data/buyer/ml-dsa65.pin', sellerPin = 'local-data/seller/ml-dsa65.pin'] = process.argv;
  if (!file) {
    console.error('Usage: node scripts/verify-agreement.mjs <export.json> [buyer-pin-file] [seller-pin-file]');
    process.exitCode = 1;
  } else {
    try {
      const exported = JSON.parse(readFileSync(file, 'utf8'));
      console.info(verifyExport(exported, readFileSync(buyerPin), readFileSync(sellerPin)));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
