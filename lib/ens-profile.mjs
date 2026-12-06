// @ts-check
import { createHash } from 'node:crypto';

export const SUITE = 'ML-KEM-768+ML-DSA-65+HKDF-SHA-256+AES-256-GCM';
export const serviceId = 'synthetic-research';

export const sellerRecordKeys = /** @type {const} */ ([
  'qhandshake.endpoint', 'qhandshake.service', 'qhandshake.suite',
  'qhandshake.sigKey', 'qhandshake.keyId', 'qhandshake.payee',
]);

/** @param {Uint8Array} publicKey */
export function pinFingerprint(publicKey) {
  if (publicKey.length !== 1952) throw new Error('ENS_PUBLIC_PIN_INVALID');
  return createHash('sha256').update(publicKey).digest('hex');
}

/** @param {string} value */
function canonicalEndpoint(value) {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('ENS_ENDPOINT_INVALID');
  return url.href;
}

/**
 * @param {Uint8Array} publicKey
 * @param {string} payee
 * @param {string | null} endpoint
 */
export function sellerProfile(publicKey, payee, endpoint) {
  const fingerprint = pinFingerprint(publicKey);
  if (!/^0x[0-9a-f]{40}$/i.test(payee) || /^0x0+$/i.test(payee)) throw new Error('ENS_PAYEE_INVALID');
  return {
    'qhandshake.endpoint': endpoint === null ? null : canonicalEndpoint(endpoint),
    'qhandshake.service': serviceId,
    'qhandshake.suite': SUITE,
    'qhandshake.sigKey': fingerprint,
    'qhandshake.keyId': fingerprint,
    'qhandshake.payee': payee.toLowerCase(),
  };
}

/**
 * @param {Record<(typeof sellerRecordKeys)[number], string | null>} records
 * @param {ReturnType<typeof sellerProfile>} expected
 * @param {Uint8Array} publicKey
 */
export function validateSellerRecordValues(records, expected, publicKey) {
  if (!expected['qhandshake.endpoint'] || records['qhandshake.endpoint'] !== expected['qhandshake.endpoint'] ||
      records['qhandshake.service'] !== expected['qhandshake.service'] || records['qhandshake.suite'] !== expected['qhandshake.suite']) {
    throw new Error('ENS_SERVICE_MISMATCH');
  }
  const signatureKey = records['qhandshake.sigKey'];
  if (records['qhandshake.keyId'] !== expected['qhandshake.keyId'] ||
      (signatureKey !== expected['qhandshake.sigKey'] && signatureKey !== Buffer.from(publicKey).toString('base64url'))) {
    throw new Error('ENS_PIN_MISMATCH');
  }
  if (records['qhandshake.payee']?.toLowerCase() !== expected['qhandshake.payee']) throw new Error('ENS_PAYEE_MISMATCH');
  return expected['qhandshake.payee'];
}
