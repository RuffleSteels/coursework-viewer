"use client";
import {useEffect,useMemo,useSyncExternalStore,useState} from "react";
import {openFile,removeFile,unlockLockedFragment} from "@/app/lib/deck/client";
import {SlideViewer,type BookmarkFolder} from "./SlideViewer";
import {ShareModal} from "./ShareModal";
import type {TextBlock} from "@/app/lib/text-blocks";
import "@/app/lib/deck/studio.css";

export interface Deck {
  folders:BookmarkFolder[]; viewLink:string; saveFolders:null|((folders:BookmarkFolder[])=>Promise<void>);
  notes?:TextBlock[]; saveNotes?:null|((notes:TextBlock[])=>Promise<void>);
  name:string; count:number; ratio:number;
  paint:(index:number,canvas:HTMLCanvasElement,small:boolean)=>Promise<void>;
  videos:null|((index:number,host:HTMLDivElement)=>Promise<()=>void>);
  edit:null|((index:number,canvas:HTMLCanvasElement)=>Promise<unknown>);
  reorder?:null|((nextZeroBasedOrder:number[])=>Promise<void>);
  download:()=>Promise<Uint8Array>;
  dispose:()=>void;
}

const subscribe=(fn:()=>void)=>{
  window.addEventListener("hashchange",fn);
  return ()=>window.removeEventListener("hashchange",fn);
};
export function PrivateDeck(){
  const fragment=useSyncExternalStore(subscribe,()=>location.hash.slice(1),()=>"");
  return <Opened key={fragment} fragment={fragment}/>;
}

function extractVaultId(frag: string): string | null {
  const m = frag.match(/^(?:view|owner|locked)\/([a-f0-9]{64})\//);
  return m ? m[1] : null;
}

function Opened({fragment}:{fragment:string}){
  const isLocked = /^locked\/[a-f0-9]{64}\/[A-Za-z0-9_-]{80,200}$/.test(fragment);
  const isViewOrLocked = /^(?:view|locked)\/[a-f0-9]{64}\//.test(fragment);
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "/coursework";

  const [ownerUpgradeFrag,setOwnerUpgradeFrag]=useState<string|null>(null);
  const [ownerChecked,setOwnerChecked]=useState(!isViewOrLocked);
  const [unlockedFragment,setUnlockedFragment]=useState("");
  const [lockPassword,setLockPassword]=useState("");
  const [lockError,setLockError]=useState("");
  const [unlocking,setUnlocking]=useState(false);
  const [showShare,setShowShare]=useState(false);
  const [previewMode,setPreviewMode]=useState(false);

  const [deck,setDeck]=useState<Deck>();
  const [status,message]=useState(isLocked?"":"Opening encrypted presentation…");
  const [token,deletion]=useState("");

  // If the signed-in user owns this vault object, automatically upgrade #view or #locked to full #owner edit mode
  useEffect(()=>{
    if(!isViewOrLocked)return;
    const vaultId=extractVaultId(fragment);
    if(!vaultId)return;
    let cancelled=false;
    fetch(`${basePath}/api/account/uploads`,{cache:"no-store"})
      .then(r=>r.ok?r.json():null)
      .then(data=>{
        if(cancelled)return;
        const uploads:Array<{ownerLink?:string}>=Array.isArray(data?.uploads)?data.uploads:[];
        const match=uploads.find(u=>typeof u.ownerLink==="string" && u.ownerLink.includes(`#owner/${vaultId}/`));
        if(match?.ownerLink){
          const hashIdx=match.ownerLink.indexOf("#");
          if(hashIdx>=0)setOwnerUpgradeFrag(match.ownerLink.slice(hashIdx+1));
        }
      })
      .catch(()=>{})
      .finally(()=>{
        if(!cancelled)setOwnerChecked(true);
      });
    return ()=>{cancelled=true};
  },[fragment,isViewOrLocked,basePath]);

  const activeFragment = !ownerChecked
    ? ""
    : ownerUpgradeFrag
      ? ownerUpgradeFrag
      : isLocked
        ? unlockedFragment
        : fragment;

  useEffect(()=>{
    let closed=false,loaded:Deck|undefined;
    if(!activeFragment)return;
    queueMicrotask(()=>{
    if(closed)return;
    if(/^delete\/[a-f0-9]{64}$/.test(activeFragment)){
      deletion(activeFragment.slice(7));message("Delete this presentation for everyone? Downloaded copies may still exist.");
    }
    else{
      message("Opening encrypted presentation…");
      openFile(activeFragment).then(data=>{
        if(closed){data.dispose();return}
        loaded=data;setDeck(data);message("");
      }).catch(()=>{if(!closed)message("Couldn’t open this presentation. Check that the link is complete and the file is still available.")});
    }
    });
    return ()=>{closed=true;loaded?.dispose()};
  },[activeFragment]);

  const isOwner = Boolean(deck && (deck.edit || deck.saveFolders));

  const viewerDeck = useMemo<Deck|undefined>(()=>{
    if(!deck)return undefined;
    if(!previewMode)return deck;
    return {
      ...deck,
      edit:null,
      saveFolders:null,
      saveNotes:null,
      reorder:null,
    };
  },[deck,previewMode]);

  async function handleUnlock(e: React.FormEvent){
    e.preventDefault();
    setLockError("");
    setUnlocking(true);
    try{
      const nextFrag=await unlockLockedFragment(fragment,lockPassword);
      setUnlockedFragment(nextFrag);
    }catch(err){
      setLockError(err instanceof Error ? err.message : "Incorrect password.");
    }finally{
      setUnlocking(false);
    }
  }

  async function download(){
    if(!deck)return;
    message("Preparing download…");
    try{
      const a=document.createElement("a");
      a.href=URL.createObjectURL(new Blob([new Uint8Array(await deck.download())]));
      a.download=deck.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      message("");
    }catch{message("Download failed. Try again.")}
  }

  const showPasswordGate = ownerChecked && isLocked && !ownerUpgradeFrag && !unlockedFragment;

  return <>
    <header className="editor-topbar private-bar"><a className="nav-logo" href="/coursework">Coursework</a>
      <span className="editor-title">{deck?.name}</span>
      {deck&&<>
        <span role="status">{status}</span>
        {isOwner && (
          <button
            className={`btn${previewMode?" btn--accent":""}`}
            onClick={()=>setPreviewMode(v=>!v)}
            title={previewMode?"Return to edit mode":"Preview as viewer"}
            style={{display:"inline-flex",alignItems:"center",gap:"5px"}}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>{previewMode?"Exit preview":"Preview"}</span>
          </button>
        )}
        {isOwner&&<button className="btn" onClick={()=>setShowShare(true)}>Share</button>}
        <button className="btn" id="download" onClick={download}>Download</button>
      </>}
    </header>
    {showShare && deck && (
      <ShareModal title={deck.name} viewLink={deck.viewLink} onClose={()=>setShowShare(false)} />
    )}
    {!fragment?<div className="editor-loading"><a href="/coursework" className="btn">Upload coursework</a></div>
      :showPasswordGate?(
        <div className="auth-shell" style={{minHeight:"calc(100dvh - 56px)"}}>
          <div className="auth-card">
            <div className="auth-header">
              <h1>Password required</h1>
              <p>This presentation is protected with a password. Enter it to decrypt and view.</p>
            </div>
            <form onSubmit={handleUnlock} className="auth-form">
              <label className="auth-field">
                <span>Password</span>
                <input
                  type="password"
                  className="title-field"
                  value={lockPassword}
                  onChange={(e)=>setLockPassword(e.target.value)}
                  autoFocus
                  required
                />
              </label>
              {lockError && <p role="alert" className="upload-error">{lockError}</p>}
              <button type="submit" className="btn btn--accent auth-submit" disabled={unlocking}>
                {unlocking ? "Decrypting…" : "Unlock presentation"}
              </button>
            </form>
          </div>
        </div>
      )
      :viewerDeck?<SlideViewer privateDeck={viewerDeck} initialAccess presentationId="private" title={viewerDeck.name} totalPages={viewerDeck.count} aspectRatio={viewerDeck.ratio}/>
      :<div className="editor-loading"><p role="status">{status}</p>
      {token&&<button className="btn" onClick={async()=>{
        if(!confirm("Permanently delete this presentation and all saved edits?"))return;
        try{await removeFile(token);deletion("");message("Presentation deleted.")}
        catch{message("Couldn’t delete the presentation. Try again.")}
      }}>Delete permanently</button>}</div>}
  </>;
}
