# Implementation skills / task recipes

## Crypto engineer
Read SPECS protocol + SECURITY. Inspect pinned library API. Implement canonical encoding, domain-separated sign/verify, ML-KEM encaps/decaps, HKDF directional keys, AEAD framing. Add positive and negative tests before integration. Never design a new primitive.

## Protocol engineer
Implement typed state machine, pinned identity validation, handshake, fixed quote and acceptance, replay cache, receipt gate, encrypted delivery. Inject transport faults for actual attack demos. Persist payment idempotency.

## Blockchain engineer
Read INTEGRATIONS. Verify current network settings. Implement small native payment contract, test and deploy testnet only after funding/credentials supplied. Record deployment and explorer evidence. No PQ verifier.

## Frontend engineer
Read DESIGN. Build single dashboard consuming actual SSE events; show honest state transitions, real ciphertext and actual tx metadata. Keep mock preview separate from live mode. Responsive, accessible, polished.

## QA / release engineer
Run dependency install, tests, lint/typecheck, build, contract tests, local end-to-end and live smoke test when funded. Review secrets and negative paths. Update STATUS.md; prepare DEMO.md evidence. Never mark unrun tests as passed.
