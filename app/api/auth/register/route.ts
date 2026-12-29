import { createUser, isValidEmail, normalizeEmail, verifyCode } from "@/app/lib/accounts";
import { limited } from "@/app/lib/throttle";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited("register:" + ip)) {
    return Response.json({ error: "Too many attempts. Please wait a few minutes." }, { status: 429 });
  }

  let body: { username?: string; password?: string; displayName?: string; email?: string; code?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const rawEmail = body.email?.trim() || "";
  let emailVerified = false;
  if (rawEmail) {
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    const ok = await verifyCode("signup", email, body.code || "", true);
    if (!ok) {
      return Response.json({ error: "Invalid or expired 6-digit verification code." }, { status: 400 });
    }
    emailVerified = true;
  }

  try {
    const user = await createUser(
      body.username || "",
      body.password || "",
      body.displayName,
      rawEmail || undefined,
      emailVerified
    );
    return Response.json(
      { id: user.id, username: user.username, displayName: user.displayName, email: user.email },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not create account.";
    return Response.json({ error: message }, { status: 400 });
  }
}
