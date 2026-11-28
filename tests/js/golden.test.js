"use strict";
// Replays recorded RPC responses through the JS port and requires the same report as the Python tool.
// No network: any RPC call that was not recorded fails the test.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const STC = require("../../docs/stc.js");
const { FixtureRpc } = require("./fixture_rpc.js");

const ROOT = path.join(__dirname, "..", "..");
const roundtrip = (x) => JSON.parse(JSON.stringify(x));

// Real recorded Solana RPC fixtures: the JS report must equal the Python report saved under examples/.
for (const name of ["usdc", "pyusd", "sol-pool"]) {
  test("recorded fixture " + name + ": JS report equals the Python report", async () => {
    const { rpc, meta } = FixtureRpc.named(name);
    const rep = await STC.checkToken(rpc, meta.mint, {
      rpcUrl: meta.rpc_url, lpMint: meta.lp_mint, raydiumPool: meta.raydium_pool, maxPages: meta.max_pages, now: new Date(meta.now)
    });
    const expected = JSON.parse(fs.readFileSync(path.join(ROOT, "examples", name + ".json"), "utf8"));
    assert.deepStrictEqual(roundtrip(rep), expected);
  });
}

// Synthetic scenarios recorded from the Python tool (scripts/make_js_golden.py).
const scenarios = JSON.parse(fs.readFileSync(path.join(__dirname, "golden", "scenarios.json"), "utf8"));
for (const sc of scenarios) {
  test("scenario " + sc.name, async () => {
    const rpc = new FixtureRpc(sc.calls);
    const run = () => STC.checkToken(rpc, sc.mint, {
      rpcUrl: sc.rpc_url, lpMint: sc.lp_mint, raydiumPool: sc.raydium_pool, maxPages: sc.max_pages, now: new Date(sc.now)
    });
    if (sc.error) {
      await assert.rejects(run, (e) => {
        assert.strictEqual(e.name, sc.error.type);
        assert.strictEqual(e.message, sc.error.message);
        return true;
      });
    } else {
      assert.deepStrictEqual(roundtrip(await run()), sc.report);
    }
  });
}

test("golden scenarios cover every flag id the Python tool can raise", () => {
  const src = fs.readFileSync(path.join(ROOT, "sol_token_check", "checks.py"), "utf8");
  const ids = new Set();
  for (const m of src.matchAll(/flag\(\s*"([A-Z0-9_]+)"/g)) ids.add(m[1]);
  for (const n of ["concentration", "metadata", "lp", "age"]) ids.add(n.toUpperCase() + "_NOT_CHECKED");
  const covered = new Set();
  for (const sc of scenarios) for (const f of (sc.report ? sc.report.flags : [])) covered.add(f.id);
  for (const f of ["usdc", "pyusd", "sol-pool"]) {
    for (const x of JSON.parse(fs.readFileSync(path.join(ROOT, "examples", f + ".json"), "utf8")).flags) covered.add(x.id);
  }
  const missing = [...ids].filter((i) => !covered.has(i)).sort();
  assert.deepStrictEqual(missing, []);
});
