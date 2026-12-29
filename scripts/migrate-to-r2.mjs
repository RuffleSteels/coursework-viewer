#!/usr/bin/env node
// Migrates all local data/vault/* files to the Cloudflare R2 bucket `vellum` (EU jurisdiction)
// using the authenticated `wrangler` CLI. Preserves exact E2EE ciphertext and key layout (`vault/...`).

import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const BUCKET = process.env.R2_BUCKET || "vellum";
const JURISDICTION = process.env.R2_JURISDICTION || "eu";
const ROOT = join(process.cwd(), "data", "vault");
const CONCURRENCY = 4;

async function collectFiles(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectFiles(full)));
    } else if (entry.isFile()) {
      if (entry.name === "writing" || entry.name.endsWith(".tmp") || entry.name.endsWith(".partial")) continue;
      const info = await stat(full);
      out.push({ full, key: "vault/" + relative(ROOT, full).replace(/\\/g, "/"), size: info.size });
    }
  }
  return out;
}

async function uploadOne(item, idx, total) {
  const mb = (item.size / (1024 * 1024)).toFixed(2);
  console.log(`[${idx + 1}/${total}] Uploading ${item.key} (${mb} MB)...`);
  await execFileAsync(
    "wrangler",
    [
      "r2",
      "object",
      "put",
      `${BUCKET}/${item.key}`,
      "--file",
      item.full,
      "--remote",
      "--jurisdiction",
      JURISDICTION,
      "--content-type",
      "application/octet-stream",
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );
  console.log(`[${idx + 1}/${total}] Done ${item.key}`);
}

const files = await collectFiles(ROOT);
console.log(`Found ${files.length} vault objects to upload to R2 bucket "${BUCKET}" (${JURISDICTION}).`);

let cursor = 0;
let uploaded = 0;
const workers = Array.from({ length: Math.min(CONCURRENCY, files.length) }, async () => {
  while (cursor < files.length) {
    const i = cursor++;
    await uploadOne(files[i], i, files.length);
    uploaded++;
  }
});

await Promise.all(workers);
console.log(`Successfully migrated ${uploaded}/${files.length} vault objects to R2 (${BUCKET}).`);
