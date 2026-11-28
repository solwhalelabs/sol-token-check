"""A small in-memory fake RPC for hand-built scenarios.

These scenarios are SYNTHETIC: the response shapes follow the Solana JSON-RPC docs and the recorded fixtures, but the
addresses and amounts are made up. They exist because the free Solana RPC refuses getTokenLargestAccounts, so a real
holder-list response could not be recorded (see tests/fixtures/README.md)."""
import base64
import hashlib
import struct

from sol_token_check import constants as C
from sol_token_check.b58 import b58decode, b58encode, find_program_address, on_curve
from sol_token_check.rpc import RpcError


def wallet(i):
    """A deterministic on-curve (ordinary keypair-style) address."""
    n = 0
    while True:
        k = hashlib.sha256(b"wallet-%d-%d" % (i, n)).digest()
        if on_curve(k):
            return b58encode(k)
        n += 1


def pda(i):
    """A deterministic off-curve (PDA-style) address."""
    return find_program_address([b"pda", bytes([i])], C.TOKEN_PROGRAM)[0]


def mint_acct(supply, decimals=6, mint_auth=None, freeze_auth=None, program=C.TOKEN_PROGRAM, extensions=None):
    info = {"decimals": decimals, "freezeAuthority": freeze_auth, "isInitialized": True, "mintAuthority": mint_auth,
            "supply": str(supply)}
    if extensions is not None:
        info["extensions"] = extensions
    return {"owner": program, "lamports": 1, "parsed": {"type": "mint", "info": info}}


def token_acct(owner, mint, amount):
    return {"owner": C.TOKEN_PROGRAM, "lamports": 1, "parsed": {"type": "account", "info": {
        "owner": owner, "mint": mint, "tokenAmount": {"amount": str(amount)}}}}


def plain(owner=C.SYSTEM_PROGRAM):
    return {"owner": owner, "lamports": 1000, "parsed": None, "raw": b""}


def metaplex_bytes(update_authority, mint, name="Test Token", symbol="TST", uri="https://example.invalid/t.json",
                   mutable=True, creators=None, key=4, pad=True):
    def s(x, fixed=None):
        b = x.encode()
        if fixed:
            b = b.ljust(fixed, b"\0")
        return struct.pack("<I", len(b)) + b

    out = bytes([key]) + b58decode(update_authority) + b58decode(mint)
    out += s(name, 32 if pad else None) + s(symbol, 10 if pad else None) + s(uri, 200 if pad else None)
    out += struct.pack("<H", 500)
    if creators:
        out += bytes([1]) + struct.pack("<I", len(creators))
        for addr, verified, share in creators:
            out += b58decode(addr) + bytes([verified, share])
    else:
        out += bytes([0])
    out += bytes([0, 1 if mutable else 0])
    return out + bytes([0, 0, 0, 0, 0])  # edition_nonce, token_standard, collection, uses, collection_details (None)


def raydium_pool_bytes(base, quote, lp):
    b = bytearray(752)
    b[400:432], b[432:464], b[464:496] = b58decode(base), b58decode(quote), b58decode(lp)
    return bytes(b)


class SynthRpc:
    def __init__(self):
        self.accounts, self.largest, self.sigs, self.calls = {}, {}, {}, []

    def call(self, method, params):
        self.calls.append(method)
        if method == "getAccountInfo":
            return {"value": self._enc(params[0], params[1])}
        if method == "getMultipleAccounts":
            return {"value": [self._enc(a, params[1]) for a in params[0]]}
        if method == "getTokenLargestAccounts":
            if params[0] not in self.largest:
                raise RpcError("HTTP 429 from RPC", 429)
            return {"value": [{"address": a, "amount": str(x), "decimals": 6} for a, x in self.largest[params[0]]]}
        if method == "getSignaturesForAddress":
            sigs = self.sigs.get(params[0], [])
            cfg = params[1]
            start = 0
            if cfg.get("before"):
                start = [s["signature"] for s in sigs].index(cfg["before"]) + 1
            return sigs[start:start + cfg["limit"]]
        raise AssertionError("unexpected method " + method)

    def _enc(self, addr, cfg):
        a = self.accounts.get(addr)
        if a is None:
            return None
        base = {"owner": a["owner"], "lamports": a.get("lamports", 1), "executable": False, "rentEpoch": 0}
        if cfg.get("dataSlice", {}).get("length") == 0:
            return dict(base, data=["", "base64"])
        if cfg["encoding"] == "jsonParsed" and a.get("parsed"):
            return dict(base, data={"parsed": a["parsed"], "program": "spl-token", "space": 82})
        raw = a.get("raw", b"")
        return dict(base, data=[base64.b64encode(raw).decode(), "base64"])

    # builders -----------------------------------------------------------
    def add_token(self, mint, supply, holders, **kw):
        """holders: list of (owner, amount, owner_account or None). Creates token accounts + owner accounts."""
        self.accounts[mint] = mint_acct(supply, **kw)
        rows = []
        for i, (owner, amount, owner_acct) in enumerate(holders):
            ta = "TA%s%d" % (mint[:6], i)
            ta = b58encode(hashlib.sha256(ta.encode()).digest())
            self.accounts[ta] = token_acct(owner, mint, amount)
            if owner_acct is not None:
                self.accounts[owner] = owner_acct
            rows.append((ta, amount))
        self.largest[mint] = sorted(rows, key=lambda r: -r[1])
        return self

    def add_sigs(self, address, block_times):
        """block_times newest first."""
        self.sigs[address] = [{"signature": b58encode(hashlib.sha256(b"%s%d" % (address.encode(), i)).digest() * 2)[:88],
                               "blockTime": t} for i, t in enumerate(block_times)]
        return self
