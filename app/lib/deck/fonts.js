const FONTS_API = (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/api/fonts";
const GENERIC_FAMILIES = new Set([
  "", "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "inherit", "initial",
]);

const installedKeys = new Set();
const resolvedCache = new Map();
export const unresolvedFonts = new Set();

function parseXml(bytes) {
  if (!bytes) return null;
  try {
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
    if (doc.doctype || doc.getElementsByTagName("parsererror").length) return null;
    return doc;
  } catch {
    return null;
  }
}

function allNS(root, localName) {
  return Array.from(root?.getElementsByTagNameNS("*", localName) || []);
}

function cleanTypeface(raw) {
  if (!raw) return "";
  return raw.trim().replace(/^['"]|['"]$/g, "");
}

export function readThemeFonts(pkg) {
  const theme = { mjLt: "", mnLt: "", mjEa: "", mnEa: "", mjCs: "", mnCs: "" };
  for (const key of Object.keys(pkg.files)) {
    if (!/^ppt\/theme\/theme\d*\.xml$/i.test(key)) continue;
    const doc = parseXml(pkg.files[key]);
    if (!doc) continue;
    const major = allNS(doc, "majorFont")[0];
    const minor = allNS(doc, "minorFont")[0];
    if (major) {
      theme.mjLt = theme.mjLt || cleanTypeface(allNS(major, "latin")[0]?.getAttribute("typeface"));
      theme.mjEa = theme.mjEa || cleanTypeface(allNS(major, "ea")[0]?.getAttribute("typeface"));
      theme.mjCs = theme.mjCs || cleanTypeface(allNS(major, "cs")[0]?.getAttribute("typeface"));
    }
    if (minor) {
      theme.mnLt = theme.mnLt || cleanTypeface(allNS(minor, "latin")[0]?.getAttribute("typeface"));
      theme.mnEa = theme.mnEa || cleanTypeface(allNS(minor, "ea")[0]?.getAttribute("typeface"));
      theme.mnCs = theme.mnCs || cleanTypeface(allNS(minor, "cs")[0]?.getAttribute("typeface"));
    }
  }
  return theme;
}

export function extractSlideFonts(pkg, slideIndex) {
  const theme = readThemeFonts(pkg);
  const fonts = new Set();
  const embedded = new Set();

  const presDoc = parseXml(pkg.files["ppt/presentation.xml"]);
  if (presDoc) {
    for (const el of allNS(presDoc, "embeddedFont")) {
      const f = cleanTypeface(allNS(el, "font")[0]?.getAttribute("typeface"));
      if (f) embedded.add(f.toLowerCase());
    }
  }

  for (const f of [theme.mjLt, theme.mnLt]) {
    if (f && !GENERIC_FAMILIES.has(f.toLowerCase())) fonts.add(f);
  }
  const slidePath = pkg.slides?.[slideIndex];
  if (slidePath && pkg.files[slidePath]) {
    collectFontsFromXml(parseXml(pkg.files[slidePath]), theme, fonts);
  }
  return { all: Array.from(fonts), embedded, theme };
}

export function resolveThemeToken(typeface, theme) {
  const t = cleanTypeface(typeface);
  if (!t) return "";
  if (t === "+mj-lt") return theme.mjLt || "Calibri";
  if (t === "+mn-lt") return theme.mnLt || "Calibri";
  if (t === "+mj-ea") return theme.mjEa || "";
  if (t === "+mn-ea") return theme.mnEa || "";
  if (t === "+mj-cs") return theme.mjCs || "";
  if (t === "+mn-cs") return theme.mnCs || "";
  if (t.startsWith("+")) return "";
  return t;
}

function collectFontsFromXml(doc, theme, outSet) {
  if (!doc) return;
  for (const tag of ["latin", "ea", "cs", "sym", "font"]) {
    for (const el of allNS(doc, tag)) {
      const resolved = resolveThemeToken(el.getAttribute("typeface"), theme);
      if (resolved && !GENERIC_FAMILIES.has(resolved.toLowerCase())) {
        outSet.add(resolved);
      }
    }
  }
}

export function extractPptxFonts(pkg) {
  const theme = readThemeFonts(pkg);
  const all = new Set();
  const embedded = new Set();

  // Check embedded fonts in presentation.xml
  const presDoc = parseXml(pkg.files["ppt/presentation.xml"]);
  if (presDoc) {
    for (const el of allNS(presDoc, "embeddedFont")) {
      const f = cleanTypeface(allNS(el, "font")[0]?.getAttribute("typeface"));
      if (f) embedded.add(f.toLowerCase());
    }
  }

  // Theme fonts themselves
  for (const f of [theme.mjLt, theme.mnLt]) {
    if (f && !GENERIC_FAMILIES.has(f.toLowerCase())) all.add(f);
  }

  // Masters and layouts
  for (const key of Object.keys(pkg.files)) {
    if (/^ppt\/(slideMasters|slideLayouts)\/.*\.xml$/i.test(key)) {
      collectFontsFromXml(parseXml(pkg.files[key]), theme, all);
    }
  }

  // Individual slides
  const perSlide = new Map();
  pkg.slides.forEach((slidePath, idx) => {
    const slideFonts = new Set();
    if (theme.mjLt) slideFonts.add(theme.mjLt);
    if (theme.mnLt) slideFonts.add(theme.mnLt);
    collectFontsFromXml(parseXml(pkg.files[slidePath]), theme, slideFonts);
    for (const f of slideFonts) all.add(f);
    perSlide.set(idx, slideFonts);
  });

  return { all: Array.from(all), embedded, theme, perSlide };
}

export function extractNodeFonts(node, theme) {
  const fonts = new Set();
  if (!node) return fonts;
  for (const tag of ["latin", "ea", "cs", "sym"]) {
    for (const el of allNS(node, tag)) {
      const resolved = resolveThemeToken(el.getAttribute("typeface"), theme);
      if (resolved && !GENERIC_FAMILIES.has(resolved.toLowerCase())) {
        fonts.add(resolved);
      }
    }
  }
  // If no explicit font on the runs, it inherits from theme minor/major font
  if (fonts.size === 0) {
    const ph = allNS(node, "ph")[0];
    const phType = ph?.getAttribute("type") || "";
    const inherited = /^(title|ctrTitle)$/i.test(phType) ? theme.mjLt : theme.mnLt;
    if (inherited) fonts.add(inherited);
  }
  return fonts;
}

export async function queryFontApi(family) {
  const key = family.trim().toLowerCase();
  if (resolvedCache.has(key)) return resolvedCache.get(key);
  const promise = fetch(`${FONTS_API}?v=3&family=${encodeURIComponent(family)}`, { cache: "no-store" })
    .then(r => (r.ok ? r.json() : { found: false, family, suggestions: ["Inter", "Roboto", "Open Sans"] }))
    .catch(() => ({ found: false, family, suggestions: ["Inter", "Roboto", "Open Sans"] }));
  resolvedCache.set(key, promise);
  return promise;
}

export async function fetchFontCatalog() {
  try {
    const res = await fetch(`${FONTS_API}?catalog=1`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.fonts || [];
  } catch {
    return [];
  }
}

export async function installFacesAs(targetFamily, faces) {
  if (typeof document === "undefined" || !("FontFace" in globalThis) || !faces?.length) return;
  const cleanFamily = targetFamily.trim().replace(/^['"]|['"]$/g, "");
  const has400 = faces.some(f => (f.weight || "400") === "400" && (f.style || "normal") === "normal");
  const primaryNormal = !has400
    ? faces
        .filter(f => (f.style || "normal") === "normal")
        .sort((a, b) => Number(a.weight || 400) - Number(b.weight || 400))[0]
    : null;
  const list = primaryNormal
    ? [...faces, { ...primaryNormal, weight: "400" }]
    : faces;
  await Promise.all(
    list.map(async face => {
      const dedupKey = `${cleanFamily.toLowerCase()}|${face.weight}|${face.style}|${face.file}`;
      if (installedKeys.has(dedupKey)) return;
      installedKeys.add(dedupKey);
      try {
        const res = await fetch(`${FONTS_API}?file=${encodeURIComponent(face.file)}`);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const descriptors = { weight: face.weight || "400", style: face.style || "normal" };
        if (face.unicodeRange) descriptors.unicodeRange = face.unicodeRange;
        const ff = new FontFace(cleanFamily, buf, descriptors);
        await ff.load();
        document.fonts.add(ff);
      } catch {
        installedKeys.delete(dedupKey);
      }
    })
  );
  await document.fonts.ready;
}

export async function installCustomFontBytes(targetFamily, bytes) {
  if (typeof document === "undefined" || !("FontFace" in globalThis)) return false;
  const cleanFamily = targetFamily.trim().replace(/^['"]|['"]$/g, "");
  try {
    const copy = bytes instanceof Uint8Array ? bytes.slice().buffer : bytes;
    const ff = new FontFace(cleanFamily, copy);
    await ff.load();
    document.fonts.add(ff);
    await document.fonts.ready;
    return true;
  } catch {
    return false;
  }
}

export function bytesToBase64(bytes) {
  let binary = "";
  const u8 = new Uint8Array(bytes);
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const u8 = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i);
  return u8;
}

export async function resolvePptxFontsForUpload(pkg, report) {
  const { all, embedded } = extractPptxFonts(pkg);
  const toCheck = all.filter(f => !embedded.has(f.toLowerCase()));
  if (!toCheck.length) return { resolved: [], missing: [] };

  report?.(`Checking ${toCheck.length} font${toCheck.length === 1 ? "" : "s"}…`);
  const resolved = [];
  const missing = [];

  // Process in batches of 6 so we don't overwhelm the server
  for (let i = 0; i < toCheck.length; i += 6) {
    const batch = toCheck.slice(i, i + 6);
    const results = await Promise.all(batch.map(f => queryFontApi(f)));
    for (const res of results) {
      if (res.found) resolved.push(res);
      else missing.push({ family: res.family, suggestions: res.suggestions || ["Inter", "Roboto", "Open Sans"] });
    }
  }
  return { resolved, missing };
}

export async function loadDeckFonts(pkg, fontState, slideIndex) {
  const state = fontState || { uploaded: {}, mapped: {}, ignored: [] };
  const { all, embedded } = typeof slideIndex === "number"
    ? extractSlideFonts(pkg, slideIndex)
    : extractPptxFonts(pkg);
  const tasks = [];

  // 1. Install user-uploaded custom fonts
  for (const [family, b64] of Object.entries(state.uploaded || {})) {
    tasks.push(installCustomFontBytes(family, base64ToBytes(b64)));
  }

  // 2. Install user-mapped ("pick most similar font") fonts
  for (const [originalFamily, googleFamily] of Object.entries(state.mapped || {})) {
    tasks.push(
      queryFontApi(googleFamily).then(res => {
        if (res.found && res.faces) return installFacesAs(originalFamily, res.faces);
      })
    );
  }

  // 3. On-demand download & install all other used fonts (Google Fonts & PowerPoint equivalents)
  const handled = new Set([
    ...embedded,
    ...Object.keys(state.uploaded || {}).map(k => k.toLowerCase()),
    ...Object.keys(state.mapped || {}).map(k => k.toLowerCase()),
    ...(state.ignored || []).map(k => k.toLowerCase()),
  ]);

  const toFetch = all.filter(f => !handled.has(f.toLowerCase()));
  for (const family of toFetch) {
    tasks.push(
      queryFontApi(family).then(res => {
        if (res.found && res.faces) {
          unresolvedFonts.delete(family.toLowerCase());
          return installFacesAs(family, res.faces);
        }
        unresolvedFonts.add(family.toLowerCase());
      })
    );
  }

  await Promise.all(tasks);
}
