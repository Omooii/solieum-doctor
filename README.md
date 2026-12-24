# solieum-doctor

Health, finality and Solana-compatibility diagnosis for **Solieum testnet
delta** (chain 6666), the optimistic rollup settling to Solana devnet.
Zero dependencies, Node ≥ 18, read-only — it never signs, never sends a
transaction, never asks for a key. Every number below comes from live
requests to the public testnet; there is no mock or offline mode.

One command, first ten seconds:

```bash
node solieum-doctor.mjs diff
```

That fires the *identical* JSON-RPC requests at Solieum and at Solana
devnet, prints a PASS / DIFF / FAIL table, and writes `solieum-report.md` —
a repro report with the exact request, both raw answers, and copy-paste
`curl` for every difference, ready to hand to the Solieum team.

## Why

On an optimistic rollup, "sent" has three different truths:

| Stage | Meaning | Safe to credit? |
|---|---|---|
| `processed` | The sequencer executed it. Fast, revocable. | **No** |
| `confirmed` | The block root is committed on Solana. Still challengeable. | **No** |
| `finalized` | The 48-hour challenge window passed. Irreversible. | **Yes** |

Wallets and screenshots blur these. solieum-doctor reads the settlement heads
from the node itself and tells you exactly which truth you hold — plus whether
the chain underneath is healthy enough to trust at all.

## Usage

```bash
node solieum-doctor.mjs diff               # Solieum vs Solana devnet, live
node solieum-doctor.mjs check              # full chain diagnosis (default)
node solieum-doctor.mjs check --json       # machine-readable, for agents/CI
node solieum-doctor.mjs sig <signature>    # how final is this tx, really?
node solieum-doctor.mjs balance <address>
node solieum-doctor.mjs help
```

Options: `--json`, `--rpc <url>`, `--node-rpc <url>`, `--devnet-rpc <url>`,
`--report <path>` / `--no-report`, `--timeout <ms>`.
Exit codes: `0` ok (a DIFF is a finding, not a failure) · `1` a
check/probe failed · `2` usage / not found.

## What `diff` compares

The same request to `rpc.testnet.solieum.com/solana` and
`api.devnet.solana.com`: `getHealth` · `getVersion` · `getSlot` plus
progression over the run window · `getLatestBlockhash` · `getBalance` ·
`getMinimumBalanceForRentExemption` · `getAccountInfo` on the System
Program · `getEpochInfo` · `getSupply` · `simulateTransaction` of a
transfer that *must* fail (unsigned, `sigVerify:false`,
`replaceRecentBlockhash:true` — identical bytes on both chains, simulated
only, never sent) · `getSignatureStatuses` for an unknown signature.

PASS = same shape/semantics (slot and blockhash values cannot match
across chains, so those are noted, not compared). DIFF = both answered
but behaviour differs where a migrating developer would trip. FAIL = an
endpoint did not answer JSON-RPC at all. A JSON-RPC error is an answer,
not a failure — "method not available through this endpoint" is a DIFF.

Live result, 24 Dec 2026 — **4 pass, 7 diff, 0 fail**
([full repro report](evidence/diff-report-2026-12-24.md)):

| Probe | Finding |
|---|---|
| `getVersion` | Solieum `solana-core 1.18.26` + `solieum-node`, no `feature-set`; devnet `4.5.0` |
| `getSlot` progression | Solieum slot 1143, +0 over 59 s; devnet +176 — idle/block-on-demand? Slot-polling code stalls |
| `getMinimumBalanceForRentExemption(0)` | **890880 vs 329600 lamports** — hardcoded Solana rent amounts are wrong on Solieum |
| `getAccountInfo` (System Program) | Solieum `null`; devnet returns the executable account |
| `getEpochInfo`, `getSupply` | Solieum: `-32601 method not available through this endpoint`; devnet answers |
| `simulateTransaction` (must fail) | Both fail, differently: Solieum `InsufficientFundsForFee`, 0 log lines; devnet `InstructionError Custom(1)`, 3 log lines — Solana log/error matching misreads Solieum failures |

Latency in the report is measured from the machine running the tool
(network path included) — reachability, not a chain-speed claim.

## What `check` verifies

Wallet RPC `getHealth` · chain id / slot / flat fee · sequencer matches
genesis · settling + verifiable on Solana devnet · confirmed vs finalized
heads and how many blocks sit inside the challenge window · unfinalized
roots vs the program cap (at the cap, new roots are refused) · node alarms ·
open disputes · settlement payer runway · DA poster identity · next
finalization countdown · faucet drip + remaining daily budget · explorer
reachability · latest blockhash. Every probe that fails is reported as a
FAIL with its error — nothing is guessed.

## Example (live, 24 Dec 2026)

```
solieum-doctor — Solieum testnet delta (chain 6666)

✓ Wallet RPC getHealth
    "ok" in 12635 ms
✓ Chain solieum-testnet-delta (id 6666)
    slot 1143, blocks 1144, flat fee 5000 lamports, block time 100 ms
✓ Sequencer matches genesis
✓ Settling to Solana devnet
✓ Finality heads
    confirmed head 1143, finalized head 1129 (14 blocks inside the 2d 0h challenge window)
✓ Unfinalized roots vs cap
    14 / 2700 (1%)
✓ Node alarms — none raised
✓ Open disputes — 0 open, enforceable true
✓ Settlement payer runway — 7.45651516 SOL, ~3898 blocks
✓ Next finalization — root 1130 finalizable in 119821 s (about 33 h)
✓ Faucet — drip 0.1 SOL/address/day, budget left today 1.499975 SOL
✓ Explorer — HTTP 200
✓ Latest blockhash

Verdict: PASS  (14 pass, 0 warn, 0 fail)
```

And for a real transaction in block 1143 (full output:
[evidence/sig-2026-12-24.txt](evidence/sig-2026-12-24.txt), re-verified live
24 Dec 2026; explorer link returns HTTP 200):

```bash
node solieum-doctor.mjs sig 4jpMByrabHjeTb38LyLYfwFxiuA4RBCStsjWESE5ikYiQkepRjfAb32DZppBp899Hr5mwCtSVYAmZdzKtS3REHYu
```

```
Signature 4jpMByrabHjeTb38LyLYfwFxiuA4RBCStsjWESE5ikYiQkepRjfAb32DZppBp899Hr5mwCtSVYAmZdzKtS3REHYu
  L2 block 1143 · confirmed head 1143 · finalized head 1129
  Stage: CONFIRMED — verdict CAUTION, safe to credit: NO
  Root committed on Solana but still challengeable. Do not release irreversible value yet.
  Explorer: https://explorer.testnet.solieum.com/tx/4jpMByrabHjeTb38LyLYfwFxiuA4RBCStsjWESE5ikYiQkepRjfAb32DZppBp899Hr5mwCtSVYAmZdzKtS3REHYu
```

Cross-check it yourself: open that
[explorer link](https://explorer.testnet.solieum.com/tx/4jpMByrabHjeTb38LyLYfwFxiuA4RBCStsjWESE5ikYiQkepRjfAb32DZppBp899Hr5mwCtSVYAmZdzKtS3REHYu)
— same signature, same block. The tool stays read-only; this is an existing
on-chain testnet transaction, not one the tool sent.

## Tests

```bash
npm test   # 15 tests: finality, diagnosis, diff classification, repro report
```

## Cradle → Solieum: how a CradleScript contract reaches this chain

Honestly: today it doesn't deploy here yet — and the bounty brief says so
itself ("Write a contract in CradleScript… build and test it in Solve ·
Cradle Studio. Nothing is deployed to Solieum's networks: the programs
there are fixed at launch" — [events page](https://solieum.com/events);
[FAQ](https://solieum.com/faq): "deploying your own program waits on a
later stage"). The path that exists is: write once in CradleScript,
CRADLE compiles it to a native Solana program — the same SVM artifact
Solieum executes; the team's Counter already ran unchanged on a local
Solieum chain ([Solve](https://solieum.com/solve)) — test it in Cradle
Studio and against Solana devnet, and treat Solieum testnet 6666 as
transfers-plus-fixed-programs until deploys open. The opening is already
designed: [ADR-0065](https://solieum.com/decisions/adr-0065) makes the
upgradeable loader callable from a per-chain activation block, after
which the standard Solana deploy flow works unchanged
(InitializeBuffer → Write → DeployWithMaxDataLen → Upgrade/SetAuthority),
wallet-signed, rent paid in the chain's coin (SOL on testnet) plus the
flat fee. That is exactly where this tool fits: run `diff` before you
port, so rent amounts, missing RPC methods and simulation-error shapes
are known quantities instead of production surprises — then, once your
program is live, `sig` tells you which finality truth each call holds.

## Built for

Solieum — Solana Layer2 Testnet Builder Bounty (DoraHacks). Testnet only;
test coins have no value. RPC: `rpc.testnet.solieum.com`, explorer:
`explorer.testnet.solieum.com`, settlement program
`GvJQukBfRcBfssPRewj8VrfJCPMFEpTzZabgJ5taeiGm` on Solana devnet.

## License

MIT — see [LICENSE](LICENSE).
