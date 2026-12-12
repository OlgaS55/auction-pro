"""Приложение «Аукцион PRO» (этап 1 — фундамент)."""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .database import init_db
from .routers import auth, documents, links, lots, reminders, system


@asynccontextmanager
async def lifespan(app: FastAPI):
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    config.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    yield


app = FastAPI(title="Аукцион PRO", version="0.1.0", lifespan=lifespan)

# CORS — только для HTML-страницы запуска, размещённой отдельно (например, file://).
# Разрешены лишь публичные GET-запросы (проверка статуса /api/system/health);
# авторизация по cookie с посторонних страниц не выполняется.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(lots.router)
app.include_router(links.router)
app.include_router(documents.router)
app.include_router(reminders.router)
app.include_router(system.router)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # Контроль ошибок сохранения: клиент всегда получает внятный статус, а не «висит»;
    # стек ошибки пишется в журнал сервера для диагностики.
    logging.exception("Необработанная ошибка на %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Внутренняя ошибка сервера. Данные не сохранены."},
    )


# Статика фронтенда (SPA) — после всех API-маршрутов
app.mount("/", StaticFiles(directory=str(config.FRONTEND_DIR), html=True), name="frontend")
