import datetime as dt

from . import SCHEMA, __version__, checks, constants as C
from .rpc import RpcError, redact_url


def check_token(rpc, mint, *, rpc_url=None, lp_mint=None, raydium_pool=None, max_pages=5, now=None):
    """Run every check and return a JSON-serialisable report dict.
    Only a failure to read the mint itself is fatal; other checks that fail are listed in `not_checked`."""
    for label, v in (("mint", mint), ("lp_mint", lp_mint), ("raydium_pool", raydium_pool)):
        if v is not None and not checks.is_pubkey(v):
            raise ValueError("%s is not a valid Solana address: %r" % (label, v))
    now = now or dt.datetime.now(dt.timezone.utc)
    m = checks.fetch_mint(rpc, mint)
    flags = checks.mint_flags(m)
    not_checked = []

    ext_table = None
    if m["program"] == "Token-2022":
        ext_table, f = checks.token2022_checks(m["extensions"], raw_entries=m.get("_raw_entries"),
                                          raw_status=m.get("raw_status"), raw_note=m.get("raw_note"))
        flags += f

    def run(name, fn, *a, **kw):
        try:
            res, f = fn(*a, **kw)
            flags.extend(f)
            return res
        except (RpcError, ValueError) as e:
            reason = str(e)[:300]
            if isinstance(e, RpcError) and name in ("concentration", "lp"):
                reason += (". Keyless Solana RPC nodes often restrict getTokenLargestAccounts; "
                           "try another endpoint with --rpc-url.")
            not_checked.append({"check": name, "reason": reason})
            flags.append(checks.flag(name.upper() + "_NOT_CHECKED", "info", "%s could not be checked" % name.capitalize(),
                                     reason))
            return {"status": "error", "reason": reason}

    metadata = run("metadata", checks.check_metadata, rpc, mint, m["extensions"] if m["program"] == "Token-2022" else None)
    conc = run("concentration", checks.check_concentration, rpc, mint, m["supply_raw"], m["decimals"])
    lp = run("lp", checks.check_lp, rpc, mint, lp_mint, raydium_pool)
    age = run("age", checks.check_age, rpc, mint, now, max_pages,
              metadata_pda=metadata.get("pda") if metadata.get("status") == "found" else None)

    flags.sort(key=lambda f: checks.SEV_ORDER[f["severity"]])
    return {
        "schema": SCHEMA,
        "tool": "sol-token-check",
        "tool_version": __version__,
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "rpc_host": redact_url(rpc_url) if rpc_url else None,
        "mint": mint,
        "disclaimer": C.DISCLAIMER,
        "token": {k: m[k] for k in ("program", "program_id", "decimals", "supply_raw", "supply_ui", "is_initialized")},
        "authorities": {
            "mint_authority": m["mint_authority"], "mint_authority_status": "present" if m["mint_authority"] else "revoked",
            "freeze_authority": m["freeze_authority"], "freeze_authority_status": "present" if m["freeze_authority"] else "revoked",
        },
        "token2022_extensions": ext_table,
        "metadata": metadata,
        "concentration": conc,
        "lp": lp,
        "age": age,
        "flags": flags,
        "flag_counts": {s: sum(1 for f in flags if f["severity"] == s) for s in ("high", "warn", "info")},
        "not_checked": not_checked + [
            {"check": "creator/dev wallet share", "reason": "Not determinable from the mint alone."},
            {"check": "honeypot / sell simulation", "reason": "Needs trade history or a simulation; not done."},
            {"check": "liquidity depth, socials, creator history, bundled launch", "reason": "Not on-chain mint facts; not done."},
        ],
    }
