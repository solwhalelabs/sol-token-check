"use strict";
// audit-10: the result as a visitor reads it (app.js render with a tiny DOM): plain labels, the Top holders
// fallback, the capped age, the issuer note, no disclaimer banner, flag ids only inside the closed Technical details,
// the scroll to the result after a check, and the old result cleared when the address changes or a check fails.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");
const DOCS = path.join(__dirname, "..", "..", "docs"), ROOT = path.join(__dirname, "..", "..");
const ex = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, "examples", n + ".json"), "utf8"));

function mk(tag) {
  return { tagName: tag.toUpperCase(), children: [], className: "", hidden: false, value: "", disabled: false, listeners: {}, _t: "", id: "", tabIndex: 0, focused: false,
    get textContent() { return this._t + this.children.map((c) => c.textContent).join(" "); },
    set textContent(v) { this._t = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; }, setAttribute(k, v) { this["@" + k] = String(v); }, addEventListener(e, f) { (this.listeners[e] = this.listeners[e] || []).push(f); },
    focus() { this.focused = true; }, getBoundingClientRect() { return { top: 900, height: 64 }; } };
}
function load(stc, extra) {
  const ids = {}; ["out", "error", "status", "go", "rpc", "mint", "pool", "lpmint", "ex-usdc", "ex-ray"].forEach((i) => { ids[i] = mk(i === "out" ? "div" : "input"); ids[i].id = i; });
  const all = []; const find = (n, id) => (n.id === id ? n : n.children.map((c) => find(c, id)).find(Boolean));
  const scrolls = [];
  const document = { getElementById: (i) => ids[i] || find(ids.out, i) || null, createElement: (t) => { const n = mk(t); all.push(n); return n; },
    createTextNode: (t) => ({ textContent: String(t), children: [] }), querySelector: () => ({ getBoundingClientRect: () => ({ height: 64 }) }) };
  const window = { STC: stc, STCUtil: require(path.join(DOCS, "stc-util.js")), STCPresent: require(path.join(DOCS, "present.js")), pageYOffset: 0,
    scrollTo: (o) => scrolls.push(o), matchMedia: () => ({ matches: false }) };
  Object.assign(window, extra || {});
  const ctx = { window, document, location: { search: "" }, URLSearchParams, Date, Promise, setTimeout };
  vm.runInNewContext(fs.readFileSync(path.join(DOCS, "app.js"), "utf8"), ctx);
  return { ids, scrolls, find };
}
function fakeStc(report, calls) {
  const real = require(path.join(DOCS, "stc.js"));
  return { DEFAULT_RPC_URL: real.DEFAULT_RPC_URL, RpcError: real.RpcError, ValueError: real.ValueError,
    Rpc: function (url, o) { this.url = url; this.opts = o; this.call = async (m) => { calls.push([url, m]); return null; }; },
    checkToken: async (rpc, mint) => { if (report instanceof Error) throw report; await rpc.call("getTokenLargestAccounts", []); await rpc.call("getAccountInfo", []); return Object.assign({}, report, { mint }); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("USDC result reads plainly, scrolls into view and focuses its heading", async () => {
  const calls = [], { ids, scrolls, find } = load(fakeStc(ex("usdc"), calls));
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  const text = ids.out.textContent;
  assert.match(text, /^Result: USD Coin \(USDC\)/);
  assert.match(text, /Checked just now \(\d+ [A-Z][a-z]{2} \d{4}, \d\d:\d\d UTC/);
  assert.ok(text.includes("Issued by Circle. Minting and freezing are normal for this kind of coin."));
  // r7 (CEO 04:22): holders not read -> one quiet line, no 'unavailable', no cause guessed, no Top holders finding card.
  assert.strictEqual(text.split("Top holder lists aren't included in this check right now, so supply concentration wasn't assessed.").length - 1, 1, "the line appears once");
  assert.ok(!/unavailable|large token|try again/i.test(text.replace("Older than we could measure", "")), "no 'unavailable', no large-token claim, no retry nag");
  assert.ok(text.includes("Older than we could measure"));
  assert.ok(!/financial advice|HTTP \d|method limit|getTokenLargestAccounts|--rpc-url/i.test(text), "no banner, no raw errors");
  const tech = ids.out.children.find((c) => c.tagName === "DETAILS");
  const visible = ids.out.children.filter((c) => c !== tech).map((c) => c.textContent).join(" ");
  assert.ok(!/[A-Z]+_[A-Z_]{3,}/.test(visible), "no flag ids outside Technical details");
  assert.ok(tech.textContent.includes("MINT_AUTHORITY_LIVE (high)"), "ids kept for the curious, collapsed");
  assert.deepStrictEqual(calls, [["https://api.solwhalelabs.com/rpc/scan", "getTokenLargestAccounts"], ["https://solana-rpc.publicnode.com", "getAccountInfo"]]);
  assert.strictEqual(scrolls.length, 1); assert.strictEqual(scrolls[0].top, 900 - 64 - 12); assert.strictEqual(scrolls[0].behavior, "smooth");
  assert.ok(find(ids.out, "result-h").focused);
  assert.strictEqual(ids.status.textContent, "Done. The result is below.");
  ids.mint.listeners.input[0](); assert.strictEqual(ids.out.children.length, 0, "a new address clears the old result");
});

test("a custom RPC URL is used for Top holders too", async () => {
  const calls = [], { ids } = load(fakeStc(ex("usdc"), calls));
  ids.rpc.value = "https://my-node.example"; ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  assert.deepStrictEqual(calls.map((c) => c[0]), ["https://my-node.example", "https://my-node.example"]);
});

test("a failed lookup clears the old result and says so in plain words", async () => {
  const calls = [], real = require(path.join(DOCS, "stc.js"));
  const { ids } = load(fakeStc(new real.RpcError("HTTP 503 from RPC: busy", 503), calls));
  ids.out.appendChild(mk("p")).textContent = "old result";
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  assert.strictEqual(ids.out.children.length, 0);
  assert.strictEqual(ids.error.textContent, "We couldn't reach the Solana network just now, so nothing was checked. Try again in a minute.");
  ids.mint.value = "not-an-address"; ids.go.listeners.click[0]();
  assert.strictEqual(ids.error.textContent, "That doesn't look like a Solana token address. Check it and try again.");
  const nf = load(fakeStc(new real.RpcError("account not found on this RPC (wrong address, wrong cluster, or closed)"), []));
  nf.ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; nf.ids.go.listeners.click[0](); await tick(); await tick();
  assert.strictEqual(nf.ids.error.textContent, "We couldn't find this address on Solana. Check it and try again.");
});

test("Top holders: no 'n/a' when wallets can't be told from pools; supply grouped, exact value in Technical details", async () => {
  const r = JSON.parse(JSON.stringify(ex("usdc")));
  r.concentration = Object.assign({}, r.concentration, { status: "ok", all_top1_pct: 0.02, all_top10_pct: 0.02, nonprogram_top1_pct: null, nonprogram_top10_pct: null,
    top_holders: [{ pct: 0.02, owner: "H1", kind: "wallet", token_accounts: ["T1"] }] });
  r.token = Object.assign({}, r.token, { supply_ui: "2000000000", decimals: 6 });
  const calls = [], { ids } = load(fakeStc(r, calls));
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  const tech = ids.out.children.find((c) => c.tagName === "DETAILS");
  const visible = ids.out.children.filter((c) => c !== tech).map((c) => c.textContent).join(" ");
  assert.ok(visible.includes("Largest holder 0.02%, top 10 0.02% of supply"), visible);
  assert.ok(!/\bn\/a\b/.test(visible) && !visible.includes("wallets only"), visible);
  assert.ok(visible.includes("2,000,000,000 tokens"));
  assert.ok(!visible.includes("aren't included in this check"), "r7: the holders line shows only when the list was not read");
  assert.ok(tech.textContent.includes("Exact supply 2000000000 (6 decimals)."));
});

test("audit-10 r2: full addresses are shortened to first4…last4, with the full value in a title and a Copy button", async () => {
  const calls = [], { ids } = load(fakeStc(ex("usdc"), calls));
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  const text = ids.out.textContent;
  for (const full of ["BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG", "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar", "2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]) {
    const vis = text.replace(/Technical details[\s\S]*$/, "");
    assert.ok(!vis.includes(full), "full address not in visible text: " + full);
    assert.ok(vis.includes(full.slice(0, 4) + "\u2026" + full.slice(-4)), "short form shown: " + full);
  }
  const codes = []; (function walk(n) { if (n.tagName === "CODE") codes.push(n); (n.children || []).forEach(walk); })(ids.out);
  const mintAuth = codes.find((c) => c.title === "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG");
  assert.ok(mintAuth, "full value kept in the title");
  assert.strictEqual(mintAuth.textContent, "BJE5\u20265ruG");
  const btns = []; (function walk(n) { if (n.tagName === "BUTTON") btns.push(n); (n.children || []).forEach(walk); })(ids.out);
  assert.ok(btns.some((b) => b["@aria-label"] === "Copy full address BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG" && b.textContent === "Copy"));
});

function walkAll(n, tag, acc) { acc = acc || []; if (n.tagName === tag) acc.push(n); (n.children || []).forEach((c) => walkAll(c, tag, acc)); return acc; }

test("Safety r3 N1: finding-card addresses are short, with a title and a Copy button", async () => {
  const calls = [], { ids } = load(fakeStc(ex("usdc"), calls));
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  const cards = walkAll(ids.out, "DIV").filter((d) => /\bflag\b/.test(d.className));
  const mintCard = cards.find((c) => c.textContent.includes("Mint authority"));
  assert.ok(mintCard, "mint authority card");
  const code = walkAll(mintCard, "CODE")[0];
  assert.strictEqual(code.title, "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG");
  assert.strictEqual(code.textContent, "BJE5\u20265ruG");
  const btn = walkAll(mintCard, "BUTTON")[0];
  assert.strictEqual(btn.textContent, "Copy");
  assert.ok(!mintCard.textContent.includes("BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG"));
});

test("Safety r3 N2: Copy says so when the clipboard is missing, and shows the full address", async () => {
  const calls = [], { ids } = load(fakeStc(ex("usdc"), calls));
  ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  ids.go.listeners.click[0](); await tick(); await tick();
  const btn = walkAll(ids.out, "BUTTON").find((b) => b["@aria-label"] === "Copy full address BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG");
  btn.listeners.click[0]();
  assert.strictEqual(btn.textContent, "Couldn't copy. Select the address instead.");
  const code = walkAll(ids.out, "CODE").find((c) => c.title === "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG" && c.className === "stc-addr-full");
  assert.ok(code && code.textContent === "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG");
});

test("Safety r3 N2: Copy writes the full value and says Copied, or reports a refused clipboard", async () => {
  for (const ok of [true, false]) {
    const written = [];
    const navigator = { clipboard: { writeText: (v) => { written.push(v); return ok ? Promise.resolve() : Promise.reject(new Error("denied")); } } };
    const calls = [], { ids } = load(fakeStc(ex("usdc"), calls), { navigator });
    ids.mint.value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    ids.go.listeners.click[0](); await tick(); await tick();
    const btn = walkAll(ids.out, "BUTTON").find((b) => b["@aria-label"] === "Copy full address 7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar");
    btn.listeners.click[0](); await tick(); await tick();
    assert.deepStrictEqual(written, ["7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar"]);
    assert.strictEqual(btn.textContent, ok ? "Copied" : "Couldn't copy. Select the address instead.");
  }
});


// r7 (CEO 04:22): the holder list goes through our server, which may be switched off (503) or fail in any other way.
// Whatever the error, the page reads the same: one quiet line, no 'unavailable', no guessed cause, findings count matches the cards.
test("Top holders fallback reads the same for 503, 502, 504, 429 and a network error", async () => {
  const real = require(path.join(DOCS, "stc.js"));
  const RAY = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";
  const mintAcct = { owner: real.C.TOKEN_PROGRAM, lamports: 1, data: { parsed: { type: "mint", info: { decimals: 6, supply: "555000000000000", isInitialized: true, mintAuthority: null, freezeAuthority: null } } } };
  const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
  const cases = [["503 proxy off", () => resp(503, { ok: false, error: "not_configured" })], ["502", () => resp(502, { ok: false, error: "upstream" })],
    ["504", () => resp(504, { ok: false, error: "upstream" })], ["429", () => resp(429, { ok: false, error: "rate_limited" })], ["network error", () => { throw new TypeError("Failed to fetch"); }]];
  for (const [name, holders] of cases) {
    const fetchImpl = async (url, init) => {
      const b = JSON.parse(init.body);
      if (b.method === "getTokenLargestAccounts") return holders();
      if (b.method === "getAccountInfo" && b.params[0] === RAY) return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: mintAcct } });
      if (b.method === "getAccountInfo") return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: null } });
      if (b.method === "getSignaturesForAddress") return resp(200, { jsonrpc: "2.0", id: b.id, result: [{ signature: "s", blockTime: 1600000000 }] });
      return resp(200, { jsonrpc: "2.0", id: b.id, result: { value: [] } });
    };
    const rpc = new real.Rpc("https://rpc.example", { fetch: fetchImpl, sleep: () => Promise.resolve(), minIntervalMs: 0, retries: 0 });
    const report = await real.checkToken(rpc, RAY, { rpcUrl: "https://rpc.example", now: new Date("2026-11-30T02:00:00Z") });
    assert.strictEqual(report.concentration.status, "error", name);
    const { ids } = load(fakeStc(report, []));
    ids.mint.value = RAY; ids.go.listeners.click[0](); await tick(); await tick();
    const tech = ids.out.children.find((c) => c.tagName === "DETAILS");
    const visible = ids.out.children.filter((c) => c !== tech).map((c) => c.textContent).join(" ");
    assert.strictEqual(visible.split("Top holder lists aren't included in this check right now, so supply concentration wasn't assessed.").length - 1, 1, name + ": one line");
    assert.ok(!/unavailable|large token|too many|can't be listed|try again/i.test(visible), name + ": " + visible.slice(0, 400));
    assert.ok(!/HTTP \d|50[234]|429|upstream|not_configured/.test(visible), name + ": no error codes");
    assert.ok(!/Top holders through/.test(tech.textContent), name + ": no 'through our server' claim when nothing came back");
    const cards = ids.out.children.filter((c) => /\bcard flag\b/.test(c.className)).length;
    const m = visible.match(/Findings (\d+) high, (\d+) warnings?, (\d+) notes?/);
    assert.ok(m, name + ": findings row");
    assert.strictEqual(Number(m[1]) + Number(m[2]) + Number(m[3]), cards, name + ": findings count matches the cards shown");
    // Safety r7b F1: the line says concentration wasn't assessed, and the What we checked row keeps the amber not-checked style, like LP burn.
    assert.ok(visible.includes("so supply concentration wasn't assessed."), name + ": says concentration wasn't assessed");
    const row = (label) => walkAll(ids.out, "TR").filter((tr) => tr.children[0] && tr.children[0].textContent === label).pop();   // last match = What we checked table
    const th = row("Top holders"), lpRow = row("LP burn");
    assert.ok(th && lpRow, name + ": both rows in What we checked");
    assert.strictEqual(th.children[1].textContent.trim(), "Not included in this check", name + ": label stays");
    assert.strictEqual(th.children[1].className, "nc", name + ": amber not-checked style");
    assert.strictEqual(th.children[1].className, lpRow.children[1].className, name + ": same style as LP burn");
  }
});
