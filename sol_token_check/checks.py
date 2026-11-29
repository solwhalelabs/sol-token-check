"""The individual checks. Every function reads Solana RPC data and returns plain dicts.
Unknown stays unknown: nothing here guesses."""
import base64
import datetime as dt
import struct
from decimal import Decimal

from . import constants as C
from .b58 import b58decode, b58encode, find_program_address, is_pubkey, on_curve  # noqa: F401
from .rpc import RpcError

SEV_ORDER = {"high": 0, "warn": 1, "info": 2}


def flag(fid, severity, title, explanation, **extra):
    d = {"id": fid, "severity": severity, "title": title, "explanation": explanation}
    d.update(extra)
    return d


def fmt_amount(raw, decimals):
    q = Decimal(raw).scaleb(-decimals)
    s = format(q, "f")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s or "0"


# --------------------------------------------------------------------------- mint


# Token-2022 ExtensionType u16 tags (spl-token-2022). jsonParsed uses the same camelCase names;
# "pausableConfig" / "scaledUiAmountConfig" are accepted as aliases of "pausable" / "scaledUiAmount".
EXTENSION_TYPE_NAME = {
    1: "transferFeeConfig", 2: "transferFeeAmount", 3: "mintCloseAuthority",
    4: "confidentialTransferMint", 5: "confidentialTransferAccount", 6: "defaultAccountState",
    7: "immutableOwner", 8: "memoTransfer", 9: "nonTransferable", 10: "interestBearingConfig",
    11: "cpiGuard", 12: "permanentDelegate", 13: "nonTransferableAccount", 14: "transferHook",
    15: "transferHookAccount", 16: "confidentialTransferFeeConfig", 17: "confidentialTransferFeeAmount",
    18: "metadataPointer", 19: "tokenMetadata", 20: "groupPointer", 21: "tokenGroup",
    22: "groupMemberPointer", 23: "tokenGroupMember", 24: "confidentialMintBurn",
    25: "scaledUiAmount", 26: "pausable", 27: "pausableAccount", 28: "permissionedBurn",
}
EXTENSION_NAME_TYPE = {v: k for k, v in EXTENSION_TYPE_NAME.items()}
EXTENSION_NAME_TYPE["pausableConfig"] = 26
EXTENSION_NAME_TYPE["scaledUiAmountConfig"] = 25

# Extensions this tool interprets (flags or an explicit "not flagged" after a check).
INTERPRETED_EXTENSIONS = {
    "transferFeeConfig", "transferHook", "permanentDelegate", "defaultAccountState",
    "nonTransferable", "mintCloseAuthority", "pausable", "pausableConfig",
    "metadataPointer", "tokenMetadata",
}

MINT_BASE_SIZE = 82
# Token-2022 pads a mint to the token-account size (165) so the account-type byte sits at
# the same offset as on token accounts; TLV follows that byte. A short account (82 + 1 + TLV)
# is also accepted.
T22_ACCOUNT_TYPE_OFFSET = 165


def rpc_config(encoding, **extra):
    """Every account read uses finalized commitment (F-03)."""
    cfg = {"encoding": encoding, "commitment": "finalized"}
    cfg.update(extra)
    return cfg


def parse_t22_tlv(raw):
    """Parse Token-2022 TLV from raw mint account bytes. Returns (entries, status, note).
    Each entry is {type_id, name, length, data}. status is ok | no_extensions | error."""
    if not raw or len(raw) <= MINT_BASE_SIZE:
        return [], "no_extensions", None
    if len(raw) > T22_ACCOUNT_TYPE_OFFSET:
        type_at, tlv_at = T22_ACCOUNT_TYPE_OFFSET, T22_ACCOUNT_TYPE_OFFSET + 1
    else:
        type_at, tlv_at = MINT_BASE_SIZE, MINT_BASE_SIZE + 1
    account_type = raw[type_at]
    # 0 = Uninitialized (sometimes left as padding in the type-byte slot on short accounts),
    # 1 = Mint. Either way, walk TLV if any bytes follow.
    entries, i = [], tlv_at
    try:
        while i + 4 <= len(raw):
            typ, length = struct.unpack_from("<HH", raw, i)
            if typ == 0:  # Uninitialized / padding
                if length == 0:
                    i += 4
                    if all(b == 0 for b in raw[i:]):
                        break
                    continue
                if i + 4 + length > len(raw):
                    return entries, "error", "TLV padding entry overruns the account"
                i += 4 + length
                continue
            if i + 4 + length > len(raw):
                return entries, "error", "TLV entry type %d length %d overruns the account" % (typ, length)
            data = bytes(raw[i + 4:i + 4 + length])
            name = EXTENSION_TYPE_NAME.get(typ) or "unknown_type_%d" % typ
            entries.append({"type_id": typ, "name": name, "length": length, "data": data})
            i += 4 + length
    except (struct.error, ValueError) as e:
        return entries, "error", "TLV parse failed: %s" % e
    return entries, "ok", "account_type=%d" % account_type


def _nonzero_pubkey(data):
    """OptionalNonZeroPubkey: 32 bytes, all zeros means None."""
    if not data or len(data) < 32 or data[:32] == b"\x00" * 32:
        return None
    return b58encode(data[:32])


def fetch_mint(rpc, mint):
    """getAccountInfo(jsonParsed, finalized) plus, for Token-2022, a raw TLV cross-check."""
    res = rpc.call("getAccountInfo", [mint, rpc_config("jsonParsed")])
    val = (res or {}).get("value")
    if not val:
        raise RpcError("account not found on this RPC (wrong address, wrong cluster, or closed)")
    owner = val.get("owner")
    if owner not in (C.TOKEN_PROGRAM, C.TOKEN_2022_PROGRAM):
        raise RpcError("address is not owned by the SPL Token or Token-2022 program (owner: %s)" % owner)
    data = val.get("data")
    parsed = data.get("parsed") if isinstance(data, dict) else None
    if not parsed or parsed.get("type") != "mint":
        raise RpcError("address is a token program account but not a mint (a token account? pass the mint address)")
    info = parsed["info"]
    decimals = int(info.get("decimals", 0))
    supply_raw = int(info.get("supply", "0"))
    parsed_exts = info.get("extensions") or []
    out = {
        "program": "Token-2022" if owner == C.TOKEN_2022_PROGRAM else "SPL Token",
        "program_id": owner,
        "decimals": decimals,
        "supply_raw": str(supply_raw),
        "supply_ui": fmt_amount(supply_raw, decimals),
        "is_initialized": bool(info.get("isInitialized", True)),
        "mint_authority": info.get("mintAuthority"),
        "freeze_authority": info.get("freezeAuthority"),
        "extensions": parsed_exts,
        "raw_extensions": [],
        "raw_status": "not_applicable",
    }
    if owner != C.TOKEN_2022_PROGRAM:
        return out
    try:
        raw_res = rpc.call("getAccountInfo", [mint, rpc_config("base64")])
        raw_val = (raw_res or {}).get("value")
        if not raw_val or not raw_val.get("data"):
            out["raw_status"] = "unavailable"
            out["raw_note"] = "Raw mint account was empty; extensions are taken from jsonParsed only."
            return out
        raw = base64.b64decode(raw_val["data"][0])
    except (RpcError, ValueError, TypeError, IndexError) as e:
        out["raw_status"] = "unavailable"
        out["raw_note"] = "Raw mint account could not be read (%s); extensions are taken from jsonParsed only." % (str(e)[:120],)
        return out
    entries, status, note = parse_t22_tlv(raw)
    out["raw_extensions"] = [{"type_id": e["type_id"], "name": e["name"], "length": e["length"]} for e in entries]
    out["raw_status"] = status
    out["raw_note"] = note
    out["_raw_entries"] = entries  # used by token2022_checks; stripped before the report is saved
    return out


def mint_flags(m):
    out = []
    if m["mint_authority"]:
        out.append(flag("MINT_AUTHORITY_LIVE", "high", "Mint authority is present",
                        "%s can create new tokens at any time, which dilutes holders. Issuer-controlled tokens such as "
                        "stablecoins do this on purpose, so read it as 'who controls it?', not as proof of a problem."
                        % m["mint_authority"], checklist_item=1))
    if m["freeze_authority"]:
        out.append(flag("FREEZE_AUTHORITY_LIVE", "high", "Freeze authority is present",
                        "%s can freeze any holder's token account so it cannot transfer. Regulated issuers keep this on "
                        "purpose; on other tokens it is a control risk." % m["freeze_authority"], checklist_item=2))
    return out


def _bps(fee):
    try:
        return int((fee or {}).get("transferFeeBasisPoints", 0))
    except (TypeError, ValueError):
        return 0


def _canon_ext_name(name):
    if name == "pausableConfig":
        return "pausable"
    if name == "scaledUiAmountConfig":
        return "scaledUiAmount"
    return name


def _assessment_row(name, assessment, detail=None, type_id=None):
    return {"name": name, "assessment": assessment, "risky": True if assessment == "flagged" else
            (False if assessment == "not_flagged" else None), "details": detail,
            **({"type_id": type_id} if type_id is not None else {})}


def token2022_checks(exts, raw_entries=None, raw_status=None, raw_note=None):
    """Returns (extension_table, flags). Only called for Token-2022 mints.

    Uninterpreted extensions are marked not_checked (never "not flagged"). metadataPointer
    authority is treated as a mutability path. raw_entries, when present, are cross-checked
    against jsonParsed; a raw-only type is listed as not checked, and a disagreement is flagged.
    """
    table, flags, seen = [], [], set()

    def add_unassessed(name, source, type_id=None):
        table.append(_assessment_row(name, "not_checked", {"reason": "This tool does not interpret this extension; listed as not checked, not as clear.", "source": source}, type_id))
        flags.append(flag("T22_UNASSESSED", "warn", "Token-2022 extension %s was not assessed" % name,
                          "The %s extension is present (%s) but this tool does not interpret it, so it is not treated as clear. "
                          "It may affect transfers, displayed amounts, or hidden balances." % (name, source)))

    for e in exts or []:
        name = e.get("extension", "?")
        st = e.get("state") or {}
        seen.add(_canon_ext_name(name))
        detail = None
        if name == "transferFeeConfig":
            older, newer = _bps(st.get("olderTransferFee")), _bps(st.get("newerTransferFee"))
            detail = {"older_fee_bps": older, "newer_fee_bps": newer,
                      "config_authority": st.get("transferFeeConfigAuthority"),
                      "withdraw_authority": st.get("withdrawWithheldAuthority"),
                      "max_fee_newer": (st.get("newerTransferFee") or {}).get("maximumFee")}
            if older > 0 or newer > 0:
                flags.append(flag("T22_TRANSFER_FEE", "high", "Transfer fee is set",
                                  "Every transfer withholds a fee (%s bps older config, %s bps newer config; 100 bps = 1%%). "
                                  "Which one applies depends on the current epoch." % (older, newer), checklist_item=3))
                table.append(_assessment_row(name, "flagged", detail))
            elif st.get("transferFeeConfigAuthority"):
                flags.append(flag("T22_TRANSFER_FEE", "warn", "Transfer fee extension present, fee is 0 now",
                                  "The fee is 0 bps today, but %s can change it. A new fee takes effect only from a later "
                                  "epoch, not immediately." % st["transferFeeConfigAuthority"], checklist_item=3))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name == "transferHook":
            pid = st.get("programId")
            detail = {"authority": st.get("authority"), "program_id": pid}
            if pid:
                flags.append(flag("T22_TRANSFER_HOOK", "high", "Transfer hook program is set",
                                  "Program %s runs on every transfer and can make transfers fail or add behaviour. "
                                  "This tool does not read that program's code." % pid, checklist_item=3))
                table.append(_assessment_row(name, "flagged", detail))
            elif st.get("authority"):
                flags.append(flag("T22_TRANSFER_HOOK", "warn", "Transfer hook extension present, no program set now",
                                  "No hook program is set, but %s can set one." % st["authority"], checklist_item=3))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name == "permanentDelegate":
            d = st.get("delegate")
            detail = {"delegate": d}
            if d:
                flags.append(flag("PERMANENT_DELEGATE", "high", "Permanent delegate is set",
                                  "%s can transfer or burn tokens from ANY holder's account without asking." % d,
                                  checklist_item=3))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name == "defaultAccountState":
            state = st.get("accountState")
            detail = {"account_state": state}
            if state == "frozen":
                flags.append(flag("DEFAULT_ACCOUNT_FROZEN", "high", "New token accounts start frozen",
                                  "Every new token account is created frozen and must be thawed by the freeze authority "
                                  "before it can move tokens. The freeze authority decides who can use the token."))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name == "nonTransferable":
            detail = {}
            flags.append(flag("NON_TRANSFERABLE", "high", "Token is non-transferable",
                              "Holders cannot transfer this token to another wallet (only burn it). Intended for soulbound "
                              "tokens; for a tradeable asset it means it cannot be sold.", checklist_item=3))
            table.append(_assessment_row(name, "flagged", detail))
        elif name == "mintCloseAuthority":
            c = st.get("closeAuthority")
            detail = {"close_authority": c}
            if c:
                flags.append(flag("MINT_CLOSE_AUTHORITY", "warn", "Mint close authority is set",
                                  "%s can close the mint account once its supply is 0, which removes the token's mint "
                                  "record from the chain." % c))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name in ("pausableConfig", "pausable"):
            detail = {"authority": st.get("authority")}
            flags.append(flag("T22_PAUSABLE", "warn", "Pausable extension present",
                              "The pause authority can halt all transfers and mints. Included because it has a similar "
                              "effect to a freeze."))
            table.append(_assessment_row(name, "flagged", detail))
        elif name == "metadataPointer":
            auth = st.get("authority")
            detail = {"authority": auth, "metadata_address": st.get("metadataAddress")}
            if auth:
                flags.append(flag("METADATA_POINTER_AUTHORITY", "warn", "Metadata pointer authority is set",
                                  "%s can change the Token-2022 metadata pointer, which can retarget the account that "
                                  "holds the token's name, symbol and URI." % auth))
                table.append(_assessment_row(name, "flagged", detail))
            else:
                table.append(_assessment_row(name, "not_flagged", detail))
        elif name == "tokenMetadata":
            ua = st.get("updateAuthority")
            detail = {"update_authority": ua}
            # Mutability is also flagged from check_metadata so we don't raise METADATA_MUTABLE twice here.
            table.append(_assessment_row(name, "flagged" if ua else "not_flagged", detail))
        else:
            add_unassessed(name, "jsonParsed")

    # Raw TLV cross-check
    if raw_status == "unavailable":
        flags.append(flag("T22_RAW_NOT_CHECKED", "warn", "Raw Token-2022 extensions could not be read",
                          (raw_note or "The raw mint account was not available, so extensions come from jsonParsed only.")
                          + " The report is incomplete: a raw-only extension would not have been seen."))
    elif raw_status == "error":
        flags.append(flag("T22_EXTENSION_MISMATCH", "warn", "Raw Token-2022 TLV could not be fully parsed",
                          raw_note or "The raw extension list may be incomplete."))
    elif raw_entries is not None and raw_status in ("ok", "no_extensions"):
        raw_names = {_canon_ext_name(e["name"]) for e in raw_entries}
        parsed_names = seen
        only_raw = sorted(raw_names - parsed_names)
        only_parsed = sorted(parsed_names - raw_names)
        if only_raw or only_parsed:
            flags.append(flag("T22_EXTENSION_MISMATCH", "warn", "jsonParsed and raw Token-2022 extensions disagree",
                              "jsonParsed-only: %s. Raw-only: %s. Raw-only types are treated as not checked, not as clear."
                              % (", ".join(only_parsed) or "(none)", ", ".join(only_raw) or "(none)")))
        for e in raw_entries:
            cname = _canon_ext_name(e["name"])
            if cname in parsed_names:
                continue
            # A raw-only metadataPointer: try to read the authority from the TLV body.
            if cname == "metadataPointer":
                auth = _nonzero_pubkey(e.get("data") or b"")
                meta = _nonzero_pubkey((e.get("data") or b"")[32:])
                detail = {"authority": auth, "metadata_address": meta, "source": "raw TLV"}
                if auth:
                    flags.append(flag("METADATA_POINTER_AUTHORITY", "warn", "Metadata pointer authority is set",
                                      "%s can change the Token-2022 metadata pointer (read from raw account data; "
                                      "jsonParsed did not list this extension)." % auth))
                    table.append(_assessment_row(e["name"], "flagged", detail, e.get("type_id")))
                else:
                    table.append(_assessment_row(e["name"], "not_flagged", detail, e.get("type_id")))
                seen.add(cname)
            elif cname in INTERPRETED_EXTENSIONS:
                # Present in raw only; we cannot see jsonParsed state, so we do not guess "not flagged".
                add_unassessed(e["name"], "raw TLV only", e.get("type_id"))
                seen.add(cname)
            else:
                add_unassessed(e["name"], "raw TLV only", e.get("type_id"))
                seen.add(cname)

    return table, flags


# --------------------------------------------------------------------------- metadata

def metadata_pda(mint):
    addr, _ = find_program_address([b"metadata", b58decode(C.METAPLEX_PROGRAM), b58decode(mint)], C.METAPLEX_PROGRAM)
    return addr


class _Reader:
    def __init__(self, b):
        self.b, self.i = b, 0

    def take(self, n):
        if self.i + n > len(self.b):
            raise ValueError("metadata account truncated")
        v = self.b[self.i:self.i + n]
        self.i += n
        return v

    def u8(self):
        return self.take(1)[0]

    def u16(self):
        return struct.unpack("<H", self.take(2))[0]

    def u32(self):
        return struct.unpack("<I", self.take(4))[0]

    def pubkey(self):
        return b58encode(self.take(32))

    def string(self):
        n = self.u32()
        if n > 10_000:
            raise ValueError("implausible string length")
        return self.take(n).decode("utf-8", "replace").rstrip("\0").strip()


def parse_metaplex(data):
    """Hand-parse a Metaplex Token Metadata v1 account up to `is_mutable`.
    Layout: key u8 | update_authority 32 | mint 32 | name | symbol | uri (u32-prefixed strings) |
    seller_fee_basis_points u16 | creators Option<Vec<{address 32, verified u8, share u8}>> |
    primary_sale_happened u8 | is_mutable u8 | ..."""
    r = _Reader(data)
    key = r.u8()
    if key != 4:
        raise ValueError("unexpected metadata account key %d (expected 4 = MetadataV1)" % key)
    out = {"update_authority": r.pubkey(), "mint": r.pubkey(), "name": r.string(), "symbol": r.string(), "uri": r.string(),
           "seller_fee_basis_points": r.u16()}
    creators = None
    if r.u8() == 1:
        creators = []
        for _ in range(r.u32()):
            creators.append({"address": r.pubkey(), "verified": bool(r.u8()), "share": r.u8()})
    out["creators"] = creators
    out["primary_sale_happened"] = bool(r.u8())
    out["is_mutable"] = bool(r.u8())
    return out


def check_metadata(rpc, mint, token2022_exts):
    """Returns (metadata_dict, flags). status: found | embedded | not_found | error."""
    flags = []
    md = {"status": "not_found", "pda": None}
    # Token-2022 can embed metadata in the mint itself.
    for e in token2022_exts or []:
        if e.get("extension") == "tokenMetadata":
            st = e.get("state") or {}
            ua = st.get("updateAuthority")
            md.update(status="embedded", source="token-2022 tokenMetadata extension", name=st.get("name"),
                      symbol=st.get("symbol"), uri=st.get("uri"), update_authority=ua, is_mutable=bool(ua))
            if ua:
                flags.append(flag("METADATA_MUTABLE", "warn", "Embedded metadata can be changed",
                                  "%s is the update authority of the Token-2022 embedded metadata and can change the name, "
                                  "symbol and URI." % ua, checklist_item=11))
            return md, flags
    pda = metadata_pda(mint)
    md["pda"] = pda
    res = rpc.call("getAccountInfo", [pda, rpc_config("base64")])
    val = (res or {}).get("value")
    if not val:
        md["note"] = "No Metaplex metadata account at the derived address. The token may carry its name elsewhere."
        flags.append(flag("METADATA_NOT_FOUND", "info", "No Metaplex metadata account found",
                          "Nothing was found at the Metaplex metadata address, so mutability and update authority are "
                          "unknown. Wallets may show no name or symbol."))
        return md, flags
    if val.get("owner") != C.METAPLEX_PROGRAM:
        raise RpcError("account at the metadata address is not owned by the Metaplex program")
    raw = base64.b64decode(val["data"][0])
    parsed = parse_metaplex(raw)
    if parsed["mint"] != mint:
        raise RpcError("metadata account points at a different mint")
    md.update(status="found", source="Metaplex Token Metadata", **parsed)
    if parsed["is_mutable"]:
        flags.append(flag("METADATA_MUTABLE", "warn", "Metadata is mutable",
                          "The update authority %s can change the token's name, symbol, image link and creators. Many "
                          "legitimate projects leave this on." % parsed["update_authority"], checklist_item=11))
    else:
        flags.append(flag("METADATA_IMMUTABLE", "info", "Metadata is immutable",
                          "The Metaplex metadata can no longer be changed. (Update authority on record: %s.)"
                          % parsed["update_authority"]))
    return md, flags


# --------------------------------------------------------------------------- owners and concentration

def classify_owner(address, acct):
    """acct: dict from getMultipleAccounts (owner, lamports) or None. -> (kind, label)
    kind is one of burn | program | wallet. 'program' covers PDAs and accounts owned by a program."""
    if address in C.BURN_OWNERS:
        return "burn", C.BURN_OWNERS[address]
    if address in C.KNOWN_OWNERS:
        return "program", C.KNOWN_OWNERS[address]
    try:
        curve = on_curve(b58decode(address).rjust(32, b"\0"))
    except ValueError:
        curve = None
    if acct is None:
        if curve is False:
            return "program", "PDA with no account data (off the ed25519 curve)"
        return "wallet", None
    if acct.get("owner") != C.SYSTEM_PROGRAM:
        return "program", "owned by program %s" % acct.get("owner")
    if curve is False:
        return "program", "system-owned PDA (off the ed25519 curve)"
    return "wallet", None


def resolve_holders(rpc, mint_addr):
    """getTokenLargestAccounts + owner resolution. Returns (rows, owners_resolved, error_note)."""
    res = rpc.call("getTokenLargestAccounts", [mint_addr, {"commitment": "finalized"}])
    accts = (res or {}).get("value") or []
    rows = [{"token_account": a["address"], "raw": int(a["amount"]), "owner": None, "owner_kind": "unknown",
             "owner_label": None} for a in accts]
    if not rows:
        return rows, True, None
    note = None
    try:
        r1 = rpc.call("getMultipleAccounts", [[x["token_account"] for x in rows], rpc_config("jsonParsed")])
        owners = []
        for row, v in zip(rows, (r1 or {}).get("value") or []):
            try:
                row["owner"] = v["data"]["parsed"]["info"]["owner"]
            except (TypeError, KeyError):
                row["owner"] = None
            owners.append(row["owner"])
        uniq = sorted({o for o in owners if o})
        r2 = rpc.call("getMultipleAccounts", [uniq, rpc_config("base64", dataSlice={"offset": 0, "length": 0})])
        by_owner = dict(zip(uniq, (r2 or {}).get("value") or []))
        for row in rows:
            if row["owner"]:
                row["owner_kind"], row["owner_label"] = classify_owner(row["owner"], by_owner.get(row["owner"]))
    except (RpcError, KeyError, TypeError) as e:
        note = "Owner lookup failed (%s); owners are unresolved, so program accounts may be mixed in." % (str(e)[:120],)
    resolved = all(r["owner"] for r in rows)
    if not resolved and note is None:
        note = "Some token accounts could not be resolved to an owner."
    return rows, resolved, note


def _pct(part, total):
    return round(part * 100 / total, 4) if total else None


def check_concentration(rpc, mint, supply_raw, decimals):
    supply = int(supply_raw)
    out = {"status": "ok", "supply_raw": str(supply), "accounts_seen": 0}
    flags = []
    if supply == 0:
        out["status"] = "skipped"
        out["note"] = "Supply is 0, so there are no holders to measure."
        return out, flags
    rows, resolved, note = resolve_holders(rpc, mint)
    out["accounts_seen"] = len(rows)
    out["owners_resolved"] = resolved
    notes = ["getTokenLargestAccounts returns at most the 20 largest token accounts. Shares below are of total supply and "
             "cover only those accounts; holders beyond the 20 largest are not visible."]
    if note:
        notes.append(note)
    # aggregate by owner (one wallet can hold several token accounts)
    groups = {}
    for r in rows:
        k = r["owner"] or r["token_account"]
        g = groups.setdefault(k, {"owner": r["owner"], "kind": r["owner_kind"], "label": r["owner_label"], "raw": 0,
                                  "token_accounts": []})
        g["raw"] += r["raw"]
        g["token_accounts"].append(r["token_account"])
    holders = sorted(groups.values(), key=lambda g: -g["raw"])

    def share(items, n):
        return _pct(sum(g["raw"] for g in items[:n]), supply)

    non_program = [g for g in holders if g["kind"] == "wallet"] if resolved else None
    out.update({
        "all_top1_pct": share(holders, 1), "all_top10_pct": share(holders, 10),
        "nonprogram_top1_pct": share(non_program, 1) if non_program is not None else None,
        "nonprogram_top10_pct": share(non_program, 10) if non_program is not None else None,
        "burned_pct": _pct(sum(g["raw"] for g in holders if g["kind"] == "burn"), supply) if resolved else None,
        "program_controlled_pct": _pct(sum(g["raw"] for g in holders if g["kind"] == "program"), supply) if resolved else None,
        "top_holders": [{"owner": g["owner"], "kind": g["kind"], "label": g["label"],
                         "amount_ui": fmt_amount(g["raw"], decimals), "pct": _pct(g["raw"], supply),
                         "token_accounts": g["token_accounts"]} for g in holders],
    })
    notes.append("'program' means the owner is a program-controlled address (a PDA or an account owned by a program): "
                 "AMM pools and bonding curves, but also multisigs, vesting or staking vaults. Treat the 'excluding "
                 "program-controlled' numbers as a lower bound on concentration. Exchange wallets look like ordinary wallets.")
    out["notes"] = notes

    if resolved:
        t1, t10 = out["nonprogram_top1_pct"], out["nonprogram_top10_pct"]
        basis = "excluding program-controlled and burn addresses"
        if t10 is not None and t10 > C.TOP10_MAX_PCT:
            flags.append(flag("TOP10_CONCENTRATION", "high", "Top 10 wallets hold %.1f%% of supply" % t10,
                              "The 10 largest wallet holders visible (%s) hold %.1f%% of total supply, above the %.0f%% "
                              "threshold." % (basis, t10, C.TOP10_MAX_PCT), checklist_item=7))
        if t1 is not None and t1 > C.TOP1_MAX_PCT:
            flags.append(flag("TOP1_HOLDER", "high", "Largest wallet holds %.1f%% of supply" % t1,
                              "A single wallet (%s) holds %.1f%% of total supply, above the %.0f%% threshold."
                              % (non_program[0]["owner"], t1, C.TOP1_MAX_PCT), checklist_item=7))
        if holders and holders[0]["kind"] == "program":
            g = holders[0]
            flags.append(flag("TOP_HOLDER_IS_PROGRAM", "info", "Largest holder is program-controlled",
                              "The largest holder (%s, %s) holds %.1f%% of supply. It may be a liquidity pool or bonding "
                              "curve, or it may be a team multisig or vesting vault; this tool cannot tell which."
                              % (g["owner"], g["label"], _pct(g["raw"], supply))))
    else:
        t1, t10 = out["all_top1_pct"], out["all_top10_pct"]
        if t10 is not None and t10 > C.TOP10_MAX_PCT:
            flags.append(flag("TOP10_CONCENTRATION", "warn", "Top 10 accounts hold %.1f%% of supply" % t10,
                              "Owners could not be resolved, so this figure may include pool or program accounts.",
                              checklist_item=7))
    flags.append(flag("HOLDERS_PARTIAL_VIEW", "info", "Holder data covers the 20 largest accounts only",
                      "The RPC does not return a full holder list, so concentration is based on the largest token "
                      "accounts. Supply split across many small accounts is not visible."))
    return out, flags


# --------------------------------------------------------------------------- LP

def parse_raydium_amm_v4(data):
    """Raydium AMM v4 pool account (752 bytes). Offsets: baseMint 400, quoteMint 432, lpMint 464."""
    if len(data) != 752:
        raise ValueError("not a Raydium AMM v4 pool account (size %d, expected 752)" % len(data))
    return {"base_mint": b58encode(data[400:432]), "quote_mint": b58encode(data[432:464]), "lp_mint": b58encode(data[464:496])}


def check_lp(rpc, mint, lp_mint=None, raydium_pool=None):
    out = {"status": "unknown", "pool": raydium_pool, "lp_mint": lp_mint}
    flags = []

    def unknown(reason):
        out["status"] = "unknown"
        out["reason"] = reason
        flags.append(flag("LP_UNKNOWN", "info", "LP burn: unknown", reason, checklist_item=5))
        return out, flags

    if not lp_mint and not raydium_pool:
        return unknown("Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or "
                       "--lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only "
                       "on a bonding curve, there is no LP yet.")
    if raydium_pool:
        res = rpc.call("getAccountInfo", [raydium_pool, rpc_config("base64")])
        val = (res or {}).get("value")
        if not val:
            return unknown("The supplied pool account was not found on this RPC.")
        if val.get("owner") != C.RAYDIUM_AMM_V4:
            return unknown("The supplied pool is not owned by the Raydium AMM v4 program, which is the only pool layout "
                           "this tool reads. Pass --lp-mint instead if you know the LP mint.")
        try:
            pool = parse_raydium_amm_v4(base64.b64decode(val["data"][0]))
        except ValueError as e:
            return unknown(str(e))
        out["pool_mints"] = pool
        if mint not in (pool["base_mint"], pool["quote_mint"]):
            return unknown("The supplied pool does not hold this token (its mints are %s and %s), so its LP says nothing "
                           "about this token." % (pool["base_mint"], pool["quote_mint"]))
        if lp_mint and lp_mint != pool["lp_mint"]:
            return unknown("--lp-mint %s does not match the pool's LP mint %s." % (lp_mint, pool["lp_mint"]))
        lp_mint = pool["lp_mint"]
        out["lp_mint"] = lp_mint
    lm = fetch_mint(rpc, lp_mint)
    supply = int(lm["supply_raw"])
    out["lp_supply_raw"] = lm["supply_raw"]
    out["lp_supply_ui"] = lm["supply_ui"]
    if supply == 0:
        out["status"] = "supply_zero"
        out["reason"] = ("The LP mint's current supply is 0: every LP token has been burned or redeemed. This tool cannot "
                         "tell which, nor whether the pool still has reserves.")
        flags.append(flag("LP_SUPPLY_ZERO", "warn", "LP supply is 0",
                          out["reason"], checklist_item=5))
        return out, flags
    try:
        rows, resolved, note = resolve_holders(rpc, lp_mint)
    except RpcError as e:
        return unknown("LP holders could not be read: %s. Keyless Solana RPC nodes often restrict getTokenLargestAccounts; "
                       "try another endpoint with --rpc-url." % str(e)[:200])
    if not resolved:
        return unknown("LP holders could not be resolved to owners: " + (note or "unknown error"))
    burn = sum(r["raw"] for r in rows if r["owner_kind"] == "burn")
    prog = sum(r["raw"] for r in rows if r["owner_kind"] == "program")
    wall = sum(r["raw"] for r in rows if r["owner_kind"] == "wallet")
    out.update({"burned_pct": _pct(burn, supply), "program_held_pct": _pct(prog, supply), "wallet_held_pct": _pct(wall, supply),
                "largest_holders": [{"owner": r["owner"], "kind": r["owner_kind"], "label": r["owner_label"],
                                     "pct": _pct(r["raw"], supply)} for r in sorted(rows, key=lambda r: -r["raw"])[:5]],
                "notes": ["Percentages are of the LP mint's CURRENT supply, over its 20 largest token accounts. LP tokens "
                          "destroyed with a burn instruction are no longer in the supply and cannot be seen without "
                          "transaction history.",
                          "Only the incinerator address and the System Program address count as 'burned'. A program-held "
                          "balance may be a locker, but this tool does not identify lock programs or unlock dates."]})
    bp = out["burned_pct"] or 0
    if bp >= C.LP_MIN_BURNED_PCT:
        out["status"] = "burned"
        flags.append(flag("LP_BURNED", "info", "%.1f%% of LP supply sits at a burn address" % bp,
                          "Of the current LP supply, %.1f%% is held by the incinerator/System Program address, which nobody "
                          "can spend. This says nothing about a token's other pools." % bp, checklist_item=5))
    elif bp > 0:
        out["status"] = "partially_burned"
        flags.append(flag("LP_PARTIALLY_BURNED", "warn", "Only %.1f%% of LP supply is at a burn address" % bp,
                          "The rest (wallets %.1f%%, program-controlled %.1f%%) is not burned. Wallet-held LP can be "
                          "withdrawn." % (out["wallet_held_pct"] or 0, out["program_held_pct"] or 0), checklist_item=5))
    elif (out["wallet_held_pct"] or 0) > 10:
        out["status"] = "not_burned"
        flags.append(flag("LP_NOT_BURNED", "high", "LP tokens are held by wallets",
                          "%.1f%% of the LP supply is in ordinary wallets, which can withdraw the pool's liquidity. "
                          "Nothing at a burn address was found." % out["wallet_held_pct"], checklist_item=5))
    else:
        out["status"] = "held_by_programs"
        flags.append(flag("LP_HELD_BY_PROGRAM", "warn", "LP tokens are held by program-controlled accounts",
                          "%.1f%% of the LP supply is program-controlled. It could be a lock, a vault or a farm; this tool "
                          "cannot verify which, or when it unlocks. Not treated as burned or locked."
                          % (out["program_held_pct"] or 0), checklist_item=5))
    return out, flags


# --------------------------------------------------------------------------- age

def _page_signatures(rpc, address, max_pages, page_size):
    """Page getSignaturesForAddress newest -> oldest. Returns (oldest_entry, total, pages, complete)."""
    before, oldest, total, pages, complete = None, None, 0, 0, False
    for _ in range(max_pages):
        params = {"limit": page_size, "commitment": "finalized"}
        if before:
            params["before"] = before
        sigs = rpc.call("getSignaturesForAddress", [address, params]) or []
        pages += 1
        total += len(sigs)
        if sigs:
            oldest = sigs[-1]
            before = oldest["signature"]
        if len(sigs) < page_size:
            complete = True
            break
    return oldest, total, pages, complete


def check_age(rpc, mint, now, max_pages=5, page_size=1000, metadata_pda=None):
    """Approximate age from the oldest signature touching the mint address.
    If paging is capped and the Metaplex metadata account exists, its (much shorter) history gives a lower bound."""
    out = {"status": "unknown", "pages_fetched": 0, "page_size": page_size, "max_pages": max_pages}
    flags = []
    oldest, total, pages, complete = _page_signatures(rpc, mint, max_pages, page_size)
    out.update(pages_fetched=pages, signatures_seen=total)
    source = "mint address"
    if not complete and metadata_pda:
        o2, t2, p2, c2 = _page_signatures(rpc, metadata_pda, max_pages, page_size)
        if c2 and o2 and o2.get("blockTime") and (not oldest or not oldest.get("blockTime") or o2["blockTime"] < oldest["blockTime"]):
            oldest, source = o2, "metadata account"
            out["pages_fetched"] += p2
            out["metadata_signatures_seen"] = t2
    if oldest is None or not oldest.get("blockTime"):
        out["reason"] = "No signature with a block time was returned."
        return out, flags
    t = dt.datetime.fromtimestamp(oldest["blockTime"], dt.timezone.utc)
    secs = (now - t).total_seconds()
    out.update({"oldest_signature": oldest["signature"], "oldest_block_time": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "age_seconds": int(secs), "age_text": _age_text(secs), "source": source})
    if complete:
        out.update(status="approximate", capped=False)
        out["note"] = ("Age is measured from the oldest transaction signature the RPC returned for the mint address. "
                       "RPC nodes can prune old history, so this can overstate how new a token is.")
        hrs = secs / 3600
        if hrs < C.NEW_TOKEN_HOURS:
            flags.append(flag("NEW_TOKEN", "warn", "Token is under %d hours old" % C.NEW_TOKEN_HOURS,
                              "The oldest signature seen is %s old. New tokens have little history to judge." % out["age_text"]))
        elif secs / 86400 < C.RECENT_TOKEN_DAYS:
            flags.append(flag("RECENT_TOKEN", "info", "Token is under %d days old" % C.RECENT_TOKEN_DAYS,
                              "The oldest signature seen is %s old." % out["age_text"]))
        else:
            flags.append(flag("AGE", "info", "Oldest signature is %s old" % out["age_text"],
                              "Approximate age from the oldest signature the RPC returned."))
    elif source == "metadata account":
        out.update(status="lower_bound", capped=True)
        out["note"] = ("Paging of the mint address was capped at %d pages (%d signatures), because busy mints have many "
                       "transfers. The metadata account's full history was used instead: the token is AT LEAST %s old "
                       "(a mint exists before its metadata does). The real age may be longer."
                       % (max_pages, total, out["age_text"]))
        flags.append(flag("AGE_LOWER_BOUND", "info", "Age is a lower bound: at least %s" % out["age_text"],
                          "Measured from the oldest transaction on the token's metadata account because the mint's own "
                          "history was too long to page. The real age may be longer."))
    else:
        out.update(status="capped", capped=True)
        # A short window (under an hour) after a cap is recent activity, not a useful age.
        short = int(out.get("age_seconds") or 0) < 3600
        if short:
            out["note"] = ("Paging stopped after %d pages (%d signatures). Those signatures all fall within the last %s, "
                           "which only shows recent activity on a busy mint — not a useful age. The real age is unknown "
                           "and is almost certainly much longer. Raise --max-pages to look further back, or treat age as "
                           "not determined." % (max_pages, total, out["age_text"]))
            flags.append(flag("AGE_CAPPED", "info", "Age could not be determined (paging capped on a busy mint)",
                              "The scan stopped after %d signatures, all from the last %s. That window is recent activity, "
                              "not the token's age." % (total, out["age_text"])))
        else:
            out["note"] = ("Paging stopped after %d pages (%d signatures) to keep the check cheap. The token is AT LEAST %s old; "
                           "its real age is not known. Raise --max-pages to look further back." % (max_pages, total, out["age_text"]))
            flags.append(flag("AGE_CAPPED", "info", "Age is a lower bound: at least %s" % out["age_text"],
                              "Paging was capped at %d signatures, so only the newest activity was seen." % total))
    return out, flags


def _age_text(secs):
    secs = max(0, int(secs))
    d, rem = divmod(secs, 86400)
    h, rem = divmod(rem, 3600)
    m = rem // 60
    if d:
        return "%dd %dh" % (d, h)
    if h:
        return "%dh %dm" % (h, m)
    return "%dm" % m
