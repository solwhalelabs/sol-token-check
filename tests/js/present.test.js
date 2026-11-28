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
  assert.match(P.webText("try another endpoint with --rpc-url."), /RPC URL field/);
  assert.match(P.webText("--lp-mint ABC does not match the pool"), /^The LP token mint ABC does not match/);
  assert.ok(!/--rpc-url|--lp-mint|--raydium-pool/.test(P.webText(ex("usdc").lp.reason)));
  assert.strictEqual(P.webText("Mint authority is present"), "Mint authority is present");
});

test("USDC sample (holder listing refused): concentration, LP and age are labelled NOT checked", () => {
  const rows = Object.fromEntries(P.checkStatuses(ex("usdc")).map((r) => [r.check, r]));
  assert.strictEqual(rows["Holder concentration"].state, "not_checked");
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
  for (const k of ["Metadata", "Holder concentration", "LP burn", "Age"]) assert.strictEqual(rows[k].state, "not_checked", k);
});

test("no score, rating or verdict wording in the page or presenter", () => {
  const files = ["index.html", "app.js", "present.js", "stc.js"].map((f) => fs.readFileSync(path.join(ROOT, "docs", f), "utf8"));
  for (const txt of files) {
    assert.ok(!/\b(safe to buy|rug ?pull score|risk score|trust score|verdict:|rating:)/i.test(txt));
  }
});
