"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { UploadZone, type UploadStage } from "./UploadZone";
import { ShareModal } from "./ShareModal";
import type { PublicUpload, SavedUpload } from "@/app/lib/accounts";

interface LegacyPresentation {
  id: string;
  title: string;
  totalPages: number;
  createdAt: string;
}

interface HomeWorkspaceProps {
  user: {
    id: string;
    name: string;
    username: string;
    role: string;
  } | null;
  initialUploads: SavedUpload[];
  initialPublicUploads: PublicUpload[];
  legacyPresentations: LegacyPresentation[];
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const ShareIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
  </svg>
);

const GlobeIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

const TrashIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
);

const OpenIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

function formatBytes(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function HomeWorkspace({ user, initialUploads, initialPublicUploads, legacyPresentations }: HomeWorkspaceProps) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/coursework";
  const [stage, setStage] = useState<UploadStage>("idle");
  const [uploads, setUploads] = useState<SavedUpload[]>(initialUploads);
  const [publicUploads, setPublicUploads] = useState<PublicUpload[]>(initialPublicUploads);
  const [search, setSearch] = useState("");
  const [shareTarget, setShareTarget] = useState<{ title: string; viewLink: string } | null>(null);
  const [deletingId, setDeletingId] = useState("");
  const [togglingId, setTogglingId] = useState("");

  useEffect(() => {
    if (!user) return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem("cw_pending_upload");
      if (raw) sessionStorage.removeItem("cw_pending_upload");
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const pending = JSON.parse(raw);
      fetch(`${basePath}/api/account/uploads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.upload) {
            setUploads((prev) => [data.upload, ...prev.filter((u) => u.id !== data.upload.id)]);
          }
        })
        .catch(() => {});
    } catch {
      // Ignore malformed sessionStorage
    }
  }, [user, basePath]);

  const filteredUploads = uploads.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.title.toLowerCase().includes(q) || u.fileName.toLowerCase().includes(q);
  });

  function openShare(title: string, url: string) {
    const fullUrl = url.startsWith("/") ? window.location.origin + url : url;
    setShareTarget({ title, viewLink: fullUrl });
  }

  async function refreshPublicUploads() {
    try {
      const res = await fetch(`${basePath}/api/account/uploads?scope=public`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.uploads)) setPublicUploads(data.uploads);
      }
    } catch {
      // Non-fatal
    }
  }

  async function handleTogglePublic(item: SavedUpload) {
    setTogglingId(item.id);
    try {
      const res = await fetch(`${basePath}/api/account/uploads`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, isPublic: !item.isPublic }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.upload) {
          setUploads((prev) => prev.map((u) => (u.id === item.id ? data.upload : u)));
        }
        await refreshPublicUploads();
      }
    } finally {
      setTogglingId("");
    }
  }

  async function handleDelete(item: SavedUpload) {
    const hasToken = !!item.deleteToken;
    const msg = hasToken
      ? `Delete "${item.title}" permanently? Anyone with the link will lose access.`
      : `Remove "${item.title}" from your account?`;
    if (!confirm(msg)) return;

    setDeletingId(item.id);
    try {
      const res = await fetch(
        `${basePath}/api/account/uploads?id=${encodeURIComponent(item.id)}&purge=${hasToken ? "1" : "0"}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setUploads((prev) => prev.filter((u) => u.id !== item.id));
        setPublicUploads((prev) => prev.filter((p) => p.id !== item.id));
      }
    } finally {
      setDeletingId("");
    }
  }

  const activeStep = stage === "done" ? 3 : stage === "uploading" ? 2 : stage === "fonts" ? 1 : 0;

  return (
    <div className="home-shell">
      <header className="home-nav">
        <div className="home-nav-inner">
          <div className="home-nav-brand">
            <Link href="/" className="nav-logo">Coursework</Link>
          </div>

          <div className="home-nav-actions">
            {user ? (
              <>
                <a href="#library" className="nav-link">
                  Uploads <span className="nav-count">{uploads.length}</span>
                </a>
                <Link
                  href="/account"
                  className="user-pill"
                  title={`Account settings (@${user.username})`}
                  style={{ textDecoration: "none", color: "inherit", cursor: "pointer" }}
                >
                  <span className="user-avatar">{(user.name || user.username).slice(0, 1).toUpperCase()}</span>
                  <span>{user.name || user.username}</span>
                </Link>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => signOut({ callbackUrl: basePath })}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link href="/auth/signin" className="btn btn--ghost">
                  Sign in
                </Link>
                <Link href="/auth/signin?mode=signup" className="btn btn--accent">
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="home-container">
        <section className="home-studio">
          <div className="studio-intro">
            <h1>Upload your <em>coursework</em></h1>
            <p className="studio-lead">
              Upload a PowerPoint or PDF to view, edit slides, and share a private link. Everything is encrypted in your browser before it leaves your device.
            </p>

            <ol className="pipeline-steps" aria-label="How it works">
              <li className={activeStep >= 1 ? "is-active" : ""}>
                <span className="step-num">1</span>
                <div>
                  <strong>Check fonts</strong>
                  <span>Missing PowerPoint and Google Slides fonts are fetched automatically.</span>
                </div>
              </li>
              <li className={activeStep >= 2 ? "is-active" : ""}>
                <span className="step-num">2</span>
                <div>
                  <strong>Encrypt locally</strong>
                  <span>Your file is locked with AES-256 before anything is uploaded.</span>
                </div>
              </li>
              <li className={activeStep >= 3 ? "is-active" : ""}>
                <span className="step-num">3</span>
                <div>
                  <strong>{user ? "Saved to your account" : "Share a view link"}</strong>
                  <span>{user ? "Reopen, edit slides, or copy share links anytime." : "Keep your links, or sign in to save your uploads automatically."}</span>
                </div>
              </li>
            </ol>
          </div>

          <div className="studio-panel">
            <UploadZone
              isSignedIn={!!user}
              onStageChange={setStage}
              onUploaded={(saved) =>
                setUploads((prev) => [saved, ...prev.filter((u) => u.id !== saved.id)])
              }
              onPublished={() => void refreshPublicUploads()}
            />
          </div>
        </section>

        <section id="library" className="library-section">
          {user ? (
            <>
              <div className="library-head">
                <div>
                  <h2>Your uploads</h2>
                  <p className="library-sub">
                    {uploads.length === 0
                      ? "Files you upload while signed in will show up here."
                      : `${uploads.length} presentation${uploads.length === 1 ? "" : "s"}`}
                  </p>
                </div>
                <div className="library-controls">
                  {uploads.length > 0 && (
                    <input
                      type="search"
                      className="title-field library-search"
                      placeholder="Search..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  )}
                </div>
              </div>

              {filteredUploads.length > 0 ? (
                <div className="library-grid">
                  {filteredUploads.map((item) => (
                    <article key={item.id} className="deck-card">
                      <div className="deck-card-top">
                        <span className={`file-badge file-badge--${item.kind}`}>
                          {item.kind.toUpperCase()}
                        </span>
                        <span className="deck-card-date">
                          {formatDate(item.createdAt)}
                          {item.size ? ` · ${formatBytes(item.size)}` : ""}
                        </span>
                      </div>

                      <a
                        href={item.ownerLink || item.viewLink}
                        className="deck-card-title"
                      >
                        {item.title}
                      </a>
                      <span className="deck-card-file">{item.fileName}</span>

                      <div className="deck-card-actions">
                        <a
                          href={item.ownerLink || item.viewLink}
                          className="btn btn--accent"
                          style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                        >
                          {OpenIcon}
                          <span>{item.ownerLink ? "Open" : "View"}</span>
                        </a>
                        <button
                          type="button"
                          className="btn"
                          title="Share presentation"
                          style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                          onClick={() => openShare(item.title, item.viewLink)}
                        >
                          {ShareIcon}
                          <span>Share</span>
                        </button>
                        <button
                          type="button"
                          className={"btn" + (item.isPublic ? " btn--public-on" : "")}
                          title={item.isPublic ? "Published to Public uploads — click to make private" : "Publish to Public uploads"}
                          style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                          disabled={togglingId === item.id}
                          onClick={() => void handleTogglePublic(item)}
                        >
                          {GlobeIcon}
                          <span>{togglingId === item.id ? "..." : item.isPublic ? "Public" : "Publish"}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger-subtle"
                          title="Delete presentation"
                          style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                        >
                          {TrashIcon}
                          <span>{deletingId === item.id ? "..." : "Delete"}</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : uploads.length > 0 ? (
                <p className="library-empty">No files match &ldquo;{search}&rdquo;.</p>
              ) : (
                <div className="library-empty-card">
                  <p>No uploads yet. Drop a PowerPoint or PDF above to get started.</p>
                </div>
              )}
            </>
          ) : (
            <div className="account-callout">
              <div>
                <h2>Save your uploads to an account</h2>
                <p>
                  Sign in or create an account so you can reopen, edit, and share your presentations without saving links.
                </p>
              </div>
              <div className="account-callout-actions">
                <Link href="/auth/signin?mode=signup" className="btn btn--accent btn--lg">
                  Create account
                </Link>
                <Link href="/auth/signin" className="btn btn--lg">
                  Sign in
                </Link>
              </div>
            </div>
          )}
        </section>

        {(publicUploads.length > 0 || legacyPresentations.length > 0) && (
          <section id="public-uploads" className="library-section">
            <div className="library-head">
              <div>
                <h2>Public uploads</h2>
                <p className="library-sub">Coursework published publicly for anyone to view</p>
              </div>
            </div>
            <div className="library-grid">
              {publicUploads.map((item) => (
                <article key={item.id} className="deck-card">
                  <div className="deck-card-top">
                    <span className={`file-badge file-badge--${item.kind}`}>
                      {item.kind.toUpperCase()}
                    </span>
                    <span className="deck-card-date">
                      {formatDate(item.createdAt)}
                      {item.size ? ` · ${formatBytes(item.size)}` : ""}
                    </span>
                  </div>
                  <a href={item.viewLink} className="deck-card-title">
                    {item.title}
                  </a>
                  <span className="deck-card-file">Published by {item.authorName}</span>
                  <div className="deck-card-actions">
                    <a
                      href={item.viewLink}
                      className="btn btn--accent"
                      style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                    >
                      {OpenIcon}
                      <span>View</span>
                    </a>
                    <button
                      type="button"
                      className="btn"
                      title="Share presentation"
                      style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                      onClick={() => openShare(item.title, item.viewLink)}
                    >
                      {ShareIcon}
                      <span>Share</span>
                    </button>
                  </div>
                </article>
              ))}
              {legacyPresentations.map((p) => (
                <article key={p.id} className="deck-card">
                  <div className="deck-card-top">
                    <span className="file-badge file-badge--pptx">PUBLIC</span>
                    <span className="deck-card-date">
                      {p.totalPages} slides · {formatDate(p.createdAt)}
                    </span>
                  </div>
                  <Link href={`/view/${p.id}`} className="deck-card-title">
                    {p.title}
                  </Link>
                  <span className="deck-card-file">Featured coursework</span>
                  <div className="deck-card-actions">
                    <Link href={`/view/${p.id}`} className="btn btn--accent">
                      View
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      {shareTarget && (
        <ShareModal
          title={shareTarget.title}
          viewLink={shareTarget.viewLink}
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
}
