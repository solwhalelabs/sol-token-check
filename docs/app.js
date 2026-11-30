// sol-token-check (web): the page. Reads a Solana token's on-chain data through a read-only RPC and shows
// facts and flags. No wallet, no signing, no storage, no analytics. All text is inserted with textContent, so strings
// that come from the chain (token names, URIs) cannot inject markup.
(function () {
  "use strict";
  var STC = window.STC, U = window.STCUtil, P = window.STCPresent;
  var $ = function (id) { return document.getElementById(id); };
  var out = $("out"), errBox = $("error"), statusEl = $("status"), go = $("go");

  $("rpc").value = STC.DEFAULT_RPC_URL;
  // Top holders: the keyless default RPC refuses getTokenLargestAccounts, so with the default RPC that one read
  // goes through our server (read-only; it forwards only that call to a Solana RPC provider). A custom RPC URL
  // is used for everything, Top holders included.
  var HOLDERS_PROXY = "https://api.solwhalelabs.com/rpc/scan";
  function withHolders(rpc, rpcUrl) {
    if (rpcUrl !== STC.DEFAULT_RPC_URL) return { rpc: rpc, via: null };
    var proxy = new STC.Rpc(HOLDERS_PROXY, { retries: 0, timeoutMs: 15000, minIntervalMs: 0 });
    return { via: "our server (api.solwhalelabs.com) to a Solana RPC provider", rpc: {
      call: function (method, params) { return method === "getTokenLargestAccounts" ? proxy.call(method, params) : rpc.call(method, params); }
    } };
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function kv(table, k, v, mono, cls) {
    var tr = el("tr"); tr.appendChild(el("th", null, k));
    var td = el("td", cls || null); td.appendChild(mono ? el("code", null, v) : document.createTextNode(String(v)));
    tr.appendChild(td); table.appendChild(tr);
  }
  // audit-10 r2 P2-5: an address as first4…last4, the full value in its title, plus a Copy button.
  function addrNodes(full) {
    var c = el("code", null, P.shortAddr(full)); c.title = full;
    var b = el("button", "linkish stc-copy", "Copy"); b.type = "button";
    b.setAttribute("aria-label", "Copy full address " + full);
    // Safety r3 N2: if the clipboard is missing or refused, say so and show the full address to select by hand.
    function failed() { c.textContent = full; c.className = "stc-addr-full"; b.textContent = "Couldn't copy. Select the address instead."; }
    b.addEventListener("click", function () {
      var n = window.navigator;
      if (n && n.clipboard && n.clipboard.writeText) n.clipboard.writeText(full).then(function () { b.textContent = "Copied"; }, failed);
      else failed();
    });
    return [c, document.createTextNode(" "), b];
  }
  function kvAddr(table, k, before, full, after) {
    var tr = el("tr"); tr.appendChild(el("th", null, k));
    var td = el("td");
    if (before) td.appendChild(document.createTextNode(before));
    addrNodes(full).forEach(function (n) { td.appendChild(n); });
    if (after) td.appendChild(document.createTextNode(after));
    tr.appendChild(td); table.appendChild(tr);
  }
  // Safety r3 N1: text with addresses in it, each address short, with its title and a Copy button.
  function withAddrs(tag, cls, text) {
    var e = el(tag, cls);
    P.splitAddrs(text).forEach(function (part) {
      if (part.a) addrNodes(part.a).forEach(function (n) { e.appendChild(n); });
      else e.appendChild(document.createTextNode(part.t));
    });
    return e;
  }
  function section(title) { out.appendChild(el("h2", null, title)); }
  function fail(msg) { out.textContent = ""; errBox.textContent = msg; errBox.hidden = false; }

  function render(r, opts) {
    opts = opts || {};
    out.textContent = "";
    var pct = P.pct;
    var t = r.token, a = r.authorities, fc = r.flag_counts, c = r.concentration, md = r.metadata || {};
    var holdersNote = false;

    var head = el("h2", "stc-result-h", (md.name || md.symbol) ? "Result: " + [md.name, md.symbol ? "(" + md.symbol + ")" : ""].filter(Boolean).join(" ") : "Result");
    head.id = "result-h"; head.tabIndex = -1;
    out.appendChild(head);
    var mintLine = el("p", "stc-mint"); addrNodes(r.mint).forEach(function (n) { mintLine.appendChild(n); }); out.appendChild(mintLine);
    out.appendChild(el("p", "muted", P.checkedAt(opts.checkedAt || new Date())));
    var issuer = P.issuerNote(r.mint);
    if (issuer) out.appendChild(el("p", "card stc-issuer", issuer));

    section("Summary");
    var holdersOk = c && (c.status === "ok" || c.status === "skipped");
    // r7: the holder-list note is said once under Summary, so its flag is not repeated as a finding card (the id stays in Technical details).
    var shown = r.flags.filter(function (f) { return holdersOk || f.id !== "CONCENTRATION_NOT_CHECKED"; });
    var nInfo = shown.filter(function (f) { return f.severity === "info"; }).length;
    if (shown.length === r.flags.length) nInfo = fc.info;
    var s = el("table");
    kv(s, "Findings", fc.high + " high, " + fc.warn + " warning" + (fc.warn === 1 ? "" : "s") + ", " + nInfo + " note" + (nInfo === 1 ? "" : "s"));
    kv(s, "Token program", t.program === "Token-2022" ? "Token-2022 (the newer token program, with optional extensions)" : "Original SPL token program");
    kv(s, "Supply", P.groupNum(t.supply_ui) + " tokens");
    if (a.mint_authority) kvAddr(s, "Mint authority", "Active: ", a.mint_authority, " can create new tokens");
    else kv(s, "Mint authority", "Revoked: no one can create new tokens");
    if (a.freeze_authority) kvAddr(s, "Freeze authority", "Active: ", a.freeze_authority, " can freeze holders' tokens");
    else kv(s, "Freeze authority", "Revoked: no one can freeze holders' tokens");
    if (c && c.status === "ok") {
      kv(s, "Top holders", "Largest holder " + pct(c.all_top1_pct) + ", top 10 " + pct(c.all_top10_pct) + " of supply");
      // Only when we could tell wallets from pools; never print "n/a" to a visitor.
      if (c.nonprogram_top1_pct != null && c.nonprogram_top10_pct != null)
        kv(s, "Top holders (wallets only)", "Largest " + pct(c.nonprogram_top1_pct) + ", top 10 " + pct(c.nonprogram_top10_pct) + ", leaving out pools and other programs");
    } else if (c && c.status === "skipped") {
      kv(s, "Top holders", P.humanText(c.note || "Not applicable."));
    } else {
      holdersNote = true;   // no Top holders row; one quiet line under the table instead
    }
    if ((md.status === "found" || md.status === "embedded") && md.is_mutable && md.update_authority) kvAddr(s, "Metadata", "Can still be changed by ", md.update_authority, "");
    else kv(s, "Metadata", (md.status === "found" || md.status === "embedded")
      ? (md.is_mutable ? "Can still be changed" : "Locked: the name, symbol and image can't change")
      : (md.status === "error" ? "Could not be checked" : (md.status === "not_found" ? "No metadata found" : "Unknown")), false, md.status === "error" ? "nc" : null);
    var lps = r.lp && r.lp.status;
    kv(s, "LP burn", (!lps || lps === "unknown") ? "Not checked (add a pool under Advanced)" : (lps === "error" ? "Could not be checked" : P.humanText(lps)), false, (!lps || lps === "unknown" || lps === "error") ? "nc" : null);
    kv(s, "Age", P.ageRow(r.age));
    out.appendChild(s);
    if (holdersNote) out.appendChild(el("p", "muted small stc-holders-note", P.TOP_HOLDERS_OFF));

    section("Findings");
    if (!shown.length) {
      out.appendChild(el("p", null, "No findings from the checks that ran. That does not mean the token is without risk."));
    }
    shown.forEach(function (f) {
      var v = P.flagView(f, r.age);
      var card = el("div", "card flag " + f.severity);
      var h = el("div");
      h.appendChild(el("span", "sev " + f.severity, P.sevLabel(f.severity)));
      h.appendChild(withAddrs("strong", null, v.title));
      card.appendChild(h);
      if (v.text) card.appendChild(withAddrs("p", null, v.text));
      out.appendChild(card);
    });

    if (r.token2022_extensions && r.token2022_extensions.length) {
      section("Token-2022 extensions");
      var x = el("table");
      r.token2022_extensions.forEach(function (e) {
        var label = e.assessment === "flagged" ? "On (see findings)" : (e.assessment === "not_checked" ? "Not checked: this tool doesn't read it yet" : "On, nothing to flag");
        kv(x, P.extName(e.name), label, false, e.assessment === "not_checked" ? "nc" : null);
      });
      out.appendChild(x);
    }

    if (c && c.status === "ok") {
      section("Largest holders");
      var ht = el("table");
      c.top_holders.slice(0, 10).forEach(function (h, i) {
        kvAddr(ht, "#" + (i + 1) + " " + pct(h.pct), "", h.owner || h.token_accounts[0], " (" + P.humanText(h.kind) + (h.label ? ": " + h.label : "") + ")");
      });
      out.appendChild(ht);
      out.appendChild(el("p", "muted small", "From the 20 largest holdings only, so a holder's real share can be higher."));
    }

    if (r.lp && r.lp.burned_pct !== null && r.lp.burned_pct !== undefined) {
      section("LP burn");
      var lt = el("table");
      kvAddr(lt, "LP token", "", r.lp.lp_mint, "");
      kv(lt, "Burned", pct(r.lp.burned_pct));
      kv(lt, "Held by programs", pct(r.lp.program_held_pct));
      kv(lt, "Held by wallets", pct(r.lp.wallet_held_pct));
      out.appendChild(lt);
    }

    var note = P.ageNote(r.age);
    if (note) { section("Age"); out.appendChild(el("p", null, note)); }

    section("What we checked");
    var ct = el("table");
    P.checkStatuses(r).forEach(function (row) {
      // r7: a Top holders list that wasn't read gets its own label, with the same amber not-checked style as LP burn (Safety r7b F1).
      var notIncluded = row.check === "Top holders" && row.state === "not_checked";
      var label = row.state === "checked" ? "Checked" : (row.state === "n/a" ? "Not applicable" : (row.state === "partial" ? "Partly checked" : (notIncluded ? "Not included in this check" : "Not checked")));
      kv(ct, row.check, label + (row.detail ? ": " + row.detail : ""), false, (row.state === "not_checked" || row.state === "partial") ? "nc" : "ok");
    });
    out.appendChild(ct);
    var nc = el("p", "muted small", "Not covered by this check: creator wallet share, sell tests, liquidity depth, socials and launch history.");
    out.appendChild(nc);

    var tech = el("details", "note stc-tech");
    tech.appendChild(el("summary", null, "Technical details"));
    tech.appendChild(el("p", "muted small", "Read at finalized commitment at " + r.generated_at + " from " + (r.rpc_host || "a Solana RPC node") +
      (opts.holdersVia && c && c.status === "ok" ? "; Top holders through " + opts.holdersVia : "") + ". Tool version " + r.tool_version + "." +
      (r.token && r.token.supply_ui != null ? " Exact supply " + r.token.supply_ui + " (" + r.token.decimals + " decimals)." : "")));
    var fl = el("ul");
    r.flags.forEach(function (f) { fl.appendChild(el("li", "muted small", f.id + " (" + f.severity + ")")); });
    if (r.flags.length) { tech.appendChild(el("p", "muted small", "Flag ids, as in the command-line tool:")); tech.appendChild(fl); }
    out.appendChild(tech);
  }

  function clearResult() { out.textContent = ""; }
  function showResult() {
    var h = $("result-h"); if (!h) return;
    var header = document.querySelector(".site-header");
    var off = header ? header.getBoundingClientRect().height : 0;
    var top = out.getBoundingClientRect().top + window.pageYOffset - off - 12;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try { window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" }); } catch (e) { window.scrollTo(0, Math.max(0, top)); }
    try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
  }

  var running = false;
  async function run() {
    if (running) return;
    errBox.hidden = true;
    var mint = $("mint").value.trim();
    var pool = $("pool").value.trim() || null, lp = $("lpmint").value.trim() || null;
    var rpcUrl = $("rpc").value.trim() || STC.DEFAULT_RPC_URL;
    if (!mint) { fail("Paste a token address first."); return; }
    if (!U.isPubkey(mint)) { fail("That doesn't look like a Solana token address. Check it and try again."); return; }
    if (pool && !U.isPubkey(pool)) { fail("The pool address is not a valid Solana address."); return; }
    if (lp && !U.isPubkey(lp)) { fail("The LP token mint is not a valid Solana address."); return; }
    var rpc;
    try { rpc = new STC.Rpc(rpcUrl); } catch (e) { fail(e.message + " (under Advanced)."); return; }
    var w = withHolders(rpc, rpcUrl);
    running = true; go.disabled = true; out.textContent = "";
    var labels = { mint: "reading the token", metadata: "reading its name and image", concentration: "reading top holders", lp: "checking LP burn", age: "working out its age" };
    try {
      var report = await STC.checkToken(w.rpc, mint, {
        rpcUrl: rpcUrl, lpMint: lp, raydiumPool: pool, now: new Date(),
        onProgress: function (name) { statusEl.textContent = "Checking: " + (labels[name] || name) + "\u2026"; }
      });
      render(report, { checkedAt: new Date(), holdersVia: w.via });
      statusEl.textContent = "Done. The result is below.";
      showResult();
    } catch (e) {
      statusEl.textContent = "";
      fail(errorText(e, rpcUrl !== STC.DEFAULT_RPC_URL));
    } finally {
      running = false; go.disabled = false;
    }
  }
  // Plain words for a failed lookup; no HTTP codes or method names.
  function errorText(e, custom) {
    var m = String((e && e.message) || "");
    if (/account not found/.test(m)) return "We couldn't find this address on Solana. Check it and try again.";
    if (/not owned by the SPL Token or Token-2022 program/.test(m)) return "This address isn't a token. Paste a token's address (its mint).";
    if (/not a mint/.test(m)) return "This is a holder's token account, not the token itself. Paste the token's address (its mint).";
    return "We couldn't reach the Solana network just now, so nothing was checked. Try again in a minute." + (custom ? " If you set a custom RPC under Advanced options, check it." : "");
  }

  go.addEventListener("click", run);
  $("mint").addEventListener("keydown", function (ev) { if (ev.key === "Enter") run(); });
  // A new address clears the old result and message, so an old result never sits under a new entry.
  $("mint").addEventListener("input", function () { if (running) return; clearResult(); errBox.hidden = true; statusEl.textContent = ""; });
  $("ex-usdc").addEventListener("click", function () { if (running) return; $("mint").value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; clearResult(); errBox.hidden = true; });
  $("ex-ray").addEventListener("click", function () { if (running) return; $("mint").value = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R"; clearResult(); errBox.hidden = true; });

  // Links such as /sol-token-check/?mint=<address> (the paste box on the home page) fill in the address and run the check.
  var linked = new URLSearchParams(location.search).get("mint");
  if (linked && U.isPubkey(linked.trim())) { $("mint").value = linked.trim(); run(); }
})();
