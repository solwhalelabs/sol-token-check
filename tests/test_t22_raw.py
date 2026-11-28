"""Tests for Token-2022 unassessed extensions, raw TLV cross-check, and finalized fetches."""
import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import struct

from sol_token_check import checks, constants as C
from sol_token_check.b58 import b58decode, b58encode
from sol_token_check.analyze import check_token

from tests.base import NOW, NoNetworkTestCase
from tests.synth import SynthRpc, mint_acct, plain, wallet


def t22_raw(*entries):
    """Build a Token-2022 mint account: 165-byte pad, account type 1, then TLV entries (type_id, payload)."""
    raw = bytearray(166)
    raw[165] = 1
    for typ, payload in entries:
        raw += struct.pack("<HH", typ, len(payload)) + payload
    return bytes(raw)


class Token2022PolicyTests(NoNetworkTestCase):
    def ext(self, name, **state):
        return {"extension": name, "state": state}

    def test_uninterpreted_extensions_are_not_checked(self):
        exts = [self.ext("confidentialTransferMint", authority="A"),
                self.ext("interestBearingConfig", rate=1),
                self.ext("scaledUiAmountConfig", multiplier=2)]
        table, flags = checks.token2022_checks(exts)
        self.assertTrue(all(e["assessment"] == "not_checked" for e in table))
        self.assertTrue(all(e["risky"] is None for e in table))
        self.assertEqual([f["id"] for f in flags], ["T22_UNASSESSED"] * 3)
        self.assertTrue(all(f["severity"] == "warn" for f in flags))

    def test_metadata_pointer_authority_is_flagged(self):
        table, flags = checks.token2022_checks(
            [self.ext("metadataPointer", authority="Auth111", metadataAddress="Meta111")])
        self.assertEqual(self.ids(flags)["METADATA_POINTER_AUTHORITY"]["severity"], "warn")
        self.assertIn("Auth111", flags[0]["explanation"])
        self.assertEqual(table[0]["assessment"], "flagged")
        table, flags = checks.token2022_checks(
            [self.ext("metadataPointer", authority=None, metadataAddress="Meta111")])
        self.assertEqual(flags, [])
        self.assertEqual(table[0]["assessment"], "not_flagged")

    def test_tlv_cross_check_detects_omitted_extension(self):
        w = wallet(1)
        raw_entries = [
            {"type_id": 12, "name": "permanentDelegate", "length": 32, "data": b58decode(w)},
            {"type_id": 4, "name": "confidentialTransferMint", "length": 65, "data": b"\x00" * 65},
        ]
        parsed = [self.ext("permanentDelegate", delegate=w)]
        table, flags = checks.token2022_checks(parsed, raw_entries=raw_entries, raw_status="ok")
        ids = self.ids(flags)
        self.assertIn("T22_EXTENSION_MISMATCH", ids)
        self.assertIn("T22_UNASSESSED", ids)
        self.assertIn("PERMANENT_DELEGATE", ids)
        self.assertTrue(any(e["name"] == "confidentialTransferMint" and e["assessment"] == "not_checked" for e in table))

    def test_parse_t22_tlv_on_padded_mint_layout(self):
        payload = b"\x11" * 32
        raw = t22_raw((12, payload), (18, b"\x22" * 32 + b"\x00" * 32))
        entries, status, _ = checks.parse_t22_tlv(raw)
        self.assertEqual(status, "ok")
        self.assertEqual([e["name"] for e in entries], ["permanentDelegate", "metadataPointer"])
        self.assertEqual(checks._nonzero_pubkey(entries[1]["data"]), b58encode(b"\x22" * 32))
        self.assertIsNone(checks._nonzero_pubkey(b"\x00" * 32))
        self.assertEqual(checks.parse_t22_tlv(b"\x00" * 82)[1], "no_extensions")

    def test_raw_metadata_pointer_authority_when_jsonparsed_omits_it(self):
        auth = b58decode(wallet(2))
        raw_entries = [{"type_id": 18, "name": "metadataPointer", "length": 64, "data": auth + b"\x00" * 32}]
        table, flags = checks.token2022_checks([], raw_entries=raw_entries, raw_status="ok")
        self.assertIn("METADATA_POINTER_AUTHORITY", self.ids(flags))
        self.assertIn("T22_EXTENSION_MISMATCH", self.ids(flags))
        self.assertEqual(table[0]["assessment"], "flagged")

    def test_fetch_mint_uses_finalized_and_cross_checks_raw(self):
        mint = wallet(40)
        w = wallet(1)
        parsed = mint_acct(1000, mint_auth=None, freeze_auth=None, program=C.TOKEN_2022_PROGRAM,
                           extensions=[{"extension": "permanentDelegate", "state": {"delegate": w}}])
        parsed["raw"] = t22_raw((12, b58decode(w)), (4, b"\x00" * 8))
        r = SynthRpc()
        r.accounts[mint] = parsed
        r.param_log = []
        orig = r.call

        def call(method, params):
            r.param_log.append((method, params))
            return orig(method, params)
        r.call = call
        m = checks.fetch_mint(r, mint)
        self.assertEqual((m["program"], m["raw_status"]), ("Token-2022", "ok"))
        self.assertTrue(any(e["name"] == "confidentialTransferMint" for e in m["raw_extensions"]))
        for method, params in r.param_log:
            if method in ("getAccountInfo", "getMultipleAccounts"):
                self.assertEqual(params[1]["commitment"], "finalized", (method, params))
        table, flags = checks.token2022_checks(m["extensions"], raw_entries=m.get("_raw_entries"),
                                               raw_status=m["raw_status"])
        self.assertIn("T22_EXTENSION_MISMATCH", self.ids(flags))
        self.assertIn("T22_UNASSESSED", self.ids(flags))

    def test_check_token_account_fetches_are_finalized(self):
        mint = wallet(41)
        r = SynthRpc()
        r.add_token(mint, 1_000_000, [(wallet(3), 1_000, plain())])
        r.add_sigs(mint, [int(NOW.timestamp()) - 400 * 86400])
        r.param_log = []
        orig = r.call

        def call(method, params):
            r.param_log.append((method, params))
            return orig(method, params)
        r.call = call
        check_token(r, mint, now=NOW)
        account_calls = [p for m, p in r.param_log if m in ("getAccountInfo", "getMultipleAccounts")]
        self.assertTrue(account_calls)
        for params in account_calls:
            self.assertEqual(params[1].get("commitment"), "finalized", params)
        sig_calls = [p for m, p in r.param_log if m == "getSignaturesForAddress"]
        for params in sig_calls:
            self.assertEqual(params[1].get("commitment"), "finalized")
        largest = [p for m, p in r.param_log if m == "getTokenLargestAccounts"]
        for params in largest:
            self.assertEqual(params[1].get("commitment"), "finalized")

    def test_raw_unavailable_is_warn(self):
        table, flags = checks.token2022_checks(
            [self.ext("permanentDelegate", delegate=wallet(1))],
            raw_status="unavailable",
            raw_note="Raw mint account was empty; extensions are taken from jsonParsed only.",
        )
        f = self.ids(flags)["T22_RAW_NOT_CHECKED"]
        self.assertEqual(f["severity"], "warn")
        self.assertIn("incomplete", f["explanation"])
        self.assertIn("PERMANENT_DELEGATE", self.ids(flags))
        self.assertNotEqual(f["severity"], "info")
