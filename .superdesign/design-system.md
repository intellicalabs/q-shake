# Q-Handshake design system — "Agent trading terminal"

## Product context
Q-Handshake lets an AI agent buy private market research and act on it.
Tagline: Private research. Public settlement. Guarded DeFi execution.

Flow (the story every screen tells):
1. Discover: buyer resolves seller through ENS on Sepolia (seller.qhandshake.eth).
2. Secure: ML-KEM-768 key exchange, HKDF-SHA-256 directional keys.
3. Authenticate: pinned ML-DSA-65 seller key verifies the signed quote.
4. Pay: 0.01 HBAR on Hedera Testnet; seller checks confirmed payment matches signed agreement.
5. Receive: AES-256-GCM encrypted report released and decrypted by buyer.
6. Decide: on-device model (Apple Foundation Models) reads report + live SaucerSwap quote, chooses SWAP or HOLD. Execution policy fixes venue, route (HBAR→SAUCE), recipient, spend cap 0.02 HBAR, minimum output. Verified run: 0.02 HBAR → 1.0976 SAUCE (min 1.086624).

Security playground modes: normal, passive interception (ciphertext an unrelated key fails to decrypt), seller impersonation (rejected), quote tampering (rejected before payment).

Pages:
- `/` Dashboard (local-only): identities + run control, protocol pipeline, packet inspector, security playground, settlement receipt, DeFi decision, event timeline, crypto footer.
- `/seller` Public seller profile: ENS name, service ID, crypto suite, short explanation.

JTBD: a hackathon judge or engineer sees in 10 seconds that real crypto and real testnet transactions happen, and what the agent decided and why.

Do NOT add hackathon submission copy, prize text, or social-post text to the UI.

## Information architecture (3 pages, shared top nav)
Top bar on every page: Q/H wordmark, nav tabs `RUN` · `RESULT` · `SELLER`, network status (HEDERA TESTNET · SIMULATED BUYER) right.
1. RUN (`/`): choose scenario (NORMAL / INTERCEPT / IMPERSONATE / TAMPER), RUN button, live 6-step protocol tape (Discover → Secure → Authenticate → Pay → Receive → Decide), one-line outcome. Nothing else.
2. RESULT (`/result`): calm vertical sections: (a) AI decision verdict SWAP/HOLD with reason and policy, (b) receipts: research payment + swap, with HashScan/Mirror links, (c) packet evidence: ciphertext vs decrypted plaintext, (d) event log (collapsed by default).
3. SELLER (`/seller`, public): ENS name, service ID, crypto suite, price, one-paragraph explanation.

## Visual direction
Clean terminal. Terminal typography and color, but calm and spacious: one job per page, generous whitespace, few panes, strong hierarchy. Keyboard-native details (key hints, state tags, mono data) stay; density goes. No marketing hero.

Cleanliness rules (hard):
- At most 3 visual groups visible above the fold. One primary action per page.
- Generous spacing: 48-96px between sections, 24px pane padding. Prefer horizontal rules over boxed panes.
- Secondary detail (raw hashes, logs, full ciphertext) is collapsed or truncated with copy, not dumped.
- No duplicate information across a page.

Anti-slop rules (hard):
- No gradients, glows, blur, glassmorphism, drop shadows, neon, purple/blue AI palettes.
- No rounded cards. Radius 0 everywhere. No pill buttons.
- No emoji, no generic icon sets as decoration, no illustrations, no stock imagery.
- No centered marketing hero, no "feature cards" grid, no big friendly sans headlines.
- No fake data presented as real; placeholder hashes must look like placeholders (e.g. `—` or `awaiting`).

## Color
Base:
- `--bg` #0B0B0A (screen)
- `--pane` #111110 (panel fill)
- `--rule` #2A2A27 (1px grid lines, panel borders)
- `--rule-strong` #45453F (active pane border, table header underline)
- `--fg` #E6E3D6 (primary text, warm phosphor white)
- `--dim` #8A877C (labels, secondary)
- `--faint` #55534C (disabled, placeholders, row indices)

Accent (single interactive color):
- `--accent` #FF9F1A (terminal amber-orange): primary action, focus ring, active tab, cursor, selected mode, key hints.
- `--accent-ink` #140C00 (text on accent fills)

State language (typographic first, color second; never rely on color alone):
- Verified: tag `[ OK ]`, color #5FD38D. Only after the check actually completes.
- Pending/in progress: tag `[ .. ]` with blinking block cursor ▌, color `--accent`.
- Rejected/failed: inverse-video tag `[FAIL]` (bg #FF5A4E, text #140C00).
- Idle/waiting: tag `[ -- ]`, color `--faint`.
- Never show OK styling before a check finishes.

## Typography
- Mono (everything by default): "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace.
- Display numerals / big figures only: "IBM Plex Sans Condensed", weight 500-600, tabular numbers.
- Scale: 11px (micro labels, uppercase, +0.08em tracking), 12px (table/body), 13px (default), 16px (pane titles), 28px and 44px (key figures: amounts, SAUCE out, elapsed ms).
- Labels uppercase, letter-spaced. Values sentence case. Tabular numerals on all numbers.
- Line-height 1.45 body, 1.1 figures.

## Layout
- 12-column grid, content max width 1200px, centered, wide margins.
- Top bar 48px: Q/H wordmark, nav tabs (active = accent underline), network status right. Key hints shown only next to primary actions.
- Section label: uppercase 11px `--dim` with a thin rule, then content. Use panes only where grouping truly helps.
- Optional slim bottom status line 28px: run id + latest event only.
- Tables: zebra-free, 1px row rules, right-aligned numbers, monospace hashes truncated middle (`0x84d8…8f1d`) with full value on hover/copy.
- Mobile (<760px): panes stack in reading order: status → run → pipeline → decision → receipt → packets → timeline.

## Components
- Primary button: square, `--accent` fill, `--accent-ink` text, uppercase 12px, key hint chip on right (`R`). Hover: lighten 8%. Disabled: `--pane` fill, `--faint` text, dashed border.
- Secondary button: transparent, 1px `--rule-strong` border, `--fg` text; hover border `--accent`.
- Tabs/segmented (security modes): inline row of bracketed options `[ NORMAL ] [ INTERCEPT ] [ IMPERSONATE ] [ TAMPER ]`, selected = accent fill.
- Pipeline: horizontal or vertical step ladder with index `01..05`, state tag, step name, one-line detail, elapsed ms per step.
- Packet inspector: hex/base64 dump style with offset column, ciphertext dimmed; plaintext pane with solid accent left border only after decryption.
- Receipt: key/value table; tx hash links labeled `HASHSCAN ↗`, `MIRROR ↗`.
- Decision block: big SWAP / HOLD verdict in condensed display type, model reason quoted in mono, policy table (venue, route, recipient, cap, min out, quoted out, impact bps, actual out).
- Timeline: log lines `+0123ms  STAGE   message`.

## Motion
- Only functional motion: blinking cursor on pending, 120ms color change on state flip, new log lines append without animation. Respect prefers-reduced-motion (no blink).

## Accessibility
- Contrast ≥ 4.5:1 for text. Visible 2px accent focus ring offset 2px. All state tags have text, not color only. Keyboard shortcuts mirror buttons; buttons stay real buttons.
