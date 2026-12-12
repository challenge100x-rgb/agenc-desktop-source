# Actions in the AgenC Desktop Cmd+K palette

Task: 3H84wDQQVx73js8XrXovUwwGKYZ6xiQ7VpkutPwNEydB ("Add actions to the AgenC Desktop Cmd+K palette")

Pull request: https://github.com/tetsuo-ai/agenc-desktop-source/pull/9

Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/cmdk-actions (commit da5291d)

## What it does

- Cmd+K on macOS, Ctrl+K on Linux and Windows, now lists an Actions group after the chats: New chat, Open Market, Open Market jobs, Post a request, Open Settings, Open Shortcuts, Open Plugins, Switch light and dark, Report a problem.
- Each action calls what the app already does from its own button or menu. "Post a request" opens Hire with its own request form; nothing is filled in or sent. "Report a problem" opens the repository's bug report form.
- Actions match typed words the way chats do, including other words ("theme" finds Switch light and dark, "mcp" finds Open Plugins).
- New chat shows its configured shortcut. With nothing typed, recent chats come first. Arrows, Enter and Esc work as before, and the highlighted row scrolls into view.
- Screen readers: the input is a combobox over a listbox, the highlighted row is its active descendant, and each row is announced with its name and kind ("Open Settings, action").

## Files

- `src/renderer/src/paletteActions.ts`: the fixed list, the matching and the theme switch (pure).
- `src/renderer/src/components/SearchPalette.tsx`: optional `actions` prop, Actions group, combobox and listbox roles.
- `src/renderer/src/App.tsx`: binds each action to the existing handlers.
- `src/renderer/src/components/market/openJobsMemory.ts`, `ServiceBrowser.tsx`: open Hire with the request form when asked.
- `src/renderer/styles.css`: group label, action rows, shortcut keys.
- `src/renderer/src/paletteActions.test.ts`: unit tests.
- `tests/search-palette-actions-behavior.test.ts`: the real palette in Electron, driven by key events: every action from the keyboard, filtering, arrows at both ends, Esc, chat and model search unchanged. `AGENC_PALETTE_CAPTURES=<dir>` keeps screenshots.

## Checks

- `npm run typecheck`: passes.
- `npm run build`: passes.
- New tests pass. Existing palette, modal, focus, UI-consistency and Market test files that touch these files: 12 pass, 1 skipped by its own Linux condition (Node 26.5.0, Electron under Xvfb, non-root). The whole `npm test` suite was not run.

## Screenshots

- [palette-empty.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/cmdk/palette-empty.png): nothing typed, recent chats then the Actions group.
- [palette-typed.png](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/agenc-claim/screenshots/cmdk/palette-typed.png): "set" finds a chat and Open Settings.
