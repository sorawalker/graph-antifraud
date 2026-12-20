#!/bin/sh
set -eu
script=$(pwd)/dev/init.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
sh "$script" &
first=$!
sh "$script"
wait "$first"
test -s dev/local/postgres.env
test -s dev/local/neo4j.env
test "$(stat -c %a dev/local 2>/dev/null || stat -f %Lp dev/local)" = 700
grep -Eq '^POSTGRES_PASSWORD=[a-f0-9]{48}$' dev/local/postgres.env
grep -Eq '^NEO4J_AUTH=neo4j/[a-f0-9]{48}$' dev/local/neo4j.env
cp -R dev/local original
sh "$script"
diff -r original dev/local
grep -Eq "^DATA_KEY=[a-f0-9]{64}$" dev/local/secret.env
grep -Eq "^ADMIN_PASSWORD=[a-f0-9]{48}$" dev/local/admin.env

mkdir no-links
printf '%s\n' '#!/bin/sh' 'exit 1' > no-links/ln
chmod +x no-links/ln
cd no-links
PATH="$PWD:$PATH" sh "$script"
test -s dev/local/secret.env
cp -R dev/local original
PATH="$PWD:$PATH" sh "$script"
diff -r original dev/local
