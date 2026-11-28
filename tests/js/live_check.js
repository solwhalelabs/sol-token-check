#!/usr/bin/env node
"use strict";
// NOT part of the offline test suite: talks to a real RPC. Runs the page's JS logic (docs/stc.js) in node and prints the
// JSON report, for comparing with `python3 -m sol_token_check MINT --json` on the same RPC.
//   node tests/js/live_check.js MINT [--rpc URL] [--max-pages N] [--raydium-pool ADDR] [--lp-mint ADDR] [--origin ORIGIN]
// --origin sends an Origin header like a browser would (the official api.mainnet-beta.solana.com refuses those).
const STC = require("../../docs/stc.js");

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const mint = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== undefined && !String(args[args.indexOf(a) - 1]).startsWith("--")) || args[0];
const rpcUrl = opt("--rpc", process.env.SOL_RPC_URL || "https://api.mainnet-beta.solana.com");
const origin = opt("--origin", null);

(async () => {
  const rpc = new STC.Rpc(rpcUrl, { headers: origin ? { Origin: origin } : {}, retries: 4 });
  const report = await STC.checkToken(rpc, mint, {
    rpcUrl, maxPages: Number(opt("--max-pages", "5")), lpMint: opt("--lp-mint", null), raydiumPool: opt("--raydium-pool", null)
  });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.stderr.write("rpc calls: " + rpc.calls + "\n");
})().catch((e) => { console.error("error: " + e.message); process.exit(2); });
