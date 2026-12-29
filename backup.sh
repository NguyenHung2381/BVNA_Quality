#!/usr/bin/env bash
# Sao lưu cơ sở dữ liệu (gồm cả tệp minh chứng) vào backup/: sudo bash backup.sh <nhãn> <số bản giữ lại>
# bvna-backup.timer (do setup.sh cài) gọi mỗi đêm, deploy.sh gọi trước khi thay bản mới.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
umask 077
mkdir -p backup
file="backup/$1-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.tam"' EXIT # sao lưu lỗi giữa chừng thì không để lại bản hỏng, cũng không xóa bản cũ
runuser -u postgres -- pg_dump -p "$(sed -n 's/^PGPORT=//p' server/.env | tail -n 1)" -Fc bvna_quality > "$file.tam"
mv "$file.tam" "$file"
ls -t "backup/$1"-*.dump | tail -n +$(($2 + 1)) | xargs -r rm --
echo "Đã sao lưu: $file"
