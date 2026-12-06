# Sponsor integrations
Primary: ENS + Tachi. Verify live eligibility on https://ethglobal.com/events/agenticmarkets/prizes before submission; this bundle does not reverify current prize terms or network values.

## ENS
Docs: https://docs.ens.domains/ ; viem: https://viem.sh/ . Use actual ENS name(s) on supported Sepolia deployment. Operator provisions names/text records and funds transactions if necessary. Resolve dynamically using configured RPC and resolver path (verify whether ENSv2 requires specific integration). Store key fingerprint if full record too large. Compare resolved key to preconfigured trusted pin. Record name, resolver address, registration tx if available, resolution output and explorer evidence. No hardcoded resolution in live mode. Local fixture adapter only for tests.

## Tachi
Start from https://docs.tachibtc.com/evm and official prize page; verify URL, RPC, chain ID, native currency, explorer, faucet, gas limits from current docs/RPC. Earlier discussion identified a possible 1M gas cap; do not rely on it without checking. Use viem custom chain config, deploy minimal Settlement contract, verify bytecode and receipt; record gas used and transaction link. Operator supplies testnet signer and funding. Contract must be deployed on Tachi for claimed Tachi integration. No cross-chain message verification. Do not describe Tachi as quantum-resistant. If blocked, document exact error and show labeled local mode; do not claim sponsor qualification.

## Evidence checklist
Actual ENS resolution, actual contract deployment, actual successful payment, on-chain commitment matching exported agreement, no payments from blocked attack modes. Record addresses/tx hashes in STATUS.md only once verified. Never commit secrets.

## Verified implementation status

The Signet node at `https://rpc-signet.tachibtc.com/tachi_nodeInfo` reported `tachi-signet-1`, EVM chain ID `1413695561` (`0x54434849`), and an active EVM runtime on 2026-12-06. The official guide documents a 1,000,000 gas limit, custom VTXO-funded EVM transactions, and no native value inside contracts. VTXOs pay gas, but that does not supply `msg.value` for the frozen payable contract. The native-value gate is therefore blocked on Signet. [Tachi EVM guide](https://docs.tachibtc.com/evm/) · [Tachi RPC reference](https://docs.tachibtc.com/rpc-reference/)

Local mode uses the payable contract on Anvil and checks real transaction receipts. Optional ENS discovery uses actual Sepolia Universal Resolver reads against the configured seller name. See the README for required text records and public-key fingerprints.

## Sponsor preflight commands

- `pnpm ens:sponsor probe` verifies the official integration fixture using the Sepolia chain configuration from viem.
- `pnpm ens:sponsor records` renders the public seller profile from the local pins and payee. Add project names and the HTTPS endpoint in `.env.local` before publishing.
- `pnpm ens:sponsor verify` checks both project names, the seller resolver, and all six known seller records at one block. The purchase adapter uses the same seller record checks.

The current ENS prize calls for live resolving agent names and a working live demo link. The Tachi prize calls for a working Bitcoin Signet flow with successful transactions. Keep the existing local demo labeled local until those checks are satisfied. [ENS prize](https://ethglobal.com/events/agenticmarkets/prizes/ens) · [Tachi prize requirements](https://ethglobal.com/events/agenticmarkets/prizes)

The project parent `qhandshake.eth` is registered on Sepolia. Both agent subnames resolve on Sepolia. Five Q-Handshake seller records match the project configuration. The signer that controls the seller resolver must set the public HTTPS endpoint before project preflight can pass. [ENSv2 subname setup](https://docs.ens.domains/ensv2/subnames/)

Tachi Signet successfully simulated the compiled Settlement deployment and returned matching runtime bytecode. See [STATUS.md](STATUS.md) for the height, simulated gas, and hash. The native-value payment remains blocked.
