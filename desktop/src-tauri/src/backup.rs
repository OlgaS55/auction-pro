//! Резервное копирование и восстановление (ТЗ §5, §12).
//! Архив .tar.gz: auctionpro.db (снимок через sqlite backup API — консистентен
//! при активной записи) + files/ (документы, фото, вложения).
use std::fs::{self, File};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde_json::json;

use crate::paths::Paths;

const KEEP_DAILY: usize = 30;
const KEEP_MANUAL: usize = 50;

fn tar_name(kind: &str, ts: &str) -> String {
    format!("auctionpro_{kind}_{ts}.tar.gz")
}

/// Консистентная копия БД в указанный файл (sqlite backup API).
pub fn snapshot_db(db_path: &Path, dest: &Path) -> Result<(), String> {
    let src = Connection::open(db_path).map_err(|e| e.to_string())?;
    let mut dst = Connection::open(dest).map_err(|e| e.to_string())?;
    {
        let backup = rusqlite::backup::Backup::new(&src, &mut dst).map_err(|e| e.to_string())?;
        // FIX: вместо заглушки /* ... */ — реальные аргументы run_to_completion:
        //   pages_per_step = 5, пауза 250 мс, без progress-callback.
        backup
            .run_to_completion(5, Some(std::time::Duration::from_millis(250)), None)
            .map_err(|e| e.to_string())?;
    } // ← backup уничтожается здесь, заимствование снимается
    dst.close().map_err(|(_, e)| e.to_string())?;
    src.close().map_err(|(_, e)| e.to_string())?;
    Ok(())
}

/// Создание резервной копии. kind: "daily" | "manual".
pub fn create_backup(paths: &Paths, kind: &str) -> Result<serde_json::Value, String> {
    let dir = if kind == "daily" {
        &paths.daily_dir
    } else {
        &paths.manual_dir
    };
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let ts = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
    let dest = dir.join(tar_name(kind, &ts));

    // Временный снимок БД рядом с архивом.
    let tmp_db = dir.join(".auctionpro.db.tmp");
    snapshot_db(&paths.db_path, &tmp_db)?;

    let file = File::create(&dest).map_err(|e| e.to_string())?;
    let enc = flate2::write::GzEncoder::new(file, flate2::Compression::default());
    let mut tar = tar::Builder::new(enc);
    tar.append_path_with_name(&tmp_db, "auctionpro.db")
        .map_err(|e| e.to_string())?;
    if paths.files_dir.exists() {
        tar.append_dir_all("files", &paths.files_dir)
            .map_err(|e| e.to_string())?;
    }
    let enc = tar.into_inner().map_err(|e| e.to_string())?;
    enc.finish().map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&tmp_db);

    mark_backup_time(&paths.db_path)?;
    prune(dir, if kind == "daily" { KEEP_DAILY } else { KEEP_MANUAL })?;

    log::info!("Резервная копия создана: {}", dest.display());
    Ok(json!({
        "ok": true,
        "backup": {
            "file": dest.file_name().unwrap().to_string_lossy(),
            "size_bytes": fs::metadata(&dest).map(|m| m.len()).unwrap_or(0),
            "kind": kind,
            "path": dest.to_string_lossy(),
        }
    }))
}

/// Дата последнего успешного резервирования — в app_meta.
fn mark_backup_time(db_path: &Path) -> Result<(), String> {
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    let ts = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES ('last_backup_at', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [&ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Хранение только последних N копий в каталоге.
fn prune(dir: &Path, keep: usize) -> Result<(), String> {
    let mut files: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().map(|e| e == "gz").unwrap_or(false))
        .collect();
    files.sort();
    if files.len() > keep {
        for old in files[..files.len() - keep].iter() {
            let _ = fs::remove_file(old);
        }
    }
    Ok(())
}

/// Ежедневная копия: создаётся при запуске, если сегодня ещё не создавалась.
pub fn ensure_daily_backup(paths: &Paths) -> Result<(), String> {
    let today = chrono::Local::now().format("%Y%m%d").to_string();
    let marker = paths.daily_dir.join(format!(".done_{today}"));
    if marker.exists() {
        return Ok(());
    }
    create_backup(paths, "daily")?;
    fs::write(&marker, b"ok").map_err(|e| e.to_string())?;
    Ok(())
}

/// Список копий (daily + manual) — новые сверху.
pub fn list_backups(paths: &Paths) -> Result<serde_json::Value, String> {
    let mut items = Vec::new();
    for (kind, dir) in [("daily", &paths.daily_dir), ("manual", &paths.manual_dir)] {
        if let Ok(rd) = fs::read_dir(dir) {
            for e in rd.filter_map(|e| e.ok()) {
                let path = e.path();
                if path.extension().map(|x| x == "gz").unwrap_or(false) {
                    let name = path.file_name().unwrap().to_string_lossy().to_string();
                    let created = e
                        .metadata()
                        .ok()
                        .and_then(|m| m.created().ok())
                        .map(|t| {
                            chrono::DateTime::<chrono::Local>::from(t)
                                .format("%Y-%m-%dT%H:%M:%S")
                                .to_string()
                        })
                        .unwrap_or_default();
                    items.push(json!({
                        "file": name,
                        "path": path.to_string_lossy(),
                        "size_bytes": fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
                        "kind": kind,
                        "created_at": created,
                    }));
                }
            }
        }
    }
    items.sort_by_key(|v| v["file"].as_str().map(|s| s.to_string()));
    items.reverse();

    let last = Connection::open(&paths.db_path)
        .and_then(|c| {
            c.query_row(
                "SELECT value FROM app_meta WHERE key = 'last_backup_at'",
                [],
                |r| r.get::<_, String>(0),
            )
        })
        .ok();

    Ok(json!({
        "backups": items,
        "last_backup_at": last,
        "db_path": paths.db_path.to_string_lossy(),
        "files_dir": paths.files_dir.to_string_lossy(),
    }))
}

/// Извлечение БД из архива во временный файл + проверка целостности.
pub fn verify_backup(archive: &Path) -> Result<serde_json::Value, String> {
    let tmp_dir = std::env::temp_dir().join("auctionpro_verify");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let gz = File::open(archive).map_err(|e| e.to_string())?;
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(gz));
    let mut entries = 0usize;
    let mut db_ok = false;
    for entry in tar.entries().map_err(|e| e.to_string())? {
        let mut e = entry.map_err(|e| e.to_string())?;
        entries += 1;
        let name = e.path().map_err(|e| e.to_string())?.to_path_buf();
        if name == Path::new("auctionpro.db") {
            let out = tmp_dir.join("auctionpro.db");
            e.unpack(&out).map_err(|e| e.to_string())?;
            db_ok = crate::db::quick_check(&out)? == "ok";
        }
    }
    let _ = fs::remove_dir_all(&tmp_dir);
    Ok(json!({
        "ok": db_ok && entries > 0,
        "db_check": if db_ok { "ok" } else { "повреждена" },
        "entries": entries,
        "detail": if entries == 0 { "архив пуст или повреждён" } else { "" },
    }))
}

/// Восстановление: проверка → предохранительная копия текущих данных → замена БД и файлов.
/// Возвращает новое соединение с восстановленной БД.
pub fn restore_backup(paths: &Paths, archive: &Path) -> Result<(serde_json::Value, Connection), String> {
    let check = verify_backup(archive)?;
    if !check["ok"].as_bool().unwrap_or(false) {
        return Err(format!(
            "Резервная копия повреждена ({}), восстановление отменено",
            check["db_check"].as_str().unwrap_or("?")
        ));
    }

    // 1. Предохранительная копия текущего состояния.
    let pre_restore_path = if paths.db_path.exists() {
        let ts = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
        let name = format!("auctionpro_manual_pre_restore_{ts}.tar.gz");
        let dest = paths.manual_dir.join(&name);
        let tmp_db = paths.manual_dir.join(".pre_restore.db.tmp");
        snapshot_db(&paths.db_path, &tmp_db)?;
        let file = File::create(&dest).map_err(|e| e.to_string())?;
        let enc = flate2::write::GzEncoder::new(file, flate2::Compression::default());
        let mut tar = tar::Builder::new(enc);
        tar.append_path_with_name(&tmp_db, "auctionpro.db")
            .map_err(|e| e.to_string())?;
        tar.append_dir_all("files", &paths.files_dir)
            .map_err(|e| e.to_string())?;
        // FIX: вернуть enc из tar до finish(), иначе enc уже перемещён (E0382).
        let enc = tar.into_inner().map_err(|e| e.to_string())?;
        enc.finish().map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&tmp_db);
        Some(dest)
    } else {
        None
    };

    // 2. Распаковка во временный каталог.
    let tmp_dir = std::env::temp_dir().join("auctionpro_restore");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let gz = File::open(archive).map_err(|e| e.to_string())?;
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(gz));
    tar.unpack(&tmp_dir).map_err(|e| e.to_string())?;

    let restored_db = tmp_dir.join("auctionpro.db");
    if !restored_db.is_file() {
        return Err("В архиве нет базы данных".into());
    }
    let restored_files = tmp_dir.join("files");

    // 3. Подмена файлов.
    let mut restored_files_count = 0usize;
    if restored_files.exists() {
        let old = paths.files_dir.with_extension("old");
        let _ = fs::remove_dir_all(&old);
        if paths.files_dir.exists() {
            fs::rename(&paths.files_dir, &old).map_err(|e| e.to_string())?;
        }
        fs::rename(&restored_files, &paths.files_dir).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&old);
        restored_files_count = count_files(&paths.files_dir);
    }

    // 4. Подмена БД: старое соединение закрывается вызывающей командой.
    let wal = paths.db_path.with_extension("db-wal");
    let shm = paths.db_path.with_extension("db-shm");
    let _ = fs::remove_file(&wal);
    let _ = fs::remove_file(&shm);
    fs::copy(&restored_db, &paths.db_path).map_err(|e| e.to_string())?;
    let conn = crate::db::open_and_migrate(&paths.db_path)?;
    let _ = fs::remove_dir_all(&tmp_dir);

    Ok((
        json!({
            "ok": true,
            "restored_db": true,
            "restored_files": restored_files_count,
            "pre_restore": pre_restore_path.map(|p| p.to_string_lossy().to_string()),
        }),
        conn,
    ))
}

fn count_files(dir: &Path) -> usize {
    fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| {
                    if e.path().is_dir() {
                        count_files(&e.path())
                    } else {
                        1
                    }
                })
                .sum()
        })
        .unwrap_or(0)
}