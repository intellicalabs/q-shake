# Q-Handshake — MVP specification

## Product
**Public payments. Private services. Post-quantum security.** Two autonomous agents execute one fixed-price purchase of confidential digital research. ENS resolves the seller; an authenticated ML-KEM session protects the quote and delivery; ML-DSA authenticates the parties and agreement; Tachi records a real payment and commitment. One polished dashboard shows actual protocol events and attack outcomes.

## Scope freeze
Single Next.js TypeScript app, server-side agent logic, two independent logical agent identities, one fixed-price service, one cryptographic suite, ENS Sepolia and Tachi Signet. No negotiation, marketplace, escrow, Falcon, XMSS, on-chain PQ verification, cross-chain bridge, token launch, database service, or complex agent framework. No LLM required: deterministic policy-driven autonomy (budget, service match, identity, quote validity); label it as such. Optional LLM only after MVP.

## Stack
Next.js App Router, TypeScript strict, Tailwind, pnpm, viem, @noble/post-quantum (pin a tested version), Node crypto, Solidity + Foundry or Hardhat (choose one), Vitest. Node runtime for crypto and server routes. Verify library exports and argument orders against installed version; never implement PQ primitives from scratch. Use ML-KEM-768, ML-DSA-65, HKDF-SHA-256, AES-256-GCM. Do not label ML-KEM as direct payload encryption.

## Architecture
- Buyer agent: receives a purchase goal, resolves seller ENS, validates identity/quote/budget, pays, decrypts output.
- Seller agent: authenticates buyer, issues fixed signed quote, checks confirmed payment, encrypts research.
- Separate buyer and seller key stores and protocol state; orchestrator and dashboard only observe redacted events. MVP can run both in one server process; do not claim physical isolation.
- ENS adapter, crypto adapter, settlement adapter, protocol engine, event stream, UI. No external database required; use local durable state for payment/idempotency and key pins; avoid ephemeral serverless deployment for demo unless persistence is supplied.

## Protocol v1
Use deterministic RFC 8785 canonical JSON (tested library), strict schemas, decimal strings for amounts/chain IDs, base64url for binary fields, SHA-256 for off-chain hashes. Domain-separate all signatures and commitments with explicit version/purpose. Validate exact field sets, sizes and timestamps; reject unknown suite/version. All random bytes from CSPRNG.

### Identity and trust
ENS text records (project-specific, not claimed standards): `qhandshake.endpoint`, `qhandshake.service`, `qhandshake.suite`, `qhandshake.sigKey`, `qhandshake.keyId`, `qhandshake.payee`. Resolve actual configured names on supported Sepolia resolver; check resolver docs and limits. Public key may be served from endpoint if ENS stores its SHA-256 fingerprint; verify bytes against fingerprint. Pin trusted ML-DSA keys for both demo agents out-of-band at provisioning; ENS lookup must match pin. Do not trust a key solely because it signed itself. Reject changed keys; manual reprovisioning only. ENS ownership and first-contact trust are not PQ-secure. Restrict demo endpoint to configured allowlist; avoid arbitrary URL fetch/SSRF.

### Handshake
1. Buyer resolves seller; creates fresh session ID (32 random bytes), nonce, ephemeral ML-KEM key pair. Signs canonical ClientHello including protocol/version/suite, buyer/seller identity and key IDs, session ID, nonce, ephemeral KEM public key, timestamp and expiry using buyer ML-DSA. Seller checks buyer pin, signature, freshness and unused session ID.
2. Seller encapsulates to buyer ephemeral KEM public key; returns signed ServerHello binding SHA-256 of complete ClientHello envelope, session ID, identities, server nonce, KEM ciphertext, version and expiry. Buyer validates seller pin/signature and exact transcript binding before decapsulation.
3. Both derive directional AES keys and nonce prefixes via HKDF-SHA-256 with transcript hash as salt and distinct purpose/direction labels. Use 12-byte nonce = per-direction 4-byte derived prefix + monotonic 8-byte counter. Never reuse key/nonce; reject wrong sequence, wrong direction, wrong session, wrong type and replay. AAD includes version, session ID, direction, sequence, message type and transcript hash. Authenticate/decrypt before accepting message. Encrypted finished messages in both directions confirm shared key and transcript. Destroy ephemeral secrets when session ends where feasible; JS zeroization is best effort.
4. Seller issues fixed-price signed Quote inside encrypted channel. Fields: version, sessionId, quoteId (random), buyerKeyId, sellerKeyId, serviceId, serviceDescriptionHash, amountAtomic, asset (native or explicit token address), chainId, settlementContract, payer, payee, expiresAt, transcriptHash. Buyer verifies signature, expected service/recipient/network, amount <= budget, expiry, then signs same canonical quote bytes as acceptance (distinct signing domain).
5. Agreement package includes quote, seller signature, buyer acceptance signature, key IDs and random 32-byte commitment salt. Define commitment as SHA-256(domain || canonical package bytes); salt is inside package, not published. Signatures bind all economically relevant fields. Buyer pays only after both signatures verify. Seller verifies payment receipt/contract/event from RPC, matching commitment, payer, payee, exact amount and chain, and success/finality policy; do not trust client-reported tx hash alone.
6. Seller delivers a deterministic synthetic confidential research report via encrypted session only after confirmed matching payment. Buyer decrypts and renders. Export agreement package locally for independent off-chain verification and comparison to commitment. No claim of fair exchange or proof of service correctness.

## Settlement contract
Minimal native-token payment contract `pay(bytes32 commitment,address payable payee)` payable, exact amount >0, payee nonzero, commitment nonzero, unique commitment, emit `PaymentSettled(bytes32 indexed commitment,address indexed payer,address indexed payee,uint256 amount)`. Mark consumed before external call, revert on failed transfer, reentrancy guard if needed. No PQ verification in contract, no privileged withdrawal, no escrow. Buyer uses signed quote's exact contract/chain/value/payee. Seller verifies event and transaction receipt against quote. Use configured native asset and actual decimals; never display USD as real value unless conversion is sourced. Contract tests for replay, zero amount, invalid payee, event, transfer and reverting receiver. Confirm Tachi RPC/chain ID/gas constraints/deployment/funding from official docs and live RPC; do not invent constants. Deploy only testnet. If Tachi blocked, keep local contract demo explicitly labeled and report sponsor integration incomplete; optional Sepolia fallback only with explicit label, not Tachi prize claim.

## State and APIs
State: idle -> resolving -> authenticating -> secured -> quote_verified -> paying -> paid -> delivered; terminal rejected/failed; pending payment recoverable without retrying blindly. Reserve quote/commitment before submitting, persist tx hash, reconcile receipt before retry, never pay same quote twice. Session TTL 5 minutes (configurable), quote TTL 2 minutes, bounded payload sizes. No secret keys in browser, logs or API responses. Demo single operator with local-only server or authenticated routes; rate limit purchase and cap spend. No arbitrary recipient/amount exposed through public routes.
Suggested routes: POST /api/demo/run {mode}; GET /api/demo/events?runId=... (SSE); GET /api/demo/status?runId=...; GET /api/demo/agreement?runId=... (authorized operator only). SSE reconnect from buffered event IDs. Use same protocol pipeline in all modes; attack hooks at transport boundary, not UI flags.

## Security playground
- Secure purchase: actual ENS resolution, PQ handshake, signed quote, actual testnet transaction, decrypted report.
- Passive interception: capture actual ciphertext, show it alongside buyer plaintext; attempt decrypt with unrelated key and show real AEAD rejection. This is not a quantum attack or proof of absolute future security.
- Impersonation: substitute attacker signature/key against pinned seller identity; real verifier rejects before payment.
- Quote tampering: change signed amount after signing (inside test transport before encryption, so signature verifier actually runs); reject before payment. Optionally alter encrypted bytes separately to demonstrate AEAD failure.
- Optional replay test: replay actual ClientHello or encrypted packet, reject. No new payment for failed modes.

## Acceptance criteria
All tests pass; real crypto round trip; mutual authentication and key confirmation; key mismatch, modified transcript, modified quote, wrong ciphertext/AAD, replay and expired quote fail; successful payment event matches actual signed quote commitment; service withheld on failed/pending/mismatched receipt; attack modes show observed backend errors and zero new payment transactions. Explorer link from configured verified base URL. UI clearly distinguishes mock/local/live. No fabricated tx hashes, simulated success, or misleading claims. Document gas usage measured from receipt, not guesses.

## Security limits
Experimental application protocol, not audited, no production funds. PQ signatures verified off-chain. Blockchain consensus, transaction signatures and ENS registry are not thereby PQ-secure. Public payment metadata remains visible; low-entropy commitments need salt. Seller can withhold/misrepresent service; no escrow/fair exchange. Single-process demo is not isolated deployment. No guarantee against unknown quantum algorithms. TLS remains useful; app encryption is additional. Future use audited standardized authenticated PQ transport rather than claiming a new production standard.
