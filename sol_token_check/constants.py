TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
METAPLEX_PROGRAM = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
SYSTEM_PROGRAM = "11111111111111111111111111111111"
INCINERATOR = "1nc1nerator11111111111111111111111111111111"
RAYDIUM_AMM_V4 = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"

# Only these two owners are treated as "burn". Nobody holds a key for either.
BURN_OWNERS = {
    INCINERATOR: "Solana incinerator",
    SYSTEM_PROGRAM: "System Program address (no key; tokens here cannot be moved)",
}

# A deliberately tiny label table: only addresses we are sure about.
KNOWN_OWNERS = {
    "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1": "Raydium AMM v4 pool authority",
    "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL": "Raydium CPMM pool authority",
}

# Thresholds. Documented in docs/CRITERIA.md.
TOP10_MAX_PCT = 30.0     # top-10 non-program holders (strictly greater than)
TOP1_MAX_PCT = 10.0      # single non-program holder (strictly greater than)
LP_MIN_BURNED_PCT = 90.0  # treated as burned if at least this share sits at a burn address
NEW_TOKEN_HOURS = 48
RECENT_TOKEN_DAYS = 7

DISCLAIMER = ("Not financial advice. This tool reports facts read from on-chain data at one moment in time. "
              "A report with no high or warn flags does not mean a token is without risk, and a flag does not mean a token is a scam. "
              "It lists findings and flags only, with no verdict.")
