# Test fixtures

`usdc.json`, `pyusd.json` and `sol-pool.json` are RECORDED from the real public RPC (`https://api.mainnet-beta.solana.com`)
by `scripts/record_example.py` on the date in each file's `meta.now`. Tests replay them; no test touches the network.

- `usdc.json`: USDC mint (SPL Token), its Metaplex metadata account, two signature pages. Also records that
  `getTokenLargestAccounts` was refused with HTTP 429 (method limit 0), which is what the public endpoint did that day.
- `pyusd.json`: a Token-2022 mint with real extensions (permanent delegate, transfer fee config, transfer hook, mint close
  authority, embedded metadata, ...). Same refusal of `getTokenLargestAccounts`.
- `sol-pool.json`: a real Raydium AMM v4 pool account (SOL/USDC) and its LP mint, used to check the pool layout offsets.

To keep files small, signature entries other than the LAST entry of each page were reduced to
`{"signature": "-", "blockTime": t}`. The checker reads only the last entry's signature and block time of each page.

Because the public endpoint refused `getTokenLargestAccounts`, **no real holder-list response is recorded**. Holder
concentration and LP-burn tests use hand-built synthetic scenarios (`tests/synth.py`) whose response shapes follow the
Solana JSON-RPC documentation. They test our logic, not a live endpoint. Treat the holder checks as not yet verified
against a live response until someone records one with an RPC that allows the method.
