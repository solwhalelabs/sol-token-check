// sol-token-check (web): the page. Reads a Solana token's on-chain data through a read-only RPC and shows
// facts and flags. No wallet, no signing, no storage, no analytics. All text is inserted with textContent, so strings
// that come from the chain (token names, URIs) cannot inject markup.
(function () {
  "use strict";
  var STC = window.STC, U = window.STCUtil, P = window.STCPresent;
  var $ = function (id) { return document.getElementById(id); };
  var out = $("out"), errBox = $("error"), statusEl = $("status"), go = $("go");

  $("rpc").value = STC.DEFAULT_RPC_URL;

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
  function section(title) { out.appendChild(el("h2", null, title)); }
  function fail(msg) { errBox.textContent = msg; errBox.hidden = false; }

  function render(r) {
    out.textContent = "";
    var pct = P.pct;
    var t = r.token, a = r.authorities, fc = r.flag_counts, c = r.concentration, md = r.metadata || {};

    out.appendChild(el("h2", null, "Result"));
    out.appendChild(el("code", null, r.mint));
    out.appendChild(el("p", "muted", "Read at finalized commitment on " + r.generated_at + " (one moment in time) from " + (r.rpc_host || "an RPC") + "."));
    out.appendChild(el("p", "banner", r.disclaimer));

    section("Summary");
    var s = el("table");
    kv(s, "Flags", fc.high + " high, " + fc.warn + " warn, " + fc.info + " info (counts of flags, not a score)");
    kv(s, "Program", t.program);
    kv(s, "Supply / decimals", t.supply_ui + " / " + t.decimals);
    kv(s, "Mint authority", a.mint_authority_status + (a.mint_authority ? ": " + a.mint_authority : ""));
    kv(s, "Freeze authority", a.freeze_authority_status + (a.freeze_authority ? ": " + a.freeze_authority : ""));
    if (c && c.status === "ok") {
      kv(s, "Top-1 / top-10 (all owners)", pct(c.all_top1_pct) + " / " + pct(c.all_top10_pct));
      kv(s, "Top-1 / top-10 (excl. program-controlled)", pct(c.nonprogram_top1_pct) + " / " + pct(c.nonprogram_top10_pct));
    } else {
      kv(s, "Concentration", "NOT CHECKED: " + P.webText((c && (c.reason || c.note)) || "unavailable"), false, "nc");
    }
    kv(s, "Metadata", (md.status === "found" || md.status === "embedded")
      ? (md.is_mutable ? "mutable" : "immutable") + "; update authority " + md.update_authority
      : (md.status === "error" ? "NOT CHECKED: " + P.webText(md.reason) : (md.status || "unknown")), false, md.status === "error" ? "nc" : null);
    kv(s, "LP burn", ((r.lp && r.lp.status) || "unknown") + (r.lp && (r.lp.status === "unknown" || r.lp.status === "error") ? " (not checked)" : ""));
    kv(s, "Age", P.ageRow(r.age));
    out.appendChild(s);

    section("What was and was not checked in this lookup");
    var ct = el("table");
    P.checkStatuses(r).forEach(function (row) {
      var label = row.state === "checked" ? "checked" : (row.state === "n/a" ? "not applicable" : (row.state === "partial" ? "PARTLY CHECKED" : "NOT CHECKED"));
      kv(ct, row.check, label + (row.detail ? ": " + P.webText(row.detail) : ""), false, (row.state === "not_checked" || row.state === "partial") ? "nc" : "ok");
    });
    out.appendChild(ct);

    section("Flags");
    if (!r.flags.length) {
      out.appendChild(el("p", null, "No flags raised by the checks that ran. That does not mean the token is without risk."));
    }
    r.flags.forEach(function (f) {
      var card = el("div", "card flag " + f.severity);
      var h = el("div");
      h.appendChild(el("span", "sev " + f.severity, f.severity));
      h.appendChild(el("strong", null, f.title));
      h.appendChild(document.createTextNode(" "));
      h.appendChild(el("span", "id", f.id));
      card.appendChild(h);
      card.appendChild(el("p", null, P.webText(f.explanation)));
      out.appendChild(card);
    });

    if (r.token2022_extensions && r.token2022_extensions.length) {
      section("Token-2022 extensions");
      var x = el("table");
      r.token2022_extensions.forEach(function (e) {
        var label = e.assessment === "flagged" ? "flagged" : (e.assessment === "not_checked" ? "NOT CHECKED" : "assessed, not flagged");
        kv(x, e.name, label, false, e.assessment === "not_checked" ? "nc" : null);
      });
      out.appendChild(x);
    }

    if (c && c.status === "ok") {
      section("Largest holders (up to 20 token accounts visible)");
      var ht = el("table");
      c.top_holders.slice(0, 10).forEach(function (h, i) {
        kv(ht, "#" + (i + 1) + " " + pct(h.pct), (h.owner || h.token_accounts[0]) + " [" + h.kind + (h.label ? ": " + h.label : "") + "]", true);
      });
      out.appendChild(ht);
      var ul = el("ul"); (c.notes || []).forEach(function (n) { ul.appendChild(el("li", "muted", n)); }); out.appendChild(ul);
    }

    if (r.lp && r.lp.burned_pct !== null && r.lp.burned_pct !== undefined) {
      section("LP burn");
      var lt = el("table");
      kv(lt, "LP mint", r.lp.lp_mint, true);
      kv(lt, "At burn address", pct(r.lp.burned_pct));
      kv(lt, "Program-controlled", pct(r.lp.program_held_pct));
      kv(lt, "Ordinary wallets", pct(r.lp.wallet_held_pct));
      out.appendChild(lt);
      var ul3 = el("ul"); (r.lp.notes || []).forEach(function (n) { ul3.appendChild(el("li", "muted", n)); }); out.appendChild(ul3);
    }

    section("Age");
    out.appendChild(el("p", null, P.webText((r.age && (r.age.note || r.age.reason)) || "Not available.")));

    section("Not checked (every report lists these)");
    var ul2 = el("ul");
    r.not_checked.forEach(function (n) { ul2.appendChild(el("li", null, n.check + ": " + P.webText(n.reason))); });
    out.appendChild(ul2);
    out.appendChild(el("p", "banner", r.disclaimer));
  }

  var running = false;
  async function run() {
    if (running) return;
    errBox.hidden = true;
    var mint = $("mint").value.trim();
    var pool = $("pool").value.trim() || null, lp = $("lpmint").value.trim() || null;
    var rpcUrl = $("rpc").value.trim() || STC.DEFAULT_RPC_URL;
    if (!mint) { fail("Paste a token address first."); return; }
    if (!U.isPubkey(mint)) { fail("That does not look like a Solana address (base58, 32 to 44 characters)."); return; }
    if (pool && !U.isPubkey(pool)) { fail("The pool address is not a valid Solana address."); return; }
    if (lp && !U.isPubkey(lp)) { fail("The LP token mint is not a valid Solana address."); return; }
    var rpc;
    try { rpc = new STC.Rpc(rpcUrl); } catch (e) { fail(e.message); return; }
    running = true; go.disabled = true; out.textContent = "";
    var labels = { mint: "reading the mint account", metadata: "reading metadata", concentration: "reading holders", lp: "checking LP", age: "reading transaction history for age" };
    try {
      var report = await STC.checkToken(rpc, mint, {
        rpcUrl: rpcUrl, lpMint: lp, raydiumPool: pool, now: new Date(),
        onProgress: function (name) { statusEl.textContent = "Checking: " + (labels[name] || name) + "\u2026"; }
      });
      render(report);
      statusEl.textContent = "Done.";
    } catch (e) {
      statusEl.textContent = "";
      var known = e instanceof STC.RpcError || e instanceof STC.ValueError;
      fail("Could not read this token: " + (known ? e.message : "unexpected response from the RPC (" + String(e && e.message).slice(0, 120) + ")") +
           ". Nothing was checked, so there is no result to show." +
           (known ? " Try a different RPC URL under Options (the official Solana mainnet RPC endpoint refuses requests from web pages)." : ""));
    } finally {
      running = false; go.disabled = false;
    }
  }

  go.addEventListener("click", run);
  $("mint").addEventListener("keydown", function (ev) { if (ev.key === "Enter") run(); });
  $("ex-usdc").addEventListener("click", function () { $("mint").value = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; });
  $("ex-ray").addEventListener("click", function () { $("mint").value = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R"; });

  // Links such as /sol-token-check/?mint=<address> (the paste box on the home page) fill in the address and run the check.
  var linked = new URLSearchParams(location.search).get("mint");
  if (linked && U.isPubkey(linked.trim())) { $("mint").value = linked.trim(); run(); }
})();
