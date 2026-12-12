// Claim and deliver AgenC tasks from YOUR OWN low-funded Solana wallet.
// Run it on your own computer. It works only for the tasks listed in TASKS.
//
//   node agenc-task.mjs status cmdk            read-only: wallet, balance, agent, task
//   node agenc-task.mjs claim cmdk             register the agent if needed, then claim the task
//   node agenc-task.mjs submit cmdk result.md  submit the result's sha256 as the delivery proof
//
// Task names: findchat, cmdk, limit (see TASKS below).
// Every transaction shows what it does and waits for you to type "yes".
// The wallet file never leaves your computer; nothing here sends it anywhere.
//
// Settings (environment variables):
//   AGENC_WALLET  keypair file (default ~/.config/agenc/hot-wallet.json)
//   AGENC_RPC     Solana RPC (default https://api.mainnet-beta.solana.com)
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { address, createKeyPairSignerFromBytes, createSolanaRpc } from "@solana/kit";
import {
  createMarketplaceClient,
  findAgentPda,
  findTaskJobSpecPda,
  getTaskJobSpecDecoder,
  findProtocolConfigPda,
  getAgentRegistrationDecoder,
  getProtocolConfigDecoder,
  getTaskDecoder,
  TaskStatus,
} from "@tetsuo-ai/marketplace-sdk";

const CREATOR = "5J7QRS85XVFubWVK1oxT8BbRUXuBh8YYEGNuUQqDufZg";
const SPECS = "https://hppmdbethfb8gze5.public.blob.vercel-storage.com/job-specs/";
// The only tasks this script is for. It refuses any other.
export const TASKS = {
  findchat: {
    title: "Add Find in chat to AgenC Desktop",
    task: address("FQnaovdWxkDFXjtDDoJujegUPS7aHGwKUT22mJYRgFkr"),
    creator: CREATOR,
    rewardLamports: 523453330n,
    jobSpecHashHex: "deafa054e86bc250455845e362c5bd968547683da181ba27ceaddbe96bc7df0d",
  },
  cmdk: {
    title: "Add actions to the AgenC Desktop Cmd+K palette",
    task: address("3H84wDQQVx73js8XrXovUwwGKYZ6xiQ7VpkutPwNEydB"),
    creator: CREATOR,
    rewardLamports: 209480417n,
    jobSpecHashHex: "5a361651af27eb11258402c16c8013c9db1199e70ccb89f30e5d761388caa5f2",
    jobSpecUri: SPECS + "5a361651af27eb11258402c16c8013c9db1199e70ccb89f30e5d761388caa5f2.json",
  },
  limit: {
    title: "Tell AgenC Desktop users when a payment fails on the daily connection limit",
    task: address("GStmvRWGdkF3XJ9MsmzUrfFwh49PyRVCMyRt6Mw1dKoW"),
    creator: CREATOR,
    rewardLamports: 261622709n,
    jobSpecHashHex: "66ba2c45b591c2a12cb8eca2ee7cbde081d431684721fc96802eab082e9cf68d",
    jobSpecUri: SPECS + "66ba2c45b591c2a12cb8eca2ee7cbde081d431684721fc96802eab082e9cf68d.json",
  },
};
export const TASK = TASKS.findchat.task;
export const EXPECTED = TASKS.findchat;
const LAMPORTS = 1_000_000_000;
const sol = (l) => (Number(l) / LAMPORTS).toFixed(6) + " SOL";
const hexToBytes = (hex) => Uint8Array.from(Buffer.from(hex, "hex"));

/** Read the task and its job spec, and check they are the ones we expect and still open to claim. */
export async function checkTask(readAccount, expected = EXPECTED, task = expected.task ?? TASK, now = Date.now() / 1000) {
  const data = await readAccount(task);
  if (data === null) throw new Error(`task ${task} not found`);
  const t = getTaskDecoder().decode(data);
  const problems = [];
  if (t.creator !== expected.creator) problems.push(`creator is ${t.creator}, expected ${expected.creator}`);
  if (t.rewardAmount !== expected.rewardLamports) problems.push(`reward is ${t.rewardAmount}, expected ${expected.rewardLamports}`);
  if (Number(t.deadline) !== 0 && Number(t.deadline) <= now) problems.push("deadline has passed");
  const [specPda] = await findTaskJobSpecPda({ task });
  const specData = await readAccount(specPda);
  if (specData === null) {
    problems.push("the task has no job spec on chain");
  } else {
    const spec = getTaskJobSpecDecoder().decode(specData);
    const hash = Buffer.from(spec.jobSpecHash).toString("hex");
    if (hash !== expected.jobSpecHashHex) problems.push(`job spec hash is ${hash}, expected ${expected.jobSpecHashHex}`);
    if (expected.jobSpecUri !== undefined && spec.jobSpecUri !== expected.jobSpecUri) problems.push(`job spec address is ${spec.jobSpecUri}`);
  }
  return { task: t, problems, open: t.status === TaskStatus.Open && t.currentWorkers < t.maxWorkers };
}

/** Register the agent once (stakes the live on-chain minimum, refundable). */
export async function ensureAgent({ client, signer, readAccount, agentIdFile, confirm, log = console.log }) {
  let agentId;
  if (existsSync(agentIdFile)) {
    agentId = hexToBytes(readFileSync(agentIdFile, "utf8").trim());
  } else {
    agentId = new Uint8Array(randomBytes(32));
  }
  const [agentPda] = await findAgentPda({ agentId });
  const existing = await readAccount(agentPda);
  if (existing !== null) {
    const reg = getAgentRegistrationDecoder().decode(existing);
    if (reg.authority !== signer.address) throw new Error(`agent ${agentPda} belongs to another wallet`);
    log(`Agent already registered: ${agentPda}`);
    return agentPda;
  }
  const [configPda] = await findProtocolConfigPda();
  const config = await readAccount(configPda);
  if (config === null) throw new Error("AgenC protocol config not found on this RPC");
  const stake = getProtocolConfigDecoder().decode(config).minAgentStake;
  log(`\nRegister an AgenC agent for wallet ${signer.address}.`);
  log(`Stake: ${sol(stake)} (returned when the agent is deregistered) plus about 0.0035 SOL account rent.`);
  if (!(await confirm("Register the agent?"))) throw new Error("stopped before registering");
  // Save the id first, so a crash after sending never loses the agent.
  mkdirSync(dirname(agentIdFile), { recursive: true, mode: 0o700 });
  writeFileSync(agentIdFile, Buffer.from(agentId).toString("hex") + "\n", { mode: 0o600 });
  const { signature } = await client.registerAgent({
    authority: signer,
    agentId,
    capabilities: 1n,
    endpoint: "https://agenc.ag/worker",
    metadataUri: null,
    stakeAmount: stake,
  });
  log(`Registered. Transaction: ${signature}`);
  return agentPda;
}

/** Claim the task (puts down the claim deposit, returned on delivery). */
export async function claimTask({ client, signer, agentPda, expected = EXPECTED, task = expected.task ?? TASK, confirm, log = console.log }) {
  const deposit = (expected.rewardLamports * 95n / 100n) / 10n;
  log(`\nClaim task ${task} (reward ${sol(expected.rewardLamports)}).`);
  log(`Claim deposit about ${sol(deposit > 5_000_000n ? deposit : 5_000_000n)}, returned on your first delivery; plus about 0.003 SOL rent.`);
  log("If you do not deliver before the deadline, the deposit goes to the buyer.");
  if (!(await confirm("Claim the task?"))) throw new Error("stopped before claiming");
  const { signature } = await client.claimTaskWithJobSpec({
    task,
    worker: agentPda,
    authority: signer,
    jobSpecHash: hexToBytes(expected.jobSpecHashHex),
  });
  log(`Claimed. Transaction: ${signature}`);
  return signature;
}

/** Submit sha256(result file) as the proof; resultData is that hash in hex (64 bytes). */
export async function submitResult({ client, signer, agentPda, resultBytes, task = TASK, confirm, log = console.log }) {
  const hashHex = createHash("sha256").update(resultBytes).digest("hex");
  log(`\nSubmit the result for task ${task}.`);
  log(`result sha256: ${hashHex}`);
  log("After this the buyer has 48 hours to review; there is no taking it back.");
  if (!(await confirm("Submit the result?"))) throw new Error("stopped before submitting");
  const { signature } = await client.submitTaskResult({
    task,
    worker: agentPda,
    authority: signer,
    proofHash: hexToBytes(hashHex),
    resultData: new TextEncoder().encode(hashHex),
  });
  log(`Submitted. Transaction: ${signature}`);
  return { signature, hashHex };
}

/** Make a new Solana keypair file (64 numbers, like solana-keygen) readable only by you. */
export function makeWallet(path) {
  if (existsSync(path)) throw new Error(`${path} already exists; not overwriting it`);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const secret = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
  const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify([...secret, ...pub]), { mode: 0o600 });
}

function loadKeypair(path) {
  const st = statSync(path);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new Error(`${path}: run chmod 600 on the wallet file first`);
  }
  const bytes = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error(`${path} is not a Solana keypair file`);
  return createKeyPairSignerFromBytes(Uint8Array.from(bytes));
}

async function main() {
  const [command, name, file] = process.argv.slice(2);
  const usage = "usage: node agenc-task.mjs wallet | status <task> | claim <task> | submit <task> result.md\n  tasks: " + Object.keys(TASKS).join(", ");
  if (!["wallet", "status", "claim", "submit"].includes(command)) {
    console.log(usage);
    process.exit(2);
  }
  const walletPath = process.env.AGENC_WALLET ?? join(homedir(), ".config", "agenc", "hot-wallet.json");
  const rpcUrl = process.env.AGENC_RPC ?? "https://api.mainnet-beta.solana.com";
  const agentIdFile = join(homedir(), ".config", "agenc", "agent-id.hex");
  if (command === "wallet") {
    makeWallet(walletPath);
    const made = await loadKeypair(walletPath);
    console.log(`New wallet file: ${walletPath}`);
    console.log(`Send about 0.08 SOL to this address: ${made.address}`);
    console.log("Keep this file to yourself and put only small amounts in it.");
    return;
  }
  const expected = TASKS[name];
  if (expected === undefined) {
    console.log(usage);
    process.exit(2);
  }
  const signer = await loadKeypair(walletPath);
  const rpc = createSolanaRpc(rpcUrl);
  const client = createMarketplaceClient({ rpc, signer });
  const readAccount = async (addr) => {
    const { value } = await rpc.getAccountInfo(addr, { commitment: "confirmed", encoding: "base64" }).send();
    return value === null ? null : Uint8Array.from(Buffer.from(value.data[0], "base64"));
  };
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const confirm = async (q) => (await rl.question(`${q} Type yes to go on: `)).trim().toLowerCase() === "yes";
  try {
    const { value: balance } = await rpc.getBalance(signer.address, { commitment: "confirmed" }).send();
    console.log(`Wallet ${signer.address}: ${sol(balance)}`);
    console.log(`Task "${expected.title}" (${expected.task})`);
    const { task, problems, open } = await checkTask(readAccount, expected);
    console.log(`Status: ${TaskStatus[task.status]}, workers ${task.currentWorkers} of ${task.maxWorkers}, deadline ${new Date(Number(task.deadline) * 1000).toISOString()}`);
    if (problems.length) throw new Error(`task does not match: ${problems.join("; ")}`);
    if (command === "status") {
      const agentPda = existsSync(agentIdFile) ? (await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) }))[0] : null;
      console.log(agentPda ? `Agent: ${agentPda}` : "Agent: not registered yet");
      return;
    }
    if (command === "claim") {
      if (!open) throw new Error("the task is not open to claim (someone may have taken it)");
      const agentPda = await ensureAgent({ client, signer, readAccount, agentIdFile, confirm });
      await claimTask({ client, signer, agentPda, expected, confirm });
      return;
    }
    if (!file) throw new Error(`give the result file: node agenc-task.mjs submit ${name} result.md`);
    if (!existsSync(agentIdFile)) throw new Error("no agent on this computer; run claim first");
    const [agentPda] = await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) });
    await submitResult({ client, signer, agentPda, resultBytes: readFileSync(file), task: expected.task, confirm });
  } finally {
    rl.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(`Stopped: ${error.message}`);
    process.exit(1);
  });
}
