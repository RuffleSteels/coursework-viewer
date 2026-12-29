"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Draft = { data: unknown; write: () => Promise<void> };

// Keep at most one active write and the newest snapshot. A completed write
// must never mark a newer edit as saved.
export function useDraftSave(label: string) {
  const latest = useRef<Draft | null>(null);
  const writing = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [status, setStatus] = useState<"clean" | "pending" | "failed" | "conflict">("clean");

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (writing.current) return writing.current;
    if (!latest.current) return Promise.resolve(true);
    writing.current = Promise.resolve().then(async () => {
      try {
        while (latest.current) {
          const snapshot = latest.current;
          await snapshot.write();
          if (latest.current === snapshot) latest.current = null;
        }
        setStatus("clean");
        return true;
      } catch (error) {
        clearTimeout(timer.current);
        timer.current = undefined;
        setStatus(error instanceof Error && error.name === "VersionConflict" ? "conflict" : "failed");
        return false;
      } finally {
        writing.current = null;
      }
    });
    return writing.current;
  }, []);

  function schedule(data: unknown, write: Draft["write"]) {
    latest.current = { data, write };
    clearTimeout(timer.current);
    if (status === "conflict" || status === "failed") return;
    setStatus("pending");
    timer.current = setTimeout(flush, 450);
  }

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!latest.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const hide = () => { if (document.hidden && timer.current) void flush(); };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", hide);
      clearTimeout(timer.current);
    };
  }, [flush]);

  function download() {
    const file = new Blob([JSON.stringify(latest.current?.data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = label.toLowerCase() + "-draft.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  const failed = status === "failed" || status === "conflict";
  const notice = failed ? (
    <div className="draft-error">
      <span role="alert">{label} unsaved. {status === "conflict"
        ? "Another version was saved. Download your draft before reloading."
        : "Keep this tab open and retry when connected."}</span>
      <button type="button" className="btn" onClick={download}>Download draft</button>
      {status === "failed" && <button type="button" className="btn btn--accent" onClick={() => {
        setStatus("pending");
        void flush();
      }}>Retry</button>}
    </div>
  ) : null;
  return { schedule, flush, notice, failed, pending: status === "pending" };
}
