# Long code blocks fold in chat answers: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/32
Task: 2cKxcTZLdXVx8QEyw5rCBkfTXwPatCWcNqFMuZo1J29W ("Long code blocks fold in chat answers")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/fold-code-blocks (commit 22d75001de404d6eddc019bbd3a2a0abb0f87c89, on main 68ece88)

## Summary

1. A finished code block over 40 lines in a chat answer shows its first 25 lines with a "Show all N lines" button (N is its real line count), and "Show less" once open, like long sent messages.
2. A block never folds while it is being written, nor after you opened it, and the text you read does not move when a block finishes.
3. Copy always copies the whole block, and Find in chat opens a folded block that holds a match.

## Acceptance points

- Over 40 lines shows 25 and Show all N lines, then Show less: the fold clips where line 26 starts, measured in the page, so wrap, line numbers and font size are respected; the button has `aria-controls` and `aria-expanded`, like SentText.
- Never folds while written or when opened: only blocks already finished at their first render start folded; a block watched while being written or opened (button or Find) stays open, also across re-renders (remembered for up to 64 blocks).
- Copy takes the whole block; Find opens a folded match: every line stays in the DOM, so Copy and Find see it; `chatFind` sends `chat-find-expand` to the nearest `.code-block` as it does for `.msg-user-text`.
- The text does not jump: a block being written keeps its button row reserved but hidden, so nothing below moves when it finishes; Show less keeps the block's top in view.
- Short blocks render exactly as before; existing markup tests unchanged.

## Checks

- `tsc --noEmit -p tsconfig.web.json`: pass.
- New `tests/code-block-fold.test.ts` (7 tests) and `tests/code-block-fold-behavior.test.ts` (Electron). Markdown, look and CSS related files: 221 + 18 + 55 tests pass. Window tests `run-command-blocks-behavior`, `rich-transcript-behavior`, `plan-approval-sheet-behavior`: pass.
- Approval previews and the source shown for oversized tables never fold, so approvals never hide text.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From 22d75001de404d6eddc019bbd3a2a0abb0f87c89 Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 14:54:54 +0000
Subject: [PATCH] Fold long code blocks in chat answers

A finished code block over 40 lines shows its first 25 and a
"Show all N lines" button, then "Show less", like a long sent message.

- A block never folds while it, or an answer that remounts it, is being
  written. A block the reader watched being written, or opened, stays
  open, also when the message remounts after its last chunk.
- The fold is a clip measured at the start of line 26, so wrapping,
  line numbers and font size count, and every line stays in the page:
  Copy takes the whole block and Find in chat sees the hidden lines.
- Find in chat sends chat-find-expand to a folded block with a match,
  as it does for a folded sent message.
- While a long block is written its button keeps its row unseen, so the
  text below does not move when it finishes. Show less keeps the
  block's top in view.
- Approval previews and oversized table sources never fold.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/components/Markdown.tsx | 157 ++++++++++++++++++++++-
 src/renderer/src/components/chatFind.ts  |   3 +-
 src/renderer/src/look/prose.css          |  13 ++
 src/renderer/styles.css                  |  17 +++
 tests/code-block-fold-behavior.test.ts   | 117 +++++++++++++++++
 tests/code-block-fold.test.ts            |  73 +++++++++++
 6 files changed, 373 insertions(+), 7 deletions(-)
 create mode 100644 tests/code-block-fold-behavior.test.ts
 create mode 100644 tests/code-block-fold.test.ts

diff --git a/src/renderer/src/components/Markdown.tsx b/src/renderer/src/components/Markdown.tsx
index b8b26bd..f6efd49 100644
--- a/src/renderer/src/components/Markdown.tsx
+++ b/src/renderer/src/components/Markdown.tsx
@@ -6,7 +6,7 @@
 import { MessageErrorBoundary } from "./MessageErrorBoundary.js";
 import { ownValue } from "../../../shared/ownValue.js";
 
-import { type MouseEvent as ReactMouseEvent, type ReactNode, createContext, useContext, memo, useLayoutEffect, useMemo, useEffect, useRef, useState, useSyncExternalStore } from "react";
+import { type MouseEvent as ReactMouseEvent, type ReactNode, createContext, useContext, useId, memo, useLayoutEffect, useMemo, useEffect, useRef, useState, useSyncExternalStore } from "react";
 import { common, createLowlight } from "lowlight";
 import type { ElementContent } from "hast";
 import { InlineScan, inlineCodeAt, inlineMathAt, isEscaped, markdownLinkAt, safeMarkdownHref, splitRichTextBlocks, type RichTextBlock } from "../richText.js";
@@ -303,11 +303,140 @@ function CopiedIcon(): ReactNode {
   );
 }
 
-function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessionId, runKey, runPlatform, terminalAvailable, runShells, allowRun = true }: {
-  code: string; lang?: string; plain?: boolean; streamingCode?: boolean; runSessionId?: string; runKey?: string;
+/**
+ * A finished block over FOLD_OVER lines shows its first FOLD_SHOWN until
+ * Show all, the way SentText folds a long sent message.
+ */
+const FOLD_OVER = 40;
+const FOLD_SHOWN = 25;
+/** Enough of a block to know it again, kept small for big blocks. */
+const OPEN_HEAD = 2_000;
+const OPEN_MAX = 64;
+
+/**
+ * Long blocks the reader has seen open: written in view, or opened. A message
+ * can remount when its last chunk lands; the block must not fold under the
+ * reader then. A block still being written is a prefix of its final text.
+ */
+const seenOpen = new Set<string>();
+
+function sameBlock(a: string, b: string): boolean {
+  return a.startsWith(b) || b.startsWith(a);
+}
+
+function keepOpen(code: string): void {
+  const head = code.slice(0, OPEN_HEAD);
+  // Earlier states of the same block give way to this one.
+  for (const seen of seenOpen) if (sameBlock(seen, head)) seenOpen.delete(seen);
+  seenOpen.add(head);
+  if (seenOpen.size > OPEN_MAX) seenOpen.delete(seenOpen.values().next().value!);
+}
+
+function forgetOpen(code: string): void {
+  const head = code.slice(0, OPEN_HEAD);
+  for (const seen of seenOpen) if (sameBlock(seen, head)) seenOpen.delete(seen);
+}
+
+function wasOpen(code: string): boolean {
+  const head = code.slice(0, OPEN_HEAD);
+  for (const seen of seenOpen) if (sameBlock(seen, head)) return true;
+  return false;
+}
+
+function lineCount(code: string): number {
+  let lines = 1;
+  for (let index = code.indexOf("\n"); index !== -1; index = code.indexOf("\n", index + 1)) lines += 1;
+  return lines;
+}
+
+/**
+ * Where line `shown + 1` starts, from the top of the block's <pre>. Measured
+ * so wrapping, line numbers, fonts and padding all count, as SentText does.
+ */
+function foldHeight(pre: HTMLElement, shown: number): number {
+  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
+  let breaks = 0;
+  let after: { node: Text; offset: number } | null = null;
+  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
+    if (after) {
+      if (!node.length) continue;
+      after = { node, offset: 0 };
+      break;
+    }
+    for (let index = node.data.indexOf("\n"); index !== -1; index = node.data.indexOf("\n", index + 1)) {
+      if (++breaks < shown) continue;
+      after = { node, offset: index + 1 };
+      break;
+    }
+    if (after && after.offset < after.node.length) break;
+  }
+  if (!after || after.offset >= after.node.length) return 0;
+  const range = document.createRange();
+  range.setStart(after.node, after.offset);
+  range.setEnd(after.node, after.offset + 1);
+  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
+  return Math.max(0, rect.top - pre.getBoundingClientRect().top);
+}
+
+function CodeBlock({ code, lang, plain = false, streamingCode = false, fold = false, writing = false, runSessionId, runKey, runPlatform, terminalAvailable, runShells, allowRun = true }: {
+  code: string; lang?: string; plain?: boolean; streamingCode?: boolean;
+  /** May fold when long. Off for approval previews, which must show everything they approve. */
+  fold?: boolean;
+  /** This block, or an answer that remounts it, is still being written. */
+  writing?: boolean;
+  runSessionId?: string; runKey?: string;
   runPlatform?: string; terminalAvailable?: boolean; runShells?: Record<string, { available: boolean; reason?: string }>; allowRun?: boolean;
 }): ReactNode {
   const [copied, setCopied] = useState(false);
+  const blockRef = useRef<HTMLDivElement>(null);
+  const preRef = useRef<HTMLPreElement>(null);
+  const foldId = useId();
+  const long = useMemo(() => fold && !plain && hasMoreLinesThan(code, FOLD_OVER), [fold, plain, code]);
+  const total = useMemo(() => long ? lineCount(code) : 0, [long, code]);
+  // Only a block finished before it first shows starts folded. One the reader
+  // watched being written stays open, so nothing folds under them.
+  const [open, setOpen] = useState(() => writing || wasOpen(code));
+  const folded = long && !open && !writing;
+  const revealTop = useRef(false);
+  useEffect(() => {
+    if (long && writing) keepOpen(code);
+  }, [long, writing, code]);
+  useEffect(() => {
+    const node = blockRef.current;
+    if (!node || !long) return;
+    // Find in chat opens a folded block that holds its match (chatFind.ts).
+    const expand = (): void => {
+      keepOpen(code);
+      setOpen(true);
+    };
+    node.addEventListener("chat-find-expand", expand);
+    return () => node.removeEventListener("chat-find-expand", expand);
+  }, [long, code]);
+  useLayoutEffect(() => {
+    const block = blockRef.current;
+    const pre = preRef.current;
+    if (!folded || !block || !pre) return;
+    const measure = (): void => {
+      const height = foldHeight(pre, FOLD_SHOWN);
+      if (height > 0) block.style.setProperty("--code-fold-height", `${height}px`);
+    };
+    measure();
+    // Show less: keep the block's top in view once the lines below it go.
+    if (revealTop.current) {
+      revealTop.current = false;
+      block.scrollIntoView({ block: "nearest", inline: "nearest" });
+    }
+    const resize = new ResizeObserver(measure);
+    resize.observe(pre);
+    // The wrap, font size and look settings move lines without resizing the box.
+    const settings = new MutationObserver(measure);
+    settings.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
+    return () => {
+      resize.disconnect();
+      settings.disconnect();
+      block.style.removeProperty("--code-fold-height");
+    };
+  }, [folded, code]);
   const run = useSyncExternalStore(
     (listener) => runKey ? subscribeBlockRun(runKey, listener) : () => {},
     () => runKey ? blockRuns.get(runKey) ?? null : null,
@@ -354,7 +483,7 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
     ? null : highlightLines(code, language, plain), [code, language, plain, streamingCode]);
   const preview = streamingCode && code.length <= LABELED_HIGHLIGHT_MAX_LENGTH && !hasMoreLinesThan(code, 128) ? code.split("\n") : null;
   return (
-    <div className={`code-block${runnable ? " has-run" : header ? " has-header" : ""}`}>
+    <div ref={blockRef} id={long ? foldId : undefined} className={`code-block${runnable ? " has-run" : header ? " has-header" : ""}${folded ? " code-folded" : ""}`}>
       {header && <div className="code-header">
         <span className="code-header-language">{label || lang || "text"}</span>
         <div className="code-actions">
@@ -375,7 +504,7 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
           }}>{look ? copied ? <CopiedIcon /> : <CopyIcon /> : copied ? "copied" : "copy"}</button>
         </div>
       </div>}
-      <pre>
+      <pre ref={preRef}>
         {preview ? preview.map((line, i) => <StreamingCodeLine key={i} text={line} language={i + 1 < preview.length ? language : null} />) : lines === null ? `${code}\n` : lines.map((runs, index) => (
           <span className="code-line" key={index}>
             {runs.map((run, runIndex) =>
@@ -391,6 +520,19 @@ function CodeBlock({ code, lang, plain = false, streamingCode = false, runSessio
           </span>
         ))}
       </pre>
+      {/* While a long block is written its button keeps its row, unseen, so
+          the text below does not move when the button shows. */}
+      {long && writing && <button type="button" className="code-fold" disabled aria-hidden="true" tabIndex={-1}
+        style={{ visibility: "hidden" }}>Show less</button>}
+      {long && !writing && <button type="button" className="code-fold" aria-controls={foldId} aria-expanded={!folded}
+        onClick={() => {
+          if (folded) keepOpen(code);
+          else {
+            forgetOpen(code);
+            revealTop.current = true;
+          }
+          setOpen(folded);
+        }}>{folded ? `Show all ${total} lines` : "Show less"}</button>}
       {!header && <div className="code-actions"><button
         className="code-copy"
         onClick={() => {
@@ -1045,7 +1187,7 @@ function renderRichBlock(block: RichTextBlock, index: number, live: boolean, inc
       {math ? "Receiving equation…" : "Receiving visualization…"}
       <details><summary>Source{block.text.length > 16000 ? " (preview truncated)" : ""}</summary><pre>{block.text.slice(0, 16000)}</pre></details>
     </div>
-  ) : <CodeBlock key={key} code={block.text} lang={block.lang ?? "tex"} />;
+  ) : <CodeBlock key={key} code={block.text} lang={block.lang ?? "tex"} fold={!inertLinks && !literalRich} />;
   if (literalRich && visual) return <CodeBlock key={key} code={block.text} lang={block.lang ?? "tex"} />;
   if (math) return <MathEquation key={key} source={block.text} display />;
   if (language === "chart") {
@@ -1057,7 +1199,10 @@ function renderRichBlock(block: RichTextBlock, index: number, live: boolean, inc
     return <RichChart key={key} source={block.text} />;
   }
   if (language === "mermaid" || language === "diagram" || language === "model") return <RichDiagram key={key} source={block.text} language={language} />;
+  // `live` is this block being written (incremental), or the whole answer
+  // (otherwise: a new chunk remounts the block, so it may fold only once the answer ends).
   return <CodeBlock key={incremental ? key : `${key}:${block.text}`} streamingCode={incremental && live && !block.complete} code={block.text} lang={block.lang}
+    fold={!inertLinks && !literalRich} writing={live}
     {...(!inertLinks && !literalRich && block.complete ? { runSessionId, runKey: `${runSessionId}:${runMessageId}:${index}:${block.text}`,
       runPlatform, terminalAvailable, runShells, allowRun: !live && runTurnComplete } : {})} />;
 }
diff --git a/src/renderer/src/components/chatFind.ts b/src/renderer/src/components/chatFind.ts
index 8e5f5dc..3dffb06 100644
--- a/src/renderer/src/components/chatFind.ts
+++ b/src/renderer/src/components/chatFind.ts
@@ -152,7 +152,8 @@ export function attachFind(transcript: HTMLElement, host: HTMLElement, onJump: (
     const current = hits[index];
     count.textContent = current ? (index + 1) + " of " + hits.length : field.value ? "No matches" : "";
     if (!current) return;
-    current.startContainer.parentElement?.closest(".msg-user-text")
+    // A folded sent message (SentText) or code block (Markdown) opens to show it.
+    current.startContainer.parentElement?.closest(".msg-user-text,.code-block")
       ?.dispatchEvent(new Event("chat-find-expand"));
     const highlight = new Highlight(current);
     highlight.priority = 1;
diff --git a/src/renderer/src/look/prose.css b/src/renderer/src/look/prose.css
index fc68da6..4b93ba6 100644
--- a/src/renderer/src/look/prose.css
+++ b/src/renderer/src/look/prose.css
@@ -293,6 +293,19 @@
 :root.tl-look .timeline-transcript-row .md .code-block:not(.has-header, .has-run) > pre {
   padding-top: var(--look-code-pad-y);
 }
+/* Show all / Show less sits inside the raised block, under its last line. */
+:root.tl-look .timeline-transcript-row .md .code-fold {
+  margin: 0;
+  padding: 0 var(--look-code-pad-x) var(--look-code-pad-y);
+  color: var(--look-ink-2);
+  font-size: var(--look-meta);
+  line-height: var(--look-meta-line);
+}
+:root.tl-look .timeline-transcript-row .md .code-fold:hover { color: var(--look-ink); }
+:root.tl-look .timeline-transcript-row .md .code-fold:focus-visible {
+  outline: var(--look-focus-ring);
+  outline-offset: calc(var(--look-hairline) * -2);
+}
 :root.tl-look .timeline-transcript-row .md .code-run-output {
   margin: 0;
   border: 0;
diff --git a/src/renderer/styles.css b/src/renderer/styles.css
index 3dffa16..47dbab6 100644
--- a/src/renderer/styles.css
+++ b/src/renderer/styles.css
@@ -2885,6 +2885,23 @@ html:root .prompt-navigation-rail .prompt-navigation-marker:focus-visible {
 .md .code-copy:active,
 .md .code-run:active:not(:disabled) { background: var(--hover); }
 .md .code-run:disabled { cursor: not-allowed; }
+
+/* A long finished block shows its first 25 lines (Markdown.tsx measures
+   where line 26 starts) and the top of the next one, fading out. Every
+   line stays in the page for find and copy. */
+.md .code-block.code-folded > pre {
+  max-height: calc(var(--code-fold-height, calc(25lh + 11px)) + 0.6lh);
+  overflow-y: hidden;
+  mask-image: linear-gradient(black calc(100% - 0.6lh), transparent);
+}
+.md .code-fold {
+  display: block;
+  margin-top: 4px;
+  padding: 2px 0;
+  font-size: 12px;
+  color: var(--text-secondary);
+}
+.md .code-fold:hover { color: var(--text); }
 .md .code-run-output {
   margin-top: 4px;
   border: 1px solid var(--border);
diff --git a/tests/code-block-fold-behavior.test.ts b/tests/code-block-fold-behavior.test.ts
new file mode 100644
index 0000000..f636dc1
--- /dev/null
+++ b/tests/code-block-fold-behavior.test.ts
@@ -0,0 +1,117 @@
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
+
+it("folds long finished code blocks without moving what the reader sees", async () => {
+  const dir = await mkdtemp(join(tmpdir(), "agenc-code-fold-"));
+  try {
+    await build({ stdin: { contents: `
+      import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
+      import './src/renderer/styles.css';import {Markdown} from './src/renderer/src/components/Markdown.tsx';
+      import {attachFind} from './src/renderer/src/components/chatFind.ts';
+      window.agenc={platform:'linux'};
+      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value;}}});
+      const transcript=window.transcript=document.querySelector('.transcript');
+      const root=createRoot(document.querySelector('.msg-assistant'));
+      window.nl=String.fromCharCode(10);const tick=String.fromCharCode(96).repeat(3);
+      window.code=(name,count,width=0)=>Array.from({length:count},(_,i)=>name+' '+(i+1)+(width?' '+'x'.repeat(width):'')).join(window.nl);
+      window.codeFence=code=>tick+window.nl+code+window.nl+tick;
+      window.show=(text,props={})=>flushSync(()=>root.render(React.createElement(Markdown,{key:props.key??'a',text,...props})));
+      window.wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
+      window.state=()=>{
+        const block=document.querySelector('.code-block'),pre=block.querySelector('pre'),button=block.querySelector('.code-fold');
+        const lines=pre.querySelectorAll('.code-line'),box=pre.getBoundingClientRect();
+        return {folded:block.classList.contains('code-folded'),button:button?.textContent??null,expanded:button?.getAttribute('aria-expanded')??null,
+          controls:button?block.id===button.getAttribute('aria-controls'):null,
+          cut:lines.length>26?{line25:lines[24].getBoundingClientRect().bottom<=box.bottom+1,line26:lines[25].getBoundingClientRect().bottom>box.bottom+1,line27:lines[26].getBoundingClientRect().top>=box.bottom-1}:null,
+          clipped:pre.scrollHeight>pre.clientHeight+1,top:Math.round(block.getBoundingClientRect().top),
+          below:Math.round(button?button.getBoundingClientRect().bottom:block.getBoundingClientRect().bottom)-Math.round(block.getBoundingClientRect().top)};
+      };
+      window.findText=query=>{
+        window.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,bubbles:true}));
+        const field=document.querySelector('.find-host input');
+        field.value=query;
+        field.dispatchEvent(new Event('input',{bubbles:true}));
+        return document.querySelector('.find-host output').textContent;
+      };
+      attachFind(transcript,document.querySelector('.find-host'),()=>{});
+    `, loader: "jsx", sourcefile: "code-fold-harness.jsx", resolveDir: repo },
+      bundle: true, outfile: join(dir, "renderer.js"), format: "iife", platform: "browser", logLevel: "silent",
+      loader: { ".woff2": "file", ".ttf": "file", ".png": "file", ".svg": "dataurl" } });
+    await writeFile(join(dir, "index.html"), '<!doctype html><html class="theme-dark platform-linux"><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"></head><body style="margin:0"><div class="find-host"></div><div class="transcript" style="height:560px;overflow:auto;width:520px"><div class="msg-assistant"></div><div style="height:2000px"></div></div><script src="renderer.js"></script></body></html>');
+    await writeFile(join(dir, "main.cjs"), String.raw`
+      const {app,BrowserWindow}=require('electron');const path=require('node:path');
+      app.setPath('userData',process.env.CODE_FOLD_PROFILE);
+      app.whenReady().then(async()=>{
+        const win=new BrowserWindow({width:800,height:700,show:false,webPreferences:{offscreen:true,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
+        const js=code=>win.webContents.executeJavaScript('(async()=>{'+code+'})()');
+        try{
+          await win.loadFile(path.join(process.env.CODE_FOLD_DIR,'index.html'));
+          const result={};
+          result.short=await js('show(codeFence(code("short",40)));return state();');
+          result.finished=await js('show(codeFence(code("done",300)));return state();');
+          result.copy=await js('document.querySelector(".code-copy").click();await wait(20);return window.copied===code("done",300);');
+          result.numbered=await js('document.documentElement.classList.add("code-linenos");await wait(50);return state();');
+          result.wrapped=await js('show(codeFence(code("wide",60,120)),{key:"wide"});document.documentElement.classList.add("code-wrap");await wait(50);return state();');
+          await js('document.documentElement.classList.remove("code-wrap","code-linenos");');
+          result.opened=await js('show(codeFence(code("done",300)),{key:"b"});document.querySelector(".code-fold").click();await wait(20);return state();');
+          // More of the answer arrives after the block the reader opened.
+          result.stillOpen=await js('const text=codeFence(code("done",300));show(text+nl+nl+"More",{key:"b",live:true,incremental:true});show(text+nl+nl+"More words",{key:"b",live:true,incremental:true});show(text+nl+nl+"More words.",{key:"b",incremental:true});await wait(20);return state();');
+          result.less=await js('const block=document.querySelector(".code-block");transcript.scrollTop=4000;document.querySelector(".code-fold").click();await wait(50);const view=transcript.getBoundingClientRect(),box=block.getBoundingClientRect();return {...state(),inView:box.top>=view.top-1&&box.top<view.bottom};');
+          await js('transcript.scrollTop=0;');
+          // Written in view: the block grows, closes and the answer ends without folding.
+          result.writing=await js('const text=codeFence(code("live",300)).slice(0,-4);show("Here:"+nl+nl+text.slice(0,1200),{key:"c",live:true,incremental:true});const early=state();show("Here:"+nl+nl+text,{key:"c",live:true,incremental:true});return {early,late:state()};');
+          result.closed=await js('const text="Here:"+nl+nl+codeFence(code("live",300));show(text+nl+nl+"Done",{key:"c",live:true,incremental:true});const during=state();show(text+nl+nl+"Done.",{key:"c",incremental:true});await wait(20);return {during,after:state()};');
+          // Without the timeline a chunk remounts the block; it waits for the answer, and the end does not fold it.
+          result.classic=await js('const text=codeFence(code("classic",300));show(text.slice(0,2400),{key:"d",live:true});const live=state();show(text+nl+nl+"End",{key:"d"});await wait(20);return {live,after:state()};');
+          // Shown again later (another chat, back again): still open, while a new block folds.
+          result.again=await js('show(codeFence(code("classic",300)),{key:"e"});const again=state();show(codeFence(code("fresh",300)),{key:"f"});return {again,fresh:state()};');
+          result.find=await js('const count=findText("fresh 280");await wait(200);const box=document.querySelector(".code-line:nth-child(280)").getBoundingClientRect(),view=transcript.getBoundingClientRect();return {count,...state(),visible:box.top>=view.top&&box.bottom<=view.bottom};');
+          process.stdout.write('CODE_FOLD:'+JSON.stringify(result)+'\n');app.quit();
+        }catch(error){console.error(error);app.exit(1);}
+      });
+    `);
+    const stdout = await new Promise<string>((resolveOutput, reject) => {
+      const child = spawn(electronPath, [join(dir, "main.cjs")], { cwd: repo,
+        env: { ...process.env, CODE_FOLD_PROFILE: join(dir, "profile"), CODE_FOLD_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] });
+      let output = "", error = "";
+      const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`Code fold UI timed out: ${error}`)); }, 20000);
+      child.stdout.on("data", chunk => { output += String(chunk); }); child.stderr.on("data", chunk => { error += String(chunk); });
+      child.on("error", reason => { clearTimeout(timeout); reject(reason); });
+      child.on("close", (code, signal) => { clearTimeout(timeout); code === 0 ? resolveOutput(output) : reject(new Error(`Code fold UI exited ${code ?? signal}: ${error}`)); });
+    });
+    const result = JSON.parse(stdout.split("\n").find(line => line.startsWith("CODE_FOLD:"))!.slice(10));
+    const folded = { folded: true, button: "Show all 300 lines", expanded: "false", controls: true, cut: { line25: true, line26: true, line27: true }, clipped: true };
+    const open = { folded: false, button: "Show less", expanded: "true", controls: true, clipped: false };
+    expect(result.short).toMatchObject({ folded: false, button: null, clipped: false });
+    expect(result.finished).toMatchObject(folded);
+    expect(result.copy).toBe(true);
+    expect(result.numbered).toMatchObject(folded);
+    // Wrapped lines take several rows; the fold still ends after the 25th line.
+    expect(result.wrapped).toMatchObject({ ...folded, button: "Show all 60 lines" });
+    expect(result.opened).toMatchObject(open);
+    expect(result.stillOpen).toMatchObject(open);
+    expect(result.less).toMatchObject({ ...folded, inView: true });
+    const unseen = { folded: false, button: "Show less", expanded: null, clipped: false };
+    expect(result.writing.early).toMatchObject(unseen);
+    expect(result.writing.late).toMatchObject(unseen);
+    expect(result.closed.during).toMatchObject(open);
+    expect(result.closed.after).toMatchObject(open);
+    // The text below the block keeps its place as the block closes and the answer ends.
+    expect(result.closed.during.top).toBe(result.writing.late.top);
+    expect(result.closed.during.below).toBe(result.writing.late.below);
+    expect(result.closed.after.below).toBe(result.closed.during.below);
+    expect(result.classic.live).toMatchObject(unseen);
+    expect(result.classic.after).toMatchObject(open);
+    expect(result.again.again).toMatchObject(open);
+    expect(result.again.fresh).toMatchObject(folded);
+    expect(result.find).toMatchObject({ count: "1 of 1", ...open, visible: true });
+  } finally { await rm(dir, { recursive: true, force: true }); }
+}, 30000);
diff --git a/tests/code-block-fold.test.ts b/tests/code-block-fold.test.ts
new file mode 100644
index 0000000..50aab25
--- /dev/null
+++ b/tests/code-block-fold.test.ts
@@ -0,0 +1,73 @@
+import { createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { describe, expect, it } from "vitest";
+import { Markdown } from "../src/renderer/src/components/Markdown.js";
+
+const fence = (lines: number, prefix = "line"): string =>
+  "```\n" + Array.from({ length: lines }, (_, i) => `${prefix} ${i + 1}`).join("\n") + "\n```";
+const render = (text: string, props: { live?: boolean; incremental?: boolean; inertLinks?: boolean; literalRich?: boolean } = {}) =>
+  renderToStaticMarkup(createElement(Markdown, { text, ...props }));
+/** The text inside the block's <pre>, without markup. */
+const preText = (html: string): string => /<pre>([\s\S]*?)<\/pre>/.exec(html)![1]!.replace(/<[^>]+>/g, "");
+
+describe("long code blocks fold in chat answers", () => {
+  it("leaves a block of 40 lines as it was", () => {
+    for (const incremental of [false, true]) {
+      const html = render(fence(40), { incremental });
+      expect(html).not.toContain("code-folded");
+      expect(html).not.toContain("code-fold");
+      expect(html).not.toContain("Show all");
+      expect(html).toMatch(/^<div class="md"><div class="code-block"><pre>/);
+    }
+  });
+
+  it("folds a finished block over 40 lines and keeps every line in the page", () => {
+    for (const incremental of [false, true]) {
+      const html = render(fence(300), { incremental });
+      const id = /<div id="([^"]+)" class="code-block code-folded">/.exec(html)?.[1];
+      expect(id).toBeTruthy();
+      expect(html).toContain(`<button type="button" class="code-fold" aria-controls="${id}" aria-expanded="false">Show all 300 lines</button>`);
+      // Find in chat and selection read the hidden lines; the fold is only a clip.
+      expect(preText(html)).toBe(Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n") + "\n");
+      // The copy button stays, and copies `code`, the whole block.
+      expect(html).toContain("code-copy");
+    }
+    expect(render(fence(41))).toContain("Show all 41 lines");
+    expect(render(fence(300), { incremental: true })).toBe(render(fence(300)));
+  });
+
+  it("counts the block's real lines, blank ones too", () => {
+    expect(render("```js\n" + "a\n\n".repeat(30) + "b\n```")).toContain("Show all 61 lines");
+  });
+
+  it("never folds a block while it is being written", () => {
+    const open = fence(300).slice(0, -4);
+    for (const incremental of [false, true]) {
+      const html = render("Here:\n\n" + open, { live: true, incremental });
+      expect(html).not.toContain("code-folded");
+      expect(html).not.toContain("Show all");
+      // The button's row is kept, unseen, so nothing below moves when it shows.
+      expect(html).toContain('<button type="button" class="code-fold" disabled="" aria-hidden="true" tabindex="-1" style="visibility:hidden">Show less</button>');
+      expect(preText(html)).toContain("line 300");
+    }
+  });
+
+  it("waits for the whole answer when a new chunk would remount the block", () => {
+    // Without the timeline, each chunk renders the answer's blocks again, so a
+    // block that just closed would fold under the reader before the answer ends.
+    const html = render(fence(300) + "\n\nAnd now", { live: true });
+    expect(html).not.toContain("code-folded");
+    expect(html).not.toContain("Show all");
+    expect(html).toContain('style="visibility:hidden">Show less</button>');
+  });
+
+  it("folds a block that arrives already finished in a timeline answer", () => {
+    expect(render(fence(300, "arrived") + "\n\nAnd now", { live: true, incremental: true })).toContain("Show all 300 lines");
+  });
+
+  it("shows an approval preview's block whole", () => {
+    const html = render(fence(300), { inertLinks: true, literalRich: true });
+    expect(html).not.toContain("code-folded");
+    expect(html).not.toContain("Show all");
+  });
+});
-- 
2.43.0

```
