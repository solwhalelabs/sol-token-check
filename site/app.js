// Renders a saved sol-token-check JSON report. No network access: no fetch, no XHR, no remote scripts.
// All text is inserted with textContent, so strings from the chain (token names, URIs) cannot inject markup.
(function () {
  "use strict";
  var out = document.getElementById("out");
  var errBox = document.getElementById("error");

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function pct(x) { return (x === null || x === undefined) ? "n/a" : Number(x).toFixed(2) + "%"; }
  function kv(table, k, v, mono) {
    var tr = el("tr"); tr.appendChild(el("th", null, k));
    var td = el("td"); td.appendChild(mono ? el("code", null, v) : document.createTextNode(String(v)));
    tr.appendChild(td); table.appendChild(tr);
  }
  function section(title) { out.appendChild(el("h2", null, title)); }

  function render(r) {
    out.textContent = "";
    errBox.hidden = true;
    document.getElementById("disclaimer").textContent = r.disclaimer;

    out.appendChild(el("h2", null, "Token"));
    out.appendChild(el("code", null, r.mint));
    out.appendChild(el("p", "muted", "Report generated " + r.generated_at + " from " + (r.rpc_host || "an RPC") +
      " by sol-token-check " + r.tool_version + "."));

    var fc = r.flag_counts, a = r.authorities, t = r.token;
    section("Summary");
    var s = el("table");
    kv(s, "Flags", fc.high + " high, " + fc.warn + " warn, " + fc.info + " info (counts, not a score)");
    kv(s, "Program", t.program);
    kv(s, "Supply / decimals", t.supply_ui + " / " + t.decimals);
    kv(s, "Mint authority", a.mint_authority_status + (a.mint_authority ? ": " + a.mint_authority : ""));
    kv(s, "Freeze authority", a.freeze_authority_status + (a.freeze_authority ? ": " + a.freeze_authority : ""));
    var c = r.concentration;
    if (c && c.status === "ok") {
      kv(s, "Top-1 / top-10 (all owners)", pct(c.all_top1_pct) + " / " + pct(c.all_top10_pct));
      kv(s, "Top-1 / top-10 (excl. program-controlled)", pct(c.nonprogram_top1_pct) + " / " + pct(c.nonprogram_top10_pct));
    } else {
      kv(s, "Concentration", "not checked: " + ((c && (c.reason || c.note)) || "unavailable"));
    }
    var md = r.metadata || {};
    kv(s, "Metadata", (md.status === "found" || md.status === "embedded")
      ? (md.is_mutable ? "mutable" : "immutable") + "; update authority " + md.update_authority : (md.status || "unknown"));
    kv(s, "LP burn", (r.lp && r.lp.status) || "unknown");
    var age = r.age || {};
    var ageRow = "unknown";
    if (age.age_text) {
      if (age.capped && (age.age_seconds || 0) < 3600) {
        ageRow = "unknown (paging capped on a busy mint; " + (age.signatures_seen || "?") + " signatures spanned " + age.age_text + ", which is not a useful age)";
      } else if (age.capped) {
        ageRow = "at least " + age.age_text + " (paging capped, real age unknown)";
      } else {
        ageRow = "about " + age.age_text;
      }
    }
    kv(s, "Age", ageRow);
    out.appendChild(s);

    section("Flags");
    if (!r.flags.length) out.appendChild(el("p", null, "No flags raised. That does not mean the token is without risk."));
    r.flags.forEach(function (f) {
      var card = el("div", "card flag " + f.severity);
      var h = el("div");
      h.appendChild(el("span", "sev " + f.severity, f.severity));
      h.appendChild(el("strong", null, f.title));
      h.appendChild(document.createTextNode(" "));
      h.appendChild(el("span", "id", f.id));
      card.appendChild(h);
      card.appendChild(el("p", null, f.explanation));
      out.appendChild(card);
    });

    if (r.token2022_extensions && r.token2022_extensions.length) {
      section("Token-2022 extensions");
      var x = el("table");
      r.token2022_extensions.forEach(function (e) {
        var assess = e.assessment || (e.risky ? "flagged" : "not_flagged");
        var label = assess === "flagged" ? "flagged" : (assess === "not_checked" ? "not checked" : "assessed, not flagged");
        kv(x, e.name, label);
      });
      out.appendChild(x);
    }

    if (c && c.status === "ok") {
      section("Largest holders (up to 20 accounts visible)");
      var ht = el("table");
      c.top_holders.slice(0, 10).forEach(function (h, i) {
        kv(ht, "#" + (i + 1) + " " + pct(h.pct), (h.owner || h.token_accounts[0]) + " [" + h.kind + (h.label ? ": " + h.label : "") + "]", true);
      });
      out.appendChild(ht);
      var ul = el("ul"); (c.notes || []).forEach(function (n) { ul.appendChild(el("li", "muted", n)); }); out.appendChild(ul);
    }

    section("Age");
    out.appendChild(el("p", null, age.note || age.reason || "Not available."));

    section("Not checked");
    var ul2 = el("ul");
    r.not_checked.forEach(function (n) { ul2.appendChild(el("li", null, n.check + ": " + n.reason)); });
    out.appendChild(ul2);
    out.appendChild(el("p", "banner", r.disclaimer));
  }

  function fail(msg) { errBox.textContent = msg; errBox.hidden = false; }

  document.getElementById("file").addEventListener("change", function (ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var data = JSON.parse(rd.result);
        if (data.schema !== "sol-token-check/1") throw new Error("not a sol-token-check/1 report");
        render(data);
      } catch (e) { fail("Could not read that file: " + e.message); }
    };
    rd.onerror = function () { fail("Could not read that file."); };
    rd.readAsText(f);
  });

  if (window.SAMPLE_REPORT) render(window.SAMPLE_REPORT); else fail("No sample report is bundled.");
})();
