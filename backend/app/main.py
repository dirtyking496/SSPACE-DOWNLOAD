from __future__ import annotations
import asyncio, shutil, subprocess, time, uuid
from pathlib import Path
from typing import Any
from fastapi import BackgroundTasks, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from app.settings import settings

app = FastAPI(title="SSPACE DOWNLOAD API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.allowed_origins, allow_credentials=False, allow_methods=["GET","POST"], allow_headers=["Content-Type"])
ROOT=Path(settings.storage_dir); INCOMING=ROOT/"incoming"; OUTPUT=ROOT/"output"
for folder in (INCOMING, OUTPUT): folder.mkdir(parents=True, exist_ok=True)
JOBS: dict[str,dict[str,Any]]={}
ALLOWED_EXTENSIONS={".mp3",".wav",".m4a",".aac",".flac",".ogg",".mp4",".mov",".webm",".mkv"}

def run_command(command:list[str], timeout:int=7200):
    return subprocess.run(command, check=True, capture_output=True, text=True, timeout=timeout)

def probe_duration(path:Path)->float:
    result=run_command(["ffprobe","-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",str(path)],60)
    try: return float(result.stdout.strip())
    except ValueError as exc: raise RuntimeError("Impossible de lire la durée du fichier.") from exc

def update_job(job_id:str,**values:Any):
    if job_id in JOBS: JOBS[job_id].update(values,updated_at=time.time())

def process_media(job_id:str,source:Path):
    job_dir=OUTPUT/job_id; job_dir.mkdir(parents=True,exist_ok=True); normalized=job_dir/"source.wav"
    try:
        update_job(job_id,status="processing",progress=5,message="Préparation de l'audio")
        run_command(["ffmpeg","-y","-i",str(source),"-vn","-ac","2","-ar","44100","-c:a","pcm_s16le",str(normalized)],1800)
        update_job(job_id,progress=18,message="Séparation IA des pistes")
        demucs_out=job_dir/"demucs"
        run_command(["python","-m","demucs","--two-stems=vocals","-n","htdemucs","--out",str(demucs_out),str(normalized)],7200)
        stem_dir=demucs_out/"htdemucs"/"source"; vocals=stem_dir/"vocals.wav"; instrumental=stem_dir/"no_vocals.wav"
        if not vocals.is_file() or not instrumental.is_file(): raise RuntimeError("Le moteur IA n'a pas produit les deux pistes attendues.")
        vocal_mp3=job_dir/"vocal.mp3"; beat_mp3=job_dir/"beat.mp3"
        update_job(job_id,progress=85,message="Création des fichiers MP3")
        run_command(["ffmpeg","-y","-i",str(vocals),"-codec:a","libmp3lame","-q:a","2",str(vocal_mp3)])
        run_command(["ffmpeg","-y","-i",str(instrumental),"-codec:a","libmp3lame","-q:a","2",str(beat_mp3)])
        update_job(job_id,status="completed",progress=100,message="Séparation terminée")
    except subprocess.TimeoutExpired: update_job(job_id,status="failed",error="Le traitement a dépassé le délai autorisé.")
    except subprocess.CalledProcessError as exc: update_job(job_id,status="failed",error=f"Le traitement audio a échoué : {(exc.stderr or exc.stdout or 'Erreur du moteur audio')[-1200:]}")
    except Exception as exc: update_job(job_id,status="failed",error=str(exc))
    finally:
        source.unlink(missing_ok=True); normalized.unlink(missing_ok=True); shutil.rmtree(job_dir/"demucs",ignore_errors=True)

@app.get("/health")
async def health():
    ok=all(shutil.which(tool) for tool in ("ffmpeg","ffprobe"))
    return {"status":"ok" if ok else "degraded","service":"sspace-download-api","media_tools":"ready" if ok else "missing"}

def purge_expired_jobs():
    cutoff=time.time()-settings.job_ttl_hours*3600
    for job_id,job in list(JOBS.items()):
        if job.get("updated_at",0)<cutoff and job.get("status") in {"completed","failed"}:
            shutil.rmtree(OUTPUT/job_id,ignore_errors=True); JOBS.pop(job_id,None)

@app.post("/api/separations",status_code=202)
async def create_separation(background_tasks:BackgroundTasks,file:UploadFile=File(...)):
    purge_expired_jobs(); filename=Path(file.filename or "upload").name; extension=Path(filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS: raise HTTPException(415,"Format non pris en charge. Utilisez un fichier audio ou vidéo courant.")
    job_id=uuid.uuid4().hex; source=INCOMING/f"{job_id}{extension}"; size=0
    try:
        with source.open("wb") as target:
            while chunk:=await file.read(1024*1024):
                size+=len(chunk)
                if size>settings.max_upload_size_mb*1024*1024: raise HTTPException(413,f"Fichier trop volumineux (maximum {settings.max_upload_size_mb} Mo).")
                target.write(chunk)
    except Exception:
        source.unlink(missing_ok=True); raise
    finally: await file.close()
    try: duration=await asyncio.to_thread(probe_duration,source)
    except Exception as exc:
        source.unlink(missing_ok=True); raise HTTPException(422,f"Fichier audio/vidéo illisible : {exc}") from exc
    if duration<=0 or duration>settings.max_audio_duration_seconds:
        source.unlink(missing_ok=True); raise HTTPException(422,"La durée maximale autorisée est de 30 minutes.")
    JOBS[job_id]={"id":job_id,"status":"queued","progress":0,"message":"Fichier reçu, en attente du moteur IA","duration_seconds":round(duration),"created_at":time.time(),"updated_at":time.time()}
    background_tasks.add_task(process_media,job_id,source)
    return {"job_id":job_id,"status":"queued"}

@app.get("/api/separations/{job_id}")
async def get_separation(job_id:str):
    job=JOBS.get(job_id)
    if not job: raise HTTPException(404,"Traitement introuvable ou expiré.")
    return {key:value for key,value in job.items() if key not in {"created_at","updated_at"}}

@app.get("/api/separations/{job_id}/download/{track}")
async def download_track(job_id:str,track:str):
    if track not in {"vocal","beat"}: raise HTTPException(404,"Piste inconnue.")
    job=JOBS.get(job_id)
    if not job or job.get("status")!="completed": raise HTTPException(409,"Les pistes ne sont pas encore prêtes.")
    path=OUTPUT/job_id/f"{track}.mp3"
    if not path.is_file(): raise HTTPException(404,"Fichier de téléchargement introuvable.")
    return FileResponse(path,media_type="audio/mpeg",filename=f"SSPACE-{track.upper()}.mp3")
