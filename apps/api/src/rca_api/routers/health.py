from fastapi import APIRouter
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from rca_api.config import get_settings
from rca_api.dependencies import get_supabase_client

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check():
    return {"status": "ok", "service": "rca-api"}


def _check_database() -> None:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_key:
        raise RuntimeError("Supabase não configurado")
    get_supabase_client().table("configuracoes").select("chave").limit(1).execute()


@router.get("/health/ready")
async def readiness_check():
    try:
        await run_in_threadpool(_check_database)
    except Exception:
        return JSONResponse(
            status_code=503,
            content={"status": "error", "service": "rca-api"},
        )
    return {"status": "ok", "service": "rca-api"}
