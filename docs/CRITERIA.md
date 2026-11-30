# Criteria

sol-token-check reports **facts and flags**. It never computes a score or a verdict (PASS/FAIL, safe/unsafe). The
severities are an attention level, not a judgement:

| Severity | Meaning |
|---|---|
| `high` | A control or concentration figure that would typically be treated as a hard stop when screening a new token. It can be perfectly legitimate for some tokens (for example a regulated stablecoin keeps mint and freeze authority on purpose). |
| `warn` | A control that is present but not currently being used, or a concentration / LP figure that is notable but below the high line. |
| `info` | A fact worth knowing, or something that could not be determined. |

These thresholds and flag names are documented here so reports stay consistent. They are not a rating.

## Flag table

| Flag id | Severity | Check |
|---|---|---|
| `MINT_AUTHORITY_LIVE` | high | mint authority present |
| `FREEZE_AUTHORITY_LIVE` | high | freeze authority present |
| `T22_TRANSFER_FEE` | high if fee > 0 bps, warn if 0 bps but a config authority can change it | Token-2022 transfer fee |
| `T22_TRANSFER_HOOK` | high if a hook program is set, warn if only an authority exists | Token-2022 transfer hook |
| `PERMANENT_DELEGATE` | high | Token-2022 permanent delegate set |
| `NON_TRANSFERABLE` | high | Token-2022 non-transferable |
| `DEFAULT_ACCOUNT_FROZEN` | high | new token accounts start frozen |
| `MINT_CLOSE_AUTHORITY` | warn | mint close authority set |
| `T22_PAUSABLE` | warn | pausable extension |
| `T22_UNASSESSED` | warn | a Token-2022 extension is present that this tool does not interpret; listed as not checked, never as clear |
| `T22_EXTENSION_MISMATCH` | warn | jsonParsed and raw TLV extension lists disagree, or raw TLV could not be fully parsed |
| `T22_RAW_NOT_CHECKED` | warn | the raw mint account could not be read; the report is incomplete |
| `TOP10_CONCENTRATION` | high above 30% (warn if owners could not be resolved) | top-10 holders excluding program-controlled and burn addresses |
| `TOP1_HOLDER` | high above 10% | largest single non-program holder |
| `TOP_HOLDER_IS_PROGRAM` | info | largest holder is a program-controlled address |
| `HOLDERS_PARTIAL_VIEW` | info | only the 20 largest token accounts are visible |
| `METADATA_MUTABLE` | warn | Metaplex `is_mutable` true (or Token-2022 embedded metadata has an update authority) |
| `METADATA_POINTER_AUTHORITY` | warn | Token-2022 metadata pointer has an authority that can retarget metadata |
| `METADATA_IMMUTABLE` | info | Metaplex metadata can no longer be changed |
| `METADATA_NOT_FOUND` | info | no Metaplex or Token-2022 embedded metadata |
| `LP_BURNED` | info | at least 90% of the supplied LP mint's current supply sits at a burn address |
| `LP_PARTIALLY_BURNED` | warn | some, but less than 90%, of current LP supply is at a burn address |
| `LP_NOT_BURNED` | high | 0% burned and ordinary wallets hold more than 10% |
| `LP_HELD_BY_PROGRAM` | warn | 0% burned and wallet share is 10% or less (the rest is program-controlled; not treated as locked) |
| `LP_SUPPLY_ZERO` | warn | LP mint's current supply is 0 |
| `LP_UNKNOWN` | info | no LP mint or pool supplied, or it could not be read |
| `NEW_TOKEN` | warn | oldest signature under 48 hours old (only when paging was complete) |
| `RECENT_TOKEN` | info | oldest signature under 7 days old (only when paging was complete) |
| `AGE` | info | paging completed and the oldest signature is 7 days or older |
| `AGE_LOWER_BOUND` | info | mint history was capped; metadata history used as a lower bound |
| `AGE_CAPPED` | info | paging was capped and no better lower bound was available |
| `CONCENTRATION_NOT_CHECKED`, `METADATA_NOT_CHECKED`, `LP_NOT_CHECKED`, `AGE_NOT_CHECKED` | info | that check failed with an RPC or value error |

## Thresholds

| Value | Used here |
|---|---|
| Top-10 share of non-program holders | strictly greater than 30% (exactly 30% is not flagged) |
| Single non-program holder | strictly greater than 10% (exactly 10% is not flagged) |
| LP burned | 90% or more of current LP supply at a burn address |
| `LP_NOT_BURNED` (high) | 0% at a burn address and wallets hold more than 10%; otherwise, if nothing is burned, `LP_HELD_BY_PROGRAM` (warn) |
| New token | under 48 hours, only when paging completed |
| Recent token | under 7 days, only when paging completed |
| Burn owners | only the incinerator `1nc1nerator11111111111111111111111111111111` and the System Program address `11111111111111111111111111111111` |

## Deliberate limits

- **No verdict:** this tool does not roll flags into PASS / CAUTION / FLAGGED. `high` is a prompt to look, not a fail.
- **Excluding program-controlled holders:** there is no external known-account feed. Every program-controlled owner (a PDA, or an account owned by a program) is treated as "program", which includes pools and bonding curves but also multisigs and vesting vaults. Both the all-owners and the excluding-program numbers are reported; the excluding-program number is a lower bound on concentration.
- **Locked LP:** this tool can only honestly show burned (LP at a burn address). It does not identify lock programs or unlock dates, so a program-held LP is `LP_HELD_BY_PROGRAM` with "not verified", never "locked".
- **Pausable and default-frozen:** included as flags because their effect resembles a freeze.

## Not checked (also in every report)

Creator/dev wallet share, bundled launches, liquidity depth, socials, creator history, and honeypot / sell tests. These need trade history, an indexer or another data source, or a transaction simulation, and are listed under "Not checked".
