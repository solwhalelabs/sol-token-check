"use strict";
// The browser RPC client: read-only methods only, https only, no credentials, honest errors. Uses a fake fetch: no network.
const test = require("node:test");
const assert = require("node:assert");
const STC = require("../../docs/stc.js");

const noSleep = () => Promise.resolve();
function resp(status, body, headers) {
  const h = new Map(Object.entries(headers || {}));
  return { ok: status >= 200 && status < 300, status, headers: { get: (k) => (h.has(k.toLowerCase()) ? h.get(k.toLowerCase()) : null) }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
}
function mk(fetchImpl, extra) { return new STC.Rpc("https://rpc.example/path?api=hiddenvalue", Object.assign({ fetch: fetchImpl, sleep: noSleep, minIntervalMs: 0, retries: 2 }, extra)); }

test("only the four read-only methods are accepted; anything else is refused before any request", async () => {
  let calls = 0;
  const rpc = mk(async () => { calls++; return resp(200, { jsonrpc: "2.0", id: 1, result: 1 }); });
  for (const m of ["sendTransaction", "simulateTransaction", "requestAirdrop", "signTransaction", "getBalance", "getTokenSupply"]) {
    await assert.rejects(() => rpc.call(m, []), /method not allowed/);
  }
  assert.strictEqual(calls, 0);
  assert.deepStrictEqual(STC.READ_METHODS.slice().sort(), ["getAccountInfo", "getMultipleAccounts", "getSignaturesForAddress", "getTokenLargestAccounts"]);
});

test("request is a plain JSON POST with no credentials, cookies or referrer", async () => {
  let seen;
  const rpc = mk(async (url, init) => { seen = { url, init }; return resp(200, { jsonrpc: "2.0", id: 1, result: { ok: true } }); });
  const r = await rpc.call("getAccountInfo", ["x", { encoding: "base64" }]);
  assert.deepStrictEqual(r, { ok: true });
  assert.strictEqual(seen.init.method, "POST");
  assert.strictEqual(seen.init.credentials, "omit");
  assert.strictEqual(seen.init.referrerPolicy, "no-referrer");
  assert.deepStrictEqual(Object.keys(seen.init.headers), ["Content-Type"]);
  assert.strictEqual(JSON.parse(seen.init.body).method, "getAccountInfo");
});

test("URL validation: https only (http only for localhost); host-only redaction", () => {
  assert.throws(() => new STC.Rpc("http://example.com"), /https/);
  assert.throws(() => new STC.Rpc("ftp://example.com"), /https/);
  assert.throws(() => new STC.Rpc("javascript:alert(1)"), /https/);
  assert.throws(() => new STC.Rpc("not a url"), /valid URL/);
  assert.doesNotThrow(() => new STC.Rpc("http://localhost:8899"));
  assert.doesNotThrow(() => new STC.Rpc("http://127.0.0.1:8899"));
  assert.strictEqual(STC.redactUrl("https://user:pw@rpc.example:8443/v2/KEY123?api-key=abc#frag"), "https://rpc.example");
});

test("default RPC is the keyless PublicNode endpoint", () => {
  assert.strictEqual(STC.DEFAULT_RPC_URL, "https://solana-rpc.publicnode.com");
  assert.strictEqual(new STC.Rpc().url, STC.DEFAULT_RPC_URL);
});

test("HTTP 429 with method limit 0 fails at once (no retry); other 429 retries then fails", async () => {
  let n = 0;
  await assert.rejects(() => mk(async () => { n++; return resp(429, { error: { message: "Too many requests" } }, { "x-ratelimit-method-limit": "0" }); }).call("getTokenLargestAccounts", ["m"]), /does not allow getTokenLargestAccounts on its current plan/);
  assert.strictEqual(n, 1);
  n = 0;
  await assert.rejects(() => mk(async () => { n++; return resp(429, "{}"); }).call("getAccountInfo", ["m"]), /HTTP 429/);
  assert.strictEqual(n, 3);
});

test("a 403 body from the RPC is surfaced as the reason (not hidden, not retried)", async () => {
  let n = 0;
  const rpc = mk(async () => { n++; return resp(403, { jsonrpc: "2.0", error: { code: -32602, message: "Request blocked" }, id: 1 }); });
  await assert.rejects(() => rpc.call("getTokenLargestAccounts", ["m"]), /HTTP 403 from RPC: Request blocked/);
  assert.strictEqual(n, 1);
});

test("JSON-RPC error objects and malformed bodies are errors, never empty results", async () => {
  await assert.rejects(() => mk(async () => resp(200, { jsonrpc: "2.0", id: 1, error: { code: -32005, message: "Node is behind" } })).call("getAccountInfo", ["m"]), /Node is behind/);
  await assert.rejects(() => mk(async () => resp(200, "<html>nope</html>")).call("getAccountInfo", ["m"]), /unexpected RPC response/);
  await assert.rejects(() => mk(async () => resp(200, "[]")).call("getAccountInfo", ["m"]), /unexpected RPC response/);
});

test("a network or CORS failure is reported as such, after bounded retries", async () => {
  let n = 0;
  await assert.rejects(() => mk(async () => { n++; throw new TypeError("Failed to fetch"); }).call("getAccountInfo", ["m"]), /network error or blocked by the browser/);
  assert.strictEqual(n, 3);
});

test("the API-key-looking part of the URL never reaches an error message or the report", async () => {
  const rpc = mk(async () => resp(500, "{}"));
  try { await rpc.call("getAccountInfo", ["m"]); assert.fail("should throw"); }
  catch (e) { assert.ok(!/hiddenvalue|api=/.test(e.message)); }
});

test("a refused holder listing becomes 'not checked' in the report, never a clean result", async () => {
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const mintAcct = { owner: STC.C.TOKEN_PROGRAM, lamports: 1, data: { parsed: { type: "mint", info: { decimals: 6, supply: "1000", isInitialized: true, mintAuthority: null, freezeAuthority: null } } } };
  const fake = async (url, init) => {
    const b = JSON.parse(init.body);
    if (b.method === "getAccountInfo" && b.params[0] === mint) return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: mintAcct } });
    if (b.method === "getAccountInfo") return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: null } });
    if (b.method === "getTokenLargestAccounts") return resp(403, { jsonrpc: "2.0", error: { code: -32602, message: "Request blocked" }, id: b.id });
    if (b.method === "getSignaturesForAddress") return resp(200, { jsonrpc: "2.0", id: b.id, result: [{ signature: "s", blockTime: 1700000000 }] });
    throw new Error("unexpected " + b.method);
  };
  const rep = await STC.checkToken(mk(fake), mint, { rpcUrl: "https://rpc.example/path?api=hiddenvalue", now: new Date("2026-11-28T12:00:00Z") });
  assert.strictEqual(rep.concentration.status, "error");
  assert.ok(rep.not_checked.some((n) => n.check === "concentration" && /Request blocked/.test(n.reason)));
  assert.ok(rep.flags.some((f) => f.id === "CONCENTRATION_NOT_CHECKED"));
  assert.ok(!rep.flags.some((f) => /^TOP/.test(f.id)));
  assert.strictEqual(rep.rpc_host, "https://rpc.example");
  assert.ok(!JSON.stringify(rep).includes("hiddenvalue"));
  assert.ok(!("score" in rep) && !("verdict" in rep) && !("rating" in rep));
});

test("an unexpected response shape during a check becomes 'not checked', not a crash or a clean result", async () => {
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const mintAcct = { owner: STC.C.TOKEN_PROGRAM, lamports: 1, data: { parsed: { type: "mint", info: { decimals: 6, supply: "1000", isInitialized: true } } } };
  const fake = async (url, init) => {
    const b = JSON.parse(init.body);
    if (b.method === "getAccountInfo" && b.params[0] === mint) return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: mintAcct } });
    if (b.method === "getAccountInfo") return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: { owner: STC.C.METAPLEX_PROGRAM, data: 7 } } });
    if (b.method === "getTokenLargestAccounts") return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: [{ address: "a", amount: "not-a-number" }] } });
    return resp(200, { jsonrpc: "2.0", id: b.id, result: [] });
  };
  const rep = await STC.checkToken(mk(fake), mint, { now: new Date("2026-11-28T12:00:00Z") });
  assert.strictEqual(rep.metadata.status, "error");
  assert.strictEqual(rep.concentration.status, "error");
  assert.ok(rep.flags.some((f) => f.id === "METADATA_NOT_CHECKED"));
  assert.ok(rep.flags.some((f) => f.id === "CONCENTRATION_NOT_CHECKED"));
});
