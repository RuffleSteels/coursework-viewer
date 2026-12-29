import { guard, sanitized } from "@/app/lib/access";
import { getVideoOverlays } from "@/app/lib/video-overlays";
import { NextRequest, NextResponse } from "next/server";
import { getPresentationMeta } from "@/app/lib/pdf-processor";
import * as fs from "fs";
import * as path from "path";

export async function GET(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, false);
    if (denied) return denied;
    const meta = getPresentationMeta(id);

    if (!meta) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({...sanitized(meta), videos:getVideoOverlays(id)}, {
        headers: {
            "Cache-Control": "private, no-store",
        },
    });
}

export async function DELETE(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, true);
    if (denied) return denied;
    const dir = path.join(process.cwd(), "data", "slides", id);

    if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
        return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Not found" }, { status: 404 });
}