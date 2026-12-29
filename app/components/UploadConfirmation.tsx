"use client";

import { useLayoutEffect, useRef, useState } from "react";

interface UploadConfirmationProps {
  title?: string;
  permanent?: boolean;
  publishAs?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function UploadConfirmation({ title, permanent, publishAs, onConfirm, onClose }: UploadConfirmationProps) {
  const publishing = publishAs !== undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function confirmAction() {
    if (pending) return;
    setPending(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="share-dialog removal-dialog"
      aria-labelledby="removal-heading"
      aria-describedby="removal-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      onClick={(event) => {
        if (!pending && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="share-content">
        <header className="share-heading">
          <span className={publishing ? "confirm-symbol publish" : "confirm-symbol"}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {publishing ? <>
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4" ry="9" />
                <path d="M3 12h18" />
              </> : <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />}
            </svg>
          </span>
          <h2 id="removal-heading">{publishing ? "Publish presentation?" : permanent ? "Delete presentation?" : "Remove from your uploads?"}</h2>
        </header>
        <div id="removal-description">
          {title && <strong dir="auto">{title}</strong>}
          <p>{publishing
            ? `Anyone can view this presentation in Public uploads. Your name will appear as ${publishAs}.`
            : permanent
            ? "The presentation and all saved edits will be permanently deleted. Shared links will stop working."
            : "This removes the presentation from your library. The file and existing links will still work."}</p>
        </div>
        {failed && <p className="upload-error" role="alert">We couldn’t confirm the change. Reload to check the file before trying again.</p>}
        <div className="removal-actions">
          <button type="button" className="btn" disabled={pending} onClick={onClose}>
            {failed ? "Close" : "Cancel"}
          </button>
          {!failed && (
            <button type="button" className={publishing ? "btn publish-confirm" : "btn removal-confirm"} disabled={pending} onClick={confirmAction} aria-live="polite">
              {publishing ? (pending ? "Publishing…" : "Publish") : permanent ? (pending ? "Deleting…" : "Delete permanently") : (pending ? "Removing…" : "Remove")}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
