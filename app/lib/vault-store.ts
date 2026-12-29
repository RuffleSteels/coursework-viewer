import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { root } from "./vault";
import { r2Copy, r2Delete, r2DeletePrefix, r2Enabled, r2Get, r2GetStream, r2Head, r2List, r2PresignGet, r2PublicUrl, r2Put } from "./r2";

const R2_PREFIX = "vault/";

function r2Key(relPath: string): string {
  return R2_PREFIX + relPath.replace(/^\/+/, "");
}

function localPath(relPath: string): string {
  return join(root, relPath);
}

export function isUsingR2(): boolean {
  return r2Enabled();
}

export function vaultPresignGet(relPath: string, expiresSec = 180): string | null {
  if (!r2Enabled()) return null;
  return r2PresignGet(r2Key(relPath), expiresSec);
}

export function vaultDirectGet(relPath: string, version?: number | string, expiresSec = 300): string | null {
  if (!r2Enabled()) return null;
  const pub = r2PublicUrl(r2Key(relPath), version);
  if (pub) return pub;
  return r2PresignGet(r2Key(relPath), expiresSec);
}

export async function vaultStat(relPath: string): Promise<{ size: number; mtimeMs: number } | null> {
  if (r2Enabled()) {
    const head = await r2Head(r2Key(relPath));
    return head ? { size: head.size, mtimeMs: head.lastModified } : null;
  }
  const info = await stat(localPath(relPath)).catch(() => null);
  return info ? { size: info.size, mtimeMs: info.mtimeMs } : null;
}

export async function vaultExists(relPath: string): Promise<boolean> {
  return (await vaultStat(relPath)) !== null;
}

export async function vaultRead(relPath: string): Promise<Buffer | null> {
  if (r2Enabled()) return r2Get(r2Key(relPath));
  return readFile(localPath(relPath)).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
}

export async function vaultReadStream(relPath: string): Promise<{ stream: ReadableStream; size: number } | null> {
  if (r2Enabled()) return r2GetStream(r2Key(relPath));
  const full = localPath(relPath);
  const info = await stat(full).catch(() => null);
  if (!info) return null;
  return { stream: Readable.toWeb(createReadStream(full)) as ReadableStream, size: info.size };
}

export async function vaultWrite(relPath: string, bytes: Uint8Array | Buffer): Promise<void> {
  if (r2Enabled()) {
    await r2Put(r2Key(relPath), bytes, { contentLength: bytes.byteLength });
    return;
  }
  const full = localPath(relPath);
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  const tmp = `${full}.${randomUUID()}.tmp`;
  await writeFile(tmp, bytes, { mode: 0o600 });
  await rename(tmp, full);
}

export async function vaultCreateExclusive(relPath: string, bytes: Uint8Array | Buffer): Promise<boolean> {
  if (r2Enabled()) {
    return r2Put(r2Key(relPath), bytes, {
      contentLength: bytes.byteLength,
      ifNoneMatch: "*",
    });
  }
  const full = localPath(relPath);
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  return writeFile(full, bytes, { flag: "wx", mode: 0o600 }).then(() => true, () => false);
}

export async function vaultWriteStream(
  relPath: string,
  body: ReadableStream<Uint8Array>,
  expectedLength: number
): Promise<void> {
  if (r2Enabled()) {
    // Enforce exact length before uploading to R2
    let seen = 0;
    const bounded = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = body.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            seen += value.byteLength;
            if (seen > expectedLength) throw new Error("Length exceeded");
            controller.enqueue(value);
          }
          if (seen !== expectedLength) throw new Error("Incomplete upload");
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    const ok = await r2Put(r2Key(relPath), bounded, {
      contentLength: expectedLength,
      ifNoneMatch: "*",
    });
    if (!ok) throw new Error("Object already exists");
    return;
  }

  const full = localPath(relPath);
  await mkdir(dirname(full), { recursive: true, mode: 0o700 });
  const tmp = `${full}.partial`;
  try {
    async function* bounded() {
      let size = 0;
      const reader = body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > expectedLength) throw new Error("Length exceeded");
        yield value;
      }
      if (size !== expectedLength) throw new Error("Incomplete upload");
    }
    await pipeline(bounded(), createWriteStream(tmp, { flags: "wx", mode: 0o600 }));
    await rename(tmp, full);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

export async function vaultPromote(srcRelPath: string, dstRelPath: string): Promise<"ok" | "enoent" | "exists"> {
  if (r2Enabled()) {
    if (await vaultExists(dstRelPath)) return "exists";
    const copied = await r2Copy(r2Key(srcRelPath), r2Key(dstRelPath));
    return copied;
  }
  const src = localPath(srcRelPath);
  const dst = localPath(dstRelPath);
  await mkdir(dirname(dst), { recursive: true, mode: 0o700 });
  try {
    await link(src, dst);
    return "ok";
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return "enoent";
    if (code === "EEXIST") return "exists";
    throw err;
  }
}

export async function vaultListDir(relDir: string): Promise<Array<{ name: string; size: number; mtimeMs: number }>> {
  const clean = relDir.replace(/^\/+|\/+$/g, "");
  if (r2Enabled()) {
    const prefix = clean ? `${R2_PREFIX}${clean}/` : R2_PREFIX;
    const items = await r2List(prefix);
    const byName = new Map<string, { name: string; size: number; mtimeMs: number }>();
    for (const item of items) {
      const rest = item.key.slice(prefix.length);
      if (!rest) continue;
      const top = rest.split("/")[0];
      const existing = byName.get(top);
      if (!existing) {
        byName.set(top, { name: top, size: item.size, mtimeMs: item.lastModified });
      } else {
        existing.size += item.size;
        existing.mtimeMs = Math.max(existing.mtimeMs, item.lastModified);
      }
    }
    return [...byName.values()];
  }
  const dir = clean ? localPath(clean) : root;
  const names = await readdir(dir).catch(() => [] as string[]);
  const out: Array<{ name: string; size: number; mtimeMs: number }> = [];
  for (const name of names) {
    const info = await stat(join(dir, name)).catch(() => null);
    if (info) out.push({ name, size: info.size, mtimeMs: info.mtimeMs });
  }
  return out;
}

export async function vaultDelete(relPath: string): Promise<void> {
  if (r2Enabled()) {
    await r2Delete(r2Key(relPath));
    return;
  }
  await rm(localPath(relPath), { force: true });
}

export async function vaultDeletePrefix(relDir: string): Promise<void> {
  const clean = relDir.replace(/^\/+|\/+$/g, "");
  if (r2Enabled()) {
    await r2DeletePrefix(`${R2_PREFIX}${clean}/`);
    return;
  }
  await rm(localPath(clean), { recursive: true, force: true });
}
