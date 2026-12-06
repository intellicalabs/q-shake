import { z } from 'zod';
import { encoded, PROTOCOL, SUITE, VERSION } from './crypto';
import { serviceId } from './ens-profile.mjs';

export const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const HEDERA_TESTNET_CHAIN_ID = '296';
export const address = z.string().regex(/^0x[0-9a-f]{40}$/).refine((value) => !/^0x0+$/.test(value));
export const amount = z.string().regex(/^[1-9][0-9]{0,77}$/).refine((value) => BigInt(value) < 2n ** 256n);
export const name = z.string().min(1).max(253);
export { serviceId };
export const serviceDescription = 'Deterministic synthetic research briefing';
const signature = encoded(3309);
const sessionId = encoded(32);
const timestamp = z.number().int().positive().max(8.64e15);
const hello = {
  version: z.literal(VERSION), protocol: z.literal(PROTOCOL), suite: z.literal(SUITE),
  buyer: name, seller: name, buyerKeyId: digest, sellerKeyId: digest,
  sessionId, nonce: encoded(32), issuedAt: timestamp, expiresAt: timestamp,
};
export const clientHello = z.strictObject({
  body: z.strictObject({ ...hello, kemPublicKey: encoded(1184) }),
  signature,
});
export const serverHello = z.strictObject({
  body: z.strictObject({ ...hello, kemCiphertext: encoded(1088), clientHash: digest }),
  signature,
});
export const quote = z.strictObject({
  version: z.literal(VERSION), sessionId, quoteId: encoded(32), buyerKeyId: digest, sellerKeyId: digest,
  serviceId: z.literal(serviceId), serviceDescriptionHash: digest, amountAtomic: amount,
  asset: z.enum(['native', 'hbar']),
  chainId: amount, settlementContract: address, payer: address, payee: address,
  expiresAt: timestamp, transcriptHash: digest,
}).refine((value) => {
  if (value.asset === 'hbar') return value.chainId === HEDERA_TESTNET_CHAIN_ID &&
    /^[1-9][0-9]{0,18}$/.test(value.amountAtomic) && BigInt(value.amountAtomic) <= (1n << 63n) - 1n;
  return value.chainId !== HEDERA_TESTNET_CHAIN_ID;
});

export const signedQuote = z.strictObject({ quote, sellerSignature: signature });
export const agreementSchema = signedQuote.extend({
  buyerSignature: signature, buyerKeyId: digest, sellerKeyId: digest, salt: encoded(32),
});
export type Agreement = z.infer<typeof agreementSchema>;
export type Quote = z.infer<typeof quote>;

export function parse<T>(schema: z.ZodType<T>, value: unknown, error: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(error);
  return result.data;
}
