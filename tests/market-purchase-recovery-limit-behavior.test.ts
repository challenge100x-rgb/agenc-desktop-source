import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "..");
const electron = createRequire(import.meta.url)("electron") as string;
const LIMIT_LINE = "AgenC's connection reached today's limit. Add your own key in Settings, or try again after 00:00 UTC.";
const OLD = "The network could not be reached. Try again in a moment.";
/** What the panel shows for the wallet's network refusal without the limit (`marketMessage`), as before this change. */
const SHOWN = "Market could not reach the marketplace right now. Try again in a moment.";

/*
 * The purchase recovery card ("Previous purchase"), in the real component with
 * the real stylesheet: Approve on a quote whose earlier reply was lost fails
 * for the network. When AgenC's daily limit is why, the card says so and when
 * it ends in this computer's own time; any other network failure keeps the
 * words it had before. Both times Approve and Decline stay, and nothing is sent again
 * by itself: each press asks the wallet once.
 */
it("says the daily limit on the purchase recovery card, and the old words for any other network failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agenc-recovery-limit-"));
  try {
    await build({ stdin: { contents: String.raw`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {PurchaseRecovery} from './src/renderer/src/components/market/PurchaseRecovery.tsx';
      import './src/renderer/styles.css';
      import './src/renderer/market.css';
      const money=cents=>({lamports:String(cents*10000),usdCents:cents});
      // Made-up quote: no real job, agent or address.
      const approval={id:'q-recover',jobId:'job-recover',agentId:'agent-1',agentName:'Helper',kind:'hire',service:null,
        request:'Draw three logo ideas',price:money(500),deposits:money(20),fees:money(2),fromMain:money(520),
        createdAt:Date.now(),expiresAt:Date.now()+3600000,acceptance:[]};
      const until=new Date();until.setUTCHours(24,0,0,0);
      let limit=true;const calls=[];const errors=[];
      addEventListener('error',event=>errors.push(String(event.error?.stack||event.message)));
      window.agenc={marketCall:async(method,params)=>{
        calls.push([method,params]);
        if(method==='approvals.outcome')return{ok:true,result:{status:'pending',approval,job:{id:'job-recover'}}};
        if(method==='approvals.decide')return limit
          ?{ok:false,error:{code:'NETWORK',message:'words from the host',retryable:true,agencLimitUntil:until.getTime()}}
          :{ok:false,error:{code:'NETWORK',message:'${OLD}',retryable:true}};
        throw Error('Unexpected call '+method);
      }};
      createRoot(document.getElementById('root')).render(<div className="market"><PurchaseRecovery id="q-recover" scope="mainnet:buyer" finish={()=>calls.push(['finish'])}/></div>);
      const press=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label)?.click();
      window.fixture={
        approve:()=>press('Approve this quote'),
        offline:()=>{limit=false;},
        snap:()=>({alert:document.querySelector('[role="alert"]')?.textContent??null,
          buttons:[...document.querySelectorAll('button')].map(b=>b.textContent),
          decides:calls.filter(([m])=>m==='approvals.decide').length,finished:calls.some(([m])=>m==='finish'),
          untilLocal:new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(until),errors:[...errors]}),
      };
    `, resolveDir: repo, loader: "jsx", sourcefile: "recovery-limit-fixture.jsx" },
      bundle: true, platform: "browser", format: "iife", outfile: join(directory, "renderer.js"), logLevel: "silent",
      loader: { ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".svg": "dataurl", ".png": "dataurl" } });
    await writeFile(join(directory, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"></head><body><div id="root"></div><script src="renderer.js"></script></body></html>');
    await writeFile(join(directory, "main.cjs"), String.raw`
      const{app,BrowserWindow}=require('electron');
      app.setPath('userData',process.env.FIXTURE_PROFILE);app.commandLine.appendSwitch('disable-gpu');
      app.whenReady().then(async()=>{
        const win=new BrowserWindow({width:900,height:700,show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
        win.webContents.session.webRequest.onBeforeRequest((request,cb)=>cb({cancel:/^(https?|wss?):/i.test(request.url)}));
        const js=source=>win.webContents.executeJavaScript('(()=>{'+source+'})()',true),wait=(ms=150)=>new Promise(done=>setTimeout(done,ms));
        try{
          await win.loadFile(process.env.FIXTURE_HTML);await wait(300);const steps={};
          steps.shown=await js('return window.fixture.snap();');
          await js('window.fixture.approve();');await wait();steps.limit=await js('return window.fixture.snap();');
          await js('window.fixture.offline();window.fixture.approve();');await wait();steps.offline=await js('return window.fixture.snap();');
          await new Promise(done=>process.stdout.write('RESULT:'+JSON.stringify(steps),done));app.quit();
        }catch(error){process.stderr.write(String(error.stack||error));app.exit(1)}
      });
    `);
    const output = await new Promise<string>((resolveRun, reject) => {
      const child = spawn(electron, ["--no-sandbox", join(directory, "main.cjs")], { cwd: repo, env: {
        ...process.env, ELECTRON_RUN_AS_NODE: "", FIXTURE_PROFILE: join(directory, "profile"), FIXTURE_HTML: join(directory, "index.html"),
      }, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "", stderr = "";
      const timeout = setTimeout(() => child.kill("SIGKILL"), 35_000);
      child.stdout.on("data", (chunk) => { stdout += String(chunk); });
      child.stderr.on("data", (chunk) => { stderr += String(chunk); });
      child.on("error", (error) => { clearTimeout(timeout); reject(error); });
      child.on("close", (code, signal) => { clearTimeout(timeout); code === 0 ? resolveRun(stdout) : reject(new Error(`Recovery fixture exited ${code} (${signal}): ${stderr}`)); });
    });
    const marker = output.indexOf("RESULT:");
    expect(marker).toBeGreaterThanOrEqual(0);
    const steps = JSON.parse(output.slice(marker + 7));
    const context = JSON.stringify(steps);

    // The card shows the quote with Approve and Decline, and no error yet.
    expect(steps.shown, context).toMatchObject({ alert: null, decides: 0 });
    expect(steps.shown.buttons, context).toEqual(expect.arrayContaining(["Approve this quote", "Decline"]));
    // The limit: its line and when it ends in this computer's time. Approve and Decline stay; one press, one ask.
    expect(steps.limit.alert, context).toMatch(new RegExp(`^${LIMIT_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} The limit ends at .+ your time\\.$`));
    expect(steps.limit.alert, context).toContain(steps.limit.untilLocal);
    expect(steps.limit, context).toMatchObject({ decides: 1, finished: false });
    expect(steps.limit.buttons, context).toEqual(expect.arrayContaining(["Approve this quote", "Decline", "Check again"]));
    // Any other network failure: the words as before, and still nothing sent by itself.
    expect(steps.offline, context).toMatchObject({ alert: SHOWN, decides: 2, finished: false });
    for (const step of Object.values(steps) as Array<{ errors: string[] }>) expect(step.errors, context).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
