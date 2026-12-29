"use client";

import { signIn } from "next-auth/react";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

function AuthForm() {
  const searchParams = useSearchParams();
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/coursework";
  const callbackUrl = searchParams.get("callbackUrl") || basePath;
  const initialMode = searchParams.get("mode") === "signup" ? "signup" : "signin";

  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(initialMode);
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [devCode, setDevCode] = useState("");
  const [loading, setLoading] = useState(false);

  function goToDestination() {
    const target = new URL(callbackUrl, window.location.origin);
    window.location.href =
      target.origin === window.location.origin &&
      (target.pathname === basePath || target.pathname.startsWith(basePath + "/"))
        ? target.href
        : basePath;
  }

  function switchMode(next: "signin" | "signup" | "forgot") {
    setMode(next);
    setStep(1);
    setError("");
    setInfo("");
    setDevCode("");
    setCode("");
  }

  async function requestCode(purpose: "signup" | "reset") {
    setError("");
    setInfo("");
    setDevCode("");
    setLoading(true);
    try {
      const res = await fetch(`${basePath}/api/auth/verify-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose,
          email: email.trim(),
          ...(purpose === "signup" ? { username: username.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not send verification code.");
        return;
      }
      if (data.devCode) setDevCode(data.devCode);
      setInfo(
        data.delivered
          ? `We sent a 6-digit code to ${email.trim()}.`
          : `Enter the 6-digit code generated for ${email.trim()}.`
      );
      setStep(2);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");

    if (mode === "signin") {
      setLoading(true);
      try {
        const res = await signIn("credentials", {
          username: username.trim(),
          password,
          redirect: false,
        });
        if (res?.error) {
          setError("Incorrect username/email or password.");
          setLoading(false);
        } else {
          goToDestination();
        }
      } catch {
        setError("Something went wrong. Try again.");
        setLoading(false);
      }
      return;
    }

    if (mode === "signup") {
      if (step === 1) {
        if (password.length < 8) {
          setError("Password must be at least 8 characters.");
          return;
        }
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        await requestCode("signup");
        return;
      }

      setLoading(true);
      try {
        const regRes = await fetch(`${basePath}/api/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: username.trim(),
            displayName: displayName.trim() || undefined,
            email: email.trim(),
            code: code.trim(),
            password,
          }),
        });
        const regData = await regRes.json().catch(() => ({}));
        if (!regRes.ok) {
          setError(regData.error || "Could not create account.");
          setLoading(false);
          return;
        }
        const res = await signIn("credentials", {
          username: username.trim(),
          password,
          redirect: false,
        });
        if (res?.error) {
          switchMode("signin");
          setInfo("Account created! Sign in with your new credentials.");
        } else {
          goToDestination();
        }
      } catch {
        setError("Something went wrong. Try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    // mode === "forgot"
    if (step === 1) {
      await requestCode("reset");
      return;
    }
    if (password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${basePath}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          code: code.trim(),
          newPassword: password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not reset password.");
        setLoading(false);
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setUsername(email.trim());
      switchMode("signin");
      setInfo("Password updated. You can now sign in with your new password.");
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-card">
      <div className="auth-header">
        <Link href="/" className="nav-logo" style={{ fontSize: "24px" }}>
          Coursework
        </Link>
        <h1>
          {mode === "signup"
            ? step === 2 ? "Verify your email" : "Create account"
            : mode === "forgot"
              ? "Reset password"
              : "Sign in"}
        </h1>
        <p>
          {mode === "signup"
            ? step === 2
              ? "Enter the 6-digit verification code to finish creating your account."
              : "Save your encrypted presentations to your account."
            : mode === "forgot"
              ? "Enter your account email and we'll send a 6-digit reset code."
              : "Sign in with your username or email to access your uploads."}
        </p>
      </div>

      {mode !== "forgot" && (
        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            className={`auth-tab ${mode === "signin" ? "auth-tab--active" : ""}`}
            onClick={() => switchMode("signin")}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={`auth-tab ${mode === "signup" ? "auth-tab--active" : ""}`}
            onClick={() => switchMode("signup")}
          >
            Create account
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="auth-form">
        {mode === "signin" && (
          <>
            <label className="auth-field">
              <span>Username or email</span>
              <input
                type="text"
                className="title-field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="auth-field">
              <span>Password</span>
              <input
                type="password"
                className="title-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "-4px" }}>
              <button
                type="button"
                className="btn btn--ghost"
                style={{ fontSize: "12px", padding: "2px 4px", color: "var(--accent)" }}
                onClick={() => switchMode("forgot")}
              >
                Forgot password?
              </button>
            </div>
          </>
        )}

        {mode === "signup" && step === 1 && (
          <>
            <label className="auth-field">
              <span>Username</span>
              <input
                type="text"
                className="title-field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="letters, numbers, . _ -"
                autoComplete="username"
                required
              />
            </label>
            <label className="auth-field">
              <span>Display name <small>(optional)</small></span>
              <input
                type="text"
                className="title-field"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
              />
            </label>
            <label className="auth-field">
              <span>Email</span>
              <input
                type="email"
                className="title-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>
            <label className="auth-field">
              <span>Password</span>
              <input
                type="password"
                className="title-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                required
              />
            </label>
            <label className="auth-field">
              <span>Confirm password</span>
              <input
                type="password"
                className="title-field"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
          </>
        )}

        {mode === "signup" && step === 2 && (
          <>
            <label className="auth-field">
              <span>6-digit verification code</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="title-field"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                style={{ letterSpacing: "0.35em", textAlign: "center", fontSize: "18px", fontWeight: 600 }}
                required
              />
            </label>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <button type="button" className="btn btn--ghost" style={{ fontSize: "12px" }} onClick={() => setStep(1)}>
                ← Edit details
              </button>
              <button type="button" className="btn btn--ghost" style={{ fontSize: "12px", color: "var(--accent)" }} disabled={loading} onClick={() => void requestCode("signup")}>
                Resend code
              </button>
            </div>
          </>
        )}

        {mode === "forgot" && step === 1 && (
          <label className="auth-field">
            <span>Account email</span>
            <input
              type="email"
              className="title-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </label>
        )}

        {mode === "forgot" && step === 2 && (
          <>
            <label className="auth-field">
              <span>6-digit reset code</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="title-field"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                style={{ letterSpacing: "0.35em", textAlign: "center", fontSize: "18px", fontWeight: 600 }}
                required
              />
            </label>
            <label className="auth-field">
              <span>New password</span>
              <input
                type="password"
                className="title-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                required
              />
            </label>
            <label className="auth-field">
              <span>Confirm new password</span>
              <input
                type="password"
                className="title-field"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <button type="button" className="btn btn--ghost" style={{ fontSize: "12px" }} onClick={() => setStep(1)}>
                ← Change email
              </button>
              <button type="button" className="btn btn--ghost" style={{ fontSize: "12px", color: "var(--accent)" }} disabled={loading} onClick={() => void requestCode("reset")}>
                Resend code
              </button>
            </div>
          </>
        )}

        {devCode && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "6px",
              background: "rgba(200, 185, 122, 0.12)",
              border: "1px solid rgba(200, 185, 122, 0.4)",
              fontSize: "12px",
              color: "#f3e6be",
            }}
          >
            Local dev mode (no email API configured) — your code is{" "}
            <strong style={{ letterSpacing: "0.15em", fontSize: "14px", color: "#fff" }}>{devCode}</strong>
          </div>
        )}

        {info && (
          <p style={{ fontSize: "12px", color: "var(--accent)", margin: 0 }}>{info}</p>
        )}

        {error && <p role="alert" className="upload-error">{error}</p>}

        <button
          type="submit"
          className="btn btn--accent auth-submit"
          disabled={loading}
        >
          {loading
            ? "Please wait..."
            : mode === "signin"
              ? "Sign in"
              : mode === "signup"
                ? step === 1 ? "Send verification code" : "Verify & create account"
                : step === 1 ? "Send reset code" : "Reset password"}
        </button>

        {mode === "forgot" && (
          <button
            type="button"
            className="btn btn--ghost"
            style={{ width: "100%", fontSize: "12px" }}
            onClick={() => switchMode("signin")}
          >
            Back to sign in
          </button>
        )}
      </form>

      <div className="auth-footer">
        <Link href="/">← Back to uploads</Link>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <div className="auth-shell">
      <Suspense fallback={<div className="auth-card">Loading...</div>}>
        <AuthForm />
      </Suspense>
    </div>
  );
}
