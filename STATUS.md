# Build status

- [x] Scaffold and exact pnpm lockfile
- [x] Post-quantum handshake, directional channel, and signed agreement
- [x] Local purchase flow with actual Anvil settlement and payment journal
- [x] Dashboard, SSE replay, four playground modes, and agreement export
- [x] Local HTTP and browser end-to-end verification
- [ ] Project ENS Sepolia records provisioned and verified live
- [ ] Tachi Signet native payment and sponsor evidence
- [ ] Demo recording and submission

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
- At Sepolia block `12282600`, both agent names resolved to `0xfAD2ebea1Ee7AB11ECCB803f1372e288705638c0`. The parent subregistry was `0xD6D67A044E43d8EA63b3d11dB4fF563dedc15578` and the seller resolver was `0xEA5bCacC905F83F12cd6c45C8B313Ad9E2d2C3a1`. At block `12282656`, the seller’s service, suite, signature fingerprint, key ID, and payee records matched the prepared profile. The HTTPS endpoint was the only missing record. The operator’s homepage `https://www.intellicalabs.com/` returned HTTP 200 and is configured locally as the expected endpoint. The `/q-handshake` path returned HTTP 404. The endpoint still needs to be published in the seller resolver.
- Tachi's read-only EVM endpoint returned status 1 for the sponsor's public Counter contract. After the operator authorized sharing the compiled Settlement creation bytecode, `POST /tachi_evmCall` returned HTTP 200 and EVM status 1 at Signet height `2104463`. The simulation used `192987` gas and returned runtime bytecode matching local Foundry output with Keccak-256 hash `0x75f3b2b0c702bd56fee4d9d453e6c49ec23ac51a6676350892280dfb4b171a5f`. This was a read-only simulation with no transaction broadcast. [Tachi example](https://docs.tachibtc.com/evm/)

## Remaining sponsor work

- **ENS Sepolia.** The adapter is implemented. The parent is registered, both agent addresses resolve, and the Sepolia RPC is configured locally. The owner must publish the seller’s public HTTPS endpoint to complete the profile. The prize also requires a working live demo link. The app currently serves a loopback-only demo. [ENS docs](https://docs.ens.domains/resolution/)
- **Tachi Signet.** The public RPC reported a synced `tachi-signet-1` with EVM chain ID `1413695561`. The official guide excludes value-bearing EVM calls, blocking the frozen payable contract. The read-only deployment simulation is recorded above. A live deployment, purchase, receipt gas, and explorer evidence remain outstanding. Sponsor qualification requires a working Signet flow. [Tachi EVM guide](https://docs.tachibtc.com/evm/) · [ETHGlobal prizes](https://ethglobal.com/events/agenticmarkets/prizes)
