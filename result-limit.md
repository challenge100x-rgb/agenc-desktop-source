# Daily connection limit message after a failed payment in AgenC Desktop

Task: GStmvRWGdkF3XJ9MsmzUrfFwh49PyRVCMyRt6Mw1dKoW ("Tell AgenC Desktop users when a payment fails on the daily connection limit")

Pull request: https://github.com/tetsuo-ai/agenc-desktop-source/pull/10

Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/daily-limit-approval (commit 6c0a39e)

## What it does

- When Approve fails with the network error while AgenC's own connection is in use, the app checks whether today's connection limit is the cause.
- If it is, the approval card and the purchase recovery card show: "AgenC's connection reached today's limit. Add your own key in Settings, or try again after 00:00 UTC. The limit ends at 8:00 AM your time." The time is in the user's own time zone, with "tomorrow" or the weekday when it is not today.
- Approve and No thanks stay on the card, so the user can try again later or add a key.
- With the user's own connection, any other error, a limit that has already ended, or a limit check that fails, the old message stays.
- The check reuses the app's existing once-a-minute limit check and waits at most 8 seconds, so a slow check never holds the card.

## Files

- `src/shared/market.ts`: `agencLimitEndsLine` (the line with the local end time) and `agencLimitRefusal`.
- `src/main/market/marketHost.ts`: `withAgencLimit` around the `approvals.decide` answer, and `#agencLimitNow`.
- `src/renderer/src/market.ts`: writes the line in the user's locale.
- `src/renderer/src/devMockMarket.ts`: `__mockMarketPaymentsOffline(on)` for the preview.
- `scripts/check-market-preview.cjs`: preview steps for both cases (section 12c-2).
- `src/main/market/agencLimitPayment.test.ts`, `src/renderer/src/marketCallAgencLimit.test.ts`: new tests.

## Checks

- `npm run typecheck`: passes.
- `npm run build`: passes.
- New tests pass under UTC, Asia/Makassar and America/Los_Angeles. Existing Market test files around these changes: 12 pass, 1 skipped by its own Linux condition. The whole `npm test` suite was not run.
- `npm run test:market-preview` stops at an older step that also fails on main (line 321, Grok Build connect wording), before the new section, so the same preview steps were run in a separate script: no console errors.

## Screenshots (preview, time zone Asia/Makassar)

- [limit-approval-card.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/limit/limit-approval-card.png): the approval card with the limit line.
- [limit-recovery-card.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/limit/limit-recovery-card.png): the previous purchase card with the limit line.
- [limit-other-failure.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/limit/limit-other-failure.png): any other network failure keeps the old message.
