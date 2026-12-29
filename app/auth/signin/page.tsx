"use client";

import { signIn } from "next-auth/react";
import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { VellumWordmark } from "@/app/components/VellumMark";

type Mode = "signin" | "signup" | "forgot";

type Field = "username" | "password" | "confirm-password" | "code";
type FieldError = { field: Field; message: string };

function PasswordField({ label, value, onChange, current, confirm, onForgot, issue }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  current?: boolean;
  confirm?: boolean;
  onForgot?: () => void;
  issue: FieldError | null;
}) {
  const [visible, setVisible] = useState(false);
  const id = confirm ? "confirm-password" : "password";
  const error = issue?.field === id ? issue.message : "";
  const hint = !current && !confirm;
  const toggle = `${visible ? "Hide" : "Show"} ${label.toLowerCase()}`;

  return (
    <div className="auth-field password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-entry">
        <input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          className="title-field"
          autoComplete={current ? "current-password" : "new-password"}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error || hint ? id + "-hint" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
        />
        <button type="button" className="password-toggle" aria-controls={id}
          aria-label={toggle} title={toggle} onClick={() => setVisible(!visible)}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
      {onForgot && <button className="access-link" type="button" onClick={onForgot}>Forgot password?</button>}
      {(error || hint) && (
        <p id={id + "-hint"} role={error ? "alert" : undefined} className="access-hint">
          {error || "Use 8–128 characters."}
        </p>
      )}
    </div>
  );
}

function AuthForm() {
  const searchParams = useSearchParams();
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const homePath = basePath || "/";
  const callbackUrl = searchParams.get("callbackUrl") || homePath;
  const requested = searchParams.get("mode");
  const initialMode = requested === "signup" || requested === "forgot" ? requested : "signin";

  const [mode, setMode] = useState<Mode>(initialMode);
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [issue, setIssue] = useState<FieldError | null>(null);
  const [info, setInfo] = useState("");
  const [devCode, setDevCode] = useState("");
  const [loading, setLoading] = useState(false);

  const [resending, setResending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousScreen = useRef(mode + step);
  useEffect(() => {
    if (previousScreen.current !== mode + step) {
      previousScreen.current = mode + step;
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [mode, step]);

  function flag(field: Field, message: string) {
    setIssue({ field, message });
  }

  useEffect(() => {
    if (issue && !loading) document.getElementById(issue.field)?.focus();
  }, [issue, loading]);

  function goToDestination() {
    if (!URL.canParse(callbackUrl, window.location.origin)) {
      window.location.href = homePath;
      return;
    }
    const target = new URL(callbackUrl, window.location.origin);
    window.location.href =
      target.origin === window.location.origin &&
      (!basePath || target.pathname === basePath || target.pathname.startsWith(basePath + "/"))
        ? target.href
        : homePath;
  }

  function switchMode(next: Mode) {
    const url = new URL(window.location.href);
    if (next === "signin") url.searchParams.delete("mode");
    else url.searchParams.set("mode", next);
    window.history.replaceState(null, "", url);
    if (mode === "signin" && username.includes("@")) {
      setEmail(username.trim());
      setUsername("");
    }
    setPassword("");
    setConfirmPassword("");
    setMode(next);
    setStep(1);
    setIssue(null);
    setError("");
    setInfo("");
    setDevCode("");
    setCode("");
  }

  async function requestCode(purpose: "signup" | "reset") {
    setIssue(null);
    setError("");
    setInfo("");
    setDevCode("");
    setLoading(true);
    setResending(step === 2);
    try {
      const res = await fetch(`${basePath}/api/auth/verify-code`, {
        signal: AbortSignal.timeout(20000),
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
        if (purpose === "signup" && step === 1 && data.error === "That username is already taken.") {
          flag("username", "That username is taken. Try another.");
        } else {
          setError(data.error || "Could not send verification code.");
        }
        return;
      }
      if (!data.ok || (purpose === "signup" && !data.delivered && !data.devCode)) {
        setError("We couldn’t send the code. Check your email address and try again.");
        return;
      }
      if (data.devCode) setDevCode(data.devCode);
      setCode("");
      if (step === 2) setInfo("Use the latest code. Check your spam folder if it hasn’t arrived.");
      setStep(2);
    } catch {
      setError("Couldn’t request a code. Check your connection and try again.");
    } finally {
      setResending(false);
      setLoading(false);
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setIssue(null);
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
        if (!res?.ok || res.error) {
          setError("Check your username or email and password, then try again.");
          setLoading(false);
        } else {
          goToDestination();
        }
      } catch {
        setError("Couldn’t sign in. Check your connection and try again.");
        setLoading(false);
      }
      return;
    }

    if ((mode === "signup" && step === 1) || (mode === "forgot" && step === 2)) {
      if (mode === "signup") {
        const name = username.trim();
        if (name.length < 3 || name.length > 32) {
          flag("username", "Use 3–32 characters.");
          return;
        }
        if (!/^[a-z0-9]/i.test(name)) {
          flag("username", "Start with a letter or number.");
          return;
        }
        if (!/^[a-z0-9._-]+$/i.test(name)) {
          flag("username", "Use only letters, numbers, dots, underscores or hyphens.");
          return;
        }
        if (name.toLowerCase() === "admin") {
          flag("username", "This username is reserved. Try another.");
          return;
        }
      }
      if (password.length < 8 || password.length > 128) {
        flag("password", "Use 8–128 characters for your password.");
        return;
      }
      if (password !== confirmPassword) {
        flag("confirm-password", "Passwords don’t match. Try again.");
        return;
      }
    }

    if (mode === "signup") {
      if (step === 1) {
        await requestCode("signup");
        return;
      }

      setLoading(true);
      let created = false;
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
          if (regRes.status === 400 && regData.error?.includes("verification code")) {
            flag("code", "Check the code or request a new one.");
          } else {
            setError(regData.error || "Could not create account.");
          }
          setLoading(false);
          return;
        }
        created = true;
        const res = await signIn("credentials", {
          username: username.trim(),
          password,
          redirect: false,
        });
        if (!res?.ok || res.error) throw new Error();
        goToDestination();
      } catch {
        if (created) {
          switchMode("signin");
          setInfo("Account created. Sign in with your new password.");
        } else {
          setError("Couldn’t confirm account creation. Try signing in before requesting another code.");
        }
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
      setError("Couldn’t confirm the password reset. Try signing in or request a new code.");
    } finally {
      setLoading(false);
    }
  };

  const signingIn = mode === "signin";
  const creating = mode === "signup";
  const headingText = signingIn ? "Sign in" : creating
    ? step === 1 ? "Create account" : "Verify your email"
    : step === 1 ? "Reset password" : "Choose a new password";
  const pendingAction = signingIn ? "Signing in…" : step === 1
    ? "Sending code…" : creating ? "Creating account…" : "Resetting password…";
  const action = signingIn ? "Sign in" : creating
    ? step === 1 ? "Send verification code" : "Verify and create account"
    : step === 1 ? "Send reset code" : "Reset password";

  return (
    <main className="access-panel">
      <h1 ref={heading} tabIndex={-1}>{headingText}</h1>
      {mode !== "forgot" && step === 1 ? (
        <p className="access-intro">
          {creating ? "Already have an account?" : "New to Vellum?"}{" "}
          <button type="button" className="access-link" disabled={loading}
            onClick={() => switchMode(creating ? "signin" : "signup")}>
            {creating ? "Sign in" : "Create account"}
          </button>
        </p>
      ) : (
        <p className="access-intro">
          {step === 1 ? "Enter your account email to request a six-digit reset code."
            : creating ? <>Enter the six-digit code for <strong>{email.trim()}</strong> to finish creating your account.</>
              : <>If <strong>{email.trim()}</strong> is linked to an account, check your inbox for a six-digit reset code.</>}
        </p>
      )}

      <form onSubmit={handleSubmit} aria-busy={loading} onChange={(event) => {
        if (event.target instanceof HTMLInputElement &&
            (event.target.name === issue?.field || (issue?.field === "confirm-password" && event.target.name === "password"))) {
          setIssue(null);
        }
        setError("");
        setInfo("");
      }}>
        <fieldset key={mode + step} disabled={loading}>
          {signingIn && (
            <>
              <label className="auth-field">
                Username or email
                <input className="title-field" name="username" autoComplete="username" autoCapitalize="none"
                  spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} required />
              </label>
              <PasswordField issue={issue} label="Password" current value={password} onChange={setPassword}
                onForgot={() => switchMode("forgot")} />
            </>
          )}

          {creating && step === 1 && (
            <div className="access-names">
              <label className="auth-field">
                Username
                <input className="title-field" name="username" autoComplete="username" autoCapitalize="none"
                  id="username" aria-invalid={issue?.field === "username"}
                  aria-describedby={issue?.field === "username" ? "username-error" : undefined}
                  spellCheck={false} maxLength={32} value={username} onChange={(e) => setUsername(e.target.value)} required />
              </label>
              <label className="auth-field">
                <span>Display name <small>(optional)</small></span>
                <input className="title-field" name="displayName" autoComplete="name" maxLength={64}
                  value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </label>
              {issue?.field === "username" && <p id="username-error" role="alert" className="access-hint">{issue.message}</p>}
            </div>
          )}

          {!signingIn && step === 1 && (
            <label className="auth-field">
              {creating ? "Email" : "Account email"}
              <input type="email" className="title-field" name="email" autoComplete="email"
                value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
          )}

          {step === 2 && (
            <div>
              <label className="auth-field">
                {creating ? "6-digit verification code" : "6-digit reset code"}
                <input type="text" inputMode="numeric" autoComplete="one-time-code" name="code" id="code"
                  aria-invalid={issue?.field === "code"} aria-describedby={issue?.field === "code" ? "code-error" : undefined}
                  minLength={6} pattern="[0-9]{6}" className="title-field access-code" value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required />
              </label>
              {issue?.field === "code" && <p id="code-error" role="alert" className="access-hint">{issue.message}</p>}
              <div className="access-row code-actions">
                <button type="button" className="access-link" onClick={() => {
                  setIssue(null); setError(""); setInfo(""); setDevCode(""); setCode(""); setStep(1);
                }}>{creating ? "Edit details" : "Change email"}</button>
                <button type="button" className="access-link" onClick={() => void requestCode(creating ? "signup" : "reset")}>
                  {resending ? "Sending…" : "Resend code"}
                </button>
              </div>
            </div>
          )}

          {((creating && step === 1) || (mode === "forgot" && step === 2)) && (
            <>
              <PasswordField issue={issue} label={creating ? "Password" : "New password"} value={password} onChange={setPassword} />
              <PasswordField issue={issue} confirm label={creating ? "Confirm password" : "Confirm new password"}
                value={confirmPassword} onChange={setConfirmPassword} />
            </>
          )}

          {devCode && <p className="access-note">Local verification code <strong>{devCode}</strong></p>}
          {info && <p className="access-note" role="status">{info}</p>}
          {error && <p role="alert" className="upload-error">{error}</p>}
          <button type="submit" className="btn btn--accent access-submit">
            {loading && !resending ? pendingAction : action}
          </button>
          {mode === "forgot" && (
            <button type="button" className="access-link" onClick={() => switchMode("signin")}>Back to sign in</button>
          )}
        </fieldset>
      </form>
    </main>
  );
}

export default function SignInPage() {
  return (
    <div className="home-shell access-page">
      <header className="home-nav">
        <div className="home-nav-inner">
          <div className="home-nav-brand">
            <Link href="/" className="nav-logo" aria-label="Vellum home"><VellumWordmark size={28} /></Link>
          </div>
          <Link href="/" className="btn btn--ghost">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5m7-7-7 7 7 7" />
            </svg>
            Back to uploads
          </Link>
        </div>
      </header>
      <Suspense fallback={<main className="access-panel" role="status">Loading…</main>}>
        <AuthForm />
      </Suspense>
    </div>
  );
}
