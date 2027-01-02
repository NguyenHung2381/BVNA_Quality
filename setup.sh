#!/usr/bin/env bash
# Cài đặt hệ thống trên Ubuntu, chạy trong thư mục mã nguồn: sudo bash setup.sh
# Chạy lại được nhiều lần (cập nhật mã xong chạy lại là dựng bản mới), không xóa dữ liệu, không đổi mật khẩu đã có trong server/.env.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

step() { printf '\n== %s\n' "$*"; }
die() { printf 'LỖI: %s\n' "$*" >&2; exit 1; }
sql() { runuser -u postgres -- psql -p "$port" -v ON_ERROR_STOP=1 -qtAX "$@"; }
env_get() { sed -n "s/^$1=//p" server/.env | tail -n 1; }
env_default() { # chỉ điền khi còn trống
  [ -z "$(env_get "$1")" ] || return 0
  sed -i "/^$1=/d" server/.env
  printf '\n%s=%s\n' "$1" "$2" >> server/.env
}

[ "$(id -u)" = 0 ] || die 'cần quyền quản trị, chạy: sudo bash setup.sh'
[ "$(. /etc/os-release; echo "$ID")" = ubuntu ] || die 'script này chỉ dùng cho Ubuntu'
[ -f compose.yaml ] && [ -f server/schema.sql ] || die 'thiếu compose.yaml hoặc server/schema.sql, hãy chép đủ mã nguồn'
export DEBIAN_FRONTEND=noninteractive

step 'Docker'
if ! command -v docker >/dev/null; then
  apt-get update
  apt-get install -y docker.io docker-buildx docker-compose-v2
fi
docker compose version || die 'máy đã có Docker nhưng thiếu Docker Compose v2, hãy cài thêm rồi chạy lại'
systemctl enable --now docker

step 'PostgreSQL'
new_pg=
if ! command -v pg_lsclusters >/dev/null || [ -z "$(pg_lsclusters -h)" ]; then
  new_pg=1
  apt-get update
  apt-get install -y postgresql-common ca-certificates
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y # kho chính thức, để cùng bản 18 với máy lập trình
  apt-get install -y postgresql-18
fi

step 'Cấu hình server/.env'
[ -f server/.env ] || sed '/^PGPORT=/d' server/.env.example | install -m 600 /dev/stdin server/.env
sed -i 's/\r$//' server/.env # tệp chép từ Windows
env_default PGPORT "$(pg_lsclusters -h | awk '$4 ~ /^online/ { print $3; exit }')"
env_default PGPASSWORD "$(openssl rand -hex 24)"
env_default ADMIN_PASSWORD "$(openssl rand -hex 8)"
chmod 600 server/.env
chown --reference=. server/.env # để chủ thư mục tự chạy được docker compose
port=$(env_get PGPORT)
password=$(env_get PGPASSWORD)
# compose và script hiểu khác nhau các ký tự như $ # ' " nên không nhận
[[ $password =~ ^[A-Za-z0-9._~@%+=:,/-]+$ ]] || die 'PGPASSWORD trong server/.env chỉ dùng chữ không dấu, số và . _ ~ @ % + = : , / -'
cluster=$(pg_lsclusters -h | awk -v p="$port" '$3 == p && $4 ~ /^online/ { print $1 "-" $2 }')
[ -n "$cluster" ] || die "không có PostgreSQL nào đang chạy ở cổng $port (PGPORT trong server/.env), xem: pg_lsclusters"
echo "Dùng PostgreSQL $cluster, cổng $port"

step 'Cơ sở dữ liệu bvna_quality'
[ -n "$(sql -c "select 1 from pg_roles where rolname = 'bvna_quality'")" ] || sql -c 'create role bvna_quality login'
sql <<< "alter role bvna_quality login password '$password'" # qua stdin để mật khẩu không hiện trong ps
[ -n "$(sql -c "select 1 from pg_database where datname = 'bvna_quality'")" ] ||
  sql -c "create database bvna_quality owner bvna_quality encoding 'UTF8' template template0"

step 'Cho container kết nối PostgreSQL'
gateway=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
hba=$(sql -c 'show hba_file')
subnets='172.17.0.0/16 172.18.0.0/15 172.20.0.0/14 172.24.0.0/13' # dải mạng mặc định của Docker
for n in $subnets; do
  rule="host bvna_quality bvna_quality $n scram-sha-256"
  grep -qxF "$rule" "$hba" && continue
  [ -e "$hba.truoc-bvna" ] || cp -p "$hba" "$hba.truoc-bvna"
  printf '\n%s\n' "$rule" >> "$hba"
done
bad=$(sql -c 'select line_number, error from pg_hba_file_rules where error is not null')
[ -z "$bad" ] || die "$hba có dòng sai: $bad"
sql -c 'select pg_reload_conf()' >/dev/null

listen=$(sql -c 'show listen_addresses')
case ",${listen// /}," in
  *,\*,* | *,0.0.0.0,* | *",$gateway,"*) ;;
  *)
    if [ -z "$new_pg" ]; then
      read -rp "Phải khởi động lại PostgreSQL $cluster để nghe thêm $gateway, ứng dụng khác đang dùng sẽ mất kết nối vài giây. Gõ yes để tiếp tục: " ok
      [ "$ok" = yes ] || die 'đã dừng, chưa đổi địa chỉ nghe của PostgreSQL'
    fi
    # địa chỉ này chỉ có khi Docker đã chạy, nên lúc mở máy PostgreSQL phải lên sau Docker
    mkdir -p /etc/systemd/system/postgresql@.service.d
    printf '[Unit]\nAfter=docker.service\n' > /etc/systemd/system/postgresql@.service.d/bvna-docker.conf
    systemctl daemon-reload
    sql -c "alter system set listen_addresses = '${listen:+$listen,}$gateway'"
    systemctl restart "postgresql@$cluster"
    ;;
esac

if command -v ufw >/dev/null && [[ $(LC_ALL=C ufw status) == 'Status: active'* ]]; then
  for n in $subnets; do ufw allow from "$n" to "$gateway" port "$port" proto tcp; done
fi

step 'Dựng và khởi động'
docker compose build
docker compose up -d --wait --wait-timeout 180 || { docker compose logs --tail 40; die 'chưa khởi động được, xem nhật ký ở trên'; }
docker compose exec -T web wget -qO- http://127.0.0.1:8080/api/health

step 'Sao lưu hằng đêm'
cat > /etc/systemd/system/bvna-backup.service <<EOF
[Unit]
Description=Sao lưu cơ sở dữ liệu BVNA Quality

[Service]
Type=oneshot
ExecStart=/bin/bash "$PWD/backup.sh" hang-ngay 14
EOF
cat > /etc/systemd/system/bvna-backup.timer <<EOF
[Timer]
OnCalendar=*-*-* 01:30
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now bvna-backup.timer
systemctl start bvna-backup || die 'sao lưu thử không được, xem: journalctl -u bvna-backup'
ls -t backup/hang-ngay-*.dump | head -n 1

step 'Deploy tự động'
if [ -d .git ]; then
  cat > /etc/systemd/system/bvna-deploy.service <<EOF
[Unit]
Description=Deploy BVNA Quality khi nhánh main có mã mới
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
Environment=HOME=/root
ExecStart=/bin/bash "$PWD/deploy.sh"
EOF
  cat > /etc/systemd/system/bvna-deploy.timer <<EOF
[Timer]
OnCalendar=*:0/5

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now bvna-deploy.timer
  echo 'Đã bật: mỗi 5 phút kiểm tra nhánh main. Nhật ký: journalctl -u bvna-deploy'
else
  echo 'Chưa bật: thư mục này không phải bản git clone, xem mục "Deploy tự động" trong README.md'
fi

cat <<EOF


Xong. Địa chỉ: http://$(hostname -I | awk '{ print $1 }'):$(docker compose port web 8080 | sed 's/.*://')
Đăng nhập: admin, mật khẩu là ADMIN_PASSWORD trong server/.env (chỉ đúng nếu cơ sở dữ liệu lúc đầu còn trống).
Cổng web do Docker mở nên ufw không chặn. Muốn chỉ máy này hoặc proxy trên máy này gọi được:
  ghi FRONTEND_BIND=127.0.0.1:8083 vào .env cạnh compose.yaml rồi chạy lại script.
Sao lưu 01:30 mỗi đêm vào $PWD/backup, giữ 14 bản. Bản này nằm cùng máy: chép thêm sang máy khác để phòng hỏng ổ đĩa.
EOF
