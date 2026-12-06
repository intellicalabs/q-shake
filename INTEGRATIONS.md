# Sponsor integrations
The target integrations are ENS Sepolia discovery and Hedera Testnet settlement. Check live eligibility before submission. [ETHGlobal prizes](https://ethglobal.com/events/agenticmarkets/prizes)

## ENS
Docs: https://docs.ens.domains/ ; viem: https://viem.sh/ . Use actual ENS name(s) on supported Sepolia deployment. Operator provisions names/text records and funds transactions if necessary. Resolve dynamically using configured RPC and resolver path (verify whether ENSv2 requires specific integration). Store key fingerprint if full record too large. Compare resolved key to preconfigured trusted pin. Record name, resolver address, registration tx if available, resolution output and explorer evidence. No hardcoded resolution in live mode. Local fixture adapter only for tests.

## Hedera Testnet

Hedera Testnet uses chain ID `296` and the Hashio JSON-RPC relay at `https://testnet.hashio.io/api`. The adapter reuses the native `Settlement.sol` contract with separate buyer and seller EVM accounts. Signed quote and event amounts are in tinybars. The Hashio transaction value is in weibars and uses an exact conversion of `10^10` weibars per tinybar. The seller checks the successful receipt and matching event on Testnet before delivery. [Hedera JSON-RPC relay guide](https://hedera.com/blog/leveraging-ethereum-developer-tools-on-hedera/) · [Hedera HIP-410](https://hips.hedera.com/hip/hip-410)

`QH_SETTLEMENT=hedera` selects Hedera Testnet independently of `DEMO_MODE`. Follow the [Hedera operator steps](README.md#hedera-testnet) for public EVM addresses, faucet funding, and deployment. Capture the deployment and purchase transactions in HashScan, the deployed address, receipt gas, and the commitment matched to the privately verified agreement. The team-controlled payment demonstrates settlement. Most Profitable Agent requires an independent payment for work, the seller agent’s payment for a real input from its own account, and a revenue and cost ledger with HashScan evidence. [HashScan Testnet](https://hashscan.io/testnet) · [ETHGlobal prize requirements](https://ethglobal.com/events/agenticmarkets/prizes)

## Evidence checklist
Capture actual ENS resolution, the confirmed contract deployments and payments, the commitment matching the exported agreement, and confirmation that rejected modes submitted zero payments. Record verified addresses and transaction hashes in [STATUS.md](STATUS.md). Keep private keys and the agreement package private.

## Verified implementation status

A Hedera Testnet purchase transferred 0.01 HBAR and released the encrypted report after receipt verification. The deployment and matching payment commitment are recorded in [STATUS.md](STATUS.md).

Local mode uses the payable contract on Anvil and checks real transaction receipts. Optional ENS discovery uses actual Sepolia Universal Resolver reads against the configured seller name. See the README for required text records and public-key fingerprints.

## Sponsor preflight commands

- `pnpm ens:sponsor probe` verifies the official integration fixture using the Sepolia chain configuration from viem.
- `pnpm ens:sponsor records` renders the public seller profile from the local pins and payee. Add project names and the HTTPS endpoint in `.env.local` before publishing.
- `pnpm ens:sponsor verify` checks both project names, the seller resolver, and all six known seller records at one block. The purchase adapter uses the same seller record checks.

The current ENS prize calls for live resolving agent names and a working live demo link. The purchase dashboard is loopback-only. [ENS prize](https://ethglobal.com/events/agenticmarkets/prizes/ens)

The project parent `qhandshake.eth` is registered on Sepolia. Both subnames resolved and the six seller records passed preflight against the configured endpoint string. The published endpoint hostname and the public read-only seller profile differed at the last recorded check. See [STATUS.md](STATUS.md) for the observations and remaining ENS work.
