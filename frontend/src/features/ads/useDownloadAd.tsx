import { useCallback, useEffect, useRef, useState } from "react";
const DURATION=10;const SKIP_AFTER=5;
export function useDownloadAd({videoSrc}:{videoSrc?:string}={}){
 const [isOpen,setIsOpen]=useState(false);const [secondsLeft,setSecondsLeft]=useState(DURATION);
 const pending=useRef<(()=>void)|null>(null);const started=useRef<number|null>(null);const completed=useRef(false);
 const finish=useCallback(()=>{if(completed.current)return;completed.current=true;const action=pending.current;pending.current=null;started.current=null;setIsOpen(false);setSecondsLeft(DURATION);action?.();},[]);
 const requestDownload=useCallback((download:()=>void)=>{if(!videoSrc){download();return;}pending.current=download;completed.current=false;started.current=Date.now();setSecondsLeft(DURATION);setIsOpen(true);},[videoSrc]);
 useEffect(()=>{if(!isOpen||started.current===null)return;const timer=window.setInterval(()=>{const elapsed=(Date.now()-(started.current??Date.now()))/1000;const left=Math.max(0,Math.ceil(DURATION-elapsed));setSecondsLeft(left);if(elapsed>=DURATION)finish();},200);return()=>window.clearInterval(timer);},[finish,isOpen]);
 const adDialog=isOpen?<div className="ad-backdrop"><section className="ad-dialog" role="dialog" aria-modal="true"><div className="ad-heading"><div><p className="ad-kicker">SSPACE DOWNLOAD</p><h2>Courte publicité</h2></div><span className="ad-countdown">{secondsLeft}s</span></div><p className="ad-description">Votre téléchargement commencera après cette publicité.</p><video className="ad-video" src={videoSrc} autoPlay playsInline controls onError={finish} aria-label="Publicité vidéo"/><div className="ad-footer"><span className="ad-wait-label">Publicité</span>{secondsLeft<=DURATION-SKIP_AFTER?<button className="ad-skip-button" onClick={finish}>Passer la publicité</button>:<span className="ad-wait-label">Passer dans {Math.max(0,secondsLeft-SKIP_AFTER)} s</span>}</div></section></div>:null;
 return {requestDownload,adDialog};
}
