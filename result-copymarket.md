# Copy buttons for task addresses in Market: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/34
Task: HMsCVWieftuH9f8i3zer4ibdMT3HZBiErsgdgXPLWe95 ("Copy buttons for task addresses in Market")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/market-copy-buttons (commit b7c5d9f247406beefc40a929563d7fd8963e0282, on main 68ece88)

## Summary

1. Every task address and receipt in Market now shows in full with the existing CopyButton beside it: worker job Task address, turn-down Job, private inputs Task, child hire task and funding and settlement receipts, and the parent order task.
2. Each button copies the whole value and says Copied, then Copy again.
3. On a narrow screen the value wraps and the button moves under it; nothing else in Market changes.

## Acceptance points

- Each button copies the full value and shows Copied: a small `CopyValue` in `market/parts.tsx` shows the value in a `<code>` and hands the untouched value to `CopyButton`. A test clicks each button of the supplier hire card and checks the clipboard gets the whole 44 or 88 character value and the button reads Copied, then Copy after 1.6 s. Markup tests check all five places.
- The layout stays tidy at narrow widths: three rules for `.market-copy-value` in market.css; the window test renders all five places at 760 px and 240 px, light and dark: the value keeps at least 100 px, the button never covers it, nothing leaves its card, no sideways scroll. Without the CSS the test fails.
- No change to Market reads, amounts or actions: only how these values are shown changed; existing Market tests pass unchanged, and the open parent or supplier job buttons are checked.

## Checks

- `tsc --noEmit -p tsconfig.web.json`: pass.
- New `tests/market-copy-values.test.ts` and `tests/market-copy-values-electron.test.ts`.
- 52 files (all of components/market and 21 tests that use these components): 520 passed, 4 skipped. Window test `market-setting-rows-electron`: pass.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From b7c5d9f247406beefc40a929563d7fd8963e0282 Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 14:49:55 +0000
Subject: [PATCH] Market: Copy buttons beside task addresses and receipts

Task addresses and receipts showed as plain text. Each now shows in full
with the existing CopyButton beside it, through a small CopyValue row in
parts.tsx: a worker's Task address, a turned-down job's Job, the Task in
private file release details, and a supplier hire's parent order, jobs,
funding receipt and settlement receipt. The button copies the whole value
and says Copied for a moment.

The row reuses .market-address. At a narrow width the value wraps first,
then the button goes under it, so the value is never squeezed to a column
of letters. Reads, amounts and actions are unchanged.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/market.css                       |   5 +
 .../src/components/market/ChildHireCard.tsx   |   9 +-
 .../src/components/market/MarketJobs.tsx      |   4 +-
 .../components/market/MarketWorkerJobs.tsx    |   4 +-
 .../src/components/market/PrivateInputs.tsx   |   3 +-
 src/renderer/src/components/market/parts.tsx  |  15 ++
 tests/market-copy-values-electron.test.ts     | 108 +++++++++++++
 tests/market-copy-values.test.ts              | 142 ++++++++++++++++++
 8 files changed, 281 insertions(+), 9 deletions(-)
 create mode 100644 tests/market-copy-values-electron.test.ts
 create mode 100644 tests/market-copy-values.test.ts

diff --git a/src/renderer/market.css b/src/renderer/market.css
index 80e3da1..75bbe05 100644
--- a/src/renderer/market.css
+++ b/src/renderer/market.css
@@ -107,6 +107,11 @@ html:root :is(.market-workspace, .market-toast) :is(button, input, textarea, sel
 .market-address code { flex: 1; min-width: 0; padding: 7px 10px; border-radius: 7px; background: var(--section); font-family: var(--mono); font-size: 12px; overflow-wrap: anywhere; user-select: all; }
 .market-address-small { flex: 1 1 320px; }
 .market-address-small code { font-size: 11px; }
+/* A task address or receipt with its Copy button (CopyValue). The value takes the room it has and wraps; under about
+   16 characters wide the button goes under it, so a narrow card never squeezes the value to a column of letters. */
+.market-copy-value { flex-wrap: wrap; margin: 4px 0; text-align: left; }
+.market-copy-value > span { flex: 0 0 auto; color: var(--text-secondary); }
+.market-copy-value code { flex: 1 1 16ch; font-size: 11px; }
 .market-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
 .market-field { display: flex; flex-direction: column; gap: 5px; color: var(--text-secondary); font-size: 12px; }
 .market-field-row { flex-direction: row; align-items: center; gap: 8px; }
diff --git a/src/renderer/src/components/market/ChildHireCard.tsx b/src/renderer/src/components/market/ChildHireCard.tsx
index eec29fa..8e8224b 100644
--- a/src/renderer/src/components/market/ChildHireCard.tsx
+++ b/src/renderer/src/components/market/ChildHireCard.tsx
@@ -12,6 +12,7 @@ import { marketDollars } from "../../market.js";
 import { whenWords } from "./JobTerms.js";
 import { receiptAmount } from "../../../../shared/market.js";
 import { formatDuration } from "../../../../vendor/agenc-wallet/format.js";
+import { CopyValue } from "./parts.js";
 
 const sol = (lamports: string) => {
   const amount = BigInt(lamports);
@@ -85,7 +86,7 @@ export function ChildShareConsent({
   return (
     <section aria-label="Private supplier approval">
       <h4>Share with this supplier</h4>
-      <p>Parent order {parentTask}</p>
+      <CopyValue label="Parent order" text={parentTask} />
       <p>
         {supplier} · {request.listing}
       </p>
@@ -194,10 +195,10 @@ function EscrowRow({ label, escrow, open }: { label: string; escrow: ChildEscrow
         {escrow.status.replaceAll("_", " ")}
         {escrow.deadline ? " · Due " + time(escrow.deadline) : ""}
       </p>
-      {escrow.task && <p>{escrow.task}</p>}
+      {escrow.task && <CopyValue text={escrow.task} />}
       {escrow.reviewEndsAt && <p>Review ends {time(escrow.reviewEndsAt)}</p>}
-      {escrow.fundingSignature && <p>Funding receipt {escrow.fundingSignature}</p>}
-      {escrow.signature && <p>Settlement receipt {escrow.signature}</p>}
+      {escrow.fundingSignature && <CopyValue label="Funding receipt" text={escrow.fundingSignature} />}
+      {escrow.signature && <CopyValue label="Settlement receipt" text={escrow.signature} />}
       {escrow.action && <p>{escrow.action}</p>}
       {escrow.task && (
         <button type="button" onClick={() => open(escrow.jobId)}>
diff --git a/src/renderer/src/components/market/MarketJobs.tsx b/src/renderer/src/components/market/MarketJobs.tsx
index 94192bf..5942db3 100644
--- a/src/renderer/src/components/market/MarketJobs.tsx
+++ b/src/renderer/src/components/market/MarketJobs.tsx
@@ -39,7 +39,7 @@ import { reviewPayers, reviewShortfall, type ReviewPayer } from "./reviewMoney.j
 import { sellerTurnDownView } from "./sellerTurnDown.js";
 import { decisionOffered, decisionTermsWords, unsentDecision } from "./unsentDecision.js";
 import { ReviewNeedsMoney } from "./ReviewNeedsMoney.js";
-import { ActionError, Stars, openWebAddress, useAction } from "./parts.js";
+import { ActionError, CopyValue, Stars, openWebAddress, useAction } from "./parts.js";
 import { DeliveryAddresses, DeliveryText } from "./DeliveryText.js";
 import { approveAndPayLabel } from "./plainWords.js";
 import { approveBlocked, CHECKING_FILES, TERMS_UNREAD } from "./approveBlocked.js";
@@ -461,7 +461,7 @@ export function TurnDownFacts({ job, now }: { readonly job: JobView; readonly no
         <details className="market-details">
           <summary>Details</summary>
           <dl className="market-facts">
-            {job.task !== null && <div><dt>Job</dt><dd><code>{job.task}</code></dd></div>}
+            {job.task !== null && <div><dt>Job</dt><dd><CopyValue text={job.task} /></dd></div>}
             {fingerprint !== null && <div><dt>Delivery fingerprint</dt><dd><code>{fingerprint}</code></dd></div>}
           </dl>
         </details>
diff --git a/src/renderer/src/components/market/MarketWorkerJobs.tsx b/src/renderer/src/components/market/MarketWorkerJobs.tsx
index aac1d34..baefa27 100644
--- a/src/renderer/src/components/market/MarketWorkerJobs.tsx
+++ b/src/renderer/src/components/market/MarketWorkerJobs.tsx
@@ -9,7 +9,7 @@ import { HeldResult } from "./HeldResult.js";
 import { emptyOpenJobsLine, nextWorkPage } from "./workPages.js";
 import { businessCall, marketCall, marketDollars, MarketError, scheduleMarketRead, whenMarketShown } from "../../market.js";
 import { boundaryRetryMs } from "./readPace.js";
-import { ActionError, MarketSelect, useAction } from "./parts.js";
+import { ActionError, CopyValue, MarketSelect, useAction } from "./parts.js";
 import { dailyAmountYesWords, durationWords, partyWords, workApprovalLabel } from "./plainWords.js";
 import { whenWords } from "./JobTerms.js";
 import { releaseNoticeWords } from "./releaseWords.js";
@@ -51,7 +51,7 @@ function JobTerms({ job, itemized = false }: { job: WorkerJobView; itemized?: bo
     {job.brief && <details><summary>Full verified brief</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{job.brief}</pre></details>}
     {job.request && <p>{job.request}</p>}
     {job.criteria.length > 0 && <ul>{job.criteria.map((item, i) => <li key={i}>{item}</li>)}</ul>}
-    <details><summary>Task address</summary><code style={{ overflowWrap: "anywhere" }}>{job.task}</code></details>
+    <details><summary>Task address</summary><CopyValue text={job.task} /></details>
   </>;
 }
 
diff --git a/src/renderer/src/components/market/PrivateInputs.tsx b/src/renderer/src/components/market/PrivateInputs.tsx
index 511aeae..edac6f8 100644
--- a/src/renderer/src/components/market/PrivateInputs.tsx
+++ b/src/renderer/src/components/market/PrivateInputs.tsx
@@ -1,4 +1,5 @@
 import { useState } from "react";
+import { CopyValue } from "./parts.js";
 import type { ExchangeReceipt, PrivateFileView, RecipientGrantPreview } from "../../../../vendor/agenc-wallet/job-exchange.js";
 
 export interface PrivateInputsProps {
@@ -77,7 +78,7 @@ export function PrivateInputs({ brief, criteria, recipient, processing, supporte
       <p className="market-delivery-address">Room · {grant.preview.parties.room}</p>
       <details>
         <summary>Recipient details</summary>
-        <p className="market-delivery-address">Task · {grant.preview.parties.task}</p>
+        <CopyValue label="Task" text={grant.preview.parties.task} />
         <p className="market-delivery-address">Worker agent · {grant.preview.parties.worker}</p>
         <p>Claim opened {new Date(Number(grant.preview.parties.claimedAt) * 1000).toLocaleString()}.</p>
         <p className="market-delivery-address">Signed room key · {grant.preview.keySignature}</p>
diff --git a/src/renderer/src/components/market/parts.tsx b/src/renderer/src/components/market/parts.tsx
index c369b8a..b32c419 100644
--- a/src/renderer/src/components/market/parts.tsx
+++ b/src/renderer/src/components/market/parts.tsx
@@ -275,6 +275,21 @@ export function CopyButton({ text, label = "Copy" }: { readonly text: string; re
   );
 }
 
+/**
+ * A task address or a receipt in full, with a Copy button beside it. The
+ * button copies the whole value, never a shortened one. When the row is
+ * narrow, the value wraps first and then the button goes under it.
+ */
+export function CopyValue({ text, label }: { readonly text: string; readonly label?: string }) {
+  return (
+    <div className="market-address market-copy-value">
+      {label !== undefined && <span>{label}</span>}
+      <code>{text}</code>
+      <CopyButton text={text} />
+    </div>
+  );
+}
+
 /** "1 rating", "12 ratings" */
 export function plural(count: number, one: string, many: string): string {
   return `${count} ${count === 1 ? one : many}`;
diff --git a/tests/market-copy-values-electron.test.ts b/tests/market-copy-values-electron.test.ts
new file mode 100644
index 0000000..25be930
--- /dev/null
+++ b/tests/market-copy-values-electron.test.ts
@@ -0,0 +1,108 @@
+/**
+ * A task address or receipt with its Copy button stays tidy at any width
+ * (tests/market-copy-values.test.ts checks what each button copies). Wide,
+ * the button sits beside the value, on its first line. Narrow, the value
+ * wraps first; past that the button goes under the value rather than
+ * squeezing it to a column of letters. Nothing sticks out of its card. The
+ * real stylesheets and components, in an offscreen window, light and dark.
+ */
+import { expect, it } from "vitest";
+import { LOOK_THEMES, measureInLook } from "./helpers/look-page.js";
+
+interface Box { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number }
+interface Row {
+  readonly width: string;
+  readonly where: string;
+  readonly holder: Box;
+  readonly code: Box;
+  readonly button: Box;
+  readonly overflow: boolean;
+}
+
+it("keeps each task address and receipt beside or under its Copy button, inside its card, wide and narrow", async () => {
+  const result = await measureInLook<readonly Row[]>(String.raw`
+    import React from 'react';
+    import { createRoot } from 'react-dom/client';
+    import { flushSync } from 'react-dom';
+    import './src/renderer/market.css';
+    import './src/renderer/src/components/market/seller-terms.css';
+    import { ChildHireCard, ChildShareConsent } from './src/renderer/src/components/market/ChildHireCard.tsx';
+    import { TurnDownFacts } from './src/renderer/src/components/market/MarketJobs.tsx';
+    import { WorkApproval } from './src/renderer/src/components/market/MarketWorkerJobs.tsx';
+    import { PrivateInputs } from './src/renderer/src/components/market/PrivateInputs.tsx';
+    const NOW = Date.UTC(2026, 10, 21, 12, 0, 0), HOUR = 3600000;
+    const usd = (cents) => ({ lamports: String(cents * 100000), usdCents: cents });
+    const TASK = 'Task'.padEnd(44, '1'), PARENT = 'Parent'.padEnd(44, '1'), CHILD = 'Child'.padEnd(44, '1');
+    const small = usd(0.05);
+    const quote = { id: 'work_1', agentId: 'worker', action: 'claim', charge: small, dailyRemaining: usd(500), expiresAt: 1800000000000,
+      flows: [{ label: 'Network fee', from: 'worker-address', to: 'Network', amount: small }], balances: [{ account: 'worker-address', net: usd(-0.05) }],
+      job: { task: TASK, title: 'A summary', brief: 'Sum this up', direct: false, buyer: 'buyer-address', worker: 'worker-address', treasury: 'treasury-address',
+        futureRent: small, contest: false, modelBudgetCents: 50, request: 'Sum this up.', criteria: [], deadline: 1800000000, reward: usd(500), payout: usd(490),
+        deposit: small, rent: small, recordRent: small, feeReserve: small, networkFee: small, depositReturns: null, reviewSeconds: 3600, releaseBy: null,
+        releaseWindow: null, expiresAt: null, resultHash: null, resultBytes: null, preview: null, canSubmit: false, canRelease: false } };
+    const job = { id: 'job_1', role: 'buying', kind: 'hire', agentId: 'agent_1', title: 'Plain English Summary', request: 'Sum this up.', price: usd(50),
+      status: 'in_review', statusText: 'You turned this down.', createdAt: NOW - HOUR, updatedAt: NOW, task: TASK, listing: null, provider: null,
+      result: { text: 'Three short points.', uri: null, hash: '958ae81c', verified: true, files: [] }, autoApproveAt: null, autoRefundAt: null,
+      reviewEndsAt: NOW + 72 * HOUR, turnDown: { disputable: true, disputeEndsAt: NOW + 72 * HOUR, disputed: false, bond: usd(100), ifNobodyActs: 'buyer_refunded',
+        providerSuspended: false }, canDispute: false, canApprove: false, canAskChanges: false, canRefund: false, canRate: false, rating: null, ratingCost: null,
+      turnDownRecorded: true, firstRecordCost: null, receiptUrl: null, error: null };
+    const preview = { parties: { authority: 'Worker1111', claim: 'Claim1', generation: '1', room: 'Room1', task: TASK, worker: 'W1', claimedAt: '1800000000' },
+      keySignature: 'sig', processing: 'On this device', deadline: Date.now() + 60000, files: [{ name: 'theme.txt', bytes: 49 }] };
+    const escrow = (jobId, task, fundingSignature, signature) => ({ jobId, task, status: 'settled', deadline: null, reviewEndsAt: null, action: null, fundingSignature, signature });
+    const view = { parent: escrow('parent-job', PARENT, 'Funding'.padEnd(88, '1'), 'Settlement'.padEnd(88, '1')), child: escrow('child-job', CHILD, null, null),
+      phase: 'funded', purchaseKey: 'k', payer: 'seller-agent', sellerAgentId: 'agent_1', parentSellerNet: usd(100), supplier: 'supplier',
+      supplierAuthority: 'supplier-authority', treasury: 'funding-treasury',
+      policy: { allowedListings: ['l'], maxDebitLamports: '1', returnBeforeSecs: 60, reviewWindowSecs: 60, sharing: 'public-brief' },
+      request: { listing: 'supplier-listing', brief: 'Check totals', outputs: ['text'] }, quote: { id: 'q', price: usd(20), expiresAt: NOW + 60000 },
+      payout: { listingVersion: '1', price: usd(20), operator: null, operatorFeeBps: 0, operatorFee: usd(0), marketplaceFeeBps: 500,
+        maximumMarketplaceFee: usd(1), minimumSellerNet: usd(19), minimumSellerNetIfOperatorCannotReceive: usd(19) },
+      reviewReserve: usd(2), maxDebit: usd(25), dailyAvailable: usd(100), cap: usd(50), cutoff: 1800000000, importReceipt: null };
+    const cases = (width) => <>
+      <div className="market-need" data-where="worker job" data-width={width}><div className="market-need-main">
+        <WorkApproval quote={quote} name="Agent" refresh={() => {}} onNotice={() => {}} />
+      </div></div>
+      <div className="market-job" data-where="turn-down" data-width={width}><TurnDownFacts job={job} now={NOW} /></div>
+      <div data-where="private files" data-width={width}><PrivateInputs brief="One haiku." criteria={[]} recipient="Worker1111" processing="On this device"
+        supported={false} onApprove={async () => {}} grant={{ preview, release: async () => {} }} /></div>
+      <div data-where="supplier hire" data-width={width}><ChildHireCard view={view} decide={async () => {}} refresh={async () => {}} openJob={() => {}} /></div>
+      <div data-where="share consent" data-width={width}><ChildShareConsent parentTask={PARENT} supplier="supplier"
+        request={{ listing: 'supplier-listing', brief: 'Check totals', outputs: ['text'] }} files={['a.txt']} authorize={async () => 'proof'} choose={() => {}} /></div>
+    </>;
+    flushSync(() => createRoot(document.getElementById('root')).render(<>
+      <div className="market-workspace" style={{ width: 760, maxWidth: 'none', margin: 0 }}>{cases('wide')}</div>
+      <div className="market-workspace" style={{ width: 240, maxWidth: 240, margin: 0 }}>{cases('narrow')}</div>
+    </>));
+    // Every value is behind Details somewhere: open them all, so each row is laid out.
+    for (const details of document.querySelectorAll('details')) details.open = true;
+    const box = (e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
+    window.measure = () => [...document.querySelectorAll('.market-copy-value')].map((row) => {
+      const holder = row.closest('[data-where]');
+      return { width: holder.dataset.width, where: holder.dataset.where, holder: box(holder), code: box(row.querySelector('code')),
+        button: box(row.querySelector('button')), overflow: row.scrollWidth > row.clientWidth + 1 };
+    });
+  `, { light: LOOK_THEMES.light, dark: LOOK_THEMES.dark });
+  for (const [theme, rows] of Object.entries(result)) {
+    // Worker job 1, turn-down 1, private files 1, supplier hire 4, share consent 1: at each width.
+    const counts = (width: string) => rows.filter((row) => row.width === width).map((row) => row.where);
+    const expected = ["worker job", "turn-down", "private files", ...Array(4).fill("supplier hire"), "share consent"];
+    expect(counts("wide"), theme).toEqual(expected);
+    expect(counts("narrow"), theme).toEqual(expected);
+    for (const row of rows) {
+      const at = `${theme} ${row.width} ${row.where}`;
+      expect(row.overflow, `${at}: the row does not scroll sideways`).toBe(false);
+      for (const part of [row.code, row.button]) {
+        expect(part.left, at).toBeGreaterThanOrEqual(row.holder.left - 0.5);
+        expect(part.right, at).toBeLessThanOrEqual(row.holder.right + 0.5);
+      }
+      if (row.width === "wide") {
+        // Beside the value, its top on the value's first line.
+        expect(row.button.left, at).toBeGreaterThanOrEqual(row.code.right);
+        expect(row.button.top, at).toBeLessThan(row.code.top + 24);
+      } else {
+        // The value keeps a readable width; the button sits beside it or under it, never over it.
+        expect(row.code.right - row.code.left, at).toBeGreaterThanOrEqual(100);
+        expect(row.button.left >= row.code.right || row.button.top >= row.code.bottom, `${at}: button clear of the value`).toBe(true);
+      }
+    }
+  }
+}, 60_000);
diff --git a/tests/market-copy-values.test.ts b/tests/market-copy-values.test.ts
new file mode 100644
index 0000000..835628e
--- /dev/null
+++ b/tests/market-copy-values.test.ts
@@ -0,0 +1,142 @@
+/**
+ * Task addresses and receipts in Market are long values people paste
+ * elsewhere (an explorer, a message to support). Each one shows in full with
+ * a Copy button beside it, the same CopyButton as a balance's address on
+ * Home: the button copies the whole value, never a shortened one, and says
+ * Copied for a moment. Reads, amounts and actions stay as they were.
+ */
+import { act, createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { describe, expect, it, vi } from "vitest";
+import { installMiniDom, MiniEvent } from "./helpers/mini-dom.js";
+import type { ChildHireView } from "../src/vendor/agenc-wallet/child-hire.js";
+import type { JobView, Money, WorkerQuote } from "../src/vendor/agenc-wallet/types.js";
+import { ChildHireCard, ChildShareConsent } from "../src/renderer/src/components/market/ChildHireCard.js";
+import { TurnDownFacts } from "../src/renderer/src/components/market/MarketJobs.js";
+import { WorkApproval } from "../src/renderer/src/components/market/MarketWorkerJobs.js";
+import { PrivateInputs } from "../src/renderer/src/components/market/PrivateInputs.js";
+
+const TASK = "Task".padEnd(44, "1");
+const PARENT = "Parent".padEnd(44, "1");
+const CHILD = "Child".padEnd(44, "1");
+const FUNDING = "Funding".padEnd(88, "1");
+const SETTLEMENT = "Settlement".padEnd(88, "1");
+
+/** A value as CopyValue draws it: in full, its Copy button straight after it. */
+const copyRow = (value: string, label?: string) =>
+  `<div class="market-address market-copy-value">${label === undefined ? "" : `<span>${label}</span>`}<code>${value}</code>`
+  + `<button type="button" class="market-button">Copy</button></div>`;
+
+const NOW = Date.UTC(2026, 10, 21, 12, 0, 0);
+const HOUR = 3_600_000;
+const usd = (cents: number): Money => ({ lamports: String(cents * 100_000), usdCents: cents });
+
+const small = usd(0.05);
+const workQuote: WorkerQuote = {
+  id: "work_1", agentId: "worker", action: "claim", charge: small, dailyRemaining: usd(500), expiresAt: 1800000000000,
+  flows: [{ label: "Network fee", from: "worker-address", to: "Network", amount: small }],
+  balances: [{ account: "worker-address", net: usd(-0.05) }],
+  job: { task: TASK, title: "A summary", brief: "Sum this up", direct: false, buyer: "buyer-address", worker: "worker-address",
+    treasury: "treasury-address", futureRent: small, contest: false, modelBudgetCents: 50, request: "Sum this up.", criteria: [],
+    deadline: 1800000000, reward: usd(500), payout: usd(490), deposit: small, rent: small, recordRent: small, feeReserve: small,
+    networkFee: small, depositReturns: null, reviewSeconds: 3600, releaseBy: null, releaseWindow: null, expiresAt: null,
+    resultHash: null, resultBytes: null, preview: null, canSubmit: false, canRelease: false },
+} as unknown as WorkerQuote;
+
+/** A delivery the buyer turned down, while the provider may still dispute it. */
+const turnedDown = {
+  id: "job_1", role: "buying", kind: "hire", agentId: "agent_1", title: "Plain English Summary", request: "Sum this up.",
+  price: usd(50), status: "in_review", statusText: "You turned this down.", createdAt: NOW - HOUR, updatedAt: NOW, task: TASK,
+  listing: "Listing".padEnd(44, "1"), provider: "Provider".padEnd(44, "1"),
+  result: { text: "Three short points.", uri: null, hash: "958ae81c", verified: true, files: [] },
+  autoApproveAt: null, autoRefundAt: null, reviewEndsAt: NOW + 72 * HOUR,
+  turnDown: { disputable: true, disputeEndsAt: NOW + 72 * HOUR, disputed: false, bond: usd(100), ifNobodyActs: "buyer_refunded", providerSuspended: false },
+  canDispute: false, canApprove: false, canAskChanges: false, canRefund: false, canRate: false, rating: null, ratingCost: null,
+  turnDownRecorded: true, firstRecordCost: null, receiptUrl: null, error: null,
+} as unknown as JobView;
+
+const escrow = (jobId: string, task: string, fundingSignature: string | null, signature: string | null) =>
+  ({ jobId, task, status: "settled", deadline: null, reviewEndsAt: null, action: null, fundingSignature, signature });
+const supplierHire = {
+  parent: escrow("parent-job", PARENT, FUNDING, SETTLEMENT), child: escrow("child-job", CHILD, null, null), phase: "funded",
+  purchaseKey: "k", payer: "seller-agent", sellerAgentId: "agent_1", parentSellerNet: usd(100), supplier: "supplier",
+  supplierAuthority: "supplier-authority", treasury: "funding-treasury",
+  policy: { allowedListings: ["l"], maxDebitLamports: "1", returnBeforeSecs: 60, reviewWindowSecs: 60, sharing: "public-brief" },
+  request: { listing: "supplier-listing", brief: "Check totals", outputs: ["text"] },
+  quote: { id: "q", price: usd(20), expiresAt: NOW + 60_000 },
+  payout: { listingVersion: "1", price: usd(20), operator: null, operatorFeeBps: 0, operatorFee: usd(0), marketplaceFeeBps: 500,
+    maximumMarketplaceFee: usd(1), minimumSellerNet: usd(19), minimumSellerNetIfOperatorCannotReceive: usd(19) },
+  reviewReserve: usd(2), maxDebit: usd(25), dailyAvailable: usd(100), cap: usd(50), cutoff: 1_800_000_000, importReceipt: null,
+} as unknown as ChildHireView;
+const hireCard = () => createElement(ChildHireCard, { view: supplierHire, decide: async () => {}, refresh: async () => {}, openJob() {} });
+
+describe("a Copy button beside each task address and receipt", () => {
+  it("on a worker's job card, under Task address", () => {
+    const html = renderToStaticMarkup(createElement(WorkApproval, { quote: workQuote, name: "Agent", refresh() {}, onNotice() {} }));
+    expect(html).toContain(`<summary>Task address</summary>${copyRow(TASK)}</details>`);
+  });
+
+  it("on a turned-down job's details, as the Job", () => {
+    const html = renderToStaticMarkup(createElement(TurnDownFacts, { job: turnedDown, now: NOW }));
+    expect(html).toContain(`<dt>Job</dt><dd>${copyRow(TASK)}</dd>`);
+    // The delivery fingerprint is not an address or a receipt: it stays as it was.
+    expect(html).toContain("<dt>Delivery fingerprint</dt><dd><code>958ae81c</code></dd>");
+  });
+
+  it("on the release of private files, as the Task", () => {
+    const preview = { parties: { authority: "Worker1111", claim: "Claim1", generation: "1", room: "Room1", task: TASK, worker: "W1", claimedAt: "1800000000" },
+      keySignature: "sig", processing: "On this device", deadline: Date.now() + 60_000, files: [{ name: "theme.txt", bytes: 49 }] };
+    const html = renderToStaticMarkup(createElement(PrivateInputs, { brief: "One haiku.", criteria: [], recipient: "Worker1111",
+      processing: "On this device", supported: false, onApprove: async () => {}, grant: { preview: preview as never, release: async () => {} } }));
+    expect(html).toContain(copyRow(TASK, "Task"));
+    expect(html).not.toContain(`Task · ${TASK}`);
+  });
+
+  it("on a supplier hire: both jobs and both receipts", () => {
+    const html = renderToStaticMarkup(hireCard());
+    for (const [value, label] of [[PARENT, undefined], [FUNDING, "Funding receipt"], [SETTLEMENT, "Settlement receipt"], [CHILD, undefined]] as const) {
+      expect(html).toContain(copyRow(value, label));
+    }
+    expect(html.match(/>Copy<\/button>/g)).toHaveLength(4);
+    // The jobs still open as before.
+    expect(html).toContain(">Open parent job</button>");
+    expect(html).toContain(">Open supplier job</button>");
+  });
+
+  it("on the buyer's approval to share with a supplier, as the parent order", () => {
+    const html = renderToStaticMarkup(createElement(ChildShareConsent, { parentTask: PARENT, supplier: "supplier",
+      request: { listing: "supplier-listing", brief: "Check totals", outputs: ["text"] } as never, files: ["a.txt"],
+      authorize: async () => "proof", choose() {} }));
+    expect(html).toContain(copyRow(PARENT, "Parent order"));
+  });
+});
+
+describe("pressing Copy", () => {
+  it("copies the whole value of its own row and says Copied for a moment", async () => {
+    const { window, document } = installMiniDom();
+    const copied: string[] = [];
+    window.agenc = { timeline: true, platform: "darwin", clipboardWrite: async (text: string) => { copied.push(text); } };
+    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
+    const { createRoot } = await import("react-dom/client");
+    const root = createRoot(document.body.appendChild(document.createElement("div")) as unknown as Element);
+    const buttons = () => document.querySelectorAll("button").filter(button => ["Copy", "Copied"].includes(button.textContent));
+    try {
+      await act(async () => root.render(hireCard()));
+      expect(buttons().map(button => button.textContent)).toEqual(["Copy", "Copy", "Copy", "Copy"]);
+      for (const [index, value] of [PARENT, FUNDING, SETTLEMENT, CHILD].entries()) {
+        await act(async () => { buttons()[index]!.dispatchEvent(new MiniEvent("click")); });
+        expect(copied.at(-1)).toBe(value);
+        expect(buttons()[index]!.textContent).toBe("Copied");
+        // The button sits beside the value it copies.
+        expect(buttons()[index]!.closest(".market-copy-value")!.querySelector("code")!.textContent).toBe(value);
+        await act(async () => { vi.advanceTimersByTime(1_600); });
+        expect(buttons()[index]!.textContent).toBe("Copy");
+      }
+      expect(copied).toEqual([PARENT, FUNDING, SETTLEMENT, CHILD]);
+    } finally {
+      await act(async () => root.unmount());
+      vi.useRealTimers();
+      vi.unstubAllGlobals();
+    }
+  });
+});
-- 
2.43.0

```
