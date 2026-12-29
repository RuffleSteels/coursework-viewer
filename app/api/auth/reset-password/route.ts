import { resetPasswordByEmail } from "@/app/lib/accounts";
import { limited } from "@/app/lib/throttle";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited("reset-pw:" + ip)) {
    return Response.json({ error: "Too many attempts. Wait a few minutes." }, { status: 429 });
  }

  let body: { email?: string; code?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    await resetPasswordByEmail(body.email || "", body.code || "", body.newPassword || "");
    return Response.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reset password.";
    return Response.json({ error: message }, { status: 400 });
  }
}
