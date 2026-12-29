"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { inspectPptxFonts, upload } from "@/app/lib/deck/client";
import { bytesToBase64 } from "@/app/lib/deck/fonts";
import type { SavedUpload } from "@/app/lib/accounts";

interface MissingFont {
  family: string;
  suggestions: string[];
}

export type UploadStage = "idle" | "fonts" | "uploading" | "done";

interface UploadZoneProps {
  isSignedIn?: boolean;
  onStageChange?: (stage: UploadStage) => void;
  onUploaded?: (saved: SavedUpload) => void;
  onPublished?: () => void;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stripExt(name: string) {
  return name.replace(/\.(pptx|pdf)$/i, "");
}

export function UploadZone({ isSignedIn = false, onStageChange, onUploaded, onPublished }: UploadZoneProps) {
  const router = useRouter();
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/coursework";
  const input = useRef<HTMLInputElement>(null);

  const [file, select] = useState<File>();
  const [title, setTitle] = useState("");
  const [publishPublic, setPublishPublic] = useState(false);
  const [drag, dragging] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [copied, copy] = useState("");
  const [savedToAccount, setSavedToAccount] = useState(false);
  const [links, setLinks] = useState<Awaited<ReturnType<typeof upload>>>();

  const [missingFonts, setMissingFonts] = useState<MissingFont[] | null>(null);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [uploadedFonts, setUploadedFonts] = useState<Record<string, { name: string; b64: string }>>({});
  const [ignoredFonts, setIgnoredFonts] = useState<Set<string>>(new Set());

  function notifyStage(stage: UploadStage) {
    onStageChange?.(stage);
  }

  function resetAll() {
    setLinks(undefined);
    select(undefined);
    setTitle("");
    setPublishPublic(false);
    copy("");
    setSavedToAccount(false);
    setMissingFonts(null);
    setResolvedCount(0);
    setUploadedFonts({});
    setIgnoredFonts(new Set());
    setError("");
    notifyStage("idle");
  }

  function handleSelectFile(f?: File) {
    select(f);
    setTitle(f ? stripExt(f.name) : "");
    setMissingFonts(null);
    setResolvedCount(0);
    setUploadedFonts({});
    setIgnoredFonts(new Set());
    setError("");
    notifyStage("idle");
  }

  async function saveToLibraryIfSignedIn(
    uploadedFile: File,
    customTitle: string,
    res: Awaited<ReturnType<typeof upload>>
  ) {
    if (!isSignedIn && !publishPublic) return;
    setProgress(publishPublic ? "Publishing..." : "Saving...");
    const deleteToken = res.remove.includes("#delete/") ? res.remove.split("#delete/")[1] : undefined;
    try {
      const apiRes = await fetch(`${basePath}/api/account/uploads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: customTitle.trim() || stripExt(uploadedFile.name),
          fileName: uploadedFile.name,
          kind: /\.pdf$/i.test(uploadedFile.name) ? "pdf" : "pptx",
          size: uploadedFile.size,
          viewLink: res.view,
          ownerLink: res.owner,
          deleteToken,
          isPublic: publishPublic,
        }),
      });
      if (apiRes.ok) {
        const data = await apiRes.json();
        if (isSignedIn) setSavedToAccount(true);
        if (data.upload) onUploaded?.(data.upload);
        if (publishPublic) onPublished?.();
      }
    } catch {
      // Non-fatal
    }
  }

  async function finalizeUpload(finalIgnored?: Set<string>) {
    if (!file || progress) return;
    setError("");
    setProgress("Encrypting...");
    notifyStage("uploading");
    try {
      const uploaded: Record<string, string> = {};
      for (const [family, entry] of Object.entries(uploadedFonts)) uploaded[family] = entry.b64;
      const ignoredSet = finalIgnored ?? ignoredFonts;
      const fontBundle =
        Object.keys(uploaded).length || ignoredSet.size
          ? { uploaded, mapped: {}, ignored: Array.from(ignoredSet) }
          : undefined;
      const res = await upload(file, setProgress, fontBundle);
      await saveToLibraryIfSignedIn(file, title, res);
      setMissingFonts(null);
      setLinks(res);
      notifyStage("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      notifyStage(missingFonts ? "fonts" : "idle");
    } finally {
      setProgress("");
    }
  }

  async function handleFontFilePick(family: string, fontFile?: File) {
    if (!fontFile) return;
    if (fontFile.size > 15 * 1024 * 1024) {
      setError(`Font file for "${family}" must be under 15 MB.`);
      return;
    }
    try {
      const buf = await fontFile.arrayBuffer();
      const b64 = bytesToBase64(new Uint8Array(buf));
      setUploadedFonts((prev) => ({ ...prev, [family]: { name: fontFile.name, b64 } }));
      setIgnoredFonts((prev) => {
        const next = new Set(prev);
        next.delete(family);
        return next;
      });
      setError("");
    } catch {
      setError(`Could not read font file for "${family}".`);
    }
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      copy(key);
      setTimeout(() => copy((cur) => (cur === key ? "" : cur)), 2000);
    } catch {
      document.getElementById(key)?.focus();
    }
  }

  function handleSaveViaNewAccount() {
    if (!links || !file) return;
    const deleteToken = links.remove.includes("#delete/") ? links.remove.split("#delete/")[1] : undefined;
    try {
      sessionStorage.setItem(
        "cw_pending_upload",
        JSON.stringify({
          title: title.trim() || stripExt(file.name),
          fileName: file.name,
          kind: /\.pdf$/i.test(file.name) ? "pdf" : "pptx",
          size: file.size,
          viewLink: links.view,
          ownerLink: links.owner,
          deleteToken,
        })
      );
    } catch {
      // Ignore storage errors
    }
    router.push("/auth/signin?mode=signup");
  }

  if (links) {
    return (
      <div className="studio-card studio-receipt">
        <div className="receipt-header">
          <div className="receipt-check" aria-hidden="true">✓</div>
          <div>
            <h2>{savedToAccount ? "Saved to your account" : "Uploaded"}</h2>
            <p className="receipt-sub">
              {savedToAccount
                ? "Share the view link with readers. You can reopen or edit this file anytime below."
                : "Copy these links now. They cannot be recovered if lost."}
            </p>
          </div>
        </div>

        <div className="receipt-primary-actions">
          <a className="btn btn--accent btn--lg" href={links.owner || links.view} target="_blank" rel="noreferrer">
            Open presentation ↗
          </a>
          <button
            type="button"
            className="btn btn--lg"
            onClick={() => void copyText("view-quick", links.view)}
          >
            {copied === "view-quick" ? "Copied" : "Copy view link"}
          </button>
        </div>

        {!isSignedIn && (
          <div className="receipt-account-cta">
            <div>
              <strong>Save this to an account</strong>
              <span>Access your uploads anytime without storing links.</span>
            </div>
            <button type="button" className="btn btn--accent" onClick={handleSaveViaNewAccount}>
              Save to account
            </button>
          </div>
        )}

        <details className="receipt-links-details" open={!savedToAccount}>
          <summary>{savedToAccount ? "Show links" : "Links"}</summary>
          <div className="receipt-links-grid">
            {(["view", "owner", "remove"] as const).map(
              (k) =>
                links[k] && (
                  <div key={k} className="receipt-link-row">
                    <label htmlFor={k}>
                      {{ view: "View link", owner: "Edit link (private)", remove: "Delete link (private)" }[k]}
                    </label>
                    <div className="share-line">
                      <input
                        className="title-field"
                        readOnly
                        id={k}
                        value={links[k]}
                        onFocus={(e) => e.target.select()}
                      />
                      <button type="button" className="btn" onClick={() => void copyText(k, links[k])}>
                        {copied === k ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                )
            )}
          </div>
        </details>

        <div className="receipt-footer">
          <button type="button" className="btn btn--ghost" onClick={resetAll}>
            + Upload another file
          </button>
        </div>
      </div>
    );
  }

  if (missingFonts && missingFonts.length > 0) {
    const unresolved = missingFonts.filter((m) => !uploadedFonts[m.family] && !ignoredFonts.has(m.family));
    return (
      <div className="studio-card font-prompt">
        <div className="studio-card-head">
          <h3>Missing fonts</h3>
          <p className="upload-hint">
            {resolvedCount > 0 ? `${resolvedCount} font${resolvedCount === 1 ? "" : "s"} found automatically. ` : ""}
            Upload font files (.ttf, .otf, .woff, .woff2) for the ones below, or ignore them to pick a replacement later when editing.
          </p>
        </div>

        <div className="font-prompt-list">
          {missingFonts.map(({ family }) => {
            const up = uploadedFonts[family];
            const ign = ignoredFonts.has(family);
            return (
              <div key={family} className="font-prompt-row">
                <div className="font-prompt-name">
                  <strong>{family}</strong>
                  {up && <span className="font-badge font-badge--ok">{up.name}</span>}
                  {ign && <span className="font-badge font-badge--muted">Ignored</span>}
                </div>
                <div className="font-prompt-actions">
                  <label className="btn" style={{ cursor: "pointer" }}>
                    {up ? "Change" : "Upload font"}
                    <input
                      type="file"
                      hidden
                      accept=".ttf,.otf,.woff,.woff2"
                      disabled={!!progress}
                      onChange={(e) => {
                        void handleFontFilePick(family, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className={"btn" + (ign ? " btn--accent" : "")}
                    disabled={!!progress}
                    onClick={() => {
                      setUploadedFonts((prev) => {
                        const next = { ...prev };
                        delete next[family];
                        return next;
                      });
                      setIgnoredFonts((prev) => {
                        const next = new Set(prev);
                        next.add(family);
                        return next;
                      });
                    }}
                  >
                    {ign ? "Ignored" : "Ignore"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {error && <p role="alert" className="upload-error">{error}</p>}

        <div className="studio-card-actions">
          {unresolved.length === 0 ? (
            <button type="button" className="btn btn--accent btn--lg" disabled={!!progress} onClick={() => void finalizeUpload()}>
              {progress || "Encrypt and upload"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--accent btn--lg"
              disabled={!!progress}
              onClick={() => {
                const next = new Set(ignoredFonts);
                unresolved.forEach((m) => next.add(m.family));
                setIgnoredFonts(next);
                void finalizeUpload(next);
              }}
            >
              {progress || `Ignore remaining (${unresolved.length}) and upload`}
            </button>
          )}
          <button
            type="button"
            className="btn btn--lg"
            disabled={!!progress}
            onClick={() => {
              setMissingFonts(null);
              notifyStage("idle");
            }}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  const isPdf = file ? /\.pdf$/i.test(file.name) : false;

  return (
    <form
      className="studio-card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!file || progress) return;
        setError("");
        setProgress("Checking file...");
        notifyStage("uploading");
        try {
          if (/\.pptx$/i.test(file.name)) {
            const { resolved, missing } = await inspectPptxFonts(file, setProgress);
            if (missing.length > 0) {
              setResolvedCount(resolved.length);
              setMissingFonts(missing);
              setProgress("");
              notifyStage("fonts");
              return;
            }
          }
          const res = await upload(file, setProgress);
          await saveToLibraryIfSignedIn(file, title, res);
          setLinks(res);
          notifyStage("done");
        } catch (err) {
          setError(err instanceof Error ? err.message : "Upload failed");
          notifyStage("idle");
        } finally {
          setProgress("");
        }
      }}
    >
      <input
        ref={input}
        type="file"
        id="file"
        hidden
        accept=".pdf,.pptx"
        disabled={!!progress}
        onChange={(e) => handleSelectFile(e.target.files?.[0])}
      />

      {!file ? (
        <button
          type="button"
          disabled={!!progress}
          className={"studio-dropzone" + (drag ? " studio-dropzone--active" : "")}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            dragging(true);
          }}
          onDragLeave={() => dragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            dragging(false);
            if (!progress) handleSelectFile(e.dataTransfer.files[0]);
          }}
        >
          <div className="studio-drop-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <span className="studio-drop-title">Drop a .pptx or .pdf file here</span>
          <span className="studio-drop-sub">or click to browse</span>
          <div className="studio-format-pills">
            <span>PPTX</span>
            <span>PDF</span>
            <span>Up to 100 MB</span>
          </div>
        </button>
      ) : (
        <div className="studio-selected">
          <div className="studio-file-chip">
            <span className={`file-badge file-badge--${isPdf ? "pdf" : "pptx"}`}>
              {isPdf ? "PDF" : "PPTX"}
            </span>
            <div className="studio-file-meta">
              <strong>{file.name}</strong>
              <span>{formatBytes(file.size)}</span>
            </div>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={!!progress}
              onClick={() => handleSelectFile(undefined)}
              aria-label="Remove file"
            >
              Change
            </button>
          </div>

          <label className="studio-title-label">
            <span>Title</span>
            <input
              type="text"
              className="title-field"
              value={title}
              disabled={!!progress}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Presentation title"
            />
          </label>

          <label className="studio-public-toggle">
            <input
              type="checkbox"
              checked={publishPublic}
              disabled={!!progress}
              onChange={(e) => setPublishPublic(e.target.checked)}
            />
            <span>Publish to Public uploads (anyone on this site can view)</span>
          </label>
        </div>
      )}

      {progress && (
        <div className="studio-progress" role="status">
          <div className="studio-progress-bar"><span /></div>
          <span>{progress}</span>
        </div>
      )}

      {error && <p role="alert" className="upload-error">{error}</p>}

      <div className="studio-card-actions">
        <button className="btn btn--accent btn--lg studio-submit" id="submit" disabled={!file || !!progress}>
          {progress || "Encrypt and upload"}
        </button>
      </div>

      <div className="studio-card-foot">
        <details className="studio-tip">
          <summary>Using Google Slides?</summary>
          <p>Go to <strong>File → Download → Microsoft PowerPoint (.pptx)</strong>, then upload that file here.</p>
        </details>
      </div>
    </form>
  );
}
