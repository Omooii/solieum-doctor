# solieum-doctor

Health + finality diagnosis for **Solieum testnet delta** (chain 6666), the
optimistic rollup settling to Solana devnet. Zero dependencies, Node ≥ 18,
read-only — it never signs, never sends a transaction, never asks for a key.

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
node solieum-doctor.mjs check              # full diagnosis (default)
node solieum-doctor.mjs check --json       # machine-readable, for agents/CI
node solieum-doctor.mjs sig <signature>    # how final is this tx, really?
node solieum-doctor.mjs balance <address>
node solieum-doctor.mjs help
```

Options: `--json`, `--rpc <url>`, `--node-rpc <url>`, `--timeout <ms>`.
Exit codes: `0` ok · `1` a check failed · `2` usage / not found.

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

And for a real transaction in block 1143:

```
$ solieum-doctor sig 4jpMByra…
  L2 block 1143 · confirmed head 1143 · finalized head 1129
  Stage: CONFIRMED — verdict CAUTION, safe to credit: NO
  Root committed on Solana but still challengeable.
```

## Tests

```bash
npm test   # 8 tests: finality stages, safe-to-credit rule, diagnosis fixtures
```

## Built for

Solieum — Solana Layer2 Testnet Builder Bounty (DoraHacks). Testnet only;
test coins have no value. RPC: `rpc.testnet.solieum.com`, explorer:
`explorer.testnet.solieum.com`, settlement program
`GvJQukBfRcBfssPRewj8VrfJCPMFEpTzZabgJ5taeiGm` on Solana devnet.
