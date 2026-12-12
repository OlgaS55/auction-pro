//! Каталоги данных приложения (ТЗ §3).
//! Пути определяются средой: %APPDATA%/AuctionPRO на Windows,
//! ~/.local/share/AuctionPRO на Linux, ~/Library/Application Support на macOS.
//! Переопределяется переменной окружения AUCTIONPRO_HOME (для тестов и переноса).
use std::fs;
use std::path::PathBuf;

use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct Paths {
    pub root: PathBuf,
    pub db_path: PathBuf,
    pub files_dir: PathBuf,
    pub documents_dir: PathBuf,
    pub photos_dir: PathBuf,
    pub attachments_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub daily_dir: PathBuf,
    pub manual_dir: PathBuf,
    pub exports_dir: PathBuf,
    pub logs_dir: PathBuf,
}

impl Paths {
    pub fn init() -> Result<Paths, String> {
        let root = match std::env::var("AUCTIONPRO_HOME") {
            Ok(v) if !v.trim().is_empty() => PathBuf::from(v.trim()),
            _ => dirs::data_dir()
                .ok_or("не удалось определить каталог данных пользователя")?
                .join("AuctionPRO"),
        };

        let db_path = root.join("database").join("auctionpro.db");
        let files_dir = root.join("files");
        let documents_dir = files_dir.join("documents");
        let photos_dir = files_dir.join("photos");
        let attachments_dir = files_dir.join("attachments");
        let backups_dir = root.join("backups");
        let daily_dir = backups_dir.join("daily");
        let manual_dir = backups_dir.join("manual");
        let exports_dir = root.join("exports");
        let logs_dir = root.join("logs");

        for dir in [
            &root,
            db_path.parent().unwrap(),
            &files_dir,
            &documents_dir,
            &photos_dir,
            &attachments_dir,
            &backups_dir,
            &daily_dir,
            &manual_dir,
            &exports_dir,
            &logs_dir,
        ] {
            fs::create_dir_all(dir).map_err(|e| format!("не удалось создать каталог {:?}: {e}", dir))?;
        }

        Ok(Paths {
            root,
            db_path,
            files_dir,
            documents_dir,
            photos_dir,
            attachments_dir,
            backups_dir,
            daily_dir,
            manual_dir,
            exports_dir,
            logs_dir,
        })
    }
}
