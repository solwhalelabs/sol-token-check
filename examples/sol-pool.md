# Token check: `So11111111111111111111111111111111111111112`

> **Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.**

Generated 2026-11-28T12:58:39Z from `https://api.mainnet-beta.solana.com` with sol-token-check 0.1.0. Read-only; no keys, no transactions.

## Summary

| Item | Result |
|---|---|
| Flags | 0 high, 1 warn, 2 info (counts are not a score) |
| Program | SPL Token |
| Supply / decimals | 0 / 9 |
| Mint authority | revoked |
| Freeze authority | revoked |
| Concentration | Supply is 0, so there are no holders to measure. |
| Metadata | mutable; update authority `AqH29mZfQFgRpfwaPoTMWSKJ5kqauoc1FwVBRksZyQrt` |
| LP burn | unknown |
| Age | unknown (paging capped on a busy mint; 1000 signatures spanned 0m, which is not a useful age) |

## Flags

- **[WARN] Metadata is mutable** (`METADATA_MUTABLE`): The update authority AqH29mZfQFgRpfwaPoTMWSKJ5kqauoc1FwVBRksZyQrt can change the token's name, symbol, image link and creators. Many legitimate projects leave this on.
- **[info] LP burn: unknown** (`LP_UNKNOWN`): LP holders could not be read: this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
- **[info] Age could not be determined (paging capped on a busy mint)** (`AGE_CAPPED`): The scan stopped after 1000 signatures, all from the last 0m. That window is recent activity, not the token's age.

## Details

### Token-2022 extensions

Not applicable: this mint uses the original SPL Token program, which has no extensions.

### Holder concentration

Supply is 0, so there are no holders to measure.

### Metadata

- Source: Metaplex Token Metadata
- Name / symbol: Wrapped SOL / SOL
- URI: ``
- Update authority: `AqH29mZfQFgRpfwaPoTMWSKJ5kqauoc1FwVBRksZyQrt`
- Mutable: yes

### LP burn

Status: **unknown**

LP holders could not be read: this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.

### Age

- Oldest signature seen: `2nTLbJ4GRJVtaWwCkUhet1471D6CaLn5Uw8nKVcsBkGFYjUZNjfjdJpghfuNG5JJ1SETL8CaTrX2uurZVACsCFmZ` at 2026-11-28T12:58:45Z
- Pages fetched: 1 of max 1 (1000 signatures)
- Paging stopped after 1 pages (1000 signatures). Those signatures all fall within the last 0m, which only shows recent activity on a busy mint — not a useful age. The real age is unknown and is almost certainly much longer. Raise --max-pages to look further back, or treat age as not determined.

## Not checked

- **creator/dev wallet share**: Not determinable from the mint alone.
- **honeypot / sell simulation**: Needs trade history or a simulation; not done.
- **liquidity depth, socials, creator history, bundled launch**: Not on-chain mint facts; not done.

---

Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.
