# Сборка и запуск desktop-версии «Аукцион PRO»

## Требования

- **Windows 10/11** (WebView2 входит в состав системы), macOS/Linux — тоже поддерживаются Tauri.
- Node.js ≥ 18 (фронтенд), Rust stable + MSVC Build Tools (ядро).
- Для Windows-сборки дополнительно: WiX (MSI) или NSIS — Tauri CLI предложит установку автоматически.

## Разработка (запуск с горячей перезагрузкой)

```bash
cd desktop
npm install
npm run tauri dev
```

Первый запуск создаст каталоги данных (`%APPDATA%\AuctionPRO` на Windows,
`~/.local/share/AuctionPRO` на Linux) и применит миграции БД. Приложение предложит
создать локальный профиль (логин; пароль по желанию).

> Каталог данных можно переопределить переменной `AUCTIONPRO_HOME` (удобно для
> тестов и для запуска с переносимой папкой).

## Сборка установщика Windows локально

```bash
cd desktop
npm install
npm run tauri build
```

Результат: `desktop/src-tauri/target/release/bundle/`
- `nsis/AuctionPRO_0.2.0_x64-setup.exe` — установщик NSIS;
- `msi/AuctionPRO_0.2.0_x64_ru-RU.msi` — MSI-пакет.

## Сборка в облаке (без локального Rust)

В репозитории есть workflow `.github/workflows/build-windows.yml`: запускается вручную
(Actions → Build Windows → Run workflow) или по тегу `v*`. Он собирает оба установщика
на GitHub-раннере `windows-latest` и публикует их в Release. Это рекомендуемый способ,
если на рабочем компьютере нельзя ставить Rust.

## Что проверено

- Фронтенд: `tsc --noEmit` + `vite build` — без ошибок (TypeScript strict).
- Миграция данных: скрипт `scripts/migrate_stage1_to_desktop.py` проверен на тестовом
  наборе (БД + файлы двух категорий), результат — quick_check ok.
- SQL миграций 001/002 применён к тестовой БД без ошибок.
- Rust-код написан под Tauri 2 / rusqlite 0.32 (bundled); компиляция выполняется на
  машине сборки (Windows/CI) — в песочнице разработки Rust-тулчейн отсутствует.

## Установка на другой компьютер

1. Возьмите установщик из Release (или папки bundle).
2. Установите, запустите, создайте профиль.
3. Перенесите данные из резервной копии — см. [BACKUP-TRANSFER.md](BACKUP-TRANSFER.md).
