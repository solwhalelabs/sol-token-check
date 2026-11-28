"use strict";
// Replays recorded RPC responses. Any call that was not recorded throws, so tests can never reach the network.
const fs = require("fs");
const path = require("path");
const STC = require("../../docs/stc.js");

const FIXDIR = path.join(__dirname, "..", "fixtures");

// Same key format as tests/rpc_fixture.py: method|compact JSON with sorted keys.
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = sortKeys(v[k]);
    return o;
  }
  return v;
}
function key(method, params) { return method + "|" + JSON.stringify(sortKeys(params)); }

class FixtureRpc {
  constructor(calls) { this.calls = calls; this.log = []; }
  static fromFile(file) {
    const d = JSON.parse(fs.readFileSync(file, "utf8"));
    return { rpc: new FixtureRpc(d.calls), meta: d.meta };
  }
  static named(name) { return FixtureRpc.fromFile(path.join(FIXDIR, name + ".json")); }
  async call(method, params) {
    if (STC.READ_METHODS.indexOf(method) < 0) throw new STC.RpcError("method not allowed (read-only tool): " + method);
    const k = key(method, params);
    this.log.push(method);
    if (!(k in this.calls)) throw new Error("unrecorded RPC call in test: " + k.slice(0, 200));
    const e = this.calls[k];
    if (e.error) throw new STC.RpcError(e.error.message, e.error.code === undefined ? null : e.error.code);
    const res = e.result;
    if (res && res._sigpage) { // compact signature page written by scripts/make_js_golden.py
      const page = new Array(res._sigpage.n - 1).fill(null).map(() => ({ signature: "-", blockTime: 0 }));
      page.push(res._sigpage.last);
      return page;
    }
    return res;
  }
}
module.exports = { FixtureRpc, key, FIXDIR };
