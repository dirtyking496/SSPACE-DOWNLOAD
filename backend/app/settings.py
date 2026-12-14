from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_env: str = "production"
    max_audio_duration_seconds: int = 1800
    max_upload_size_mb: int = 1024
    cors_origins: str = "http://localhost:5173"
    storage_dir: str = "/tmp/sspace-download"
    job_ttl_hours: int = 3
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")
    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

settings = Settings()
if settings.max_audio_duration_seconds != 1800:
    raise ValueError("La durée maximale doit être de 1800 secondes (30 minutes).")
