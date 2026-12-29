"use client";
import {memo,useEffect,useRef,useState} from "react";
import type {Deck} from "./PrivateDeck";

export const DeckCanvas=memo(function DeckCanvas({deck,page,small=false}:{deck:Deck,page:number,small?:boolean}){
  const ref=useRef<HTMLCanvasElement>(null);
  const movies=useRef<HTMLDivElement>(null);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const canvas=ref.current!;
    let stopped=false,release:(()=>void)|undefined;
    async function draw(){
      try{
        fail(false);
        await deck.paint(page-1,canvas,small);
        if(stopped)return;
        canvas.dataset.ready="true";
        if(!small&&movies.current&&deck.videos){
          release=await deck.videos(page-1,movies.current);
          if(stopped)release();
        }
      }catch(e){if(!stopped){console.error(e);fail(true)}}
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();void draw()}
    },{rootMargin:"240px"});
    if(small)observer.observe(canvas);
    else queueMicrotask(()=>{if(!stopped)void draw()});
    return ()=>{stopped=true;observer.disconnect();release?.()};
  },[deck,page,small]);
  return <>
    <canvas ref={ref} id={small?undefined:"deck-page"} aria-label={"Slide "+page}
      style={{width:"100%",height:"100%",objectFit:"contain",display:"block"}}/>
    {!small&&<div ref={movies} className="deck-movies" onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}/>}
    {failed&&<span className="deck-error">{small?"—":"Preview unavailable. Download to open this slide."}</span>}
  </>;
});
