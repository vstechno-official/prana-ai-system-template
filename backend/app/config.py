from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = "gemini-flash-lite-latest"
    gemini_voice_stt_model: str = "gemini-3.5-flash-lite"
    gemini_voice_tts_model: str = "gemini-3.8-flash-lite-tts"
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"

    openrouter_api_key: str = ""
    openrouter_url: str = "https://openrouter.ai/api/v1/chat/completions"
    openrouter_model: str = "liquid/lfm-3-1.7b:free"
    openrouter_fallback_models: str = "nvidia/nemotron-3-ultra-550b-a55b:free,openrouter/free"

    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_anon_key: str = ""

    data_encryption_key: str = ""

    cors_origins: str = "http://localhost:3000"
    app_url: str = "http://localhost:3000"
    local_db_path: str = str(BACKEND_DIR / "prana_ledger.db")

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def model_post_init(self, __context) -> None:
        raw = (self.local_db_path or "").strip()
        if raw and raw != ":memory:":
            db_path = Path(raw)
            if not db_path.is_absolute():
                self.local_db_path = str((BACKEND_DIR / db_path).resolve())

    @property
    def use_gemini(self) -> bool:
        return bool(self.gemini_api_key.strip())

    @property
    def active_model(self) -> str:
        return self.gemini_model.strip() if self.use_gemini else self.openrouter_model.strip()

    @property
    def model_chain(self) -> List[str]:
        candidates = [self.openrouter_model.strip()] + [
            m.strip() for m in self.openrouter_fallback_models.split(",") if m.strip()
        ]
        deduped: List[str] = []
        for m in candidates:
            if m and m not in deduped:
                deduped.append(m)
        return deduped or ["liquid/lfm-3-1.7b:free", "nvidia/nemotron-3-ultra-550b-a55b:free"]

    @property
    def supabase_key(self) -> str:
        return self.supabase_service_role_key or self.supabase_anon_key

    @property
    def use_supabase(self) -> bool:
        return bool(self.supabase_url.strip() and self.supabase_key.strip())

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return origins or ["http://localhost:3000"]


settings = Settings()
