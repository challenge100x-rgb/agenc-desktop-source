# Option to show the time of every message: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/29
Task: DXDuEgHQsM5Pv4N7tPtssYogUEpW9AqrL9JwLiCZVL2L ("Option to show the time of every message")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/message-times (commit c9a9c13464fd07011c3e2047028f0a39d3e49aae, on main 68ece88)

## Summary

1. Settings > Appearance has a new "Show message times" switch, off by default, saved under `agenc-desktop:show-message-times` and found by Settings search.
2. When it is on, every message you send gets the same time line the chat shows today above its first message, in today's format.
3. Each time comes from that message's own turn, so chats loaded in parts and a running turn stay correct; with it off, the chat draws exactly what it drew before.

## Acceptance points

- Off by default, and off looks exactly as today: the setting reads `"1"` only; a test checks the transcript markup with the option off is identical to the markup without it, and existing tests pass unchanged.
- On, one time line per sent message in today's format: each user message gets the existing `TurnTime` element (`<time class="tl-turn-time">`), so the label format is unchanged.
- Times stay correct in long chats loaded in parts and while a turn runs: `turnTimes` takes the time from each message's own turn start, never its position; earlier parts (HistorySegment) get the option too. Tests check a chat split into two parts gives the same times as the whole chat, and a running turn keeps its send time, then its reported start.
- Saved and found by Settings search: load/save tests; searches for "message times", "show message times" and "timestamps" rank the row first; `settings-search-index` confirms the row is drawn.

## Checks

- `tsc --noEmit` for tsconfig.web.json and tsconfig.node.json: pass.
- `vitest run --project files` on the 48 test files that touch the changed files: 601 passed, 0 failed. New: `tests/message-times.test.ts` (11 tests).
- Window tests `settings-selectors-behavior` and `settings-search-behavior`: pass.
- Only `src/renderer` and `tests/` change.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From c9a9c13464fd07011c3e2047028f0a39d3e49aae Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 14:50:13 +0000
Subject: [PATCH] Add Show message times to Settings > Appearance

The chat look dates a sent message only when it starts the chat or comes
after a 30 minute pause. With Show message times on, every sent message
gets the same time line, each from its own turn's time, so chats loaded in
parts and a running turn stay dated correctly. Off by default; off draws
exactly what it drew before. Saved under agenc-desktop:show-message-times
and listed in Settings search.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/App.tsx                      |   6 +-
 src/renderer/src/components/AgentChatPane.tsx |   6 +-
 .../src/components/HistorySegment.tsx         |   6 +-
 src/renderer/src/components/SessionView.tsx   |   6 +-
 src/renderer/src/components/SettingsView.tsx  |   5 +
 src/renderer/src/components/Transcript.tsx    |  12 +-
 .../src/components/timeline/TurnTime.tsx      |  12 +-
 src/renderer/src/settings.ts                  |   5 +
 tests/message-times.test.ts                   | 169 ++++++++++++++++++
 9 files changed, 214 insertions(+), 13 deletions(-)
 create mode 100644 tests/message-times.test.ts

diff --git a/src/renderer/src/App.tsx b/src/renderer/src/App.tsx
index 74a3d2b..1d5ef56 100644
--- a/src/renderer/src/App.tsx
+++ b/src/renderer/src/App.tsx
@@ -6254,6 +6254,7 @@ export function App({
               {...(timelineEnabled() ? { askActions: { permission: respondPermission, question: respondElicitation } } : {})}
               linkPreviews={settings.linkPreviews && linkPreviewsReady}
               showCostInGoals={settings.showCostInGoals}
+              showMessageTimes={settings.showMessageTimes}
               headerHost={usesIntegratedTopbar ? sessionHeaderHost : undefined}
               onOpenModelPicker={timelineEnabled() ? openGlobalModelPicker : () => setGlobalPicker(true)}
               {...(timelineEnabled() ? { onReloadChat: (id: string) => { void hydrateSessionRef.current?.(id, true); } } : {})}
@@ -6284,6 +6285,7 @@ export function App({
               {...(timelineEnabled() ? { askActions: { permission: respondPermission, question: respondElicitation } } : {})}
               linkPreviews={settings.linkPreviews && linkPreviewsReady}
               showCostInGoals={settings.showCostInGoals}
+              showMessageTimes={settings.showMessageTimes}
               headerHost={null}
               session={{ sessionId: localModelChat.id }}
               items={localModelChat.items}
@@ -6416,6 +6418,7 @@ export function App({
               {...(timelineEnabled() ? { askActions: { permission: respondPermission, question: respondElicitation } } : {})}
               linkPreviews={settings.linkPreviews && linkPreviewsReady}
               showCostInGoals={settings.showCostInGoals}
+              showMessageTimes={settings.showMessageTimes}
               headerHost={usesIntegratedTopbar ? sessionHeaderHost : undefined}
               readOnly={!!sessionMeta[activeSession.sessionId]?.routineId}
               {...(state.sessions[activeSession.sessionId]?.notContinuable === true
@@ -6672,7 +6675,8 @@ export function App({
           return session ? <AgentChatPane key={id} session={session} items={transcriptForSession(state, id)}
             running={sessionIsBusy(state, id)} open={() => visitSession(session)}
             close={() => setGroupChats(current => current.filter(chat => chat !== id))}
-            askActions={{ permission: respondPermission, question: respondElicitation }} /> : null;
+            askActions={{ permission: respondPermission, question: respondElicitation }}
+            showMessageTimes={settings.showMessageTimes} /> : null;
         })}
         {sessionContextMode === "docked" && sessionContextPanel !== null && (
           <section className="session-context-dock">
diff --git a/src/renderer/src/components/AgentChatPane.tsx b/src/renderer/src/components/AgentChatPane.tsx
index 29b4352..70f95f5 100644
--- a/src/renderer/src/components/AgentChatPane.tsx
+++ b/src/renderer/src/components/AgentChatPane.tsx
@@ -7,9 +7,9 @@ import { timelineStepTitle } from "./TimelineWork.js";
 import { useAskHistory, type AskActions } from "./timeline/askHistory.js";
 import { Transcript } from "./Transcript.js";
 
-export function AgentChatPane({ session, items, running, open, close, askActions }: {
+export function AgentChatPane({ session, items, running, open, close, askActions, showMessageTimes = false }: {
   session: SessionInfo; items: readonly TranscriptItem[]; running: boolean;
-  open: () => void; close: () => void; askActions: AskActions;
+  open: () => void; close: () => void; askActions: AskActions; showMessageTimes?: boolean;
 }) {
   const agent = session.outsideAgent ?? "agenc";
   const label = agent === "agenc" ? "AgenC" : agentLabel(agent);
@@ -22,7 +22,7 @@ export function AgentChatPane({ session, items, running, open, close, askActions
       <button className="btn-secondary" onClick={close} aria-label={`Close ${label} pane`}>×</button>
     </header>
     <Transcript items={outside?.items.length ? outside.items : items} sessionKey={session.sessionId} streaming={running}
-      timeline timelineExtras={extras} asks={asks} askActions={askActions}
+      timeline timelineExtras={extras} asks={asks} askActions={askActions} showMessageTimes={showMessageTimes}
       {...(session.cwd ? { cwd: session.cwd } : {})} {...(outside?.turns.length ? { timelineTurns: outside.turns } : {})} />
   </section>;
 }
diff --git a/src/renderer/src/components/HistorySegment.tsx b/src/renderer/src/components/HistorySegment.tsx
index 4ebe77c..9d864e5 100644
--- a/src/renderer/src/components/HistorySegment.tsx
+++ b/src/renderer/src/components/HistorySegment.tsx
@@ -8,7 +8,9 @@ import { timelineStepTitle } from "./TimelineWork.js";
 import { Transcript } from "./Transcript.js";
 
 /** Render the archived engine's own rows with its own session identity. */
-export function HistorySegment({ segment, linkPreviews }: { segment: ChatSegment; linkPreviews: boolean }) {
+export function HistorySegment({ segment, linkPreviews, showMessageTimes = false }: {
+  segment: ChatSegment; linkPreviews: boolean; showMessageTimes?: boolean;
+}) {
   const data = useMemo(() => {
     const { snapshot, outsideTurns } = segment;
     if (outsideTurns?.length) {
@@ -24,5 +26,5 @@ export function HistorySegment({ segment, linkPreviews }: { segment: ChatSegment
     return { items: materializeTranscript(loaded), ...(extras ? { timelineExtras: extras } : {}) };
   }, [segment]);
   return <div className="previous-chat-segment"><Transcript {...data} sessionKey={segment.snapshot.sessionId}
-    streaming={false} timeline linkPreviews={linkPreviews} /></div>;
+    streaming={false} timeline linkPreviews={linkPreviews} showMessageTimes={showMessageTimes} /></div>;
 }
diff --git a/src/renderer/src/components/SessionView.tsx b/src/renderer/src/components/SessionView.tsx
index 4305d92..460d9f0 100644
--- a/src/renderer/src/components/SessionView.tsx
+++ b/src/renderer/src/components/SessionView.tsx
@@ -94,6 +94,7 @@ export function SessionView({
   running,
   linkPreviews = true,
   showCostInGoals = false,
+  showMessageTimes = false,
   snapshotTruncated = false,
   activeWork,
   onOpenModelPicker,
@@ -184,6 +185,8 @@ export function SessionView({
   readonly running: boolean;
   readonly linkPreviews?: boolean;
   readonly showCostInGoals?: boolean;
+  /** Settings > Appearance: a time line over every sent message (the chat look). */
+  readonly showMessageTimes?: boolean;
   readonly snapshotTruncated?: boolean;
   /** The work the session is on, so a card from earlier work stops pulsing. */
   readonly activeWork?: { readonly turnId?: string; readonly operationId?: string };
@@ -707,7 +710,7 @@ export function SessionView({
               ? { label: "Back to chat", run: () => window.agenc.outsideChatBack(session.sessionId) }
               : { label: "Sign in", run: turnId => window.agenc.outsideChatOpenCli(session.sessionId, turnId) } } : {})}
         opening={opening || loadingHistory}
-        history={segments?.map(segment => <HistorySegment key={segment.snapshot.sessionId} segment={segment} linkPreviews={linkPreviews} />)}
+        history={segments?.map(segment => <HistorySegment key={segment.snapshot.sessionId} segment={segment} linkPreviews={linkPreviews} showMessageTimes={showMessageTimes} />)}
         {...(timelineOn && !opening && !running && !loadingHistory && !items.length && !segments?.some(s => s.snapshot.entries.length) ? { emptyLabel:
           historyError === session.sessionId ? "Earlier messages unavailable" :
           [session.outsideAgent ? agentLabel(session.outsideAgent) : "AgenC",
@@ -721,6 +724,7 @@ export function SessionView({
         {...(!readOnly ? { onContinue: () => continueInterruptedTurn(onContinue) } : {})}
         linkPreviews={linkPreviews}
         showCostInGoals={showCostInGoals}
+        showMessageTimes={showMessageTimes}
         {...(!readOnly && onContinueGoal !== undefined ? { onContinueGoal } : {})}
         {...(!(readOnly && running) && !session.outsideChat?.signingIn ? { onRetry: (item) => {
           const original = outsideView && item.clientMessageId ? projectionItems.find(entry => entry.kind === "user" && entry.clientMessageId === item.clientMessageId) : undefined;
diff --git a/src/renderer/src/components/SettingsView.tsx b/src/renderer/src/components/SettingsView.tsx
index 18a8e90..aa0bbaf 100644
--- a/src/renderer/src/components/SettingsView.tsx
+++ b/src/renderer/src/components/SettingsView.tsx
@@ -232,6 +232,7 @@ const SUBAGENT_ROWS = settingRows("providers", {
 const APPEARANCE_ROWS = settingRows("appearance", {
   theme: { name: "App theme", desc: "Choose light, dark, or follow the system theme.", also: ["dark mode", "light mode", "night", "color scheme"] },
   goalCost: { name: "Show cost in Goals", desc: "Show dollar amounts and estimated costs in Goal views.", also: ["price", "money"] },
+  messageTimes: { name: "Show message times", desc: "Show the time above every message you send, not only the first and after a 30-minute pause.", also: ["timestamps", "clock", "date", "sent"] },
   caret: { name: "Writing cursor", desc: "Choose the cursor used in chat.", also: ["caret"] },
   uiSize: { name: "UI size", desc: "Scales the whole interface (14 px = 100%).", also: ["zoom", "scale", "font size", "text size"] },
   glass: { name: "Glass surfaces", desc: "Frosted translucent panels over the ambient backdrop. Turn off for the flat theme.", also: ["transparency", "blur"] },
@@ -1712,6 +1713,10 @@ export function SettingsView({
                     <Switch label="Show cost in Goals" checked={settings.showCostInGoals}
                       onChange={(value) => set("showCostInGoals", value)} />
                   </Row>
+                  <Row setting={APPEARANCE_ROWS.messageTimes}>
+                    <Switch label="Show message times" checked={settings.showMessageTimes}
+                      onChange={(value) => set("showMessageTimes", value)} />
+                  </Row>
                   <Row setting={APPEARANCE_ROWS.caret}>
                     <Select
                       ariaLabel="Writing cursor"
diff --git a/src/renderer/src/components/Transcript.tsx b/src/renderer/src/components/Transcript.tsx
index d23b646..2d89c15 100644
--- a/src/renderer/src/components/Transcript.tsx
+++ b/src/renderer/src/components/Transcript.tsx
@@ -1916,6 +1916,7 @@ export function Transcript({
   onContinueGoal,
   linkPreviews = true,
   showCostInGoals = false,
+  showMessageTimes = false,
   snapshotTruncated = false,
   timeline = false,
   timelineExtras,
@@ -1953,6 +1954,8 @@ export function Transcript({
   readonly cwd?: string;
   readonly linkPreviews?: boolean;
   readonly showCostInGoals?: boolean;
+  /** Timeline: a time line over every message the person sent (Settings > Appearance), not only the first and after a pause. */
+  readonly showMessageTimes?: boolean;
   readonly snapshotTruncated?: boolean;
   /**
    * Timeline basics (AGENC_DESKTOP_TIMELINE=1): a cleanly ended turn's work
@@ -2297,9 +2300,14 @@ export function Transcript({
       into.set(place.id, [...into.get(place.id) ?? [], <Fragment key={`market-${at ?? ""}`}>{cards}</Fragment>]);
     }
   }
-  // Timeline: a time line over the chat's first message and after a long pause.
+  // Timeline: a time line over the chat's first message and after a long pause,
+  // or over every message with Show message times on.
   const times = plan !== null
-    ? turnTimes(plan.turns, { live: streaming ? turnStartedAt : undefined, continued: Array.isArray(history) ? history.length > 0 : Boolean(history) })
+    ? turnTimes(plan.turns, {
+        live: streaming ? turnStartedAt : undefined,
+        continued: Array.isArray(history) ? history.length > 0 : Boolean(history),
+        every: showMessageTimes,
+      })
     : undefined;
   const turnPictures = new Map<string, TurnPicturePaths>();
   const groupedTools = new Set<string>();
diff --git a/src/renderer/src/components/timeline/TurnTime.tsx b/src/renderer/src/components/timeline/TurnTime.tsx
index 8738a6f..e639582 100644
--- a/src/renderer/src/components/timeline/TurnTime.tsx
+++ b/src/renderer/src/components/timeline/TurnTime.tsx
@@ -1,7 +1,9 @@
 /**
  * The chat look (timeline switch): a quiet centred line with the time above a
  * person's message that starts the chat, or that comes 30 minutes or more
- * after the turn before it ended. Only times the app was told; never a guess.
+ * after the turn before it ended. With Show message times on (Settings >
+ * Appearance), every message the person sent gets one. Only times the app
+ * was told; never a guess.
  */
 import type { ReactNode } from "react";
 
@@ -33,11 +35,13 @@ export function turnTimeLabel(at: number, now: number = Date.now()): string {
  * A message's time is when its turn started; `live` is when the person sent
  * the running turn's message, for the moment before the turn reports its
  * start. `continued`: earlier segments of the chat sit above, so the first
- * message here is not the first of the chat.
+ * message here is not the first of the chat. `every`: each message gets its
+ * own turn's time, wherever it sits, so a chat loaded in parts dates every
+ * part the same way.
  */
 export function turnTimes(
   turns: readonly ChatTurn[],
-  options: { readonly live?: number | undefined; readonly continued?: boolean } = {},
+  options: { readonly live?: number | undefined; readonly continued?: boolean; readonly every?: boolean } = {},
 ): ReadonlyMap<string, number> {
   const times = new Map<string, number>();
   let first = options.continued !== true;
@@ -46,7 +50,7 @@ export function turnTimes(
     if (turn.user !== undefined) {
       const at = turn.startedAt ?? (turn.running && index === turns.length - 1 ? options.live : undefined);
       if (at !== undefined && Number.isFinite(at) && at > 0 &&
-        (first || (previousEnd !== undefined && at - previousEnd >= TURN_TIME_PAUSE))) {
+        (options.every === true || first || (previousEnd !== undefined && at - previousEnd >= TURN_TIME_PAUSE))) {
         times.set(turn.user.id, at);
       }
       first = false;
diff --git a/src/renderer/src/settings.ts b/src/renderer/src/settings.ts
index 903626e..1f53960 100644
--- a/src/renderer/src/settings.ts
+++ b/src/renderer/src/settings.ts
@@ -67,6 +67,8 @@ export interface AppSettings {
   readonly linkPreviews: boolean;
   /** Opt-in dollar amounts in Goal views; absent keys migrate existing users to off. */
   readonly showCostInGoals: boolean;
+  /** The chat look: a time line over every sent message, not only the first and after a pause. Off by default. */
+  readonly showMessageTimes: boolean;
   /** Electron accelerator for the New Session menu action. */
   readonly modifiedSend: boolean;
   readonly shortcutNewSession: string;
@@ -159,6 +161,7 @@ const KEYS = {
   // "1" was the old default and not a choice.
   linkPreviews: "agenc-desktop:link-previews-on",
   showCostInGoals: "agenc-desktop:show-cost-in-goals",
+  showMessageTimes: "agenc-desktop:show-message-times",
   modifiedSend: "agenc-desktop:modified-send",
   shortcutNewSession: "agenc-desktop:shortcut-new-session",
   shortcutReconnect: "agenc-desktop:shortcut-reconnect",
@@ -271,6 +274,7 @@ export function loadSettings(): AppSettings {
     notifications: read(KEYS.notifications) !== "0",
     linkPreviews: read(KEYS.linkPreviews) === "1",
     showCostInGoals: read(KEYS.showCostInGoals) === "1",
+    showMessageTimes: read(KEYS.showMessageTimes) === "1",
     modifiedSend: read(KEYS.modifiedSend) === "1",
     shortcutNewSession:
       read(KEYS.shortcutNewSession) ?? DEFAULT_SHORTCUT_NEW_SESSION,
@@ -344,6 +348,7 @@ export function saveSettings(settings: AppSettings): boolean {
     write(KEYS.notifications, settings.notifications ? "1" : "0"),
     write(KEYS.linkPreviews, settings.linkPreviews ? "1" : "0"),
     write(KEYS.showCostInGoals, settings.showCostInGoals ? "1" : "0"),
+    write(KEYS.showMessageTimes, settings.showMessageTimes ? "1" : "0"),
     write(KEYS.modifiedSend, settings.modifiedSend ? "1" : "0"),
     write(KEYS.shortcutNewSession, settings.shortcutNewSession),
     write(KEYS.shortcutReconnect, settings.shortcutReconnect),
diff --git a/tests/message-times.test.ts b/tests/message-times.test.ts
new file mode 100644
index 0000000..6804d3d
--- /dev/null
+++ b/tests/message-times.test.ts
@@ -0,0 +1,169 @@
+// Show message times (Settings > Appearance): off, the chat look dates the
+// first message and any after a 30 minute pause, as before; on, every sent
+// message gets the same time line, from its own turn's time.
+import { createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { beforeEach, describe, expect, it, vi } from "vitest";
+
+import type { WireChatTurn } from "../src/shared/chatTurn.js";
+import type { ChatTurn } from "../src/renderer/src/turnModel.js";
+
+const stored = new Map<string, string>();
+const storage = {
+  getItem: (key: string) => stored.get(key) ?? null,
+  setItem: (key: string, value: string) => { stored.set(key, value); },
+  removeItem: (key: string) => { stored.delete(key); },
+};
+// Any bridge method a component asks for during a render answers nothing.
+const agenc = new Proxy({ platform: "darwin", timeline: true, whisper: {}, gitWorkflowGet: async () => null } as Record<string, unknown>, {
+  get: (target, name: string) => (name in target ? target[name] : async () => undefined),
+});
+vi.stubGlobal("window", {
+  agenc,
+  location: { search: "" },
+  localStorage: storage,
+  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
+});
+vi.stubGlobal("localStorage", storage);
+
+const { Transcript } = await import("../src/renderer/src/components/Transcript.js");
+const { TURN_TIME_PAUSE, turnTimes } = await import("../src/renderer/src/components/timeline/TurnTime.js");
+const { timelineStepTitle } = await import("../src/renderer/src/components/TimelineWork.js");
+const { outsideTurnView } = await import("../src/renderer/src/outsideTurns.js");
+const { loadSettings, saveSettings } = await import("../src/renderer/src/settings.js");
+const { SECTIONS, SettingsView, settingsSearchEntries } = await import("../src/renderer/src/components/SettingsView.js");
+const { searchSettings } = await import("../src/renderer/src/settingsSearch.js");
+
+const at = (day: number, hour: number, minute: number): number => new Date(2026, 10, day, hour, minute).getTime();
+
+const turn = (id: string, startedAt: number | undefined, endedAt: number | undefined, extra: Partial<ChatTurn> = {}): ChatTurn => ({
+  id, source: "core", usage: { mark: "missing" }, parts: [], span: [], running: false, lastItemId: id,
+  user: { kind: "user", id: `user-${id}`, text: id },
+  ...(startedAt !== undefined ? { startedAt } : {}), ...(endedAt !== undefined ? { endedAt } : {}), ...extra,
+});
+
+// Four messages a few minutes apart, then one the next day.
+const chat = [
+  turn("a", at(17, 9, 5), at(17, 9, 6)),
+  turn("b", at(17, 9, 8), at(17, 9, 9)),
+  turn("c", at(17, 9, 20), at(17, 9, 21)),
+  turn("d", at(17, 9, 40), at(17, 9, 41)),
+  turn("e", at(18, 12, 17), at(18, 12, 18)),
+];
+
+describe("turnTimes with Show message times", () => {
+  it("off: the first message and the one after a pause, as before", () => {
+    expect([...turnTimes(chat)]).toEqual([["user-a", at(17, 9, 5)], ["user-e", at(18, 12, 17)]]);
+    expect([...turnTimes(chat, { every: false })]).toEqual([...turnTimes(chat)]);
+  });
+
+  it("on: every sent message, each with its own turn's time", () => {
+    expect([...turnTimes(chat, { every: true })]).toEqual(chat.map(entry => [entry.user!.id, entry.startedAt]));
+  });
+
+  it("on: a chat loaded in parts dates each part by its messages, not by where they sit", () => {
+    const whole = turnTimes(chat, { every: true });
+    const earlier = turnTimes(chat.slice(0, 2), { every: true });
+    const later = turnTimes(chat.slice(2), { every: true, continued: true });
+    expect(new Map([...earlier, ...later])).toEqual(whole);
+    // Off, the later part's first message is not the chat's first, and came 11 minutes after the turn before it.
+    expect([...turnTimes(chat.slice(2), { continued: true })]).toEqual([["user-e", at(18, 12, 17)]]);
+  });
+
+  it("on: the message being sent keeps its time while its turn runs, and the earlier ones keep theirs", () => {
+    const sending = turn("f", undefined, undefined, { running: true });
+    const live = at(18, 12, 20);
+    const running = turnTimes([...chat, sending], { every: true, live });
+    expect(running.get("user-f")).toBe(live);
+    for (const entry of chat) expect(running.get(entry.user!.id)).toBe(entry.startedAt);
+    // Once the turn reports its start, that is its time.
+    const started = turnTimes([...chat, { ...sending, startedAt: at(18, 12, 21) }], { every: true, live });
+    expect(started.get("user-f")).toBe(at(18, 12, 21));
+    // Right after the previous turn: on still gives it a line; off does not.
+    const soon = turn("g", at(18, 12, 18) + 60_000, undefined, { running: true });
+    expect(turnTimes([...chat, soon], { every: true }).has("user-g")).toBe(true);
+    expect(turnTimes([...chat, soon]).has("user-g")).toBe(false);
+    expect(turnTimes([...chat, turn("h", at(18, 12, 18) + TURN_TIME_PAUSE, undefined)]).has("user-h")).toBe(true);
+  });
+
+  it("on: still never guesses a time the app was not told", () => {
+    const times = turnTimes([turn("a", undefined, undefined), turn("b", at(17, 9, 8), undefined)], { every: true });
+    expect([...times]).toEqual([["user-b", at(17, 9, 8)]]);
+    // Not running: the live time is not this turn's.
+    expect(turnTimes([turn("a", undefined, undefined)], { every: true, live: at(17, 9, 9) }).size).toBe(0);
+  });
+});
+
+describe("the transcript with Show message times", () => {
+  const wire: WireChatTurn[] = ["c1", "c2", "c3"].map((id, index) => ({
+    id: `t-${id}`, source: "outside", agent: { kind: "claude-code" }, startedAt: at(17, 9, 5 + index * 4), endedAt: at(17, 9, 6 + index * 4),
+    end: { state: "done" }, usage: { mark: "missing" }, parts: [
+      { id: `user-${id}`, type: "message", role: "user", text: `Message ${id}`, final: true },
+      { id: `a-${id}`, type: "message", role: "agent", text: "Done.", final: true }],
+  }));
+  const view = outsideTurnView(wire, false, timelineStepTitle);
+  const props = { items: view.items, streaming: false, sessionKey: "s1", cwd: "/w", turnStartedAt: 0, timeline: true, timelineTurns: view.turns };
+
+  it("off draws exactly what it drew before", () => {
+    const before = renderToStaticMarkup(createElement(Transcript, props));
+    expect(renderToStaticMarkup(createElement(Transcript, { ...props, showMessageTimes: false }))).toBe(before);
+    expect(before.match(/class="tl-turn-time"/g)).toHaveLength(1);
+  });
+
+  it("on draws one time line right above each sent message, in the same format", () => {
+    const on = renderToStaticMarkup(createElement(Transcript, { ...props, showMessageTimes: true }));
+    expect(on.match(/class="tl-turn-time"/g)).toHaveLength(3);
+    wire.forEach((entry, index) => {
+      const message = on.indexOf(`<div class="msg-user-wrap" data-item-id="user-c${index + 1}"`);
+      const line = on.lastIndexOf('<time class="tl-turn-time"', message);
+      expect(on.slice(line, message)).toMatch(new RegExp(`^<time class="tl-turn-time" dateTime="${new Date(entry.startedAt!).toISOString()}">[^<]+</time>$`));
+    });
+  });
+
+  it("on, below earlier parts of the chat, still dates every message", () => {
+    const history = createElement("div", { key: "earlier", className: "previous-chat-segment" });
+    const off = renderToStaticMarkup(createElement(Transcript, { ...props, history: [history] }));
+    expect(off).not.toContain("tl-turn-time");
+    const on = renderToStaticMarkup(createElement(Transcript, { ...props, history: [history], showMessageTimes: true }));
+    expect(on.match(/class="tl-turn-time"/g)).toHaveLength(3);
+  });
+});
+
+describe("the Show message times setting", () => {
+  beforeEach(() => { stored.clear(); });
+
+  it("is off by default and saved under its own key", () => {
+    expect(loadSettings().showMessageTimes).toBe(false);
+    expect(saveSettings({ ...loadSettings(), showMessageTimes: true })).toBe(true);
+    expect(stored.get("agenc-desktop:show-message-times")).toBe("1");
+    expect(loadSettings().showMessageTimes).toBe(true);
+    expect(saveSettings({ ...loadSettings(), showMessageTimes: false })).toBe(true);
+    expect(stored.get("agenc-desktop:show-message-times")).toBe("0");
+    expect(loadSettings().showMessageTimes).toBe(false);
+  });
+
+  it("is found by Settings search", () => {
+    const index = settingsSearchEntries(SECTIONS);
+    for (const query of ["message times", "show message times", "timestamps"]) {
+      expect(searchSettings(index, query).map(entry => entry.key)[0], query).toBe("appearance.messageTimes");
+    }
+  });
+
+  it("is a switch in Appearance that shows the saved choice", () => {
+    const draw = (showMessageTimes: boolean): string => renderToStaticMarkup(createElement(SettingsView, {
+      initialSection: "appearance",
+      snapshot: { status: "connected", sessions: [], agents: [], providers: [], activeTurns: [], pendingPermissions: [], pendingElicitations: [] },
+      settings: { ...loadSettings(), showMessageTimes },
+      avatarChoice: { kind: "default", index: 0 },
+      onChangeSettings: () => {}, onChangeAvatar: () => {},
+      onReconnect: async () => {}, onReloadDaemon: async () => {}, projectCwd: "/fixture/project",
+      onOpenPlugins: () => {}, onBack: () => {},
+      openaiAuthMode: null, openaiAuthModeKnown: true, credentialGeneration: 0, openaiCredentialGeneration: 0,
+      onProviderCredentialChanged: () => {}, onOpenAiAuthRefresh: async () => {},
+    } as never));
+    const switchOf = (markup: string): string | undefined => markup.match(/<button[^>]*aria-label="Show message times"[^>]*>/)?.[0];
+    expect(switchOf(draw(false))).toContain('aria-checked="false"');
+    expect(switchOf(draw(true))).toContain('aria-checked="true"');
+    expect(draw(false)).toContain('data-setting="appearance.messageTimes"');
+  });
+});
-- 
2.43.0

```
