/* sol-token-check (web): base58, SHA-256, ed25519 on-curve test and PDA derivation.
 * Plain JavaScript, no dependencies, no network. Works in a browser (window.STCUtil) and in node (module.exports).
 * Port of sol_token_check/b58.py. */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.STCUtil = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  var P = (1n << 255n) - 19n;

  class ValueError extends Error {
    constructor(message) { super(message); this.name = "ValueError"; }
  }

  function modPow(base, exp, mod) {
    var result = 1n;
    base %= mod;
    while (exp > 0n) {
      if (exp & 1n) result = (result * base) % mod;
      base = (base * base) % mod;
      exp >>= 1n;
    }
    return result;
  }
  function modInv(a) { return modPow(((a % P) + P) % P, P - 2n, P); }
  var D = (((-121665n * modInv(121666n)) % P) + P) % P;

  function b58decode(s) {
    var n = 0n, i;
    for (i = 0; i < s.length; i++) {
      var k = ALPHABET.indexOf(s[i]);
      if (k < 0) throw new ValueError("invalid base58 character " + JSON.stringify(s[i]));
      n = n * 58n + BigInt(k);
    }
    var hex = n === 0n ? "" : n.toString(16);
    if (hex.length % 2) hex = "0" + hex;
    var raw = [];
    for (i = 0; i < hex.length; i += 2) raw.push(parseInt(hex.substr(i, 2), 16));
    var zeros = 0;
    while (zeros < s.length && s[zeros] === "1") zeros++;
    var out = new Uint8Array(zeros + raw.length);
    out.set(raw, zeros);
    return out;
  }

  function b58encode(bytes) {
    var n = 0n, i;
    for (i = 0; i < bytes.length; i++) n = (n << 8n) | BigInt(bytes[i]);
    var out = "";
    while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
    var zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    return "1".repeat(zeros) + out;
  }

  function isPubkey(s) {
    if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
    try { return b58decode(s).length === 32; } catch (e) { return false; }
  }

  /* True if the 32 bytes decode to a valid ed25519 point (an ordinary keypair address);
   * false means a program derived address (PDA) or an invalid point. */
  function onCurve(key32) {
    var y = 0n, i;
    for (i = 31; i >= 0; i--) y = (y << 8n) | BigInt(key32[i]);
    y &= (1n << 255n) - 1n;
    if (y >= P) return false;
    var num = (((y * y - 1n) % P) + P) % P;
    var den = (D * y * y + 1n) % P;
    var x2 = (num * modInv(den)) % P;
    if (x2 === 0n) return (key32[31] >> 7) === 0;
    return modPow(x2, (P - 1n) / 2n, P) === 1n;
  }

  // ---- SHA-256 (synchronous, so PDA derivation can stay a plain function) ----
  var K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  function sha256Bytes(data) {
    var h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var len = data.length;
    var padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(data);
    padded[len] = 0x80;
    var view = new DataView(padded.buffer);
    var bits = BigInt(len) * 8n;
    view.setUint32(padded.length - 8, Number(bits >> 32n));
    view.setUint32(padded.length - 4, Number(bits & 0xffffffffn));
    var w = new Uint32Array(64), off, i;
    for (off = 0; off < padded.length; off += 64) {
      for (i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
      for (i = 16; i < 64; i++) {
        var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
    }
    var out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
    return out;
  }

  function concat(parts) {
    var n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), o = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], o); o += parts[i].length; }
    return out;
  }

  /* Solana find_program_address -> {address, bump}. */
  function findProgramAddress(seeds, programId) {
    var pid = b58decode(programId);
    var tag = new TextEncoder().encode("ProgramDerivedAddress");
    for (var bump = 255; bump >= 0; bump--) {
      var h = sha256Bytes(concat(seeds.concat([new Uint8Array([bump]), pid, tag])));
      if (!onCurve(h)) return { address: b58encode(h), bump: bump };
    }
    throw new ValueError("no viable bump seed");
  }

  return { ValueError: ValueError, b58decode: b58decode, b58encode: b58encode, isPubkey: isPubkey, onCurve: onCurve,
           sha256Bytes: sha256Bytes, concat: concat, findProgramAddress: findProgramAddress };
});
