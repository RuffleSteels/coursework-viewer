import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {mkdir,readFile,writeFile,unlink,readdir,stat,rename} from "node:fs/promises";
import {join} from "node:path";

const run=promisify(execFile);
// Reap cached images even if Next reloads the route.
const ttl=10*60*1000;
async function prune(dir:string){
  const names=(await readdir(dir)).filter(name=>/^[a-f0-9]{64}-[0-9]+$/.test(name));
  const entries=await Promise.all(names.map(async name=>{
    const path=join(dir,name);
    return {path,time:(await stat(path).catch(()=>null))?.mtimeMs||0};
  }));
  for(const [i,item] of entries.sort((a,b)=>b.time-a.time).entries()){
    if(i>=3||Date.now()-item.time>ttl)await unlink(item.path).catch(()=>{});
  }
}
function local(req: Request) {
  return process.env.NODE_ENV==="development" && process.env.LOCAL_POWERPOINT==="1" &&
    process.platform==="darwin" && /^(localhost|127\.0\.0\.1):3000$/.test(req.headers.get("host")||"");
}
export function GET(req:Request) {
  return new Response(null,{status:local(req)?204:404});
}

export async function POST(req:Request){
  if(!local(req)||req.headers.get("origin")!=="http://"+req.headers.get("host")||
     req.headers.get("content-type")!=="application/octet-stream")return new Response(null,{status:403});
  const count=Number(req.headers.get("x-pages"));
  const size=Number(req.headers.get("content-length"));
  if(!Number.isInteger(count)||count<1||count>300||!size||size>110*1024*1024)return new Response(null,{status:413});
  const bytes=Buffer.from(await req.arrayBuffer());
  if(bytes.length!==size||bytes.readUInt16BE(0)!==0x504b)return new Response(null,{status:400});
  const key=createHash("sha256").update(bytes).digest("hex")+"-"+count;
  const dir=join(process.cwd(),"data","render-temp");
  await mkdir(dir,{recursive:true,mode:0o700});
  await prune(dir);
  const cached=join(dir,key);
  let result=await readFile(cached).catch(()=>null);
  if(!result){
    const lock=join(dir,"busy");
    if(!await writeFile(lock,"",{flag:"wx"}).then(()=>true,()=>false))
      return new Response(null,{status:409});
    try{

      await writeFile(join(dir,"input.pptx"),bytes,{mode:0o600,flag:"wx"});
      await run(join(process.cwd(),"native","render"),[dir,String(count)],{timeout:180000});
      const chunks:Buffer[]=[];
      for(let i=1;i<=count;i++){
        const path=join(dir,i+".png");
        const image=await readFile(path);
        await unlink(path);
        const length=Buffer.alloc(4);
        length.writeUInt32BE(image.length);
        chunks.push(length,image);
      }
      result=Buffer.concat(chunks);
      await writeFile(cached+".part",result,{mode:0o600});
      await rename(cached+".part",cached);
      setTimeout(()=>prune(dir).catch(()=>{}),ttl+1000).unref();
    }catch(e){
      console.error("PowerPoint preview failed",e);
      return new Response(null,{status:502});
    }finally{await unlink(lock)}
  }
  return new Response(new Uint8Array(result),{headers:{"Cache-Control":"no-store","Content-Type":"application/octet-stream"}});
}
