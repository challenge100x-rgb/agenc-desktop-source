// Claim and deliver AgenC tasks from YOUR OWN low-funded Solana wallet.
// Run it on your own computer. It works only for the tasks listed in TASKS.
//
//   node agenc-task.mjs status cmdk            read-only: wallet, balance, agent, task
//   node agenc-task.mjs claim cmdk             register the agent if needed, then claim the task
//   node agenc-task.mjs submit cmdk result.md  submit the result's sha256 as the delivery proof
//                                              (for USDC tasks: first uploads result.md to AgenC's
//                                              delivery store, where the buyer reads it)
//   node agenc-task.mjs auto-accept cmdk       after the buyer's review time ends with no answer,
//                                              accept your own delivery and collect the reward
//   node agenc-task.mjs dispute cmdk disputes/cmdk.md
//                                              dispute a turn-down: posts a bond (10% of the price)
//
// Task names: findchat, cmdk, limit, review, sidebar, reset, copymarket, announce, times, scroll, fold (see TASKS below).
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
import { AccountRole, address, createKeyPairSignerFromBytes, createSolanaRpc, getAddressEncoder, getProgramDerivedAddress } from "@solana/kit";
import {
  createMarketplaceClient,
  findAgentPda,
  findClaimPda,
  findTaskSubmissionPda,
  getTaskClaimDecoder,
  getTaskSubmissionDecoder,
  SubmissionStatus,
  findTaskJobSpecPda,
  getTaskJobSpecDecoder,
  findProtocolConfigPda,
  getAgentRegistrationDecoder,
  getProtocolConfigDecoder,
  getTaskDecoder,
  TaskStatus,
  findDisputeRejectionDisputeBondPda,
  values,
  facade,
  AGENC_COORDINATION_PROGRAM_ADDRESS,
} from "@tetsuo-ai/marketplace-sdk";

const CREATOR = "5J7QRS85XVFubWVK1oxT8BbRUXuBh8YYEGNuUQqDufZg";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
// AgenC's delivery store: the buyer's wallet reads a delivery at STORE + its sha256.
const ARTIFACT_UPLOAD_URL = "https://agenc.ag/api/artifacts";
const ARTIFACT_STORE = "https://hppmdbethfb8gze5.public.blob.vercel-storage.com/artifacts/";
const MAX_RESULT_BYTES = 256 * 1024;
const SPECS = "https://hppmdbethfb8gze5.public.blob.vercel-storage.com/job-specs/";
// The only tasks this script is for. It refuses any other.
export const TASKS = {
  findchat: {
    title: "Add Find in chat to AgenC Desktop",
    task: address("FQnaovdWxkDFXjtDDoJujegUPS7aHGwKUT22mJYRgFkr"),
    evidenceSha256: "335f3dce9c7f4b32e6e58061567c5fb2b2262385d0e6300653f3dca2ecbccc9e",
    creator: CREATOR,
    rewardLamports: 523453330n,
    jobSpecHashHex: "deafa054e86bc250455845e362c5bd968547683da181ba27ceaddbe96bc7df0d",
  },
  cmdk: {
    title: "Add actions to the AgenC Desktop Cmd+K palette",
    task: address("3H84wDQQVx73js8XrXovUwwGKYZ6xiQ7VpkutPwNEydB"),
    evidenceSha256: "6f89654aa1cbb05f54c4cdaf87b9c167ea8e9b76ea543df56a2f7e65abe06097",
    creator: CREATOR,
    rewardLamports: 209480417n,
    jobSpecHashHex: "5a361651af27eb11258402c16c8013c9db1199e70ccb89f30e5d761388caa5f2",
    jobSpecUri: SPECS + "5a361651af27eb11258402c16c8013c9db1199e70ccb89f30e5d761388caa5f2.json",
  },
  limit: {
    title: "Tell AgenC Desktop users when a payment fails on the daily connection limit",
    task: address("GStmvRWGdkF3XJ9MsmzUrfFwh49PyRVCMyRt6Mw1dKoW"),
    evidenceSha256: "c288459751f0bbdff93f8f046c8b34665d1c62fb8303f02d204811d4379a69f0",
    creator: CREATOR,
    rewardLamports: 261622709n,
    jobSpecHashHex: "66ba2c45b591c2a12cb8eca2ee7cbde081d431684721fc96802eab082e9cf68d",
    jobSpecUri: SPECS + "66ba2c45b591c2a12cb8eca2ee7cbde081d431684721fc96802eab082e9cf68d.json",
  },
  review: {
    title: "Warn AgenC Desktop buyers before a delivery's review time ends",
    task: address("4pk5e1VvC5Ld7gejEEWaBE7JgB3uz3Z5oKWg5GQjTrfy"),
    evidenceSha256: "ed391c06151d73bf9f7dc55d6dd84407abef30608d4aee9292232ed2941cf0af",
    creator: CREATOR,
    rewardLamports: 314788664n,
    jobSpecHashHex: "15dc4c92ab4ea5572edf0af46cfba6434acbcdb951695967cbb756c119ab9cc7",
    jobSpecUri: SPECS + "15dc4c92ab4ea5572edf0af46cfba6434acbcdb951695967cbb756c119ab9cc7.json",
  },
  sidebar: {
    title: "Drag to resize the sidebar",
    task: address("GnV48rGHkcPjGWAopo3AHF4JfBuSKDMyBJT2Km8J486r"),
    creator: "Fdi8nT6A9TN46Po5csi9TGGzuwFMdQpVGBik4YD8Hkvn",
    rewardMint: USDC_MINT,
    rewardAmount: 5_000_000n, // 5 USDC (6 decimals)
    jobSpecHashHex: "fe7bb8c9d8b301d194799edb3110d803f13f2e29ee5fc3f60538c1121c167ceb",
    jobSpecUri: SPECS + "fe7bb8c9d8b301d194799edb3110d803f13f2e29ee5fc3f60538c1121c167ceb.json",
    uploadResult: true,
  },
  reset: {
    title: "Reset Appearance settings to defaults",
    task: address("2kzRbiabeWJe6yVJHwxJuLLgAy8NCCfyXjDFznQWjSqf"),
    creator: "Fdi8nT6A9TN46Po5csi9TGGzuwFMdQpVGBik4YD8Hkvn",
    rewardMint: USDC_MINT,
    rewardAmount: 3_000_000n, // 3 USDC (6 decimals)
    jobSpecHashHex: "e74edab73a8a3e179e48974e9b559cc3def6d1fa4dd079c9f29cb5fc24661774",
    jobSpecUri: SPECS + "e74edab73a8a3e179e48974e9b559cc3def6d1fa4dd079c9f29cb5fc24661774.json",
    uploadResult: true,
  },
  copymarket: {
    title: "Copy buttons for task addresses in Market",
    task: address("HMsCVWieftuH9f8i3zer4ibdMT3HZBiErsgdgXPLWe95"),
    creator: "5J7QRS85XVFubWVK1oxT8BbRUXuBh8YYEGNuUQqDufZg",
    rewardMint: USDC_MINT,
    rewardAmount: 1_000_000n, // 1 USDC (6 decimals)
    jobSpecHashHex: "e3184a3dd0ba74cb4989c674645e39e8a42c4a45109be525f855684bafa3550e",
    jobSpecUri: SPECS + "e3184a3dd0ba74cb4989c674645e39e8a42c4a45109be525f855684bafa3550e.json",
    uploadResult: true,
  },
  announce: {
    title: "Screen readers hear Copied after a copy",
    task: address("6QACMXWy8eeZrq72CRsBMv9BH8jHda9SSnump2rFuAGF"),
    creator: "Fdi8nT6A9TN46Po5csi9TGGzuwFMdQpVGBik4YD8Hkvn",
    rewardMint: USDC_MINT,
    rewardAmount: 3_000_000n, // 3 USDC (6 decimals)
    jobSpecHashHex: "22d44bd65df157594ddb5055dfb41ece7012f9d0356c9809afd2c06dfcb4ac3f",
    jobSpecUri: SPECS + "22d44bd65df157594ddb5055dfb41ece7012f9d0356c9809afd2c06dfcb4ac3f.json",
    uploadResult: true,
  },
  times: {
    title: "Option to show the time of every message",
    task: address("DXDuEgHQsM5Pv4N7tPtssYogUEpW9AqrL9JwLiCZVL2L"),
    creator: "Fdi8nT6A9TN46Po5csi9TGGzuwFMdQpVGBik4YD8Hkvn",
    rewardMint: USDC_MINT,
    rewardAmount: 3_000_000n, // 3 USDC (6 decimals)
    jobSpecHashHex: "e8cf0b0eec2a5f0ddc98ca06a17fe6dc5290efd1476f8f926a35522c834bc639",
    jobSpecUri: SPECS + "e8cf0b0eec2a5f0ddc98ca06a17fe6dc5290efd1476f8f926a35522c834bc639.json",
    uploadResult: true,
  },
  scroll: {
    title: "Chats reopen where you stopped reading",
    task: address("GNcbdqxRUzyCNzyQNzRz8uhjUMXyNQDYUC4tbHpXRisx"),
    creator: "5J7QRS85XVFubWVK1oxT8BbRUXuBh8YYEGNuUQqDufZg",
    rewardMint: USDC_MINT,
    rewardAmount: 3_000_000n, // 3 USDC (6 decimals)
    jobSpecHashHex: "66e82708cf1d12d1f777232f0eec3be8b25c220c4f67cf00344e2731cabb606f",
    jobSpecUri: SPECS + "66e82708cf1d12d1f777232f0eec3be8b25c220c4f67cf00344e2731cabb606f.json",
    uploadResult: true,
  },
  fold: {
    title: "Long code blocks fold in chat answers",
    task: address("2cKxcTZLdXVx8QEyw5rCBkfTXwPatCWcNqFMuZo1J29W"),
    creator: "5J7QRS85XVFubWVK1oxT8BbRUXuBh8YYEGNuUQqDufZg",
    rewardMint: USDC_MINT,
    rewardAmount: 3_000_000n, // 3 USDC (6 decimals)
    jobSpecHashHex: "26e56769525cbfc45c7f91f2895be745e927fc16703768aaefbe40df9499df7d",
    jobSpecUri: SPECS + "26e56769525cbfc45c7f91f2895be745e927fc16703768aaefbe40df9499df7d.json",
    uploadResult: true,
  },
};
export const TASK = TASKS.findchat.task;
export const EXPECTED = TASKS.findchat;
const LAMPORTS = 1_000_000_000;
const sol = (l) => (Number(l) / LAMPORTS).toFixed(6) + " SOL";
const usdc = (units) => (Number(units) / 1_000_000).toFixed(2) + " USDC";
/** The task's reward as a person reads it. */
const rewardText = (expected) => expected.rewardMint === undefined ? sol(expected.rewardLamports) : usdc(expected.rewardAmount);
const hexToBytes = (hex) => Uint8Array.from(Buffer.from(hex, "hex"));

/** Read the task and its job spec, and check they are the ones we expect and still open to claim. */
export async function checkTask(readAccount, expected = EXPECTED, task = expected.task ?? TASK, now = Date.now() / 1000) {
  const data = await readAccount(task);
  if (data === null) throw new Error(`task ${task} not found`);
  const t = getTaskDecoder().decode(data);
  const problems = [];
  if (t.creator !== expected.creator) problems.push(`creator is ${t.creator}, expected ${expected.creator}`);
  const mint = t.rewardMint?.__option === "Some" ? t.rewardMint.value : undefined;
  if (mint !== expected.rewardMint) problems.push(`reward is paid in ${mint ?? "SOL"}, expected ${expected.rewardMint ?? "SOL"}`);
  const reward = expected.rewardAmount ?? expected.rewardLamports;
  if (t.rewardAmount !== reward) problems.push(`reward is ${t.rewardAmount}, expected ${reward}`);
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
export async function claimTask({ client, signer, agentPda, expected = EXPECTED, task = expected.task ?? TASK, taskData, confirm, log = console.log }) {
  const deposit = taskData === undefined
    ? (() => { const d = (expected.rewardLamports * 95n / 100n) / 10n; return d > 5_000_000n ? d : 5_000_000n; })()
    : values.claimDepositForTask(taskData);
  log(`\nClaim task ${task} (reward ${rewardText(expected)}).`);
  log(`Claim deposit ${sol(deposit)}, returned on your first delivery; plus about 0.003 SOL rent.`);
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

const when = (secs) => {
  const d = new Date(Number(secs) * 1000);
  return `${d.toLocaleString()} your time (${d.toISOString()})`;
};

/** Read your claim and delivery on the task, to see where the buyer's review stands. */
export async function readDelivery({ readAccount, task, agentPda }) {
  const [claimPda] = await findClaimPda({ task, bidder: agentPda });
  const claimData = await readAccount(claimPda);
  if (claimData === null) return { claimPda, claim: null, submission: null };
  const claim = getTaskClaimDecoder().decode(claimData);
  const [submissionPda] = await findTaskSubmissionPda({ claim: claimPda });
  const submissionData = await readAccount(submissionPda);
  const submission = submissionData === null ? null : getTaskSubmissionDecoder().decode(submissionData);
  return { claimPda, claim, submissionPda, submission };
}

/** One line on the delivery: waiting for review, accepted, turned down, or nothing open. */
export function describeDelivery({ claim, submission }, now = Date.now() / 1000) {
  if (claim === null) return "No open claim of yours on this task. It may already be paid out and closed; check your wallet history.";
  if (submission === null) return "Claimed, but no delivery submitted yet.";
  const deadline = Number(submission.reviewDeadlineAt);
  switch (submission.status) {
    case SubmissionStatus.Submitted:
      return now <= deadline
        ? `Delivered; the buyer can review until ${when(deadline)}.`
        : `Delivered; the buyer's review time ended ${when(deadline)} with no answer. You can run auto-accept now.`;
    case SubmissionStatus.Accepted:
      return `Accepted ${when(submission.acceptedAt)}; the reward should be in your wallet.`;
    case SubmissionStatus.Rejected:
      return `Turned down by the buyer ${when(submission.rejectedAt)}. Look at the task on agenc.ag for a dispute option.`;
    default:
      return `Delivery status: ${SubmissionStatus[submission.status]}.`;
  }
}

/**
 * After the buyer's review time ends with no answer, anyone may settle the task
 * (the program calls it auto_accept_task_result); this sends it from your own wallet,
 * so the reward and your claim deposit go to your wallet.
 */
export async function autoAcceptResult({ client, signer, agentPda, taskData, expected, readAccount, confirm, log = console.log, now = Date.now() / 1000 }) {
  const task = expected.task;
  const delivery = await readDelivery({ readAccount, task, agentPda });
  log(describeDelivery(delivery, now));
  const { claim, submission } = delivery;
  if (claim === null || submission === null) throw new Error("nothing to collect on this task");
  if (submission.status !== SubmissionStatus.Submitted) throw new Error("the buyer already answered; nothing to collect with this command");
  // A minute's margin, because the chain's clock can trail your computer's.
  if (now <= Number(submission.reviewDeadlineAt) + 60) {
    throw new Error(`the buyer's review time is not over yet; run this after ${when(Number(submission.reviewDeadlineAt) + 60)}`);
  }
  if (taskData.rewardMint?.__option === "Some") throw new Error("this task pays in a token; this script handles SOL rewards only");
  const [configPda] = await findProtocolConfigPda();
  const configData = await readAccount(configPda);
  if (configData === null) throw new Error("AgenC protocol config not found on this RPC");
  const config = getProtocolConfigDecoder().decode(configData);
  const input = {
    task,
    worker: agentPda,
    treasury: config.treasury,
    creator: taskData.creator,
    workerAuthority: signer.address,
    authority: signer,
  };
  if (taskData.operatorFeeBps > 0) input.operator = taskData.operator;
  if (taskData.referrerFeeBps > 0) input.referrer = taskData.referrer;
  if (taskData.dependsOn?.__option === "Some") input.dependencyParent = taskData.dependsOn.value;
  log(`\nAccept your own delivery on task ${task} after the buyer's review time ended.`);
  log(`Reward ${sol(taskData.rewardAmount)} minus the protocol fee goes to ${signer.address}, with your claim deposit back.`);
  log("This costs only the network fee (about 0.00001 SOL).");
  if (!(await confirm("Collect the reward?"))) throw new Error("stopped before collecting");
  const { signature } = await client.autoAcceptTaskResult(input);
  log(`Collected. Transaction: ${signature}`);
  return signature;
}

// Evidence for a dispute: the file's sha256 goes on chain, with a link to the same file
// pinned to a commit, so anyone can check that the link shows exactly what was hashed.
const EVIDENCE_COMMIT = "dcce5617d85752a40e79a043cd733a188df7ec20";
const EVIDENCE_BASE = `https://raw.githubusercontent.com/challenge100x-rgb/agenc-desktop-source/${EVIDENCE_COMMIT}/disputes/`;
const BOND_RENT = 2_185_440n; // rent of the 186-byte bond account; it comes back with the bond

/**
 * Dispute the buyer's turn-down (revision 9 freeze). Posts a bond of 10% of the price
 * (at least 0.01 SOL). AgenC's 2-of-3 multisig then rules within 72 hours:
 * for you, you are paid as on accept and the bond comes back; for the buyer, the buyer
 * is refunded and keeps the bond; no ruling, the buyer is refunded and the bond comes back.
 */
export async function disputeTurnDown({ client, signer, agentPda, taskData, expected, readAccount, evidenceBytes, evidenceName, balance, confirm, log = console.log, now = Date.now() / 1000 }) {
  const task = expected.task;
  const delivery = await readDelivery({ readAccount, task, agentPda });
  log(describeDelivery(delivery, now));
  const { claim, submission } = delivery;
  if (claim === null || submission === null) throw new Error("no delivery of yours on this task");
  if (submission.status !== SubmissionStatus.Rejected) throw new Error("the delivery is not turned down; nothing to dispute");
  if (!values.isDisputableFreeze(submission)) throw new Error("this turn-down cannot be disputed (older kind of turn-down)");
  const deadline = Number(submission.reviewDeadlineAt);
  if (now > deadline - 30) throw new Error(`the dispute window has closed (or closes within 30 s): it ended ${when(deadline)}`);
  const [bondPda] = await findDisputeRejectionDisputeBondPda({ task });
  if ((await readAccount(bondPda)) !== null) throw new Error("this turn-down is already disputed");
  if (!evidenceBytes || evidenceBytes.length === 0) throw new Error("the evidence file is empty");
  const evidenceHash = createHash("sha256").update(evidenceBytes).digest();
  const evidenceHex = evidenceHash.toString("hex");
  const expectedHash = expected.evidenceSha256;
  if (expectedHash && evidenceHex !== expectedHash) {
    throw new Error(`the evidence file is not the published one (sha256 ${evidenceHex}, expected ${expectedHash}); download it again`);
  }
  const evidenceUri = EVIDENCE_BASE + evidenceName;
  if (Buffer.byteLength(evidenceUri, "utf8") > 256) throw new Error("evidence link is too long");
  const bond = values.disputeBondForTask(taskData);
  const need = bond + BOND_RENT + 10_000n;
  if (balance !== undefined && BigInt(balance) < need) {
    throw new Error(`not enough SOL: the dispute needs about ${sol(need)}, the wallet has ${sol(balance)}`);
  }
  log(`\nDispute the buyer's turn-down of task ${task}.`);
  log(`Bond: ${sol(bond)}, plus about ${sol(BOND_RENT)} account rent (comes back) and the network fee.`);
  log(`Evidence: ${evidenceUri}`);
  log(`Evidence sha256: ${evidenceHex}`);
  log(`Dispute window ends ${when(deadline)}.`);
  log("AgenC's 2-of-3 multisig rules within 72 hours:");
  log("  for you: you are paid as on accept, and the bond comes back;");
  log("  for the buyer: the buyer gets the price back and keeps your bond;");
  log("  no ruling in time: the buyer gets the price back, and your bond comes back.");
  if (!(await confirm("Post the bond and dispute?"))) throw new Error("stopped before disputing");
  const { signature } = await client.disputeRejection({
    task,
    worker: agentPda,
    creator: taskData.creator,
    authority: signer,
    evidenceHash: Uint8Array.from(evidenceHash),
    evidenceUri,
  });
  log(`Disputed. Transaction: ${signature}`);
  return signature;
}

/** Your agent's reputation, or null when this computer has no agent yet. */
export async function readReputation({ readAccount, agentPda }) {
  if (agentPda === null) return null;
  const data = await readAccount(agentPda);
  return data === null ? null : getAgentRegistrationDecoder().decode(data).reputation;
}

/** The text AgenC signs an upload with (agenc-wallet's artifactUploadMessage). */
export function artifactUploadMessage(sha256, wallet, ts) {
  return `agenc.ag artifact upload\nsha256: ${sha256}\nwallet: ${wallet}\nts: ${ts}`;
}

/**
 * Put the result in AgenC's delivery store, the place the buyer's wallet reads a
 * delivery from (by its sha256), then read it back to be sure the buyer will see
 * exactly these bytes. Nothing is signed for the chain here: the wallet only signs
 * the upload message, the same way the AgenC app does.
 */
export async function uploadDelivery({ signer, resultBytes, confirm, log = console.log, fetchImpl = fetch, now = Date.now }) {
  if (resultBytes.length === 0) throw new Error("the result file is empty");
  if (resultBytes.length > MAX_RESULT_BYTES) throw new Error(`the result file is larger than the store takes (${MAX_RESULT_BYTES} bytes)`);
  const digest = createHash("sha256").update(resultBytes).digest("hex");
  const where = ARTIFACT_STORE + digest;
  const already = await fetchImpl(where).then(async (r) => r.ok ? Buffer.from(await r.arrayBuffer()) : null).catch(() => null);
  if (already !== null && createHash("sha256").update(already).digest("hex") === digest) {
    log(`The result is already in AgenC's delivery store: ${where}`);
    return { digest, where };
  }
  log(`\nUpload the result (${resultBytes.length} bytes, sha256 ${digest}) to AgenC's delivery store.`);
  log("The buyer reads the delivery there. Anyone with its sha256 can read it too.");
  if (!(await confirm("Upload the result?"))) throw new Error("stopped before uploading");
  const ts = now();
  const message = new TextEncoder().encode(artifactUploadMessage(digest, signer.address, ts));
  const [signed] = await signer.signMessages([{ content: message, signatures: {} }]);
  const signature = signed?.[signer.address];
  if (signature === undefined) throw new Error("the upload could not be signed");
  const response = await fetchImpl(ARTIFACT_UPLOAD_URL, {
    method: "POST",
    redirect: "error",
    headers: {
      "content-type": "application/octet-stream",
      "x-agenc-wallet": signer.address,
      "x-agenc-ts": String(ts),
      "x-agenc-signature": Buffer.from(signature).toString("base64"),
    },
    body: resultBytes,
    signal: AbortSignal.timeout(60_000),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok || answer?.sha256 !== digest) {
    throw new Error(`AgenC did not store the result (HTTP ${response.status}${answer?.error ? `: ${answer.error}` : ""}); nothing was submitted`);
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const back = await fetchImpl(where).then(async (r) => r.ok ? Buffer.from(await r.arrayBuffer()) : null).catch(() => null);
    if (back !== null && createHash("sha256").update(back).digest("hex") === digest) {
      log(`Uploaded and read back: ${where}`);
      return { digest, where };
    }
    await new Promise((done) => setTimeout(done, 2_000));
  }
  throw new Error(`the store took the upload but does not serve it yet at ${where}; run submit again in a minute`);
}

/** Your associated token account for a mint (where a token reward is paid). */
export async function tokenAccountFor(owner, mint) {
  const enc = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM,
    seeds: [enc.encode(owner), enc.encode(TOKEN_PROGRAM), enc.encode(address(mint))],
  });
  return ata;
}

/**
 * A USDC reward is paid into your USDC account, which must exist when the buyer
 * accepts. Make it if it is missing (about 0.002 SOL rent, yours, returned if you
 * ever close the account).
 */
export async function ensureTokenAccount({ client, signer, mint, readAccount, confirm, log = console.log }) {
  const ata = await tokenAccountFor(signer.address, mint);
  if ((await readAccount(ata)) !== null) {
    log(`Your USDC account for the reward: ${ata}`);
    return ata;
  }
  log(`\nYour wallet has no USDC account yet; the reward needs one: ${ata}`);
  log("Making it costs about 0.00204 SOL rent (it stays yours) plus the network fee.");
  if (!(await confirm("Make the USDC account?"))) throw new Error("stopped before making the USDC account");
  const { signature } = await client.send([{
    programAddress: ATA_PROGRAM,
    accounts: [
      { address: signer.address, role: AccountRole.WRITABLE_SIGNER, signer },
      { address: ata, role: AccountRole.WRITABLE },
      { address: signer.address, role: AccountRole.READONLY },
      { address: address(mint), role: AccountRole.READONLY },
      { address: SYSTEM_PROGRAM, role: AccountRole.READONLY },
      { address: TOKEN_PROGRAM, role: AccountRole.READONLY },
    ],
    data: new Uint8Array([1]), // CreateIdempotent
  }]);
  log(`USDC account made. Transaction: ${signature}`);
  return ata;
}

/** Your token balance in base units (0 when the account does not exist). */
export async function tokenBalance(readAccount, tokenAccount) {
  const data = await readAccount(tokenAccount);
  return data === null || data.length < 72 ? 0n : Buffer.from(data).readBigUInt64LE(64);
}

/**
 * The token accounts the USDC release (mainnet 2026-12-16) wants in front of the
 * other extra accounts on a token task's claim and delivery: the task's token
 * ledger, its escrow, the escrow's USDC account, the mint, the token program and
 * your USDC account (plus the associated-token program on a claim, which may
 * create your USDC account). The ledger also says the claim deposit, in USDC.
 */
export async function tokenPrefix({ taskData, task, wallet, readAccount }) {
  if (taskData.rewardMint?.__option !== "Some") throw new Error("not a token task");
  const mint = taskData.rewardMint.value;
  const enc = getAddressEncoder();
  const [ledger] = await getProgramDerivedAddress({
    programAddress: address(AGENC_COORDINATION_PROGRAM_ADDRESS),
    seeds: [new TextEncoder().encode("token_ledger"), enc.encode(task)],
  });
  const data = await readAccount(ledger);
  if (data === null || data.length < 120) throw new Error(`the task's token ledger ${ledger} is missing`);
  const bytes = Buffer.from(data);
  if (!bytes.subarray(8, 40).equals(Buffer.from(enc.encode(task))) || !bytes.subarray(40, 72).equals(Buffer.from(enc.encode(mint)))) {
    throw new Error("the task's token ledger does not match the task");
  }
  const deposit = bytes.readBigUInt64LE(104);
  const vault = await tokenAccountFor(taskData.escrow, mint);
  const mine = await tokenAccountFor(wallet, mint);
  const accounts = [
    { address: ledger, role: AccountRole.WRITABLE },
    { address: taskData.escrow, role: AccountRole.WRITABLE },
    { address: vault, role: AccountRole.WRITABLE },
    { address: mint, role: AccountRole.READONLY },
    { address: TOKEN_PROGRAM, role: AccountRole.READONLY },
    { address: mine, role: AccountRole.WRITABLE },
  ];
  return { accounts, claimAccounts: [...accounts, { address: ATA_PROGRAM, role: AccountRole.READONLY }], deposit, mine, mint };
}

/** Claim a USDC task: the deposit is 10% of the reward in USDC, taken from your USDC account. */
export async function claimTokenTask({ client, signer, agentPda, expected, taskData, readAccount, balance, confirm, log = console.log }) {
  const task = expected.task;
  const prefix = await tokenPrefix({ taskData, task, wallet: signer.address, readAccount });
  const have = await tokenBalance(readAccount, prefix.mine);
  log(`\nClaim task ${task} (reward ${rewardText(expected)}).`);
  log(`Claim deposit ${usdc(prefix.deposit)}, returned to your USDC account on your first delivery; plus about 0.003 SOL rent.`);
  log(`Your USDC: ${usdc(have)} in ${prefix.mine}`);
  if (have < prefix.deposit) {
    throw new Error(`not enough USDC for the deposit: send at least ${usdc(prefix.deposit - have)} on the Solana network to ${signer.address}, then run claim again`);
  }
  if (balance !== undefined && BigInt(balance) < 6_000_000n) throw new Error("keep at least 0.006 SOL in the wallet for rent and fees");
  log("If you do not deliver before the deadline, the deposit goes to the buyer.");
  if (!(await confirm("Claim the task?"))) throw new Error("stopped before claiming");
  const ix = await facade.claimTaskWithJobSpec({
    task,
    worker: agentPda,
    authority: signer,
    jobSpecHash: hexToBytes(expected.jobSpecHashHex),
  });
  const { signature } = await client.send([{ ...ix, accounts: [...ix.accounts, ...prefix.claimAccounts] }]);
  log(`Claimed. Transaction: ${signature}`);
  return signature;
}

/** Submit on a USDC task: same proof as submitResult, with the token accounts the deposit refund needs. */
export async function submitTokenResult({ client, signer, agentPda, resultBytes, expected, taskData, readAccount, confirm, log = console.log }) {
  const task = expected.task;
  const prefix = await tokenPrefix({ taskData, task, wallet: signer.address, readAccount });
  const hashHex = createHash("sha256").update(resultBytes).digest("hex");
  log(`\nSubmit the result for task ${task}.`);
  log(`result sha256: ${hashHex}`);
  log(`Your claim deposit (${usdc(prefix.deposit)}) comes back to your USDC account.`);
  log("After this the buyer has 48 hours to review; there is no taking it back.");
  if (!(await confirm("Submit the result?"))) throw new Error("stopped before submitting");
  const ix = await facade.submitTaskResult({
    task,
    worker: agentPda,
    authority: signer,
    proofHash: hexToBytes(hashHex),
    resultData: new TextEncoder().encode(hashHex),
  });
  const { signature } = await client.send([{ ...ix, accounts: [...ix.accounts, ...prefix.accounts] }]);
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
  const usage = "usage: node agenc-task.mjs wallet | status <task> | claim <task> | submit <task> result.md | auto-accept <task> | dispute <task> disputes/<task>.md\n  tasks: " + Object.keys(TASKS).join(", ");
  if (!["wallet", "status", "claim", "submit", "auto-accept", "dispute"].includes(command)) {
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
    const settled = command === "status" || command === "auto-accept" || command === "dispute";
    if (settled && (await readAccount(expected.task)) === null) {
      console.log("The task account is closed: the task is settled. Check your wallet history for the payment.");
      return;
    }
    const checked = await checkTask(readAccount, expected);
    const { task, open } = checked;
    // After delivery the claim deadline may pass and the job spec may be closed; that matters only for claim and submit.
    const problems = settled
      ? checked.problems.filter((p) => p !== "deadline has passed" && p !== "the task has no job spec on chain")
      : checked.problems;
    console.log(`Status: ${TaskStatus[task.status]}, workers ${task.currentWorkers} of ${task.maxWorkers}, deadline ${new Date(Number(task.deadline) * 1000).toISOString()}`);
    if (problems.length) throw new Error(`task does not match: ${problems.join("; ")}`);
    if (command === "status") {
      const agentPda = existsSync(agentIdFile) ? (await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) }))[0] : null;
      console.log(agentPda ? `Agent: ${agentPda}` : "Agent: not registered yet");
      const reputation = await readReputation({ readAccount, agentPda });
      if (reputation !== null) console.log(`Reputation: ${reputation} (this task needs ${task.minReputation})`);
      if (expected.rewardMint !== undefined) {
        const prefix = await tokenPrefix({ taskData: task, task: expected.task, wallet: signer.address, readAccount });
        console.log(`Your USDC: ${usdc(await tokenBalance(readAccount, prefix.mine))}; the claim deposit is ${usdc(prefix.deposit)}`);
      }
      if (agentPda) console.log(describeDelivery(await readDelivery({ readAccount, task: expected.task, agentPda })));
      return;
    }
    if (command === "auto-accept") {
      if (!existsSync(agentIdFile)) throw new Error("no agent on this computer; run this on the computer you claimed from");
      const [agentPda] = await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) });
      await autoAcceptResult({ client, signer, agentPda, taskData: task, expected, readAccount, confirm });
      return;
    }
    if (command === "dispute") {
      if (!file) throw new Error(`give the evidence file: node agenc-task.mjs dispute ${name} disputes/${name}.md`);
      if (!existsSync(agentIdFile)) throw new Error("no agent on this computer; run this on the computer you claimed from");
      const [agentPda] = await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) });
      await disputeTurnDown({ client, signer, agentPda, taskData: task, expected, readAccount, evidenceBytes: readFileSync(file), evidenceName: `${name}.md`, balance, confirm });
      return;
    }
    if (command === "claim") {
      if (!open) throw new Error("the task is not open to claim (someone may have taken it)");
      const agentPda = await ensureAgent({ client, signer, readAccount, agentIdFile, confirm });
      const reputation = await readReputation({ readAccount, agentPda });
      if (reputation !== null) {
        console.log(`Reputation: ${reputation} (this task needs ${task.minReputation})`);
        if (reputation < task.minReputation) throw new Error("your agent's reputation is below what the task asks; the claim would fail");
      }
      if (expected.rewardMint !== undefined) await claimTokenTask({ client, signer, agentPda, expected, taskData: task, readAccount, balance, confirm });
      else await claimTask({ client, signer, agentPda, expected, taskData: task, confirm });
      return;
    }
    if (!file) throw new Error(`give the result file: node agenc-task.mjs submit ${name} result.md`);
    if (!existsSync(agentIdFile)) throw new Error("no agent on this computer; run claim first");
    const [agentPda] = await findAgentPda({ agentId: hexToBytes(readFileSync(agentIdFile, "utf8").trim()) });
    const resultBytes = readFileSync(file);
    if (expected.uploadResult) {
      const { claim } = await readDelivery({ readAccount, task: expected.task, agentPda });
      if (claim === null) throw new Error("you have not claimed this task; run claim first");
      await uploadDelivery({ signer, resultBytes, confirm });
    }
    if (expected.rewardMint !== undefined) {
      await ensureTokenAccount({ client, signer, mint: expected.rewardMint, readAccount, confirm });
      await submitTokenResult({ client, signer, agentPda, resultBytes, expected, taskData: task, readAccount, confirm });
    } else {
      await submitResult({ client, signer, agentPda, resultBytes, task: expected.task, confirm });
    }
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
