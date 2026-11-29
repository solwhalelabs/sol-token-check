"""Markdown rendering of a report dict."""
from . import constants as C

ICON = {"high": "HIGH", "warn": "WARN", "info": "info"}


def _cell(v):
    return str(v).replace("|", "\\|").replace("\n", " ")


def to_markdown(r):
    L = []
    t, a = r["token"], r["authorities"]
    L += ["# Token check: `%s`" % r["mint"], "",
          "> **%s**" % C.DISCLAIMER, "",
          "Generated %s from `%s` with sol-token-check %s. Read-only; no keys, no transactions." % (
              r["generated_at"], r.get("rpc_host") or "an RPC", r["tool_version"]), ""]
    fc = r["flag_counts"]
    L += ["## Summary", "", "| Item | Result |", "|---|---|",
          "| Flags | %d high, %d warn, %d info (counts are not a score) |" % (fc["high"], fc["warn"], fc["info"]),
          "| Program | %s |" % t["program"],
          "| Supply / decimals | %s / %d |" % (t["supply_ui"], t["decimals"]),
          "| Mint authority | %s%s |" % (a["mint_authority_status"], " (`%s`)" % a["mint_authority"] if a["mint_authority"] else ""),
          "| Freeze authority | %s%s |" % (a["freeze_authority_status"], " (`%s`)" % a["freeze_authority"] if a["freeze_authority"] else "")]
    c = r["concentration"]
    if c.get("status") == "ok":
        def p(x):
            return "n/a" if x is None else "%.2f%%" % x
        L.append("| Top-1 / top-10 share (all owners) | %s / %s |" % (p(c["all_top1_pct"]), p(c["all_top10_pct"])))
        L.append("| Top-1 / top-10 share (excl. program-controlled) | %s / %s |" % (p(c["nonprogram_top1_pct"]), p(c["nonprogram_top10_pct"])))
    else:
        L.append("| Concentration | %s |" % _cell(c.get("note") or c.get("reason") or c.get("status")))
    md = r["metadata"]
    if md.get("status") in ("found", "embedded"):
        L.append("| Metadata | %s; update authority `%s` |" % ("mutable" if md.get("is_mutable") else "immutable", md.get("update_authority")))
    else:
        L.append("| Metadata | %s |" % _cell(md.get("status")))
    L.append("| LP burn | %s |" % r["lp"].get("status", "unknown"))
    age = r["age"]
    if not age.get("age_text"):
        age_row = "unknown"
    elif age.get("capped") and int(age.get("age_seconds") or 0) < 3600:
        age_row = "unknown (paging capped on a busy mint; %s signatures spanned %s, which is not a useful age)" % (
            age.get("signatures_seen") or "?", age["age_text"])
    elif age.get("capped"):
        age_row = "at least %s (paging capped, real age unknown)" % age["age_text"]
    else:
        age_row = "about %s" % age["age_text"]
    L.append("| Age | %s |" % _cell(age_row))
    L.append("")

    L += ["## Flags", ""]
    for f in r["flags"]:
        L.append("- **[%s] %s** (`%s`): %s" % (ICON[f["severity"]], f["title"], f["id"], f["explanation"]))
    if not r["flags"]:
        L.append("No flags raised. That does not mean the token is without risk.")
    L.append("")

    L += ["## Details", "", "### Token-2022 extensions", ""]
    ext = r.get("token2022_extensions")
    if ext is None:
        L.append("Not applicable: this mint uses the original SPL Token program, which has no extensions.")
    elif not ext:
        L.append("Token-2022 mint with no extensions.")
    else:
        L += ["| Extension | Assessment | Details |", "|---|---|---|"]
        for e in ext:
            assess = e.get("assessment") or ("yes" if e.get("risky") else "no")
            label = {"flagged": "yes", "not_flagged": "no", "not_checked": "not checked"}.get(assess, assess)
            L.append("| %s | %s | %s |" % (e["name"], label, _cell(e["details"]) if e["details"] else ""))
    L += ["", "### Holder concentration", ""]
    if c.get("status") == "ok":
        L += ["| # | Owner | Kind | Share of supply |", "|---|---|---|---|"]
        for i, h in enumerate(c["top_holders"][:10], 1):
            kind = h["kind"] + (" (%s)" % h["label"] if h.get("label") else "")
            L.append("| %d | `%s` | %s | %.2f%% |" % (i, h["owner"] or h["token_accounts"][0], _cell(kind), h["pct"]))
        L.append("")
        L += ["- " + n for n in c.get("notes", [])]
    else:
        L.append(c.get("note") or c.get("reason") or "Not available.")
    L += ["", "### Metadata", ""]
    if md.get("status") in ("found", "embedded"):
        L += ["- Source: %s" % md.get("source"), "- Name / symbol: %s / %s" % (_cell(md.get("name")), _cell(md.get("symbol"))),
              "- URI: `%s`" % _cell(md.get("uri")), "- Update authority: `%s`" % md.get("update_authority"),
              "- Mutable: %s" % ("yes" if md.get("is_mutable") else "no")]
    else:
        L.append(md.get("note") or md.get("reason") or "Not available.")
    L += ["", "### LP burn", ""]
    lp = r["lp"]
    L.append("Status: **%s**" % lp.get("status"))
    if lp.get("reason"):
        L.append("")
        L.append(lp["reason"])
    if lp.get("burned_pct") is not None:
        L += ["", "- LP mint: `%s`" % lp["lp_mint"], "- At burn address: %.2f%%" % lp["burned_pct"],
              "- Program-controlled: %.2f%%" % lp["program_held_pct"], "- Ordinary wallets: %.2f%%" % lp["wallet_held_pct"]]
        L += ["- " + n for n in lp.get("notes", [])]
    L += ["", "### Age", ""]
    if age.get("age_text"):
        L += ["- Oldest signature seen: `%s` at %s" % (age["oldest_signature"], age["oldest_block_time"]),
              "- Pages fetched: %d of max %d (%d signatures)" % (age["pages_fetched"], age["max_pages"], age["signatures_seen"]),
              "- " + age["note"]]
    else:
        L.append(age.get("reason") or "Not available.")
    L += ["", "## Not checked", ""]
    L += ["- **%s**: %s" % (n["check"], n["reason"]) for n in r["not_checked"]]
    L += ["", "---", "", C.DISCLAIMER, ""]
    return "\n".join(L)
