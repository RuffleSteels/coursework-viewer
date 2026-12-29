"use client";

// app/components/TextBlockLayer.tsx
// Renders collapsible translucent text note pills positioned over the slide.
// When opened, renders a single unified frosted card with the title always at
// the top, automatically clamped inside the slide's horizontal and vertical
// bounds, and opens as a full-width reader card on narrow mobile screens.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TextBlock } from "@/app/lib/text-blocks";

interface Props {
    blocks: TextBlock[];
    currentPage: number;
    editable?: boolean;
    selectedId?: string | null;
    onSelect?: (id: string) => void;
    onMove?: (id: string, x: number, y: number) => void;
}

export function TextBlockLayer({
    blocks,
    currentPage,
    editable = false,
    selectedId = null,
    onSelect,
    onMove,
}: Props) {
    const [isCompact, setIsCompact] = useState(false);

    useEffect(() => {
        const mq = window.matchMedia("(max-width: 640px), (max-height: 520px)");
        const update = () => setIsCompact(mq.matches);
        update();
        mq.addEventListener("change", update);
        return () => mq.removeEventListener("change", update);
    }, []);

    const visible = blocks.filter((b) => b.slideNumber === currentPage);
    if (visible.length === 0) return null;

    return (
        <>
            {visible.map((block) => (
                <TextBlockPill
                    key={block.id}
                    block={block}
                    editable={editable}
                    isCompact={isCompact}
                    isSelected={editable && selectedId === block.id}
                    onSelect={onSelect}
                    onMove={onMove}
                />
            ))}
        </>
    );
}

interface CardBounds {
    shiftY: number;
    maxBodyHeight: number;
}

function TextBlockPill({
    block,
    editable,
    isCompact,
    isSelected,
    onSelect,
    onMove,
}: {
    block: TextBlock;
    editable: boolean;
    isCompact: boolean;
    isSelected: boolean;
    onSelect?: (id: string) => void;
    onMove?: (id: string, x: number, y: number) => void;
}) {
    const [open, setOpen] = useState(false);
    const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
    const [bounds, setBounds] = useState<CardBounds>({ shiftY: 0, maxBodyHeight: 360 });
    const wrapRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const draggedRef = useRef(false);

    const isRight = block.expandDirection === "right";
    const posX = dragPos ? dragPos.x : block.x;
    const posY = dragPos ? dragPos.y : block.y;
    const accentColor = block.color || "var(--accent)";

    // Keep the expanded card 100% inside the slide vertically while keeping the title at the top
    useLayoutEffect(() => {
        if (!open || isCompact) return;
        const measure = () => {
            const parent = wrapRef.current?.parentElement;
            const card = cardRef.current;
            if (!parent || !card) return;
            const parentRect = parent.getBoundingClientRect();
            if (!parentRect.height) return;

            const margin = 12;
            const maxCardHeight = Math.max(120, Math.floor(parentRect.height - margin * 2));
            const headerHeight = card.firstElementChild?.getBoundingClientRect().height || 36;
            const maxBodyHeight = Math.max(72, Math.floor(maxCardHeight - headerHeight - 4));

            const bodyNatural = bodyRef.current?.scrollHeight || 0;
            const estimatedCardHeight = Math.min(maxCardHeight, headerHeight + bodyNatural + 4);
            const anchorTopPx = (posY / 100) * parentRect.height;
            const overflowBottom = anchorTopPx + estimatedCardHeight - (parentRect.height - margin);
            const shiftY = overflowBottom > 0
                ? -Math.min(overflowBottom, Math.max(0, anchorTopPx - margin))
                : 0;

            setBounds((prev) =>
                prev.shiftY === Math.round(shiftY) && prev.maxBodyHeight === maxBodyHeight
                    ? prev
                    : { shiftY: Math.round(shiftY), maxBodyHeight }
            );
        };

        measure();
        const parent = wrapRef.current?.parentElement;
        if (!parent || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(measure);
        ro.observe(parent);
        return () => ro.disconnect();
    }, [open, isCompact, posY, block.content, block.width, block.fontSize]);

    // Close open note on Escape or clicking outside (both desktop and mobile)
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                setOpen(false);
            }
        };
        const onPointerOutside = (e: PointerEvent) => {
            if (isCompact) return; // mobile backdrop handles click-outside
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("pointerdown", onPointerOutside, true);
        return () => {
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("pointerdown", onPointerOutside, true);
        };
    }, [open, isCompact]);

    const handlePointerDown = (e: React.PointerEvent) => {
        if (!editable || !e.isPrimary || e.button !== 0) return;
        e.stopPropagation();
        onSelect?.(block.id);

        const parent = wrapRef.current?.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const startX = e.clientX;
        const startY = e.clientY;
        const origX = block.x;
        const origY = block.y;
        draggedRef.current = false;

        const el = e.currentTarget as HTMLElement;
        const handle = (e.target as Element).closest("button") ?? el;
        handle.setPointerCapture(e.pointerId);

        const onPointerMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            const dx = ev.clientX - startX;
            const dy = ev.clientY - startY;
            if (!draggedRef.current && Math.hypot(dx, dy) < 4) return;
            draggedRef.current = true;
            const nextX = Math.max(0, Math.min(98, origX + (dx / rect.width) * 100));
            const nextY = Math.max(0, Math.min(95, origY + (dy / rect.height) * 100));
            setDragPos({ x: nextX, y: nextY });
        };

        const onPointerUp = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            el.removeEventListener("lostpointercapture", onPointerUp);
            el.removeEventListener("pointermove", onPointerMove);
            el.removeEventListener("pointerup", onPointerUp);
            el.removeEventListener("pointercancel", onPointerUp);
            if (ev.type !== "pointerup") {
                draggedRef.current = false;
                setDragPos(null);
                return;
            }
            if (draggedRef.current) {
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                const nextX = Math.max(0, Math.min(98, origX + (dx / rect.width) * 100));
                const nextY = Math.max(0, Math.min(95, origY + (dy / rect.height) * 100));
                setDragPos(null);
                onMove?.(block.id, Number(nextX.toFixed(2)), Number(nextY.toFixed(2)));
            }
        };

        el.addEventListener("pointermove", onPointerMove);
        el.addEventListener("pointerup", onPointerUp);
        el.addEventListener("pointercancel", onPointerUp);
        el.addEventListener("lostpointercapture", onPointerUp);
    };

    const inlineOpen = open && !isCompact;

    // Horizontal clamping inside slide bounds when expanded inline, or generous room when collapsed
    const cardWidthPct = Math.min(Math.max(block.width, 24), 94);
    const collapsedLeftPct = Math.max(1, Math.min(posX, 92));
    const collapsedRightPct = Math.max(1, Math.min(100 - posX, 92));
    const leftPct = inlineOpen
        ? Math.max(1.5, Math.min(posX, 98.5 - cardWidthPct))
        : collapsedLeftPct;
    const rightPct = inlineOpen
        ? Math.max(1.5, Math.min(100 - posX, 98.5 - cardWidthPct))
        : collapsedRightPct;

    const handleToggle = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (draggedRef.current) {
            draggedRef.current = false;
            return;
        }
        if (editable) onSelect?.(block.id);
        setOpen((p) => !p);
    };

    return (
        <>
            <div
                ref={wrapRef}
                onPointerDown={handlePointerDown}
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
                onTouchEnd={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
                className={`slide-note-pill${open ? " is-open" : ""}${isSelected ? " is-selected" : ""}`}
                style={{
                    touchAction: editable ? "none" : "auto",
                    position: "absolute",
                    left: isRight ? "auto" : `${leftPct}%`,
                    right: isRight ? `${rightPct}%` : "auto",
                    top: `${posY}%`,
                    transform: inlineOpen && bounds.shiftY !== 0
                        ? `translateY(${bounds.shiftY}px)`
                        : undefined,
                    width: inlineOpen ? `${cardWidthPct}%` : "fit-content",
                    maxWidth: inlineOpen
                        ? `${cardWidthPct}%`
                        : `min(calc(${100 - (isRight ? rightPct : leftPct)}% - 8px), 96%)`,
                    zIndex: isSelected ? 60 : open ? 55 : 40,
                    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
                    userSelect: inlineOpen && !editable ? "text" : "none",
                    outline: editable
                        ? isSelected
                            ? "2px solid var(--accent)"
                            : "1px dashed rgba(200,185,122,0.55)"
                        : "none",
                    outlineOffset: "2px",
                    borderRadius: inlineOpen ? "12px" : "999px",
                    cursor: editable ? "grab" : "pointer",
                }}
            >
                {!inlineOpen ? (
                    <button
                        aria-expanded={open}
                        onClick={handleToggle}
                        className="slide-note-trigger"
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "7px",
                            maxWidth: "100%",
                            background: `color-mix(in srgb, ${accentColor} 36%, rgba(16, 15, 14, 0.72))`,
                            backdropFilter: "blur(10px) saturate(145%)",
                            WebkitBackdropFilter: "blur(10px) saturate(145%)",
                            border: `1px solid color-mix(in srgb, ${accentColor} 65%, rgba(255, 255, 255, 0.24))`,
                            borderRadius: "999px",
                            padding: isCompact ? "3px 9px" : "5px 12px",
                            color: "#ffffff",
                            textShadow: "0 1px 2px rgba(0, 0, 0, 0.4)",
                            boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)",
                            fontSize: isCompact ? "10.5px" : `${Math.max(10.5, block.fontSize * 1.05)}px`,
                            fontFamily: "inherit",
                            fontWeight: 600,
                            cursor: editable ? "grab" : "pointer",
                            whiteSpace: "nowrap",
                            textAlign: "left",
                            letterSpacing: "0.005em",
                        }}
                    >
                        {isRight ? (
                            <>
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {block.title || "Note"}
                                </span>
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.85, flexShrink: 0 }} aria-hidden="true">
                                    <polyline points="15 18 9 12 15 6" />
                                </svg>
                            </>
                        ) : (
                            <>
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.85, flexShrink: 0 }} aria-hidden="true">
                                    <polyline points="9 18 15 12 9 6" />
                                </svg>
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {block.title || "Note"}
                                </span>
                            </>
                        )}
                    </button>
                ) : (
                    <div
                        ref={cardRef}
                        className="slide-note-card"
                        style={{
                            background: `color-mix(in srgb, ${accentColor} 16%, rgba(16, 15, 14, 0.88))`,
                            backdropFilter: "blur(14px) saturate(145%)",
                            WebkitBackdropFilter: "blur(14px) saturate(145%)",
                            border: `1px solid color-mix(in srgb, ${accentColor} 48%, rgba(255, 255, 255, 0.16))`,
                            borderRadius: "12px",
                            boxShadow: "0 14px 36px rgba(0, 0, 0, 0.42)",
                            overflow: "hidden",
                            transformOrigin: `${bounds.shiftY < -20 ? "bottom" : "top"} ${isRight ? "right" : "left"}`,
                        }}
                    >
                        <div
                            onClick={handleToggle}
                            title="Click to collapse note"
                            style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "10px",
                                width: "100%",
                                background: `color-mix(in srgb, ${accentColor} 20%, transparent)`,
                                borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
                                padding: "7px 8px 7px 12px",
                                color: "#ffffff",
                                fontSize: `${Math.max(11, block.fontSize * 1.05)}px`,
                                fontFamily: "inherit",
                                fontWeight: 600,
                                cursor: editable ? "grab" : "pointer",
                                textAlign: "left",
                                letterSpacing: "0.005em",
                            }}
                        >
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {block.title || "Note"}
                            </span>
                            <button
                                type="button"
                                aria-label="Close note"
                                title="Close note (Esc)"
                                onClick={handleToggle}
                                className="slide-note-close"
                            >
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>
                        </div>
                        <div
                            ref={bodyRef}
                            style={{
                                padding: "10px 12px 12px",
                                color: "rgba(246, 243, 237, 0.94)",
                                fontSize: `${block.fontSize}px`,
                                fontFamily: "inherit",
                                fontWeight: 400,
                                lineHeight: 1.58,
                                maxHeight: `${bounds.maxBodyHeight}px`,
                                overflowY: "auto",
                                whiteSpace: "pre-wrap",
                                wordBreak: "break-word",
                                userSelect: editable ? "none" : "text",
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {block.content}
                        </div>
                    </div>
                )}
            </div>

            {open &&
                isCompact &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        role="dialog"
                        data-note-dialog="true"
                        aria-label={block.title || "Slide note"}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpen(false);
                        }}
                        style={{
                            position: "fixed",
                            inset: 0,
                            zIndex: 1200,
                            background: "rgba(0, 0, 0, 0.45)",
                            display: "flex",
                            alignItems: "flex-end",
                            justifyContent: "center",
                            padding: "12px 12px max(16px, env(safe-area-inset-bottom))",
                        }}
                    >
                        <div
                            className="slide-note-card"
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                width: "100%",
                                maxWidth: "440px",
                                maxHeight: "min(76dvh, 400px)",
                                display: "flex",
                                flexDirection: "column",
                                borderRadius: "16px",
                                overflow: "hidden",
                                background: `color-mix(in srgb, ${accentColor} 8%, rgba(20, 19, 17, 0.95))`,
                                backdropFilter: "blur(20px) saturate(140%)",
                                WebkitBackdropFilter: "blur(20px) saturate(140%)",
                                border: `1px solid color-mix(in srgb, ${accentColor} 28%, rgba(235, 228, 214, 0.12))`,
                                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.68)",
                                fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
                                padding: "14px 16px 16px",
                                gap: "8px",
                            }}
                        >
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "12px",
                                }}
                            >
                                <h3
                                    style={{
                                        margin: 0,
                                        flex: 1,
                                        fontFamily: "var(--font-serif)",
                                        color: "#f4f0e8",
                                        fontSize: "20px",
                                        fontWeight: 800,
                                        lineHeight: 1.1,
                                        letterSpacing: "-0.015em",
                                    }}
                                >
                                    {block.title || "Note"}
                                </h3>
                                <button
                                    type="button"
                                    aria-label="Close note"
                                    onClick={() => setOpen(false)}
                                    className="slide-note-close"
                                    style={{
                                        width: "26px",
                                        height: "26px",
                                        userSelect: "none",
                                        WebkitUserSelect: "none",
                                    }}
                                >
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                    </svg>
                                </button>
                            </div>
                            <div
                                style={{
                                    overflowY: "auto",
                                    color: "rgba(236, 231, 222, 0.88)",
                                    fontSize: "13px",
                                    lineHeight: 1.55,
                                    whiteSpace: "pre-wrap",
                                    wordBreak: "break-word",
                                }}
                            >
                                {block.content}
                            </div>
                        </div>
                    </div>,
                    document.fullscreenElement || document.body
                )}
        </>
    );
}
