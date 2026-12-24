#!/usr/bin/env node
// solieum-doctor — health + finality diagnosis for Solieum testnet delta.
// Zero dependencies, Node >= 18 (global fetch). Read-only: never signs,
// never sends a transaction, never touches a key.
import { DEFAULTS, diagnose, finalityStage, stageVerdict, formatUnits, isAddress, isSignature } from "./lib.mjs";

const args = process.argv.slice(2);
const jsonOut = args.includes("--json");
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const walletRpc = opt("--rpc", DEFAULTS.walletRpc);
const nodeRpc = opt("--node-rpc", walletRpc === DEFAULTS.walletRpc ? DEFAULTS.nodeRpc : walletRpc.replace(/\/solana\/?$/, "/"));
const timeoutMs = Number(opt("--timeout", "30000"));
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--rpc" && args[i - 1] !== "--node-rpc" && args[i - 1] !== "--timeout");
const command = positional[0] ?? "check";

async function rpc(url, method, params = []) {
  const t0 = Date.now();
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => null);
  if (!j) throw new Error(`HTTP ${r.status}, non-JSON answer`);
  if (j.error) throw new Error(j.error.message || `RPC error ${j.error.code}`);
  return { value: j.result, ms: Date.now() - t0 };
}
const probe = async (fn) => { try { return await fn(); } catch (e) { return { error: String(e.message || e) }; } };

async function cmdCheck() {
  const [health, chainInfo, settlement, stats, faucet, explorer, blockhash] = await Promise.all([
    probe(() => rpc(walletRpc, "getHealth")),
    probe(() => rpc(nodeRpc, "getChainInfo")),
    probe(() => rpc(nodeRpc, "getSettlement", [3])),
    probe(() => rpc(nodeRpc, "getStats")),
    probe(async () => {
      const t0 = Date.now();
      const r = await fetch(DEFAULTS.faucetConfig, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { value: await r.json(), ms: Date.now() - t0 };
    }),
    probe(async () => {
      const t0 = Date.now();
      const r = await fetch(DEFAULTS.explorer, { signal: AbortSignal.timeout(timeoutMs) });
      return { status: r.status, ms: Date.now() - t0 };
    }),
    probe(async () => {
      const { value, ms } = await rpc(walletRpc, "getLatestBlockhash", [{ commitment: "processed" }]);
      const v = value?.value ?? value; // /solana wraps in {value}, node shape is direct
      return { value: v?.blockhash, lastValidBlockHeight: v?.lastValidBlockHeight, ms };
    }),
  ]);
  const { checks, summary } = diagnose({ health, chainInfo, settlement, stats, faucet, explorer, blockhash });
  if (jsonOut) {
    console.log(JSON.stringify({ tool: "solieum-doctor", chain: "solieum-testnet-delta", checkedAt: new Date().toISOString(), summary, checks }, null, 2));
  } else {
    console.log(`solieum-doctor — Solieum testnet delta (chain ${DEFAULTS.chainId})\n`);
    for (const c of checks) console.log(`${c.status === "pass" ? "✓" : c.status === "warn" ? "⚠" : "✗"} ${c.label}\n    ${c.detail}`);
    console.log(`\nVerdict: ${summary.verdict}  (${summary.pass} pass, ${summary.warn} warn, ${summary.fail} fail)`);
    console.log("Reminder: processed != final. Only 'finalized' (48h challenge window passed) is Solana's word.");
  }
  process.exitCode = summary.fail > 0 ? 1 : 0;
}

async function cmdSig(sig) {
  if (!isSignature(sig)) { console.error("Not a base58 signature (64 bytes)."); process.exitCode = 2; return; }
  const [status, detail, settlement] = await Promise.all([
    probe(() => rpc(walletRpc, "getSignatureStatuses", [[sig]])),
    probe(() => rpc(nodeRpc, "getTransactionDetail", [sig])),
    probe(() => rpc(nodeRpc, "getSettlement", [1])),
  ]);
  const st = status.value?.value?.[0] ?? null;
  const slot = st?.slot ?? detail.value?.slot ?? detail.value?.block ?? null;
  const confirmedHead = settlement.value?.head_number ?? null;
  const finalizedHead = settlement.value?.finalized_head ?? null;
  const stage = st || detail.value ? finalityStage(slot, confirmedHead, finalizedHead) : "unknown";
  const verdict = stageVerdict(stage);
  const out = {
    signature: sig, found: Boolean(st || detail.value),
    nodeStatus: st?.confirmationStatus ?? detail.value?.status ?? null,
    err: st?.err ?? detail.value?.err ?? null,
    l2Block: slot, confirmedHead, finalizedHead,
    stage, verdict: verdict.level, safeToCredit: verdict.safeToCredit, meaning: verdict.text,
    explorerTx: `${DEFAULTS.explorer}/tx/${sig}`,
  };
  if (jsonOut) console.log(JSON.stringify(out, null, 2));
  else if (!out.found) console.log(`✗ Signature not found on Solieum testnet delta.\n  ${sig}`);
  else {
    console.log(`Signature ${sig}`);
    console.log(`  L2 block ${slot} · confirmed head ${confirmedHead} · finalized head ${finalizedHead}`);
    console.log(`  Stage: ${stage.toUpperCase()} — verdict ${verdict.level}, safe to credit: ${verdict.safeToCredit ? "YES" : "NO"}`);
    console.log(`  ${verdict.text}`);
    console.log(`  Explorer: ${out.explorerTx}`);
  }
  process.exitCode = out.found ? 0 : 2;
}

async function cmdBalance(addr) {
  if (!isAddress(addr)) { console.error("Not a base58 address (32 bytes)."); process.exitCode = 2; return; }
  const bal = await probe(() => rpc(walletRpc, "getBalance", [addr, { commitment: "processed" }]));
  if (bal.error) { console.error(`✗ getBalance failed: ${bal.error}`); process.exitCode = 1; return; }
  const lamports = bal.value?.value ?? bal.value;
  if (jsonOut) console.log(JSON.stringify({ address: addr, lamports: String(lamports), sol: formatUnits(lamports) }, null, 2));
  else console.log(`${addr}\n  ${formatUnits(lamports)} SOL (${lamports} lamports, processed commitment — sequencer's word)`);
}

const HELP = `solieum-doctor — health + finality diagnosis for Solieum testnet delta (chain 6666)

Usage:
  solieum-doctor [check] [--json]        Full diagnosis: RPC, chain, settlement,
                                         finality heads, alarms, payer, faucet, explorer
  solieum-doctor sig <signature>         How final is this transaction really?
                                         processed / confirmed / finalized + safe-to-credit
  solieum-doctor balance <address>       Balance (processed commitment)
  solieum-doctor help

Options:
  --json            Machine-readable output
  --rpc <url>       Wallet RPC (default ${DEFAULTS.walletRpc})
  --node-rpc <url>  Node RPC (default ${DEFAULTS.nodeRpc})
  --timeout <ms>    Per-request timeout (default 30000)

Read-only. Never signs, never sends, never asks for a key.
Exit codes: 0 ok, 1 a check failed, 2 usage / not found.`;

if (command === "check") await cmdCheck();
else if (command === "sig") await cmdSig(positional[1]);
else if (command === "balance") await cmdBalance(positional[1]);
else if (command === "help" || command === "--help" || command === "-h") console.log(HELP);
else { console.error(`Unknown command: ${command}\n\n${HELP}`); process.exitCode = 2; }
