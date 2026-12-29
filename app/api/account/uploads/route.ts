import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import {
  addPublicUpload,
  addUserUpload,
  getPublicUploads,
  getUserUploads,
  removeUserUpload,
  setUploadPublic,
} from "@/app/lib/accounts";
import { digest, root, valid } from "@/app/lib/vault";
import { rm } from "node:fs/promises";
import { join } from "node:path";

async function currentUser(): Promise<{ id: string; name: string } | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; name?: string | null; username?: string; role?: string } | undefined;
  if (!user?.id) return null;
  return { id: user.id, name: user.name || user.username || "Member" };
}

const HASH_LINK_RE = /#(view|owner)\/[a-f0-9]{64}\/[a-f0-9]{64}(\/[a-f0-9]{64})?$/;

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("scope") === "public") {
    const publicUploads = await getPublicUploads();
    return Response.json({ uploads: publicUploads }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const uploads = await getUserUploads(user.id);
  return Response.json({ uploads }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const user = await currentUser();

  let body: {
    title?: string;
    fileName?: string;
    kind?: "pptx" | "pdf";
    size?: number;
    viewLink?: string;
    ownerLink?: string;
    deleteToken?: string;
    isPublic?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const viewLink = (body.viewLink || "").trim();
  const ownerLink = (body.ownerLink || "").trim() || undefined;
  const deleteToken = (body.deleteToken || "").trim() || undefined;
  const isPublic = !!body.isPublic;

  if (!viewLink || !HASH_LINK_RE.test(viewLink)) {
    return Response.json({ error: "Invalid presentation link." }, { status: 400 });
  }
  if (ownerLink && !HASH_LINK_RE.test(ownerLink)) {
    return Response.json({ error: "Invalid editing link." }, { status: 400 });
  }
  if (deleteToken && !valid(deleteToken)) {
    return Response.json({ error: "Invalid deletion token." }, { status: 400 });
  }

  // Allow anonymous users to publish directly to Public uploads if they explicitly checked "Publish"
  if (!user) {
    if (!isPublic) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const pub = await addPublicUpload({
      title: body.title || body.fileName || "Untitled presentation",
      fileName: body.fileName || "presentation.pptx",
      kind: body.kind === "pdf" ? "pdf" : "pptx",
      size: Number(body.size) || 0,
      viewLink,
      authorName: "Guest",
    });
    return Response.json({ publicUpload: pub }, { status: 201, headers: { "Cache-Control": "no-store" } });
  }

  const saved = await addUserUpload(
    user.id,
    {
      title: body.title || body.fileName || "Untitled presentation",
      fileName: body.fileName || "presentation.pptx",
      kind: body.kind === "pdf" ? "pdf" : "pptx",
      size: Number(body.size) || 0,
      viewLink,
      ownerLink,
      deleteToken,
      isPublic,
    },
    user.name
  );

  return Response.json({ upload: saved }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: { id?: string; isPublic?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  if (!body.id || typeof body.isPublic !== "boolean") {
    return Response.json({ error: "Missing id or isPublic" }, { status: 400 });
  }

  const updated = await setUploadPublic(user.id, body.id, body.isPublic, user.name);
  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });

  return Response.json({ upload: updated }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const purge = url.searchParams.get("purge") === "1";
  if (!id) return Response.json({ error: "Missing id" }, { status: 400 });

  const removed = await removeUserUpload(user.id, id);
  if (!removed) return Response.json({ error: "Not found" }, { status: 404 });

  if (purge && removed.deleteToken && valid(removed.deleteToken)) {
    const objectId = digest(removed.deleteToken);
    await rm(join(root, "file-" + objectId), { force: true });
    await rm(join(root, "changes-" + objectId), { force: true, recursive: true });
  }

  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
