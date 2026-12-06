# Build status

- [x] Scaffold and exact pnpm lockfile
- [x] Post-quantum handshake, directional channel, and signed agreement
- [x] Local purchase flow with actual Anvil settlement and payment journal
- [x] Dashboard, SSE replay, four playground modes, and agreement export
- [x] Local HTTP and browser end-to-end verification
- [x] Project ENS Sepolia records provisioned and verified live
- [x] Hedera Testnet demo payment and HashScan evidence
- [x] On-device DeFi decision and verified SaucerSwap Testnet trade
- [ ] Hedera Most Profitable Agent qualifying revenue and input cost
- [ ] Demo recording and submission

## Latest changes (2026-12-06)

- Added hosted mode (`QH_HOSTED=1`) for the public Vercel site:
  - Secrets come from env vars, and Upstash Redis holds the journals, saved runs and rate limits.
  - Claude Opus 5.5 makes the swap-or-hold decision with server-side refusal fallbacks.
  - Purchases stream their progress back in the same request.
  - The site is open to everyone, with one run at a time, 6 runs per visitor per hour and a daily cap.
- `pnpm test` passed 41 tests, including the Claude decision, Redis journal and run-limit tests.
- A local hosted-mode check used a production build, the env-style secrets and an Upstash-compatible REST stand-in. The check:
  - resolved live ENS and matched the pinned keys;
  - rejected quote tampering (`QUOTE_SIGNATURE_INVALID`) and impersonation (`SELLER_SIGNATURE_INVALID`) before payment;
  - read saved runs back and released the lock;
  - refused cross-origin requests.
- No paid hosted run has been made yet.

- Removed local Anvil settlement. The launcher, server and dashboard settle on Hedera Testnet only and refuse any other `QH_SETTLEMENT` value. Deleted `lib/anvil.ts` and the Anvil-only `scripts/smoke.mjs` (`pnpm test:smoke`). ENS discovery still checks the published `qhandshake.payee` record stored in `local-data/anvil-payee.txt`. The Anvil evidence below is historical.
- Redesigned the UI as a clean terminal across three views: Run (`/`), Result (`/?view=result`) and the public Seller page (`/seller`). Run and Result share client state, so switching views keeps the active run. Design source: `.superdesign/design-system.md`.
- `pnpm lint`, `pnpm typecheck` and `pnpm test` (30 tests) passed after both changes. No purchase has been run through the redesigned UI yet.

## Verified locally

- Toolchain used on 2026-12-06 was Node 26.12.1, pnpm 10.28.1, Foundry 1.3.5, Solidity 0.8.29 (Cancun), Next.js 16.5.0, TypeScript 5.9.3, and Noble Post-Quantum 0.7.1.
- `pnpm lint` and `pnpm typecheck` passed. `pnpm test` passed 20 tests. `pnpm test:contracts` passed 6 tests. `pnpm build` passed with webpack. Turbopack’s CSS transform could not bind its worker port in the execution environment.
- `pnpm test:smoke http://127.0.0.1:3117` checked purchase and interception against independent RPC log and receipt reads. Agreement signatures and commitments matched. Impersonation and tampering received real signature failures with zero new Anvil transactions. The smoke test also checked SSE reconnect, local-origin enforcement, and strict input.
- A restart test paused Anvil mining, submitted a local purchase, mined it, then stopped the app before receipt polling. The restarted app recovered the original receipt, reported loss of the ephemeral delivery session, and mined no new transaction.
- Headless Chrome exercised all four dashboard modes. The 390px viewport had no horizontal overflow and the run raised no browser exceptions.
- Buyer and seller ML-DSA seeds and the local payment key used file mode 0600. The data directory used mode 0700 and is gitignored.

## Sample Anvil evidence

These values belong to one local Anvil run on chain 31337. A fresh state directory creates new addresses.

| Item | Observed value |
| --- | --- |
| Settlement contract | `0x1301bf587ad96dbe7da40717030542589eeca995` |
| Deployment transaction | `0x69b970f6f830de5aaf14777726a33d4fdec4c550207582dbf013e2750fc471d6` |
| Deployment gas | 192987 |
| Secure purchase transaction | `0xeead9910197a7796d1b47480ebf0176c42927275cfebf6b7e028f81417d1aacb` |
| Secure purchase commitment | `0x2fc8bf4c0526bde291584ff3c81e81155ddc32e8d42db8782982197480dd8ba8` |
| Secure purchase receipt gas | 83924 |
| Interception purchase transaction | `0xce3275e094ca2fc4acb1f648fc128df7a2ef6d5fdcd43e83fae8bc1a78c5fb7f` |
| Interception purchase commitment | `0xec7757931822008413d67a7acd1f847b4327442188b23fc4f1a0a1efd5fa932a` |
| Interception purchase receipt gas | 63050 |

## Sponsor preflight

- On 2026-12-06, `pnpm ens:sponsor probe` resolved the official `ur.integration-tests.eth` fixture on Sepolia (chain `11155111`, block `12281677`) through Universal Resolver `0xeeeeeeee14d718c2b47d9923deab1335e144eeee`. The fixture's resolver was `0x2Bb00420fc75aDf5A68F3d657348e01bA2fc708e`, and the address record was `0x2222222222222222222222222222222222222222`. Address and text reads also worked through a second RPC. [ENS fixture docs](https://docs.ens.domains/resolvers/universal/)
- The official Sepolia registrar reported `qhandshake.eth` and `q-handshake.eth` available at block `12281702`. Prepared the proposed names `buyer.qhandshake.eth` and `seller.qhandshake.eth` with public record values in `local-data/ens-sponsor-records.json`. At block `12281748`, `qhandshake.eth` was registered to `0xfAD2ebea1Ee7AB11ECCB803f1372e288705638c0`, with resolver `0xEA5bCacC905F83F12cd6c45C8B313Ad9E2d2C3a1` and no subregistry. Neither proposed agent name had an Ethereum address record, and all six seller text records were blank. Prepared local configuration with the verified RPC and proposed names. The seller endpoint still needs to be supplied. [ENS deployments](https://docs.ens.domains/learn/deployments/)
- At Sepolia block `12282600`, both agent names resolved to `0xfAD2ebea1Ee7AB11ECCB803f1372e288705638c0`. The parent subregistry was `0xD6D67A044E43d8EA63b3d11dB4fF563dedc15578` and the seller resolver was `0xEA5bCacC905F83F12cd6c45C8B313Ad9E2d2C3a1`. At block `12282656`, the seller’s service, suite, signature fingerprint, key ID, and payee records matched the prepared profile. The HTTPS endpoint was the only missing record. The operator’s homepage `https://www.intellicalabs.com/` returned HTTP 200 during the initial endpoint check. The `/q-handshake` path returned HTTP 404. At block `12282759`, the seller endpoint resolved to `https://www.qhandshake.intellicalabs.com/` and `pnpm ens:sponsor verify` passed for all six records. Two Sepolia RPCs still returned the `www` endpoint at block `12282775`. Cloudflare authoritative DNS returned NXDOMAIN for `www.qhandshake.intellicalabs.com`. The deployed `https://qhandshake.intellicalabs.com/` redirected to the seller page and returned HTTP 200.
- With the local launcher set to `DEMO_MODE=ens`, the full smoke test passed with live seller discovery. Normal purchase and passive interception both settled on Anvil and delivered the report. The impersonation and tamper scenarios were rejected with zero transactions. The normal Anvil transaction was `0x7cf749023f161aac0bb4168b83a7cedea6b7d972df8fc80c14f282ec3945c611` and used `63060` gas. The demo verifies the published endpoint string against the allowlist. It does not fetch that URL.

## Remaining sponsor work

- **ENS Sepolia.** The adapter is implemented. The parent is registered, both agent addresses resolve, and the Sepolia RPC is configured locally. All six seller records match. The custom hostname still needs to serve the public seller page over HTTPS. The purchase dashboard still runs on loopback, and the prize requires a working live demo link. [ENS docs](https://docs.ens.domains/resolution/)
- **Hedera Most Profitable Agent.** The demo uses a team-controlled buyer. Prize eligibility still requires an independent payment for work, a real input paid by the seller agent, and a revenue and cost ledger with HashScan transactions. [ETHGlobal prizes](https://ethglobal.com/events/agenticmarkets/prizes)

## Verified Hedera Testnet purchase

On 2026-12-06, `pnpm hedera:testnet status` verified Hashio chain ID `296` and active buyer `0.0.11763985` and seller `0.0.11763988` accounts. `forge build` followed by `pnpm hedera:testnet deploy` deployed `Settlement.sol` at `0x7fb0ed7fb51aa7ad64442df149ad6dea710455ad` and verified the deployed runtime bytecode. [Deployment on HashScan](https://hashscan.io/testnet/transaction/0x84d8be180dc27b28eac859848253063d1308e90087bb808e1288905d27088f1d)

The simulated buyer paid 0.01 testnet HBAR at block `44008518`. The normal dashboard flow verified the receipt before releasing the report. A separate RPC check matched the signed quote's payer, seller, 1,000,000 tinybars, and commitment `0xad9931c68fe0bb7ace81cd708df011ef35834438a3d063f2e5a3af9e83fcb419` to the confirmed `PaymentSettled` event. The receipt used 63,060 gas. The public mirror also returned `SUCCESS` and 1,000,000 tinybars. [Purchase on HashScan](https://hashscan.io/testnet/transaction/1796568707.352158267) · [Mirror node result](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x6700348e99a16c892b4446d5cc9537f6d31b6417bf1085ec2d4b7aa19a573cd5)

Seller impersonation and quote tampering were rejected before payment reservation or report delivery. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:contracts`, and `pnpm build` passed. The verified run used `QH_SETTLEMENT=hedera DEMO_MODE=local pnpm start --port 3117`. [Hedera operator steps](README.md#hedera-testnet)

## Verified Smartest DeFi Agent demo

The live seller ENS record now publishes `https://qhandshake.intellicalabs.com/`. The combined run used `QH_SETTLEMENT=hedera QH_HEDERA_DEFI=1 DEMO_MODE=ens pnpm start --port 3117`. It resolved the seller’s records, settled the 0.01 testnet HBAR research purchase and delivered the encrypted synthetic market report. [Research purchase on HashScan](https://hashscan.io/testnet/transaction/1796569705.323380339)

Apple’s on-device model chose to swap after seeing the research and the SaucerSwap V1 quote at block `44009008`. The agent swapped 0.02 testnet HBAR with a minimum of 1.086624 SAUCE. The Testnet receipt confirmed 1.0976 SAUCE delivered to the buyer and 847,883 gas used. Receipt rechecks returned the original transaction. [Swap on HashScan](https://hashscan.io/testnet/transaction/1796569718.737046418) · [Verified mirror receipt](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x69c655538b38f5f057700e07e8116e3bca03cf59897225dc9422a7fab9c196ef)

`pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (30 tests) and `pnpm test:contracts` (6 tests) passed after the release cleanup.
