/* sol-token-check (web): presentation helpers that do not touch the DOM, so they can be tested in node.
 * They reword the report for a first-time visitor (plain labels, no flag ids, no raw RPC errors) and decide how
 * each check is labelled. The report data itself (ids, severities) is never changed, and "not checked" never
 * becomes "no flag". */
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
    [/try another endpoint with --rpc-url/g, "try another endpoint in the Custom RPC field"],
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

  // Plain-English age. A capped scan never prints its small window as if it were the age (audit P1-6): the window
  // is what the newest transactions span, so the honest answer is "older than we could measure".
  // Busy mints: we can only page the newest history, so any number we measure is a floor. Below a year that floor says
  // nothing useful (USDC read "at least 1 day" on a pruned node), so show "Older than we could measure"; from a year up,
  // "over N years" is still true and helpful.
  function wholeYears(age) {
    if (age.age_seconds != null) return Math.floor(Number(age.age_seconds) / 31557600);
    var m = /(\d+)y\b/.exec(String(age.age_text || "")); return m ? Number(m[1]) : 0;
  }
  function boundRow(age) { var y = wholeYears(age); return y >= 1 ? "over " + y + " year" + (y === 1 ? "" : "s") : "Older than we could measure"; }
  function ageRow(age) {
    age = age || {};
    if (!age.age_text) return "unknown";
    if (age.capped || age.status === "lower_bound") return boundRow(age);
    return "about " + humanAge(age.age_text);
  }
  // "8403138159.776137" -> "8,403,138,159.78"; whole numbers keep no decimals.
  function groupNum(v) {
    var m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v == null ? "" : v).trim());
    if (!m) return String(v);
    var whole = m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var frac = (m[3] || "").slice(0, m[2] === "0" ? 6 : 2).replace(/0+$/, "");
    return m[1] + whole + (frac ? "." + frac : "");
  }
  function humanAge(t) {
    var u = { y: ["year", "years"], d: ["day", "days"], h: ["hour", "hours"], m: ["minute", "minutes"] };
    return String(t).replace(/(\d+)([ydhm])\b/g, function (_, n, k) { return n + " " + u[k][n === "1" ? 0 : 1]; });
  }
  function ageNote(age) {
    age = age || {};
    if (age.status === "lower_bound") return "This token is busy, so we couldn't read its history back to the start. The oldest record we could find, on its metadata account, is " +
      humanAge(age.age_text) + " old, and the token is older than that.";
    if (age.capped) return "This token is busy: its newest " + Number(age.signatures_seen || 0).toLocaleString("en-US") + " transactions " +
      ((age.age_seconds || 0) < 3600 ? "are all from the last hour" : "only go back " + humanAge(age.age_text)) + ", so we couldn't reach its first one. The real age is longer.";
    if (age.status === "approximate") return "Measured from the oldest transaction we could find for this token. Some history may have been pruned, so it can be older.";
    return null;
  }

  // ---- plain labels (audit P1-6: no flag ids, method names or HTTP codes in what a visitor reads) ----
  var TOP_HOLDERS_UNAVAILABLE = "Top holders are unavailable right now";
  var TOP_HOLDERS_LARGE = "Top holders can't be listed for very large tokens like USDC.";
  var CHECK_NAMES = { concentration: "Top holders", lp: "LP burn", age: "Age", metadata: "Metadata" };
  function checkName(c) { return CHECK_NAMES[c] || String(c).charAt(0).toUpperCase() + String(c).slice(1); }
  var EXT_NAMES = {
    transferFeeConfig: "Transfer fee", transferHook: "Transfer hook", permanentDelegate: "Permanent delegate", nonTransferable: "Non-transferable",
    defaultAccountState: "Default account state", mintCloseAuthority: "Mint close authority", pausableConfig: "Pausable", metadataPointer: "Metadata pointer",
    tokenMetadata: "Built-in metadata", confidentialTransferMint: "Confidential transfers", confidentialTransferFeeConfig: "Confidential transfer fees",
    interestBearingConfig: "Interest-bearing", groupPointer: "Group pointer", groupMemberPointer: "Group member pointer", tokenGroup: "Token group",
    tokenGroupMember: "Token group member", scaledUiAmountConfig: "Scaled display amount", confidentialMintBurn: "Confidential mint and burn", immutableOwner: "Immutable owner",
    memoTransfer: "Required memo", cpiGuard: "CPI guard"
  };
  function extName(n) {
    if (EXT_NAMES[n]) return EXT_NAMES[n];
    var w = String(n).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  function humanText(s) {
    s = webText(s);
    return s.replace(/\b(transferFeeConfig|transferHook|permanentDelegate|nonTransferable|defaultAccountState|mintCloseAuthority|pausableConfig|metadataPointer|tokenMetadata|confidentialTransferMint|confidentialTransferFeeConfig|interestBearingConfig|groupPointer|groupMemberPointer|tokenGroupMember|tokenGroup|scaledUiAmountConfig|confidentialMintBurn)\b/g,
      function (m) { return "\u201c" + extName(m) + "\u201d"; });
  }
  var TECH_RE = /HTTP \d{3}|getTokenLargestAccounts|getSignaturesForAddress|getMultipleAccounts|getAccountInfo|\bRPC\b|method limit|endpoint|CORS|network error|timeout|unexpected .*response/i;
  // A check that could not run, in words a visitor can act on. Raw RPC errors stay out of the page.
  function plainReason(check, reason) {
    if (check === "concentration") return TOP_HOLDERS_UNAVAILABLE + ". Try again in a minute.";
    if (!reason || TECH_RE.test(String(reason))) return "The network didn't answer this part. Try again in a minute.";
    return humanText(reason);
  }
  var SEV = { high: "High", warn: "Warning", info: "Note" };
  function sevLabel(s) { return SEV[s] || s; }
  /** Title and text of a flag as the page shows them; ids stay in the data, never in the page. */
  function flagView(f, age) {
    var id = f.id || "";
    if (id === "CONCENTRATION_NOT_CHECKED") return { title: TOP_HOLDERS_UNAVAILABLE, text: "Try again in a minute." };
    if (/_NOT_CHECKED$/.test(id)) return { title: checkName(id.replace(/_NOT_CHECKED$/, "").toLowerCase()) + " could not be checked", text: plainReason(null, f.explanation) };
    if (id === "AGE_CAPPED") return { title: "Older than we could measure", text: ageNote(age || { capped: true }) || "" };
    if (id === "AGE_LOWER_BOUND") { var b = boundRow(age || {}); return { title: b.charAt(0).toUpperCase() + b.slice(1) + (b.indexOf("over") === 0 ? " old" : ""), text: ageNote(age) || humanText(f.explanation) }; }
    if (id === "LP_UNKNOWN") return { title: "LP burn not checked", text: "Add a Raydium pool address or LP token mint under Advanced to check it. If the token trades only on a bonding curve, there is no LP yet." };
    return { title: humanText(f.title), text: humanText(f.explanation) };
  }
  // Well-known stablecoins raise two HIGH flags by design; say who issues them so a newcomer reads them right.
  var STABLES = {
    EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "Issued by Circle. Minting and freezing are normal for this kind of coin.",
    Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "Issued by Tether. Minting and freezing are normal for this kind of coin.",
    "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "Issued by Paxos for PayPal. Minting and freezing are normal for this kind of coin."
  };
  function issuerNote(mint) { return Object.prototype.hasOwnProperty.call(STABLES, mint) ? STABLES[mint] : null; }
  function checkedAt(d) {
    d = d instanceof Date ? d : new Date(d);
    var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    var off = -d.getTimezoneOffset(), tz = "UTC" + (off === 0 ? "" : (off > 0 ? "+" : "-") + Math.floor(Math.abs(off) / 60) + (Math.abs(off) % 60 ? ":" + two(Math.abs(off) % 60) : ""));
    return "Checked just now (" + d.getDate() + " " + MON[d.getMonth()] + " " + d.getFullYear() + ", " + two(d.getHours()) + ":" + two(d.getMinutes()) + " " + tz + ").";
  }

  /** One row per check: {check, state: "checked" | "partial" | "not_checked" | "n/a", detail}. Never labels a failed check as clear. */
  function checkStatuses(r) {
    var rows = [];
    rows.push({ check: "Mint and freeze authority", state: "checked", detail: "Read from the mint account." });
    if (r.token2022_extensions === null || r.token2022_extensions === undefined) {
      rows.push({ check: "Token-2022 extensions", state: "n/a", detail: "Made with the original token program, which has no extensions." });
    } else {
      var nc = r.token2022_extensions.filter(function (e) { return e.assessment === "not_checked"; }).length;
      var rawBad = (r.flags || []).some(function (f) { return f.id === "T22_RAW_NOT_CHECKED" || f.id === "T22_EXTENSION_MISMATCH"; });
      if (nc || rawBad) rows.push({ check: "Token-2022 extensions", state: "partial", detail: (nc ? nc + " extension(s) this tool does not read yet are listed as not checked. " : "") + (rawBad ? "Two ways of reading the token's settings did not fully agree (see the findings)." : "") });
      else rows.push({ check: "Token-2022 extensions", state: "checked", detail: r.token2022_extensions.length + " extension(s) read and double-checked." });
    }
    var md = r.metadata || {};
    if (md.status === "error") rows.push({ check: "Metadata", state: "not_checked", detail: plainReason("metadata", md.reason) });
    else rows.push({ check: "Metadata", state: "checked", detail: md.status === "not_found" ? "No metadata account found (mutability unknown, not \"none\")." : md.status === "embedded" || md.status === "found" ? (md.is_mutable ? "Mutable." : "Immutable.") : String(md.status) });
    var c = r.concentration || {};
    if (c.status === "ok") rows.push({ check: "Top holders", state: "checked", detail: "The 20 largest holdings only, so real shares can be higher." });
    else if (c.status === "skipped") rows.push({ check: "Top holders", state: "n/a", detail: c.note });
    else rows.push({ check: "Top holders", state: "not_checked", detail: plainReason("concentration", c.reason) });
    var lp = r.lp || {};
    if (lp.status === "error") rows.push({ check: "LP burn", state: "not_checked", detail: plainReason("lp", lp.reason) });
    else if (lp.status === "unknown") rows.push({ check: "LP burn", state: "not_checked", detail: "Add a pool address or LP token mint under Advanced to check it." });
    else rows.push({ check: "LP burn", state: "checked", detail: "Status: " + lp.status + "." });
    var age = r.age || {};
    if (age.status === "error") rows.push({ check: "Age", state: "not_checked", detail: plainReason("age", age.reason) });
    else if (age.status === "unknown") rows.push({ check: "Age", state: "not_checked", detail: "No transaction time was returned." });
    else if (age.status === "capped" && (age.age_seconds || 0) < 3600) rows.push({ check: "Age", state: "not_checked", detail: ageRow(age) + "." });
    else if (age.capped) rows.push({ check: "Age", state: "partial", detail: ageRow(age) + "." });
    else rows.push({ check: "Age", state: "checked", detail: ageRow(age) });
    return rows;
  }

  // audit-10 r2 P2-5: full Solana addresses are shown as first4…last4 so results fit a 390px screen;
  // the page keeps the full value in a title and a Copy button.
  var B58 = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
  function shortAddr(a) { a = String(a || ""); return a.length > 12 ? a.slice(0, 4) + "\u2026" + a.slice(-4) : a; }
  function shortAddrsIn(s) { return s == null ? s : String(s).replace(B58, shortAddr); }
  // Split text into plain parts and addresses, so the page can give each address a title and a Copy button.
  function splitAddrs(s) {
    var out = [], last = 0, m; s = String(s == null ? "" : s); B58.lastIndex = 0;
    while ((m = B58.exec(s))) { if (m.index > last) out.push({ t: s.slice(last, m.index) }); out.push({ a: m[0] }); last = m.index + m[0].length; }
    if (last < s.length) out.push({ t: s.slice(last) });
    return out;
  }
  return { shortAddr: shortAddr, shortAddrsIn: shortAddrsIn, splitAddrs: splitAddrs, webText: webText, pct: pct, groupNum: groupNum, ageRow: ageRow, ageNote: ageNote, humanAge: humanAge, checkStatuses: checkStatuses, plainReason: plainReason,
    checkName: checkName, extName: extName, humanText: humanText, flagView: flagView, sevLabel: sevLabel, issuerNote: issuerNote, checkedAt: checkedAt,
    TOP_HOLDERS_UNAVAILABLE: TOP_HOLDERS_UNAVAILABLE, TOP_HOLDERS_LARGE: TOP_HOLDERS_LARGE };
});
