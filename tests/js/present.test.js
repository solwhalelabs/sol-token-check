"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const P = require("../../docs/present.js");

const ROOT = path.join(__dirname, "..", "..");
const ex = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, "examples", n + ".json"), "utf8"));

test("webText swaps command-line options for page fields and leaves other text alone", () => {
  assert.match(P.webText("Pass --raydium-pool or --lp-mint to check whether"), /Enter a Raydium AMM v4 pool address or an LP token mint in the optional fields to check whether/);
  assert.match(P.webText("try another endpoint with --rpc-url."), /Custom RPC field/);
  assert.match(P.webText("--lp-mint ABC does not match the pool"), /^The LP token mint ABC does not match/);
  assert.ok(!/--rpc-url|--lp-mint|--raydium-pool/.test(P.webText(ex("usdc").lp.reason)));
  assert.strictEqual(P.webText("Mint authority is present"), "Mint authority is present");
});

test("USDC sample (holder listing refused): concentration, LP and age are labelled NOT checked", () => {
  const rows = Object.fromEntries(P.checkStatuses(ex("usdc")).map((r) => [r.check, r]));
  assert.strictEqual(rows["Top holders"].state, "not_checked");
  assert.strictEqual(rows["LP burn"].state, "not_checked");
  assert.strictEqual(rows["Mint and freeze authority"].state, "checked");
  assert.strictEqual(rows["Token-2022 extensions"].state, "n/a");
});

test("Token-2022 mint with uninterpreted extensions is shown as partly not checked", () => {
  const rows = Object.fromEntries(P.checkStatuses(ex("pyusd")).map((r) => [r.check, r]));
  assert.strictEqual(rows["Token-2022 extensions"].state, "partial");
  assert.strictEqual(rows["Age"].state, "partial"); // capped scan: a lower bound, not an age
});

test("a failed check is never labelled checked", () => {
  const r = ex("usdc");
  for (const k of ["metadata", "concentration", "lp", "age"]) r[k] = { status: "error", reason: "boom" };
  const rows = Object.fromEntries(P.checkStatuses(r).map((x) => [x.check, x]));
  for (const k of ["Metadata", "Top holders", "LP burn", "Age"]) assert.strictEqual(rows[k].state, "not_checked", k);
});

test("no score, rating or verdict wording in the page or presenter", () => {
  const files = ["index.html", "app.js", "present.js", "stc.js"].map((f) => fs.readFileSync(path.join(ROOT, "docs", f), "utf8"));
  for (const txt of files) {
    assert.ok(!/\b(safe to buy|rug ?pull score|risk score|trust score|verdict:|rating:)/i.test(txt));
  }
});

test("audit-10: flags read in plain words; ids, HTTP codes and method names never reach the page text", () => {
  for (const n of ["usdc", "pyusd", "sol-pool"]) {
    const r = ex(n);
    const text = r.flags.map((f) => { const v = P.flagView(f, r.age); return P.sevLabel(f.severity) + " " + v.title + " " + v.text; }).join(" ")
      + " " + P.checkStatuses(r).map((x) => x.check + " " + x.detail).join(" ");
    assert.ok(!/[A-Z0-9]+_[A-Z0-9_]{3,}/.test(text), n + ": flag id in page text: " + (text.match(/[A-Z0-9]+_[A-Z0-9_]{3,}/) || [])[0]);
    assert.ok(!/HTTP \d|getTokenLargestAccounts|method limit|--rpc-url|--max-pages|\bRPC\b/.test(text), n + ": technical text: " + text.slice(0, 300));
    assert.ok(!/confidentialTransferMint|transferFeeConfig/.test(text), n + ": raw extension names");
  }
  const u = ex("usdc");
  const conc = u.flags.find((f) => f.id === "CONCENTRATION_NOT_CHECKED");
  assert.deepStrictEqual(P.flagView(conc, u.age), { title: "Top holders are unavailable right now", text: "Try again in a minute." });
  assert.strictEqual(P.plainReason("concentration", "HTTP 403 from RPC: Request blocked"), "Top holders are unavailable right now. Try again in a minute.");
  assert.strictEqual(P.plainReason("metadata", "HTTP 503 from RPC"), "The network didn't answer this part. Try again in a minute.");
  assert.strictEqual(P.sevLabel("warn"), "Warning");
  assert.strictEqual(P.extName("confidentialTransferMint"), "Confidential transfers");
  assert.strictEqual(P.extName("someNewThing"), "Some new thing");
});

test("audit-10: a capped or lower-bound age reads 'Older than we could measure' or 'over N years', never a small number", () => {
  assert.strictEqual(P.ageRow({ status: "capped", capped: true, age_text: "1d 14h", age_seconds: 136800, signatures_seen: 5000 }), "Older than we could measure");
  assert.match(P.ageNote({ status: "capped", capped: true, age_text: "1d 14h", age_seconds: 136800, signatures_seen: 5000 }),
    /^This token is busy: its newest 5,000 transactions only go back 1 day 14 hours, so we couldn't reach its first one\. The real age is longer\.$/);
  assert.match(P.ageNote(ex("usdc").age), /newest 2,000 transactions are all from the last hour/);
  assert.strictEqual(P.ageRow(ex("usdc").age), "Older than we could measure");
  assert.strictEqual(P.ageRow({ status: "lower_bound", capped: true, age_text: "3y 2d" }), "over 3 years");
  assert.strictEqual(P.ageRow({ status: "lower_bound", capped: true, age_text: "1y 40d", age_seconds: 34992000 }), "over 1 year");
  // USDC on a node with pruned history: the metadata account's oldest record was 1 day 15 hours old
  const usdcLive = { status: "lower_bound", capped: true, age_text: "1d 15h", age_seconds: 140400, source: "metadata account" };
  assert.strictEqual(P.ageRow(usdcLive), "Older than we could measure");
  assert.match(P.ageNote(usdcLive), /^This token is busy, so we couldn't read its history back to the start\. The oldest record we could find, on its metadata account, is 1 day 15 hours old, and the token is older than that\.$/);
  assert.strictEqual(P.flagView({ id: "AGE_LOWER_BOUND", severity: "info", title: "x", explanation: "y" }, usdcLive).title, "Older than we could measure");
  assert.strictEqual(P.flagView({ id: "AGE_LOWER_BOUND", severity: "info", title: "x", explanation: "y" }, { status: "lower_bound", capped: true, age_text: "4y 1d" }).title, "Over 4 years old");
  assert.strictEqual(P.ageRow({ status: "capped", capped: true, age_text: "2y 3d", age_seconds: 63374400 }), "over 2 years");
  assert.strictEqual(P.ageRow({ status: "approximate", capped: false, age_text: "12d 3h" }), "about 12 days 3 hours");
  const f = ex("pyusd").flags.find((x) => x.id === "AGE_CAPPED");
  assert.strictEqual(P.flagView(f, ex("pyusd").age).title, "Older than we could measure");
});

test("audit-10: issuer note for USDC, USDT and PYUSD only; checked-at line", () => {
  assert.strictEqual(P.issuerNote("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), "Issued by Circle. Minting and freezing are normal for this kind of coin.");
  assert.match(P.issuerNote("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"), /^Issued by Tether\./);
  assert.match(P.issuerNote("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"), /^Issued by Paxos for PayPal\./);
  assert.strictEqual(P.issuerNote("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R"), null);
  assert.strictEqual(P.issuerNote("toString"), null);
  assert.match(P.checkedAt(new Date(2026, 10, 29, 21, 52)), /^Checked just now \(29 Nov 2026, 21:52 UTC([+-]\d+(:\d\d)?)?\)\.$/);
});

test("audit-10: supply is grouped for reading", () => {
  assert.strictEqual(P.groupNum("8403138159.776137"), "8,403,138,159.77");
  assert.strictEqual(P.groupNum("1000000000"), "1,000,000,000");
  assert.strictEqual(P.groupNum("999.5"), "999.5");
  assert.strictEqual(P.groupNum("0.000123"), "0.000123");
  assert.strictEqual(P.groupNum("n/a"), "n/a");
});

test("audit-10 r2: shortAddr and shortAddrsIn", () => {
  assert.strictEqual(P.shortAddr("BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG"), "BJE5\u20265ruG");
  assert.strictEqual(P.shortAddrsIn("BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG can create new tokens at any time."), "BJE5\u20265ruG can create new tokens at any time.");
  assert.strictEqual(P.shortAddrsIn("Token-2022 transfer fee of 0 bps."), "Token-2022 transfer fee of 0 bps.");
});

test("Safety r3: splitAddrs keeps text and addresses in order", () => {
  assert.deepStrictEqual(P.splitAddrs("The update authority 2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9 can change it."),
    [{ t: "The update authority " }, { a: "2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9" }, { t: " can change it." }]);
  assert.deepStrictEqual(P.splitAddrs("No address here."), [{ t: "No address here." }]);
});

