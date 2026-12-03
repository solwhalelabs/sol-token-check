# Contributing to sol-token-check

Thanks for helping. This is a small, read-only tool, and changes are easiest to review when they stay small and come with a test.

## Ground rules

- Read-only. The tool only calls the RPC methods listed in `READ_METHODS` in `sol_token_check/rpc.py`. It never signs, never sends a transaction and never holds a key. A change that needs a write method will not be merged.
- Facts and flags only. Each flag has a severity of `high`, `warn` or `info`. The tool does not rank tokens and does not give a verdict. Wording should say what was read from the chain, not what to think about it.
- Standard library only for the Python package. No third-party runtime dependencies.
- If you add or change a flag, update the flag table in `README.md` and `docs/CRITERIA.md` in the same pull request.

## Set up

Needs Python 3.9 or newer, and Node 20 or newer for the browser tests. There is nothing to install:

```bash
git clone https://github.com/solwhalelabs/sol-token-check.git
cd sol-token-check
python3 -m sol_token_check --version
```

Optional: turn on the pre-push hook, which checks the wording of the files under `docs/`:

```bash
git config core.hooksPath .githooks
```

## Run the tests

The tests replay recorded RPC responses and do not use the network.

```bash
python3 -m unittest discover -s tests -t .
node --test tests/js/*.test.js
python3 tools/wordcheck.py docs
```

The Python tests and the Node tests must both pass. The Node tests compare the browser code in `docs/stc.js` with the Python tool on the same recorded cases (`tests/js/golden/scenarios.json`, made by `scripts/make_js_golden.py`).

## Pull request checklist

- [ ] The change is small and does one thing.
- [ ] Python tests pass: `python3 -m unittest discover -s tests -t .`
- [ ] Node tests pass: `node --test tests/js/*.test.js`
- [ ] `python3 tools/wordcheck.py docs` passes.
- [ ] New behaviour has a test. Bug fixes have a test that failed before the fix.
- [ ] No new dependencies, no write RPC methods, no keys or API keys in the code, tests or examples.
- [ ] README and `docs/CRITERIA.md` are updated if a flag or an option changed.
- [ ] If you changed Python flag logic, `docs/stc.js` is updated to match and the golden file is regenerated.

## Reporting a problem

Open an issue with the command you ran, the mint address and the output. Please remove any RPC URL that contains an API key. For a security concern, email hello@solwhalelabs.com instead of opening an issue.

Good first issues are labelled `good first issue`.
