import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import {
  addUserUpload, libraryWithAccess, sharedUploads, rememberShared,
  getPublicUploads,
  getUserUploads,
  removeUserUpload,
  setUploadPublic,
} from "@/app/lib/accounts";
import { canRead, changeAccess, currentLink, libraryWrite } from "@/app/lib/sharing";
import { digest, valid } from "@/app/lib/vault";
import { pendingPath } from "@/app/lib/pending-uploads";
import { vaultDelete, vaultDeletePrefix, vaultExists, vaultPromote } from "@/app/lib/vault-store";

async function currentUser(): Promise<{ id: string; name: string } | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; name?: string | null; username?: string; role?: string } | undefined;
  if (!user?.id) return null;
  return { id: user.id, name: user.name || user.username || "Member" };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("scope") === "public") {
    const publicUploads = await getPublicUploads();
    return Response.json({ uploads: publicUploads }, { headers: { "Cache-Control": "no-store" } });
  }
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const object = url.searchParams.get("object");
  if (object !== null) {
    if (!valid(object)) return new Response(null, { status: 400 });
    const item = (await getUserUploads(user.id)).find(u => u.ownerLink?.includes("#owner/"+object+"/"));
    const owner = item ? { ...item, shareLink: await currentLink(item.viewLink) } : null;
    return Response.json({ owner, accountId: user.id }, { headers: { "Cache-Control": "no-store" } });
  }
  const uploads = await libraryWithAccess(user.id);
  const shared = url.searchParams.has("shared") ? await sharedUploads(user.id) : undefined;
  return Response.json({ uploads, shared, accountId: user.id }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  return libraryWrite(() => postUpload(req));
}

async function postUpload(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in required." }, { status: 401 });

  let body: {
    accountId?: string | null;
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

  if (body?.accountId !== user.id) {
    return Response.json({ error: "Account changed. Sign in again before saving." }, { status: 409 });
  }

  const { viewLink, ownerLink, deleteToken } = body;
  if (typeof viewLink !== "string" || typeof deleteToken !== "string") {
    return Response.json({ error: "Missing upload details." }, { status: 400 });
  }
  const match = viewLink.match(/^(https?:\/\/[^/?#\s]+(?:\/coursework)?\/view\/private)#view\/([a-f0-9]{64})\/([a-f0-9]{64})$/);
  if (!match || !valid(deleteToken) || digest(deleteToken) !== match[2] ||
      ownerLink !== `${match[1]}#owner/${match[2]}/${match[3]}/${deleteToken}`) {
    return Response.json({ error: "Invalid upload details." }, { status: 400 });
  }

  const id = match[2];
  const stage = pendingPath(user.id, id);
  const fileKey = `file-${id}`;
  const existing = (await getUserUploads(user.id)).find(item => item.viewLink === viewLink);
  // A response can be lost after the library write. Retrying must not duplicate the entry.
  if (existing) return Response.json({ upload: {...existing, shareLink: await currentLink(existing.viewLink)} });

  const promoted = await vaultPromote(`${stage}/file`, fileKey);
  if (promoted !== "ok") {
    const expired = promoted === "enoent";
    return Response.json({ error: expired ? "Upload expired. Select your file again." : "Could not finish saving." },
      { status: expired ? 410 : 409 });
  }

  let saved;
  let linkedFonts = false;
  try {
    const stagedFonts = `${stage}/changes/fonts`;
    if (await vaultExists(stagedFonts)) {
      const fontsPromoted = await vaultPromote(stagedFonts, `changes-${id}/fonts`);
      if (fontsPromoted === "ok") linkedFonts = true;
    }
    saved = await addUserUpload(user.id, {
      title: body.title || body.fileName || "Untitled presentation",
      fileName: body.fileName || "presentation.pptx",
      kind: body.kind === "pdf" ? "pdf" : "pptx",
      size: Number(body.size) || 0,
      viewLink, ownerLink, deleteToken,
      isPublic: false,
    }, user.name);
  } catch (error) {
    if (linkedFonts) await vaultDelete(`changes-${id}/fonts`);
    await vaultDelete(fileKey);
    throw error;
  }
  await vaultDeletePrefix(stage);
  if (body.isPublic === true) {
    saved = await setUploadPublic(user.id, saved.id, true, user.name) ?? saved;
  }
  return Response.json({ upload: saved }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: Request) {
  return libraryWrite(() => patchUpload(req));
}

async function patchUpload(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: { id?: string; isPublic?: boolean; fragment?: string | null; grant?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  if (body?.id && body.fragment !== undefined) {
    const item = (await getUserUploads(user.id)).find(u => u.id === body.id);
    if (!item?.deleteToken || !valid(item.deleteToken)) return new Response(null, { status: 403 });
    const id = digest(item.deleteToken);
    if (body.fragment !== null && (typeof body.fragment !== "string" || typeof body.grant !== "string" ||
        (body.fragment.startsWith("view/") && body.fragment !== item.viewLink.split("#")[1]+"/"+body.grant)))
      return new Response(null, {status:400});
    if (!await changeAccess(id, body.fragment, body.grant ?? "")) return new Response(null, {status:400});
    if (item.isPublic) await setUploadPublic(user.id, item.id, false, user.name);
    return Response.json({upload: {...item, isPublic:false, shareLink:await currentLink(item.viewLink)}});
  }

  if (!body?.id || typeof body.isPublic !== "boolean") {
    return Response.json({ error: "Missing id or isPublic" }, { status: 400 });
  }

  const updated = await setUploadPublic(user.id, body.id, body.isPublic, user.name);
  if (!updated) return Response.json({ error: "Not found" }, { status: 404 });

  return Response.json({ upload: updated }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  return libraryWrite(() => deleteUpload(req));
}

async function deleteUpload(req: Request) {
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
    await vaultDelete(`file-${objectId}`);
    await vaultDeletePrefix(`changes-${objectId}`);
  }

  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}


export async function PUT(req: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, {status:401});
  const body = await req.json().catch(() => null);
  if (body?.accountId !== user.id || typeof body.fragment !== "string" || typeof body.title !== "string")
    return new Response(null, {status:400});
  const { fragment, title } = body;
  if (!/^(?:view\/[a-f0-9]{64}\/[a-f0-9]{64}(?:\/[a-f0-9]{64})?|locked\/[a-f0-9]{64}\/[\w-]{80,200})$/.test(fragment))
    return new Response(null, {status:400});
  const id = fragment.split("/")[1];
  const grant = req.headers.get("x-share-grant") || "";
  if ((grant && digest(grant) === id) || !await canRead(id, grant) ||
      !await vaultExists(`file-${id}`)) return new Response(null,{status:403});
  if ((await getUserUploads(user.id)).some(u => u.ownerLink?.includes("#owner/"+id+"/")))
    return new Response(null, {status:204});
  await libraryWrite(() => rememberShared(user.id, {
    id, title:title.slice(0,200), fragment, openedAt:new Date().toISOString()
  }));
  return new Response(null, {status:204});
}
