# Golf Event Scorer

The shared golf engine is imported from Away Golf Scorer's canonical GitHub source. Golf Event Scorer keeps product-specific account, group, course approval, branding and live scoring adapters under `products/`.

Build: `python3 tools/build-site.py`. Refresh the core from a clean committed Away checkout: `python3 tools/sync-shared-source.py --checkout <path>`.

Version 0.4.81 establishes the Stage 0 baseline from deployed 0.4.80 without replacing the scoring engine. The shared import is Away 15.96.24, not current Away 15.97.04. See `docs/STAGE_0_BASELINE.md` for release checks, provenance, recovery and the remaining upgrade stages. The older bridge deployment instructions in `docs/PRODUCT_ALIGNMENT.md` are historical.

Install isolated database-test dependencies with `npm ci --prefix tests/database`, then run `python3 tools/run-release-checks.py --report /tmp/ges-release-results.json`. This builds both outputs, tests the generated Event Scorer and replays the application database baseline without live connections. Do not edit generated `build/` or `dist/` files.

Version 0.4.82 completes Stage 1: the verified GES course gateway delegates to the Away authority, browser course references are read-only, retired writers fail closed and customer-boundary tests are in the release gate. See `docs/STAGE_1_SECURITY_AND_COURSES.md` and `docs/STAGE_1_VERIFICATION.json`.
