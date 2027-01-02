# Quản lý triển khai TCCS 01:2026/BYT – Tiêu chuẩn chất lượng nâng cao đối với bệnh viện

Ứng dụng web (React + Vite) giúp Phòng Quản lý chất lượng và các khoa, phòng triển khai Kế hoạch áp dụng TCCS 01:2026/BYT.

## Cài đặt

Hai image Docker riêng, dùng PostgreSQL cài trực tiếp trên máy:

- `bvna-quality-web` (`frontend/Dockerfile`, `frontend/nginx.conf`): giao diện, chạy bằng nginx ở cổng 8083, chuyển `/api` sang API.
- `bvna-quality-api` (`server/Dockerfile`): API (Node.js, Express) ở `127.0.0.1:3002`, máy khác không gọi thẳng được.

Cổng xếp cạnh RMS để chạy chung máy. Máy chủ còn dùng `8080` (đánh giá nhân lực), `8081` (HRM), `8086`, `8087`, `8088` (ĐGVS):

| | RMS | Hệ thống này | Đổi trong `.env` cạnh `compose.yaml` |
|---|---|---|---|
| Web | `8082` | `8083` | `FRONTEND_BIND` |
| API (chỉ máy này) | `127.0.0.1:3001` | `127.0.0.1:3002` | `BACKEND_BIND` |
| Giao diện khi lập trình | `5173` | `5175` (`5174` các dự án khác đã dùng) | |
| PostgreSQL | `5432` | `5432`, cơ sở dữ liệu `bvna_quality` | |

Quy tắc trong `frontend/src/lib`, `frontend/src/data` dùng cho cả hai, nên sửa ở đó thì dựng lại cả hai image.

1. Tạo cơ sở dữ liệu, một lần. Lệnh đầu hỏi mật khẩu mới cho `bvna_quality` rồi mật khẩu của `postgres`:

```powershell
& "D:\PostgreSQL\18\bin\createuser.exe" -U postgres -P bvna_quality
& "D:\PostgreSQL\18\bin\createdb.exe" -U postgres -O bvna_quality -E UTF8 -T template0 bvna_quality
```

2. Chép `server/.env.example` thành `server/.env`, điền `PGPASSWORD` và `ADMIN_PASSWORD`.
3. Khởi động (chạy lại lệnh này mỗi khi cập nhật mã):

```powershell
docker compose up -d --build
```

Chỉ cập nhật một bên: thêm `web` hoặc `api` vào cuối lệnh.

Mở http://localhost:8083, đăng nhập bằng `admin`. Lần chạy đầu tự tạo bảng, nạp đơn vị và nhân sự mặc định. Cấp tài khoản cho người khác ở **Tài khoản**, nút **Cấp tài khoản** cạnh từng người: chọn vai trò, quyền. Nút **Cấp tài khoản trưởng đơn vị** cấp một lần cho mọi trưởng đơn vị chưa có tài khoản, tải được danh sách Excel để phát.

Tên đăng nhập gợi ý là tên + chữ cái đầu của họ, đệm (Nguyễn Văn An → `annv`), trùng thì thêm số: `annv2`. Mật khẩu tạm là chính tên đăng nhập; lần đăng nhập đầu, và sau khi quản trị đặt lại, phải đổi mới dùng được. Ai biết quy tắc cũng đoán được mật khẩu tạm, nên chỉ cấp khi người đó sắp đăng nhập.

Nhập danh sách người dùng từ tệp Excel có các cột Mã nhân viên, Họ và tên, Tên đăng nhập, Email, Khoa/Phòng, Vai trò. Mọi người vào là Thành viên, chưa có tài khoản; chạy lại thì bỏ qua người đã nhập. Tên khoa khác danh mục khai ở `ALIAS` trong `server/import-people.js`. Sao lưu cơ sở dữ liệu trước khi chạy:

```bash
docker compose exec -T api node import-people.js /dev/stdin < danh-sach-nguoi-dung.xlsx
```

Máy khác trong mạng mở `http://<IP máy này>:8083`. Muốn chỉ máy này mở được, tạo tệp `.env` cạnh `compose.yaml`, ghi `FRONTEND_BIND=127.0.0.1:8083`.

### Bắt đầu chạy thật

1. Vào **Hệ thống → Xóa dữ liệu chạy thử**: bỏ kết quả chấm, minh chứng, hồ sơ, công việc, văn bản, số liệu, báo cáo, nhật ký; giữ nhân sự, tài khoản, đơn vị, phân công, bộ tiêu chí, kỳ đánh giá, lộ trình. Trình duyệt tải bản sao lưu về trước khi xóa. Kỳ tạo để thử thì xóa riêng ở Kỳ đánh giá. Mục này ẩn khi đã có kỳ được chốt.
2. Ở **Tài khoản**, đặt vai trò và cấp tài khoản cho ít nhất một người Ban Giám đốc (mặc định chỉ vai trò này phê duyệt được hồ sơ), hai người Phòng QLCL (người làm không tự thẩm định), rồi trưởng các đơn vị.
3. Kiểm tra sao lưu hằng đêm đang chạy (mục dưới).

Người nghỉ việc: bấm **Thu hồi tài khoản**, người đó bị đăng xuất ngay, tên trong lịch sử giữ nguyên. Người đã có thao tác thì không xóa được.

### Sao lưu, khôi phục

`setup.sh` cài lịch `bvna-backup.timer`: 01:30 mỗi đêm sao lưu cơ sở dữ liệu (gồm cả tệp minh chứng) vào `backup/hang-ngay-*.dump`, giữ 14 bản. Máy chủ đã cài từ trước thì chạy lại `sudo bash setup.sh` một lần để có lịch này. Bản sao lưu nằm cùng máy, nên chép thêm sang máy khác.

```bash
sudo systemctl start bvna-backup   # sao lưu ngay
journalctl -u bvna-backup -n 20    # nhật ký
```

Khôi phục **thay thế** toàn bộ dữ liệu đang có (đổi tên tệp và cổng PostgreSQL cho đúng):

```bash
docker compose stop api
sudo sh -c 'runuser -u postgres -- pg_restore -p 5432 -d bvna_quality --clean --if-exists --single-transaction < backup/hang-ngay-20270101-013000.dump'
docker compose start api
```

Trên Windows không có lịch này, tự đặt `pg_dump -Fc bvna_quality` bằng Task Scheduler.

### Cài một lệnh trên Ubuntu

Chép mã nguồn lên máy (không chép `node_modules`, `backup`, `server/.env` của máy lập trình), rồi trong thư mục đó chạy:

```bash
sudo bash setup.sh
```

`setup.sh` cài Docker và PostgreSQL 18 nếu máy chưa có, tạo cơ sở dữ liệu và `server/.env` (mật khẩu sinh ngẫu nhiên), cho container kết nối PostgreSQL, dựng và khởi động. Đăng nhập bằng `admin`, mật khẩu là `ADMIN_PASSWORD` trong `server/.env`. Chạy lại được nhiều lần; dữ liệu và mật khẩu giữ nguyên. Máy đã có PostgreSQL thì dùng luôn bản đó, và hỏi trước nếu phải khởi động lại nó.

Script đặt luôn lịch sao lưu hằng đêm, nhưng không đặt HTTPS và tường lửa cho cổng 8083. Máy chung với RMS vẫn phải làm bước 1, 6 và 7 dưới đây; script thay cho bước 2–5 và 8.

### Deploy tự động

Đẩy mã lên nhánh `main` là máy chủ tự cập nhật trong khoảng 5 phút. Máy chủ tự kéo mã về nên không phải mở cổng hay lưu khóa trên GitHub. Mã nguồn trên máy chủ phải là bản git; nếu trước đây chép tay thì chuyển một lần (tệp mã sửa tay trên máy chủ sẽ bị ghi đè; `.env`, `server/.env`, `backup` giữ nguyên):

```bash
cd /data/code/BVNA_Quality
git init -b main
git remote add origin https://github.com/NguyenHung2381/BVNA_Quality.git
git fetch origin main && git reset --hard FETCH_HEAD
sudo bash setup.sh   # cài lịch bvna-deploy.timer
```

Mỗi lần có mã mới, `deploy.sh` dựng image, sao lưu cơ sở dữ liệu vào `backup/truoc-deploy-*.dump` (giữ 5 bản gần nhất) rồi mới thay bản đang chạy. Dựng lỗi thì bản cũ vẫn chạy và lần sau thử lại; chạy lên lỗi thì tự quay về mã cũ, còn cơ sở dữ liệu không tự khôi phục. Đừng sửa mã trên máy chủ: có tệp sửa tay thì `deploy.sh` dừng.

```bash
sudo systemctl start bvna-deploy               # deploy ngay, không chờ
journalctl -u bvna-deploy -n 50                # nhật ký
sudo systemctl disable --now bvna-deploy.timer # tắt
```

`deploy.sh` không chạy test, nên chạy `npm test` trước khi đẩy. Ai đẩy được lên `main` là chạy được mã với quyền root trên máy chủ: bật xác thực hai lớp cho tài khoản GitHub. Thử `deploy.sh`: `bash deploy.test.sh`.

### Chạy thật, chung máy chủ với RMS

Mã nguồn đặt ở `/data/code/BVNA_Quality`, không chép `node_modules`, `backup` và `server/.env` của máy lập trình. Các lệnh dưới chạy trên máy chủ, mỗi bước làm một lần.

1. Kiểm tra cổng 8083 và 3002 còn trống (không in ra dòng nào):

```bash
sudo ss -H -ltnp 'sport = :8083 or sport = :3002'
```

2. Tạo cơ sở dữ liệu (lệnh đầu hỏi mật khẩu mới):

```bash
sudo -u postgres createuser -P bvna_quality
sudo -u postgres createdb -O bvna_quality -E UTF8 -T template0 bvna_quality
```

3. Cho container kết nối PostgreSQL. Thêm vào cuối tệp, không sửa khối quy tắc của RMS vì script cài RMS ghi lại khối đó:

```bash
sudo cp -p /etc/postgresql/18/main/pg_hba.conf /etc/postgresql/18/main/pg_hba.conf.truoc-bvna
for n in 172.17.0.0/16 172.18.0.0/15 172.20.0.0/14 172.24.0.0/13; do echo "host bvna_quality bvna_quality $n scram-sha-256"; done | sudo tee -a /etc/postgresql/18/main/pg_hba.conf
sudo systemctl reload postgresql@18-main
sudo -u postgres psql -c "select line_number, error from pg_hba_file_rules where error is not null"   # phải trống
```

4. Chép `server/.env.example` thành `server/.env`, điền `PGPASSWORD`, `ADMIN_PASSWORD`, rồi `chmod 600 server/.env`.
5. Khởi động:

```bash
docker compose up -d --build
curl -fsS http://127.0.0.1:8083/api/health   # {"ok":true}
```

6. Mở 8083 cho proxy HTTPS `<IP proxy>` trong tường lửa cổng Docker của RMS. Xem dòng `ALLOW` trước: nếu `8082@` của RMS ghi IP khác thì dùng IP đó, vì proxy có thể gọi vào bằng địa chỉ khác địa chỉ trong DNS. Lệnh `sed` chỉ thêm, giữ nguyên cổng của RMS:

```bash
cat /etc/rms/docker-ports.conf
sudo sed -i 's/^ALLOW="\(.*\)"$/ALLOW="\1 8083@<IP proxy>"/' /etc/rms/docker-ports.conf
cat /etc/rms/docker-ports.conf   # phải còn đủ các cổng cũ, gồm 8082 của RMS
sudo systemctl reload rms-firewall-ports
```

Không có `/etc/rms/docker-ports.conf` nghĩa là máy chủ chưa bật tường lửa này: 8083 đang mở cho cả mạng, cần chặn bằng cách khác. Chạy lại `setup-server.sh` (bước `ports`) hoặc `firewall-ports.sh apply --allow` của RMS sẽ ghi đè danh sách, phải làm lại bước này.

7. Trên proxy HTTPS `<IP proxy>` (443), chuyển tên miền về `http://<IP máy chủ>:8083`: giữ nguyên `Host`, gửi `X-Forwarded-Proto: https` để cookie đăng nhập có cờ `Secure`, cho tải lên 300 MB.
8. Đặt lịch sao lưu hằng đêm bằng `sudo bash setup.sh` (xem Sao lưu, khôi phục): bản sao lưu của RMS chỉ gồm `rms_hospital`.

### Lập trình

```bash
docker compose up -d --build   # API ở cổng 3002
cd frontend; npm install; npm run dev   # giao diện ở http://localhost:5175, tự chuyển /api sang cổng 3002
```

Test máy chủ: đặt `PGUSER`, `PGPASSWORD`, `PGDATABASE` rồi `npm test` trong `server/` (dùng schema riêng, tự xóa).

| Tệp | Việc |
|---|---|
| `frontend/src/store.jsx` | Các thao tác nghiệp vụ |
| `frontend/src/components/ui.jsx` | Thành phần giao diện dùng chung: `PageHead`, `Stat`, `SearchBox`, `Options`, `Modal`, `ModalFoot`, `Field`, `ResultPicker`, `RiskMatrix`, `FileInput`… |
| `frontend/src/components/DataTable.jsx` | Bảng dùng chung: `Table` (thường), `DataTable` (có phân trang) |
| `frontend/src/lib/sync.js` | Hiện thao tác ngay, gửi lên máy chủ theo thứ tự, 15 giây hỏi thay đổi mới một lần |
| `frontend/src/lib/records.js` | Tách trạng thái thành bản ghi, gộp khi nhiều người cùng sửa |
| `frontend/src/lib/perm.js` | Quy tắc phân quyền, dùng chung cho giao diện và máy chủ |
| `frontend/src/lib/view.js` | Ai xem được dữ liệu nào, mở được trang nào |
| `frontend/src/lib/rules.js` | Quy tắc chấm, xếp mức, ma trận nguy cơ, Không áp dụng |
| `frontend/src/lib/criteria.js` | Bật, tắt tiêu chí áp dụng theo kỳ; sửa nội dung, bổ sung tiêu chí; nhập, xuất Excel |
| `frontend/src/lib/xlsx.js` | Đọc, ghi tệp .xlsx, không dùng thư viện |
| `frontend/src/lib/config.js` | Cấu hình chung: giá trị mặc định, kiểm tra trước khi lưu |
| `frontend/src/lib/dossier.js` | Trạng thái hồ sơ tiêu chuẩn, điều kiện gửi và phê duyệt |
| `frontend/src/lib/flow.js` | Quy trình xét duyệt vẽ riêng cho từng kỳ: bước, người làm, mũi tên, kiểm tra sơ đồ |
| `server/policy.js` | Kiểm tra quyền từng thay đổi ở máy chủ |
| `server/shape.js` | Kiểu dữ liệu của từng trường; giao diện thêm trường mới đọc thẳng thì khai ở đây |

### API

| API | Việc |
|---|---|
| `POST /api/login` `{username, password}`, `POST /api/logout`, `GET /api/me` | Đăng nhập bằng cookie, phiên 7 ngày |
| `POST /api/password` `{current, password}` | Tự đổi mật khẩu |
| `GET /api/state` | `{state, versions}`; `state` đúng hình dạng trong `frontend/src/store.jsx`, chỉ gồm phần người đăng nhập được xem |
| `POST /api/changes` `{changes: [{collection, id, data, version}], log, link, op}` | Ghi một nhóm thay đổi, được hết hoặc không ghi gì. `data: null` là xóa; bỏ `version` khi tạo mới; 409 nếu người khác đã sửa trước. `op` là mã thao tác, gửi lại không bị ghi hai lần |
| `POST /api/files` (nội dung tệp, tiêu đề `X-File-Name`), `GET`/`DELETE /api/files/:id` | Tệp minh chứng: loại và dung lượng theo Cấu hình chung. Sai loại trả lỗi 415, quá dung lượng trả 413. Không xóa được tệp đang dùng |
| `PUT /api/files/:id` | QLCL, Ban Giám đốc đưa lại tệp từ bản sao lưu, giữ nguyên mã tệp |
| `GET /api/activity` | Toàn bộ nhật ký, cho người xem được toàn viện. `GET /api/state` chỉ kèm 1.000 dòng gần nhất |
| `GET /api/accounts`, `PUT /api/accounts/:personId` `{username}` | QLCL, Ban Giám đốc cấp hoặc đặt lại tài khoản; mật khẩu tạm bằng `username`. Chưa đổi mật khẩu tạm thì các API khác trả 403 kèm `mustChange` |
| `DELETE /api/accounts/:personId` | Thu hồi tài khoản, đăng xuất ngay; nhân sự và lịch sử giữ nguyên |
| `POST /api/accounts/heads` | Cấp tài khoản cho mọi trưởng đơn vị chưa có, trả `[{personId, username}]` |
| `POST /api/import` | Nhận tệp "Sao lưu ra tệp" của giao diện, **thay thế** toàn bộ dữ liệu. Giao diện gửi từng minh chứng trước bằng `PUT /api/files/:id`, đứt giữa chừng thì dữ liệu cũ vẫn nguyên |

`collection`: `people`, `units`, `rounds`, `milestones`, `tasks`, `support`, `documents`, `overrides`, `resp`, `work`, `metrics`, `reports`, `dossiers` (mã `<kỳ>/<tiêu chuẩn>`), `unitChecks` (mã `<kỳ>/<đơn vị>/<tiêu chuẩn>`), `assessments` (mã `<kỳ>/<tiêu chuẩn>#<tiêu chí>`).

## Dữ liệu nạp sẵn

- `frontend/src/data/tccs.json`: **112 tiêu chuẩn, 2.026 tiêu chí** nguyên văn (mục đích, mô tả Mức 1/2/3, từng tiêu chí kèm số trang), trích từ văn bản ban hành kèm QĐ 3757/QĐ-BYT. Số tiêu chí M1/M2/M3 của từng tiêu chuẩn đã đối chiếu khớp 100% với Phụ lục 1 của Kế hoạch.
- `frontend/src/data/plan.json`: đơn vị chủ trì, phối hợp, lãnh đạo chỉ đạo, mức ưu tiên, nội dung trọng tâm theo Phụ lục 1.
- `frontend/src/data/catalog.js`: lộ trình (mục Tiến độ thực hiện), hạn văn bản theo ưu tiên.

## Luồng làm việc

Menu xếp theo đúng thứ tự các bước, mỗi vai trò chỉ thấy phần của mình:

1. **Tạo đợt, quy trình**: Phòng QLCL lập kỳ rồi vẽ quy trình xét duyệt cho kỳ đó, không vẽ thì theo các bước mặc định ở bước 5.
2. **Phân công**: chọn kỳ và phạm vi, giao tiêu chuẩn cho đơn vị kèm yêu cầu, bấm **Gửi phân công**; khoa nhận hoặc trả lại, cử đầu mối từng tiêu chí.
3. **Thực hiện**: khoa chia việc, làm, nộp minh chứng. Khoa chưa nhận thì chưa làm, chưa chấm được.
4. **Tự đánh giá**: trưởng khoa xem minh chứng đầu mối nộp rồi chấm Đạt, Không đạt; chấm xong là duyệt, chưa đủ thì trả lại đầu mối. Trưởng khoa tự làm thì nộp xong chấm luôn. Ngoài kỳ chấm điểm, trưởng khoa chỉ duyệt minh chứng, khi mở kỳ thì chấm bổ sung.
5. **Thẩm định, phê duyệt**: khoa gửi hồ sơ tiêu chuẩn, Phòng QLCL thẩm định, Ban Giám đốc quyết định tiêu chí cần khắc phục rồi phê duyệt.
6. **Khắc phục**: xử lý tiêu chí Không đạt mà Ban Giám đốc đã quyết định khắc phục.

**Việc của tôi** gom mọi bước đang chờ người đăng nhập.

## Chức năng

| Mục | Nội dung |
|---|---|
| Tổng quan | Tiến độ chấm, số Đạt/Không đạt, xếp mức dự kiến của bệnh viện (mục 5.4), kết quả theo mức, chương, đơn vị; tiêu chuẩn Ưu tiên 1; việc của tôi; mốc sắp tới |
| Tiêu chuẩn, tiêu chí | Phiên bản tiêu chuẩn, Phần, Chương, Nhóm, trang nguồn. Lọc theo chương, đơn vị, lãnh đạo, ưu tiên, mức đạt, kết quả; tìm kiếm không dấu trong 2.026 tiêu chí. Trang chi tiết: chấm Đạt/Không đạt, bằng chứng, lấy mẫu (tự tính ≥ 80%), ma trận nguy cơ (Bảng 3), khoảng trống, giải pháp, người phụ trách, hạn; gợi ý kết quả theo quy tắc 5.2; tạo hàng loạt công việc cho tiêu chí đã có quyết định khắc phục; so sánh các kỳ |
| Đợt triển khai | Mỗi tiêu chí thuộc một đợt, tự suy ra từ mức và ưu tiên: Đợt 1 (Mức 1, Ưu tiên 1, hạn 30/6/2027), Đợt 2 (Mức 1, Ưu tiên 2–3, hạn 30/9/2027), Đợt 3 (Mức 2, hết 2028), Đợt 4 (Mức 3, hết 2030). Hạn đổi theo mốc tương ứng ở Lộ trình, kể cả hạn mục tiêu của đầu mối; thời hạn riêng ghi ở thẻ Phân công áp dụng cho mọi mức. Lọc theo đợt ở Tiêu chuẩn, tiêu chí |
| Phạm vi áp dụng | Tiêu chuẩn áp dụng hay không, quyết định riêng cho từng kỳ, có căn cứ và người quyết định; hồ sơ đã gửi thẩm định thì giữ nguyên |
| Bộ tiêu chí (menu Phân công, người có quyền phân công) | Toàn bộ 2.026 tiêu chí, lọc theo chương, mức, trạng thái; chọn nhiều tiêu chí rồi ghi Áp dụng hoặc Không áp dụng kèm căn cứ, riêng cho kỳ đang chọn (ở đợt phân loại thì ghi cho mọi kỳ chưa chốt). Tiêu chí không áp dụng ẩn ở mọi trang, biểu mẫu Excel và không nằm trong mẫu số; kết quả đã chấm vẫn giữ, áp dụng lại thì hiện lại. Tắt hết tiêu chí thì cả tiêu chuẩn không áp dụng. Hồ sơ đã gửi thẩm định thì giữ nguyên bộ tiêu chí. Bảng chia trang theo tiêu chuẩn, mở từng tiêu chuẩn để xem tiêu chí và bật, tắt ngay ở cuối dòng. Sửa được nội dung tiêu chí (lấy lại nguyên văn TCCS được) và bổ sung tiêu chí riêng của bệnh viện, đều kèm căn cứ; tiêu chí bổ sung tính vào tỷ lệ từ các kỳ chưa chốt, kỳ đã chốt và hồ sơ đã gửi thẩm định không đổi, không xóa được mà chỉ chuyển sang Không áp dụng. Mọi nơi đếm tiêu chí lấy từ `critsOf`, tra nội dung theo số lấy từ `critOf`, `allCrits` trong `frontend/src/lib/rules.js` Nút **Nhập Excel**: tải tệp .xlsx của kỳ đang chọn, sửa trạng thái, nội dung hoặc thêm dòng bổ sung (cột Mã chỉ ghi mã tiêu chuẩn), chọn lại tệp, xem trước rồi lưu; có dòng sai thì không lưu dòng nào; dòng xóa khỏi tệp, ô để trống thì giữ nguyên. Tệp cũ hơn dữ liệu hiện tại sẽ đưa tiêu chí về như trong tệp, nên luôn tải tệp mới trước khi sửa |
| Đợt phân loại (trong Kỳ đánh giá) | Đợt đầu tiên, trước kỳ tự đánh giá nền, để hoàn tất thẻ Phân công của từng tiêu chuẩn: phạm vi áp dụng (ghi luôn cho các kỳ chưa chốt), đơn vị chủ trì, hỗ trợ, lãnh đạo, thời hạn, khoa xác nhận, đầu mối. Không chấm điểm, không có hồ sơ. Theo dõi số tiêu chuẩn đã đủ, tiêu chuẩn nào còn thiếu gì; sắp hết hạn thì nhắc khoa và Phòng QLCL |
| Kỳ đánh giá | Dự thảo, mở (Phòng QLCL hoặc Ban Giám đốc, ghi căn cứ), chốt (khi mọi hồ sơ áp dụng đã phê duyệt và đủ kết quả ở các mức phải đánh giá, kể cả mức nâng sau khi duyệt), mở lại; phạm vi, mức phải đánh giá, tỷ lệ Đạt tối thiểu và Không đạt tối đa từng mức (bỏ trống thì theo mục 5.4 TCCS: Đạt ≥ 80%, Không đạt ≤ 5%; chỉ đặt % Đạt thì không xét % Không đạt), phiên bản tiêu chuẩn; sao chép kết quả kỳ trước |
| Quy trình xét duyệt (menu Tạo đợt, quy trình) | Mỗi kỳ một sơ đồ: mỗi bước một thẻ ghi người làm và hạn, mũi tên giữa các bước là nút bấm chuyển hồ sơ. Xem mục Quy trình xét duyệt riêng |
| Phân công | Chủ trì, phối hợp, lãnh đạo, ưu tiên, thời hạn riêng, đầu mối; đổi chủ trì phải ghi lý do và gửi lại. Tiêu chuẩn chưa có lãnh đạo chỉ đạo thì phải phân ngay lúc giao khoa, chưa phân thì chưa gửi được cho khoa. Yêu cầu của Phòng QLCL (việc cần làm, minh chứng cần có, hạn) ghi ở tiêu chuẩn, mức hoặc tiêu chí, cấp dưới để trống thì theo cấp trên, hiện ngay trong việc của khoa. Từ lúc gửi, khoa có 3 ngày làm việc (chưa trừ ngày lễ) để nhận hoặc trả lại; quá hạn thì báo Phòng QLCL. Chỉ trưởng đơn vị chủ trì nhận hoặc trả lại, Phòng QLCL và Ban Giám đốc không nhận thay. Khoa trả lại cả phạm vi hoặc từng tiêu chí, mỗi tiêu chí một lý do, phần còn lại vẫn nhận. Phòng QLCL chuyển khoa khác, hoặc giữ nguyên kèm lý do thì khoa phải nhận. Khoa hỗ trợ nhận hoặc từ chối kèm lý do (từ chối rồi vẫn nhận lại được, đã nhận thì không từ chối nữa), không có hạn và không chặn khoa chủ trì, trừ khi kỳ bật Quy tắc làm chung; bị từ chối thì Phòng QLCL đổi khoa hỗ trợ |
| Thẩm định, phê duyệt | Hồ sơ tự đánh giá theo từng tiêu chuẩn. Phân công thẩm định chéo hàng loạt: chọn nhiều người, hệ thống chia đều hồ sơ đã gửi, không giao cho người đã làm hồ sơ đó hoặc người cùng đơn vị chủ trì (trừ Phòng QLCL) |
| Khoa tự đánh giá | Phòng QLCL phân tiêu chí của kỳ cho nhiều khoa (phân được từ lúc kỳ còn dự thảo). Từng khoa tự chấm Đạt, Không đạt và ghi chú; QLCL xem ngay số liệu theo khoa, tiêu chí nào ở khoa nào chưa đạt. Khoa còn tiêu chí chưa chấm thì mọi người trong khoa thấy ở Việc của tôi và chuông; Nhắc việc báo từ 14 ngày trước hạn của kỳ. Hồ sơ tiêu chuẩn thẩm định xong thì Ban Giám đốc giao khắc phục cho khoa đó; QLCL giao được khi tiêu chí đã có quyết định khắc phục. Kết quả này tách riêng, không thay kết quả chung do đơn vị chủ trì chấm, trừ khi kỳ đặt hai khoa chấm độc lập (mục Quy tắc làm chung) |
| Nguy cơ | Ma trận nguy cơ của các tiêu chí Không đạt, giao xử lý tiêu chí đã có quyết định khắc phục |
| Khắc phục & cải tiến | Nguyên nhân, giải pháp, nguồn lực, chỉ số, kết quả đo, nguy cơ còn lại. Phải có minh chứng mới nộp, nghiệm thu được; mở việc ra để xác nhận hiệu quả, chưa hiệu quả thì mở lại việc. Việc Ban Giám đốc giao: trưởng khoa không xóa, không đổi hạn được |
| Nhắc việc | Mốc, khoa tự đánh giá, hồ sơ, công việc, hỗ trợ, văn bản sắp hoặc quá hạn, kèm người nhận và kết quả xử lý. Danh sách tính từ dữ liệu gốc (`frontend/src/lib/remind.js`), không gửi email hay tin nhắn |
| Lịch sử nghiệp vụ | Ai đổi gì, lúc nào; bấm Đối chiếu để xem từng trường trước và sau; thay đổi chỉ nằm ở tiến độ, trao đổi, lịch sử, báo cáo thì kể tên bản ghi (phần này chỉ có từ bản này trở đi, không nằm trong tệp sao lưu). Dưới mỗi câu có dòng "Hệ thống ghi nhận" do máy chủ tự ghi: bản ghi nào thêm, xóa, đổi trạng thái hay đổi trường gì (dòng cũ không có). Mở trang có 1.000 dòng gần nhất, bấm Tải toàn bộ nhật ký để xem, lọc, xuất Excel cả phần cũ hơn |
| Công việc | Giao việc gắn tiêu chuẩn/tiêu chí, Kanban kéo thả, danh mục kiểm tra, trao đổi, nghiệm thu; khối lượng theo người; xuất Excel |
| Nhiệm vụ được giao (Không gian khoa) | Ban Giám đốc / QLCL giao nhiệm vụ cho trưởng khoa → trưởng khoa chia việc cho tổ trưởng, nhân viên (người làm, hạn, kết quả cần có) và cử một nhân viên theo dõi tiến độ → tổ trưởng chia tiếp cho nhân viên trong tổ (Việc của tôi → Cần làm → Chia việc) và nghiệm thu → người theo dõi cập nhật, nhắc việc → trưởng khoa nghiệm thu từng việc, báo cáo hoàn thành → người giao nghiệm thu. Tiến độ nhiệm vụ tự tính từ các việc con |
| Văn bản & minh chứng | Sổ đăng ký quy trình/quy định (dự thảo → chờ ban hành → đã ban hành), số hiệu, ngày ban hành, hạn rà soát, kỳ sử dụng, tệp đính kèm, các phiên bản trước; đánh dấu văn bản hết hiệu lực, quá hạn rà soát, sai kỳ; gắn vào tiêu chí làm bằng chứng. Văn bản đang là căn cứ của tiêu chí (ở bất kỳ kỳ nào), công việc hoặc mốc thì không xóa được, chuyển sang Hết hiệu lực; văn bản đã ban hành chỉ trưởng đơn vị soạn thảo, Phòng QLCL, Ban Giám đốc xóa được. Thẻ Còn thiếu liệt kê tiêu chí Mức 1 Không đạt cần văn bản, theo đợt và đơn vị, kèm hạn, tình trạng soạn thảo và nút giao việc |
| Chỉ số & số liệu | Số liệu nhập tay kèm nguồn, kỳ và người xác nhận. Viết số kiểu Việt Nam: dấu chấm ngăn nghìn, dấu phẩy thập phân (1.500; 82,5). Chỉ số có mục tiêu (từ trở lên hoặc trở xuống), so với lần đo trước; nút Kỳ sau chép lại chỉ số để nhập tháng tiếp theo |
| Lộ trình | Các mốc 2026–2030 theo Kế hoạch, theo dõi hạn Ưu tiên 1 (30/6/2027) và Ưu tiên 2–3 (30/9/2027). Mốc tự đánh giá (nền, lần 2, Mức Nâng cao) tính theo kỳ gắn với mốc, lập kỳ ngay tại mốc với thông tin điền sẵn; mốc khác tính theo kỳ đang chọn (`frontend/src/lib/roadmap.js`). Mốc tập huấn ghi từng buổi và người đã dự; buổi chưa diễn ra thì chưa tính. Mỗi mốc gắn được văn bản căn cứ, số tiêu chí từng đơn vị chủ trì phải làm, nút mở nơi làm việc và nút giao việc. Mốc tự thêm xóa được, mốc của Kế hoạch thì không |
| Đơn vị khoa phòng | 62 khoa phòng theo danh mục của bệnh viện: mã, tên, loại. Phòng chức năng, hội đồng không có mã khoa nên không hiện ở đây, vẫn dùng khi phân công |
| Tài khoản | Người tham gia theo từng đơn vị, tài khoản đăng nhập, vai trò: Ban Giám đốc, Phòng QLCL, Quản trị hệ thống, Trưởng đơn vị, Tổ trưởng, Thành viên |
| Mạng lưới quản lý chất lượng | Người của từng khoa, phòng trong Mạng lưới QLCL và một đầu mối trực tiếp, khoa phòng nào chưa có. Đầu mối trực tiếp phụ trách mọi tiêu chí đơn vị chủ trì chưa chỉ định người riêng; đổi người thì phần đó chuyển theo ngay |
| Báo cáo | Biểu mẫu tự đánh giá (Phụ lục 2), tổng hợp 112 tiêu chuẩn, danh sách Không đạt, kết quả theo đơn vị (tiêu chí tính cho khoa chủ trì tiêu chí, mức tính cho khoa chủ trì tiêu chuẩn), công việc mở (Excel); báo cáo tiến độ gửi Ban Chỉ đạo (in/PDF), lọc theo đơn vị, ưu tiên, mức tiêu chí (mặc định các mức kỳ phải đánh giá; xếp mức và hồ sơ luôn tính cả tiêu chuẩn); chốt báo cáo kỳ (giữ nguyên số liệu) và ghi ý kiến chỉ đạo. Đợt phân loại không chốt báo cáo được; kỳ đã chốt thì báo cáo không lấy công việc, tiến độ hiện tại |
| Hệ thống | Sao lưu/khôi phục tệp JSON (tệp có dữ liệu hỏng thì không nhận, báo rõ bản ghi nào), xóa dữ liệu chạy thử, quy tắc chấm và ma trận nguy cơ |

## Cấu hình chung

Phòng QLCL, Ban Giám đốc đổi ở Hệ thống, thẻ Cấu hình chung. Áp dụng ngay cho mọi kỳ, mỗi lần đổi ghi ở Lịch sử nghiệp vụ. Chưa đổi gì thì chạy như mô tả ở các mục dưới. Các bước thẩm định, duyệt hồ sơ không nằm ở đây mà ở mục Quy trình xét duyệt riêng, vẽ theo từng kỳ.

- **Bước trong khoa**: tối đa 5 bước trước khi trưởng khoa duyệt minh chứng, tối đa 5 bước trước khi nghiệm thu công việc; mặc định không có. Người duyệt là tổ trưởng của người nộp hoặc người chọn đích danh, chỉ duyệt việc của khoa mình và không tự duyệt. Khoa không có người phù hợp thì bỏ qua bước đó. Người của bước vắng thì trưởng khoa duyệt thay từng bước, lịch sử ghi `instead`. Bị trả lại rồi nộp lại thì đi lại từ bước đầu. Không áp dụng cho việc trưởng khoa tự làm, việc tự giao và việc hỗ trợ khoa khác. Quy tắc ở `workStep`, `taskStep` trong `frontend/src/lib/perm.js`.
- **Bật, tắt**: khoa phải bấm nhận phân công; gửi trước từng tiêu chí; phải quyết định khắc phục trước khi phê duyệt (chỉ với kỳ đi theo các bước mặc định).
- **Thời hạn**: hạn nhận phân công, hạn khắc phục mặc định (nguy cơ Rất cao không quá 30 ngày), số ngày quá hạn thì báo vượt cấp, số ngày nhắc trước.
- **Tệp tải lên**: chọn nhóm tệp được nhận và dung lượng tối đa mỗi tệp (1–50 MB); mặc định PDF, Word, Excel, PowerPoint, ảnh, 20 MB. Xét theo đuôi tệp, không quét nội dung. Tệp đã tải lên trước khi đổi vẫn giữ nguyên. Thêm nhóm mới ở `FILE_GROUPS` trong `frontend/src/lib/report.js`.
- Không cấu hình được: người chấm, gửi, thẩm định hồ sơ nào thì không duyệt hồ sơ đó; trưởng khoa chấm và gửi hồ sơ; cách xếp mức theo TCCS.

## Hồ sơ tự đánh giá

Mỗi tiêu chuẩn trong một kỳ là một hồ sơ: đang lập → chờ thẩm định → đang thẩm định → chờ phê duyệt → đã phê duyệt. Thẩm định viên trả bổ sung thì ghi lý do theo từng tiêu chí, khoa sửa rồi gửi lại.

Lúc tự đánh giá, kết quả tự lưu và gửi được hồ sơ mà chưa cần giao việc khắc phục; tiêu chí Không đạt chỉ cần khoảng trống và mức nguy cơ. Thẩm định xong, Ban Giám đốc quyết định từng tiêu chí Không đạt: khắc phục (hệ thống giao việc luôn) hoặc chưa khắc phục kỳ này (phải ghi lý do). Việc khắc phục lấy hạn khoa đề xuất, không có thì theo kế hoạch; nguy cơ Cao mà khoa không đề xuất hạn thì không quá 30 ngày kể từ khi giao, nguy cơ Rất cao thì luôn không quá 30 ngày kể từ ngày đặt hạn, kể cả khi khoa đề xuất xa hơn. Quyết định đủ mới phê duyệt được. Hồ sơ gửi lại thì phải quyết định lại.

Thẩm định chỉ làm một lần, ở hồ sơ. Từng tiêu chí đi đến "Khoa đã duyệt" (bỏ chấm thì minh chứng đầu mối nộp trở lại chờ khoa duyệt), sau đó trạng thái lấy theo hồ sơ (`frontend/src/lib/work.js`). Hồ sơ bị trả thì tiêu chí được nêu lý do quay về đầu mối; còn tiêu chí chờ khoa duyệt hoặc đang bị trả thì chưa gửi được hồ sơ.

- Gửi từng phần: tiêu chí nào đủ kết quả và căn cứ thì trưởng đơn vị chủ trì tiêu chuẩn (hoặc chủ trì riêng tiêu chí đó) gửi trước được, chỉ tiêu chí đã gửi bị khóa (`dossiers[...].parts`). Thẩm định viên xem và trả lại từng tiêu chí ngay, nhưng trình duyệt vẫn theo cả hồ sơ, sau khi đơn vị chủ trì tiêu chuẩn gửi đủ.
- Chỉ gửi được cả hồ sơ khi mọi tiêu chí thuộc phạm vi kỳ đã có kết quả và căn cứ. Hồ sơ đã gửi thì khóa phần chấm cho đến khi trả lại.
- Tiêu chí tuân thủ cần kỳ và khu vực lấy mẫu, ít nhất 1 mẫu (`SAMPLE_MIN` trong `frontend/src/lib/rules.js`); từ 80% mẫu đáp ứng mới ghi Đạt được, số mẫu đạt không lớn hơn số mẫu đã kiểm. Sửa số liệu làm mất kết quả Đạt thì hỏi trước khi lưu.
- Không áp dụng chỉ ghi ở Bộ tiêu chí hoặc Phạm vi áp dụng, phải có căn cứ; khi chấm chỉ có Đạt, Không đạt. Kết quả Không áp dụng của bản cũ coi là chưa chấm, giữ bằng chứng.
- Mức chất lượng là dự kiến cho đến khi mọi hồ sơ áp dụng được phê duyệt. Còn tiêu chí chưa chấm thì hiện "Chưa đủ dữ liệu".

## Quy trình xét duyệt riêng

Kỳ có sơ đồ thì hồ sơ đi theo sơ đồ, kỳ không có thì theo các bước mặc định ở trên. Bắt đầu từ mẫu đầy đủ có khắc phục, mẫu cơ bản, sơ đồ trống hoặc chép của kỳ khác.

- Hai bước cố định: bước đầu (khoa tự đánh giá, gửi hồ sơ) và Hoàn tất (hồ sơ đã phê duyệt). Các bước ở giữa thêm, xóa, đổi tên tùy ý, mỗi bước đặt được số ngày xử lý.
- Người tham gia: đơn vị chủ trì, Phòng QLCL, Ban Giám đốc, lãnh đạo chỉ đạo, trưởng một đơn vị hoặc người chọn đích danh. Mỗi bước có hai nhóm: **người làm, góp ý** ghi Đồng ý hoặc Không đồng ý (không đồng ý phải ghi lý do); **người duyệt** bấm chuyển bước, nhiều người duyệt thì một người bấm là xong.
- Số ý kiến cần có của mỗi bước: một người, đủ N người, tất cả, hoặc mỗi bên một người. Chưa đủ thì người duyệt chưa đi tiếp được, vẫn trả lại được.
- Có người không đồng ý thì người duyệt vẫn quyết định, nhưng đi tiếp phải ghi lý do. Bước không có người duyệt thì đủ số ý kiến đồng ý là hồ sơ tự đi tiếp; có người không đồng ý thì dừng, chờ Phòng QLCL hoặc Ban Giám đốc quyết.
- Mỗi bước ghi được hướng dẫn và các việc phải kiểm. Chưa đánh dấu đủ thì chưa đi tiếp được; lịch sử hồ sơ giữ lại các việc đã kiểm.
- Người của bước bị xóa hoặc không còn ai xử lý được thì Phòng QLCL, Ban Giám đốc bấm thay, phải ghi lý do. Ở bước quyết định khắc phục thì Ban Giám đốc vẫn phải quyết định từng tiêu chí trước.
- Mũi tên về bước đầu là trả hồ sơ cho khoa, luôn phải ghi yêu cầu. Mũi tên khác bật được Bắt buộc ghi ý kiến.
- Người đã chấm, duyệt minh chứng hoặc gửi hồ sơ không xử lý được hồ sơ đó, trừ khi bước bật cho phép.
- Sơ đồ tự thu vừa bề ngang khung, góc dưới bên phải có nút thu nhỏ, phóng to; bấm số phần trăm để vừa khung lại.
- Vẽ mũi tên: bấm vào đường rồi kéo từng đoạn để uốn, kéo nút tròn ở hai đầu để đổi cạnh bám hoặc nối sang thẻ khác, kéo chữ để dời. Tự vẽ lại đường này là trả về cách vẽ tự động; Sắp xếp thì vẽ lại tất cả. Nút Hoàn tác (Ctrl+Z) lùi từng bước, tối đa 100 bước, tính từ lần lưu gần nhất; Làm lại (Ctrl+Y) tiến tới bước vừa lùi. Máy chủ không nhận (người khác vừa lưu, kỳ vừa chốt) thì bản vẽ giữ nguyên; người khác đã đổi sơ đồ thì hỏi trước khi lưu đè. Cách tính ở `frontend/src/lib/flowline.js`.
- Kỳ dự thảo lưu được sơ đồ dở. Còn bản vẽ chưa lưu thì chưa mở kỳ được. Mở kỳ, hoặc sửa khi kỳ đang mở, thì sơ đồ phải đủ; không xóa được bước đang có hồ sơ. Kỳ đã chốt chỉ xem.
- Khắc phục ngay trong quy trình: đặt ở mục Khắc phục tiêu chí Không đạt của bước. Bước **quyết định** để Ban Giám đốc hoặc lãnh đạo chỉ đạo chọn từng tiêu chí cần khắc phục, hệ thống giao việc. Bước **chờ làm xong** giữ hồ sơ lại đến khi các việc đã giao hoàn thành; việc bị mở lại vì chưa hiệu quả thì hồ sơ lại phải chờ.
- Mẫu đầy đủ: thẩm định → quyết định khắc phục → khoa thực hiện → Phòng QLCL kiểm tra → phê duyệt. Kiểm tra xong có thể trình duyệt (giữ kết quả chấm của kỳ), cho khoa chấm lại, hoặc yêu cầu khắc phục tiếp. Hồ sơ không có tiêu chí Không đạt đi thẳng từ thẩm định sang phê duyệt.
- Sơ đồ không có bước khắc phục thì Ban Giám đốc quyết định sau khi phê duyệt. Cách nào cũng phải quyết định đủ mới chốt được kỳ.
- Chưa có ở kỳ dùng sơ đồ riêng: gửi từng phần, phân công thẩm định chéo, tự rẽ nhánh theo kết quả.

## Quy tắc làm chung

Đặt theo từng kỳ ở trang Kỳ đánh giá (Đặt quy tắc làm chung), có thể đặt riêng cho từng tiêu chuẩn. Mặc định tắt, kỳ cũ không đổi. Cách tính ở `frontend/src/lib/coop.js`.

- Điều kiện gửi hồ sơ: bật "khoa hỗ trợ phải xong" thì các khoa hỗ trợ phải nộp phần của mình (việc đã làm, kết quả, minh chứng) trước khi khoa chủ trì gửi. Nộp cùng nội dung cho nhiều tiêu chí một lượt được. Minh chứng khoa hỗ trợ tính là căn cứ của tiêu chí.
- Cách ra kết quả, chọn một: khoa chủ trì quyết định; khoa hỗ trợ xác nhận kết quả khoa chủ trì chấm; hai khoa chấm độc lập (dùng trang Khoa tự đánh giá, chưa chấm xong thì không thấy kết quả của nhau; cả hai đã chấm thì điểm của khoa chấm độc lập bị khóa, khoa chủ trì chỉ chấm lại chứ không bỏ kết quả được, hồ sơ bị trả lại mới mở; công việc của tiêu chí cũng ẩn với khoa chưa chấm, trừ việc giao cho chính khoa đó). Khoa chấm nhầm thì Phòng QLCL bỏ phân tiêu chí đó rồi phân lại.
- Khoa chủ trì đổi kết quả thì khoa hỗ trợ phải xác nhận lại.
- Lệch nhau thì khoa chủ trì chấm lại, hoặc Phòng QLCL quyết định kết quả cuối và ghi lý do. Chưa xử lý thì chưa gửi được hồ sơ.

## Phân quyền

Theo vai trò của người đăng nhập, kiểm tra ở cả giao diện và máy chủ.

Phạm vi xem:

- Ban Giám đốc, Phòng QLCL: toàn viện, mọi trang.
- Trưởng đơn vị: tiêu chí đơn vị chủ trì, phối hợp, hỗ trợ, được giao việc; chủ trì cả tiêu chuẩn thì thấy đủ tiêu chí để gửi hồ sơ.
- Tổ trưởng, Thành viên: chỉ tiêu chí phân cho chính mình (đầu mối, phụ trách khắc phục, công việc, hỗ trợ). Không có Không gian khoa. Quy tắc ở `visibleCrits` trong `frontend/src/lib/view.js`; máy chủ lọc theo tiêu chuẩn, giao diện lọc tiếp theo tiêu chí.
- Người được phân công thẩm định thấy cả tiêu chuẩn đó.
- Ba vai trò trên xem kèm công việc, văn bản, hồ sơ liên quan. Không có Tổng quan, Tiến độ, Báo cáo, Lịch sử, Kỳ đánh giá, Lộ trình, Hệ thống. Bảng phân công và họ tên nhân sự toàn viện vẫn gửi về trình duyệt; điện thoại, email đơn vị khác thì không.
- Quản trị hệ thống: Đơn vị khoa phòng, Tài khoản, việc của mình, nhắc việc.

Quyền riêng từng người, Ban Giám đốc, Phòng QLCL và Quản trị hệ thống đánh dấu ở Tài khoản, Sửa nhân sự, mục Quyền: xem toàn viện; phân công; thẩm định; quản lý đơn vị và tài khoản. Ô đã đánh dấu sẵn theo vai trò, chỉ phần khác vai trò được lưu. Không ai tự đổi quyền của mình; người được cấp riêng quyền quản lý tài khoản không sửa được người có quyền cao hơn và không cấp quyền cho người khác.

Quyền thao tác theo vai trò:

- Ban Giám đốc, Phòng QLCL: sửa phân công, quản lý mọi đơn vị. Riêng quyết định khắc phục, phê duyệt hồ sơ và ghi ý kiến chỉ đạo chỉ Ban Giám đốc làm được, nên cần ít nhất một tài khoản Ban Giám đốc. Mở kỳ phải ghi căn cứ, mở lại kỳ đã chốt phải ghi lý do; kỳ đã chốt không sửa được tên, hạn, mức hay tỷ lệ nếu chưa mở lại.
- Quản trị hệ thống: đơn vị, nhân sự, tài khoản. Không chấm điểm, không thẩm định, không khôi phục dữ liệu.
- Phòng QLCL thẩm định mọi hồ sơ, kể cả tiêu chuẩn phòng chủ trì, nhưng phải là người khác với người đã làm, duyệt minh chứng hoặc gửi hồ sơ, nên phòng cần ít nhất hai tài khoản. Ban Giám đốc phê duyệt, không thẩm định.
- Trưởng đơn vị chủ trì tự làm thì nộp là chuyển thẳng, không qua bước khoa duyệt, và ghi rõ "Trưởng khoa trực tiếp thực hiện".
- Không ai tự duyệt việc của mình: người nộp minh chứng không tự duyệt, người gửi và người của khoa chủ trì không thẩm định hồ sơ đó (trừ người có quyền thẩm định ở Phòng QLCL), người thực hiện không tự nghiệm thu việc người khác giao (kể cả Phòng QLCL, Ban Giám đốc), người làm việc hoặc việc con không tự xác nhận hiệu quả.
- Trưởng đơn vị: chấm tiêu chuẩn, tiêu chí đơn vị chủ trì (trong khoa chỉ trưởng đơn vị được chấm), phân công nhiệm vụ được giao trong đơn vị, nghiệm thu việc của đơn vị (không tự nghiệm thu nhiệm vụ cấp trên giao cho mình).
- Mạng lưới QLCL của một đơn vị: trưởng đơn vị đó, Phòng QLCL, Ban Giám đốc và người có quyền phân công đổi được. Quản trị hệ thống thì không, vì đầu mối được làm, nộp minh chứng tiêu chí.
- Tổ trưởng: nhận việc trưởng đơn vị phân công, tự làm hoặc chia tiếp cho nhân viên trong tổ, nghiệm thu việc đã chia rồi báo cáo trưởng đơn vị. Trưởng đơn vị xếp nhân viên vào tổ ở Tài khoản; nhân viên chưa xếp tổ thì tổ trưởng nào trong khoa cũng chia việc được.
- Người theo dõi tiến độ (tổ trưởng hoặc nhân viên được cử theo từng nhiệm vụ): cập nhật tiến độ, nhắc người thực hiện; không sửa nội dung, hạn và không nghiệm thu.
- Thành viên: nộp minh chứng tiêu chí mình làm đầu mối (không chấm), cập nhật việc được giao, chuyển "Chờ nghiệm thu".

## Dữ liệu của phiên bản cũ

Bản trước lưu trong trình duyệt của từng máy. Dữ liệu đó vẫn còn: mở **Hệ thống → Sao lưu dữ liệu** trên đúng máy và địa chỉ cũ, bấm "Tải dữ liệu cũ về tệp", rồi quản trị dùng "Khôi phục từ tệp". Khôi phục **thay thế** toàn bộ dữ liệu trên máy chủ, không gộp nhiều máy.

## Nhiệm vụ cụ thể

Khi giao hoặc chia việc, trưởng khoa, tổ trưởng ghi mục tiêu cần đạt và các nhiệm vụ cụ thể (nội dung, mục tiêu, hạn) cho từng người. Nhân viên thấy danh sách này khi mở việc, đánh dấu từng nhiệm vụ đã xong và không sửa được nội dung người giao ghi; bước tự thêm nằm ở danh sách riêng. Người giao sửa sau bằng "Sửa nhiệm vụ" trong màn chi tiết.

Giao việc cho người khác phải ghi ít nhất một nhiệm vụ cụ thể (giao mới, phân công, chia việc trong tổ, nhận yêu cầu hỗ trợ). Việc khắc phục tạo hàng loạt lấy từng dòng giải pháp làm nhiệm vụ cụ thể.

Tiến độ không nhập tay: bằng số nhiệm vụ cụ thể đã xong trên tổng số người giao ghi, các nhiệm vụ tính như nhau. Bước người làm tự thêm không tính (trừ việc tự giao cho mình). Việc chưa ghi nhiệm vụ cụ thể giữ 0% đến khi nộp nghiệm thu; việc đã chia xuống dưới lấy trung bình các việc con. Cách tính nằm ở `stepProgress`, `syncProgress` trong `frontend/src/lib/taskflow.js`.

## Báo cáo kết quả và minh chứng

Người làm mở việc hoặc mục tiêu trong **Việc của tôi** để nhập việc đã làm, kết quả, minh chứng (tệp, đường dẫn, văn bản đã đăng ký, mô tả), số liệu, khó khăn, rồi lưu nháp hoặc nộp. Cần có kết quả hoặc ít nhất một minh chứng mới nộp được. Màn này chỉ hiện mục tiêu được giao. Ở trang tiêu chuẩn, phần nhập này nằm ngay trong từng tiêu chí, tự lưu khi rời ô nhập.

Ô "Công việc đã thực hiện" và "Kết quả đạt được" là ô soạn thảo có định dạng (TipTap, `frontend/src/components/RichText.jsx`), dán được từ Word. Dữ liệu lưu cả chữ thuần (dùng cho tìm kiếm, phần chấm, xuất Excel) và bản có định dạng.

Tệp minh chứng (tối đa 20 MB mỗi tệp) lưu trên máy chủ, trong PostgreSQL.
