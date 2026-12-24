import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose, finalityStage, stageVerdict, formatUnits, humanDuration, isAddress, isSignature } from "../lib.mjs";

test("finality stages respect settlement heads", () => {
  assert.equal(finalityStage(100, 1143, 1129), "finalized");
  assert.equal(finalityStage(1129, 1143, 1129), "finalized");
  assert.equal(finalityStage(1130, 1143, 1129), "confirmed");
  assert.equal(finalityStage(1143, 1143, 1129), "confirmed");
  assert.equal(finalityStage(1144, 1143, 1129), "processed");
  assert.equal(finalityStage(null, 1143, 1129), "unknown");
});

test("only finalized is safe to credit", () => {
  assert.equal(stageVerdict("finalized").safeToCredit, true);
  for (const s of ["confirmed", "processed", "unknown"]) assert.equal(stageVerdict(s).safeToCredit, false);
});

test("formatUnits and humanDuration", () => {
  assert.equal(formatUnits(1500000000n), "1.5");
  assert.equal(formatUnits(5000), "0.000005");
  assert.equal(formatUnits(0), "0");
  assert.equal(humanDuration(172800), "2d 0h");
  assert.equal(humanDuration(119862), "1d 9h");
  assert.equal(humanDuration(90), "1m 30s");
});

test("address and signature validation", () => {
  assert.equal(isAddress("81XeniBUQrEP6PuQGg2n2m56CoraWr6NyN5vZ3HBQ3Gk"), true);
  assert.equal(isAddress("not an address"), false);
  assert.equal(isSignature("3MMmoY2EdBw5DrbwK7YqoP9mCw6sj9Z83GpaiQBuGUHMAgH7YbLYSoU7ZdGXtSH9diBajRvKX3u5SfYJVRHDRWGF"), true);
  assert.equal(isSignature("81XeniBUQrEP6PuQGg2n2m56CoraWr6NyN5vZ3HBQ3Gk"), false);
});

const healthy = {
  health: { value: "ok", ms: 120 },
  chainInfo: { value: { chainId: 6666, network: "solieum-testnet-delta", slot: 1143, blocks: 1144, flatFee: 5000, blockTimeMs: 100, sequencer: "B917Jg6thX2DfbGWraqMHc6ntJiiuFhgRre5GBeq9dLT", sequencerMatchesGenesis: true } },
  settlement: { value: { settling: true, verifiable: true, mode: "rpc", settlement_program: "GvJQukBfRcBfssPRewj8VrfJCPMFEpTzZabgJ5taeiGm", head_number: 1143, finalized_head: 1129, window_secs: 172800, unfinalized: 14, max_unfinalized: 2700, alarms: { raised: false }, disputes: [], disputes_enforceable: true, payer_status: { lamports: 5000000000, blocksOfRunway: 900, alarm: null }, da_poster_is_payer: true, finalizerNote: "root 1130 finalizable in 119862 s (about 33 h)" } },
  stats: { value: { finalization: { nextRoot: 1130, secondsRemaining: 119862, windowSecs: 172800 } } },
  faucet: { value: { drip: "0.1", ticker: "SOL", budgetLeftToday: "1.499975" } },
  explorer: { status: 200, ms: 300 },
  blockhash: { value: "5dPpzdE9tzTKZRXRkLEWezYDbchXdkd15bG2oCxTXH2U", lastValidBlockHeight: 1293 },
};

test("healthy chain diagnoses PASS", () => {
  const { summary } = diagnose(healthy);
  assert.equal(summary.verdict, "PASS");
  assert.equal(summary.fail, 0);
});

test("raised alarm and near-cap unfinalized are caught", () => {
  const bad = structuredClone(healthy);
  bad.settlement.value.alarms.raised = true;
  bad.settlement.value.unfinalized = 2600;
  const { checks, summary } = diagnose(bad);
  assert.equal(summary.verdict, "FAIL");
  assert.equal(checks.find((c) => c.id === "alarms").status, "fail");
  assert.equal(checks.find((c) => c.id === "unfinalized").status, "fail");
});

test("failed probes are FAIL, never guessed", () => {
  const { checks, summary } = diagnose({ health: { error: "timeout" }, chainInfo: { error: "timeout" } });
  assert.equal(summary.verdict, "FAIL");
  assert.ok(checks.every((c) => c.status === "fail"));
});

test("empty faucet budget warns, wrong chain fails", () => {
  const p = structuredClone(healthy);
  p.faucet.value.budgetLeftToday = "0";
  p.chainInfo.value.chainId = 1111;
  const { checks } = diagnose(p);
  assert.equal(checks.find((c) => c.id === "faucet").status, "warn");
  assert.equal(checks.find((c) => c.id === "chain").status, "fail");
});

// --- diff vs Solana devnet -------------------------------------------------
import {
  buildFailingTransfer, b58encode, diffProbes, compareProbe, diffSummary, renderReproReport,
} from "../lib.mjs";

const spec = (id) => diffProbes().find((s) => s.id === id);
const ok = (result, ms = 100) => ({ result, httpStatus: 200, ms });
const rpcErr = (code, message) => ({ rpcError: { code, message }, httpStatus: 403, ms: 100 });

test("failing transfer is a well-formed unsigned legacy tx", () => {
  const t = buildFailingTransfer();
  const raw = Buffer.from(t.base64, "base64");
  assert.equal(raw[0], 1); // one signature slot
  assert.ok(raw.subarray(1, 65).every((b) => b === 0)); // zero signature, no key
  assert.deepEqual([...raw.subarray(65, 68)], [1, 0, 1]); // header
  assert.equal(t.lamports, 10_000_000_000);
  assert.ok(isAddress(t.from) && isAddress(t.to));
  assert.equal(b58encode(new Uint8Array(32)), "11111111111111111111111111111111");
});

test("diff: identical health passes, version drift is a DIFF", () => {
  assert.equal(compareProbe(spec("health"), ok("ok"), ok("ok")).status, "pass");
  const v = compareProbe(spec("version"),
    ok({ "solana-core": "1.18.26", "solieum-node": "0.1.0" }),
    ok({ "solana-core": "4.5.0", "feature-set": 1114245175 }));
  assert.equal(v.status, "diff");
  assert.match(v.detail, /1\.18\.26/);
});

test("diff: method not forwarded is DIFF, unreachable endpoint is FAIL", () => {
  const m = compareProbe(spec("epoch"),
    rpcErr(-32601, "method not available through this endpoint: getEpochInfo"),
    ok({ epoch: 1242 }));
  assert.equal(m.status, "diff");
  const f = compareProbe(spec("health"),
    { transportError: "fetch failed", ms: 5 }, ok("ok"));
  assert.equal(f.status, "fail");
});

test("diff: rent and native-program account differences are caught", () => {
  assert.equal(compareProbe(spec("rent"), ok(890880), ok(329600)).status, "diff");
  assert.equal(compareProbe(spec("rent"), ok(890880), ok(890880)).status, "pass");
  const a = compareProbe(spec("account-info"),
    ok({ context: { slot: 1 }, value: null }),
    ok({ context: { slot: 2 }, value: { executable: true, lamports: 1 } }));
  assert.equal(a.status, "diff");
});

test("diff: simulation failure semantics compared, not just success/failure", () => {
  const sol = ok({ value: { err: "InsufficientFundsForFee", logs: [] } });
  const dev = ok({ value: { err: { InstructionError: [0, { Custom: 1 }] }, logs: ["Program 111 invoke [1]"] } });
  const r = compareProbe(spec("simulate-fail"), sol, dev);
  assert.equal(r.status, "diff");
  assert.match(r.detail, /InsufficientFundsForFee/);
  const same = compareProbe(spec("simulate-fail"), dev, structuredClone(dev));
  assert.equal(same.status, "pass");
  const scary = compareProbe(spec("simulate-fail"),
    ok({ value: { err: null, logs: [] } }), dev);
  assert.equal(scary.status, "diff");
  assert.match(scary.detail, /SUCCEEDED in Solieum simulation/);
});

test("diff: slot that does not advance while devnet does is a DIFF", () => {
  const still = compareProbe(spec("slot"), ok(1143), ok(536645211),
    { slotSecond: { solieum: 1143, devnet: 536645240, windowSecs: 12 } });
  assert.equal(still.status, "diff");
  const moving = compareProbe(spec("slot"), ok(1143), ok(536645211),
    { slotSecond: { solieum: 1200, devnet: 536645240, windowSecs: 12 } });
  assert.equal(moving.status, "pass");
});

test("repro report carries request, both answers and curl for findings", () => {
  const rows = [
    compareProbe(spec("health"), ok("ok"), ok("ok")),
    compareProbe(spec("rent"), ok(890880), ok(329600)),
  ];
  const summary = diffSummary(rows);
  assert.deepEqual(
    { pass: summary.pass, diff: summary.diff, fail: summary.fail, verdict: summary.verdict },
    { pass: 1, diff: 1, fail: 0, verdict: "DIFF" });
  const md = renderReproReport({
    generatedAt: "2026-12-24T16:30:00.000Z",
    solieumRpc: "https://rpc.testnet.solieum.com/solana",
    devnetRpc: "https://api.devnet.solana.com",
    rows, summary,
  });
  assert.match(md, /DIFF — getMinimumBalanceForRentExemption/);
  assert.match(md, /890880/);
  assert.match(md, /329600/);
  assert.match(md, /curl -s https:\/\/rpc\.testnet\.solieum\.com\/solana/);
  assert.match(md, /curl -s https:\/\/api\.devnet\.solana\.com/);
  assert.match(md, /PASS getHealth/);
});
