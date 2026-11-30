# Token check: `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo`

> **Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.**

Generated 2026-11-28T12:58:34Z from `https://api.mainnet-beta.solana.com` with sol-token-check 0.1.0. Read-only; no keys, no transactions.

## Summary

| Item | Result |
|---|---|
| Flags | 3 high, 7 warn, 3 info (counts are not a score) |
| Program | Token-2022 |
| Supply / decimals | 738568181.056273 / 6 |
| Mint authority | present (`DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX`) |
| Freeze authority | present (`2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk`) |
| Concentration | this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url. |
| Metadata | mutable; update authority `2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk` |
| LP burn | unknown |
| Age | at least 1h 32m (paging capped, real age unknown) |

## Flags

- **[HIGH] Mint authority is present** (`MINT_AUTHORITY_LIVE`): DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX can create new tokens at any time, which dilutes holders. Issuer-controlled tokens such as stablecoins do this on purpose, so read it as 'who controls it?', not as proof of a problem.
- **[HIGH] Freeze authority is present** (`FREEZE_AUTHORITY_LIVE`): 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can freeze any holder's token account so it cannot transfer. Regulated issuers keep this on purpose; on other tokens it is a control risk.
- **[HIGH] Permanent delegate is set** (`PERMANENT_DELEGATE`): 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can transfer or burn tokens from ANY holder's account without asking.
- **[WARN] Mint close authority is set** (`MINT_CLOSE_AUTHORITY`): 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can close the mint account once its supply is 0, which removes the token's mint record from the chain.
- **[WARN] Transfer fee extension present, fee is 0 now** (`T22_TRANSFER_FEE`): The fee is 0 bps today, but 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can change it. A new fee takes effect only from a later epoch, not immediately.
- **[WARN] Token-2022 extension confidentialTransferMint was not assessed** (`T22_UNASSESSED`): The confidentialTransferMint extension is present (jsonParsed) but this tool does not interpret it, so it is not treated as clear. It may affect transfers, displayed amounts, or hidden balances.
- **[WARN] Token-2022 extension confidentialTransferFeeConfig was not assessed** (`T22_UNASSESSED`): The confidentialTransferFeeConfig extension is present (jsonParsed) but this tool does not interpret it, so it is not treated as clear. It may affect transfers, displayed amounts, or hidden balances.
- **[WARN] Transfer hook extension present, no program set now** (`T22_TRANSFER_HOOK`): No hook program is set, but 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can set one.
- **[WARN] Metadata pointer authority is set** (`METADATA_POINTER_AUTHORITY`): 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk can change the Token-2022 metadata pointer, which can retarget the account that holds the token's name, symbol and URI.
- **[WARN] Embedded metadata can be changed** (`METADATA_MUTABLE`): 2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk is the update authority of the Token-2022 embedded metadata and can change the name, symbol and URI.
- **[info] Concentration could not be checked** (`CONCENTRATION_NOT_CHECKED`): this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
- **[info] LP burn: unknown** (`LP_UNKNOWN`): Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or --lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only on a bonding curve, there is no LP yet.
- **[info] Age is a lower bound: at least 1h 32m** (`AGE_CAPPED`): Paging was capped at 1000 signatures, so only the newest activity was seen.

## Details

### Token-2022 extensions

| Extension | Assessment | Details |
|---|---|---|
| mintCloseAuthority | yes | {'close_authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk'} |
| permanentDelegate | yes | {'delegate': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk'} |
| transferFeeConfig | yes | {'older_fee_bps': 0, 'newer_fee_bps': 0, 'config_authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk', 'withdraw_authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk', 'max_fee_newer': 0} |
| confidentialTransferMint | not checked | {'reason': 'This tool does not interpret this extension; listed as not checked, not as clear.', 'source': 'jsonParsed'} |
| confidentialTransferFeeConfig | not checked | {'reason': 'This tool does not interpret this extension; listed as not checked, not as clear.', 'source': 'jsonParsed'} |
| transferHook | yes | {'authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk', 'program_id': None} |
| metadataPointer | yes | {'authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk', 'metadata_address': '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'} |
| tokenMetadata | yes | {'update_authority': '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk'} |

### Holder concentration

this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.

### Metadata

- Source: token-2022 tokenMetadata extension
- Name / symbol: PayPal USD / PYUSD
- URI: `https://token-metadata.paxos.com/pyusd_metadata/prod/solana/pyusd_metadata.json`
- Update authority: `2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk`
- Mutable: yes

### LP burn

Status: **unknown**

Not determined. A mint address alone does not say where its liquidity is. Pass --raydium-pool or --lp-mint to check whether that pool's LP tokens sit at a burn address. If the token trades only on a bonding curve, there is no LP yet.

### Age

- Oldest signature seen: `AouNAzX5kjvkgjVLnGazFQkSmjEeLffFnF63zLBWskHLLtXH6utrK6eLrZd545y26iMcLPk9ovJiApqHoGHtL3F` at 2026-11-28T11:25:55Z
- Pages fetched: 1 of max 1 (1000 signatures)
- Paging stopped after 1 pages (1000 signatures) to keep the check cheap. The token is AT LEAST 1h 32m old; its real age is not known. Raise --max-pages to look further back.

## Not checked

- **concentration**: this RPC endpoint does not allow getTokenLargestAccounts on its current plan (HTTP 429, method limit 0). Keyless Solana RPC nodes often restrict getTokenLargestAccounts; try another endpoint with --rpc-url.
- **creator/dev wallet share**: Not determinable from the mint alone.
- **honeypot / sell simulation**: Needs trade history or a simulation; not done.
- **liquidity depth, socials, creator history, bundled launch**: Not on-chain mint facts; not done.

---

Not financial advice. This tool reports facts read from on-chain data at one moment in time. A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. It lists findings and flags only, with no verdict.
