const api="/coursework/api/vault";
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
  const m=String(viewLink||"").match(/^(.*)#view\/([a-f0-9]{64})\/([a-f0-9]{64})$/);
  if(!m)throw Error("Invalid share link.");
  const [,prefix,id,rawKeyHex]=m;
  const salt=random(16),iv=random(12);
  const wrapKey=await deriveShareKey(password,salt,"encrypt");
  const wrapped=new Uint8Array(await crypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:encode("coursework-share-v1:"+id)},
    wrapKey,
    bytes(rawKeyHex)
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
    return `view/${id}/${hex(rawKey)}`;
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

export async function upload(file,report,fontBundle){
  const page=location.origin+"/coursework/view/private";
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
    report("Encrypting on this device…");
    error = "Encryption failed. Use a modern browser over HTTPS.";
    const key = hex(random(32)), iv = random(12), token = hex(random(32));
    const id = hex(await crypto.subtle.digest("SHA-256",encode(token)));
    const encKey = await keyFor(key,"encrypt");
    const payload = await new Blob([encode(file.name),new Uint8Array(1),data]).arrayBuffer();
    const ciphertext = await crypto.subtle.encrypt(options(iv,id),encKey,payload);
    report("Uploading encrypted file…");
    error = "Upload failed. Check your connection and try again.";
    const result = await request(api,{method:"POST",headers:{"X-Object":id},
      body:new Blob([iv,ciphertext],{type:"application/octet-stream"})});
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
      const fontRes = await request(api + "?slide=fonts", {
        method: "PUT",
        headers: { Authorization: "Bearer " + token, "If-Match": "none" },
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

export async function openFile(fragment) {
    const [role,id,key,token]=fragment.split("/");
    if(!/^(view|owner)$/.test(role)||![id,key].every(v=>/^[a-f0-9]{64}$/.test(v)))throw Error();
    if(role==="owner"&&(!/^[a-f0-9]{64}$/.test(token)||hex(await crypto.subtle.digest("SHA-256",encode(token)))!==id))throw Error();
    const res = await request(api+"?id="+id);
    if (!res.ok) throw Error();
    const body = new Uint8Array(await res.arrayBuffer());
    const data = new Uint8Array(await crypto.subtle.decrypt(options(body.slice(0,12),id),
      await keyFor(key,"decrypt"),body.slice(12)));
    const split=data.indexOf(0);
    if(split<1 || split>2048) throw Error();
    const name=new TextDecoder().decode(data.slice(0,split));
    const pdf=/\.pdf$/i.test(name);
    if (!pdf && !/\.pptx$/i.test(name)) throw Error();
    const input=data.subarray(split+1);
    const slides=pdf?null:await import("./slides.js");
    const {file,pages}=pdf?{file:input}:slides.unpack(input);

    const edited=new Set((res.headers.get("X-Edited")||"").split(",").filter(Boolean).map(Number));
    const settings=(iv,n)=>options(iv,id+":slide:"+n);
    async function read(n){
      const result=await request(api+"?id="+id+"&slide="+n);
      if(!result.ok)throw Error();
      const tag=result.headers.get("ETag");
      if(result.status===204)return {tag};
      const encrypted=new Uint8Array(await result.arrayBuffer());
      const plain=await crypto.subtle.decrypt(settings(encrypted.subarray(0,12),n),await keyFor(key,"decrypt"),encrypted.subarray(12));
      return {tag,data:new Uint8Array(plain)};
    }
    async function write(n,patch,tag){
      const iv=random(12);
      const encrypted=await crypto.subtle.encrypt(settings(iv,n),await keyFor(key,"encrypt"),patch);
      const result=await request(api+"?slide="+n,{method:"PUT",headers:{Authorization:"Bearer "+token,"If-Match":tag},
        body:new Blob([iv,encrypted],{type:"application/octet-stream"})});
      if(result.status===409)throw Error("This slide changed elsewhere. Reopen your editing link.");
      if(!result.ok)throw Error("Save failed. Check your connection and available space.");
      return result.headers.get("ETag");
    }

    const fontsRecord = res.headers.has("X-Fonts") ? await read("fonts") : { tag: "none" };
    const fontState = fontsRecord.data
      ? JSON.parse(new TextDecoder().decode(fontsRecord.data))
      : { uploaded: {}, mapped: {}, ignored: [] };
    let fontQueue = Promise.resolve();
    const saveFonts = role !== "owner" ? null : next => {
      const pending = fontQueue.then(async () => {
        fontsRecord.tag = await write("fonts", encode(JSON.stringify(next)), fontsRecord.tag);
      });
      fontQueue = pending.catch(() => {});
      return pending;
    };

    const orderRecord = res.headers.has("X-Order") ? await read("order") : { tag: "none" };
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

    const source=pdf?await (await import("./pdf.js")).pdfSource(file,name,initialOrder,saveOrder):
      slides.viewer({file,pages,edited,read,write:role==="owner"?write:null,name,fontState,saveFonts,initialOrder,saveOrder});
    const bookmarks=res.headers.has("X-Bookmarks")?await read("bookmarks"):{tag:"none"};
    const folders=bookmarks.data?JSON.parse(new TextDecoder().decode(bookmarks.data)):[];
    let queue=Promise.resolve();

    const notesRecord=res.headers.has("X-Notes")?await read("notes"):{tag:"none"};
    const notes=notesRecord.data?JSON.parse(new TextDecoder().decode(notesRecord.data)):[];
    let notesQueue=Promise.resolve();

    return {...source,folders,notes,viewLink:location.origin+"/coursework/view/private#view/"+id+"/"+key,
      saveFolders:role!=="owner"?null:next=>{
        const pending=queue.then(async()=>{
          bookmarks.tag=await write("bookmarks",encode(JSON.stringify(next)),bookmarks.tag);
        });
        queue=pending.catch(()=>{});
        return pending;
      },
      saveNotes:role!=="owner"?null:next=>{
        const pending=notesQueue.then(async()=>{
          notesRecord.tag=await write("notes",encode(JSON.stringify(next)),notesRecord.tag);
        });
        notesQueue=pending.catch(()=>{});
        return pending;
      }
    };
}
