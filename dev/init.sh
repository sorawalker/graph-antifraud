#!/bin/sh
set -eu
umask 077
mkdir -p dev/local
tmp=$(mktemp -d dev/local/.init.XXXXXX)
trap 'rm -rf "$tmp"' EXIT

create_secret() {
    if [ ! -e "dev/local/$1" ]; then
        if command -v openssl >/dev/null 2>&1; then
            password=$(openssl rand -hex "${3:-24}")
        else
            password=$(node -p "require('node:crypto').randomBytes(${3:-24}).toString('hex')")
        fi
        printf '%s%s\n' "$2" "$password" > "$tmp/$1"
        # Параллельные запуски должны увидеть один полностью записанный файл.
        # Общие папки Docker Desktop могут не поддерживать жёсткие ссылки.
        ln "$tmp/$1" "dev/local/$1" 2>/dev/null || mv -n "$tmp/$1" "dev/local/$1"
    fi
    test -s "dev/local/$1" || { echo "Пустой файл настроек dev/local/$1" >&2; exit 1; }
}
create_secret postgres.env 'POSTGRES_PASSWORD='
create_secret neo4j.env 'NEO4J_AUTH=neo4j/'
create_secret admin.env 'ADMIN_PASSWORD='
create_secret secret.env 'DATA_KEY=' 32
