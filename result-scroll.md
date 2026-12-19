# Chats reopen where you stopped reading: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/33
Task: GNcbdqxRUzyCNzyQNzRz8uhjUMXyNQDYUC4tbHpXRisx ("Chats reopen where you stopped reading")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/chat-scroll-memory (commit 52b5117b1bb665d9b090f1c9d544c9aa42f0af1b, on main 68ece88)

## Summary

1. Each chat now remembers where you left it until the app closes (in memory, per chat).
2. A chat left above its end reopens at the same message at the same height, with the go to end button, also when new text arrived meanwhile.
3. A chat left at its end reopens there and follows new text as today; sending a message, links to a message and the go to end button work as before.

## Acceptance points

- Left scrolled up opens at the same message, same height, until the app closes: `components/chatPlace.ts` keeps a Map (memory only) of sessionKey to the first visible message row's id plus its offset; it is saved while the chat is on screen (on scroll and when items arrive) and restored on reopen, within 1 px. The anchor is an id, so new text, loading earlier rows and long chats do not move it.
- Left at its end opens at its end and follows new text: a chat that was following, or within 90 px of the end, behaves exactly as today.
- Left scrolled up shows the go to end button, also when new text came in: on restore the view stops following and `setAtBottom(false)`; checked with new text arriving.
- Sending and links work as before: sending, prompt-rail links, Find, the go to end button and the person's own wheel, touch, click or key cancel a pending restore. Checked: the sent message lands where it does today, a link lands at its message, go to end reaches the end.
- If the anchor row is not loaded yet the restore waits for rows; if it is gone it falls back to the same distance from the top, or the end if the chat is now shorter.

## Checks

- `tsc --noEmit -p tsconfig.web.json`: pass.
- New `tests/chat-place.test.ts` (unit) and `tests/chat-place-behavior.test.ts` (Electron; fails if the feature is removed).
- 61 test files that reference Transcript or SessionView plus the new one: 847 tests pass. Window tests `turn-send-behavior` and `prompt-navigation-rail-behavior`: pass.
- Transcript takes a new opt-in prop `rememberPlace` that only SessionView passes, so HistorySegment and AgentChatPane behave as before.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From 52b5117b1bb665d9b090f1c9d544c9aa42f0af1b Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 14:55:45 +0000
Subject: [PATCH] Chats reopen where you stopped reading

Opening another chat and coming back no longer jumps the first one to its
end. The chat view keeps, in memory until the app closes, where each chat
was left: at its end, or the first message row on screen and how far its
top sat from the top of the view. A chat left above its end opens at that
row at the same height, with the latest button, and new text does not pull
it down; a chat left at its end opens there and follows new text as before.
A chat still loading puts the place back once its rows are drawn; if the
row is gone, it falls back to the same distance from the top, or the end.
Sending, the prompt rail's links, Find and the latest button take the view
as before.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/components/SessionView.tsx |   1 +
 src/renderer/src/components/Transcript.tsx  |  89 ++++++++-
 src/renderer/src/components/chatPlace.ts    | 139 ++++++++++++++
 tests/chat-place-behavior.test.ts           | 192 ++++++++++++++++++++
 tests/chat-place.test.ts                    |  90 +++++++++
 5 files changed, 509 insertions(+), 2 deletions(-)
 create mode 100644 src/renderer/src/components/chatPlace.ts
 create mode 100644 tests/chat-place-behavior.test.ts
 create mode 100644 tests/chat-place.test.ts

diff --git a/src/renderer/src/components/SessionView.tsx b/src/renderer/src/components/SessionView.tsx
index 4305d92..7066eaf 100644
--- a/src/renderer/src/components/SessionView.tsx
+++ b/src/renderer/src/components/SessionView.tsx
@@ -698,6 +698,7 @@ export function SessionView({
       {composerFirst && input}
       <Transcript
         findInChat
+        rememberPlace
         {...(timelineOn && notice?.tone === "error" ? { announcedError: notice.text } : {})}
         {...(timelineOn ? { asks, sentMessage, ...(askActions ? { askActions } : {}), ...(emptyTurnShown && emptyTurnUser !== undefined ? { unanswered: emptyTurnUser.id } : {}) } : {})}
         {...(timelineOn && !readOnly ? { onStopForRecovery, recoveryModel: model ?? undefined, onChangeModel: onOpenModelPicker } : {})}
diff --git a/src/renderer/src/components/Transcript.tsx b/src/renderer/src/components/Transcript.tsx
index d23b646..628f067 100644
--- a/src/renderer/src/components/Transcript.tsx
+++ b/src/renderer/src/components/Transcript.tsx
@@ -79,6 +79,7 @@ import type { ChildPart } from "../turnModel.js";
 import { createTurnModelCache, type ChatTurn } from "../turnModel.js";
 import type { SessionExtras } from "../turnExtras.js";
 import { motionEnabled, useFollowScroll } from "../motion.js";
+import { anchorTopIn, chatPlaceOf, hasRows, readChatPlace, rememberChatPlace, restorePlace, type ChatPlace } from "./chatPlace.js";
 
 export /**
  * Sent mentions render as the capability's display name in the mention
@@ -1906,6 +1907,7 @@ export function Transcript({
   cwd,
   sessionKey,
   findInChat = false,
+  rememberPlace = false,
   sentMessage,
   onAttachSelection,
   onRetry,
@@ -1976,6 +1978,8 @@ export function Transcript({
   readonly sessionKey?: string;
   /** Only the active session owns the Find shortcut. */
   readonly findInChat?: boolean;
+  /** The main chat view: a chat opened again starts where the person left it, until the app closes (chatPlace.ts). */
+  readonly rememberPlace?: boolean;
   readonly sentMessage?: number;
   /** Hands a text selection to the composer as quoted context. */
   readonly onAttachSelection?: (text: string) => void;
@@ -2036,6 +2040,7 @@ export function Transcript({
   useEffect(() => {
     if (!findInChat || !findHost.current || !containerRef.current) return;
     return attachFind(containerRef.current, findHost.current, () => {
+      stopRestoring();
       sendAnchor.release();
       stickRef.current = false;
       setAtBottom(false);
@@ -2052,6 +2057,65 @@ export function Transcript({
   // How many of the person's messages a send already held; whether this render opened the chat.
   const heldMessagesRef = useRef(0);
   const openedRef = useRef(true);
+  // Where the person left this chat (rememberPlace): kept as they scroll, while
+  // the DOM is still this chat's; by the time the next chat's effects run, its
+  // rows are gone. A place being put back holds the keeping off, so the opening
+  // itself is never kept as the place.
+  const restoringRef = useRef<{ place: Extract<ChatPlace, { atEnd: false }>; frame: number; frames: number } | null>(null);
+  const openingRef = useRef(opening);
+  openingRef.current = opening;
+  const keepPlace = (): void => {
+    const container = containerRef.current;
+    if (!rememberPlace || sessionKey === undefined || container === null) return;
+    if (restoringRef.current !== null || sessionKeyRef.current !== sessionKey) return;
+    rememberChatPlace(sessionKey, readChatPlace(container, stickRef.current));
+  };
+  /** Stop putting a place back: the person, a send, a jump or a link took the view. */
+  const stopRestoring = (): void => {
+    const restoring = restoringRef.current;
+    if (restoring === null) return;
+    window.cancelAnimationFrame(restoring.frame);
+    restoringRef.current = null;
+  };
+  const putPlaceBack = (): void => {
+    const restoring = restoringRef.current;
+    const container = containerRef.current;
+    if (restoring === null || container === null) return;
+    window.cancelAnimationFrame(restoring.frame);
+    restoring.frame = 0;
+    const target = restorePlace(restoring.place, container, anchorTopIn(container, restoring.place.anchorId),
+      openingRef.current || !hasRows(container));
+    if (target.kind === "wait") return;
+    if (target.kind === "end") {
+      stopRestoring();
+      stickRef.current = true;
+      setAtBottom(true);
+      container.scrollTop = container.scrollHeight;
+      return;
+    }
+    stickRef.current = false;
+    setAtBottom(false);
+    if (Math.abs(container.scrollTop - target.scrollTop) > 0.5) container.scrollTop = target.scrollTop;
+    // Long chats skip drawing rows off screen (content-visibility); drawn, their
+    // heights change over a few paints. The row is aligned again on each.
+    if (target.exact && --restoring.frames > 0) {
+      restoring.frame = window.requestAnimationFrame(putPlaceBack);
+      return;
+    }
+    restoringRef.current = null;
+    keepPlace();
+  };
+  useEffect(() => {
+    const container = containerRef.current;
+    if (container === null) return;
+    // The person's own wheel, touch, press or keys: the view is theirs from here.
+    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
+    for (const event of events) container.addEventListener(event, stopRestoring, { passive: true });
+    return () => {
+      for (const event of events) container.removeEventListener(event, stopRestoring);
+      stopRestoring();
+    };
+  }, []);
   const [terminalAvailable, setTerminalAvailable] = useState(false);
   const [runShells, setRunShells] = useState<Record<string, { available: boolean; reason?: string }>>({});
   useEffect(() => {
@@ -2454,6 +2518,7 @@ export function Transcript({
       ).find((element) => element.dataset.itemId === id);
       if (target === undefined) return false;
 
+      stopRestoring();
       sendAnchor.release();
       stickRef.current = false;
       promptNavigationInFlightRef.current = true;
@@ -2554,6 +2619,7 @@ export function Transcript({
   // Timeline: the newest of `count` messages of the person's moves near the top
   // and stays there, followed again only once the person scrolls to the end.
   const holdNewestMessage = (count: number): void => {
+    stopRestoring();
     stickRef.current = false;
     setAtBottom(true);
     setJumpGoing(false);
@@ -2562,8 +2628,10 @@ export function Transcript({
 
   // Entering a session starts at its latest message with a fresh scroll
   // state: the arrow from another chat must not linger here, least of all
-  // in one too short to scroll at all.
+  // in one too short to scroll at all. With rememberPlace, a chat the person
+  // left above its end starts where they left it instead.
   useEffect(() => {
+    stopRestoring();
     promptNavigationInFlightRef.current = false;
     if (promptNavigationTimerRef.current !== null) {
       window.clearTimeout(promptNavigationTimerRef.current);
@@ -2585,9 +2653,18 @@ export function Transcript({
     openedRef.current = true;
     heldMessagesRef.current = 0;
     sendAnchor.reset();
+    setJumpGoing(false);
+    const place = rememberPlace && opened && sessionKey !== undefined ? chatPlaceOf(sessionKey) : undefined;
+    if (place !== undefined && !place.atEnd) {
+      // Above the end: the latest button shows, and new text does not pull the view down.
+      stickRef.current = false;
+      setAtBottom(false);
+      restoringRef.current = { place, frame: 0, frames: 10 };
+      putPlaceBack();
+      return;
+    }
     stickRef.current = true;
     setAtBottom(true);
-    setJumpGoing(false);
     const container = containerRef.current;
     if (container !== null) container.scrollTop = container.scrollHeight;
     if (timeline && streaming && personMessages === 1 && awaitingAnswer) {
@@ -2596,6 +2673,10 @@ export function Transcript({
       holdNewestMessage(1);
     }
   }, [sessionKey, sentMessage]);
+  // After the effect above: a place waiting for its chat's rows (still loading) tries again once they are drawn.
+  useEffect(() => {
+    if (restoringRef.current !== null && restoringRef.current.frame === 0) putPlaceBack();
+  });
   // After the effect above. A message of the person's that arrives without a send from this
   // composer (sent from the queue, a retry, a new chat's first message once the chat exists)
   // is held the same way, when the view was following the chat or held at the last one.
@@ -2622,6 +2703,7 @@ export function Transcript({
       else container.scrollTop = container.scrollHeight;
     }
     setOverflowing(container.scrollHeight - container.clientHeight > 8);
+    keepPlace();
   }, [items, askLayoutKey]);
 
   useEffect(() => {
@@ -2640,6 +2722,7 @@ export function Transcript({
     // The press plays the button's exit while the scroll glides down;
     // arrival (nearBottom) unmounts it and clears the flag.
     setJumpGoing(true);
+    stopRestoring();
     sendAnchor.release();
     stickRef.current = true;
     if (followMotion) { follow.glide(); return; }
@@ -2813,6 +2896,8 @@ export function Transcript({
       className={`transcript ${overflowing ? "overflowing" : ""}`}
       ref={containerRef}
       onScroll={(event) => {
+        // Kept once the lines below have settled whether the view follows.
+        queueMicrotask(keepPlace);
         const element = event.currentTarget;
         const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
         const nearBottom = distance < 90;
diff --git a/src/renderer/src/components/chatPlace.ts b/src/renderer/src/components/chatPlace.ts
new file mode 100644
index 0000000..dc6f908
--- /dev/null
+++ b/src/renderer/src/components/chatPlace.ts
@@ -0,0 +1,139 @@
+/*
+ * Where the person left each chat, so opening it again starts there and not
+ * at its end. Kept in memory only: the app forgets every place when it
+ * closes.
+ *
+ * A place is a row, not a pixel offset: the first message row on screen and
+ * how far its top sat from the top of the view. New text at the end, or rows
+ * drawn again with other heights above, then move nothing the person sees.
+ * The pixel offset is kept as well, only as a fallback when that row is no
+ * longer in the chat (a restore took the turns after it away).
+ */
+
+/** How near the end still counts as at the end: the transcript's own "near the bottom". */
+export const AT_END_DISTANCE = 90;
+
+export type ChatPlace =
+  | { readonly atEnd: true }
+  | {
+      readonly atEnd: false;
+      /** The first message row on screen; null when none was (a chat drawn without rows). */
+      readonly anchorId: string | null;
+      /** Its top under the top of the view, in the scroller's pixels (negative once it starts above). */
+      readonly offset: number;
+      /** The scroll offset itself, for when the row is gone. */
+      readonly scrollTop: number;
+    };
+
+/** A message row: its id and its top and bottom under the top of the view, in the scroller's pixels. */
+export interface PlaceRow {
+  readonly id: string;
+  readonly top: number;
+  readonly bottom: number;
+}
+
+/** The scroller's own numbers. */
+export interface PlaceView {
+  readonly scrollTop: number;
+  readonly scrollHeight: number;
+  readonly clientHeight: number;
+}
+
+/** What opening a chat again does with its place. */
+export type PlaceRestore =
+  /** Today's opening: at the end, following new text. */
+  | { readonly kind: "end" }
+  /** The rows are not drawn yet (the chat is still loading): try again when they are. */
+  | { readonly kind: "wait" }
+  /** Scroll here; `exact` when the row was found, so later frames can align it again. */
+  | { readonly kind: "scroll"; readonly scrollTop: number; readonly exact: boolean };
+
+const places = new Map<string, ChatPlace>();
+
+export function rememberChatPlace(sessionKey: string, place: ChatPlace): void {
+  places.set(sessionKey, place);
+}
+
+export function chatPlaceOf(sessionKey: string): ChatPlace | undefined {
+  return places.get(sessionKey);
+}
+
+/** Tests only: start with no places. */
+export function forgetChatPlaces(): void {
+  places.clear();
+}
+
+const distanceToEnd = (view: PlaceView): number => view.scrollHeight - view.scrollTop - view.clientHeight;
+
+/**
+ * The first row still on screen: the first whose bottom is under the top of
+ * the view. Rows come in document order; the walk stops there, so a long
+ * chat measures only the rows above the view.
+ */
+export function firstRowOnScreen(rows: Iterable<PlaceRow>): PlaceRow | undefined {
+  for (const row of rows) if (row.bottom > 0) return row;
+  return undefined;
+}
+
+/** The place to keep for a chat as it is on screen now. `following`: the view follows new text. */
+export function placeFrom(view: PlaceView, following: boolean, rows: Iterable<PlaceRow>): ChatPlace {
+  if (following || distanceToEnd(view) < AT_END_DISTANCE) return { atEnd: true };
+  const row = firstRowOnScreen(rows);
+  return { atEnd: false, anchorId: row?.id ?? null, offset: row?.top ?? 0, scrollTop: view.scrollTop };
+}
+
+/**
+ * Where to scroll a chat opened again. `anchorTop` is the kept row's top under
+ * the top of the view now (null when the chat has no such row); `loading`
+ * while the chat's rows are still coming.
+ */
+export function restorePlace(place: ChatPlace, view: PlaceView, anchorTop: number | null, loading: boolean): PlaceRestore {
+  if (place.atEnd) return { kind: "end" };
+  const last = Math.max(0, view.scrollHeight - view.clientHeight);
+  const to = (scrollTop: number, exact: boolean): PlaceRestore => {
+    const clamped = Math.min(last, Math.max(0, scrollTop));
+    // The chat got shorter than the place: what is left of it is its end.
+    return last - clamped < AT_END_DISTANCE ? { kind: "end" } : { kind: "scroll", scrollTop: clamped, exact };
+  };
+  if (anchorTop !== null) return to(view.scrollTop + anchorTop - place.offset, true);
+  if (loading) return { kind: "wait" };
+  // The row is gone: the same distance from the top, the nearest the chat still has.
+  return to(place.scrollTop, false);
+}
+
+/* The transcript's DOM. Message rows carry data-item-id. */
+
+const ROWS = "[data-item-id]";
+
+function viewTop(scroller: HTMLElement): { top: number; scale: number } {
+  const box = scroller.getBoundingClientRect();
+  // Scroll offsets are the scroller's own pixels; rectangles are the page's (a zoomed preview differs).
+  return { top: box.top + scroller.clientTop, scale: box.height > 0 ? scroller.offsetHeight / box.height : 1 };
+}
+
+function* rowsIn(scroller: HTMLElement): Generator<PlaceRow> {
+  const { top, scale } = viewTop(scroller);
+  for (const element of scroller.querySelectorAll<HTMLElement>(ROWS)) {
+    const id = element.dataset.itemId;
+    if (id === undefined) continue;
+    const rect = element.getBoundingClientRect();
+    // Rows drawn as nothing (display: contents, hidden) say nothing about the place.
+    if (rect.height === 0 && rect.width === 0) continue;
+    yield { id, top: (rect.top - top) * scale, bottom: (rect.bottom - top) * scale };
+  }
+}
+
+export function readChatPlace(scroller: HTMLElement, following: boolean): ChatPlace {
+  return placeFrom(scroller, following, rowsIn(scroller));
+}
+
+/** The kept row's top under the top of the view now, or null when the chat has no such row. */
+export function anchorTopIn(scroller: HTMLElement, id: string | null): number | null {
+  if (id === null) return null;
+  for (const row of rowsIn(scroller)) if (row.id === id) return row.top;
+  return null;
+}
+
+export function hasRows(scroller: HTMLElement): boolean {
+  return scroller.querySelector(ROWS) !== null;
+}
diff --git a/tests/chat-place-behavior.test.ts b/tests/chat-place-behavior.test.ts
new file mode 100644
index 0000000..25d5d81
--- /dev/null
+++ b/tests/chat-place-behavior.test.ts
@@ -0,0 +1,192 @@
+import { spawn } from "node:child_process";
+import { createRequire } from "node:module";
+import { mkdtemp, rm, writeFile } from "node:fs/promises";
+import { tmpdir } from "node:os";
+import { join, resolve } from "node:path";
+import { build } from "esbuild";
+import { expect, it } from "vitest";
+
+const repo = resolve(import.meta.dirname, "..");
+const electron = createRequire(import.meta.url)("electron") as string;
+
+/*
+ * Chats reopen where the person stopped reading: the real Transcript (as the
+ * chat view draws it, rememberPlace on) and stylesheets in an offscreen
+ * window. A chat left above its end opens at the same message at the same
+ * height, with the latest button, even when new text came in meanwhile or
+ * the chat was still loading; one left at its end opens there and follows new
+ * text; sending, the prompt rail's links and the latest button work as before.
+ * The place kept and the decisions are tests/chat-place.test.ts.
+ */
+it("opens each chat where it was left, and leaves sends, links and the latest button as they were", async () => {
+  const directory = await mkdtemp(join(tmpdir(), "agenc-chat-place-"));
+  try {
+    await build({ stdin: { contents: String.raw`
+      import React from 'react';
+      import {createRoot} from 'react-dom/client';
+      import {flushSync} from 'react-dom';
+      import {Transcript} from './src/renderer/src/components/Transcript.tsx';
+      import './src/renderer/styles.css';
+      import './src/renderer/motion.css';
+      import './src/renderer/src/look/tokens.css';
+      import './src/renderer/src/look/prose.css';
+      import './src/renderer/src/look/turn.css';
+      import './src/renderer/src/look/composer.css';
+      import './src/renderer/src/look/frame.css';
+      import './src/renderer/src/look/lead.css';
+      const root=createRoot(document.getElementById('root')),errors=[];
+      addEventListener('error',event=>errors.push(String(event.error?.stack||event.message)));
+      addEventListener('unhandledrejection',event=>errors.push(String(event.reason?.stack||event.reason)));
+      window.agenc=new Proxy({timeline:true,platform:'linux',clipboardWrite:async()=>{},readLocalPageTitle:async()=>null,terminalAvailable:async()=>false,terminalRunShells:async()=>({}),resolveMessagePaths:async()=>({})},{get:(target,key)=>key in target?target[key]:undefined});
+      const line='A long answer the person reads from the top, one paragraph after another, while other chats go on.';
+      const turn=i=>[{kind:'user',id:'user-'+i,text:'Question '+i+': where was I?',delivery:'committed'},
+        {kind:'assistant',id:'answer-'+i,text:Array.from({length:5},()=>line).join('\n\n'),turnId:'turn-'+i},
+        {kind:'turn-result',id:'result-'+i,ok:true,text:'',turnId:'turn-'+i,stopReason:'completed',durationMs:2000}];
+      const turns=(from,count)=>Array.from({length:count},(_,i)=>turn(from+i)).flat();
+      let state={items:[],streaming:false,sent:0,session:'chat-a',opening:false};
+      const draw=()=>flushSync(()=>root.render(<div className="app"><main className="main"><div className="main-column"><div className="work-row"><div className="panel">
+        <Transcript rememberPlace timeline items={state.items} streaming={state.streaming} opening={state.opening} turnStartedAt={Date.now()} sessionKey={state.session} sentMessage={state.sent}/>
+        <div className="composer"><div className="composer-inner"><textarea rows="2" defaultValue=""/></div></div>
+      </div></div></div></main></div>));
+      const set=next=>{state={...state,...next};draw();};
+      const scroller=()=>document.querySelector('.transcript');
+      // The person scrolls up with the wheel to a point a share of the way down the chat.
+      const readAt=share=>{const t=scroller();t.dispatchEvent(new WheelEvent('wheel',{deltaY:-300,bubbles:true}));t.scrollTop=Math.round((t.scrollHeight-t.clientHeight)*share);};
+      const top=id=>{const row=document.querySelector('[data-item-id="'+id+'"]');return row?row.getBoundingClientRect().top-scroller().getBoundingClientRect().top:null;};
+      const firstOnScreen=()=>{const box=scroller().getBoundingClientRect();
+        const row=[...document.querySelectorAll('[data-item-id]')].find(r=>r.getBoundingClientRect().bottom>box.top);
+        return{id:row.dataset.itemId,top:row.getBoundingClientRect().top-box.top};};
+      const measure=()=>{const t=scroller(),wraps=t.querySelectorAll(':scope > .transcript-inner > .msg-user-wrap'),wrap=wraps[wraps.length-1];
+        return{scrollTop:t.scrollTop,distance:t.scrollHeight-t.scrollTop-t.clientHeight,jump:!!document.querySelector('.jump-bottom'),
+          messageTop:wrap?wrap.getBoundingClientRect().top-t.getBoundingClientRect().top:null,
+          longHistory:t.querySelector('.transcript-inner').classList.contains('long-history'),errors:[...errors]};};
+      window.fixture={set,turns,turn,readAt,top,firstOnScreen,measure,state:()=>state};
+    `, resolveDir: repo, loader: "jsx", sourcefile: "chat-place-fixture.jsx" },
+      bundle: true, platform: "browser", format: "iife", outfile: join(directory, "renderer.js"), logLevel: "silent",
+      loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".svg": "dataurl", ".png": "dataurl" } });
+    await writeFile(join(directory, "index.html"), '<!doctype html><html class="theme-dark tl-motion tl-look"><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>html,body,#root{height:100%;margin:0}</style></head><body><div id="root"></div><script src="renderer.js"></script></body></html>');
+    await writeFile(join(directory, "main.cjs"), String.raw`
+      const{app,BrowserWindow,Menu}=require('electron');
+      app.setPath('userData',process.env.CHAT_PLACE_PROFILE);app.commandLine.appendSwitch('disable-gpu');
+      app.whenReady().then(async()=>{
+        Menu.setApplicationMenu(null);
+        const win=new BrowserWindow({width:1200,height:800,show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
+        win.webContents.session.setPermissionRequestHandler((_owner,_permission,respond)=>respond(false));
+        win.webContents.session.webRequest.onBeforeRequest((request,cb)=>cb({cancel:/^(https?|wss?|agenc-media):/i.test(request.url)}));
+        win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
+        win.webContents.setFrameRate(60);
+        const js=source=>win.webContents.executeJavaScript('(async()=>{'+source+'})()',true);
+        const settle=(ms=120)=>js('await document.fonts.ready;await new Promise(resolve=>setTimeout(resolve,'+ms+'));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));');
+        const out={};
+        try{
+          await win.loadFile(process.env.CHAT_PLACE_HTML);await settle();
+          // Chat A opens at its end; the person scrolls up into an answer.
+          await js('fixture.set({items:fixture.turns(1,12)});');await settle(300);
+          out.aOpened=await js('return fixture.measure();');
+          await js('fixture.readAt(0.45);');await settle(300);
+          out.aLeft={...await js('return fixture.measure();'),row:await js('return fixture.firstOnScreen();')};
+          // Chat B, read to its end.
+          await js('fixture.set({session:"chat-b",items:fixture.turns(1,10)});');await settle(300);
+          out.bOpened=await js('return fixture.measure();');
+          // Back to A, which got a whole new turn meanwhile: the same row at the same height, the latest button showing.
+          await js('fixture.set({session:"chat-a",items:fixture.turns(1,13)});');await settle(400);
+          out.aBack={...await js('return fixture.measure();'),rowTop:await js('return fixture.top('+JSON.stringify(out.aLeft.row.id)+');')};
+          // New text while the person reads above: nothing moves, the button stays.
+          await js('const s=fixture.state();fixture.set({items:[...s.items,...fixture.turn(14)]});');await settle(400);
+          out.aNewText={...await js('return fixture.measure();'),rowTop:await js('return fixture.top('+JSON.stringify(out.aLeft.row.id)+');')};
+          // B, left at its end, opens at its end and follows new text.
+          await js('fixture.set({session:"chat-b",items:fixture.turns(1,11)});');await settle(400);
+          out.bBack=await js('return fixture.measure();');
+          await js('const s=fixture.state();fixture.set({items:[...s.items,...fixture.turn(12)]});');await settle(900);
+          out.bFollows=await js('return fixture.measure();');
+          // A again, then a send: the sent message moves near the top as before.
+          await js('fixture.set({session:"chat-a",items:fixture.turns(1,14)});');await settle(400);
+          out.aAgain={...await js('return fixture.measure();'),rowTop:await js('return fixture.top('+JSON.stringify(out.aLeft.row.id)+');')};
+          await js('const s=fixture.state();fixture.set({items:[...s.items,{kind:"user",id:"user-15",text:"Question 15: sent after coming back",delivery:"submitting"}],streaming:true,sent:s.sent+1});');
+          await settle(800);
+          out.aSent=await js('return fixture.measure();');
+          // C: left above its end, reopened, then a link to its second message (the prompt rail).
+          await js('fixture.set({session:"chat-c",items:fixture.turns(1,12),streaming:false});');await settle(300);
+          await js('fixture.readAt(0.6);');await settle(300);
+          await js('fixture.set({session:"chat-b",items:fixture.turns(1,12)});');await settle(300);
+          await js('fixture.set({session:"chat-c"});');await settle(400);
+          out.cBack=await js('return fixture.measure();');
+          await js('document.querySelector(".prompt-navigation-marker[data-prompt-id=user-2]").click();');await settle(1000);
+          out.cLink={...await js('return fixture.measure();'),rowTop:await js('return fixture.top("user-2");')};
+          // The latest button from a reopened chat goes to the end.
+          await js('fixture.set({session:"chat-b"});');await settle(300);
+          await js('fixture.set({session:"chat-c"});');await settle(400);
+          await js('document.querySelector(".jump-bottom").click();');await settle(1200);
+          out.cLatest=await js('return fixture.measure();');
+          // A chat past 100 items lays out its answers only near the view: the row still lands where it was.
+          await js('fixture.set({session:"chat-long",items:fixture.turns(1,40)});');await settle(400);
+          await js('fixture.readAt(0.5);');await settle(400);
+          out.longLeft={...await js('return fixture.measure();'),row:await js('return fixture.firstOnScreen();')};
+          await js('fixture.set({session:"chat-b"});');await settle(300);
+          await js('fixture.set({session:"chat-long"});');await settle(600);
+          out.longBack={...await js('return fixture.measure();'),rowTop:await js('return fixture.top('+JSON.stringify(out.longLeft.row.id)+');')};
+          // A chat still loading when it opens: the place comes back once its rows arrive.
+          await js('fixture.set({session:"chat-d",items:fixture.turns(1,12)});');await settle(300);
+          await js('fixture.readAt(0.3);');await settle(300);
+          out.dLeft={...await js('return fixture.measure();'),row:await js('return fixture.firstOnScreen();')};
+          await js('fixture.set({session:"chat-b"});');await settle(300);
+          await js('fixture.set({session:"chat-d",items:[],opening:true});');await settle(300);
+          await js('fixture.set({items:fixture.turns(1,12),opening:false});');await settle(400);
+          out.dLoaded={...await js('return fixture.measure();'),rowTop:await js('return fixture.top('+JSON.stringify(out.dLeft.row.id)+');')};
+          await new Promise(resolve=>process.stdout.write('RESULT:'+JSON.stringify(out),resolve));app.quit();
+        }catch(error){process.stderr.write(String(error.stack||error));app.exit(1)}
+      });
+    `);
+    const output = await new Promise<string>((resolveRun, reject) => {
+      const child = spawn(electron, [join(directory, "main.cjs")], { cwd: repo, env: {
+        ...process.env, ELECTRON_RUN_AS_NODE: "", CHAT_PLACE_PROFILE: join(directory, "profile"),
+        CHAT_PLACE_HTML: join(directory, "index.html"),
+      }, stdio: ["ignore", "pipe", "pipe"] });
+      let stdout = "", stderr = "";
+      const timeout = setTimeout(() => child.kill("SIGKILL"), 50_000);
+      child.stdout.on("data", chunk => { stdout += String(chunk); });
+      child.stderr.on("data", chunk => { stderr += String(chunk); });
+      child.on("error", error => { clearTimeout(timeout); reject(error); });
+      child.on("close", (code, signal) => { clearTimeout(timeout); code === 0 ? resolveRun(stdout) : reject(new Error(`Chat place fixture exited ${code} (${signal}): ${stderr}`)); });
+    });
+    const marker = output.indexOf("RESULT:");
+    expect(marker).toBeGreaterThanOrEqual(0);
+    const out = JSON.parse(output.slice(marker + 7));
+    const context = JSON.stringify(out);
+    for (const step of Object.values(out) as { errors: string[] }[]) expect(step.errors, context).toEqual([]);
+    // Opened at the end; left well above it.
+    expect(out.aOpened.distance, context).toBeLessThan(2);
+    expect(out.aLeft.distance, context).toBeGreaterThan(300);
+    expect(out.aLeft.jump, context).toBe(true);
+    // Another chat opens at its end.
+    expect(out.bOpened.distance, context).toBeLessThan(2);
+    expect(out.bOpened.jump, context).toBe(false);
+    // Back: the same row at the same height with the latest button, and new text moves nothing.
+    for (const step of [out.aBack, out.aNewText, out.aAgain]) {
+      expect(Math.abs(step.rowTop - out.aLeft.row.top), context).toBeLessThanOrEqual(1);
+      expect(step.jump, context).toBe(true);
+    }
+    expect(Math.abs(out.aNewText.scrollTop - out.aBack.scrollTop), context).toBeLessThanOrEqual(0.5);
+    // A chat left at its end opens there and follows new text.
+    expect(out.bBack.distance, context).toBeLessThan(2);
+    expect(out.bBack.jump, context).toBe(false);
+    expect(out.bFollows.distance, context).toBeLessThan(2);
+    expect(out.bFollows.jump, context).toBe(false);
+    // A send after coming back: the message 24 px under the top, as before.
+    expect(Math.abs(out.aSent.messageTop - 24), context).toBeLessThanOrEqual(1);
+    // A link to a message wins over the kept place; the latest button goes to the end.
+    expect(out.cBack.jump, context).toBe(true);
+    expect(out.cLink.rowTop, context).toBeGreaterThanOrEqual(-1);
+    expect(out.cLink.rowTop, context).toBeLessThanOrEqual(48);
+    expect(out.cLatest.distance, context).toBeLessThan(2);
+    expect(out.cLatest.jump, context).toBe(false);
+    // Past 100 items, and after loading, the row lands where it was.
+    expect(out.longLeft.longHistory, context).toBe(true);
+    expect(Math.abs(out.longBack.rowTop - out.longLeft.row.top), context).toBeLessThanOrEqual(1);
+    expect(out.longBack.jump, context).toBe(true);
+    expect(Math.abs(out.dLoaded.rowTop - out.dLeft.row.top), context).toBeLessThanOrEqual(1);
+    expect(out.dLoaded.jump, context).toBe(true);
+  } finally {
+    await rm(directory, { recursive: true, force: true });
+  }
+}, 90_000);
diff --git a/tests/chat-place.test.ts b/tests/chat-place.test.ts
new file mode 100644
index 0000000..ec78254
--- /dev/null
+++ b/tests/chat-place.test.ts
@@ -0,0 +1,90 @@
+/**
+ * Where each chat was left (src/renderer/src/components/chatPlace.ts): the
+ * place kept as the person scrolls and what opening the chat again does with
+ * it. The real transcript doing it is tests/chat-place-behavior.test.ts.
+ */
+import { beforeEach, describe, expect, it } from "vitest";
+
+import {
+  AT_END_DISTANCE,
+  chatPlaceOf,
+  firstRowOnScreen,
+  forgetChatPlaces,
+  placeFrom,
+  rememberChatPlace,
+  restorePlace,
+  type ChatPlace,
+  type PlaceRow,
+} from "../src/renderer/src/components/chatPlace.js";
+
+const view = (scrollTop: number, scrollHeight = 5000, clientHeight = 600) => ({ scrollTop, scrollHeight, clientHeight });
+const rows: PlaceRow[] = [
+  { id: "user-1", top: -900, bottom: -700 },
+  { id: "answer-1", top: -700, bottom: -40 },
+  { id: "user-2", top: -40, bottom: 60 },
+  { id: "answer-2", top: 60, bottom: 900 },
+];
+const above: ChatPlace = { atEnd: false, anchorId: "user-2", offset: -40, scrollTop: 2000 };
+
+beforeEach(() => forgetChatPlaces());
+
+describe("keeping a chat's place", () => {
+  it("keeps the first row still on screen and where its top sat", () => {
+    expect(firstRowOnScreen(rows)?.id).toBe("user-2");
+    expect(placeFrom(view(2000), false, rows)).toEqual(above);
+  });
+
+  it("stops at the first row on screen instead of measuring the rest", () => {
+    const measured: string[] = [];
+    function* lazy(): Generator<PlaceRow> {
+      for (const row of rows) { measured.push(row.id); yield row; }
+    }
+    placeFrom(view(2000), false, lazy());
+    expect(measured).toEqual(["user-1", "answer-1", "user-2"]);
+  });
+
+  it("keeps a chat that follows new text, or sits near its end, as at its end", () => {
+    expect(placeFrom(view(2000), true, rows)).toEqual({ atEnd: true });
+    expect(placeFrom(view(5000 - 600 - (AT_END_DISTANCE - 1)), false, rows)).toEqual({ atEnd: true });
+    expect(placeFrom(view(5000 - 600 - AT_END_DISTANCE), false, rows).atEnd).toBe(false);
+  });
+
+  it("keeps the offset alone when no row is on screen", () => {
+    expect(placeFrom(view(300), false, [])).toEqual({ atEnd: false, anchorId: null, offset: 0, scrollTop: 300 });
+  });
+
+  it("keeps one place per chat, the newest", () => {
+    rememberChatPlace("chat-a", above);
+    rememberChatPlace("chat-b", { atEnd: true });
+    rememberChatPlace("chat-a", { ...above, scrollTop: 1200 });
+    expect(chatPlaceOf("chat-a")).toEqual({ ...above, scrollTop: 1200 });
+    expect(chatPlaceOf("chat-b")).toEqual({ atEnd: true });
+    expect(chatPlaceOf("chat-c")).toBeUndefined();
+  });
+});
+
+describe("opening a chat again", () => {
+  it("puts the kept row back at the same height, whatever moved above or after it", () => {
+    // Opened elsewhere in a longer chat: the row is 2960 px under the top of the view.
+    expect(restorePlace(above, view(6400, 12000), 2960, false)).toEqual({ kind: "scroll", scrollTop: 6400 + 2960 + 40, exact: true });
+    // Already there: nothing moves.
+    expect(restorePlace(above, view(2000), -40, false)).toEqual({ kind: "scroll", scrollTop: 2000, exact: true });
+  });
+
+  it("opens a chat left at its end, or with no place, at its end", () => {
+    expect(restorePlace({ atEnd: true }, view(0), null, false)).toEqual({ kind: "end" });
+  });
+
+  it("waits for the row while the chat is still loading", () => {
+    expect(restorePlace(above, view(0, 600), null, true)).toEqual({ kind: "wait" });
+  });
+
+  it("falls back to the same distance from the top when the row is gone", () => {
+    expect(restorePlace(above, view(4400), null, false)).toEqual({ kind: "scroll", scrollTop: 2000, exact: false });
+  });
+
+  it("opens at the end when what is left of the chat ends before the place", () => {
+    expect(restorePlace(above, view(1000, 1600), null, false)).toEqual({ kind: "end" });
+    expect(restorePlace(above, view(0, 700), 100, false)).toEqual({ kind: "end" });
+  });
+});
-- 
2.43.0

```
