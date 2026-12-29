"use client";

// app/components/TextBlockLayer.tsx
// Renders collapsible text note pills positioned over the slide.
// When `editable` is true, notes can be clicked to select and dragged directly on the slide.

import { useRef, useState } from "react";
import { TextBlock, textBoxMixer, textBoxMixerTitle } from "@/app/lib/text-blocks";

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
    const visible = blocks.filter((b) => b.slideNumber === currentPage);
    if (visible.length === 0) return null;

    return (
        <>
            {visible.map((block) => (
                <TextBlockPill
                    key={block.id}
                    block={block}
                    editable={editable}
                    isSelected={editable && selectedId === block.id}
                    onSelect={onSelect}
                    onMove={onMove}
                />
            ))}
        </>
    );
}

function TextBlockPill({
    block,
    editable,
    isSelected,
    onSelect,
    onMove,
}: {
    block: TextBlock;
    editable: boolean;
    isSelected: boolean;
    onSelect?: (id: string) => void;
    onMove?: (id: string, x: number, y: number) => void;
}) {
    const [open, setOpen] = useState(false);
    const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const draggedRef = useRef(false);

    const isRight = block.expandDirection === "right";
    const posX = dragPos ? dragPos.x : block.x;
    const posY = dragPos ? dragPos.y : block.y;

    const handlePointerDown = (e: React.PointerEvent) => {
        if (!editable || e.button !== 0) return;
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
        el.setPointerCapture(e.pointerId);

        const onPointerMove = (ev: PointerEvent) => {
            const dx = ev.clientX - startX;
            const dy = ev.clientY - startY;
            if (!draggedRef.current && Math.hypot(dx, dy) < 4) return;
            draggedRef.current = true;
            const nextX = Math.max(0, Math.min(98, origX + (dx / rect.width) * 100));
            const nextY = Math.max(0, Math.min(95, origY + (dy / rect.height) * 100));
            setDragPos({ x: nextX, y: nextY });
        };

        const onPointerUp = (ev: PointerEvent) => {
            el.removeEventListener("pointermove", onPointerMove);
            el.removeEventListener("pointerup", onPointerUp);
            el.removeEventListener("pointercancel", onPointerUp);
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
    };

    return (
        <div
            ref={wrapRef}
            onPointerDown={handlePointerDown}
            onMouseDown={(e) => { if (editable) e.stopPropagation(); }}
            style={{
                position: "absolute",
                left: isRight ? "auto" : `${posX}%`,
                right: isRight ? `${100 - posX}%` : "auto",
                top: `${posY}%`,
                width: open ? `${block.width}%` : "fit-content",
                maxWidth: `${block.width}%`,
                transition: dragPos ? "none" : "width 0.2s ease",
                zIndex: isSelected ? 60 : 40,
                fontFamily: "'Inter', 'Ubuntu', sans-serif",
                userSelect: open && !editable ? "text" : "none",
                outline: editable
                    ? isSelected
                        ? "2px solid var(--accent)"
                        : "1px dashed rgba(200,185,122,0.55)"
                    : "none",
                outlineOffset: "2px",
                borderRadius: "10px",
                cursor: editable ? "grab" : "pointer",
            }}
        >
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    if (draggedRef.current) {
                        draggedRef.current = false;
                        return;
                    }
                    if (editable) onSelect?.(block.id);
                    setOpen((p) => !p);
                }}
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    background: `color-mix(in srgb, ${block.color ?? "#3b82f6"} ${textBoxMixerTitle})`,
                    backdropFilter: "blur(8px)",
                    WebkitBackdropFilter: "blur(8px)",
                    border: "1px solid rgba(255,255,255,0.18)",
                    borderRadius: open ? "10px 10px 0 0" : "10px",
                    padding: "5px 12px",
                    color: "#fff",
                    fontSize: `${Math.max(10, block.fontSize * 1.15)}px`,
                    fontFamily: "inherit",
                    fontWeight: 600,
                    cursor: editable ? "grab" : "pointer",
                    whiteSpace: "nowrap",
                    width: open ? "100%" : "auto",
                    textAlign: "left",
                    transition: "background 0.15s",
                    letterSpacing: "0.01em",
                }}
            >
                {isRight ? (
                    <>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                            {block.title || "Note"}
                        </span>
                        <span style={{
                            display: "inline-block",
                            transform: open ? "rotate(90deg)" : "rotate(180deg)",
                            transition: "transform 0.2s ease",
                            fontSize: "9px",
                            opacity: 0.8,
                            flexShrink: 0,
                        }}>
                            ▶
                        </span>
                    </>
                ) : (
                    <>
                        <span style={{
                            display: "inline-block",
                            transform: open ? "rotate(90deg)" : "rotate(0deg)",
                            transition: "transform 0.2s ease",
                            fontSize: "9px",
                            opacity: 0.8,
                            flexShrink: 0,
                        }}>
                            ▶
                        </span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                            {block.title || "Note"}
                        </span>
                    </>
                )}
            </button>

            {open && (
                <div
                    style={{
                        background: `color-mix(in srgb, ${block.color ?? "#3b82f6"} ${textBoxMixer})`,
                        backdropFilter: "blur(12px)",
                        WebkitBackdropFilter: "blur(12px)",
                        border: "1px solid rgba(255,255,255,0.18)",
                        borderTop: "none",
                        borderRadius: "0 0 10px 10px",
                        padding: "7px 10px 9px",
                        color: "rgba(255,255,255,0.94)",
                        fontSize: `${block.fontSize}px`,
                        fontFamily: "inherit",
                        fontWeight: 400,
                        lineHeight: 1.55,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        userSelect: editable ? "none" : "text",
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {block.content}
                </div>
            )}
        </div>
    );
}
