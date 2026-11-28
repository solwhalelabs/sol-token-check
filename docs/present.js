/* sol-token-check (web): presentation helpers that do not touch the DOM, so they can be tested in node.
 * They only reword command-line hints for the web page and decide how each check is labelled. They never
 * change a flag id, severity or title, and never turn "not checked" into "no flag". */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.STCPresent = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Command-line option names mean nothing in a browser; point at the page's fields instead.
  var REPLACEMENTS = [
    [/Pass --raydium-pool or --lp-mint to check/g, "Enter a Raydium AMM v4 pool address or an LP token mint in the optional fields to check"],
    [/Pass --lp-mint instead if you know the LP mint\./g, "Enter the LP token mint instead if you know it."],
    [/--lp-mint (\S+) does not match/g, "The LP token mint $1 does not match"],
    [/try another endpoint with --rpc-url/g, "try another endpoint in the RPC URL field"],
    [/Raise --max-pages to look further back, or treat age as not determined\./g,
     "Treat age as not determined, or use the command-line tool with a higher --max-pages."],
    [/Raise --max-pages to look further back\./g, "Use the command-line tool with a higher --max-pages to look further back."]
  ];

  function webText(s) {
    s = String(s === null || s === undefined ? "" : s);
    for (var i = 0; i < REPLACEMENTS.length; i++) s = s.replace(REPLACEMENTS[i][0], REPLACEMENTS[i][1]);
    return s;
  }

  function pct(x) { return (x === null || x === undefined) ? "n/a" : Number(x).toFixed(2) + "%"; }

  function ageRow(age) {
    age = age || {};
    if (!age.age_text) return "unknown";
    if (age.capped && (age.age_seconds || 0) < 3600)
      return "unknown (paging capped on a busy mint; " + (age.signatures_seen || "?") + " signatures spanned " + age.age_text + ", which is not a useful age)";
    if (age.capped) return "at least " + age.age_text + " (paging capped, real age unknown)";
    return "about " + age.age_text;
  }

  /** One row per check: {check, state: "checked" | "partial" | "not_checked" | "n/a", detail}. Never labels a failed check as clear. */
  function checkStatuses(r) {
    var rows = [];
    rows.push({ check: "Mint and freeze authority", state: "checked", detail: "Read from the mint account." });
    if (r.token2022_extensions === null || r.token2022_extensions === undefined) {
      rows.push({ check: "Token-2022 extensions", state: "n/a", detail: "Original SPL Token program: it has no extensions." });
    } else {
      var nc = r.token2022_extensions.filter(function (e) { return e.assessment === "not_checked"; }).length;
      var rawBad = (r.flags || []).some(function (f) { return f.id === "T22_RAW_NOT_CHECKED" || f.id === "T22_EXTENSION_MISMATCH"; });
      if (nc || rawBad) rows.push({ check: "Token-2022 extensions", state: "partial", detail: (nc ? nc + " extension(s) this tool does not interpret are listed as not checked. " : "") + (rawBad ? "The raw-bytes cross-check did not fully agree or run (see flags)." : "") });
      else rows.push({ check: "Token-2022 extensions", state: "checked", detail: r.token2022_extensions.length + " extension(s) read and cross-checked against the raw account bytes." });
    }
    var md = r.metadata || {};
    if (md.status === "error") rows.push({ check: "Metadata", state: "not_checked", detail: md.reason });
    else rows.push({ check: "Metadata", state: "checked", detail: md.status === "not_found" ? "No metadata account found (mutability unknown, not \"none\")." : md.status === "embedded" || md.status === "found" ? (md.is_mutable ? "Mutable." : "Immutable.") : String(md.status) });
    var c = r.concentration || {};
    if (c.status === "ok") rows.push({ check: "Holder concentration", state: "checked", detail: "20 largest token accounts only; shares are lower bounds." });
    else if (c.status === "skipped") rows.push({ check: "Holder concentration", state: "n/a", detail: c.note });
    else rows.push({ check: "Holder concentration", state: "not_checked", detail: c.reason || "unavailable" });
    var lp = r.lp || {};
    if (lp.status === "error") rows.push({ check: "LP burn", state: "not_checked", detail: lp.reason });
    else if (lp.status === "unknown") rows.push({ check: "LP burn", state: "not_checked", detail: lp.reason });
    else rows.push({ check: "LP burn", state: "checked", detail: "Status: " + lp.status + "." });
    var age = r.age || {};
    if (age.status === "error") rows.push({ check: "Age", state: "not_checked", detail: age.reason });
    else if (age.status === "unknown") rows.push({ check: "Age", state: "not_checked", detail: age.reason || "No block time returned." });
    else if (age.status === "capped" && (age.age_seconds || 0) < 3600) rows.push({ check: "Age", state: "not_checked", detail: ageRow(age) });
    else if (age.capped) rows.push({ check: "Age", state: "partial", detail: ageRow(age) });
    else rows.push({ check: "Age", state: "checked", detail: ageRow(age) });
    return rows;
  }

  return { webText: webText, pct: pct, ageRow: ageRow, checkStatuses: checkStatuses };
});
