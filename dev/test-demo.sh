#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp demo.sh "$tmp/"
cd "$tmp"
cat >docker <<'STUB'
#!/bin/sh
set -eu
test -d dev/local/demo.running
if [ "$1" = info ]; then echo "${SECURITY:-}"; exit; fi
echo "$*" >> calls
if [ "${FAIL:-}" = "$2" ]; then exit 13; fi
if [ "$2" = port ]; then echo 127.0.0.1:5311; fi
STUB
chmod +x docker
export PATH="$tmp:$PATH"

mkdir -p dev/local/demo.running
code=0
sh demo.sh 2>/dev/null || code=$?
test "$code" = 75
test ! -e calls
rmdir dev/local/demo.running

code=0
FAIL=up sh demo.sh || code=$?
test "$code" = 13
test ! -d dev/local/demo.running
test "$(wc -l <calls | tr -d ' ')" = 2
grep -q -- "--user $(id -u):$(id -g) init" calls

rm calls
SECURITY=name=rootless sh demo.sh >result
grep -qx 'http://127.0.0.1:5311' result
test ! -d dev/local/demo.running
test "$(grep -c -- '--user 0:0' calls)" = 2
test "$(wc -l <calls | tr -d ' ')" = 4
