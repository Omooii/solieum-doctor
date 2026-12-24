# DoraHacks submission draft — Solieum Builder Bounty (DO NOT SUBMIT before 5 Jan 2027 11:30 WIB, explicit Tatang approval for final text)

**Title:** solieum-doctor — health, finality + Solana-compatibility diagnosis for Solieum testnet delta

**Tagline:** Processed is not final, and Solana-shaped is not Solana-identical. One command proves both, live.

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
- `diff` — the identical live JSON-RPC requests to Solieum and Solana
  devnet, PASS/DIFF/FAIL per probe, auto-writing `solieum-report.md`: a
  founder-ready repro report (exact request, both raw answers, curl for
  both endpoints). Includes simulateTransaction of a transfer that must
  fail (unsigned, simulated only) to compare failure semantics.
- `sig <signature>` — reads the tx block + settlement heads and returns the
  stage with a safe-to-credit verdict (only finalized = YES).
- `balance <address>` — balance, honestly labelled processed commitment.

Live proof (24 Dec 2026): diff 4 pass / 7 diff / 0 fail — rent exemption
890880 vs 329600 lamports, getEpochInfo/getSupply not forwarded (-32601),
simulate-failure error InsufficientFundsForFee with no logs vs devnet
InstructionError Custom(1) with logs, slot +0 over 59s while devnet +176,
System Program accountInfo null vs executable account, solana-core
1.18.26 vs 4.5.0. Full repro report in evidence/diff-report-2026-12-24.md.
check PASS 14/14 — slot 1143, confirmed head 1143,
finalized head 1129, 14 blocks inside the 48h window, unfinalized 14/2700,
payer runway ~3,898 blocks, next root finalizable in ~33h. A real tx in
block 1143 correctly reads CONFIRMED / CAUTION / safe-to-credit NO.
15 unit tests cover finality stages, safe-to-credit, diagnosis fixtures,
diff classification and repro-report rendering.

**Links:** repo https://github.com/Omooii/solieum-doctor · demo video TBD
(record before 5 Jan: 0-10s terminal `diff` table, then open the report)

**Cradle → Solieum:** Write in CradleScript, CRADLE emits a native Solana
program — the same SVM artifact Solieum executes (Counter ran unchanged
on a local Solieum chain). Today nothing user-written deploys to 6666:
programs are fixed at launch, per the brief and FAQ. ADR-0065 opens
wallet-signed deploys via the standard upgradeable loader from a per-chain
activation block (rent in SOL + flat fee). Until then: build/test in
Cradle Studio + Solana devnet, run `solieum-doctor diff` as the pre-flight
so rent/method/error-shape differences are known before porting.
**Built with:** Node.js (zero deps), Solieum node JSON-RPC + /solana wallet RPC
