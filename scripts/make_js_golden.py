#!/usr/bin/env python3
"""Offline: record the Python tool's behaviour on hand-built scenarios so the JavaScript port (docs/stc.js) can be
tested against it. For each scenario this stores every RPC response the Python tool saw plus the full Python report;
tests/js/golden.test.js replays the responses through the JS port and requires an identical report.

No network. Scenarios are SYNTHETIC (made-up addresses and amounts, response shapes follow the recorded fixtures).
Usage: python3 scripts/make_js_golden.py"""
import datetime as dt
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from sol_token_check import constants as C  # noqa: E402
from sol_token_check.analyze import check_token  # noqa: E402
from sol_token_check.b58 import b58decode  # noqa: E402
from sol_token_check.checks import metadata_pda  # noqa: E402
from sol_token_check.rpc import RpcError  # noqa: E402
from tests.rpc_fixture import key  # noqa: E402
from tests.synth import SynthRpc, metaplex_bytes, mint_acct, pda, plain, raydium_pool_bytes, wallet  # noqa: E402

NOW = dt.datetime(2026, 11, 28, 12, 0, 0, tzinfo=dt.timezone.utc)
T = int(NOW.timestamp())
SYS = plain()


class Recorder:
    def __init__(self, inner):
        self.inner, self.calls = inner, {}

    def call(self, method, params):
        k = key(method, params)
        try:
            res = self.inner.call(method, params)
        except RpcError as e:
            self.calls[k] = {"error": {"message": str(e), "code": e.code}}
            raise
        if method == "getSignaturesForAddress" and res:
            # Only the page length and the last entry (signature for `before`, block time for age) are read.
            self.calls[k] = {"result": {"_sigpage": {"n": len(res), "last": res[-1]}}}
            return res
        self.calls[k] = {"result": res}
        return res


class NoRawRpc(SynthRpc):
    """Raw (base64) read of the mint itself fails, to exercise T22_RAW_NOT_CHECKED."""
    def call(self, method, params):
        if method == "getAccountInfo" and params[1].get("encoding") == "base64" and params[0] in self.accounts and \
                self.accounts[params[0]].get("fail_raw"):
            raise RpcError("HTTP 503 from RPC", 503)
        return super().call(method, params)


def t22_raw(*entries):
    raw = bytearray(166)
    raw[165] = 1
    for typ, payload in entries:
        raw += struct.pack("<HH", typ, len(payload)) + payload
    return bytes(raw)


def sigs(n, newest, oldest):
    step = (newest - oldest) // max(n - 1, 1)
    out = [newest - i * step for i in range(n)]
    out[-1] = oldest
    return out


def with_metadata(r, mint, mutable=True, key_=4):
    ua = wallet(900)
    r.accounts[metadata_pda(mint)] = {"owner": C.METAPLEX_PROGRAM, "raw": metaplex_bytes(ua, mint, mutable=mutable, key=key_)}
    return r


def t22_mint(r, mint, supply, exts, raw, **kw):
    r.accounts[mint] = mint_acct(supply, program=C.TOKEN_2022_PROGRAM, extensions=exts, **kw)
    r.accounts[mint]["raw"] = raw
    return r


def ext(ext_name, **state):
    return {"extension": ext_name, "state": state}


SCENARIOS = []


def scenario(fn):
    SCENARIOS.append(fn)
    return fn


# ----------------------------------------------------------------------------- SPL Token mints

@scenario
def spl_concentrated_pool_and_wallets():
    mint = wallet(100)
    holders = [(pda(1), 400_000, None), (wallet(1), 150_000, SYS), (wallet(2), 120_000, SYS), (wallet(3), 90_000, SYS),
               (wallet(4), 60_000, SYS), (C.INCINERATOR, 50_000, None)]
    r = SynthRpc().add_token(mint, 1_000_000, holders, mint_auth=wallet(50), freeze_auth=wallet(51))
    with_metadata(r, mint, True)
    r.add_sigs(mint, sigs(50, T - 60, T - 90 * 86400))
    return mint, r, {}


@scenario
def spl_clean_small_holders():
    mint = wallet(101)
    holders = [(wallet(10 + i), 9_000, SYS) for i in range(15)] + [(wallet(40 + i), 1_000, SYS) for i in range(5)]
    r = SynthRpc().add_token(mint, 10_000_000, holders)
    with_metadata(r, mint, False)
    r.add_sigs(mint, sigs(50, T - 60, T - 400 * 86400))
    return mint, r, {}


@scenario
def spl_exact_thresholds_not_flagged():
    mint = wallet(102)
    # top wallet exactly 10%, ten wallets exactly 30% in total -> strictly-greater rules do not flag
    holders = [(wallet(10), 100_000, SYS), (wallet(11), 50_000, SYS), (wallet(12), 50_000, SYS), (wallet(13), 50_000, SYS),
               (wallet(14), 30_000, SYS), (wallet(15), 20_000, SYS)]
    r = SynthRpc().add_token(mint, 1_000_000, holders)
    with_metadata(r, mint, False)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def spl_tie_rounding_shares():
    mint = wallet(103)
    # shares chosen so %.1f / round(.,4) sit on exact binary ties (12.25, 0.03125 ...)
    holders = [(wallet(10), 12_250, SYS), (wallet(11), 18_000, SYS), (wallet(12), 31, SYS), (wallet(13), 1, SYS)]
    r = SynthRpc().add_token(mint, 100_000, holders, freeze_auth=wallet(51))
    with_metadata(r, mint, True)
    r.add_sigs(mint, sigs(8, T - 60, T - 3 * 86400))
    return mint, r, {}


@scenario
def spl_big_supply_precision():
    mint = wallet(104)
    supply = 8_761_208_474_032_946
    holders = [(wallet(10), 2_345_678_901_234_567, SYS), (wallet(11), 1_111_111_111_111_111, SYS), (pda(2), 3_000_000_000_000_001, None)]
    r = SynthRpc().add_token(mint, supply, holders, mint_auth=wallet(50))
    r.add_sigs(mint, sigs(10, T - 60, T - 30 * 86400))
    return mint, r, {}


@scenario
def spl_holders_refused_not_found_metadata_new_token():
    mint = wallet(105)
    r = SynthRpc()
    r.accounts[mint] = mint_acct(5_000_000, mint_auth=wallet(50))
    r.add_sigs(mint, sigs(30, T - 60, T - 5 * 3600))
    return mint, r, {}


@scenario
def spl_unresolved_owners_warn():
    mint = wallet(106)
    holders = [(wallet(10), 500_000, SYS), (wallet(11), 300_000, SYS)]
    r = SynthRpc().add_token(mint, 1_000_000, holders)
    for k in list(r.accounts):  # drop the token accounts so owners cannot be resolved
        if k not in (mint,) and (r.accounts[k].get("parsed") or {}).get("type") == "account":
            del r.accounts[k]
    with_metadata(r, mint, True)
    r.add_sigs(mint, sigs(30, T - 60, T - 3 * 86400))
    return mint, r, {}


@scenario
def spl_supply_zero_and_zero_age():
    mint = wallet(107)
    r = SynthRpc()
    r.accounts[mint] = mint_acct(0)
    return mint, r, {}


@scenario
def spl_program_top_holder_and_burned():
    mint = wallet(108)
    holders = [(pda(5), 700_000, None), (C.SYSTEM_PROGRAM, 100_000, None), (wallet(10), 90_000, SYS),
               (wallet(11), 60_000, plain(C.TOKEN_PROGRAM)), ("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", 50_000, None)]
    r = SynthRpc().add_token(mint, 1_000_000, holders)
    with_metadata(r, mint, False)
    r.add_sigs(mint, sigs(30, T - 60, T - 200 * 86400))
    return mint, r, {}


@scenario
def spl_age_recent_under_7_days():
    mint = wallet(109)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.add_sigs(mint, sigs(20, T - 60, T - 4 * 86400))
    return mint, r, {}


@scenario
def spl_age_capped_lower_bound_from_metadata():
    mint = wallet(110)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    with_metadata(r, mint, True)
    r.add_sigs(mint, sigs(2000, T - 10, T - 100))
    r.add_sigs(metadata_pda(mint), sigs(5, T - 100, T - 200 * 86400))
    return mint, r, {"max_pages": 2}


@scenario
def spl_age_capped_short_window():
    mint = wallet(111)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.add_sigs(mint, sigs(2000, T - 10, T - 40))
    return mint, r, {"max_pages": 2}


@scenario
def spl_age_capped_long_window_no_metadata():
    mint = wallet(112)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.add_sigs(mint, sigs(2000, T - 10, T - 9 * 86400))
    return mint, r, {"max_pages": 2}


@scenario
def spl_age_paged_complete_three_pages():
    mint = wallet(113)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.add_sigs(mint, sigs(2500, T - 10, T - 400 * 86400))
    return mint, r, {"max_pages": 5}


@scenario
def spl_metadata_variants_wrong_owner():
    mint = wallet(114)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.accounts[metadata_pda(mint)] = {"owner": C.SYSTEM_PROGRAM, "raw": metaplex_bytes(wallet(900), mint)}
    r.add_sigs(mint, sigs(5, T - 10, T - 40 * 86400))
    return mint, r, {}


@scenario
def spl_metadata_wrong_mint_and_truncated():
    mint = wallet(115)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.accounts[metadata_pda(mint)] = {"owner": C.METAPLEX_PROGRAM, "raw": metaplex_bytes(wallet(900), wallet(901))}
    r.add_sigs(mint, sigs(5, T - 10, T - 40 * 86400))
    return mint, r, {}


@scenario
def spl_metadata_truncated():
    mint = wallet(116)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.accounts[metadata_pda(mint)] = {"owner": C.METAPLEX_PROGRAM, "raw": metaplex_bytes(wallet(900), mint)[:90]}
    r.add_sigs(mint, sigs(5, T - 10, T - 40 * 86400))
    return mint, r, {}


@scenario
def spl_metadata_creators_unicode():
    mint = wallet(117)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    r.accounts[metadata_pda(mint)] = {"owner": C.METAPLEX_PROGRAM, "raw": metaplex_bytes(
        wallet(900), mint, name="Tok\u00e9n \u2014 \u20ac", symbol="TK", creators=[(wallet(901), 1, 60), (wallet(902), 0, 40)], mutable=False)}
    r.add_sigs(mint, sigs(5, T - 10, T - 40 * 86400))
    return mint, r, {}


# ----------------------------------------------------------------------------- LP

LP = wallet(201)
POOL = wallet(203)


def lp_scn(mint_seed, holders, supply, kw, pool_base=None, pool_owner=C.RAYDIUM_AMM_V4, pool_raw=None):
    mint = wallet(mint_seed)
    r = SynthRpc().add_token(mint, 1_000_000, [(wallet(10), 1_000, SYS)])
    r.add_sigs(mint, sigs(5, T - 10, T - 40 * 86400))
    lp = LP
    r.add_token(lp, supply, holders)
    r.accounts[POOL] = {"owner": pool_owner, "raw": pool_raw if pool_raw is not None else raydium_pool_bytes(pool_base or mint, wallet(202), lp)}
    return mint, r, kw


@scenario
def lp_burned_via_pool():
    return lp_scn(120, [(C.INCINERATOR, 990_000, None), (wallet(1), 10_000, SYS)], 1_000_000, {"raydium_pool": POOL})


@scenario
def lp_exactly_90_burned_via_lp_mint():
    return lp_scn(121, [(C.INCINERATOR, 900_000, None), (wallet(1), 100_000, SYS)], 1_000_000, {"lp_mint": LP})


@scenario
def lp_partially_burned():
    return lp_scn(122, [(C.INCINERATOR, 400_000, None), (wallet(1), 500_000, SYS), (pda(3), 100_000, None)], 1_000_000, {"lp_mint": LP})


@scenario
def lp_not_burned_wallets():
    return lp_scn(123, [(wallet(1), 1_000_000, SYS)], 1_000_000, {"lp_mint": LP})


@scenario
def lp_held_by_program():
    return lp_scn(124, [(pda(3), 1_000_000, None)], 1_000_000, {"lp_mint": LP})


@scenario
def lp_wallet_exactly_10_percent_is_program_held():
    return lp_scn(125, [(wallet(1), 100_000, SYS), (pda(3), 900_000, None)], 1_000_000, {"lp_mint": LP})


@scenario
def lp_supply_zero():
    return lp_scn(126, [], 0, {"lp_mint": LP})


@scenario
def lp_pool_does_not_hold_token():
    return lp_scn(127, [(C.INCINERATOR, 1_000, None)], 1000, {"raydium_pool": POOL}, pool_base=wallet(8))


@scenario
def lp_pool_wrong_owner():
    return lp_scn(128, [(C.INCINERATOR, 1_000, None)], 1000, {"raydium_pool": POOL}, pool_owner=C.SYSTEM_PROGRAM)


@scenario
def lp_pool_lp_mint_mismatch():
    return lp_scn(129, [(C.INCINERATOR, 1_000, None)], 1000, {"raydium_pool": POOL, "lp_mint": wallet(9)})


@scenario
def lp_pool_not_found():
    mint, r, kw = lp_scn(130, [(C.INCINERATOR, 1_000, None)], 1000, {"raydium_pool": wallet(77)})
    return mint, r, kw


@scenario
def lp_pool_wrong_size():
    return lp_scn(131, [(C.INCINERATOR, 1_000, None)], 1000, {"raydium_pool": POOL}, pool_raw=b"short")


@scenario
def lp_holders_refused():
    mint, r, kw = lp_scn(132, [(C.INCINERATOR, 1_000, None)], 1000, {"lp_mint": LP})
    del r.largest[LP]
    return mint, r, kw


@scenario
def lp_mint_is_not_a_mint():
    mint, r, kw = lp_scn(133, [(C.INCINERATOR, 1_000, None)], 1000, {"lp_mint": wallet(10)})
    return mint, r, kw


# ----------------------------------------------------------------------------- Token-2022

@scenario
def t22_all_risky_extensions():
    mint = wallet(140)
    hook = wallet(60)
    exts = [
        ext("transferFeeConfig", transferFeeConfigAuthority=wallet(61), withdrawWithheldAuthority=wallet(62),
            olderTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 1},
            newerTransferFee={"transferFeeBasisPoints": 500, "maximumFee": "9000", "epoch": 2}),
        ext("transferHook", authority=wallet(63), programId=hook),
        ext("permanentDelegate", delegate=wallet(64)),
        ext("defaultAccountState", accountState="frozen"),
        ext("nonTransferable"),
        ext("mintCloseAuthority", closeAuthority=wallet(65)),
        ext("pausableConfig", authority=wallet(66)),
        ext("metadataPointer", authority=wallet(67), metadataAddress=mint),
        ext("tokenMetadata", updateAuthority=wallet(68), mint=mint, name="N", symbol="S", uri="u", additionalMetadata=[]),
    ]
    raw = t22_raw((1, b"\x01" * 108), (14, b"\x02" * 64), (12, b58decode(wallet(64))), (6, b"\x02"), (9, b""),
                  (3, b58decode(wallet(65))), (26, b58decode(wallet(66))), (18, b58decode(wallet(67)) + b58decode(mint)),
                  (19, b"\x03" * 120))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw, mint_auth=wallet(50), freeze_auth=wallet(51))
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_benign_variants_and_zero_fee_authority():
    mint = wallet(141)
    exts = [
        ext("transferFeeConfig", transferFeeConfigAuthority=wallet(61), withdrawWithheldAuthority=None,
            olderTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 1},
            newerTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 2}),
        ext("transferHook", authority=wallet(63), programId=None),
        ext("permanentDelegate", delegate=None),
        ext("defaultAccountState", accountState="initialized"),
        ext("mintCloseAuthority", closeAuthority=None),
        ext("metadataPointer", authority=None, metadataAddress=mint),
        ext("tokenMetadata", updateAuthority=None, mint=mint, name="N", symbol="S", uri="u", additionalMetadata=[]),
    ]
    raw = t22_raw((1, b"\x01" * 108), (14, b"\x02" * 64), (12, b"\x00" * 32), (6, b"\x01"), (3, b"\x00" * 32),
                  (18, b"\x00" * 32 + b58decode(mint)), (19, b"\x03" * 120))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_fee_hook_with_no_authorities_not_flagged():
    mint = wallet(142)
    exts = [
        ext("transferFeeConfig", transferFeeConfigAuthority=None, withdrawWithheldAuthority=None,
            olderTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 1},
            newerTransferFee={"transferFeeBasisPoints": 0, "maximumFee": 0, "epoch": 2}),
        ext("transferHook", authority=None, programId=None),
    ]
    raw = t22_raw((1, b"\x01" * 108), (14, b"\x00" * 64))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_uninterpreted_extensions():
    mint = wallet(143)
    exts = [ext("confidentialTransferMint", authority=wallet(70)), ext("interestBearingConfig", rate=1),
            ext("scaledUiAmountConfig", multiplier=2)]
    raw = t22_raw((4, b"\x00" * 65), (10, b"\x00" * 52), (25, b"\x00" * 56))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_raw_only_extensions_mismatch():
    mint = wallet(144)
    exts = [ext("permanentDelegate", delegate=wallet(64))]
    raw = t22_raw((12, b58decode(wallet(64))), (18, b58decode(wallet(67)) + b58decode(mint)), (4, b"\x00" * 65),
                  (14, b"\x00" * 64), (99, b"\xaa" * 4))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_raw_only_metadata_pointer_without_authority():
    mint = wallet(145)
    raw = t22_raw((18, b"\x00" * 32 + b58decode(mint)))
    r = t22_mint(SynthRpc(), mint, 1_000_000, [], raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_parsed_only_extension_disagrees():
    mint = wallet(146)
    exts = [ext("permanentDelegate", delegate=wallet(64)), ext("nonTransferable")]
    raw = t22_raw((12, b58decode(wallet(64))))
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_raw_tlv_overruns():
    mint = wallet(147)
    raw = bytearray(t22_raw((12, b58decode(wallet(64)))))
    raw += struct.pack("<HH", 14, 500) + b"\x00" * 10
    r = t22_mint(SynthRpc(), mint, 1_000_000, [ext("permanentDelegate", delegate=wallet(64))], bytes(raw))
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_raw_unavailable():
    mint = wallet(148)
    r = t22_mint(NoRawRpc(), mint, 1_000_000, [ext("nonTransferable")], t22_raw((9, b"")))
    r.accounts[mint]["fail_raw"] = True
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_short_layout_82_plus_1():
    mint = wallet(149)
    raw = bytes(82) + b"\x01" + struct.pack("<HH", 12, 32) + b58decode(wallet(64))
    r = t22_mint(SynthRpc(), mint, 1_000_000, [ext("permanentDelegate", delegate=wallet(64))], raw)
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_with_padding_entries():
    mint = wallet(150)
    raw = bytearray(166)
    raw[165] = 1
    raw += struct.pack("<HH", 0, 0)
    raw += struct.pack("<HH", 0, 6) + b"\x00" * 6
    raw += struct.pack("<HH", 9, 0)
    raw += b"\x00" * 8
    r = t22_mint(SynthRpc(), mint, 1_000_000, [ext("nonTransferable")], bytes(raw))
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


@scenario
def t22_embedded_metadata_no_pda_lookup():
    mint = wallet(151)
    exts = [ext("tokenMetadata", updateAuthority=wallet(68), mint=mint, name="N", symbol="S", uri="u", additionalMetadata=[])]
    r = t22_mint(SynthRpc(), mint, 1_000_000, exts, t22_raw((19, b"\x03" * 120)))
    r.add_sigs(mint, sigs(10, T - 60, T - 20 * 86400))
    return mint, r, {}


class SigErrorRpc(SynthRpc):
    def call(self, method, params):
        if method == "getSignaturesForAddress":
            raise RpcError("HTTP 403 from RPC: Request blocked", 403)
        return super().call(method, params)


@scenario
def spl_age_rpc_error_is_not_checked():
    mint = wallet(118)
    r = SigErrorRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    return mint, r, {}


# ----------------------------------------------------------------------------- failures

@scenario
def err_invalid_mint_address():
    return "not-a-pubkey", SynthRpc(), {}


@scenario
def err_mint_not_found():
    return wallet(160), SynthRpc(), {}


@scenario
def err_not_a_token_program_account():
    mint = wallet(161)
    r = SynthRpc()
    r.accounts[mint] = {"owner": C.SYSTEM_PROGRAM, "raw": b""}
    return mint, r, {}


@scenario
def err_token_account_not_a_mint():
    mint = wallet(162)
    r = SynthRpc()
    r.accounts[mint] = {"owner": C.TOKEN_PROGRAM, "parsed": {"type": "account", "info": {"owner": wallet(1)}}}
    return mint, r, {}


@scenario
def err_invalid_lp_address():
    mint = wallet(163)
    r = SynthRpc().add_token(mint, 1_000, [(wallet(10), 1_000, SYS)])
    return mint, r, {"lp_mint": "zzz"}


def main():
    out = []
    for fn in SCENARIOS:
        mint, inner, kw = fn()
        rec = Recorder(inner)
        entry = {"name": fn.__name__, "mint": mint, "now": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"),
                 "rpc_url": "https://rpc.example.invalid/some/path?x=hidden",
                 "lp_mint": kw.get("lp_mint"), "raydium_pool": kw.get("raydium_pool"), "max_pages": kw.get("max_pages", 5)}
        try:
            entry["report"] = check_token(rec, mint, rpc_url=entry["rpc_url"], lp_mint=entry["lp_mint"],
                                          raydium_pool=entry["raydium_pool"], max_pages=entry["max_pages"], now=NOW)
        except (ValueError, RpcError) as e:
            entry["error"] = {"type": type(e).__name__, "message": str(e)}
        entry["calls"] = rec.calls
        out.append(entry)
    path = os.path.join(ROOT, "tests", "js", "golden", "scenarios.json")
    with open(path, "w") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    ids = sorted({fl["id"] for e in out for fl in e.get("report", {}).get("flags", [])})
    print("wrote %d scenarios to %s" % (len(out), os.path.relpath(path, ROOT)))
    print("flag ids covered: " + ", ".join(ids))


if __name__ == "__main__":
    main()
