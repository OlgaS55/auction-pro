#!/usr/bin/env bash
# Смоук-тест этапа 1 «Аукцион PRO»:
#   регистрация → карточка лота → 3 дополнительные ссылки → файлы →
#   ПЕРЕЗАПУСК СЕРВЕРА → проверка сохранности → бэкап → восстановление → проверка.
set -u
cd "$(dirname "$0")/.."   # корень проекта

PORT=8777
DATA=/tmp/auction_smoke_data
BASE="http://127.0.0.1:$PORT"
COOKIES=/tmp/auction_smoke_cookies.txt
PASS=0; FAIL=0; R=""

say()  { echo "── $*"; }
ok()   { PASS=$((PASS+1)); echo "  ✓ $*"; }
bad()  { FAIL=$((FAIL+1)); echo "  ✗ $*"; }

check() { # check <описание> <python-выражение над переменной d (последний JSON в $R)>
  if python3 -c "import json,sys; d=json.loads(sys.argv[1]); sys.exit(0 if ($2) else 1)" "$R" 2>/dev/null; then
    ok "$1"
  else
    bad "$1"; echo "    ответ: ${R:0:300}"
  fi
}

rm -rf "$DATA" "$COOKIES"
start_server() {
  (cd backend && AUCTION_DATA_DIR="$DATA" AUCTION_PORT="$PORT" python3 run.py >/tmp/auction_smoke_server.log 2>&1 &)
  for i in $(seq 1 60); do
    curl -sf "$BASE/api/system/health" >/dev/null 2>&1 && return 0
    sleep 0.3
  done
  echo "Сервер не запустился"; tail -30 /tmp/auction_smoke_server.log; exit 1
}
stop_server() { pkill -f "run.py" 2>/dev/null; sleep 1.2; }

trap stop_server EXIT
say "1. Запуск сервера и проверка /api/system/health"
start_server
R=$(curl -sf "$BASE/api/system/health"); check "health ok" "d['ok'] is True"

say "2. Регистрация и сессия"
R=$(curl -sf -c "$COOKIES" -H 'Content-Type: application/json' -d '{"login":"tester","password":"secret12345"}' "$BASE/api/auth/register")
check "регистрация вернула пользователя" "d['user']['login']=='tester'"
R=$(curl -sf -b "$COOKIES" "$BASE/api/auth/me"); check "auth/me работает" "d['user']['id']>0"

say "3. Создание лота — сеяние РОВНО ТРЁХ дополнительных ссылок (§4.8)"
R=$(curl -sf -b "$COOKIES" -H 'Content-Type: application/json' -d '{"title":"Земельный участок 12,4 га, Тверская область"}' "$BASE/api/lots")
LOT_ID=$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['lot']['id'])" "$R")
check "лот создан" "d['lot']['id']>0"
check "статус обработки по умолчанию new" "d['lot']['processing_status']=='new'"
check "созданы 3 дополнительные ссылки" "[l['position'] for l in d['additional_links']]==[1,2,3]"
check "актуальные торги созданы" "d['auctions'][0]['stage']=='primary' and d['auctions'][0]['is_current']==1"

say "4. Автосохранение полей карточки (PATCH)"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"region":"Тверская область","cadastral_number":"69:2700000:12345","area":12.4,"land_category":"земли сельхозназначения"}' "$BASE/api/lots/$LOT_ID/properties")
check "характеристики сохранены" "d['properties']['cadastral_number']=='69:2700000:12345' and d['properties']['area']==12.4"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"market_value":3200000}' "$BASE/api/lots/$LOT_ID/valuation")
check "рыночная стоимость сохранена" "d['valuation']['market_value']==3200000"
AU=$(curl -sf -b "$COOKIES" "$BASE/api/lots/$LOT_ID")
AID=$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['auctions'][0]['id'])" "$AU")
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"start_price":990000,"deadline_date":"2026-01-20"}' "$BASE/api/auctions/$AID")
check "аукцион обновлён" "d['auction']['start_price']==990000"
R=$(curl -sf -b "$COOKIES" -X PUT -H 'Content-Type: application/json' -d '{"body":"Перспективный участок, проверить обременения."}' "$BASE/api/lots/$LOT_ID/notes")
check "примечание сохранено" "d['ok'] is True"

say "5. Три дополнительные ссылки: независимость, очистка, открытие"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"url":"nspd.gov.ru/card/6927000000","title":"Кадастровый план"}' "$BASE/api/lots/$LOT_ID/additional-links/1")
check "ссылка 1 сохранена (URL нормализован)" "d['link']['url']=='https://nspd.gov.ru/card/6927000000'"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"url":"https://www.avito.ru/parcel","title":"Объявление Авито"}' "$BASE/api/lots/$LOT_ID/additional-links/2")
check "ссылка 2 сохранена независимо" "d['link']['url'].endswith('/parcel')"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"url":"https://rosreestr.gov.ru","comment":"выписка ЕГРН"}' "$BASE/api/lots/$LOT_ID/additional-links/3")
check "ссылка 3 сохранена независимо" "d['link']['comment']=='выписка ЕГРН'"
R=$(curl -sf -b "$COOKIES" -X PATCH -H 'Content-Type: application/json' -d '{"clear":true}' "$BASE/api/lots/$LOT_ID/additional-links/2")
check "очистка ссылки 2 не затрагивает остальные" "d['link']['url'] is None"
R=$(curl -sf -b "$COOKIES" "$BASE/api/lots/$LOT_ID")
check "после очистки: 1 и 3 на месте" "d['additional_links'][0]['url'].endswith('00000') and d['additional_links'][2]['url']=='https://rosreestr.gov.ru'"
R=$(curl -sf -b "$COOKIES" -H 'Content-Type: application/json' -d '{"url":"https://example.com/extra"}' "$BASE/api/lots/$LOT_ID/additional-links")
check "добавление ссылки сверх трёх (позиция 4)" "d['link']['position']==4"

say "6. Аналоги и внешние ресурсы"
R=$(curl -sf -b "$COOKIES" -H 'Content-Type: application/json' -d '{"title":"Аналог 8 га","price":2400000,"area":8,"area_unit":"га","listing_url":"https://www.cian.ru/l/1"}' "$BASE/api/lots/$LOT_ID/analogs")
check "аналог добавлен, цена за сотку рассчитана (га→3000)" "d['analog']['price_per_sotka']==3000.0"
R=$(curl -sf -b "$COOKIES" -H 'Content-Type: application/json' -d '{"service_type":"nspd","url":"https://nspd.gov.ru","title":"НСПД"}' "$BASE/api/lots/$LOT_ID/external-links")
check "внешний ресурс добавлен" "d['link']['service_type']=='nspd'"

say "7. Загрузка и скачивание документа"
printf '%s тестовый документ' '%PDF-1.4' > /tmp/auction_test_doc.pdf
R=$(curl -sf -b "$COOKIES" -F "file=@/tmp/auction_test_doc.pdf" -F "category=tender_docs" "$BASE/api/lots/$LOT_ID/documents")
check "документ загружен" "d['document']['original_name']=='auction_test_doc.pdf'"
DOC_ID=$(python3 -c "import json,sys; print(json.loads(sys.argv[1])['document']['id'])" "$R")
curl -sf -b "$COOKIES" -o /tmp/auction_dl.pdf "$BASE/api/documents/$DOC_ID/download"
check "скачивание возвращает исходный файл" "$(python3 -c "print(open('/tmp/auction_dl.pdf','rb').read().startswith(b'%PDF'))")"
BAD=$(curl -s -b "$COOKIES" -F "file=@/tmp/auction_test_doc.pdf;filename=evil.exe" "$BASE/api/lots/$LOT_ID/documents")
BADOK=$(python3 -c "import json,sys; print('не разрешён' in json.loads(sys.argv[1]).get('detail',''))" "$BAD")
check "загрузка .exe отклонена" "'$BADOK'=='True'"

say "8. ПЕРЕЗАПУСК СЕРВЕРА — проверка сохранности данных"
stop_server
start_server
R=$(curl -sf -c "$COOKIES" -H 'Content-Type: application/json' -d '{"login":"tester","password":"secret12345"}' "$BASE/api/auth/login")
check "повторный вход после перезапуска" "d['user']['login']=='tester'"
R=$(curl -sf -b "$COOKIES" "$BASE/api/lots/$LOT_ID")
check "лот сохранился" "d['lot']['title'].startswith('Земельный участок')"
check "характеристики сохранились" "d['properties']['cadastral_number']=='69:2700000:12345'"
check "оценка сохранилась" "d['valuation']['market_value']==3200000"
check "примечание сохранилось" "'обременения' in d['notes']"
check "ссылка 1 сохранилась" "d['additional_links'][0]['url']=='https://nspd.gov.ru/card/6927000000'"
check "ссылка 2 осталась очищенной" "d['additional_links'][1]['url'] is None"
check "ссылка 3 сохранилась с комментарием" "d['additional_links'][2]['comment']=='выписка ЕГРН'"
check "аналоги сохранились" "len(d['analogs'])==1"
check "внешние ссылки сохранились" "len(d['external_links'])==1"
R=$(curl -sf -b "$COOKIES" "$BASE/api/lots/$LOT_ID/documents")
check "документ сохранился" "len(d['documents'])==1"

say "9. Резервное копирование и восстановление"
R=$(curl -sf -b "$COOKIES" -X POST "$BASE/api/system/backup")
check "бэкап создан через API" "d['backup']['size_bytes']>0"
ARCHIVE=$(ls -t "$DATA"/backups/*.tar.gz | head -1)
stop_server
rm -rf "$DATA/uploads" "$DATA/app.db" "$DATA/app.db-wal" "$DATA/app.db-shm"
AUCTION_DATA_DIR="$DATA" python3 - <<PYEOF
import pathlib, sys
sys.path.insert(0, "backend")
from app.services.backup import restore_backup
restore_backup(pathlib.Path("$ARCHIVE"))
PYEOF
start_server
curl -sf -c "$COOKIES" -H 'Content-Type: application/json' -d '{"login":"tester","password":"secret12345"}' "$BASE/api/auth/login" >/dev/null
R=$(curl -sf -b "$COOKIES" "$BASE/api/lots/$LOT_ID")
check "после восстановления: лот на месте" "d['lot']['title'].startswith('Земельный участок')"
check "после восстановления: ссылка 1 на месте" "d['additional_links'][0]['url'].endswith('00000')"
check "после восстановления: документ на месте" "len(d['documents'])==1"

say "10. Архив и защита от случайного удаления (§10, §12)"
R=$(curl -sf -b "$COOKIES" -H 'Content-Type: application/json' -d '{"reason":"not_interesting"}' "$BASE/api/lots/$LOT_ID/archive")
check "лот в архиве" "d['lot']['status']=='archived' and d['archive']['reason']=='not_interesting'"
R=$(curl -sf -b "$COOKIES" "$BASE/api/lots?status=archived")
check "архивный фильтр видит лот" "d['total']==1"
R=$(curl -sf -b "$COOKIES" -X POST "$BASE/api/lots/$LOT_ID/restore")
check "восстановление из архива" "d['lot']['status']=='active'"
DEL=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIES" -X DELETE "$BASE/api/lots/$LOT_ID")
check "удаление без подтверждения отклонено (400)" "'$DEL'=='400'"

echo
echo "═══ ИТОГО: пройдено $PASS, провалено $FAIL ═══"
[ "$FAIL" = "0" ] && echo "SMOKE TEST: PASS" || echo "SMOKE TEST: FAIL"
exit $(( FAIL > 0 ))
