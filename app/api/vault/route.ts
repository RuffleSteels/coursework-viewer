import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import { pendingPath } from "@/app/lib/pending-uploads";
import { policy } from "@/app/lib/sharing";
import { digest, valid } from "@/app/lib/vault";
import {
  vaultCreateExclusive,
  vaultDelete,
  vaultDeletePrefix,
  vaultDirectGet,
  vaultExists,
  vaultListDir,
  vaultRead,
  vaultReadStream,
  vaultStat,
  vaultWrite,
  vaultWriteStream,
} from "@/app/lib/vault-store";

async function uploadUser(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string } | undefined;
  return user?.id && user.id === req.headers.get("x-account-id") ? user.id : null;
}

function headers() {
  return new Headers({ "Cache-Control": "no-store, no-transform" });
}

const digestBytes = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const isValidSlideKey = (page: string) =>
  page === "bookmarks" ||
  page === "fonts" ||
  page === "order" ||
  page === "notes" ||
  page === "manifest" ||
  (/^[0-9]{1,5}$/.test(page) && Number(page) < 300) ||
  (/^p[0-9]{1,5}$/.test(page) && Number(page.slice(1)) < 300);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const h = headers();
  if (!valid(id)) return new Response(null, { status: 404, headers: h });

  const fileKey = `file-${id}`;
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  const isOwnerToken = valid(token) && digest(token) === id;
  const page = url.searchParams.get("slide");
  const wantMeta = url.searchParams.get("meta") === "1";

  const checkPolicy = (rule: Awaited<ReturnType<typeof policy>>) => {
    if (isOwnerToken) return true;
    if (!rule) return !token;
    if (!valid(token) || rule.mode === "private") return false;
    return rule.mode === "locked" ? digest(token) === rule.proof : token === rule.grant;
  };

  // Fast metadata + presigned R2 URLs endpoint (enables <0.5s lazy slide loading)
  if (wantMeta) {
    const [info, rule, entries] = await Promise.all([
      vaultStat(fileKey),
      policy(id),
      vaultListDir(`changes-${id}`),
    ]);
    if (!info) return new Response(null, { status: 404, headers: h });
    if (!checkPolicy(rule)) return new Response(null, { status: 403, headers: h });

    const names = entries.map((e) => e.name);
    const slideUrls: Record<string, string> = {};
    for (const entry of entries) {
      if (isValidSlideKey(entry.name)) {
        const direct = vaultDirectGet(`changes-${id}/${entry.name}`, Math.floor(entry.mtimeMs), 300);
        if (direct) slideUrls[entry.name] = direct;
      }
    }
    const viewerAccess = isOwnerToken
      ? !rule
        ? "original"
        : rule.mode === "locked"
          ? "locked/" + rule.wrapped
          : rule.mode === "view"
            ? "view/" + rule.grant
            : "private"
      : undefined;

    return Response.json(
      {
        size: info.size,
        viewerAccess,
        hasManifest: names.includes("manifest"),
        hasBookmarks: names.includes("bookmarks"),
        hasFonts: names.includes("fonts"),
        hasOrder: names.includes("order"),
        hasNotes: names.includes("notes"),
        edited: names.filter((n) => /^[0-9]+$/.test(n)).map(Number),
        fileUrl: vaultDirectGet(fileKey, Math.floor(info.mtimeMs), 300),
        slideUrls,
      },
      { headers: h }
    );
  }

  if (page !== null) {
    if (!isValidSlideKey(page)) {
      return new Response(null, { status: 400, headers: h });
    }
    // Run existence, policy, and patch read in parallel (1 R2 round-trip instead of 3)
    const [exists, rule, patch] = await Promise.all([
      vaultExists(fileKey),
      isOwnerToken ? Promise.resolve(null) : policy(id),
      vaultRead(`changes-${id}/${page}`),
    ]);
    if (!exists) return new Response(null, { status: 404, headers: h });
    if (!checkPolicy(rule)) return new Response(null, { status: 403, headers: h });
    h.set("ETag", patch ? digestBytes(patch) : "none");
    return new Response(patch ? new Uint8Array(patch) : null, { status: patch ? 200 : 204, headers: h });
  }

  // Run policy, change-list, and main file stream in parallel (1 R2 round-trip instead of 5!)
  const [rule, entries, opened] = await Promise.all([
    policy(id),
    vaultListDir(`changes-${id}`),
    vaultReadStream(fileKey),
  ]);

  if (!opened) return new Response(null, { status: 404, headers: h });
  if (!checkPolicy(rule)) {
    void opened.stream.cancel().catch(() => {});
    return new Response(null, { status: 403, headers: h });
  }

  // Owner links also work outside an account session. Only the verified
  // owner needs the current grant or wrapped payload to share a viewer link.
  if (isOwnerToken) {
    h.set(
      "X-Viewer-Access",
      !rule
        ? "original"
        : rule.mode === "locked"
          ? "locked/" + rule.wrapped
          : rule.mode === "view"
            ? "view/" + rule.grant
            : "private"
    );
  }

  const edited = entries.map((e) => e.name);
  if (edited.includes("bookmarks")) h.set("X-Bookmarks", "1");
  if (edited.includes("fonts")) h.set("X-Fonts", "1");
  if (edited.includes("order")) h.set("X-Order", "1");
  if (edited.includes("notes")) h.set("X-Notes", "1");
  h.set("X-Edited", edited.filter((n) => /^[0-9]+$/.test(n)).join(","));
  h.set("Content-Type", "application/octet-stream");
  h.set("Content-Length", String(opened.size));
  h.set("X-File-Size", String(opened.size));
  return new Response(opened.stream, { headers: h });
}

export async function DELETE(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  const h = headers();
  if (!valid(token)) return new Response(null, { status: 400, headers: h });
  const id = digest(token);
  await vaultDelete(`file-${id}`);
  await vaultDeletePrefix(`changes-${id}`);
  return new Response(null, { status: 204, headers: h });
}

export async function PUT(req: Request) {
  const h = headers();
  const reply = (status: number) => new Response(null, { status, headers: h });
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  const id = digest(token);
  const page = new URL(req.url).searchParams.get("slide") || "";
  if (!valid(token)) return reply(403);

  const staging = req.headers.has("x-account-id");
  const userId = staging ? await uploadUser(req) : null;
  if (staging && (!userId || page !== "fonts")) return reply(403);

  const stage = userId ? pendingPath(userId, id) : null;
  const source = stage ? `${stage}/file` : `file-${id}`;
  if (!(await vaultExists(source))) return reply(403);

  if (!isValidSlideKey(page)) {
    return reply(400);
  }

  const isPreviewChunk = page === "manifest" || /^p[0-9]{1,5}$/.test(page);
  const size = Number(req.headers.get("content-length"));
  const maxSingle = isPreviewChunk ? 15 * 1024 * 1024 : 101 * 1024 * 1024;
  if (!size || size > maxSingle) return reply(413);

  const dir = stage ? `${stage}/changes` : `changes-${id}`;
  const targetKey = `${dir}/${page}`;
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length !== size || size < 29) return reply(400);

  // Immutable per-slide preview chunks (p0..p299) can upload concurrently without a global dir lock
  if (/^p[0-9]{1,5}$/.test(page)) {
    if (req.headers.get("if-match") === "none") {
      await vaultCreateExclusive(targetKey, bytes);
    } else {
      await vaultWrite(targetKey, bytes);
    }
    h.set("ETag", digestBytes(bytes));
    return reply(204);
  }

  const lockKey = `${dir}/writing`;
  const lockInfo = await vaultStat(lockKey);
  if (lockInfo && Date.now() - lockInfo.mtimeMs > 60_000) await vaultDelete(lockKey);
  if (!(await vaultCreateExclusive(lockKey, Buffer.alloc(0)))) return reply(409);

  try {
    const current = await vaultRead(targetKey);
    if (req.headers.get("if-match") !== (current ? digestBytes(current) : "none")) return reply(409);
    const items = await vaultListDir(dir);
    let total = size;
    for (const item of items) {
      if (item.name !== page && item.name !== "writing" && !/^p[0-9]+$/.test(item.name) && item.name !== "manifest") {
        total += item.size;
      }
    }
    if (total > 105 * 1024 * 1024) return reply(413);
    if (!(await vaultExists(source))) return reply(403);
    await vaultWrite(targetKey, bytes);
    h.set("ETag", digestBytes(bytes));
    return reply(204);
  } finally {
    await vaultDelete(lockKey);
  }
}

export async function POST(req: Request) {
  const h = headers();
  const reply = (status: number) => new Response(null, { status, headers: h });
  const userId = await uploadUser(req);
  if (!userId) return reply(401);
  const id = req.headers.get("x-object") || "";
  const length = Number(req.headers.get("content-length"));
  if (!req.body || !Number.isSafeInteger(length) || length < 30 || length > 250 * 1024 * 1024 + 4096) {
    return reply(413);
  }
  if (!valid(id)) return reply(400);
  if (await vaultExists(`file-${id}`)) return reply(409);

  const stage = pendingPath(userId, id);
  const stageFile = `${stage}/file`;
  if (await vaultExists(stageFile)) return reply(409);

  try {
    await vaultWriteStream(stageFile, req.body, length);
  } catch {
    await vaultDeletePrefix(stage);
    return reply(409);
  }
  return reply(201);
}
