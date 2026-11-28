"""Base58, ed25519 on-curve test and PDA derivation, stdlib only."""
import hashlib

ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_P = 2**255 - 19
_D = (-121665 * pow(121666, -1, _P)) % _P


def b58decode(s):
    n = 0
    for c in s:
        i = ALPHABET.find(c)
        if i < 0:
            raise ValueError("invalid base58 character %r" % c)
        n = n * 58 + i
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return b"\0" * (len(s) - len(s.lstrip("1"))) + raw


def b58encode(b):
    n = int.from_bytes(b, "big")
    out = ""
    while n:
        n, r = divmod(n, 58)
        out = ALPHABET[r] + out
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + out


def is_pubkey(s):
    """True if s is a base58 string that decodes to exactly 32 bytes."""
    if not isinstance(s, str) or not (32 <= len(s) <= 44):
        return False
    try:
        return len(b58decode(s)) == 32
    except ValueError:
        return False


def on_curve(key32):
    """True if the 32 bytes decode to a valid ed25519 point (an ordinary keypair
    address); False means a program derived address (PDA) or invalid point."""
    y = int.from_bytes(key32, "little") & ((1 << 255) - 1)
    if y >= _P:
        return False
    num = (y * y - 1) % _P
    den = (_D * y * y + 1) % _P
    x2 = num * pow(den, -1, _P) % _P
    if x2 == 0:
        # Identity (x = 0): the compressed-point sign bit must be 0. A sign bit of 1 is an
        # invalid encoding and is treated as off-curve (same rule as a standard ed25519 check).
        return (key32[31] >> 7) == 0
    return pow(x2, (_P - 1) // 2, _P) == 1


def find_program_address(seeds, program_id):
    """Solana find_program_address -> (address_str, bump)."""
    pid = b58decode(program_id)
    for bump in range(255, -1, -1):
        h = hashlib.sha256(b"".join(seeds) + bytes([bump]) + pid + b"ProgramDerivedAddress").digest()
        if not on_curve(h):
            return b58encode(h), bump
    raise ValueError("no viable bump seed")
