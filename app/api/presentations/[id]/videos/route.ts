import { guard } from "@/app/lib/access";
import { NextRequest, NextResponse } from "next/server";
import * as fs from "fs";
import * as path from "path";
import {
    getVideoOverlays,
    saveVideoOverlays,
    type VideoOverlay,
} from "@/app/lib/video-overlays";

export const maxDuration = 60;

// GET — return all overlays for this presentation
export async function GET(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, false);
    if (denied) return denied;
    return NextResponse.json(getVideoOverlays(id), {
        headers: { "Cache-Control": "no-store" },
    });
}

// PATCH — save updated overlay positions/settings (full replace)
export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, true);
    if (denied) return denied;
    const overlays: VideoOverlay[] = await req.json();
    const existing = getVideoOverlays(id);
    if (!Array.isArray(overlays) || overlays.some(o => !existing.some(e => e.id === o?.id && e.filename === o.filename)))
        return new Response(null, {status:400});
    saveVideoOverlays(id, overlays);
    return NextResponse.json({ success: true });
}

// DELETE — remove a video overlay (and its file)
export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, true);
    if (denied) return denied;
    const { videoId } = await req.json();

    const overlays = getVideoOverlays(id);
    const target = overlays.find((o) => o.id === videoId);

    if (target && /^video-[0-9a-f]{6}$/.test(target.id) && path.basename(target.filename) === target.filename) {
        const videoDir = path.join(process.cwd(), "data", "slides", id, "videos");
        const filePath = path.join(videoDir, target.filename);
        const posterPath = path.join(videoDir, `${target.id}.webp`);
        
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        if (fs.existsSync(posterPath)) fs.unlinkSync(posterPath);
    }

    saveVideoOverlays(id, overlays.filter((o) => o.id !== videoId));
    return NextResponse.json({ success: true });
}