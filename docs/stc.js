/* sol-token-check (web): the checks. A faithful port of sol_token_check/checks.py, analyze.py, rpc.py.
 * Read-only: it calls only the four read-only JSON-RPC methods listed in READ_METHODS. No keys, no signing, no
 * transactions, no wallet. Works in a browser (window.STC) and in node (module.exports).
 * Unknown stays unknown: a check that cannot run is reported as "not checked", never as "no flag". */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./stc-util.js"));
  else root.STC = factory(root.STCUtil);
})(typeof self !== "undefined" ? self : this, function (U) {
  "use strict";

  var VERSION = "0.1.0";
  var SCHEMA = "sol-token-check/1";
  var ValueError = U.ValueError;

  class RpcError extends Error {
    constructor(message, code) { super(message); this.name = "RpcError"; this.code = code === undefined ? null : code; }
  }

  // ------------------------------------------------------------------ constants (constants.py)
  var C = {
    TOKEN_PROGRAM: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    TOKEN_2022_PROGRAM: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    METAPLEX_PROGRAM: "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s",
    SYSTEM_PROGRAM: "11111111111111111111111111111111",
    INCINERATOR: "1nc1nerator11111111111111111111111111111111",
    RAYDIUM_AMM_V4: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
    TOP10_MAX_PCT: 30.0,
    TOP1_MAX_PCT: 10.0,
    LP_MIN_BURNED_PCT: 90.0,
    NEW_TOKEN_HOURS: 48,
    RECENT_TOKEN_DAYS: 7,
    DISCLAIMER: "Not financial advice. This tool reports facts read from on-chain data at one moment in time. " +
      "A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. " +
      "It lists findings and flags only, with no verdict."
  };
  C.BURN_OWNERS = {};
  C.BURN_OWNERS[C.INCINERATOR] = "Solana incinerator";
  C.BURN_OWNERS[C.SYSTEM_PROGRAM] = "System Program address (no key; tokens here cannot be moved)";
  C.KNOWN_OWNERS = {
    "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1": "Raydium AMM v4 pool authority",
    "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL": "Raydium CPMM pool authority"
  };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var SEV_ORDER = { high: 0, warn: 1, info: 2 };

  // ------------------------------------------------------------------ small helpers
  /** dict.get(key) with Python semantics: missing and undefined become null. */
  function get(o, k) { return (o && o[k] !== undefined) ? o[k] : null; }
  function isObj(o) { return o !== null && typeof o === "object" && !Array.isArray(o); }

  function flag(id, severity, title, explanation, extra) {
    var d = { id: id, severity: severity, title: title, explanation: explanation };
    if (extra) for (var k in extra) d[k] = extra[k];
    return d;
  }

  /** Python "%.Nf" formatting: exact binary value, ties to even (JS toFixed rounds ties up). */
  function pyFixed(x, d) {
    var neg = x < 0 || Object.is(x, -0);
    var s = Math.abs(x).toFixed(100);
    var dot = s.indexOf(".");
    var ip = s.slice(0, dot), fp = s.slice(dot + 1);
    var keep = fp.slice(0, d), rest = fp.slice(d);
    var digits = BigInt(ip + keep);
    var first = rest.charCodeAt(0) - 48;
    var up = false;
    if (first > 5) up = true;
    else if (first === 5) up = /[1-9]/.test(rest.slice(1)) || (digits & 1n) === 1n;
    if (up) digits += 1n;
    var t = digits.toString();
    if (d > 0) {
      while (t.length <= d) t = "0" + t;
      t = t.slice(0, t.length - d) + "." + t.slice(t.length - d);
    }
    return (neg && /[1-9]/.test(t) ? "-" : "") + t;
  }

  function fmtAmount(raw, decimals) {
    var s = BigInt(raw).toString();
    if (decimals > 0) {
      while (s.length <= decimals) s = "0" + s;
      var ip = s.slice(0, s.length - decimals), fp = s.slice(s.length - decimals).replace(/0+$/, "");
      s = fp ? ip + "." + fp : ip;
    }
    return s || "0";
  }

  function bitLen(n) { return n === 0n ? 0 : n.toString(2).length; }

  /** Correctly rounded double of the exact quotient p / q (BigInt), like Python's int / int. */
  function divToDouble(p, q) {
    if (p === 0n) return 0;
    var shift = Math.max(0, 66 - (bitLen(p) - bitLen(q)));
    var num = p << BigInt(shift);
    var quo = num / q, rem = num % q;
    if (rem !== 0n) quo |= 1n; // sticky bit, so the final rounding is exact
    return Number(quo) * Math.pow(2, -shift);
  }

  /** Python round(part * 100 / total, 4); null when total is 0. */
  function pct(part, total) {
    if (!total) return null;
    return Number(pyFixed(divToDouble(BigInt(part) * 100n, BigInt(total)), 4));
  }

  function b64decode(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function ageText(secs) {
    secs = Math.max(0, Math.trunc(secs));
    var d = Math.floor(secs / 86400), rem = secs % 86400;
    var h = Math.floor(rem / 3600); rem = rem % 3600;
    var m = Math.floor(rem / 60);
    if (d) return d + "d " + h + "h";
    if (h) return h + "h " + m + "m";
    return m + "m";
  }

  function rpcConfig(encoding, extra) {
    // Every account read uses finalized commitment.
    var cfg = { encoding: encoding, commitment: "finalized" };
    if (extra) for (var k in extra) cfg[k] = extra[k];
    return cfg;
  }

  // ------------------------------------------------------------------ RPC client (rpc.py, browser flavour)
  var READ_METHODS = ["getAccountInfo", "getMultipleAccounts", "getTokenLargestAccounts", "getSignaturesForAddress"];
  var DEFAULT_RPC_URL = "https://solana-rpc.publicnode.com";

  /** Scheme + host only. RPC URLs often carry credentials in the path or query, so they are never shown. */
  function redactUrl(url) {
    var p = new URL(url);
    return p.protocol.replace(":", "") + "://" + p.hostname;
  }

  /** https only; plain http is accepted for localhost so a local node can be used. */
  function validateRpcUrl(url) {
    var p;
    try { p = new URL(url); } catch (e) { throw new ValueError("RPC URL is not a valid URL"); }
    var local = p.hostname === "localhost" || p.hostname === "127.0.0.1" || p.hostname === "[::1]";
    if (!(p.protocol === "https:" || (p.protocol === "http:" && local)) || !p.hostname)
      throw new ValueError("RPC URL must be an https URL (http is only accepted for localhost)");
    return url;
  }

  class Rpc {
    /** opts: fetch (default global fetch), timeoutMs, retries, sleep, minIntervalMs, headers, onRequest */
    constructor(url, opts) {
      opts = opts || {};
      this.url = validateRpcUrl(url || DEFAULT_RPC_URL);
      this._fetch = opts.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
      this.timeoutMs = opts.timeoutMs === undefined ? 20000 : opts.timeoutMs;
      this.retries = opts.retries === undefined ? 2 : opts.retries;
      this._sleep = opts.sleep || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      this._minInterval = opts.minIntervalMs === undefined ? 300 : opts.minIntervalMs;
      this._extraHeaders = opts.headers || {};
      this._last = 0;
      this._id = 0;
      this.calls = 0;
    }

    async call(method, params) {
      if (READ_METHODS.indexOf(method) < 0) throw new RpcError("method not allowed (read-only tool): " + method);
      if (!this._fetch) throw new RpcError("this environment has no fetch");
      this._id += 1;
      var body = JSON.stringify({ jsonrpc: "2.0", id: this._id, method: method, params: params });
      var wait = this._minInterval - (Date.now() - this._last);
      if (wait > 0) await this._sleep(wait);
      var last = null;
      for (var attempt = 0; attempt <= this.retries; attempt++) {
        var resp, data = null, text = "";
        var ctl = (typeof AbortController === "function") ? new AbortController() : null;
        var timer = ctl && this.timeoutMs ? setTimeout(function () { ctl.abort(); }, this.timeoutMs) : null;
        try {
          this.calls += 1;
          var headers = Object.assign({ "Content-Type": "application/json" }, this._extraHeaders);
          resp = await this._fetch(this.url, { method: "POST", headers: headers, body: body, signal: ctl ? ctl.signal : undefined,
                                               credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
          text = await resp.text();
        } catch (e) {
          this._last = Date.now();
          last = new RpcError("RPC request failed (" + (e && e.name === "AbortError" ? "timeout" : "network error or blocked by the browser, for example CORS") + ")");
          if (attempt < this.retries) { await this._sleep(1500 * (attempt + 1)); continue; }
          throw last;
        } finally { if (timer) clearTimeout(timer); }
        this._last = Date.now();
        try { data = JSON.parse(text); } catch (e) { data = null; }
        if (!resp.ok) {
          var hdr = resp.headers && resp.headers.get ? resp.headers.get("x-ratelimit-method-limit") : null;
          if (resp.status === 429 && hdr === "0")
            throw new RpcError("this RPC endpoint does not allow " + method + " on its current plan (HTTP 429, method limit 0)", 429);
          var msg = (isObj(data) && isObj(data.error) && data.error.message) ? String(data.error.message).slice(0, 200) : null;
          last = new RpcError("HTTP " + resp.status + " from RPC" + (msg ? ": " + msg : ""), resp.status);
          if ([429, 502, 503, 504].indexOf(resp.status) >= 0 && attempt < this.retries) {
            var ra = resp.headers && resp.headers.get ? parseFloat(resp.headers.get("retry-after")) : NaN;
            await this._sleep(Math.max(isNaN(ra) ? 0 : Math.min(ra, 10) * 1000, 2000 * (attempt + 1)));
            continue;
          }
          throw last;
        }
        if (!isObj(data)) throw new RpcError("unexpected RPC response");
        if (has(data, "error") && data.error) {
          var err = isObj(data.error) ? data.error : {};
          throw new RpcError(String(err.message === undefined ? "RPC error" : err.message).slice(0, 300), get(err, "code"));
        }
        return get(data, "result");
      }
      throw last || new RpcError("RPC failed");
    }
  }

  // ------------------------------------------------------------------ mint
  var EXTENSION_TYPE_NAME = {
    1: "transferFeeConfig", 2: "transferFeeAmount", 3: "mintCloseAuthority",
    4: "confidentialTransferMint", 5: "confidentialTransferAccount", 6: "defaultAccountState",
    7: "immutableOwner", 8: "memoTransfer", 9: "nonTransferable", 10: "interestBearingConfig",
    11: "cpiGuard", 12: "permanentDelegate", 13: "nonTransferableAccount", 14: "transferHook",
    15: "transferHookAccount", 16: "confidentialTransferFeeConfig", 17: "confidentialTransferFeeAmount",
    18: "metadataPointer", 19: "tokenMetadata", 20: "groupPointer", 21: "tokenGroup",
    22: "groupMemberPointer", 23: "tokenGroupMember", 24: "confidentialMintBurn",
    25: "scaledUiAmount", 26: "pausable", 27: "pausableAccount", 28: "permissionedBurn"
  };
  var INTERPRETED_EXTENSIONS = ["transferFeeConfig", "transferHook", "permanentDelegate", "defaultAccountState",
    "nonTransferable", "mintCloseAuthority", "pausable", "pausableConfig", "metadataPointer", "tokenMetadata"];
  var MINT_BASE_SIZE = 82;
  var T22_ACCOUNT_TYPE_OFFSET = 165;

  /** Parse Token-2022 TLV from raw mint account bytes. Returns {entries, status, note}. */
  function parseT22Tlv(raw) {
    if (!raw || raw.length <= MINT_BASE_SIZE) return { entries: [], status: "no_extensions", note: null };
    var typeAt, tlvAt;
    if (raw.length > T22_ACCOUNT_TYPE_OFFSET) { typeAt = T22_ACCOUNT_TYPE_OFFSET; tlvAt = T22_ACCOUNT_TYPE_OFFSET + 1; }
    else { typeAt = MINT_BASE_SIZE; tlvAt = MINT_BASE_SIZE + 1; }
    var accountType = raw[typeAt];
    var entries = [], i = tlvAt;
    var view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    while (i + 4 <= raw.length) {
      var typ = view.getUint16(i, true), length = view.getUint16(i + 2, true);
      if (typ === 0) { // Uninitialized / padding
        if (length === 0) {
          i += 4;
          var allZero = true;
          for (var j = i; j < raw.length; j++) if (raw[j] !== 0) { allZero = false; break; }
          if (allZero) break;
          continue;
        }
        if (i + 4 + length > raw.length) return { entries: entries, status: "error", note: "TLV padding entry overruns the account" };
        i += 4 + length;
        continue;
      }
      if (i + 4 + length > raw.length)
        return { entries: entries, status: "error", note: "TLV entry type " + typ + " length " + length + " overruns the account" };
      var data = raw.slice(i + 4, i + 4 + length);
      var name = EXTENSION_TYPE_NAME[typ] || "unknown_type_" + typ;
      entries.push({ type_id: typ, name: name, length: length, data: data });
      i += 4 + length;
    }
    return { entries: entries, status: "ok", note: "account_type=" + accountType };
  }

  var ZERO32 = new Uint8Array(32);
  /** OptionalNonZeroPubkey: 32 bytes, all zeros means None. */
  function nonzeroPubkey(data) {
    if (!data || data.length < 32) return null;
    var allZero = true;
    for (var i = 0; i < 32; i++) if (data[i] !== 0) { allZero = false; break; }
    if (allZero) return null;
    return U.b58encode(data.slice(0, 32));
  }

  async function fetchMint(rpc, mint) {
    var res = await rpc.call("getAccountInfo", [mint, rpcConfig("jsonParsed")]);
    var val = get(res, "value");
    if (!val) throw new RpcError("account not found on this RPC (wrong address, wrong cluster, or closed)");
    var owner = get(val, "owner");
    if (owner !== C.TOKEN_PROGRAM && owner !== C.TOKEN_2022_PROGRAM)
      throw new RpcError("address is not owned by the SPL Token or Token-2022 program (owner: " + owner + ")");
    var data = get(val, "data");
    var parsed = isObj(data) ? get(data, "parsed") : null;
    if (!parsed || get(parsed, "type") !== "mint")
      throw new RpcError("address is a token program account but not a mint (a token account? pass the mint address)");
    var info = parsed.info;
    var decimals = parseInt(info.decimals === undefined ? 0 : info.decimals, 10);
    var supplyRaw = BigInt(info.supply === undefined ? "0" : info.supply);
    var out = {
      program: owner === C.TOKEN_2022_PROGRAM ? "Token-2022" : "SPL Token",
      program_id: owner,
      decimals: decimals,
      supply_raw: supplyRaw.toString(),
      supply_ui: fmtAmount(supplyRaw, decimals),
      is_initialized: info.isInitialized === undefined ? true : Boolean(info.isInitialized),
      mint_authority: get(info, "mintAuthority"),
      freeze_authority: get(info, "freezeAuthority"),
      extensions: info.extensions || [],
      raw_extensions: [],
      raw_status: "not_applicable"
    };
    if (owner !== C.TOKEN_2022_PROGRAM) return out;
    var raw;
    try {
      var rawRes = await rpc.call("getAccountInfo", [mint, rpcConfig("base64")]);
      var rawVal = get(rawRes, "value");
      if (!rawVal || !rawVal.data || !rawVal.data.length) {
        out.raw_status = "unavailable";
        out.raw_note = "Raw mint account was empty; extensions are taken from jsonParsed only.";
        return out;
      }
      raw = b64decode(rawVal.data[0]);
    } catch (e) {
      if (e instanceof RpcError || e instanceof TypeError || e instanceof RangeError || e instanceof ValueError || (e && e.name === "InvalidCharacterError")) {
        out.raw_status = "unavailable";
        out.raw_note = "Raw mint account could not be read (" + String(e.message).slice(0, 120) + "); extensions are taken from jsonParsed only.";
        return out;
      }
      throw e;
    }
    var t = parseT22Tlv(raw);
    out.raw_extensions = t.entries.map(function (e) { return { type_id: e.type_id, name: e.name, length: e.length }; });
    out.raw_status = t.status;
    out.raw_note = t.note;
    out._raw_entries = t.entries; // used by token2022Checks; not part of the report
    return out;
  }

  function mintFlags(m) {
    var out = [];
    if (m.mint_authority) {
      out.push(flag("MINT_AUTHORITY_LIVE", "high", "Mint authority is present",
        m.mint_authority + " can create new tokens at any time, which dilutes holders. Issuer-controlled tokens such as " +
        "stablecoins do this on purpose, so read it as 'who controls it?', not as proof of a problem.", { checklist_item: 1 }));
    }
    if (m.freeze_authority) {
      out.push(flag("FREEZE_AUTHORITY_LIVE", "high", "Freeze authority is present",
        m.freeze_authority + " can freeze any holder's token account so it cannot transfer. Regulated issuers keep this on " +
        "purpose; on other tokens it is a control risk.", { checklist_item: 2 }));
    }
    return out;
  }

  function bps(fee) {
    var v = parseInt(get(fee || {}, "transferFeeBasisPoints") === null ? 0 : fee.transferFeeBasisPoints, 10);
    return isNaN(v) ? 0 : v;
  }
  function canonExtName(name) {
    if (name === "pausableConfig") return "pausable";
    if (name === "scaledUiAmountConfig") return "scaledUiAmount";
    return name;
  }
  function assessmentRow(name, assessment, detail, typeId) {
    var row = { name: name, assessment: assessment, risky: assessment === "flagged" ? true : (assessment === "not_flagged" ? false : null), details: detail };
    if (typeId !== undefined && typeId !== null) row.type_id = typeId;
    return row;
  }

  /** Returns {table, flags}. Only called for Token-2022 mints. Uninterpreted extensions are marked not_checked. */
  function token2022Checks(exts, rawEntries, rawStatus, rawNote) {
    var table = [], flags = [], seen = new Set();

    function addUnassessed(name, source, typeId) {
      table.push(assessmentRow(name, "not_checked", { reason: "This tool does not interpret this extension; listed as not checked, not as clear.", source: source }, typeId));
      flags.push(flag("T22_UNASSESSED", "warn", "Token-2022 extension " + name + " was not assessed",
        "The " + name + " extension is present (" + source + ") but this tool does not interpret it, so it is not treated as clear. " +
        "It may affect transfers, displayed amounts, or hidden balances."));
    }

    (exts || []).forEach(function (e) {
      var name = e.extension === undefined ? "?" : e.extension;
      var st = get(e, "state") || {};
      seen.add(canonExtName(name));
      var detail = null;
      if (name === "transferFeeConfig") {
        var older = bps(st.olderTransferFee), newer = bps(st.newerTransferFee);
        detail = { older_fee_bps: older, newer_fee_bps: newer, config_authority: get(st, "transferFeeConfigAuthority"),
                   withdraw_authority: get(st, "withdrawWithheldAuthority"), max_fee_newer: get(get(st, "newerTransferFee") || {}, "maximumFee") };
        if (older > 0 || newer > 0) {
          flags.push(flag("T22_TRANSFER_FEE", "high", "Transfer fee is set",
            "Every transfer withholds a fee (" + older + " bps older config, " + newer + " bps newer config; 100 bps = 1%). " +
            "Which one applies depends on the current epoch.", { checklist_item: 3 }));
          table.push(assessmentRow(name, "flagged", detail));
        } else if (st.transferFeeConfigAuthority) {
          flags.push(flag("T22_TRANSFER_FEE", "warn", "Transfer fee extension present, fee is 0 now",
            "The fee is 0 bps today, but " + st.transferFeeConfigAuthority + " can change it. A new fee takes effect only from a later " +
            "epoch, not immediately.", { checklist_item: 3 }));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "transferHook") {
        var pid = get(st, "programId");
        detail = { authority: get(st, "authority"), program_id: pid };
        if (pid) {
          flags.push(flag("T22_TRANSFER_HOOK", "high", "Transfer hook program is set",
            "Program " + pid + " runs on every transfer and can make transfers fail or add behaviour. " +
            "This tool does not read that program's code.", { checklist_item: 3 }));
          table.push(assessmentRow(name, "flagged", detail));
        } else if (st.authority) {
          flags.push(flag("T22_TRANSFER_HOOK", "warn", "Transfer hook extension present, no program set now",
            "No hook program is set, but " + st.authority + " can set one.", { checklist_item: 3 }));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "permanentDelegate") {
        var dg = get(st, "delegate");
        detail = { delegate: dg };
        if (dg) {
          flags.push(flag("PERMANENT_DELEGATE", "high", "Permanent delegate is set",
            dg + " can transfer or burn tokens from ANY holder's account without asking.", { checklist_item: 3 }));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "defaultAccountState") {
        var state = get(st, "accountState");
        detail = { account_state: state };
        if (state === "frozen") {
          flags.push(flag("DEFAULT_ACCOUNT_FROZEN", "high", "New token accounts start frozen",
            "Every new token account is created frozen and must be thawed by the freeze authority " +
            "before it can move tokens. The freeze authority decides who can use the token."));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "nonTransferable") {
        detail = {};
        flags.push(flag("NON_TRANSFERABLE", "high", "Token is non-transferable",
          "Holders cannot transfer this token to another wallet (only burn it). Intended for soulbound " +
          "tokens; for a tradeable asset it means it cannot be sold.", { checklist_item: 3 }));
        table.push(assessmentRow(name, "flagged", detail));
      } else if (name === "mintCloseAuthority") {
        var ca = get(st, "closeAuthority");
        detail = { close_authority: ca };
        if (ca) {
          flags.push(flag("MINT_CLOSE_AUTHORITY", "warn", "Mint close authority is set",
            ca + " can close the mint account once its supply is 0, which removes the token's mint " +
            "record from the chain."));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "pausableConfig" || name === "pausable") {
        detail = { authority: get(st, "authority") };
        flags.push(flag("T22_PAUSABLE", "warn", "Pausable extension present",
          "The pause authority can halt all transfers and mints. Included because it has a similar " +
          "effect to a freeze."));
        table.push(assessmentRow(name, "flagged", detail));
      } else if (name === "metadataPointer") {
        var auth = get(st, "authority");
        detail = { authority: auth, metadata_address: get(st, "metadataAddress") };
        if (auth) {
          flags.push(flag("METADATA_POINTER_AUTHORITY", "warn", "Metadata pointer authority is set",
            auth + " can change the Token-2022 metadata pointer, which can retarget the account that " +
            "holds the token's name, symbol and URI."));
          table.push(assessmentRow(name, "flagged", detail));
        } else {
          table.push(assessmentRow(name, "not_flagged", detail));
        }
      } else if (name === "tokenMetadata") {
        var ua = get(st, "updateAuthority");
        detail = { update_authority: ua };
        // Mutability is also flagged from checkMetadata so METADATA_MUTABLE is not raised twice here.
        table.push(assessmentRow(name, ua ? "flagged" : "not_flagged", detail));
      } else {
        addUnassessed(name, "jsonParsed");
      }
    });

    // Raw TLV cross-check
    if (rawStatus === "unavailable") {
      flags.push(flag("T22_RAW_NOT_CHECKED", "warn", "Raw Token-2022 extensions could not be read",
        (rawNote || "The raw mint account was not available, so extensions come from jsonParsed only.") +
        " The report is incomplete: a raw-only extension would not have been seen."));
    } else if (rawStatus === "error") {
      flags.push(flag("T22_EXTENSION_MISMATCH", "warn", "Raw Token-2022 TLV could not be fully parsed",
        rawNote || "The raw extension list may be incomplete."));
    } else if (rawEntries && (rawStatus === "ok" || rawStatus === "no_extensions")) {
      var rawNames = new Set(rawEntries.map(function (e) { return canonExtName(e.name); }));
      var parsedNames = seen;
      var onlyRaw = Array.from(rawNames).filter(function (n) { return !parsedNames.has(n); }).sort();
      var onlyParsed = Array.from(parsedNames).filter(function (n) { return !rawNames.has(n); }).sort();
      if (onlyRaw.length || onlyParsed.length) {
        flags.push(flag("T22_EXTENSION_MISMATCH", "warn", "jsonParsed and raw Token-2022 extensions disagree",
          "jsonParsed-only: " + (onlyParsed.join(", ") || "(none)") + ". Raw-only: " + (onlyRaw.join(", ") || "(none)") +
          ". Raw-only types are treated as not checked, not as clear."));
      }
      rawEntries.forEach(function (e) {
        var cname = canonExtName(e.name);
        if (parsedNames.has(cname)) return;
        if (cname === "metadataPointer") {
          // A raw-only metadataPointer: try to read the authority from the TLV body.
          var rauth = nonzeroPubkey(e.data || new Uint8Array(0));
          var meta = nonzeroPubkey((e.data || new Uint8Array(0)).slice(32));
          var det = { authority: rauth, metadata_address: meta, source: "raw TLV" };
          if (rauth) {
            flags.push(flag("METADATA_POINTER_AUTHORITY", "warn", "Metadata pointer authority is set",
              rauth + " can change the Token-2022 metadata pointer (read from raw account data; " +
              "jsonParsed did not list this extension)."));
            table.push(assessmentRow(e.name, "flagged", det, e.type_id));
          } else {
            table.push(assessmentRow(e.name, "not_flagged", det, e.type_id));
          }
          parsedNames.add(cname);
        } else {
          // Present in raw only; the jsonParsed state is not visible, so it is never guessed as "not flagged".
          addUnassessed(e.name, "raw TLV only", e.type_id);
          parsedNames.add(cname);
        }
      });
    }
    return { table: table, flags: flags };
  }

  // ------------------------------------------------------------------ metadata
  function metadataPda(mint) {
    var enc = new TextEncoder();
    return U.findProgramAddress([enc.encode("metadata"), U.b58decode(C.METAPLEX_PROGRAM), U.b58decode(mint)], C.METAPLEX_PROGRAM).address;
  }

  class Reader {
    constructor(b) { this.b = b; this.i = 0; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
    take(n) {
      if (this.i + n > this.b.length) throw new ValueError("metadata account truncated");
      var v = this.b.slice(this.i, this.i + n);
      this.i += n;
      return v;
    }
    u8() { return this.take(1)[0]; }
    u16() { var v = this.take(2); return v[0] | (v[1] << 8); }
    u32() { var v = this.take(4); return (v[0] | (v[1] << 8) | (v[2] << 16)) + v[3] * 16777216; }
    pubkey() { return U.b58encode(this.take(32)); }
    string() {
      var n = this.u32();
      if (n > 10000) throw new ValueError("implausible string length");
      return new TextDecoder("utf-8").decode(this.take(n)).replace(/\0+$/, "").trim();
    }
  }

  /** Hand-parse a Metaplex Token Metadata v1 account up to is_mutable. */
  function parseMetaplex(data) {
    var r = new Reader(data);
    var key = r.u8();
    if (key !== 4) throw new ValueError("unexpected metadata account key " + key + " (expected 4 = MetadataV1)");
    var out = { update_authority: r.pubkey(), mint: r.pubkey(), name: r.string(), symbol: r.string(), uri: r.string(),
                seller_fee_basis_points: r.u16() };
    var creators = null;
    if (r.u8() === 1) {
      creators = [];
      var n = r.u32();
      for (var i = 0; i < n; i++) creators.push({ address: r.pubkey(), verified: Boolean(r.u8()), share: r.u8() });
    }
    out.creators = creators;
    out.primary_sale_happened = Boolean(r.u8());
    out.is_mutable = Boolean(r.u8());
    return out;
  }

  async function checkMetadata(rpc, mint, token2022Exts) {
    var flags = [];
    var md = { status: "not_found", pda: null };
    var exts = token2022Exts || [];
    for (var k = 0; k < exts.length; k++) {
      var e = exts[k];
      if (e.extension === "tokenMetadata") {
        var st = get(e, "state") || {};
        var ua = get(st, "updateAuthority");
        Object.assign(md, { status: "embedded", source: "token-2022 tokenMetadata extension", name: get(st, "name"),
                            symbol: get(st, "symbol"), uri: get(st, "uri"), update_authority: ua, is_mutable: Boolean(ua) });
        if (ua) {
          flags.push(flag("METADATA_MUTABLE", "warn", "Embedded metadata can be changed",
            ua + " is the update authority of the Token-2022 embedded metadata and can change the name, " +
            "symbol and URI.", { checklist_item: 11 }));
        }
        return { result: md, flags: flags };
      }
    }
    var pda = metadataPda(mint);
    md.pda = pda;
    var res = await rpc.call("getAccountInfo", [pda, rpcConfig("base64")]);
    var val = get(res, "value");
    if (!val) {
      md.note = "No Metaplex metadata account at the derived address. The token may carry its name elsewhere.";
      flags.push(flag("METADATA_NOT_FOUND", "info", "No Metaplex metadata account found",
        "Nothing was found at the Metaplex metadata address, so mutability and update authority are " +
        "unknown. Wallets may show no name or symbol."));
      return { result: md, flags: flags };
    }
    if (val.owner !== C.METAPLEX_PROGRAM) throw new RpcError("account at the metadata address is not owned by the Metaplex program");
    var raw = b64decode(val.data[0]);
    var parsed = parseMetaplex(raw);
    if (parsed.mint !== mint) throw new RpcError("metadata account points at a different mint");
    Object.assign(md, { status: "found", source: "Metaplex Token Metadata" }, parsed);
    if (parsed.is_mutable) {
      flags.push(flag("METADATA_MUTABLE", "warn", "Metadata is mutable",
        "The update authority " + parsed.update_authority + " can change the token's name, symbol, image link and creators. Many " +
        "legitimate projects leave this on.", { checklist_item: 11 }));
    } else {
      flags.push(flag("METADATA_IMMUTABLE", "info", "Metadata is immutable",
        "The Metaplex metadata can no longer be changed. (Update authority on record: " + parsed.update_authority + ".)"));
    }
    return { result: md, flags: flags };
  }

  // ------------------------------------------------------------------ owners and concentration
  function classifyOwner(address, acct) {
    if (has(C.BURN_OWNERS, address)) return ["burn", C.BURN_OWNERS[address]];
    if (has(C.KNOWN_OWNERS, address)) return ["program", C.KNOWN_OWNERS[address]];
    var curve;
    try {
      var b = U.b58decode(address);
      var padded = new Uint8Array(32);
      if (b.length <= 32) padded.set(b, 32 - b.length); else padded = b; // Python rjust(32): never truncates
      curve = U.onCurve(padded);
    } catch (e) {
      if (e instanceof ValueError) curve = null; else throw e;
    }
    if (acct === null || acct === undefined) {
      if (curve === false) return ["program", "PDA with no account data (off the ed25519 curve)"];
      return ["wallet", null];
    }
    if (get(acct, "owner") !== C.SYSTEM_PROGRAM) return ["program", "owned by program " + get(acct, "owner")];
    if (curve === false) return ["program", "system-owned PDA (off the ed25519 curve)"];
    return ["wallet", null];
  }

  /** getTokenLargestAccounts + owner resolution. Returns {rows, resolved, note}. */
  async function resolveHolders(rpc, mintAddr) {
    var res = await rpc.call("getTokenLargestAccounts", [mintAddr, { commitment: "finalized" }]);
    var accts = get(res, "value") || [];
    var rows = accts.map(function (a) {
      return { token_account: a.address, raw: BigInt(a.amount), owner: null, owner_kind: "unknown", owner_label: null };
    });
    if (!rows.length) return { rows: rows, resolved: true, note: null };
    var note = null;
    try {
      var r1 = await rpc.call("getMultipleAccounts", [rows.map(function (x) { return x.token_account; }), rpcConfig("jsonParsed")]);
      var vals1 = get(r1, "value") || [];
      var owners = [];
      rows.forEach(function (row, i) {
        if (i >= vals1.length) return; // zip() stops at the shorter list
        var v = vals1[i];
        try { row.owner = v.data.parsed.info.owner; if (row.owner === undefined) row.owner = null; }
        catch (e) { if (e instanceof TypeError) row.owner = null; else throw e; }
        owners.push(row.owner);
      });
      var uniq = Array.from(new Set(owners.filter(function (o) { return o; }))).sort();
      var r2 = await rpc.call("getMultipleAccounts", [uniq, rpcConfig("base64", { dataSlice: { offset: 0, length: 0 } })]);
      var vals2 = get(r2, "value") || [];
      var byOwner = new Map();
      uniq.forEach(function (o, i) { if (i < vals2.length) byOwner.set(o, vals2[i]); });
      rows.forEach(function (row) {
        if (row.owner) {
          var kl = classifyOwner(row.owner, byOwner.has(row.owner) ? byOwner.get(row.owner) : null);
          row.owner_kind = kl[0]; row.owner_label = kl[1];
        }
      });
    } catch (e) {
      if (e instanceof RpcError || e instanceof TypeError) {
        note = "Owner lookup failed (" + String(e.message).slice(0, 120) + "); owners are unresolved, so program accounts may be mixed in.";
      } else throw e;
    }
    var resolved = rows.every(function (r) { return r.owner; });
    if (!resolved && note === null) note = "Some token accounts could not be resolved to an owner.";
    return { rows: rows, resolved: resolved, note: note };
  }

  function sumRaw(items) { return items.reduce(function (a, g) { return a + g.raw; }, 0n); }

  async function checkConcentration(rpc, mint, supplyRaw, decimals) {
    var supply = BigInt(supplyRaw);
    var out = { status: "ok", supply_raw: supply.toString(), accounts_seen: 0 };
    var flags = [];
    if (supply === 0n) {
      out.status = "skipped";
      out.note = "Supply is 0, so there are no holders to measure.";
      return { result: out, flags: flags };
    }
    var rh = await resolveHolders(rpc, mint);
    var rows = rh.rows, resolved = rh.resolved, note = rh.note;
    out.accounts_seen = rows.length;
    out.owners_resolved = resolved;
    var notes = ["getTokenLargestAccounts returns at most the 20 largest token accounts. Shares below are of total supply and " +
                 "cover only those accounts; holders beyond the 20 largest are not visible."];
    if (note) notes.push(note);
    // aggregate by owner (one wallet can hold several token accounts)
    var groups = new Map();
    rows.forEach(function (r) {
      var k = r.owner || r.token_account;
      if (!groups.has(k)) groups.set(k, { owner: r.owner, kind: r.owner_kind, label: r.owner_label, raw: 0n, token_accounts: [] });
      var g = groups.get(k);
      g.raw += r.raw;
      g.token_accounts.push(r.token_account);
    });
    var holders = Array.from(groups.values()).sort(function (a, b) { return a.raw > b.raw ? -1 : (a.raw < b.raw ? 1 : 0); });
    function share(items, n) { return pct(sumRaw(items.slice(0, n)), supply); }
    var nonProgram = resolved ? holders.filter(function (g) { return g.kind === "wallet"; }) : null;
    Object.assign(out, {
      all_top1_pct: share(holders, 1), all_top10_pct: share(holders, 10),
      nonprogram_top1_pct: nonProgram !== null ? share(nonProgram, 1) : null,
      nonprogram_top10_pct: nonProgram !== null ? share(nonProgram, 10) : null,
      burned_pct: resolved ? pct(sumRaw(holders.filter(function (g) { return g.kind === "burn"; })), supply) : null,
      program_controlled_pct: resolved ? pct(sumRaw(holders.filter(function (g) { return g.kind === "program"; })), supply) : null,
      top_holders: holders.map(function (g) {
        return { owner: g.owner, kind: g.kind, label: g.label, amount_ui: fmtAmount(g.raw, decimals), pct: pct(g.raw, supply),
                 token_accounts: g.token_accounts };
      })
    });
    notes.push("'program' means the owner is a program-controlled address (a PDA or an account owned by a program): " +
               "AMM pools and bonding curves, but also multisigs, vesting or staking vaults. Treat the 'excluding " +
               "program-controlled' numbers as a lower bound on concentration. Exchange wallets look like ordinary wallets.");
    out.notes = notes;

    if (resolved) {
      var t1 = out.nonprogram_top1_pct, t10 = out.nonprogram_top10_pct;
      var basis = "excluding program-controlled and burn addresses";
      if (t10 !== null && t10 > C.TOP10_MAX_PCT) {
        flags.push(flag("TOP10_CONCENTRATION", "high", "Top 10 wallets hold " + pyFixed(t10, 1) + "% of supply",
          "The 10 largest wallet holders visible (" + basis + ") hold " + pyFixed(t10, 1) + "% of total supply, above the " +
          pyFixed(C.TOP10_MAX_PCT, 0) + "% threshold.", { checklist_item: 7 }));
      }
      if (t1 !== null && t1 > C.TOP1_MAX_PCT) {
        flags.push(flag("TOP1_HOLDER", "high", "Largest wallet holds " + pyFixed(t1, 1) + "% of supply",
          "A single wallet (" + nonProgram[0].owner + ") holds " + pyFixed(t1, 1) + "% of total supply, above the " +
          pyFixed(C.TOP1_MAX_PCT, 0) + "% threshold.", { checklist_item: 7 }));
      }
      if (holders.length && holders[0].kind === "program") {
        var g0 = holders[0];
        flags.push(flag("TOP_HOLDER_IS_PROGRAM", "info", "Largest holder is program-controlled",
          "The largest holder (" + g0.owner + ", " + g0.label + ") holds " + pyFixed(pct(g0.raw, supply), 1) + "% of supply. It may be a liquidity pool or bonding " +
          "curve, or it may be a team multisig or vesting vault; this tool cannot tell which."));
      }
    } else {
      var a1 = out.all_top1_pct, a10 = out.all_top10_pct;
      if (a10 !== null && a10 > C.TOP10_MAX_PCT) {
        flags.push(flag("TOP10_CONCENTRATION", "warn", "Top 10 accounts hold " + pyFixed(a10, 1) + "% of supply",
          "Owners could not be resolved, so this figure may include pool or program accounts.", { checklist_item: 7 }));
      }
    }
    flags.push(flag("HOLDERS_PARTIAL_VIEW", "info", "Holder data covers the 20 largest accounts only",
      "The RPC does not return a full holder list, so concentration is based on the largest token " +
      "accounts. Supply split across many small accounts is not visible."));
    return { result: out, flags: flags };
  }

  // ------------------------------------------------------------------ LP
  function parseRaydiumAmmV4(data) {
    if (data.length !== 752) throw new ValueError("not a Raydium AMM v4 pool account (size " + data.length + ", expected 752)");
    return { base_mint: U.b58encode(data.slice(400, 432)), quote_mint: U.b58encode(data.slice(432, 464)), lp_mint: U.b58encode(data.slice(464, 496)) };
  }

  async function checkLp(rpc, mint, lpMint, raydiumPool) {
    lpMint = lpMint || null; raydiumPool = raydiumPool || null;
    var out = { status: "unknown", pool: raydiumPool, lp_mint: lpMint };
    var flags = [];
    function unknown(reason) {
      out.status = "unknown";
      out.reason = reason;
      flags.push(flag("LP_UNKNOWN", "info", "LP burn: unknown", reason, { checklist_item: 5 }));
      return { result: out, flags: flags };
    }
    if (!lpMint && !raydiumPool) {
      return unknown("Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or " +
                     "--lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only " +
                     "on a bonding curve, there is no LP yet.");
    }
    if (raydiumPool) {
      var res = await rpc.call("getAccountInfo", [raydiumPool, rpcConfig("base64")]);
      var val = get(res, "value");
      if (!val) return unknown("The supplied pool account was not found on this RPC.");
      if (val.owner !== C.RAYDIUM_AMM_V4) {
        return unknown("The supplied pool is not owned by the Raydium AMM v4 program, which is the only pool layout " +
                       "this tool reads. Pass --lp-mint instead if you know the LP mint.");
      }
      var pool;
      try { pool = parseRaydiumAmmV4(b64decode(val.data[0])); }
      catch (e) { if (e instanceof ValueError) return unknown(e.message); throw e; }
      out.pool_mints = pool;
      if (mint !== pool.base_mint && mint !== pool.quote_mint) {
        return unknown("The supplied pool does not hold this token (its mints are " + pool.base_mint + " and " + pool.quote_mint + "), so its LP says nothing " +
                       "about this token.");
      }
      if (lpMint && lpMint !== pool.lp_mint) return unknown("--lp-mint " + lpMint + " does not match the pool's LP mint " + pool.lp_mint + ".");
      lpMint = pool.lp_mint;
      out.lp_mint = lpMint;
    }
    var lm = await fetchMint(rpc, lpMint);
    var supply = BigInt(lm.supply_raw);
    out.lp_supply_raw = lm.supply_raw;
    out.lp_supply_ui = lm.supply_ui;
    if (supply === 0n) {
      out.status = "supply_zero";
      out.reason = "The LP mint's current supply is 0: every LP token has been burned or redeemed. This tool cannot " +
                   "tell which, nor whether the pool still has reserves.";
      flags.push(flag("LP_SUPPLY_ZERO", "warn", "LP supply is 0", out.reason, { checklist_item: 5 }));
      return { result: out, flags: flags };
    }
    var rh;
    try { rh = await resolveHolders(rpc, lpMint); }
    catch (e) {
      if (e instanceof RpcError) {
        return unknown("LP holders could not be read: " + String(e.message).slice(0, 200) + ". Keyless Solana RPC nodes often restrict getTokenLargestAccounts; " +
                       "try another endpoint with --rpc-url.");
      }
      throw e;
    }
    var rows = rh.rows;
    if (!rh.resolved) return unknown("LP holders could not be resolved to owners: " + (rh.note || "unknown error"));
    function kindSum(kind) { return rows.filter(function (r) { return r.owner_kind === kind; }).reduce(function (a, r) { return a + r.raw; }, 0n); }
    var burn = kindSum("burn"), prog = kindSum("program"), wall = kindSum("wallet");
    out.burned_pct = pct(burn, supply);
    out.program_held_pct = pct(prog, supply);
    out.wallet_held_pct = pct(wall, supply);
    out.largest_holders = rows.slice().sort(function (a, b) { return a.raw > b.raw ? -1 : (a.raw < b.raw ? 1 : 0); }).slice(0, 5).map(function (r) {
      return { owner: r.owner, kind: r.owner_kind, label: r.owner_label, pct: pct(r.raw, supply) };
    });
    out.notes = ["Percentages are of the LP mint's CURRENT supply, over its 20 largest token accounts. LP tokens " +
                 "destroyed with a burn instruction are no longer in the supply and cannot be seen without " +
                 "transaction history.",
                 "Only the incinerator address and the System Program address count as 'burned'. A program-held " +
                 "balance may be a locker, but this tool does not identify lock programs or unlock dates."];
    var bp = out.burned_pct || 0;
    if (bp >= C.LP_MIN_BURNED_PCT) {
      out.status = "burned";
      flags.push(flag("LP_BURNED", "info", pyFixed(bp, 1) + "% of LP supply sits at a burn address",
        "Of the current LP supply, " + pyFixed(bp, 1) + "% is held by the incinerator/System Program address, which nobody " +
        "can spend. This says nothing about a token's other pools.", { checklist_item: 5 }));
    } else if (bp > 0) {
      out.status = "partially_burned";
      flags.push(flag("LP_PARTIALLY_BURNED", "warn", "Only " + pyFixed(bp, 1) + "% of LP supply is at a burn address",
        "The rest (wallets " + pyFixed(out.wallet_held_pct || 0, 1) + "%, program-controlled " + pyFixed(out.program_held_pct || 0, 1) + "%) is not burned. Wallet-held LP can be " +
        "withdrawn.", { checklist_item: 5 }));
    } else if ((out.wallet_held_pct || 0) > 10) {
      out.status = "not_burned";
      flags.push(flag("LP_NOT_BURNED", "high", "LP tokens are held by wallets",
        pyFixed(out.wallet_held_pct, 1) + "% of the LP supply is in ordinary wallets, which can withdraw the pool's liquidity. " +
        "Nothing at a burn address was found.", { checklist_item: 5 }));
    } else {
      out.status = "held_by_programs";
      flags.push(flag("LP_HELD_BY_PROGRAM", "warn", "LP tokens are held by program-controlled accounts",
        pyFixed(out.program_held_pct || 0, 1) + "% of the LP supply is program-controlled. It could be a lock, a vault or a farm; this tool " +
        "cannot verify which, or when it unlocks. Not treated as burned or locked.", { checklist_item: 5 }));
    }
    return { result: out, flags: flags };
  }

  // ------------------------------------------------------------------ age
  async function pageSignatures(rpc, address, maxPages, pageSize) {
    var before = null, oldest = null, total = 0, pages = 0, complete = false;
    for (var n = 0; n < maxPages; n++) {
      var params = { limit: pageSize, commitment: "finalized" };
      if (before) params.before = before;
      var sigs = (await rpc.call("getSignaturesForAddress", [address, params])) || [];
      pages += 1;
      total += sigs.length;
      if (sigs.length) { oldest = sigs[sigs.length - 1]; before = oldest.signature; }
      if (sigs.length < pageSize) { complete = true; break; }
    }
    return { oldest: oldest, total: total, pages: pages, complete: complete };
  }

  function isoSeconds(unix) { return new Date(unix * 1000).toISOString().slice(0, 19) + "Z"; }

  async function checkAge(rpc, mint, now, maxPages, pageSize, metadataPdaAddr) {
    maxPages = maxPages === undefined ? 5 : maxPages;
    pageSize = pageSize === undefined ? 1000 : pageSize;
    var out = { status: "unknown", pages_fetched: 0, page_size: pageSize, max_pages: maxPages };
    var flags = [];
    var ps = await pageSignatures(rpc, mint, maxPages, pageSize);
    var oldest = ps.oldest, total = ps.total, complete = ps.complete;
    out.pages_fetched = ps.pages;
    out.signatures_seen = total;
    var source = "mint address";
    if (!complete && metadataPdaAddr) {
      var p2 = await pageSignatures(rpc, metadataPdaAddr, maxPages, pageSize);
      var o2 = p2.oldest;
      if (p2.complete && o2 && o2.blockTime && (!oldest || !oldest.blockTime || o2.blockTime < oldest.blockTime)) {
        oldest = o2; source = "metadata account";
        out.pages_fetched += p2.pages;
        out.metadata_signatures_seen = p2.total;
      }
    }
    if (!oldest || !oldest.blockTime) {
      out.reason = "No signature with a block time was returned.";
      return { result: out, flags: flags };
    }
    var secs = (now.getTime() - oldest.blockTime * 1000) / 1000;
    out.oldest_signature = oldest.signature;
    out.oldest_block_time = isoSeconds(oldest.blockTime);
    out.age_seconds = Math.trunc(secs);
    out.age_text = ageText(secs);
    out.source = source;
    if (complete) {
      out.status = "approximate"; out.capped = false;
      out.note = "Age is measured from the oldest transaction signature the RPC returned for the mint address. " +
                 "RPC nodes can prune old history, so this can overstate how new a token is.";
      var hrs = secs / 3600;
      if (hrs < C.NEW_TOKEN_HOURS) {
        flags.push(flag("NEW_TOKEN", "warn", "Token is under " + C.NEW_TOKEN_HOURS + " hours old",
          "The oldest signature seen is " + out.age_text + " old. New tokens have little history to judge."));
      } else if (secs / 86400 < C.RECENT_TOKEN_DAYS) {
        flags.push(flag("RECENT_TOKEN", "info", "Token is under " + C.RECENT_TOKEN_DAYS + " days old",
          "The oldest signature seen is " + out.age_text + " old."));
      } else {
        flags.push(flag("AGE", "info", "Oldest signature is " + out.age_text + " old",
          "Approximate age from the oldest signature the RPC returned."));
      }
    } else if (source === "metadata account") {
      out.status = "lower_bound"; out.capped = true;
      out.note = "Paging of the mint address was capped at " + maxPages + " pages (" + total + " signatures), because busy mints have many " +
                 "transfers. The metadata account's full history was used instead: the token is AT LEAST " + out.age_text + " old " +
                 "(a mint exists before its metadata does). The real age may be longer.";
      flags.push(flag("AGE_LOWER_BOUND", "info", "Age is a lower bound: at least " + out.age_text,
        "Measured from the oldest transaction on the token's metadata account because the mint's own " +
        "history was too long to page. The real age may be longer."));
    } else {
      out.status = "capped"; out.capped = true;
      var short = Math.trunc(out.age_seconds || 0) < 3600;
      if (short) {
        out.note = "Paging stopped after " + maxPages + " pages (" + total + " signatures). Those signatures all fall within the last " + out.age_text + ", " +
                   "which only shows recent activity on a busy mint \u2014 not a useful age. The real age is unknown " +
                   "and is almost certainly much longer. Raise --max-pages to look further back, or treat age as " +
                   "not determined.";
        flags.push(flag("AGE_CAPPED", "info", "Age could not be determined (paging capped on a busy mint)",
          "The scan stopped after " + total + " signatures, all from the last " + out.age_text + ". That window is recent activity, " +
          "not the token's age."));
      } else {
        out.note = "Paging stopped after " + maxPages + " pages (" + total + " signatures) to keep the check cheap. The token is AT LEAST " + out.age_text + " old; " +
                   "its real age is not known. Raise --max-pages to look further back.";
        flags.push(flag("AGE_CAPPED", "info", "Age is a lower bound: at least " + out.age_text,
          "Paging was capped at " + total + " signatures, so only the newest activity was seen."));
      }
    }
    return { result: out, flags: flags };
  }

  // ------------------------------------------------------------------ analyze (analyze.py)
  /** Run every check and return a JSON-serialisable report. Only a failure to read the mint itself throws.
   * opts: rpcUrl, lpMint, raydiumPool, maxPages, now (Date), onProgress(name). */
  async function checkToken(rpc, mint, opts) {
    opts = opts || {};
    var lpMint = opts.lpMint || null, raydiumPool = opts.raydiumPool || null;
    var maxPages = opts.maxPages === undefined ? 5 : opts.maxPages;
    var progress = opts.onProgress || function () {};
    [["mint", mint], ["lp_mint", lpMint], ["raydium_pool", raydiumPool]].forEach(function (p) {
      if (p[1] !== null && !U.isPubkey(p[1])) throw new ValueError(p[0] + " is not a valid Solana address: '" + p[1] + "'");
    });
    var now = opts.now || new Date();
    progress("mint");
    var m = await fetchMint(rpc, mint);
    var flags = mintFlags(m);
    var notChecked = [];

    var extTable = null;
    if (m.program === "Token-2022") {
      var t = token2022Checks(m.extensions, m._raw_entries, m.raw_status, m.raw_note);
      extTable = t.table;
      flags = flags.concat(t.flags);
    }

    async function run(name, fn) {
      progress(name);
      try {
        var r = await fn();
        r.flags.forEach(function (f) { flags.push(f); });
        return r.result;
      } catch (e) {
        var reason;
        if (e instanceof RpcError || e instanceof ValueError) {
          reason = String(e.message).slice(0, 300);
          if (e instanceof RpcError && (name === "concentration" || name === "lp")) {
            reason += ". Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.";
          }
        } else {
          // The Python tool would crash here. In a page, an unexpected response shape must still never read as "no flag".
          reason = "unexpected RPC response shape (" + String(e && e.message).slice(0, 150) + ")";
        }
        notChecked.push({ check: name, reason: reason });
        flags.push(flag(name.toUpperCase() + "_NOT_CHECKED", "info", name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() + " could not be checked", reason));
        return { status: "error", reason: reason };
      }
    }

    var metadata = await run("metadata", function () { return checkMetadata(rpc, mint, m.program === "Token-2022" ? m.extensions : null); });
    var conc = await run("concentration", function () { return checkConcentration(rpc, mint, m.supply_raw, m.decimals); });
    var lp = await run("lp", function () { return checkLp(rpc, mint, lpMint, raydiumPool); });
    var age = await run("age", function () {
      return checkAge(rpc, mint, now, maxPages, 1000, metadata.status === "found" ? metadata.pda : null);
    });

    flags.sort(function (a, b) { return SEV_ORDER[a.severity] - SEV_ORDER[b.severity]; });
    var counts = {};
    ["high", "warn", "info"].forEach(function (s) { counts[s] = flags.filter(function (f) { return f.severity === s; }).length; });
    return {
      schema: SCHEMA,
      tool: "sol-token-check",
      tool_version: VERSION,
      generated_at: now.toISOString().slice(0, 19) + "Z",
      rpc_host: opts.rpcUrl ? redactUrl(opts.rpcUrl) : null,
      mint: mint,
      disclaimer: C.DISCLAIMER,
      token: { program: m.program, program_id: m.program_id, decimals: m.decimals, supply_raw: m.supply_raw, supply_ui: m.supply_ui, is_initialized: m.is_initialized },
      authorities: {
        mint_authority: m.mint_authority, mint_authority_status: m.mint_authority ? "present" : "revoked",
        freeze_authority: m.freeze_authority, freeze_authority_status: m.freeze_authority ? "present" : "revoked"
      },
      token2022_extensions: extTable,
      metadata: metadata,
      concentration: conc,
      lp: lp,
      age: age,
      flags: flags,
      flag_counts: counts,
      not_checked: notChecked.concat([
        { check: "creator/dev wallet share", reason: "Not determinable from the mint alone." },
        { check: "honeypot / sell simulation", reason: "Needs trade history or a simulation; not done." },
        { check: "liquidity depth, socials, creator history, bundled launch", reason: "Not on-chain mint facts; not done." }
      ])
    };
  }

  return {
    VERSION: VERSION, SCHEMA: SCHEMA, C: C, DEFAULT_RPC_URL: DEFAULT_RPC_URL, READ_METHODS: READ_METHODS,
    RpcError: RpcError, ValueError: ValueError, Rpc: Rpc, redactUrl: redactUrl, validateRpcUrl: validateRpcUrl,
    checkToken: checkToken, fetchMint: fetchMint, mintFlags: mintFlags, token2022Checks: token2022Checks, parseT22Tlv: parseT22Tlv,
    checkMetadata: checkMetadata, checkConcentration: checkConcentration, checkLp: checkLp, checkAge: checkAge,
    classifyOwner: classifyOwner, resolveHolders: resolveHolders, parseMetaplex: parseMetaplex, parseRaydiumAmmV4: parseRaydiumAmmV4,
    metadataPda: metadataPda, pyFixed: pyFixed, pct: pct, fmtAmount: fmtAmount, ageText: ageText, divToDouble: divToDouble
  };
});
