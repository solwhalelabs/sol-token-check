"""audit-10 guarantees for the served web page (docs/): plain result wording, Top holders via the read-only
proxy with a plain fallback, an honest capped age, Scope plus a closed Technical details block. Run with
python3 -m unittest discover -s tests -t ."""
import re
import unittest
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"


def read(name):
    return (DOCS / name).read_text(encoding="utf-8")


class WebPage(unittest.TestCase):
    def test_scope_and_closed_technical_details(self):
        html = read("index.html")
        self.assertIn('<h2 id="scope-h">Scope</h2>', html)
        self.assertNotIn("What it does not do", html)
        m = re.search(r'<details class="note stc-tech" id="tech">(.*?)</details>', html, re.S)
        self.assertIsNotNone(m)
        tech = m.group(1)
        self.assertIn("<summary>Technical details</summary>", tech)
        self.assertIn('<h2 id="what-h">What it checks</h2>', tech)
        self.assertIn("<h2>How it works</h2>", tech)
        self.assertIn("Lookups go from your browser to PublicNode's Solana RPC.", tech)
        self.assertNotRegex(html, r'id="tech"[^>]*\bopen\b')
        self.assertNotRegex(html, r"MINT_AUTHORITY_LIVE|FREEZE_AUTHORITY_LIVE")
        # Scope bullets stay short (3).
        scope = html.split('<h2 id="scope-h">Scope</h2>', 1)[1].split("</ul>", 1)[0]
        self.assertEqual(scope.count("<li>"), 3)

    def test_top_holders_proxy_and_fallback(self):
        app, present = read("app.js"), read("present.js")
        self.assertIn('var HOLDERS_PROXY = "https://api.solwhalelabs.com/rpc/scan";', app)
        self.assertIn('method === "getTokenLargestAccounts" ? proxy.call(method, params) : rpc.call(method, params)', app)
        self.assertIn('var TOP_HOLDERS_OFF = "Top holder lists aren\'t included in this check right now, so supply concentration wasn\'t assessed.";', present)
        # r7 (CEO 04:22): the fallback never says 'unavailable' and never guesses a cause.
        for src in (app, present):
            self.assertNotIn("unavailable right now", src)
            self.assertNotIn("large tokens", src)
        # No raw RPC error text is built for the page any more.
        self.assertNotIn('"NOT CHECKED: "', app)
        self.assertNotIn("r.disclaimer", app)

    def test_honest_capped_age_and_scroll(self):
        present, app = read("present.js"), read("app.js")
        self.assertIn('if (age.capped || age.status === "lower_bound") return boundRow(age);', present)
        self.assertIn('"Older than we could measure"', present)
        self.assertNotIn("paging capped, real age unknown", present)
        self.assertIn("window.scrollTo({ top: Math.max(0, top), behavior: reduce ? \"auto\" : \"smooth\" })", app)
        self.assertIn('$("mint").addEventListener("input"', app)


if __name__ == "__main__":
    unittest.main()
