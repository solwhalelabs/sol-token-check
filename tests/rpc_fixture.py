"""Replay recorded RPC responses. Any call that was not recorded raises, so tests can never reach the network."""
import json
import os

from sol_token_check.rpc import RpcError

FIXDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures")


def key(method, params):
    return method + "|" + json.dumps(params, sort_keys=True, separators=(",", ":"))


def load(name):
    with open(os.path.join(FIXDIR, name + ".json")) as f:
        return json.load(f)


class FixtureRpc:
    """calls: {key: {"result": ...} | {"error": {...}}}. `overrides` replaces or adds entries by (method, params)."""

    def __init__(self, calls, overrides=None):
        self.calls = dict(calls)
        for (method, params), val in (overrides or {}).items():
            self.calls[key(method, params)] = val
        self.log = []

    @classmethod
    def named(cls, name, overrides=None):
        d = load(name)
        return cls(d["calls"], overrides), d["meta"]

    def call(self, method, params):
        k = key(method, params)
        self.log.append(method)
        if k not in self.calls:
            raise AssertionError("unrecorded RPC call in test: " + k[:200])
        e = self.calls[k]
        if "error" in e:
            raise RpcError(e["error"]["message"], e["error"].get("code"))
        return e["result"]
