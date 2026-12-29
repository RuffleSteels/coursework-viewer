import { unzipSync, zipSync, strToU8 } from "fflate";

const TEXT_DEC = new TextDecoder();

function hex(buf) {
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}

function ownerPathFromRels(relsPath) {
  if (relsPath === "_rels/.rels") return "";
  return relsPath.replace(/(^|\/)_rels\/([^/]+)\.rels$/i, "$1$2");
}

function resolveTarget(ownerPath, target) {
  if (!target || /^(https?:|mailto:|tel:|file:|#)/i.test(target)) return null;
  try {
    const base = "https://pkg.invalid/" + (ownerPath || "");
    const u = new URL(target, base);
    if (u.origin !== "https://pkg.invalid") return null;
    return decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  } catch {
    return null;
  }
}

function relativePath(fromOwnerPath, toPath) {
  const fromDir = fromOwnerPath ? fromOwnerPath.split("/").slice(0, -1) : [];
  const toParts = toPath.split("/");
  let i = 0;
  while (i < fromDir.length && i < toParts.length - 1 && fromDir[i] === toParts[i]) i++;
  const ups = fromDir.length - i;
  const rel = [...Array(ups).fill(".."), ...toParts.slice(i)].join("/");
  return rel;
}

function rewriteRelsXml(xml, ownerPath, remap) {
  let changed = false;
  const next = xml.replace(
    /(<Relationship\b[^>]*\bTarget=")([^"]+)("[^>]*>)/gi,
    (full, pre, target, post) => {
      if (/\bTargetMode="External"/i.test(full)) return full;
      const resolved = resolveTarget(ownerPath, target);
      if (!resolved || !remap.has(resolved)) return full;
      const dest = remap.get(resolved);
      const nextTarget = target.startsWith("/") ? "/" + dest : relativePath(ownerPath, dest);
      if (nextTarget === target) return full;
      changed = true;
      return pre + nextTarget + post;
    }
  );
  return changed ? next : null;
}

function collectRelsTargets(xml, ownerPath, outSet) {
  const re = /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*>/gi;
  let m;
  while ((m = re.exec(xml))) {
    if (/\bTargetMode="External"/i.test(m[0])) continue;
    const resolved = resolveTarget(ownerPath, m[1]);
    if (resolved) outSet.add(resolved);
  }
}

function ensureContentTypes(xml, addedExts, removedPaths) {
  let out = xml;
  for (const p of removedPaths) {
    const escaped = ("/" + p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`<Override\\b[^>]*\\bPartName="${escaped}"[^>]*\\/>`, "gi"), "");
  }
  const mimeByExt = {
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    webp: "image/webp",
    png: "image/png",
  };
  for (const ext of addedExts) {
    const mime = mimeByExt[ext];
    if (!mime) continue;
    const extRe = new RegExp(`<Default\\b[^>]*\\bExtension="${ext}"`, "i");
    if (!extRe.test(out)) {
      out = out.replace(/<Types\b([^>]*)>/i, `<Types$1><Default Extension="${ext}" ContentType="${mime}"/>`);
    }
  }
  return out;
}

function hasTransparency(bitmap) {
  try {
    const sw = Math.min(64, Math.max(1, bitmap.width));
    const sh = Math.min(64, Math.max(1, bitmap.height));
    let ctx;
    if (typeof OffscreenCanvas !== "undefined") {
      const c = new OffscreenCanvas(sw, sh);
      ctx = c.getContext("2d", { willReadFrequently: true });
    } else if (typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = sw;
      c.height = sh;
      ctx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!ctx) return true;
    ctx.drawImage(bitmap, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 252) return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function encodeBitmap(bitmap, width, height, mime, quality) {
  if (typeof OffscreenCanvas !== "undefined") {
    const c = new OffscreenCanvas(width, height);
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    if (mime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await c.convertToBlob({ type: mime, quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    if (mime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise(res => c.toBlob(res, mime, quality));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  }
  return null;
}

export async function defaultBrowserImageReencoder(bytes, ext, maxDim = 2400) {
  if (typeof createImageBitmap !== "function") return null;
  const mimeIn =
    ext === "png" ? "image/png" :
    ext === "jpg" || ext === "jpeg" ? "image/jpeg" :
    ext === "webp" ? "image/webp" :
    ext === "bmp" ? "image/bmp" :
    "image/png";
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mimeIn }));
  } catch {
    return null;
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = longest > maxDim ? maxDim / longest : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const alpha = (ext === "png" || ext === "webp") ? hasTransparency(bitmap) : false;
    const targetMime = alpha ? "image/webp" : "image/jpeg";
    const targetExt = alpha ? "webp" : "jpeg";
    const quality = alpha ? 0.92 : 0.90;

    const encoded = await encodeBitmap(bitmap, w, h, targetMime, quality);
    if (!encoded || encoded.length >= bytes.length * 0.85) return null;
    return { bytes: encoded, ext: targetExt };
  } finally {
    bitmap.close?.();
  }
}

function uniqueMediaPath(files, baseDir, stem, ext) {
  let candidate = `${baseDir}/${stem}.${ext}`;
  let idx = 1;
  while (candidate in files) {
    candidate = `${baseDir}/${stem}_opt${idx++}.${ext}`;
  }
  return candidate;
}

export async function optimizePptxBuffer(inputBuffer, options = {}) {
  const {
    report,
    reencodeImage = defaultBrowserImageReencoder,
    minImageBytes = 150 * 1024,
    maxDim = 2400,
    xmlLevel = 9,
  } = options;

  const raw = inputBuffer instanceof Uint8Array ? inputBuffer : new Uint8Array(inputBuffer);
  const originalSize = raw.byteLength;
  const files = unzipSync(raw);

  const stats = {
    originalSize,
    optimizedSize: originalSize,
    orphansRemoved: 0,
    bytesSavedOrphans: 0,
    duplicatesMerged: 0,
    bytesSavedDedup: 0,
    imagesReencoded: 0,
    bytesSavedImages: 0,
  };

  // 1. Collect all referenced paths across every .rels file
  const relsKeys = Object.keys(files).filter(k => /(^|\/)_rels\/.*\.rels$/i.test(k));
  const referenced = new Set();
  for (const relsKey of relsKeys) {
    const owner = ownerPathFromRels(relsKey);
    collectRelsTargets(TEXT_DEC.decode(files[relsKey]), owner, referenced);
  }

  // 2. Strip orphaned / unreferenced files in ppt/media/ and ppt/embeddings/
  report?.("Removing unused media…");
  const removedPaths = [];
  for (const key of Object.keys(files)) {
    if (!/^ppt\/(media|embeddings)\//i.test(key)) continue;
    if (!referenced.has(key)) {
      stats.orphansRemoved++;
      stats.bytesSavedOrphans += files[key].byteLength;
      delete files[key];
      removedPaths.push(key);
    }
  }

  // 3. Lossless SHA-256 media deduplication (ppt/media/*)
  report?.("Deduplicating media…");
  const remap = new Map();
  const seenHashes = new Map();
  const mediaKeys = Object.keys(files).filter(k => /^ppt\/media\//i.test(k)).sort();
  for (const key of mediaKeys) {
    const digest = hex(await crypto.subtle.digest("SHA-256", files[key]));
    if (seenHashes.has(digest)) {
      const canonical = seenHashes.get(digest);
      remap.set(key, canonical);
      stats.duplicatesMerged++;
      stats.bytesSavedDedup += files[key].byteLength;
      delete files[key];
      removedPaths.push(key);
    } else {
      seenHashes.set(digest, key);
    }
  }

  // 4. Smart image re-encoding for large raster photos/PNGs
  const addedExts = new Set();
  const imageCandidates = Object.keys(files).filter(k => {
    if (!/^ppt\/media\//i.test(k)) return false;
    const ext = k.split(".").pop()?.toLowerCase() || "";
    if (!["png", "jpg", "jpeg", "bmp", "webp"].includes(ext)) return false;
    return files[k].byteLength >= minImageBytes;
  });

  if (imageCandidates.length > 0 && typeof reencodeImage === "function") {
    for (let i = 0; i < imageCandidates.length; i++) {
      const key = imageCandidates[i];
      const orig = files[key];
      if (!orig) continue;
      if (i % 4 === 0) report?.(`Optimizing images (${i + 1}/${imageCandidates.length})…`);
      const ext = key.split(".").pop()?.toLowerCase() || "";
      try {
        const res = await reencodeImage(orig, ext, maxDim);
        if (!res || !res.bytes || res.bytes.byteLength >= orig.byteLength * 0.85) continue;
        const saved = orig.byteLength - res.bytes.byteLength;
        stats.imagesReencoded++;
        stats.bytesSavedImages += saved;
        if (res.ext === ext) {
          files[key] = res.bytes;
        } else {
          const slash = key.lastIndexOf("/");
          const dir = key.slice(0, slash);
          const stem = key.slice(slash + 1).replace(/\.[^.]+$/, "");
          const nextPath = uniqueMediaPath(files, dir, stem, res.ext);
          delete files[key];
          files[nextPath] = res.bytes;
          addedExts.add(res.ext);
          removedPaths.push(key);
          // Point both this key and any deduped aliases pointing to this key to nextPath
          remap.set(key, nextPath);
          for (const [alias, target] of remap.entries()) {
            if (target === key) remap.set(alias, nextPath);
          }
        }
      } catch {
        // Keep original image on any decode/encode error
      }
    }
  }

  // 5. Rewrite .rels targets for deduplicated & re-encoded media
  if (remap.size > 0) {
    for (const relsKey of relsKeys) {
      if (!files[relsKey]) continue;
      const owner = ownerPathFromRels(relsKey);
      const updated = rewriteRelsXml(TEXT_DEC.decode(files[relsKey]), owner, remap);
      if (updated !== null) files[relsKey] = strToU8(updated);
    }
  }

  // 6. Update [Content_Types].xml if extensions were added or parts removed
  if ((addedExts.size > 0 || removedPaths.length > 0) && files["[Content_Types].xml"]) {
    const updatedCt = ensureContentTypes(TEXT_DEC.decode(files["[Content_Types].xml"]), addedExts, removedPaths);
    files["[Content_Types].xml"] = strToU8(updatedCt);
  }

  // 7. Re-pack with level-9 DEFLATE on XML/rels and level-0 on already-compressed media
  report?.("Compressing presentation…");
  const zipInput = Object.create(null);
  for (const [key, data] of Object.entries(files)) {
    if (!data) continue;
    zipInput[key] = /\.(xml|rels)$/i.test(key) ? [data, { level: xmlLevel }] : [data, { level: 0 }];
  }
  const packed = zipSync(zipInput, { level: 0 });
  stats.optimizedSize = packed.byteLength;

  // Safety check: if optimization somehow didn't reduce size and removed nothing, return original bytes
  if (
    packed.byteLength >= originalSize &&
    stats.orphansRemoved === 0 &&
    stats.duplicatesMerged === 0 &&
    stats.imagesReencoded === 0
  ) {
    return { bytes: raw, stats: { ...stats, optimizedSize: originalSize } };
  }
  return { bytes: packed, stats };
}
