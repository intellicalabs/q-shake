import { expect, test } from 'vitest';
import { canonical, createChannels, identity, open, seal, sign, verify } from '../lib/crypto';

test('canonical JSON uses stable RFC 8785 ordering', () => {
  expect(canonical({ z: '€', a: [1, true] })).toBe('{"a":[1,true],"z":"€"}');
});

test('ML-DSA signatures authenticate canonical data and purpose', () => {
  const key = identity();
  const message = { amount: '12', service: 'research' };
  const signature = sign('quote', message, key.secretKey);
  expect(verify('quote', message, signature, key.publicKey)).toBe(true);
  expect(verify('quote', { ...message, amount: '13' }, signature, key.publicKey)).toBe(false);
  expect(verify('acceptance', message, signature, key.publicKey)).toBe(false);
  expect(verify('quote', message, signature, identity().publicKey)).toBe(false);
});

test('directional AEAD rejects changed data, wrong context and replay', () => {
  const secret = Buffer.alloc(32, 9);
  const session = { sessionId: Buffer.alloc(32, 1).toString('base64url'), transcriptHash: 'a'.repeat(64) };
  const buyer = createChannels(secret, session, 'buyer');
  const seller = createChannels(secret, session, 'seller');
  const packet = seal(buyer.send, 'finished', { ok: true });
  expect(() => open(buyer.receive, 'finished', packet)).toThrow();
  expect(() => open(seller.receive, 'quote', packet)).toThrow();
  const damaged = Buffer.from(packet.ciphertext, 'base64url');
  damaged[0] ^= 1;
  expect(() => open(seller.receive, 'finished', { ...packet, ciphertext: damaged.toString('base64url') })).toThrow();
  expect(open(seller.receive, 'finished', packet)).toEqual({ ok: true });
  expect(() => open(seller.receive, 'finished', packet)).toThrow();
  expect(open(buyer.receive, 'finished', seal(seller.send, 'finished', 'confirmed'))).toBe('confirmed');
});

test('authenticates AAD when a packet is relabeled for another session', () => {
  const secret = Buffer.alloc(32, 8);
  const first = Buffer.alloc(32, 1).toString('base64url');
  const second = Buffer.alloc(32, 2).toString('base64url');
  const transcriptHash = 'a'.repeat(64);
  const buyer = createChannels(secret, { sessionId: first, transcriptHash }, 'buyer');
  const seller = createChannels(secret, { sessionId: second, transcriptHash }, 'seller');
  const packet = seal(buyer.send, 'finished', 'proof');
  expect(() => open(seller.receive, 'finished', { ...packet, sessionId: second })).toThrow('AEAD_AUTHENTICATION_FAILED');
});
