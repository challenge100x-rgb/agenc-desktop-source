# Reset Appearance settings to defaults: delivery

PR: https://github.com/tetsuo-ai/agenc-desktop-source/pull/31
Task: 2kzRbiabeWJe6yVJHwxJuLLgAy8NCCfyXjDFznQWjSqf ("Reset Appearance settings to defaults")
Branch: https://github.com/challenge100x-rgb/agenc-desktop-source/tree/reset-appearance (commit a620ce3a6047b5cdc9b83b6c65ee5a16386f30eb, on main 68ece88)

## Summary

1. Settings > Appearance ends with a "Reset to defaults…" row; the first press only asks, and Cancel or Escape changes nothing.
2. Reset puts every Appearance and Code setting (theme, cost in Goals, writing cursor, UI size, glass, palette, interface colors, code font size, line numbers, wrap) back to its new-install value, saves it, and the app redraws at once.
3. The values come from one place, `APPEARANCE_DEFAULTS` in settings.ts, which `loadSettings` also falls back to; other settings stay as they are, and Settings search finds the row.

## Acceptance points

- It asks once. Cancel changes nothing: the button turns into "Cancel" and "Reset" with the question "Reset every Appearance and Code setting? Your other settings stay as they are." Focus moves to Cancel; Cancel and Escape go back with no change and give the focus back to the button. The window test checks no settings change was made.
- Reset puts every Appearance and Code setting back and the app redraws at once: `resetAppearance(settings)` returns the settings with `APPEARANCE_DEFAULTS` over them, passed to the same `onChangeSettings` the other rows use (App saves and `applyTheme` runs). The window test checks the stored values, the switches, and the drawn theme (theme-dark, no glass, no wrap or line numbers, palette forest, caret, `--code-font`).
- Defaults come from one place in settings.ts: `loadSettings` reads its fallbacks (`readNumber`, `readFlag`, palette, `readAppTheme`) from `APPEARANCE_DEFAULTS`; a test checks a fresh install reads exactly those values and that the list covers every Appearance and Code control.
- Other settings stay as they are; the row is found by Settings search: tests check name, folder, notifications, send key, shortcuts and goal limits are kept, and that "reset", "defaults" and "restore appearance" find `appearance.reset`.

## Checks

- `tsc --noEmit` for tsconfig.web.json and tsconfig.node.json: pass.
- New: `tests/appearance-reset.test.ts` (7 tests) and `tests/appearance-reset-behavior.test.ts` (Electron, real SettingsView): pass; the window test fails if Reset does nothing.
- 50 test files touching settings, SettingsView and styles: 505 passed. Window tests `settings-selectors-behavior`, `settings-search-behavior`, `settings-row-align-electron`: pass.
- Only `src/renderer` and `tests/` change.

## Patch

The complete change, to apply with `git am` on main 68ece88:

```diff
From a620ce3a6047b5cdc9b83b6c65ee5a16386f30eb Mon Sep 17 00:00:00 2001
From: Claude <noreply@anthropic.com>
Date: Sat, 19 Dec 2026 15:03:07 +0000
Subject: [PATCH] Add Reset to defaults to Settings > Appearance

After trying themes, colors and sizes there was no way back. The last row of
Appearance now asks once (Cancel or Escape changes nothing), then puts every
Appearance and Code setting back to its new-install value and the app redraws
at once. The values live in one place, APPEARANCE_DEFAULTS in settings.ts,
which loadSettings also falls back to. Other settings are kept, and Settings
search finds the row.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
---
 src/renderer/src/components/SettingsView.tsx |  62 ++++++++-
 src/renderer/src/settings.ts                 |  57 ++++++--
 src/renderer/styles.css                      |   8 ++
 tests/appearance-reset-behavior.test.ts      | 139 +++++++++++++++++++
 tests/appearance-reset.test.ts               | 120 ++++++++++++++++
 5 files changed, 377 insertions(+), 9 deletions(-)
 create mode 100644 tests/appearance-reset-behavior.test.ts
 create mode 100644 tests/appearance-reset.test.ts

diff --git a/src/renderer/src/components/SettingsView.tsx b/src/renderer/src/components/SettingsView.tsx
index 18a8e90..a379392 100644
--- a/src/renderer/src/components/SettingsView.tsx
+++ b/src/renderer/src/components/SettingsView.tsx
@@ -35,6 +35,7 @@ import {
   DEFAULT_SHORTCUT_RECONNECT,
   DEFAULT_SHORTCUT_MODEL_PICKER,
   PALETTES,
+  resetAppearance,
 } from "../settings.js";
 import { cleanPersonName, PERSON_NAME_MAX_LENGTH } from "../../../shared/personName.js";
 import type { AvatarChoice } from "../avatar.js";
@@ -244,6 +245,10 @@ const CODE_ROWS = settingRows("appearance", {
   wrap: { name: "Wrap long lines", desc: "Wrap long code lines instead of scrolling horizontally.", also: ["word wrap"] },
 });
 
+const APPEARANCE_RESET_ROWS = settingRows("appearance", {
+  reset: { name: "Reset to defaults", desc: "Put every Appearance and Code setting back to how a new install has it.", also: ["reset", "restore", "defaults", "undo theme"] },
+});
+
 const SHORTCUT_ROWS = settingRows("shortcuts", {
   newSession: { name: "New session", desc: "Start with your session defaults.", also: ["new chat"] },
   reconnect: { name: "Reconnect to the daemon", desc: "Reconnect without restarting the daemon." },
@@ -302,7 +307,7 @@ export const SETTINGS_SEARCH_ROWS: Readonly<Record<SettingsNavSection, readonly
   providers: rowsOf(PROVIDER_ROWS, PROVIDER_PANE_ROWS, PROVIDER_CARD_ROWS, SUBAGENT_ROWS),
   connections: rowsOf(CONNECTION_ROWS),
   whisper: rowsOf(WHISPER_ROWS),
-  appearance: rowsOf(APPEARANCE_ROWS, INTERFACE_COLOR_ROWS, CODE_ROWS),
+  appearance: rowsOf(APPEARANCE_ROWS, INTERFACE_COLOR_ROWS, CODE_ROWS, APPEARANCE_RESET_ROWS),
   shortcuts: rowsOf(SHORTCUT_ROWS),
   git: rowsOf(GIT_ROWS, GIT_PROJECT_ROWS),
   market: rowsOf(MARKET_ROWS),
@@ -439,6 +444,58 @@ function Row({ setting, note, title, desc, children }: RowProps): ReactNode {
   );
 }
 
+/**
+ * Settings > Appearance's last row. The first press only asks; Reset then puts
+ * every Appearance and Code setting back to settings.ts's APPEARANCE_DEFAULTS,
+ * and Cancel (or Escape) leaves everything as it was.
+ */
+function ResetAppearanceRow({ onReset }: { readonly onReset: () => void }): ReactNode {
+  const [asking, setAsking] = useState(false);
+  const askRef = useRef<HTMLButtonElement | null>(null);
+  const cancelRef = useRef<HTMLButtonElement | null>(null);
+  const answered = useRef(false);
+  useEffect(() => {
+    if (asking) cancelRef.current?.focus();
+    else if (answered.current) askRef.current?.focus();
+  }, [asking]);
+  const close = (reset: boolean): void => {
+    answered.current = true;
+    setAsking(false);
+    if (reset) onReset();
+  };
+  return (
+    <Row
+      setting={APPEARANCE_RESET_ROWS.reset}
+      desc={asking ? "Reset every Appearance and Code setting? Your other settings stay as they are." : undefined}
+    >
+      {asking ? (
+        <div
+          className="setting-reset-confirm"
+          role="group"
+          aria-label="Reset Appearance settings to defaults?"
+          onKeyDown={(event) => {
+            if (event.key === "Escape") {
+              event.stopPropagation();
+              close(false);
+            }
+          }}
+        >
+          <button ref={cancelRef} type="button" className="btn-secondary" onClick={() => close(false)}>
+            Cancel
+          </button>
+          <button type="button" className="btn-danger" onClick={() => close(true)}>
+            Reset
+          </button>
+        </div>
+      ) : (
+        <button ref={askRef} type="button" className="btn-secondary" onClick={() => setAsking(true)}>
+          Reset to defaults…
+        </button>
+      )}
+    </Row>
+  );
+}
+
 /**
  * A bounded numeric setting. Typing edits a draft: a value already inside
  * the bounds applies at once, so the spinner and a pasted value stay live,
@@ -1787,6 +1844,9 @@ export function SettingsView({
                     />
                   </Row>
                 </div>
+                <div className="settings-group">
+                  <ResetAppearanceRow onReset={() => onChangeSettings(resetAppearance(settings))} />
+                </div>
               </>
             )}
 
diff --git a/src/renderer/src/settings.ts b/src/renderer/src/settings.ts
index 903626e..c4f20a6 100644
--- a/src/renderer/src/settings.ts
+++ b/src/renderer/src/settings.ts
@@ -131,6 +131,41 @@ export const PALETTES: readonly { readonly id: PaletteId; readonly label: string
   { id: "mono", label: "Mono" },
 ];
 
+/**
+ * What every Settings > Appearance and Code control holds on a new install.
+ * loadSettings falls back to these, and Reset to defaults puts them back, so
+ * there is no second copy to drift.
+ */
+export const APPEARANCE_DEFAULTS = {
+  appTheme: "dark",
+  showCostInGoals: false,
+  caretStyle: resolveCaretStyle(null),
+  uiFontSize: 13,
+  glassTheme: false,
+  palette: "forest",
+  interfaceColors: resolveInterfaceColors(null),
+  codeFontSize: 12,
+  codeLineNumbers: false,
+  codeWrap: false,
+} as const satisfies Pick<
+  AppSettings,
+  | "appTheme"
+  | "showCostInGoals"
+  | "caretStyle"
+  | "uiFontSize"
+  | "glassTheme"
+  | "palette"
+  | "interfaceColors"
+  | "codeFontSize"
+  | "codeLineNumbers"
+  | "codeWrap"
+>;
+
+/** The settings with every Appearance and Code choice back at its new-install value; the rest kept. */
+export function resetAppearance(settings: AppSettings): AppSettings {
+  return { ...settings, ...APPEARANCE_DEFAULTS };
+}
+
 const KEYS = {
   personName: "agenc-desktop:person-name",
   defaultCwd: "agenc-desktop:last-cwd",
@@ -258,19 +293,19 @@ export function loadSettings(): AppSettings {
     // On unless the user turned it off; Light is the default session mode.
     defaultLightMode: read(KEYS.defaultLightMode) !== "0",
     quickStart: read(KEYS.quickStart) !== "0",
-    glassTheme: read(KEYS.glassTheme) === "1",
+    glassTheme: readFlag(KEYS.glassTheme, APPEARANCE_DEFAULTS.glassTheme),
     appTheme: readAppTheme(),
     interfaceColors,
-    uiFontSize: readNumber(KEYS.uiFontSize, 13, 12, 18),
+    uiFontSize: readNumber(KEYS.uiFontSize, APPEARANCE_DEFAULTS.uiFontSize, 12, 18),
     caretStyle: resolveCaretStyle(read(KEYS.caretStyle)),
-    codeFontSize: readNumber(KEYS.codeFontSize, 12, 10, 18),
-    codeWrap: read(KEYS.codeWrap) === "1",
-    codeLineNumbers: read(KEYS.codeLineNumbers) === "1",
+    codeFontSize: readNumber(KEYS.codeFontSize, APPEARANCE_DEFAULTS.codeFontSize, 10, 18),
+    codeWrap: readFlag(KEYS.codeWrap, APPEARANCE_DEFAULTS.codeWrap),
+    codeLineNumbers: readFlag(KEYS.codeLineNumbers, APPEARANCE_DEFAULTS.codeLineNumbers),
     palette:
-      palette !== null && PALETTE_IDS.includes(palette) ? palette : "forest",
+      palette !== null && PALETTE_IDS.includes(palette) ? palette : APPEARANCE_DEFAULTS.palette,
     notifications: read(KEYS.notifications) !== "0",
     linkPreviews: read(KEYS.linkPreviews) === "1",
-    showCostInGoals: read(KEYS.showCostInGoals) === "1",
+    showCostInGoals: readFlag(KEYS.showCostInGoals, APPEARANCE_DEFAULTS.showCostInGoals),
     modifiedSend: read(KEYS.modifiedSend) === "1",
     shortcutNewSession:
       read(KEYS.shortcutNewSession) ?? DEFAULT_SHORTCUT_NEW_SESSION,
@@ -408,7 +443,13 @@ function readAppTheme(): "system" | "light" | "dark" {
   const legacy = read(KEYS.darkMode);
   if (legacy === "1") return "dark";
   if (legacy === "0") return "system";
-  return "dark";
+  return APPEARANCE_DEFAULTS.appTheme;
+}
+
+/** A switch saved as "1" or "0"; anything else, or nothing, is its default. */
+function readFlag(key: string, fallback: boolean): boolean {
+  const raw = read(key);
+  return raw === "1" ? true : raw === "0" ? false : fallback;
 }
 
 function readNumber(key: string, fallback: number, min: number, max: number): number {
diff --git a/src/renderer/styles.css b/src/renderer/styles.css
index 3dffa16..ee0c9c7 100644
--- a/src/renderer/styles.css
+++ b/src/renderer/styles.css
@@ -4196,6 +4196,14 @@ html:root .settings-app .settings-group.xp-group > .xp-head {
   box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.06);
 }
 
+/* Settings > Appearance > Reset to defaults: the question's two answers, side by side. */
+.setting-reset-confirm {
+  display: flex;
+  flex-wrap: wrap;
+  justify-content: flex-end;
+  gap: 8px;
+}
+
 .setting-cwd {
   display: flex;
   gap: 8px;
diff --git a/tests/appearance-reset-behavior.test.ts b/tests/appearance-reset-behavior.test.ts
new file mode 100644
index 0000000..341bc80
--- /dev/null
+++ b/tests/appearance-reset-behavior.test.ts
@@ -0,0 +1,139 @@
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
+// The real Settings > Appearance in an isolated Chromium profile, with a fake bridge that answers nothing. The fixture
+// saves and applies a change the way App does, so the test sees what the person sees.
+it("asks once, keeps everything on Cancel, and Reset puts Appearance and Code back at once", async () => {
+  const directory = await mkdtemp(join(tmpdir(), "agenc-appearance-reset-"));
+  try {
+    await build({
+      stdin: { contents: String.raw`
+        import React from 'react';
+        import {createRoot} from 'react-dom/client';
+        import {flushSync} from 'react-dom';
+        import {SettingsView} from './src/renderer/src/components/SettingsView.tsx';
+        import {APPEARANCE_DEFAULTS,loadSettings,saveSettings,applyTheme} from './src/renderer/src/settings.ts';
+        import './src/renderer/styles.css';
+        const root=createRoot(document.getElementById('root'));
+        const pending=()=>new Promise(()=>{});
+        const known={platform:'darwin',timeline:true,whisper:undefined,setMenuShortcuts:async()=>{},setNativeTheme:async()=>{},setZoomFactor:async()=>{}};
+        window.agenc=new Proxy(known,{get:(target,name)=>name in target?target[name]:typeof name==='string'&&/^on[A-Z]/.test(name)?()=>()=>{}:()=>pending()});
+        const snapshot={appVersion:'0.0.0',sessions:[],providers:[],defaultProvider:'',connected:true};
+        saveSettings({...loadSettings(),appTheme:'light',showCostInGoals:true,caretStyle:'block',uiFontSize:16,glassTheme:true,
+          palette:'ocean',interfaceColors:'midnight',codeFontSize:15,codeLineNumbers:true,codeWrap:true,
+          personName:'Ada',notifications:false,modifiedSend:true,goalMaxHours:3});
+        let settings=loadSettings();applyTheme(settings);
+        const changes=[];
+        const render=()=>flushSync(()=>root.render(<SettingsView initialSection="appearance" snapshot={snapshot} settings={settings}
+          avatarChoice={{kind:'default',index:0}}
+          onChangeSettings={next=>{settings=next;changes.push(next);saveSettings(next);applyTheme(next);render();}} onChangeAvatar={()=>{}}
+          onReconnect={async()=>{}} onReloadDaemon={async()=>{}} projectCwd={null} onOpenPlugins={()=>{}} onBack={()=>{}}
+          openaiAuthMode={null} openaiAuthModeKnown={true} credentialGeneration={0} openaiCredentialGeneration={0}
+          onProviderCredentialChanged={()=>{}} onOpenAiAuthRefresh={async()=>{}}/>));
+        render();
+        const row=()=>document.querySelector('[data-setting="appearance.reset"]');
+        const button=text=>[...row().querySelectorAll('button')].find(node=>node.textContent.trim()===text);
+        const pick=keys=>Object.fromEntries(keys.map(key=>[key,settings[key]]));
+        window.fixture={
+          click:text=>{button(text).click();},
+          focusAsk:()=>button('Reset to defaults…').focus(),
+          snap:()=>{
+            const html=document.documentElement,style=getComputedStyle(html);
+            const box=row().getBoundingClientRect(),scroll=document.querySelector('.settings-scroll');
+            const after=[...document.querySelectorAll('.settings-scroll [data-setting]')].map(node=>node.getAttribute('data-setting'));
+            return {
+              buttons:[...row().querySelectorAll('button')].map(node=>node.textContent.trim()),
+              desc:row().querySelector('.setting-desc')?.textContent??null,
+              focus:document.activeElement?.textContent?.trim()??null,
+              last:after.at(-1),changes:changes.length,
+              appearance:pick(Object.keys(APPEARANCE_DEFAULTS)),defaults:APPEARANCE_DEFAULTS,
+              others:pick(['personName','notifications','modifiedSend','goalMaxHours']),
+              stored:loadSettings(),
+              drawn:{dark:html.classList.contains('theme-dark'),glass:html.classList.contains('theme-glass'),wrap:html.classList.contains('code-wrap'),
+                linenos:html.classList.contains('code-linenos'),palette:html.dataset.palette,caret:html.dataset.caretStyle,
+                codeFont:style.getPropertyValue('--code-font').trim(),switches:[...document.querySelectorAll('.settings-scroll [role="switch"]')].map(node=>[node.getAttribute('aria-label'),node.getAttribute('aria-checked')])},
+              inside:box.right<=scroll.getBoundingClientRect().right+1,
+            };
+          },
+        };
+      `, resolveDir: repo, loader: "jsx", sourcefile: "appearance-reset-fixture.jsx" }, bundle: true, platform: "browser", format: "iife",
+      outfile: join(directory, "renderer.js"), logLevel: "silent",
+      loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".svg": "dataurl", ".png": "dataurl" } });
+    await writeFile(join(directory, "index.html"), '<!doctype html><html class="platform-mac tl-look"><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>html,body,#root{height:100%;margin:0}</style></head><body><div id="root"></div><script src="renderer.js"></script></body></html>');
+    await writeFile(join(directory, "main.cjs"), String.raw`
+      const {app,BrowserWindow,Menu}=require('electron');
+      app.setPath('userData',process.env.APPEARANCE_RESET_PROFILE);app.commandLine.appendSwitch('disable-gpu');
+      app.whenReady().then(async()=>{
+        Menu.setApplicationMenu(null);
+        const win=new BrowserWindow({width:900,height:800,show:false,paintWhenInitiallyHidden:true,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
+        const errors=[];win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message)});
+        win.webContents.session.webRequest.onBeforeRequest((request,cb)=>cb({cancel:/^(https?|wss?):/i.test(request.url)}));
+        const js=source=>win.webContents.executeJavaScript('(()=>{'+source+'})()',true);
+        const pause=(ms=120)=>new Promise(resolve=>setTimeout(resolve,ms));
+        const snap=()=>js('return window.fixture.snap();');
+        const click=async text=>{await js('window.fixture.click('+JSON.stringify(text)+');');await pause();};
+        const key=async keyCode=>{win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode});win.webContents.sendInputEvent({type:'keyUp',keyCode});await pause();};
+        try{
+          await win.loadFile(process.env.APPEARANCE_RESET_HTML);await pause(400);
+          const result={};
+          result.start=await snap();
+          await click('Reset to defaults…');result.asked=await snap();
+          await click('Cancel');result.cancelled=await snap();
+          await click('Reset to defaults…');await key('Escape');result.escaped=await snap();
+          await click('Reset to defaults…');await click('Reset');result.reset=await snap();
+          await click('Reset to defaults…');await click('Reset');result.again=await snap();
+          process.stdout.write('RESULT:'+JSON.stringify({...result,errors}));app.quit();
+        }catch(error){process.stderr.write(String(error.stack||error));app.exit(1);}
+      });
+    `);
+    const output = await new Promise<string>((resolveRun, reject) => {
+      const child = spawn(electron, [join(directory, "main.cjs")], { cwd: repo, env: {
+        ...process.env, ELECTRON_RUN_AS_NODE: "", APPEARANCE_RESET_PROFILE: join(directory, "profile"),
+        APPEARANCE_RESET_HTML: join(directory, "index.html"),
+      }, stdio: ["ignore", "pipe", "pipe"] });
+      let stdout = "", stderr = "";
+      const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`Appearance reset timed out: ${stderr}`)); }, 60_000);
+      child.stdout.on("data", (chunk) => { stdout += String(chunk); });
+      child.stderr.on("data", (chunk) => { stderr += String(chunk); });
+      child.on("error", (error) => { clearTimeout(timeout); reject(error); });
+      child.on("close", (code) => { clearTimeout(timeout); code === 0 ? resolveRun(stdout) : reject(new Error(`Appearance reset exited ${code}: ${stderr}`)); });
+    });
+    const marker = output.indexOf("RESULT:");
+    expect(marker).toBeGreaterThanOrEqual(0);
+    const result = JSON.parse(output.slice(marker + 7));
+    const changed = { appTheme: "light", showCostInGoals: true, caretStyle: "block", uiFontSize: 16, glassTheme: true,
+      palette: "ocean", interfaceColors: "midnight", codeFontSize: 15, codeLineNumbers: true, codeWrap: true };
+    const others = { personName: "Ada", notifications: false, modifiedSend: true, goalMaxHours: 3 };
+
+    // The row is the last of Appearance, inside the pane, and starts as one button.
+    expect(result.start).toMatchObject({ last: "appearance.reset", buttons: ["Reset to defaults…"], appearance: changed, others, changes: 0, inside: true });
+    expect(result.start.drawn).toMatchObject({ dark: false, glass: true, wrap: true, linenos: true, palette: "ocean", caret: "block", codeFont: "15px" });
+    // The first press only asks, once, and hands the focus to Cancel.
+    expect(result.asked).toMatchObject({ buttons: ["Cancel", "Reset"], focus: "Cancel", changes: 0, appearance: changed });
+    expect(result.asked.desc).toContain("Your other settings stay as they are");
+    // Cancel and Escape change nothing and give the focus back to the button.
+    for (const step of [result.cancelled, result.escaped]) {
+      expect(step).toMatchObject({ buttons: ["Reset to defaults…"], focus: "Reset to defaults…", changes: 0, appearance: changed, others });
+    }
+    // Reset: every Appearance and Code setting at its new-install value, saved, and drawn at once; the rest kept.
+    expect(result.reset).toMatchObject({ buttons: ["Reset to defaults…"], changes: 1, appearance: result.reset.defaults, others });
+    expect(result.reset.stored).toMatchObject({ ...result.reset.defaults, ...others });
+    expect(result.reset.drawn).toMatchObject({ dark: true, glass: false, wrap: false, linenos: false, palette: "forest",
+      caret: result.reset.defaults.caretStyle, codeFont: `${result.reset.defaults.codeFontSize}px` });
+    expect(Object.fromEntries(result.reset.drawn.switches)).toMatchObject({ "Show cost in Goals": "false", "Glass surfaces": "false",
+      "Show line numbers": "false", "Wrap long lines": "false" });
+    // Resetting defaults again is harmless.
+    expect(result.again).toMatchObject({ changes: 2, appearance: result.reset.defaults, others });
+    expect(result.errors).toEqual([]);
+  } finally {
+    await rm(directory, { recursive: true, force: true });
+  }
+}, 90_000);
diff --git a/tests/appearance-reset.test.ts b/tests/appearance-reset.test.ts
new file mode 100644
index 0000000..530ed4e
--- /dev/null
+++ b/tests/appearance-reset.test.ts
@@ -0,0 +1,120 @@
+// Settings > Appearance > Reset to defaults: every Appearance and Code setting
+// goes back to its new-install value, from the one list in settings.ts, and
+// nothing else moves.
+import { createElement } from "react";
+import { renderToStaticMarkup } from "react-dom/server";
+import { afterAll, describe, expect, it, vi } from "vitest";
+
+const stored = new Map<string, string>();
+const storage = {
+  getItem: (key: string) => stored.get(key) ?? null,
+  setItem: (key: string, value: string) => { stored.set(key, value); },
+  removeItem: (key: string) => { stored.delete(key); },
+};
+const agenc = new Proxy({ platform: "darwin", timeline: true } as Record<string, unknown>, {
+  get: (target, name: string) => (name in target ? target[name] : async () => undefined),
+});
+vi.stubGlobal("window", {
+  agenc,
+  location: { search: "" },
+  localStorage: storage,
+  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
+});
+vi.stubGlobal("localStorage", storage);
+afterAll(() => vi.unstubAllGlobals());
+
+const { APPEARANCE_DEFAULTS, loadSettings, resetAppearance, saveSettings } = await import("../src/renderer/src/settings.js");
+const { SettingsView, SECTIONS, settingsSearchEntries } = await import("../src/renderer/src/components/SettingsView.js");
+const { searchSettings } = await import("../src/renderer/src/settingsSearch.js");
+
+const APPEARANCE_KEYS = Object.keys(APPEARANCE_DEFAULTS).sort();
+
+/** Every setting a person can change in Appearance, set away from its default. */
+const CHANGED = {
+  appTheme: "light",
+  showCostInGoals: true,
+  caretStyle: "block",
+  uiFontSize: 16,
+  glassTheme: true,
+  palette: "ocean",
+  interfaceColors: "midnight",
+  codeFontSize: 15,
+  codeLineNumbers: true,
+  codeWrap: true,
+} as const;
+
+describe("Reset Appearance settings to defaults", () => {
+  it("covers every Appearance and Code control, and a new install reads exactly those values", () => {
+    expect(APPEARANCE_KEYS).toEqual(Object.keys(CHANGED).sort());
+    stored.clear();
+    const fresh = loadSettings();
+    expect(Object.fromEntries(APPEARANCE_KEYS.map((key) => [key, fresh[key as keyof typeof fresh]])))
+      .toEqual(APPEARANCE_DEFAULTS);
+  });
+
+  it("puts every Appearance and Code setting back and keeps the others", () => {
+    stored.clear();
+    const mine = {
+      ...loadSettings(),
+      ...CHANGED,
+      personName: "Ada",
+      defaultCwd: "/work",
+      notifications: false,
+      linkPreviews: true,
+      modifiedSend: true,
+      shortcutNewSession: "CommandOrControl+Shift+N",
+      goalMaxHours: 3,
+    };
+    expect(saveSettings(mine)).toBe(true);
+    const changed = loadSettings();
+    for (const key of APPEARANCE_KEYS) expect(changed[key as keyof typeof changed]).not.toEqual(APPEARANCE_DEFAULTS[key as keyof typeof APPEARANCE_DEFAULTS]);
+
+    const reset = resetAppearance(changed);
+    expect(reset).toEqual({ ...changed, ...APPEARANCE_DEFAULTS });
+    expect(saveSettings(reset)).toBe(true);
+    const reloaded = loadSettings();
+    expect(reloaded).toEqual(reset);
+    expect(reloaded).toMatchObject({ personName: "Ada", defaultCwd: "/work", notifications: false, linkPreviews: true,
+      modifiedSend: true, shortcutNewSession: "CommandOrControl+Shift+N", goalMaxHours: 3 });
+  });
+
+  it("does not change the settings it is given", () => {
+    stored.clear();
+    const mine = Object.freeze({ ...loadSettings(), ...CHANGED });
+    resetAppearance(mine);
+    expect(mine).toMatchObject(CHANGED);
+  });
+
+  it("is the last row of Appearance, a button that only asks", () => {
+    stored.clear();
+    const html = renderToStaticMarkup(createElement(SettingsView, {
+      snapshot: { appVersion: "0.0.0", sessions: [], providers: [] } as never,
+      settings: loadSettings(),
+      avatarChoice: { kind: "default", index: 0 } as never,
+      initialSection: "appearance",
+      onChangeSettings: () => { throw new Error("a render must not change settings"); },
+      onChangeAvatar: () => {},
+      onReconnect: async () => {},
+      onReloadDaemon: async () => {},
+      onOpenPlugins: () => {},
+      onBack: () => {},
+      openaiAuthMode: null,
+      openaiAuthModeKnown: true,
+      credentialGeneration: 0,
+      openaiCredentialGeneration: 0,
+      onProviderCredentialChanged: () => {},
+      onOpenAiAuthRefresh: async () => {},
+    }));
+    const rows = [...html.matchAll(/data-setting="(appearance\.[^"]+)"/g)].map((match) => match[1]);
+    expect(rows.at(-1)).toBe("appearance.reset");
+    const row = html.slice(html.indexOf('data-setting="appearance.reset"'));
+    expect(row).toContain("Reset to defaults");
+    expect(row).toContain(">Reset to defaults…</button>");
+    expect(row).not.toContain("btn-danger");
+  });
+
+  it.each(["reset", "defaults", "restore appearance"])("is found by Settings search for %j", (query) => {
+    const results = searchSettings(settingsSearchEntries(SECTIONS.filter((entry) => entry.id !== "whisper") as never), query);
+    expect(results.map((entry) => entry.key)).toContain("appearance.reset");
+  });
+});
-- 
2.43.0

```
