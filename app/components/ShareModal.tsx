"use client";
import { notifyLibrary } from "@/app/lib/library-events";

import { useLayoutEffect, useRef, useState } from "react";
import type { SavedUpload } from "@/app/lib/accounts";
import { createPasswordShareLink } from "@/app/lib/deck/client";

export const ShareIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
  </svg>
);

interface ShareModalProps {
  title: string;
  viewLink: string;
  owner?: SavedUpload;
  onChange?: (upload: SavedUpload) => void;
  onClose: () => void;
}

export function ShareModal({ title, viewLink, owner, onChange, onClose }: ShareModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    element.focus({ preventScroll: true });
    return () => {
      element.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  const [active, setActive] = useState(owner?.shareLink === undefined ? viewLink : owner.shareLink);
  const [protectedMode, setProtectedMode] = useState(!!active?.includes("#locked/"));
  const [stopping, setStopping] = useState(false);
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const protectedLink = active?.includes("#locked/") ? active : "";
  const [creatingAnother, setCreatingAnother] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [feedback, setFeedback] = useState<"idle" | "copied" | "manual">("idle");
  const [error, setError] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editing = protectedMode && (!protectedLink || creatingAnother);
  const rawLink = protectedMode ? protectedLink : protectedLink ? "" : active || "";
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const link = rawLink && typeof window !== "undefined"
    ? rawLink.startsWith("/")
      ? window.location.origin + rawLink
      : (rawLink.includes("/view/private#") || rawLink.includes("/coursework/view/private#"))
        ? window.location.origin + `${basePath}/view/private` + rawLink.slice(rawLink.indexOf("#"))
        : rawLink
    : rawLink;

  async function updateAccess(url: string | null, grant = "") {
    if (!owner) throw Error();
    const response = await fetch(`${basePath}/api/account/uploads`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: owner.id, fragment: url?.split("#")[1] ?? null, grant }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error();
    const { upload } = await response.json();
    notifyLibrary();
    setActive(upload.shareLink);
    setCreatingAnother(false);
    setVisible(false);
    setPassword("");
    setFeedback("idle");
    setStopping(false);
    onChange?.(upload);
    if (!url) setProtectedMode(false);
  }

  useLayoutEffect(() => {
    return () => clearTimeout(copyTimer.current);
  }, []);

  useLayoutEffect(() => {
    if (editing && creatingAnother) field.current?.focus();
    if (feedback === "manual") {
      field.current?.focus();
      field.current?.select();
    }
  }, [feedback, editing, creatingAnother]);

  function changeAccess(protect: boolean) {
    if (protect === protectedMode) return;
    setCreatingAnother(false);
    setProtectedMode(protect);
    setVisible(false);
    setFeedback("idle");
    setError("");
  }

  async function handleShare(event: React.FormEvent) {
    event.preventDefault();
    if (generating || (!owner && !link)) return;
    if (!stopping && editing && password.length < 4) {
      setError("Use at least 4 characters.");
      field.current?.focus();
      return;
    }

    clearTimeout(copyTimer.current);
    setFeedback("idle");
    setError("");
    setGenerating(true);
    try {
      if (stopping) return await updateAccess(null);
      let url = link;
      if (editing || !link) {
        const grant = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
        const fresh = (owner?.viewLink || viewLink) + "/" + grant;
        url = editing ? await createPasswordShareLink(fresh, password) : fresh;
        await updateAccess(url, grant);
      }
      if (!dialog.current?.open) return;
      try {
        await navigator.clipboard.writeText(url);
        if (!dialog.current?.open) return;
        setFeedback("copied");
        copyTimer.current = setTimeout(() => setFeedback("idle"), 2400);
      } catch {
        setFeedback("manual");
      }
    } catch {
      setError("Couldn’t confirm the change. Reopen Share to check access.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="share-dialog"
      aria-label={`Share ${title}`}
      onCancel={event => generating ? event.preventDefault() : onClose()}
      onClick={(event) => {
        if (!generating && event.target === event.currentTarget) onClose();
      }}
    >
      <form className="share-content" onSubmit={handleShare}>
        <header className="share-heading">
          <div>
            <h2>{stopping ? "Stop sharing?" : "Share presentation"}</h2>
            <p dir="auto" title={title}>{title}</p>
          </div>
          <button type="button" className="share-close" disabled={generating} onClick={onClose} aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M6 18 18 6" />
            </svg>
          </button>
        </header>

        {stopping ? <>
          <p role="status">Existing links will stop working and this file will disappear from shared and public lists. Your copy stays in your uploads.</p>
          <div className="removal-actions">
            <button type="button" className="btn" disabled={generating} onClick={() => setStopping(false)}>Cancel</button>
            <button type="submit" className="btn removal-confirm" disabled={generating}>{generating ? "Stopping…" : "Stop sharing"}</button>
          </div>
        </> : <>
        {owner && <div className="share-access" role="group" aria-label="Link access">
          <button type="button" disabled={generating} aria-pressed={!protectedMode} onClick={() => changeAccess(false)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7 .2l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7-.2l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
            </svg>
            Anyone with link
          </button>
          <button type="button" disabled={generating} aria-pressed={protectedMode} onClick={() => changeAccess(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4.5" y="10" width="15" height="11" rx="2.5" />
              <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 15v2" />
            </svg>
            Password protected
          </button>
        </div>}

        <div className="share-field">
          <div className="share-label">
            {(editing || link) && <label htmlFor="share-value">{editing ? "Share password" : protectedMode ? "Protected link" : "View link"}</label>}
            {owner && protectedMode && !editing && (
              <button type="button" disabled={generating} onClick={() => {
                setFeedback("idle");
                setPassword("");
                setCreatingAnother(true);
              }}>Change password</button>
            )}
          </div>
          {editing ? (
            <div className="password-entry">
              <input ref={field} id="share-value" type={visible ? "text" : "password"} className="title-field"
                autoComplete="new-password" spellCheck={false} autoCapitalize="none" readOnly={generating}
                value={password} placeholder="At least 4 characters"
                aria-invalid={!!error} aria-describedby={error ? "share-error" : "share-hint"}
                onChange={(event) => { setPassword(event.target.value); setError(""); }} />
              <button type="button" className="password-toggle" aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                  {visible && <path d="M3 3l18 18" />}
                </svg>
              </button>
            </div>
          ) : link ? (
            <input ref={field} id="share-value" className="title-field share-url" type="text"
              readOnly value={link} aria-describedby="share-hint"
              onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.currentTarget.select()} />
          ) : null}
          <p id="share-hint" aria-live="polite">
            {feedback === "manual" ? "Copy the selected link manually."
              : !active && !owner ? "Sharing is off. Sign in to the owner account to create a link."
              : !active ? "Sharing is off. Only you can open this file until you create a link."
              : editing ? (owner?.isPublic ? "This will unpublish the file and replace all earlier links." : "This replaces all earlier links. Send the password separately.")
              : !link ? "This replaces the protected link. Anyone with the new link can view without a password."
              : protectedMode ? "Send the password separately from the link."
              : "Anyone with this link can view but can’t edit."}
          </p>

        </div>

        {(owner || link) && <button type="submit" className="btn share-copy" aria-disabled={generating} aria-live="polite">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {feedback === "copied" ? <path d="m4 12 5 5L20 6" /> : (
              <>
                <rect x="8" y="8" width="13" height="13" rx="2.5" />
                <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1" />
              </>
            )}
          </svg>
          {generating ? "Preparing link…" : feedback === "copied" ? "Link copied" : editing || !link ? "Create and copy link" : "Copy link"}
        </button>}
        {owner && active && <button className="stop-sharing" type="button" disabled={generating}
          onClick={() => { setStopping(true); setError(""); }}>Stop sharing</button>}
        </>}
        {error && <p role="alert" id="share-error">{error}</p>}
      </form>
    </dialog>
  );
}
