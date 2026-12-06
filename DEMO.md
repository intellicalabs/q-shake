# Local demo script

Run `pnpm dev` and open the loopback address. The dashboard identifies the network as local Anvil. The synthetic report and the buyer’s deterministic policy need no external accounts.

1. **0:00–0:20** Explain how two agents buy private data while recording a public payment.
2. **0:20–1:15** Run **Secure purchase**. Show identity resolution, signed handshake, quote verification, confirmed Anvil settlement, and the decrypted report. Show the actual transaction hash, commitment, and gas used.
3. **1:15–1:45** Run **Passive interception**. Show ciphertext, the AES-GCM rejection using an unrelated key, and the buyer’s decrypted report.
4. **1:45–2:15** Run **Seller impersonation** and **Quote tampering**. Show the recorded signature failures. Use the smoke test output to show that neither case mined a transaction.
5. **2:15–2:40** Export an agreement, verify the signatures with the independent script, and compare the commitment with the event.
6. **2:40–3:00** Explain that the chain verifies payment, while post-quantum signatures are verified off-chain. State the Signet native-value blocker and whether the current run used ENS or local identity records.

Use test balances and redact the agreement package from screenshots or video. The current local demo has no Tachi payment or explorer evidence.
