// Mapping of native Microsoft PowerPoint / Office / macOS / Windows fonts
// to metric-compatible or visually equivalent open-source Google Fonts.
export const NATIVE_FONT_MAP: Record<string, string> = {
  // Exact metric-compatible clones (Crosextra / Liberation / ChromeOS)
  "calibri": "Carlito",
  "calibri light": "Carlito",
  "cambria": "Caladea",
  "cambria math": "Caladea",
  "arial": "Arimo",
  "arial mt": "Arimo",
  "arial unicode ms": "Arimo",
  "helvetica": "Arimo",
  "helvetica neue": "Inter",
  "times new roman": "Tinos",
  "times": "Tinos",
  "courier new": "Cousine",
  "courier": "Cousine",
  "georgia": "Gelasio",
  "comic sans ms": "Comic Neue",
  "comic sans": "Comic Neue",

  // Microsoft Office / PowerPoint & Windows native fonts
  "aptos": "Inter",
  "aptos display": "Inter",
  "aptos narrow": "Barlow Condensed",
  "aptos serif": "Source Serif 4",
  "aptos mono": "JetBrains Mono",
  "segoe ui": "Inter",
  "segoe ui light": "Inter",
  "segoe ui semibold": "Inter",
  "segoe ui semilight": "Inter",
  "segoe ui black": "Inter",
  "segoe print": "Caveat",
  "segoe script": "Dancing Script",
  "verdana": "Noto Sans",
  "tahoma": "Noto Sans",
  "trebuchet ms": "Fira Sans",
  "candara": "Cabin",
  "corbel": "Nunito Sans",
  "constantia": "Merriweather",
  "consolas": "Inconsolata",
  "lucida console": "Inconsolata",
  "lucida sans": "Noto Sans",
  "lucida sans unicode": "Noto Sans",
  "lucida grande": "Noto Sans",
  "impact": "Anton",
  "arial black": "Archivo Black",
  "arial narrow": "Archivo Narrow",
  "garamond": "EB Garamond",
  "palatino": "Newsreader",
  "palatino linotype": "Newsreader",
  "book antiqua": "Crimson Pro",
  "bookman old style": "Libre Baskerville",
  "century gothic": "Questrial",
  "century schoolbook": "Libre Baskerville",
  "century": "Libre Baskerville",
  "franklin gothic": "Libre Franklin",
  "franklin gothic medium": "Libre Franklin",
  "franklin gothic book": "Libre Franklin",
  "franklin gothic heavy": "Libre Franklin",
  "franklin gothic demi": "Libre Franklin",
  "gill sans": "Cabin",
  "gill sans mt": "Cabin",
  "baskerville": "Libre Baskerville",
  "baskerville old face": "Libre Baskerville",
  "bodoni mt": "Bodoni Moda",
  "rockwell": "Arvo",
  "didot": "GFS Didot",
  "futura": "Jost",
  "avenir": "Nunito Sans",
  "avenir next": "Plus Jakarta Sans",
  "proxima nova": "Montserrat",
  "bahnschrift": "Barlow",
  "gabriola": "Great Vibes",
  "brush script mt": "Alex Brush",
  "copperplate": "Cinzel",
  "copperplate gothic": "Cinzel",
  "copperplate gothic bold": "Cinzel",
  "copperplate gothic light": "Cinzel",
  "papyrus": "Cinzel Decorative",
  "mistral": "Caveat",
  "chiller": "Creepster",
  "bauhaus 93": "Righteous",
  "berlin sans fb": "Nunito",
  "bradley hand": "Shadows Into Light",
  "bradley hand itc": "Shadows Into Light",
  "chalkboard": "Patrick Hand",
  "chalkboard se": "Patrick Hand",
  "marker felt": "Permanent Marker",
  "optima": "Jost",
  "menlo": "JetBrains Mono",
  "monaco": "Fira Code",
  "sf pro": "Inter",
  "sf pro display": "Inter",
  "sf pro text": "Inter",
  "sf mono": "JetBrains Mono",
  "apple sd gothic neo": "Noto Sans KR",
  "ms gothic": "Noto Sans JP",
  "ms pgothic": "Noto Sans JP",
  "ms mincho": "Noto Serif JP",
  "meiryo": "Noto Sans JP",
  "yu gothic": "Noto Sans JP",
  "yu mincho": "Noto Serif JP",
  "simsun": "Noto Serif SC",
  "simhei": "Noto Sans SC",
  "microsoft yahei": "Noto Sans SC",
  "malgun gothic": "Noto Sans KR",
  "wingdings": "Noto Sans Symbols 2",
  "symbol": "Noto Sans Math",
};

export interface CatalogFont {
  family: string;
  category: "sans" | "serif" | "mono" | "display" | "handwriting" | "slab";
}

// Curated Google Fonts catalog covering Google Slides defaults + top equivalents
export const POPULAR_GOOGLE_FONTS: CatalogFont[] = [
  // Sans-serif
  { family: "Inter", category: "sans" },
  { family: "Roboto", category: "sans" },
  { family: "Open Sans", category: "sans" },
  { family: "Lato", category: "sans" },
  { family: "Montserrat", category: "sans" },
  { family: "Poppins", category: "sans" },
  { family: "Nunito", category: "sans" },
  { family: "Nunito Sans", category: "sans" },
  { family: "Raleway", category: "sans" },
  { family: "Work Sans", category: "sans" },
  { family: "DM Sans", category: "sans" },
  { family: "Plus Jakarta Sans", category: "sans" },
  { family: "Ubuntu", category: "sans" },
  { family: "Noto Sans", category: "sans" },
  { family: "Source Sans 3", category: "sans" },
  { family: "PT Sans", category: "sans" },
  { family: "Fira Sans", category: "sans" },
  { family: "Barlow", category: "sans" },
  { family: "Barlow Condensed", category: "sans" },
  { family: "Oswald", category: "sans" },
  { family: "Carlito", category: "sans" },
  { family: "Arimo", category: "sans" },
  { family: "Cabin", category: "sans" },
  { family: "Jost", category: "sans" },
  { family: "Questrial", category: "sans" },
  { family: "Libre Franklin", category: "sans" },
  { family: "Lexend", category: "sans" },
  { family: "Rubik", category: "sans" },
  { family: "Quicksand", category: "sans" },
  { family: "Archivo Narrow", category: "sans" },
  { family: "Karla", category: "sans" },
  { family: "Manrope", category: "sans" },
  { family: "Outfit", category: "sans" },
  { family: "Space Grotesk", category: "sans" },

  // Serif
  { family: "Merriweather", category: "serif" },
  { family: "Playfair Display", category: "serif" },
  { family: "Lora", category: "serif" },
  { family: "PT Serif", category: "serif" },
  { family: "Source Serif 4", category: "serif" },
  { family: "Libre Baskerville", category: "serif" },
  { family: "EB Garamond", category: "serif" },
  { family: "Crimson Pro", category: "serif" },
  { family: "Newsreader", category: "serif" },
  { family: "Caladea", category: "serif" },
  { family: "Tinos", category: "serif" },
  { family: "Gelasio", category: "serif" },
  { family: "Bodoni Moda", category: "serif" },
  { family: "Cinzel", category: "serif" },
  { family: "DM Serif Display", category: "serif" },
  { family: "Instrument Serif", category: "serif" },

  // Slab serif
  { family: "Roboto Slab", category: "slab" },
  { family: "Arvo", category: "slab" },
  { family: "Bitter", category: "slab" },
  { family: "Rokkitt", category: "slab" },
  { family: "Zilla Slab", category: "slab" },

  // Monospace
  { family: "JetBrains Mono", category: "mono" },
  { family: "Fira Code", category: "mono" },
  { family: "Roboto Mono", category: "mono" },
  { family: "Inconsolata", category: "mono" },
  { family: "Cousine", category: "mono" },
  { family: "DM Mono", category: "mono" },
  { family: "Source Code Pro", category: "mono" },
  { family: "Space Mono", category: "mono" },

  // Display
  { family: "Bebas Neue", category: "display" },
  { family: "Anton", category: "display" },
  { family: "Archivo Black", category: "display" },
  { family: "Righteous", category: "display" },
  { family: "Comfortaa", category: "display" },
  { family: "Abril Fatface", category: "display" },
  { family: "Lobster", category: "display" },
  { family: "Fredoka", category: "display" },

  // Handwriting / Script
  { family: "Caveat", category: "handwriting" },
  { family: "Dancing Script", category: "handwriting" },
  { family: "Pacifico", category: "handwriting" },
  { family: "Comic Neue", category: "handwriting" },
  { family: "Patrick Hand", category: "handwriting" },
  { family: "Permanent Marker", category: "handwriting" },
  { family: "Shadows Into Light", category: "handwriting" },
  { family: "Indie Flower", category: "handwriting" },
  { family: "Great Vibes", category: "handwriting" },
];

export function resolveNativeFont(family: string): string | null {
  const key = family.trim().toLowerCase();
  if (NATIVE_FONT_MAP[key]) return NATIVE_FONT_MAP[key];
  // Strip common style suffixes like "Light", "Bold", "Medium", "Regular", "Thin", "Semibold"
  const stripped = key.replace(/\s+(thin|extralight|light|regular|medium|semibold|demibold|bold|extrabold|black|heavy|condensed|narrow|italic|oblique)$/i, "").trim();
  if (stripped !== key && NATIVE_FONT_MAP[stripped]) return NATIVE_FONT_MAP[stripped];
  return null;
}

export function classifyFontName(family: string): CatalogFont["category"] {
  const lower = family.toLowerCase();
  if (/mono|code|console|courier|fixed|terminal|menlo|monaco/.test(lower)) return "mono";
  if (/script|hand|brush|callig|comic|chalk|marker|caveat|cursive|pen|ink/.test(lower)) return "handwriting";
  if (/slab|rockwell|clarendon|egypt|arvo|bitter/.test(lower)) return "slab";
  if (/serif|garamond|times|georgia|palatino|baskerville|bodoni|didot|cambria|minion|caslon|roman|book|antiqua|century|schoolbook/.test(lower) && !/sans/.test(lower)) return "serif";
  if (/display|poster|black|heavy|impact|stencil|deco|fat|title|headline|condensed|compressed|ultra/.test(lower)) return "display";
  return "sans";
}

export function suggestSimilarFonts(family: string, limit = 8): string[] {
  const category = classifyFontName(family);
  const exactMapped = resolveNativeFont(family);
  const results: string[] = [];
  if (exactMapped) results.push(exactMapped);

  for (const item of POPULAR_GOOGLE_FONTS) {
    if (item.category === category && !results.includes(item.family)) {
      results.push(item.family);
      if (results.length >= limit) break;
    }
  }
  // Fill remaining with versatile sans/serif defaults
  for (const fallback of ["Inter", "Roboto", "Open Sans", "Merriweather", "Playfair Display", "JetBrains Mono"]) {
    if (results.length >= limit) break;
    if (!results.includes(fallback)) results.push(fallback);
  }
  return results;
}
