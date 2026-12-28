#!/usr/bin/env bash
# Deploy tự động trên máy chủ: bvna-deploy.timer (do setup.sh cài) gọi mỗi 5 phút, có mã mới trên nhánh main thì dựng và chạy bản mới.
# Dựng lỗi: bản cũ vẫn chạy, lần sau thử lại. Chạy lên lỗi: quay về bản cũ, chờ commit khác.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

good=.git/bvna-deployed # commit đang chạy
bad=.git/bvna-failed    # commit đã chạy lỗi, không thử lại

die() { printf 'LỖI: %s\n' "$*" >&2; exit 1; }
repo() { sudo -H -u "#$(stat -c %u .)" git "$@"; } # bằng chủ thư mục, để họ vẫn dùng git được ở đây
up() { docker compose up -d --wait --wait-timeout 180 "$@"; }

backup() { # schema.sql chạy ngay khi API khởi động, nên sao lưu trước
  umask 077
  mkdir -p backup
  runuser -u postgres -- pg_dump -p "$(sed -n 's/^PGPORT=//p' server/.env | tail -n 1)" -Fc bvna_quality > "backup/truoc-deploy-${new:0:12}.dump"
  ls -t backup/truoc-deploy-*.dump | tail -n +6 | xargs -r rm -- # giữ 5 bản gần nhất
}

main() { # trong hàm để bash đọc hết tệp trước khi git thay chính tệp này
  [ -f "$good" ] || repo rev-parse HEAD > "$good"
  repo fetch -q origin main
  new=$(repo rev-parse FETCH_HEAD)
  old=$(cat "$good")
  [ "$new" != "$old" ] || return 0
  [ ! -f "$bad" ] || [ "$new" != "$(cat "$bad")" ] || die "bản ${new:0:7} chạy lỗi nên không deploy, đẩy bản sửa lên main"
  [ -z "$(repo status --porcelain --untracked-files=no)" ] || die 'mã nguồn trên máy chủ bị sửa tay nên không ghi đè, xem: git status'

  echo "Deploy ${old:0:7} -> ${new:0:7}"
  repo reset -q --hard "$new"
  docker compose build
  backup
  if ! up; then
    docker compose logs --tail 40 || true
    echo "$new" > "$bad"
    repo reset -q --hard "$old"
    up --build || die "bản ${new:0:7} lỗi, quay về ${old:0:7} cũng lỗi, cần xử lý tay"
    die "bản ${new:0:7} lỗi, đã quay về ${old:0:7}"
  fi
  echo "$new" > "$good"
  docker image prune -f --filter label=com.docker.compose.project=bvna-quality >/dev/null # chỉ image cũ của hệ thống này
  echo "Đang chạy ${new:0:7}"
}
main
exit
