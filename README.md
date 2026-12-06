# Q-Handshake

**Public payments. Private services. Post-quantum security.**

Two deterministic agents buy and deliver confidential synthetic research. The buyer resolves the seller, checks pinned keys, verifies the fixed quote against its spending policy, and pays. The seller checks the settlement receipt before encrypting delivery. The dashboard shows observed protocol events, ciphertext in interception mode, and the buyer’s decrypted report.

## Public seller profile

Deploy the Next.js project to Vercel from the GitHub repository. Open `/seller` on the deployed domain for the seller’s identity and service description. Without hosted configuration, the deployment serves the read-only profile and redirects `/` to `/seller`.

### Hosted mode

Set `QH_HOSTED=1` to serve the full Run, Result and Seller app publicly. Anyone can run a real Hedera Testnet purchase and the DeFi step. Hosted mode differs from local mode in four ways:
- Secrets come from env vars instead of `local-data/`.
- Shared state lives in Upstash Redis: the payment and swap journals, saved runs and rate limits.
- Claude Opus 5.5 makes the swap-or-hold decision instead of Apple's on-device model.
- Each purchase streams its progress back in the same request.

Required env vars: `QH_HOSTED`, `ANTHROPIC_API_KEY`, `HEDERA_BUYER_KEY`, `HEDERA_SELLER_ADDRESS`, `HEDERA_SETTLEMENT_CONTRACT`, `HEDERA_SETTLEMENT_CODE_HASH`, `BUYER_MLDSA_SEED`, `SELLER_MLDSA_SEED` (base64 of the 32-byte seeds), `DEMO_MODE=ens` with the `ENS_*` values and both `*_MLDSA_KEY_PIN`s, `ENS_PAYEE_ADDRESS`, `QH_HEDERA_DEFI=1`. Optional: `HEDERA_DEMO_PRICE_TINYBARS`, `HEDERA_DEMO_MAX_TINYBARS`, `QH_DAILY_RUN_LIMIT`. Connect Upstash for Redis from the Vercel Marketplace; it adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Limits and the threat model are in [SECURITY.md](SECURITY.md#hosted-mode-qh_hosted1-vercel).

For the custom domain, add the full hostname to the Vercel project first and copy the CNAME target Vercel displays into your DNS provider. When the public `/seller` URL loads over HTTPS, set that exact URL as `qhandshake.endpoint` and `ENS_SELLER_ENDPOINT`. [Vercel custom domain setup](https://vercel.com/docs/domains/working-with-domains/add-a-domain)

## Run the local demo

Install Node.js 22.22 or later, pnpm 10.28.1, and Foundry with `forge` on your PATH. Settlement runs on Hedera Testnet only. Complete the Hedera Testnet setup below, including `pnpm hedera:testnet deploy`, before the first run.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The launcher checks for the saved Hedera Testnet deployment and starts Next.js on loopback. Every purchase settles a real Testnet HBAR payment through `Settlement.sol` on chain `296`. The default identity resolver uses local records.

Select a scenario, then click **Run purchase**. Secure purchase and passive interception each settle one payment. Interception feeds the captured delivery packet into the real decryptor with an unrelated key. Seller impersonation and quote tampering are controlled negative checks and stop before payment.

```sh
pnpm lint
pnpm test
pnpm typecheck
pnpm build
pnpm test:contracts
```

Use `pnpm build` followed by `pnpm start` to run the production build locally. The production build uses webpack. The first `forge build` must already have installed Solidity before running the offline contract tests.

## Verify an agreement

After delivery, download the agreement. Verify both signatures and reproduce the commitment with the provisioned public pins.

```sh
node scripts/verify-agreement.mjs /path/to/q-handshake-agreement.json
```

Open the dashboard's HashScan link and compare the commitment, payer, payee and tinybar amount to the `PaymentSettled` event. The dashboard serves the export after delivery. Keep the package private because it contains the commitment salt and economic terms.

The launcher stores local key files and payment journals in `local-data/`. The journal reserves the quote and commitment and stores the signed transaction hash before broadcast. A pending run polls that hash until the session expires. After a restart, an unfinished run can recover its receipt using the original hash. The ephemeral delivery channel is discarded, so the demo reports a lost delivery session when it recovers a confirmed receipt. To investigate a commitment outside the dashboard, look up `commitment-<commitment>.json` under `local-data/hedera-payments/`, then query the settlement network with the recorded hash. The demo never automatically resubmits a reservation.

## Optional Sepolia ENS discovery

1. Run one default local purchase to provision the two independent key stores. If you need names, register a parent on the [Sepolia ENS App](https://sepolia.app.ens.domains/) from your testnet wallet, then create buyer and seller subnames with resolvers and address records. Sepolia registration needs Sepolia ETH for gas and MockUSDC for the registration fee. [ENS registration and test funds](https://docs.ens.domains/ensv2/tutorial-app-developers/) · [ENSv2 subnames](https://docs.ens.domains/ensv2/subnames/)
2. Copy `.env.example` to `.env.local`. Set `DEMO_MODE=ens`, an HTTPS Sepolia RPC, the buyer and seller names, and the exact HTTPS seller endpoint to allowlist. Set each `*_MLDSA_KEY_PIN` to column one from `shasum -a 256 local-data/{buyer,seller}/ml-dsa65.pin`.
3. Use `pnpm ens:sponsor records` to print the seller’s exact public values and both key fingerprints. On the seller’s Sepolia ENS resolver, publish the records below. Use the in-process seller identity under the configured name. The demo compares the endpoint and never fetches it. It uses the pinned public key to verify the ENS fingerprint. Use on-chain text records with the Sepolia Universal Resolver. [ENS resolution docs](https://docs.ens.domains/resolution/) · [Viem getEnsText](https://viem.sh/docs/ens/actions/getEnsText)
4. Run `pnpm ens:sponsor verify` to check both names resolve and the seller’s six records match. Restart with the ENS configuration and run a purchase. The app checks the published records against the provisioned pins and the published payee record in `local-data/anvil-payee.txt`. ENS discovery runs with Hedera Testnet settlement. The Hedera quote binds the separately provisioned Hedera payee address.

`pnpm ens:sponsor probe` checks the official ENS fixture. Treat its output as infrastructure evidence. `verify` requires the project names, HTTPS RPC, HTTPS seller endpoint, and both provisioned public-key fingerprints in `.env.local`. It gives the block and resolver address for the evidence record.

| ENS text key | Value |
| --- | --- |
| `qhandshake.endpoint` | Exact configured HTTPS endpoint URL, including trailing slash when applicable |
| `qhandshake.service` | `synthetic-research` |
| `qhandshake.suite` | `ML-KEM-768+ML-DSA-65+HKDF-SHA-256+AES-256-GCM` |
| `qhandshake.sigKey` | Seller’s lowercase SHA-256 fingerprint |
| `qhandshake.keyId` | Same seller fingerprint |
| `qhandshake.payee` | Address in `local-data/anvil-payee.txt` |

## Hedera Testnet

This mode uses a team-controlled simulated buyer and a separate seller account. A successful purchase transfers native testnet HBAR through `Settlement.sol` on chain `296`. The seller verifies the confirmed receipt and exact `PaymentSettled` event before sending the encrypted report. Verify available deployment and purchase evidence in [STATUS.md](STATUS.md).

1. Run `pnpm hedera:testnet keys`. It prints the two public EVM addresses. The private signing keys stay in the gitignored `local-data/hedera-buyer.key` and `local-data/hedera-seller.key` files.
2. Open the official faucet with **Testnet** selected. Paste the buyer’s public `0x` address in **Wallet address**, click **Receive 10 testnet HBAR**, and follow any verification prompt. Repeat for the seller if the faucet allows it. The portal currently advertises 10 testnet HBAR per day anonymously and up to 100 per day with a signed-in account. A funded Testnet account can also send native testnet HBAR to the generated aliases. The transfer creates an account for a new alias. [Hedera Testnet faucet](https://portal.hedera.com/faucet) · [Hedera account auto-creation](https://hedera.com/blog/how-to-create-an-hbar-token-faucet-for-metamask/)
3. Run `pnpm hedera:testnet status`. Wait for both accounts to show `active` and check the buyer has enough testnet HBAR for deployment gas, the quote, and purchase gas. Run `forge build` and then `pnpm hedera:testnet deploy`. This verifies the Testnet deployment receipt and runtime code and saves the result to `local-data/hedera-deployment.json`. If the receipt is pending, rerun the same command to check the original transaction hash.
4. Run `pnpm dev`, or run `pnpm build` followed by `pnpm start`. Set `DEMO_MODE=ens` to combine live Sepolia discovery with Hedera Testnet settlement. Run **Secure purchase** from the local dashboard and verify the HashScan transaction against the exported agreement. Impersonation and quote tampering should still stop before payment. [HashScan Testnet](https://hashscan.io/testnet)

The fixed price defaults to `1000000` tinybars (0.01 testnet HBAR). The buyer’s quote cap defaults to `10000000` tinybars (0.1 testnet HBAR). Set `HEDERA_DEMO_PRICE_TINYBARS` and `HEDERA_DEMO_MAX_TINYBARS` in `.env.local` to change them. The signed `amountAtomic` and contract event amount use tinybars. Hashio accepts weibars for the transaction value, so the adapter multiplies the quoted amount by `10^10` before signing. [Hedera HIP-410](https://hips.hedera.com/hip/hip-410)

### Smartest DeFi Agent demo

Enable the optional decision step on an Apple silicon Mac with macOS 26, Apple Intelligence enabled, and Swift from the macOS 26 SDK. The model runs on-device and receives the decrypted synthetic market brief and a live SaucerSwap V1 quote. Install the helper and start the demo.

```sh
mkdir -p local-data
swiftc scripts/market-decision.swift -o local-data/market-decision
QH_HEDERA_DEFI=1 DEMO_MODE=ens pnpm start --port 3117
```

After the research is delivered, click **Run DeFi agent**. The model chooses swap or hold and gives its reason. The execution policy fixes the route to HBAR → SAUCE on Hedera Testnet, the recipient to the buyer, the swap input to 0.02 HBAR, and the gas fee cap to 2.5 testnet HBAR. It checks price impact, sets a relative minimum output within 1% of the quote and a 90-second deadline, and reserves one swap per agreement before broadcast. The receipt must show a successful call and a SAUCE transfer to the buyer of at least the minimum. Use **Check swap receipt** when it is pending to read the original receipt. The browser shows the decision, guardrails, receipt, and explorer links. See [STATUS.md](STATUS.md) for the verified run. [Hedera SaucerSwap integration](https://github.com/hedera-dev/hak-saucerswap-plugin) · [Apple Foundation Models](https://developer.apple.com/documentation/foundationmodels)

### Most Profitable Agent eligibility

The team-funded run demonstrates the research sale and receipt verification. It does not qualify as external revenue. Eligibility requires the seller agent’s own Hedera account to earn at least one payment for work from an independent counterparty and pay for at least one of its own real inputs, such as data or compute. The buyer’s gas and faucet funding are outside the seller’s operating costs and revenue. The demo-period ledger must account for revenue, input costs, and resulting margin with HashScan transaction links. The prize also requires a public repo documenting setup, architecture, and the economic model, plus a video of at most five minutes showing the agent earning and spending. [ETHGlobal Hedera prize requirements](https://ethglobal.com/events/agenticmarkets/prizes)

## Security boundary

ML-KEM-768 establishes a shared secret. ML-DSA-65 authenticates peers and quotes. HKDF-SHA-256 derives directional AES-256-GCM keys. The two logical identities run in one local process. The protocol is experimental and unaudited. ENS initial trust and chain security use separate, classical assumptions. The chain exposes payment metadata, while verification of post-quantum signatures happens off-chain. The demo uses synthetic data and test balances, with no fair-exchange guarantee.

See [SPECS.md](SPECS.md), [SECURITY.md](SECURITY.md), [DESIGN.md](DESIGN.md), [BUILD_PLAN.md](BUILD_PLAN.md), [INTEGRATIONS.md](INTEGRATIONS.md), [DEMO.md](DEMO.md), and [STATUS.md](STATUS.md).
