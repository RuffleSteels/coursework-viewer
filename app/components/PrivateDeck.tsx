"use client";
import { notifyLibrary } from "@/app/lib/library-events";
import {useEffect,useMemo,useSyncExternalStore,useState} from "react";
import {useSession} from "next-auth/react";
import {openFile,removeFile,unlockLockedFragment} from "@/app/lib/deck/client";
import {SlideViewer,type BookmarkFolder} from "./SlideViewer";
import {UploadConfirmation} from "./UploadConfirmation";
import type {SavedUpload} from "@/app/lib/accounts";
import {ShareIcon, ShareModal} from "./ShareModal";
import {VellumWordmark} from "./VellumMark";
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
  download:(onProgress?:(info:{pct:number|null;done?:number;total?:number})=>void)=>Promise<Uint8Array>;
  dispose:()=>void;
}

const subscribe=(fn:()=>void)=>{
  window.addEventListener("hashchange",fn);
  return ()=>window.removeEventListener("hashchange",fn);
};
export function PrivateDeck(){
  const fragment=useSyncExternalStore(subscribe,()=>location.hash.slice(1),()=>null);
  if (fragment === null) {
    return (
      <div className="private-workspace">
        <header className="editor-topbar private-bar">
          <a className="nav-logo" href={process.env.NEXT_PUBLIC_BASE_PATH || "/"} aria-label="Vellum home"><VellumWordmark size={24} /></a>
        </header>
        <div className="editor-loading">
          <div className="vault-loader" role="status" aria-live="polite">
            <div className="vault-loader-head">
              <span className="vault-loader-label">Opening presentation…</span>
            </div>
            <div className="vault-loader-track" role="progressbar">
              <div className="vault-loader-fill is-indeterminate" />
            </div>
          </div>
        </div>
      </div>
    );
  }
  return <Opened key={fragment} fragment={fragment}/>;
}

function extractVaultId(frag: string): string | null {
  const m = frag.match(/^(?:view|owner|locked)\/([a-f0-9]{64})\//);
  return m ? m[1] : null;
}

function Opened({fragment}:{fragment:string}){
  const { status: sessionStatus } = useSession();
  const isLocked = /^locked\/[a-f0-9]{64}\/[A-Za-z0-9_-]{80,200}$/.test(fragment);
  const isViewOrLocked = /^(?:view|locked)\/[a-f0-9]{64}\//.test(fragment);
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

  const [ownerUpgradeFrag,setOwnerUpgradeFrag]=useState<string|null>(null);
  const [ownerChecked,setOwnerChecked]=useState(!isViewOrLocked);
  const [unlockedFragment,setUnlockedFragment]=useState("");
  const [lockPassword,setLockPassword]=useState("");
  const [lockError,setLockError]=useState("");
  const [unlocking,setUnlocking]=useState(false);
  const [showDelete,setShowDelete]=useState(false);
  const [owner,setOwner]=useState<SavedUpload>();
  const [reader,setReader]=useState("");
  const [showShare,setShowShare]=useState(false);
  const [previewMode,setPreviewMode]=useState(false);

  const [deck,setDeck]=useState<Deck>();
  const [status,message]=useState(isLocked?"":"Opening presentation…");
  const [loadProgress,setLoadProgress]=useState<{
    label:string; pct:number|null; loadedMB?:number; totalMB?:number; remainingMB?:number; etaSec?:number|null;
  }|null>(
    isLocked ? null : { label: "Opening presentation…", pct: null }
  );
  const [token,deletion]=useState("");

  // If the signed-in user owns this vault object, automatically upgrade #view or #locked to full #owner edit mode
  useEffect(()=>{
    if(!isViewOrLocked && !fragment.startsWith("owner/"))return;
    if(sessionStatus !== "authenticated")return;
    const vaultId=extractVaultId(fragment);
    if(!vaultId)return;
    let cancelled=false;
    fetch(`${basePath}/api/account/uploads?object=${vaultId}`,{cache:"no-store"})
      .then(r=>r.ok?r.json():null)
      .then(data=>{
        if(cancelled)return;
        const match: SavedUpload | undefined = data?.owner;
        if(match?.ownerLink){
          setOwner(match);
          const hashIdx=match.ownerLink.indexOf("#");
          if(isViewOrLocked && hashIdx>=0)setOwnerUpgradeFrag(match.ownerLink.slice(hashIdx+1));
        } else if (data?.accountId && isViewOrLocked) setReader(data.accountId);
      })
      .catch(()=>{})
      .finally(()=>{
        if(!cancelled)setOwnerChecked(true);
      });
    return ()=>{cancelled=true};
  },[fragment,isViewOrLocked,basePath,sessionStatus]);

  const ownerResolved = !isViewOrLocked || sessionStatus === "unauthenticated" || ownerChecked;
  const activeFragment = !ownerResolved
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
      setLoadProgress(null);
      deletion(activeFragment.slice(7));message("Delete this presentation for everyone? Downloaded copies may still exist.");
    }
    else{
      message("Opening presentation…");
      setLoadProgress({ label: "Opening presentation…", pct: null });
      openFile(activeFragment, fragment, (p: {label:string;pct:number|null;loadedMB?:number;totalMB?:number;remainingMB?:number;etaSec?:number|null}) => {
        if (!closed) {
          setLoadProgress(p);
          message(p.pct !== null ? `${p.label} ${p.pct}%` : p.label);
        }
      }).then(data=>{
        if(closed){data.dispose();return}
        loaded=data;setDeck(data);setLoadProgress(null);message("");
        // Save only the original view link, never the unlocked key or owner fragment.
        if (reader && activeFragment.startsWith("view/")) {
          void fetch(`${basePath}/api/account/uploads`, {
            method:"PUT", keepalive:true,
            headers:{"Content-Type":"application/json","X-Share-Grant":activeFragment.split("/")[3] || ""},
            body:JSON.stringify({accountId:reader, fragment, title:data.name}),
          }).then(response => {
            if (response.ok) notifyLibrary();
            else if (!closed) message("Couldn’t save to Shared with you. Keep this link.");
          }).catch(()=>{if(!closed)message("Couldn’t save to Shared with you. Keep this link.")});
        }
      }).catch(()=>{if(!closed){setLoadProgress(null);message("This link may be incomplete or no longer shared. Ask the owner for a new link.");}});
    }
    });
    return ()=>{closed=true;loaded?.dispose()};
  },[activeFragment,reader,fragment,basePath]);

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
    message("Building PDF…");
    try{
      const bytes = await deck.download((info) => {
        if (info?.done !== undefined && info?.total) {
          message(`Building PDF… ${info.done}/${info.total}`);
        } else if (info?.pct !== null && info?.pct !== undefined) {
          message(`Building PDF… ${info.pct}%`);
        }
      });
      const pdfName = deck.name.replace(/\.(pptx?|pdf)$/i, "") + ".pdf";
      const a=document.createElement("a");
      a.href=URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
      a.download=pdfName;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      message("");
    }catch(err){
      console.error(err);
      message("Download failed. Try again.");
    }
  }

  const showPasswordGate = ownerResolved && isLocked && !ownerUpgradeFrag && !unlockedFragment;

  return <div className="private-workspace">
    <header className="editor-topbar private-bar">
      <a className="nav-logo" href={basePath || "/"} aria-label="Vellum home"><VellumWordmark size={24} /></a>
      <span className="editor-title">{deck?.name}</span>
      {deck&&<div className="private-bar-actions">
        <span role="status">{status}</span>
        {isOwner && (
          <button
            className={`btn private-preview-btn${previewMode?" btn--accent":""}`}
            onClick={()=>setPreviewMode(v=>!v)}
            title={previewMode?"Return to edit mode":"Preview as viewer"}
            aria-label={previewMode?"Exit preview":"Preview as viewer"}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span className="private-preview-label">{previewMode?"Exit preview":"Preview"}</span>
          </button>
        )}
        <button type="button" className="btn" aria-haspopup="dialog" onClick={()=>setShowShare(true)}>
          {ShareIcon} <span>Share</span>
        </button>
        <button className="btn" id="download" onClick={download}>Download</button>
      </div>}
    </header>
    {showShare && deck && (
      <ShareModal owner={owner} onChange={setOwner} title={deck.name}
        viewLink={owner?.viewLink ?? deck.viewLink} onClose={()=>setShowShare(false)} />
    )}
    {!fragment?<div className="editor-loading"><a href={basePath || "/"} className="btn">Upload coursework</a></div>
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
      :<div className="editor-loading">
        {loadProgress ? (
          <div className="vault-loader" role="status" aria-live="polite">
            <div className="vault-loader-head">
              <span className="vault-loader-label">{loadProgress.label}</span>
              {loadProgress.pct !== null && (
                <span className="vault-loader-pct">{loadProgress.pct}%</span>
              )}
            </div>
            <div className="vault-loader-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={loadProgress.pct ?? undefined}>
              <div
                className={`vault-loader-fill${loadProgress.pct === null ? " is-indeterminate" : ""}`}
                style={loadProgress.pct !== null ? { width: `${loadProgress.pct}%` } : undefined}
              />
            </div>
            {loadProgress.totalMB ? (
              <div className="vault-loader-meta-row">
                <span className="vault-loader-meta">
                  {loadProgress.loadedMB?.toFixed(1)} MB of {loadProgress.totalMB.toFixed(1)} MB
                </span>
                <span className="vault-loader-meta">
                  {loadProgress.remainingMB && loadProgress.remainingMB > 0.05
                    ? `${loadProgress.remainingMB.toFixed(1)} MB left${loadProgress.etaSec ? ` · ~${loadProgress.etaSec}s` : ""}`
                    : "Finalizing…"}
                </span>
              </div>
            ) : loadProgress.loadedMB ? (
              <span className="vault-loader-meta">{loadProgress.loadedMB.toFixed(1)} MB downloaded</span>
            ) : null}
          </div>
        ) : (
          <p role="status">{status}</p>
        )}
        {token&&<button className="btn" aria-haspopup="dialog" onClick={()=>setShowDelete(true)}>Delete permanently</button>}
      </div>}
    {token && showDelete && (
      <UploadConfirmation
        permanent
        onConfirm={async () => {
          await removeFile(token);
          deletion("");
          message("Presentation deleted.");
        }}
        onClose={() => setShowDelete(false)}
      />
    )}
  </div>;
}
