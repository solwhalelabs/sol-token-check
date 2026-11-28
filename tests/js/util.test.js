"use strict";
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const U = require("../../docs/stc-util.js");
const STC = require("../../docs/stc.js");

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const RAY = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";

test("sha256 matches node crypto for many lengths (block boundaries included)", () => {
  for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
    const b = crypto.randomBytes(n);
    assert.strictEqual(Buffer.from(U.sha256Bytes(b)).toString("hex"), crypto.createHash("sha256").update(b).digest("hex"), "len " + n);
  }
});

test("base58 round trip and leading zeros", () => {
  for (const raw of [new Uint8Array(32), Uint8Array.from({ length: 32 }, (_, i) => i), Uint8Array.from([0, 0, 1, ...new Array(29).fill(255)])]) {
    assert.deepStrictEqual(U.b58decode(U.b58encode(raw)), raw);
  }
  assert.strictEqual(U.b58encode(new Uint8Array(32)), STC.C.SYSTEM_PROGRAM);
});

test("isPubkey", () => {
  assert.ok(U.isPubkey(USDC));
  assert.ok(U.isPubkey(RAY));
  assert.ok(!U.isPubkey("nope"));
  assert.ok(!U.isPubkey(USDC.slice(0, -1) + "0")); // '0' is not base58
  assert.ok(!U.isPubkey(null));
  assert.ok(!U.isPubkey(" " + USDC));
});

test("PDA derivation matches the Python tool (metadata PDA of USDC)", () => {
  assert.strictEqual(STC.metadataPda(USDC), "5x38Kp4hvdomTCnCrAny4UtMUt5rQBdB6px2K1Ui45Wq");
});

test("on-curve: ordinary keys on, PDAs off, identity needs a zero sign bit, Raydium authority off", () => {
  const { address } = U.findProgramAddress([new TextEncoder().encode("x")], STC.C.TOKEN_PROGRAM);
  assert.strictEqual(U.onCurve(U.b58decode(address)), false);
  assert.strictEqual(U.onCurve(U.b58decode(USDC)), true);
  assert.strictEqual(U.onCurve(U.b58decode("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1")), false);
  const identity = new Uint8Array(32); identity[0] = 1;
  assert.strictEqual(U.onCurve(identity), true);
  const bad = identity.slice(); bad[31] |= 0x80;
  assert.strictEqual(U.onCurve(bad), false);
});

test("Python-style number formatting: ties to even, exact binary value", () => {
  assert.strictEqual(STC.pyFixed(12.25, 1), "12.2");
  assert.strictEqual(STC.pyFixed(12.35, 1), "12.3"); // 12.35 is slightly below the tie in binary
  assert.strictEqual(STC.pyFixed(0.125, 2), "0.12");
  assert.strictEqual(STC.pyFixed(99.99999, 1), "100.0");
  assert.strictEqual(STC.pyFixed(30, 0), "30");
  assert.strictEqual(STC.pct(1n, 3n), 33.3333);
  assert.strictEqual(STC.pct(0n, 5n), 0);
  assert.strictEqual(STC.pct(5n, 0n), null);
  assert.strictEqual(STC.pct(12250n, 100000n), 12.25);
  assert.strictEqual(STC.fmtAmount(8761208474032946n, 6), "8761208474.032946");
  assert.strictEqual(STC.fmtAmount(0n, 6), "0");
  assert.strictEqual(STC.fmtAmount(5n, 6), "0.000005");
  assert.strictEqual(STC.fmtAmount(1000000n, 6), "1");
});

test("classifyOwner kinds", () => {
  const SYS = { owner: STC.C.SYSTEM_PROGRAM };
  assert.strictEqual(STC.classifyOwner(STC.C.INCINERATOR, null)[0], "burn");
  assert.strictEqual(STC.classifyOwner(STC.C.SYSTEM_PROGRAM, null)[0], "burn");
  assert.strictEqual(STC.classifyOwner("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", null)[0], "program");
  assert.strictEqual(STC.classifyOwner(USDC, SYS)[0], "wallet");
  assert.strictEqual(STC.classifyOwner(USDC, null)[0], "wallet");
  assert.strictEqual(STC.classifyOwner(USDC, { owner: "SomeProgram111" })[0], "program");
  const pda = U.findProgramAddress([new TextEncoder().encode("pda")], STC.C.TOKEN_PROGRAM).address;
  assert.strictEqual(STC.classifyOwner(pda, null)[0], "program");
  assert.strictEqual(STC.classifyOwner(pda, SYS)[0], "program");
});
