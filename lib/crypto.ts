import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import canonicalize from 'canonicalize';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { z } from 'zod';

export const KEM = ml_kem768;
export const VERSION = 1;
export const PROTOCOL = 'Q-Handshake';
export { SUITE } from './ens-profile.mjs';
export const randomId = () => randomBytes(32).toString('base64url');
export const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

export function canonical(value: unknown): string {
  const json = canonicalize(value);
  if (json === undefined) throw new Error('CANONICAL_JSON_REQUIRED');
  return json;
}

export function binary(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

export function encoded(bytes: number) {
  const length = Math.ceil(bytes * 4 / 3);
  return z.string().length(length).regex(/^[A-Za-z0-9_-]+$/).refine((value) => {
    const decoded = Buffer.from(value, 'base64url');
    return decoded.length === bytes && binary(decoded) === value;
  });
}

export function identity(seed?: Uint8Array) {
  const keys = ml_dsa65.keygen(seed);
  return { ...keys, keyId: sha256(keys.publicKey) };
}

function signingInput(purpose: string, body: unknown) {
  return Buffer.from(`Q-Handshake/v1/sign/${purpose}\0${canonical(body)}`);
}

export function sign(purpose: string, body: unknown, key: Uint8Array) {
  return binary(ml_dsa65.sign(signingInput(purpose, body), key));
}

export function verify(purpose: string, body: unknown, signature: string, key: Uint8Array) {
  try {
    return ml_dsa65.verify(Buffer.from(signature, 'base64url'), signingInput(purpose, body), key);
  } catch {
    return false;
  }
}

const maxPlaintext = 32_768;
const directions = ['buyer-to-seller', 'seller-to-buyer'] as const;
type Direction = typeof directions[number];
const types = ['finished', 'quote', 'acceptance', 'delivery'] as const;
type MessageType = typeof types[number];
type Context = { sessionId: string; transcriptHash: string };
type Channel = Context & {
  direction: Direction;
  sequence: bigint;
  key: Buffer;
  prefix: Buffer;
  closed: boolean;
};

const packetSchema = z.strictObject({
  version: z.literal(VERSION),
  sessionId: encoded(32),
  direction: z.enum(directions),
  sequence: z.string().regex(/^(0|[1-9][0-9]{0,19})$/),
  type: z.enum(types),
  transcriptHash: z.string().regex(/^[0-9a-f]{64}$/),
  ciphertext: z.string().min(1).max(Math.ceil(maxPlaintext * 4 / 3)).regex(/^[A-Za-z0-9_-]+$/),
  tag: encoded(16),
});
export type Packet = z.infer<typeof packetSchema>;

export function createChannels(secret: Uint8Array, context: Context, role: 'buyer' | 'seller') {
  function channel(direction: Direction): Channel {
    const salt = Buffer.from(context.transcriptHash, 'hex');
    const derive = (purpose: string, size: number) =>
      Buffer.from(hkdfSync('sha256', secret, salt, `Q-Handshake/v1/${direction}/${purpose}`, size));
    return { ...context, direction, sequence: 0n, key: derive('key', 32), prefix: derive('nonce-prefix', 4), closed: false };
  }
  const outgoing = role === 'buyer' ? directions[0] : directions[1];
  return {
    send: channel(outgoing),
    receive: channel(outgoing === directions[0] ? directions[1] : directions[0]),
  };
}

export function destroyChannels(channels: ReturnType<typeof createChannels>) {
  for (const channel of [channels.send, channels.receive]) {
    channel.closed = true;
    channel.key.fill(0);
    channel.prefix.fill(0);
  }
}

function nonce(channel: Channel) {
  if (channel.closed || channel.sequence > 0xffffffffffffffffn) throw new Error('CHANNEL_CLOSED');
  const iv = Buffer.alloc(12);
  channel.prefix.copy(iv);
  iv.writeBigUInt64BE(channel.sequence, 4);
  return iv;
}

function header(channel: Channel, type: MessageType) {
  return {
    version: VERSION, sessionId: channel.sessionId, direction: channel.direction,
    sequence: channel.sequence.toString(), type, transcriptHash: channel.transcriptHash,
  } as const;
}

export function seal(channel: Channel, type: MessageType, payload: unknown): Packet {
  const aad = header(channel, type);
  const plain = Buffer.from(canonical(payload));
  if (plain.length > maxPlaintext) throw new Error('CHANNEL_MESSAGE_TOO_LARGE');
  const cipher = createCipheriv('aes-256-gcm', channel.key, nonce(channel));
  channel.sequence++;
  cipher.setAAD(Buffer.from(canonical(aad)));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { ...aad, ciphertext: binary(ciphertext), tag: binary(cipher.getAuthTag()) };
}

export function open(channel: Channel, type: MessageType, untrusted: unknown): unknown {
  const parsed = packetSchema.safeParse(untrusted);
  if (!parsed.success) throw new Error('PACKET_INVALID');
  const { ciphertext, tag, ...aad } = parsed.data;
  if (canonical(aad) !== canonical(header(channel, type))) throw new Error('PACKET_CONTEXT_MISMATCH');
  const bytes = Buffer.from(ciphertext, 'base64url');
  if (binary(bytes) !== ciphertext || bytes.length > maxPlaintext) throw new Error('PACKET_INVALID');
  const decipher = createDecipheriv('aes-256-gcm', channel.key, nonce(channel));
  decipher.setAAD(Buffer.from(canonical(aad)));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  let plain: Buffer;
  try {
    plain = Buffer.concat([decipher.update(bytes), decipher.final()]);
  } catch {
    throw new Error('AEAD_AUTHENTICATION_FAILED');
  }
  channel.sequence++;
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
}
