import fs from "node:fs";
import path from "node:path";
import {
  DEPLOY_DIR,
  deployWithFees,
  loadOrCreateKeys,
  makeClient,
  STUDIONET_EXPLORER,
  writeWithFees,
} from "./studionet.js";

const PROBE_URLS = [
  {
    label: "github-llmc-pinned",
    url: "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md",
  },
  {
    label: "arxiv-vllm-2309.06180v1",
    url: "https://export.arxiv.org/api/query?id_list=2309.06180v1",
  },
  {
    label: "arxiv-flashattn-2205.14135v2",
    url: "https://export.arxiv.org/api/query?id_list=2205.14135v2",
  },
  {
    label: "github-lmeval-pinned",
    url: "https://raw.githubusercontent.com/EleutherAI/lm-evaluation-harness/d6de81643928d653435c431bae19945d41d32520/README.md",
  },
];

async function main() {
  const keys = loadOrCreateKeys();
  const { client, account } = makeClient(keys.deployer);
  console.log(`Probing StudioNet as ${account.address}`);

  const probeAddr = (process.env.PROBE_ADDRESS || "0xD25f471Fe531d533b9aeeecb5933c88EF94137f5") as `0x${string}`;
  const deployTx = "0x280cdfe1c8c475733e362f0ac56d0ebd67813aacf2ba59f025279ee9cdb303fc";
  console.log(`Using deployed SourceProbe at ${probeAddr}`);

  const results: any[] = [];
  for (const item of PROBE_URLS) {
    const res = await writeWithFees(client, probeAddr, "probe_url", [item.url], "finalized");
    let parsed: any = null;
    if (res.ok) {
      const last = await client.readContract({
        address: probeAddr,
        functionName: "get_last_result",
        args: [],
      });
      try {
        parsed = JSON.parse(String(last));
      } catch {
        parsed = String(last);
      }
    }
    results.push({
      label: item.label,
      url: item.url,
      txHash: res.hash,
      explorerUrl: `${STUDIONET_EXPLORER}/transactions/${res.hash}`,
      ok: res.ok,
      result: parsed,
    });
    console.log(`  -> ${item.label}: ok=${res.ok}`, parsed);
  }

  const out = {
    network: "studionet",
    runner: "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0",
    probeContract: probeAddr,
    deployTx,
    probedAt: new Date().toISOString(),
    results,
  };
  fs.writeFileSync(path.join(DEPLOY_DIR, "probe.json"), JSON.stringify(out, null, 2));
  console.log("Saved deploy/probe.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
