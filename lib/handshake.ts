import { z } from 'zod';
import {
  binary, canonical, createChannels, destroyChannels, identity, KEM, open, PROTOCOL, randomId,
  seal, sha256, sign, SUITE, verify, VERSION,
} from './crypto';
import { clientHello, parse, serverHello } from './schemas';

export type Agent = ReturnType<typeof identity> & { name: string };
export type Peer = { name: string; keyId: string; publicKey: Uint8Array };
export type ConsumeSession = (id: string, expiry: number) => boolean;
export const sessionTtl = 300_000;
const clockSkew = 5_000;

function checkFreshness(hello: { issuedAt: number; expiresAt: number }, now: number) {
  if (hello.issuedAt > now + clockSkew || hello.expiresAt <= now ||
      hello.expiresAt <= hello.issuedAt || hello.expiresAt - hello.issuedAt > sessionTtl) {
    throw new Error('HELLO_EXPIRED');
  }
}

function binding(buyer: Peer, seller: Peer) {
  return { buyer: buyer.name, seller: seller.name, buyerKeyId: buyer.keyId, sellerKeyId: seller.keyId };
}

function checkIdentity(body: ReturnType<typeof binding>, buyer: Peer, seller: Peer) {
  const expected = binding(buyer, seller);
  if (body.buyer !== expected.buyer || body.seller !== expected.seller ||
      body.buyerKeyId !== expected.buyerKeyId || body.sellerKeyId !== expected.sellerKeyId) {
    throw new Error('HELLO_IDENTITY_MISMATCH');
  }
}

export function startHandshake(buyer: Agent, seller: Peer, now: number) {
  const keys = KEM.keygen();
  const body = {
    version: VERSION, protocol: PROTOCOL, suite: SUITE, ...binding(buyer, seller),
    sessionId: randomId(), nonce: randomId(), kemPublicKey: binary(keys.publicKey),
    issuedAt: now, expiresAt: now + sessionTtl,
  } as const;
  return {
    hello: { body, signature: sign('client-hello', body, buyer.secretKey) },
    kemSecret: keys.secretKey,
  };
}

export function respondToHandshake(
  seller: Agent, buyer: Peer, untrusted: unknown, now: number, consumeSession: ConsumeSession,
) {
  const client = parse(clientHello, untrusted, 'CLIENT_HELLO_INVALID');
  checkIdentity(client.body, buyer, seller);
  checkFreshness(client.body, now);
  if (!verify('client-hello', client.body, client.signature, buyer.publicKey)) throw new Error('BUYER_SIGNATURE_INVALID');
  if (!consumeSession(client.body.sessionId, client.body.expiresAt)) throw new Error('SESSION_REPLAY');
  const { sharedSecret, cipherText } = KEM.encapsulate(Buffer.from(client.body.kemPublicKey, 'base64url'));
  try {
    const body = {
      version: VERSION, protocol: PROTOCOL, suite: SUITE, ...binding(buyer, seller),
      sessionId: client.body.sessionId, nonce: randomId(), kemCiphertext: binary(cipherText),
      issuedAt: now, expiresAt: client.body.expiresAt, clientHash: sha256(canonical(client)),
    } as const;
    const hello = { body, signature: sign('server-hello', body, seller.secretKey) };
    return { hello, channels: createChannels(sharedSecret, context(client, hello), 'seller') };
  } finally {
    sharedSecret.fill(0);
  }
}

function context(client: z.infer<typeof clientHello>, server: z.infer<typeof serverHello>) {
  return { sessionId: client.body.sessionId, transcriptHash: sha256(canonical({ client, server })) };
}

export function finishHandshake(
  started: ReturnType<typeof startHandshake>, buyer: Peer, seller: Peer, untrusted: unknown, now: number,
) {
  try {
    const server = parse(serverHello, untrusted, 'SERVER_HELLO_INVALID');
    const client = started.hello;
    checkIdentity(server.body, buyer, seller);
    checkFreshness(server.body, now);
    if (!verify('server-hello', server.body, server.signature, seller.publicKey)) throw new Error('SELLER_SIGNATURE_INVALID');
    if (server.body.sessionId !== client.body.sessionId || server.body.expiresAt !== client.body.expiresAt ||
        server.body.clientHash !== sha256(canonical(client))) throw new Error('TRANSCRIPT_MISMATCH');
    const shared = KEM.decapsulate(Buffer.from(server.body.kemCiphertext, 'base64url'), started.kemSecret);
    try {
      return createChannels(shared, context(client, server), 'buyer');
    } finally {
      shared.fill(0);
    }
  } finally {
    started.kemSecret.fill(0);
  }
}

export function confirmChannels(buyer: ReturnType<typeof createChannels>, seller: ReturnType<typeof createChannels>) {
  const buyerFinished = { role: 'buyer', transcriptHash: buyer.send.transcriptHash };
  const sellerFinished = { role: 'seller', transcriptHash: seller.send.transcriptHash };
  if (canonical(open(seller.receive, 'finished', seal(buyer.send, 'finished', buyerFinished))) !==
      canonical({ role: 'buyer', transcriptHash: seller.receive.transcriptHash })) throw new Error('BUYER_CONFIRMATION_FAILED');
  if (canonical(open(buyer.receive, 'finished', seal(seller.send, 'finished', sellerFinished))) !==
      canonical({ role: 'seller', transcriptHash: buyer.receive.transcriptHash })) throw new Error('SELLER_CONFIRMATION_FAILED');
}

export { destroyChannels };
