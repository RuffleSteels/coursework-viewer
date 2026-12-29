import { getServerSession } from "next-auth";
import { authOptions } from "@/app/lib/auth";
import {
  createVerificationCode,
  getUserByEmail,
  getUserByUsername,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
} from "@/app/lib/accounts";
import { sendVerificationEmail } from "@/app/lib/mailer";
import { limited } from "@/app/lib/throttle";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited("verify-code:" + ip)) {
    return Response.json({ error: "Too many code requests. Wait a few minutes." }, { status: 429 });
  }

  let body: { purpose?: string; email?: string; username?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const purpose = body.purpose;
  if (purpose !== "signup" && purpose !== "reset" && purpose !== "email-change") {
    return Response.json({ error: "Invalid verification purpose." }, { status: 400 });
  }

  const email = normalizeEmail(body.email || "");
  if (!isValidEmail(email)) {
    return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  if (purpose === "signup") {
    if (body.username !== undefined) {
      const uname = normalizeUsername(body.username);
      if (!isValidUsername(uname)) {
        return Response.json(
          { error: "Username must be 3–32 characters (letters, numbers, ., _, -) and cannot be 'admin'." },
          { status: 400 }
        );
      }
      if (await getUserByUsername(uname)) {
        return Response.json({ error: "That username is already taken." }, { status: 409 });
      }
    }
    if (await getUserByEmail(email)) {
      return Response.json({ error: "An account with that email already exists." }, { status: 409 });
    }
    const code = await createVerificationCode("signup", email);
    const mail = await sendVerificationEmail(email, code, "signup");
    return Response.json({ ok: true, delivered: mail.delivered, devCode: mail.devCode });
  }

  if (purpose === "email-change") {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId || userId === "admin") {
      return Response.json({ error: "Sign in required." }, { status: 401 });
    }
    const existing = await getUserByEmail(email);
    if (existing && existing.id !== userId) {
      return Response.json({ error: "That email is already linked to another account." }, { status: 409 });
    }
    const code = await createVerificationCode("email-change", email);
    const mail = await sendVerificationEmail(email, code, "email-change");
    return Response.json({ ok: true, delivered: mail.delivered, devCode: mail.devCode });
  }

  // purpose === "reset"
  const user = await getUserByEmail(email);
  if (!user) {
    // Don't reveal whether an email exists in production
    return Response.json({ ok: true, delivered: false });
  }
  const code = await createVerificationCode("reset", email);
  const mail = await sendVerificationEmail(email, code, "reset");
  return Response.json({ ok: true, delivered: mail.delivered, devCode: mail.devCode });
}
