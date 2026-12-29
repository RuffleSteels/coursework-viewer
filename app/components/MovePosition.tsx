"use client";

import { useLayoutEffect, useRef, useState } from "react";

interface Props {
  label: string;
  index: number;
  count: number;
  disabled?: boolean;
  onMove: (to: number) => void;
}

export function MovePosition({ label, index, count, disabled, onMove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (count < 2) return null;
  return <>
    <button type="button" className="move-position" aria-haspopup="dialog"
      aria-label={`Move ${label}, position ${index + 1} of ${count}`} title="Move to position"
      disabled={disabled} onClick={() => setOpen(true)}>
      <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
        <path d="M5 13V3L2 6m3-3 3 3m3-3v10l3-3m-3 3-3-3" />
      </svg>
    </button>
    {open && <dialog className="share-dialog move-dialog" aria-label={`Move ${label}`}
      ref={dialog}
      onClose={() => setOpen(false)}>
      <form className="share-content" onSubmit={event => {
        event.preventDefault();
        const to = Number(new FormData(event.currentTarget).get("position")) - 1;
        if (!Number.isInteger(to) || to < 0 || to >= count) return;
        dialog.current?.close();
        setOpen(false);
        if (to !== index) onMove(to);
      }}>
        <div className="share-heading"><h2>Move {label}</h2></div>
        <label>Position (1–{count})
          <input name="position" type="number" min={1} max={count} required className="title-field"
            defaultValue={index + 1} onFocus={event => event.currentTarget.select()} />
        </label>
        <div className="removal-actions">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="btn publish-confirm" type="submit">Move</button>
        </div>
      </form>
    </dialog>}
  </>;
}

export function moved<T>(items: T[], from: number, to: number) {
  const copy = items.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}
