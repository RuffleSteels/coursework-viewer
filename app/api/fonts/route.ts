import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile, stat, copyFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, extname } from "node:path";
import { POPULAR_GOOGLE_FONTS, resolveNativeFont, suggestSimilarFonts } from "@/app/lib/fonts-catalog";

const FONTS_DIR = join(process.cwd(), "data", "fonts");
const MODERN_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const LOCAL_FONT_DIRS = [
  "/Applications/Microsoft PowerPoint.app/Contents/Resources/DFonts",
  join(homedir(), "Library", "Fonts"),
  "/Library/Fonts",
  "/System/Library/Fonts/Supplemental",
];

// Classic Microsoft Office 8.3 / abbreviated font filename prefixes
const LOCAL_FONT_ALIASES: Record<string, string[]> = {
  "calibrilight": ["calibril"],
  "timesnewroman": ["timesnewroman", "times"],
  "couriernew": ["couriernew", "cour"],
  "comicsansms": ["comicsansms", "comic"],
  "trebuchetms": ["trebuchetms", "trebuc"],
  "arialblack": ["arialblack", "ariblk"],
  "arialnarrow": ["arialnarrow", "arialn"],
  "palatinolinotype": ["palatinolinotype", "pala"],
  "bookantiqua": ["bookantiqua", "bkant"],
  "centurygothic": ["centurygothic", "gothic"],
  "franklingothicmedium": ["franklingothicmedium", "framd"],
  "lucidasans": ["lucidasans", "lsans"],
  "lucidaconsole": ["lucidaconsole", "lucon"],
};

const WEIGHT_SUFFIX_MAP: Array<{ re: RegExp; weight: number }> = [
  { re: /\s+(thin|hairline)$/i, weight: 100 },
  { re: /\s+(extralight|extra\s*light|ultralight|ultra\s*light)$/i, weight: 200 },
  { re: /\s+light$/i, weight: 300 },
  { re: /\s+(regular|normal|book|roman)$/i, weight: 400 },
  { re: /\s+medium$/i, weight: 500 },
  { re: /\s+(semibold|semi\s*bold|demibold|demi\s*bold|demi)$/i, weight: 600 },
  { re: /\s+bold$/i, weight: 700 },
  { re: /\s+(extrabold|extra\s*bold|ultrabold|ultra\s*bold)$/i, weight: 800 },
  { re: /\s+(black|heavy)$/i, weight: 900 },
];

function stripWeightSuffix(family: string): { base: string; preferredWeight: number | null } {
  const trimmed = family.trim();
  for (const { re, weight } of WEIGHT_SUFFIX_MAP) {
    if (re.test(trimmed)) {
      return { base: trimmed.replace(re, "").trim(), preferredWeight: weight };
    }
  }
  return { base: trimmed, preferredWeight: null };
}

interface CachedFace {
  weight: string;
  style: string;
  unicodeRange?: string;
  file: string;
}

interface CachedManifest {
  found: boolean;
  family: string;
  resolvedFamily?: string;
  source?: "google" | "bunny" | "fontsource" | "native-equivalent" | "local-powerpoint";
  faces?: CachedFace[];
  suggestions?: string[];
  checkedAt: number;
}

function slugify(name: string, localMode: boolean) {
  return createHash("sha256")
    .update((localMode ? "local-v3:" : "web-v3:") + name.trim().toLowerCase())
    .digest("hex")
    .slice(0, 24);
}

function normalizeFontKey(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// 1. Local macOS / PowerPoint / User font search
async function findLocalPowerPointFont(requestedFamily: string): Promise<CachedFace[] | null> {
  if (process.env.LOCAL_POWERPOINT !== "1" || process.platform !== "darwin") return null;

  const baseNorm = normalizeFontKey(requestedFamily);
  if (!baseNorm) return null;
  const prefixes = LOCAL_FONT_ALIASES[baseNorm] || [baseNorm];

  const matched: Array<{ fullPath: string; ext: string; weight: string; style: string }> = [];

  for (const dir of LOCAL_FONT_DIRS) {
    const entries = await readdir(dir).catch(() => null);
    if (!entries) continue;
    for (const name of entries) {
      const ext = extname(name).toLowerCase();
      if (ext !== ".ttf" && ext !== ".otf") continue;
      const stem = name.slice(0, -ext.length);
      const norm = normalizeFontKey(stem);

      const prefix = prefixes.find(p => norm.startsWith(p));
      if (!prefix) continue;
      const suffix = norm.slice(prefix.length);
      let weight = "400";
      let style = "normal";

      if (suffix === "" || suffix === "regular" || suffix === "mt") {
        weight = "400"; style = "normal";
      } else if (suffix === "bold" || suffix === "bd" || suffix === "b" || suffix === "mtbold") {
        weight = "700"; style = "normal";
      } else if (suffix === "italic" || suffix === "i" || suffix === "it" || suffix === "mtitalic" || suffix === "oblique") {
        weight = "400"; style = "italic";
      } else if (suffix === "bolditalic" || suffix === "bi" || suffix === "z" || suffix === "bditalic" || suffix === "mtbolditalic") {
        weight = "700"; style = "italic";
      } else {
        continue;
      }
      matched.push({ fullPath: join(dir, name), ext, weight, style });
    }
    if (matched.length > 0) break;
  }

  if (matched.length === 0) return null;

  const byVariant = new Map<string, typeof matched[0]>();
  for (const item of matched) {
    const key = `${item.weight}|${item.style}`;
    if (!byVariant.has(key)) byVariant.set(key, item);
  }

  const cachedFaces: CachedFace[] = [];
  for (const item of byVariant.values()) {
    const fileHash = createHash("sha256").update(item.fullPath).digest("hex").slice(0, 24);
    const fileName = `${fileHash}${item.ext}`;
    const destPath = join(FONTS_DIR, fileName);
    const exists = await stat(destPath).then(() => true, () => false);
    if (!exists) await copyFile(item.fullPath, destPath).catch(() => {});
    cachedFaces.push({ weight: item.weight, style: item.style, file: fileName });
  }
  return cachedFaces.length ? cachedFaces : null;
}

function parseCssFontFaces(
  css: string,
  allowedHostPrefix: string,
  baseUrl?: string
): Array<{ weight: string; style: string; unicodeRange?: string; url: string }> {
  const faces: Array<{ weight: string; style: string; unicodeRange?: string; url: string }> = [];
  const blocks = css.match(/@font-face\s*\{[^}]*\}/g) || [];
  for (const block of blocks) {
    const urlMatch = block.match(/url\(([^)]+)\)\s*format\(['"]?woff2['"]?\)/i) || block.match(/url\(([^)]+)\)/i);
    if (!urlMatch) continue;
    let url = urlMatch[1].trim().replace(/^['"]|['"]$/g, "");
    if (baseUrl && !url.startsWith("http")) {
      try { url = new URL(url, baseUrl).href; } catch { continue; }
    }
    if (!url.startsWith(allowedHostPrefix)) continue;
    const weightMatch = block.match(/font-weight\s*:\s*([^;]+)/i);
    const styleMatch = block.match(/font-style\s*:\s*([^;]+)/i);
    const rangeMatch = block.match(/unicode-range\s*:\s*([^;]+)/i);
    const range = rangeMatch ? rangeMatch[1].trim() : undefined;
    if (range && !/U\+0000|U\+0100|U\+0020/i.test(range)) continue;
    faces.push({
      weight: weightMatch ? weightMatch[1].trim() : "400",
      style: styleMatch ? styleMatch[1].trim() : "normal",
      unicodeRange: range,
      url,
    });
  }
  return faces;
}

async function fetchGoogleFontCss(googleFamily: string, preferredWeight: number | null): Promise<string | null> {
  const encoded = encodeURIComponent(googleFamily).replace(/%20/g, "+");
  const w = preferredWeight || 400;
  const boldW = preferredWeight ? Math.min(900, preferredWeight + 200) : 700;
  const urls = preferredWeight
    ? [
        `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,${w};0,${boldW};1,${w};1,${boldW}&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}:wght@${w};${boldW}&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}:wght@${w}&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
      ]
    : [
        `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,700;1,400;1,700&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`,
        `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
      ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": MODERN_UA }, signal: AbortSignal.timeout(7000) });
      if (res.ok) {
        const text = await res.text();
        if (text.includes("@font-face")) return text;
      }
      if (res.status === 404) return null;
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchBunnyFontCss(family: string, preferredWeight: number | null): Promise<string | null> {
  const slug = family.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return null;
  const w = preferredWeight || 400;
  const urls = [
    `https://fonts.bunny.net/css?family=${slug}:${w},700,${w}i,700i`,
    `https://fonts.bunny.net/css?family=${slug}:${w},700`,
    `https://fonts.bunny.net/css?family=${slug}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": MODERN_UA }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const text = await res.text();
        if (text.includes("@font-face")) return text;
      }
      if (res.status === 404) return null;
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchFontsourceCss(family: string, preferredWeight: number | null): Promise<{ css: string; baseUrl: string } | null> {
  const slug = family.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return null;
  const w = preferredWeight || 400;
  const urls = [
    `https://cdn.jsdelivr.net/npm/@fontsource/${slug}/${w}.css`,
    `https://cdn.jsdelivr.net/npm/@fontsource/${slug}/index.css`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": MODERN_UA }, signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const text = await res.text();
        if (text.includes("@font-face")) return { css: text, baseUrl: url };
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function downloadFaces(
  rawFaces: Array<{ weight: string; style: string; unicodeRange?: string; url: string }>,
  preferredWeight: number | null
): Promise<CachedFace[]> {
  const cachedFaces: CachedFace[] = [];
  for (const face of rawFaces) {
    const fileHash = createHash("sha256").update(face.url).digest("hex").slice(0, 24);
    const fileName = `${fileHash}.woff2`;
    const filePath = join(FONTS_DIR, fileName);
    const exists = await stat(filePath).then(() => true, () => false);
    if (!exists) {
      try {
        const res = await fetch(face.url, { headers: { "User-Agent": MODERN_UA }, signal: AbortSignal.timeout(10000) });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 100 || buf.length > 10 * 1024 * 1024) continue;
        await writeFile(filePath, buf, { mode: 0o644 });
      } catch {
        continue;
      }
    }
    // If the PPTX requested a weight-suffixed name like "Red Hat Display Medium",
    // map the preferred weight (500) to CSS "400" so normal canvas text renders at Medium weight!
    let mappedWeight = face.weight;
    if (preferredWeight) {
      const numW = Number(face.weight);
      if (numW === preferredWeight) mappedWeight = "400";
      else if (numW > preferredWeight) mappedWeight = "700";
    }
    cachedFaces.push({
      weight: mappedWeight,
      style: face.style,
      unicodeRange: face.unicodeRange,
      file: fileName,
    });
  }
  return cachedFaces;
}

async function resolveAndCacheFont(requestedFamily: string): Promise<CachedManifest> {
  await mkdir(FONTS_DIR, { recursive: true, mode: 0o755 });
  const localMode = process.env.LOCAL_POWERPOINT === "1" && process.platform === "darwin";
  const slug = slugify(requestedFamily, localMode);
  const manifestPath = join(FONTS_DIR, `manifest-${slug}.json`);

  const cachedRaw = await readFile(manifestPath, "utf8").catch(() => null);
  if (cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as CachedManifest;
      if (parsed.found || Date.now() - parsed.checkedAt < 30 * 60 * 1000) {
        return parsed;
      }
    } catch { /* ignore */ }
  }

  // 1. Local macOS PowerPoint / User / System fonts
  if (localMode) {
    const localFaces = await findLocalPowerPointFont(requestedFamily);
    if (localFaces && localFaces.length > 0) {
      const manifest: CachedManifest = {
        found: true, family: requestedFamily, resolvedFamily: requestedFamily,
        source: "local-powerpoint", faces: localFaces, checkedAt: Date.now(),
      };
      await writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o644 }).catch(() => {});
      return manifest;
    }
  }

  const { base, preferredWeight } = stripWeightSuffix(requestedFamily);
  const nativeEquiv = resolveNativeFont(requestedFamily);

  // Build ordered search candidates: exact name -> weight-stripped base -> native PowerPoint equivalent
  const searchNames: Array<{ name: string; weight: number | null; isNativeMap: boolean }> = [];
  if (!nativeEquiv) {
    searchNames.push({ name: requestedFamily, weight: null, isNativeMap: false });
    if (base.toLowerCase() !== requestedFamily.toLowerCase()) {
      searchNames.push({ name: base, weight: preferredWeight, isNativeMap: false });
    }
  } else {
    searchNames.push({ name: nativeEquiv, weight: preferredWeight, isNativeMap: true });
  }

  // 2. Search Google Fonts CSS2 API
  for (const cand of searchNames) {
    const css = await fetchGoogleFontCss(cand.name, cand.weight);
    if (!css) continue;
    const rawFaces = parseCssFontFaces(css, "https://fonts.gstatic.com/");
    const cachedFaces = await downloadFaces(rawFaces, cand.weight);
    if (cachedFaces.length > 0) {
      const manifest: CachedManifest = {
        found: true, family: requestedFamily, resolvedFamily: cand.name,
        source: cand.isNativeMap ? "native-equivalent" : "google",
        faces: cachedFaces, checkedAt: Date.now(),
      };
      await writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o644 }).catch(() => {});
      return manifest;
    }
  }

  // 3. Search Bunny Fonts API
  for (const cand of searchNames) {
    const css = await fetchBunnyFontCss(cand.name, cand.weight);
    if (!css) continue;
    const rawFaces = parseCssFontFaces(css, "https://fonts.bunny.net/");
    const cachedFaces = await downloadFaces(rawFaces, cand.weight);
    if (cachedFaces.length > 0) {
      const manifest: CachedManifest = {
        found: true, family: requestedFamily, resolvedFamily: cand.name,
        source: "bunny", faces: cachedFaces, checkedAt: Date.now(),
      };
      await writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o644 }).catch(() => {});
      return manifest;
    }
  }

  // 4. Search Fontsource CDN (jsDelivr)
  for (const cand of searchNames) {
    const fsRes = await fetchFontsourceCss(cand.name, cand.weight);
    if (!fsRes) continue;
    const rawFaces = parseCssFontFaces(fsRes.css, "https://cdn.jsdelivr.net/", fsRes.baseUrl);
    const cachedFaces = await downloadFaces(rawFaces, cand.weight);
    if (cachedFaces.length > 0) {
      const manifest: CachedManifest = {
        found: true, family: requestedFamily, resolvedFamily: cand.name,
        source: "fontsource", faces: cachedFaces, checkedAt: Date.now(),
      };
      await writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o644 }).catch(() => {});
      return manifest;
    }
  }

  const notFound: CachedManifest = {
    found: false,
    family: requestedFamily,
    suggestions: suggestSimilarFonts(requestedFamily),
    checkedAt: Date.now(),
  };
  await writeFile(manifestPath, JSON.stringify(notFound), { mode: 0o644 }).catch(() => {});
  return notFound;
}

export async function GET(req: Request) {
  const url = new URL(req.url);

  if (url.searchParams.get("catalog") === "1") {
    return Response.json(
      { fonts: POPULAR_GOOGLE_FONTS },
      { headers: { "Cache-Control": "public, max-age=86400" } }
    );
  }

  const file = url.searchParams.get("file");
  if (file) {
    if (!/^[a-f0-9]{24}\.(woff2|ttf|otf)$/.test(file)) {
      return new Response(null, { status: 400 });
    }
    const bytes = await readFile(join(FONTS_DIR, file)).catch(() => null);
    if (!bytes) return new Response(null, { status: 404 });
    const contentType = file.endsWith(".ttf")
      ? "font/ttf"
      : file.endsWith(".otf")
        ? "font/otf"
        : "font/woff2";
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  const family = (url.searchParams.get("family") || "").trim();
  if (!family || family.length > 100 || /[\x00-\x1f<>\\/]/.test(family)) {
    return Response.json({ error: "Invalid font family" }, { status: 400 });
  }

  const manifest = await resolveAndCacheFont(family);
  return Response.json(manifest, {
    headers: { "Cache-Control": "no-store" },
  });
}
