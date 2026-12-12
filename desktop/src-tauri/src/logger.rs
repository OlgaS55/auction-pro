//! Минимальный файловый журнал: logs/app.log (только Rust-ядро; ошибки команд
//! также отображаются пользователю).
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use log::{Level, LevelFilter, Metadata, Record};

struct FileLogger {
    file: Mutex<File>,
}

static LOGGER: std::sync::OnceLock<FileLogger> = std::sync::OnceLock::new();

impl log::Log for FileLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        metadata.level() <= Level::Info
    }

    fn log(&self, record: &Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
        let line = format!("{ts} [{}] {}: {}\n", record.level(), record.target(), record.args());
        if let Ok(mut f) = self.file.lock() {
            let _ = f.write_all(line.as_bytes());
        }
    }

    fn flush(&self) {
        if let Ok(mut f) = self.file.lock() {
            let _ = f.flush();
        }
    }
}

pub fn init(max_level: LevelFilter) -> Result<(), String> {
    let dir = std::env::var("AUCTIONPRO_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            dirs::data_dir().expect("каталог данных недоступен").join("AuctionPRO")
        })
        .join("logs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("app.log"))
        .map_err(|e| e.to_string())?;
    let _ = LOGGER.set(FileLogger { file: Mutex::new(file) });
    log::set_logger(LOGGER.get().expect("logger"))
        .map(|_| log::set_max_level(max_level))
        .map_err(|e| e.to_string())
}
