"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { UploadConfirmation } from "./UploadConfirmation";
import { ShareIcon } from "./ShareModal";
import { inspectPptxFonts, upload } from "@/app/lib/deck/client";
import { bytesToBase64 } from "@/app/lib/deck/fonts";
import type { SavedUpload } from "@/app/lib/accounts";

interface MissingFont {
  family: string;
  suggestions: string[];
}

interface UploadZoneProps {
  accountId?: string;
  displayName?: string;
  uploads: SavedUpload[];
  onShare: (title: string, viewLink: string) => void;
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

export function accessLabel(item: SavedUpload) {
  if (item.isPublic) return "Public";
  if (item.shareLink === null) return "Private · Only you";
  return item.shareLink?.includes("#locked/") ? "Password protected" : "Unlisted · Anyone with the link";
}

export function UploadZone({ accountId, displayName, uploads, onShare, onUploaded, onPublished }: UploadZoneProps) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const input = useRef<HTMLInputElement>(null);

  const [file, select] = useState<File>();
  const [title, setTitle] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishPublic, setPublishPublic] = useState(false);
  const [drag, dragging] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [links, setLinks] = useState<Awaited<ReturnType<typeof upload>>>();

  const [missingFonts, setMissingFonts] = useState<MissingFont[] | null>(null);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [uploadedFonts, setUploadedFonts] = useState<Record<string, { name: string; b64: string }>>({});
  const [ignoredFonts, setIgnoredFonts] = useState<Set<string>>(new Set());

  function resetAll() {
    setSaveFailed(false);
    setLinks(undefined);
    select(undefined);
    setTitle("");
    setPublishPublic(false);
    setMissingFonts(null);
    setResolvedCount(0);
    setUploadedFonts({});
    setIgnoredFonts(new Set());
    setError("");
  }

  function handleSelectFile(f?: File) {
    if (input.current) input.current.value = "";
    if (f) {
      const pptx = /\.pptx$/i.test(f.name);
      if (!pptx && !/\.pdf$/i.test(f.name)) return setError("Choose a PDF or PowerPoint (.pptx) file.");
      if (!f.size) return setError("That file is empty. Choose a different file.");
      if (f.size > (pptx ? 1024 : 240) * 1024 * 1024) {
        return setError(pptx ? "Choose a PowerPoint up to 1 GB." : "Choose a PDF up to 240 MB.");
      }
    }
    setPublishPublic(false);
    select(f);
    setTitle(f ? stripExt(f.name) : "");
    setMissingFonts(null);
    setResolvedCount(0);
    setUploadedFonts({});
    setIgnoredFonts(new Set());
    setError("");
  }

  async function saveToLibrary(
    uploadedFile: File,
    customTitle: string,
    res: Awaited<ReturnType<typeof upload>>
  ) {
    if (!accountId) {
      return;
    }
    setLinks(res);
    setProgress(publishPublic ? "Publishing..." : "Saving...");
    const deleteToken = res.remove.includes("#delete/") ? res.remove.split("#delete/")[1] : undefined;
    try {
      const apiRes = await fetch(`${basePath}/api/account/uploads`, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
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
      if (apiRes.status === 410) {
        setLinks(undefined);
        setSaveFailed(false);
        setError("This upload expired. Please upload the file again.");
        return;
      }
      if (!apiRes.ok) throw new Error();
      const data = await apiRes.json();
      if (!data.upload?.id) throw new Error();
      if (publishPublic && !data.upload.isPublic) setError("Publication unconfirmed. Check visibility in your uploads.");
      setPublishPublic(!!data.upload.isPublic);
      setTitle(data.upload.title);
      onUploaded?.(data.upload);
      if (data.upload.isPublic) onPublished?.();
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    } finally {
      setProgress("");
    }
  }

  async function finalizeUpload(finalIgnored?: Set<string>) {
    if (!file || progress) return;
    setError("");
    setProgress("Encrypting...");
    try {
      const uploaded: Record<string, string> = {};
      for (const [family, entry] of Object.entries(uploadedFonts)) uploaded[family] = entry.b64;
      const ignoredSet = finalIgnored ?? ignoredFonts;
      const fontBundle =
        Object.keys(uploaded).length || ignoredSet.size
          ? { uploaded, mapped: {}, ignored: Array.from(ignoredSet) }
          : undefined;
      const res = await upload(file, setProgress, fontBundle, accountId);
      await saveToLibrary(file, title, res);
      setMissingFonts(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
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

  const slidesHelp = (
    <details className="studio-tip">
      <summary>Using Google Slides?</summary>
      <p>Go to <strong>File → Download → Microsoft PowerPoint (.pptx)</strong>, then upload that file here.</p>
    </details>
  );

  if (!accountId) {
    return (
      <div className="studio-picker">
        <div className="studio-signin">
          <Link className="btn btn--accent btn--lg" href="/auth/signin">Sign in to upload</Link>
          <span className="studio-limits">PPTX up to 1 GB · PDF up to 240 MB</span>
        </div>
        {slidesHelp}
      </div>
    );
  }

  if (links && file && (saveFailed || progress)) {
    return (
      <div className="studio-card">
        {!progress && <p role="alert">Save unconfirmed. Retry within an hour or check your uploads before starting again.</p>}
        <div className="receipt-primary-actions">
          <button type="button" className="btn btn--accent" disabled={!!progress}
            onClick={() => void saveToLibrary(file, title, links)}>
            {progress || "Retry save"}
          </button>
          <button type="button" className="btn btn--ghost" disabled={!!progress} onClick={resetAll}>Start over</button>
        </div>
      </div>
    );
  }

  const saved = uploads.find(u => u.viewLink === links?.view);
  if (links && saved) {
    return (
      <div className="studio-card studio-receipt">
        <div className="receipt-header" role="status">
          <span className="receipt-check" aria-hidden="true">✓</span>
          <div>
            <h2>Saved to your uploads</h2>
            <p className="receipt-sub">{accessLabel(saved)}</p>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="receipt-primary-actions">
          <a className="btn btn--accent btn--lg" href={links.owner || links.view} target="_blank" rel="noreferrer">
            Open presentation
          </a>
          <button className="btn btn--lg" type="button" aria-haspopup="dialog" onClick={() => onShare(title, links.view)}>
            {ShareIcon}
            Share
          </button>
          <button type="button" className="receipt-again" onClick={resetAll}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M3 8h10M8 3v10" />
            </svg>
            Upload another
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
                  <label className="btn font-select" style={{ cursor: "pointer" }}>
                    {up ? "Change" : "Upload font"}
                    <input
                      type="file"
                      className="sr-only"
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
            }}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  const isPdf = file ? /\.pdf$/i.test(file.name) : false;

  async function startUpload() {
    if (!file || progress) return;
    setError("");
    setProgress("Checking file...");
    try {
      if (/\.pptx$/i.test(file.name)) {
        const { resolved, missing } = await inspectPptxFonts(file, setProgress);
        if (missing.length > 0) {
          setResolvedCount(resolved.length);
          setMissingFonts(missing);
          setProgress("");
          return;
        }
      }
      const res = await upload(file, setProgress, undefined, accountId);
      await saveToLibrary(file, title, res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setProgress("");
    }
  }

  return (
    <form
      className={file ? "studio-card" : "studio-picker"}
      onSubmit={e => {
        e.preventDefault();
        if (publishPublic) setConfirmPublish(true);
        else void startUpload();
      }}
    >
      {confirmPublish && file && (
        <UploadConfirmation title={title || file.name} publishAs={displayName || "Member"}
          onConfirm={async () => { setConfirmPublish(false); void startUpload(); }}
          onClose={() => setConfirmPublish(false)} />
      )}
      <input
        ref={input}
        type="file"
        id="file"
        hidden
        accept=".pdf,.pptx"
        disabled={!!progress}
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) handleSelectFile(selected);
        }}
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
          <span className="btn btn--accent btn--lg">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Choose a file
          </span>
          <span className="studio-drop-sub">or drag and drop it here</span>
          <span className="studio-limits">PPTX up to 1 GB · PDF up to 240 MB</span>
        </button>
      ) : (
        <div className="studio-selected">
          <div className="studio-file-row">
            <span className={`studio-file-icon${isPdf ? " is-pdf" : ""}`}>
              <svg viewBox="0 0 38 44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 1h19l11 11v27a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4V5a4 4 0 0 1 4-4Z" fill="currentColor" fillOpacity=".08" />
                <path d="M24 1v8a3 3 0 0 0 3 3h8" />
              </svg>
              <span>{isPdf ? "PDF" : "PPTX"}</span>
            </span>
            <div className="studio-file-meta">
              <strong title={file.name} dir="auto">{file.name}</strong>
              <span>{formatBytes(file.size)}</span>
            </div>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={!!progress}
              onClick={() => input.current?.click()}
              aria-label="Change file"
            >
              Change
            </button>
            {!isPdf && file.size >= 240 * 1024 * 1024 && (
              <p className="studio-size-note">PowerPoint files must fit within 248 MB after optimisation.</p>
            )}
          </div>

          <label className="studio-title-label">
            Presentation title
            <input
              type="text"
              className="title-field"
              maxLength={140}
              value={title}
              disabled={!!progress}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={stripExt(file.name)}
            />
          </label>

          <label className="studio-public-toggle">
            <span>
              <span id="publish-label">List in Public uploads</span>
              <span id="publish-description">
                <span aria-hidden={publishPublic}>Only people with the link can view this file.</span>
                <span aria-hidden={!publishPublic}>Anyone can find this file and see your display name.</span>
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-labelledby="publish-label"
              aria-describedby="publish-description"
              checked={publishPublic}
              disabled={!!progress}
              onChange={(e) => setPublishPublic(e.target.checked)}
            />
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

      {file ? (
        !progress && (
          <button className="btn btn--accent btn--lg studio-submit" id="submit">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="4.5" y="10" width="15" height="11" rx="2.5" />
              <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 15v2" />
            </svg>
            Encrypt and upload
          </button>
        )
      ) : (
        slidesHelp
      )}
    </form>
  );
}
