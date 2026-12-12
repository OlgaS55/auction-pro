"""Документы и фотографии лота (§4.10): загрузка, список, скачивание, мягкое удаление.
Файлы хранятся на диске в data/uploads/<lot_id>/, метаданные — в таблице documents."""
import hashlib
import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .. import config
from ..deps import get_current_user, get_lot_checked
from ..database import get_db

router = APIRouter(prefix="/api", tags=["documents"])

SAFE_NAME_RE = re.compile(r"[^\w.\- ]+", re.UNICODE)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


@router.post("/lots/{lot_id}/documents")
async def upload_document(
    lot_id: int,
    file: UploadFile = File(...),
    category: str = Form(default="other"),
    user=Depends(get_current_user),
    db=Depends(get_db),
):
    get_lot_checked(db, lot_id, user["id"])
    if category not in config.LOT_CATEGORIES:
        raise HTTPException(status_code=400, detail="Недопустимая категория документа")

    original_name = Path(file.filename or "file").name
    ext = original_name.rsplit(".", 1)[-1].lower() if "." in original_name else ""
    if ext not in config.ALLOWED_UPLOAD_EXT:
        raise HTTPException(
            status_code=400,
            detail=f"Формат .{ext} не разрешён. Разрешены: "
                   + ", ".join(sorted(config.ALLOWED_UPLOAD_EXT)),
        )

    max_bytes = config.MAX_UPLOAD_MB * 1024 * 1024
    sha = hashlib.sha256()
    size = 0
    chunks = []
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        size += len(chunk)
        if size > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Файл больше {config.MAX_UPLOAD_MB} МБ",
            )
        sha.update(chunk)
        chunks.append(chunk)
    if size == 0:
        raise HTTPException(status_code=400, detail="Пустой файл")

    lot_dir = config.UPLOAD_DIR / str(lot_id)
    lot_dir.mkdir(parents=True, exist_ok=True)
    safe_name = SAFE_NAME_RE.sub("_", original_name)[:100] or f"file.{ext}"
    stored_name = f"{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}_{safe_name}"
    stored_rel = f"{lot_id}/{stored_name}"
    target = config.UPLOAD_DIR / stored_rel
    target.write_bytes(b"".join(chunks))

    cur = db.execute(
        "INSERT INTO documents (lot_id, category, original_name, stored_path,"
        " mime_type, size_bytes, sha256, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (lot_id, category, original_name, stored_rel, file.content_type,
         size, sha.hexdigest(), now_iso()),
    )
    doc = db.execute("SELECT * FROM documents WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {
        "document": {
            "id": doc["id"], "lot_id": doc["lot_id"], "category": doc["category"],
            "original_name": doc["original_name"], "mime_type": doc["mime_type"],
            "size_bytes": doc["size_bytes"], "sha256": doc["sha256"],
            "uploaded_at": doc["uploaded_at"],
        }
    }


@router.get("/lots/{lot_id}/documents")
def list_documents(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    rows = db.execute(
        "SELECT id, lot_id, category, original_name, mime_type, size_bytes, sha256,"
        " uploaded_at FROM documents WHERE lot_id = ? AND is_deleted = 0"
        " ORDER BY uploaded_at DESC, id DESC", (lot_id,),
    ).fetchall()
    return {"documents": [dict(r) for r in rows]}


@router.get("/documents/{doc_id}/download")
def download_document(doc_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    doc = db.execute(
        "SELECT d.* FROM documents d JOIN lots l ON l.id = d.lot_id"
        " WHERE d.id = ? AND l.user_id = ? AND d.is_deleted = 0",
        (doc_id, user["id"]),
    ).fetchone()
    if doc is None:
        raise HTTPException(status_code=404, detail="Документ не найден")
    path = config.UPLOAD_DIR / doc["stored_path"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Файл отсутствует на диске")
    # application/octet-stream + attachment: файл не исполняется в браузере
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename=doc["original_name"],
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.delete("/documents/{doc_id}")
def delete_document(doc_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    doc = db.execute(
        "SELECT d.* FROM documents d JOIN lots l ON l.id = d.lot_id"
        " WHERE d.id = ? AND l.user_id = ? AND d.is_deleted = 0",
        (doc_id, user["id"]),
    ).fetchone()
    if doc is None:
        raise HTTPException(status_code=404, detail="Документ не найден")
    db.execute(
        "UPDATE documents SET is_deleted = 1, deleted_at = ? WHERE id = ?",
        (now_iso(), doc_id),
    )
    return {"ok": True}
