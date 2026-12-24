# DoraHacks submission draft — Solieum Builder Bounty (DO NOT SUBMIT before 5 Jan 2027 11:30 WIB, explicit Tatang approval for final text)

**Title:** solieum-doctor — health + finality diagnosis for Solieum testnet delta

**Tagline:** Processed is not final. This CLI proves which one you hold.

**Description:**
On Solieum, an optimistic rollup settling to Solana, a transfer passes three
truths: processed (sequencer's word, revocable), confirmed (root committed on
Solana, still challengeable), finalized (48h challenge window passed,
irreversible). Wallets and screenshots blur them; merchants and agents who
credit on "processed" carry the risk.

solieum-doctor is a zero-dependency, read-only Node CLI:
- `check` — 14-point live diagnosis: wallet RPC health, chain id/slot/fee,
  sequencer-vs-genesis, settling/verifiable on Solana devnet, confirmed vs
  finalized heads, unfinalized roots vs program cap, node alarms, open
  disputes, settlement payer runway, DA poster, next finalization countdown,
  faucet budget, explorer, blockhash. Failed probes report FAIL with the
  error — never a guess. `--json` for agents/CI, exit codes for scripts.
- `sig <signature>` — reads the tx block + settlement heads and returns the
  stage with a safe-to-credit verdict (only finalized = YES).
- `balance <address>` — balance, honestly labelled processed commitment.

Live proof (24 Dec 2026): check PASS 14/14 — slot 1143, confirmed head 1143,
finalized head 1129, 14 blocks inside the 48h window, unfinalized 14/2700,
payer runway ~3,898 blocks, next root finalizable in ~33h. A real tx in
block 1143 correctly reads CONFIRMED / CAUTION / safe-to-credit NO.
8 unit tests cover finality stages, the safe-to-credit rule, and diagnosis
fixtures (raised alarms, near-cap unfinalized, failed probes).

**Links:** repo TBD (push before submit) · demo video TBD (record before 5 Jan)
**Built with:** Node.js (zero deps), Solieum node JSON-RPC + /solana wallet RPC
