import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import io
import json
import re
import urllib.error
import unittest
import datetime as dt

from sol_token_check import analyze, cli, constants as C, rpc as rpcmod
from sol_token_check.analyze import check_token
from sol_token_check.report import to_markdown
from sol_token_check.rpc import Rpc, RpcError, redact_url

from tests.base import NOW, NoNetworkTestCase
from tests.rpc_fixture import FixtureRpc
from tests.synth import SynthRpc, mint_acct, plain, wallet, token_acct, metaplex_bytes

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"


def replay(name, **kw):
    rpc, meta = FixtureRpc.named(name)
    now = dt.datetime.strptime(meta["now"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    return check_token(rpc, meta["mint"], rpc_url=meta["rpc_url"], max_pages=meta["max_pages"], now=now,
                       raydium_pool=meta.get("raydium_pool"), lp_mint=meta.get("lp_mint"), **kw)


class ReportTests(NoNetworkTestCase):
    def test_saved_examples_are_reproducible_from_fixtures(self):
        for name in ("usdc", "pyusd", "sol-pool"):
            with open(os.path.join(ROOT, "examples", name + ".json")) as f:
                saved = json.load(f)
            self.assertEqual(replay(name), saved, name)
            with open(os.path.join(ROOT, "examples", name + ".md")) as f:
                self.assertEqual(to_markdown(saved), f.read())

    def test_usdc_report_shape_and_disclaimer(self):
        r = replay("usdc")
        self.assertEqual(r["schema"], "sol-token-check/1")
        self.assertEqual(r["disclaimer"], C.DISCLAIMER)
        self.assertIn("Not financial advice", r["disclaimer"])
        self.assertIn("does not mean a token is without risk", r["disclaimer"])
        for f in r["flags"]:
            self.assertIn(f["severity"], ("info", "warn", "high"))
            self.assertTrue(f["explanation"])
        self.assertEqual(r["flag_counts"], {s: sum(1 for f in r["flags"] if f["severity"] == s) for s in ("high", "warn", "info")})
        self.assertEqual([f["severity"] for f in r["flags"]], sorted((f["severity"] for f in r["flags"]), key=lambda s: ("high", "warn", "info").index(s)))
        self.assertNotIn("score", r)
        self.assertNotIn("verdict", json.dumps(r).lower().replace("with no verdict", ""))
        # the default Solana RPC refused holders that day: reported as not checked, never guessed
        self.assertEqual(r["concentration"]["status"], "error")
        self.assertIn("CONCENTRATION_NOT_CHECKED", {f["id"] for f in r["flags"]})
        self.assertEqual(r["lp"]["status"], "unknown")
        self.assertIsNone(r["token2022_extensions"])
        self.assertEqual(r["authorities"]["mint_authority_status"], "present")

    def test_markdown_contains_disclaimer_top_and_bottom_and_flags(self):
        md = to_markdown(replay("pyusd"))
        self.assertEqual(md.count(C.DISCLAIMER), 2)
        self.assertIn("[HIGH]", md)
        self.assertIn("Token-2022 extensions", md)
        self.assertIn("## Not checked", md)
        for banned in ("is safe", "audited", "guaranteed"):
            self.assertNotRegex(md.replace("does not mean a token is without risk", ""), banned)

    def test_rpc_host_only_no_path_or_key(self):
        self.assertEqual(redact_url("https://rpc.example.invalid/v2/SECRETKEY?api-key=SECRET"), "https://rpc.example.invalid")
        r = replay("usdc")
        self.assertNotIn("SECRET", json.dumps(r))

    def test_full_report_on_synthetic_spl_token_with_everything(self):
        mint, ua = wallet(1), wallet(2)
        r = SynthRpc().add_token(mint, 1_000_000_000, [(wallet(3), 400_000_000, plain()), (wallet(4), 1_000_000, plain())])
        r.accounts[__import__("sol_token_check.checks", fromlist=["x"]).metadata_pda(mint)] = {
            "owner": C.METAPLEX_PROGRAM, "raw": metaplex_bytes(ua, mint, mutable=False)}
        t = int(NOW.timestamp())
        r.add_sigs(mint, [t - 600, t - 3000])
        rep = check_token(r, mint, now=NOW)
        ids = {f["id"] for f in rep["flags"]}
        self.assertEqual(ids, {"TOP1_HOLDER", "TOP10_CONCENTRATION", "HOLDERS_PARTIAL_VIEW", "METADATA_IMMUTABLE", "LP_UNKNOWN", "NEW_TOKEN"})
        self.assertEqual(rep["authorities"]["mint_authority_status"], "revoked")
        self.assertEqual(rep["flags"][0]["severity"], "high")

    def test_invalid_addresses_rejected_before_any_rpc_call(self):
        r = SynthRpc()
        with self.assertRaises(ValueError):
            check_token(r, "not-an-address")
        with self.assertRaises(ValueError):
            check_token(r, USDC, raydium_pool="bad")
        self.assertEqual(r.calls, [])


class CliTests(NoNetworkTestCase):
    def run_cli(self, argv, name="usdc"):
        rpc, meta = FixtureRpc.named(name)
        out = io.StringIO()
        code = cli.main(argv, rpc=rpc, stdout=out)
        return code, out.getvalue()

    def test_markdown_default_and_json(self):
        code, out = self.run_cli(["--max-pages", "2", USDC])
        self.assertEqual(code, 0)
        self.assertTrue(out.startswith("# Token check:"))
        code, out = self.run_cli(["--max-pages", "2", "--json", USDC])
        data = json.loads(out)
        self.assertEqual(data["mint"], USDC)
        self.assertEqual(data["rpc_host"], "https://api.mainnet-beta.solana.com")

    def test_fail_on(self):
        self.assertEqual(self.run_cli(["--max-pages", "2", "--fail-on", "high", USDC])[0], 1)
        r = SynthRpc()
        mint = wallet(1)
        r.add_token(mint, 1000, [(wallet(3), 1, plain())] * 1)
        r.add_sigs(mint, [int(NOW.timestamp()) - 400 * 86400])
        out = io.StringIO()
        code = cli.main(["--fail-on", "high", mint], rpc=r, stdout=out)
        self.assertEqual(code, 0)

    def test_errors_exit_2(self):
        out = io.StringIO()
        self.assertEqual(cli.main(["bad"], rpc=SynthRpc(), stdout=out), 2)
        self.assertEqual(cli.main(["--max-pages", "0", USDC], rpc=SynthRpc(), stdout=out), 2)
        self.assertEqual(cli.main(["--rpc-url", "ftp://x", USDC], stdout=out), 2)

    def test_out_file(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "r.json")
            rpc, _ = FixtureRpc.named("usdc")
            self.assertEqual(cli.main(["--max-pages", "2", "--json", "--out", p, USDC], rpc=rpc), 0)
            self.assertEqual(json.load(open(p))["mint"], USDC)

    def test_help_shows_timeout_default(self):
        help_text = cli.build_parser().format_help()
        self.assertIn("--timeout", help_text)
        self.assertRegex(help_text, r"timeout.*default: 20")

    def test_default_rpc_url(self):
        self.assertEqual(rpcmod.DEFAULT_RPC_URL, "https://api.mainnet-beta.solana.com")
        os.environ.pop("SOL_RPC_URL", None)
        self.assertEqual(cli.build_parser().parse_args([USDC]).rpc_url, rpcmod.DEFAULT_RPC_URL)
        self.assertEqual(cli.build_parser().parse_args(["--rpc-url", "https://x.invalid", USDC]).rpc_url, "https://x.invalid")


class FakeResp:
    def __init__(self, obj):
        self.b = json.dumps(obj).encode()

    def read(self):
        return self.b

    def __enter__(self):
        return self

    def __exit__(self, *a):
        pass


class RpcClientTests(NoNetworkTestCase):
    def test_success_and_request_shape(self):
        seen = []

        def opener(req, timeout):
            seen.append((req.full_url, json.loads(req.data), timeout))
            return FakeResp({"jsonrpc": "2.0", "id": 1, "result": {"value": 1}})
        r = Rpc("https://rpc.example.invalid/k", opener=opener, sleep=lambda s: None)
        self.assertEqual(r.call("getAccountInfo", ["x"]), {"value": 1})
        self.assertEqual(seen[0][1]["method"], "getAccountInfo")

    def test_only_read_methods(self):
        r = Rpc("https://rpc.example.invalid", opener=lambda *a, **k: self.fail("sent"), sleep=lambda s: None)
        for m in ("sendTransaction", "requestAirdrop", "simulateTransaction", "signTransaction"):
            with self.assertRaises(RpcError):
                r.call(m, [])

    def test_retries_429_then_succeeds_and_gives_up(self):
        calls = {"n": 0}

        def opener(req, timeout):
            calls["n"] += 1
            if calls["n"] < 3:
                raise urllib.error.HTTPError(req.full_url, 429, "x", {"retry-after": "1"}, None)
            return FakeResp({"result": 5})
        r = Rpc("https://rpc.example.invalid", opener=opener, sleep=lambda s: None)
        self.assertEqual(r.call("getAccountInfo", []), 5)
        calls["n"] = -100
        with self.assertRaisesRegex(RpcError, "HTTP 429"):
            r.call("getAccountInfo", [])

    def test_method_limit_zero_fails_fast(self):
        calls = {"n": 0}

        def opener(req, timeout):
            calls["n"] += 1
            raise urllib.error.HTTPError(req.full_url, 429, "x", {"x-ratelimit-method-limit": "0"}, None)
        r = Rpc("https://rpc.example.invalid", opener=opener, sleep=lambda s: None)
        with self.assertRaisesRegex(RpcError, "does not allow getTokenLargestAccounts"):
            r.call("getTokenLargestAccounts", ["x"])
        self.assertEqual(calls["n"], 1)

    def test_jsonrpc_error_and_bad_url(self):
        r = Rpc("https://rpc.example.invalid", opener=lambda req, timeout: FakeResp({"error": {"code": -32602, "message": "Request blocked"}}),
                sleep=lambda s: None)
        with self.assertRaisesRegex(RpcError, "Request blocked"):
            r.call("getAccountInfo", [])
        for bad in ("file:///etc/passwd", "ftp://x", "not a url", ""):
            with self.assertRaises(ValueError):
                Rpc(bad)

    def test_error_messages_never_contain_the_url(self):
        def opener(req, timeout):
            raise urllib.error.URLError("https://rpc.example.invalid/SECRETKEY unreachable")
        r = Rpc("https://rpc.example.invalid/SECRETKEY", opener=opener, sleep=lambda s: None, retries=1)
        with self.assertRaises(RpcError) as cm:
            r.call("getAccountInfo", [])
        self.assertNotIn("SECRETKEY", str(cm.exception))


class ReadOnlyTests(unittest.TestCase):
    def test_source_has_no_signing_or_sending(self):
        src = ""
        for fn in os.listdir(os.path.join(ROOT, "sol_token_check")):
            if fn.endswith(".py"):
                with open(os.path.join(ROOT, "sol_token_check", fn)) as f:
                    src += f.read()
        for banned in ("sendTransaction", "requestAirdrop", "simulateTransaction", "secret_key", "private_key", "Keypair",
                       "nacl", "ed25519.sign", "import subprocess", "import socket", "eval(", "exec("):
            self.assertNotIn(banned, src, msg=banned)

    def test_read_methods_whitelist(self):
        self.assertEqual(rpcmod.READ_METHODS, {"getAccountInfo", "getMultipleAccounts", "getTokenLargestAccounts",
                                               "getSignaturesForAddress"})

    def test_stdlib_only(self):
        allowed = {"base64", "datetime", "struct", "decimal", "hashlib", "json", "time", "urllib", "argparse", "os", "sys"}
        for fn in os.listdir(os.path.join(ROOT, "sol_token_check")):
            if not fn.endswith(".py"):
                continue
            with open(os.path.join(ROOT, "sol_token_check", fn)) as f:
                lines = f.readlines()
            for line in lines:
                m = re.match(r"\s*(?:from|import)\s+([\w.]+)", line)
                if m and not m.group(1).startswith("."):
                    top = m.group(1).split(".")[0]
                    self.assertIn(top, allowed | {"sol_token_check"}, (fn, line))


class SiteTests(unittest.TestCase):
    def test_demo_page_makes_no_network_calls(self):
        def read(*p):
            with open(os.path.join(ROOT, *p)) as f:
                return f.read()
        html = read("site", "index.html")
        self.assertIn("connect-src 'none'", html)
        self.assertNotRegex(html, r"https?://")
        js = read("site", "app.js")
        for banned in ("fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "import(", "innerHTML", "eval(", "http://", "https://"):
            self.assertNotIn(banned, js, banned)
        sample = read("site", "sample-report.js")
        saved = json.loads(read("examples", "usdc.json"))
        self.assertEqual(json.loads(sample[sample.index("=") + 1:].rstrip().rstrip(";")), saved)


if __name__ == "__main__":
    unittest.main()
