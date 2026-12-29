"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { VellumWordmark } from "./VellumMark";

interface ProfileData {
  id: string;
  username: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  uploadCount: number;
}

export default function AccountSettings({ initialProfile }: { initialProfile: ProfileData }) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const { update } = useSession();

  const [profile, setProfile] = useState<ProfileData>(initialProfile);
  const [username, setUsername] = useState(initialProfile.username);
  const [displayName, setDisplayName] = useState(initialProfile.displayName);
  const [email, setEmail] = useState(initialProfile.email);
  const [emailCode, setEmailCode] = useState("");
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [emailDevCode, setEmailDevCode] = useState("");
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [sendingEmailCode, setSendingEmailCode] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteErr, setDeleteErr] = useState("");
  const [deleting, setDeleting] = useState(false);

  const emailChanged = email.trim().toLowerCase() !== (profile.email || "").toLowerCase();

  const busy = savingProfile || sendingEmailCode || savingPw || deleting;
  const changed = emailChanged || username !== profile.username || displayName !== profile.displayName;

  function resetProfile() {
    setUsername(profile.username);
    setDisplayName(profile.displayName);
    setEmail(profile.email);
    setEmailCode("");
    setEmailCodeSent(false);
    setEmailDevCode("");
    setProfileErr("");
    setProfileMsg("");
  }

  async function sendEmailChangeCode() {
    setProfileErr("");
    setProfileMsg("");
    setEmailDevCode("");
    setSendingEmailCode(true);
    try {
      const res = await fetch(`${basePath}/api/auth/verify-code`, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "email-change", email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProfileErr(data.error || "Could not send verification code.");
        return;
      }
      if (!data.delivered && !data.devCode) {
        setProfileErr("We couldn’t send the code. Check the address and try again.");
        return;
      }
      setEmailCode("");
      setEmailCodeSent(true);
      if (data.devCode) setEmailDevCode(data.devCode);
      setProfileMsg(
        data.delivered
          ? `Verification code sent to ${email.trim()}.`
          : `Enter the 6-digit verification code for ${email.trim()}.`
      );
    } catch {
      setProfileErr("Could not send verification code.");
    } finally {
      setSendingEmailCode(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileErr("");
    setProfileMsg("");

    if (!changed || busy) return;
    if (!username.trim() || !displayName.trim()) {
      setProfileErr("Enter both a username and a display name.");
      return;
    }
    if (emailChanged && !email.trim()) {
      setProfileErr("Enter a replacement email or cancel to keep your current address.");
      return;
    }
    if (emailChanged && !emailCodeSent) {
      await sendEmailChangeCode();
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch(`${basePath}/api/account/profile`, {
        method: "PATCH",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "profile",
          username: username.trim(),
          displayName: displayName.trim(),
          ...(emailChanged && email.trim() ? { email: email.trim(), emailCode: emailCode.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProfileErr(data.error || "Could not save profile.");
        return;
      }
      if (typeof data.username !== "string" || typeof data.displayName !== "string" ||
          typeof data.email !== "string" || data.email.toLowerCase() !== email.trim().toLowerCase()) {
        setProfileErr("Couldn’t confirm your changes. Reload to check your saved profile.");
        return;
      }
      setUsername(data.username);
      setDisplayName(data.displayName);
      setEmail(data.email);
      setProfile((prev) => ({
        ...prev,
        username: data.username,
        displayName: data.displayName,
        email: data.email,
        emailVerified: data.emailVerified ?? prev.emailVerified,
      }));
      setEmailCode("");
      setEmailCodeSent(false);
      setEmailDevCode("");
      setProfileMsg("Profile updated.");
      await update().catch(() => setProfileMsg("Profile saved. Reload to refresh your account name."));
    } catch {
      setProfileErr("Could not save profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwErr("");
    setPwMsg("");
    if (newPassword.length < 8) {
      setPwErr("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr("New passwords do not match.");
      return;
    }
    setSavingPw(true);
    try {
      const res = await fetch(`${basePath}/api/account/profile`, {
        method: "PATCH",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwErr(data.error || "Could not change password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg("Password changed.");
    } catch {
      setPwErr("Could not change password.");
    } finally {
      setSavingPw(false);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteErr("");
    if (deleteConfirm.trim().toUpperCase() !== "DELETE") {
      setDeleteErr('Type "DELETE" to confirm permanent account deletion.');
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`${basePath}/api/account/profile`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteErr(data.error || "Could not delete account.");
        setDeleting(false);
        return;
      }
      await signOut({ callbackUrl: basePath });
    } catch {
      setDeleteErr("Could not delete account.");
      setDeleting(false);
    }
  }

  return (
    <div className="home-shell">
      <header className="home-nav">
        <div className="home-nav-inner">
          <div className="home-nav-brand">
            <Link href="/" className="nav-logo" aria-label="Vellum home"><VellumWordmark size={28} /></Link>
          </div>
          <div className="home-nav-actions">
            <Link href="/#library" className="btn btn--ghost">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Back to uploads</span>
            </Link>
            <button type="button" className="btn btn--ghost" onClick={() => signOut({ callbackUrl: basePath })}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="account-settings">
        <header>
          <h1>Account settings</h1>
          <p>@{profile.username} · {profile.uploadCount} saved upload{profile.uploadCount === 1 ? "" : "s"}</p>
        </header>

        <section>
          <h2>Profile</h2>
          <p>
            Your display name appears on public uploads. Your recovery email is used for password resets.
          </p>

          <form onChange={() => { setProfileMsg(""); setProfileErr(""); }} onSubmit={handleSaveProfile}>
            <label className="auth-field">
              <span>Username</span>
              <input disabled={busy}
                type="text"
                className="title-field"
                minLength={3} maxLength={32} autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </label>
            <label className="auth-field">
              <span>Display name</span>
              <input disabled={busy}
                type="text"
                className="title-field"
                maxLength={64} dir="auto"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </label>
            <label className="auth-field">
              <span>
                Recovery email{" "}
                {profile.email && !emailChanged && (
                  <small data-verified={profile.emailVerified}>
                    {profile.emailVerified ? "Verified" : "Unverified"}
                  </small>
                )}
              </span>
              <input disabled={busy}
                type="email"
                className="title-field"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailCodeSent(false);
                  setEmailCode("");
                  setEmailDevCode("");
                }}
                placeholder="you@example.com" autoComplete="email"
              />
            </label>

            {emailChanged && emailCodeSent && (
              <label className="auth-field">
                <span>6-digit verification code for {email.trim()}</span>
                <input disabled={busy}
                  type="text"
                  inputMode="numeric"
                  maxLength={6} minLength={6} autoComplete="one-time-code"
                  className="title-field"
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  style={{ letterSpacing: "0.3em", maxWidth: "180px", textAlign: "center", fontWeight: 600 }}
                  required
                />
              </label>
            )}

            {emailDevCode && (
              <div
                style={{
                  padding: "9px 12px",
                  borderRadius: "6px",
                  background: "rgba(200, 185, 122, 0.12)",
                  border: "1px solid rgba(200, 185, 122, 0.4)",
                  fontSize: "12px",
                  color: "#f3e6be",
                }}
              >
                Local dev mode — verification code:{" "}
                <strong style={{ letterSpacing: "0.15em", color: "#fff" }}>{emailDevCode}</strong>
              </div>
            )}

            {emailChanged && emailCodeSent && (
              <button className="btn" type="button" disabled={busy} onClick={sendEmailChangeCode}>
                Resend code
              </button>
            )}
            {profileMsg && <p role="status">{profileMsg}</p>}
            {profileErr && <p role="alert" className="upload-error" style={{ margin: 0 }}>{profileErr}</p>}

            <div>
              <button type="submit" className="btn btn--accent" disabled={busy || !changed}>
                {sendingEmailCode
                  ? "Sending code…"
                  : savingProfile
                    ? "Saving…"
                    : emailChanged && email.trim() && !emailCodeSent
                      ? "Verify new email"
                      : "Save profile"}
              </button>
              {changed && <button type="button" className="btn btn--ghost" disabled={busy} onClick={resetProfile}>Cancel</button>}
            </div>
          </form>
        </section>

        <details onToggle={(event) => {
          if (!event.currentTarget.open) {
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setPwErr("");
            setPwMsg("");
          }
        }}>
          <summary onClick={(event) => { if (busy) event.preventDefault(); }}>Change password</summary>
          <p>
            Use at least 8 characters.
          </p>

          <form onSubmit={handleChangePassword} onChange={() => { setPwMsg(""); setPwErr(""); }}>
            <label className="auth-field">
              <span>Current password</span>
              <input disabled={busy}
                type="password"
                className="title-field"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label className="auth-field">
              <span>New password</span>
              <input disabled={busy}
                type="password"
                className="title-field"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <label className="auth-field">
              <span>Confirm new password</span>
              <input disabled={busy}
                type="password"
                className="title-field"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>

            {pwMsg && <p role="status">{pwMsg}</p>}
            {pwErr && <p role="alert" className="upload-error" style={{ margin: 0 }}>{pwErr}</p>}

            <div>
              <button type="submit" className="btn btn--accent" disabled={busy}>
                {savingPw ? "Updating…" : "Update password"}
              </button>
            </div>
          </form>
        </details>

        <details className="account-delete" onToggle={(event) => {
          if (!event.currentTarget.open) {
            setDeletePassword("");
            setDeleteConfirm("");
            setDeleteErr("");
          }
        }}>
          <summary onClick={(event) => { if (busy) event.preventDefault(); }}>Delete account</summary>
          <p>
            Permanently deletes your account, your saved upload library, and any listings you published to Public uploads. Shared links may still work. Delete individual files from your uploads first to revoke access. Account deletion cannot be undone.
          </p>

          <form onSubmit={handleDeleteAccount} onChange={() => setDeleteErr("")}>
            <label className="auth-field">
              <span>Confirm your password</span>
              <input disabled={busy}
                type="password"
                className="title-field"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label className="auth-field">
              <span>Type DELETE to confirm</span>
              <input disabled={busy}
                type="text"
                className="title-field"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                required
              />
            </label>

            {deleteErr && <p role="alert" className="upload-error" style={{ margin: 0 }}>{deleteErr}</p>}

            <div>
              <button type="submit" className="btn btn--danger-subtle" disabled={busy}>
                {deleting ? "Deleting account…" : "Delete account permanently"}
              </button>
            </div>
          </form>
        </details>
      </main>
    </div>
  );
}
