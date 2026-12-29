import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import {
  changeUserPassword,
  deleteUserAccount,
  getUserById,
  getUserUploads,
  normalizeEmail,
  updateUserProfile,
  verifyCode,
} from "@/app/lib/accounts";

async function getSignedInUserId() {
  const session = await getServerSession(authOptions);
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id || id === "admin") return null;
  return id;
}

export async function GET() {
  const userId = await getSignedInUserId();
  if (!userId) return Response.json({ error: "Sign in required." }, { status: 401 });
  const user = await getUserById(userId);
  if (!user) return Response.json({ error: "Account not found." }, { status: 404 });
  const uploads = await getUserUploads(userId);
  return Response.json({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email || "",
    emailVerified: !!user.emailVerified,
    createdAt: user.createdAt,
    uploadCount: uploads.length,
  });
}

export async function PATCH(req: Request) {
  const userId = await getSignedInUserId();
  if (!userId) return Response.json({ error: "Sign in required." }, { status: 401 });

  let body: {
    action?: "profile" | "password";
    username?: string;
    displayName?: string;
    email?: string;
    emailCode?: string;
    currentPassword?: string;
    newPassword?: string;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    if (body.action === "password") {
      await changeUserPassword(userId, body.currentPassword || "", body.newPassword || "");
      return Response.json({ ok: true });
    }

    const current = await getUserById(userId);
    if (!current) return Response.json({ error: "Account not found." }, { status: 404 });

    let nextEmail: string | undefined;
    let emailVerified: boolean | undefined;
    if (body.email !== undefined) {
      const normalized = normalizeEmail(body.email);
      if (normalized && normalized !== (current.email || "")) {
        const ok = await verifyCode("email-change", normalized, body.emailCode || "", true);
        if (!ok) {
          return Response.json({ error: "Invalid or expired 6-digit verification code for your new email." }, { status: 400 });
        }
        nextEmail = normalized;
        emailVerified = true;
      }
    }

    const updated = await updateUserProfile(userId, {
      username: body.username,
      displayName: body.displayName,
      ...(nextEmail ? { email: nextEmail, emailVerified } : {}),
    });

    return Response.json({
      id: updated.id,
      username: updated.username,
      displayName: updated.displayName,
      email: updated.email || "",
      emailVerified: !!updated.emailVerified,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not update account.";
    return Response.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const userId = await getSignedInUserId();
  if (!userId) return Response.json({ error: "Sign in required." }, { status: 401 });

  let body: { password?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    await deleteUserAccount(userId, body.password || "");
    return Response.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete account.";
    return Response.json({ error: message }, { status: 400 });
  }
}
