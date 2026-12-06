# Q-Handshake — MVP specification

## Product
**Public payments. Private services. Post-quantum security.** Two autonomous agents execute one fixed-price purchase of confidential digital research. ENS resolves the seller; an authenticated ML-KEM session protects the quote and delivery; ML-DSA authenticates the parties and agreement; the selected settlement network records the payment and commitment. One polished dashboard shows actual protocol events and attack outcomes.

## Scope freeze
Single Next.js TypeScript app, server-side agent logic, two independent logical agent identities, one fixed-price service, one cryptographic suite, ENS Sepolia discovery, and Hedera Testnet settlement in addition to local Anvil. No negotiation, marketplace, escrow, Falcon, XMSS, on-chain PQ verification, cross-chain bridge, token launch, database service, or complex agent framework. No LLM required: deterministic policy-driven autonomy (budget, service match, identity, quote validity); label it as such. Optional LLM only after MVP.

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
4. Seller issues a fixed-price signed Quote inside the encrypted channel. Common fields are `version`, `sessionId`, `quoteId` (random), `buyerKeyId`, `sellerKeyId`, `serviceId`, `serviceDescriptionHash`, `amountAtomic`, `asset`, `chainId`, `settlementContract`, `payer`, `payee`, `expiresAt`, and `transcriptHash`. Anvil uses `asset: native` with amounts in wei. Hedera Testnet uses `asset: hbar` with amounts in tinybars and the separately provisioned Hedera EVM addresses as `payer` and `payee`. The existing ENS `qhandshake.payee` record identifies the seller's Anvil payment address. The buyer checks the Hedera recipient in the signed quote against the separately provisioned identity. The buyer verifies the signature, service, recipient, network, budget, and expiry before signing the same canonical quote as acceptance under a distinct domain.
5. The agreement package includes the quote, seller signature, buyer acceptance signature, key IDs and a random 32-byte commitment salt. Compute the commitment as SHA-256(domain || canonical package bytes) and keep the salt in the private package. The buyer pays after both signatures verify. The seller checks confirmation, the network, the settlement contract, and the exact payment evidence from the RPC for the selected settlement mode. A client-reported hash alone is insufficient.
6. Seller delivers a deterministic synthetic confidential research report via encrypted session only after confirmed matching payment. Buyer decrypts and renders. Export agreement package locally for independent off-chain verification and comparison to commitment. No claim of fair exchange or proof of service correctness.

## Settlement

Select settlement separately from identity discovery. The default is Anvil. `QH_SETTLEMENT=hedera` uses Hedera Testnet. `DEMO_MODE=local|ens` independently selects local identity records or Sepolia ENS. Both networks use the same contract without custody, privileged withdrawal, escrow, or on-chain post-quantum verification.

- **Anvil.** The native payment contract exposes `pay(bytes32 commitment,address payable payee)` and emits `PaymentSettled(bytes32 indexed commitment,address indexed payer,address indexed payee,uint256 amount)`. Require positive value, nonzero payee and commitment, and a unique commitment. Mark it consumed before transferring and revert if the transfer fails. The buyer sends the exact quoted value. The seller verifies the successful receipt and matching event. Cover replay, zero amount, invalid payee, event, transfer, and reverting receiver in contract tests.
- **Hedera Testnet.** Deploy the same native payment contract on chain `296` using provisioned Testnet accounts. The signed amount and `PaymentSettled` event use tinybars. Convert to weibars for the signed JSON-RPC transaction value by multiplying by `10^10`. Before releasing delivery, verify the successful receipt and require the contract event to match the commitment, payer, payee, and exact tinybar amount. Display HashScan proof after receipt verification. Label the buyer as simulated and team controlled.

Use the correct units for each asset. Record gas from the actual receipt. Keep Anvil runs labeled local. Record testnet contract and explorer evidence after a successful live run. The Hedera team-controlled demo proves settlement. Independent income and seller input spending for Most Profitable Agent eligibility are separate from this settlement acceptance gate.

## State and APIs

The optional Hedera DeFi demo is a post-delivery action. It uses the decrypted synthetic market brief and a same-block SaucerSwap Testnet quote as inputs to an on-device language model. The model selects hold or swap under an execution policy with a fixed token route, 0.02 HBAR input, gas cap, 1% minimum-output tolerance, and short deadline. The operator starts evaluation from the local dashboard. The agent reserves a single transaction per settled agreement before broadcast and verifies the actual token transfer before marking the swap confirmed.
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
