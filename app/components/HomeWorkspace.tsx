"use client";
import { libraryChannel, notifyLibrary } from "@/app/lib/library-events";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { UploadConfirmation } from "./UploadConfirmation";
import { UploadZone, accessLabel } from "./UploadZone";
import { ShareIcon, ShareModal } from "./ShareModal";
import { VellumWordmark } from "./VellumMark";
import type { PublicUpload, SavedUpload, SharedUpload } from "@/app/lib/accounts";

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
  initialShared: SharedUpload[];
  initialPublicUploads: PublicUpload[];
  legacyPresentations: LegacyPresentation[];
}

function toLocalHref(link: string): string {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const hashIdx = link.indexOf("#");
  if (hashIdx >= 0 && (link.includes("/view/private#") || link.includes("/coursework/view/private#"))) {
    return `${basePath}/view/private` + link.slice(hashIdx);
  }
  return link;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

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

export function HomeWorkspace({ user, initialUploads, initialShared, initialPublicUploads, legacyPresentations }: HomeWorkspaceProps) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const [expandedId, setExpandedId] = useState("");
  const [uploads, setUploads] = useState<SavedUpload[]>(initialUploads);
  const [publicUploads, setPublicUploads] = useState<PublicUpload[]>(initialPublicUploads);
  const [shared, setShared] = useState(initialShared);
  const [search, setSearch] = useState("");
  const [shareTarget, setShareTarget] = useState<{ title: string; viewLink: string } | null>(null);
  const [publishTarget, setPublishTarget] = useState<SavedUpload | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedUpload | null>(null);
  const [togglingId, setTogglingId] = useState("");

  const [actionError, setActionError] = useState({ id: "", message: "" });
  const [publicError, setPublicError] = useState(false);
  const busy = !!togglingId;

  const revision = useRef(0);
  const accountId = user?.id;

  const refreshId = useRef(0);
  const refreshPublicUploads = useCallback(async () => {
    const request = ++refreshId.current;
    try {
      const res = await fetch(`${basePath}/api/account/uploads?scope=public`, {
        cache: "no-store", signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!Array.isArray(data.uploads)) throw new Error();
      if (request === refreshId.current) {
        setPublicUploads(data.uploads);
        setPublicError(false);
      }
    } catch {
      if (request === refreshId.current) setPublicError(true);
    }
  }, [basePath]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(libraryChannel);
    async function refresh() {
      const version = ++revision.current;
      try {
        const response = await fetch(`${basePath}/api/account/uploads?shared=1`, {cache:"no-store"});
        if (cancelled || version !== revision.current) return;
        if (response.status === 401) { window.location.reload(); return; }
        if (!response.ok) return;
        const data = await response.json();
        if (cancelled || version !== revision.current) return;
        if (data.accountId !== accountId) { window.location.reload(); return; }
        setUploads(data.uploads);
        setShared(data.shared);
        void refreshPublicUploads();
      } catch { /* Keep the current library while offline. */ }
    }
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    if (document.readyState === "complete") void refresh();
    channel?.addEventListener("message", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      channel?.close();
    };
  }, [accountId, basePath, refreshPublicUploads]);

  function libraryChanged() {
    revision.current++;
    notifyLibrary();
  }

  const filteredUploads = uploads.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.title.toLowerCase().includes(q) || u.fileName.toLowerCase().includes(q);
  });

  function openShare(title: string, url: string) {
    const fullUrl = url.startsWith("/") ? window.location.origin + url : url;
    const mine = uploads.find(u => u.deleteToken && u.shareLink === fullUrl);
    setShareTarget({ title, viewLink: mine?.viewLink || fullUrl });
  }

  async function handleTogglePublic(item: SavedUpload) {
    if (busy) return;
    setActionError({ id: "", message: "" });
    setTogglingId(item.id);
    try {
      const res = await fetch(`${basePath}/api/account/uploads`, {
        method: "PATCH",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, isPublic: !item.isPublic }),
      });
      if (!res.ok) throw new Error();
      const { upload } = await res.json();
      if (upload?.id !== item.id || upload.isPublic !== !item.isPublic) throw new Error();
      libraryChanged();
      setUploads((prev) => prev.map((u) => u.id === item.id ? upload : u));
      if (!upload.isPublic) setPublicUploads((prev) => prev.filter((p) => p.id !== item.id));
      void refreshPublicUploads();
    } catch {
      setActionError({ id: item.id, message: "Visibility change unconfirmed. Try again or reload to check who can view this file." });
    } finally {
      setTogglingId("");
    }
  }

  async function handleDelete(item: SavedUpload) {
    const hasToken = !!item.deleteToken;
    setActionError({ id: "", message: "" });
    const res = await fetch(
      `${basePath}/api/account/uploads?id=${encodeURIComponent(item.id)}&purge=${hasToken ? "1" : "0"}`,
      { method: "DELETE", signal: AbortSignal.timeout(20000) }
    );
    if (!res.ok) throw new Error("Removal unconfirmed");
    libraryChanged();
    setUploads((prev) => prev.filter((u) => u.id !== item.id));
    setPublicUploads((prev) => prev.filter((p) => p.id !== item.id));
    setExpandedId("");
    void refreshPublicUploads();
  }

  return (
    <div className="home-shell">
      <header className="home-nav">
        <div className="home-nav-inner">
          <div className="home-nav-brand">
            <Link href="/" className="nav-logo" aria-label="Vellum home"><VellumWordmark size={28} /></Link>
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
                  aria-label={`Account settings for ${user.name || user.username}`}
                  title={`Account settings (@${user.username})`}
                >
                  <span className="user-avatar">{Array.from(user.name || user.username)[0]?.toUpperCase()}</span>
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
              View, edit and share a PowerPoint or PDF. Your browser encrypts the file before upload.
            </p>
            <details className="studio-tip upload-help"
              onKeyDown={e => { if (e.key === "Escape") e.currentTarget.open = false; }}
              onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
              <summary>How uploads work</summary>
              <div className="upload-help-body">
              <p>Vellum checks PowerPoint fonts and looks for missing ones, then encrypts your file with AES-256 on this device.</p>
              <p>{user ? "Your uploads are saved to your account." : "Sign in to upload and save files to your account."}</p>
              </div>
            </details>
          </div>

          <div className="studio-panel">
            <UploadZone
              accountId={user?.id}
              displayName={user?.name}
              uploads={uploads}
              onShare={openShare}
              onUploaded={(saved) => {
                libraryChanged();
                setSearch("");
                setExpandedId("");
                setUploads((prev) => [saved, ...prev.filter((u) => u.id !== saved.id)]);
              }}
              onPublished={() => void refreshPublicUploads()}
            />
          </div>
        </section>

        {publicError && <div role="alert" className="upload-error">
          Public uploads may be out of date. <button className="btn" onClick={refreshPublicUploads}>Refresh list</button>
        </div>}
        {user && (
          <section id="library" className="library-section">
            <div className="library-head">
              <div>
                <h2>Your uploads</h2>
                <p className="library-sub" role="status">
                  {uploads.length === 0
                    ? "No uploads yet."
                    : search.trim()
                      ? `${filteredUploads.length} of ${uploads.length} uploads`
                      : `${uploads.length} presentation${uploads.length === 1 ? "" : "s"}`}
                </p>
              </div>
              <div className="library-controls">
                {uploads.length > 0 && (
                  <label className="library-query">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <circle cx="10" cy="10" r="7" />
                      <path d="m15 15 6 6" />
                    </svg>
                    <input
                      type="search" aria-label="Search your uploads"
                      className="title-field library-search"
                      placeholder="Search uploads"
                      value={search}
                      onChange={(e) => { setSearch(e.target.value); setExpandedId(""); }}
                    />
                  </label>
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
                      title={item.title}
                      href={item.ownerLink || item.viewLink}
                      className="deck-card-title"
                    >
                      {item.title}
                    </a>

                    <span role="status" className="deck-card-file" data-public={item.isPublic && actionError.id !== item.id}>
                      {item.isPublic && actionError.id !== item.id && GlobeIcon}
                      {actionError.id === item.id ? "Status unconfirmed" : accessLabel(item)}
                    </span>
                    {actionError.id === item.id && <p role="alert" className="upload-error">{actionError.message}</p>}
                    <div className="deck-card-actions">
                      <a
                        href={toLocalHref(item.ownerLink || item.viewLink)}
                        className="btn btn--accent"
                      >
                        {OpenIcon}
                        <span>{item.ownerLink ? "Open" : "View"}</span>
                      </a>
                      <button
                        type="button"
                        className="btn"
                        title="Share presentation"
                        onClick={() => openShare(item.title, item.viewLink)}
                      >
                        {ShareIcon}
                        <span>Share</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        aria-label={`${expandedId === item.id ? "Less" : "More"} actions for ${item.title}`}
                        aria-expanded={expandedId === item.id}
                        aria-controls={`manage-${item.id}`}
                        onClick={() => setExpandedId(expandedId === item.id ? "" : item.id)}
                      >
                        {expandedId === item.id ? "Less" : "More"}
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m4 6 4 4 4-4" />
                        </svg>
                      </button>
                    </div>
                    <div hidden={expandedId !== item.id} id={`manage-${item.id}`} className="deck-management">
                      {item.fileName.replace(/\.(pptx|pdf)$/i, "") !== item.title && (
                        <p className="deck-original-name">{item.fileName}</p>
                      )}
                      {item.shareLink === null || item.shareLink?.includes("#locked/") ? (
                        <p>Choose “Anyone with link” in Share and create a link before publishing.</p>
                      ) : <>
                      <p>{item.isPublic ? "Existing links still work after you unpublish." : "Publish so anyone on the site can view it."}</p>
                      <button
                        type="button"
                        className="btn"
                        title={item.isPublic ? "Remove from Public uploads. Existing links still work." : "Publish to Public uploads"}
                        disabled={busy}
                        aria-haspopup={item.isPublic ? undefined : "dialog"}
                        onClick={() => item.isPublic ? void handleTogglePublic(item) : setPublishTarget(item)}
                      >
                        {GlobeIcon}
                        <span>{togglingId === item.id ? "..." : item.isPublic ? "Unpublish" : "Publish"}</span>
                      </button>
                      </>}
                      <button
                        type="button"
                        className="btn btn--danger-subtle"
                        aria-haspopup="dialog"
                        title={item.deleteToken ? "Delete presentation" : "Remove from your library"}
                        disabled={busy}
                        onClick={() => setDeleteTarget(item)}
                      >
                        {TrashIcon}
                        <span>{item.deleteToken ? "Delete" : "Remove"}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : uploads.length > 0 ? (
              <p className="library-empty">No files match &ldquo;{search}&rdquo;.</p>
            ) : null}
          </section>
        )}

        {user && shared.length > 0 && (
          <section className="library-section" aria-labelledby="shared-title">
            <div className="library-head"><h2 id="shared-title">Shared with you</h2></div>
            <div className="library-grid">
              {shared.map(item => (
                <a key={item.id} className="deck-card shared-entry" href={`${basePath}/view/private#${item.fragment}`}>
                  <span className="deck-card-title" title={item.title}>{item.title}</span>
                  <span className="deck-card-file">{item.fragment.startsWith("locked/") ? "Password protected" : "View only"} · Opened {formatDate(item.openedAt)}</span>
                  {OpenIcon}
                </a>
              ))}
            </div>
          </section>
        )}

        {(publicUploads.length > 0 || legacyPresentations.length > 0) && (
          <section id="public-uploads" className="library-section">
            <div className="library-head">
              <h2>Public uploads</h2>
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
                  <a href={toLocalHref(item.viewLink)} title={item.title} className="deck-card-title">
                    {item.title}
                  </a>
                  <span className="deck-card-file">Published by {item.authorName}</span>
                  <div className="deck-card-actions">
                    <a
                      href={toLocalHref(item.viewLink)}
                      className="btn btn--accent"
                    >
                      {OpenIcon}
                      <span>View</span>
                    </a>
                    <button
                      type="button"
                      className="btn"
                      title="Share presentation"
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
                  <Link href={`/view/${p.id}`} title={p.title} className="deck-card-title">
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
      {publishTarget && user && (
        <UploadConfirmation title={publishTarget.title} publishAs={user.name}
          onConfirm={() => handleTogglePublic(publishTarget)} onClose={() => setPublishTarget(null)} />
      )}
      {deleteTarget && (
        <UploadConfirmation
          title={deleteTarget.title}
          permanent={!!deleteTarget.deleteToken}
          onConfirm={() => handleDelete(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      {shareTarget && (
        <ShareModal
          owner={uploads.find(u => u.deleteToken && u.viewLink === shareTarget.viewLink)}
          onChange={upload => {
            revision.current++;
            setUploads(prev => prev.map(u => u.id === upload.id ? upload : u));
            setPublicUploads(prev => prev.filter(u => u.id !== upload.id));
            void refreshPublicUploads();
          }}
          title={shareTarget.title}
          viewLink={shareTarget.viewLink}
          onClose={() => setShareTarget(null)}
        />
      )}
    </div>
  );
}
