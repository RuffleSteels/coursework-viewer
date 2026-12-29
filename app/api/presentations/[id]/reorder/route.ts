import fs from "node:fs";
import path from "node:path";
import { guard } from "@/app/lib/access";
import { getPresentationMeta } from "@/app/lib/pdf-processor";
import { getVideoOverlays, saveVideoOverlays } from "@/app/lib/video-overlays";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const denied = await guard(id, true);
  if (denied) return denied;

  const meta = getPresentationMeta(id);
  if (!meta) return Response.json({ error: "Not found" }, { status: 404 });

  let body: { order?: number[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const order = body.order;
  const n = meta.totalPages;
  if (
    !Array.isArray(order) ||
    order.length !== n ||
    new Set(order).size !== n ||
    order.some((v) => !Number.isInteger(v) || v < 1 || v > n)
  ) {
    return Response.json({ error: "Invalid slide order" }, { status: 400 });
  }

  // Map old 1-based slide number -> new 1-based slide number
  const oldToNew = new Map<number, number>();
  order.forEach((oldSlide, newIdx) => oldToNew.set(oldSlide, newIdx + 1));

  const dir = path.join(process.cwd(), "data", "slides", id);
  const staging = path.join(dir, `.reorder-${Date.now()}`);
  fs.mkdirSync(staging, { recursive: true });

  const prefixes = ["slide", "thumb", "source"] as const;
  try {
    // Move all slide image variants into staging under their new numbered filenames
    for (let newIdx = 0; newIdx < n; newIdx++) {
      const oldPad = String(order[newIdx]).padStart(4, "0");
      const newPad = String(newIdx + 1).padStart(4, "0");
      for (const prefix of prefixes) {
        const src = path.join(dir, `${prefix}-${oldPad}.webp`);
        const dst = path.join(staging, `${prefix}-${newPad}.webp`);
        if (fs.existsSync(src)) fs.renameSync(src, dst);
      }
    }
    // Move back into presentation directory
    for (const name of fs.readdirSync(staging)) {
      fs.renameSync(path.join(staging, name), path.join(dir, name));
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }

  // Remap bookmarks, textBlocks, and video overlays so they stay on the exact same slides
  if (Array.isArray(meta.bookmarks)) {
    for (const folder of meta.bookmarks as Array<{ bookmarks?: Array<{ slide: number }> }>) {
      if (Array.isArray(folder.bookmarks)) {
        for (const bm of folder.bookmarks) {
          bm.slide = oldToNew.get(bm.slide) ?? bm.slide;
        }
      }
    }
  }
  const metaWithBlocks = meta as typeof meta & { textBlocks?: Array<{ slideNumber: number }> };
  if (Array.isArray(metaWithBlocks.textBlocks)) {
    for (const tb of metaWithBlocks.textBlocks) {
      tb.slideNumber = oldToNew.get(tb.slideNumber) ?? tb.slideNumber;
    }
  }
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));

  const overlays = getVideoOverlays(id);
  if (overlays.length > 0) {
    for (const ov of overlays) {
      ov.slideNumber = oldToNew.get(ov.slideNumber) ?? ov.slideNumber;
    }
    saveVideoOverlays(id, overlays);
  }

  return Response.json({ ok: true });
}
