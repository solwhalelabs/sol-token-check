#!/usr/bin/env python3
"""Needs network. Runs the Python CLI and the page's JS logic (node) on the same mint and RPC, then compares the flags
(id, severity, title, explanation) and the key facts. Usage: scripts/compare_live.py MINT [--rpc-url URL] [--max-pages N]"""
import argparse
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("mint")
ap.add_argument("--rpc-url", default="https://api.mainnet-beta.solana.com")
ap.add_argument("--max-pages", default="5")
a = ap.parse_args()

py = json.loads(subprocess.check_output([sys.executable, "-m", "sol_token_check", a.mint, "--json", "--rpc-url", a.rpc_url,
                                         "--max-pages", a.max_pages], cwd=ROOT))
js = json.loads(subprocess.check_output(["node", "tests/js/live_check.js", a.mint, "--rpc", a.rpc_url, "--max-pages", a.max_pages], cwd=ROOT))


def sig(rep):
    return [(f["id"], f["severity"], f["title"], f["explanation"]) for f in rep["flags"]]


same_flags = sig(py) == sig(js)
LIVE = ("supply_raw", "supply_ui")  # supply moves between the two runs on busy mints
tok = lambda rep: {k: v for k, v in rep["token"].items() if k not in LIVE}  # noqa: E731
facts = ("authorities", "flag_counts", "not_checked")
same_facts = tok(py) == tok(js) and all(py[k] == js[k] for k in facts)
for k in ("concentration", "lp"):
    same_facts = same_facts and py[k].get("status") == js[k].get("status")
age_same = (py["age"].get("status"), py["age"].get("capped"), py["age"].get("signatures_seen")) == \
           (js["age"].get("status"), js["age"].get("capped"), js["age"].get("signatures_seen"))
print("mint %s via %s" % (a.mint, py.get("rpc_host")))
print("flags python (%d): %s" % (len(py["flags"]), ", ".join("%s/%s" % (f["id"], f["severity"]) for f in py["flags"])))
print("flags js     (%d): %s" % (len(js["flags"]), ", ".join("%s/%s" % (f["id"], f["severity"]) for f in js["flags"])))
print("concentration: python=%s js=%s" % (py["concentration"].get("status"), js["concentration"].get("status")))
print("age: python=%s js=%s" % (py["age"].get("age_text"), js["age"].get("age_text")))
print("FLAGS IDENTICAL (id, severity, title, explanation): %s" % same_flags)
print("FACTS IDENTICAL (token minus live supply, authorities, counts, not_checked, statuses): %s" % same_facts)
print("AGE PAGING IDENTICAL: %s" % age_same)
if not (same_flags and same_facts and age_same):
    for p, j in zip(sig(py), sig(js)):
        if p != j:
            print("  python:", p, "\n  js:    ", j)
    sys.exit(1)
