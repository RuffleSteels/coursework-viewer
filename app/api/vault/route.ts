import {createReadStream} from "node:fs";
import {rename,rm,stat,unlink} from "node:fs/promises";
import {createWriteStream} from "node:fs";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {randomBytes} from "node:crypto";
import {join} from "node:path";
import {digest,root,valid} from "@/app/lib/vault";

function headers() {
  const h = new Headers({"Cache-Control":"no-store"});
  return h;
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  const h = headers();
  const file = join(root, "file-" + id);
  const info = valid(id) && await stat(file).catch(()=>null);
  if (!info) return new Response(null,{status:404,headers:h});
  const page=new URL(req.url).searchParams.get("slide");
  if(page!==null){
    if(page!=="bookmarks"&&page!=="fonts"&&page!=="order"&&page!=="notes"&&!/^[0-9]{1,5}$/.test(page))return new Response(null,{status:400,headers:h});
    const patch=await readFile(join(root,"changes-"+id,page)).catch(()=>null);
    h.set("ETag",patch?digestBytes(patch):"none");
    return new Response(patch?new Uint8Array(patch):null,{status:patch?200:204,headers:h});
  }
  const edited:string[]=await readdir(join(root,"changes-"+id)).catch(()=>[]);
  if(edited.includes("bookmarks"))h.set("X-Bookmarks","1");
  if(edited.includes("fonts"))h.set("X-Fonts","1");
  if(edited.includes("order"))h.set("X-Order","1");
  if(edited.includes("notes"))h.set("X-Notes","1");
  h.set("X-Edited",edited.filter(n=>/^[0-9]+$/.test(n)).join(","));
  h.set("Content-Type","application/octet-stream");
  h.set("Content-Length",String(info.size));
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream,{headers:h});
}

export async function DELETE(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /,"") || "";
  const h = headers();
  if (!valid(token)) return new Response(null,{status:400,headers:h});
  await rm(join(root,"file-" + digest(token)),{force:true});
  await rm(join(root,"changes-"+digest(token)),{force:true,recursive:true});
  return new Response(null,{status:204,headers:h});
}

import {mkdir,readFile,writeFile,readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const digestBytes=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");

export async function PUT(req:Request){
  const h=headers();
  const reply=(status:number)=>new Response(null,{status,headers:h});
  const token=req.headers.get("authorization")?.replace(/^Bearer /,"")||"";
  const id=digest(token);
  const page=new URL(req.url).searchParams.get("slide")||"";
  if(!valid(token)||!await stat(join(root,"file-"+id)).catch(()=>null))return reply(403);
  if(page!=="bookmarks"&&page!=="fonts"&&page!=="order"&&page!=="notes"&&(!/^[0-9]{1,5}$/.test(page)||Number(page)>=300))return reply(400);
  const size=Number(req.headers.get("content-length"));
  if(!size||size>101*1024*1024)return reply(413);
  const dir=join(root,"changes-"+id),path=join(dir,page);
  await mkdir(dir,{recursive:true,mode:0o700});
  const bytes=Buffer.from(await req.arrayBuffer());
  if(bytes.length!==size||size<29)return reply(400);
  const lock=join(dir,"writing");
  const lockInfo=await stat(lock).catch(()=>null);
  if(lockInfo&&Date.now()-lockInfo.mtimeMs>60_000)await rm(lock,{force:true});
  if(!await writeFile(lock,"",{flag:"wx"}).then(()=>true,()=>false))return reply(409);
  try{
    const current=await readFile(path).catch(()=>null);
    if(req.headers.get("if-match")!==(current?digestBytes(current):"none"))return reply(409);
    const names=await readdir(dir);
    let total=size;
    for(const name of names)if(name!==page)total+=(await stat(join(dir,name))).size;
    if(total>105*1024*1024)return reply(413);
    if(!await stat(join(root,"file-"+id)).catch(()=>null))return reply(403);
    await writeFile(path+".tmp",bytes,{mode:0o600});
    await rename(path+".tmp",path);
    h.set("ETag",digestBytes(bytes));
    return reply(204);
  }finally{await rm(lock,{force:true})}
}

export async function POST(req: Request) {
  const h = headers();
  const reply = (status:number) => new Response(null,{status,headers:h});
  const id = req.headers.get("x-object") || "";
  const length = Number(req.headers.get("content-length"));
  if (!req.body || !Number.isSafeInteger(length) || length < 30 || length > 250*1024*1024+4096) return reply(413);
  if (!valid(id)) return reply(400);
  await mkdir(root,{recursive:true,mode:0o700});
  const tmp = join(root,"pending-"+randomBytes(16).toString("hex"));
  try {
    const body = req.body;
    async function* bounded() {
      let size = 0;
      const reader = body.getReader();
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > length) throw new Error("Length exceeded");
        yield value;
      }
      if (size !== length) throw new Error("Incomplete upload");
    }
    await pipeline(bounded(),createWriteStream(tmp,{flags:"wx",mode:0o600}));
    const {link} = await import("node:fs/promises");
    await link(tmp,join(root,"file-"+id));
  } catch {
    return reply(409);
  } finally {
    await rm(tmp,{force:true});
  }
  return reply(201);
}
