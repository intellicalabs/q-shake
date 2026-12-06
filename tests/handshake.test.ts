import { expect, test } from 'vitest';
import { identity, sign } from '../lib/crypto';
import { destroyChannels, finishHandshake, respondToHandshake, startHandshake } from '../lib/handshake';

test('rejects a valid seller signature that refers to a different client transcript', () => {
  const buyer = { ...identity(), name: 'buyer.local' };
  const seller = { ...identity(), name: 'seller.local' };
  const now = Date.now();
  const started = startHandshake(buyer, seller, now);
  const response = respondToHandshake(seller, buyer, started.hello, now, () => true);
  try {
    const body = { ...response.hello.body, clientHash: '1'.repeat(64) };
    const signature = sign('server-hello', body, seller.secretKey);
    expect(() => finishHandshake(started, buyer, seller, { body, signature }, now)).toThrow('TRANSCRIPT_MISMATCH');
  } finally { destroyChannels(response.channels); }
});
