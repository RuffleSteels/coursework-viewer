"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {Deck} from "./PrivateDeck";
import { MovePosition, moved } from "./MovePosition";
import { useDraftSave } from "./useDraftSave";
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
    { name: 'Gold', value: 'var(--accent)' },
    { name: 'Cobalt', value: '#5b8fd9' },
    { name: 'Terracotta', value: '#d96b5c' },
    { name: 'Sage', value: '#5eb384' },
    { name: 'Plum', value: '#a97dd8' },
    { name: 'Ochre', value: '#d9904c' },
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
    const [folders, setFolders] = useState<BookmarkFolder[]>(privateDeck?.folders||[]);
    const [openFolderIds, setOpenFolderIds] = useState<Set<string>>(new Set());
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
    const inFullscreen = isFullscreen || pseudoFullscreen;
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
    const [expandedDrawerFolders, setExpandedDrawerFolders] = useState<Set<string>>(new Set());
    const [editingFolderId, setEditingFolderId] = useState<string | null>(null);

    const [authPassword, setAuthPassword] = useState("");
    const [authError, setAuthError] = useState("");
    const isCheckingAuth = false;
    const [showBookmarksEditor, setShowBookmarksEditor] = useState(false);
    const dragFolder = useRef<number | null>(null);
    const dragBookmark = useRef<{ folderIdx: number; bookmarkIdx: number } | null>(null);
    // Zoom state
    const panRef = useRef({ x: 0, y: 0 });
    const lastTouchEnd = useRef<number>(0);
    const [zoom, setZoom] = useState(1);
    const [panX, setPanX] = useState(0);
    const [panY, setPanY] = useState(0);
    const [panning, setPanning] = useState(false);
    const isPanning = useRef(false);
    const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
    const mobileSwipeStart = useRef<{ x: number; y: number } | null>(null);
    const hadMultiTouch = useRef(false);
    const slideFrameRef = useRef<HTMLDivElement>(null);

    const sidebarRef = useRef<HTMLDivElement>(null);
    const mouseTimer = useRef<NodeJS.Timeout | null>(null);
    const stageWrapRef = useRef<HTMLDivElement>(null);

    const slideUrl = (page: number) =>
        `${process.env.NEXT_PUBLIC_BASE_PATH}/media/${presentationId}/slide-${String(page).padStart(4, "0")}.webp?v=${imgVersion}`;
    const [isMobile, setIsMobile] = useState(false);
    const [isCoarsePointer, setIsCoarsePointer] = useState(false);
    const [isPortrait, setIsPortrait] = useState(false);
    const [rotateHintDismissed, setRotateHintDismissed] = useState(false);
    const isTouchMobile = isMobile || isCoarsePointer;
    const isMobileFullscreen = inFullscreen && isTouchMobile;

    useEffect(() => {
        const mq = window.matchMedia('(max-width: 768px)');
        const coarseMq = window.matchMedia('(pointer: coarse)');
        const orientMq = window.matchMedia('(orientation: portrait)');
        const update = () => {
            setIsMobile(mq.matches);
            setIsCoarsePointer(coarseMq.matches);
            setIsPortrait(orientMq.matches);
        };
        update();
        mq.addEventListener('change', update);
        coarseMq.addEventListener('change', update);
        orientMq.addEventListener('change', update);
        return () => {
            mq.removeEventListener('change', update);
            coarseMq.removeEventListener('change', update);
            orientMq.removeEventListener('change', update);
        };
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
        } catch {
            return false;
        }
    }, [presentationId]);

    useEffect(() => {
        localStorage.removeItem("folium_auth_" + presentationId);
    }, [presentationId]);

    useEffect(() => {
        if (!isAuthorized || privateDeck) return;
        const abort = new AbortController();
        fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/presentations/` + presentationId, {signal:abort.signal})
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
        // Ignore clicks originating from note pills/dialogs or synthetic post-touch clicks
        if ((e.target as Element)?.closest?.('.slide-note-pill, [data-note-dialog]')) return;
        if (Date.now() - lastTouchEnd.current < 500) return;
        if (isMobileFullscreen) return;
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
    }, [zoom, resetZoom, isMobileFullscreen]);

    // Pan while zoomed
    const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (zoom <= 1) return;
        isPanning.current = false;
        panStart.current = { x: e.clientX, y: e.clientY, panX, panY };
        const onMove = (e: MouseEvent) => {
            const dx = e.clientX - panStart.current.x;
            const dy = e.clientY - panStart.current.y;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                if (!isPanning.current) {
                    isPanning.current = true;
                    setPanning(true);
                }
            }
            setPanX(panStart.current.panX + dx);
            setPanY(panStart.current.panY + dy);
        };
        const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            setPanning(false);
            // Reset isPanning flag after click handler fires
            setTimeout(() => { isPanning.current = false; }, 0);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    }, [zoom, panX, panY]);
    const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (isMobileFullscreen) return; // Handled on fullscreen-container (covers full screen + letterbox)
        if (isTouchMobile) {
            if (e.touches.length > 1) {
                hadMultiTouch.current = true;
                mobileSwipeStart.current = null;
            } else if (e.touches.length === 1 && !hadMultiTouch.current) {
                mobileSwipeStart.current = zoom <= 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
            }
            return;
        }
        isPanning.current = false;
        if (e.touches.length === 1) {
            panStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, panX, panY };
        }
    }, [isMobileFullscreen, isTouchMobile, zoom, panX, panY]);

    const handleTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (isMobileFullscreen) return; // Handled on fullscreen-container (tap-to-zoom disabled in mobile fullscreen)
        if ((e.target as Element)?.closest?.('.slide-note-pill, [data-note-dialog]')) return;
        if (isTouchMobile) {
            lastTouchEnd.current = Date.now();
            if (hadMultiTouch.current) {
                if (e.touches.length === 0) hadMultiTouch.current = false;
                mobileSwipeStart.current = null;
                return;
            }
            if (e.changedTouches.length === 1 && e.touches.length === 0) {
                const start = mobileSwipeStart.current;
                mobileSwipeStart.current = null;
                // Don't trigger swipe or tap-to-zoom while natively pinch-zoomed
                if ((window.visualViewport?.scale ?? 1) > 1.05) return;
                if (start && zoom <= 1) {
                    const dx = e.changedTouches[0].clientX - start.x;
                    const dy = e.changedTouches[0].clientY - start.y;
                    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                        if (dx < 0) next();
                        else prev();
                        return;
                    }
                    // Ignore vertical scroll / micro-drag
                    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
                }
                if (!isPanning.current) {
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
    }, [isMobileFullscreen, isTouchMobile, zoom, resetZoom, next, prev]);

    const handleFsTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (!isMobileFullscreen) return;
        if ((e.target as Element)?.closest?.('.slide-note-pill, [data-note-dialog], .fs-actions, .fs-bookmarks-bar, .rotate-hint, button, a, input, video')) {
            mobileSwipeStart.current = null;
            return;
        }
        if (e.touches.length > 1) {
            hadMultiTouch.current = true;
            mobileSwipeStart.current = null;
        } else if (e.touches.length === 1 && !hadMultiTouch.current) {
            mobileSwipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
    }, [isMobileFullscreen]);

    const handleFsTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        if (!isMobileFullscreen) return;
        if (hadMultiTouch.current) {
            lastTouchEnd.current = Date.now();
            if (e.touches.length === 0) hadMultiTouch.current = false;
            mobileSwipeStart.current = null;
            return;
        }
        const start = mobileSwipeStart.current;
        mobileSwipeStart.current = null;
        if (!start) return;
        if ((e.target as Element)?.closest?.('.slide-note-pill, [data-note-dialog], .fs-actions, .fs-bookmarks-bar, .rotate-hint, button, a, input, video')) return;
        if (e.changedTouches.length !== 1 || e.touches.length !== 0) return;

        lastTouchEnd.current = Date.now();
        if ((window.visualViewport?.scale ?? 1) > 1.05) return;
        const touch = e.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;

        // Horizontal swipe anywhere on screen -> next / prev slide
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            if (dx < 0) next();
            else prev();
            return;
        }

        // Clean tap in extreme left (<= 16%) or extreme right (>= 84%) -> prev / next slide
        if (Math.abs(dx) < 16 && Math.abs(dy) < 16) {
            const w = window.innerWidth || 1;
            const ratio = touch.clientX / w;
            if (ratio <= 0.16) prev();
            else if (ratio >= 0.84) next();
        }
    }, [isMobileFullscreen, next, prev]);

    const handleFsClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (!isMobileFullscreen) return;
        if (Date.now() - lastTouchEnd.current < 500) return;
        if ((e.target as Element)?.closest?.('.slide-note-pill, [data-note-dialog], .fs-actions, .fs-bookmarks-bar, .rotate-hint, button, a, input, video')) return;
        const w = window.innerWidth || 1;
        const ratio = e.clientX / w;
        if (ratio <= 0.16) prev();
        else if (ratio >= 0.84) next();
    }, [isMobileFullscreen, next, prev]);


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

    const drawerOpen = showBookmarksEditor || showNotesEditor;
    const drawerRef = useRef<HTMLElement>(null);
    const gridTrigger = useRef<HTMLButtonElement | null>(null);
    const gridClose = useRef<HTMLButtonElement>(null);
    const fullscreenTrigger = useRef<HTMLButtonElement>(null);
    const [viewerError, setViewerError] = useState("");
    const [announcement, announce] = useState("");
    const toggleFullscreen = useCallback(async () => {
        if (pseudoFullscreen) {
            setPseudoFullscreen(false);
            return;
        }
        const el = stageWrapRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
        if (document.fullscreenElement) {
            const orient = screen.orientation as ScreenOrientation & { unlock?: () => void };
            orient?.unlock?.();
            await document.exitFullscreen().catch(() => {});
            return;
        }
        // Try native Fullscreen API first; on iPhone Safari (where div.requestFullscreen is unsupported),
        // seamlessly fall back to full-viewport pseudo-fullscreen mode!
        if (el?.requestFullscreen || el?.webkitRequestFullscreen) {
            try {
                if (el.requestFullscreen) await el.requestFullscreen();
                else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
                const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
                orient?.lock?.("landscape").catch(() => {});
                return;
            } catch {
                // Fall through to pseudo-fullscreen
            }
        }
        setShowGrid(false);
        setShowBookmarksEditor(false);
        setShowNotesEditor(false);
        resetZoom();
        setPseudoFullscreen(true);
        setMouseMoving(true);
    }, [pseudoFullscreen, resetZoom]);

    useEffect(() => {
        document.body.classList.toggle("is-pseudo-fullscreen", pseudoFullscreen);
        return () => {
            document.body.classList.remove("is-pseudo-fullscreen");
        };
    }, [pseudoFullscreen]);

    useEffect(() => {
        if (!drawerOpen) return;
        const previous = document.activeElement;
        drawerRef.current?.querySelector<HTMLButtonElement>(".vd-tab.is-active")?.focus();
        return () => { if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
    }, [drawerOpen]);

    useEffect(() => {
        if (!showGrid) return;
        const previous = gridTrigger.current ?? document.activeElement;
        gridTrigger.current = null;
        gridClose.current?.focus();
        return () => { if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
    }, [showGrid]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!isAuthorized || editing || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey ||
                e.altKey || e.shiftKey || document.querySelector("dialog[open]")) return;
            if (e.key === "Escape") {
                if (pseudoFullscreen) setPseudoFullscreen(false);
                else if (showGrid) setShowGrid(false);
                else if (drawerOpen) { setShowBookmarksEditor(false); setShowNotesEditor(false); }
                else if (zoom > 1) resetZoom();
                return;
            }
            const target = e.target instanceof HTMLElement ? e.target : null;
            const inTextInput = Boolean(target && (target.isContentEditable || target.closest("input,textarea,select")));
            if (inTextInput) return;
            const onInteractiveControl = Boolean(target && target.closest("button,a,summary,[role=button]"));
            if (e.key === "g" && !onInteractiveControl && !document.fullscreenElement) setShowGrid(p => !p);
            else if (showGrid) return;
            else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
            else if (e.key === " " && !onInteractiveControl) { e.preventDefault(); next(); }
            else if (e.key === "f" && !onInteractiveControl) void toggleFullscreen();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [editing, next, prev, showGrid, drawerOpen, isAuthorized, zoom, resetZoom, toggleFullscreen, pseudoFullscreen]);

    useEffect(() => {
        const reveal = () => {
            setMouseMoving(true);
            if (mouseTimer.current) clearTimeout(mouseTimer.current);
            mouseTimer.current = setTimeout(() => setMouseMoving(false), 3000);
        };
        const change = () => {
            const active = document.fullscreenElement === stageWrapRef.current && !!document.fullscreenElement;
            setIsFullscreen(active);
            if (active) reveal();
            else fullscreenTrigger.current?.focus();
        };
        document.addEventListener("fullscreenchange", change);
        window.addEventListener("mousemove", reveal);
        window.addEventListener("keydown", reveal);
        window.addEventListener("touchstart", reveal, { passive: true });
        return () => {
            document.removeEventListener("fullscreenchange", change);
            window.removeEventListener("mousemove", reveal);
            window.removeEventListener("keydown", reveal);
            window.removeEventListener("touchstart", reveal);
            if (mouseTimer.current) clearTimeout(mouseTimer.current);
        };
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

    const notesDraft = useDraftSave("Notes");
    const folderDraft = useDraftSave("Bookmarks");

    async function saveMetadata(path: string, payload: object) {
        const response = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH}/api/presentations/${presentationId}/${path}`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(20000), body: JSON.stringify(payload),
        });
        if (!response.ok) throw Error("Save failed");
    }

    function saveFolders(updated: BookmarkFolder[]) {
        const write = privateDeck?.saveFolders;
        if (!write && !isAdmin) return;
        setFolders(updated);
        folderDraft.schedule(updated, () => write ? write(updated) : saveMetadata("bookmarks", { bookmarks: updated }));
    }

    function saveNotesList(updated: TextBlock[]) {
        const write = privateDeck?.saveNotes;
        if (!write && !isAdmin) return;
        setTextBlocks(updated);
        notesDraft.schedule(updated, () => write ? write(updated) : saveMetadata("textblocks", { textBlocks: updated }));
    }

    const deleteFolder = (folderId: string) => saveFolders(folders.filter(f => f.id !== folderId));

    const updateFolder = (folderId: string, patch: Partial<BookmarkFolder>) =>
        saveFolders(folders.map(f => f.id === folderId ? { ...f, ...patch } : f));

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
        setViewerError("");
        const unchanged = orderToSave.every((n, i) => n === i + 1);
        if (unchanged) return;
        setSavingOrder(true);
        try {
            if (notesDraft.failed || folderDraft.failed || !await notesDraft.flush() || !await folderDraft.flush()) {
                draftOrderRef.current = Array.from({length: totalPages}, (_, i) => i + 1);
                setDraftOrder(draftOrderRef.current);
                setShowGrid(false);
                return;
            }
            if (privateDeck?.reorder) {
                await privateDeck.reorder(orderToSave.map(n => n - 1));
                const oldToNew = new Map<number, number>();
                orderToSave.forEach((oldSlide, newIdx) => oldToNew.set(oldSlide, newIdx + 1));
                if (folders.length > 0 && privateDeck.saveFolders) {
                    const remapped = folders.map(f => ({
                        ...f,
                        bookmarks: f.bookmarks.map(b => ({ ...b, slide: oldToNew.get(b.slide) ?? b.slide })),
                    }));
                    saveFolders(remapped);
                    void folderDraft.flush();
                }
                if (textBlocks.length > 0 && privateDeck.saveNotes) {
                    const remappedNotes = textBlocks.map(tb => ({
                        ...tb,
                        slideNumber: oldToNew.get(tb.slideNumber) ?? tb.slideNumber,
                    }));
                    saveNotesList(remappedNotes);
                    void notesDraft.flush();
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
                const metaRes = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/presentations/${presentationId}`);
                if (metaRes.ok) {
                    const data = await metaRes.json();
                    setVideoOverlays(data.videos || []);
                    setFolders(data.bookmarks || []);
                    setTextBlocks(data.textBlocks || []);
                }
            }
            const movedTo = orderToSave.indexOf(currentPage) + 1;
            announce(`Slide order saved. Current slide is now ${movedTo} of ${totalPages}.`);
            if (movedTo >= 1) setCurrentPage(movedTo);
            const reset = Array.from({ length: totalPages }, (_, i) => i + 1);
            draftOrderRef.current = reset;
            setDraftOrder(reset);
        } catch {
            const reset = Array.from({ length: totalPages }, (_, i) => i + 1);
            draftOrderRef.current = reset;
            setDraftOrder(reset);
            setViewerError("Couldn’t confirm the slide order. Check your connection and reopen the presentation.");
            setShowGrid(false);
        } finally {
            setSavingOrder(false);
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
            <span role="status" className="viewer-announcement">{announcement}</span>
            {viewerError && <div className="draft-error"><span role="alert">{viewerError}</span>
                <button className="btn" onClick={() => setViewerError("")}>Dismiss</button></div>}
            {notesDraft.notice}
            {folderDraft.notice}
            <div className={`editor-body viewer-body-v2${showGrid ? " is-grid-open" : ""}`}>
                <aside className="editor-slides" ref={sidebarRef}>
                    <div className="editor-slides-label">
                        <span className="editor-slides-title">{savingOrder ? "Saving…" : "Slides"}</span>
                        <button
                            type="button"
                            className="slides-grid-btn"
                            aria-expanded={showGrid}
                            aria-label="All slides grid view"
                            title="Grid view (G)"
                            onClick={event => { gridTrigger.current = event.currentTarget; setShowGrid(!showGrid); }}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                                <rect x="14" y="14" width="7" height="7" rx="1.5" />
                                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                            </svg>
                        </button>
                    </div>
                    <div className="editor-slides-list" ref={sideListRef}>
                        {displayedSlides.map((origN, idx) => (
                            <div
                                key={origN}
                                data-flip-id={`side-${origN}`}
                                draggable={canReorder && !savingOrder}
                                onDragStart={(e) => startSlideDrag(e, idx)}
                                onDragOver={(e) => handleSlideDragOver(e, idx, origN)}
                                onDragEnd={() => setDragSlideIdx(null)}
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
                    {showBookmarkPills && folders.length > 0 && !showGrid && (
                        <div className="bookmarks-bar" aria-label="Bookmark folders">
                            <div className="bookmarks-folders-row">
                                {folders.map(folder => (
                                    <button
                                        key={folder.id}
                                        className={`btn bookmarks-pill${openFolderIds.has(folder.id) ? " is-open" : ""}`}
                                        aria-expanded={openFolderIds.has(folder.id)}
                                        onClick={() => toggleFolder(folder.id)}
                                        style={{
                                            background: `color-mix(in srgb, ${folder.color} 28%, #181714)`,
                                            opacity: openFolderIds.has(folder.id) ? 1 : 0.88,
                                        }}
                                    >
                                        <span style={{
                                            display: 'inline-block',
                                            transform: openFolderIds.has(folder.id) ? 'rotate(90deg)' : 'rotate(0deg)',
                                            transition: 'transform 0.16s ease',
                                            fontSize: '9px',
                                        }}>▶</span>
                                        <span>{folder.name}</span>
                                        <span style={{ opacity: 0.7, fontSize: '10px' }}>({folder.bookmarks?.length})</span>
                                    </button>
                                ))}
                            </div>
                            {folders.some(f => openFolderIds.has(f.id) && (f.bookmarks?.length || 0) > 0) && (
                                <div className="bookmarks-expanded-row">
                                    {folders.filter(f => openFolderIds.has(f.id) && (f.bookmarks?.length || 0) > 0).map(folder => (
                                        <div key={folder.id} className="bookmarks-children">
                                            {folder.bookmarks?.map(b => (
                                                <button
                                                    key={b.id}
                                                    className="btn bookmarks-pill bookmarks-pill--child"
                                                    onClick={() => goTo(b.slide)}
                                                    style={{
                                                        background: `color-mix(in srgb, ${folder.color} 28%, #181714)`,
                                                    }}
                                                >
                                                    <span>{b.name}</span>
                                                    <span style={{ opacity: 0.7, fontSize: '9px', marginLeft: '4px' }}>p.{b.slide}</span>
                                                </button>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {showGrid && (
                        <div className="slide-grid-overlay" role="region" aria-label="Slide grid">
                            <div className="grid-toolbar">
                                <div className="grid-toolbar-heading">
                                    <span className="grid-toolbar-title">
                                        {savingOrder ? "Saving slide order…" : "All slides"}
                                    </span>
                                    {!savingOrder && <span className="grid-toolbar-count">{totalPages}</span>}
                                </div>
                                <div className="grid-toolbar-spacer" />
                                <div className="grid-scale-controls">
                                    <button
                                        type="button"
                                        className="grid-scale-step"
                                        aria-label="Smaller thumbnails"
                                        disabled={gridScale <= 110}
                                        onClick={() => setGridScale(s => Math.max(110, s - 25))}
                                    >
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                                            <line x1="5" y1="12" x2="19" y2="12" />
                                        </svg>
                                    </button>
                                    <input
                                        type="range"
                                        className="grid-scale-slider"
                                        aria-label="Thumbnail size"
                                        min={110}
                                        max={360}
                                        step={5}
                                        value={gridScale}
                                        style={{ "--pct": `${((gridScale - 110) / (360 - 110)) * 100}%` } as React.CSSProperties}
                                        onChange={e => setGridScale(Number(e.target.value))}
                                    />
                                    <button
                                        type="button"
                                        className="grid-scale-step"
                                        aria-label="Larger thumbnails"
                                        disabled={gridScale >= 360}
                                        onClick={() => setGridScale(s => Math.min(360, s + 25))}
                                    >
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                                            <line x1="12" y1="5" x2="12" y2="19" />
                                            <line x1="5" y1="12" x2="19" y2="12" />
                                        </svg>
                                    </button>
                                </div>
                                <button
                                    ref={gridClose}
                                    type="button"
                                    className="grid-close-btn"
                                    aria-label="Close slide grid"
                                    title="Close grid (Esc)"
                                    onClick={() => setShowGrid(false)}
                                >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                    </svg>
                                </button>
                            </div>
                            <div className="grid-content" ref={gridListRef} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${isMobile ? gridScale - 20 : gridScale}px), 1fr))` }}>
                                {displayedSlides.map((origN, idx) => (
                                    <div
                                        key={origN}
                                        data-flip-id={`grid-${origN}`}
                                        draggable={canReorder && !savingOrder}
                                        onDragStart={(e) => startSlideDrag(e, idx)}
                                        onDragOver={(e) => handleSlideDragOver(e, idx, origN)}
                                        onDragEnd={() => setDragSlideIdx(null)}
                                        onDrop={(e) => { if (canReorder) { e.preventDefault(); finishSlideDrag(); } }}
                                        className={`slide-drag-item${dragSlideIdx === idx ? " reorder-dragging" : ""}`}
                                        style={{ cursor: canReorder ? 'grab' : undefined }}
                                    >
                                        <button aria-label={`Open slide ${idx + 1}`}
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
                                            </div>
                                        </button>
                                        <div className="grid-card-meta">
                                            <span className="slide-thumb-num">{idx + 1}</span>
                                            {canReorder && <MovePosition label={`slide ${idx + 1}`} index={idx}
                                                count={totalPages} disabled={savingOrder}
                                                onMove={to => void saveSlideOrder(moved(displayedSlides, idx, to))} />}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="editor-stage-wrap" inert={showGrid}>
                        <div
                            className={`fullscreen-container${pseudoFullscreen ? " is-pseudo-fullscreen" : ""}`}
                            ref={stageWrapRef}
                            onTouchStart={handleFsTouchStart}
                            onTouchEnd={handleFsTouchEnd}
                            onClick={handleFsClick}
                        >
                            {inFullscreen && (
                                <div className={mouseMoving ? "fs-actions" : "fs-actions idle"}>
                                    {/* Bookmark toggle in fullscreen */}
                                    <button
                                        className="fs-btn"
                                        onClick={() => setShowBookmarkPills(p => !p)}
                                        title={showBookmarkPills ? "Hide bookmarks" : "Show bookmarks"}
                                        aria-label={showBookmarkPills ? "Hide bookmarks" : "Show bookmarks"}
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
                                        className="fs-btn"
                                        onClick={toggleFullscreen}
                                        title="Exit fullscreen"
                                        aria-label="Exit fullscreen"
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

                            {/* Fullscreen top bookmarks bar — clean horizontal strip, auto-fades on idle */}
                            {inFullscreen && showBookmarkPills && folders.length > 0 && (
                                <div className={mouseMoving ? "fs-bookmarks-bar" : "fs-bookmarks-bar idle"}>
                                    <div className="bookmarks-folders-row">
                                        {folders.map(folder => (
                                            <button
                                                key={folder.id}
                                                className={`btn bookmarks-pill${openFolderIds.has(folder.id) ? " is-open" : ""}`}
                                                aria-expanded={openFolderIds.has(folder.id)}
                                                onClick={() => toggleFolder(folder.id)}
                                                style={{
                                                    background: `color-mix(in srgb, ${folder.color} 30%, rgba(16, 15, 14, 0.82))`,
                                                    opacity: openFolderIds.has(folder.id) ? 1 : 0.9,
                                                }}
                                            >
                                                <span style={{
                                                    display: 'inline-block',
                                                    transform: openFolderIds.has(folder.id) ? 'rotate(90deg)' : 'rotate(0deg)',
                                                    transition: 'transform 0.16s ease',
                                                    fontSize: '9px',
                                                }}>▶</span>
                                                <span>{folder.name}</span>
                                                <span style={{ opacity: 0.72, fontSize: '10px' }}>({folder.bookmarks?.length})</span>
                                            </button>
                                        ))}
                                    </div>
                                    {folders.some(f => openFolderIds.has(f.id) && (f.bookmarks?.length || 0) > 0) && (
                                        <div className="bookmarks-expanded-row">
                                            {folders.filter(f => openFolderIds.has(f.id) && (f.bookmarks?.length || 0) > 0).map(folder => (
                                                <div key={folder.id} className="bookmarks-children">
                                                    {folder.bookmarks?.map(b => (
                                                        <button
                                                            key={b.id}
                                                            className="btn bookmarks-pill bookmarks-pill--child"
                                                            onClick={() => goTo(b.slide)}
                                                            style={{
                                                                background: `color-mix(in srgb, ${folder.color} 28%, rgba(16, 15, 14, 0.84))`,
                                                            }}
                                                        >
                                                            <span>{b.name}</span>
                                                            <span style={{ opacity: 0.72, fontSize: '9px', marginLeft: '4px' }}>p.{b.slide}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {inFullscreen && isMobile && isPortrait && !rotateHintDismissed && (
                                <div className="rotate-hint" role="status">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <rect x="4" y="2" width="16" height="20" rx="2" ry="2" transform="rotate(90 12 12)" />
                                    </svg>
                                    <span>Rotate phone to landscape for a larger view</span>
                                    <button type="button" aria-label="Dismiss rotate hint" onClick={() => setRotateHintDismissed(true)}>×</button>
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
                                        cursor: isMobileFullscreen ? 'default' : (zoom > 1 ? 'grab' : 'zoom-in'),
                                        touchAction: isMobileFullscreen ? 'pan-y pinch-zoom' : (isTouchMobile ? 'auto' : 'none'),
                                    }}
                                >
                                    <div style={{
                                        transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                                        transformOrigin: 'center center',
                                        transition: panning ? 'none' : 'transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)',
                                        willChange: zoom > 1 ? 'transform' : undefined,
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

                    <div className="controls" inert={showGrid}>
                        <div className="controls-stepper" role="group" aria-label="Slide navigation">
                            <button className="ctrl-btn ctrl-step-btn" onClick={prev} disabled={currentPage === 1} title="Previous slide" aria-label="Previous slide">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="15 18 9 12 15 6" />
                                </svg>
                            </button>

                            <div className="page-counter">
                                <input
                                    type="number"
                                    aria-label="Slide number"
                                    className="page-input"
                                    value={currentPage}
                                    min={1}
                                    max={totalPages}
                                    style={{ width: `${String(currentPage).length + 0.9}ch` }}
                                    onChange={(e) => { const v = parseInt(e.target.value); if (!isNaN(v)) goTo(v); }}
                                />
                                <span className="page-total">/ {totalPages}</span>
                            </div>

                            <button className="ctrl-btn ctrl-step-btn" onClick={next} disabled={currentPage === totalPages} title="Next slide" aria-label="Next slide">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="9 18 15 12 9 6" />
                                </svg>
                            </button>
                        </div>

                        <div className="controls-actions">
                            <div className="controls-utilities" role="group" aria-label="View options">
                                <button
                                    className={`ctrl-btn${showBookmarkPills && folders.length > 0 ? " is-active" : ""}`}
                                    onClick={() => setShowBookmarkPills(p => !p)}
                                    title={showBookmarkPills ? "Hide bookmark bar" : "Show bookmark bar"}
                                    aria-label={showBookmarkPills ? "Hide bookmark bar" : "Show bookmark bar"}
                                    aria-pressed={showBookmarkPills}
                                >
                                    {showBookmarkPills ? (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                        </svg>
                                    ) : (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                        </svg>
                                    )}
                                </button>
                                <button ref={fullscreenTrigger} className="ctrl-btn" onClick={toggleFullscreen} title={inFullscreen ? "Exit fullscreen" : "Enter fullscreen"} aria-label={inFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
                                    {inFullscreen ? (
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="4 14 10 14 10 20" />
                                            <polyline points="20 10 14 10 14 4" />
                                            <line x1="10" y1="14" x2="3" y2="21" />
                                            <line x1="21" y1="3" x2="14" y2="10" />
                                        </svg>
                                    ) : (
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="15 3 21 3 21 9" />
                                            <polyline points="9 21 3 21 3 15" />
                                            <line x1="21" y1="3" x2="14" y2="10" />
                                            <line x1="3" y1="21" x2="10" y2="14" />
                                        </svg>
                                    )}
                                </button>
                                {isMobile && (
                                    <button className="ctrl-btn" aria-expanded={showGrid} onClick={event => { gridTrigger.current = event.currentTarget; setShowGrid(!showGrid); }} title="Grid View" aria-label="Grid View">
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <rect x="3" y="3" width="7" height="7"></rect>
                                            <rect x="14" y="3" width="7" height="7"></rect>
                                            <rect x="14" y="14" width="7" height="7"></rect>
                                            <rect x="3" y="14" width="7" height="7"></rect>
                                        </svg>
                                    </button>
                                )}
                            </div>

                            {privateDeck?.edit && (
                                <button id="edit" className="btn btn--accent controls-edit-btn" disabled={editing} onClick={async()=>{
                                    const canvas=document.querySelector<HTMLCanvasElement>("#deck-page");
                                    if(!canvas?.dataset.ready)return;
                                    setEditing(true);
                                    try{
                                      if(document.fullscreenElement)await document.exitFullscreen();
                                      if(await privateDeck.edit?.(currentPage-1,canvas))refresh(v=>v+1);
                                    }catch{setViewerError("Couldn’t open this slide for editing. Reopen your editing link.")}
                                    finally{setEditing(false)}
                                }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M12 20h9" />
                                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                    </svg>
                                    <span>Edit slide</span>
                                </button>
                            )}

                            {(isAdmin || privateDeck?.saveFolders) && (
                                <div className="controls-panels" role="group" aria-label="Inspector panels">
                                    <button aria-controls="viewer-panel" aria-expanded={showBookmarksEditor} className={`ctrl-panel-btn${showBookmarksEditor ? ' is-active' : ''}`} onClick={() => { setShowBookmarksEditor(!showBookmarksEditor); setShowNotesEditor(false); }} title="Bookmarks">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill={showBookmarksEditor ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                                        </svg>
                                        <span>Bookmarks</span>
                                    </button>
                                    {(isAdmin || privateDeck?.saveNotes) && (
                                        <button aria-controls="viewer-panel" aria-expanded={showNotesEditor} className={`ctrl-panel-btn${showNotesEditor ? ' is-active' : ''}`} onClick={() => { setShowNotesEditor(!showNotesEditor); setShowBookmarksEditor(false); }} title="Slide notes">
                                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                                <polyline points="14 2 14 8 20 8" />
                                                <line x1="16" y1="13" x2="8" y2="13" />
                                                <line x1="16" y1="17" x2="8" y2="17" />
                                            </svg>
                                            <span>Notes</span>
                                            {slideNotes.length > 0 && <span className="ctrl-panel-badge">{slideNotes.length}</span>}
                                        </button>
                                    )}
                                    {isAdmin && <><button className={`ctrl-panel-btn${isPublic ? ' is-active' : ''}`} onClick={toggleShare} disabled={isSharing} title="Share">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                                        </svg>
                                        <span>{isSharing ? "..." : (isPublic ? "Shared" : "Share")}</span>
                                    </button>
                                    <Link href={`/edit/${presentationId}?page=${currentPage}`} className="ctrl-panel-btn">
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                        </svg>
                                        <span>Edit slide</span>
                                    </Link></>}
                                </div>
                            )}
                        </div>
                    </div>

                    {(isAdmin || privateDeck?.saveFolders || privateDeck?.saveNotes) && (showBookmarksEditor || showNotesEditor) && (
                            <aside ref={drawerRef} className="viewer-drawer" id="viewer-panel" aria-label={showNotesEditor ? "Slide notes" : "Bookmarks"}
                                   inert={savingOrder || showGrid}
                                   onBlur={event => {
                                       if (event.target.matches("input,textarea")) {
                                           if (notesDraft.pending) void notesDraft.flush();
                                           if (folderDraft.pending) void folderDraft.flush();
                                       }
                                   }} onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
                                <div className="vd-header">
                                    {(notesDraft.pending || folderDraft.pending) && <span role="status" className="vd-saving">Saving…</span>}
                                    <div className="vd-tabs">
                                        {(isAdmin || privateDeck?.saveFolders) && (
                                            <button
                                                type="button"
                                                aria-pressed={showBookmarksEditor} className={`vd-tab ${activeDrawerTab === "bookmarks" ? "is-active" : ""}`}
                                                onClick={() => { setShowBookmarksEditor(true); setShowNotesEditor(false); }}
                                            >
                                                Bookmarks
                                            </button>
                                        )}
                                        {(isAdmin || privateDeck?.saveNotes) && (
                                            <button
                                                type="button"
                                                aria-pressed={showNotesEditor} className={`vd-tab ${activeDrawerTab === "notes" ? "is-active" : ""}`}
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
                                        <form className="vd-quick-add" onSubmit={e => {
                                            const targetId = quickBmFolderId || folders[0]?.id;
                                            if (targetId) setExpandedDrawerFolders(prev => new Set(prev).add(targetId));
                                            addQuickBookmark(e);
                                        }}>
                                            <div className="vd-quick-head">
                                                <span className="vd-quick-title">Bookmark Slide {currentPage}</span>
                                            </div>
                                            <input
                                                type="text"
                                                className="vd-input"
                                                aria-label="Bookmark label"
                                                placeholder={`Label for slide ${currentPage}…`}
                                                value={quickBmName}
                                                onChange={e => setQuickBmName(e.target.value)}
                                            />
                                            <div className="vd-quick-row">
                                                {folders.length > 0 && (
                                                    <select
                                                        aria-label="Bookmark folder" className="vd-select"
                                                        value={quickBmFolderId || folders[0]?.id || ""}
                                                        onChange={e => setQuickBmFolderId(e.target.value)}
                                                    >
                                                        {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                                                    </select>
                                                )}
                                                <button type="submit" className="btn btn--accent vd-submit">
                                                    + Add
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
                                                    aria-label="Folder name" placeholder="Folder name (e.g. Research)"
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
                                                                aria-pressed={newFolderColor === c.value} className={`vd-swatch ${newFolderColor === c.value ? "is-active" : ""}`}
                                                                style={{ background: c.value }}
                                                                title={c.name}
                                                                onClick={() => setNewFolderColor(c.value)}
                                                            />
                                                        ))}
                                                    </div>
                                                    <button type="submit" className="btn btn--accent" style={{ padding: "4px 12px", fontSize: "12px" }}>
                                                        Create
                                                    </button>
                                                </div>
                                            </form>
                                        )}

                                        <div className="vd-list">
                                            {folders.map((folder, folderIdx) => {
                                                const isFolderOpen = expandedDrawerFolders.has(folder.id) || editingFolderId === folder.id;
                                                const isEditingFolder = editingFolderId === folder.id;
                                                return (
                                                <div
                                                    key={folder.id}
                                                    className={`vd-folder${isFolderOpen ? " is-open" : ""}`}
                                                    draggable
                                                    onDragStart={() => { dragFolder.current = folderIdx; }}
                                                    onDragEnd={() => { dragFolder.current = null; }}
                                                    onDrop={event => {
                                                        event.preventDefault();
                                                        const from = dragFolder.current;
                                                        dragFolder.current = null;
                                                        if (from !== null && from !== folderIdx) saveFolders(moved(folders, from, folderIdx));
                                                    }}
                                                    onDragOver={e => e.preventDefault()}
                                                >
                                                    <div className="vd-folder-head">
                                                        <button
                                                            type="button"
                                                            className="vd-folder-toggle"
                                                            aria-expanded={isFolderOpen}
                                                            onClick={() => setExpandedDrawerFolders(prev => {
                                                                const next = new Set(prev);
                                                                if (next.has(folder.id)) next.delete(folder.id);
                                                                else next.add(folder.id);
                                                                return next;
                                                            })}
                                                        >
                                                            <span className="vd-chevron" aria-hidden="true">▸</span>
                                                            <span className="vd-dot" style={{ background: folder.color }} />
                                                            <span className="vd-folder-name">{folder.name}</span>
                                                            <span className="vd-folder-count">{folder.bookmarks.length}</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`vd-icon-btn${isEditingFolder ? " is-active" : ""}`}
                                                            title={isEditingFolder ? "Done editing folder" : `Edit ${folder.name}`}
                                                            aria-label={isEditingFolder ? "Done editing folder" : `Edit ${folder.name}`}
                                                            onClick={() => {
                                                                setEditingFolderId(cur => cur === folder.id ? null : folder.id);
                                                                setExpandedDrawerFolders(prev => new Set(prev).add(folder.id));
                                                            }}
                                                        >
                                                            {isEditingFolder ? "✓" : (
                                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                                    <path d="M12 20h9" />
                                                                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                                                </svg>
                                                            )}
                                                        </button>
                                                    </div>

                                                    {isEditingFolder && (
                                                        <div className="vd-folder-edit-bar">
                                                            <div className="vd-quick-row">
                                                                <MovePosition label={folder.name || "folder"} index={folderIdx} count={folders.length}
                                                                    onMove={to => {
                                                                        saveFolders(moved(folders, folderIdx, to));
                                                                        announce(`Folder moved to position ${to+1}.`);
                                                                    }} />
                                                                <input
                                                                    type="text"
                                                                    aria-label="Folder name" dir="auto" className="vd-input"
                                                                    value={folder.name}
                                                                    onChange={e => updateFolder(folder.id, { name: e.target.value })}
                                                                />
                                                                <button
                                                                    type="button"
                                                                    className="vd-icon-btn vd-icon-btn--danger"
                                                                    title="Delete folder"
                                                                    aria-label={`Delete folder ${folder.name}`}
                                                                    onClick={() => { deleteFolder(folder.id); setEditingFolderId(null); }}
                                                                >
                                                                    ×
                                                                </button>
                                                            </div>
                                                            <div className="vd-folder-colors">
                                                                {BOOKMARK_COLORS.map(c => (
                                                                    <button
                                                                        key={c.value}
                                                                        type="button"
                                                                        aria-pressed={folder.color === c.value} className={`vd-swatch vd-swatch--sm ${folder.color === c.value ? "is-active" : ""}`}
                                                                        style={{ background: c.value }}
                                                                        title={c.name}
                                                                        onClick={() => updateFolder(folder.id, { color: c.value })}
                                                                    />
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {isFolderOpen && (folder.bookmarks.length > 0 ? (
                                                        <div className="vd-bm-list">
                                                            {folder.bookmarks.map((b, bookmarkIdx) => (
                                                                <div
                                                                    key={b.id}
                                                                    className={`vd-bm-row${b.slide === currentPage ? " is-current" : ""}`}
                                                                    draggable={isEditingFolder}
                                                                    onDragStart={e => { e.stopPropagation(); dragBookmark.current = { folderIdx, bookmarkIdx }; }}
                                                                    onDragEnd={() => { dragBookmark.current = null; }}
                                                                    onDrop={event => {
                                                                        const from = dragBookmark.current;
                                                                        if (!from) return;
                                                                        event.preventDefault();
                                                                        event.stopPropagation();
                                                                        dragBookmark.current = null;
                                                                        if (from.folderIdx === folderIdx && from.bookmarkIdx !== bookmarkIdx)
                                                                            updateFolder(folder.id, { bookmarks: moved(folder.bookmarks, from.bookmarkIdx, bookmarkIdx) });
                                                                    }}
                                                                    onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
                                                                >
                                                                    {isEditingFolder ? (
                                                                        <>
                                                                            <MovePosition label={b.name || "bookmark"} index={bookmarkIdx}
                                                                                count={folder.bookmarks.length} onMove={to => {
                                                                                    updateFolder(folder.id, {bookmarks: moved(folder.bookmarks, bookmarkIdx, to)});
                                                                                    announce(`Bookmark moved to position ${to+1}.`);
                                                                                }} />
                                                                            <input
                                                                                type="text"
                                                                                aria-label="Bookmark name" dir="auto" className="vd-bm-input"
                                                                                value={b.name}
                                                                                onChange={e => updateBookmarkInFolder(folder.id, b.id, { name: e.target.value })}
                                                                            />
                                                                            <span className="vd-page-pill">p.{b.slide}</span>
                                                                            <button
                                                                                type="button"
                                                                                className="vd-icon-btn vd-icon-btn--danger"
                                                                                aria-label={`Delete bookmark ${b.name}`} onClick={() => deleteBookmarkFromFolder(folder.id, b.id)}
                                                                            >
                                                                                ×
                                                                            </button>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <button
                                                                                type="button"
                                                                                className="vd-bm-jump"
                                                                                onClick={() => goTo(b.slide)}
                                                                                title={`Jump to slide ${b.slide}`}
                                                                            >
                                                                                <span className="vd-bm-label">{b.name}</span>
                                                                                <span className="vd-page-pill">p.{b.slide}</span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="vd-icon-btn vd-icon-btn--danger vd-bm-del"
                                                                                aria-label={`Delete bookmark ${b.name}`}
                                                                                onClick={() => deleteBookmarkFromFolder(folder.id, b.id)}
                                                                            >
                                                                                ×
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="vd-empty-inline">No bookmarks in this folder yet.</p>
                                                    ))}
                                                </div>
                                                );
                                            })}
                                            {folders.length === 0 && (
                                                <p className="vd-empty">No bookmark folders yet. Add a bookmark above or create a folder.</p>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="vd-body">
                                        <div className="vd-section-bar">
                                            <span>Slide {currentPage}</span>
                                            <button type="button" className="btn vd-primary-sm" onClick={addNoteOnSlide}>
                                                + New note
                                            </button>
                                        </div>

                                        {slideNotes.length > 0 ? (
                                            <>
                                                {slideNotes.length > 1 && (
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
                                                )}

                                                {activeNote && (
                                                    <div className="vd-note-editor">
                                                        <input
                                                            type="text"
                                                            aria-label="Note title"
                                                            className="vd-input vd-note-title-input"
                                                            value={activeNote.title}
                                                            onChange={e => updateNoteBlock(activeNote.id, { title: e.target.value })}
                                                            dir="auto"
                                                            placeholder="Note title…"
                                                        />

                                                        <textarea
                                                            aria-label="Note content"
                                                            dir="auto"
                                                            className="vd-textarea vd-note-body-input"
                                                            rows={5}
                                                            value={activeNote.content}
                                                            onChange={e => updateNoteBlock(activeNote.id, { content: e.target.value })}
                                                            placeholder="Write a note for this slide…"
                                                        />

                                                        <div className="vd-note-toolbar">
                                                            <div className="vd-swatches" role="group" aria-label="Note color">
                                                                {BOOKMARK_COLORS.map(c => (
                                                                    <button
                                                                        key={c.value}
                                                                        type="button"
                                                                        aria-pressed={activeNote.color === c.value}
                                                                        className={`vd-swatch ${activeNote.color === c.value ? "is-active" : ""}`}
                                                                        style={{ background: c.value }}
                                                                        title={c.name}
                                                                        onClick={() => updateNoteBlock(activeNote.id, { color: c.value })}
                                                                    />
                                                                ))}
                                                            </div>
                                                            <button
                                                                type="button"
                                                                className="vd-delete-link"
                                                                onClick={() => {
                                                                    deleteNoteBlock(activeNote.id);
                                                                    setSelectedNoteId(null);
                                                                }}
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>

                                                        <p className="vd-hint">Drag the note pill on the slide to reposition.</p>

                                                        <details className="vd-advanced">
                                                            <summary>Size &amp; expand direction</summary>
                                                            <div className="vd-advanced-body">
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
                                                            </div>
                                                        </details>
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <p className="vd-empty">No notes on slide {currentPage}. Click <strong>+ New note</strong> to place one on this slide.</p>
                                        )}

                                        {textBlocks.some(b => b.slideNumber !== currentPage) && (
                                            <details className="vd-other-notes">
                                                <summary>
                                                    Other slides ({textBlocks.filter(b => b.slideNumber !== currentPage).length})
                                                </summary>
                                                <div className="vd-bm-list">
                                                    {textBlocks.filter(b => b.slideNumber !== currentPage).map(n => (
                                                        <button
                                                            key={n.id}
                                                            type="button"
                                                            className="vd-bm-jump"
                                                            onClick={() => { goTo(n.slideNumber); setSelectedNoteId(n.id); }}
                                                        >
                                                            <span className="vd-dot" style={{ background: n.color || "var(--accent)" }} />
                                                            <span className="vd-bm-label">{n.title || "Note"}</span>
                                                            <span className="vd-page-pill">p.{n.slideNumber}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </details>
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