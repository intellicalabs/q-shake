# Hedera Testnet demo

Follow the [Hedera Testnet and DeFi setup](README.md#hedera-testnet). Start the loopback dashboard with live Sepolia ENS discovery and the on-device decision helper enabled.

1. Show the network, simulated buyer, and seller ENS identity.
2. Run **Passive interception**. This runs the full research purchase and shows actual captured ciphertext. Show the verified 0.01 HBAR payment, the signed agreement commitment, AES-GCM rejecting the unrelated key, and the report the buyer decrypts.
3. Click **Run DeFi agent**. Show the purchased report, live SaucerSwap quote, the model’s decision, the capped 0.02 HBAR input, and minimum output. If the swap is pending, check its original receipt.
4. Show the actual SAUCE output, HashScan link, and public mirror receipt.
5. Run **Seller impersonation** and **Quote tampering**. Show both signature checks stopping before payment or research delivery.

Use Testnet balances. Keep private keys and exported agreements out of the recording. [Verified transaction evidence](STATUS.md#verified-smartest-defi-agent-demo)
