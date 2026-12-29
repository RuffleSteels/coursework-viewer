"use client";

import { useState } from "react";
import { createPasswordShareLink } from "@/app/lib/deck/client";

interface ShareModalProps {
  title: string;
  viewLink: string;
  onClose: () => void;
}

export function ShareModal({ title, viewLink, onClose }: ShareModalProps) {
  const [mode, setMode] = useState<"anyone" | "password">("anyone");
  const [password, setPassword] = useState("");
  const [protectedLink, setProtectedLink] = useState("");
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copy share link", text);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 4) {
      setError("Password must be at least 4 characters.");
      return;
    }
    setGenerating(true);
    try {
      const link = await createPasswordShareLink(viewLink, password);
      setProtectedLink(link);
      await copyText(link);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate link.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(0, 0, 0, 0.68)",
        backdropFilter: "blur(5px)",
        display: "grid",
        placeItems: "center",
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${title}`}
        style={{
          width: "min(440px, 100%)",
          background: "#16171b",
          border: "1px solid #30323c",
          borderRadius: "12px",
          padding: "22px",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" }}>
          <div>
            <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", fontWeight: 800, lineHeight: 1.1, margin: 0 }}>
              Share presentation
            </h3>
            <p style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "4px" }}>{title}</p>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "anyone"}
            className={`auth-tab ${mode === "anyone" ? "auth-tab--active" : ""}`}
            onClick={() => { setMode("anyone"); setCopied(false); setError(""); }}
          >
            Anyone with link
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "password"}
            className={`auth-tab ${mode === "password" ? "auth-tab--active" : ""}`}
            onClick={() => { setMode("password"); setCopied(false); setError(""); }}
          >
            Password protected
          </button>
        </div>

        {mode === "anyone" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", margin: 0 }}>
              Anyone with this link can view the presentation in read-only mode.
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                readOnly
                value={viewLink}
                className="title-field"
                style={{ flex: 1, fontSize: "11.5px" }}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="btn btn--accent"
                onClick={() => void copyText(viewLink)}
              >
                {copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerate} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", margin: 0 }}>
              The decryption key is wrapped with this password in your browser. Recipients must enter it to view the slides.
            </p>
            <label className="auth-field">
              <span>Share password</span>
              <input
                type="password"
                className="title-field"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setProtectedLink("");
                  setCopied(false);
                }}
                placeholder="At least 4 characters"
                required
              />
            </label>

            {error && <p className="upload-error" style={{ margin: 0 }}>{error}</p>}

            {!protectedLink ? (
              <button type="submit" className="btn btn--accent" disabled={generating}>
                {generating ? "Encrypting link…" : "Create & copy protected link"}
              </button>
            ) : (
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="text"
                  readOnly
                  value={protectedLink}
                  className="title-field"
                  style={{ flex: 1, fontSize: "11.5px" }}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="btn btn--accent"
                  onClick={() => void copyText(protectedLink)}
                >
                  {copied ? "Copied ✓" : "Copy link"}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
