"""Minimal JSON-RPC client over urllib. Read methods only; nothing here signs or sends transactions."""
import json
import time
import urllib.error
import urllib.parse
import urllib.request

from . import __version__

DEFAULT_RPC_URL = "https://api.mainnet-beta.solana.com"

# The only RPC methods this tool ever calls. All are read-only.
READ_METHODS = frozenset({
    "getAccountInfo", "getMultipleAccounts", "getTokenLargestAccounts",
    "getSignaturesForAddress",
})


class RpcError(Exception):
    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


def redact_url(url):
    """Scheme + host only. RPC URLs often carry API keys in the path or query."""
    p = urllib.parse.urlsplit(url)
    return "%s://%s" % (p.scheme, p.hostname or "")


class Rpc:
    def __init__(self, url=DEFAULT_RPC_URL, timeout=20, retries=4, opener=None, sleep=time.sleep, min_interval=0.3):
        p = urllib.parse.urlsplit(url)
        if p.scheme not in ("http", "https") or not p.hostname:
            raise ValueError("RPC URL must be an http(s) URL")
        self.url = url
        self.timeout = timeout
        self.retries = retries
        self._open = opener or urllib.request.urlopen
        self._sleep = sleep
        self._id = 0
        self._min_interval = min_interval
        self._last = 0.0

    def call(self, method, params):
        if method not in READ_METHODS:
            raise RpcError("method not allowed (read-only tool): %s" % method)
        self._id += 1
        body = json.dumps({"jsonrpc": "2.0", "id": self._id, "method": method, "params": params}).encode()
        last = None
        wait = self._min_interval - (time.monotonic() - self._last)
        if wait > 0:
            self._sleep(wait)
        for attempt in range(self.retries + 1):
            req = urllib.request.Request(self.url, data=body, headers={
                "Content-Type": "application/json",
                "User-Agent": "sol-token-check/%s" % __version__,
            })
            try:
                try:
                    with self._open(req, timeout=self.timeout) as resp:
                        data = json.loads(resp.read().decode())
                finally:
                    self._last = time.monotonic()
            except urllib.error.HTTPError as e:
                hdrs = e.headers if e.headers is not None else {}
                if e.code == 429 and str(hdrs.get("x-ratelimit-method-limit", "")) == "0":
                    # The endpoint's free tier does not allow this method at all; retrying is pointless.
                    raise RpcError("this RPC endpoint does not allow %s on its free tier (HTTP 429, method limit 0)" % method, 429)
                last = RpcError("HTTP %s from RPC" % e.code, e.code)
                if e.code in (429, 502, 503, 504) and attempt < self.retries:
                    try:
                        delay = min(float(hdrs.get("retry-after", 0)), 10.0)
                    except (TypeError, ValueError):
                        delay = 0.0
                    self._sleep(max(delay, 2.0 * (attempt + 1)))
                    continue
                raise last
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
                last = RpcError("RPC request failed: %s" % type(e).__name__)
                if attempt < self.retries:
                    self._sleep(1.5 * (attempt + 1))
                    continue
                raise last
            if not isinstance(data, dict):
                raise RpcError("unexpected RPC response")
            if "error" in data:
                err = data["error"] or {}
                raise RpcError(str(err.get("message", "RPC error"))[:300], err.get("code"))
            return data.get("result")
        raise last or RpcError("RPC failed")
