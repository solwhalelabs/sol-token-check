# sol-token-check

A read-only command-line tool that reads a Solana token's on-chain data and lists **facts and flags**. Each flag has a severity (`high`, `warn`, or `info`). The tool does not compute a score, a rating, or a verdict.

> **Not financial advice.** This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.

- Python 3.9+, [standard library](https://docs.python.org/3/library/) only. No third-party package dependencies, and no API key is required.
- Read-only: it only calls read RPC methods, never holds a key, never signs, and never sends a transaction.
- Markdown output by default; JSON with `--json`.
- MIT licensed. Author: [SolWhale Labs](https://github.com/solwhalelabs).

## Install and quick start

Install straight from GitHub (the package is not on PyPI), then check a token. Needs Python 3.9 or newer and nothing else:

```bash
python3 -m pip install git+https://github.com/solwhalelabs/sol-token-check.git
sol-token-check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --max-pages 1
```

The second line reads USD Coin on Solana mainnet and prints a Markdown report. Add `--json` for JSON. No API key is needed. Holder concentration needs an RPC node that allows `getTokenLargestAccounts`; pass one with `--rpc-url` (see [Usage](#usage)).

![Terminal output of sol-token-check for USD Coin: the Summary table and the first flags](docs/quickstart.png)

The screenshot is the real output of that command, cropped to the first lines. Contributing: see [CONTRIBUTING.md](CONTRIBUTING.md).

## What it checks

Severities are attention levels, not verdicts. A regulated stablecoin, for example, will typically raise `high` flags for mint and freeze authority because those authorities are present — the explanation says to read that as "who controls it?", not as proof of a problem.

| Flag id | What it means | Severity | Data source |
|---|---|---|---|
| `MINT_AUTHORITY_LIVE` | A mint authority is present and can create new tokens. | high | Mint account (`getAccountInfo`, jsonParsed, `finalized`) |
| `FREEZE_AUTHORITY_LIVE` | A freeze authority is present and can freeze any holder's token account. | high | Same mint account |
| `T22_TRANSFER_FEE` | Token-2022 transfer fee: a fee in basis points is set, or the fee is 0 now but a config authority can change it. | high if the older or newer fee is above 0 bps; warn if the fee is 0 bps and a config authority is set | Token-2022 `transferFeeConfig` on the mint |
| `T22_TRANSFER_HOOK` | A transfer-hook program is set, or only an authority that can set one is present. The hook program's code is not read. | high if a hook program id is set; warn if only an authority is set | Token-2022 `transferHook` |
| `PERMANENT_DELEGATE` | A permanent delegate can transfer or burn tokens from any holder's account. | high | Token-2022 `permanentDelegate` |
| `NON_TRANSFERABLE` | Holders cannot transfer the token (only burn it). | high | Token-2022 `nonTransferable` |
| `DEFAULT_ACCOUNT_FROZEN` | New token accounts are created frozen and must be thawed before they can move tokens. | high | Token-2022 `defaultAccountState` is `frozen` |
| `MINT_CLOSE_AUTHORITY` | An authority can close the mint account once supply is 0. | warn | Token-2022 `mintCloseAuthority` |
| `T22_PAUSABLE` | A pause authority can halt transfers and mints. | warn | Token-2022 `pausableConfig` |
| `T22_UNASSESSED` | A Token-2022 extension is present that this tool does not interpret (for example confidential-transfer, interest-bearing, or scaled-UI-amount). It is listed as not checked, never as "not flagged". | warn | jsonParsed and/or raw TLV |
| `T22_EXTENSION_MISMATCH` | The raw TLV list and the RPC's jsonParsed list of extensions disagree, or the raw TLV could not be fully parsed. Raw-only types are treated as not checked. | warn | jsonParsed crossed with raw `getAccountInfo` (base64) |
| `T22_RAW_NOT_CHECKED` | The raw mint account could not be read, so extensions come from jsonParsed only. The report is incomplete. | warn | Raw `getAccountInfo` |
| `TOP10_CONCENTRATION` | Combined share of the 10 largest *wallet* holders (excluding program-controlled and burn addresses) is above 30% of total supply. If owners could not be resolved, the same 30% line is applied to all visible accounts and the severity is warn. | high, or warn if owners are unresolved | `getTokenLargestAccounts` (at most the 20 largest token accounts, `finalized`) and owner resolution via `getMultipleAccounts` |
| `TOP1_HOLDER` | The largest single *wallet* holder (excluding program-controlled and burn addresses) is above 10% of total supply. Not raised when owners are unresolved. | high | Same holder listing |
| `TOP_HOLDER_IS_PROGRAM` | The single largest holder is a program-controlled address (a PDA, or an account owned by a program). That may be a pool or bonding curve, or a multisig or vesting vault; the tool cannot tell which. | info | Same holder listing |
| `HOLDERS_PARTIAL_VIEW` | A reminder that only the 20 largest token accounts are visible, so reported shares are lower bounds. Raised whenever concentration is measured (supply is not 0). | info | Limit of `getTokenLargestAccounts` |
| `CONCENTRATION_NOT_CHECKED` | The concentration check failed. The usual cause on the default keyless RPC node is that `getTokenLargestAccounts` was refused (see [RPC requirements](#rpc-requirements-and-limits)). | info | Check wrapper |
| `METADATA_MUTABLE` | Metaplex metadata is mutable, or Token-2022 embedded metadata has an update authority. | warn | Derived Metaplex metadata account (hand-parsed) or the Token-2022 `tokenMetadata` extension |
| `METADATA_POINTER_AUTHORITY` | A Token-2022 `metadataPointer` authority is set and can retarget the account that holds the name, symbol and URI. | warn | `metadataPointer` on the mint (jsonParsed or raw TLV) |
| `METADATA_IMMUTABLE` | Metaplex metadata can no longer be changed. | info | Metaplex metadata account |
| `METADATA_NOT_FOUND` | No Metaplex metadata account at the derived address, and no Token-2022 embedded metadata. Mutability is then unknown, not "none". | info | `getAccountInfo` on the metadata PDA |
| `LP_BURNED` | At least 90% of the *current* LP mint supply sits at a burn address. | info | `--raydium-pool` (Raydium AMM v4 only) or `--lp-mint`, then the LP mint and `getTokenLargestAccounts` |
| `LP_PARTIALLY_BURNED` | Some of the current LP supply (but less than 90%) sits at a burn address. | warn | Same |
| `LP_NOT_BURNED` | Nothing was found at a burn address, and more than 10% of the current LP supply is in ordinary wallets. | high | Same |
| `LP_HELD_BY_PROGRAM` | Nothing was found at a burn address, and wallet share is 10% or less (the rest is program-controlled). Not treated as burned or locked: the tool does not identify lock programs or unlock dates. | warn | Same |
| `LP_SUPPLY_ZERO` | The LP mint's current supply is 0 (every LP token has been burned or redeemed; the tool cannot tell which, nor whether the pool still has reserves). | warn | LP mint account |
| `LP_UNKNOWN` | No `--raydium-pool` or `--lp-mint` was given, the supplied pool does not hold this token or is not Raydium AMM v4, or LP holders could not be read (including when `getTokenLargestAccounts` is refused). The tool never guesses where liquidity is. | info | Optional pool/LP input |
| `NEW_TOKEN` | The oldest signature seen is under 48 hours old. Raised only when paging of the mint history completed. | warn | `getSignaturesForAddress` on the mint (pages of 1,000, `--max-pages`, default 5) |
| `RECENT_TOKEN` | The oldest signature seen is under 7 days old (and at least 48 hours). Paging must have completed. | info | Same |
| `AGE` | Paging completed and the oldest signature is 7 days or older. | info | Same |
| `AGE_LOWER_BOUND` | Mint history was capped; the metadata account's full (usually shorter) history was used instead. The token is *at least* this old; the real age may be longer. | info | Mint signatures, then the metadata PDA |
| `AGE_CAPPED` | Paging was capped and no better metadata lower bound was available. The report says "at least" and never raises `NEW_TOKEN`. | info | Mint signatures |
| `METADATA_NOT_CHECKED`, `LP_NOT_CHECKED`, `AGE_NOT_CHECKED` | That check failed with an RPC or value error. | info | Check wrapper |

Program is reported as `SPL Token` or `Token-2022` from the mint account's owner. Supply and decimals are also taken from the mint account. Supply is not adjusted for Token-2022 interest-bearing or scaled-amount extensions.

"Program-controlled" means a PDA or an account whose owner is not the System Program. That includes AMM pools and bonding curves, but also multisigs, vesting and staking vaults, so the "excluding program-controlled" concentration figures are a lower bound. Exchange wallets look like ordinary wallets. Burn owners are only the Solana incinerator (`1nc1nerator11111111111111111111111111111111`) and the System Program address (`11111111111111111111111111111111`).

Token-2022 extensions are taken from the RPC's jsonParsed view and cross-checked against a raw TLV parse of the same mint account (base64; the account-type byte sits at offset 165 on an extended mint, and TLV follows it). An extension this tool does not interpret (for example confidential-transfer, interest-bearing, or scaled-UI-amount) is listed as **not checked**, never as "not flagged", and raises `T22_UNASSESSED`. If the two views disagree, or a raw type is missing from jsonParsed, the report raises `T22_EXTENSION_MISMATCH` and treats raw-only types as not checked. A `metadataPointer` authority is treated as a way to change metadata and raises `METADATA_POINTER_AUTHORITY`. A transfer-hook program, when present, is named but its code is not read.

Metadata is taken from Token-2022 embedded metadata if that extension is present, otherwise from the derived Metaplex Token Metadata account. The metadata URI is recorded, not fetched. If neither source exists, metadata is "not found" — not "none".

LP burn is checked only if you pass `--raydium-pool` (Raydium AMM v4 pool account, 752-byte layout) or `--lp-mint`. Other pool types are not read. Percentages are of the LP mint's *current* supply over its 20 largest token accounts; LP destroyed with a burn instruction is no longer in that supply and cannot be seen without transaction history.

Age is the time since the oldest signature the RPC returned for the mint (or, if mint paging was capped, for the metadata account). RPC nodes can prune old history, which would make a token look newer than it is. On a busy mint, a capped scan can report a lower bound of only a few minutes (the saved USDC example shows this).

Thresholds used by the flags above: top-10 wallet share **above 30%**, single wallet **above 10%**, LP treated as burned at **90% or more**, "new" under **48 hours**, "recent" under **7 days**. Concentration lines are strict greater-than (exactly 30% or 10% is not flagged). See [`docs/CRITERIA.md`](docs/CRITERIA.md) for the same table.

## What it does not do

- It does not compute a score or a verdict.
- It does not detect LP *locks*, lock programs, or unlock dates. Program-held LP is reported as "not verified", never as "locked". The Markdown summary row is labelled "LP burn".
- It does not check creator or dev wallet share, bundled launches, honeypot or sell behaviour, liquidity depth, socials, or creator history. Every report lists these under "Not checked".
- It does not identify who an authority is, or whether a mint/freeze authority is a multisig or a single wallet.
- It does not fetch off-chain metadata at the URI, read a transfer-hook program, or discover a token's pools on its own.

## Install

Requires Python 3.9+.

From a clone of this repository you can run the module with no install:

```bash
git clone https://github.com/solwhalelabs/sol-token-check.git
cd sol-token-check
python3 -m sol_token_check --version
```

Or install the package (this also provides the `sol-token-check` command, which is equivalent to `python3 -m sol_token_check`):

```bash
python3 -m pip install .
sol-token-check --version
```

A longer walkthrough — every option with sample output, exit codes, and troubleshooting — is in [`USAGE.md`](USAGE.md).

## Usage

```bash
# Markdown report (default) for USD Coin (USDC) on mainnet
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

# JSON
python3 -m sol_token_check EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json

# Holder concentration and LP burn need an RPC that allows getTokenLargestAccounts
python3 -m sol_token_check MINT --rpc-url https://your-rpc.example --max-pages 10

# Also check LP burn for a Raydium AMM v4 pool, or for a known LP mint
python3 -m sol_token_check MINT --raydium-pool POOL_ADDRESS
python3 -m sol_token_check MINT --lp-mint LP_MINT_ADDRESS

# Write to a file; exit 1 if any high flag is raised (the report is still written)
python3 -m sol_token_check MINT --json --out report.json --fail-on high
```

Sample Markdown and JSON from the default keyless RPC node (holder listing was refused that day) are in [`examples/`](examples/) and are walked through in [`USAGE.md`](USAGE.md).

| Option | Meaning |
|---|---|
| `mint` | Token mint address (required). |
| `--rpc-url` | RPC URL. Default `https://api.mainnet-beta.solana.com`, or the `SOL_RPC_URL` environment variable. Only the scheme and host are printed in reports, never the full URL, because RPC URLs often contain API keys. |
| `--json` | Print JSON (`indent=2`) instead of Markdown. |
| `--raydium-pool ADDR` | Raydium AMM v4 pool address, used to find that pool's LP mint and check it for burn. |
| `--lp-mint ADDR` | LP token mint to check for burn. If both this and `--raydium-pool` are set and they disagree, LP burn is reported as unknown (`LP_UNKNOWN`); the rest of the report still runs. |
| `--max-pages N` | How many signature pages (1,000 signatures each) to scan for age. Default 5. The CLI rejects values outside 1–50 (exit 2). |
| `--timeout SECONDS` | Per-request timeout. Default 20. |
| `--out FILE` | Write the report to `FILE` instead of stdout. |
| `--fail-on {warn,high}` | After writing the report, exit 1 if any flag of that severity or worse was raised (`high` matches only `high`; `warn` matches `high` or `warn`). Info flags never trigger this. |
| `--version` | Print `sol-token-check 0.1.0` and exit. |

Exit codes: `0` ok, `1` `--fail-on` matched, `2` error (invalid address, bad `--rpc-url`, `--max-pages` out of range, mint not found, or an RPC failure while reading the mint itself). Failures of later checks are listed in the report under `not_checked` and do not fail the process unless `--fail-on` applies to the resulting flags.

Saved sample reports (generated from the default keyless RPC node, which refused holder data that day):

- [`examples/usdc.md`](examples/usdc.md) / [`examples/usdc.json`](examples/usdc.json) — USD Coin (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`), original SPL Token program.
- [`examples/pyusd.md`](examples/pyusd.md) / [`examples/pyusd.json`](examples/pyusd.json) — PayPal USD (`2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo`), Token-2022 with several extensions.
- [`examples/sol-pool.md`](examples/sol-pool.md) / [`examples/sol-pool.json`](examples/sol-pool.json) — Wrapped SOL (`So11111111111111111111111111111111111111112`) with Raydium AMM v4 pool `58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2`, used to record a real pool layout. Holder listing was still refused, so LP burn is `unknown`.

The older `site/index.html` is a static page that renders a saved JSON report. It makes **no network requests** (a `Content-Security-Policy` of `connect-src 'none'` enforces that) and has no wallet connection. Open it in a browser; use the file picker to view a report you saved with `--json`. Screenshot of the bundled USDC sample:

![The static demo page showing the saved USDC report, with mint and freeze authority flags, mutable metadata, and concentration not checked because the keyless RPC node refused getTokenLargestAccounts.](docs/demo-screenshot.png)

## Web version (in your browser)

**https://solwhalelabs.com/sol-token-check/** runs the same checks in a browser tab. Paste a mint address and it calls a keyless RPC node directly from your browser, then lists the same facts and flags with the same ids, severities and wording. It is read-only: no wallet connection, no signing, no transactions, no API key, no account, no analytics and no third-party scripts. The page is plain HTML, CSS and JavaScript in [`docs/`](docs/) with no build step.

- **Default RPC:** `https://solana-rpc.publicnode.com`, a keyless RPC node that allows browser requests. The official `api.mainnet-beta.solana.com` refuses requests that come from web pages (HTTP 403), so it cannot be the default. You can type another RPC URL under Advanced; it is not stored, and only its host name is shown in results.
- **Holder concentration and LP burn usually show as "not checked".** Keyless RPC nodes refuse `getTokenLargestAccounts` (the default node answers HTTP 403 "Request blocked"). The page then says "not checked" with the reason; it never shows a refused check as "no flag". Enter an RPC URL that allows that method to get those two checks.
- **Privacy:** whoever runs the RPC node sees the address you look up and your IP address. GitHub Pages, which hosts the page, also sees your IP address when it loads. Nothing is sent to SolWhale Labs.
- Only `getAccountInfo`, `getMultipleAccounts`, `getTokenLargestAccounts` and `getSignaturesForAddress` are used, at `finalized` commitment. The page has a Content-Security-Policy that allows scripts and styles from its own files only.
- The browser code is a port of the Python checks. `tests/js/` replays the recorded fixtures and 50 recorded Python scenarios through it and requires identical reports (see Testing).

GitHub Pages setting: **Settings > Pages > Build and deployment > Source: Deploy from a branch > Branch `main`, folder `/docs`.** No workflow is needed; `docs/.nojekyll` turns off Jekyll.

## RPC requirements and limits

The methods this tool actually calls are `getAccountInfo`, `getMultipleAccounts`, `getTokenLargestAccounts`, and `getSignaturesForAddress`. All are read-only, and every call requests `commitment: finalized`. Writes, signing, and `sendTransaction` are not used. For a Token-2022 mint, `getAccountInfo` is also called with `encoding: base64` so extensions can be read from raw TLV as well as jsonParsed.

**The default keyless RPC node may refuse holder data.** When this package's sample fixtures were recorded, `https://api.mainnet-beta.solana.com` answered every `getTokenLargestAccounts` call with HTTP 429 and `x-ratelimit-method-limit: 0` ("method limit 0"). That call is what feeds **holder concentration** and **LP burn**. When it is refused, the tool fails that call immediately (it does not retry a method the endpoint does not allow), marks those checks "not checked" or "unknown", explains the 429, and carries on. Authorities, Token-2022 extensions, supply, metadata and age still run on that keyless RPC node.

To get holder and LP data, pass `--rpc-url` (or set `SOL_RPC_URL`) to an endpoint that allows `getTokenLargestAccounts`. Many RPC providers offer a no-cost plan that does. If the URL contains an API key, only the host appears in the report.

**Status of the holder and LP checks:** they are tested against hand-built responses whose shape follows the Solana JSON-RPC documentation (`tests/synth.py`), not against a recorded live `getTokenLargestAccounts` response, because none could be recorded from the default keyless RPC node. See [`tests/fixtures/README.md`](tests/fixtures/README.md). Treat those two checks as unverified against a live endpoint until you have run them on one that allows the method.

Other limits:

- Facts at one moment, from one RPC. Different RPCs can disagree.
- Keyless RPC nodes can prune signature history, which can overstate how new a token is.
- A clean report is only the absence of the flags above, at that moment.

## Output format

**Markdown** (default) starts and ends with the disclaimer, then a summary table, the flag list, details (extensions, holders, metadata, LP, age), and a "Not checked" section. Flag counts are labelled as counts, not a score. If no flags are raised, the Flags section says so and repeats that this does not mean the token is safe.

**JSON** (`--json`) is a single object, schema id `sol-token-check/1`. Top-level keys:

`schema`, `tool`, `tool_version`, `generated_at`, `rpc_host`, `mint`, `disclaimer`, `token`, `authorities`, `token2022_extensions`, `metadata`, `concentration`, `lp`, `age`, `flags`, `flag_counts`, `not_checked`.

Each flag has `id`, `severity`, `title` and `explanation`. Some flags also include a `checklist_item` integer. `flag_counts` is `{high, warn, info}`. `token2022_extensions` is `null` for an original SPL Token mint; each row has `name`, `assessment` (`flagged`, `not_flagged`, or `not_checked`), `risky` (true, false, or null when not checked), and `details`. There is no `score` or `verdict` field.

## Troubleshooting

The common cases:

- **Holder and LP data missing** (`CONCENTRATION_NOT_CHECKED` and/or `LP_UNKNOWN`), with HTTP 429 and "method limit 0": the default keyless RPC node often refuses `getTokenLargestAccounts`. Pass `--rpc-url` (or set `SOL_RPC_URL`) to an endpoint that allows that method. Authorities, extensions, supply, metadata and age still run.
- **`error: mint is not a valid Solana address` (exit 2):** the mint argument is not a valid pubkey. The tool rejects it before talking to an RPC.
- **Exit code 1 with a report still written:** `--fail-on` matched. The report is written first; 1 means a flag of that severity or worse was raised, not that the run crashed.

The full list of error strings, exit codes, and Token-2022 / age / LP cases is in [`USAGE.md`](USAGE.md#troubleshooting).

## Testing

The unit tests do not use the network. They replay recorded keyless RPC node fixtures and the hand-built holder/LP responses described above:

```bash
python3 -m unittest discover -s tests -t .
# from the repository root, this is equivalent:
python3 -m unittest discover -s tests
```

The browser code has its own tests, which need only `node` 20 or newer (no npm packages) and do not use the network either:

```bash
node --test tests/js/*.test.js
```

They replay the recorded fixtures and `tests/js/golden/scenarios.json` (50 scenarios recorded from the Python tool by `scripts/make_js_golden.py`) through `docs/stc.js` and require reports identical to Python's. Other tests cover the RPC client (read-only methods only, https only, honest errors) and static rules for the served page (strict CSP, no wallet or signing code, no storage, no third parties).

`scripts/compare_live.py MINT` is the other script that talks to an RPC: it runs the Python CLI and the page's logic in node on the same mint and compares the flags.

`scripts/record_example.py` also talks to an RPC: it writes a replayable fixture under `tests/fixtures/` and the matching report under `examples/`.

## Disclaimer

Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.

## Support / Tip jar

Tips are voluntary and support open-source tools; no perks or returns.

SOL (Solana): `EswD7FenHrwKLHpfNkEXZctd1Luz5yLKEsUjFv1TCA4H`

<img src="assets/tip-sol-qr.png" alt="QR code for the SOL tip address" width="160">

Optional EVM: `0x672791c02ff009e8ba37A4C59ed9E2e0F67D201d`


Tip page: https://solwhalelabs.com/solwhale-watch/tip/

## Licence

[MIT](LICENSE) © 2026 SolWhale Labs
