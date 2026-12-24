// solieum-doctor core logic — pure functions, unit-tested, no I/O here.

export const DEFAULTS = {
  walletRpc: "https://rpc.testnet.solieum.com/solana",
  nodeRpc: "https://rpc.testnet.solieum.com/",
  explorer: "https://explorer.testnet.solieum.com",
  faucetConfig: "https://faucet.solieum.com/testnet/config",
  chainId: 6666,
  ticker: "SOL",
};

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function b58decodeLen(s) {
  s = String(s ?? "").trim();
  if (!s) return -1;
  let n = 0n;
  for (const c of s) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) return -1;
    n = n * 58n + BigInt(i);
  }
  let bytes = 0;
  while (n > 0n) { bytes++; n >>= 8n; }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return zeros + bytes;
}
export const isAddress = (s) => b58decodeLen(s) === 32;
export const isSignature = (s) => b58decodeLen(s) === 64;

export function formatUnits(lamports, decimals = 9) {
  const v = BigInt(lamports);
  const neg = v < 0n, a = neg ? -v : v, base = 10n ** BigInt(decimals);
  const frac = (a % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + (a / base).toString() + (frac ? "." + frac : "");
}

export function humanDuration(secs) {
  if (!Number.isFinite(secs) || secs < 0) return "unknown";
  const s = Math.round(secs);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

/**
 * Finality stage of an L2 block vs settlement heads.
 * processed = sequencer's word (revocable); confirmed = root committed on
 * Solana (challengeable); finalized = challenge window passed (irreversible).
 */
export function finalityStage(txSlot, confirmedHead, finalizedHead) {
  if (!Number.isFinite(txSlot)) return "unknown";
  if (Number.isFinite(finalizedHead) && txSlot <= finalizedHead) return "finalized";
  if (Number.isFinite(confirmedHead) && txSlot <= confirmedHead) return "confirmed";
  return "processed";
}

export function stageVerdict(stage) {
  switch (stage) {
    case "finalized": return { level: "SAFE", safeToCredit: true, text: "Finalized on Solana — challenge window passed, irreversible." };
    case "confirmed": return { level: "CAUTION", safeToCredit: false, text: "Root committed on Solana but still challengeable. Do not release irreversible value yet." };
    case "processed": return { level: "WAIT", safeToCredit: false, text: "Processed is only the sequencer's word — fast but revocable. Do not credit on this alone." };
    default: return { level: "UNKNOWN", safeToCredit: false, text: "Stage could not be read. Treat as not final." };
  }
}

const check = (id, status, label, detail) => ({ id, status, label, detail });

/**
 * Turn raw probe results into a diagnosis. Each input may be null (probe
 * failed) — a failed probe is a FAIL check with the error, never a guess.
 * probes: { health:{value,ms}|{error}, chainInfo, settlement, stats,
 *           faucet, explorer:{status,ms}|{error}, blockhash }
 */
export function diagnose(p) {
  const checks = [];

  if (p.health?.error) checks.push(check("wallet-rpc", "fail", "Wallet RPC getHealth", p.health.error));
  else if (p.health) checks.push(check("wallet-rpc", p.health.value === "ok" ? "pass" : "warn",
    "Wallet RPC getHealth", `${JSON.stringify(p.health.value)} in ${p.health.ms} ms`));

  const ci = p.chainInfo?.value;
  if (p.chainInfo?.error) checks.push(check("chain", "fail", "Node RPC getChainInfo", p.chainInfo.error));
  else if (ci) {
    checks.push(check("chain", ci.chainId === DEFAULTS.chainId ? "pass" : "fail",
      `Chain ${ci.network ?? "?"} (id ${ci.chainId})`,
      `slot ${ci.slot}, blocks ${ci.blocks}, flat fee ${ci.flatFee} lamports, block time ${ci.blockTimeMs} ms`));
    checks.push(check("sequencer", ci.sequencerMatchesGenesis ? "pass" : "fail",
      "Sequencer matches genesis", ci.sequencer ?? "unknown"));
  }

  const st = p.settlement?.value;
  if (p.settlement?.error) checks.push(check("settlement", "fail", "Settlement getSettlement", p.settlement.error));
  else if (st) {
    checks.push(check("settling", st.settling && st.verifiable ? "pass" : "warn",
      "Settling to Solana devnet", `mode ${st.mode}, verifiable ${st.verifiable}, program ${st.settlement_program}`));
    const lag = Number.isFinite(st.head_number) && Number.isFinite(st.finalized_head)
      ? st.head_number - st.finalized_head : null;
    checks.push(check("finality-heads", lag === null ? "warn" : "pass",
      "Finality heads",
      `confirmed head ${st.head_number}, finalized head ${st.finalized_head}` +
      (lag === null ? "" : ` (${lag} blocks inside the ${humanDuration(st.window_secs)} challenge window)`)));
    if (Number.isFinite(st.unfinalized) && Number.isFinite(st.max_unfinalized) && st.max_unfinalized > 0) {
      const pct = Math.round((st.unfinalized / st.max_unfinalized) * 100);
      checks.push(check("unfinalized", pct >= 90 ? "fail" : pct >= 70 ? "warn" : "pass",
        "Unfinalized roots vs cap", `${st.unfinalized} / ${st.max_unfinalized} (${pct}%) — at the cap the program refuses new roots`));
    }
    checks.push(check("alarms", st.alarms?.raised ? "fail" : "pass", "Node alarms",
      st.alarms?.raised ? JSON.stringify(st.alarms) : "none raised"));
    checks.push(check("disputes", (st.disputes?.length ?? 0) === 0 ? "pass" : "warn",
      "Open disputes", `${st.disputes?.length ?? 0} open, enforceable ${st.disputes_enforceable}`));
    if (st.payer_status) checks.push(check("payer", st.payer_status.alarm ? "warn" : "pass",
      "Settlement payer runway",
      `${formatUnits(st.payer_status.lamports ?? 0)} SOL, ~${st.payer_status.blocksOfRunway} blocks${st.payer_status.alarm ? " — " + st.payer_status.alarm : ""}`));
    if (st.da_poster_is_payer !== undefined) checks.push(check("da-poster", st.da_poster_is_payer ? "pass" : "warn",
      "DA poster is payer", String(st.da_poster_is_payer)));
    if (st.finalizerNote) checks.push(check("finalizer", "pass", "Next finalization", st.finalizerNote));
  }

  if (p.stats?.error) checks.push(check("stats", "warn", "Node stats getStats", p.stats.error));
  const fin = p.stats?.value?.finalization;
  if (fin) checks.push(check("finalization-countdown", "pass", "Finalization countdown",
    `root ${fin.nextRoot} in ${humanDuration(fin.secondsRemaining)} (window ${humanDuration(fin.windowSecs)})`));

  if (p.faucet?.error) checks.push(check("faucet", "warn", "Faucet", p.faucet.error));
  else if (p.faucet?.value) {
    const f = p.faucet.value;
    const left = Number(f.budgetLeftToday);
    checks.push(check("faucet", left > 0 ? "pass" : "warn", "Faucet",
      `drip ${f.drip} ${f.ticker}/address/day, budget left today ${f.budgetLeftToday} ${f.ticker}`));
  }

  if (p.explorer?.error) checks.push(check("explorer", "warn", "Explorer", p.explorer.error));
  else if (p.explorer) checks.push(check("explorer", p.explorer.status === 200 ? "pass" : "warn",
    "Explorer", `HTTP ${p.explorer.status} in ${p.explorer.ms} ms`));

  if (p.blockhash?.error) checks.push(check("blockhash", "fail", "Latest blockhash", p.blockhash.error));
  else if (p.blockhash?.value) checks.push(check("blockhash", "pass", "Latest blockhash",
    `${p.blockhash.value} (last valid height ${p.blockhash.lastValidBlockHeight ?? "?"})`));

  const summary = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    fail: checks.filter((c) => c.status === "fail").length,
  };
  summary.verdict = summary.fail > 0 ? "FAIL" : summary.warn > 0 ? "WARN" : "PASS";
  return { checks, summary };
}
