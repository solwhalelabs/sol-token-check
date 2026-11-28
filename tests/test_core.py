import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import datetime as dt
import json
import unittest

from sol_token_check import checks, constants as C
from sol_token_check.analyze import check_token
from sol_token_check.b58 import b58decode, b58encode, find_program_address, is_pubkey, on_curve
from sol_token_check.rpc import RpcError

from tests.base import NOW, NoNetworkTestCase
from tests.rpc_fixture import FixtureRpc
from tests.synth import SynthRpc, metaplex_bytes, mint_acct, pda, wallet

USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"


class B58Tests(NoNetworkTestCase):
    def test_roundtrip_and_leading_zeros(self):
        for raw in (b"\0" * 32, bytes(range(32)), b"\0\0\x01" + b"\xff" * 29):
            self.assertEqual(b58decode(b58encode(raw)), raw)
        self.assertEqual(b58encode(b"\0" * 32), C.SYSTEM_PROGRAM)

    def test_is_pubkey(self):
        self.assertTrue(is_pubkey(USDC))
        self.assertFalse(is_pubkey("nope"))
        self.assertFalse(is_pubkey(USDC[:-1] + "0"))  # '0' is not base58
        self.assertFalse(is_pubkey(None))

    def test_pda_is_off_curve_and_wallet_on_curve(self):
        addr, bump = find_program_address([b"x"], C.TOKEN_PROGRAM)
        self.assertFalse(on_curve(b58decode(addr)))
        self.assertTrue(0 <= bump <= 255)
        self.assertTrue(on_curve(b58decode(wallet(1))))
        self.assertFalse(on_curve(b58decode(pda(1))))

    def test_raydium_authority_is_off_curve(self):
        self.assertFalse(on_curve(b58decode("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1")))

    def test_on_curve_identity_requires_zero_sign_bit(self):
        # The ed25519 identity is x=0, y=1. With sign bit 0 it is on-curve; with sign bit 1 it is not.
        identity = (1).to_bytes(32, "little")
        self.assertTrue(on_curve(identity))
        bad = bytearray(identity)
        bad[31] |= 0x80
        self.assertFalse(on_curve(bytes(bad)))


class MintTests(NoNetworkTestCase):
    def test_usdc_fixture(self):
        rpc, meta = FixtureRpc.named("usdc")
        m = checks.fetch_mint(rpc, USDC)
        self.assertEqual((m["program"], m["decimals"]), ("SPL Token", 6))
        self.assertIsNotNone(m["mint_authority"])
        self.assertIsNotNone(m["freeze_authority"])
        self.assertEqual([f["id"] for f in checks.mint_flags(m)], ["MINT_AUTHORITY_LIVE", "FREEZE_AUTHORITY_LIVE"])

    def test_revoked_authorities_raise_no_flags(self):
        r = SynthRpc()
        r.accounts["M"] = mint_acct(1_000_000_000_000)
        m = checks.fetch_mint(r, "M")
        self.assertEqual(checks.mint_flags(m), [])
        self.assertEqual(m["supply_ui"], "1000000")

    def test_not_a_mint_and_missing(self):
        r = SynthRpc()
        r.accounts["T"] = {"owner": C.TOKEN_PROGRAM, "parsed": {"type": "account", "info": {}}}
        r.accounts["S"] = {"owner": C.SYSTEM_PROGRAM, "parsed": None}
        with self.assertRaisesRegex(RpcError, "not a mint"):
            checks.fetch_mint(r, "T")
        with self.assertRaisesRegex(RpcError, "not owned by"):
            checks.fetch_mint(r, "S")
        with self.assertRaisesRegex(RpcError, "not found"):
            checks.fetch_mint(r, "nothing")

    def test_fmt_amount(self):
        self.assertEqual(checks.fmt_amount(123456789, 6), "123.456789")
        self.assertEqual(checks.fmt_amount(5_000_000, 6), "5")
        self.assertEqual(checks.fmt_amount(0, 9), "0")
        self.assertEqual(checks.fmt_amount(7, 0), "7")


class Token2022Tests(NoNetworkTestCase):
    def ext(self, name, **state):
        return {"extension": name, "state": state}

    def test_pyusd_fixture_real_extensions(self):
        rpc, meta = FixtureRpc.named("pyusd")
        m = checks.fetch_mint(rpc, meta["mint"])
        self.assertEqual(m["program"], "Token-2022")
        table, flags = checks.token2022_checks(m["extensions"], raw_entries=m.get("_raw_entries"),
                                               raw_status=m.get("raw_status"), raw_note=m.get("raw_note"))
        ids = self.ids(flags)
        self.assertEqual(ids["PERMANENT_DELEGATE"]["severity"], "high")
        self.assertEqual(ids["MINT_CLOSE_AUTHORITY"]["severity"], "warn")
        # fee is 0 bps but has an authority -> warn, not high
        self.assertEqual(ids["T22_TRANSFER_FEE"]["severity"], "warn")
        self.assertIn("METADATA_POINTER_AUTHORITY", ids)
        self.assertIn("T22_UNASSESSED", ids)
        self.assertTrue(any(e["assessment"] == "not_checked" for e in table))
        self.assertFalse(any(e["assessment"] == "not_flagged" and e["name"] in
                             ("confidentialTransferMint", "confidentialTransferFeeConfig", "metadataPointer")
                             for e in table))
        self.assertEqual({e["name"] for e in table}, {e["extension"] for e in m["extensions"]})

    def test_each_risky_extension(self):
        exts = [
            self.ext("transferFeeConfig", transferFeeConfigAuthority=None, withdrawWithheldAuthority=None,
                     olderTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 1},
                     newerTransferFee={"transferFeeBasisPoints": 500, "maximumFee": 9, "epoch": 2}),
            self.ext("transferHook", authority=None, programId="HookProg1111111111111111111111111111111111"),
            self.ext("permanentDelegate", delegate="Deleg"),
            self.ext("defaultAccountState", accountState="frozen"),
            self.ext("nonTransferable"),
            self.ext("mintCloseAuthority", closeAuthority="Closer"),
            self.ext("pausableConfig", authority="Pauser"),
        ]
        table, flags = checks.token2022_checks(exts)
        ids = self.ids(flags)
        self.assertEqual({k: v["severity"] for k, v in ids.items()}, {
            "T22_TRANSFER_FEE": "high", "T22_TRANSFER_HOOK": "high", "PERMANENT_DELEGATE": "high",
            "DEFAULT_ACCOUNT_FROZEN": "high", "NON_TRANSFERABLE": "high", "MINT_CLOSE_AUTHORITY": "warn",
            "T22_PAUSABLE": "warn"})
        self.assertTrue(all(e["risky"] for e in table))
        self.assertIn("500 bps", ids["T22_TRANSFER_FEE"]["explanation"])

    def test_benign_variants_not_flagged(self):
        exts = [
            self.ext("transferFeeConfig", transferFeeConfigAuthority=None,
                     olderTransferFee={"transferFeeBasisPoints": 0}, newerTransferFee={"transferFeeBasisPoints": 0}),
            self.ext("transferHook", authority=None, programId=None),
            self.ext("permanentDelegate", delegate=None),
            self.ext("defaultAccountState", accountState="initialized"),
            self.ext("mintCloseAuthority", closeAuthority=None),
            self.ext("metadataPointer", authority=None, metadataAddress="x"),
        ]
        table, flags = checks.token2022_checks(exts)
        self.assertEqual(flags, [])
        self.assertTrue(all(e["assessment"] == "not_flagged" for e in table))
        self.assertFalse(any(e["risky"] for e in table))


class MetadataTests(NoNetworkTestCase):
    def test_usdc_fixture_found_and_pda_matches(self):
        rpc, meta = FixtureRpc.named("usdc")
        md, flags = checks.check_metadata(rpc, USDC, None)  # raises if derived PDA was not the recorded one
        self.assertEqual(md["status"], "found")
        self.assertEqual((md["name"], md["symbol"]), ("USD Coin", "USDC"))
        self.assertEqual(md["pda"], checks.metadata_pda(USDC))
        self.assertIn(md["is_mutable"], (True, False))
        self.assertEqual(flags[0]["id"], "METADATA_MUTABLE" if md["is_mutable"] else "METADATA_IMMUTABLE")

    def test_parse_mutable_and_immutable_with_creators(self):
        ua, mint, cr = wallet(1), wallet(2), wallet(3)
        p = checks.parse_metaplex(metaplex_bytes(ua, mint, mutable=True, creators=[(cr, 1, 100)]))
        self.assertEqual((p["update_authority"], p["mint"], p["name"], p["symbol"]), (ua, mint, "Test Token", "TST"))
        self.assertTrue(p["is_mutable"])
        self.assertEqual(p["creators"], [{"address": cr, "verified": True, "share": 100}])
        self.assertFalse(checks.parse_metaplex(metaplex_bytes(ua, mint, mutable=False))["is_mutable"])
        self.assertIsNone(checks.parse_metaplex(metaplex_bytes(ua, mint, mutable=False))["creators"])

    def test_parse_unpadded_and_errors(self):
        ua, mint = wallet(1), wallet(2)
        self.assertEqual(checks.parse_metaplex(metaplex_bytes(ua, mint, pad=False))["name"], "Test Token")
        with self.assertRaisesRegex(ValueError, "key"):
            checks.parse_metaplex(metaplex_bytes(ua, mint, key=2))
        with self.assertRaisesRegex(ValueError, "truncated"):
            checks.parse_metaplex(metaplex_bytes(ua, mint)[:50])

    def _rpc_with_md(self, mint, data, owner=C.METAPLEX_PROGRAM):
        r = SynthRpc()
        r.accounts[checks.metadata_pda(mint)] = {"owner": owner, "raw": data}
        return r

    def test_flags_mutable_vs_immutable(self):
        mint, ua = wallet(5), wallet(6)
        md, fl = checks.check_metadata(self._rpc_with_md(mint, metaplex_bytes(ua, mint, mutable=True)), mint, None)
        self.assertEqual(self.ids(fl)["METADATA_MUTABLE"]["severity"], "warn")
        self.assertIn(ua, fl[0]["explanation"])
        md, fl = checks.check_metadata(self._rpc_with_md(mint, metaplex_bytes(ua, mint, mutable=False)), mint, None)
        self.assertEqual(self.ids(fl)["METADATA_IMMUTABLE"]["severity"], "info")

    def test_not_found_is_unknown_not_safe(self):
        md, fl = checks.check_metadata(SynthRpc(), wallet(7), None)
        self.assertEqual(md["status"], "not_found")
        self.assertEqual(fl[0]["id"], "METADATA_NOT_FOUND")

    def test_wrong_owner_or_wrong_mint_rejected(self):
        mint, ua = wallet(5), wallet(6)
        with self.assertRaisesRegex(RpcError, "not owned by the Metaplex"):
            checks.check_metadata(self._rpc_with_md(mint, metaplex_bytes(ua, mint), owner=C.SYSTEM_PROGRAM), mint, None)
        with self.assertRaisesRegex(RpcError, "different mint"):
            checks.check_metadata(self._rpc_with_md(mint, metaplex_bytes(ua, wallet(9))), mint, None)

    def test_token2022_embedded_metadata(self):
        exts = [{"extension": "tokenMetadata", "state": {"updateAuthority": "Upd", "name": "N", "symbol": "S", "uri": "u"}}]
        md, fl = checks.check_metadata(SynthRpc(), wallet(7), exts)
        self.assertEqual((md["status"], md["is_mutable"]), ("embedded", True))
        self.assertEqual(fl[0]["id"], "METADATA_MUTABLE")
        exts[0]["state"]["updateAuthority"] = None
        md, fl = checks.check_metadata(SynthRpc(), wallet(7), exts)
        self.assertFalse(md["is_mutable"])
        self.assertEqual(fl, [])


if __name__ == "__main__":
    unittest.main()
