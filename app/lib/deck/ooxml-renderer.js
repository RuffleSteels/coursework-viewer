import { unzipSync } from "fflate";

const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const EMU_PER_PT = 12700;

const PRESET_COLORS = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff",
  yellow: "#ffff00", cyan: "#00ffff", magenta: "#ff00ff", gray: "#808080", grey: "#808080",
  dkGray: "#a9a9a9", ltGray: "#d3d3d3", orange: "#ffa500", purple: "#800080", navy: "#000080",
  teal: "#008080", maroon: "#800000", olive: "#808000", silver: "#c0c0c0", lime: "#00ff00",
  aqua: "#00ffff", fuchsia: "#ff00ff", medGray: "#a9a9a9",
};

function allNS(root, name) {
  return Array.from(root?.getElementsByTagNameNS("*", name) || []);
}
function firstNS(root, name) {
  return allNS(root, name)[0] || null;
}
function directChild(el, localName) {
  if (!el) return null;
  for (const ch of el.children) if (ch.localName === localName) return ch;
  return null;
}
function directChildren(el, localName) {
  if (!el) return [];
  const out = [];
  for (const ch of el.children) if (ch.localName === localName) out.push(ch);
  return out;
}
function relAttr(el, name) {
  return el?.getAttributeNS(REL_NS, name) || el?.getAttribute("r:" + name) || null;
}
function relsPathOf(path) {
  return path.replace(/([^/]+)$/, "_rels/$1.rels");
}
function resolveRelTarget(basePath, relsDoc, id) {
  if (!relsDoc || !id) return null;
  const rel = allNS(relsDoc, "Relationship").find(r => r.getAttribute("Id") === id);
  if (!rel || rel.getAttribute("TargetMode") === "External") return null;
  try {
    const url = new URL(rel.getAttribute("Target"), "https://package.invalid/" + basePath);
    if (url.origin === "https://package.invalid") return decodeURIComponent(url.pathname.slice(1));
  } catch { /* ignore */ }
  return null;
}
function parseXml(bytes) {
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  if (doc.doctype || firstNS(doc, "parsererror")) return null;
  return doc;
}

// ─── Color Resolution & Transforms (OOXML ECMA-376) ──────────────────────────

function hexToRgb(hex) {
  const h = hex.replace(/^#/, "");
  if (h.length !== 6) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = t => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(h + 1 / 3) * 255),
    Math.round(hue2rgb(h) * 255),
    Math.round(hue2rgb(h - 1 / 3) * 255),
  ];
}

function resolveColorNode(container, theme, clrMap, phClr) {
  if (!container) return null;
  let clrEl = directChild(container, "srgbClr")
    || directChild(container, "schemeClr")
    || directChild(container, "sysClr")
    || directChild(container, "prstClr");
  if (!clrEl) return null;

  let hex = null;
  if (clrEl.localName === "srgbClr") {
    hex = "#" + (clrEl.getAttribute("val") || "000000");
  } else if (clrEl.localName === "sysClr") {
    hex = "#" + (clrEl.getAttribute("lastClr") || "000000");
  } else if (clrEl.localName === "prstClr") {
    hex = PRESET_COLORS[clrEl.getAttribute("val")] || "#000000";
  } else if (clrEl.localName === "schemeClr") {
    const raw = clrEl.getAttribute("val") || "";
    if (raw === "phClr") {
      hex = phClr || "#000000";
    } else {
      const mapped = clrMap[raw] || raw;
      hex = theme.colors[mapped] || theme.colors[raw] || "#000000";
    }
  }
  if (!hex) return null;

  let [r, g, b] = hexToRgb(hex);
  let alpha = 1;

  for (const mod of clrEl.children) {
    const val = Number(mod.getAttribute("val")) / 100000;
    if (!Number.isFinite(val)) continue;
    switch (mod.localName) {
      case "alpha": alpha = Math.max(0, Math.min(1, val)); break;
      case "lumMod": {
        const [h, s, l] = rgbToHsl(r, g, b);
        [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l * val)));
        break;
      }
      case "lumOff": {
        const [h, s, l] = rgbToHsl(r, g, b);
        [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l + val)));
        break;
      }
      case "tint": {
        r = Math.round(r * val + 255 * (1 - val));
        g = Math.round(g * val + 255 * (1 - val));
        b = Math.round(b * val + 255 * (1 - val));
        break;
      }
      case "shade": {
        r = Math.round(r * val);
        g = Math.round(g * val);
        b = Math.round(b * val);
        break;
      }
      case "satMod": {
        const [h, s, l] = rgbToHsl(r, g, b);
        [r, g, b] = hslToRgb(h, Math.max(0, Math.min(1, s * val)), l);
        break;
      }
    }
  }

  return alpha < 0.999 ? `rgba(${r},${g},${b},${alpha.toFixed(3)})` : `rgb(${r},${g},${b})`;
}

// ─── Theme / Master / Layout Parser ──────────────────────────────────────────

function parseTheme(themeDoc) {
  const colors = {
    dk1: "#000000", lt1: "#ffffff", dk2: "#1f497d", lt2: "#eeece1",
    accent1: "#4f81bd", accent2: "#c0504d", accent3: "#9bbb59",
    accent4: "#8064a2", accent5: "#4bacc6", accent6: "#f79646",
    hlink: "#0000ff", folHlink: "#800080",
  };
  const fonts = { mjLt: "Calibri Light", mnLt: "Calibri" };
  if (!themeDoc) return { colors, fonts };

  const clrScheme = firstNS(themeDoc, "clrScheme");
  if (clrScheme) {
    for (const ch of clrScheme.children) {
      const srgb = directChild(ch, "srgbClr");
      const sys = directChild(ch, "sysClr");
      if (srgb?.getAttribute("val")) colors[ch.localName] = "#" + srgb.getAttribute("val");
      else if (sys?.getAttribute("lastClr")) colors[ch.localName] = "#" + sys.getAttribute("lastClr");
    }
  }
  const major = firstNS(themeDoc, "majorFont");
  const minor = firstNS(themeDoc, "minorFont");
  const mj = directChild(major, "latin")?.getAttribute("typeface");
  const mn = directChild(minor, "latin")?.getAttribute("typeface");
  if (mj) fonts.mjLt = mj;
  if (mn) fonts.mnLt = mn;
  return { colors, fonts };
}

function parseClrMap(masterDoc) {
  const map = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", accent1: "accent1", accent2: "accent2", accent3: "accent3", accent4: "accent4", accent5: "accent5", accent6: "accent6", hlink: "hlink", folHlink: "folHlink" };
  const el = firstNS(masterDoc, "clrMap");
  if (el) {
    for (const attr of Array.from(el.attributes)) {
      map[attr.localName] = attr.value;
    }
  }
  return map;
}

function resolveTypeface(raw, theme) {
  if (!raw) return null;
  const t = raw.trim();
  if (!t) return null;
  if (t === "+mj-lt" || t === "+mj-ea" || t === "+mj-cs") return theme.fonts.mjLt;
  if (t === "+mn-lt" || t === "+mn-ea" || t === "+mn-cs") return theme.fonts.mnLt;
  if (t.startsWith("+")) return null;
  return t;
}

// Extract style attributes from an <a:rPr> or <a:defRPr> element
function parseRunProps(el, theme, clrMap) {
  if (!el) return {};
  const out = {};
  const sz = el.getAttribute("sz");
  if (sz !== null) out.sizePt = Number(sz) / 100;
  const b = el.getAttribute("b");
  if (b !== null) out.bold = b === "1" || b === "true";
  const it = el.getAttribute("i");
  if (it !== null) out.italic = it === "1" || it === "true";
  const u = el.getAttribute("u");
  if (u !== null) out.underline = u !== "none";
  const strike = el.getAttribute("strike");
  if (strike !== null) out.strike = strike !== "noStrike";
  const baseline = el.getAttribute("baseline");
  if (baseline !== null) out.baseline = Number(baseline) / 100000;
  const cap = el.getAttribute("cap");
  if (cap !== null) out.cap = cap;
  const spc = el.getAttribute("spc");
  if (spc !== null) out.spcPt = Number(spc) / 100;

  const solidFill = directChild(el, "solidFill");
  if (solidFill) {
    const c = resolveColorNode(solidFill, theme, clrMap);
    if (c) out.color = c;
  }
  const highlight = directChild(el, "highlight");
  if (highlight) {
    const c = resolveColorNode(highlight, theme, clrMap);
    if (c) out.highlight = c;
  }
  const latin = directChild(el, "latin");
  const tf = resolveTypeface(latin?.getAttribute("typeface"), theme);
  if (tf) out.font = tf;
  return out;
}

function parseSpacingNode(el) {
  if (!el) return null;
  const pct = directChild(el, "spcPct");
  if (pct) return { type: "pct", val: Number(pct.getAttribute("val")) / 100000 };
  const pts = directChild(el, "spcPts");
  if (pts) return { type: "pts", val: Number(pts.getAttribute("val")) / 100 };
  return null;
}

function parseParaProps(el, theme, clrMap) {
  if (!el) return {};
  const out = {};
  const algn = el.getAttribute("algn");
  if (algn) out.align = algn;
  const marL = el.getAttribute("marL");
  if (marL !== null) out.marL = Number(marL);
  const indent = el.getAttribute("indent");
  if (indent !== null) out.indent = Number(indent);

  const lnSpc = parseSpacingNode(directChild(el, "lnSpc"));
  if (lnSpc) out.lnSpc = lnSpc;
  const spcBef = parseSpacingNode(directChild(el, "spcBef"));
  if (spcBef) out.spcBef = spcBef;
  const spcAft = parseSpacingNode(directChild(el, "spcAft"));
  if (spcAft) out.spcAft = spcAft;

  if (directChild(el, "buNone")) out.bullet = { type: "none" };
  else {
    const buChar = directChild(el, "buChar");
    const buAutoNum = directChild(el, "buAutoNum");
    if (buChar) out.bullet = { type: "char", char: buChar.getAttribute("char") || "•" };
    else if (buAutoNum) out.bullet = { type: "num", scheme: buAutoNum.getAttribute("type") || "arabicPeriod", startAt: Number(buAutoNum.getAttribute("startAt") || 1) };
  }
  const buClr = directChild(el, "buClr");
  if (buClr) {
    const c = resolveColorNode(buClr, theme, clrMap);
    if (c) out.bulletColor = c;
  }

  const defRPr = directChild(el, "defRPr");
  if (defRPr) out.defRun = parseRunProps(defRPr, theme, clrMap);
  return out;
}

function extractLevelStyles(listStyleEl, theme, clrMap) {
  const levels = {};
  if (!listStyleEl) return levels;
  const defP = directChild(listStyleEl, "defPPr");
  if (defP) levels[0] = parseParaProps(defP, theme, clrMap);
  for (let i = 1; i <= 9; i++) {
    const lvl = directChild(listStyleEl, `lvl${i}pPr`);
    if (lvl) levels[i] = parseParaProps(lvl, theme, clrMap);
  }
  return levels;
}

function mergeStyle(...layers) {
  const out = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (v !== undefined && v !== null) out[k] = v;
    }
  }
  return out;
}

function getBoxFromXfrm(xfrm) {
  if (!xfrm) return null;
  const off = directChild(xfrm, "off");
  const ext = directChild(xfrm, "ext");
  if (!off || !ext) return null;
  return {
    x: Number(off.getAttribute("x") || 0),
    y: Number(off.getAttribute("y") || 0),
    w: Number(ext.getAttribute("cx") || 0),
    h: Number(ext.getAttribute("cy") || 0),
    rot: Number(xfrm.getAttribute("rot") || 0) / 60000,
    flipH: xfrm.getAttribute("flipH") === "1" || xfrm.getAttribute("flipH") === "true",
    flipV: xfrm.getAttribute("flipV") === "1" || xfrm.getAttribute("flipV") === "true",
  };
}

function findPlaceholderTemplate(doc, type, idx) {
  if (!doc) return null;
  const spTree = firstNS(doc, "spTree");
  if (!spTree) return null;
  let byType = null;
  for (const node of spTree.children) {
    const ph = firstNS(node, "ph");
    if (!ph) continue;
    const pIdx = ph.getAttribute("idx") || "";
    const pType = ph.getAttribute("type") || "";
    if (idx && pIdx === idx) return node;
    if (type && pType === type && !byType) byType = node;
    if (!type && !idx && !pType && !pIdx && !byType) byType = node;
  }
  return byType;
}

// ─── Canvas Path Helpers ─────────────────────────────────────────────────────

function traceShapePath(ctx, geomName, x, y, w, h, spPr) {
  ctx.beginPath();
  if (geomName === "ellipse") {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
    return;
  }
  if (geomName === "roundRect") {
    const avLst = firstNS(spPr, "avLst");
    const gd = avLst && directChild(avLst, "gd");
    const fmla = gd?.getAttribute("fmla") || "";
    const valMatch = fmla.match(/val\s+(\d+)/);
    const adj = valMatch ? Number(valMatch[1]) / 100000 : 0.16667;
    const r = Math.min(w, h) * Math.min(0.5, Math.max(0, adj));
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  if (geomName === "triangle" || geomName === "rtTriangle") {
    if (geomName === "rtTriangle") {
      ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
    } else {
      ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
    }
    return;
  }
  if (geomName === "diamond") {
    ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w / 2, y + h); ctx.lineTo(x, y + h / 2); ctx.closePath();
    return;
  }
  if (geomName === "rightArrow") {
    const head = Math.min(w * 0.35, h * 0.5);
    const barY = y + h * 0.25, barH = h * 0.5;
    ctx.moveTo(x, barY); ctx.lineTo(x + w - head, barY); ctx.lineTo(x + w - head, y);
    ctx.lineTo(x + w, y + h / 2); ctx.lineTo(x + w - head, y + h); ctx.lineTo(x + w - head, barY + barH);
    ctx.lineTo(x, barY + barH); ctx.closePath();
    return;
  }
  if (geomName === "leftArrow") {
    const head = Math.min(w * 0.35, h * 0.5);
    const barY = y + h * 0.25, barH = h * 0.5;
    ctx.moveTo(x + w, barY); ctx.lineTo(x + head, barY); ctx.lineTo(x + head, y);
    ctx.lineTo(x, y + h / 2); ctx.lineTo(x + head, y + h); ctx.lineTo(x + head, barY + barH);
    ctx.lineTo(x + w, barY + barH); ctx.closePath();
    return;
  }
  if (geomName === "line" || geomName === "straightConnector1") {
    ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
    return;
  }
  const custGeom = directChild(spPr, "custGeom");
  if (custGeom) {
    const pathLst = directChild(custGeom, "pathLst");
    const pathEl = pathLst && directChild(pathLst, "path");
    if (pathEl) {
      const pw = Number(pathEl.getAttribute("w") || 1) || 1;
      const ph = Number(pathEl.getAttribute("h") || 1) || 1;
      const sx = w / pw, sy = h / ph;
      for (const cmd of pathEl.children) {
        if (cmd.localName === "moveTo") {
          const pt = directChild(cmd, "pt");
          if (pt) ctx.moveTo(x + Number(pt.getAttribute("x")) * sx, y + Number(pt.getAttribute("y")) * sy);
        } else if (cmd.localName === "lnTo") {
          const pt = directChild(cmd, "pt");
          if (pt) ctx.lineTo(x + Number(pt.getAttribute("x")) * sx, y + Number(pt.getAttribute("y")) * sy);
        } else if (cmd.localName === "cubicBezTo") {
          const pts = directChildren(cmd, "pt");
          if (pts.length === 3) {
            ctx.bezierCurveTo(
              x + Number(pts[0].getAttribute("x")) * sx, y + Number(pts[0].getAttribute("y")) * sy,
              x + Number(pts[1].getAttribute("x")) * sx, y + Number(pts[1].getAttribute("y")) * sy,
              x + Number(pts[2].getAttribute("x")) * sx, y + Number(pts[2].getAttribute("y")) * sy
            );
          }
        } else if (cmd.localName === "close") {
          ctx.closePath();
        }
      }
      return;
    }
  }
  ctx.rect(x, y, w, h);
}

// ─── Main Presentation Class (drop-in replacement for pptx-wasm) ─────────────

export class OoxmlPresentation {
  constructor(bytes) {
    this.files = unzipSync(new Uint8Array(bytes));
    this.presDoc = parseXml(this.files["ppt/presentation.xml"]);
    this.presRels = parseXml(this.files["ppt/_rels/presentation.xml.rels"]);
    if (!this.presDoc || !this.presRels) throw new Error("Invalid PPTX");

    const sldSz = firstNS(this.presDoc, "sldSz");
    this.slideW = Number(sldSz?.getAttribute("cx") || 9144000);
    this.slideH = Number(sldSz?.getAttribute("cy") || 6858000);
    this.slidePaths = allNS(this.presDoc, "sldId")
      .map(el => resolveRelTarget("ppt/presentation.xml", this.presRels, relAttr(el, "id")))
      .filter(Boolean);

    this.imageCache = new Map();
    this.listeners = new Set();
    this.destroyed = false;
  }

  onAssetsReady(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  updatePart(partPath, bytes) {
    if (!partPath) return;
    if (bytes) this.files[partPath] = bytes;
    else delete this.files[partPath];
    if (this.imageCache.has(partPath)) {
      const old = this.imageCache.get(partPath);
      if (old && typeof old.close === "function") old.close();
      this.imageCache.delete(partPath);
    }
  }

  destroy() {
    this.destroyed = true;
    for (const img of this.imageCache.values()) {
      if (img && typeof img.close === "function") img.close();
    }
    this.imageCache.clear();
    this.listeners.clear();
  }

  async #getImage(partPath) {
    if (!partPath || !this.files[partPath]) return null;
    if (this.imageCache.has(partPath)) return this.imageCache.get(partPath);
    try {
      const ext = partPath.split(".").pop()?.toLowerCase() || "";
      const mime = ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : ext === "svg" ? "image/svg+xml" : "image/jpeg";
      const blob = new Blob([this.files[partPath]], { type: mime });
      const bmp = await createImageBitmap(blob);
      this.imageCache.set(partPath, bmp);
      return bmp;
    } catch {
      this.imageCache.set(partPath, null);
      return null;
    }
  }

  #resolveFill(ctx, container, x, y, w, h, relsBase, relsDoc, theme, clrMap, phClr, imagesToLoad) {
    if (!container) return null;
    if (directChild(container, "noFill")) return { type: "none" };
    const solid = directChild(container, "solidFill");
    if (solid) {
      const color = resolveColorNode(solid, theme, clrMap, phClr);
      return color ? { type: "solid", style: color } : null;
    }
    const grad = directChild(container, "gradFill");
    if (grad) {
      const gsLst = directChild(grad, "gsLst");
      const stops = directChildren(gsLst, "gs")
        .map(gs => ({
          pos: Math.max(0, Math.min(1, Number(gs.getAttribute("pos") || 0) / 100000)),
          color: resolveColorNode(gs, theme, clrMap, phClr) || "#000000",
        }))
        .sort((a, b) => a.pos - b.pos);
      if (stops.length) {
        const lin = directChild(grad, "lin");
        const angDeg = lin ? Number(lin.getAttribute("ang") || 0) / 60000 : 90;
        const rad = (angDeg * Math.PI) / 180;
        const cx = x + w / 2, cy = y + h / 2;
        const r = Math.hypot(w, h) / 2;
        const g = ctx.createLinearGradient(
          cx - Math.cos(rad) * r, cy - Math.sin(rad) * r,
          cx + Math.cos(rad) * r, cy + Math.sin(rad) * r
        );
        for (const s of stops) g.addColorStop(s.pos, s.color);
        return { type: "gradient", style: g };
      }
    }
    const blipFill = directChild(container, "blipFill");
    if (blipFill) {
      const blip = directChild(blipFill, "blip");
      const embedId = relAttr(blip, "embed");
      const imgPath = resolveRelTarget(relsBase, relsDoc, embedId);
      if (imgPath) {
        imagesToLoad.add(imgPath);
        return { type: "image", imgPath, srcRect: directChild(blipFill, "srcRect") };
      }
    }
    return null;
  }

  async render(index, canvas, options = {}) {
    if (this.destroyed) return { complete: true };
    const slidePath = this.slidePaths[index];
    if (!slidePath || !this.files[slidePath]) return { complete: true };

    const width = options.width || canvas.width || 1600;
    const height = options.height || canvas.height || Math.round(width * this.slideH / this.slideW);
    const dpr = options.dpr || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext("2d");
    if (!ctx) return { complete: true };

    // Ensure any loaded web fonts are ready before measuring text
    if (typeof document !== "undefined" && document.fonts?.ready) {
      await document.fonts.ready;
    }

    const slideDoc = parseXml(this.files[slidePath]);
    const slideRels = parseXml(this.files[relsPathOf(slidePath)]);
    if (!slideDoc) return { complete: true };

    // Load Layout, Master, Theme
    const layoutRel = allNS(slideRels, "Relationship").find(r => r.getAttribute("Type")?.endsWith("/slideLayout"));
    const layoutPath = layoutRel && resolveRelTarget(slidePath, slideRels, layoutRel.getAttribute("Id"));
    const layoutDoc = layoutPath ? parseXml(this.files[layoutPath]) : null;
    const layoutRels = layoutPath ? parseXml(this.files[relsPathOf(layoutPath)]) : null;

    const masterRel = allNS(layoutRels, "Relationship").find(r => r.getAttribute("Type")?.endsWith("/slideMaster"));
    const masterPath = masterRel && resolveRelTarget(layoutPath, layoutRels, masterRel.getAttribute("Id"));
    const masterDoc = masterPath ? parseXml(this.files[masterPath]) : null;
    const masterRels = masterPath ? parseXml(this.files[relsPathOf(masterPath)]) : null;

    const themeRel = allNS(masterRels, "Relationship").find(r => r.getAttribute("Type")?.endsWith("/theme"));
    const themePath = themeRel && resolveRelTarget(masterPath, masterRels, themeRel.getAttribute("Id"));
    const themeDoc = themePath ? parseXml(this.files[themePath]) : null;

    const theme = parseTheme(themeDoc);
    const clrMap = parseClrMap(masterDoc);

    // Parse presentation defaultTextStyle and master txStyles
    const presDefaultStyles = extractLevelStyles(firstNS(this.presDoc, "defaultTextStyle"), theme, clrMap);
    const txStyles = firstNS(masterDoc, "txStyles");
    const masterStyles = {
      title: extractLevelStyles(directChild(txStyles, "titleStyle"), theme, clrMap),
      body: extractLevelStyles(directChild(txStyles, "bodyStyle"), theme, clrMap),
      other: extractLevelStyles(directChild(txStyles, "otherStyle"), theme, clrMap),
    };

    // Pre-scan images on slide, layout, master so first render is complete!
    const imagesToLoad = new Set();
    const collectBlips = (doc, base, rels) => {
      if (!doc || !rels) return;
      for (const blip of allNS(doc, "blip")) {
        const p = resolveRelTarget(base, rels, relAttr(blip, "embed"));
        if (p) imagesToLoad.add(p);
      }
    };
    collectBlips(masterDoc, masterPath, masterRels);
    collectBlips(layoutDoc, layoutPath, layoutRels);
    collectBlips(slideDoc, slidePath, slideRels);
    await Promise.all(Array.from(imagesToLoad, p => this.#getImage(p)));

    // Compute fit transform
    const scale = Math.min(canvas.width / this.slideW, canvas.height / this.slideH);
    const drawW = this.slideW * scale;
    const drawH = this.slideH * scale;
    const offX = (canvas.width - drawW) / 2;
    const offY = (canvas.height - drawH) / 2;

    ctx.save();
    if (options.baseImage && Array.isArray(options.clipBoxes) && options.clipBoxes.length > 0) {
      ctx.drawImage(options.baseImage, 0, 0, canvas.width, canvas.height);
      ctx.translate(offX, offY);
      ctx.beginPath();
      const pad = 4;
      for (const box of options.clipBoxes) {
        if (!box) continue;
        const rx = Math.max(0, box[0] * drawW - pad);
        const ry = Math.max(0, box[1] * drawH - pad);
        const rw = Math.min(drawW - rx, box[2] * drawW + pad * 2);
        const rh = Math.min(drawH - ry, box[3] * drawH + pad * 2);
        ctx.rect(rx, ry, rw, rh);
      }
      ctx.clip();
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.translate(offX, offY);
      ctx.beginPath();
      ctx.rect(0, 0, drawW, drawH);
      ctx.clip();
    }

    // 1. Background (Slide -> Layout -> Master -> White)
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, drawW, drawH);

    const bgSources = [
      { doc: slideDoc, base: slidePath, rels: slideRels },
      { doc: layoutDoc, base: layoutPath, rels: layoutRels },
      { doc: masterDoc, base: masterPath, rels: masterRels },
    ];
    for (const src of bgSources) {
      const cSld = firstNS(src.doc, "cSld");
      const bg = directChild(cSld, "bg");
      if (!bg) continue;
      const bgPr = directChild(bg, "bgPr");
      const bgRef = directChild(bg, "bgRef");
      if (bgPr) {
        const fill = this.#resolveFill(ctx, bgPr, 0, 0, drawW, drawH, src.base, src.rels, theme, clrMap, null, imagesToLoad);
        if (fill?.type === "solid" || fill?.type === "gradient") {
          ctx.fillStyle = fill.style;
          ctx.fillRect(0, 0, drawW, drawH);
          break;
        } else if (fill?.type === "image") {
          const bmp = this.imageCache.get(fill.imgPath);
          if (bmp) ctx.drawImage(bmp, 0, 0, drawW, drawH);
          break;
        }
      } else if (bgRef) {
        const c = resolveColorNode(bgRef, theme, clrMap);
        if (c) {
          ctx.fillStyle = c;
          ctx.fillRect(0, 0, drawW, drawH);
          break;
        }
      }
    }

    const activeClipBoxes = (options.baseImage && Array.isArray(options.clipBoxes) && options.clipBoxes.length > 0)
      ? options.clipBoxes
      : null;
    const renderContext = {
      ctx, scale, theme, clrMap, presDefaultStyles, masterStyles, layoutDoc, masterDoc, imagesToLoad,
      clipBoxes: activeClipBoxes,
    };

    // 2. Master non-placeholder shapes (unless showMasterSp="0")
    const showMaster = slideDoc.documentElement.getAttribute("showMasterSp") !== "0"
      && layoutDoc?.documentElement.getAttribute("showMasterSp") !== "0";
    if (showMaster && masterDoc) {
      this.#renderSpTree(firstNS(masterDoc, "spTree"), { ...renderContext, relsBase: masterPath, relsDoc: masterRels, skipPlaceholders: true });
    }
    // 3. Layout non-placeholder shapes
    if (layoutDoc && slideDoc.documentElement.getAttribute("showMasterSp") !== "0") {
      this.#renderSpTree(firstNS(layoutDoc, "spTree"), { ...renderContext, relsBase: layoutPath, relsDoc: layoutRels, skipPlaceholders: true });
    }
    // 4. Slide shapes (optionally hiding one top-level shape index during in-place text editing)
    this.#renderSpTree(firstNS(slideDoc, "spTree"), {
      ...renderContext,
      relsBase: slidePath,
      relsDoc: slideRels,
      skipPlaceholders: false,
      hiddenItemIndex: typeof options.hiddenItemIndex === "number" ? options.hiddenItemIndex : -1,
    });

    ctx.restore();
    return { complete: true };
  }

  #renderSpTree(spTree, rc) {
    if (!spTree) return;
    let itemIdx = 0;
    for (const node of spTree.children) {
      const tag = node.localName;
      if (!["sp", "pic", "grpSp", "cxnSp", "graphicFrame"].includes(tag)) continue;
      if (rc.skipPlaceholders && firstNS(node, "ph")) continue;
      const myIdx = itemIdx++;
      const isHidden = rc.hiddenItemIndex === myIdx;
      if (isHidden && tag !== "sp") continue;
      if (tag === "grpSp") this.#renderGroup(node, { ...rc, hiddenItemIndex: -1, clipBoxes: null });
      else if (tag === "pic") this.#renderPicture(node, rc);
      else if (tag === "graphicFrame") this.#renderGraphicFrame(node, rc);
      else this.#renderShape(node, isHidden ? { ...rc, hideText: true } : rc);
    }
  }

  #renderGroup(grpNode, rc) {
    const grpSpPr = directChild(grpNode, "grpSpPr");
    const xfrm = directChild(grpSpPr, "xfrm");
    const box = getBoxFromXfrm(xfrm);
    const chOff = directChild(xfrm, "chOff");
    const chExt = directChild(xfrm, "chExt");
    if (!box || !box.w || !box.h) {
      this.#renderSpTree(grpNode, rc);
      return;
    }

    const { ctx, scale } = rc;
    const gx = box.x * scale, gy = box.y * scale, gw = box.w * scale, gh = box.h * scale;
    const cx = Number(chOff?.getAttribute("x") || 0);
    const cy = Number(chOff?.getAttribute("y") || 0);
    const cw = Number(chExt?.getAttribute("cx") || box.w) || box.w;
    const ch = Number(chExt?.getAttribute("cy") || box.h) || box.h;

    ctx.save();
    if (box.rot || box.flipH || box.flipV) {
      ctx.translate(gx + gw / 2, gy + gh / 2);
      if (box.rot) ctx.rotate((box.rot * Math.PI) / 180);
      ctx.scale(box.flipH ? -1 : 1, box.flipV ? -1 : 1);
      ctx.translate(-(gx + gw / 2), -(gy + gh / 2));
    }
    ctx.translate(gx, gy);
    ctx.scale(gw / (cw * scale), gh / (ch * scale));
    ctx.translate(-cx * scale, -cy * scale);
    this.#renderSpTree(grpNode, rc);
    ctx.restore();
  }

  #renderPicture(picNode, rc) {
    const { ctx, scale, relsBase, relsDoc, theme, clrMap, imagesToLoad } = rc;
    const spPr = directChild(picNode, "spPr");
    const xfrm = directChild(spPr, "xfrm");
    const box = getBoxFromXfrm(xfrm);
    if (!box || !box.w || !box.h) return;

    const blipFill = directChild(picNode, "blipFill");
    const blip = directChild(blipFill, "blip");
    const imgPath = resolveRelTarget(relsBase, relsDoc, relAttr(blip, "embed"));
    const bmp = imgPath ? this.imageCache.get(imgPath) : null;

    const x = box.x * scale, y = box.y * scale, w = box.w * scale, h = box.h * scale;
    const prstGeom = directChild(spPr, "prstGeom")?.getAttribute("prst") || "rect";

    ctx.save();
    if (box.rot || box.flipH || box.flipV) {
      ctx.translate(x + w / 2, y + h / 2);
      if (box.rot) ctx.rotate((box.rot * Math.PI) / 180);
      ctx.scale(box.flipH ? -1 : 1, box.flipV ? -1 : 1);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }

    if (bmp) {
      ctx.save();
      traceShapePath(ctx, prstGeom, x, y, w, h, spPr);
      ctx.clip();
      const srcRect = directChild(blipFill, "srcRect");
      const l = Number(srcRect?.getAttribute("l") || 0) / 100000;
      const t = Number(srcRect?.getAttribute("t") || 0) / 100000;
      const r = Number(srcRect?.getAttribute("r") || 0) / 100000;
      const b = Number(srcRect?.getAttribute("b") || 0) / 100000;
      const sx = bmp.width * Math.max(0, l);
      const sy = bmp.height * Math.max(0, t);
      const sw = bmp.width * Math.max(0.01, 1 - l - r);
      const sh = bmp.height * Math.max(0.01, 1 - t - b);
      ctx.drawImage(bmp, sx, sy, sw, sh, x, y, w, h);
      ctx.restore();
    }

    // Optional border
    this.#strokeLine(ctx, directChild(spPr, "ln"), prstGeom, x, y, w, h, spPr, scale, theme, clrMap);
    ctx.restore();
    void imagesToLoad;
  }

  #measureTextBodyHeight(txBody, w, rc, marL, marR, marT, marB) {
    const { ctx, scale, theme, clrMap, presDefaultStyles, masterStyles } = rc;
    const innerW = Math.max(10, w - marL - marR);
    const paragraphsXml = directChildren(txBody, "p");
    if (!paragraphsXml.length) return marT + marB;
    const shapeLst = extractLevelStyles(directChild(txBody, "lstStyle"), theme, clrMap);
    let totalH = marT + marB;

    for (const pEl of paragraphsXml) {
      const pPrEl = directChild(pEl, "pPr");
      const lvl = Math.min(8, Math.max(0, Number(pPrEl?.getAttribute("lvl") || 0))) + 1;
      const inheritedP = mergeStyle(
        presDefaultStyles[0], presDefaultStyles[lvl],
        masterStyles.other[0], masterStyles.other[lvl],
        shapeLst[0], shapeLst[lvl],
        parseParaProps(pPrEl, theme, clrMap)
      );
      const baseRun = mergeStyle(
        { font: theme.fonts.mnLt, sizePt: 14, bold: false, italic: false },
        presDefaultStyles[0]?.defRun, presDefaultStyles[lvl]?.defRun,
        masterStyles.other[0]?.defRun, masterStyles.other[lvl]?.defRun,
        shapeLst[0]?.defRun, shapeLst[lvl]?.defRun,
        inheritedP.defRun
      );

      let lineW = 0, lines = 1, maxPt = 0;
      for (const ch of pEl.children) {
        if (ch.localName === "br") { lines++; lineW = 0; continue; }
        if (ch.localName !== "r" && ch.localName !== "fld") continue;
        const text = directChild(ch, "t")?.textContent || "";
        if (!text) continue;
        const rStyle = mergeStyle(baseRun, parseRunProps(directChild(ch, "rPr"), theme, clrMap));
        if (rStyle.sizePt > maxPt) maxPt = rStyle.sizePt;
        const px = rStyle.sizePt * EMU_PER_PT * scale;
        ctx.font = `${rStyle.italic ? "italic " : ""}${rStyle.bold ? "700 " : "400 "}${px}px "${(rStyle.font || theme.fonts.mnLt).replace(/"/g, "")}", sans-serif`;
        for (const tok of text.match(/\S+|\s+/g) || []) {
          const tw = ctx.measureText(tok).width;
          if (!/^\s+$/.test(tok) && lineW > 0 && lineW + tw > innerW + 0.5) {
            lines++;
            lineW = tw;
          } else {
            lineW += tw;
          }
        }
      }
      if (!maxPt) {
        const endRPr = parseRunProps(directChild(pEl, "endParaRPr"), theme, clrMap);
        maxPt = endRPr.sizePt || baseRun.sizePt;
      }
      const linePx = inheritedP.lnSpc?.type === "pts"
        ? inheritedP.lnSpc.val * EMU_PER_PT * scale
        : maxPt * EMU_PER_PT * scale * 1.15 * (inheritedP.lnSpc?.type === "pct" ? inheritedP.lnSpc.val : 1);
      totalH += lines * linePx;
    }
    return totalH;
  }

  #renderGraphicFrame(frameNode, rc) {
    const xfrm = directChild(frameNode, "xfrm");
    const box = getBoxFromXfrm(xfrm);
    const tbl = firstNS(frameNode, "tbl");
    if (!box || !tbl) return;

    const { ctx, scale, theme, clrMap, relsBase, relsDoc, imagesToLoad } = rc;
    const rawCols = directChildren(directChild(tbl, "tblGrid"), "gridCol").map(c => Number(c.getAttribute("w") || 0));
    const sumCols = rawCols.reduce((a, b) => a + b, 0) || box.w || 1;
    const colScale = box.w ? (box.w * scale) / sumCols : scale;
    const colWidths = rawCols.map(w => w * colScale);

    const rows = directChildren(tbl, "tr");
    const rowCount = rows.length;
    if (!rowCount) return;

    // Pass 1: Compute actual PowerPoint row heights (expanding each row to fit wrapped text)
    const rowHeights = rows.map(tr => Math.max(12, Number(tr.getAttribute("h") || 370840) * scale));
    for (let r = 0; r < rowCount; r++) {
      const cells = directChildren(rows[r], "tc");
      for (let c = 0; c < cells.length; c++) {
        const tc = cells[c];
        if (tc.getAttribute("hMerge") === "1" || tc.getAttribute("vMerge") === "1") continue;
        const rowSpan = Number(tc.getAttribute("rowSpan") || 1);
        if (rowSpan > 1) continue; // Multi-row spans don't inflate a single row
        const gridSpan = Number(tc.getAttribute("gridSpan") || 1);
        let spanW = 0;
        for (let k = 0; k < gridSpan; k++) spanW += colWidths[c + k] || 60;
        const tcPr = directChild(tc, "tcPr");
        const marL = Number(tcPr?.getAttribute("marL") ?? 91440) * scale;
        const marR = Number(tcPr?.getAttribute("marR") ?? 91440) * scale;
        const marT = Number(tcPr?.getAttribute("marT") ?? 45720) * scale;
        const marB = Number(tcPr?.getAttribute("marB") ?? 45720) * scale;
        const txBody = directChild(tc, "txBody");
        if (txBody) {
          const neededH = this.#measureTextBodyHeight(txBody, spanW, rc, marL, marR, marT, marB);
          if (neededH > rowHeights[r]) rowHeights[r] = neededH;
        }
      }
    }

    // If natural row heights sum to less than the table's explicit <a:ext cy>, distribute remaining height
    // so the rendered table fills the exact frame box PowerPoint/Google Slides saved.
    const targetH = box.h * scale;
    const sumRowH = rowHeights.reduce((a, b) => a + b, 0);
    if (targetH > 0 && sumRowH > 0 && sumRowH < targetH) {
      const extra = targetH - sumRowH;
      for (let r = 0; r < rowCount; r++) {
        rowHeights[r] += extra * (rowHeights[r] / sumRowH);
      }
    }

    // Compute cumulative Y positions
    const rowY = [box.y * scale];
    for (let r = 0; r < rowCount; r++) rowY.push(rowY[r] + rowHeights[r]);
    const colX = [box.x * scale];
    for (let c = 0; c < colWidths.length; c++) colX.push(colX[c] + colWidths[c]);

    // Pass 2: Draw cells with proper gridSpan, rowSpan, fills, borders, vertical text, and rich text
    for (let r = 0; r < rowCount; r++) {
      const cells = directChildren(rows[r], "tc");
      for (let c = 0; c < cells.length; c++) {
        const tc = cells[c];
        if (tc.getAttribute("hMerge") === "1" || tc.getAttribute("vMerge") === "1") continue;

        const gridSpan = Math.max(1, Number(tc.getAttribute("gridSpan") || 1));
        const rowSpan = Math.max(1, Number(tc.getAttribute("rowSpan") || 1));
        const x = colX[c] ?? box.x * scale;
        const y = rowY[r];
        const w = (colX[Math.min(colX.length - 1, c + gridSpan)] ?? (x + 60)) - x;
        const h = (rowY[Math.min(rowY.length - 1, r + rowSpan)] ?? (y + rowHeights[r])) - y;

        const tcPr = directChild(tc, "tcPr");
        const fill = this.#resolveFill(ctx, tcPr, x, y, w, h, relsBase, relsDoc, theme, clrMap, null, imagesToLoad);
        if (fill?.type === "solid" || fill?.type === "gradient") {
          ctx.fillStyle = fill.style;
          ctx.fillRect(x, y, w, h);
        }

        // Cell borders (per-edge if defined, otherwise subtle gridline)
        const edges = [
          { el: directChild(tcPr, "lnT"), x1: x, y1: y, x2: x + w, y2: y },
          { el: directChild(tcPr, "lnB"), x1: x, y1: y + h, x2: x + w, y2: y + h },
          { el: directChild(tcPr, "lnL"), x1: x, y1: y, x2: x, y2: y + h },
          { el: directChild(tcPr, "lnR"), x1: x + w, y1: y, x2: x + w, y2: y + h },
        ];
        let drewExplicitBorder = false;
        for (const edge of edges) {
          if (!edge.el) continue;
          drewExplicitBorder = true;
          if (directChild(edge.el, "noFill")) continue;
          const solid = directChild(edge.el, "solidFill");
          const clr = solid ? resolveColorNode(solid, theme, clrMap) : "rgba(0,0,0,0.2)";
          if (!clr) continue;
          ctx.strokeStyle = clr;
          ctx.lineWidth = Math.max(0.75, Number(edge.el.getAttribute("w") || 12700) * scale);
          ctx.beginPath();
          ctx.moveTo(edge.x1, edge.y1);
          ctx.lineTo(edge.x2, edge.y2);
          ctx.stroke();
        }
        if (!drewExplicitBorder) {
          ctx.strokeStyle = "rgba(0,0,0,0.16)";
          ctx.lineWidth = Math.max(0.75, 0.75 * EMU_PER_PT * scale);
          ctx.strokeRect(x, y, w, h);
        }

        const txBody = directChild(tc, "txBody");
        if (txBody) {
          const marL = Number(tcPr?.getAttribute("marL") ?? 91440) * scale;
          const marR = Number(tcPr?.getAttribute("marR") ?? 91440) * scale;
          const marT = Number(tcPr?.getAttribute("marT") ?? 45720) * scale;
          const marB = Number(tcPr?.getAttribute("marB") ?? 45720) * scale;
          const vert = tcPr?.getAttribute("vert") || "";
          const anchor = tcPr?.getAttribute("anchor") || "t";
          ctx.save();
          ctx.beginPath();
          ctx.rect(x, y, w, h);
          ctx.clip();
          if (vert === "vert270" || vert === "vert") {
            ctx.translate(x + w / 2, y + h / 2);
            ctx.rotate(vert === "vert270" ? -Math.PI / 2 : Math.PI / 2);
            this.#renderTextBody(txBody, -h / 2, -w / 2, h, w, null, null, rc, "", { l: marT, r: marB, t: marL, b: marR, anchor });
          } else {
            this.#renderTextBody(txBody, x, y, w, h, null, null, rc, "", { l: marL, r: marR, t: marT, b: marB, anchor });
          }
          ctx.restore();
        }
      }
    }
  }

  #strokeLine(ctx, ln, geomName, x, y, w, h, spPr, scale, theme, clrMap, fallbackColor) {
    if (!ln || directChild(ln, "noFill")) return;
    const solid = directChild(ln, "solidFill");
    const color = solid ? resolveColorNode(solid, theme, clrMap) : fallbackColor;
    if (!color) return;
    const lwEmu = Number(ln.getAttribute("w") || 12700);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.75, lwEmu * scale);
    const dash = directChild(ln, "prstDash")?.getAttribute("val");
    if (dash && dash !== "solid") ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3]);
    else ctx.setLineDash([]);
    traceShapePath(ctx, geomName, x, y, w, h, spPr);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowheads (<a:headEnd> / <a:tailEnd>) on straight lines & connectors
    if (geomName === "line" || geomName === "straightConnector1") {
      const drawArrow = (endEl, tipX, tipY, fromX, fromY) => {
        const type = endEl?.getAttribute("type");
        if (!type || type === "none") return;
        const ang = Math.atan2(tipY - fromY, tipX - fromX);
        const wMult = endEl.getAttribute("w") === "sm" ? 2.4 : endEl.getAttribute("w") === "lg" ? 4.8 : 3.5;
        const lMult = endEl.getAttribute("len") === "sm" ? 2.4 : endEl.getAttribute("len") === "lg" ? 4.8 : 3.5;
        const aw = Math.max(4, ctx.lineWidth * wMult);
        const al = Math.max(5, ctx.lineWidth * lMult);
        ctx.save();
        ctx.translate(tipX, tipY);
        ctx.rotate(ang);
        ctx.fillStyle = color;
        ctx.beginPath();
        if (type === "oval") {
          ctx.arc(0, 0, aw * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else if (type === "diamond") {
          ctx.moveTo(0, 0);
          ctx.lineTo(-al * 0.5, -aw * 0.5);
          ctx.lineTo(-al, 0);
          ctx.lineTo(-al * 0.5, aw * 0.5);
          ctx.closePath();
          ctx.fill();
        } else if (type === "arrow") {
          ctx.moveTo(-al, -aw * 0.5);
          ctx.lineTo(0, 0);
          ctx.lineTo(-al, aw * 0.5);
          ctx.stroke();
        } else {
          // triangle / stealth
          ctx.moveTo(0, 0);
          ctx.lineTo(-al, -aw * 0.5);
          if (type === "stealth") ctx.lineTo(-al * 0.7, 0);
          ctx.lineTo(-al, aw * 0.5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      };
      drawArrow(directChild(ln, "headEnd"), x, y, x + w, y + h);
      drawArrow(directChild(ln, "tailEnd"), x + w, y + h, x, y);
    }
  }

  #boxIntersectsClip(box, clipBoxes) {
    if (!clipBoxes || !clipBoxes.length) return true;
    // Compute normalized AABB (accounting for rotation + 1.5% margin for strokes/shadows)
    const nx = box.x / this.slideW, ny = box.y / this.slideH;
    let nw = box.w / this.slideW, nh = box.h / this.slideH;
    let x0 = nx, y0 = ny;
    if (box.rot) {
      const rad = (box.rot * Math.PI) / 180;
      const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
      const aspect = this.slideW / this.slideH;
      const rW = (nw * aspect * c + nh * s) / aspect;
      const rH = nw * aspect * s + nh * c;
      x0 = nx + nw / 2 - rW / 2;
      y0 = ny + nh / 2 - rH / 2;
      nw = rW; nh = rH;
    }
    const pad = 0.015;
    for (const cb of clipBoxes) {
      if (!cb) continue;
      if (x0 - pad < cb[0] + cb[2] && x0 + nw + pad > cb[0] && y0 - pad < cb[1] + cb[3] && y0 + nh + pad > cb[1]) {
        return true;
      }
    }
    return false;
  }

  #renderShape(spNode, rc) {
    const { ctx, scale, theme, clrMap, layoutDoc, masterDoc, relsBase, relsDoc, imagesToLoad } = rc;
    const spPr = directChild(spNode, "spPr");
    const ph = firstNS(spNode, "ph");
    const phType = ph ? (ph.getAttribute("type") || "obj") : "";
    const phIdx = ph?.getAttribute("idx") || "";
    const layoutPh = ph ? findPlaceholderTemplate(layoutDoc, phType, phIdx) : null;
    const masterPh = ph ? findPlaceholderTemplate(masterDoc, phType, phIdx) : null;

    const xfrm = directChild(spPr, "xfrm")
      || directChild(directChild(layoutPh, "spPr"), "xfrm")
      || directChild(directChild(masterPh, "spPr"), "xfrm");
    const box = getBoxFromXfrm(xfrm);
    if (!box || (!box.w && !box.h)) return;
    if (rc.clipBoxes && !this.#boxIntersectsClip(box, rc.clipBoxes)) return;

    const x = box.x * scale, y = box.y * scale, w = box.w * scale, h = box.h * scale;
    const geomName = directChild(spPr, "prstGeom")?.getAttribute("prst")
      || directChild(directChild(layoutPh, "spPr"), "prstGeom")?.getAttribute("prst")
      || (spNode.localName === "cxnSp" ? "line" : "rect");

    // Style refs (<p:style>)
    const styleEl = directChild(spNode, "style");
    const fillRef = directChild(styleEl, "fillRef");
    const lnRef = directChild(styleEl, "lnRef");

    ctx.save();
    if (box.rot || box.flipH || box.flipV) {
      ctx.translate(x + w / 2, y + h / 2);
      if (box.rot) ctx.rotate((box.rot * Math.PI) / 180);
      ctx.scale(box.flipH ? -1 : 1, box.flipV ? -1 : 1);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }

    // Optional drop shadow (<a:outerShdw>)
    const outerShdw = firstNS(directChild(spPr, "effectLst"), "outerShdw");
    if (outerShdw) {
      const blur = Number(outerShdw.getAttribute("blurRad") || 0) * scale;
      const dist = Number(outerShdw.getAttribute("dist") || 0) * scale;
      const dirRad = (Number(outerShdw.getAttribute("dir") || 0) / 60000) * Math.PI / 180;
      const shdwClr = resolveColorNode(outerShdw, theme, clrMap) || "rgba(0,0,0,0.25)";
      ctx.shadowColor = shdwClr;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = Math.cos(dirRad) * dist;
      ctx.shadowOffsetY = Math.sin(dirRad) * dist;
    }

    // Fill
    let fill = this.#resolveFill(ctx, spPr, x, y, w, h, relsBase, relsDoc, theme, clrMap, null, imagesToLoad);
    if (!fill && fillRef && Number(fillRef.getAttribute("idx") || 0) > 0) {
      const refClr = resolveColorNode(fillRef, theme, clrMap);
      if (refClr) fill = { type: "solid", style: refClr };
    }
    if (fill && fill.type !== "none") {
      traceShapePath(ctx, geomName, x, y, w, h, spPr);
      if (fill.type === "solid" || fill.type === "gradient") {
        ctx.fillStyle = fill.style;
        ctx.fill();
      } else if (fill.type === "image") {
        const bmp = this.imageCache.get(fill.imgPath);
        if (bmp) {
          ctx.save();
          ctx.clip();
          ctx.drawImage(bmp, x, y, w, h);
          ctx.restore();
        }
      }
    }

    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // Stroke (explicit <a:ln> or inherited <p:style><a:lnRef>)
    const ln = directChild(spPr, "ln");
    const lnRefClr = lnRef && Number(lnRef.getAttribute("idx") || 0) > 0 ? resolveColorNode(lnRef, theme, clrMap) : null;
    if (ln) {
      this.#strokeLine(ctx, ln, geomName, x, y, w, h, spPr, scale, theme, clrMap, lnRefClr);
    } else if (lnRefClr) {
      ctx.strokeStyle = lnRefClr;
      ctx.lineWidth = Math.max(0.75, 12700 * scale);
      traceShapePath(ctx, geomName, x, y, w, h, spPr);
      ctx.stroke();
    }

    const fontRef = directChild(styleEl, "fontRef");
    const fontRefRun = {};
    if (fontRef) {
      const fIdx = fontRef.getAttribute("idx");
      if (fIdx === "major" && theme.fonts.mjLt) fontRefRun.font = theme.fonts.mjLt;
      else if (fIdx === "minor" && theme.fonts.mnLt) fontRefRun.font = theme.fonts.mnLt;
      const fClr = resolveColorNode(fontRef, theme, clrMap);
      if (fClr) fontRefRun.color = fClr;
    }

    // Text (in PowerPoint, flipH/flipV flips the shape geometry, NEVER mirrors the text!)
    const txBody = rc.hideText ? null : directChild(spNode, "txBody");
    if (txBody) {
      if (box.flipH || box.flipV) {
        ctx.translate(x + w / 2, y + h / 2);
        ctx.scale(box.flipH ? -1 : 1, box.flipV ? -1 : 1);
        ctx.translate(-(x + w / 2), -(y + h / 2));
      }
      this.#renderTextBody(txBody, x, y, w, h, layoutPh, masterPh, rc, phType, null, fontRefRun);
    }

    ctx.restore();
  }

  #renderTextBody(txBody, x, y, w, h, layoutPh, masterPh, rc, phType = "", insetOverride = null, fontRefRun = null) {
    const { ctx, scale, theme, clrMap, presDefaultStyles, masterStyles } = rc;
    const bodyPr = directChild(txBody, "bodyPr")
      || directChild(directChild(layoutPh, "txBody"), "bodyPr")
      || directChild(directChild(masterPh, "txBody"), "bodyPr");

    const lIns = insetOverride ? insetOverride.l : Number(bodyPr?.getAttribute("lIns") ?? 91440) * scale;
    const rIns = insetOverride ? insetOverride.r : Number(bodyPr?.getAttribute("rIns") ?? 91440) * scale;
    const tIns = insetOverride ? insetOverride.t : Number(bodyPr?.getAttribute("tIns") ?? 45720) * scale;
    const bIns = insetOverride ? insetOverride.b : Number(bodyPr?.getAttribute("bIns") ?? 45720) * scale;
    const anchor = insetOverride?.anchor || bodyPr?.getAttribute("anchor") || "t";
    const wrap = bodyPr?.getAttribute("wrap") !== "none";

    const normAutofit = directChild(bodyPr, "normAutofit");
    let fontScale = normAutofit?.getAttribute("fontScale") ? Number(normAutofit.getAttribute("fontScale")) / 100000 : 1;
    const lnSpcReduction = normAutofit?.getAttribute("lnSpcReduction") ? Number(normAutofit.getAttribute("lnSpcReduction")) / 100000 : 0;

    const shapeLst = extractLevelStyles(directChild(txBody, "lstStyle"), theme, clrMap);
    const layoutLst = extractLevelStyles(directChild(directChild(layoutPh, "txBody"), "lstStyle"), theme, clrMap);
    const masterPhLst = extractLevelStyles(directChild(directChild(masterPh, "txBody"), "lstStyle"), theme, clrMap);
    const masterBucket = /^(title|ctrTitle)$/i.test(phType)
      ? masterStyles.title
      : phType
        ? masterStyles.body
        : masterStyles.other;

    const innerX = x + lIns;
    const innerY = y + tIns;
    const innerW = Math.max(10, w - lIns - rIns);
    const innerH = Math.max(10, h - tIns - bIns);

    const paragraphsXml = directChildren(txBody, "p");
    if (!paragraphsXml.length) return;

    const defaultTextColor = theme.colors[clrMap.tx1 || "dk1"] || "#000000";

    const buildLayout = (activeFontScale) => {
      const laidOutParagraphs = [];
      let totalHeight = 0;
      const autoNumCounters = {};

      for (let pIdx = 0; pIdx < paragraphsXml.length; pIdx++) {
        const pEl = paragraphsXml[pIdx];
        const pPrEl = directChild(pEl, "pPr");
        const lvl = Math.min(8, Math.max(0, Number(pPrEl?.getAttribute("lvl") || 0))) + 1;

        const inheritedP = mergeStyle(
          presDefaultStyles[0], presDefaultStyles[lvl],
          masterBucket[0], masterBucket[lvl],
          masterPhLst[0], masterPhLst[lvl],
          layoutLst[0], layoutLst[lvl],
          shapeLst[0], shapeLst[lvl],
          parseParaProps(pPrEl, theme, clrMap)
        );

        const baseRun = mergeStyle(
          { font: theme.fonts.mnLt, sizePt: 18, bold: false, italic: false, color: defaultTextColor, baseline: 0 },
          presDefaultStyles[0]?.defRun, presDefaultStyles[lvl]?.defRun,
          masterBucket[0]?.defRun, masterBucket[lvl]?.defRun,
          masterPhLst[0]?.defRun, masterPhLst[lvl]?.defRun,
          layoutLst[0]?.defRun, layoutLst[lvl]?.defRun,
          fontRefRun,
          shapeLst[0]?.defRun, shapeLst[lvl]?.defRun,
          inheritedP.defRun
        );

        // Collect styled runs (handling <a:r>, <a:br>, <a:fld>, <a:tab>)
        const runs = [];
        for (const ch of pEl.children) {
          if (ch.localName === "r" || ch.localName === "fld") {
            const tEl = directChild(ch, "t");
            const text = (tEl?.textContent ?? "").replace(/\t/g, "    ");
            if (!text) continue;
            const rStyle = mergeStyle(baseRun, parseRunProps(directChild(ch, "rPr"), theme, clrMap));
            runs.push({ text: rStyle.cap === "all" ? text.toUpperCase() : text, style: rStyle });
          } else if (ch.localName === "br") {
            runs.push({ br: true, style: baseRun });
          } else if (ch.localName === "tab") {
            runs.push({ text: "    ", style: baseRun });
          }
        }

        const endParaStyle = mergeStyle(baseRun, parseRunProps(directChild(pEl, "endParaRPr"), theme, clrMap));
        const marLPx = (inheritedP.marL || 0) * scale;
        const indentPx = (inheritedP.indent || 0) * scale;
        const firstLineX = Math.max(0, marLPx + indentPx);
        const hangX = Math.max(0, marLPx);

        // Bullet text if present
        let bulletText = "";
        if (runs.length && inheritedP.bullet && inheritedP.bullet.type !== "none") {
          if (inheritedP.bullet.type === "char") bulletText = inheritedP.bullet.char;
          else if (inheritedP.bullet.type === "num") {
            const key = `${lvl}:${inheritedP.bullet.scheme}`;
            autoNumCounters[key] = (autoNumCounters[key] ?? (inheritedP.bullet.startAt - 1)) + 1;
            bulletText = `${autoNumCounters[key]}.`;
          }
        }

        // Tokenize runs into words/spaces for faithful word wrapping
        const lines = [];
        let curLine = { segments: [], width: 0, maxFontPx: 0, maxAscent: 0, maxDescent: 0 };

        const makeFontStr = (st, sizePx) => {
          const italic = st.italic ? "italic " : "";
          const weight = st.bold ? "700 " : "400 ";
          const fam = `"${(st.font || theme.fonts.mnLt).replace(/"/g, "")}", sans-serif`;
          return `${italic}${weight}${sizePx}px ${fam}`;
        };

        const measureSeg = (text, st) => {
          const basePx = st.sizePt * activeFontScale * EMU_PER_PT * scale;
          const isScript = Math.abs(st.baseline || 0) > 0.01;
          const drawPx = isScript ? basePx * 0.66 : basePx;
          ctx.font = makeFontStr(st, drawPx);
          const m = ctx.measureText(text);
          const extraSpc = st.spcPt ? st.spcPt * EMU_PER_PT * scale * text.length : 0;
          return {
            text, style: st, basePx, drawPx, isScript,
            width: m.width + extraSpc,
            ascent: m.fontBoundingBoxAscent || basePx * 0.8,
            descent: m.fontBoundingBoxDescent || basePx * 0.2,
          };
        };

        const pushLine = () => {
          if (!curLine.maxFontPx) {
            const px = endParaStyle.sizePt * activeFontScale * EMU_PER_PT * scale;
            curLine.maxFontPx = px;
            curLine.maxAscent = px * 0.8;
            curLine.maxDescent = px * 0.2;
          }
          lines.push(curLine);
          curLine = { segments: [], width: 0, maxFontPx: 0, maxAscent: 0, maxDescent: 0 };
        };

        const availWidthForLine = (lineIdx) => Math.max(10, innerW - (lineIdx === 0 ? firstLineX : hangX));

        for (const run of runs) {
          if (run.br) {
            pushLine();
            continue;
          }
          // Split preserving spaces so wrapping behaves like PowerPoint
          const tokens = run.text.match(/\S+|\s+/g) || [];
          for (const token of tokens) {
            const seg = measureSeg(token, run.style);
            const maxW = availWidthForLine(lines.length);
            const isSpace = /^\s+$/.test(token);
            if (wrap && !isSpace && curLine.segments.length > 0 && curLine.width + seg.width > maxW + 0.5) {
              // Trim trailing whitespace on the line being pushed
              while (curLine.segments.length && /^\s+$/.test(curLine.segments[curLine.segments.length - 1].text)) {
                const removed = curLine.segments.pop();
                curLine.width -= removed.width;
              }
              pushLine();
            }
            curLine.segments.push(seg);
            curLine.width += seg.width;
            if (seg.basePx > curLine.maxFontPx) {
              curLine.maxFontPx = seg.basePx;
              curLine.maxAscent = seg.ascent;
              curLine.maxDescent = seg.descent;
            }
          }
        }
        pushLine();

        // Compute paragraph spacing (Google Slides / PowerPoint single spacing ≈ 1.15 * fontSize)
        const baseLineFactor = Math.max(0.8, 1.15 * (1 - lnSpcReduction));
        const computeLineHeight = (line) => {
          const spc = inheritedP.lnSpc;
          if (!spc) return line.maxFontPx * baseLineFactor;
          if (spc.type === "pts") return spc.val * EMU_PER_PT * scale;
          return line.maxFontPx * 1.15 * spc.val * (1 - lnSpcReduction);
        };

        const firstLineH = computeLineHeight(lines[0]);
        const spcBefPx = pIdx === 0 ? 0 : !inheritedP.spcBef ? 0
          : inheritedP.spcBef.type === "pts" ? inheritedP.spcBef.val * EMU_PER_PT * scale
          : firstLineH * inheritedP.spcBef.val;
        const spcAftPx = pIdx === paragraphsXml.length - 1 ? 0 : !inheritedP.spcAft ? 0
          : inheritedP.spcAft.type === "pts" ? inheritedP.spcAft.val * EMU_PER_PT * scale
          : firstLineH * inheritedP.spcAft.val;

        const lineHeights = lines.map(computeLineHeight);
        const paraH = spcBefPx + lineHeights.reduce((a, b) => a + b, 0) + spcAftPx;
        totalHeight += paraH;

        laidOutParagraphs.push({
          lines, lineHeights, spcBefPx, spcAftPx,
          align: inheritedP.align || "l",
          firstLineX, hangX, bulletText,
          bulletColor: inheritedP.bulletColor || baseRun.color,
          bulletStyle: baseRun,
        });
      }

      return { laidOutParagraphs, totalHeight };
    };

    let layout = buildLayout(fontScale);
    // If normAutofit is enabled without explicit fontScale and text overflows, shrink smoothly to fit
    if (normAutofit && !normAutofit.getAttribute("fontScale") && layout.totalHeight > innerH && innerH > 20) {
      let lo = 0.4, hi = fontScale;
      for (let iter = 0; iter < 6; iter++) {
        const mid = (lo + hi) / 2;
        const test = buildLayout(mid);
        if (test.totalHeight <= innerH) { lo = mid; layout = test; }
        else hi = mid;
      }
      fontScale = lo;
    }

    // Vertical anchor
    let curY = innerY;
    if (anchor === "ctr") curY = innerY + (innerH - layout.totalHeight) / 2;
    else if (anchor === "b") curY = innerY + (innerH - layout.totalHeight);

    // Draw paragraphs
    ctx.textBaseline = "alphabetic";
    for (const para of layout.laidOutParagraphs) {
      curY += para.spcBefPx;
      for (let li = 0; li < para.lines.length; li++) {
        const line = para.lines[li];
        const lineH = para.lineHeights[li];
        const leftMargin = li === 0 ? para.firstLineX : para.hangX;
        const availW = Math.max(10, innerW - leftMargin);

        let curX = innerX + leftMargin;
        if (para.align === "ctr") curX = innerX + leftMargin + (availW - line.width) / 2;
        else if (para.align === "r") curX = innerX + leftMargin + (availW - line.width);

        // Baseline positioned cleanly within line box
        const baselineY = curY + line.maxAscent + Math.max(0, (lineH - (line.maxAscent + line.maxDescent)) * 0.25);

        // Draw bullet on first line
        if (li === 0 && para.bulletText) {
          const bPx = para.bulletStyle.sizePt * fontScale * EMU_PER_PT * scale;
          ctx.font = `400 ${bPx}px "${(para.bulletStyle.font || theme.fonts.mnLt).replace(/"/g, "")}", sans-serif`;
          ctx.fillStyle = para.bulletColor;
          const bulletX = innerX + Math.max(0, para.firstLineX - bPx * 1.1);
          ctx.fillText(para.bulletText, bulletX, baselineY);
        }

        for (const seg of line.segments) {
          const italic = seg.style.italic ? "italic " : "";
          const weight = seg.style.bold ? "700 " : "400 ";
          const fam = `"${(seg.style.font || theme.fonts.mnLt).replace(/"/g, "")}", sans-serif`;
          ctx.font = `${italic}${weight}${seg.drawPx}px ${fam}`;

          // Superscript / subscript vertical shift
          const yShift = seg.isScript ? -(seg.style.baseline * seg.basePx) : 0;
          const drawY = baselineY + yShift;

          if (seg.style.highlight) {
            ctx.fillStyle = seg.style.highlight;
            ctx.fillRect(curX, drawY - seg.drawPx * 0.85, seg.width, seg.drawPx * 1.1);
          }

          ctx.fillStyle = seg.style.color || defaultTextColor;
          ctx.fillText(seg.text, curX, drawY);

          if (seg.style.underline) {
            ctx.fillRect(curX, drawY + Math.max(1, seg.drawPx * 0.08), seg.width, Math.max(1, seg.drawPx * 0.06));
          }
          if (seg.style.strike) {
            ctx.fillRect(curX, drawY - seg.drawPx * 0.3, seg.width, Math.max(1, seg.drawPx * 0.06));
          }
          curX += seg.width;
        }
        curY += lineH;
      }
      curY += para.spcAftPx;
    }
  }
}
