from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import repo
from app.routers import appointments, auth, chat, clinical, drive, emergency, health, hospitals, ledger, resonance, reviews


@asynccontextmanager
async def lifespan(app: FastAPI):
    await repo.initialize()
    yield


app = FastAPI(
    title="Prana AI API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(hospitals.router)
app.include_router(resonance.router)
app.include_router(appointments.router)
app.include_router(chat.router)
app.include_router(clinical.router)
app.include_router(ledger.router)
app.include_router(emergency.router)
app.include_router(drive.router)
app.include_router(reviews.router)
