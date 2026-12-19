# Screen readers hear Copied after a copy: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/30
Task: 6QACMXWy8eeZrq72CRsBMv9BH8jHda9SSnump2rFuAGF ("Screen readers hear Copied after a copy")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/copy-announce (commit 660d29852277b3cbe1b1d7a2e5efc09139c26aee, on main 68ece88)

## Summary

1. One visually hidden live region (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) sits at the app root, outside the chat, and a small helper `announce()` / `announceCopy()` in `src/renderer/src/announce.tsx` puts a short message in it.
2. Every listed copy button (CodeBlock, TurnActions, Transcript response copy and selection menu, RichChart, DisplayAttachment, Market CopyButton) says "Copied" once per copy, or "Copy failed" when the clipboard write fails.
3. Nothing changes on screen, and the chat and Markdown markup stay exactly as they were.

## Acceptance points

- VoiceOver or Orca says Copied once per copy, or Copy failed: each button calls `announceCopy` once, which announces after the clipboard write resolves or rejects. The region empties for 100 ms before each message so a second "Copied" is read again (a one-frame gap can be lost in Chromium's batched accessibility updates); a newer message replaces one not yet read, and the text clears after 5 s silently.
- Nothing changes on screen: the region uses the existing `.visually-hidden` class; no visible markup, label or timing changed.
- Chat and Markdown markup stay as they are: the region is rendered beside the app (`App` returns `<AppView/>` plus `<Announcer/>`), not inside the transcript; no existing markup test was edited.

## Checks

- `tsc --noEmit` web and node: pass.
- New `tests/copy-announce.test.ts` (9 tests) and `tests/copy-announce-behavior.test.ts` (Electron): presses all 11 copy paths in real components; each says "Copied" exactly once, "Copy failed" once when the clipboard refuses, one region exists, outside the chat; the same button pressed again is announced again.
- 105 related test files: 1,423 tests pass; `display-attachments-behavior` and `rich-transcript-behavior` window tests pass.
- Not tried with a real screen reader; the tests check the live region's text and attributes in Chromium.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From 660d29852277b3cbe1b1d7a2e5efc09139c26aee Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 14:53:19 +0000
Subject: [PATCH] Say Copied to screen readers after a copy

Copy buttons turned into a check or said Copied on screen only. The app
now has one visually hidden live region (role="status", polite, atomic)
at the App root, outside the chat, and announce() puts a short message
in it. The region empties for 100 ms before each message, so a second
"Copied" is read again, and the message leaves after 5 s.

Every copy button in Markdown code blocks, the turn actions, the
response copy and selection menu, chart and table CSV and the Market
copy button now says "Copied" once when the write works, or
"Copy failed" once when the clipboard refuses it. Nothing changes on
screen, and chat and Markdown markup stay as they were.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/App.tsx                      |  15 ++-
 src/renderer/src/announce.tsx                 |  72 ++++++++++
 .../src/components/DisplayAttachment.tsx      |   3 +-
 src/renderer/src/components/Markdown.tsx      |  23 ++--
 src/renderer/src/components/RichChart.tsx     |   4 +-
 src/renderer/src/components/Transcript.tsx    |  10 +-
 src/renderer/src/components/market/parts.tsx  |   5 +-
 .../src/components/timeline/TurnActions.tsx   |   4 +-
 tests/copy-announce-behavior.test.ts          | 127 ++++++++++++++++++
 tests/copy-announce.test.ts                   | 120 +++++++++++++++++
 10 files changed, 362 insertions(+), 21 deletions(-)
 create mode 100644 src/renderer/src/announce.tsx
 create mode 100644 tests/copy-announce-behavior.test.ts
 create mode 100644 tests/copy-announce.test.ts

diff --git a/src/renderer/src/App.tsx b/src/renderer/src/App.tsx
index 74a3d2b..864b1ec 100644
--- a/src/renderer/src/App.tsx
+++ b/src/renderer/src/App.tsx
@@ -32,6 +32,7 @@ import {
 } from "react";
 import { Fragment } from "react";
 import { flushSync } from "react-dom";
+import { Announcer } from "./announce.js";
 import { executeDesktopUiCommand } from "./desktopControl.js";
 import { createRoutineOwnerReconciler, establishRoutineOwner, routineOwnedSessions, type RoutineOwnerRecord } from "./routineOwner.js";
 import { saveSessionMeta } from "./sessionMeta.js";
@@ -423,7 +424,19 @@ function stableRecord<T extends Readonly<Record<string, unknown>>>(ref: { curren
 /** The composer's words in a chat Core could not reopen (TranscriptSnapshot.notContinuable). */
 export const CHAT_NOT_CONTINUABLE = "this chat can't be continued here, start a new session to keep working";
 
-export function App({
+/**
+ * The app, and beside every view the one hidden live region for short
+ * messages such as "Copied" (announce.tsx). It sits outside the chat, so
+ * chat markup stays as it is, and stays mounted when the view changes.
+ */
+export function App(props: {
+  /** True only when setup finished in this launch. Gates the model choices. */
+  readonly justOnboarded?: boolean;
+} = {}): ReactNode {
+  return <><AppView {...props} /><Announcer /></>;
+}
+
+function AppView({
   justOnboarded = false,
 }: {
   /** True only when setup finished in this launch. Gates the model choices. */
diff --git a/src/renderer/src/announce.tsx b/src/renderer/src/announce.tsx
new file mode 100644
index 0000000..9024ce2
--- /dev/null
+++ b/src/renderer/src/announce.tsx
@@ -0,0 +1,72 @@
+/**
+ * Short messages for screen readers, such as "Copied" after a copy button.
+ * The app has one hidden live region for them, <Announcer /> at the App
+ * root, outside the chat, so chat and Markdown markup stay as they are.
+ * Anything calls announce(); the region reads the latest message.
+ */
+import { useSyncExternalStore, type ReactNode } from "react";
+
+/**
+ * How long the region stays empty before the message goes in. Screen
+ * readers read a live region when its text changes, so "Copied" after
+ * "Copied" says nothing. Emptying the region first makes each message a
+ * change. The gap is a timer, not the next frame: Chromium sends the
+ * accessibility tree in batches, and an empty state that lasts less than
+ * one batch never reaches VoiceOver or Orca.
+ */
+export const ANNOUNCE_GAP_MS = 100;
+/** Then the message leaves, so a person reading the page later does not find an old "Copied". Removal is not read. */
+export const ANNOUNCE_CLEAR_MS = 5_000;
+
+let message = "";
+let gap: ReturnType<typeof setTimeout> | undefined;
+let clear: ReturnType<typeof setTimeout> | undefined;
+const listeners = new Set<() => void>();
+
+function show(text: string): void {
+  if (text === message) return;
+  message = text;
+  for (const listener of listeners) listener();
+}
+
+/** Says a short message to screen readers, once. A newer message replaces one not yet read. */
+export function announce(text: string): void {
+  clearTimeout(gap);
+  clearTimeout(clear);
+  show("");
+  gap = setTimeout(() => {
+    show(text);
+    clear = setTimeout(() => show(""), ANNOUNCE_CLEAR_MS);
+  }, ANNOUNCE_GAP_MS);
+}
+
+/**
+ * Runs a clipboard write and says "Copied" or "Copy failed" when it ends.
+ * Resolves true when the write worked. Never rejects: the failure is said.
+ */
+export async function announceCopy(write: () => Promise<unknown>): Promise<boolean> {
+  try {
+    await write();
+  } catch {
+    announce("Copy failed");
+    return false;
+  }
+  announce("Copied");
+  return true;
+}
+
+export function subscribeAnnouncements(listener: () => void): () => void {
+  listeners.add(listener);
+  return () => { listeners.delete(listener); };
+}
+
+/** The region's text now. */
+export function announcement(): string {
+  return message;
+}
+
+/** The app's one hidden live region. Render it once, at the App root. */
+export function Announcer(): ReactNode {
+  const text = useSyncExternalStore(subscribeAnnouncements, announcement, announcement);
+  return <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{text}</div>;
+}
diff --git a/src/renderer/src/components/DisplayAttachment.tsx b/src/renderer/src/components/DisplayAttachment.tsx
index 1b9c7b0..8b897b9 100644
--- a/src/renderer/src/components/DisplayAttachment.tsx
+++ b/src/renderer/src/components/DisplayAttachment.tsx
@@ -6,6 +6,7 @@ import { displayTableCsv, parseDisplayChart, parseDisplayTable, type DisplayTabl
 import { formatChartNumber, type ChartFormat } from "../richChart.js";
 import { FinancialChart } from "./FinancialChart.js";
 import { RichChartData } from "./RichChart.js";
+import { announceCopy } from "../announce.js";
 
 const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
 const FILE_TYPES = ["application/octet-stream", "text/plain", "text/csv", "text/calendar", "application/pdf", "application/zip"];
@@ -146,7 +147,7 @@ export function formatDisplayCell(value: unknown, token?: string): string {
 function TableView({ table }: { table: DisplayTable }): JSX.Element {
   const [copied, setCopied] = useState(false);
   return <div className="display-table">
-    <div className="display-table-toolbar"><button type="button" onClick={() => void window.agenc.clipboardWrite(displayTableCsv(table)).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : "Copy CSV"}</button></div>
+    <div className="display-table-toolbar"><button type="button" onClick={() => void announceCopy(() => window.agenc.clipboardWrite(displayTableCsv(table))).then(ok => { if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 1500); } })}>{copied ? "Copied" : "Copy CSV"}</button></div>
     <div className="display-table-scroll" role="region" aria-label={`${table.title} table`} tabIndex={0}><table><caption>{table.title}</caption><thead><tr>{table.columns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}</tr></thead><tbody>{table.rows.map((row, index) => <tr key={index}>{table.columns.map(column => <td key={column.key}>{formatDisplayCell(ownValue(row, column.key), column.format)}</td>)}</tr>)}</tbody></table></div>
   </div>;
 }
diff --git a/src/renderer/src/components/Markdown.tsx b/src/renderer/src/components/Markdown.tsx
index b8b26bd..42f9697 100644
--- a/src/renderer/src/components/Markdown.tsx
+++ b/src/renderer/src/components/Markdown.tsx
@@ -22,6 +22,7 @@ import { RichChart } from "./RichChart.js";
 import { FinancialChart } from "./FinancialChart.js";
 import { RichDiagram } from "./RichDiagram.js";
 import { CopyIcon } from "./ActionIcons.js";
+import { announceCopy } from "../announce.js";
 import { compactRunOutput, runOutputLabel, runOutputText, runWaitingForInput, unsafeRunText } from "../../../shared/runCommand.js";
 
 const lowlight = createLowlight(common);
@@ -321,6 +322,14 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
   const header = useContext(TimelineAnswerContext) || runnable;
   const look = useProseLook();
   const copyLabel = copied ? "Copied" : "Copy";
+  // The mark changes on screen; announceCopy says it to screen readers, once, from the app's live region.
+  const copy = (): void => {
+    void announceCopy(() => navigator.clipboard.writeText(code)).then(ok => {
+      if (!ok) return;
+      setCopied(true);
+      window.setTimeout(() => setCopied(false), 1200);
+    });
+  };
   const unsafe = unsafeRunText(code);
   // Unknown availability (not reported yet, or an older bridge) leaves Run
   // enabled: the main process still refuses a missing shell with a clear error.
@@ -367,12 +376,7 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
                 updateRun({ ...result, text: "", running: true, startedAt });
               }).catch((error: unknown) => updateRun({ text: "", running: false, error: String(error), startedAt }));
             }}>Run</button></span>}
-          <button className="code-copy" {...(look ? { "aria-label": copyLabel, title: copyLabel } : {})} onClick={() => {
-            void navigator.clipboard.writeText(code).then(() => {
-              setCopied(true);
-              window.setTimeout(() => setCopied(false), 1200);
-            });
-          }}>{look ? copied ? <CopiedIcon /> : <CopyIcon /> : copied ? "copied" : "copy"}</button>
+          <button className="code-copy" {...(look ? { "aria-label": copyLabel, title: copyLabel } : {})} onClick={copy}>{look ? copied ? <CopiedIcon /> : <CopyIcon /> : copied ? "copied" : "copy"}</button>
         </div>
       </div>}
       <pre>
@@ -393,12 +397,7 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
       </pre>
       {!header && <div className="code-actions"><button
         className="code-copy"
-        onClick={() => {
-          void navigator.clipboard.writeText(code).then(() => {
-            setCopied(true);
-            window.setTimeout(() => setCopied(false), 1200);
-          });
-        }}
+        onClick={copy}
       >
         {copied ? "copied" : "copy"}
       </button>
diff --git a/src/renderer/src/components/RichChart.tsx b/src/renderer/src/components/RichChart.tsx
index af2edcb..9836ece 100644
--- a/src/renderer/src/components/RichChart.tsx
+++ b/src/renderer/src/components/RichChart.tsx
@@ -1,6 +1,7 @@
 import { useEffect, useId, useMemo, useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from "react";
 import { formatChartNumber, layoutRichChart, nearestMarksByPixel, parseRichChart, RICH_CHART_MAX_SOURCE, type ChartLayout, type ChartPoint, type RichChartSpec } from "../richChart";
 import { chartColor, chartStaticLayers, drawsEveryPoint } from "./richChartLayers";
+import { announceCopy } from "../announce";
 import "../chart-theme.css";
 import "./rich-chart.css";
 
@@ -83,7 +84,8 @@ function ChartPreview({ chart }: { chart: RichChartSpec }): JSX.Element {
   };
   const onKey = (e: KeyboardEvent<SVGSVGElement>) => { if (e.key === "Escape") { setIndex(null); return; } if (!xSlots.length) return; let next = index ?? 0; if (e.key === "ArrowRight" || e.key === "ArrowDown") next++; else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next--; else if (e.key === "Home") next = 0; else if (e.key === "End") next = xSlots.length - 1; else return; e.preventDefault(); setIndex(bound(next, 0, xSlots.length - 1)); };
   const toggle = (i: number) => setVisible(previous => previous.filter(Boolean).length === 1 && previous[i] ? previous : previous.map((v, j) => j === i ? !v : v));
-  const copy = async () => { try { const text = csv(chart); if (window.agenc) await window.agenc.clipboardWrite(text); else await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { setCopied(false); } };
+  // The button's words change on screen; announceCopy says "Copied" or "Copy failed" from the app's live region.
+  const copy = async () => { const ok = await announceCopy(async () => { const text = csv(chart); if (window.agenc) await window.agenc.clipboardWrite(text); else await navigator.clipboard.writeText(text); }); setCopied(ok); if (ok) window.setTimeout(() => setCopied(false), 1500); };
   const xText = hovered === null ? "" : chart.kind === "category" ? chart.categories[hovered]! : chart.kind === "pie" ? layout.pieSlices[hovered]?.label ?? "" : formatChartNumber(hovered, chart.xFormat, true);
   return <figure className="rich-chart" aria-labelledby={`${id}-caption`}>
     <header className="rich-chart-header"><div><figcaption id={`${id}-caption`} className="rich-chart-caption">{chart.title}</figcaption>{chart.subtitle && <p className="rich-chart-subtitle">{chart.subtitle}</p>}</div><div className="rich-chart-actions"><button type="button" aria-pressed={showData} onClick={() => setShowData(v => !v)}>Data</button><button type="button" onClick={copy}>{copied ? "Copied" : "Copy CSV"}</button></div></header>
diff --git a/src/renderer/src/components/Transcript.tsx b/src/renderer/src/components/Transcript.tsx
index d23b646..e61b5d6 100644
--- a/src/renderer/src/components/Transcript.tsx
+++ b/src/renderer/src/components/Transcript.tsx
@@ -47,6 +47,7 @@ import { GoalApply } from "./GoalApply.js";
 import { activateMessagePath, candidatePathsFromText, type ResolvedMessagePath } from "../filePathLinks.js";
 import { LinkCard, linkTargetKey } from "./LinkCard.js";
 import { DisplayAttachment } from "./DisplayAttachment.js";
+import { announceCopy } from "../announce.js";
 import {
   ChatPromptNavigationRail,
   PromptNavigationRail,
@@ -1339,7 +1340,8 @@ function CopyButton({ text }: { readonly text: string }): ReactNode {
         // activation-gated navigator API) never quietly rejects.
         setCopied(true);
         window.setTimeout(() => setCopied(false), 1200);
-        void window.agenc.clipboardWrite(text).catch(() => {});
+        // The tick is on screen only; screen readers hear "Copied" or "Copy failed" from the app's live region.
+        void announceCopy(() => window.agenc.clipboardWrite(text));
       }}
     >
       {copied ? (
@@ -1458,17 +1460,17 @@ function SelectionMenu({
   }[] = [
     {
       label: "Copy",
-      run: () => void window.agenc.clipboardWrite(menu.text).catch(() => {}),
+      run: () => void announceCopy(() => window.agenc.clipboardWrite(menu.text)),
     },
     {
       label: "Copy message",
       run: () =>
-        void window.agenc.clipboardWrite(menu.messagePlain).catch(() => {}),
+        void announceCopy(() => window.agenc.clipboardWrite(menu.messagePlain)),
     },
     {
       label: "Copy as Markdown",
       run: () =>
-        void window.agenc.clipboardWrite(menu.messageRaw).catch(() => {}),
+        void announceCopy(() => window.agenc.clipboardWrite(menu.messageRaw)),
     },
     ...(onAttach !== undefined
       ? [
diff --git a/src/renderer/src/components/market/parts.tsx b/src/renderer/src/components/market/parts.tsx
index c369b8a..2f19101 100644
--- a/src/renderer/src/components/market/parts.tsx
+++ b/src/renderer/src/components/market/parts.tsx
@@ -18,6 +18,7 @@ import { Select, type SelectOption } from "../Select.js";
 import { timelineEnabled } from "../../timeline.js";
 import { durationWords } from "./plainWords.js";
 import { offerUnpriced } from "./offerUnpriced.js";
+import { announceCopy } from "../../announce.js";
 import { IF_NEEDED_LABEL, POST_LIMIT_WORDS, requiredFileSettlementNote } from "./chatCardWords.js";
 import { CREATOR_RENT_LABEL, CREATOR_STAKE_LABEL, DEPOSIT_LABEL, FIRST_RECORD_LABEL } from "./approvalSplit.js";
 
@@ -263,7 +264,9 @@ export function CopyButton({ text, label = "Copy" }: { readonly text: string; re
       type="button"
       className="market-button"
       onClick={() => {
-        void window.agenc.clipboardWrite(text).then(() => {
+        // The words change on screen; announceCopy says "Copied" or "Copy failed" from the app's live region.
+        void announceCopy(() => window.agenc.clipboardWrite(text)).then((ok) => {
+          if (!ok) return;
           setCopied(true);
           if (timer.current !== null) clearTimeout(timer.current);
           timer.current = setTimeout(() => setCopied(false), 1_600);
diff --git a/src/renderer/src/components/timeline/TurnActions.tsx b/src/renderer/src/components/timeline/TurnActions.tsx
index 5ff47ea..7d82401 100644
--- a/src/renderer/src/components/timeline/TurnActions.tsx
+++ b/src/renderer/src/components/timeline/TurnActions.tsx
@@ -5,6 +5,7 @@
  * its usage. Where the rows sit and when they show is look/turn.css.
  */
 import { memo, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
+import { announceCopy } from "../../announce.js";
 
 function CopyGlyph(): ReactNode {
   return (
@@ -39,7 +40,8 @@ export function CopyAction({ text, label }: { readonly text: string; readonly la
         setCopied(true);
         window.clearTimeout(timer.current);
         timer.current = window.setTimeout(() => setCopied(false), 1200);
-        void window.agenc.clipboardWrite(text).catch(() => {});
+        // The check is on screen only; screen readers hear "Copied" or "Copy failed" from the app's live region.
+        void announceCopy(() => window.agenc.clipboardWrite(text));
       }}
     >
       {copied ? <CheckGlyph /> : <CopyGlyph />}
diff --git a/tests/copy-announce-behavior.test.ts b/tests/copy-announce-behavior.test.ts
new file mode 100644
index 0000000..7affddd
--- /dev/null
+++ b/tests/copy-announce-behavior.test.ts
@@ -0,0 +1,127 @@
+/**
+ * Every copy button says what happened to screen readers, once, through the
+ * app's one live region (announce.tsx): "Copied", or "Copy failed" when the
+ * clipboard write is refused. Pressed in the real components in Electron:
+ * code blocks (Markdown), turn actions, the response copy and selection menu
+ * (Transcript), chart and table CSV, and the Market copy button. The region
+ * is outside the chat, and the buttons look as they did.
+ */
+import { spawn } from "node:child_process";
+import { createRequire } from "node:module";
+import { mkdtemp, rm, writeFile } from "node:fs/promises";
+import { tmpdir } from "node:os";
+import { join, resolve } from "node:path";
+import { build } from "esbuild";
+import { expect, it } from "vitest";
+
+const repo = resolve(import.meta.dirname, "..");
+const electronPath = createRequire(import.meta.url)("electron") as string;
+const fence = "```";
+const chart = { version: 1, kind: "category", title: "Daily visitors", categories: ["Mon", "Tue"], series: [{ type: "bar", name: "Current", data: [1, 2] }] };
+const answer = `Here it is.\n\n${fence}js\nconsole.log("a")\n${fence}\n\n${fence}chart\n${JSON.stringify(chart)}\n${fence}`;
+const table = { kind: "table", title: "Sales", mimeType: "application/vnd.agenc.table+json", size: 90, id: "b".repeat(64), digest: "b".repeat(64),
+  data: { version: 1, title: "Sales", columns: [{ key: "name", label: "Name" }, { key: "value", label: "Value" }], rows: [{ name: "A", value: 1 }] } };
+
+/** The copy buttons, by how a person reaches them. A selection row opens the menu first. */
+const PATHS = [
+  "code block", "code block in an answer", "chart CSV", "table CSV", "response copy",
+  "selection Copy", "selection Copy message", "selection Copy as Markdown", "person copy", "answer copy", "market copy",
+];
+
+it("each copy button says Copied once, or Copy failed once, from one region outside the chat", async () => {
+  const dir = await mkdtemp(join(tmpdir(), "agenc-copy-announce-"));
+  try {
+    await build({ stdin: { contents: `
+      import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
+      import './src/renderer/styles.css';
+      import{Transcript}from'./src/renderer/src/components/Transcript.tsx';
+      import{Markdown,TimelineAnswerContext}from'./src/renderer/src/components/Markdown.tsx';
+      import{PersonActions,AnswerActions}from'./src/renderer/src/components/timeline/TurnActions.tsx';
+      import{CopyButton}from'./src/renderer/src/components/market/parts.tsx';
+      import{Announcer}from'./src/renderer/src/announce.tsx';
+      window.copied=[];window.refuse=false;
+      const write=async text=>{if(window.refuse)throw new Error('Write permission denied');window.copied.push(text)};
+      window.agenc={platform:'darwin',terminalAvailable:async()=>false,readLocalPageTitle:async()=>null,clipboardWrite:write,
+        displayArtifactRead:async()=>{throw new Error('not used')},displayArtifactAction:async()=>true};
+      // Code blocks use the renderer's own clipboard; a hidden test window has no focus to grant it.
+      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:write}});
+      const items=[{kind:'user',id:'u1',delivery:'committed',text:'Copy this for me'},{kind:'assistant',id:'a1',text:${JSON.stringify(answer)}},
+        {kind:'tool',id:'tool-1',requestId:'call-1',toolName:'Reports',state:'done',settled:true,displayAttachments:[${JSON.stringify(table)}]},
+        {kind:'turn-result',id:'r1',ok:true,text:'',durationMs:1200}];
+      flushSync(()=>createRoot(document.getElementById('root')).render(<>
+        <div className="app">
+          <Transcript items={items} streaming={false} sessionKey="copy-announce"/>
+          <div className="answer-look"><TimelineAnswerContext.Provider value={true}><Markdown text={${JSON.stringify(`${fence}sh\nls\n${fence}`)}}/></TimelineAnswerContext.Provider></div>
+          <PersonActions text="Sent words"/><AnswerActions copy="Answer words" latest/>
+          <CopyButton text="example.test"/>
+        </div>
+        <Announcer/>
+      </>));
+      const region=document.querySelector('#root > [role=status][aria-live=polite][aria-atomic=true]');
+      window.heard=[];
+      new MutationObserver(()=>window.heard.push(region.textContent)).observe(region,{childList:true,characterData:true,subtree:true});
+      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
+      const button=(selector,text)=>[...document.querySelectorAll(selector)].find(b=>text===undefined||b.textContent===text);
+      const select=async()=>{
+        const node=document.querySelector('.msg-user-text');const range=document.createRange();range.selectNodeContents(node);
+        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
+        node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));await wait(60);
+      };
+      const find={
+        'code block':()=>button('.transcript .code-copy'),
+        'code block in an answer':()=>button('.answer-look .code-header .code-copy'),
+        'chart CSV':()=>button('.rich-chart-actions button:last-child'),
+        'table CSV':()=>button('.display-table-toolbar button'),
+        'response copy':()=>button('.msg-done .msg-action'),
+        'person copy':()=>button('.tl-person-actions .tl-action'),
+        'answer copy':()=>button('.tl-answer-actions .tl-action'),
+        'market copy':()=>button('.market-button'),
+      };
+      window.press=async name=>{
+        // The selection menu closes 450 ms after a press.
+        await wait(500);
+        let target;
+        if(name.startsWith('selection ')){await select();target=button('.sel-menu-item',name.slice(10));}
+        else target=find[name]();
+        if(!target)return {missing:true};
+        window.heard=[];const copies=window.copied.length;
+        target.click();await wait(250);
+        return {heard:window.heard.filter(Boolean),emptiedFirst:window.heard[0]==='',copied:window.copied.length-copies};
+      };
+      window.place=()=>({regions:document.querySelectorAll('#root > [role=status]').length,
+        outsideChat:!region.closest('.transcript,.md,.app'),hidden:getComputedStyle(region).position==='absolute'&&region.getBoundingClientRect().width<=1});
+    `, sourcefile: "copy-announce-harness.jsx", loader: "jsx", resolveDir: repo }, bundle: true, outfile: join(dir, "renderer.js"), format: "iife",
+    platform: "browser", logLevel: "silent", loader: { ".woff2": "file", ".ttf": "file", ".png": "file", ".svg": "dataurl" } });
+    await writeFile(join(dir, "index.html"), '<!doctype html><html class="platform-mac"><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}.transcript{flex:1;min-height:0}</style></head><body><div id="root"></div><script src="renderer.js"></script></body></html>');
+    await writeFile(join(dir, "main.cjs"), String.raw`
+      const{app,BrowserWindow}=require('electron');const path=require('node:path');
+      app.setPath('userData',process.env.COPY_ANNOUNCE_PROFILE);
+      app.whenReady().then(async()=>{const win=new BrowserWindow({width:900,height:1100,show:false,webPreferences:{offscreen:true,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
+        const js=source=>win.webContents.executeJavaScript('(async()=>{'+source+'})()');
+        try{await win.loadFile(path.join(process.env.COPY_ANNOUNCE_DIR,'index.html'));await new Promise(resolve=>setTimeout(resolve,300));
+          const paths=JSON.parse(process.env.COPY_ANNOUNCE_PATHS);const worked={},refused={};
+          for(const name of paths)worked[name]=await js('return window.press('+JSON.stringify(name)+')');
+          const again=await js('return window.press("market copy")');
+          await js('window.refuse=true');
+          for(const name of paths)refused[name]=await js('return window.press('+JSON.stringify(name)+')');
+          process.stdout.write('COPY_ANNOUNCE:'+JSON.stringify({worked,again,refused,place:await js('return window.place()')})+'\n');app.quit();
+        }catch(error){console.error(error);app.exit(1)} });
+    `);
+    const stdout = await new Promise<string>((resolveOutput, reject) => {
+      const child = spawn(electronPath, [join(dir, "main.cjs")], { cwd: repo, env: { ...process.env, COPY_ANNOUNCE_PROFILE: join(dir, "profile"), COPY_ANNOUNCE_DIR: dir, COPY_ANNOUNCE_PATHS: JSON.stringify(PATHS) }, stdio: ["ignore", "pipe", "pipe"] });
+      let output = "", error = "";
+      const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`Copy announce UI timed out: ${error}`)); }, 70000);
+      child.stdout.on("data", chunk => { output += String(chunk); }); child.stderr.on("data", chunk => { error += String(chunk); });
+      child.on("error", e => { clearTimeout(timeout); reject(e); });
+      child.on("close", code => { clearTimeout(timeout); code === 0 ? resolveOutput(output) : reject(new Error(`Copy announce UI exited ${code}: ${error}`)); });
+    });
+    const result = JSON.parse(stdout.split("\n").find(line => line.startsWith("COPY_ANNOUNCE:"))!.slice(14));
+    for (const name of PATHS) {
+      expect({ name, ...result.worked[name] }).toMatchObject({ name, heard: ["Copied"], copied: 1 });
+      expect({ name, ...result.refused[name] }).toMatchObject({ name, heard: ["Copy failed"], copied: 0 });
+    }
+    // The same button again: the region empties first, so "Copied" is read a second time.
+    expect(result.again).toMatchObject({ heard: ["Copied"], emptiedFirst: true });
+    expect(result.place).toEqual({ regions: 1, outsideChat: true, hidden: true });
+  } finally { await rm(dir, { recursive: true, force: true }); }
+}, 80000);
diff --git a/tests/copy-announce.test.ts b/tests/copy-announce.test.ts
new file mode 100644
index 0000000..96bb9d0
--- /dev/null
+++ b/tests/copy-announce.test.ts
@@ -0,0 +1,120 @@
+/**
+ * The app's one live region for short messages (announce.tsx): "Copied" or
+ * "Copy failed" after a copy button. Screen readers read a live region when
+ * its text changes, so each message goes in after a short empty gap, and a
+ * second "Copied" is read again. The real copy buttons are pressed in
+ * copy-announce-behavior.test.ts.
+ */
+import { readFileSync } from "node:fs";
+import { resolve } from "node:path";
+import { createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
+import {
+  ANNOUNCE_CLEAR_MS,
+  ANNOUNCE_GAP_MS,
+  Announcer,
+  announce,
+  announceCopy,
+  announcement,
+  subscribeAnnouncements,
+} from "../src/renderer/src/announce.js";
+
+const repo = resolve(import.meta.dirname, "..");
+
+/** Every text the region shows, in order, empty ones included. */
+function listen(): { shown: string[]; stop: () => void } {
+  const shown: string[] = [];
+  const stop = subscribeAnnouncements(() => shown.push(announcement()));
+  return { shown, stop };
+}
+
+describe("announce", () => {
+  beforeEach(() => { vi.useFakeTimers(); });
+  afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); });
+
+  it("empties the region, then shows the message after the gap, then takes it away", () => {
+    const { shown, stop } = listen();
+    announce("Copied");
+    expect(announcement()).toBe("");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS - 1);
+    expect(announcement()).toBe("");
+    vi.advanceTimersByTime(1);
+    expect(announcement()).toBe("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_CLEAR_MS);
+    expect(announcement()).toBe("");
+    expect(shown).toEqual(["Copied", ""]);
+    stop();
+  });
+
+  it("says the same message again: the region empties between two copies", () => {
+    const { shown, stop } = listen();
+    announce("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS);
+    announce("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS);
+    expect(shown).toEqual(["Copied", "", "Copied"]);
+    stop();
+  });
+
+  it("a newer message replaces one not yet shown, so only the last is read", () => {
+    const { shown, stop } = listen();
+    announce("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS / 2);
+    announce("Copy failed");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS);
+    expect(shown).toEqual(["Copy failed"]);
+    stop();
+  });
+
+  it("a message keeps its full time when an older one was about to be cleared", () => {
+    announce("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS + ANNOUNCE_CLEAR_MS - 1);
+    announce("Copied");
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS + ANNOUNCE_CLEAR_MS - 1);
+    expect(announcement()).toBe("Copied");
+  });
+});
+
+describe("announceCopy", () => {
+  beforeEach(() => { vi.useFakeTimers(); });
+  afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); });
+
+  async function said(write: () => Promise<unknown>): Promise<{ ok: boolean; shown: string[] }> {
+    const { shown, stop } = listen();
+    const ok = await announceCopy(write);
+    vi.advanceTimersByTime(ANNOUNCE_GAP_MS);
+    stop();
+    return { ok, shown: shown.filter(Boolean) };
+  }
+
+  it("says Copied once when the write works", async () => {
+    const write = vi.fn(async () => {});
+    expect(await said(write)).toEqual({ ok: true, shown: ["Copied"] });
+    expect(write).toHaveBeenCalledOnce();
+  });
+
+  it("says Copy failed once when the write is refused, and does not reject", async () => {
+    expect(await said(() => Promise.reject(new Error("Write permission denied")))).toEqual({ ok: false, shown: ["Copy failed"] });
+  });
+
+  it("says Copy failed when the write throws before it starts", async () => {
+    expect(await said(() => { throw new Error("no clipboard"); })).toEqual({ ok: false, shown: ["Copy failed"] });
+  });
+});
+
+describe("the region", () => {
+  it("is one visually hidden polite status that reads whole messages", () => {
+    expect(renderToStaticMarkup(createElement(Announcer)))
+      .toBe('<div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>');
+  });
+
+  it("sits once at the App root, beside every view and outside the chat", () => {
+    const source = (path: string) => readFileSync(resolve(repo, path), "utf8");
+    const app = source("src/renderer/src/App.tsx");
+    expect(app.match(/<Announcer \/>/g)).toHaveLength(1);
+    expect(app).toContain("return <><AppView {...props} /><Announcer /></>;");
+    for (const chat of ["Transcript.tsx", "Markdown.tsx", "timeline/TurnActions.tsx"])
+      expect(source(`src/renderer/src/components/${chat}`)).not.toContain("Announcer");
+  });
+});
-- 
2.43.0

```
