# Find in chat for AgenC Desktop

Task: FQnaovdWxkDFXjtDDoJujegUPS7aHGwKUT22mJYRgFkr ("Add Find in chat to AgenC Desktop")

Pull request: https://github.com/tetsuo-ai/agenc-desktop-source/pull/8

## What it does

- Cmd+F on macOS, Ctrl+F on Linux and Windows, opens a find bar over the open chat.
- Every match in the open chat's messages is marked; the current match stands out and is scrolled into view.
- Enter goes to the next match, Shift+Enter to the previous one, wrapping round.
- The bar shows the position, for example "3 of 12", or "No results".
- Esc closes the bar, clears the marks and gives focus back to where it was.
- The browser pane and the terminal keep their own Cmd+F (the chat does not take the key there).
- Keyboard-operable, with an accessible name: the bar is `role="search"` labelled "Find in chat", the input is labelled "Find in chat", the count is a polite live region, and the buttons are labelled Previous match, Next match and Close find.
- Matches are painted with the CSS Custom Highlight API, so the chat's DOM, which React owns, is never changed. The count follows the chat while it changes (a streamed answer).

## Files

- `src/renderer/src/chatFind.ts`: shortcut, pane check, matching, stepping, count (pure).
- `src/renderer/src/components/ChatFind.tsx`: the bar.
- `src/renderer/src/components/Transcript.tsx`, `SessionView.tsx`: mount the bar on the open chat only (not on earlier chats drawn inside it).
- `src/renderer/styles.css`: bar and highlight styles, light and dark.
- `src/renderer/src/chatFind.test.ts`: unit tests.
- `tests/chat-find-behavior.test.ts`: the real Transcript in isolated Electron, driven by key events (Ctrl+F, typing, Enter, Shift+Enter, Esc, terminal focus, macOS Cmd+F vs Ctrl+F). `AGENC_CHAT_FIND_CAPTURES=1` keeps screenshots.

## Checks

- `npm run typecheck`: passes.
- `npm test`: the new tests pass. Of the existing test files that render the Transcript or SessionView (76), 74 pass on this branch and 2 are skipped by their own conditions (Linux, Node 26.5.0, Electron under Xvfb, run as a non-root user so Electron's sandbox starts).

## Screenshots (long chat, 30+ turns)

- [find-dark-first-match.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/find-dark-first-match.png): "harbor", 1 of 11.
- [find-dark-last-match.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/find-dark-last-match.png): Shift+Enter wrapped to 11 of 11.
- [find-light-first-match.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/find-light-first-match.png): light theme.
- [find-dark-no-results.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/find-dark-no-results.png): no matches.
