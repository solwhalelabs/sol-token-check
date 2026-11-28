#!/usr/bin/env python3
"""Offline: rebuild examples/*.json|md and site/sample-report.js from the recorded fixtures (no network)."""
import datetime as dt
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from sol_token_check.analyze import check_token  # noqa: E402
from sol_token_check.report import to_markdown  # noqa: E402
from tests.rpc_fixture import FixtureRpc  # noqa: E402

for name in ("usdc", "pyusd", "sol-pool"):
    rpc, m = FixtureRpc.named(name)
    now = dt.datetime.strptime(m["now"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    rep = check_token(rpc, m["mint"], rpc_url=m["rpc_url"], lp_mint=m.get("lp_mint"), raydium_pool=m.get("raydium_pool"),
                      max_pages=m["max_pages"], now=now)
    with open(os.path.join(ROOT, "examples", name + ".json"), "w") as f:
        json.dump(rep, f, indent=2)
        f.write("\n")
    with open(os.path.join(ROOT, "examples", name + ".md"), "w") as f:
        f.write(to_markdown(rep))
subprocess.check_call([sys.executable, os.path.join(ROOT, "scripts", "build_site.py")])
