#!/usr/bin/env python3
"""Run the checker live ONCE and save (a) a replayable RPC fixture and (b) the example report.

    python3 scripts/record_example.py MINT NAME [--rpc-url URL] [--max-pages N] [--raydium-pool ADDR] [--lp-mint ADDR]

Writes tests/fixtures/NAME.json and examples/NAME.json + examples/NAME.md. This is the only script that touches the
network; the unit tests only replay what it saved. To keep fixtures small, signature entries other than the last one
on each page are reduced to {"signature": "-", "blockTime": t}: the checker only reads the last entry's signature and
blockTime.
"""
import argparse
import datetime as dt
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from sol_token_check.analyze import check_token  # noqa: E402
from sol_token_check.report import to_markdown  # noqa: E402
from sol_token_check.rpc import DEFAULT_RPC_URL, Rpc, RpcError  # noqa: E402
from tests.rpc_fixture import key  # noqa: E402


class Recorder:
    def __init__(self, rpc):
        self.rpc, self.calls = rpc, {}

    def call(self, method, params):
        k = key(method, params)
        try:
            res = self.rpc.call(method, params)
        except RpcError as e:
            self.calls[k] = {"error": {"message": str(e), "code": e.code}}
            raise
        if method == "getSignaturesForAddress":
            slim = [{"signature": "-", "blockTime": s.get("blockTime")} for s in res]
            if res:
                slim[-1] = {"signature": res[-1]["signature"], "blockTime": res[-1].get("blockTime")}
            self.calls[k] = {"result": slim}
        else:
            self.calls[k] = {"result": res}
        return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mint")
    ap.add_argument("name")
    ap.add_argument("--rpc-url", default=DEFAULT_RPC_URL)
    ap.add_argument("--max-pages", type=int, default=2)
    ap.add_argument("--raydium-pool")
    ap.add_argument("--lp-mint")
    a = ap.parse_args()
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    rec = Recorder(Rpc(a.rpc_url))
    report = check_token(rec, a.mint, rpc_url=a.rpc_url, lp_mint=a.lp_mint, raydium_pool=a.raydium_pool,
                         max_pages=a.max_pages, now=now)
    meta = {"mint": a.mint, "now": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "max_pages": a.max_pages,
            "raydium_pool": a.raydium_pool, "lp_mint": a.lp_mint, "rpc_url": a.rpc_url.split("//")[0] + "//" + a.rpc_url.split("//")[1].split("/")[0]}
    with open(os.path.join(ROOT, "tests", "fixtures", a.name + ".json"), "w") as f:
        json.dump({"meta": meta, "calls": rec.calls}, f, indent=0, sort_keys=True)
    with open(os.path.join(ROOT, "examples", a.name + ".json"), "w") as f:
        json.dump(report, f, indent=2)
        f.write("\n")
    with open(os.path.join(ROOT, "examples", a.name + ".md"), "w") as f:
        f.write(to_markdown(report))
    print(json.dumps(report["flag_counts"]), [n["check"] for n in report["not_checked"]])


if __name__ == "__main__":
    main()
