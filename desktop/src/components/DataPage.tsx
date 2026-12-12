// Данные и резервные копии: ручное копирование, список, проверка целостности,
// восстановление, дата последнего успешного резервирования (ТЗ §5, §12).
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { BackupInfo, SystemInfo } from "../types";

export default function DataPage() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const [i, b] = await Promise.all([api.systemInfo(), api.backupsList()]);
    setInfo(i);
    setBackups(b.backups);
    setLastBackupAt(b.last_backup_at);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const createBackup = async (kind: string) => {
    setBusy("create");
    setMessage("");
    try {
      const r = await api.backupCreate(kind);
      setMessage(`Резервная копия создана: ${r.backup.file}`);
      await load();
    } catch (e) {
      setMessage("Ошибка: " + String(e).replace(/^.*?: /, ""));
    } finally {
      setBusy("");
    }
  };

  const verify = async (b: BackupInfo) => {
    setBusy(b.file);
    setMessage("");
    try {
      const r = await api.backupVerify(b.path);
      setMessage(
        r.ok
          ? `✓ Копия ${b.file} целостна (БД: ${r.db_check}, записей в архиве: ${r.entries})`
          : `✗ Копия ${b.file} повреждена: ${r.detail}`,
      );
    } catch (e) {
      setMessage("Ошибка: " + String(e).replace(/^.*?: /, ""));
    } finally {
      setBusy("");
    }
  };

  const restore = async (b: BackupInfo) => {
    if (
      !confirm(
        `Восстановить данные из «${b.file}»?\nТекущие данные будут заменены. Предварительно автоматически создаётся резервная копия текущего состояния. После восстановления перезапустите приложение.`,
      )
    )
      return;
    setBusy(b.file);
    setMessage("");
    try {
      const r = await api.backupRestore(b.path);
      await load();
      setMessage(
        `Восстановлено: БД — ${r.restored_db ? "ок" : "нет"}, файлов — ${r.restored_files}. ` +
          (r.pre_restore ? `Копия данных до восстановления: ${r.pre_restore}. ` : "") +
          "Рекомендуется перезапустить приложение.",
      );
    } catch (e) {
      setMessage("Ошибка: " + String(e).replace(/^.*?: /, ""));
    } finally {
      setBusy("");
    }
  };

  const kb = (n: number) => (n / 1024).toFixed(0) + " КБ";

  return (
    <>
      <div className="panel">
        <h2>Хранилище данных</h2>
        {info ? (
          <>
            <div className="meta">
              <span>Каталог данных: {info.data_dir}</span>
            </div>
            <div className="meta">
              <span>База данных: {info.db_path} ({kb(info.db_size_bytes)})</span>
              <span>Лотов: {info.lots_count}</span>
              <span>Версия: {info.version}</span>
            </div>
            <div className="row-actions" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => api.openPath(info.data_dir)}>
                Открыть папку данных
              </button>
              <button className="btn" onClick={() => api.openPath(info.backups_dir)}>
                Папка резервных копий
              </button>
              <button className="btn" onClick={() => api.openPath(info.exports_dir)}>
                Папка экспорта
              </button>
            </div>
          </>
        ) : (
          <div className="empty">Загрузка…</div>
        )}
      </div>

      <div className="panel">
        <h2>Резервное копирование</h2>
        <div className="meta">
          <span>
            Последнее успешное резервирование:{" "}
            {lastBackupAt ? <b>{lastBackupAt.slice(0, 16).replace("T", " ")}</b> : "ещё не выполнялось"}
          </span>
        </div>
        <div className="hint">
          Ежедневная копия создаётся автоматически при запуске приложения (хранятся последние 30). Копия содержит
          базу данных и все прикреплённые файлы. Активная база не размещается в папках облачной синхронизации —
          для облачного хранения скопируйте архив из backups/ вручную.
        </div>
        <div className="row-actions" style={{ marginTop: 10 }}>
          <button className="btn primary" disabled={busy === "create"} onClick={() => createBackup("manual")}>
            {busy === "create" ? "Создание…" : "Создать копию сейчас"}
          </button>
        </div>
        {message && (
          <div className="hint" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>
            {message}
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Существующие копии</h2>
        {backups.length ? (
          backups.map((b) => (
            <div className="doc-row" key={b.file}>
              <span className="name">{b.file}</span>
              <span className="status-chip">{b.kind === "daily" ? "Ежедневная" : "Ручная"}</span>
              <span className="hint">
                {kb(b.size_bytes)} · {b.created_at.slice(0, 16).replace("T", " ")}
              </span>
              <button className="btn small" disabled={busy === b.file} onClick={() => verify(b)}>
                Проверить
              </button>
              <button className="btn small danger" disabled={busy === b.file} onClick={() => restore(b)}>
                Восстановить
              </button>
            </div>
          ))
        ) : (
          <div className="empty">Копий пока нет</div>
        )}
      </div>

      <div className="panel">
        <h2>Перенос на другой компьютер</h2>
        <div className="hint">
          1. Создайте резервную копию кнопкой выше (или возьмите свежую из backups/).
          {"\n"}2. Установите приложение на новый компьютер.
          {"\n"}3. Откройте «Папку данных» и замените содержимое database/ и files/ данными из архива копии,
          либо воспользуйтесь кнопкой «Восстановить», положив архив в папку backups/ вручную.
        </div>
      </div>
    </>
  );
}
