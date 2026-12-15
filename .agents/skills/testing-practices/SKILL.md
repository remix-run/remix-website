---
name: testing-practices
description: Write, review, or refactor tests in this repository that maximize confidence per maintenance cost. Use when adding or changing `.test.ts`/`.test.browser.tsx`/`.test.e2e.ts` files, test fixtures, mocks, flaky tests, brittle assertions, or deciding what behavior deserves coverage.
---

# Testing Practices

Optimize for **confidence per unit of maintenance**, not test count or line coverage:

> The more tests resemble how software is used, the more confidence they provide.

"Write tests. Not too many. Mostly integration." Integration means multiple owned units exercising a real contract together; exact labels matter less than useful, reliable failures.

## Runner & File Conventions

- Use `remix/test` (`describe`, `it`, `beforeEach`, `afterEach`, `beforeAll`, `afterAll`) and `remix/assert` (`expect`, `assert`) across server, browser, and E2E tests.
- Write all tests in `describe`/`it` style. Name `describe()` blocks after the public API or behavior owner, and name `it()` tests by observable behavior. Avoid top-level `test()` or unnamed `Global` blocks.
- Test file suffixes map to runners in `remix test`:
  - `app/**/*.test.ts(x)` — server / Node unit and route integration tests
  - `app/**/*.test.browser.ts(x)` — real Chromium component/DOM tests
  - `test/*.test.e2e.ts` — full-app Playwright E2E tests via `createTestServer` from `remix/node-fetch-server/test`
- Shared helpers live in `test/setup.ts` (`createRouteTestRouter`, `expectPrefetchableDocument`, `waitForClientEntryHydration`, `swallowAbortErrors`). Keep single-file fixtures local to the test file.

## Choose the test from the risk

1. Name the regression that would matter to a user or consumer.
2. Identify the public boundary where that regression is observable.
3. Choose the lowest-cost test that faithfully crosses that boundary.
4. Test the normal path and the important failure/edge states—not every branch.

| Test            | Use when                                                       | Exercise                                                                         |
| --------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Static analysis | Baseline; run checks per repository policy and change risk     | Types, lint, `remix doctor --strict`                                             |
| Unit            | Dense pure logic or combinatorial cases                        | Public input/output; real cheap collaborators                                    |
| Integration     | Default for application/route behavior                         | Real owned modules across HTTP, rendering, storage, routing, or state boundaries |
| Browser         | Behavior needs rendered UI or browser APIs without full server | Real rendering, DOM, focus, keyboard events, animations, media queries           |
| E2E             | A few critical journeys or full-stack runtime wiring risks     | App through public UI/API with as little substitution as practical               |

Do not impose fixed percentages. Test each behavior once at its owning boundary: scope route, wrapper, and E2E suites to their own layer instead of re-testing lower-level logic already covered by unit or browser tests, and do not repeat shared mechanisms across every variant unless behavior diverges.

## Test Structure

- Do not generate tests inside `describe()` with loops or conditionals; this breaks per-test IDE execution and obscures failure locations.
- Prefer a few explicit cases over dense table tests when the cases document distinct behavior, and group closely related assertions that share the same contract and fixture into one `it()` block instead of fragmenting into single-property or single-input tests.
- Keep async tests awaited all the way through. Avoid resolving promises before the behavior under test has completed.
- Prefer Arrange–Act–Assert without nested ceremony. Share mechanics (app creation, valid fixture builders, external boundary adapters), not the facts central to the scenario.
- For E2E suites, hoist `createTestServer` per suite (`beforeAll`/`afterAll`) when the server is stateless across tests, while preserving per-test page isolation. Always close servers, watchers, DOM roots, and event listeners in cleanup (`afterEach`/`afterAll`).

## Keep real code inside the boundary

- Prefer real implementations first, minimal local fakes second, and mocks last.
- Do not mock code owned by the unit under test merely to make setup easier, and do not mock dependencies just to assert internal call counts without verifying observable output or state.
- Substitute external, destructive, nondeterministic, slow, or unavailable boundaries: third-party APIs (Shopify Storefront, ConvertKit, GitHub), clocks, random values, network failures.
- Never manually monkey-patch globals or module methods (`globalThis.fetch = ...`, `console.error = ...`, `window.matchMedia = ...`). Use `t.mock.method()` / `t.mock.fn()` from `remix/test` so mocks restore automatically even when a test throws.
- Model both success and meaningful failure responses at the boundary. If fixture setup starts reimplementing production behavior, move the test outward or simplify the seam.

## Determinism

Tests must not depend on wall-clock timing; a test that passes because enough time went by flakes on slow CI and slows down the suite.

- Never sleep (`setTimeout(resolve, ms)`, `page.waitForTimeout()`, `sleep`/`delay` helpers), flush "a tick" (`setTimeout(resolve, 0)`, `setImmediate`, repeated `await Promise.resolve()`), or assert on wall-clock durations from `Date.now()`/`performance.now()`.
- Await the exact signal that proves the behavior happened: a promise returned by the code under test, an emitted event, a deferred (`Promise.withResolvers()`) resolved at a specific point, `animation.finish()` for Web Animations, or a real condition (`MutationObserver`, Playwright web-first assertions, `waitForFunction`/`waitForResponse`/`waitForEvent`, a predicate over actual state).
- Timeouts may only bound failure on an awaited condition, never make a test pass.
- To prove something did _not_ happen, first await a later observable event that must follow it, then assert the absence.
- For timer-based code (debounce, retry, timeouts, countdowns, expiry), use `t.useFakeTimers()` with `advance`/`advanceAsync`, passing `{ now }` for wall-clock code such as expiry or dates.
- Fake timers do not hold animation frames. When code races its own events against frames (such as a fallback after two `requestAnimationFrame` ticks), mock `requestAnimationFrame` via `t.mock.method()` so frames only run when the test steps them.
- If code cannot be tested without sleeping, add a deterministic hook (a returned promise, an event, an injected clock or scheduler).

## Assertions & Contract Fidelity

Assert what a real user or developer consumer can observe:

- status codes, headers, response bodies, cookies, persisted state;
- accessible roles/names, visible content, navigation, focus, inert/disabled/loading/error state;
- documented callback/module output or side effect.

Guidelines:

- Assert exact contracts over weak proxies: prefer exact parsed values, headers, byte contents, and error shapes/messages over truthiness, `.length`/`.size`, `'prop' in obj`, or `.includes()` substrings.
- Avoid asserting private state, helper calls, generated classes, incidental DOM nesting, or literal marketing copy in rendered HTML (only assert text when it is the actual behavior under test, such as a validation error, computed value, or dynamic source data).
- For UI, interact through the rendered DOM. Prefer role/name/label, then stable text, then a test ID when no user-facing locator exists. CSS/XPath selectors are a last resort.
- Make sure every test can fail on a real regression. Watch for tautological or false-positive setups where a precondition makes the assertion pass trivially (for example, verifying a tampered signature with the wrong secret, testing an option on a fixture where that feature is already disabled, returning identical output from middleware and handler, or assertions inside async callbacks swallowed by an error handler). For bug fixes and high-risk regressions, verify the test actually fails when the fix is reverted or the core condition is mutated.
- For compile-time `@ts-expect-error` tests, verify the error comes from the intended type constraint rather than an unrelated typo or undeclared identifier.
- Prefer behavioral invariants (round-trips, idempotency, sort order, delete-and-re-read persistence) over repetitive happy-path examples when the API obeys a general rule.
- Never delete, skip, or weaken an existing assertion just to turn a run green. If a test exposes a real bug in production code, fix the bug and document it.

## Suite Hygiene & Trimming

- Every test must earn its place by proving a distinct requirement, boundary, invariant, contract, or bug reproduction—no coverage filler.
- Prefer adding assertions to an existing realistic scenario over building a new fixture. Avoid generic test harnesses and scenario matrices that obscure what a test is proving.
- Before deleting a test, name the behavior it uniquely detects and the surviving test that preserves it. Similar-looking tests often cover distinct lifecycle, race, cancellation, traversal, native-browser, type, or cleanup paths; deletion requires a concrete replacement.
- Do not trim to hit a test-count, line-count, or runtime target.
- When refactoring or auditing a suite, collapse fragmented single-input tests sharing a fixture, extract small file-local builders only when sibling tests repeat setup, and delete stray debug output (`console.log`, scratch reproducers) or leaked listeners/DOM nodes.
- For straightforward CI glue scripts, prefer a smoke test or dry run over extensive unit suites.
- Do not skip or quarantine tests as routine maintenance, and do not keep placeholder `it.todo` tests for speculative or abandoned behavior.

## Validation

Run the narrowest meaningful test first, then full repository checks:

```sh
pnpm exec remix test <path-to-test-file>
pnpm run validate
```

## Required review

Before finishing, verify:

1. **Regression:** What real breakage makes this test fail? Could a tautological setup make it pass trivially?
2. **Boundary:** Does it test once at the owning public/user-observable boundary?
3. **Sensitivity:** Would a behavior-preserving refactor still pass? Would the intended bug fail?
4. **Fidelity:** Are owned collaborators real, and are all mocks managed via `t.mock.method()`/`t.mock.fn()`?
5. **Determinism:** Are external data, time, animations, frames, and async completion controlled without sleeps or tick-flushes?
6. **Hygiene:** Were duplicates, fragmented single-input tests, and repeated setup trimmed?
7. **Validation:** Did targeted tests and `pnpm run validate` pass with zero warnings or leaked listeners?

## Sources

- Kent C. Dodds, [The Testing Trophy and Testing Classifications](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications)
- Kent C. Dodds, [Write tests. Not too many. Mostly integration.](https://kentcdodds.com/blog/write-tests)
- Kent C. Dodds, [Testing Implementation Details](https://kentcdodds.com/blog/testing-implementation-details)
- Kent C. Dodds, [How to know what to test](https://kentcdodds.com/blog/how-to-know-what-to-test)
- [Testing Library guiding principles](https://testing-library.com/docs/guiding-principles)
- [Playwright best practices](https://playwright.dev/docs/best-practices)
