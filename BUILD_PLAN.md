# Build order and gates
1. Scaffold single Next.js app, strict TS, pnpm, tests, environment validation. Keep these docs. Define shared schemas and adapters.
2. Crypto module + tests: canonicalization, signing, encapsulation, transcript, directional AEAD, key confirmation. Gate: real round trip and tamper failure.
3. Protocol vertical slice with local identity and settlement fixtures, fixed quote, policy-driven buyer, seller delivery and SSE events. Gate: successful local demo and attacks rejected, clearly labeled local.
4. In parallel if two coding agents available: one owns ENS/payment/contract; other owns UI/protocol. Agree shared types first. Contract deploy and live ENS resolution depend on credentials/funds.
5. Connect actual sponsor adapters; live purchase and verify receipt + agreement commitment. Gate: real explorer evidence. If blocked, retain local mode and document.
6. Polish single dashboard, attack modes, responsive layouts and error states. Run typecheck/lint/build/tests, contract tests, end-to-end. Record actual results in STATUS.md.
7. Record demo and submit with evidence; do not add features.

Suggested code layout: app/page.tsx, app/api/demo/{run,events,status,agreement}/route.ts; lib/{crypto,protocol,agents,ens,payments,events,schemas}/; contracts/Settlement.sol; tests/; scripts/; local-data/ (gitignored). Choose exact tooling after inspecting repo. Implement `pnpm dev`, `pnpm test`, `pnpm typecheck`, `pnpm build` and documented contract commands. Prioritize working local slice over sponsor blockers.
