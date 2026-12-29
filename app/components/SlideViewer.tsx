"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {Deck} from "./PrivateDeck";
import {DeckCanvas} from "./DeckCanvas";
import Link from "next/link";
import type { VideoOverlay } from "@/app/lib/video-overlays";
import type { Bookmark } from "@/app/lib/pdf-processor";
import { VideoLayer } from "./VideoLayer";
import { useSession } from "next-auth/react";
import { TextBlockLayer } from "./TextBlockLayer";
import type { TextBlock } from "@/app/lib/text-blocks";

interface SlideViewerProps {
    privateDeck?: Deck;
    initialAccess: boolean;
    presentationId: string;
    totalPages: number;
    aspectRatio: number;
    title: string;
    isPublic?: boolean;
}

const BOOKMARK_COLORS = [
    { name: 'Accent', value: 'var(--accent)' },
    { name: 'Blue', value: '#3b82f6' },
    { name: 'Red', value: '#ef4444' },
    { name: 'Green', value: '#22c55e' },
    { name: 'Purple', value: '#a855f7' },
    { name: 'Orange', value: '#f97316' },
];
export interface BookmarkFolder {
    id: string;
    name: string;
    color: string;
    bookmarks: Bookmark[];
}
const ZOOMED_SCALE = 2;

export function SlideViewer({
                                presentationId, privateDeck,
                                totalPages,
                                aspectRatio,
                                title,
                                initialAccess, isPublic: initialIsPublic = false,
                            }: SlideViewerProps) {
    const { data: session } = useSession();
    const [revision,refresh]=useState(0);
    const [editing,setEditing]=useState(false);
    const isAdmin = !privateDeck && (session?.user as {role?: string} | undefined)?.role === 'admin';
    const canReorder = Boolean(privateDeck?.reorder || isAdmin);
    const [savingOrder, setSavingOrder] = useState(false);
    const [draftOrder, setDraftOrder] = useState<number[]>(() => Array.from({ length: totalPages }, (_, i) => i + 1));
    const draftOrderRef = useRef<number[]>(Array.from({ length: totalPages }, (_, i) => i + 1));
    const [dragSlideIdx, setDragSlideIdx] = useState<number | null>(null);
    const [imgVersion, setImgVersion] = useState(2);
    const flipRects = useRef<Map<string, DOMRect>>(new Map());
    const lastSwapRef = useRef<{ origN: number; time: number }>({ origN: -1, time: 0 });
    const gridListRef = useRef<HTMLDivElement>(null);
    const sideListRef = useRef<HTMLDivElement>(null);
    const [showBookmarkPills, setShowBookmarkPills] = useState(true);
    const [currentPage, setCurrentPage] = useState(1);
    const [videoOverlays, setVideoOverlays] = useState<VideoOverlay[]>([]);
    const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
    const [folders, setFolders] = useState<BookmarkFolder[]>(privateDeck?.folders||[]);
    const [openFolderIds, setOpenFolderIds] = useState<Set<string>>(new Set());
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [showGrid, setShowGrid] = useState(false);
    const [gridScale, setGridScale] = useState(150);
    const [mouseMoving, setMouseMoving] = useState(true);
    const [isPublic, setIsPublic] = useState(initialIsPublic);
    const [isSharing, setIsSharing] = useState(false);
    const [isAuthorized, setIsAuthorized] = useState(initialAccess);
    const [textBlocks, setTextBlocks] = useState<TextBlock[]>(privateDeck?.notes || []);
    const [showNotesEditor, setShowNotesEditor] = useState(false);
    const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
    const [quickBmName, setQuickBmName] = useState("");
    const [quickBmFolderId, setQuickBmFolderId] = useState("");
    const [newFolderName, setNewFolderName] = useState("");
    const [newFolderColor, setNewFolderColor] = useState(BOOKMARK_COLORS[0].value);
    const [showNewFolderForm, setShowNewFolderForm] = useState(false);

    const [authPassword, setAuthPassword] = useState("");
    const [authError, setAuthError] = useState("");
    const isCheckingAuth = false;
    const [showBookmarksEditor, setShowBookmarksEditor] = useState(false);
// Add these refs back at the top with your other refs:
    const dragFolder = useRef<number | null>(null);
    const dragOverFolder = useRef<number | null>(null);
    const dragBookmark = useRef<{ folderIdx: number; bookmarkIdx: number } | null>(null);
    const dragOverBookmark = useRef<{ folderIdx: number; bookmarkIdx: number } | null>(null);
    // Zoom state
    const zoomRef = useRef(1);
    const panRef = useRef({ x: 0, y: 0 });
    const lastTouchEnd = useRef<number>(0);
    const [zoom, setZoom] = useState(1);
    const [panX, setPanX] = useState(0);
    const [panY, setPanY] = useState(0);
    const isPanning = useRef(false);
    const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
    const slideFrameRef = useRef<HTMLDivElement>(null);

    const sidebarRef = useRef<HTMLDivElement>(null);
    const mouseTimer = useRef<NodeJS.Timeout | null>(null);
    const stageWrapRef = useRef<HTMLDivElement>(null);

    const slideUrl = (page: number) =>
        `${process.env.NEXT_PUBLIC_BASE_PATH}/media/${presentationId}/slide-${String(page).padStart(4, "0")}.webp?v=${imgVersion}`;
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const check = () => setIsMobile(window.innerWidth <= 768);
        check();
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, []);
    const resetZoom = useCallback(() => {
        setZoom(1);
        setPanX(0);
        setPanY(0);
    }, []);

    const verifyPassword = useCallback(async (password: string) => {
        try {
            const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/auth`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password })
            });
            if (res.ok) {
                setAuthPassword("");
                setIsAuthorized(true);
                return true;
            } else {
                localStorage.removeItem(`folium_auth_${presentationId}`);
                return false;
            }
        } catch (e) {
            return false;
        }
    }, [presentationId]);

    useEffect(() => {
        localStorage.removeItem("folium_auth_" + presentationId);
    }, [presentationId]);

// Add these handlers:
    const handleFolderDragEnd = () => {
        if (dragFolder.current === null || dragOverFolder.current === null) return;
        const updated = [...folders];
        const dragged = updated.splice(dragFolder.current, 1)[0];
        updated.splice(dragOverFolder.current, 0, dragged);
        dragFolder.current = null;
        dragOverFolder.current = null;
        saveFolders(updated);
    };

    const handleBookmarkDragEnd = (folderId: string) => {
        if (!dragBookmark.current || !dragOverBookmark.current) return;
        const { folderIdx: fromFolderIdx, bookmarkIdx: fromIdx } = dragBookmark.current;
        const { folderIdx: toFolderIdx, bookmarkIdx: toIdx } = dragOverBookmark.current;
        // Only reorder within same folder
        if (fromFolderIdx !== toFolderIdx) return;
        const updated = folders.map((f, fi) => {
            if (fi !== fromFolderIdx) return f;
            const bms = [...f.bookmarks];
            const dragged = bms.splice(fromIdx, 1)[0];
            bms.splice(toIdx, 0, dragged);
            return { ...f, bookmarks: bms };
        });
        dragBookmark.current = null;
        dragOverBookmark.current = null;
        saveFolders(updated);
    };
    useEffect(() => {
        if (!isAuthorized || privateDeck) return;
        const abort = new AbortController();
        fetch("/coursework/api/presentations/" + presentationId, {signal:abort.signal})
            .then(async res => {
                if (!res.ok) { setIsAuthorized(false); return; }
                const data = await res.json();
                setVideoOverlays(data.videos || []);
                setFolders(data.bookmarks || []);
                setTextBlocks(data.textBlocks || []);
            }).catch(() => { if (!abort.signal.aborted) setIsAuthorized(false); });
        return () => abort.abort();
    }, [presentationId, isAuthorized, privateDeck]);

    useEffect(() => {
        if (!isAuthorized || privateDeck) return;
        const sync = () => {
            const page = Number(window.location.hash.slice(1));
            if (Number.isInteger(page) && page >= 1 && page <= totalPages) setCurrentPage(page);
        };
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, [totalPages, isAuthorized, privateDeck]);

    useEffect(() => {
        const activeThumb = sidebarRef.current?.querySelector('.slide-thumb-btn--active');
        if (!activeThumb) return;
        if (isMobile) {
            activeThumb.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        } else {
            activeThumb.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [currentPage, isMobile]);

    const goTo = useCallback((page: number) => {
        const target = Math.max(1, Math.min(totalPages, page));
        if (!privateDeck) window.history.replaceState(null, "", "#" + target);
        setCurrentPage(target);
        resetZoom();
    }, [totalPages, resetZoom, privateDeck]);

    const next = useCallback(() => goTo(currentPage + 1), [currentPage, goTo]);
    const prev = useCallback(() => goTo(currentPage - 1), [currentPage, goTo]);

    // Ctrl/Cmd + scroll to zoom
    useEffect(() => {
        const el = slideFrameRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();

            const rect = el.getBoundingClientRect();
            // Cursor offset from centre
            const offsetFromCenterX = e.clientX - (rect.left + rect.width / 2);
            const offsetFromCenterY = e.clientY - (rect.top + rect.height / 2);

            setZoom(prevZoom => {
                const delta = e.deltaY < 0 ? 1.15 : 1 / 1.15;
                const newZoom = Math.min(8, Math.max(1, prevZoom * delta));
                const zoomDiff = newZoom - prevZoom;
                setPanX(px => px - offsetFromCenterX * zoomDiff);
                setPanY(py => py - offsetFromCenterY * zoomDiff);
                return newZoom;
            });
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, []);

    const handleSlideClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        // Ignore click events fired synthetically after a touch
        if (Date.now() - lastTouchEnd.current < 500) return;
        if (isPanning.current) return;

        const el = slideFrameRef.current;
        if (!el) return;

        if (zoom > 1) {
            resetZoom();
        } else {
            const rect = el.getBoundingClientRect();
            const offsetFromCenterX = e.clientX - (rect.left + rect.width / 2);
            const offsetFromCenterY = e.clientY - (rect.top + rect.height / 2);
            const newZoom = ZOOMED_SCALE;
            setPanX(-offsetFromCenterX * (newZoom - 1));
            setPanY(-offsetFromCenterY * (newZoom - 1));
            setZoom(newZoom);
        }
    }, [zoom, resetZoom]);

    // Pan while zoomed
    const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (zoom <= 1) return;
        isPanning.current = false;
        panStart.current = { x: e.clientX, y: e.clientY, panX, panY };
        const onMove = (e: MouseEvent) => {
            const dx = e.clientX - panStart.current.x;
            const dy = e.clientY - panStart.current.y;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) isPanning.current = true;
            setPanX(panStart.current.panX + dx);
            setPanY(panStart.current.panY + dy);
        };
        const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            // Reset isPanning flag after click handler fires
            setTimeout(() => { isPanning.current = false; }, 0);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    }, [zoom, panX, panY]);
    const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (isMobile) return; // browser handles everything on mobile
        isPanning.current = false;
        if (e.touches.length === 1) {
            panStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, panX, panY };
        }
    }, [isMobile, panX, panY]);

    const handleTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (isMobile) {
            // Just handle tap to zoom in/out, browser handles pinch natively
            lastTouchEnd.current = Date.now();
            if (!isPanning.current && e.changedTouches.length === 1 && e.touches.length === 0) {
                if (zoom > 1) {
                    resetZoom();
                } else {
                    const el = slideFrameRef.current;
                    if (!el) return;
                    const rect = el.getBoundingClientRect();
                    const offsetFromCenterX = e.changedTouches[0].clientX - (rect.left + rect.width / 2);
                    const offsetFromCenterY = e.changedTouches[0].clientY - (rect.top + rect.height / 2);
                    const newZoom = ZOOMED_SCALE;
                    setPanX(-offsetFromCenterX * (newZoom - 1));
                    setPanY(-offsetFromCenterY * (newZoom - 1));
                    setZoom(newZoom);
                }
            }
            return;
        }

        // Desktop touch end
        if (isPanning.current) {
            setPanX(panRef.current.x);
            setPanY(panRef.current.y);
        }
        if (!isPanning.current && e.changedTouches.length === 1 && e.touches.length === 0) {
            lastTouchEnd.current = Date.now();
            if (zoom > 1) {
                resetZoom();
            } else {
                const el = slideFrameRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const offsetFromCenterX = e.changedTouches[0].clientX - (rect.left + rect.width / 2);
                const offsetFromCenterY = e.changedTouches[0].clientY - (rect.top + rect.height / 2);
                const newZoom = ZOOMED_SCALE;
                setPanX(-offsetFromCenterX * (newZoom - 1));
                setPanY(-offsetFromCenterY * (newZoom - 1));
                setZoom(newZoom);
            }
        }
        setTimeout(() => { isPanning.current = false; }, 0);
    }, [isMobile, zoom, resetZoom, panX, panY]);


    // Clamp pan so you can't drag the slide fully off screen
    useEffect(() => {
        if (zoom <= 1) return;
        const frame = requestAnimationFrame(() => {
            const rect = slideFrameRef.current?.getBoundingClientRect();
            if (!rect) return;
            const maxX = rect.width * (zoom - 1) / 2;
            const maxY = rect.height * (zoom - 1) / 2;
            if (Math.abs(panX) > maxX) setPanX(Math.sign(panX) * maxX);
            if (Math.abs(panY) > maxY) setPanY(Math.sign(panY) * maxY);
        });
        return () => cancelAnimationFrame(frame);
    }, [zoom, panX, panY]);

    const toggleFullscreen = () => {
        const el = stageWrapRef.current;
        if (!document.fullscreenElement) { el?.requestFullscreen(); setIsFullscreen(true); }
        else { document.exitFullscreen(); setIsFullscreen(false); }
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!isAuthorized || editing || document.querySelector("dialog[open]")) return;
            if (
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLTextAreaElement ||
                e.target instanceof HTMLSelectElement ||
                (e.target instanceof HTMLElement && e.target.isContentEditable)
            ) return;
            if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
            else if (e.key === "f") toggleFullscreen();
            else if (e.key === "g") setShowGrid(p => !p);
            else if (e.key === "Escape") { if (showGrid) setShowGrid(false); if (zoom > 1) resetZoom(); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [editing, next, prev, showGrid, isAuthorized, zoom, resetZoom]);


    useEffect(() => {
        const onFsc = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener("fullscreenchange", onFsc);
        return () => document.removeEventListener("fullscreenchange", onFsc);
    }, []);

    useEffect(() => {
        const handleMove = () => {
            setMouseMoving(true);
            if (mouseTimer.current) clearTimeout(mouseTimer.current);
            mouseTimer.current = setTimeout(() => setMouseMoving(false), 3000);
        };
        window.addEventListener("mousemove", handleMove);
        return () => { window.removeEventListener("mousemove", handleMove); if (mouseTimer.current) clearTimeout(mouseTimer.current); };
    }, []);

    const toggleShare = async () => {
        let password = null;
        if (!isPublic) {
            password = prompt("Enter a password for this shared link:");
            if (password === null) return;
            if (password.trim().length < 8) return alert("Use at least eight characters.");
        }
        setIsSharing(true);
        try {
            const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/share`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isPublic: !isPublic, password })
            });
            if (res.ok) {
                const data = await res.json();
                setIsPublic(data.isPublic);
                if (data.isPublic) {
                    await navigator.clipboard.writeText(window.location.href);
                    alert("Presentation is now public! Password set. URL copied to clipboard.");
                } else {
                    alert("Presentation is now private.");
                }
            }
        } catch (e) { console.error(e); }
        finally { setIsSharing(false); }
    };

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setAuthError("");
        const success = await verifyPassword(authPassword);
        if (!success) setAuthError("Incorrect password");
    };

    const saveFolders = async (newFolders: BookmarkFolder[]) => {
        setFolders(newFolders);
        if(privateDeck){
          try{await privateDeck.saveFolders?.(newFolders)}
          catch{setFolders(folders);alert("Couldn’t save bookmarks. Reopen your editing link and try again.")}
          return;
        }
        await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/bookmarks`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bookmarks: newFolders })
        });
    };
    const addFolder = () => {
        const name = prompt("Folder name:");
        if (!name) return;
        const color = BOOKMARK_COLORS[folders.length % BOOKMARK_COLORS.length].value;
        saveFolders([...folders, { id: crypto.randomUUID(), name, color, bookmarks: [] }]);
    };

    const deleteFolder = (folderId: string) => saveFolders(folders.filter(f => f.id !== folderId));

    const updateFolder = (folderId: string, patch: Partial<BookmarkFolder>) =>
        saveFolders(folders.map(f => f.id === folderId ? { ...f, ...patch } : f));

    const addBookmarkToFolder = (folderId: string) => {
        const name = prompt("Bookmark name:");
        if (!name) return;
        saveFolders(folders.map(f => f.id === folderId ? {
            ...f,
            bookmarks: [...f.bookmarks, {
                id: crypto.randomUUID(),
                name,
                slide: currentPage,
                color: f.color
            }]
        } : f));
    };

    const deleteBookmarkFromFolder = (folderId: string, bookmarkId: string) =>
        saveFolders(folders.map(f => f.id === folderId ? {
            ...f, bookmarks: f.bookmarks.filter(b => b.id !== bookmarkId)
        } : f));

    const updateBookmarkInFolder = (folderId: string, bookmarkId: string, patch: Partial<Bookmark>) =>
        saveFolders(folders.map(f => f.id === folderId ? {
            ...f, bookmarks: f.bookmarks.map(b => b.id === bookmarkId ? { ...b, ...patch } : b)
        } : f));

    const toggleFolder = (folderId: string) => {
        setOpenFolderIds(prev => {
            const next = new Set(prev);
            if (next.has(folderId)) next.delete(folderId);
            else next.add(folderId);
            return next;
        });
    };
    if (isCheckingAuth) return (
        <div className="editor-loading"><div className="spinner" /><p>Verifying access…</p></div>
    );

    if (!isAuthorized && isPublic) return (
        <div className="password-gate" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: '20px', background: 'var(--bg)', padding: '0 24px' }}>
            <div style={{ textAlign: 'center' }}>
                <h1 style={{ marginBottom: '8px' }}>{title}</h1>
                <p style={{ color: 'var(--text-muted)' }}>This presentation is password protected.</p>
            </div>
            <form onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: '12px', width:'100%',maxWidth: '300px' }}>
                <input type="password" className="title-field" style={{ width: '100%' }} placeholder="Enter password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} autoFocus />
                {authError && <p style={{ color: 'var(--danger)', fontSize: '13px', textAlign: 'center' }}>{authError}</p>}
                <button type="submit" className="btn btn--accent">View Presentation</button>
            </form>
            <div style={{ textAlign: 'center', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
                <Link
                    href={`/`}
                    className="btn"
                    style={{
                        width: '100%',
                        justifyContent: 'center',
                        padding: '12px',
                        display: 'flex',
                        marginTop: '8px',
                        background: 'transparent',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                        fontSize: '14px',
                        textDecoration: 'none'
                    }}
                >
                    ← Back to Home
                </Link>
            </div>
        </div>
    );

    const captureFlipPositions = () => {
        const map = new Map<string, DOMRect>();
        for (const container of [sideListRef.current, gridListRef.current]) {
            if (!container) continue;
            for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-flip-id]"))) {
                map.set(el.dataset.flipId!, el.getBoundingClientRect());
            }
        }
        flipRects.current = map;
    };

    const runFlipAnimation = () => {
        requestAnimationFrame(() => {
            const prev = flipRects.current;
            if (!prev.size) return;
            for (const container of [sideListRef.current, gridListRef.current]) {
                if (!container) continue;
                for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-flip-id]"))) {
                    const oldRect = prev.get(el.dataset.flipId!);
                    if (!oldRect) continue;
                    const newRect = el.getBoundingClientRect();
                    const dx = oldRect.left - newRect.left;
                    const dy = oldRect.top - newRect.top;
                    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
                    el.style.transition = "none";
                    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
                    void el.offsetWidth;
                    el.style.transition = "transform 220ms cubic-bezier(0.2, 0.85, 0.25, 1)";
                    el.style.transform = "";
                }
            }
            flipRects.current = new Map();
        });
    };

    const moveSlideInDraft = (fromIdx: number, toIdx: number) => {
        if (toIdx < 0 || toIdx >= draftOrderRef.current.length || fromIdx === toIdx) return;
        captureFlipPositions();
        const next = [...draftOrderRef.current];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        draftOrderRef.current = next;
        setDraftOrder(next);
        runFlipAnimation();
    };

    const startSlideDrag = (e: React.DragEvent<HTMLDivElement>, idx: number) => {
        if (!canReorder || savingOrder) {
            e.preventDefault();
            return;
        }
        e.dataTransfer.effectAllowed = "move";
        const fresh = Array.from({ length: totalPages }, (_, i) => i + 1);
        draftOrderRef.current = fresh;
        setDraftOrder(fresh);
        lastSwapRef.current = { origN: -1, time: 0 };
        setDragSlideIdx(idx);
    };

    const handleSlideDragOver = (e: React.DragEvent<HTMLDivElement>, idx: number, targetOrigN: number) => {
        if (!canReorder || dragSlideIdx === null) return;
        e.preventDefault();
        if (dragSlideIdx === idx) return;
        const now = e.timeStamp;
        // Only block immediate ping-pong back with the exact same slide we just swapped with;
        // dragging fast across other slides swaps with zero delay.
        if (lastSwapRef.current.origN === targetOrigN && now - lastSwapRef.current.time < 220) {
            return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        const padX = rect.width * 0.16;
        const padY = rect.height * 0.16;
        if (
            e.clientX < rect.left + padX ||
            e.clientX > rect.right - padX ||
            e.clientY < rect.top + padY ||
            e.clientY > rect.bottom - padY
        ) {
            return;
        }
        lastSwapRef.current = { origN: targetOrigN, time: now };
        moveSlideInDraft(dragSlideIdx, idx);
        setDragSlideIdx(idx);
    };

    const finishSlideDrag = () => {
        if (dragSlideIdx === null) return;
        lastSwapRef.current = { origN: -1, time: 0 };
        setDragSlideIdx(null);
        const finalOrder = draftOrderRef.current;
        if (finalOrder.length === totalPages && finalOrder.some((n, i) => n !== i + 1)) {
            void saveSlideOrder(finalOrder);
        }
    };

    const gripIcon = (
        <svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true">
            <circle cx="3.5" cy="2.5" r="1.35" />
            <circle cx="8.5" cy="2.5" r="1.35" />
            <circle cx="3.5" cy="7" r="1.35" />
            <circle cx="8.5" cy="7" r="1.35" />
            <circle cx="3.5" cy="11.5" r="1.35" />
            <circle cx="8.5" cy="11.5" r="1.35" />
        </svg>
    );

    const saveSlideOrder = async (orderToSave: number[]) => {
        if (savingOrder) return;
        const unchanged = orderToSave.every((n, i) => n === i + 1);
        if (unchanged) return;
        setSavingOrder(true);
        try {
            if (privateDeck?.reorder) {
                await privateDeck.reorder(orderToSave.map(n => n - 1));
                const oldToNew = new Map<number, number>();
                orderToSave.forEach((oldSlide, newIdx) => oldToNew.set(oldSlide, newIdx + 1));
                if (folders.length > 0 && privateDeck.saveFolders) {
                    const remapped = folders.map(f => ({
                        ...f,
                        bookmarks: f.bookmarks.map(b => ({ ...b, slide: oldToNew.get(b.slide) ?? b.slide })),
                    }));
                    setFolders(remapped);
                    await privateDeck.saveFolders(remapped);
                }
                if (textBlocks.length > 0 && privateDeck.saveNotes) {
                    const remappedNotes = textBlocks.map(tb => ({
                        ...tb,
                        slideNumber: oldToNew.get(tb.slideNumber) ?? tb.slideNumber,
                    }));
                    setTextBlocks(remappedNotes);
                    await privateDeck.saveNotes(remappedNotes);
                }
                refresh(v => v + 1);
            } else if (isAdmin) {
                const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/reorder`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ order: orderToSave }),
                });
                if (!res.ok) throw new Error("Failed to save order");
                setImgVersion(v => v + 1);
                const metaRes = await fetch(`/coursework/api/presentations/${presentationId}`);
                if (metaRes.ok) {
                    const data = await metaRes.json();
                    setVideoOverlays(data.videos || []);
                    setFolders(data.bookmarks || []);
                    setTextBlocks(data.textBlocks || []);
                }
            }
            const nextCurrent = orderToSave.indexOf(currentPage) + 1;
            if (nextCurrent >= 1) setCurrentPage(nextCurrent);
            const reset = Array.from({ length: totalPages }, (_, i) => i + 1);
            draftOrderRef.current = reset;
            setDraftOrder(reset);
        } catch {
            const reset = Array.from({ length: totalPages }, (_, i) => i + 1);
            draftOrderRef.current = reset;
            setDraftOrder(reset);
            alert("Could not save slide order. Please try again.");
        } finally {
            setSavingOrder(false);
        }
    };

    const saveNotesList = async (updated: TextBlock[]) => {
        setTextBlocks(updated);
        if (privateDeck?.saveNotes) {
            await privateDeck.saveNotes(updated).catch(() => {});
            return;
        }
        if (isAdmin) {
            await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/textblocks`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(updated),
            }).catch(() => {});
        }
    };

    const addNoteOnSlide = () => {
        const note: TextBlock = {
            id: Math.random().toString(36).slice(2, 11),
            slideNumber: currentPage,
            title: "Note",
            content: "Write your note here...",
            x: 10,
            y: 12,
            width: 32,
            fontSize: 12,
            color: BOOKMARK_COLORS[textBlocks.length % BOOKMARK_COLORS.length].value,
            expandDirection: "left",
        };
        setSelectedNoteId(note.id);
        void saveNotesList([...textBlocks, note]);
    };

    const createFolderInline = (e: React.FormEvent) => {
        e.preventDefault();
        const name = newFolderName.trim();
        if (!name) return;
        const created: BookmarkFolder = { id: crypto.randomUUID(), name, color: newFolderColor, bookmarks: [] };
        void saveFolders([...folders, created]);
        setQuickBmFolderId(created.id);
        setNewFolderName("");
        setShowNewFolderForm(false);
    };

    const addQuickBookmark = (e: React.FormEvent) => {
        e.preventDefault();
        const name = quickBmName.trim() || `Slide ${currentPage}`;
        let targetId = quickBmFolderId;
        if (!targetId || !folders.some(f => f.id === targetId)) {
            if (folders.length > 0) {
                targetId = folders[0].id;
            } else {
                const general: BookmarkFolder = {
                    id: crypto.randomUUID(),
                    name: "Bookmarks",
                    color: BOOKMARK_COLORS[0].value,
                    bookmarks: [{ id: crypto.randomUUID(), name, slide: currentPage, color: BOOKMARK_COLORS[0].value }],
                };
                void saveFolders([general]);
                setQuickBmFolderId(general.id);
                setQuickBmName("");
                return;
            }
        }
        const updated = folders.map(f => f.id === targetId ? {
            ...f,
            bookmarks: [...f.bookmarks, { id: crypto.randomUUID(), name, slide: currentPage, color: f.color }],
        } : f);
        void saveFolders(updated);
        setQuickBmName("");
    };

    const updateNoteBlock = (noteId: string, patch: Partial<TextBlock>) => {
        const next = textBlocks.map((b) => (b.id === noteId ? { ...b, ...patch } : b));
        void saveNotesList(next);
    };

    const deleteNoteBlock = (noteId: string) => {
        const next = textBlocks.filter((b) => b.id !== noteId);
        void saveNotesList(next);
    };

    const isDraggingSlides = dragSlideIdx !== null || savingOrder;
    const displayedSlides = isDraggingSlides ? draftOrder : Array.from({ length: totalPages }, (_, i) => i + 1);
    const slideNotes = textBlocks.filter(b => b.slideNumber === currentPage);
    const activeNote = slideNotes.find(b => b.id === selectedNoteId) || slideNotes[0] || null;
    const activeDrawerTab = showNotesEditor ? "notes" : "bookmarks";

    return (
        <div className="editor-shell" style={{ height: isAdmin || privateDeck ? 'calc(100dvh - 64px)' : '100dvh' }}>
            <div className="editor-body viewer-body-v2">
                <aside className="editor-slides" ref={sidebarRef}>
                    <div className="editor-slides-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                        <span>{savingOrder ? "Saving…" : "Slides"}</span>
                        <div style={{ display: 'flex', gap: '4px' }}>
                            <button className="btn" onClick={() => setShowGrid(!showGrid)} title="Grid View">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect>
                                    <rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect>
                                </svg>
                            </button>
                        </div>
                    </div>
                    <div className="editor-slides-list" ref={sideListRef}>
                        {displayedSlides.map((origN, idx) => (
                            <div
                                key={origN}
                                data-flip-id={`side-${origN}`}
                                draggable={canReorder && !savingOrder}
                                onDragStart={(e) => startSlideDrag(e, idx)}
                                onDragOver={(e) => handleSlideDragOver(e, idx, origN)}
                                onDragEnd={finishSlideDrag}
                                onDrop={(e) => { if (canReorder) { e.preventDefault(); finishSlideDrag(); } }}
                                className={`slide-drag-item${dragSlideIdx === idx ? " reorder-dragging" : ""}`}
                                style={{ display: 'flex', flexDirection: 'column', gap: '3px', cursor: canReorder ? 'grab' : undefined }}
                            >
                                <button
                                    className={`slide-thumb-btn ${!isDraggingSlides && origN === currentPage ? "slide-thumb-btn--active" : ""}`}
                                    onClick={() => { if (!isDraggingSlides) goTo(origN); }}
                                    style={{ width: '100%', position: 'relative' }}
                                >
                                    <div className="slide-thumb-img" style={{ aspectRatio: aspectRatio, position: 'relative' }}>
                                        {privateDeck ? <DeckCanvas key={`${revision}-${origN}`} deck={privateDeck} page={origN} small/> : <img
                                            src={`${process.env.NEXT_PUBLIC_BASE_PATH}/media/${presentationId}/thumb-${String(origN).padStart(4, "0")}.webp?v=${imgVersion}`}
                                            alt={`Slide ${idx + 1}`} loading="lazy" decoding="async"
                                            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                                        />}
                                        {canReorder && (
                                            <span className="slide-grip-badge" title="Drag to reorder">
                                                {gripIcon}
                                            </span>
                                        )}
                                    </div>
                                    <span className="slide-thumb-num">{idx + 1}</span>
                                </button>
                            </div>
                        ))}
                    </div>
                </aside>

                <main className="editor-main">
                    {showBookmarkPills && folders.length > 0 && (
                        <div className="bookmarks-bar" style={{
                            position: 'absolute', top: '20px', left: '20px', zIndex: 100,
                            display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '80%'
                        }}>
                            {folders.map(folder => (
                                <div key={folder.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {/* Folder pill */}
                                    <button
                                        className="btn"
                                        onClick={() => toggleFolder(folder.id)}
                                        style={{
                                            background: folder.color, color: '#fff', border: 'none',
                                            fontSize: '11px', fontWeight: 'bold', padding: '4px 12px',
                                            borderRadius: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                                            display: 'flex', alignItems: 'center', gap: '6px',
                                            alignSelf: 'flex-start', transition: 'transform 0.1s, opacity 0.1s',
                                            opacity: openFolderIds.has(folder.id) ? 1 : 0.85,
                                        }}
                                        onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.95)'}
                                        onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                    >
                    <span style={{
                        display: 'inline-block',
                        transform: openFolderIds.has(folder.id) ? 'rotate(90deg)' : 'rotate(0deg)',
                        transition: 'transform 0.2s',
                        fontSize: '9px',
                    }}>▶</span>
                                        {folder.name}
                                        <span style={{ opacity: 0.7, fontSize: '10px' }}>({folder.bookmarks?.length})</span>
                                    </button>

                                    {/* Children pills */}
                                    {openFolderIds.has(folder.id) && folder.bookmarks?.length > 0 && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingLeft: '12px' }}>
                                            {folder.bookmarks?.map(b => (
                                                <button
                                                    key={b.id}
                                                    className="btn"
                                                    onClick={() => goTo(b.slide)}
                                                    style={{
                                                        background: folder.color, color: '#fff', border: 'none',
                                                        fontSize: '11px', fontWeight: 'bold', padding: '4px 12px',
                                                        borderRadius: '20px', opacity: 0.75,
                                                        boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                                                        transition: 'transform 0.1s, opacity 0.1s',
                                                    }}
                                                    onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                                                    onMouseLeave={(e) => e.currentTarget.style.opacity = '0.75'}
                                                    onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.95)'}
                                                    onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                                >
                                                    {b.name}
                                                    <span style={{ opacity: 0.6, fontSize: '9px', marginLeft: '4px' }}>p.{b.slide}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {showGrid && (
                        <div className="slide-grid-overlay" style={{ position: 'absolute', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column' }}>
                            <div className="grid-toolbar" style={{ padding: '12px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '13px', fontWeight: 'bold' }}>
                                    {savingOrder ? "Saving slide order…" : canReorder ? "All Slides · Drag to reorder" : "All Slides"}
                                </span>
                                <div style={{ flex: 1 }} />
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Scale:</span>
                                    <button className="btn" onClick={() => setGridScale(s => Math.max(80, s - 20))}>−</button>
                                    <button className="btn" onClick={() => setGridScale(s => Math.min(400, s + 20))}>+</button>
                                </div>
                                <button className="btn btn--accent" onClick={() => setShowGrid(false)}>Close Grid</button>
                            </div>
                            <div className="grid-content" ref={gridListRef} style={{ flex: 1, overflowY: 'auto', padding: '40px', display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${gridScale}px, 1fr))`, gap: '32px', alignContent: 'start' }}>
                                {displayedSlides.map((origN, idx) => (
                                    <div
                                        key={origN}
                                        data-flip-id={`grid-${origN}`}
                                        draggable={canReorder && !savingOrder}
                                        onDragStart={(e) => startSlideDrag(e, idx)}
                                        onDragOver={(e) => handleSlideDragOver(e, idx, origN)}
                                        onDragEnd={finishSlideDrag}
                                        onDrop={(e) => { if (canReorder) { e.preventDefault(); finishSlideDrag(); } }}
                                        className={`slide-drag-item${dragSlideIdx === idx ? " reorder-dragging" : ""}`}
                                        style={{ cursor: canReorder ? 'grab' : undefined }}
                                    >
                                        <button
                                            className={`slide-thumb-btn ${!isDraggingSlides && origN === currentPage ? "slide-thumb-btn--active" : ""}`}
                                            onClick={() => { if (!isDraggingSlides) { goTo(origN); setShowGrid(false); } }}
                                            style={{ width: '100%', border: 'none', background: 'none', padding: 0 }}
                                        >
                                            <div style={{ position: 'relative', width: '100%', aspectRatio: aspectRatio, overflow: 'hidden', borderRadius: '4px', border: !isDraggingSlides && origN === currentPage ? '2px solid var(--accent)' : '2px solid transparent', boxShadow: '0 4px 12px rgba(0,0,0,0.3)' }}>
                                                {privateDeck ? <DeckCanvas key={`${revision}-${origN}`} deck={privateDeck} page={origN} small/> : <img loading="lazy" decoding="async" src={`${process.env.NEXT_PUBLIC_BASE_PATH}/media/${presentationId}/thumb-${String(origN).padStart(4, "0")}.webp?v=${imgVersion}`} alt={`Slide ${idx + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover", display: 'block' }} />}
                                                {canReorder && (
                                                    <span className="slide-grip-badge slide-grip-badge--lg" title="Drag to reorder">
                                                        {gripIcon}
                                                    </span>
                                                )}
                                                <span className="thumb-num" style={{ right: '8px', bottom: '8px', position: 'absolute', color: 'white', fontSize: '10px', textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}>{idx + 1}</span>
                                            </div>
                                            <span className="slide-thumb-num" style={{ display: 'block', marginTop: '4px', textAlign: 'center', fontSize: '10px' }}>
                                                {idx + 1}
                                            </span>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="editor-stage-wrap">
                        <div className="fullscreen-container" ref={stageWrapRef}>
                            {isFullscreen && mouseMoving && (
                                <div style={{
                                    position: 'absolute', top: '16px', right: '16px', zIndex: 200,
                                    display: 'flex', gap: '8px', alignItems: 'center'
                                }}>
                                    {/* Bookmark toggle in fullscreen */}
                                    <button
                                        onClick={() => setShowBookmarkPills(p => !p)}
                                        title={showBookmarkPills ? "Hide bookmarks" : "Show bookmarks"}
                                        style={{
                                            background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)',
                                            border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px',
                                            width: '36px', height: '36px', display: 'flex', alignItems: 'center',
                                            justifyContent: 'center', color: '#fff', cursor: 'pointer'
                                        }}
                                    >
                                        {showBookmarkPills ? (
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                            </svg>
                                        ) : (
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                            </svg>
                                        )}
                                    </button>
                                    {/* Exit fullscreen */}
                                    <button
                                        onClick={toggleFullscreen}
                                        title="Exit fullscreen"
                                        style={{
                                            background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)',
                                            border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px',
                                            width: '36px', height: '36px', display: 'flex', alignItems: 'center',
                                            justifyContent: 'center', color: '#fff', cursor: 'pointer'
                                        }}
                                    >
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="4 14 10 14 10 20" />
                                            <polyline points="20 10 14 10 14 4" />
                                            <line x1="10" y1="14" x2="3" y2="21" />
                                            <line x1="21" y1="3" x2="14" y2="10" />
                                        </svg>
                                    </button>
                                </div>
                            )}

                            {/* Bookmarks bar — lives here so it's visible in fullscreen */}
                            {showBookmarkPills && folders.length > 0 && (
                                <div style={{
                                    position: 'absolute', top: '20px', left: '20px', zIndex: 100,
                                    display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '70%',
                                    pointerEvents: 'auto',
                                }}>
                                    {isMobile || !isFullscreen ? null : folders.map(folder => (
                                        <div key={folder.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            <button
                                                className="btn"
                                                onClick={() => toggleFolder(folder.id)}
                                                style={{
                                                    background: folder.color, color: '#fff', border: 'none',
                                                    fontSize: '11px', fontWeight: 'bold', padding: '4px 12px',
                                                    borderRadius: '20px', boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                                                    display: 'flex', alignItems: 'center', gap: '6px',
                                                    alignSelf: 'flex-start', transition: 'transform 0.1s, opacity 0.1s',
                                                    opacity: openFolderIds.has(folder.id) ? 1 : 0.85,
                                                }}
                                                onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.95)'}
                                                onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                            >
                        <span style={{
                            display: 'inline-block',
                            transform: openFolderIds.has(folder.id) ? 'rotate(90deg)' : 'rotate(0deg)',
                            transition: 'transform 0.2s', fontSize: '9px',
                        }}>▶</span>
                                                {folder.name}
                                                <span style={{ opacity: 0.7, fontSize: '10px' }}>({folder.bookmarks?.length})</span>
                                            </button>
                                            {openFolderIds.has(folder.id) && folder.bookmarks?.length > 0 && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingLeft: '12px' }}>
                                                    {folder.bookmarks?.map(b => (
                                                        <button
                                                            key={b.id}
                                                            className="btn"
                                                            onClick={() => goTo(b.slide)}
                                                            style={{
                                                                background: folder.color, color: '#fff', border: 'none',
                                                                fontSize: '11px', fontWeight: 'bold', padding: '4px 12px',
                                                                borderRadius: '20px', opacity: 0.75,
                                                                boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                                                                transition: 'transform 0.1s, opacity 0.1s',
                                                            }}
                                                            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                                                            onMouseLeave={(e) => e.currentTarget.style.opacity = '0.75'}
                                                            onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.95)'}
                                                            onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                                        >
                                                            {b.name}
                                                            <span style={{ opacity: 0.6, fontSize: '9px', marginLeft: '4px' }}>p.{b.slide}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Zoom hint */}
                            {zoom > 1 && (
                                <div style={{
                                    position: 'absolute', top: '8px', right: '8px', zIndex: 50,
                                    background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)',
                                    color: '#fff', fontSize: '11px', padding: '4px 10px',
                                    borderRadius: '20px', pointerEvents: 'none',
                                    display: isMobile ? 'none' : 'block',
                                }}>
                                    {Math.round(zoom * 100)}% — click to reset
                                </div>
                            )}

                            <div className="ratio-stage" style={{ "--aspect": aspectRatio } as React.CSSProperties}>
                                <div
                                    ref={slideFrameRef}
                                    className="slide-frame"
                                    onClick={handleSlideClick}
                                    onMouseDown={handleMouseDown}
                                    onTouchStart={handleTouchStart}
                                    onTouchEnd={handleTouchEnd}
                                    style={{
                                        cursor: zoom > 1 ? 'grab' : 'zoom-in',
                                        touchAction: isMobile ? 'auto' : 'none',
                                    }}
                                >
                                    <div style={{
                                        transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                                        transformOrigin: 'center center',
                                        transition: 'transform 0.2s ease',
                                        width: '100%',
                                        height: '100%',
                                    }}>
                                        {privateDeck ? <>
                                            <DeckCanvas key={currentPage+"-"+revision} deck={privateDeck} page={currentPage}/>
                                            <TextBlockLayer
                                                blocks={textBlocks}
                                                currentPage={currentPage}
                                                editable={showNotesEditor && Boolean(privateDeck?.saveNotes)}
                                                selectedId={selectedNoteId}
                                                onSelect={setSelectedNoteId}
                                                onMove={(id, x, y) => updateNoteBlock(id, { x, y })}
                                            />
                                        </> : <>
                                        <img
                                            key={currentPage}
                                            fetchPriority="high" src={slideUrl(currentPage)}
                                            srcSet={zoom === 1 ? slideUrl(currentPage) + "&preview=1 1200w, " + slideUrl(currentPage) + " 2400w" : undefined}
                                            sizes="100vw"
                                            alt={`Slide ${currentPage}`}
                                            className="slide-img-full"
                                            draggable={false}
                                            decoding="async"
                                            style={{ width: "100%", height: "auto", objectFit: "contain", display: "block", userSelect: 'none' }}
                                        />
                                        <VideoLayer overlays={videoOverlays} currentPage={currentPage} presentationId={presentationId} />
                                        <TextBlockLayer
                                            blocks={textBlocks}
                                            currentPage={currentPage}
                                            editable={showNotesEditor && isAdmin}
                                            selectedId={selectedNoteId}
                                            onSelect={setSelectedNoteId}
                                            onMove={(id, x, y) => updateNoteBlock(id, { x, y })}
                                        />

                                        </>}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="controls" style={{ background: 'var(--bg)', borderTop: '1px solid var(--border)', justifyContent: 'center', padding: '10px', flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button className="ctrl-btn" onClick={prev} disabled={currentPage === 1} title="Previous slide">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="15 18 9 12 15 6" />
                            </svg>
                        </button>

                        <div className="page-counter">
                            <input type="number" className="page-input" value={currentPage} min={1} max={totalPages}
                                   onChange={(e) => { const v = parseInt(e.target.value); if (!isNaN(v)) goTo(v); }} />
                            <span className="page-total">/ {totalPages}</span>
                        </div>

                        <button className="ctrl-btn" onClick={next} disabled={currentPage === totalPages} title="Next slide">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="9 18 15 12 9 6" />
                            </svg>
                        </button>

                        <div style={{ width: '1px', height: '20px', background: 'var(--border)', margin: '0 4px' }} />
                        <button
                            className="ctrl-btn"
                            onClick={() => setShowBookmarkPills(p => !p)}
                            title={showBookmarkPills ? "Hide bookmarks" : "Show bookmarks"}
                        >
                            {showBookmarkPills ? (
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                </svg>
                            ) : (
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                </svg>
                            )}
                        </button>
                        {
                            isMobile ? null : <button className="ctrl-btn" onClick={toggleFullscreen} title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
                                {isFullscreen ? (
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="4 14 10 14 10 20" />
                                        <polyline points="20 10 14 10 14 4" />
                                        <line x1="10" y1="14" x2="3" y2="21" />
                                        <line x1="21" y1="3" x2="14" y2="10" />
                                    </svg>
                                ) : (
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="15 3 21 3 21 9" />
                                        <polyline points="9 21 3 21 3 15" />
                                        <line x1="21" y1="3" x2="14" y2="10" />
                                        <line x1="3" y1="21" x2="10" y2="14" />
                                    </svg>
                                )}
                            </button>
                        }


                        {/* Grid button — only visible on mobile, lives here next to fullscreen */}
                        {isMobile && (
                            <button className="ctrl-btn" onClick={() => setShowGrid(!showGrid)} title="Grid View">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="7" height="7"></rect>
                                    <rect x="14" y="3" width="7" height="7"></rect>
                                    <rect x="14" y="14" width="7" height="7"></rect>
                                    <rect x="3" y="14" width="7" height="7"></rect>
                                </svg>
                            </button>
                        )}

                        {privateDeck?.edit && <button id="edit" className="btn btn--accent" disabled={editing} onClick={async()=>{
                            const canvas=document.querySelector<HTMLCanvasElement>("#deck-page");
                            if(!canvas?.dataset.ready)return;
                            setEditing(true);
                            try{
                              if(document.fullscreenElement)await document.exitFullscreen();
                              if(await privateDeck.edit?.(currentPage-1,canvas))refresh(v=>v+1);
                            }catch{alert("Couldn’t open this slide for editing. Reopen your editing link.")}
                            finally{setEditing(false)}
                        }}>Edit slide</button>}
                        {(isAdmin || privateDeck?.saveFolders) && (
                            <>
                                <div style={{ width: '1px', height: '20px', background: 'var(--border)', margin: '0 4px' }} />
                                <button className={`ctrl-btn ${showBookmarksEditor ? 'btn--accent' : ''}`} onClick={() => { setShowBookmarksEditor(!showBookmarksEditor); setShowNotesEditor(false); }} title="Bookmarks" style={{ width: 'auto', padding: '0 10px', fontSize: '11px', gap: '6px', display: 'flex', alignItems: 'center' }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill={showBookmarksEditor ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                    </svg>
                                    Bookmarks
                                </button>
                                {(isAdmin || privateDeck?.saveNotes) && (
                                    <button className={`ctrl-btn ${showNotesEditor ? 'btn--accent' : ''}`} onClick={() => { setShowNotesEditor(!showNotesEditor); setShowBookmarksEditor(false); }} title="Slide notes" style={{ width: 'auto', padding: '0 10px', fontSize: '11px', gap: '6px', display: 'flex', alignItems: 'center' }}>
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                            <polyline points="14 2 14 8 20 8" />
                                            <line x1="16" y1="13" x2="8" y2="13" />
                                            <line x1="16" y1="17" x2="8" y2="17" />
                                        </svg>
                                        Notes
                                    </button>
                                )}
                                {isAdmin && <><button className={`ctrl-btn ${isPublic ? 'btn--accent' : ''}`} onClick={toggleShare} disabled={isSharing} title="Share" style={{ width: 'auto', padding: '0 10px', fontSize: '11px', gap: '6px', display: 'flex', alignItems: 'center' }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                                    </svg>
                                    {isSharing ? "..." : (isPublic ? "Shared" : "Share")}
                                </button>
                                <Link href={`/edit/${presentationId}?page=${currentPage}`} className="ctrl-btn" style={{ width: 'auto', padding: '0 10px', fontSize: '11px', gap: '6px', display: 'flex', alignItems: 'center' }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                    </svg>
                                    Edit slide
                                </Link></>}
                            </>
                        )}
                    </div>

                    {(isAdmin || privateDeck?.saveFolders || privateDeck?.saveNotes) && (showBookmarksEditor || showNotesEditor) && (
                            <aside className="viewer-drawer" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
                                <div className="vd-header">
                                    <div className="vd-tabs">
                                        {(isAdmin || privateDeck?.saveFolders) && (
                                            <button
                                                type="button"
                                                className={`vd-tab ${activeDrawerTab === "bookmarks" ? "is-active" : ""}`}
                                                onClick={() => { setShowBookmarksEditor(true); setShowNotesEditor(false); }}
                                            >
                                                Bookmarks
                                            </button>
                                        )}
                                        {(isAdmin || privateDeck?.saveNotes) && (
                                            <button
                                                type="button"
                                                className={`vd-tab ${activeDrawerTab === "notes" ? "is-active" : ""}`}
                                                onClick={() => { setShowNotesEditor(true); setShowBookmarksEditor(false); }}
                                            >
                                                Notes {slideNotes.length > 0 && <span className="vd-badge">{slideNotes.length}</span>}
                                            </button>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        className="vd-close"
                                        aria-label="Close panel"
                                        onClick={() => { setShowBookmarksEditor(false); setShowNotesEditor(false); }}
                                    >
                                        ×
                                    </button>
                                </div>

                                {activeDrawerTab === "bookmarks" ? (
                                    <div className="vd-body">
                                        <form className="vd-quick-add" onSubmit={addQuickBookmark}>
                                            <div className="vd-quick-row">
                                                <span className="vd-slide-chip">Slide {currentPage}</span>
                                                <input
                                                    type="text"
                                                    className="vd-input"
                                                    placeholder="Bookmark name..."
                                                    value={quickBmName}
                                                    onChange={e => setQuickBmName(e.target.value)}
                                                />
                                            </div>
                                            <div className="vd-quick-row">
                                                {folders.length > 0 && (
                                                    <select
                                                        className="vd-select"
                                                        value={quickBmFolderId || folders[0]?.id || ""}
                                                        onChange={e => setQuickBmFolderId(e.target.value)}
                                                    >
                                                        {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                                                    </select>
                                                )}
                                                <button type="submit" className="btn btn--accent vd-submit">
                                                    + Add bookmark
                                                </button>
                                            </div>
                                        </form>

                                        <div className="vd-section-bar">
                                            <span>Folders ({folders.length})</span>
                                            <button
                                                type="button"
                                                className="vd-text-btn"
                                                onClick={() => setShowNewFolderForm(v => !v)}
                                            >
                                                {showNewFolderForm ? "Cancel" : "+ New folder"}
                                            </button>
                                        </div>

                                        {showNewFolderForm && (
                                            <form className="vd-new-folder" onSubmit={createFolderInline}>
                                                <input
                                                    type="text"
                                                    className="vd-input"
                                                    placeholder="Folder name (e.g. Research)"
                                                    value={newFolderName}
                                                    onChange={e => setNewFolderName(e.target.value)}
                                                    autoFocus
                                                    required
                                                />
                                                <div className="vd-swatches-row">
                                                    <div className="vd-swatches">
                                                        {BOOKMARK_COLORS.map(c => (
                                                            <button
                                                                key={c.value}
                                                                type="button"
                                                                className={`vd-swatch ${newFolderColor === c.value ? "is-active" : ""}`}
                                                                style={{ background: c.value }}
                                                                title={c.name}
                                                                onClick={() => setNewFolderColor(c.value)}
                                                            />
                                                        ))}
                                                    </div>
                                                    <button type="submit" className="btn btn--accent" style={{ padding: "4px 10px", fontSize: "11px" }}>
                                                        Create
                                                    </button>
                                                </div>
                                            </form>
                                        )}

                                        <div className="vd-list">
                                            {folders.map((folder, folderIdx) => (
                                                <div
                                                    key={folder.id}
                                                    className="vd-folder"
                                                    draggable
                                                    onDragStart={() => { dragFolder.current = folderIdx; }}
                                                    onDragEnter={() => { dragOverFolder.current = folderIdx; }}
                                                    onDragEnd={handleFolderDragEnd}
                                                    onDragOver={e => e.preventDefault()}
                                                >
                                                    <div className="vd-folder-head">
                                                        <span className="vd-drag" title="Drag folder to reorder">⋮⋮</span>
                                                        <span className="vd-dot" style={{ background: folder.color }} />
                                                        <input
                                                            type="text"
                                                            className="vd-inline-title"
                                                            value={folder.name}
                                                            onChange={e => updateFolder(folder.id, { name: e.target.value })}
                                                        />
                                                        <button
                                                            type="button"
                                                            className="vd-icon-btn"
                                                            title={`Add Slide ${currentPage} to ${folder.name}`}
                                                            onClick={() => {
                                                                const updated = folders.map(f => f.id === folder.id ? {
                                                                    ...f,
                                                                    bookmarks: [...f.bookmarks, { id: crypto.randomUUID(), name: `Slide ${currentPage}`, slide: currentPage, color: f.color }],
                                                                } : f);
                                                                void saveFolders(updated);
                                                            }}
                                                        >
                                                            +
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="vd-icon-btn vd-icon-btn--danger"
                                                            title="Delete folder"
                                                            onClick={() => deleteFolder(folder.id)}
                                                        >
                                                            ×
                                                        </button>
                                                    </div>

                                                    <div className="vd-folder-colors">
                                                        {BOOKMARK_COLORS.map(c => (
                                                            <button
                                                                key={c.value}
                                                                type="button"
                                                                className={`vd-swatch vd-swatch--sm ${folder.color === c.value ? "is-active" : ""}`}
                                                                style={{ background: c.value }}
                                                                title={c.name}
                                                                onClick={() => updateFolder(folder.id, { color: c.value })}
                                                            />
                                                        ))}
                                                    </div>

                                                    {folder.bookmarks.length > 0 ? (
                                                        <div className="vd-bm-list">
                                                            {folder.bookmarks.map((b, bookmarkIdx) => (
                                                                <div
                                                                    key={b.id}
                                                                    className="vd-bm-row"
                                                                    draggable
                                                                    onDragStart={e => { e.stopPropagation(); dragBookmark.current = { folderIdx, bookmarkIdx }; }}
                                                                    onDragEnter={e => { e.stopPropagation(); dragOverBookmark.current = { folderIdx, bookmarkIdx }; }}
                                                                    onDragEnd={e => { e.stopPropagation(); handleBookmarkDragEnd(folder.id); }}
                                                                    onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
                                                                >
                                                                    <span className="vd-drag">⋮⋮</span>
                                                                    <input
                                                                        type="text"
                                                                        className="vd-bm-input"
                                                                        value={b.name}
                                                                        onChange={e => updateBookmarkInFolder(folder.id, b.id, { name: e.target.value })}
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        className="vd-page-pill"
                                                                        title={`Jump to slide ${b.slide}`}
                                                                        onClick={() => goTo(b.slide)}
                                                                    >
                                                                        p.{b.slide}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="vd-icon-btn vd-icon-btn--danger"
                                                                        onClick={() => deleteBookmarkFromFolder(folder.id, b.id)}
                                                                    >
                                                                        ×
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="vd-empty-inline">Empty folder — click + to bookmark slide {currentPage}.</p>
                                                    )}
                                                </div>
                                            ))}
                                            {folders.length === 0 && (
                                                <p className="vd-empty">No bookmark folders yet. Add a bookmark above or create a folder.</p>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="vd-body">
                                        <div className="vd-section-bar">
                                            <span>Slide {currentPage} notes</span>
                                            <button type="button" className="btn btn--accent" style={{ padding: "4px 10px", fontSize: "11px" }} onClick={addNoteOnSlide}>
                                                + Add note
                                            </button>
                                        </div>
                                        <p className="vd-hint">Drag any note directly on the slide to move it.</p>

                                        {slideNotes.length > 0 ? (
                                            <>
                                                <div className="vd-note-pills">
                                                    {slideNotes.map(n => (
                                                        <button
                                                            key={n.id}
                                                            type="button"
                                                            className={`vd-note-chip ${activeNote?.id === n.id ? "is-active" : ""}`}
                                                            onClick={() => setSelectedNoteId(n.id)}
                                                        >
                                                            <span className="vd-dot" style={{ background: n.color }} />
                                                            <span>{n.title || "Note"}</span>
                                                        </button>
                                                    ))}
                                                </div>

                                                {activeNote && (
                                                    <div className="vd-note-editor">
                                                        <label className="vd-label">
                                                            <span>Title</span>
                                                            <input
                                                                type="text"
                                                                className="vd-input"
                                                                value={activeNote.title}
                                                                onChange={e => updateNoteBlock(activeNote.id, { title: e.target.value })}
                                                                placeholder="Note title"
                                                            />
                                                        </label>

                                                        <label className="vd-label">
                                                            <span>Note text</span>
                                                            <textarea
                                                                className="vd-textarea"
                                                                rows={5}
                                                                value={activeNote.content}
                                                                onChange={e => updateNoteBlock(activeNote.id, { content: e.target.value })}
                                                                placeholder="Write your note..."
                                                            />
                                                        </label>

                                                        <div className="vd-label">
                                                            <span>Color</span>
                                                            <div className="vd-swatches">
                                                                {BOOKMARK_COLORS.map(c => (
                                                                    <button
                                                                        key={c.value}
                                                                        type="button"
                                                                        className={`vd-swatch ${activeNote.color === c.value ? "is-active" : ""}`}
                                                                        style={{ background: c.value }}
                                                                        title={c.name}
                                                                        onClick={() => updateNoteBlock(activeNote.id, { color: c.value })}
                                                                    />
                                                                ))}
                                                            </div>
                                                        </div>

                                                        <label className="vd-label">
                                                            <span>Width ({Math.round(activeNote.width)}%)</span>
                                                            <input
                                                                type="range"
                                                                min={15}
                                                                max={70}
                                                                value={Math.round(activeNote.width)}
                                                                onChange={e => updateNoteBlock(activeNote.id, { width: Number(e.target.value) })}
                                                            />
                                                        </label>

                                                        <label className="vd-label">
                                                            <span>Font size ({Math.round(activeNote.fontSize)}px)</span>
                                                            <input
                                                                type="range"
                                                                min={9}
                                                                max={24}
                                                                value={Math.round(activeNote.fontSize)}
                                                                onChange={e => updateNoteBlock(activeNote.id, { fontSize: Number(e.target.value) })}
                                                            />
                                                        </label>

                                                        <div className="vd-label">
                                                            <span>Expand direction</span>
                                                            <div className="vd-seg">
                                                                <button
                                                                    type="button"
                                                                    className={activeNote.expandDirection !== "right" ? "is-active" : ""}
                                                                    onClick={() => updateNoteBlock(activeNote.id, { expandDirection: "left" })}
                                                                >
                                                                    Left → Right
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className={activeNote.expandDirection === "right" ? "is-active" : ""}
                                                                    onClick={() => updateNoteBlock(activeNote.id, { expandDirection: "right" })}
                                                                >
                                                                    Right → Left
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <button
                                                            type="button"
                                                            className="btn btn--danger-subtle"
                                                            style={{ width: "100%", justifyContent: "center", marginTop: "4px" }}
                                                            onClick={() => {
                                                                deleteNoteBlock(activeNote.id);
                                                                setSelectedNoteId(null);
                                                            }}
                                                        >
                                                            Delete note
                                                        </button>
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <p className="vd-empty">No notes on slide {currentPage} yet. Click + Add note to drop one on the slide.</p>
                                        )}
                                    </div>
                                )}
                            </aside>
                    )}
                </main>
            </div>
        </div>
    );
}