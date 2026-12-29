import { createReadStream } from "node:fs";
import sharp from "sharp";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { guard } from "@/app/lib/access";

const previews = new Map<string,{etag:string, bytes:Buffer}>();

export async function GET(req: Request, {params}: {params: Promise<{id:string, asset:string[]}>}) {
  const {id,asset} = await params;
  const denied = await guard(id, false);
  if (denied) return denied;
  const name = asset.join("/");
  if (!/^(?:(?:slide|thumb)-\d{4,5}\.webp|videos\/video-[0-9a-f]{6}\.(?:webp|mov|mp4|webm))$/.test(name))
    return new Response(null,{status:404});

  const file = join(process.cwd(),"data","slides",id,name);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return new Response(null,{status:404});
  const {size,mtimeMs} = info;
  const types:Record<string,string> = {webp:"image/webp",mp4:"video/mp4",mov:"video/quicktime",webm:"video/webm"};
  const preview = name.startsWith("slide-") && new URL(req.url).searchParams.get("preview") === "1";
  const etag = '"' + (preview ? "small-" : "") + size + "-" + mtimeMs + '"';
  const headers = new Headers({
    "Content-Type":types[name.split(".").pop()!], "Accept-Ranges":"bytes",
    "Cache-Control":"private, no-cache", ETag:etag,
  });
  if (req.headers.get("if-none-match") === etag) return new Response(null,{status:304,headers});
  if (preview) {
    let image = previews.get(file);
    if (!image || image.etag !== etag) {
      const bytes = await sharp(file).resize({width:1200, withoutEnlargement:true}).webp({quality:85}).toBuffer();
      image = {etag,bytes};
      if (previews.size >= 24) previews.delete(previews.keys().next().value!);
      previews.set(file,image);
    }
    return new Response(new Uint8Array(image.bytes),{headers});
  }
  const range = req.headers.get("range");
  let start = 0, end = size-1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid = () => new Response(null,{status:416,headers:{"Content-Range":"bytes */"+size}});
    if (!match || !(match[1] || match[2])) return invalid();
    start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
    if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    if (start > end) return invalid();
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+size);
  }
  headers.set("Content-Length",String(end-start+1));
  const stream = createReadStream(file,{start,end});
  return new Response(Readable.toWeb(stream) as ReadableStream,{headers,status:range?206:200});
}
