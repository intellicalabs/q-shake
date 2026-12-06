import { expect, test } from 'vitest';
import { sellerProfile, validateSellerRecordValues } from '../lib/ens-profile.mjs';

const publicKey = Buffer.alloc(1952, 1);
const payee = '0x1111111111111111111111111111111111111111';

test('publishes the same fingerprint as key record and key ID', () => {
  const profile = sellerProfile(publicKey, payee, 'https://example.test');
  expect(profile['qhandshake.endpoint']).toBe('https://example.test/');
  expect(profile['qhandshake.sigKey']).toMatch(/^[0-9a-f]{64}$/);
  expect(profile['qhandshake.sigKey']).toBe(profile['qhandshake.keyId']);
  expect(validateSellerRecordValues(profile, profile, publicKey)).toBe(payee);
});

test('rejects a substituted pin, endpoint or payout address', () => {
  const profile = sellerProfile(publicKey, payee, 'https://example.test/');
  expect(() => validateSellerRecordValues({ ...profile, 'qhandshake.keyId': '0'.repeat(64) }, profile, publicKey)).toThrow('ENS_PIN_MISMATCH');
  expect(() => validateSellerRecordValues({ ...profile, 'qhandshake.endpoint': 'https://other.test/' }, profile, publicKey)).toThrow('ENS_SERVICE_MISMATCH');
  expect(() => validateSellerRecordValues({ ...profile, 'qhandshake.payee': '0x2222222222222222222222222222222222222222' }, profile, publicKey)).toThrow('ENS_PAYEE_MISMATCH');
});

test('rejects endpoint credentials and a non-HTTPS endpoint', () => {
  expect(() => sellerProfile(publicKey, payee, 'http://example.test/')).toThrow('ENS_ENDPOINT_INVALID');
  expect(() => sellerProfile(publicKey, payee, 'https://example:password@example.test/')).toThrow('ENS_ENDPOINT_INVALID');
});
