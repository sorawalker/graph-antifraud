# Аварийное восстановление

Из резервной копии восстанавливаются снимок таблиц PostgreSQL, зашифрованные
исходники и граф Neo4j. Состояние соответствует времени выбранной копии.
Сессии, временные файлы и состояние Kafka в копию не входят. После переключения
пользователям потребуется войти заново.

Для восстановления подготовьте исходное зашифрованное хранилище приложения
`/data` с каталогами `backups` и `sources`, а также исходный
`dev/local/secret.env` с тем же `DATA_KEY`, которым шифровались архивы.
`/data` приложения соответствует тому Compose `vault`. У Neo4j свой том, в
котором путь внутри контейнера тоже называется `/data`. Используйте исходный том
приложения в режиме только для чтения или его копию. Сохраняйте имена архивов:
путь `backups/<id>.backup` проверяется при расшифровке.
Если сохранился только каталог `backups`, поместите его копию в отдельный
закрытый каталог и создайте там пустой `sources`. Содержимое исходников уже
включено в архивы.

## Выберите точку восстановления

Команды выполняются из корня репозитория от обычного пользователя в отдельной
сессии Bash. Пример предполагает, что исходный том доступен на хосте по
пути `/data`, а текущая учётная запись может его читать. Если том смонтирован в
другой каталог, измените `SOURCE`. Загружайте только доверенные env-файлы
установки.

```bash
set -euo pipefail
umask 077
set -a
. ./dev/local/secret.env
. ./dev/local/postgres.env
. ./dev/local/neo4j.env
set +a

SOURCE=/data
go -C backend run ./cmd/recover -source "$SOURCE" -list
```

Если том сохранился только в исходном проекте Docker Compose, список можно
получить через `docker compose run --rm --no-deps api recover -source /data -list`
из этого проекта. Чтобы экспортировать зашифрованные файлы в закрытый каталог
хоста для дальнейших команд, выполните в исходном проекте:

```bash
SOURCE=$(mktemp -d "$PWD/dev/local/recovery-source.XXXXXX")
docker compose run --rm --no-deps -T api tar -C /data -cf - backups sources |
  tar --no-same-owner -xf - -C "$SOURCE"
```

Список читается из файлов и доступен после потери обеих баз. Выберите `id` по
`created_at`. Полная копия имеет `kind: "full"`, инкрементальная —
`kind: "incremental"` и поле `parent` с ID предыдущей копии. Для неё требуется
вся цепочка до полной копии. Если в списке есть запись с полем `error` или
отсутствует нужный предок, выберите более раннюю точку с доступной цепочкой.
Проверка цепочки выполняется также при восстановлении.

## Подготовьте пустые базы и восстановите данные

Новый Compose-проект создаёт отдельные тома PostgreSQL и Neo4j. Используйте
заведомо свободные порты и подсеть. Переменные ниже переопределяют стандартные
значения, чтобы оставить исходный проект доступным. До окончания проверки
держите API и worker нового проекта выключенными. Выполняйте одно
восстановление на одну целевую Neo4j одновременно.

```bash
PROJECT="graph-antifraud-recovery-$(date +%s)-$$"
WORK=$(mktemp -d "$PWD/dev/local/recovery.XXXXXX")
TARGET="$WORK/data"
printf '%s\n' "$PROJECT" > "$WORK/project"
export DEV_SUBNET=10.222.208.0/28
export POSTGRES_PORT=55435 NEO4J_PORT=7688 NEO4J_HTTP_PORT=7475

docker compose -p "$PROJECT" up --wait --wait-timeout 180 postgres graph

export DATABASE_URL="postgres://antifraud@$(docker compose -p "$PROJECT" port postgres 5432)/antifraud?sslmode=disable"
export NEO4J_URI="bolt://$(docker compose -p "$PROJECT" port graph 7687)"

read -r -p 'ID выбранной копии: ' BACKUP_ID
go -C backend run ./cmd/recover -source "$SOURCE" -target "$TARGET" -id "$BACKUP_ID" > "$WORK/report.json"
cat "$WORK/report.json"
```

Оставьте `$TARGET` несуществующим до запуска CLI. В отчёте `versions`,
`transfers`, `alerts`, `nodes`, `edges` и `rows` показывают результаты сверки
исходников, графа и таблиц со снимком.

При ошибке или прерывании сохраните сообщение, каталог попытки и оба целевых
тома. После аварийного завершения в Neo4j может остаться резервирование,
а результат `COMMIT` PostgreSQL может потребовать отдельной проверки. Оставьте
API и worker этой попытки выключенными. Для повтора выполните шаг подготовки
ещё раз с новым именем Compose-проекта, двумя новыми пустыми базами и новым
каталогом. Если предыдущая среда ещё работает, выберите свободные порты и
другую подсеть. Исходный том и его ключ используйте повторно.

## Переключите приложение

После успешной сверки подключите восстановленный каталог как `DATA_DIR=/data`
в API. API и worker должны обращаться к PostgreSQL, Neo4j и Kafka нового
проекта. При запуске того же Compose-проекта адреса сервисов уже заданы в
`compose.yaml`. Для монтирования каталога создайте локальный файл переопределения:

```bash
export RECOVERY_DATA_DIR="$TARGET"
export RECOVERY_UID="$(id -u)" RECOVERY_GID="$(id -g)"
cat > "$WORK/compose.recovery.yaml" <<'YAML'
services:
  api:
    user: "${RECOVERY_UID}:${RECOVERY_GID}"
    volumes:
      - "${RECOVERY_DATA_DIR}:/data"
YAML

export FRONTEND_PORT=5321 API_PORT=5320 KAFKA_PORT=29093
docker compose -p "$PROJECT" -f compose.yaml -f "$WORK/compose.recovery.yaml" \
  up --build --wait --wait-timeout 180 frontend api worker postgres graph kafka
```

Проверьте вход, доступность исторических запусков и данных анализа через
[приложение на порту 5321](http://127.0.0.1:5321). При следующих
запусках используйте тот же файл `compose.recovery.yaml`, чтобы API продолжил
работать с восстановленным каталогом. Сохраните исходные архивы и исходный
ключ отдельно. Целевое хранилище содержит восстановленные исходники, а его
история резервных копий начинается с новой полной копии.
