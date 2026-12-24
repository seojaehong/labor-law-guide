# PR unit verification rollout (#522)

The repository previously exposed a Vercel building check, not an all-unit
GitHub Actions check. This change adds a Node 24.24.0 / lockfile-based workflow
with a focused regression and typecheck job and a separate **unfiltered** Vitest
diagnostic job. Every nonzero exit remains red. The full run is not to be made a
required branch protection check until remaining failures are triaged and a
clean baseline is verified. This PR does not modify required checks, branch
rules, deployment or publish permissions. No credentials, actual client
documents, or live services are needed for the configured unit suite.

## Known baseline, not exemptions

- #522 reported master 718a1ff6: 9,522 tests, 69 failures across 18 files
  (author measurement, not a new measurement).
- #523 at master 1a3c23c4 isolated the eleven severance extraction files:
  before 79 passed / 54 failed assertions, five files failed collection;
  after 237 passed / one failed / 238 collected with four new regressions.
  The remaining CSS minimum-height assertion is unrelated to script extraction.
- The full suite has not yet been re-baselined on #523. Treat the following
  as a historical triage list, not the current count and not a skip list.

| Prior file | Reported failed assertions | Reported symptom / triage |
| --- | ---: | --- |
| toego-long-siblings.test.ts | 8 | Seven off-by-one and one AbortError; compare sibling paths |
| howto-pages.test.ts | 2 | Guide consistency |
| design-final-cleanup-261124.test.ts | 1 | 44px CSS expectation; #523 still reproduced 18px |
| article-cache-routes.test.ts | 1 | Route/cache test |
| client-usage-outcomes.test.ts | 1 | Outcome test |
| nosa-council-ocr.test.ts | 1 | STACK_TRACE_ERROR |
| office-pptx-clone.test.ts | 1 | Missing text; count differed in #518 |
| prose-check.test.ts | 1 | Machine-sensitive performance threshold |
| severance-design-261124.test.ts | 2 | Earlier unrelated results; #523 isolated run now passes this file |

Proposed review deadline for the initial non-required diagnostic status:
**2027-01-07 KST**. Track the current exact-head report and each reproduction in
[#522](https://github.com/seojaehong/labor-law-guide/issues/522) or its linked
follow-up before that date. No automatic promotion, exemption, or suppression.
If deadline cannot be met, document the new owner/date and unresolved results;
keep the full result red and visible. Distinguish failure, collection failure,
and conditional skip. A green focused job is **not** evidence the full suite
passed. Do not upload private fixture data to run optional tests; note skipped
coverage. HWP Studio cache and optional private fixtures may result in
conditional skips even when all executed tests pass.

Run locally:
```sh
npm ci --no-audit --no-fund
npm ci --prefix tools/k-labor --no-audit --no-fund
npx --no-install next typegen
npx --no-install tsc --noEmit --incremental false
npx --no-install vitest run --reporter=default --reporter=json --outputFile=ci-results/vitest.json
```

## First Actions execution (run 51582675549, head 271f86d5)

- Focused job passed 221/221, types generated and typecheck passed.
- Full diagnostic: **9,583 passed / 13 failed / 30 skipped / 2 todo = 9,628**;
  469 files: 456 passed, 6 failed (including 2 collection failures), 7 skipped.
  JSON artifact uploaded. No failures were suppressed.
- Collection failures: client-usage-outcomes (missing generated browser bundle)
  and howto-pages (missing release tags). The diagnostic now fetches full history
  and tags, verifies the historical source object used by the tests and builds
  the browser bundle with the repository's build-toego-browser script.
- interpretation-answer-first: 10 TypeErrors (master is not a function).
  The test actually uses pinned source **bdd38fdd**, not moving master. Its
  public source exports a default async function. Full history is now fetched
  and the exact object checked; whether this resolves dynamic-import failures
  requires another run. No expectation or baseline function changed.
- Other failures: article-cache-routes (1), CSS 44px (1), office-pptx-clone text (1).

Rerun and reconcile each result. No skip list or change to business code.
