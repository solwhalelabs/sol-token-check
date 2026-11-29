# Usage

This is the command-line walkthrough for **sol-token-check**: install, every option with sample output, exit codes, and troubleshooting.

The flag table and what each check means live in the [README](../README.md). Thresholds are in [CRITERIA.md](CRITERIA.md). This page does not change those rules.

> **Not financial advice.** This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.

The command is `sol-token-check` after `pip install .`, or `python3 -m sol_token_check` from a clone with no install. They are equivalent. The examples below use the module form so they work before an install.

Saved reports under [`examples/`](../examples/) were recorded on 28 Nov 2026 from the default Solana RPC. Timestamps in those files are UTC (`…Z`). A live run against the same mint will differ: supply, signatures, and `generated_at` move, and an endpoint that allows `getTokenLargestAccounts` will also fill in holder and LP sections that were refused that day.

## Install

Requires Python 3.9+ and the [standard library](https://docs.python.org/3/library/) only. There are no third-party package dependencies and no API key.

```bash
git clone https://github.com/solwhalelabs/sol-token-check.git
cd sol-token-check
python3 -m sol_token_check --version
```

Expected output:

```
sol-token-check 0.1.0
```

To install the `sol-token-check` command into the current environment:

```bash
python3 -m pip install .
sol-token-check --version
```

## Quick start

USD Coin (USDC) on mainnet, Markdown on stdout (the default):

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
```

The saved sample ([`examples/usdc.md`](../examples/usdc.md)) starts like this. Issuer-controlled tokens such as USDC typically raise `high` flags for mint and freeze authority because those authorities are present — read that as "who controls it?", not as a verdict.

```markdown
# Token check: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`

> **Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.**

Generated 2026-11-28T12:58:20Z from `https://api.mainnet-beta.solana.com` with sol-token-check 0.1.0. Read-only; no keys, no transactions.

## Summary

| Item | Result |
|---|---|
| Flags | 2 high, 1 warn, 3 info (counts are not a score) |
| Program | SPL Token |
| Supply / decimals | 8805238811.258652 / 6 |
| Mint authority | present (`BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG`) |
| Freeze authority | present (`7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar`) |
| Concentration | this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url. |
| Metadata | mutable; update authority `2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9` |
| LP burn | unknown |
| Age | unknown (paging capped on a busy mint; 2000 signatures spanned 0m, which is not a useful age) |

## Flags

- **[HIGH] Mint authority is present** (`MINT_AUTHORITY_LIVE`): BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG can create new tokens at any time, which dilutes holders. Issuer-controlled tokens such as stablecoins do this on purpose, so read it as 'who controls it?', not as proof of a problem.
- **[HIGH] Freeze authority is present** (`FREEZE_AUTHORITY_LIVE`): 7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar can freeze any holder's token account so it cannot transfer. Regulated issuers keep this on purpose; on other tokens it is a control risk.
- **[WARN] Metadata is mutable** (`METADATA_MUTABLE`): The update authority 2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9 can change the token's name, symbol, image link and creators. Many legitimate projects leave this on.
- **[info] Concentration could not be checked** (`CONCENTRATION_NOT_CHECKED`): this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). …
```

The report then continues with Details (extensions, holders, metadata, LP, age) and a **Not checked** section, and it repeats the disclaimer at the bottom. A Token-2022 example, including uninterpreted extensions listed as "not checked", is in [`examples/pyusd.md`](../examples/pyusd.md).

## Commands and options

### `--help`

```bash
python3 -m sol_token_check --help
```

```
usage: sol-token-check [-h] [--rpc-url RPC_URL] [--json] [--raydium-pool ADDR]
                       [--lp-mint ADDR] [--max-pages MAX_PAGES]
                       [--timeout TIMEOUT] [--out FILE]
                       [--fail-on {warn,high}] [--version]
                       mint

Read-only Solana token fact checker. Reports flags with plain explanations; no
score, no verdict. A report with no flags does not mean a token is without risk.

positional arguments:
  mint                  token mint address

options:
  -h, --help            show this help message and exit
  --rpc-url RPC_URL     Solana RPC URL (default: https://api.mainnet-
                        beta.solana.com; env SOL_RPC_URL). Only its host is
                        printed in reports.
  --json                print JSON instead of Markdown
  --raydium-pool ADDR   Raydium AMM v4 pool address, to check its LP mint for
                        burn
  --lp-mint ADDR        LP token mint to check for burn
  --max-pages MAX_PAGES
                        signature pages (1000 each) to scan for age (default
                        5)
  --timeout TIMEOUT     per-request timeout in seconds (default: 20)
  --out FILE            write the report to FILE instead of stdout
  --fail-on {warn,high}
                        exit 1 if any flag of this severity or worse is raised
  --version             show program's version number and exit
```

(`-h` is the same as `--help`.)

### `--version`

```bash
python3 -m sol_token_check --version
```

```
sol-token-check 0.1.0
```

### `mint` (required)

The token mint address. It is checked for a valid Solana pubkey *before* any RPC call. A bad value exits 2 and prints to stderr:

```bash
python3 -m sol_token_check bad
```

```
error: mint is not a valid Solana address: 'bad'
```

The same check applies to `--lp-mint` and `--raydium-pool` (`error: lp_mint is not a valid Solana address: …` or `error: raydium_pool is not a valid Solana address: …`).

A well-formed address that is not a mint is a fatal RPC error (exit 2) after the mint account is read:

- `error: account not found on this RPC (wrong address, wrong cluster, or closed)`
- `error: address is not owned by the SPL Token or Token-2022 program (owner: …)`
- `error: address is a token program account but not a mint (a token account? pass the mint address)`

Only a failure to read the mint itself (or a bad CLI value) is fatal. Later check failures are listed in the report under `not_checked` and do not change the exit code unless `--fail-on` applies to the resulting flags.

### `--json`

Print a single JSON object (`indent=2`) instead of Markdown. Schema id `sol-token-check/1`. There is no `score` or `verdict` field.

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json
```

Top-level keys in the saved USDC sample ([`examples/usdc.json`](../examples/usdc.json)):

```json
{
  "schema": "sol-token-check/1",
  "tool": "sol-token-check",
  "tool_version": "0.1.0",
  "generated_at": "2026-11-28T12:58:20Z",
  "rpc_host": "https://api.mainnet-beta.solana.com",
  "mint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "disclaimer": "Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.",
  "token": {
    "program": "SPL Token",
    "program_id": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "decimals": 6,
    "supply_raw": "8805238811258652",
    "supply_ui": "8805238811.258652",
    "is_initialized": true
  },
  "authorities": { },
  "token2022_extensions": null,
  "metadata": { },
  "concentration": { },
  "lp": { },
  "age": { },
  "flags": [ ],
  "flag_counts": { "high": 2, "warn": 1, "info": 3 },
  "not_checked": [ ]
}
```

Each flag object has `id`, `severity`, `title` and `explanation`. Some also include a `checklist_item` integer. `flag_counts` is `{high, warn, info}`. `token2022_extensions` is `null` for an original SPL Token mint; for Token-2022 each row has `name`, `assessment` (`flagged`, `not_flagged`, or `not_checked`), `risky` (true, false, or null when not checked), and `details`. `rpc_host` is scheme plus host only — if the URL contained an API key in the path or query, that key is not printed.

### `--rpc-url` and `SOL_RPC_URL`

Default: `https://api.mainnet-beta.solana.com`. If `SOL_RPC_URL` is set, that value is the default instead. `--rpc-url` on the command line wins over the environment variable.

```bash
python3 -m sol_token_check MINT --rpc-url https://your-rpc.example
# or
export SOL_RPC_URL=https://your-rpc.example
python3 -m sol_token_check MINT
```

The URL must be `http` or `https` with a host, or the process exits 2:

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --rpc-url not-a-url
```

```
error: RPC URL must be an http(s) URL
```

Holder concentration and LP-burn percentages need an endpoint that allows `getTokenLargestAccounts`. The default Solana RPC often refuses that method (see [Troubleshooting](#troubleshooting)). Authorities, Token-2022 extensions, supply, metadata and age still run when that method is refused.

### `--raydium-pool` and `--lp-mint`

LP burn is checked only when you pass one or both of these. The tool never guesses where liquidity is. `--raydium-pool` accepts a Raydium AMM v4 pool account only (752-byte layout, owned by `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8`). Other pool types are not read; pass `--lp-mint` if you already know the LP mint.

```bash
python3 -m sol_token_check So11111111111111111111111111111111111111112 \
  --raydium-pool 58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2
```

The saved sample ([`examples/sol-pool.md`](../examples/sol-pool.md)) recorded that real pool layout, but the Solana RPC still refused holder listing, so LP burn stayed `unknown`:

```markdown
| LP burn | unknown |
```

```
- **[info] LP burn: unknown** (`LP_UNKNOWN`): LP holders could not be read: this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
```

If both flags are set and the addresses disagree, that is not a fatal error: LP burn is reported as `unknown` (`LP_UNKNOWN`) with a reason of the form `--lp-mint … does not match the pool's LP mint …`, and the rest of the report still runs. The same `LP_UNKNOWN` path is used when the pool account is missing, is not Raydium AMM v4, does not hold this token, or LP holders cannot be read.

Percentages are of the LP mint's *current* supply over its 20 largest token accounts. Only the incinerator and the System Program address count as burned. Program-held LP is never labelled "locked".

### `--max-pages`

How many `getSignaturesForAddress` pages (1,000 signatures each, `finalized`) to scan when estimating age. Default 5. Values outside 1–50 exit 2 *before* any RPC call:

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --max-pages 0
```

```
error: --max-pages must be between 1 and 50
```

`NEW_TOKEN` (under 48 hours) and `RECENT_TOKEN` (under 7 days) are raised only when paging of the mint history completed. If paging is capped, the report says "at least" (or "unknown" on a busy mint whose scanned window is under an hour) and never raises `NEW_TOKEN`. Solana RPC nodes can also prune history, which can overstate how new a token is.

### `--timeout`

Per-request timeout in seconds. Default 20. Transient HTTP 429 (except a method the endpoint does not allow at all), 502, 503, 504, and connection or timeout errors are retried up to 4 times. The client also waits at least 0.3 seconds between requests.

### `--out FILE`

Write the report to `FILE` instead of stdout. The format still follows `--json` or Markdown. Parent directories are not created; the path must be writable.

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json --out report.json
```

### `--fail-on {warn,high}`

After the report is written (to stdout or `--out`), exit 1 if any flag of that severity or worse was raised:

- `--fail-on high` matches only `high`
- `--fail-on warn` matches `high` or `warn`
- `info` flags never trigger this

USDC's saved report has two `high` flags, so this exits 1 and still writes the file:

```bash
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --fail-on high --out usdc.md
echo $?    # 1
```

A report with no `high` or `warn` flags would exit 0 with `--fail-on high` or `--fail-on warn`. That still does not mean the token is without risk.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | The mint was read and the report was written. `--fail-on` was not set, or it did not match. |
| 1 | The report was written, then `--fail-on` matched. |
| 2 | Error: invalid address, bad `--rpc-url`, `--max-pages` out of range, mint not found, or an RPC failure while reading the mint itself. The error is printed to stderr, prefixed with `error:`. |

## What the checks mean (and do not guarantee)

Severities are attention levels, not verdicts. `high` is a prompt to look, not a fail. A regulated stablecoin will typically raise `high` for mint and freeze authority because those authorities are present.

The tool lists facts and flags only. It does not compute a score, a rating, or a verdict. It does not detect every risk, and it does not say that a token is a scam or that it is safe.

What is *not* checked is listed in every report: creator or dev wallet share, honeypot or sell simulation, liquidity depth, socials, creator history, and bundled launches. The tool also does not identify lock programs or unlock dates, does not fetch off-chain metadata at the URI, does not read a transfer-hook program's code, and does not discover a token's pools on its own.

See the [README flag table](../README.md#what-it-checks) and [CRITERIA.md](CRITERIA.md) for each flag id, threshold, and data source.

## Troubleshooting

| What you see | What it usually means | What to try |
|---|---|---|
| `error: mint is not a valid Solana address: '…'` (exit 2) | The mint (or `--lp-mint` / `--raydium-pool`) is not a valid base58 pubkey. Rejected before any RPC call. | Pass the mint address, not a token account or a typo. |
| `error: --max-pages must be between 1 and 50` (exit 2) | `--max-pages` was 0, negative, or above 50. | Use a value from 1 to 50. Default is 5. |
| `error: RPC URL must be an http(s) URL` (exit 2) | `--rpc-url` / `SOL_RPC_URL` is missing a host or is not `http`/`https`. | Use a full `https://…` endpoint URL. |
| `error: account not found on this RPC (wrong address, wrong cluster, or closed)` (exit 2) | The address is well-formed but this RPC has no account there. | Check the mint, and that the RPC is on the same cluster (the default is mainnet). |
| `error: address is not owned by the SPL Token or Token-2022 program` (exit 2) | The account exists but is not a token mint. | Pass the mint, not a wallet or an arbitrary program account. |
| `error: address is a token program account but not a mint` (exit 2) | The address is likely a token *account*. | Pass the mint address for that token. |
| `CONCENTRATION_NOT_CHECKED` and/or `LP_UNKNOWN`, text about HTTP 429 and "method limit 0" | The RPC refused `getTokenLargestAccounts` on its current plan. The tool fails that method immediately (it does not retry a method the endpoint does not allow) and continues. Authorities, extensions, supply, metadata and age still run. | Pass `--rpc-url` (or set `SOL_RPC_URL`) to an endpoint that allows the method. Many providers' no-cost plans do. |
| Holder or LP data is present on one RPC and missing on another | Facts come from one RPC at one moment. Endpoints differ in method allow-lists and history. | Compare `rpc_host` in the report. Do not treat two RPCs as interchangeable. |
| Age is "unknown (paging capped on a busy mint; … 0m …)" or `AGE_CAPPED` | The scan hit `--max-pages` and the signatures all fell in a short window (under an hour). That is recent activity, not the token's age. | Raise `--max-pages`, or treat age as not determined. The saved USDC example shows this. |
| Age is "at least …" (`AGE_CAPPED` or `AGE_LOWER_BOUND`) | Paging was capped. If a metadata-account history was used, the token is at least that old; the real age may be longer. `NEW_TOKEN` is not raised when capped. | Raise `--max-pages` to look further back. Remember that pruned RPC history can still overstate newness. |
| `T22_RAW_NOT_CHECKED` (warn) | The raw Token-2022 mint account could not be read, so extensions come from jsonParsed only. The report is incomplete. | Retry, or try another RPC. Do not treat unlisted extensions as absent. |
| `T22_UNASSESSED` (warn) | A Token-2022 extension is present that this tool does not interpret (for example confidential-transfer). It is listed as not checked, never as "not flagged". | Read the extension name in the details table. Absence of a flag is not a clearance. |
| `T22_EXTENSION_MISMATCH` (warn) | jsonParsed and the raw TLV list disagree, or the raw TLV could not be fully parsed. Raw-only types are treated as not checked. | The report is incomplete for those types. Try another RPC if the mismatch persists. |
| `LP_UNKNOWN` when you passed a pool | The pool was missing, not Raydium AMM v4, does not hold this mint, `--lp-mint` disagreed, or LP holders could not be read. | Confirm the pool program and mints, or pass `--lp-mint` for a known LP mint, on an RPC that allows holder listing. |
| Exit code 1, but a report was written | `--fail-on` matched. This is not a crash. | Read the report. 1 means a flag of that severity or worse was raised, not that the token "failed" an audit. |
| Process is slow, or `error: RPC request failed: …` / `HTTP 429` on methods other than a blocked holder listing | Transient rate limits or timeouts. The client retries up to 4 times and spaces requests by at least 0.3 seconds. | Increase `--timeout`, wait and retry, or use a less busy endpoint. |
| The static page shows a saved report and does not look up a mint | `site/index.html` is a local viewer for a JSON file the CLI already saved. It makes no network requests. | Run the CLI, save `--json`, then open the page and use the file picker. |

## Static report viewer

`site/index.html` renders a saved JSON report in a browser. It makes **no network requests** (a `Content-Security-Policy` of `connect-src 'none'` enforces that) and has no wallet connection. Open the file locally; use the file picker to view a report you saved with `--json`. A screenshot of the bundled USDC sample is in [`docs/demo-screenshot.png`](demo-screenshot.png).

## Tests

The unit tests do not use the network. They replay recorded Solana RPC fixtures and hand-built holder and LP responses:

```bash
python3 -m unittest discover -s tests -t .
```

`scripts/record_example.py` is the only script that talks to an RPC. `scripts/regen_examples.py` rebuilds `examples/` from saved fixtures. `scripts/build_site.py` copies `examples/usdc.json` into the demo page and does not use the network.

Holder and LP logic is tested against hand-built responses whose shape follows the Solana JSON-RPC documentation, not against a recorded live `getTokenLargestAccounts` response, because none could be recorded from the default Solana RPC endpoint. Treat those two checks as unverified against a live endpoint until you have run them on one that allows the method. See [`tests/fixtures/README.md`](../tests/fixtures/README.md).
