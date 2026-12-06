# Security checklist
- [ ] Pin exact library versions; inspect API and use secure randomness.
- [ ] Canonical deterministic encoding, strict schemas and domain separation tested.
- [ ] Both identities pinned independently of untrusted ENS/endpoint data.
- [ ] Signed hello binds identities, suite, session, nonce, expiry and KEM material; server binds full client hello.
- [ ] Mutual encrypted key confirmation before quote; directional keys and unique nonces; AAD and counters checked.
- [ ] Replay and expiry rejected; no reuse of ephemeral keys across sessions.
- [ ] Signed quote binds payer/payee, chain, contract, asset, amount, service, expiry and transcript; buyer acceptance verified.
- [ ] Commitment includes signed package and random salt; no plaintext or secret in chain record.
- [ ] Receipt checked via trusted RPC, exact event fields and success; pending/failed never release service.
- [ ] Idempotency persisted; no duplicate spend on retry; server-only keys and spending cap.
- [ ] Real attack paths use real verifier/decryptor; no UI-only success/failure.
- [ ] Input limits, local/authenticated routes, endpoint allowlist, redacted logs, no production keys.
- [ ] Clearly disclose experimental protocol, classical chain security, initial trust, public metadata, no fair exchange.

## Hosted mode (`QH_HOSTED=1`, Vercel)
Operator decision on 2026-12-06: the hosted site lets anyone run real Testnet purchases and swaps without a login.
- [x] Secrets only in server env vars (marked Sensitive): buyer Hedera key, both ML-DSA seeds, Anthropic API key. The seller's Hedera key is never deployed; only its address is.
- [x] Routes accept same-origin HTTPS browser requests only. The local build keeps the loopback-only check.
- [x] One purchase or swap at a time across instances (Redis lock with TTL), at most 6 runs per visitor per hour (hashed IP), and a daily cap (`QH_DAILY_RUN_LIMIT`, default 50).
- [x] Payment and swap journals live in Redis with reserve-before-broadcast and SET NX semantics. A partial reservation fails closed. Any Redis failure refuses the run.
- [x] Spend per run is bounded by the signed quote budget and the 0.02 HBAR swap policy. Total exposure is bounded by the hosted buyer's Testnet balance.
- [x] Claude only returns swap or hold. Refusals, errors, truncated or malformed output never produce a swap. Route, venue, recipient, cap and minimum output remain enforced in code.
- [ ] Known limits: an unfinished hosted payment is not auto-recovered on a later request. The journal still blocks a second payment for the same quote or commitment. Anyone with deploy access to the Vercel project can read the env secrets.
