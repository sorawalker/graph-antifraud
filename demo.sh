#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p dev/local
if ! mkdir dev/local/demo.running 2>/dev/null; then
    echo "Проверьте, не запущена ли уже подготовка стенда (dev/local/demo.running)." >&2
    exit 75
fi
trap 'rmdir dev/local/demo.running' EXIT
trap 'exit 1' HUP INT TERM

# Rootless Docker maps container root to the current host user.
case "$(docker info --format '{{json .SecurityOptions}}')" in
    *rootless*) owner=0:0 ;;
    *) owner="$(id -u):$(id -g)" ;;
esac
docker compose -f compose.init.yaml run --rm --user "$owner" init
docker compose up --build --wait --wait-timeout 240
docker compose run --rm --build --no-deps --user "$owner" demo
echo "http://$(docker compose port frontend 8080)"
