import {unzipSync,zipSync,strToU8} from "fflate";
import {extractNodeFonts,readThemeFonts} from "./fonts.js";

const relNS="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const drawNS="http://schemas.openxmlformats.org/drawingml/2006/main";
const presNS="http://schemas.openxmlformats.org/presentationml/2006/main";
const mediaRelNS="http://schemas.microsoft.com/office/2007/relationships/media";
const p14NS="http://schemas.microsoft.com/office/powerpoint/2010/main";
const all=(root,name)=>Array.from(root?.getElementsByTagNameNS("*",name)||[]);
const first=(root,name)=>all(root,name)[0];
const attr=(el,name)=>el?.getAttributeNS(relNS,name)||el?.getAttribute("r:"+name);
const serialize=doc=>strToU8(new XMLSerializer().serializeToString(doc));
function parse(data){
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(data),"application/xml");
  if(doc.doctype||first(doc,"parsererror"))throw Error("Invalid slide XML");
  return doc;
}
function target(path,rels,id){
  const link=all(rels,"Relationship").find(r=>r.getAttribute("Id")===id);
  if(!link||link.getAttribute("TargetMode")==="External")return;
  const url=new URL(link.getAttribute("Target"),"https://package.invalid/"+path);
  if(url.origin==="https://package.invalid")return decodeURIComponent(url.pathname.slice(1));
}
const links=path=>path.replace(/([^/]+)$/,"_rels/$1.rels");

function directChild(el,localName){
  if(!el)return null;
  for(const ch of el.children)if(ch.localName===localName)return ch;
  return null;
}

function rPrSignature(rPr){
  if(!rPr)return "";
  const clone=rPr.cloneNode(true);
  for(const a of ["dirty","smtClean","err","noProof","lang","altLang"])clone.removeAttribute(a);
  return new XMLSerializer().serializeToString(clone);
}

function parseSpacingVal(el){
  if(!el)return null;
  const pct=directChild(el,"spcPct");
  if(pct)return {type:"pct",val:Number(pct.getAttribute("val"))/100000};
  const pts=directChild(el,"spcPts");
  if(pts)return {type:"pts",val:Number(pts.getAttribute("val"))/100};
  return null;
}

function parseThemeColors(pkg,masterDoc){
  const colors={
    dk1:"#000000",lt1:"#ffffff",dk2:"#1f497d",lt2:"#eeece1",
    accent1:"#4f81bd",accent2:"#c0504d",accent3:"#9bbb59",
    accent4:"#8064a2",accent5:"#4bacc6",accent6:"#f79646",
  };
  for(const key of Object.keys(pkg.files)){
    if(!/^ppt\/theme\/theme\d*\.xml$/i.test(key))continue;
    try{
      const doc=parse(pkg.files[key]);
      const scheme=first(doc,"clrScheme");
      if(scheme){
        for(const ch of scheme.children){
          const srgb=directChild(ch,"srgbClr")?.getAttribute("val");
          const sys=directChild(ch,"sysClr")?.getAttribute("lastClr");
          if(srgb)colors[ch.localName]="#"+srgb;
          else if(sys)colors[ch.localName]="#"+sys;
        }
      }
      break;
    }catch{/* ignore */}
  }
  const clrMap={bg1:"lt1",tx1:"dk1",bg2:"lt2",tx2:"dk2"};
  const mapEl=masterDoc&&first(masterDoc,"clrMap");
  if(mapEl){
    for(const a of Array.from(mapEl.attributes))clrMap[a.localName]=a.value;
  }
  return {colors,clrMap};
}

function setTextPreservingSpaces(tEl,val){
  tEl.textContent=val;
  if(/^\s|\s$/.test(val))tEl.setAttribute("xml:space","preserve");
  else tEl.removeAttribute("xml:space");
}

function findPlaceholderTemplate(doc,phType,phIdx){
  if(!doc)return null;
  const spTree=first(doc,"spTree");
  if(!spTree)return null;
  let typeMatch=null;
  for(const node of spTree.children){
    if(node.localName!=="sp")continue;
    const ph=first(node,"ph");
    if(!ph)continue;
    const t=ph.getAttribute("type")||"";
    const i=ph.getAttribute("idx")||"";
    if(phIdx && i===phIdx)return node;
    if(phType && t===phType && !typeMatch)typeMatch=node;
    if(!phType && !phIdx && (t==="body"||t==="obj") && !typeMatch)typeMatch=node;
  }
  return typeMatch;
}

const PRESET_COLORS={
  black:"#000000",white:"#ffffff",red:"#ff0000",green:"#008000",blue:"#0000ff",
  yellow:"#ffff00",cyan:"#00ffff",magenta:"#ff00ff",gray:"#808080",grey:"#808080",
  dkGray:"#a9a9a9",ltGray:"#d3d3d3",orange:"#ffa500",purple:"#800080",navy:"#000080",
  teal:"#008080",maroon:"#800000",olive:"#808000",silver:"#c0c0c0",lime:"#00ff00",
};

function resolveSimpleColor(container,themeColors){
  if(!container)return null;
  const srgbEl=directChild(container,"srgbClr");
  const schemeEl=directChild(container,"schemeClr");
  const prstEl=directChild(container,"prstClr");
  const clrEl=srgbEl||schemeEl||prstEl;
  if(!clrEl)return null;
  let hex=null;
  if(srgbEl){
    const v=srgbEl.getAttribute("val");
    if(v)hex="#"+v;
  }else if(schemeEl&&themeColors){
    const v=schemeEl.getAttribute("val");
    const mapped=themeColors.clrMap[v]||v;
    if(themeColors.colors[mapped])hex=themeColors.colors[mapped];
  }else if(prstEl){
    const v=prstEl.getAttribute("val");
    if(v&&PRESET_COLORS[v])hex=PRESET_COLORS[v];
  }
  if(!hex)return null;
  const h=hex.replace(/^#/,"");
  if(h.length!==6)return hex;
  let r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);
  const tint=directChild(clrEl,"tint"),shade=directChild(clrEl,"shade");
  const lumMod=directChild(clrEl,"lumMod"),lumOff=directChild(clrEl,"lumOff");
  if(tint){const f=Number(tint.getAttribute("val"))/100000;r=Math.round(r*f+255*(1-f));g=Math.round(g*f+255*(1-f));b=Math.round(b*f+255*(1-f));}
  if(shade){const f=Number(shade.getAttribute("val"))/100000;r=Math.round(r*f);g=Math.round(g*f);b=Math.round(b*f);}
  if(lumMod||lumOff){
    let r1=r/255,g1=g/255,b1=b/255;
    const mx=Math.max(r1,g1,b1),mn=Math.min(r1,g1,b1);
    let hh=0,ss=0,ll=(mx+mn)/2;
    if(mx!==mn){
      const d=mx-mn;
      ss=ll>0.5?d/(2-mx-mn):d/(mx+mn);
      hh=mx===r1?(g1-b1)/d+(g1<b1?6:0):mx===g1?(b1-r1)/d+2:(r1-g1)/d+4;
      hh/=6;
    }
    if(lumMod)ll*=Number(lumMod.getAttribute("val"))/100000;
    if(lumOff)ll+=Number(lumOff.getAttribute("val"))/100000;
    ll=Math.max(0,Math.min(1,ll));
    if(ss===0){r=g=b=Math.round(ll*255);}
    else{
      const q=ll<0.5?ll*(1+ss):ll+ss-ll*ss,p=2*ll-q;
      const h2r=t=>{if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;};
      r=Math.round(h2r(hh+1/3)*255);g=Math.round(h2r(hh)*255);b=Math.round(h2r(hh-1/3)*255);
    }
  }
  const toHex=n=>Math.max(0,Math.min(255,n)).toString(16).padStart(2,"0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Merge adjacent <a:r> runs with identical visual formatting so spellcheck-split text edits cleanly.
function collectParagraphRuns(txBody,theme,styleChain,themeColors,fontRefMeta={}){
  if(!txBody)return [];
  const lstStyle=directChild(txBody,"lstStyle");
  const inheritedChain=(styleChain||[]).filter(Boolean);
  const readRPr=(rPr)=>{
    if(!rPr)return {};
    const out={};
    const sz=rPr.getAttribute("sz");
    if(sz!==null)out.sizePt=Number(sz)/100;
    const b=rPr.getAttribute("b");
    if(b!==null)out.bold=b==="1"||b==="true";
    const it=rPr.getAttribute("i");
    if(it!==null)out.italic=it==="1"||it==="true";
    const u=rPr.getAttribute("u");
    if(u!==null)out.underline=u!=="none";
    const latin=directChild(rPr,"latin")?.getAttribute("typeface");
    if(latin){
      const resolved=latin==="+mj-lt"?(theme?.mjLt||"Calibri Light"):latin==="+mn-lt"?(theme?.mnLt||"Calibri"):latin;
      if(resolved&&!resolved.startsWith("+"))out.font=resolved;
    }
    const solid=directChild(rPr,"solidFill");
    if(solid){
      const clr=resolveSimpleColor(solid,themeColors);
      if(clr)out.color=clr;
    }
    const baseline=rPr.getAttribute("baseline");
    if(baseline!==null)out.baseline=Number(baseline)/100000;
    return out;
  };
  const readPPr=(pPrEl)=>{
    if(!pPrEl)return {};
    const out={};
    const algn=pPrEl.getAttribute("algn");
    if(algn)out.align=algn;
    const lnSpc=parseSpacingVal(directChild(pPrEl,"lnSpc"));
    if(lnSpc)out.lnSpc=lnSpc;
    const spcBef=parseSpacingVal(directChild(pPrEl,"spcBef"));
    if(spcBef)out.spcBef=spcBef;
    const spcAft=parseSpacingVal(directChild(pPrEl,"spcAft"));
    if(spcAft)out.spcAft=spcAft;
    return out;
  };

  const paragraphs=[];
  for(const p of all(txBody,"p")){
    const pPr=directChild(p,"pPr");
    const lvl=Math.min(9,Math.max(1,Number(pPr?.getAttribute("lvl")||0)+1));

    // Full ECMA-376 inheritance:
    // presDefaultStyle -> master txStyle -> masterPh -> layoutPh -> shape <p:style><a:fontRef> -> shape lstStyle -> pPr
    let pStyle={align:"l",lnSpc:null,spcBef:null,spcAft:null};
    let baseMeta={
      font:theme?.mnLt||"Calibri",
      sizePt:18,
      bold:false,
      italic:false,
      underline:false,
      color:"#000000",
      baseline:0,
    };
    const applyStyleRoot=styleRoot=>{
      if(!styleRoot)return;
      const defPPr=directChild(styleRoot,"defPPr");
      const lvlPPr=directChild(styleRoot,`lvl${lvl}pPr`);
      if(defPPr){
        pStyle={...pStyle,...readPPr(defPPr)};
        baseMeta={...baseMeta,...readRPr(directChild(defPPr,"defRPr"))};
      }
      if(lvlPPr){
        pStyle={...pStyle,...readPPr(lvlPPr)};
        baseMeta={...baseMeta,...readRPr(directChild(lvlPPr,"defRPr"))};
      }
    };
    for(const styleRoot of inheritedChain)applyStyleRoot(styleRoot);
    // Shape's <p:style><a:fontRef> overrides deck/master defaults (e.g. white text on blue shapes)
    baseMeta={...baseMeta,...fontRefMeta};
    applyStyleRoot(lstStyle);
    if(pPr){
      pStyle={...pStyle,...readPPr(pPr)};
      baseMeta={...baseMeta,...readRPr(directChild(pPr,"defRPr"))};
    }
    const {align,lnSpc,spcBef,spcAft}=pStyle;

    const runs=[];
    const children=Array.from(p.children);
    for(const child of children){
      if(child.localName==="br"){
        runs.push({br:true,node:child});
        continue;
      }
      if(child.localName!=="r")continue;
      const t=directChild(child,"t");
      if(!t)continue;
      const rPr=directChild(child,"rPr");
      const sig=rPrSignature(rPr);
      const prev=runs[runs.length-1];
      if(prev && !prev.br && prev.sig===sig && prev.lastNode.nextElementSibling===child){
        prev.nodes.push({r:child,t});
        prev.lastNode=child;
      }else{
        runs.push({sig,rPr,nodes:[{r:child,t}],lastNode:child});
      }
    }
    const endRPr=directChild(p,"endParaRPr");
    paragraphs.push({
      p,
      pPr,
      align,
      lnSpc,
      spcBef,
      spcAft,
      endMeta:{...baseMeta,...readRPr(endRPr)},
      groups:runs.map(g=>g.br?({br:true,node:g.node,meta:baseMeta,text:"\n"}):({
        rPr:g.rPr,
        nodes:g.nodes,
        meta:{...baseMeta,...readRPr(g.rPr)},
        get text(){return g.nodes.map(n=>n.t.textContent||"").join("")},
        set text(val){
          setTextPreservingSpaces(g.nodes[0].t,val);
          for(let i=1;i<g.nodes.length;i++)g.nodes[i].r.remove();
          g.nodes.length=1;
        }
      }))
    });
  }
  return paragraphs;
}

export class Package {
  constructor(bytes){
    let size=0,count=0;
    this._raw=new Uint8Array(bytes);
    const raw=this._raw;
    this.files=Object.create(null);
    this._defineLazy=(path)=>{
      Object.defineProperty(this.files,path,{enumerable:true,configurable:true,
        get:()=>{
          const result=unzipSync(raw,{filter:entry=>entry.name===path})[path];
          this.files[path]=result;
          return result;
        },
        set:value=>Object.defineProperty(this.files,path,{value,writable:true,enumerable:true,configurable:true})
      });
    };
    unzipSync(raw,{filter:f=>{
      size+=f.originalSize;
      if(size>400*1024*1024||++count>10000||f.name.split("/").includes(".."))throw Error("Package too large");
      if(!f.name.endsWith("/"))this._defineLazy(f.name);
      return false;
    }});
    const path="ppt/presentation.xml",doc=parse(this.files[path]),rels=parse(this.files[links(path)]);
    this.slides=all(doc,"sldId").map(el=>target(path,rels,attr(el,"id"))).filter(Boolean);
    const dims=first(doc,"sldSz");
    this.w=Number(dims.getAttribute("cx"));
    this.h=Number(dims.getAttribute("cy"));
    if(!this.w||!this.h||!this.slides.length)throw Error("Invalid presentation");
  }
  // Follow only this slide's media, layout, master and theme.
  single(index){
    const output=Object.create(null),path="ppt/presentation.xml";
    const doc=parse(this.files[path]),rels=parse(this.files[links(path)]);
    const active=this.slides[index];
    for(const node of all(doc,"sldId"))if(target(path,rels,attr(node,"id"))!==active)node.remove();
    for(const rel of all(rels,"Relationship")){
      if(rel.getAttribute("Type")?.endsWith("/slide")&&target(path,rels,rel.getAttribute("Id"))!==active)rel.remove();
    }
    output[path]=serialize(doc);
    output[links(path)]=serialize(rels);
    for(const key of ["[Content_Types].xml","_rels/.rels","ppt/presProps.xml","ppt/tableStyles.xml"])
      if(this.files[key])output[key]=this.files[key];
    const visit=key=>{
      if(!key||output[key]||!this.files[key])return;
      output[key]=this.files[key];
      const ref=links(key);
      if(!this.files[ref])return;
      output[ref]=this.files[ref];
      const relationships=parse(output[ref]);
      for(const rel of all(relationships,"Relationship")){
        const type=rel.getAttribute("Type")?.split("/").pop();
        if(["slide","notesSlide","video","media","audio"].includes(type))continue;
        if(type==="slideLayout"&&key!==active)continue;
        visit(target(key,relationships,rel.getAttribute("Id")));
      }
    };
    visit(active);
    return zipSync(output,{level:0});
  }
  bytes(){
    const files=Object.create(null);
    for(const [key,data] of Object.entries(this.files)){
      if(!data)continue;
      files[key]=/\.(xml|rels)$/i.test(key)?[data,{level:3}]:data;
    }
    return zipSync(files,{level:0});
  }
  #inheritedPlaceholders(slidePath,slideRels){
    const map=new Map();
    if(!slideRels)return map;
    const layoutRel=all(slideRels,"Relationship").find(r=>r.getAttribute("Type")?.endsWith("/slideLayout"));
    const layoutPath=layoutRel&&target(slidePath,slideRels,layoutRel.getAttribute("Id"));
    const sources=[];
    if(layoutPath&&this.files[layoutPath]){
      sources.push(layoutPath);
      const layoutRelsPath=links(layoutPath);
      if(this.files[layoutRelsPath]){
        const layoutRels=parse(this.files[layoutRelsPath]);
        const masterRel=all(layoutRels,"Relationship").find(r=>r.getAttribute("Type")?.endsWith("/slideMaster"));
        const masterPath=masterRel&&target(layoutPath,layoutRels,masterRel.getAttribute("Id"));
        if(masterPath&&this.files[masterPath])sources.push(masterPath);
      }
    }
    for(const srcPath of sources){
      try{
        const srcDoc=parse(this.files[srcPath]);
        const spTree=first(srcDoc,"spTree");
        if(!spTree)continue;
        for(const node of spTree.children){
          const ph=first(node,"ph");
          if(!ph)continue;
          const xfrm=first(directChild(node,"spPr"),"xfrm")||first(node,"xfrm");
          const off=first(xfrm,"off"),ext=first(xfrm,"ext");
          if(!off||!ext)continue;
          const box=[Number(off.getAttribute("x"))/this.w,Number(off.getAttribute("y"))/this.h,Number(ext.getAttribute("cx"))/this.w,Number(ext.getAttribute("cy"))/this.h];
          const type=ph.getAttribute("type")||"";
          const idx=ph.getAttribute("idx")||"";
          if(idx && !map.has("idx:"+idx))map.set("idx:"+idx,box);
          if(type && !map.has("type:"+type))map.set("type:"+type,box);
        }
      }catch{
        // Ignore malformed layout/master
      }
    }
    return map;
  }
  slide(n){
    const path=this.slides[n],doc=parse(this.files[path]),relPath=links(path);
    const rels=this.files[relPath]&&parse(this.files[relPath]);
    const inherited=this.#inheritedPlaceholders(path,rels);
    const theme=readThemeFonts(this);
    const presDoc=parse(this.files["ppt/presentation.xml"]);
    const presDefaultStyleEl=first(presDoc,"defaultTextStyle");
    let layoutDoc=null,masterDoc=null,masterStyles={title:null,body:null,other:null};
    try{
      const layoutRel=rels&&all(rels,"Relationship").find(r=>r.getAttribute("Type")?.endsWith("/slideLayout"));
      const layoutPath=layoutRel&&target(path,rels,layoutRel.getAttribute("Id"));
      layoutDoc=layoutPath&&this.files[layoutPath]&&parse(this.files[layoutPath]);
      const layoutRelsPath=layoutPath&&links(layoutPath);
      const layoutRels=layoutRelsPath&&this.files[layoutRelsPath]&&parse(this.files[layoutRelsPath]);
      const masterRel=layoutRels&&all(layoutRels,"Relationship").find(r=>r.getAttribute("Type")?.endsWith("/slideMaster"));
      const masterPath=masterRel&&target(layoutPath,layoutRels,masterRel.getAttribute("Id"));
      masterDoc=masterPath&&this.files[masterPath]&&parse(this.files[masterPath]);
      const txStyles=masterDoc&&first(masterDoc,"txStyles");
      masterStyles={
        title:txStyles&&directChild(txStyles,"titleStyle"),
        body:txStyles&&directChild(txStyles,"bodyStyle"),
        other:txStyles&&directChild(txStyles,"otherStyle"),
      };
    }catch{/* ignore */}
    const themeColors=parseThemeColors(this,masterDoc);
    const items=[];
    for(const node of first(doc,"spTree").children){
      if(!["pic","sp","cxnSp","graphicFrame","grpSp"].includes(node.localName))continue;
      const props=first(node,"cNvPr");
      const pr=directChild(node,"spPr")||directChild(node,"grpSpPr")||node;
      const xfrm=directChild(pr,"xfrm")||first(pr,"xfrm");
      const off=first(xfrm,"off"),ext=first(xfrm,"ext");
      const rot=Number(xfrm?.getAttribute("rot")||0)/60000;
      const ph=first(node,"ph");
      const phType=ph?.getAttribute("type")||"";
      const phIdx=ph?.getAttribute("idx")||"";
      let box=off&&ext ? [Number(off.getAttribute("x"))/this.w,Number(off.getAttribute("y"))/this.h,Number(ext.getAttribute("cx"))/this.w,Number(ext.getAttribute("cy"))/this.h] : null;
      if(!box && ph){
        box=(phIdx&&inherited.get("idx:"+phIdx))||(phType&&inherited.get("type:"+phType))||null;
      }
      const layoutPh=ph?findPlaceholderTemplate(layoutDoc,phType,phIdx):null;
      const masterPh=ph?findPlaceholderTemplate(masterDoc,phType,phIdx):null;
      const masterBucket=/^(title|ctrTitle)$/i.test(phType)
        ? masterStyles.title
        : ph
          ? masterStyles.body
          : masterStyles.other;
      const shapeStyleChain=[
        presDefaultStyleEl,
        masterBucket,
        masterPh&&directChild(directChild(masterPh,"txBody"),"lstStyle"),
        layoutPh&&directChild(directChild(layoutPh,"txBody"),"lstStyle"),
      ];
      // Optional <p:style><a:fontRef>
      const fontRef=directChild(directChild(node,"style"),"fontRef");
      const fontRefMeta={};
      if(fontRef){
        const fIdx=fontRef.getAttribute("idx");
        if(fIdx==="major"&&theme?.mjLt)fontRefMeta.font=theme.mjLt;
        else if(fIdx==="minor"&&theme?.mnLt)fontRefMeta.font=theme.mnLt;
        const fClr=resolveSimpleColor(fontRef,themeColors);
        if(fClr)fontRefMeta.color=fClr;
      }

      const video=first(node,"videoFile")||first(node,"media");
      const blip=first(node,"blip");
      const tbl=node.localName==="graphicFrame"?first(node,"tbl"):null;
      const txBodies=node.localName==="sp"?[directChild(node,"txBody")].filter(Boolean):
        node.localName==="grpSp"?all(node,"txBody"):[];
      const editableTxBody=txBodies.length===1?txBodies[0]:null;
      const paragraphs=editableTxBody?collectParagraphRuns(editableTxBody,theme,shapeStyleChain,themeColors,fontRefMeta):[];
      const runs=paragraphs.flatMap(p=>p.groups);
      let table=null;
      if(tbl){
        const gridCols=Array.from(first(tbl,"tblGrid")?.children||[]).filter(c=>c.localName==="gridCol");
        const rawW=gridCols.map(c=>Number(c.getAttribute("w")||1));
        const sumW=rawW.reduce((a,b)=>a+b,0)||1;
        const cols=rawW.map(w=>w/sumW);
        const tblStyleChain=[presDefaultStyleEl,masterStyles.other];
        const rows=Array.from(tbl.children).filter(c=>c.localName==="tr").map(tr=>{
          const cells=Array.from(tr.children).filter(c=>c.localName==="tc").map(tc=>{
            const tcPr=directChild(tc,"tcPr");
            const solid=directChild(tcPr,"solidFill");
            const bg=solid?resolveSimpleColor(solid,themeColors):null;
            const txBody=directChild(tc,"txBody");
            const cellParas=txBody?collectParagraphRuns(txBody,theme,tblStyleChain,themeColors):[];
            return {
              tc,txBody,bg,
              hMerge:tc.getAttribute("hMerge")==="1",
              vMerge:tc.getAttribute("vMerge")==="1",
              gridSpan:Math.max(1,Number(tc.getAttribute("gridSpan")||1)),
              rowSpan:Math.max(1,Number(tc.getAttribute("rowSpan")||1)),
              vert:tcPr?.getAttribute("vert")||"",
              anchor:tcPr?.getAttribute("anchor")||"t",
              marL:Number(tcPr?.getAttribute("marL")??91440),
              marR:Number(tcPr?.getAttribute("marR")??91440),
              marT:Number(tcPr?.getAttribute("marT")??45720),
              marB:Number(tcPr?.getAttribute("marB")??45720),
              paragraphs:cellParas,
            };
          });
          return {tr,cells};
        });
        table={tbl,cols,rows};
      }
      const bodyPr=(txBodies[0]&&directChild(txBodies[0],"bodyPr"))
        || (layoutPh&&directChild(directChild(layoutPh,"txBody"),"bodyPr"))
        || (masterPh&&directChild(directChild(masterPh,"txBody"),"bodyPr"));
      const normAutofit=bodyPr&&directChild(bodyPr,"normAutofit");
      const fontScale=normAutofit?.getAttribute("fontScale")?Number(normAutofit.getAttribute("fontScale"))/100000:1;
      const lnSpcReduction=normAutofit?.getAttribute("lnSpcReduction")?Number(normAutofit.getAttribute("lnSpcReduction"))/100000:0;
      const insets={
        l:Number(bodyPr?.getAttribute("lIns")??91440)/this.w,
        r:Number(bodyPr?.getAttribute("rIns")??91440)/this.w,
        t:Number(bodyPr?.getAttribute("tIns")??45720)/this.h,
        b:Number(bodyPr?.getAttribute("bIns")??45720)/this.h,
        anchor:bodyPr?.getAttribute("anchor")||"t",
        fontScale,
        lnSpcReduction,
      };
      const kind=tbl?"Table":node.localName==="grpSp"?"Group":video?"Video":node.localName==="pic"?"Image":runs.length?"Text":"Shape";
      const media=target(path,rels,attr(first(node,"media"),"embed")||attr(video,"link"));
      const name=props?.getAttribute("name")||kind;
      const fonts=runs.length?Array.from(extractNodeFonts(node,theme)):[];
      items.push({node,kind,name,box,rot,paragraphs,runs,table,insets,txBody:editableTxBody,fonts,media,blip,off,ext,doc,theme});
    }
    return {path,doc,relPath,rels,items};
  }
  move(item,box){
    const [x,y,w,h]=box;
    let off=item.off,ext=item.ext;
    if(!off||!ext){
      const doc=item.doc||item.node.ownerDocument;
      let spPr=directChild(item.node,"spPr")||directChild(item.node,"grpSpPr");
      if(!spPr){
        spPr=doc.createElementNS(item.node.namespaceURI,"p:spPr");
        item.node.append(spPr);
      }
      let xfrm=directChild(spPr,"xfrm");
      if(!xfrm){
        xfrm=doc.createElementNS(drawNS,"a:xfrm");
        spPr.prepend(xfrm);
      }
      off=directChild(xfrm,"off");
      if(!off){off=doc.createElementNS(drawNS,"a:off");xfrm.prepend(off)}
      ext=directChild(xfrm,"ext");
      if(!ext){ext=doc.createElementNS(drawNS,"a:ext");xfrm.append(ext)}
      item.off=off;item.ext=ext;
    }
    off.setAttribute("x",String(Math.round(x*this.w)));
    off.setAttribute("y",String(Math.round(y*this.h)));
    ext.setAttribute("cx",String(Math.round(w*this.w)));
    ext.setAttribute("cy",String(Math.round(h*this.h)));
    item.box=[...box];
  }
  removeItem(item){
    item.node.remove();
  }
  reorderItem(slide,item,mode){
    const spTree=first(slide.doc,"spTree");
    if(!spTree||!item?.node||item.node.parentNode!==spTree)return -1;
    const drawables=Array.from(spTree.children).filter(c=>["pic","sp","cxnSp","graphicFrame","grpSp"].includes(c.localName));
    const idx=drawables.indexOf(item.node);
    if(idx<0||drawables.length<2)return -1;
    if(mode==="front"){
      if(idx===drawables.length-1)return -1;
      spTree.append(item.node);
      return drawables.length-1;
    }
    if(mode==="back"){
      if(idx===0)return -1;
      spTree.insertBefore(item.node,drawables[0]);
      return 0;
    }
    if(mode==="forward"){
      if(idx>=drawables.length-1)return -1;
      drawables[idx+1].after(item.node);
      return idx+1;
    }
    if(mode==="backward"){
      if(idx<=0)return -1;
      spTree.insertBefore(item.node,drawables[idx-1]);
      return idx-1;
    }
    return -1;
  }
  moveItemToIndex(slide,item,targetIdx){
    const spTree=first(slide.doc,"spTree");
    if(!spTree||!item?.node||item.node.parentNode!==spTree)return -1;
    const drawables=Array.from(spTree.children).filter(c=>["pic","sp","cxnSp","graphicFrame","grpSp"].includes(c.localName));
    const fromIdx=drawables.indexOf(item.node);
    const dest=Math.max(0,Math.min(drawables.length-1,targetIdx));
    if(fromIdx<0||fromIdx===dest)return -1;
    drawables.splice(fromIdx,1);
    drawables.splice(dest,0,item.node);
    const nextSibling=drawables[dest+1];
    if(nextSibling)spTree.insertBefore(item.node,nextSibling);
    else spTree.append(item.node);
    return dest;
  }
  #nextShapeId(slide){
    let max=1;
    for(const el of all(slide.doc,"cNvPr")){
      const id=Number(el.getAttribute("id")||0);
      if(id>max)max=id;
    }
    return max+1;
  }
  #ensureSlideRels(slide){
    if(slide.rels)return slide.rels;
    const relsDoc=new DOMParser().parseFromString(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
      "application/xml"
    );
    slide.rels=relsDoc;
    return relsDoc;
  }
  addTextBox(slide,initialText="Click to edit text"){
    const doc=slide.doc;
    const spTree=first(doc,"spTree");
    const id=this.#nextShapeId(slide);
    const sp=doc.createElementNS(presNS,"p:sp");

    const nvSpPr=doc.createElementNS(presNS,"p:nvSpPr");
    const cNvPr=doc.createElementNS(presNS,"p:cNvPr");
    cNvPr.setAttribute("id",String(id));
    cNvPr.setAttribute("name","TextBox "+id);
    const cNvSpPr=doc.createElementNS(presNS,"p:cNvSpPr");
    cNvSpPr.setAttribute("txBox","1");
    const nvPr=doc.createElementNS(presNS,"p:nvPr");
    nvSpPr.append(cNvPr,cNvSpPr,nvPr);

    const spPr=doc.createElementNS(presNS,"p:spPr");
    const xfrm=doc.createElementNS(drawNS,"a:xfrm");
    const off=doc.createElementNS(drawNS,"a:off");
    off.setAttribute("x",String(Math.round(this.w*0.2)));
    off.setAttribute("y",String(Math.round(this.h*0.35)));
    const ext=doc.createElementNS(drawNS,"a:ext");
    ext.setAttribute("cx",String(Math.round(this.w*0.6)));
    ext.setAttribute("cy",String(Math.round(this.h*0.18)));
    xfrm.append(off,ext);
    const prstGeom=doc.createElementNS(drawNS,"a:prstGeom");
    prstGeom.setAttribute("prst","rect");
    prstGeom.append(doc.createElementNS(drawNS,"a:avLst"));
    spPr.append(xfrm,prstGeom,doc.createElementNS(drawNS,"a:noFill"));

    const txBody=doc.createElementNS(presNS,"p:txBody");
    const bodyPr=doc.createElementNS(drawNS,"a:bodyPr");
    bodyPr.setAttribute("wrap","square");
    const lstStyle=doc.createElementNS(drawNS,"a:lstStyle");
    const p=doc.createElementNS(drawNS,"a:p");
    const r=doc.createElementNS(drawNS,"a:r");
    const rPr=doc.createElementNS(drawNS,"a:rPr");
    rPr.setAttribute("lang","en-GB");
    rPr.setAttribute("sz","2400");
    const fill=doc.createElementNS(drawNS,"a:solidFill");
    const clr=doc.createElementNS(drawNS,"a:srgbClr");
    clr.setAttribute("val","000000");
    fill.append(clr);
    const latin=doc.createElementNS(drawNS,"a:latin");
    latin.setAttribute("typeface","Calibri");
    rPr.append(fill,latin);
    const t=doc.createElementNS(drawNS,"a:t");
    t.textContent=initialText;
    r.append(rPr,t);
    p.append(r);
    txBody.append(bodyPr,lstStyle,p);

    sp.append(nvSpPr,spPr,txBody);
    spTree.append(sp);
    return slide.items.length;
  }
  addMedia(slide,file,data,naturalW=16,naturalH=9){
    const video=file.type==="video/mp4";
    const ext=video?"mp4":file.type==="image/png"?"png":"jpg";
    const assetId="asset"+crypto.randomUUID().replaceAll("-","");
    const mediaPath="ppt/media/"+assetId+"."+ext;
    const rels=this.#ensureSlideRels(slide);

    const types=parse(this.files["[Content_Types].xml"]);
    const override=types.createElementNS(types.documentElement.namespaceURI,"Override");
    override.setAttribute("PartName","/"+mediaPath);
    override.setAttribute("ContentType",video?"video/mp4":ext==="png"?"image/png":"image/jpeg");
    types.documentElement.append(override);

    const addRel=(rId,type,targetPath)=>{
      const rel=rels.createElementNS(rels.documentElement.namespaceURI,"Relationship");
      rel.setAttribute("Id",rId);
      rel.setAttribute("Type",type);
      rel.setAttribute("Target",targetPath);
      rels.documentElement.append(rel);
    };

    const doc=slide.doc;
    const spTree=first(doc,"spTree");
    const shapeId=this.#nextShapeId(slide);
    const pic=doc.createElementNS(presNS,"p:pic");

    // Compute proportional box centered on the slide (max 50% width / 60% height)
    const imgRatio=(naturalW&&naturalH)?naturalW/naturalH:16/9;
    const slideRatio=this.w/this.h;
    let bw=0.5,bh=bw*slideRatio/imgRatio;
    if(bh>0.6){bh=0.6;bw=bh*imgRatio/slideRatio}
    const bx=(1-bw)/2,by=(1-bh)/2;

    const nvPicPr=doc.createElementNS(presNS,"p:nvPicPr");
    const cNvPr=doc.createElementNS(presNS,"p:cNvPr");
    cNvPr.setAttribute("id",String(shapeId));
    cNvPr.setAttribute("name",(video?"Video ":"Picture ")+shapeId);
    const cNvPicPr=doc.createElementNS(presNS,"p:cNvPicPr");
    const nvPr=doc.createElementNS(presNS,"p:nvPr");

    const blipFill=doc.createElementNS(presNS,"p:blipFill");
    const blip=doc.createElementNS(drawNS,"a:blip");

    if(video){
      const rVid=assetId+"vid",rMed=assetId+"med";
      addRel(rVid,relNS+"/video","../media/"+assetId+"."+ext);
      addRel(rMed,mediaRelNS,"../media/"+assetId+"."+ext);
      const vf=doc.createElementNS(drawNS,"a:videoFile");
      vf.setAttributeNS(relNS,"r:link",rVid);
      const extLst=doc.createElementNS(presNS,"p:extLst");
      const extNode=doc.createElementNS(presNS,"p:ext");
      extNode.setAttribute("uri","{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}");
      const mediaEl=doc.createElementNS(p14NS,"p14:media");
      mediaEl.setAttributeNS(relNS,"r:embed",rMed);
      extNode.append(mediaEl);
      extLst.append(extNode);
      nvPr.append(vf,extLst);
    }else{
      const rImg=assetId+"img";
      addRel(rImg,relNS+"/image","../media/"+assetId+"."+ext);
      blip.setAttributeNS(relNS,"r:embed",rImg);
    }

    const stretch=doc.createElementNS(drawNS,"a:stretch");
    stretch.append(doc.createElementNS(drawNS,"a:fillRect"));
    blipFill.append(blip,stretch);
    nvPicPr.append(cNvPr,cNvPicPr,nvPr);

    const spPr=doc.createElementNS(presNS,"p:spPr");
    const xfrm=doc.createElementNS(drawNS,"a:xfrm");
    const off=doc.createElementNS(drawNS,"a:off");
    off.setAttribute("x",String(Math.round(bx*this.w)));
    off.setAttribute("y",String(Math.round(by*this.h)));
    const extEl=doc.createElementNS(drawNS,"a:ext");
    extEl.setAttribute("cx",String(Math.round(bw*this.w)));
    extEl.setAttribute("cy",String(Math.round(bh*this.h)));
    xfrm.append(off,extEl);
    const prstGeom=doc.createElementNS(drawNS,"a:prstGeom");
    prstGeom.setAttribute("prst","rect");
    prstGeom.append(doc.createElementNS(drawNS,"a:avLst"));
    spPr.append(xfrm,prstGeom);
    if(video){
      const fill=doc.createElementNS(drawNS,"a:solidFill");
      const clr=doc.createElementNS(drawNS,"a:srgbClr");
      clr.setAttribute("val","111111");
      fill.append(clr);
      spPr.append(fill);
    }

    pic.append(nvPicPr,blipFill,spPr);
    spTree.append(pic);

    return {
      index:slide.items.length,
      extra:{
        [mediaPath]:data,
        [slide.relPath]:serialize(rels),
        "[Content_Types].xml":serialize(types),
      }
    };
  }
  formatItem(item,patch){
    if(!item?.txBody)return;
    const doc=item.doc||item.node.ownerDocument;
    if(patch.align){
      for(const p of all(item.txBody,"p")){
        let pPr=directChild(p,"pPr");
        if(!pPr){pPr=doc.createElementNS(drawNS,"a:pPr");p.prepend(pPr)}
        pPr.setAttribute("algn",patch.align);
      }
    }
    const runPropsKeys=["bold","italic","underline","sizePt","font","color"];
    if(runPropsKeys.some(k=>patch[k]!==undefined)){
      for(const r of all(item.txBody,"r")){
        let rPr=directChild(r,"rPr");
        if(!rPr){rPr=doc.createElementNS(drawNS,"a:rPr");r.prepend(rPr)}
        if(patch.bold!==undefined)rPr.setAttribute("b",patch.bold?"1":"0");
        if(patch.italic!==undefined)rPr.setAttribute("i",patch.italic?"1":"0");
        if(patch.underline!==undefined)rPr.setAttribute("u",patch.underline?"sng":"none");
        if(patch.sizePt!==undefined)rPr.setAttribute("sz",String(Math.round(patch.sizePt*100)));
        if(patch.font!==undefined){
          let latin=directChild(rPr,"latin");
          if(!latin){latin=doc.createElementNS(drawNS,"a:latin");rPr.append(latin)}
          latin.setAttribute("typeface",patch.font);
        }
        if(patch.color!==undefined){
          const hex=patch.color.replace(/^#/,"").toUpperCase();
          let fill=directChild(rPr,"solidFill");
          if(!fill){fill=doc.createElementNS(drawNS,"a:solidFill");rPr.prepend(fill)}
          fill.replaceChildren();
          const srgb=doc.createElementNS(drawNS,"a:srgbClr");
          srgb.setAttribute("val",hex);
          fill.append(srgb);
        }
      }
    }
  }
  replace(slide,item,file,data){
    const video=item.kind==="Video";
    const ext=video?"mp4":file.type==="image/png"?"png":"jpg";
    const id="asset"+crypto.randomUUID().replaceAll("-","");
    const path="ppt/media/"+id+"."+ext;
    const types=parse(this.files["[Content_Types].xml"]);
    const type=types.createElementNS(types.documentElement.namespaceURI,"Override");
    type.setAttribute("PartName","/"+path);
    type.setAttribute("ContentType",video?"video/mp4":ext==="png"?"image/png":"image/jpeg");
    types.documentElement.append(type);
    const previous=new Set();
    const bind=(el,field,kind)=>{
      if(!el)return;
      previous.add(attr(el,field));
      const rel=slide.rels.createElementNS(slide.rels.documentElement.namespaceURI,"Relationship");
      rel.setAttribute("Id",id+kind);
      rel.setAttribute("Type",kind==="media"?"http://schemas.microsoft.com/office/2007/relationships/media":relNS+"/"+kind);
      rel.setAttribute("Target","../media/"+id+"."+ext);
      slide.rels.documentElement.append(rel);
      el.removeAttributeNS(relNS,"link");
      el.setAttributeNS(relNS,"r:"+field,id+kind);
    };
    if(video){
      bind(first(item.node,"videoFile"),"link","video");
      bind(first(item.node,"media"),"embed","media");
    }else bind(item.blip,"embed","image");
    // Keep shared assets until final export.
    const removed={};
    for(const old of previous){
      if(!old||all(slide.doc,"*").some(node=>Array.from(node.attributes).some(a=>a.value===old)))continue;

      all(slide.rels,"Relationship").find(r=>r.getAttribute("Id")===old)?.remove();
    }
    return {...removed,[path]:data,[slide.relPath]:serialize(slide.rels),"[Content_Types].xml":serialize(types)};
  }
  save(slide,extra={}){
    return {[slide.path]:serialize(slide.doc),...extra};
  }
  evictSlide(index){
    const slidePath=this.slides[index];
    if(!slidePath)return;
    const relPath=links(slidePath);
    if(slidePath in this.files)this._defineLazy(slidePath);
    if(relPath in this.files)this._defineLazy(relPath);
  }
  reorderSlides(order){
    const path="ppt/presentation.xml",doc=parse(this.files[path]);
    const sldIdLst=first(doc,"sldIdLst");
    if(!sldIdLst)return;
    const nodes=all(sldIdLst,"sldId");
    if(nodes.length!==order.length)return;
    for(const n of nodes)n.remove();
    for(const idx of order)if(nodes[idx])sldIdLst.append(nodes[idx]);
    this.files[path]=serialize(doc);
    this.slides=order.map(idx=>this.slides[idx]);
  }
}

export function place(el,box,rot=0){
  const [x,y,w,h]=box.map(v=>100*v+"%");
  Object.assign(el.style,{
    position:"absolute",left:x,top:y,width:w,height:h,
    transform:rot?`rotate(${rot}deg)`:"",
    transformOrigin:"center center",
  });
}
export function playVideos(pkg,n,host){
  const urls=[];
  const rels=pkg.files[links(pkg.slides[n])];
  if(!rels||!/(video|media)["']/.test(new TextDecoder().decode(rels)))return ()=>{};
  for(const item of pkg.slide(n).items){
    if(item.kind!=="Video"||!item.box||!item.media||!pkg.files[item.media])continue;
    const el=document.createElement("video");
    const type=/\.webm$/i.test(item.media)?"video/webm":/\.mov$/i.test(item.media)?"video/quicktime":"video/mp4";
    const url=URL.createObjectURL(new Blob([pkg.files[item.media]],{type}));
    urls.push(url);
    Object.assign(el,{src:url,controls:true,playsInline:true,preload:"metadata"});
    place(el,item.box);
    host.append(el);
  }
  return ()=>{host.replaceChildren();urls.forEach(url=>URL.revokeObjectURL(url))};
}
