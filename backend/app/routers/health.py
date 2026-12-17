from fastapi import APIRouter

from app.config import settings
from app.db import repo

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def health_check():
    return {
        "status": "ok",
        "service": "Prana AI API",
        "storage_mode": repo.storage_mode,
        "provider": "gemini" if settings.use_gemini else "openrouter",
        "gemini_configured": settings.use_gemini,
        "openrouter_configured": bool(settings.openrouter_api_key.strip()),
        "openrouter_url": settings.openrouter_url,
        "model": settings.active_model,
        "fallback_models": [] if settings.use_gemini else settings.model_chain[1:],
        "supabase_configured": settings.use_supabase,
    }
