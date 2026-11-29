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
- **[info] Concentration could not be checked** (`CONCENTRATION_NOT_CHECKED`): this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
- **[info] LP burn: unknown** (`LP_UNKNOWN`): Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or --lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only on a bonding curve, there is no LP yet.
- **[info] Age could not be determined (paging capped on a busy mint)** (`AGE_CAPPED`): The scan stopped after 2000 signatures, all from the last 0m. That window is recent activity, not the token's age.

## Details

### Token-2022 extensions

Not applicable: this mint uses the original SPL Token program, which has no extensions.

### Holder concentration

this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.

### Metadata

- Source: Metaplex Token Metadata
- Name / symbol: USD Coin / USDC
- URI: ``
- Update authority: `2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9`
- Mutable: yes

### LP burn

Status: **unknown**

Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or --lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only on a bonding curve, there is no LP yet.

### Age

- Oldest signature seen: `58wYXgVDJScp76cwMt8bVfNwY6eHm5bn3fwucn22sMCAVdWPBj9kj1bEpyhKpU4xAT9TcRQautsr1UjwN7WPrvQx` at 2026-11-28T12:57:38Z
- Pages fetched: 2 of max 2 (2000 signatures)
- Paging stopped after 2 pages (2000 signatures). Those signatures all fall within the last 0m, which only shows recent activity on a busy mint — not a useful age. The real age is unknown and is almost certainly much longer. Raise --max-pages to look further back, or treat age as not determined.

## Not checked

- **concentration**: this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
- **creator/dev wallet share**: Not determinable from the mint alone.
- **honeypot / sell simulation**: Needs trade history or a simulation; not done.
- **liquidity depth, socials, creator history, bundled launch**: Not on-chain mint facts; not done.

---

Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.
