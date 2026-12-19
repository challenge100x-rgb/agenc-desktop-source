# Drag to resize the sidebar: delivery

Task: GnV48rGHkcPjGWAopo3AHF4JfBuSKDMyBJT2Km8J486r ("Drag to resize the sidebar")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/sidebar-resize (commit 48332a518affff67ed2516efcfc34f4846010c57, on main 68ece88)

The complete change is the patch at the end of this file. Apply it with `git am` on main 68ece88.

## What it does

Before: the sidebar has a fixed width.

After: a handle on the sidebar's right edge resizes it between 220 px and 480 px, and a double-click on the handle resets it. The handle is a focusable separator named "Resize sidebar": Left and Right move it 16 px, Home and End go to the limits. The width is saved, comes back after a restart, and stays when the sidebar is hidden and shown again. With no saved width every width stays as it is today, including the 286 px narrow-window width and the Settings sidebar. The chat always keeps at least 520 px of the window, so a wide sidebar never pushes it off a narrow window.

How: `useSidebarResize` (src/renderer/src/components/SidebarResize.tsx) keeps the width in localStorage (`agenc-desktop:sidebar-width`) and renders the handle beside the aside, as a zero-width flex item, so nothing inside the sidebar moves. The aside gets `data-resized` and `--app-sidebar-width` only once a width is stored; the CSS rule caps it at `100vw - 520px`, and the existing `.app.sidebar-hidden .sidebar` rule still wins, so hiding still shuts it. Dragging turns the width transition off. A press with no movement stores nothing, so a double-click never saves today's width by accident.

Screenshots: [default width](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/b9e2ae77312347bf406a54b4f316d1c0b487036c/screenshots/sidebar-1-default.png), [while dragging](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/b9e2ae77312347bf406a54b4f316d1c0b487036c/screenshots/sidebar-2-dragging.png), [after End, 480 px](https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/b9e2ae77312347bf406a54b4f316d1c0b487036c/screenshots/sidebar-3-end-key.png).

## Acceptance points

1. Labeled, focusable separator: `role="separator"`, `aria-label="Resize sidebar"`, `aria-orientation="vertical"`, `tabIndex=0`, `aria-valuemin/max/now`. Left and Right move 16 px, Home goes to 220 px, End to 480 px (or to the widest the window allows).
2. Saved width, restored after a restart: stored in localStorage `agenc-desktop:sidebar-width`; the test relaunches Electron on the same profile and reads it back. Hiding and showing the sidebar keeps the width (the hidden rule still shuts it to 0).
3. No saved width: nothing changes. 376 px at 1400 px, 286 px at 1000 px, the Settings sidebar 292 px; the aside gets no style and no attribute until the user resizes.
4. The chat never overflows: the width is capped at `100vw - 520px`; at a 960 px window End gives 440 px and the chat keeps 520 px, with no horizontal overflow.
5. Drag range 220 to 480 px; double-click on the handle resets to today's width and forgets the stored one.

## Checks

- `npm run typecheck`: passes.
- `npm run build`: passes.
- `tests/sidebar-resize-behavior.test.ts` (new, Electron): passes. `src/renderer/src/sidebarWidth.test.ts` (new): passes. `tests/sidebar-ui.test.ts`, `src/renderer/src/jsxComments.test.ts`: pass.
- `npm run test:files`, all 817 files on Linux: 6 files fail, and the same 6 fail the same way on a clean main in the same sandbox (mac-relaunch-helper, hostLogin/claude, hostLogin/hostLogin, hostLogin/shellEnv, codex/liteAnswer, marketOffers).

## Patch

```diff
From 48332a518affff67ed2516efcfc34f4846010c57 Mon Sep 17 00:00:00 2001
From: challenge100x-rgb <368260473+challenge100x-rgb@users.noreply.github.com>
Date: Sat, 19 Dec 2026 14:33:46 +0000
Subject: [PATCH] Drag to resize the sidebar

A handle on the sidebar's right edge resizes it between 220 and 480 px.
It is a labeled, focusable separator: Left and Right move 16 px, Home and
End go to the limits, and a double-click forgets the width. The width is
saved, comes back after a restart and survives hiding the sidebar. With
no saved width nothing changes, Settings included, and the chat always
keeps 520 px of the window.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/components/Sidebar.tsx       |   7 +-
 src/renderer/src/components/SidebarResize.tsx | 154 ++++++++++
 src/renderer/src/sidebarWidth.test.ts         |  85 ++++++
 src/renderer/src/sidebarWidth.ts              |  56 ++++
 src/renderer/styles.css                       |  56 ++++
 tests/sidebar-resize-behavior.test.ts         | 267 ++++++++++++++++++
 6 files changed, 624 insertions(+), 1 deletion(-)
 create mode 100644 src/renderer/src/components/SidebarResize.tsx
 create mode 100644 src/renderer/src/sidebarWidth.test.ts
 create mode 100644 src/renderer/src/sidebarWidth.ts
 create mode 100644 tests/sidebar-resize-behavior.test.ts

diff --git a/src/renderer/src/components/Sidebar.tsx b/src/renderer/src/components/Sidebar.tsx
index f034d79..5180917 100644
--- a/src/renderer/src/components/Sidebar.tsx
+++ b/src/renderer/src/components/Sidebar.tsx
@@ -49,6 +49,7 @@ import { ProjectMenu } from "./ProjectMenu.js";
 import { SidebarToggleIcon } from "./SidebarToggle.js";
 import { SESSION_MENU_ID, SessionMenu, sessionRowTitle } from "./SessionMenu.js";
 import { SidebarProfileMenu } from "./SidebarProfileMenu.js";
+import { useSidebarResize } from "./SidebarResize.js";
 import { SidebarUpdateCard } from "./SidebarUpdateCard.js";
 
 const PROJECT_SESSION_LIMIT = 5;
@@ -1082,6 +1083,7 @@ export const Sidebar = memo(function Sidebar({
     menuSession !== null ? sessionMeta[menuSession.sessionId] : undefined;
   const usesIntegratedWindowChrome =
     window.agenc.platform === "darwin" || window.agenc.platform === "linux" || window.agenc.platform === "win32";
+  const resize = useSidebarResize(collapsed);
   const sidebarToggleButton = (
     <button
       className="side-icon-button sidebar-toggle-button"
@@ -1095,7 +1097,8 @@ export const Sidebar = memo(function Sidebar({
   );
 
   return (
-    <aside className="sidebar app-sidebar" aria-label="AgenC navigation" data-chat-sidebar={timelineEnabled() || undefined} inert={collapsed} aria-hidden={collapsed ? true : undefined}>
+    <>
+    <aside className="sidebar app-sidebar" aria-label="AgenC navigation" ref={resize.ref} {...resize.props} data-chat-sidebar={timelineEnabled() || undefined} inert={collapsed} aria-hidden={collapsed ? true : undefined}>
       {usesIntegratedWindowChrome && (
         <div className="side-window-chrome">
           {sidebarToggleButton}
@@ -1508,6 +1511,8 @@ export const Sidebar = memo(function Sidebar({
         />
       )}
     </aside>
+    {resize.handle}
+    </>
   );
 });
 
diff --git a/src/renderer/src/components/SidebarResize.tsx b/src/renderer/src/components/SidebarResize.tsx
new file mode 100644
index 0000000..8b5793e
--- /dev/null
+++ b/src/renderer/src/components/SidebarResize.tsx
@@ -0,0 +1,154 @@
+/**
+ * The drag handle on the sidebar's right edge. It sits beside the sidebar,
+ * not inside it, so nothing in the sidebar's own layout moves for it, and it
+ * takes no room: its 8px are pulled back by its margins.
+ */
+
+import {
+  useCallback,
+  useEffect,
+  useLayoutEffect,
+  useRef,
+  useState,
+  type CSSProperties,
+  type KeyboardEvent as ReactKeyboardEvent,
+  type PointerEvent as ReactPointerEvent,
+  type ReactNode,
+  type RefObject,
+} from "react";
+
+import {
+  clampSidebarWidth,
+  readSidebarWidth,
+  saveSidebarWidth,
+  sidebarMaxFor,
+  sidebarWidthForKey,
+  SIDEBAR_MIN_WIDTH,
+} from "../sidebarWidth.js";
+
+export interface SidebarResize {
+  readonly ref: RefObject<HTMLElement | null>;
+  /** Props for the sidebar: none until the user resizes. */
+  readonly props: {
+    readonly style?: CSSProperties;
+    readonly "data-resized"?: true;
+    readonly "data-resizing"?: true;
+  };
+  readonly handle: ReactNode;
+}
+
+export function useSidebarResize(hidden: boolean): SidebarResize {
+  const ref = useRef<HTMLElement | null>(null);
+  const [width, setWidth] = useState<number | null>(readSidebarWidth);
+  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
+  const [measured, setMeasured] = useState<number | null>(null);
+  const [dragging, setDragging] = useState(false);
+  const max = sidebarMaxFor(windowWidth);
+
+  useEffect(() => {
+    const onResize = (): void => setWindowWidth(window.innerWidth);
+    window.addEventListener("resize", onResize);
+    return () => window.removeEventListener("resize", onResize);
+  }, []);
+
+  // The width on screen, for the handle's value while no width is stored.
+  useLayoutEffect(() => {
+    const aside = ref.current;
+    if (aside === null || hidden) return;
+    const read = (): void => {
+      // Layout width: the view's opening animation scales the box it draws.
+      const now = aside.offsetWidth;
+      if (now > 0) setMeasured(now);
+    };
+    read();
+    if (typeof ResizeObserver === "undefined") return;
+    const observer = new ResizeObserver(read);
+    observer.observe(aside);
+    return () => observer.disconnect();
+  }, [hidden]);
+
+  const shown = width !== null
+    ? Math.min(width, max)
+    : clampSidebarWidth(measured ?? SIDEBAR_MIN_WIDTH, max);
+
+  const store = useCallback((next: number | null): void => {
+    setWidth(next);
+    saveSidebarWidth(next);
+  }, []);
+
+  const startDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>): void => {
+    const aside = ref.current;
+    if (event.button !== 0 || aside === null) return;
+    event.preventDefault();
+    const handle = event.currentTarget;
+    const pointer = event.pointerId;
+    const startX = event.clientX;
+    const start = aside.offsetWidth;
+    const limit = sidebarMaxFor(window.innerWidth);
+    let next: number | null = null;
+    let done = false;
+    const move = (moved: PointerEvent): void => {
+      if (moved.pointerId !== pointer) return;
+      // A click, or the first half of a double-click, stores nothing.
+      if (next === null && moved.clientX === startX) return;
+      next = clampSidebarWidth(start + moved.clientX - startX, limit);
+      setWidth(next);
+    };
+    const end = (): void => {
+      if (done) return;
+      done = true;
+      handle.removeEventListener("pointermove", move);
+      handle.removeEventListener("pointerup", end);
+      handle.removeEventListener("pointercancel", end);
+      handle.removeEventListener("lostpointercapture", end);
+      document.body.classList.remove("col-resizing");
+      setDragging(false);
+      if (next !== null) saveSidebarWidth(next);
+    };
+    try {
+      handle.setPointerCapture(pointer);
+    } catch {
+      // Moves still reach the handle while the pointer is over it.
+    }
+    handle.addEventListener("pointermove", move);
+    handle.addEventListener("pointerup", end);
+    handle.addEventListener("pointercancel", end);
+    handle.addEventListener("lostpointercapture", end);
+    document.body.classList.add("col-resizing");
+    setDragging(true);
+  }, []);
+
+  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>): void => {
+    const next = sidebarWidthForKey(event.key, shown, max);
+    if (next === null) return;
+    event.preventDefault();
+    store(next);
+  }, [max, shown, store]);
+
+  const handle = hidden ? null : (
+    <div
+      className={`sidebar-resize-handle${dragging ? " is-dragging" : ""}`}
+      role="separator"
+      tabIndex={0}
+      aria-label="Resize sidebar"
+      aria-orientation="vertical"
+      aria-valuemin={SIDEBAR_MIN_WIDTH}
+      aria-valuemax={max}
+      aria-valuenow={shown}
+      aria-valuetext={`${shown} pixels`}
+      title="Drag to resize. Double-click to reset."
+      onPointerDown={startDrag}
+      onDoubleClick={() => store(null)}
+      onKeyDown={onKeyDown}
+    />
+  );
+
+  return {
+    ref,
+    props: {
+      ...(width === null ? {} : { style: { "--app-sidebar-width": `${width}px` } as CSSProperties, "data-resized": true as const }),
+      ...(dragging ? { "data-resizing": true as const } : {}),
+    },
+    handle,
+  };
+}
diff --git a/src/renderer/src/sidebarWidth.test.ts b/src/renderer/src/sidebarWidth.test.ts
new file mode 100644
index 0000000..44d8743
--- /dev/null
+++ b/src/renderer/src/sidebarWidth.test.ts
@@ -0,0 +1,85 @@
+import { afterEach, beforeEach, expect, it, vi } from "vitest";
+
+import {
+  clampSidebarWidth,
+  readSidebarWidth,
+  saveSidebarWidth,
+  sidebarMaxFor,
+  sidebarWidthForKey,
+  SIDEBAR_WIDTH_KEY,
+} from "./sidebarWidth.js";
+
+const store = new Map<string, string>();
+
+beforeEach(() => {
+  store.clear();
+  vi.stubGlobal("window", {
+    localStorage: {
+      getItem: (key: string) => store.get(key) ?? null,
+      setItem: (key: string, value: string) => void store.set(key, value),
+      removeItem: (key: string) => void store.delete(key),
+    },
+  });
+});
+
+afterEach(() => {
+  vi.unstubAllGlobals();
+});
+
+it("keeps widths between 220 and 480", () => {
+  expect(clampSidebarWidth(100)).toBe(220);
+  expect(clampSidebarWidth(300.4)).toBe(300);
+  expect(clampSidebarWidth(900)).toBe(480);
+  expect(clampSidebarWidth(470, 400)).toBe(400);
+  expect(clampSidebarWidth(300, 100)).toBe(220);
+});
+
+it("leaves the chat 520px of the window", () => {
+  expect(sidebarMaxFor(1600)).toBe(480);
+  expect(sidebarMaxFor(960)).toBe(440);
+  expect(sidebarMaxFor(600)).toBe(220);
+});
+
+it("moves 16px per arrow and jumps to the limits with Home and End", () => {
+  expect(sidebarWidthForKey("ArrowLeft", 376)).toBe(360);
+  expect(sidebarWidthForKey("ArrowRight", 376)).toBe(392);
+  expect(sidebarWidthForKey("ArrowRight", 472)).toBe(480);
+  expect(sidebarWidthForKey("ArrowLeft", 230)).toBe(220);
+  expect(sidebarWidthForKey("Home", 376)).toBe(220);
+  expect(sidebarWidthForKey("End", 376)).toBe(480);
+  expect(sidebarWidthForKey("End", 376, 440)).toBe(440);
+  expect(sidebarWidthForKey("ArrowUp", 376)).toBeNull();
+  expect(sidebarWidthForKey("Enter", 376)).toBeNull();
+});
+
+it("stores nothing until a width is saved, and forgets it on reset", () => {
+  expect(readSidebarWidth()).toBeNull();
+  saveSidebarWidth(333.6);
+  expect(store.get(SIDEBAR_WIDTH_KEY)).toBe("334");
+  expect(readSidebarWidth()).toBe(334);
+  saveSidebarWidth(null);
+  expect(store.has(SIDEBAR_WIDTH_KEY)).toBe(false);
+  expect(readSidebarWidth()).toBeNull();
+});
+
+it("reads a stored width back inside the limits and ignores junk", () => {
+  store.set(SIDEBAR_WIDTH_KEY, "9000");
+  expect(readSidebarWidth()).toBe(480);
+  store.set(SIDEBAR_WIDTH_KEY, "abc");
+  expect(readSidebarWidth()).toBeNull();
+  store.set(SIDEBAR_WIDTH_KEY, "");
+  expect(readSidebarWidth()).toBeNull();
+});
+
+it("treats storage that throws as no stored width", () => {
+  vi.stubGlobal("window", {
+    localStorage: {
+      getItem: () => { throw new Error("blocked"); },
+      setItem: () => { throw new Error("blocked"); },
+      removeItem: () => { throw new Error("blocked"); },
+    },
+  });
+  expect(readSidebarWidth()).toBeNull();
+  expect(() => saveSidebarWidth(300)).not.toThrow();
+  expect(() => saveSidebarWidth(null)).not.toThrow();
+});
diff --git a/src/renderer/src/sidebarWidth.ts b/src/renderer/src/sidebarWidth.ts
new file mode 100644
index 0000000..0117e72
--- /dev/null
+++ b/src/renderer/src/sidebarWidth.ts
@@ -0,0 +1,56 @@
+/**
+ * The sidebar's width as the user dragged it. Nothing is stored until they
+ * drag or step it, so a profile that never resized keeps the stylesheet's
+ * widths exactly as they are. Double-click on the handle forgets it again.
+ */
+
+export const SIDEBAR_WIDTH_KEY = "agenc-desktop:sidebar-width";
+export const SIDEBAR_MIN_WIDTH = 220;
+export const SIDEBAR_MAX_WIDTH = 480;
+/** One Left or Right arrow press. */
+export const SIDEBAR_WIDTH_STEP = 16;
+/** Room kept for the chat beside the sidebar, so a wide sidebar never pushes it off the window. */
+export const SIDEBAR_CHAT_RESERVE = 520;
+
+export function clampSidebarWidth(width: number, max = SIDEBAR_MAX_WIDTH): number {
+  const top = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, max));
+  return Math.round(Math.min(top, Math.max(SIDEBAR_MIN_WIDTH, width)));
+}
+
+/** The widest the sidebar may be in a window this wide. */
+export function sidebarMaxFor(windowWidth: number): number {
+  return clampSidebarWidth(windowWidth - SIDEBAR_CHAT_RESERVE);
+}
+
+/** The stored width, or null when the user never resized (or storage is unreadable). */
+export function readSidebarWidth(): number | null {
+  try {
+    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
+    if (raw === null || raw.trim() === "") return null;
+    const width = Number(raw);
+    return Number.isFinite(width) ? clampSidebarWidth(width) : null;
+  } catch {
+    return null;
+  }
+}
+
+/** Store a width, or forget it with null. */
+export function saveSidebarWidth(width: number | null): void {
+  try {
+    if (width === null) window.localStorage.removeItem(SIDEBAR_WIDTH_KEY);
+    else window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(width)));
+  } catch {
+    // The width just will not persist.
+  }
+}
+
+/** The width a key moves the handle to, or null for a key the handle ignores. */
+export function sidebarWidthForKey(key: string, current: number, max = SIDEBAR_MAX_WIDTH): number | null {
+  switch (key) {
+    case "ArrowLeft": return clampSidebarWidth(current - SIDEBAR_WIDTH_STEP, max);
+    case "ArrowRight": return clampSidebarWidth(current + SIDEBAR_WIDTH_STEP, max);
+    case "Home": return SIDEBAR_MIN_WIDTH;
+    case "End": return clampSidebarWidth(SIDEBAR_MAX_WIDTH, max);
+    default: return null;
+  }
+}
diff --git a/src/renderer/styles.css b/src/renderer/styles.css
index 3dffa16..35be97b 100644
--- a/src/renderer/styles.css
+++ b/src/renderer/styles.css
@@ -16728,6 +16728,62 @@ html.theme-dark .app-sidebar :focus-visible {
   }
 }
 
+/* A width the user dragged to. Without one the widths above stand as they
+   are. The chat always keeps 520px of the window, so the sidebar gives way
+   before the chat would be pushed off it. A hidden sidebar still shuts. */
+.app-sidebar[data-resized] {
+  width: min(var(--app-sidebar-width), max(220px, 100vw - 520px));
+}
+
+.app-sidebar[data-resizing] {
+  transition: none;
+}
+
+.sidebar-resize-handle {
+  position: relative;
+  z-index: 5;
+  flex: none;
+  align-self: stretch;
+  width: 8px;
+  margin: 0 -4px;
+  cursor: col-resize;
+  touch-action: none;
+  outline: none;
+  -webkit-app-region: no-drag;
+}
+
+.sidebar-resize-handle::after {
+  content: "";
+  position: absolute;
+  top: 0;
+  bottom: 0;
+  left: 3px;
+  width: 2px;
+  border-radius: var(--radius-pill);
+  background: var(--border-hover, var(--border));
+  opacity: 0;
+  transition: opacity 120ms var(--ease);
+}
+
+.sidebar-resize-handle:hover::after,
+.sidebar-resize-handle.is-dragging::after {
+  opacity: 1;
+}
+
+.sidebar-resize-handle:focus-visible::after {
+  opacity: 1;
+  background: var(--sidebar-action-selected, #246f9f);
+}
+
+.app > [data-chat-sidebar] + .sidebar-resize-handle {
+  order: -1;
+}
+
+body.col-resizing {
+  cursor: col-resize;
+  user-select: none;
+}
+
 @media (hover: none) {
   .app-sidebar .session-menu-btn {
     visibility: visible;
diff --git a/tests/sidebar-resize-behavior.test.ts b/tests/sidebar-resize-behavior.test.ts
new file mode 100644
index 0000000..97ace78
--- /dev/null
+++ b/tests/sidebar-resize-behavior.test.ts
@@ -0,0 +1,267 @@
+import { spawn } from "node:child_process";
+import { createRequire } from "node:module";
+import { mkdtemp, rm, writeFile } from "node:fs/promises";
+import { tmpdir } from "node:os";
+import { join, resolve } from "node:path";
+
+import { build } from "esbuild";
+import { afterAll, beforeAll, describe, expect, it } from "vitest";
+
+const repoRoot = resolve(import.meta.dirname, "..");
+const electronPath = createRequire(import.meta.url)("electron") as string;
+
+type Result = Record<string, unknown>;
+
+let directory = "";
+
+beforeAll(async () => {
+  directory = await mkdtemp(join(tmpdir(), "agenc-sidebar-resize-"));
+  await build({
+    stdin: {
+      contents: `
+        import React from "react";
+        import { createRoot } from "react-dom/client";
+        import { flushSync } from "react-dom";
+        import { Sidebar } from "./src/renderer/src/components/Sidebar.tsx";
+        import "./src/renderer/styles.css";
+        Object.defineProperty(window, "agenc", { value: { platform: "darwin", clipboardWrite: async () => {} } });
+        const phase = new URLSearchParams(location.search).get("phase");
+        const KEY = "agenc-desktop:sidebar-width";
+        if (phase === "fresh" || phase === "clear") localStorage.clear();
+        if (phase === "stored-wide") localStorage.setItem(KEY, "480");
+        const noop = () => {};
+        const sessions = [{ sessionId: "a", cwd: "/work/project", createdAt: new Date(Date.UTC(2026, 0, 1)).toISOString() }];
+        const root = createRoot(document.getElementById("root"));
+        function render(hidden) {
+          flushSync(() => root.render(React.createElement("div", { className: "app" + (hidden ? " sidebar-hidden" : "") },
+            React.createElement(Sidebar, {
+              collapsed: hidden, status: "connected", activeSessionId: null, sessions,
+              sessionMeta: { a: { title: "A chat" } }, knownWorkspaces: ["/work/project"],
+              runningSessions: {}, attentionSessions: {}, avatarImage: "",
+              onSelectSession: noop, onMetaChange: noop, onForkSession: noop,
+              onOpenSettings: noop, onOpenPlugins: noop, pluginsActive: false, onOpenProfileSettings: noop,
+              onTerminateSession: noop, onNewSession: noop, onNewSessionIn: noop, onProjectFocused: noop,
+              onToggleSidebar: noop, searchActive: false, onOpenSearch: noop, onReconnect: noop,
+            }),
+            React.createElement("main", { className: "main" },
+              React.createElement("div", { className: "main-column" },
+                React.createElement("div", { className: "chat-probe", style: { minWidth: 0 } }, "A message in the chat"))),
+          )));
+        }
+        // Settings shares the older .sidebar primitives; its width must not follow the drag.
+        const settings = document.createElement("aside");
+        settings.className = "sidebar settings-probe";
+        document.body.append(settings);
+        const wait = (ms) => new Promise((done) => setTimeout(done, ms));
+        const settle = async () => { await wait(400); await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); };
+        const aside = () => document.querySelector(".app-sidebar");
+        const handle = () => document.querySelector(".sidebar-resize-handle");
+        const width = () => Math.round(aside().getBoundingClientRect().width);
+        const state = () => {
+          const h = handle();
+          const main = document.querySelector(".main").getBoundingClientRect();
+          return {
+            width: width(), stored: localStorage.getItem(KEY), resized: aside().hasAttribute("data-resized"),
+            styled: aside().style.cssText !== "", settings: Math.round(settings.getBoundingClientRect().width),
+            handle: h === null ? null : {
+              role: h.getAttribute("role"), label: h.getAttribute("aria-label"), tabIndex: h.tabIndex,
+              orientation: h.getAttribute("aria-orientation"), now: Number(h.getAttribute("aria-valuenow")),
+              min: Number(h.getAttribute("aria-valuemin")), max: Number(h.getAttribute("aria-valuemax")),
+            },
+            mainRight: Math.round(main.right), mainWidth: Math.round(main.width),
+            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
+            windowWidth: window.innerWidth,
+          };
+        };
+        async function key(name) {
+          handle().focus();
+          handle().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
+          await settle();
+          return state();
+        }
+        async function drag(dx) {
+          const h = handle();
+          const box = h.getBoundingClientRect();
+          const x = box.left + box.width / 2;
+          const y = box.top + 200;
+          const at = (type, clientX) => h.dispatchEvent(new PointerEvent(type, {
+            pointerId: 7, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX, clientY: y, bubbles: true, cancelable: true,
+          }));
+          const frame = () => new Promise((done) => requestAnimationFrame(done));
+          at("pointerdown", x);
+          at("pointermove", x + dx / 2);
+          await frame();
+          // While dragging, the width follows the pointer with no animation.
+          const draggingClass = aside().hasAttribute("data-resizing") && getComputedStyle(aside()).transitionDuration.split(",").every((d) => parseFloat(d) === 0);
+          at("pointermove", x + dx);
+          const before = localStorage.getItem(KEY);
+          await frame();
+          const live = width();
+          at("pointerup", x + dx);
+          await settle();
+          return { ...state(), draggingClass, storedBeforeRelease: before, live };
+        }
+        async function hideAndShow() {
+          render(true);
+          await settle();
+          const hidden = { width: width(), handle: handle() !== null };
+          render(false);
+          await settle();
+          return { hidden, shown: state() };
+        }
+        window.__RESULT = (async () => {
+          document.documentElement.className = "platform-mac";
+          render(false);
+          await settle();
+          if (phase === "fresh") {
+            const start = state();
+            const right = await key("ArrowRight");
+            await key("ArrowLeft");
+            const left = await key("ArrowLeft");
+            const home = await key("Home");
+            const end = await key("End");
+            const ignored = await key("ArrowUp");
+            handle().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
+            await settle();
+            const reset = state();
+            const click = await drag(0);
+            const dragged = await drag(-76);
+            const clamped = await drag(-400);
+            const back = await drag(80);
+            const cycle = await hideAndShow();
+            return { start, right, left, home, end, ignored, reset, click, dragged, clamped, back, cycle };
+          }
+          if (phase === "restart") {
+            return { restarted: state(), cycle: await hideAndShow() };
+          }
+          if (phase === "narrow") {
+            const start = state();
+            const end = await key("End");
+            const dragged = await drag(300);
+            return { start, end, dragged };
+          }
+          return { start: state() };
+        })();
+      `,
+      resolveDir: repoRoot,
+      sourcefile: "sidebar-resize-harness.jsx",
+      loader: "jsx",
+    },
+    bundle: true,
+    format: "iife",
+    platform: "browser",
+    outfile: join(directory, "renderer.js"),
+    loader: { ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl" },
+    logLevel: "silent",
+  });
+  await writeFile(join(directory, "index.html"),
+    '<!doctype html><html><head><link rel="stylesheet" href="renderer.css"></head><body><div id="root"></div><script src="renderer.js"></script></body></html>');
+  await writeFile(join(directory, "main.cjs"), `
+    const { app, BrowserWindow } = require("electron");
+    const [phase, width] = process.argv.slice(-2);
+    app.setPath("userData", ${JSON.stringify(join(directory, "profile"))});
+    app.commandLine.appendSwitch("disable-gpu");
+    app.whenReady().then(async () => {
+      const window = new BrowserWindow({ show: false, width: Number(width), height: 900, useContentSize: true,
+        webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: true } });
+      window.webContents.session.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
+        (_request, callback) => callback({ cancel: true }));
+      try {
+        await window.loadFile(${JSON.stringify(join(directory, "index.html"))}, { query: { phase } });
+        const result = await window.webContents.executeJavaScript("window.__RESULT", true);
+        process.stdout.write("SIDEBAR_RESIZE_RESULT:" + JSON.stringify(result) + "\\n");
+        // Let the profile write its storage to disk before the next launch reads it.
+        await window.webContents.session.flushStorageData();
+        app.quit();
+      } catch (error) {
+        process.stderr.write(String(error.stack || error) + "\\n");
+        app.exit(1);
+      }
+    });
+  `);
+}, 60_000);
+
+afterAll(async () => {
+  if (directory !== "") await rm(directory, { recursive: true, force: true });
+});
+
+/** One launch of the app's sidebar, in its own Electron process, on the shared profile. */
+function launch(phase: string, windowWidth: number): Promise<Result> {
+  return new Promise((resolveResult, reject) => {
+    const child = spawn(electronPath, ["--headless", "--no-sandbox", "--disable-gpu", join(directory, "main.cjs"), phase, String(windowWidth)], {
+      cwd: directory,
+      env: { PATH: process.env.PATH, TMPDIR: directory, ELECTRON_DISABLE_SECURITY_WARNINGS: "true" },
+      stdio: ["ignore", "pipe", "pipe"],
+    });
+    let stdout = "";
+    let stderr = "";
+    const timeout = setTimeout(() => {
+      child.kill("SIGKILL");
+      reject(new Error("Sidebar resize harness timed out.\n" + stderr));
+    }, 30_000);
+    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
+    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
+    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
+    child.on("close", (code) => {
+      clearTimeout(timeout);
+      const marker = "SIDEBAR_RESIZE_RESULT:";
+      const line = stdout.split("\n").find((entry) => entry.startsWith(marker));
+      if (code !== 0 || line === undefined) reject(new Error("Sidebar resize harness exited " + String(code) + "\n" + stderr + stdout));
+      else resolveResult(JSON.parse(line.slice(marker.length)) as Result);
+    });
+  });
+}
+
+describe("Sidebar drag to resize", () => {
+  it("resizes by keyboard and drag, resets on double-click, and keeps the width across a restart", async () => {
+    const fresh = await launch("fresh", 1400) as Record<string, Record<string, unknown>>;
+    // No saved width: the stylesheet's widths stand, the Settings sidebar included.
+    expect(fresh.start).toMatchObject({
+      width: 376, stored: null, resized: false, styled: false, settings: 292,
+      handle: { role: "separator", label: "Resize sidebar", tabIndex: 0, orientation: "vertical", now: 376, min: 220, max: 480 },
+    });
+    expect(fresh.right).toMatchObject({ width: 392, stored: "392", handle: { now: 392 } });
+    expect(fresh.left).toMatchObject({ width: 360, stored: "360" });
+    expect(fresh.home).toMatchObject({ width: 220, stored: "220", handle: { now: 220 } });
+    expect(fresh.end).toMatchObject({ width: 480, stored: "480", handle: { now: 480 } });
+    expect(fresh.ignored).toMatchObject({ width: 480, stored: "480" });
+    expect(fresh.reset).toMatchObject({ width: 376, stored: null, resized: false, styled: false, settings: 292 });
+    // A press with no movement (half of a double-click) stores nothing.
+    expect(fresh.click).toMatchObject({ width: 376, stored: null, resized: false });
+    expect(fresh.dragged).toMatchObject({ width: 300, stored: "300", draggingClass: true, storedBeforeRelease: null, live: 300, settings: 292 });
+    expect(fresh.clamped).toMatchObject({ width: 220, stored: "220" });
+    expect(fresh.back).toMatchObject({ width: 300, stored: "300" });
+    expect(fresh.cycle).toEqual({
+      hidden: { width: 0, handle: false },
+      shown: expect.objectContaining({ width: 300, stored: "300", handle: expect.objectContaining({ now: 300 }) }),
+    });
+    for (const step of Object.values(fresh)) {
+      const shown = (step as { shown?: Result }).shown ?? step;
+      expect(shown).toMatchObject({ pageOverflow: 0 });
+    }
+
+    const restart = await launch("restart", 1400) as Record<string, Record<string, unknown>>;
+    expect(restart.restarted).toMatchObject({ width: 300, stored: "300", resized: true, handle: { now: 300 } });
+    expect(restart.cycle).toMatchObject({ hidden: { width: 0, handle: false }, shown: { width: 300, stored: "300" } });
+  }, 120_000);
+
+  it("never lets the sidebar push the chat off a narrow window", async () => {
+    const narrow = await launch("narrow", 960) as Record<string, Record<string, number>>;
+    // The 300px stored by the first test still applies.
+    expect(narrow.start).toMatchObject({ width: 300, windowWidth: 960 });
+    expect(narrow.end).toMatchObject({ width: 440, handle: { now: 440, max: 440 } });
+    expect(narrow.dragged).toMatchObject({ width: 440 });
+    for (const step of Object.values(narrow)) {
+      expect(step.pageOverflow).toBe(0);
+      expect(step.mainRight).toBeLessThanOrEqual(960);
+      expect(step.mainWidth).toBeGreaterThanOrEqual(520);
+    }
+
+    const stored = await launch("stored-wide", 960) as Record<string, Record<string, number>>;
+    expect(stored.start).toMatchObject({ width: 440, pageOverflow: 0, mainWidth: 520 });
+
+    // With nothing stored, a narrow window keeps the stylesheet's narrower width.
+    const compact = await launch("clear", 1000) as Record<string, Record<string, unknown>>;
+    expect(compact.start).toMatchObject({ width: 286, stored: null, resized: false, styled: false, pageOverflow: 0, handle: { now: 286 } });
+  }, 120_000);
+});
-- 
2.43.0

```
