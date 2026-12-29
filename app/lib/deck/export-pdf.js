const enc = (s) => new TextEncoder().encode(s);

/**
 * Re-encode any slide image bytes (WebP/PNG/JPEG) into a crisp, optimised baseline JPEG
 * suitable for direct PDF /DCTDecode embedding.
 */
async function toOptimisedJpeg(imageBytes, maxWidth = 1600, quality = 0.84) {
  const bitmap = await createImageBitmap(new Blob([imageBytes]));
  try {
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    let blob;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG encode failed"))), "image/jpeg", quality)
      );
    }
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
  } finally {
    bitmap.close();
  }
}

/**
 * Assemble an array of slide image byte buffers into a valid, optimised PDF 1.4 document.
 * Fetches & encodes slides in small batches so memory stays flat even for 150+ slide decks.
 */
export async function buildSlidesPdf({ count, ratio, getSlideBytes, onProgress }) {
  const pageW = 792; // 11 in @ 72pt/in
  const pageH = Math.round((pageW / (ratio || 16 / 9)) * 100) / 100;
  const pages = new Array(count);

  let done = 0;
  onProgress?.({ pct: 0, done: 0, total: count });

  // Process in small batches of 4 to keep network fast and memory low
  const BATCH = 4;
  for (let start = 0; start < count; start += BATCH) {
    const end = Math.min(count, start + BATCH);
    await Promise.all(
      Array.from({ length: end - start }, (_, k) => start + k).map(async (i) => {
        const raw = await getSlideBytes(i);
        if (!raw) throw new Error(`Missing slide ${i + 1}`);
        pages[i] = await toOptimisedJpeg(raw);
        done++;
        onProgress?.({ pct: Math.round((done / count) * 100), done, total: count });
      })
    );
  }

  const chunks = [];
  const offsets = [0]; // 1-indexed object offsets; index 0 is free object 0
  let pos = 0;

  const push = (u8) => {
    chunks.push(u8);
    pos += u8.byteLength;
  };
  const pushStr = (s) => push(enc(s));

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  const startObj = (id) => {
    offsets[id] = pos;
    pushStr(`${id} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  const kids = Array.from({ length: count }, (_, i) => `${3 + i * 3} 0 R`).join(" ");
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${kids}] /Count ${count} >>\nendobj\n`);

  // Per-slide Page, Image XObject, and Content stream
  for (let i = 0; i < count; i++) {
    const { bytes, width, height } = pages[i];
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const contentId = 5 + i * 3;

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.byteLength} >>\nstream\n`
    );
    push(bytes);
    pushStr("\nendstream\nendobj\n");

    const stream = enc(`q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`);
    startObj(contentId);
    pushStr(`<< /Length ${stream.byteLength} >>\nstream\n`);
    push(stream);
    pushStr("endstream\nendobj\n");

    // Release reference early so GC can reclaim each page buffer
    pages[i] = null;
  }

  const xrefOffset = pos;
  const totalObjs = 2 + count * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.byteLength;
  }
  return out;
}
