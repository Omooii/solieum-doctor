// solieum-doctor core logic — pure functions, unit-tested, no I/O here.

export const DEFAULTS = {
  walletRpc: "https://rpc.testnet.solieum.com/solana",
  nodeRpc: "https://rpc.testnet.solieum.com/",
  devnetRpc: "https://api.devnet.solana.com",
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

// ---------------------------------------------------------------------------
// Solieum vs Solana devnet diff.
//
// Same JSON-RPC request, both endpoints, live. A row is:
//   PASS  both answered with the same shape/semantics (values that cannot
//         match across chains — slot, blockhash — are noted, not compared)
//   DIFF  both answered, but behaviour differs in a way a migrating
//         developer would trip over (missing method, different rent,
//         different simulation error, ...)
//   FAIL  an endpoint could not be reached / did not answer JSON-RPC at all
// A JSON-RPC error object is an answer, not a transport failure: Solieum's
// "method not available through this endpoint" is a DIFF, not a FAIL.

export function b58encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) { s = ALPHABET[Number(n % 58n)] + s; n /= 58n; }
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  return "1".repeat(zeros) + s;
}

const compactU16 = (n) => {
  const out = [];
  do { let b = n & 0x7f; n >>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return out;
};

/**
 * A legacy SystemProgram.transfer of 10 SOL from a fixed, effectively
 * unfunded account — built byte-by-byte, never signed (zero signature),
 * only ever sent to simulateTransaction with sigVerify:false and
 * replaceRecentBlockhash:true, so the identical bytes run on both chains.
 * It is designed to fail; HOW it fails is the comparison.
 */
export function buildFailingTransfer(lamports = 10_000_000_000) {
  const from = new Uint8Array(32).fill(7);
  const to = new Uint8Array(32).fill(8);
  const system = new Uint8Array(32);
  const data = new Uint8Array(12);
  new DataView(data.buffer).setUint32(0, 2, true); // Transfer
  new DataView(data.buffer).setBigUint64(4, BigInt(lamports), true);
  const message = [
    1, 0, 1, // header: 1 signer, 0 readonly-signed, 1 readonly-unsigned
    ...compactU16(3), ...from, ...to, ...system,
    ...new Uint8Array(32), // recent blockhash placeholder (replaced)
    ...compactU16(1), 2, ...compactU16(2), 0, 1, ...compactU16(data.length), ...data,
  ];
  const tx = new Uint8Array([...compactU16(1), ...new Uint8Array(64), ...message]);
  return {
    base64: Buffer.from(tx).toString("base64"),
    from: b58encode(from), to: b58encode(to), lamports,
  };
}

const SYSTEM = "11111111111111111111111111111111";
const UNKNOWN_SIG = "3MMmoY2EdBw5DrbwK7YqoP9mCw6sj9Z83GpaiQBuGUHMAgH7YbLYSoU7ZdGXtSH9diBajRvKX3u5SfYJVRHDRWGF";

/** The probe set: identical requests for both endpoints. */
export function diffProbes() {
  const failing = buildFailingTransfer();
  return [
    { id: "health", kind: "health", label: "getHealth", method: "getHealth", params: [] },
    { id: "version", kind: "version", label: "getVersion", method: "getVersion", params: [] },
    { id: "slot", kind: "slot", label: "getSlot + progression", method: "getSlot", params: [{ commitment: "processed" }] },
    { id: "blockhash", kind: "blockhash", label: "getLatestBlockhash", method: "getLatestBlockhash", params: [{ commitment: "processed" }] },
    { id: "balance", kind: "balance", label: "getBalance (System Program)", method: "getBalance", params: [SYSTEM, { commitment: "processed" }] },
    { id: "rent", kind: "rent", label: "getMinimumBalanceForRentExemption(0)", method: "getMinimumBalanceForRentExemption", params: [0] },
    { id: "account-info", kind: "accountInfo", label: "getAccountInfo (System Program)", method: "getAccountInfo", params: [SYSTEM, { commitment: "processed" }] },
    { id: "epoch", kind: "methodSurface", label: "getEpochInfo", method: "getEpochInfo", params: [{ commitment: "processed" }] },
    { id: "supply", kind: "methodSurface", label: "getSupply", method: "getSupply", params: [{ commitment: "processed" }] },
    { id: "simulate-fail", kind: "simulate", label: "simulateTransaction (transfer that must fail)",
      method: "simulateTransaction",
      params: [failing.base64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }],
      note: `Unsigned SystemProgram.transfer of ${failing.lamports} lamports from ${failing.from} (fixed test account, no key exists in this tool). Simulated only — never sent.` },
    { id: "sig-status", kind: "sigStatus", label: "getSignatureStatuses (unknown sig)", method: "getSignatureStatuses", params: [[UNKNOWN_SIG]] },
  ];
}

const unwrap = (r) => (r && typeof r === "object" && "value" in r ? r.value : r);
const errText = (e) => (e ? `${e.code ?? "?"}: ${e.message ?? JSON.stringify(e)}` : null);

/**
 * Classify one probe. sol/dev are raw answers:
 *   { result, ms, httpStatus } | { rpcError:{code,message}, ms, httpStatus }
 *   | { transportError, ms }
 * extra.slotSecond = { solieum, devnet, windowSecs } for the slot row.
 */
export function compareProbe(spec, sol, dev, extra = {}) {
  const row = {
    id: spec.id, label: spec.label, method: spec.method, params: spec.params,
    note: spec.note ?? null,
    solieum: sol, devnet: dev,
  };
  const done = (status, detail) => ({ ...row, status, detail });

  if (sol.transportError || dev.transportError) {
    const who = [sol.transportError && `Solieum: ${sol.transportError}`,
                 dev.transportError && `devnet: ${dev.transportError}`].filter(Boolean).join("; ");
    return done("fail", `endpoint unreachable — ${who}`);
  }
  if (sol.rpcError || dev.rpcError) {
    if (sol.rpcError && dev.rpcError &&
        sol.rpcError.code === dev.rpcError.code) {
      return done("pass", `both refuse identically (${errText(sol.rpcError)})`);
    }
    return done("diff",
      `Solieum ${sol.rpcError ? "errors " + errText(sol.rpcError) : "answers OK"} · ` +
      `devnet ${dev.rpcError ? "errors " + errText(dev.rpcError) : "answers OK"}`);
  }

  const s = sol.result, d = dev.result;
  switch (spec.kind) {
    case "health":
      return s === d
        ? done("pass", `both ${JSON.stringify(s)}`)
        : done("diff", `Solieum ${JSON.stringify(s)} · devnet ${JSON.stringify(d)}`);
    case "version": {
      const sKeys = Object.keys(s ?? {}).sort(), dKeys = Object.keys(d ?? {}).sort();
      const same = s?.["solana-core"] === d?.["solana-core"] && sKeys.join() === dKeys.join();
      return same
        ? done("pass", `solana-core ${s["solana-core"]} on both`)
        : done("diff",
            `Solieum solana-core ${s?.["solana-core"] ?? "?"} keys [${sKeys.join(", ")}] · ` +
            `devnet solana-core ${d?.["solana-core"] ?? "?"} keys [${dKeys.join(", ")}] — pin SDK/feature assumptions accordingly`);
    }
    case "slot": {
      let detail = `Solieum slot ${s} · devnet slot ${d} (values not comparable across chains)`;
      const w = extra.slotSecond;
      if (w && Number.isFinite(w.solieum) && Number.isFinite(w.devnet)) {
        const sd = w.solieum - s, dd = w.devnet - d;
        detail += `; over ${w.windowSecs}s Solieum +${sd}, devnet +${dd}`;
        if (sd === 0 && dd > 0) {
          return done("diff", detail +
            " — Solieum slot did not advance in the window (idle / block-on-demand? code that polls slot progress will stall)");
        }
      }
      return done("pass", detail);
    }
    case "blockhash": {
      const sv = unwrap(s), dv = unwrap(d);
      const ok = typeof sv?.blockhash === "string" && typeof dv?.blockhash === "string";
      return ok
        ? done("pass", `both return blockhash + lastValidBlockHeight (Solieum ${sv.lastValidBlockHeight}, devnet ${dv.lastValidBlockHeight})`)
        : done("diff", `shape differs — Solieum ${JSON.stringify(sv)} · devnet ${JSON.stringify(dv)}`);
    }
    case "balance": {
      const sv = unwrap(s), dv = unwrap(d);
      return typeof sv === "number" && typeof dv === "number"
        ? done("pass", `both numeric (Solieum ${sv} lamports · devnet ${dv} lamports for the System Program account)`)
        : done("diff", `Solieum ${JSON.stringify(sv)} · devnet ${JSON.stringify(dv)}`);
    }
    case "rent":
      return s === d
        ? done("pass", `both ${s} lamports for 0 bytes`)
        : done("diff",
            `Solieum ${s} lamports · devnet ${d} lamports for a 0-byte account — ` +
            `hardcoded rent-exemption amounts from Solana will be wrong on Solieum; always query this method`);
    case "accountInfo": {
      const sv = unwrap(s), dv = unwrap(d);
      if ((sv === null) === (dv === null)) {
        return done("pass", sv === null ? "both null" : "both return the account");
      }
      return done("diff",
        `Solieum returns ${sv === null ? "null" : "an account"} · devnet returns ${dv === null ? "null" : "an account"} ` +
        `for the System Program — existence checks on native programs behave differently`);
    }
    case "simulate": {
      const sv = unwrap(s), dv = unwrap(d);
      const sErr = JSON.stringify(sv?.err ?? null), dErr = JSON.stringify(dv?.err ?? null);
      const sLogs = sv?.logs?.length ?? 0, dLogs = dv?.logs?.length ?? 0;
      if (sv?.err == null || dv?.err == null) {
        return done("diff",
          `a transfer that must fail ${sv?.err == null ? "SUCCEEDED in Solieum simulation" : "failed on Solieum"} · ` +
          `${dv?.err == null ? "SUCCEEDED in devnet simulation" : "failed on devnet"} — do not trust simulation alone`);
      }
      return sErr === dErr && (sLogs > 0) === (dLogs > 0)
        ? done("pass", `both fail identically: err ${sErr}, logs ${sLogs}/${dLogs} lines`)
        : done("diff",
            `both fail, differently — Solieum err ${sErr} with ${sLogs} log lines · ` +
            `devnet err ${dErr} with ${dLogs} log lines. Error-matching code written against Solana logs/codes will misread Solieum failures`);
    }
    case "sigStatus": {
      const sv = unwrap(s), dv = unwrap(d);
      return JSON.stringify(sv) === JSON.stringify(dv)
        ? done("pass", `both ${JSON.stringify(sv)} for an unknown signature`)
        : done("diff", `Solieum ${JSON.stringify(sv)} · devnet ${JSON.stringify(dv)}`);
    }
    default: // methodSurface and anything else: both answered OK
      return done("pass", "both answer OK");
  }
}

export function diffSummary(rows) {
  const summary = {
    pass: rows.filter((r) => r.status === "pass").length,
    diff: rows.filter((r) => r.status === "diff").length,
    fail: rows.filter((r) => r.status === "fail").length,
  };
  summary.verdict = summary.fail > 0 ? "FAIL" : summary.diff > 0 ? "DIFF" : "PASS";
  return summary;
}

const clip = (text, max = 2400) =>
  text.length > max ? text.slice(0, max) + `\n… [truncated, ${text.length} chars total]` : text;
const answerJson = (a) => clip(JSON.stringify(
  a.transportError ? { transportError: a.transportError }
    : a.rpcError ? { error: a.rpcError, httpStatus: a.httpStatus }
    : { result: a.result }, null, 2));

/**
 * Founder-ready repro report: every DIFF/FAIL row gets the exact request,
 * both raw answers, and copy-paste curl reproduction for both endpoints.
 */
export function renderReproReport({ generatedAt, solieumRpc, devnetRpc, rows, summary }) {
  const icon = { pass: "PASS", diff: "DIFF", fail: "FAIL" };
  const lines = [
    "# solieum-doctor repro report — Solieum testnet delta vs Solana devnet",
    "",
    `Generated ${generatedAt} by \`solieum-doctor diff\` (live requests, no mocks).`,
    "",
    `- Solieum: \`${solieumRpc}\` (chain 6666)`,
    `- Solana devnet: \`${devnetRpc}\``,
    `- Verdict: **${summary.verdict}** — ${summary.pass} pass, ${summary.diff} diff, ${summary.fail} fail`,
    "",
    "Latency note: timings are measured from the machine running this tool",
    "(network path included) — they compare reachability, not chain speed.",
    "",
    "| Status | Probe | Solieum | Devnet | Detail |",
    "|---|---|---|---|---|",
    ...rows.map((r) =>
      `| ${icon[r.status]} | ${r.label} | ${r.solieum.ms} ms | ${r.devnet.ms} ms | ${r.detail.replaceAll("|", "\\|")} |`),
    "",
  ];
  const findings = rows.filter((r) => r.status !== "pass");
  if (!findings.length) {
    lines.push("No differences found in this run.", "");
  } else {
    lines.push("## Findings (reproduce each one yourself)", "");
    for (const r of findings) {
      const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: r.method, params: r.params });
      lines.push(
        `### ${icon[r.status]} — ${r.label}`,
        "",
        r.detail,
        ...(r.note ? ["", r.note] : []),
        "",
        "Request (identical for both endpoints):",
        "",
        "```json", clip(payload), "```",
        "",
        "Solieum answer:",
        "",
        "```json", answerJson(r.solieum), "```",
        "",
        "Solana devnet answer:",
        "",
        "```json", answerJson(r.devnet), "```",
        "",
        "Reproduce:",
        "",
        "```bash",
        `curl -s ${solieumRpc} -H 'content-type: application/json' -d '${payload}'`,
        `curl -s ${devnetRpc} -H 'content-type: application/json' -d '${payload}'`,
        "```",
        "",
      );
    }
  }
  lines.push(
    "## Passing probes",
    "",
    ...rows.filter((r) => r.status === "pass").map((r) => `- PASS ${r.label} — ${r.detail}`),
    "",
    "Read-only tool: nothing was signed or sent; the failing transfer was",
    "only simulated (`sigVerify:false`, zero signature, no key exists).",
    "",
  );
  return lines.join("\n");
}
