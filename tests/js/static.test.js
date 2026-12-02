"use strict";
// Static guarantees about the served page (docs/): read-only, no secrets, no third parties, no tip jar.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const DOCS = path.join(__dirname, "..", "..", "docs");
const read = (f) => fs.readFileSync(path.join(DOCS, f), "utf8");
const SERVED = ["index.html", "app.js", "present.js", "stc.js", "stc-util.js"];
const all = SERVED.map((f) => [f, read(f)]);

test("page has a strict CSP: own scripts/styles only, no forms, no frames, no objects", () => {
  const html = read("index.html");
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.ok(!/unsafe-inline|unsafe-eval/.test(csp));
  assert.ok(!/\*/.test(csp.replace(/localhost:\*|127\.0\.0\.1:\*/g, "")), "no wildcard sources");
  assert.ok(!/<form|<iframe|<object|<embed|<script src="http/i.test(html));
  const offsiteLinks = [...html.matchAll(/<link[^>]+href="(https?:[^"]+)"/gi)].map((m) => m[1]).filter((u) => !u.startsWith("https://solwhalelabs.com/"));
  assert.deepStrictEqual(offsiteLinks, [], "link href must be relative or on solwhalelabs.com");
  assert.ok(!/<img[^>]+src="https?:/i.test(html), "no remote images");
  assert.ok(!/\son[a-z]+="/i.test(html), "no inline event handlers");
  assert.ok(!/<script>/i.test(html), "no inline scripts");
});

test("only own scripts are loaded", () => {
  const html = read("index.html");
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  // The shared site header loads two same-origin scripts: the menu (nav.js) and the header wallet button (wallet.js).
  assert.deepStrictEqual(srcs, ["/assets/nav.js", "/assets/wallet.js", "stc-util.js", "stc.js", "present.js", "app.js"]);
});

test("no wallet, signing or transaction code and no storage or tracking APIs", () => {
  for (const [f, txt] of all) {
    assert.ok(!/sendTransaction|signTransaction|signAllTransactions|signMessage|simulateTransaction|requestAirdrop|window\.solana|window\.phantom|wallet-adapter|@solana\/web3|Keypair\.|new Keypair|secretKey|\.connect\(\)/.test(txt), f + " has wallet/signing code");
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.sendBeacon|XMLHttpRequest|WebSocket|eval\(|new Function|innerHTML|document\.write/.test(txt), f + " uses a forbidden API");
    assert.ok(!/google-analytics|gtag|googletagmanager|\\bplausible|mixpanel|segment\.|hotjar|sentry|cdn\.|unpkg|jsdelivr|cdnjs|fonts\.googleapis/i.test(txt), f + " references a tracker or CDN");
  }
});

test("fetch is used in exactly one place (the RPC client)", () => {
  const n = all.reduce((a, [f, t]) => a + (t.match(/this\._fetch\(|[^._a-zA-Z]fetch\(/g) || []).length, 0);
  assert.strictEqual(n, 1);
});

test("no API keys, secrets or private terms in the served files", () => {
  for (const [f, txt] of all) {
    assert.ok(!/api[-_ ]?key|apikey|secret|helius|bearer|authorization|x-token|private key|seed phrase|mnemonic/i.test(txt), f + " mentions a key/secret term");
  }
});

test("no tip jar, and no wallet address on the web page other than public program / example addresses", () => {
  const ALLOWED = new Set([
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s", "11111111111111111111111111111111",
    "1nc1nerator11111111111111111111111111111111", "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
    "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"   // USDT, PYUSD (issuer notes)
  ]);
  for (const [f, txt0] of all) {
    // r4: the shared site footer links the hub's /tip/ page (CEO); the tool page itself carries no tip copy or address.
    const foot = txt0.indexOf('<footer class="site-footer">');
    if (foot >= 0) assert.ok(txt0.slice(foot).includes('<a href="/tip/">Tip jar</a>'), f + " footer tip link");
    const txt = foot >= 0 ? txt0.slice(0, foot) : txt0;
    assert.ok(!/tip jar|tip page|donat/i.test(txt), f + " mentions tips");
    assert.ok(!/0x[0-9a-fA-F]{40}/.test(txt), f + " contains an EVM address");
    for (const m of txt.matchAll(/[1-9A-HJ-NP-Za-km-z]{32,44}/g)) assert.ok(ALLOWED.has(m[0]) || "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".includes(m[0]), f + " contains an unexpected address-like string: " + m[0]);
  }
});

test("copy rules: not-financial-advice line, SolWhale Labs credit, funnel link, honest limits", () => {
  const html = read("index.html");
  assert.match(html, /<li>Facts read from the chain at one moment\. Flags point to things worth a closer look\. No flags doesn&rsquo;t mean no risk, and a flag isn&rsquo;t a verdict\./);   // r4 CONTENT-AUDIT P1-12 (no "guarantee" on this page)
  assert.match(html, /<footer class="site-footer">/);
  assert.match(html, /href="https:\/\/github\.com\/solwhalelabs"/);
  assert.match(html, /Want the SOL locked in your empty token accounts back\?<\/strong> <a href="https:\/\/solwhalelabs\.com\/dust-sweeper\/"[^>]*>Scan my wallet<\/a>/);   // one cross-link, no paid-report upsell
  assert.ok(!/reports\/#token|token report|wallet report|solwhale-watch-pay/i.test(html), "no report offers");
  assert.strictEqual((html.match(/class="card funnel"/g) || []).length, 1, "one upsell");
  assert.strictEqual((html.match(/financial advice/gi) || []).length, 1, "NFA only in the site-wide footer");
  assert.match(html, /<footer class="site-footer">[\s\S]*Not financial advice\.[\s\S]*<\/footer>/);
  assert.match(html, /finalized/);
  assert.match(html, /never shown as &ldquo;no flag&rdquo;/);
  assert.ok(!/guarantee|risk[- ]free|get rich|profit|moon|100x|hurry|limited time|act now|don't miss/i.test(html));
});

test("every external link opens safely", () => {
  const html = read("index.html");
  for (const m of html.matchAll(/<a [^>]*href="(https?:[^"]+)"[^>]*>/g)) assert.match(m[0], /rel="noopener noreferrer"/, m[1]);
});

test("R1: the page says Top holders and ends with a next step", () => {
  const fs = require("fs"), path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "..", "docs", "index.html"), "utf8");
  assert.ok(html.includes("<tr><th>Top holders</th>"));
  assert.ok(!html.includes("<th>Holder concentration</th>"));
  assert.ok(!/SolWhale Watch report/.test(html));
  const end = html.lastIndexOf('<section class="card funnel">');
  assert.ok(end > html.indexOf("<h2>How it works</h2>"), "end CTA after How it works");
  assert.ok(html.slice(end).includes('href="#mint">Check another token</a>'));
});

test("audit-10: Top holders go through the read-only proxy only with the default RPC; Scope and closed Technical details", () => {
  const app = read("app.js"), html = read("index.html");
  assert.ok(app.includes('var HOLDERS_PROXY = "https://api.solwhalelabs.com/rpc/scan";'));
  assert.ok(/method === "getTokenLargestAccounts" \? proxy\.call\(method, params\) : rpc\.call\(method, params\)/.test(app), "only that one method uses the proxy");
  assert.ok(app.includes("if (rpcUrl !== STC.DEFAULT_RPC_URL) return { rpc: rpc, via: null };"), "a custom RPC URL is used for everything");
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /connect-src https:/, "CSP already allows https RPC hosts, the proxy included");
  assert.match(html, /<h2 id="scope-h">Scope<\/h2>/);
  assert.ok(!html.includes("What it does not do"));
  const tech = html.slice(html.indexOf('<details class="note stc-tech" id="tech">'), html.indexOf("</details>", html.indexOf('id="tech"')));
  assert.ok(tech.includes("<summary>Technical details</summary>") && tech.includes('<h2 id="what-h">What it checks</h2>') && tech.includes("<h2>How it works</h2>"));
  assert.ok(!/<details[^>]*id="tech"[^>]*open/.test(html), "closed by default");
  assert.ok(tech.includes("Lookups go from your browser to PublicNode's Solana RPC."), "PublicNode line kept (site rule)");
  assert.ok(!/MINT_AUTHORITY_LIVE|FREEZE_AUTHORITY_LIVE/.test(html), "no flag ids on the page");
  const adv = html.slice(html.indexOf('<details class="advanced">'), html.indexOf("</details>", html.indexOf('<details class="advanced">')));
  assert.ok(adv.includes("Top holders list comes through our server (api.solwhalelabs.com)"));
});

test("Safety r3 F3: a visible Where lookups go link sits right below the token input and Check button", () => {
  const html = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "docs", "index.html"), "utf8");
  const go = html.indexOf('id="go"'), link = html.indexOf('<p class="muted small" id="lookups-link">Read-only. Nothing is stored. <a class="tap" href="/privacy/#lookups">Where lookups go</a></p>');
  const adv = html.indexOf('<details class="advanced">'), mint = html.indexOf('id="mint"');
  assert.ok(mint > 0 && go > mint && link > go && link < adv, "link after #mint and #go, before the Advanced details");
  const between = html.slice(go, link);
  assert.ok(!/<details/.test(between), "not inside a details");
  // Root-relative, so on solwhalelabs.com/sol-token-check/ it resolves to the hub's /privacy/#lookups.
  assert.ok(!/href="privacy|href="\.\.\/privacy/.test(html));
});


test("r9 (CEO 09:24): X handle is @solwhalelabs; the old handle is gone", () => {
  const html = read("index.html"), old = "sks" + "1578";
  for (const [f, txt] of all) assert.ok(!txt.includes(old), f);
  assert.ok(html.includes('<meta name="twitter:site" content="@solwhalelabs">'));
  assert.ok(html.includes('"https://x.com/solwhalelabs"'));
  assert.ok(html.includes('<a href="https://x.com/solwhalelabs" rel="noopener noreferrer">SolWhale Labs on X</a>'));
});
