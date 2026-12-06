# Q-Handshake

**Public payments. Private services. Post-quantum security.**

Two deterministic agents buy and deliver confidential synthetic research. The buyer resolves the seller, checks pinned keys, verifies the fixed quote against its spending policy, and pays. The seller checks the settlement receipt before encrypting delivery. The dashboard shows observed protocol events, ciphertext in interception mode, and the buyer’s decrypted report.

## Public seller profile

Deploy the Next.js project to Vercel from the GitHub repository. Open `/seller` on the deployed domain for the seller’s identity and service description. Without a running local Anvil launcher, `/` redirects to the public profile. The purchase dashboard requires the local launcher and serves only loopback requests.

For the custom domain, add the full hostname to the Vercel project first and copy the CNAME target Vercel displays into your DNS provider. When the public `/seller` URL loads over HTTPS, set that exact URL as `qhandshake.endpoint` and `ENS_SELLER_ENDPOINT`. [Vercel custom domain setup](https://vercel.com/docs/domains/working-with-domains/add-a-domain)

## Run the local demo

Install Node.js 22.22 or later, pnpm 10.28.1, and Foundry with `forge` and `anvil` on your PATH.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The launcher compiles Solidity 0.8.29, starts loopback-only Anvil, deploys or verifies the Settlement contract, and starts Next.js on loopback. Foundry may download the pinned compiler the first time. Local settlement uses actual Anvil transactions with test balances. The default identity resolver uses local records. No wallet setup is required.

Select a scenario, then click **Run purchase**. Secure purchase and passive interception each settle one payment. Interception feeds the captured delivery packet into the real decryptor with an unrelated key. Seller impersonation and quote tampering are controlled negative checks and stop before payment.

```sh
pnpm lint
pnpm test
pnpm typecheck
pnpm build
pnpm test:contracts
# With the demo already running locally:
pnpm test:smoke http://127.0.0.1:3000
```

Use `pnpm build` followed by `pnpm start` to run the production build locally. The production build uses webpack. The first `forge build` must already have installed Solidity before running the offline contract tests.

## Verify an agreement

After delivery, download the agreement. Verify both signatures and reproduce the commitment with the provisioned public pins.

```sh
node scripts/verify-agreement.mjs /path/to/q-handshake-agreement.json
cast receipt "$TX_HASH" --rpc-url "$(cat local-data/anvil-rpc.txt)"
```

Set `TX_HASH` to the transaction hash shown in the dashboard. Compare the printed commitment to the first indexed argument of `PaymentSettled` in the receipt. The dashboard only serves the export after delivery. The package contains the commitment salt and economic terms. Keep it private.

The launcher stores local key files, Anvil state, and the payment journal in `local-data/`. The journal reserves the quote and commitment and stores the signed transaction hash before broadcast. A pending run polls that hash until the session expires. After a restart, an unfinished run can recover its receipt using the original hash. The ephemeral delivery channel is discarded, so the demo reports a lost delivery session when it recovers a confirmed receipt. To investigate a commitment outside the dashboard, inspect the hash in `local-data/payments/commitment-<commitment>.json` with `cast receipt`. The demo never automatically resubmits a reservation.

## Optional Sepolia ENS discovery

1. Run one default local purchase to provision the two independent key stores. If you need names, register a parent on the [Sepolia ENS App](https://sepolia.app.ens.domains/) from your testnet wallet, then create buyer and seller subnames with resolvers and address records. Sepolia registration needs Sepolia ETH for gas and MockUSDC for the registration fee. [ENS registration and test funds](https://docs.ens.domains/ensv2/tutorial-app-developers/) · [ENSv2 subnames](https://docs.ens.domains/ensv2/subnames/)
2. Copy `.env.example` to `.env.local`. Set `DEMO_MODE=ens`, an HTTPS Sepolia RPC, the buyer and seller names, and the exact HTTPS seller endpoint to allowlist. Set each `*_MLDSA_KEY_PIN` to column one from `shasum -a 256 local-data/{buyer,seller}/ml-dsa65.pin`.
3. Use `pnpm ens:sponsor records` to print the seller’s exact public values and both key fingerprints. On the seller’s Sepolia ENS resolver, publish the records below. Use the in-process seller identity under the configured name. The demo compares the endpoint and never fetches it. It uses the pinned public key to verify the ENS fingerprint. Use on-chain text records with the Sepolia Universal Resolver. [ENS resolution docs](https://docs.ens.domains/resolution/) · [Viem getEnsText](https://viem.sh/docs/ens/actions/getEnsText)
4. Run `pnpm ens:sponsor verify` to check both names resolve and the seller’s six records match. Restart with the ENS configuration and run a purchase. The app requires the actual ENS records to match the provisioned pins and local payee. The dashboard still labels settlement as local Anvil.

`pnpm ens:sponsor probe` checks the official ENS fixture. Treat its output as infrastructure evidence. `verify` requires the project names, HTTPS RPC, HTTPS seller endpoint, and both provisioned public-key fingerprints in `.env.local`. It gives the block and resolver address for the evidence record.

| ENS text key | Value |
| --- | --- |
| `qhandshake.endpoint` | Exact configured HTTPS endpoint URL, including trailing slash when applicable |
| `qhandshake.service` | `synthetic-research` |
| `qhandshake.suite` | `ML-KEM-768+ML-DSA-65+HKDF-SHA-256+AES-256-GCM` |
| `qhandshake.sigKey` | Seller’s lowercase SHA-256 fingerprint |
| `qhandshake.keyId` | Same seller fingerprint |
| `qhandshake.payee` | Address in `local-data/anvil-payee.txt` |

## Tachi Signet

The frozen contract requires a positive native EVM value. Tachi’s current Signet EVM rejects value-bearing calls, so native settlement is blocked. The project has no live Tachi contract address or payment evidence. A VTXO payment or token contract would require an explicit change to the settlement specification. [Tachi EVM docs](https://docs.tachibtc.com/evm/) · [ETHGlobal prize requirements](https://ethglobal.com/events/agenticmarkets/prizes)

## Security boundary

ML-KEM-768 establishes a shared secret. ML-DSA-65 authenticates peers and quotes. HKDF-SHA-256 derives directional AES-256-GCM keys. The two logical identities run in one local process. The protocol is experimental and unaudited. ENS initial trust and chain security use separate, classical assumptions. The chain exposes payment metadata, while verification of post-quantum signatures happens off-chain. The demo uses synthetic data and test balances, with no fair-exchange guarantee.

See [SPECS.md](SPECS.md), [SECURITY.md](SECURITY.md), [DESIGN.md](DESIGN.md), [BUILD_PLAN.md](BUILD_PLAN.md), [INTEGRATIONS.md](INTEGRATIONS.md), [DEMO.md](DEMO.md), and [STATUS.md](STATUS.md).
