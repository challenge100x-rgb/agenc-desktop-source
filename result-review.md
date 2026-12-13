# Warn AgenC Desktop buyers before a delivery's review time ends

Task: 4pk5e1VvC5Ld7gejEEWaBE7JgB3uz3Z5oKWg5GQjTrfy ("Warn AgenC Desktop buyers before a delivery's review time ends")

Pull request: https://github.com/tetsuo-ai/agenc-desktop-source/pull/13

Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/review-warnings (commit 874fff0)

## What it does

- Jobs list: each delivered job on a job you posted shows "Review time left: ..." under its status. Under 12 hours left it is shown in the warning colour. When the time has ended it says the delivery is paid by itself.
- Notifications: one desktop notification with 12 hours left ("12 hours left to review a delivery") and one with 1 hour left ("1 hour left to review a delivery"), once per delivery. Clicking a notification opens that job in Market.
- App closed: if a warning came due while the app was closed, it shows once at the next start while review time remains. If both marks were missed, only the 1 hour warning shows. Nothing shows after the review time has ended.
- A new delivery on the same job (new review deadline) is warned again; jobs that leave the inbox are forgotten.
- Settings > Market > Deliveries: "Warn before review time ends", on by default. Off: no warnings, and the wallet's own notices stay as before. On: the wallet's "soon" notice for review rows is replaced by these warnings, so nothing shows twice.

## Files

- `src/shared/reviewWarnings.ts`: marks (12 h, 1 h), plain durations, list text, notification wording.
- `src/main/market/marketNotices.ts`: warnings in the existing notifier (wakes at each mark, remembers each warning per job and review deadline in the notices file).
- `src/main/market/marketIpc.ts`, `src/main/index.ts`, `src/preload/index.ts`: the setting (file switch `market-review-warnings.json`) and two IPC calls.
- `src/renderer/src/components/market/MarketJobs.tsx`, `MarketSettings.tsx`, `src/renderer/market.css`, `src/renderer/src/devMockMarket.ts`: list line, settings row, preview mock.
- Tests: `src/shared/reviewWarnings.test.ts` (new) and 7 new cases in `src/main/market/marketNotices.test.ts`.

## Checks

- `npm run typecheck`: passes.
- `npm run build`: passes.
- New tests: 27 of 27 pass (reviewWarnings and marketNotices).
- `npm test`, full suite: all 965 test files run (in 8 parts, as a non-root user under xvfb on Linux). 9437 tests pass. 4 tests in 5 files fail, and the same 5 files fail the same way on main (origin/main f563fc6) in the same sandbox; none touches this change:
  - `src/main/market/hostLogin/hostLogin.test.ts`: "stops every process of the session when it is aborted"
  - `src/main/market/hostLogin/shellEnv.test.ts`: "R17-2" helper holding stdout
  - `tests/inherited-descriptors.test.ts`: close-on-exec descriptor check
  - `tests/linux-child-descriptors.test.ts`: fails to load in the sandbox
  - `tests/desktop-controls-native.test.ts`: needs Core with session-local MCP, not present in the sandbox
- All Market and Settings tests pass, including the Settings audit, search and surface tests with the new row.

## Screenshots (browser preview with the built-in Market mock)

- [review-left-24h.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/review/review-left-24h.png): a delivered job, 1 day of review time left, normal colour.
- [review-left-under-12h.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/review/review-left-under-12h.png): the same job with the page clock moved 13 hours ahead: "Review time left: 10 hours 59 minutes" in the warning colour.
- [settings-review-warnings.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/review/settings-review-warnings.png): the Settings > Market switch, on.
- [settings-market-full.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/review/settings-market-full.png): the whole Settings > Market page.

The notification itself could not be captured: the Linux sandbox has no notification server. Its title, text, timing and click are covered by the tests above.
