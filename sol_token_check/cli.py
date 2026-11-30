import argparse
import json
import os
import sys

from . import __version__
from .analyze import check_token
from .report import to_markdown
from .rpc import DEFAULT_RPC_URL, Rpc, RpcError


def build_parser():
    p = argparse.ArgumentParser(
        prog="sol-token-check",
        description="Read-only Solana token fact checker. Reports flags with plain explanations; no score, no verdict. "
                    "A report with no flags does not mean a token is without risk.")
    p.add_argument("mint", help="token mint address")
    p.add_argument("--rpc-url", default=os.environ.get("SOL_RPC_URL", DEFAULT_RPC_URL),
                   help="Solana RPC URL (default: %(default)s; env SOL_RPC_URL). Only its host is printed in reports.")
    p.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    p.add_argument("--raydium-pool", metavar="ADDR", help="Raydium AMM v4 pool address, to check its LP mint for burn")
    p.add_argument("--lp-mint", metavar="ADDR", help="LP token mint to check for burn")
    p.add_argument("--max-pages", type=int, default=5, help="signature pages (1000 each) to scan for age (default 5)")
    p.add_argument("--timeout", type=float, default=20, help="per-request timeout in seconds (default: %(default)s)")
    p.add_argument("--out", metavar="FILE", help="write the report to FILE instead of stdout")
    p.add_argument("--fail-on", choices=["warn", "high"], help="exit 1 if any flag of this severity or worse is raised")
    p.add_argument("--version", action="version", version="sol-token-check " + __version__)
    return p


def main(argv=None, rpc=None, stdout=None):
    args = build_parser().parse_args(argv)
    stdout = stdout or sys.stdout
    if not 1 <= args.max_pages <= 50:
        print("error: --max-pages must be between 1 and 50", file=sys.stderr)
        return 2
    try:
        rpc = rpc or Rpc(args.rpc_url, timeout=args.timeout)
        report = check_token(rpc, args.mint, rpc_url=args.rpc_url, lp_mint=args.lp_mint,
                             raydium_pool=args.raydium_pool, max_pages=args.max_pages)
    except (ValueError, RpcError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 2
    text = json.dumps(report, indent=2) + "\n" if args.json else to_markdown(report)
    if args.out:
        with open(args.out, "w") as f:
            f.write(text)
    else:
        stdout.write(text)
    if args.fail_on:
        bad = {"high"} if args.fail_on == "high" else {"high", "warn"}
        if any(f["severity"] in bad for f in report["flags"]):
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
