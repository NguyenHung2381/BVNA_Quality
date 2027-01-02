#!/usr/bin/env bash
# Thử deploy.sh với kho git tạm, docker và pg_dump giả: bash deploy.test.sh
set -euo pipefail
src=$(dirname "$(readlink -f "$0")")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cd "$tmp"
export LOG="$tmp/log" PATH="$tmp/bin:$PATH"

printf '#!/bin/bash\nshift 3; exec "$@"\n' > bin/sudo
printf '#!/bin/bash\necho dump\n' > bin/runuser
cat > bin/docker <<'EOF'
#!/bin/bash
echo "$* @$(cat ver)" >> "$LOG"
[[ $* != 'compose build' || $(cat ver) != khong-dung-duoc ]] || exit 1
[[ $* != 'compose up'* || $(cat ver) != khong-chay-duoc ]] || exit 1
EOF
chmod +x bin/*

git init -q -b main dev
cp "$src/deploy.sh" "$src/backup.sh" dev/
printf 'server/.env\nbackup/\n' > dev/.gitignore
push() { echo "$1" > dev/ver; git -C dev add -A; git -C dev -c user.name=t -c user.email=t@t commit -qm "$1"; }
run() { : > "$LOG"; code=0; bash srv/deploy.sh >out 2>&1 || code=$?; }
check() { [ "$2" = "$3" ] || { echo "SAI: $1: cần '$3', được '$2'"; cat out "$LOG"; exit 1; }; }
ups() { grep -c 'compose up' "$LOG" || true; }

push v1
git clone -q dev srv
mkdir srv/server; echo PGPORT=5432 > srv/server/.env

run; check 'không có mã mới' "$code $(ups)" '0 0'
push v2; run; check 'mã mới' "$code $(ups) $(cat srv/ver) $(ls srv/backup | wc -l | tr -d ' ')" '0 1 v2 1'
push khong-dung-duoc; run; check 'dựng lỗi' "$code $(ups)" '1 0'
run; check 'dựng lỗi thì thử lại' "$code $(grep -c 'compose build' "$LOG")" '1 1'
push khong-chay-duoc; run; check 'chạy lỗi thì quay về' "$code $(ups) $(cat srv/ver)" '1 2 v2'
run; check 'không thử lại bản chạy lỗi' "$code $(ups)" '1 0'
push v3; run; check 'bản sửa' "$code $(ups) $(cat srv/ver)" '0 1 v3'
echo sua-tay > srv/ver; push v4; run; check 'không ghi đè sửa tay' "$code $(ups) $(cat srv/ver)" '1 0 sua-tay'
echo OK
