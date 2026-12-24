# solieum-doctor repro report — Solieum testnet delta vs Solana devnet

Generated 2026-12-24T16:33:57.347Z by `solieum-doctor diff` (live requests, no mocks).

- Solieum: `https://rpc.testnet.solieum.com/solana` (chain 6666)
- Solana devnet: `https://api.devnet.solana.com`
- Verdict: **DIFF** — 4 pass, 7 diff, 0 fail

Latency note: timings are measured from the machine running this tool
(network path included) — they compare reachability, not chain speed.

| Status | Probe | Solieum | Devnet | Detail |
|---|---|---|---|---|
| PASS | getHealth | 8228 ms | 1475 ms | both "ok" |
| DIFF | getVersion | 5752 ms | 1524 ms | Solieum solana-core 1.18.26 keys [solana-core, solieum-node] · devnet solana-core 4.5.0 keys [feature-set, solana-core] — pin SDK/feature assumptions accordingly |
| DIFF | getSlot + progression | 4910 ms | 1048 ms | Solieum slot 1143 · devnet slot 536646144 (values not comparable across chains); over 59s Solieum +0, devnet +176 — Solieum slot did not advance in the window (idle / block-on-demand? code that polls slot progress will stall) |
| PASS | getLatestBlockhash | 13255 ms | 110 ms | both return blockhash + lastValidBlockHeight (Solieum 1293, devnet 523604457) |
| PASS | getBalance (System Program) | 13387 ms | 109 ms | both numeric (Solieum 0 lamports · devnet 1 lamports for the System Program account) |
| DIFF | getMinimumBalanceForRentExemption(0) | 5020 ms | 1144 ms | Solieum 890880 lamports · devnet 329600 lamports for a 0-byte account — hardcoded rent-exemption amounts from Solana will be wrong on Solieum; always query this method |
| DIFF | getAccountInfo (System Program) | 1508 ms | 110 ms | Solieum returns null · devnet returns an account for the System Program — existence checks on native programs behave differently |
| DIFF | getEpochInfo | 5138 ms | 110 ms | Solieum errors -32601: method not available through this endpoint: getEpochInfo (not a method this endpoint forwards) · devnet answers OK |
| DIFF | getSupply | 4624 ms | 2023 ms | Solieum errors -32601: method not available through this endpoint: getSupply (not a method this endpoint forwards) · devnet answers OK |
| DIFF | simulateTransaction (transfer that must fail) | 5223 ms | 87 ms | both fail, differently — Solieum err "InsufficientFundsForFee" with 0 log lines · devnet err {"InstructionError":[0,{"Custom":1}]} with 3 log lines. Error-matching code written against Solana logs/codes will misread Solieum failures |
| PASS | getSignatureStatuses (unknown sig) | 5549 ms | 84 ms | both [null] for an unknown signature |

## Findings (reproduce each one yourself)

### DIFF — getVersion

Solieum solana-core 1.18.26 keys [solana-core, solieum-node] · devnet solana-core 4.5.0 keys [feature-set, solana-core] — pin SDK/feature assumptions accordingly

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getVersion","params":[]}
```

Solieum answer:

```json
{
  "result": {
    "solana-core": "1.18.26",
    "solieum-node": "0.1.0"
  }
}
```

Solana devnet answer:

```json
{
  "result": {
    "feature-set": 1114245175,
    "solana-core": "4.5.0"
  }
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getVersion","params":[]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getVersion","params":[]}'
```

### DIFF — getSlot + progression

Solieum slot 1143 · devnet slot 536646144 (values not comparable across chains); over 59s Solieum +0, devnet +176 — Solieum slot did not advance in the window (idle / block-on-demand? code that polls slot progress will stall)

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getSlot","params":[{"commitment":"processed"}]}
```

Solieum answer:

```json
{
  "result": 1143
}
```

Solana devnet answer:

```json
{
  "result": 536646144
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getSlot","params":[{"commitment":"processed"}]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getSlot","params":[{"commitment":"processed"}]}'
```

### DIFF — getMinimumBalanceForRentExemption(0)

Solieum 890880 lamports · devnet 329600 lamports for a 0-byte account — hardcoded rent-exemption amounts from Solana will be wrong on Solieum; always query this method

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getMinimumBalanceForRentExemption","params":[0]}
```

Solieum answer:

```json
{
  "result": 890880
}
```

Solana devnet answer:

```json
{
  "result": 329600
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getMinimumBalanceForRentExemption","params":[0]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getMinimumBalanceForRentExemption","params":[0]}'
```

### DIFF — getAccountInfo (System Program)

Solieum returns null · devnet returns an account for the System Program — existence checks on native programs behave differently

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["11111111111111111111111111111111",{"commitment":"processed"}]}
```

Solieum answer:

```json
{
  "result": {
    "context": {
      "apiVersion": "1.18.26",
      "slot": 1143
    },
    "value": null
  }
}
```

Solana devnet answer:

```json
{
  "result": {
    "context": {
      "apiVersion": "4.5.0",
      "slot": 536646227
    },
    "value": {
      "data": "jTEcPtEhU4YpbFXpEag",
      "executable": true,
      "lamports": 1,
      "owner": "NativeLoader1111111111111111111111111111111",
      "rentEpoch": 18446744073709552000,
      "space": 14
    }
  }
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["11111111111111111111111111111111",{"commitment":"processed"}]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["11111111111111111111111111111111",{"commitment":"processed"}]}'
```

### DIFF — getEpochInfo

Solieum errors -32601: method not available through this endpoint: getEpochInfo (not a method this endpoint forwards) · devnet answers OK

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getEpochInfo","params":[{"commitment":"processed"}]}
```

Solieum answer:

```json
{
  "error": {
    "code": -32601,
    "message": "method not available through this endpoint: getEpochInfo (not a method this endpoint forwards)"
  },
  "httpStatus": 403
}
```

Solana devnet answer:

```json
{
  "result": {
    "absoluteSlot": 536646240,
    "blockHeight": 523604396,
    "epoch": 1242,
    "slotIndex": 102240,
    "slotsInEpoch": 432000,
    "transactionCount": 20189619803
  }
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getEpochInfo","params":[{"commitment":"processed"}]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getEpochInfo","params":[{"commitment":"processed"}]}'
```

### DIFF — getSupply

Solieum errors -32601: method not available through this endpoint: getSupply (not a method this endpoint forwards) · devnet answers OK

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"getSupply","params":[{"commitment":"processed"}]}
```

Solieum answer:

```json
{
  "error": {
    "code": -32601,
    "message": "method not available through this endpoint: getSupply (not a method this endpoint forwards)"
  },
  "httpStatus": 403
}
```

Solana devnet answer:

```json
{
  "result": {
    "context": {
      "apiVersion": "4.5.0",
      "slot": 536646274
    },
    "value": {
      "circulating": 1045075410262888700,
      "nonCirculating": 315864896180330500,
      "nonCirculatingAccounts": [
        "Hd8oZanMzpaTyJ3bPu49GUYL316Dz2ypSDDuCH7TEUvn",
        "2Gfhu2kFm9846NRwBSoo4qLe4brNuzVWvBx5fLcLuijq",
        "98FYJsHcSJhvcTh3dCE77JDsxxaG52oZm1a6oQYMQfcb",
        "GK8R4uUmrawcREZ5xJy5dAzVV5V7aFvYg77id37pVTK",
        "9CsTqwSbdMXCwhEK7ZZrqwsZkh7pdfmTkSS5SWzdeHJR",
        "5tDptzMGG79DLp9XV4fdcmiRNPQGCkfBJeo8EVCSYKw7",
        "CEP7GdgfB79atAJXATsHaVwGpvuh37uCNyc54CVibs3a",
        "H35YRuMGE6WDPBLu3fDYLxV7tEcL2yJ7C97jDkw6NrBf",
        "8pNBEppa1VcFAsx4Hzq9CpdXUXZjUXbvQwLX2K7QsCwb",
        "6n1mSmsdGFCkEyyHe4wtgEigbwhiwYRszrerMW9YRyYF",
        "Ft88wZDVNuxJP5hX1VmoRJjNYNtdEwqtiwp7ZRjmPAN7",
        "H5PutDz8EgAoznaX7Bc8qSB6sPxD2Xho145H6MH6AcbV",
        "6nEr79dCSx42wEeZe2f7oVikvSuEUDdNwFzofyzTAaj5",
        "2aE5aexvkQTeM3Jv6ecs2hiCNZ6QDGGeUWqHV69b4Se1",
        "7rd21xhyqx5y6R5VdL5ABFrxfHXuAMB7gPKaZhbPXp5N",
        "49HMnnnHoKfsDf5YydmxDXWjq7ZVemezx1PbjAitc2YC",
        "ERh19odKs35yboAQKzgyRdmE6ZDiWuhQtghp2oBDFcEs",
        "5NKGEZtai51R88Gtcj5uyyVnyyRccTPiJfmrP2q46Nak",
        "AHB94zKUASftTdqgdfiDSdnPJHkEFp7zX3yMrcSxABsv",
        "BhvLngiqqKeZ8rpxch2uGjeCiC88zzewoWPRuoxpp1aS",
        "8W58E8JVJjH1jCy5CeHJQgvwFXTyAVyesuXRZGbcSUGG",
        "Pjg6Cbo6zwvreWadPVfGJsD9WMMo385FBmtW9ECE83s",
        "46X4szCDTdTNH6NAwafb6bz4jaLRdDLyHjFNvYrXiWZb",
        "ApCoGDphooWvf2M9tCTFdAwQp5jazbThsNAJTicCZeh",
        "39nLeBVHx9vStTDMJ2zWJUwvif1xe2jXxaTjkobRmCUF",
        "6spvvQJzFCcw5fVVdF1zKxCeq8Gj2yRFGgFuG16fYSMo",
        "2SPjStGqfScjVue36QBERaMxuxexkJn1oFk8t58FpRm4",
        "DrvA3tQE1NX2xu2n2Nk3C8GB5bjSEvPq1o2Eco5eHhcV",
        "CEakyHBn5P8aWKwnV6GFhDmWdQDF3QMnWW1cPTEHpTvT",
        "AYkiobDoxpoZttkoecGrXfwByQQBv7MjDRs6XT2Us2L",
        "FGxnjmqho7caqLGYDe1hTwFonXdwFtiEQmuKyjXSp1vF",
        "5bLSBYNr8E1iE1TKuQUHAzwba8kAkSLPhdFrj9B3Phwi",
        "WHFQ6gFhfr6gHpmL2j1pStuVVf3yNkhj3WM1LnquDJM",
        "3NY8rocq57NtAwfuj4LJRYHHtrn4rYSEShghwt2JdVMV",
        "E8jcgWvrvV7rwYHJThwfiBeQ8VAH4FgNEEMG9aAuCMAq",
        "3p9ZxnrSFTkXVrT3KnYg2tT6asnysDApEFB5DRkdeAhB",
        "HjVXWbVN97uoVXBzXF83BhPnmsWn57huoMzUD93YmN2B",
        "CiuCKys4LSQdfFWWkfcGnpvfPvBxGMRdR4upYz6jheZz",
        "9pxPKe3aLWTbrUZWiHJJumnzFmSuRuR8dgtJQPsU
… [truncated, 39282 chars total]
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getSupply","params":[{"commitment":"processed"}]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getSupply","params":[{"commitment":"processed"}]}'
```

### DIFF — simulateTransaction (transfer that must fail)

both fail, differently — Solieum err "InsufficientFundsForFee" with 0 log lines · devnet err {"InstructionError":[0,{"Custom":1}]} with 3 log lines. Error-matching code written against Solana logs/codes will misread Solieum failures

Unsigned SystemProgram.transfer of 10000000000 lamports from US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx (fixed test account, no key exists in this tool). Simulated only — never sent.

Request (identical for both endpoints):

```json
{"jsonrpc":"2.0","id":1,"method":"simulateTransaction","params":["AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgIAAQwCAAAAAOQLVAIAAAA=",{"encoding":"base64","sigVerify":false,"replaceRecentBlockhash":true,"commitment":"processed"}]}
```

Solieum answer:

```json
{
  "result": {
    "context": {
      "apiVersion": "1.18.26",
      "slot": 1143
    },
    "value": {
      "accounts": null,
      "err": "InsufficientFundsForFee",
      "innerInstructions": null,
      "logs": [],
      "returnData": null,
      "unitsConsumed": null
    }
  }
}
```

Solana devnet answer:

```json
{
  "result": {
    "context": {
      "apiVersion": "4.5.0",
      "slot": 536646278
    },
    "value": {
      "accounts": null,
      "err": {
        "InstructionError": [
          0,
          {
            "Custom": 1
          }
        ]
      },
      "fee": 5000,
      "innerInstructions": null,
      "loadedAccountsDataSize": 142,
      "loadedAddresses": {
        "readonly": [],
        "writable": []
      },
      "logs": [
        "Program 11111111111111111111111111111111 invoke [1]",
        "Transfer: insufficient lamports 334797157, need 10000000000",
        "Program 11111111111111111111111111111111 failed: custom program error: 0x1"
      ],
      "postBalances": [
        334797157,
        0,
        1
      ],
      "postTokenBalances": [],
      "preBalances": [
        334802157,
        0,
        1
      ],
      "preTokenBalances": [],
      "replacementBlockhash": {
        "blockhash": "4PR2fL1uSZcQVUP3S3Y78ziR73ndh584sCsDvR4RwHdX",
        "lastValidBlockHeight": 523604584
      },
      "returnData": null,
      "unitsConsumed": 150
    }
  }
}
```

Reproduce:

```bash
curl -s https://rpc.testnet.solieum.com/solana -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"simulateTransaction","params":["AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgIAAQwCAAAAAOQLVAIAAAA=",{"encoding":"base64","sigVerify":false,"replaceRecentBlockhash":true,"commitment":"processed"}]}'
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"simulateTransaction","params":["AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgIAAQwCAAAAAOQLVAIAAAA=",{"encoding":"base64","sigVerify":false,"replaceRecentBlockhash":true,"commitment":"processed"}]}'
```

## Passing probes

- PASS getHealth — both "ok"
- PASS getLatestBlockhash — both return blockhash + lastValidBlockHeight (Solieum 1293, devnet 523604457)
- PASS getBalance (System Program) — both numeric (Solieum 0 lamports · devnet 1 lamports for the System Program account)
- PASS getSignatureStatuses (unknown sig) — both [null] for an unknown signature

Read-only tool: nothing was signed or sent; the failing transfer was
only simulated (`sigVerify:false`, zero signature, no key exists).
