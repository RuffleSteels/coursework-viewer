import {Package,playVideos} from "./package.js";
import {renderer} from "./render.js";
import {openDeck} from "./engine.js";
import {loadDeckFonts} from "./fonts.js";
import {zipSync,unzipSync,strToU8} from "fflate";

const magic="CW02";
const PREVIEW_KEY="__preview.png";
const word=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b};
export async function prepare(data,report){
  const pkg=new Package(data);
  const count=pkg.slides.length;
  if(count>300)throw Error("Up to 300 slides are supported.");
  report("Preparing presentation…");
  const open=await renderer(count);
  if(!open)return data;
  const pages=await open(data);
  const parts=[magic,word(data.byteLength),data];
  for(const page of pages)parts.push(word(page.size),page);
  const blob=new Blob(parts);
  if(blob.size>245*1024*1024)throw Error("Presentation and previews exceed 245 MiB.");
  return blob;
}

export function unpack(input){
  if(new TextDecoder().decode(input.subarray(0,4))!==magic)return {file:input,pages:[]};
  const view=new DataView(input.buffer,input.byteOffset,input.length);
  const pages=[];
  let offset=4;
  function part(){
    const size=view.getUint32(offset);
    offset+=4;
    if(size>input.length-offset)throw Error();
    const bytes=input.subarray(offset,offset+size);
    offset+=size;
    return bytes;
  }
  const file=part();
  while(offset<input.length)pages.push(part());
  return {file,pages};
}

function merge(pkg,patch){
  for(const [name,bytes] of Object.entries(patch)){
    if(!bytes || name===PREVIEW_KEY)continue;
    if(name==="[Content_Types].xml"){
      const parser=new DOMParser(),read=b=>parser.parseFromString(new TextDecoder().decode(b),"application/xml");
      const types=read(pkg.files[name]);
      const existing=new Set(Array.from(types.getElementsByTagNameNS("*","Override"),el=>el.getAttribute("PartName")));
      for(const item of read(bytes).getElementsByTagNameNS("*","Override"))
        if(!existing.has(item.getAttribute("PartName")))types.documentElement.append(item.cloneNode(true));
      pkg.files[name]=strToU8(new XMLSerializer().serializeToString(types));
    }else pkg.files[name]=bytes;
  }
}

export function findVideoSlides(file){
  const pkg=new Package(file);
  const out=[];
  const dec=new TextDecoder();
  for(let i=0;i<pkg.slides.length;i++){
    const relPath=pkg.slides[i].replace(/([^/]+)$/,"_rels/$1.rels");
    const raw=pkg.files[relPath];
    if(raw && /\.(mp4|mov|webm|m4v|wmv|avi)["']/i.test(dec.decode(raw)))out.push(i);
  }
  return {count:pkg.slides.length,ratio:pkg.w/pkg.h,videoSlides:out};
}

export function lazyViewer({manifest,edited,read,readPreview,loadFull,write,fontState,saveFonts,initialOrder,saveOrder}){
  const {name,count,ratio,videoSlides=[]}=manifest;
  const videoSet=new Set(videoSlides);
  const patches=new Map();
  const previewCache=new Map();
  let slideOrder=Array.isArray(initialOrder)&&initialOrder.length===count
    ? [...initialOrder]
    : Array.from({length:count},(_,i)=>i);
  const mapIndex=n=>slideOrder[n]??n;
  let fullViewerPromise=null;

  function ensureFull(){
    if(!fullViewerPromise){
      fullViewerPromise=loadFull().then(({file,pages})=>
        viewer({file,pages,edited,read,write,name,fontState,saveFonts,initialOrder:slideOrder,saveOrder})
      );
    }
    return fullViewerPromise;
  }

  async function loadPatch(n){
    if(!patches.has(n)){
      const result=await read(n);
      patches.set(n,{tag:result.tag,files:result.data?unzipSync(result.data):{}});
    }
    return patches.get(n);
  }

  return {
    name,count,ratio,
    dispose(){
      patches.clear();
      previewCache.clear();
      if(fullViewerPromise)void fullViewerPromise.then(v=>v.dispose()).catch(()=>{});
    },
    reorder:saveOrder?async nextZeroBased=>{
      const mapped=nextZeroBased.map(pos=>slideOrder[pos]);
      await saveOrder(mapped);
      slideOrder=mapped;
      if(fullViewerPromise){
        const v=await fullViewerPromise;
        if(v.reorder)await v.reorder(nextZeroBased);
      }
    }:null,
    async download(){
      const v=await ensureFull();
      return v.download();
    },
    async videos(n,host){
      const orig=mapIndex(n);
      if(!videoSet.has(orig)&&!edited.has(orig))return ()=>{};
      const v=await ensureFull();
      return v.videos(n,host);
    },
    async paint(n,canvas,small){
      const orig=mapIndex(n);
      canvas.width=small?320:1600;
      canvas.height=Math.round(canvas.width/ratio);
      if(edited.has(orig)){
        const patch=await loadPatch(orig);
        if(patch.files[PREVIEW_KEY]){
          const image=await createImageBitmap(new Blob([patch.files[PREVIEW_KEY]]));
          canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
          image.close();
          return;
        }
      }
      let bytes=previewCache.get(orig);
      if(!bytes){
        bytes=await readPreview(orig);
        if(bytes)previewCache.set(orig,bytes);
      }
      if(bytes){
        const image=await createImageBitmap(new Blob([bytes]));
        canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
        image.close();
        return;
      }
      const v=await ensureFull();
      return v.paint(n,canvas,small);
    },
    edit:write?async(n,canvas)=>{
      const v=await ensureFull();
      const orig=mapIndex(n);
      const changed=await v.edit(n,canvas);
      if(changed)patches.delete(orig);
      return changed;
    }:null
  };
}

export function viewer({file,pages,edited,read,write,name,fontState,saveFonts,initialOrder,saveOrder}){
  const source=new Package(file);
  const count=source.slides.length;
  const patches=new Map();
  let slideOrder=Array.isArray(initialOrder)&&initialOrder.length===count
    ? [...initialOrder]
    : Array.from({length:count},(_,i)=>i);
  const mapIndex=n=>slideOrder[n]??n;
  let currentFontState=fontState||{uploaded:{},mapped:{},ignored:[]};
  const slideFontsReady=new Map();
  const evictionTimers=new Map();
  const EVICT_AFTER_MS=60*60*1000; // 1 hour

  function cancelEviction(orig){
    const t=evictionTimers.get(orig);
    if(t){clearTimeout(t);evictionTimers.delete(orig)}
  }

  function scheduleEviction(orig){
    cancelEviction(orig);
    if(edited.has(orig)||!pages[orig])return;
    const timer=setTimeout(()=>{
      evictionTimers.delete(orig);
      if(edited.has(orig))return;
      source.evictSlide(orig);
      patches.delete(orig);
      slideFontsReady.delete(orig);
    },EVICT_AFTER_MS);
    evictionTimers.set(orig,timer);
  }

  function ensureSlideFonts(orig){
    if(!slideFontsReady.has(orig)){
      slideFontsReady.set(orig,loadDeckFonts(source,currentFontState,orig).catch(()=>{}));
    }
    return slideFontsReady.get(orig);
  }

  async function load(n){
    if(!patches.has(n)){
      const result=await read(n);
      patches.set(n,{tag:result.tag,files:result.data?unzipSync(result.data):{}});
    }
    return patches.get(n);
  }

  async function current(n){
    if(!edited.has(n))return source;
    const pkg=new Package(file);
    merge(pkg,(await load(n)).files);
    return pkg;
  }
  return {
    name,count,ratio:source.w/source.h,
    dispose(){
      for(const t of evictionTimers.values())clearTimeout(t);
      evictionTimers.clear();
      patches.clear();
    },
    reorder:saveOrder?async nextZeroBased=>{
      // nextZeroBased is an array of displayed indices [0..count-1] in their new order
      const mapped=nextZeroBased.map(pos=>slideOrder[pos]);
      await saveOrder(mapped);
      slideOrder=mapped;
    }:null,
    async download(){
      const isReordered=slideOrder.some((v,i)=>v!==i);
      if(!edited.size&&!isReordered)return file;
      const pkg=new Package(file);
      for(const n of edited)merge(pkg,(await load(n)).files);
      if(isReordered)pkg.reorderSlides(slideOrder);
      return pkg.bytes();
    },
    async videos(n,host){const orig=mapIndex(n);return playVideos(await current(orig),orig,host)},
    async paint(n,canvas,small){
      const orig=mapIndex(n);
      canvas.width=small?320:1600;
      canvas.height=Math.round(canvas.width*source.h/source.w);
      if(edited.has(orig)){
        const patch=await load(orig);
        if(patch.files[PREVIEW_KEY]){
          const image=await createImageBitmap(new Blob([patch.files[PREVIEW_KEY]]));
          canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
          image.close();
          return;
        }
      } else if(pages[orig]){
        const image=await createImageBitmap(new Blob([pages[orig]]));
        canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
        image.close();
        return;
      }
      await ensureSlideFonts(orig);
      const pkg=await current(orig);
      const deck=await openDeck(pkg.single(orig));
      try{
        await deck.render(0,canvas,{fit:"contain",width:canvas.width,height:canvas.height,dpr:1});
      }finally{deck.destroy()}
    },
    edit:write?async(n,canvas)=>{
      const orig=mapIndex(n);
      cancelEviction(orig);
      await ensureSlideFonts(orig);
      const {edit}=await import("./studio.js");
      const pkg=new Package(file),previous=await load(orig);
      merge(pkg,previous.files);
      const changed=await edit(pkg,orig,canvas,name,async (changes,previewBytes)=>{
        const merged={...previous.files,...changes};
        const clean={};
        for(const [k,v] of Object.entries(merged))if(v&&k!==PREVIEW_KEY)clean[k]=v;
        if(previewBytes)clean[PREVIEW_KEY]=previewBytes;

        const tag=await write(orig,zipSync(clean,{level:0}),previous.tag);
        patches.set(orig,{files:clean,tag});edited.add(orig);
      },{
        fontState:currentFontState,
        updateFonts:async nextState=>{
          currentFontState=nextState;
          slideFontsReady.clear();
          await ensureSlideFonts(orig);
          if(saveFonts)await saveFonts(currentFontState);
        }
      });
      if(!changed && !edited.has(orig)){
        scheduleEviction(orig);
      }
      return changed;
    }:null
  };
}
