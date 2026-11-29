import fs from "node:fs";
import path from "node:path";
import { createAccount, createClient, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address, Hex } from "viem";

export const STUDIONET_RPC = "https://studio.genlayer.com/api";
export const STUDIONET_EXPLORER = "https://explorer-studio.genlayer.com";
export const DEPLOY_DIR = path.resolve(process.cwd(), "deploy");
const KEYS_PATH = path.join(DEPLOY_DIR, ".keys.json");

export interface SavedKeys {
  deployer: Hex;
  sponsor: Hex;
  replicatorA: Hex;
  replicatorB: Hex;
}

export function loadOrCreateKeys(): SavedKeys {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  if (fs.existsSync(KEYS_PATH)) {
    return JSON.parse(fs.readFileSync(KEYS_PATH, "utf-8")) as SavedKeys;
  }
  const keys: SavedKeys = {
    deployer: generatePrivateKey(),
    sponsor: generatePrivateKey(),
    replicatorA: generatePrivateKey(),
    replicatorB: generatePrivateKey(),
  };
  fs.writeFileSync(KEYS_PATH, JSON.stringify(keys, null, 2));
  return keys;
}

export function makeClient(privateKey: Hex) {
  const account = createAccount(privateKey);
  const client = createClient({
    chain: studionet,
    endpoint: STUDIONET_RPC,
    account,
  });
  return { client, account };
}

export function pickFees(estimate: any) {
  const out: Record<string, any> = {};
  if (estimate?.distribution !== undefined) out.distribution = estimate.distribution;
  if (estimate?.messageAllocations !== undefined) out.messageAllocations = estimate.messageAllocations;
  if (estimate?.feeValue !== undefined) out.feeValue = estimate.feeValue;
  return out;
}

export function isExecutionSuccess(receipt: any): boolean {
  const lr = receipt?.consensus_data?.leader_receipt?.[0];
  if (lr?.execution_result) {
    return String(lr.execution_result).toUpperCase() === "SUCCESS";
  }
  const rn = String(receipt?.result_name ?? "").toUpperCase();
  if (rn === "MAJORITY_AGREE" || rn === "AGREE") {
    return !lr?.error;
  }
  const status = String(receipt?.status_name ?? receipt?.status ?? "").toUpperCase();
  return (status === "FINALIZED" || status === "ACCEPTED") && !receipt?.error;
}

export function extractLeaderError(receipt: any): string {
  const lr = receipt?.consensus_data?.leader_receipt?.[0];
  return (
    lr?.error ||
    lr?.genvm_result?.stderr ||
    receipt?.error ||
    ""
  );
}

export function extractDeployedAddress(receipt: any): Address {
  const addr =
    receipt?.data?.contract_address ??
    receipt?.contract_address ??
    receipt?.to_address;
  if (!addr) {
    throw new Error(`No contract_address found in deploy receipt: ${JSON.stringify(receipt).slice(0, 400)}`);
  }
  return addr as Address;
}

async function withRetry<T>(label: string, fn: () => Promise<T>, maxRetries = 5): Promise<T> {
  let lastErr: any;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err);
      const transient =
        msg.includes("Unexpected token '<'") ||
        msg.includes("Internal database error") ||
        msg.includes("-32603") ||
        msg.includes("429") ||
        msg.includes("502") ||
        msg.includes("503") ||
        msg.includes("504") ||
        msg.includes("fetch failed") ||
        msg.includes("ECONNRESET");
      if (!transient || i === maxRetries - 1) throw err;
      const waitMs = (i + 1) * 8000;
      console.log(`  [retry] ${label} hit transient RPC error, retrying in ${waitMs / 1000}s...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

export async function deployWithFees(
  client: ReturnType<typeof createClient>,
  contractPath: string,
  args: any[] = [],
  waitUntil: "decided" | "finalized" = "finalized"
) {
  const code = fs.readFileSync(contractPath, "utf-8");
  const feeEst = await withRetry("estimateTransactionFees", () => client.estimateTransactionFees());
  const hash = await withRetry(`deploy:${path.basename(contractPath)}`, () =>
    client.deployContract({
      code,
      args,
      fees: pickFees(feeEst),
    })
  );
  console.log(`[deploy] ${path.basename(contractPath)} tx=${hash}`);
  const receipt = await withRetry(`wait:${hash.slice(0, 10)}`, () =>
    client.waitForTransactionReceipt({
      hash,
      waitUntil,
      interval: 8000,
      retries: 90,
    })
  );
  if (!isExecutionSuccess(receipt)) {
    throw new Error(`Deploy failed for ${contractPath}: ${extractLeaderError(receipt)}`);
  }
  const address = extractDeployedAddress(receipt);
  console.log(`[deploy] ${path.basename(contractPath)} finalized at ${address}`);
  return { hash, address, receipt };
}

export function ensureMessageRecipients(estimate: any, requiredRecipients: Address[] = []) {
  const fees = pickFees(estimate);
  if (!requiredRecipients.length) return fees;

  const allocs: any[] = Array.isArray(fees.messageAllocations)
    ? fees.messageAllocations.map((a: any) => ({ ...a }))
    : [];
  const template = allocs[0];
  const defaultBudget = template?.budget !== undefined ? BigInt(template.budget) : 120000000000010352n;
  const defaultFeeParams = template?.feeParams ?? "0x";
  const defaultMsgType = template?.messageType ?? 0;

  let addedBudget = 0n;
  for (const target of requiredRecipients) {
    const exists = allocs.some((a) => String(a.recipient || "").toLowerCase() === target.toLowerCase());
    if (!exists) {
      allocs.push({
        messageType: defaultMsgType,
        onAcceptance: false,
        recipient: target,
        budget: defaultBudget,
        feeParams: defaultFeeParams,
      });
      addedBudget += defaultBudget;
    }
  }

  if (addedBudget > 0n) {
    fees.messageAllocations = allocs;
    if (fees.distribution) {
      fees.distribution = {
        ...fees.distribution,
        totalMessageFees: BigInt(fees.distribution.totalMessageFees ?? 0) + addedBudget,
      };
    }
    if (fees.feeValue !== undefined) {
      fees.feeValue = BigInt(fees.feeValue) + addedBudget;
    }
  }
  return fees;
}

export async function writeWithFees(
  client: ReturnType<typeof createClient>,
  address: Address,
  functionName: string,
  args: any[] = [],
  waitUntil: "decided" | "finalized" = "finalized",
  requiredMessageRecipients: Address[] = []
) {
  let feeEst: any;
  try {
    feeEst = await withRetry(`estimateForWrite:${functionName}`, () =>
      client.estimateTransactionFeesForWrite({
        address,
        functionName,
        args,
      } as any)
    );
  } catch {
    feeEst = await withRetry(`estimateFallback:${functionName}`, () => client.estimateTransactionFees());
  }
  const fees = ensureMessageRecipients(feeEst, requiredMessageRecipients);
  const hash = await withRetry(`write:${functionName}`, () =>
    client.writeContract({
      address,
      functionName,
      args,
      fees,
    })
  );
  console.log(`[write] ${functionName}(${args.map((a) => String(a).slice(0, 32)).join(", ")}) tx=${hash}`);
  const receipt = await withRetry(`wait:${hash.slice(0, 10)}`, () =>
    client.waitForTransactionReceipt({
      hash,
      waitUntil,
      interval: 8000,
      retries: 90,
    })
  );
  const ok = isExecutionSuccess(receipt);
  console.log(`[write] ${functionName} status=${receipt?.status_name ?? receipt?.status} exec_ok=${ok}`);
  return { hash, receipt, ok };
}
