const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const api = BASE + "/api/vault";
const hex = bytes => Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,"0")).join("");
const bytes = str => Uint8Array.from(str.match(/../g), pair=>parseInt(pair,16));
const encode = text => new TextEncoder().encode(text);
const random = n => crypto.getRandomValues(new Uint8Array(n));
const keyFor = (key,use) => crypto.subtle.importKey("raw",bytes(key),"AES-GCM",false,[use]);
const options = (iv,id) => ({name:"AES-GCM",iv,additionalData:encode("coursework-v1:"+id)});
const request = (url,init) => fetch(url,{...init,credentials:"omit",redirect:"error",cache:"no-store"});

function toBase64Url(u8){
  let bin="";
  for(let i=0;i<u8.length;i++)bin+=String.fromCharCode(u8[i]);
  return btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function fromBase64Url(str){
  const pad=str.length%4===0?"":"=".repeat(4-(str.length%4));
  const bin=atob(str.replace(/-/g,"+").replace(/_/g,"/")+pad);
  const out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
}
async function deriveShareKey(password,salt,use){
  const base=await crypto.subtle.importKey("raw",encode(password),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey(
    {name:"PBKDF2",salt,iterations:250000,hash:"SHA-256"},
    base,
    {name:"AES-GCM",length:256},
    false,
    [use]
  );
}

export async function createPasswordShareLink(viewLink,password){
  if(!password||password.length<4)throw Error("Choose a password of at least 4 characters.");
  const m=String(viewLink||"").match(/^(.*)#view\/([a-f0-9]{64})\/([a-f0-9]{64})(?:\/([a-f0-9]{64}))?$/);
  if(!m)throw Error("Invalid share link.");
  const [,prefix,id,rawKeyHex,grant=""]=m;
  const salt=random(16),iv=random(12);
  const wrapKey=await deriveShareKey(password,salt,"encrypt");
  const wrapped=new Uint8Array(await crypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:encode("coursework-share-v1:"+id)},
    wrapKey,
    bytes(rawKeyHex+grant)
  ));
  const packed=new Uint8Array(salt.length+iv.length+wrapped.length);
  packed.set(salt,0);packed.set(iv,16);packed.set(wrapped,28);
  return `${prefix}#locked/${id}/${toBase64Url(packed)}`;
}

export async function unlockLockedFragment(fragment,password){
  const m=String(fragment||"").match(/^locked\/([a-f0-9]{64})\/([A-Za-z0-9_-]{80,200})$/);
  if(!m)throw Error("Invalid protected link.");
  const [,id,token]=m;
  const packed=fromBase64Url(token);
  if(packed.length<44)throw Error("Invalid protected link.");
  const salt=packed.subarray(0,16),iv=packed.subarray(16,28),wrapped=packed.subarray(28);
  const unwrapKey=await deriveShareKey(password,salt,"decrypt");
  try{
    const rawKey=new Uint8Array(await crypto.subtle.decrypt(
      {name:"AES-GCM",iv,additionalData:encode("coursework-share-v1:"+id)},
      unwrapKey,
      wrapped
    ));
    if(rawKey.length!==32 && rawKey.length!==64)throw Error();
    return `view/${id}/${hex(rawKey.slice(0,32))}`+(rawKey.length===64?"/"+hex(rawKey.slice(32)):"");
  }catch{
    throw Error("Incorrect password.");
  }
}

export async function inspectPptxFonts(file,report){
  if (!file || !/\.pptx$/i.test(file.name)) return {resolved:[],missing:[]};
  report?.("Checking fonts in presentation…");
  const data = await file.arrayBuffer();
  const {Package} = await import("./package.js");
  const {resolvePptxFontsForUpload} = await import("./fonts.js");
  const pkg = new Package(data);
  return resolvePptxFontsForUpload(pkg,report);
}

export async function upload(file,report,fontBundle,accountId){
  const page=location.origin+BASE+"/view/private";
  const isPptx=/\.pptx$/i.test(file?.name||"");
  const maxRawBytes=isPptx?1024*1024*1024:240*1024*1024;
  if (!file?.size || file.size>maxRawBytes) {
    throw Error(isPptx?"Choose a non-empty .pptx file up to 1 GB.":"Choose a non-empty .pdf file up to 240 MB.");
  }

  let error = "Couldn’t open this file. Choose a valid PDF or unprotected .pptx file.";
  try {
    report("Checking your file…");
    let data = await file.arrayBuffer();
    if (isPptx) {
      const { optimizePptxBuffer } = await import("./optimize.js");
      const opt = await optimizePptxBuffer(data, { report });
      data = await (await import("./slides.js")).prepare(opt.bytes, report);
    } else if (!/\.pdf$/i.test(file.name) || new TextDecoder().decode(data.slice(0,5))!=="%PDF-") throw Error();
    const payloadSize = (data instanceof Blob ? data.size : data.byteLength) + encode(file.name).byteLength + 1;
    if (payloadSize > 248 * 1024 * 1024) {
      throw Error("Optimized file is still over the 248 MB storage limit.");
    }
    error = "Sign in again before uploading.";
    const session = await fetch(BASE+"/api/auth/session", {cache:"no-store", credentials:"same-origin"});
    if (!accountId || !session.ok || (await session.json()).user?.id !== accountId) throw Error();
    report("Encrypting on this device…");
    error = "Encryption failed. Use a modern browser over HTTPS.";
    const key = hex(random(32)), iv = random(12), token = hex(random(32));
    const id = hex(await crypto.subtle.digest("SHA-256",encode(token)));
    const encKey = await keyFor(key,"encrypt");
    const payload = await new Blob([encode(file.name),new Uint8Array(1),data]).arrayBuffer();
    const ciphertext = await crypto.subtle.encrypt(options(iv,id),encKey,payload);
    report("Uploading encrypted file…");
    error = "Upload failed. Check your connection and try again.";
    const result = await fetch(api,{method:"POST",credentials:"same-origin",redirect:"error",headers:{"X-Object":id,"X-Account-Id":accountId},
      body:new Blob([iv,ciphertext],{type:"application/octet-stream"})});
    if (result.status === 401) error = "Sign in again before uploading.";
    if (!result.ok) throw Error();

    // Encrypt and store font metadata & user-uploaded custom fonts in the vault
    const hasFontState = fontBundle && (
      Object.keys(fontBundle.uploaded || {}).length > 0 ||
      Object.keys(fontBundle.mapped || {}).length > 0 ||
      (fontBundle.ignored || []).length > 0
    );
    if (hasFontState) {
      report("Encrypting custom font settings…");
      const fontIv = random(12);
      const fontPlain = encode(JSON.stringify({
        uploaded: fontBundle.uploaded || {},
        mapped: fontBundle.mapped || {},
        ignored: fontBundle.ignored || [],
      }));
      const fontCipher = await crypto.subtle.encrypt(options(fontIv, id + ":slide:fonts"), encKey, fontPlain);
      const fontRes = await fetch(api + "?slide=fonts", {
        credentials: "same-origin", redirect: "error",
        method: "PUT",
        headers: { Authorization: "Bearer " + token, "If-Match": "none", "X-Account-Id": accountId },
        body: new Blob([fontIv, fontCipher], { type: "application/octet-stream" }),
      });
      if (!fontRes.ok) throw Error();
    }

    return {
      view:page+"#view/"+id+"/"+key,
      owner:page+"#owner/"+id+"/"+key+"/"+token,
      remove:page+"#delete/"+token
    };
  } catch(e){throw Error(/^(PowerPoint|Presentation and previews|Up to 300|Optimized file|Choose a non-empty)/.test(e.message)?e.message:error)}
}

export async function removeFile(token) {
  const result=await request(api,{method:"DELETE",headers:{Authorization:"Bearer "+token}});
  if(!result.ok)throw Error("Deletion failed");
}

export async function openFile(fragment, originalFragment = fragment, onProgress) {
    const [role,id,key,token]=fragment.split("/");
    if(!/^(view|owner)$/.test(role)||![id,key].every(v=>/^[a-f0-9]{64}$/.test(v)))throw Error();
    if(role==="owner"&&(!/^[a-f0-9]{64}$/.test(token)||hex(await crypto.subtle.digest("SHA-256",encode(token)))!==id))throw Error();
    if(token&&!/^[a-f0-9]{64}$/.test(token))throw Error();
    const access = token ? {headers:{Authorization:"Bearer "+token}} : {};
    onProgress?.({ label: "Opening presentation…", pct: null });

    const decryptKeyPromise = keyFor(key, "decrypt");
    const slidesModPromise = import("./slides.js");

    // 1. Fetch lightweight metadata + presigned R2 URLs (~2 KB)
    const metaRes = await request(api+"?id="+id+"&meta=1", access);
    if (!metaRes.ok) throw Error();
    const meta = await metaRes.json();
    const edited = new Set(Array.isArray(meta.edited) ? meta.edited.map(Number) : []);
    const slideUrls = meta.slideUrls || {};
    const settings = (iv, n) => options(iv, id + ":slide:" + n);
    let highPriorityInFlight = 0;

    async function read(n, { cacheable = false, priority = "auto" } = {}) {
      const cacheKey = `${api}?id=${id}&slide=${n}`;
      if (cacheable && typeof caches !== "undefined") {
        try {
          const cache = await caches.open("vellum-vault-v1");
          const hit = await cache.match(cacheKey);
          if (hit) {
            const encrypted = new Uint8Array(await hit.arrayBuffer());
            const plain = await crypto.subtle.decrypt(settings(encrypted.subarray(0, 12), n), await decryptKeyPromise, encrypted.subarray(12));
            return { tag: "cached", data: new Uint8Array(plain) };
          }
        } catch {}
      }

      if (priority === "high") highPriorityInFlight++;
      try {
        // Prefer direct CDN / R2 URL (skips Next.js proxy hop) for read-only / preview chunks
        let result = null;
        const directUrl = slideUrls[String(n)];
        if (directUrl && (cacheable || role !== "owner")) {
          try {
            const isVersionedCdn = directUrl.includes("?v=");
            const r = await fetch(directUrl, { mode: "cors", credentials: "omit", cache: isVersionedCdn ? "default" : "no-store", priority });
            if (r.ok) result = r;
          } catch {}
        }
        if (!result) {
          result = await request(api + "?id=" + id + "&slide=" + n, { ...access, priority });
        }
        if (!result.ok) throw Error();
        const tag = result.headers.get("ETag") || "none";
        if (result.status === 204) return { tag };
        const encrypted = new Uint8Array(await result.arrayBuffer());
        if (cacheable && typeof caches !== "undefined") {
          void caches.open("vellum-vault-v1").then((c) =>
            c.put(cacheKey, new Response(encrypted, { headers: { "Content-Type": "application/octet-stream" } }))
          ).catch(() => {});
        }
        const plain = await crypto.subtle.decrypt(settings(encrypted.subarray(0, 12), n), await decryptKeyPromise, encrypted.subarray(12));
        return { tag, data: new Uint8Array(plain) };
      } finally {
        if (priority === "high") highPriorityInFlight = Math.max(0, highPriorityInFlight - 1);
      }
    }

    async function write(n, patch, tag) {
      const iv = random(12);
      const encrypted = await crypto.subtle.encrypt(settings(iv, n), await keyFor(key, "encrypt"), patch);
      const result = await request(api + "?slide=" + n, {
        method: "PUT",
        signal: AbortSignal.timeout(25000),
        headers: { Authorization: "Bearer " + token, "If-Match": tag },
        body: new Blob([iv, encrypted], { type: "application/octet-stream" }),
      });
      if (result.status === 409) throw new DOMException("This slide changed elsewhere. Reopen your editing link.", "VersionConflict");
      if (!result.ok) throw Error("Save failed. Check your connection and available space.");
      return result.headers.get("ETag");
    }

    // Kick off metadata reads in parallel
    const orderPromise = meta.hasOrder ? read("order") : Promise.resolve({ tag: "none" });
    const bookmarksPromise = meta.hasBookmarks ? read("bookmarks") : Promise.resolve({ tag: "none" });
    const notesPromise = meta.hasNotes ? read("notes") : Promise.resolve({ tag: "none" });

    // Lazy-load custom font settings in background (only needed for Edit Slide)
    let fontsRecord = { tag: "none" };
    const fontState = { uploaded: {}, mapped: {}, ignored: [] };
    if (meta.hasFonts) {
      void read("fonts").then((rec) => {
        fontsRecord = rec;
        if (rec.data) Object.assign(fontState, JSON.parse(new TextDecoder().decode(rec.data)));
      }).catch(() => {});
    }
    let fontQueue = Promise.resolve();
    const saveFonts = role !== "owner" ? null : next => {
      const pending = fontQueue.then(async () => {
        fontsRecord.tag = await write("fonts", encode(JSON.stringify(next)), fontsRecord.tag);
      });
      fontQueue = pending.catch(() => {});
      return pending;
    };

    const resolveViewLink = () => {
      const base = location.origin + BASE + "/view/private#";
      if (role === "owner") {
        const [mode, value] = (meta.viewerAccess || "").split("/");
        if (mode === "original") return base + `view/${id}/${key}`;
        if (mode === "view") return base + `view/${id}/${key}/${value}`;
        if (mode === "locked") return base + `locked/${id}/${value}`;
        return "";
      }
      if (originalFragment.startsWith("locked/" + id + "/") || originalFragment.startsWith("view/" + id + "/")) {
        return base + originalFragment;
      }
      return "";
    };

    // Helper to fetch & decrypt the full encrypted file (from CacheStorage -> CDN/R2 URL -> /api/vault)
    async function loadFullFile(progressCb, { background = false } = {}) {
      const total = Number(meta.size || 0);
      const cacheKey = `${api}?id=${id}&v=${total}`;
      let body = null;
      if (total > 0 && typeof caches !== "undefined") {
        try {
          const cache = await caches.open("vellum-vault-v1");
          const cached = await cache.match(cacheKey);
          if (cached) {
            progressCb?.({ label: "Opening presentation…", pct: 100, loadedMB: total / (1024 * 1024), totalMB: total / (1024 * 1024), remainingMB: 0, etaSec: null });
            body = new Uint8Array(await cached.arrayBuffer());
          }
        } catch {}
      }

      if (!body) {
        let res = null;
        if (meta.fileUrl) {
          try {
            const isVersionedCdn = meta.fileUrl.includes("?v=");
            const direct = await fetch(meta.fileUrl, {
              mode: "cors",
              credentials: "omit",
              cache: isVersionedCdn ? "default" : "no-store",
              priority: background ? "low" : "auto",
            });
            if (direct.ok) res = direct;
          } catch {}
        }
        if (!res) {
          res = await request(api + "?id=" + id, { ...access, priority: background ? "low" : "auto" });
          if (!res.ok) throw Error();
        }
        const streamTotal = total || Number(res.headers.get("X-File-Size") || res.headers.get("Content-Length") || "0");
        if (res.body) {
          const reader = res.body.getReader();
          const chunks = [];
          let loaded = 0, lastUpdate = 0;
          const startedAt = performance.now();
          const totalMB = streamTotal > 0 ? streamTotal / (1024 * 1024) : 0;
          progressCb?.({ label: "Opening presentation…", pct: streamTotal > 0 ? 0 : null, loadedMB: 0, totalMB, remainingMB: totalMB, etaSec: null });
          while (true) {
            if (background && highPriorityInFlight > 0) {
              await new Promise((r) => setTimeout(r, 20));
              continue;
            }
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            loaded += value.byteLength;
            const now = performance.now();
            if (now - lastUpdate > 60 || (streamTotal > 0 && loaded >= streamTotal)) {
              lastUpdate = now;
              const elapsedSec = (now - startedAt) / 1000;
              const loadedMB = loaded / (1024 * 1024);
              const remainingBytes = streamTotal > 0 ? Math.max(0, streamTotal - loaded) : 0;
              const remainingMB = remainingBytes / (1024 * 1024);
              const speedBps = elapsedSec > 0.35 ? loaded / elapsedSec : 0;
              const etaSec = speedBps > 0 && remainingBytes > 0 ? Math.max(1, Math.ceil(remainingBytes / speedBps)) : null;
              const pct = streamTotal > 0 ? Math.min(100, Math.round((loaded / streamTotal) * 100)) : null;
              progressCb?.({ label: "Opening presentation…", pct, loadedMB, totalMB, remainingMB, etaSec });
            }
          }
          body = new Uint8Array(loaded);
          let offset = 0;
          for (const chunk of chunks) {
            body.set(chunk, offset);
            offset += chunk.byteLength;
          }
          if (streamTotal > 0 && loaded === streamTotal && typeof caches !== "undefined") {
            void caches.open("vellum-vault-v1").then((cache) =>
              cache.put(cacheKey, new Response(body, { headers: { "Content-Type": "application/octet-stream" } }))
            ).catch(() => {});
          }
        } else {
          body = new Uint8Array(await res.arrayBuffer());
        }
      }

      progressCb?.({ label: "Opening presentation…", pct: 100, loadedMB: body.byteLength / (1024 * 1024), totalMB: body.byteLength / (1024 * 1024), remainingMB: 0, etaSec: null });
      const data = new Uint8Array(await crypto.subtle.decrypt(options(body.slice(0, 12), id), await decryptKeyPromise, body.slice(12)));
      const split = data.indexOf(0);
      if (split < 1 || split > 2048) throw Error();
      const name = new TextDecoder().decode(data.slice(0, split));
      const pdf = /\.pdf$/i.test(name);
      if (!pdf && !/\.pptx$/i.test(name)) throw Error();
      const input = data.subarray(split + 1);
      const slides = pdf ? null : await slidesModPromise;
      const unpacked = pdf ? { file: input, pages: [] } : slides.unpack(input);
      return { name, pdf, slides, ...unpacked };
    }

    // 2. FAST PATH: Per-slide encrypted lazy loading (<0.5s cold open — zero 141 MB download!)
    if (meta.hasManifest) {
      const [manifestRec, orderRecord, bookmarks, notesRecord, slides] = await Promise.all([
        read("manifest", { cacheable: true }),
        orderPromise,
        bookmarksPromise,
        notesPromise,
        slidesModPromise,
      ]);
      const manifest = manifestRec.data ? JSON.parse(new TextDecoder().decode(manifestRec.data)) : null;
      if (manifest && manifest.kind === "pptx" && manifest.count > 0) {
        const initialOrder = orderRecord.data ? JSON.parse(new TextDecoder().decode(orderRecord.data)) : null;
        let orderQueue = Promise.resolve();
        const saveOrder = role !== "owner" ? null : next => {
          const pending = orderQueue.then(async () => {
            orderRecord.tag = await write("order", encode(JSON.stringify(next)), orderRecord.tag);
          });
          orderQueue = pending.catch(() => {});
          return pending;
        };

        const readPreview = async (orig, { priority = "auto" } = {}) => {
          try {
            const rec = await read(`p${orig}`, { cacheable: true, priority });
            return rec.data || null;
          } catch {
            return null;
          }
        };

        const source = slides.lazyViewer({
          manifest,
          edited,
          read,
          readPreview,
          loadFull: (progressCb) => loadFullFile(progressCb, { background: true }),
          write: role === "owner" ? write : null,
          fontState,
          saveFonts,
          initialOrder,
          saveOrder,
        });

        const folders = bookmarks.data ? JSON.parse(new TextDecoder().decode(bookmarks.data)) : [];
        let queue = Promise.resolve();
        const notes = notesRecord.data ? JSON.parse(new TextDecoder().decode(notesRecord.data)) : [];
        let notesQueue = Promise.resolve();

        return {
          ...source, folders, notes, viewLink: resolveViewLink(),
          saveFolders: role !== "owner" ? null : next => {
            const pending = queue.then(async () => {
              bookmarks.tag = await write("bookmarks", encode(JSON.stringify(next)), bookmarks.tag);
            });
            queue = pending.catch(() => {});
            return pending;
          },
          saveNotes: role !== "owner" ? null : next => {
            const pending = notesQueue.then(async () => {
              notesRecord.tag = await write("notes", encode(JSON.stringify(next)), notesRecord.tag);
            });
            notesQueue = pending.catch(() => {});
            return pending;
          },
        };
      }
    }

    // 3. STANDARD PATH (PDFs or legacy PPTX without manifest yet)
    const { name, pdf, slides, file, pages } = await loadFullFile(onProgress);
    const [orderRecord, bookmarks, notesRecord] = await Promise.all([orderPromise, bookmarksPromise, notesPromise]);
    const initialOrder = orderRecord.data
      ? JSON.parse(new TextDecoder().decode(orderRecord.data))
      : null;
    let orderQueue = Promise.resolve();
    const saveOrder = role !== "owner" ? null : next => {
      const pending = orderQueue.then(async () => {
        orderRecord.tag = await write("order", encode(JSON.stringify(next)), orderRecord.tag);
      });
      orderQueue = pending.catch(() => {});
      return pending;
    };

    const source = pdf
      ? await (await import("./pdf.js")).pdfSource(file, name, initialOrder, saveOrder)
      : slides.viewer({ file, pages, edited, read, write: role === "owner" ? write : null, name, fontState, saveFonts, initialOrder, saveOrder });
    const folders = bookmarks.data ? JSON.parse(new TextDecoder().decode(bookmarks.data)) : [];
    let queue = Promise.resolve();
    const notes = notesRecord.data ? JSON.parse(new TextDecoder().decode(notesRecord.data)) : [];
    let notesQueue = Promise.resolve();

    // Auto-backfill per-slide encrypted previews + manifest in background for existing PPTX decks!
    if (role === "owner" && !pdf && !meta.hasManifest && pages.length > 0) {
      void (async () => {
        try {
          const info = slides.findVideoSlides(file);
          if (pages.length !== info.count) return;
          let cursor = 0;
          const concurrency = 6;
          await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, async () => {
            while (cursor < pages.length) {
              const i = cursor++;
              await write(`p${i}`, pages[i], "none").catch(() => {});
            }
          }));
          const manifestObj = { kind: "pptx", name, count: info.count, ratio: info.ratio, videoSlides: info.videoSlides };
          await write("manifest", encode(JSON.stringify(manifestObj)), "none");
        } catch {}
      })();
    }

    return {
      ...source, folders, notes, viewLink: resolveViewLink(),
      saveFolders: role !== "owner" ? null : next => {
        const pending = queue.then(async () => {
          bookmarks.tag = await write("bookmarks", encode(JSON.stringify(next)), bookmarks.tag);
        });
        queue = pending.catch(() => {});
        return pending;
      },
      saveNotes: role !== "owner" ? null : next => {
        const pending = notesQueue.then(async () => {
          notesRecord.tag = await write("notes", encode(JSON.stringify(next)), notesRecord.tag);
        });
        notesQueue = pending.catch(() => {});
        return pending;
      },
    };
}
