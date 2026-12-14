import { useEffect, useRef, useState } from "react";
import { useDownloadAd } from "./features/ads/useDownloadAd";
type Job={id:string;status:"queued"|"processing"|"completed"|"failed";progress:number;message?:string;error?:string};
const API_URL=(import.meta.env.VITE_API_URL||"").replace(/\/$/,"");
const AD_URL=import.meta.env.VITE_DOWNLOAD_AD_URL||"";
const MAX_BYTES=1024*1024*1024;
function uploadFile(file:File,onProgress:(percent:number)=>void):Promise<{job_id:string}>{
 return new Promise((resolve,reject)=>{
  if(!API_URL){reject(new Error("Le serveur de traitement n'est pas encore configuré."));return;}
  const request=new XMLHttpRequest();request.open("POST",`${API_URL}/api/separations`);request.responseType="json";
  request.upload.onprogress=event=>{if(event.lengthComputable)onProgress(Math.round(event.loaded/event.total*100));};
  request.onload=()=>{if(request.status>=200&&request.status<300&&request.response?.job_id)resolve(request.response as {job_id:string});else reject(new Error(request.response?.detail||`Erreur serveur (${request.status}).`));};
  request.onerror=()=>reject(new Error("Connexion au serveur impossible. Vérifiez l'adresse de l'API."));
  request.onabort=()=>reject(new Error("Importation annulée."));
  const body=new FormData();body.append("file",file);request.send(body);
 });
}
export default function App(){
 const inputRef=useRef<HTMLInputElement>(null);const [file,setFile]=useState<File|null>(null);const [jobId,setJobId]=useState("");const [job,setJob]=useState<Job|null>(null);const [uploadProgress,setUploadProgress]=useState(0);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const {requestDownload,adDialog}=useDownloadAd({videoSrc:AD_URL||undefined});
 useEffect(()=>{if(!jobId||job?.status==="completed"||job?.status==="failed")return;let active=true;
  const poll=async()=>{try{const response=await fetch(`${API_URL}/api/separations/${jobId}`);const data=await response.json();if(!response.ok)throw new Error(data.detail||"Impossible de lire l'état du traitement.");if(active)setJob(data as Job);}catch(err){if(active)setError(err instanceof Error?err.message:"Erreur de connexion au serveur.");}};
  void poll();const timer=window.setInterval(()=>void poll(),2500);return()=>{active=false;window.clearInterval(timer);};
 },[jobId,job?.status]);
 const chooseFile=(candidate?:File)=>{setError("");setJob(null);setJobId("");if(!candidate)return;
  if(!/\.(mp3|wav|m4a|aac|flac|ogg|mp4|mov|webm|mkv)$/i.test(candidate.name)){setError("Format non pris en charge.");return;}
  if(candidate.size>MAX_BYTES){setError("Le fichier dépasse la limite de 1 Go.");return;}setFile(candidate);
 };
 const startSeparation=async()=>{if(!file||busy)return;setBusy(true);setError("");setUploadProgress(0);setJob(null);setJobId("");
  try{const result=await uploadFile(file,setUploadProgress);setJobId(result.job_id);setJob({id:result.job_id,status:"queued",progress:0,message:"Fichier reçu."});}
  catch(err){setError(err instanceof Error?err.message:"L'importation a échoué.");}finally{setBusy(false);}
 };
 const download=(track:"vocal"|"beat")=>{if(!jobId||!API_URL)return;requestDownload(()=>{const link=document.createElement("a");link.href=`${API_URL}/api/separations/${jobId}/download/${track}`;link.download=`SSPACE-${track.toUpperCase()}.mp3`;document.body.appendChild(link);link.click();link.remove();});};
 const isProcessing=busy||job?.status==="queued"||job?.status==="processing";const progress=busy?uploadProgress*.15:job?.progress??0;
 return <main className="page-shell"><header className="topbar"><div className="brand-mark" aria-hidden="true">♫</div><div className="brand-name">SSPACE <span>DOWNLOAD</span></div><span className="online-indicator">IA AUDIO</span></header>
 <section className="hero"><p className="eyebrow">STUDIO AUDIO · SÉPARATION PAR INTELLIGENCE ARTIFICIELLE</p><h1>Séparez la voix du <span>beat.</span></h1><p className="intro">Importez une chanson ou une vidéo. Notre moteur IA extrait deux pistes distinctes : la voix et l'instrumental.</p>
 <div className="upload-panel"><div className="upload-icon" aria-hidden="true">＋</div><strong>Importer un fichier audio ou vidéo</strong><p>MP3, WAV, M4A, FLAC, MP4, MOV, WEBM · 30 minutes maximum · 1 Go maximum</p>
 <input ref={inputRef} className="file-input" type="file" accept="audio/*,video/*,.mkv,.webm" onChange={event=>chooseFile(event.target.files?.[0])}/>
 <button type="button" className="secondary-button" onClick={()=>inputRef.current?.click()} disabled={isProcessing}>Choisir un fichier</button>
 {file&&<div className="selected-file"><span>Fichier sélectionné</span><strong>{file.name}</strong><small>{(file.size/1024/1024).toFixed(1)} Mo</small></div>}
 <button type="button" className="primary-button" onClick={()=>void startSeparation()} disabled={!file||isProcessing}>{isProcessing?"Traitement en cours…":"Séparer la voix et le beat"}</button>
 {isProcessing&&<div className="progress-area"><div className="progress-copy"><span>{busy?"Envoi du fichier":job?.message||"Traitement IA"}</span><strong>{Math.round(progress)}%</strong></div><div className="progress-track"><div className="progress-fill" style={{width:`${progress}%`}}/></div><small>Gardez cette page ouverte pendant le traitement.</small></div>}
 {job?.status==="failed"&&<p className="error-message">{job.error||"Le traitement a échoué."}</p>}{error&&<p className="error-message">{error}</p>}</div>
 {job?.status==="completed"&&<section className="results-panel" aria-live="polite"><p className="eyebrow">SÉPARATION TERMINÉE</p><h2>Vos deux pistes sont prêtes</h2>
 <div className="track-card"><div><strong>Vocal</strong><span>Voix isolée · MP3</span></div><audio controls preload="none" src={`${API_URL}/api/separations/${jobId}/download/vocal`}/><button type="button" onClick={()=>download("vocal")}>Télécharger Vocal</button></div>
 <div className="track-card"><div><strong>Beat</strong><span>Instrumental · MP3</span></div><audio controls preload="none" src={`${API_URL}/api/separations/${jobId}/download/beat`}/><button type="button" onClick={()=>download("beat")}>Télécharger Beat</button></div></section>}</section>
 <footer>SSPACE DOWNLOAD · Séparation IA · Accès public sans compte</footer>{adDialog}</main>;
}
