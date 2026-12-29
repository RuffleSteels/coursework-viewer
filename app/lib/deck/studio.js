import {place,playVideos} from "./package.js";
import {openDeck} from "./engine.js";
import {
  bytesToBase64,
  fetchFontCatalog,
  installCustomFontBytes,
  installFacesAs,
  queryFontApi,
  unresolvedFonts,
} from "./fonts.js";

const DRAG_THRESHOLD_PX = 4;
const EMU_PER_PT = 12700;
const DRAW_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";

const RIBBON_FONTS = [
  "Calibri", "Calibri Light", "Arial", "Aptos", "Times New Roman", "Georgia",
  "Verdana", "Cambria", "Trebuchet MS", "Inter", "Roboto", "Open Sans",
  "Lato", "Montserrat", "Poppins", "Merriweather", "Playfair Display", "JetBrains Mono",
];

const svg = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  revert: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  layers: svg('<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>'),
  play: svg('<polygon points="6 4 20 12 6 20 6 4"/>'),
  edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>'),
  check: svg('<polyline points="20 6 9 17 4 12"/>'),
  save: svg('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>'),
  close: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  textBox: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 8h8"/><path d="M12 8v8"/>'),
  image: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
  video: svg('<rect x="2" y="5" width="15" height="14" rx="2"/><polygon points="22 7 17 12 22 17 22 7"/>'),
  table: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/>'),
  shape: svg('<rect x="4" y="4" width="16" height="16" rx="2"/>'),
  group: svg('<rect x="3" y="3" width="10" height="10" rx="1.5"/><rect x="11" y="11" width="10" height="10" rx="1.5"/>'),
  alignL: svg('<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/>'),
  alignC: svg('<line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>'),
  alignR: svg('<line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/>'),
  toFront: svg('<rect x="8" y="8" width="12" height="12" rx="1.5" fill="currentColor" fill-opacity="0.18"/><path d="M4 16H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1"/>'),
  toBack: svg('<rect x="4" y="4" width="12" height="12" rx="1.5" fill="currentColor" fill-opacity="0.18"/><path d="M16 8h5a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-5"/>'),
  fwd: svg('<path d="m18 15-6-6-6 6"/>'),
  bwd: svg('<path d="m6 9 6 6 6-6"/>'),
  trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
  replace: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'),
  minus: svg('<line x1="5" y1="12" x2="19" y2="12"/>'),
  plus: svg('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
};

function kindIcon(kind){
  if(kind==="Text")return ICONS.textBox;
  if(kind==="Image")return ICONS.image;
  if(kind==="Video")return ICONS.video;
  if(kind==="Table")return ICONS.table;
  if(kind==="Group")return ICONS.group;
  return ICONS.shape;
}

function cssAlign(algn){
  if(algn==="ctr")return "center";
  if(algn==="r")return "right";
  if(algn==="just")return "justify";
  return "left";
}

export async function edit(pkg,n,original,name,persist,fontContext){
  // Snapshot the original PowerPoint-rendered slide so untouched areas stay 100% pixel-identical
  const baseCanvas=document.createElement("canvas");
  baseCanvas.width=1600;
  baseCanvas.height=Math.round(1600*pkg.h/pkg.w);
  baseCanvas.getContext("2d").drawImage(original,0,0,baseCanvas.width,baseCanvas.height);

  const initial={
    native:true, destroy(){}, onAssetsReady(){return ()=>{}},
    render(_,canvas){canvas.getContext("2d").drawImage(baseCanvas,0,0,canvas.width,canvas.height)}
  };
  let deck=initial;
  let fullRepaint=false;
  let fontState=fontContext?.fontState
    ? {
        uploaded:{...(fontContext.fontState.uploaded||{})},
        mapped:{...(fontContext.fontState.mapped||{})},
        ignored:[...(fontContext.fontState.ignored||[])],
      }
    : {uploaded:{},mapped:{},ignored:[]};

  const dlg=document.createElement("dialog");
  dlg.id="studio";
  dlg.setAttribute("aria-label","Edit slide");
  dlg.innerHTML=
    '<div class="bar">' +
      '<div class="bar-left">' +
        '<span class="brand"><svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true"><polygon points="18.2,27.5 30.2,6 23.2,2.5 14.2,19.8" fill="#c8b97a"/><polygon points="18.2,27.5 14.2,19.8 16.4,27.5" fill="#9c8d55"/><polygon points="1.8,6 8.8,2.5 18.2,27.5 11.1,27.5" fill="#e8e4dc"/></svg><span>Vellum</span></span>' +
        '<span class="bar-slash">/</span>' +
        '<span id="filename"></span>' +
        '<span id="dirty-pill" class="dirty-pill" hidden>Unsaved</span>' +
      '</div>' +
      '<div class="bar-qat" role="group" aria-label="History">' +
        `<button type="button" id="undo" class="icon-btn" title="Undo (Ctrl+Z)">${ICONS.undo}</button>` +
        `<button type="button" id="redo" class="icon-btn" title="Redo (Ctrl+Shift+Z)">${ICONS.redo}</button>` +
        `<button type="button" id="revert" class="ghost-btn" title="Revert all unsaved changes">${ICONS.revert}<span>Revert</span></button>` +
      '</div>' +
      '<div class="bar-right">' +
        `<button type="button" id="layers-toggle" class="ghost-btn" title="Toggle layers panel">${ICONS.layers}<span>Layers</span></button>` +
        `<button type="button" id="preview" class="ghost-btn" title="Preview slide">${ICONS.play}<span>Preview</span></button>` +
        `<button type="button" id="save" class="save-btn">${ICONS.save}<span>Save slide</span></button>` +
        `<button type="button" id="exit" class="icon-btn close-btn" aria-label="Close" title="Close editor (Esc)">${ICONS.close}</button>` +
      '</div>' +
    '</div>' +
    '<div class="ppt-tabs" role="tablist">' +
      '<button type="button" class="ppt-tab is-active" data-tab="home" role="tab" aria-selected="true">Home</button>' +
      '<button type="button" class="ppt-tab" data-tab="insert" role="tab" aria-selected="false">Insert</button>' +
    '</div>' +
    '<div class="ribbon" id="ribbon"></div>' +
    '<div class="work">' +
      '<div id="desk"><div id="paper"><canvas width="1600"></canvas><div id="targets"></div></div></div>' +
      '<aside class="layers-drawer" id="layers-drawer" hidden>' +
        '<div class="layers-head"><h3>Selection &amp; Layers</h3><span id="layers-count"></span></div>' +
        '<div id="layers"></div>' +
      '</aside>' +
    '</div>' +
    '<footer>' +
      '<div class="foot-left"><span id="number"></span><span class="foot-dot">·</span><span id="sel-info">No selection</span></div>' +
      '<span id="tip" role="status"></span>' +
      '<div class="zoom-bar">' +
        `<button type="button" id="zoom-out" class="zoom-btn" title="Zoom out">${ICONS.minus}</button>` +
        '<input type="range" min="50" max="400" value="100" id="scale" aria-label="Zoom">' +
        `<button type="button" id="zoom-in" class="zoom-btn" title="Zoom in">${ICONS.plus}</button>` +
        '<span id="zoom-val">100%</span>' +
        '<button type="button" id="zoom-fit" class="zoom-fit-btn" title="Reset zoom to 100%">Fit</button>' +
      '</div>' +
    '</footer>';

  const $=id=>dlg.querySelector("#"+id);
  const canvas=dlg.querySelector("canvas");
  const paper=$("paper");
  const ribbon=$("ribbon");
  canvas.height=Math.round(1600*pkg.h/pkg.w);
  $("filename").textContent=name;

  const stack=[],future=[];
  let selected=-1,editingIndex=-1,slide,preview=false,clear=()=>{},busy=false,closed=false,fontsChanged=false;
  let activeTab="home";
  let activeInlineEl=null;
  let fontPopover=null;

  for(const tabBtn of dlg.querySelectorAll(".ppt-tab")){
    tabBtn.onclick=()=>{
      activeTab=tabBtn.dataset.tab||"home";
      for(const b of dlg.querySelectorAll(".ppt-tab")){
        const on=b.dataset.tab===activeTab;
        b.classList.toggle("is-active",on);
        b.setAttribute("aria-selected",String(on));
      }
      renderRibbon();
    };
  }

  const note=text=>$("tip").textContent=text;
  const makeBtn=(parent,text,fn,cls)=>{
    const el=document.createElement("button");
    el.type="button";
    el.textContent=text;
    if(cls)el.className=cls;
    el.onclick=fn;
    parent.append(el);
    return el;
  };

  function showModal({title,message,confirmText="Confirm",cancelText="Cancel",danger=false}){
    return new Promise(resolve=>{
      const box=document.createElement("dialog");
      box.className="studio-modal";
      box.setAttribute("aria-labelledby","studio-question");
      box.setAttribute("aria-describedby","studio-message");
      const h=document.createElement("h4");
      h.id="studio-question";
      h.textContent=title;
      const p=document.createElement("p");
      p.id="studio-message";
      p.textContent=message;
      const actions=document.createElement("div");
      actions.className="studio-modal-actions";
      if(cancelText)makeBtn(actions,cancelText,()=>box.close("cancel"));
      makeBtn(actions,confirmText,()=>box.close("accept"),danger?"btn-danger":"btn-primary");
      box.append(h,p,actions);
      box.onkeydown=event=>event.stopPropagation();
      box.onclose=()=>{
        box.remove();
        resolve(box.returnValue==="accept");
      };
      dlg.append(box);
      box.showModal();
    });
  }

  function closeFontPopover(){
    if(fontPopover){fontPopover.remove();fontPopover=null}
  }

  function getMissingFontsForItem(item){
    if(!item?.fonts?.length)return [];
    const ignoredLower=new Set((fontState.ignored||[]).map(f=>f.toLowerCase()));
    const uploadedLower=new Set(Object.keys(fontState.uploaded||{}).map(f=>f.toLowerCase()));
    const mappedLower=new Set(Object.keys(fontState.mapped||{}).map(f=>f.toLowerCase()));
    return item.fonts.filter(f=>{
      const low=f.toLowerCase();
      return (ignoredLower.has(low) || unresolvedFonts.has(low)) && !uploadedLower.has(low) && !mappedLower.has(low);
    });
  }

  let liveDragBoxes=null;

  function boxesOverlap(a,b){
    if(!a||!b)return false;
    const eps=0.004;
    return a[0]+eps<b[0]+b[2]-eps && a[0]+a[2]-eps>b[0]+eps && a[1]+eps<b[1]+b[3]-eps && a[1]+a[3]-eps>b[1]+eps;
  }

  function rotatedAabb(box,rot){
    if(!box||!rot)return box;
    const rad=(rot*Math.PI)/180;
    const c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
    const aspect=pkg.w/pkg.h;
    const wPx=box[2]*aspect,hPx=box[3];
    const newW=(wPx*c+hPx*s)/aspect;
    const newH=wPx*s+hPx*c;
    const cx=box[0]+box[2]/2,cy=box[1]+box[3]/2;
    return [cx-newW/2,cy-newH/2,newW,newH];
  }

  function currentDirtyBoxes(){
    if(fullRepaint)return null;
    const dirtyEntries=[];
    for(const action of stack){
      if(action.boxes){
        for(const b of action.boxes)dirtyEntries.push({box:b,minIndex:typeof action.index==="number"?action.index:-1});
      }
    }
    if(liveDragBoxes){
      const rot=slide?.items?.[selected]?.rot||0;
      for(const b of liveDragBoxes)dirtyEntries.push({box:rotatedAabb(b,rot),minIndex:selected});
    }
    if(editingIndex>=0 && slide?.items?.[editingIndex]?.box){
      const it=slide.items[editingIndex];
      dirtyEntries.push({box:rotatedAabb(it.box,it.rot||0),minIndex:editingIndex});
    }
    if(!dirtyEntries.length)return null;
    // Only expand into non-line, non-table siblings that sit IN FRONT OF (higher z-index than)
    // a dirty item and directly overlap it. Never expand into background tables/containers behind it!
    const expanded=dirtyEntries.map(e=>e.box);
    if(slide?.items){
      slide.items.forEach((it,idx)=>{
        if(!it.box||it.table)return;
        if(it.box[2]<0.02 || it.box[3]<0.02)return;
        if(it.box[2]>0.75 && it.box[3]>0.75)return;
        const overlapsFront=dirtyEntries.some(e=>e.minIndex>=0 && idx>e.minIndex && boxesOverlap(e.box,it.box));
        if(overlapsFront && !expanded.includes(it.box)){
          expanded.push(it.box);
        }
      });
    }
    return expanded;
  }

  async function renderCurrentDeck(){
    if(closed)return;
    const clipBoxes=currentDirtyBoxes();
    // If nothing has been modified and nothing is being edited, keep the exact PowerPoint raster!
    if(!fullRepaint && !clipBoxes && editingIndex<0){
      canvas.getContext("2d").drawImage(baseCanvas,0,0,canvas.width,canvas.height);
      return;
    }
    const opts={fit:"contain",width:canvas.width,height:canvas.height,dpr:1};
    if(editingIndex>=0)opts.hiddenItemIndex=editingIndex;
    if(!deck.native && clipBoxes){
      opts.baseImage=baseCanvas;
      opts.clipBoxes=clipBoxes;
    }
    await deck.render(0,canvas,opts);
  }

  function paint(){
    if(closed)return;
    void renderCurrentDeck();
  }
  const watch=()=>deck.onAssetsReady(paint);
  let unwatch=watch();

  async function ensureLiveDeck(){
    if(!deck.native)return;
    const next=await openDeck(pkg.single(n));
    unwatch();deck.destroy();deck=next;unwatch=watch();
  }

  async function reopenDeckWithFonts(){
    if(closed)return;
    busy=true;dlg.classList.add("busy");
    note("Applying font…");
    try{
      const next=await openDeck(pkg.single(n));
      unwatch();deck.destroy();deck=next;unwatch=watch();
      await renderCurrentDeck();
    }finally{
      busy=false;dlg.classList.remove("busy");
      draw();
    }
  }

  async function apply(change,forward){
    if(busy)return false;
    busy=true;
    const patch=forward?change.after:change.before;
    const update=values=>{
      for(const [key,value] of Object.entries(values)){
        if(value)pkg.files[key]=value;
        else delete pkg.files[key];
      }
    };
    const isRevertingToInitial=!forward && stack.length===1;
    const canFastPatch=!isRevertingToInitial && !deck.native && typeof deck.updatePart==="function";
    if(!canFastPatch && !isRevertingToInitial)dlg.classList.add("busy");
    update(patch);
    try{
      if(isRevertingToInitial){
        unwatch();deck.destroy();deck=initial;unwatch=watch();
      }else if(canFastPatch){
        for(const [key,value] of Object.entries(patch)){
          deck.updatePart(key,value||null);
        }
      }else{
        const next=await openDeck(pkg.single(n));
        unwatch();deck.destroy();deck=next;unwatch=watch();
      }
      n=change.page;selected=change.index;editingIndex=-1;activeInlineEl=null;
      return true;
    }catch{
      update(forward?change.before:change.after);
      void showModal({title:"Could not apply change",message:"Your previous slide state has been restored.",confirmText:"OK",cancelText:""});
      return false;
    }finally{
      busy=false;dlg.classList.remove("busy");draw();
    }
  }

  async function commit(extra,boxes){
    const after=pkg.save(slide,extra);
    const before=Object.fromEntries(Object.keys(after).map(k=>[k,pkg.files[k]]));
    const action={page:n,index:selected,before,after,boxes:boxes||null};
    if(!boxes)fullRepaint=true;
    if(await apply(action,true)){stack.push(action);future.length=0;sync()}
  }

  function sync(){
    $("undo").disabled=!stack.length||preview;
    $("redo").disabled=!future.length||preview;
    $("revert").disabled=!stack.length||preview;
    const dirtyPill=$("dirty-pill");
    if(dirtyPill)dirtyPill.hidden=!(stack.length>0||fontsChanged);
  }

  $("revert").onclick=async()=>{
    if(!stack.length||busy||preview)return;
    const ok=await showModal({
      title:"Revert all changes?",
      message:"This will undo all unsaved edits on this slide and restore it to how it was when you opened the editor.",
      confirmText:"Revert all",
      cancelText:"Cancel",
      danger:true,
    });
    if(!ok)return;
    if(editingIndex>=0)await finishInlineEdit(false);
    while(stack.length){
      const action=stack.pop();
      for(const [k,v] of Object.entries(action.before)){
        if(v)pkg.files[k]=v;
        else delete pkg.files[k];
      }
    }
    future.length=0;
    fullRepaint=false;
    liveDragBoxes=null;
    selected=-1;
    unwatch();deck.destroy();deck=initial;unwatch=watch();
    draw();
    note("All changes reverted.");
  };

  async function history(back){
    const src=back?stack:future;
    if(!src.length||busy||preview)return;
    if(editingIndex>=0)await finishInlineEdit(false);
    const action=src.at(-1);
    if(await apply(action,!back)){src.pop();(back?future:stack).push(action);sync()}
  }
  $("undo").onclick=()=>history(true);
  $("redo").onclick=()=>history(false);

  async function resolveMissingFontWithSimilar(missingFamily,googleFamily){
    closeFontPopover();
    note(`Downloading ${googleFamily}…`);
    const res=await queryFontApi(googleFamily);
    if(!res.found||!res.faces?.length){
      note(`Couldn’t download "${googleFamily}". Try another font.`);
      return;
    }
    await installFacesAs(missingFamily,res.faces);
    fontState={
      ...fontState,
      mapped:{...fontState.mapped,[missingFamily]:googleFamily},
      ignored:fontState.ignored.filter(f=>f.toLowerCase()!==missingFamily.toLowerCase()),
    };
    fontsChanged=true;
    fullRepaint=true;
    unresolvedFonts.delete(missingFamily.toLowerCase());
    if(fontContext?.updateFonts)await fontContext.updateFonts(fontState);
    await reopenDeckWithFonts();
    note(`Using "${googleFamily}" for "${missingFamily}".`);
  }

  async function resolveMissingFontWithUpload(missingFamily,file){
    if(!file)return;
    if(file.size>15*1024*1024){note("Choose a font file under 15 MB.");return}
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      const ok=await installCustomFontBytes(missingFamily,bytes);
      if(!ok){note("Couldn’t load this font file.");return}
      fontState={
        ...fontState,
        uploaded:{...fontState.uploaded,[missingFamily]:bytesToBase64(bytes)},
        ignored:fontState.ignored.filter(f=>f.toLowerCase()!==missingFamily.toLowerCase()),
      };
      fontsChanged=true;
      if(fontContext?.updateFonts)await fontContext.updateFonts(fontState);
      await reopenDeckWithFonts();
      note(`Uploaded "${file.name}" for "${missingFamily}".`);
    }catch{
      note("Couldn’t read this font file.");
    }
  }

  async function openSimilarFontPopover(missingFamily){
    closeFontPopover();
    const pop=document.createElement("div");
    pop.className="font-popover";
    pop.innerHTML='<div class="font-popover-head"><span></span></div><div>Loading suggestions…</div>';
    pop.querySelector("span").textContent=`Pick a similar font for “${missingFamily}”`;
    const closeBtn=makeBtn(pop.querySelector(".font-popover-head"),"×",closeFontPopover);
    closeBtn.setAttribute("aria-label","Close font suggestions");
    closeBtn.style.padding="2px 8px";
    dlg.append(pop);
    fontPopover=pop;

    const [info,catalog]=await Promise.all([queryFontApi(missingFamily),fetchFontCatalog()]);
    if(fontPopover!==pop)return;
    pop.lastElementChild.remove();

    const chips=document.createElement("div");
    chips.className="font-chip-list";
    const suggestions=info.suggestions?.length?info.suggestions:["Inter","Roboto","Open Sans","Merriweather","Playfair Display"];
    for(const s of suggestions){
      makeBtn(chips,s,()=>void resolveMissingFontWithSimilar(missingFamily,s),"font-chip");
    }
    pop.append(chips);

    if(catalog.length){
      const sel=document.createElement("select");
      const first=document.createElement("option");
      first.value="";first.textContent="Or choose any Google Font…";
      sel.append(first);
      for(const f of catalog){
        const opt=document.createElement("option");
        opt.value=f.family;opt.textContent=`${f.family} (${f.category})`;
        sel.append(opt);
      }
      sel.onchange=()=>{if(sel.value)void resolveMissingFontWithSimilar(missingFamily,sel.value)};
      pop.append(sel);
    }
  }

  // ─── In-Place WYSIWYG Text Editing ─────────────────────────────────────────

  async function startTableEdit(index){
    const item=slide.items[index];
    if(!item||!item.box||!item.table)return;
    if(editingIndex===index)return;
    if(editingIndex>=0)await finishInlineEdit(true);

    selected=index;
    editingIndex=index;
    await ensureLiveDeck();
    await renderCurrentDeck();

    const hit=dlg.querySelector(`.hit[data-index="${index}"]`);
    if(!hit)return;
    hit.classList.add("active","editing");

    const paperW=paper.clientWidth||1000;
    const scalePx=paperW/pkg.w;

    const wrap=document.createElement("div");
    wrap.className="inline-table-wrap";
    wrap.dataset.kind="table";
    const tblEl=document.createElement("table");
    tblEl.className="inline-table";

    const colgroup=document.createElement("colgroup");
    for(const w of item.table.cols){
      const col=document.createElement("col");
      col.style.width=(w*100)+"%";
      colgroup.append(col);
    }
    tblEl.append(colgroup);

    const tbody=document.createElement("tbody");
    item.table.rows.forEach((row,rIdx)=>{
      const tr=document.createElement("tr");
      row.cells.forEach((cell,cIdx)=>{
        if(cell.hMerge||cell.vMerge)return;
        const td=document.createElement("td");
        td.dataset.rIdx=String(rIdx);
        td.dataset.cIdx=String(cIdx);
        if(cell.gridSpan>1)td.colSpan=cell.gridSpan;
        if(cell.rowSpan>1)td.rowSpan=cell.rowSpan;
        td.style.background=cell.bg||"#ffffff";
        td.contentEditable="true";
        td.spellcheck=true;

        const firstMeta=cell.paragraphs[0]?.groups?.find(g=>!g.br)?.meta||cell.paragraphs[0]?.endMeta||{};
        const px=(firstMeta.sizePt||12)*EMU_PER_PT*scalePx;
        td.style.fontFamily=`"${(firstMeta.font||"Calibri").replace(/"/g,"")}", sans-serif`;
        td.style.fontSize=Math.max(6,px)+"px";
        td.style.lineHeight="1.2";
        td.style.fontWeight=firstMeta.bold?"700":"400";
        td.style.fontStyle=firstMeta.italic?"italic":"normal";
        td.style.color=firstMeta.color||"#000000";
        td.style.textAlign=cssAlign(cell.paragraphs[0]?.align||"l");
        td.style.verticalAlign=cell.anchor==="ctr"?"middle":cell.anchor==="b"?"bottom":"top";
        td.style.padding=`${Math.round((cell.marT??45720)*scalePx)}px ${Math.round((cell.marR??91440)*scalePx)}px ${Math.round((cell.marB??45720)*scalePx)}px ${Math.round((cell.marL??91440)*scalePx)}px`;
        if(cell.vert==="vert270"||cell.vert==="vert"){
          td.style.writingMode="vertical-rl";
          td.style.textAlign="center";
          td.style.verticalAlign="middle";
          if(cell.vert==="vert270")td.style.transform="rotate(180deg)";
        }
        td.textContent=cell.paragraphs.map(p=>p.groups.map(g=>g.br?"\n":(g.text||"")).join("")).join("\n");
        tr.append(td);
      });
      tbody.append(tr);
    });
    tblEl.style.height="100%";
    tblEl.append(tbody);
    wrap.append(tblEl);

    wrap.onpointerdown=e=>e.stopPropagation();
    wrap.ondblclick=e=>e.stopPropagation();
    wrap.onkeydown=e=>{
      if(e.key==="Escape"){
        e.preventDefault();
        e.stopPropagation();
        void finishInlineEdit(true);
      }else if(e.key==="Tab"){
        e.preventDefault();
        const cells=Array.from(wrap.querySelectorAll("td[contenteditable]"));
        const idx=cells.indexOf(document.activeElement);
        if(idx>=0){
          const next=cells[(idx+(e.shiftKey?-1:1)+cells.length)%cells.length];
          next?.focus();
        }
      }
    };

    hit.append(wrap);
    activeInlineEl=wrap;
    renderRibbon();
    wrap.querySelector("td")?.focus();
  }

  async function startInlineEdit(index){
    const item=slide.items[index];
    if(item?.table){return startTableEdit(index)}
    if(!item||!item.box||!item.paragraphs?.length||!item.txBody)return;
    if(editingIndex===index)return;
    if(editingIndex>=0)await finishInlineEdit(true);

    selected=index;
    editingIndex=index;
    await ensureLiveDeck();
    await renderCurrentDeck();

    const hit=dlg.querySelector(`.hit[data-index="${index}"]`);
    if(!hit)return;
    hit.classList.add("active","editing");

    const editor=document.createElement("div");
    editor.className="inline-editor";
    editor.contentEditable="true";
    editor.spellcheck=true;

    const paperW=paper.clientWidth||1000;
    const scalePx=paperW/pkg.w;
    const fontScale=item.insets?.fontScale||1;
    const lnSpcRed=item.insets?.lnSpcReduction||0;
    const padL=Math.round((item.insets?.l||0)*paperW);
    const padR=Math.round((item.insets?.r||0)*paperW);
    const padT=Math.round((item.insets?.t||0)*(paper.clientHeight||562));
    const padB=Math.round((item.insets?.b||0)*(paper.clientHeight||562));
    editor.style.padding=`${padT}px ${padR}px ${padB}px ${padL}px`;
    if(item.insets?.anchor==="ctr"){
      editor.style.display="flex";
      editor.style.flexDirection="column";
      editor.style.justifyContent="center";
    }else if(item.insets?.anchor==="b"){
      editor.style.display="flex";
      editor.style.flexDirection="column";
      editor.style.justifyContent="flex-end";
    }

    // Populate paragraphs & styled runs matching PowerPoint layout
    item.paragraphs.forEach((para,pIdx)=>{
      const pDiv=document.createElement("div");
      pDiv.dataset.pIdx=String(pIdx);
      pDiv.style.textAlign=cssAlign(para.align);

      const runPts=para.groups.filter(g=>!g.br).map(g=>g.meta?.sizePt||0).filter(Boolean);
      const maxPt=runPts.length ? Math.max(...runPts) : (para.endMeta?.sizePt||18);
      const lineBasePx=maxPt*fontScale*EMU_PER_PT*scalePx;
      const baseLineH=lineBasePx*Math.max(0.8,1.15*(1-lnSpcRed));
      const exactLineH=para.lnSpc?.type==="pts"
        ? para.lnSpc.val*EMU_PER_PT*scalePx
        : para.lnSpc?.type==="pct"
          ? lineBasePx*1.15*para.lnSpc.val*(1-lnSpcRed)
          : baseLineH;
      pDiv.style.fontSize=lineBasePx+"px";
      pDiv.style.lineHeight=exactLineH+"px";
      pDiv.style.fontFamily=`"${(para.groups[0]?.meta?.font||para.endMeta?.font||"Calibri").replace(/"/g,"")}", sans-serif`;

      if(pIdx>0 && para.spcBef){
        const px=para.spcBef.type==="pts"?para.spcBef.val*EMU_PER_PT*scalePx:exactLineH*para.spcBef.val;
        pDiv.style.marginTop=px+"px";
      }
      if(pIdx<item.paragraphs.length-1 && para.spcAft){
        const px=para.spcAft.type==="pts"?para.spcAft.val*EMU_PER_PT*scalePx:exactLineH*para.spcAft.val;
        pDiv.style.marginBottom=px+"px";
      }

      if(!para.groups.length){
        pDiv.append(document.createElement("br"));
      }else{
        para.groups.forEach((g,gIdx)=>{
          if(g.br){
            const br=document.createElement("br");
            br.dataset.br="1";
            pDiv.append(br);
            return;
          }
          const span=document.createElement("span");
          span.dataset.gIdx=String(gIdx);
          const m=g.meta||{};
          const basePx=(m.sizePt||para.endMeta?.sizePt||18)*fontScale*EMU_PER_PT*scalePx;
          const isSup=Math.abs(m.baseline||0)>0.01;
          span.style.fontFamily=`"${(m.font||"Calibri").replace(/"/g,"")}", sans-serif`;
          span.style.fontSize=(isSup?basePx*0.66:basePx)+"px";
          if(isSup){
            span.style.verticalAlign=m.baseline>0?"super":"sub";
          }
          span.style.fontWeight=m.bold?"700":"400";
          span.style.fontStyle=m.italic?"italic":"normal";
          if(m.underline)span.style.textDecoration="underline";
          span.style.color=m.color||"#000000";
          span.textContent=g.text;
          pDiv.append(span);
        });
      }
      editor.append(pDiv);
    });

    editor.onpointerdown=e=>e.stopPropagation();
    editor.ondblclick=e=>e.stopPropagation();
    editor.onkeydown=e=>{
      if(e.key==="Escape"){
        e.preventDefault();
        e.stopPropagation();
        void finishInlineEdit(true);
      }
    };

    hit.append(editor);
    activeInlineEl=editor;
    renderRibbon();
    editor.focus();
  }

  async function finishInlineEdit(shouldCommit){
    if(editingIndex<0||!activeInlineEl)return;
    const idx=editingIndex;
    const editor=activeInlineEl;
    const item=slide.items[idx];
    editingIndex=-1;
    activeInlineEl=null;

    let changed=false;
    if(shouldCommit && item && editor.dataset?.kind==="table" && item.table){
      const doc=item.doc||item.node.ownerDocument;
      for(const td of Array.from(editor.querySelectorAll("td[data-r-idx]"))){
        const rIdx=Number(td.dataset.rIdx),cIdx=Number(td.dataset.cIdx);
        const cell=item.table.rows[rIdx]?.cells[cIdx];
        if(!cell||!cell.txBody)continue;
        const origText=cell.paragraphs.map(p=>p.groups.map(g=>g.br?"\n":(g.text||"")).join("")).join("\n");
        const nextText=(td.innerText||"").replace(/\r\n/g,"\n").replace(/\n$/,"");
        if(origText===nextText)continue;
        changed=true;
        const lines=nextText.split("\n");
        const firstP=cell.paragraphs[0];
        const tmplR=firstP?.p&&Array.from(firstP.p.children).find(c=>c.localName==="r");
        const tmplRPr=tmplR&&Array.from(tmplR.children).find(c=>c.localName==="rPr");
        const tmplPPr=firstP?.p&&Array.from(firstP.p.children).find(c=>c.localName==="pPr");
        for(const p of cell.paragraphs)p.p.remove();
        for(const line of lines){
          const newP=doc.createElementNS(DRAW_NS,"a:p");
          if(tmplPPr)newP.append(tmplPPr.cloneNode(true));
          if(line){
            const newR=doc.createElementNS(DRAW_NS,"a:r");
            if(tmplRPr)newR.append(tmplRPr.cloneNode(true));
            const newT=doc.createElementNS(DRAW_NS,"a:t");
            newT.textContent=line;
            if(/^\s|\s$/.test(line))newT.setAttribute("xml:space","preserve");
            newR.append(newT);
            newP.append(newR);
          }
          cell.txBody.append(newP);
        }
      }
    }else if(shouldCommit && item && item.paragraphs){
      const doc=item.doc||item.node.ownerDocument;
      const pDivs=Array.from(editor.children);
      const seenOrigP=new Set();

      // 1. Update existing paragraphs and insert any newly created paragraphs (from pressing Enter)
      let lastAnchoredP=null;
      for(const div of pDivs){
        const rawIdx=div.dataset?.pIdx;
        const pIdx=rawIdx!==undefined?Number(rawIdx):-1;
        const isExisting=pIdx>=0 && pIdx<item.paragraphs.length && !seenOrigP.has(pIdx);

        if(isExisting){
          seenOrigP.add(pIdx);
          const para=item.paragraphs[pIdx];
          lastAnchoredP=para.p;
          if(para.groups.length){
            const spans=Array.from(div.querySelectorAll("span[data-g-idx]"));
            if(spans.length){
              para.groups.forEach((g,gIdx)=>{
                if(g.br)return;
                const matching=spans.filter(s=>s.dataset.gIdx===String(gIdx));
                const nextText=matching.map(s=>s.textContent||"").join("");
                if(g.text!==nextText){g.text=nextText;changed=true}
              });
            }else{
              const firstRun=para.groups.find(g=>!g.br);
              if(firstRun){
                const nextText=div.textContent||"";
                if(firstRun.text!==nextText){
                  firstRun.text=nextText;
                  for(const g of para.groups)if(!g.br&&g!==firstRun)g.text="";
                  changed=true;
                }
              }
            }
          }else{
            const typed=(div.textContent||"").replace(/\u200B/g,"");
            if(typed){
              const r=doc.createElementNS(DRAW_NS,"a:r");
              const endRPr=para.p.getElementsByTagNameNS("*","endParaRPr")[0];
              if(endRPr){
                const rPr=doc.createElementNS(DRAW_NS,"a:rPr");
                for(const a of Array.from(endRPr.attributes))rPr.setAttribute(a.name,a.value);
                for(const ch of Array.from(endRPr.children))rPr.append(ch.cloneNode(true));
                r.append(rPr);
              }
              const t=doc.createElementNS(DRAW_NS,"a:t");
              t.textContent=typed;
              if(/^\s|\s$/.test(typed))t.setAttribute("xml:space","preserve");
              r.append(t);
              if(endRPr)para.p.insertBefore(r,endRPr);
              else para.p.append(r);
              changed=true;
            }
          }
        }else if(item.txBody){
          // New paragraph created by pressing Enter in contenteditable
          const newText=(div.textContent||"").replace(/\u200B/g,"");
          const newP=doc.createElementNS(DRAW_NS,"a:p");
          const templateP=lastAnchoredP||item.paragraphs[0]?.p;
          const tmplPPr=templateP&&Array.from(templateP.children).find(c=>c.localName==="pPr");
          if(tmplPPr)newP.append(tmplPPr.cloneNode(true));
          if(newText){
            const newR=doc.createElementNS(DRAW_NS,"a:r");
            const tmplR=templateP&&Array.from(templateP.children).find(c=>c.localName==="r");
            const tmplRPr=tmplR&&Array.from(tmplR.children).find(c=>c.localName==="rPr");
            if(tmplRPr)newR.append(tmplRPr.cloneNode(true));
            const newT=doc.createElementNS(DRAW_NS,"a:t");
            newT.textContent=newText;
            if(/^\s|\s$/.test(newText))newT.setAttribute("xml:space","preserve");
            newR.append(newT);
            newP.append(newR);
          }
          if(lastAnchoredP && lastAnchoredP.parentNode===item.txBody){
            lastAnchoredP.after(newP);
          }else{
            item.txBody.append(newP);
          }
          lastAnchoredP=newP;
          changed=true;
        }
      }

      // 2. Remove paragraphs that were deleted by the user (keep at least 1 paragraph in txBody)
      item.paragraphs.forEach((para,pIdx)=>{
        if(!seenOrigP.has(pIdx) && item.txBody && item.txBody.getElementsByTagNameNS("*","p").length>1){
          para.p.remove();
          changed=true;
        }
      });
    }

    editor.remove();
    const hit=dlg.querySelector(`.hit[data-index="${idx}"]`);
    if(hit)hit.classList.remove("editing");

    if(changed){
      await commit(undefined,item?.box?[rotatedAabb(item.box,item.rot||0)]:null);
    }else{
      await renderCurrentDeck();
      renderRibbon();
    }
  }

  // ─── PowerPoint-Style Ribbon (Home & Insert tabs) ──────────────────────────

  const addNewTextBox=async()=>{
    if(busy||preview)return;
    if(editingIndex>=0)await finishInlineEdit(true);
    const newIdx=pkg.addTextBox(slide,"New text");
    selected=newIdx;
    await commit(undefined,[[0.2,0.35,0.6,0.18]]);
    void startInlineEdit(newIdx);
  };

  const insertMedia=(accept,isVideo)=>{
    if(busy||preview)return;
    const inp=document.createElement("input");
    inp.type="file";inp.accept=accept;
    inp.onchange=async()=>{
      const f=inp.files?.[0];
      if(!f||f.size>100*1024*1024||!accept.split(",").includes(f.type))return note("Choose a supported file under 100 MB.");
      if(editingIndex>=0)await finishInlineEdit(true);
      try{
        let w=16,h=9;
        if(!isVideo){
          const bmp=await createImageBitmap(f);
          w=bmp.width;h=bmp.height;bmp.close();
        }
        const data=new Uint8Array(await f.arrayBuffer());
        if(isVideo&&new TextDecoder().decode(data.slice(4,8))!=="ftyp")throw Error();
        const {index,extra}=pkg.addMedia(slide,f,data,w,h);
        selected=index;
        await commit(extra);
        note(isVideo?"Video added — use Preview to play it.":"Image added — drag to move or resize.");
      }catch{
        note("Couldn’t read this media file.");
      }
    };
    inp.click();
  };

  const makeSep=()=>{
    const sep=document.createElement("div");
    sep.className="ribbon-sep";
    ribbon.append(sep);
  };

  const makeBigBtn=(parent,iconHtml,label,fn,cls,title)=>{
    const el=document.createElement("button");
    el.type="button";
    el.className="ppt-big-btn"+(cls?" "+cls:"");
    el.innerHTML=`<span class="ppt-big-ico">${iconHtml}</span><span class="ppt-big-lbl">${label}</span>`;
    if(title)el.title=title;
    el.onclick=fn;
    parent.append(el);
    return el;
  };

  const makeFlatBtn=(parent,iconHtml,label,fn,cls,title)=>{
    const el=document.createElement("button");
    el.type="button";
    el.className="ppt-flat-btn"+(cls?" "+cls:"");
    el.innerHTML=iconHtml+(label?`<span>${label}</span>`:"");
    if(title)el.title=title;
    el.onclick=fn;
    parent.append(el);
    return el;
  };

  function renderRibbon(){
    ribbon.replaceChildren();
    for(const el of dlg.querySelectorAll("[data-index]"))el.classList.toggle("active",+el.dataset.index===selected);

    const selInfo=$("sel-info");
    if(preview){
      if(selInfo)selInfo.textContent="Preview mode";
      const span=document.createElement("span");
      span.className="ribbon-hint";
      span.textContent="Preview mode — click Edit slide in the top bar to resume editing.";
      ribbon.append(span);
      return;
    }

    const item=slide?.items?.[selected];
    if(selInfo)selInfo.textContent=item?`${item.kind} · ${item.name}`:`${slide?.items?.length||0} objects`;

    // ── Insert Tab (exact PowerPoint Insert ribbon) ──
    if(activeTab==="insert"){
      const g1=document.createElement("div");g1.className="ppt-row";
      makeBigBtn(g1,ICONS.image,"Picture",()=>insertMedia("image/png,image/jpeg",false),"ico-blue","Insert picture (PNG / JPG)");
      ribbon.append(g1);
      makeSep();
      const g2=document.createElement("div");g2.className="ppt-row";
      makeBigBtn(g2,ICONS.textBox,"Text Box",()=>void addNewTextBox(),"ico-blue","Insert text box");
      ribbon.append(g2);
      makeSep();
      const g3=document.createElement("div");g3.className="ppt-row";
      makeBigBtn(g3,ICONS.video,"Video",()=>insertMedia("video/mp4",true),"","Insert video (MP4)");
      ribbon.append(g3);
      return;
    }

    // ── Home Tab (exact PowerPoint Home ribbon: 2-row Font/Paragraph + Insert + Arrange) ──
    const isText=Boolean(item && item.runs.length && item.txBody);
    const firstMeta=isText ? (item.runs.find(r=>!r.br)?.meta||{}) : {};
    const applyFmt=async patch=>{
      if(!isText)return;
      await finishInlineEdit(true);
      pkg.formatItem(slide.items[selected],patch);
      const cur=slide.items[selected];
      await commit(undefined,cur?.box?[rotatedAabb(cur.box,cur.rot||0)]:null);
    };

    // Missing font banner (only if selected item uses an unresolved font)
    const missingForItem=item?getMissingFontsForItem(item):[];
    if(missingForItem.length){
      const missingFamily=missingForItem[0];
      const banner=document.createElement("div");
      banner.className="font-banner";
      const lbl=document.createElement("span");
      lbl.textContent=`Missing font: ${missingFamily}`;
      banner.append(lbl);
      makeBtn(banner,"Pick similar",()=>void openSimilarFontPopover(missingFamily));
      const fileIn=document.createElement("input");
      fileIn.type="file";fileIn.hidden=true;fileIn.accept=".ttf,.otf,.woff,.woff2";
      fileIn.onchange=()=>{
        const f=fileIn.files?.[0];
        fileIn.value="";
        if(f)void resolveMissingFontWithUpload(missingFamily,f);
      };
      banner.append(fileIn);
      makeBtn(banner,"Upload font",()=>fileIn.click());
      ribbon.append(banner);
      makeSep();
    }

    // 1. Font & Paragraph 2-row block (always visible on Home tab, disabled when non-text)
    const fontStack=document.createElement("div");
    fontStack.className="ppt-stack";
    const row1=document.createElement("div");row1.className="ppt-subrow";
    const row2=document.createElement("div");row2.className="ppt-subrow";

    const fontSel=document.createElement("select");
    fontSel.className="ppt-select";
    fontSel.title="Font";
    fontSel.disabled=!isText;
    const currentFont=firstMeta.font||"Calibri";
    const fontOptions=Array.from(new Set([currentFont,...RIBBON_FONTS]));
    for(const f of fontOptions){
      const opt=document.createElement("option");
      opt.value=f;opt.textContent=f;
      if(f===currentFont)opt.selected=true;
      fontSel.append(opt);
    }
    fontSel.onchange=async()=>{
      const chosen=fontSel.value;
      await finishInlineEdit(true);
      const res=await queryFontApi(chosen);
      if(res.found&&res.faces)await installFacesAs(chosen,res.faces);
      pkg.formatItem(slide.items[selected],{font:chosen});
      const cur=slide.items[selected];
      await commit(undefined,cur?.box?[rotatedAabb(cur.box,cur.rot||0)]:null);
    };
    row1.append(fontSel);

    const curPt=Math.round(firstMeta.sizePt||18);
    const sizeInput=document.createElement("input");
    sizeInput.type="number";sizeInput.min="6";sizeInput.max="200";sizeInput.step="1";
    sizeInput.className="ppt-size";sizeInput.title="Font Size";
    sizeInput.value=isText?String(curPt):"";
    sizeInput.placeholder="—";
    sizeInput.disabled=!isText;
    sizeInput.onchange=async()=>{
      const pt=Number(sizeInput.value);
      if(!Number.isFinite(pt)||pt<6||pt>200)return;
      await applyFmt({sizePt:pt});
    };
    row1.append(sizeInput);

    const incBtn=makeFlatBtn(row1,"","A↑",()=>void applyFmt({sizePt:Math.min(200,curPt+1)}),"ppt-txt-ico","Increase Font Size");
    incBtn.disabled=!isText;
    const decBtn=makeFlatBtn(row1,"","A↓",()=>void applyFmt({sizePt:Math.max(6,curPt-1)}),"ppt-txt-ico ppt-sm-ico","Decrease Font Size");
    decBtn.disabled=!isText;

    // Row 2: B / I / U + Color + Alignment
    const bBtn=makeFlatBtn(row2,"","B",()=>void applyFmt({bold:!firstMeta.bold}),"ppt-fmt"+(isText&&firstMeta.bold?" is-on":""),"Bold");
    bBtn.style.fontWeight="700";bBtn.disabled=!isText;
    const iBtn=makeFlatBtn(row2,"","I",()=>void applyFmt({italic:!firstMeta.italic}),"ppt-fmt"+(isText&&firstMeta.italic?" is-on":""),"Italic");
    iBtn.style.fontStyle="italic";iBtn.disabled=!isText;
    const uBtn=makeFlatBtn(row2,"","U",()=>void applyFmt({underline:!firstMeta.underline}),"ppt-fmt"+(isText&&firstMeta.underline?" is-on":""),"Underline");
    uBtn.style.textDecoration="underline";uBtn.disabled=!isText;

    const colorWrap=document.createElement("label");
    colorWrap.className="color-swatch-btn"+(isText?"":" is-disabled");
    colorWrap.title="Font Color";
    const colorGlyph=document.createElement("span");
    colorGlyph.className="color-glyph";colorGlyph.textContent="A";
    const colorBar=document.createElement("span");
    colorBar.className="color-bar";
    colorBar.style.background=isText?(firstMeta.color||"#000000"):"#666";
    const colorIn=document.createElement("input");
    colorIn.type="color";colorIn.className="color-hidden";
    colorIn.disabled=!isText;
    colorIn.value=firstMeta.color||"#000000";
    colorIn.onchange=()=>{
      colorBar.style.background=colorIn.value;
      void applyFmt({color:colorIn.value});
    };
    colorWrap.append(colorGlyph,colorBar,colorIn);
    row2.append(colorWrap);

    const miniSep=document.createElement("span");miniSep.className="ppt-mini-sep";row2.append(miniSep);

    const curAlign=isText?(item.paragraphs[0]?.align||"l"):"";
    const aL=makeFlatBtn(row2,ICONS.alignL,"",()=>void applyFmt({align:"l"}),"ppt-fmt"+(curAlign==="l"?" is-on":""),"Align Left");
    aL.disabled=!isText;
    const aC=makeFlatBtn(row2,ICONS.alignC,"",()=>void applyFmt({align:"ctr"}),"ppt-fmt"+(curAlign==="ctr"?" is-on":""),"Center");
    aC.disabled=!isText;
    const aR=makeFlatBtn(row2,ICONS.alignR,"",()=>void applyFmt({align:"r"}),"ppt-fmt"+(curAlign==="r"?" is-on":""),"Align Right");
    aR.disabled=!isText;

    fontStack.append(row1,row2);
    ribbon.append(fontStack);
    makeSep();

    // 2. Quick Insert block (just like PowerPoint's Home tab: Picture + Text Box + Video)
    const insRow=document.createElement("div");insRow.className="ppt-row";
    makeBigBtn(insRow,ICONS.image,"Picture",()=>insertMedia("image/png,image/jpeg",false),"ico-blue","Insert Picture");
    const insStack=document.createElement("div");insStack.className="ppt-stack";
    makeFlatBtn(insStack,ICONS.textBox,"Text Box",()=>void addNewTextBox(),"ppt-list-btn ico-blue","Insert Text Box");
    makeFlatBtn(insStack,ICONS.video,"Video",()=>insertMedia("video/mp4",true),"ppt-list-btn","Insert Video");
    insRow.append(insStack);
    ribbon.append(insRow);
    makeSep();

    // 3. Arrange block (always visible, enabled when an object is selected)
    const arrangeStack=document.createElement("div");arrangeStack.className="ppt-stack";
    const arrRow1=document.createElement("div");arrRow1.className="ppt-subrow";
    const arrRow2=document.createElement("div");arrRow2.className="ppt-subrow";
    const reorderSelected=async mode=>{
      if(!item)return;
      await finishInlineEdit(true);
      const cur=slide.items[selected];
      if(!cur)return;
      const box=cur.box?[...cur.box]:null;
      const rot=cur.rot||0;
      const nextIdx=pkg.reorderItem(slide,cur,mode);
      if(nextIdx<0)return;
      selected=nextIdx;
      await commit(undefined,box?[rotatedAabb(box,rot)]:null);
    };
    const isAtBack=!item||selected<=0;
    const isAtFront=!item||selected>=slide.items.length-1;
    const tf=makeFlatBtn(arrRow1,ICONS.toFront,"Front",()=>void reorderSelected("front"),"ppt-list-btn","Bring to Front");
    tf.disabled=isAtFront;
    const fw=makeFlatBtn(arrRow1,ICONS.fwd,"",()=>void reorderSelected("forward"),"ppt-fmt","Bring Forward");
    fw.disabled=isAtFront;
    const tb=makeFlatBtn(arrRow2,ICONS.toBack,"Back",()=>void reorderSelected("back"),"ppt-list-btn","Send to Back");
    tb.disabled=isAtBack;
    const bw=makeFlatBtn(arrRow2,ICONS.bwd,"",()=>void reorderSelected("backward"),"ppt-fmt","Send Backward");
    bw.disabled=isAtBack;
    arrangeStack.append(arrRow1,arrRow2);
    ribbon.append(arrangeStack);

    // 4. Contextual object actions (Edit text/table, Replace media, X/Y/W/H, Delete)
    if(item){
      makeSep();
      const ctxRow=document.createElement("div");ctxRow.className="ppt-row";

      if(item.table){
        if(editingIndex!==selected){
          makeBigBtn(ctxRow,ICONS.table,"Edit Table",()=>void startTableEdit(selected),"ico-gold","Edit table cells in place");
        }else{
          makeBigBtn(ctxRow,ICONS.check,"Done",()=>void finishInlineEdit(true),"is-on","Finish editing table");
        }
      }else if(isText){
        if(editingIndex!==selected){
          makeBigBtn(ctxRow,ICONS.edit,"Edit Text",()=>void startInlineEdit(selected),"ico-gold","Edit text in place");
        }else{
          makeBigBtn(ctxRow,ICONS.check,"Done",()=>void finishInlineEdit(true),"is-on","Finish editing text (Esc)");
        }
      }

      if((item.kind==="Image"&&item.blip)||item.kind==="Video"){
        const video=item.kind==="Video",input=document.createElement("input");
        input.type="file";input.hidden=true;input.accept=video?"video/mp4":"image/png,image/jpeg";
        ctxRow.append(input);
        makeBigBtn(ctxRow,ICONS.replace,video?"Replace":"Replace",()=>input.click(),"ico-blue",video?"Replace video (MP4)":"Replace image (PNG / JPG)");
        input.onchange=async()=>{
          const f=input.files[0];
          if(!f||f.size>100*1024*1024||!input.accept.split(",").includes(f.type))return note("Choose a supported file under 100 MB.");
          const originalSlide=slide;
          try{
            if(!video)(await createImageBitmap(f)).close();
            const data=new Uint8Array(await f.arrayBuffer());
            if(originalSlide!==slide||busy)return;
            if(video&&new TextDecoder().decode(data.slice(4,8))!=="ftyp")throw Error();
            await commit(pkg.replace(slide,item,f,data),item.box?[rotatedAabb(item.box,item.rot||0)]:null);
          }catch{note("Couldn’t read this media file.")}
        };
      }

      if(item.box && !isText){
        const posGrid=document.createElement("div");posGrid.className="ppt-pos-grid";
        const inputs=item.box.map((val,i)=>{
          const lbl=document.createElement("label");
          const k=document.createElement("span");k.textContent=["X","Y","W","H"][i];
          const inp=document.createElement("input");
          inp.type="number";inp.step="0.5";inp.value=String(+(val*100).toFixed(1));
          inp.onchange=async()=>{
            const box=inputs.map(el=>el.valueAsNumber/100);
            if(box.some(v=>!Number.isFinite(v)||Math.abs(v)>10)||box[2]<=0||box[3]<=0)return;
            const oldBox=[...item.box];
            pkg.move(item,box);await commit(undefined,[rotatedAabb(oldBox,item.rot||0),rotatedAabb(box,item.rot||0)]);
          };
          lbl.append(k,inp);posGrid.append(lbl);return inp;
        });
        ctxRow.append(posGrid);
      }

      makeBigBtn(ctxRow,ICONS.trash,"Delete",async()=>{
        await finishInlineEdit(false);
        const cur=slide.items[selected];
        const oldBox=cur?.box?rotatedAabb(cur.box,cur.rot||0):null;
        pkg.removeItem(cur);
        selected=-1;
        await commit(undefined,oldBox?[oldBox]:null);
      },"ppt-danger-big","Delete selected object (Del)");

      ribbon.append(ctxRow);
    }
  }

  // ─── Slide Canvas & Hit Targets ────────────────────────────────────────────

  function draw(){
    clear();clear=()=>{};
    closeFontPopover();
    slide=pkg.slide(n);
    if(selected>=slide.items.length)selected=-1;
    $("number").textContent=`Slide ${n+1} of ${pkg.slides.length}`;
    $("preview").innerHTML=preview?`${ICONS.edit}<span>Edit slide</span>`:`${ICONS.play}<span>Preview</span>`;
    $("preview").classList.toggle("is-active",preview);
    $("layers").replaceChildren();$("targets").replaceChildren();
    const lc=$("layers-count");
    if(lc)lc.textContent=String(slide.items.length);

    paint();sync();
    note(preview?"Previewing slide animations & video":"Drag to move · Arrow keys to nudge · Double-click text or tables to edit");

    if(preview){
      clear=playVideos(pkg,n,$("targets"));
    }else{
      let dragLayerIdx=-1;
      const clearDropMarkers=()=>{
        for(const el of $("layers").querySelectorAll(".drop-before,.drop-after"))el.classList.remove("drop-before","drop-after");
      };
      slide.items.forEach((item,i)=>{
        const row=document.createElement("button");
        row.type="button";
        row.className="layer-row";
        row.dataset.index=String(i);
        row.draggable=true;
        row.innerHTML=`<span class="layer-grip" aria-hidden="true">⋮⋮</span><span class="layer-ico">${kindIcon(item.kind)}</span><span class="layer-name"></span><span class="layer-kind">${item.kind}</span>`;
        row.querySelector(".layer-name").textContent=item.name;
        row.onclick=async()=>{
          if(editingIndex>=0)await finishInlineEdit(true);
          selected=i;renderRibbon();
        };
        row.ondblclick=()=>{
          if(item.runs.length||item.table)void startInlineEdit(i);
        };
        row.ondragstart=e=>{
          dragLayerIdx=i;
          row.classList.add("is-dragging");
          e.dataTransfer.effectAllowed="move";
          e.dataTransfer.setData("text/plain",String(i));
        };
        row.ondragover=e=>{
          if(dragLayerIdx<0||dragLayerIdx===i)return;
          e.preventDefault();
          e.dataTransfer.dropEffect="move";
          clearDropMarkers();
          const rect=row.getBoundingClientRect();
          const after=e.clientY>rect.top+rect.height/2;
          row.classList.add(after?"drop-after":"drop-before");
        };
        row.ondragleave=()=>{
          row.classList.remove("drop-before","drop-after");
        };
        row.ondrop=async e=>{
          e.preventDefault();
          const fromIdx=dragLayerIdx;
          const rect=row.getBoundingClientRect();
          const placeAfter=e.clientY>rect.top+rect.height/2;
          clearDropMarkers();
          dragLayerIdx=-1;
          if(fromIdx<0||fromIdx===i)return;
          const visualOrder=Array.from($("layers").children).map(el=>Number(el.dataset.index));
          const filtered=visualOrder.filter(idx=>idx!==fromIdx);
          const targetPos=filtered.indexOf(i);
          if(targetPos<0)return;
          const insertPos=placeAfter?targetPos+1:targetPos;
          const newItemIdx=(visualOrder.length-1)-insertPos;
          await finishInlineEdit(true);
          const cur=slide.items[fromIdx];
          if(!cur)return;
          const box=cur.box?[...cur.box]:null;
          const rot=cur.rot||0;
          const movedIdx=pkg.moveItemToIndex(slide,cur,newItemIdx);
          if(movedIdx<0)return;
          selected=movedIdx;
          await commit(undefined,box?[rotatedAabb(box,rot)]:null);
        };
        row.ondragend=()=>{
          dragLayerIdx=-1;
          row.classList.remove("is-dragging");
          clearDropMarkers();
        };
        $("layers").prepend(row);
        if(!item.box)return;

        const hit=document.createElement("div");
        hit.className="hit";hit.title=item.name;hit.dataset.index=String(i);
        for(const dir of ["nw","n","ne","e","se","s","sw","w"]){
          const handle=document.createElement("i");
          handle.className="handle";
          handle.dataset.dir=dir;
          hit.append(handle);
        }
        place(hit,item.box,item.rot||0);$("targets").append(hit);

        hit.ondblclick=e=>{
          if(item.runs.length||item.table){
            e.stopPropagation();
            void startInlineEdit(i);
          }
        };

        hit.onpointerdown=async e=>{
          if(e.button!==0)return;
          if(editingIndex===i)return;
          e.preventDefault();
          e.stopPropagation();

          const wasSelected=(selected===i);
          if(editingIndex>=0)await finishInlineEdit(true);
          selected=i;
          renderRibbon();

          hit.setPointerCapture(e.pointerId);
          const rect=paper.getBoundingClientRect();
          const dir=e.target?.classList?.contains("handle")?e.target.dataset.dir:null;
          const startX=e.clientX,startY=e.clientY;
          const origBox=[...item.box];
          const beforeSlideBytes=pkg.files[slide.path];
          let dragging=false,box=null,rafPending=false,deckReadyPromise=null;

          const scheduleLiveRender=()=>{
            if(rafPending||!box)return;
            rafPending=true;
            requestAnimationFrame(async()=>{
              rafPending=false;
              if(!dragging||!box)return;
              if(deckReadyPromise)await deckReadyPromise;
              if(!dragging||!box||deck.native)return;
              pkg.move(item,box);
              const saved=pkg.save(slide);
              if(typeof deck.updatePart==="function"){
                deck.updatePart(slide.path,saved[slide.path]);
              }
              liveDragBoxes=[origBox,box];
              await renderCurrentDeck();
            });
          };

          hit.onpointermove=m=>{
            const rawDx=m.clientX-startX,rawDy=m.clientY-startY;
            if(!dragging && Math.hypot(rawDx,rawDy)<DRAG_THRESHOLD_PX)return;
            if(!dragging){
              dragging=true;
              if(deck.native)deckReadyPromise=ensureLiveDeck();
            }
            const dx=rawDx/rect.width,dy=rawDy/rect.height;
            let [x,y,w,h]=origBox;
            if(!dir){
              box=[x+dx,y+dy,w,h];
            }else{
              const minSize=0.02;
              if(dir.includes("e"))w=Math.max(minSize,w+dx);
              if(dir.includes("s"))h=Math.max(minSize,h+dy);
              if(dir.includes("w")){
                const nextW=Math.max(minSize,w-dx);
                x=x+(w-nextW);w=nextW;
              }
              if(dir.includes("n")){
                const nextH=Math.max(minSize,h-dy);
                y=y+(h-nextH);h=nextH;
              }
              box=[x,y,w,h];
            }
            place(hit,box,item.rot||0);
            scheduleLiveRender();
          };
          hit.onpointerup=()=>{
            hit.onpointermove=null;
            liveDragBoxes=null;
            if(dragging && box){
              dragging=false;
              pkg.files[slide.path]=beforeSlideBytes;
              pkg.move(item,box);
              void commit(undefined,[rotatedAabb(origBox,item.rot||0),rotatedAabb(box,item.rot||0)]);
            }else if(!dragging && !dir && wasSelected && (item.runs.length||item.table)){
              // Second click on already-selected text box or table enters in-place edit
              void startInlineEdit(i);
            }
          };
          hit.onpointercancel=()=>{
            hit.onpointermove=null;
            dragging=false;
            liveDragBoxes=null;
            pkg.move(item,origBox);
            place(hit,origBox,item.rot||0);
            if(!deck.native && typeof deck.updatePart==="function"){
              deck.updatePart(slide.path,beforeSlideBytes);
              void renderCurrentDeck();
            }
          };
        };
      });
    }
    renderRibbon();
  }

  // Clicking empty background deselects & commits in-place text edit
  $("desk").onpointerdown=async e=>{
    if(e.target===$("desk")||e.target===canvas||e.target===$("targets")){
      if(editingIndex>=0)await finishInlineEdit(true);
      if(selected>=0){selected=-1;renderRibbon()}
    }
  };

  $("layers-toggle").onclick=()=>{
    const drawer=$("layers-drawer");
    drawer.hidden=!drawer.hidden;
    $("layers-toggle").classList.toggle("is-active",!drawer.hidden);
  };
  $("preview").onclick=async()=>{
    if(editingIndex>=0)await finishInlineEdit(true);
    preview=!preview;selected=-1;draw();
  };
  let currentZoom=100;
  const applyZoom=(pct,anchorX,anchorY)=>{
    const desk=$("desk");
    const prev=currentZoom;
    const clamped=Math.max(50,Math.min(400,Math.round(pct)));
    if(clamped===prev)return;
    const ratio=clamped/prev;
    const rect=desk.getBoundingClientRect();
    const cx=anchorX!=null?anchorX-rect.left:rect.width/2;
    const cy=anchorY!=null?anchorY-rect.top:rect.height/2;
    const contentX=desk.scrollLeft+cx;
    const contentY=desk.scrollTop+cy;
    currentZoom=clamped;
    $("scale").value=String(clamped);
    $("zoom-val").textContent=clamped+"%";
    paper.style.width=clamped+"%";
    paper.style.maxWidth=clamped>100?"none":"1120px";
    if(clamped>100){
      desk.scrollLeft=Math.max(0,contentX*ratio-cx);
      desk.scrollTop=Math.max(0,contentY*ratio-cy);
    }
  };
  $("scale").oninput=e=>applyZoom(Number(e.target.value));
  $("zoom-out").onclick=()=>applyZoom(currentZoom-15);
  $("zoom-in").onclick=()=>applyZoom(currentZoom+15);
  $("zoom-fit").onclick=()=>applyZoom(100);

  // Trackpad pinch-to-zoom (Ctrl/Cmd + wheel) & Ctrl/Cmd + scroll, matching SlideViewer
  const deskEl=$("desk");
  deskEl.addEventListener("wheel",e=>{
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();
    const factor=Math.exp(-e.deltaY*0.008);
    applyZoom(currentZoom*factor,e.clientX,e.clientY);
  },{passive:false});

  // Mobile two-finger pinch-to-zoom on #desk
  let pinchStartDist=0,pinchStartZoom=100;
  deskEl.addEventListener("touchstart",e=>{
    if(e.touches.length===2){
      const dx=e.touches[0].clientX-e.touches[1].clientX;
      const dy=e.touches[0].clientY-e.touches[1].clientY;
      pinchStartDist=Math.hypot(dx,dy)||1;
      pinchStartZoom=currentZoom;
    }
  },{passive:true});
  deskEl.addEventListener("touchmove",e=>{
    if(e.touches.length===2&&pinchStartDist>0){
      e.preventDefault();
      const dx=e.touches[0].clientX-e.touches[1].clientX;
      const dy=e.touches[0].clientY-e.touches[1].clientY;
      const dist=Math.hypot(dx,dy);
      const midX=(e.touches[0].clientX+e.touches[1].clientX)/2;
      const midY=(e.touches[0].clientY+e.touches[1].clientY)/2;
      applyZoom(pinchStartZoom*(dist/pinchStartDist),midX,midY);
    }
  },{passive:false});
  deskEl.addEventListener("touchend",e=>{
    if(e.touches.length<2)pinchStartDist=0;
  },{passive:true});

  dlg.onkeydown=async e=>{
    if(busy||editingIndex>=0||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.target.isContentEditable)return;
    if((e.ctrlKey||e.metaKey)&&e.key==="0"){e.preventDefault();applyZoom(100);return}
    if((e.ctrlKey||e.metaKey)&&(e.key==="="||e.key==="+")){e.preventDefault();applyZoom(currentZoom+15);return}
    if((e.ctrlKey||e.metaKey)&&e.key==="-"){e.preventDefault();applyZoom(currentZoom-15);return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();history(!e.shiftKey);return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();history(false);return}
    if(e.key==="Escape"&&selected>=0){selected=-1;renderRibbon();return}
    const item=slide?.items?.[selected];
    if(item && (e.key==="Delete"||e.key==="Backspace")){
      e.preventDefault();
      const oldBox=item.box?rotatedAabb(item.box,item.rot||0):null;
      pkg.removeItem(item);selected=-1;await commit(undefined,oldBox?[oldBox]:null);
      return;
    }
    if(item?.box && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){
      e.preventDefault();
      const step=e.shiftKey?0.02:0.005;
      const [x,y,w,h]=item.box;
      const dx=e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0;
      const dy=e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0;
      const nextBox=[x+dx,y+dy,w,h];
      pkg.move(item,nextBox);
      await commit(undefined,[[x,y,w,h],nextBox]);
    }
  };

  const protectDraft=event=>{
    if(stack.length||editingIndex>=0){
      event.preventDefault();
      event.returnValue=true;
    }
  };
  window.addEventListener("beforeunload",protectDraft);
  document.body.append(dlg);dlg.showModal();draw();
  return new Promise(resolve=>{
    async function finish(save){
      if(busy)return;
      if(editingIndex>=0)await finishInlineEdit(true);
      if(!save&&stack.length){
        const discardOk=await showModal({
          title:"Discard unsaved changes?",
          message:"You have unsaved edits on this slide. Closing now will discard them.",
          confirmText:"Discard",
          cancelText:"Keep editing",
          danger:true,
        });
        if(!discardOk)return;
      }
      const changed=save&&(stack.length>0||fontsChanged);
      if(save&&stack.length>0){
        busy=true;note("Encrypting and saving slide…");dlg.classList.add("busy");
        try{
          const previewBytes=await new Promise(res=>{
            canvas.toBlob(async blob=>{
              res(blob?new Uint8Array(await blob.arrayBuffer()):null);
            },"image/webp",0.92);
          });
          await persist(Object.assign({},...stack.map(action=>action.after)),previewBytes);
        }
        catch(error){busy=false;dlg.classList.remove("busy");note(error.message);return}
      }
      window.removeEventListener("beforeunload",protectDraft);
      closed=true;closeFontPopover();clear();unwatch();deck.destroy();dlg.close();dlg.remove();resolve(changed);
    }
    $("save").onclick=()=>finish(true);
    $("exit").onclick=()=>finish(false);
    dlg.oncancel=e=>{e.preventDefault();finish(false)};
  });
}
