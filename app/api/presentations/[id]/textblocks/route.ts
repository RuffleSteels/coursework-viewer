import { guard, sanitized } from "@/app/lib/access";
// app/api/presentations/[id]/textblocks/route.ts
import { NextRequest, NextResponse } from "next/server";
import { updatePresentationMeta, getPresentationMeta } from "@/app/lib/pdf-processor";

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const denied = await guard(id, false);
    if (denied) return denied;
    const meta = getPresentationMeta(id);
    if (!meta) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(meta.textBlocks || []);
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {

    const { id } = await params;
    const denied = await guard(id, true);
    if (denied) return denied;
    const { textBlocks } = await req.json();

    const updatedMeta = updatePresentationMeta(id, { textBlocks });
    if (!updatedMeta) {
        return NextResponse.json({ error: "Presentation not found" }, { status: 404 });
    }

    return NextResponse.json(sanitized(updatedMeta));
}