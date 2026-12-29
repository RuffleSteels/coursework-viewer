"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";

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
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/coursework";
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

  async function sendEmailChangeCode() {
    setProfileErr("");
    setProfileMsg("");
    setEmailDevCode("");
    setSendingEmailCode(true);
    try {
      const res = await fetch(`${basePath}/api/auth/verify-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "email-change", email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProfileErr(data.error || "Could not send verification code.");
        return;
      }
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

    if (emailChanged && email.trim() && !emailCodeSent) {
      await sendEmailChangeCode();
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch(`${basePath}/api/account/profile`, {
        method: "PATCH",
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
      setProfile((prev) => ({
        ...prev,
        username: data.username,
        displayName: data.displayName,
        email: data.email || prev.email,
        emailVerified: data.emailVerified ?? prev.emailVerified,
      }));
      setEmailCode("");
      setEmailCodeSent(false);
      setEmailDevCode("");
      setProfileMsg("Profile updated.");
      await update();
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
            <Link href="/" className="nav-logo">Coursework</Link>
          </div>
          <div className="home-nav-actions">
            <Link href="/" className="btn btn--ghost">← Back to uploads</Link>
            <button type="button" className="btn btn--ghost" onClick={() => signOut({ callbackUrl: basePath })}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="home-container" style={{ maxWidth: "740px", paddingTop: "32px", paddingBottom: "64px" }}>
        <div style={{ marginBottom: "28px" }}>
          <h1 style={{ fontFamily: "var(--font-serif)", fontSize: "38px", fontWeight: 800, lineHeight: 1.05, marginBottom: "6px" }}>
            Account settings
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>
            Signed in as <strong>@{profile.username}</strong> · {profile.uploadCount} saved upload{profile.uploadCount === 1 ? "" : "s"}
          </p>
        </div>

        {/* Profile Section */}
        <section
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            padding: "22px",
            marginBottom: "20px",
          }}
        >
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", fontWeight: 700, marginBottom: "4px" }}>
            Profile
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "12.5px", marginBottom: "18px" }}>
            Update your username, display name, or recovery email address.
          </p>

          <form onSubmit={handleSaveProfile} style={{ display: "grid", gap: "14px" }}>
            <label className="auth-field">
              <span>Username</span>
              <input
                type="text"
                className="title-field"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </label>
            <label className="auth-field">
              <span>Display name</span>
              <input
                type="text"
                className="title-field"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </label>
            <label className="auth-field">
              <span>
                Email{" "}
                {profile.email && !emailChanged && (
                  <small style={{ color: profile.emailVerified ? "var(--accent)" : "var(--text-muted)" }}>
                    ({profile.emailVerified ? "verified" : "unverified"})
                  </small>
                )}
              </span>
              <input
                type="email"
                className="title-field"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailCodeSent(false);
                  setEmailCode("");
                  setEmailDevCode("");
                }}
                placeholder="you@example.com (used for password resets)"
              />
            </label>

            {emailChanged && emailCodeSent && (
              <label className="auth-field">
                <span>6-digit verification code for {email.trim()}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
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

            {profileMsg && <p style={{ fontSize: "12.5px", color: "var(--accent)", margin: 0 }}>{profileMsg}</p>}
            {profileErr && <p className="upload-error" style={{ margin: 0 }}>{profileErr}</p>}

            <div>
              <button type="submit" className="btn btn--accent" disabled={savingProfile || sendingEmailCode}>
                {sendingEmailCode
                  ? "Sending code..."
                  : savingProfile
                    ? "Saving..."
                    : emailChanged && email.trim() && !emailCodeSent
                      ? "Verify new email"
                      : "Save profile"}
              </button>
            </div>
          </form>
        </section>

        {/* Change Password Section */}
        <section
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            padding: "22px",
            marginBottom: "20px",
          }}
        >
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", fontWeight: 700, marginBottom: "4px" }}>
            Change password
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "12.5px", marginBottom: "18px" }}>
            Use at least 8 characters.
          </p>

          <form onSubmit={handleChangePassword} style={{ display: "grid", gap: "14px" }}>
            <label className="auth-field">
              <span>Current password</span>
              <input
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
              <input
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
              <input
                type="password"
                className="title-field"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </label>

            {pwMsg && <p style={{ fontSize: "12.5px", color: "var(--accent)", margin: 0 }}>{pwMsg}</p>}
            {pwErr && <p className="upload-error" style={{ margin: 0 }}>{pwErr}</p>}

            <div>
              <button type="submit" className="btn btn--accent" disabled={savingPw}>
                {savingPw ? "Updating..." : "Update password"}
              </button>
            </div>
          </form>
        </section>

        {/* Danger Zone: Delete Account */}
        <section
          style={{
            background: "rgba(192, 57, 43, 0.06)",
            border: "1px solid rgba(192, 57, 43, 0.35)",
            borderRadius: "10px",
            padding: "22px",
          }}
        >
          <h2 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", fontWeight: 700, color: "#f4a2a2", marginBottom: "4px" }}>
            Delete account
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "12.5px", marginBottom: "18px" }}>
            Permanently deletes your account, your saved upload library, and any listings you published to Public uploads. This cannot be undone.
          </p>

          <form onSubmit={handleDeleteAccount} style={{ display: "grid", gap: "14px" }}>
            <label className="auth-field">
              <span>Confirm your password</span>
              <input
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
              <input
                type="text"
                className="title-field"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder="DELETE"
                required
              />
            </label>

            {deleteErr && <p className="upload-error" style={{ margin: 0 }}>{deleteErr}</p>}

            <div>
              <button type="submit" className="btn btn--danger-subtle" disabled={deleting}>
                {deleting ? "Deleting account..." : "Delete account permanently"}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
