import "server-only";

export interface MailResult {
  delivered: boolean;
  devCode?: string;
}

export async function sendVerificationEmail(
  to: string,
  code: string,
  purpose: "signup" | "reset" | "email-change"
): Promise<MailResult> {
  const subject =
    purpose === "reset"
      ? "Reset your Coursework password"
      : purpose === "email-change"
        ? "Verify your new email address"
        : "Your Coursework verification code";

  const intro =
    purpose === "reset"
      ? "Use this 6-digit code to reset your Coursework password:"
      : purpose === "email-change"
        ? "Use this 6-digit code to confirm your new email address:"
        : "Use this 6-digit code to verify your email and finish creating your Coursework account:";

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || "Coursework <onboarding@resend.dev>";

  if (apiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text: `${intro}\n\n${code}\n\nThis code expires in 10 minutes. If you didn't request this, you can ignore this email.`,
          html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:460px;margin:0 auto;padding:24px;background:#111;color:#eee;border-radius:10px;">
            <h2 style="margin:0 0 12px;color:#c8b97a;">Coursework</h2>
            <p style="margin:0 0 16px;color:#ccc;line-height:1.5;">${intro}</p>
            <div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:14px 18px;background:#1c1d22;border:1px solid #333;border-radius:8px;text-align:center;color:#fff;">${code}</div>
            <p style="margin:16px 0 0;font-size:12px;color:#888;">This code expires in 10 minutes.</p>
          </div>`,
        }),
      });
      if (res.ok) return { delivered: true };
      console.error("[mailer] Resend failed:", res.status, await res.text().catch(() => ""));
    } catch (err) {
      console.error("[mailer] Resend error:", err);
    }
  }

  // Local / unconfigured fallback: log code to server console and expose devCode only outside production
  console.log(`[Coursework ${purpose} code] ${to} -> ${code}`);
  return {
    delivered: false,
    devCode: process.env.NODE_ENV !== "production" ? code : undefined,
  };
}
