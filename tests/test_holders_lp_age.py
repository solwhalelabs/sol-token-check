import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import unittest

from sol_token_check import checks, constants as C
from sol_token_check.b58 import b58decode, b58encode
from sol_token_check.rpc import RpcError

from tests.base import NOW, NoNetworkTestCase
from tests.rpc_fixture import FixtureRpc
from tests.synth import SynthRpc, pda, plain, raydium_pool_bytes, wallet

MINT = wallet(100)
SYS = plain()


def conc(holders, supply, **kw):
    r = SynthRpc().add_token(MINT, supply, holders, **kw)
    return checks.check_concentration(r, MINT, str(supply), 6)


class ClassifyTests(NoNetworkTestCase):
    def test_kinds(self):
        self.assertEqual(checks.classify_owner(C.INCINERATOR, None)[0], "burn")
        self.assertEqual(checks.classify_owner(C.SYSTEM_PROGRAM, None)[0], "burn")
        self.assertEqual(checks.classify_owner("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", None)[0], "program")
        self.assertEqual(checks.classify_owner(wallet(1), SYS)[0], "wallet")
        self.assertEqual(checks.classify_owner(wallet(1), None)[0], "wallet")  # unfunded ordinary key
        self.assertEqual(checks.classify_owner(pda(1), None)[0], "program")  # PDA, no account
        self.assertEqual(checks.classify_owner(pda(1), SYS)[0], "program")  # funded PDA
        self.assertEqual(checks.classify_owner(wallet(1), plain("SomeProgram111"))[0], "program")


class ConcentrationTests(NoNetworkTestCase):
    def test_excludes_program_owners_and_aggregates_by_owner(self):
        w1, w2, pool = wallet(1), wallet(2), pda(1)
        holders = [(pool, 600_000, None), (w1, 150_000, SYS), (w2, 50_000, SYS)]
        r = SynthRpc().add_token(MINT, 1_000_000, holders)
        # a second token account for w1
        extra = b58encode(b"\x07" * 32)
        r.accounts[extra] = {"owner": C.TOKEN_PROGRAM, "parsed": {"type": "account", "info": {"owner": w1}}}
        r.largest[MINT].append((extra, 100_000))
        r.largest[MINT].sort(key=lambda x: -x[1])
        c, flags = checks.check_concentration(r, MINT, "1000000", 6)
        self.assertEqual(c["all_top1_pct"], 60.0)
        self.assertEqual(c["nonprogram_top1_pct"], 25.0)  # w1 = 150k + 100k
        self.assertEqual(c["nonprogram_top10_pct"], 30.0)
        self.assertEqual(c["program_controlled_pct"], 60.0)
        ids = self.ids(flags)
        self.assertEqual(ids["TOP1_HOLDER"]["severity"], "high")
        self.assertNotIn("TOP10_CONCENTRATION", ids)  # exactly 30.0 is not above the 30% line
        self.assertIn("TOP_HOLDER_IS_PROGRAM", ids)
        self.assertIn("HOLDERS_PARTIAL_VIEW", ids)
        self.assertEqual(c["top_holders"][0]["kind"], "program")

    def test_thresholds(self):
        ws = [(wallet(i), 90_000, SYS) for i in range(1, 5)]  # four wallets at 9% each = 36% top-10, none above 10% each
        c, flags = conc(ws + [(wallet(9), 640_000, plain("Prog"))], 1_000_000)
        ids = self.ids(flags)
        self.assertEqual(c["nonprogram_top10_pct"], 36.0)
        self.assertEqual(ids["TOP10_CONCENTRATION"]["severity"], "high")
        self.assertNotIn("TOP1_HOLDER", ids)

    def test_small_holders_no_concentration_flags(self):
        c, flags = conc([(wallet(i), 10_000, SYS) for i in range(1, 11)], 10_000_000)
        self.assertEqual(c["nonprogram_top10_pct"], 1.0)
        self.assertEqual(set(self.ids(flags)), {"HOLDERS_PARTIAL_VIEW"})

    def test_burn_is_excluded_and_reported(self):
        c, flags = conc([(C.INCINERATOR, 500_000, None), (wallet(1), 50_000, SYS)], 1_000_000)
        self.assertEqual(c["burned_pct"], 50.0)
        self.assertEqual(c["nonprogram_top1_pct"], 5.0)

    def test_unresolved_owners_downgrade_to_warn_with_caveat(self):
        r = SynthRpc().add_token(MINT, 1_000_000, [(wallet(1), 700_000, SYS)])
        orig = r.call

        def call(method, params):
            if method == "getMultipleAccounts":
                raise RpcError("boom")
            return orig(method, params)
        r.call = call
        c, flags = checks.check_concentration(r, MINT, "1000000", 6)
        self.assertFalse(c["owners_resolved"])
        self.assertIsNone(c["nonprogram_top1_pct"])
        self.assertEqual(self.ids(flags)["TOP10_CONCENTRATION"]["severity"], "warn")
        self.assertTrue(any("unresolved" in n for n in c["notes"]))

    def test_zero_supply_skipped_and_rpc_refusal_propagates(self):
        c, flags = conc([], 0)
        self.assertEqual(c["status"], "skipped")
        r = SynthRpc()  # no largest-accounts entry -> 429 like the default Solana RPC endpoint
        with self.assertRaises(RpcError):
            checks.check_concentration(r, MINT, "100", 6)


LP = wallet(200)
POOL = wallet(201)


def lp_rpc(holders, supply, pool_base=MINT, pool_quote=wallet(202), pool_lp=LP, pool_owner=C.RAYDIUM_AMM_V4):
    r = SynthRpc().add_token(LP, supply, holders)
    r.accounts[POOL] = {"owner": pool_owner, "raw": raydium_pool_bytes(pool_base, pool_quote, pool_lp)}
    return r


class LpTests(NoNetworkTestCase):
    def test_no_input_is_unknown_never_guessed(self):
        lp, flags = checks.check_lp(SynthRpc(), MINT)
        self.assertEqual(lp["status"], "unknown")
        self.assertEqual(flags[0]["id"], "LP_UNKNOWN")

    def test_burned_via_pool(self):
        r = lp_rpc([(C.INCINERATOR, 990_000, None), (wallet(1), 10_000, SYS)], 1_000_000)
        lp, flags = checks.check_lp(r, MINT, raydium_pool=POOL)
        self.assertEqual((lp["status"], lp["burned_pct"], lp["lp_mint"]), ("burned", 99.0, LP))
        self.assertEqual(flags[0]["id"], "LP_BURNED")
        self.assertEqual(flags[0]["severity"], "info")
        self.assertEqual(lp["pool_mints"]["lp_mint"], LP)

    def test_partial_wallet_and_program(self):
        lp, flags = checks.check_lp(lp_rpc([(C.INCINERATOR, 400_000, None), (wallet(1), 600_000, SYS)], 1_000_000), MINT, lp_mint=LP)
        self.assertEqual((lp["status"], flags[0]["severity"]), ("partially_burned", "warn"))
        lp, flags = checks.check_lp(lp_rpc([(wallet(1), 1_000_000, SYS)], 1_000_000), MINT, lp_mint=LP)
        self.assertEqual((lp["status"], flags[0]["id"], flags[0]["severity"]), ("not_burned", "LP_NOT_BURNED", "high"))
        lp, flags = checks.check_lp(lp_rpc([(pda(3), 1_000_000, None)], 1_000_000), MINT, lp_mint=LP)
        self.assertEqual(lp["status"], "held_by_programs")  # never called "locked"
        self.assertNotIn("locked.", flags[0]["title"].lower())
        self.assertIn("cannot verify", flags[0]["explanation"])

    def test_supply_zero(self):
        lp, flags = checks.check_lp(lp_rpc([], 0), MINT, lp_mint=LP)
        self.assertEqual((lp["status"], flags[0]["id"]), ("supply_zero", "LP_SUPPLY_ZERO"))

    def test_pool_validation(self):
        base = [(C.INCINERATOR, 1_000, None)]
        lp, _ = checks.check_lp(lp_rpc(base, 1000, pool_base=wallet(8)), MINT, raydium_pool=POOL)
        self.assertEqual(lp["status"], "unknown")
        self.assertIn("does not hold this token", lp["reason"])
        lp, _ = checks.check_lp(lp_rpc(base, 1000, pool_owner=C.SYSTEM_PROGRAM), MINT, raydium_pool=POOL)
        self.assertIn("not owned by the Raydium AMM v4", lp["reason"])
        lp, _ = checks.check_lp(lp_rpc(base, 1000), MINT, raydium_pool=POOL, lp_mint=wallet(9))
        self.assertIn("does not match", lp["reason"])
        lp, _ = checks.check_lp(SynthRpc(), MINT, raydium_pool=POOL)
        self.assertIn("not found", lp["reason"])
        r = lp_rpc(base, 1000)
        r.accounts[POOL]["raw"] = b"short"
        lp, _ = checks.check_lp(r, MINT, raydium_pool=POOL)
        self.assertIn("752", lp["reason"])

    def test_holder_listing_refused_is_unknown_with_hint(self):
        r = lp_rpc([], 1000)
        del r.largest[LP]
        lp, flags = checks.check_lp(r, MINT, lp_mint=LP)
        self.assertEqual(lp["status"], "unknown")
        self.assertIn("--rpc-url", lp["reason"])

    def test_real_raydium_pool_layout(self):
        rpc, meta = FixtureRpc.named("sol-pool")
        pool = meta["raydium_pool"]
        from sol_token_check.checks import parse_raydium_amm_v4
        import base64
        val = rpc.call("getAccountInfo", [pool, {"encoding": "base64", "commitment": "finalized"}])["value"]
        parsed = parse_raydium_amm_v4(base64.b64decode(val["data"][0]))
        self.assertEqual(parsed["base_mint"], "So11111111111111111111111111111111111111112")
        self.assertEqual(parsed["quote_mint"], "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")
        self.assertEqual(parsed["lp_mint"], meta["lp_mint"] or parsed["lp_mint"])
        self.assertEqual(val["owner"], C.RAYDIUM_AMM_V4)


class AgeTests(NoNetworkTestCase):
    def sigs(self, n, newest, oldest):
        step = (newest - oldest) // max(n - 1, 1)
        out = [newest - i * step for i in range(n)]
        out[-1] = oldest
        return out

    def test_complete_young_and_old(self):
        t = int(NOW.timestamp())
        r = SynthRpc().add_sigs(MINT, self.sigs(50, t - 60, t - 3 * 3600))
        age, flags = checks.check_age(r, MINT, NOW)
        self.assertEqual((age["status"], age["capped"], age["age_text"]), ("approximate", False, "3h 0m"))
        self.assertEqual(flags[0]["id"], "NEW_TOKEN")
        r = SynthRpc().add_sigs(MINT, self.sigs(50, t - 60, t - 4 * 86400))
        self.assertEqual(checks.check_age(r, MINT, NOW)[1][0]["id"], "RECENT_TOKEN")
        r = SynthRpc().add_sigs(MINT, self.sigs(50, t - 60, t - 90 * 86400))
        age, flags = checks.check_age(r, MINT, NOW)
        self.assertEqual((flags[0]["id"], age["age_text"]), ("AGE", "90d 0h"))

    def test_paging_spans_pages_and_cap_is_reported(self):
        t = int(NOW.timestamp())
        r = SynthRpc().add_sigs(MINT, self.sigs(2500, t - 10, t - 400 * 86400))
        age, flags = checks.check_age(r, MINT, NOW, max_pages=5, page_size=1000)
        self.assertEqual((age["pages_fetched"], age["signatures_seen"], age["capped"]), (3, 2500, False))
        age, flags = checks.check_age(r, MINT, NOW, max_pages=2, page_size=1000)
        self.assertEqual((age["status"], age["pages_fetched"], age["capped"]), ("capped", 2, True))
        self.assertEqual(flags[0]["id"], "AGE_CAPPED")
        self.assertIn("AT LEAST", age["note"])
        self.assertNotIn("NEW_TOKEN", [f["id"] for f in flags])  # a capped age never claims "new"
        # A cap whose visible window is under an hour is not a useful "at least" age.
        r = SynthRpc().add_sigs(MINT, self.sigs(2000, t - 10, t - 40))
        age, flags = checks.check_age(r, MINT, NOW, max_pages=2, page_size=1000)
        self.assertTrue(age["capped"])
        self.assertEqual(flags[0]["id"], "AGE_CAPPED")
        self.assertNotIn("AT LEAST", age["note"])
        self.assertIn("not a useful age", age["note"])
        self.assertIn("could not be determined", flags[0]["title"])

    def test_capped_mint_falls_back_to_metadata_account_as_lower_bound(self):
        t = int(NOW.timestamp())
        r = SynthRpc().add_sigs(MINT, self.sigs(2000, t - 10, t - 100))
        r.add_sigs("MDPDA", self.sigs(5, t - 100, t - 200 * 86400))
        age, flags = checks.check_age(r, MINT, NOW, max_pages=2, metadata_pda="MDPDA")
        self.assertEqual((age["status"], age["source"]), ("lower_bound", "metadata account"))
        self.assertEqual(flags[0]["id"], "AGE_LOWER_BOUND")
        self.assertIn("AT LEAST", age["note"])

    def test_no_signatures(self):
        age, flags = checks.check_age(SynthRpc(), MINT, NOW)
        self.assertEqual((age["status"], flags), ("unknown", []))

    def test_usdc_fixture_is_capped(self):
        rpc, meta = FixtureRpc.named("usdc")
        import datetime as dt
        now = dt.datetime.strptime(meta["now"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
        age, flags = checks.check_age(rpc, meta["mint"], now, max_pages=meta["max_pages"])
        self.assertTrue(age["capped"])
        self.assertEqual(age["signatures_seen"], 2000)


if __name__ == "__main__":
    unittest.main()
