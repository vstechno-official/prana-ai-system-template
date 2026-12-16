from app.config import settings
from app.db.base import LedgerRepository
from app.db.sqlite_repo import SQLiteRepository
from app.db.supabase_repo import SupabaseRepository


def create_repository() -> LedgerRepository:
    if settings.use_supabase:
        return SupabaseRepository(settings.supabase_url, settings.supabase_key)
    return SQLiteRepository(settings.local_db_path)


repo: LedgerRepository = create_repository()
