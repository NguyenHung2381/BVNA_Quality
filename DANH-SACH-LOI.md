# Danh sách lỗi và kết quả sửa

## 0. Kết quả sửa (02/01/2027)

**Đã sửa 103/103 lỗi và 10 điểm ở mục 4.** Mã đã nằm trong dự án và đang chạy ở cổng 8083, chưa commit. Test đạt 108/108, build được. Tên và số dòng ở các mục dưới là của mã trước khi sửa.

Ký hiệu: N = lỗi nặng, T = trung bình (mục 2), L = thấp (mục 3).

Ghi chú:

- **T39, nhật ký:** câu chính vẫn do trình duyệt gửi, nhưng ngay dưới có dòng "Hệ thống ghi nhận" do máy chủ tự ghi (thêm, xóa, đổi trạng thái, đổi trường gì), nên câu sai sự thật lộ ra ngay. Dòng nhật ký cũ không có phần này.
- **N1:** bản ghi hỏng nằm sẵn trong CSDL không còn làm sập hệ thống: máy chủ bỏ nó ra, ghi cảnh báo vào log, không cho ai ghi đè lên. Đã quét CSDL thật (170 bản ghi): không có bản ghi sai kiểu.
- **N12:** đã khôi phục tệp 416 MB và 936 MB trên Edge qua HTTPS và nginx (17 và 39 giây), 416 MB trên Brave.
- **T36:** CSDL thật không có số liệu nào dạng 1.500, không phải rà.
- **N10:** báo cáo đã chốt trước đây giữ số cũ, muốn số đúng thì chốt lại.
- Văn bản đã ban hành: nhân viên đổi về dự thảo mà bỏ dấu vết bản cũ để xóa thì máy chủ từ chối.

### Kiểm tra bổ sung

| Nội dung | Kết quả |
|---|---|
| Kéo thả Kanban, kéo người vào thẻ quy trình (sự kiện chuột của trình duyệt) | Đạt trên Edge và Brave |
| Cảm ứng giả lập: vuốt cuộn, chạm mở việc, kéo thẻ bước của quy trình | Đạt trên Edge và Brave |
| Mở 18 tệp xuất bằng Excel thật | Mở được, mã 1.1.2 không bị đổi thành ngày. **Đã sửa:** in ra vỡ nhiều trang (báo cáo khoa 90 trang còn 8), số lưu dạng chữ |
| In từ trình duyệt ra PDF khổ A4 | **Đã sửa:** hàng bảng bị cắt đôi giữa hai trang, trang Công việc mất cột Hoàn thành, trang Không gian khoa mất phần cuộn và cột bên phải |
| HTTPS qua proxy | Đạt, cookie có cờ Secure |
| `setup.sh` trên Ubuntu 24.04 mới, chạy lại lần hai, khởi động lại máy | Đạt. **Đã sửa:** chép mã từ Windows thì dừng với lỗi PGPASSWORD khó hiểu |
| `deploy.sh`: có bản mới, bản hỏng, bản sửa | Đạt: tự sao lưu, bản hỏng thì quay về bản cũ |
| Nhiều người cùng lúc, mỗi người ghi khoảng 10 giây một lần | 100 người: dưới 0,1 giây. 200 người: 95% dưới 3,1 giây. 300 người: 95% dưới 5,4 giây. 500 người: không lỗi nhưng chờ 10–20 giây |
| Chốt kỳ sau khi mọi hồ sơ được duyệt (kỳ 3 tiêu chuẩn), mở lại kỳ | Đạt |
| Bước quy trình cần tất cả đồng ý | Đạt |
| Giám đốc nghiệm thu; chèn bảng, liên kết; mở khóa điểm chấm độc lập khi trả hồ sơ; giao việc từ mốc, từ ý kiến chỉ đạo | Đạt |

**Chạy lại lần hai, 02/01/2027:** các kịch bản cũ cho kết quả như lần trước, không lỗi cũ nào tái diễn. Còn sót một phần của N1: bản ghi công việc có `checklist` sai kiểu nằm sẵn trong CSDL thì máy chủ trả lỗi 500 ở `/api/state`, mọi người không vào được (`frontend/src/lib/taskflow.js:51, 54`). Đã sửa. Thử hỏng lần lượt 126 trường, mỗi trường 7 kiểu giá trị sai, 4 vai trò: máy chủ không sập lần nào. Mở giao diện với 12 trường hỏng, 3 vai trò: menu vẫn hiện.

**Sau khi sửa T39 và mục 4, 02/01/2027:** chạy lại các kịch bản hồi quy và quét mọi trang với 8 vai trò (12 lượt, màn 1440 và 390): chỉ khác ở những chỗ cố ý đổi.

Chưa thử: Firefox, Safari, màn hình cảm ứng thật, máy in thật. Kéo thẻ Kanban bằng ngón tay không giả lập được nên chưa rõ; trên máy cảm ứng vẫn đổi trạng thái được bằng cách mở việc ra sửa.

## Danh sách ban đầu

Kiểm thử ngày 02/01/2027, trên mã đang sửa dở ở nhánh `main` (gồm cả phần chưa commit), bằng bản chạy riêng và dữ liệu minh họa. 7 phân hệ, 117 lỗi ghi nhận, gộp trùng còn **103**: 18 nặng, 42 trung bình, 43 thấp.

- Đường dẫn `pages/`, `components/`, `lib/`, `store.jsx`, `App.jsx`, `index.css` nằm trong `frontend/src/`.
- Cột **Kiểm** ở bảng lỗi nặng: **Chạy lại** = đã được tái hiện lần hai, độc lập với người tìm ra; **Đọc mã** = người tìm đã tái hiện, lần hai chỉ đối chiếu mã. Lỗi trung bình và thấp: do người kiểm thử phân hệ tái hiện, chưa kiểm lần hai.
- **(API)** = giao diện không cho làm, chỉ xảy ra khi gọi thẳng máy chủ bằng tài khoản đã đăng nhập.

## 1. Lỗi nặng, nên sửa trước

| # | Loại | Lỗi | Cách gặp | Nguyên nhân | Kiểm |
|---|---|---|---|---|---|
| N1 | Logic, bảo mật | **Một bản ghi sai kiểu làm trắng ứng dụng của nhiều người**, tải lại vẫn trắng, phải sửa trong CSDL. Nhân viên thường cũng gây ra được (API) | Gửi kết quả chấm, công việc, văn bản, phân công hoặc hồ sơ có trường sai kiểu, ngày sai | Máy chủ không kiểm kiểu: `server/policy.js:160, 200, 208, 266-285`, `server/app.js:55`. Giao diện không có lớp chặn lỗi (ErrorBoundary) | Chạy lại |
| N2 | Logic | **Gõ ngày ban hành bằng bàn phím làm hỏng hạn rà soát**: ngày 05/10/2026 ra hạn `4-10-05`, văn bản quá hạn không bao giờ được nhắc | Văn bản: thêm mới, Đã ban hành, gõ ngày, Lưu. Chọn bằng lịch thì đúng | `pages/Documents.jsx:418` tính hạn ngay khi năm mới gõ được một chữ số | Chạy lại |
| N3 | Logic | **Sửa số mẫu 8/10 thành 90/100 thì Đạt tự thành Không đạt**, kèm khoảng trống sai "8/100 mẫu" | Trưởng khoa sửa lần lượt hai ô mẫu | `pages/StandardDetail.jsx:517-519` lưu từng ô, `lib/rules.js:64` đổi kết quả ngay | Chạy lại |
| N4 | Logic | **Gán nhầm đầu mối là người của khoa khác** | QLCL ở Không gian khoa: chọn người, đổi khoa đang xem, chọn tiêu chí, bấm Gán | `pages/UnitSpace.jsx:104` không xóa người đã chọn khi đổi khoa | Chạy lại |
| N5 | Chức năng | **"Về kế thừa" hàng loạt ở cấp tiêu chuẩn xóa mất khoa chủ trì và xác nhận**, hộp hỏi không nói | Phân công: chọn tiêu chuẩn, khoa chủ trì = Về kế thừa, Áp dụng | `pages/Assign.jsx:108, 340` | Chạy lại |
| N6 | Logic | **Đổi được phạm vi áp dụng của tiêu chuẩn đã gửi hoặc đã duyệt hồ sơ**, hồ sơ biến khỏi danh sách thẩm định | QLCL ở Phạm vi áp dụng. Bộ tiêu chí thì chặn đúng | `server/policy.js:404-409` không xét hồ sơ đã khóa; `pages/Review.jsx:252` | Chạy lại |
| N7 | Logic | **Lưu quy trình mà máy chủ từ chối thì mất hết bản vẽ**, không hoàn tác được | Hai người cùng vẽ một kỳ, hoặc kỳ vừa bị chốt | `pages/Flow.jsx:75-81` xóa bản nháp trước khi máy chủ nhận | Chạy lại |
| N8 | Logic | **Kỳ đã chốt vẫn đổi được mức, tỷ lệ Đạt, hạn, tên** | Mở Sửa kỳ trước khi người khác chốt, rồi Lưu | `server/policy.js:378-399` chỉ chặn quy trình và quy tắc làm chung | Chạy lại |
| N9 | Logic | **Nâng mức phải đánh giá sau khi hồ sơ đã duyệt thì vẫn chốt được kỳ còn thiếu kết quả** | Kỳ Mức 1 đã duyệt, sửa thành cả ba mức, Chốt kỳ | `lib/dossier.js:405-412` chỉ đếm hồ sơ đã duyệt | Chạy lại |
| N10 | Logic | **Lọc theo mức ở Báo cáo không lọc số tổng**, bản báo cáo chốt lưu luôn số sai dưới nhãn "Mức 1" | Báo cáo: chọn Mức 1, Chốt báo cáo kỳ | `pages/Reports.jsx:156, 181-188, 313` | Chạy lại |
| N11 | Logic | **Xóa được văn bản đang làm căn cứ cho tiêu chí Đạt**, không cảnh báo, tiêu chí vẫn Đạt. Nhân viên cũng xóa được văn bản đã ban hành của khoa | Văn bản: Xóa | `pages/Documents.jsx:203`, `server/policy.js:160-161` | Chạy lại |
| N12 | Chức năng | **Bản sao lưu trên 300 MB (khoảng 225 MB minh chứng) không khôi phục được**, lúc sao lưu không cảnh báo | Hệ thống: Khôi phục | `server/app.js:299` | Đọc mã |
| N13 | Chức năng | **Một tệp minh chứng không đọc được thì bản sao lưu bỏ hết mọi tệp**, hộp hỏi không nói rõ | Hệ thống: Sao lưu | `lib/files.js:56`, `pages/System.jsx:91-101` | Đọc mã |
| N14 | Bảo mật | **Chấm độc lập bị lộ kết quả đang giấu** qua mô tả công việc "Khoảng trống: …" | Khoa A giao việc ở tiêu chí Không đạt, khoa B chưa chấm vẫn đọc được | `lib/view.js:89` chỉ giấu việc có phần khắc phục | Chạy lại |
| N15 | Bảo mật | **Nhân viên sửa được lời trao đổi đứng tên trưởng khoa, nộp được báo cáo trống** (API) | Gửi thẳng bản ghi công việc của mình | `server/policy.js:47, 512` | Chạy lại |
| N16 | Logic | **Bỏ qua được bước quyết định khắc phục** khi người được giao đã nghỉ: hồ sơ đi tiếp với 0 việc khắc phục | Quy trình riêng, xóa lãnh đạo của bước, Giám đốc bấm thay | `lib/dossier.js:196, 225` | Chạy lại |
| N17 | Logic | **Việc khắc phục giao cho người đã bị xóa**, không ai thấy trong Việc của tôi | Khoa đề xuất người phụ trách, người đó bị xóa, Giám đốc quyết định khắc phục | `components/TaskModal.jsx:61`, `store.jsx:679` | Chạy lại |
| N18 | Logic | **Tiêu chí đang có việc hỗ trợ thì không được giao việc khắc phục**, trang Nguy cơ vẫn ghi "Đang thực hiện" | Khoa nhờ hỗ trợ tiêu chí Không đạt, Giám đốc quyết định khắc phục | `lib/dossier.js:76-79` tính cả việc hỗ trợ | Chạy lại |

## 2. Trung bình

### Nhiều phân hệ cùng bị
1. Bấm Escape hoặc ra ngoài hộp thoại là mất nội dung đang gõ, không hỏi: lập và sửa kỳ, phân công trong khoa, nhờ hỗ trợ, vướng mắc, trả lại, quyết định khắc phục, xác nhận hiệu quả, văn bản, số liệu, chốt báo cáo, nhân sự. `components/ui.jsx:34-47`
2. Hai người lưu cùng lúc thì người sau mất phần vừa nhập: nhân sự, văn bản, buổi tập huấn (hai buổi khác nhau cũng bị coi là trùng). `lib/sync.js:58`, `components/Trainings.jsx`, `pages/Documents.jsx`
3. Bấm thông báo hoặc liên kết trỏ về trang đang mở thì bộ lọc, thẻ không đổi. `pages/Assign.jsx:33`, `pages/UnitSpace.jsx:23, 201`

### Kỳ đánh giá, quy trình
4. Tỷ lệ sai ở Mức 3 rồi đổi sang Mức 1: nút Lưu khóa mà không còn ô để sửa. `lib/rules.js:145-147`, `components/Rounds.jsx:373`
5. Đổi kỳ ở đầu trang không đổi sơ đồ khi địa chỉ có `?r=`, dễ sửa nhầm kỳ. `pages/Flow.jsx:19`, `components/Rounds.jsx:52`
6. Câu dài ở "chỗ cần sửa" làm cả trang cuộn ngang 86 px ở màn 1440. `index.css:475`, `pages/Flow.jsx:233`
7. Mở kỳ khi bản vẽ chưa lưu: hộp thoại nói "Kỳ chưa vẽ quy trình", kỳ chạy theo bước mặc định. `components/Rounds.jsx:315, 351`

### Phân công
8. Đổi chủ trì sang khoa khác rồi đổi lại thì xác nhận cũ ở từng tiêu chí sống lại, khoa làm được khi chưa gửi phân công. `store.jsx:75-79, 318-322`, `lib/resp.js:87`
9. Bấm đúp "Gửi" thì QLCL nhận luôn thay khoa, vì nút "Nhận" hiện đúng chỗ đó. `components/AckControl.jsx:32-41`
10. Đường dẫn dài trong yêu cầu của QLCL làm trang tiêu chuẩn tràn ngang hơn 400 px. `index.css:1138`

### Không gian khoa, công việc
11. Nhân viên tạo được việc giao cho Giám đốc nếu gắn tiêu chuẩn khoa chủ trì (API). `server/policy.js:55-58`
12. Đang gõ trong Chi tiết công việc, bấm sang việc cấp trên hoặc việc con thì mất hết. `components/TaskModal.jsx:281`, `components/TaskFlow.jsx:259`, `pages/Tasks.jsx:20-25`
13. Biểu mẫu sửa việc cho chọn "Chờ nghiệm thu" khi chưa có kết quả, minh chứng (Kanban thì chặn đúng). `components/TaskModal.jsx:134-136`
14. Giao được việc có ngày bắt đầu sau hạn. `components/TaskModal.jsx:195, 482-485`
15. Yêu cầu hỗ trợ bị từ chối chờ phân xử không có trong Việc của tôi của QLCL. `lib/mywork.js:105-109`
16. Người phối hợp thấy việc ở "Cần làm" nhưng không có nút nào để làm. `lib/mywork.js:25-34`
17. Bấm ô số liệu ở Không gian khoa không thấy gì đổi vì bảng nằm dưới màn hình, trang không cuộn tới. `pages/UnitSpace.jsx:119-140, 199`
18. Số "hỗ trợ" không khớp: ô ghi 0, thẻ ghi 1, dòng phụ và Excel ghi 167. `pages/UnitSpace.jsx:34, 137-139, 206`, `lib/unitReport.js:64-65`

### Tự đánh giá
19. Khoa chủ trì bỏ chấm thì điểm đã khóa của khoa chấm độc lập mở lại, khoa kia sửa cho khớp được. `lib/coop.js:150`
20. Khoa chấm độc lập không phải khoa hỗ trợ không thấy nhãn khóa, bấm mới báo "Chưa lưu". `pages/UnitChecks.jsx:293`
21. Chấm Đạt được với 12/10 mẫu, chỉ bị chặn lúc gửi hồ sơ. `lib/rules.js:56`
22. Đổi phương pháp sang "Tuân thủ" thì mất kết quả Đạt mà không báo. `lib/rules.js:58, 64`
23. Nút "Bỏ lọc" ở Tiêu chuẩn, tiêu chí không có tác dụng. `pages/Standards.jsx:119`
24. Tìm kiếm có dấu cách đầu hoặc cuối ra 0 kết quả, cả ở Công việc. `pages/Standards.jsx:68, 79`, `pages/Tasks.jsx:30`

### Thẩm định, khắc phục
25. Người thực hiện thuộc Phòng QLCL tự nghiệm thu việc khắc phục của mình. `lib/perm.js:109`
26. Xóa người đang là đầu mối, thẩm định viên, người hỗ trợ, lãnh đạo chỉ đạo mà không cảnh báo; hồ sơ của thẩm định viên đó kẹt, không ai được nhắc phân lại. `pages/People.jsx:55-60`, `pages/Review.jsx:54`, `lib/mywork.js:56`
27. Phân công thẩm định được cho Quản trị hệ thống, người này không mở được hồ sơ. `components/Dossier.jsx:654`, `lib/dossier.js:289`
28. Người thực hiện gỡ phần khắc phục để khỏi cần minh chứng (API). `lib/taskflow.js:120`, `server/policy.js`
29. QLCL xóa được hồ sơ đã phê duyệt, kể cả ở kỳ đã chốt (API). `server/policy.js` (`checkDossier`)

### Tổng quan, báo cáo, văn bản, số liệu
30. Bấm số ở Tổng quan ra danh sách khác số: 63 việc ra 78, 18 nguy cơ cao ra 201, 24 tiêu chuẩn ra 226 tiêu chí. `pages/Dashboard.jsx:59, 61, 146, 295`, `pages/Progress.jsx:25`, `pages/Standards.jsx:57`
31. In báo cáo A4 dọc ra giao diện điện thoại, bảng vỡ thành thẻ. `index.css:606, 1070`
32. Mục nguy cơ cao trong báo cáo bị cắt ở 40 dòng, không báo. `pages/Reports.jsx:342`
33. "Hồ sơ chậm" bỏ qua lọc ưu tiên và đếm dòng nhắc thay vì hồ sơ. `pages/Reports.jsx:161, 386`
34. Kỳ chỉ xét Mức 1 nhưng số nguy cơ cao gồm cả Mức 2, 3. `pages/Reports.jsx:97, 160`
35. Đổi hạn mốc nhưng dòng thời gian vẫn ghi ngày cũ. `pages/Roadmap.jsx:90`
36. Số liệu "1.500" bị hiểu là 1,5. `lib/metrics.js:4`

### Quản trị, hệ thống
37. Xóa nhân sự làm Lịch sử mất tên người làm, dòng xóa không ghi xóa ai. `store.jsx:683, 712`
38. Lịch sử chỉ hiện 300 dòng, Excel và bản sao lưu chỉ 1.000 dòng, không báo bị cắt. `pages/System.jsx:76`, `server/app.js:111`
39. Nhân viên ghi được dòng nhật ký giả "Phê duyệt hồ sơ…" (API). `server/app.js:73, 102`
40. Nút "Xóa và bắt đầu dữ liệu thật" ở dải thông báo để sót tệp minh chứng. `App.jsx:267`
41. Trưởng đơn vị được cấp quyền quản lý tài khoản thấy nút Sửa, Xóa với Quản trị hệ thống, lưu thì bị từ chối và mất phần nhập. `pages/People.jsx:149`
42. Máy chủ nhận phân công có khoa, đầu mối không tồn tại, hạn sai (API). `server/policy.js:266-285`

## 3. Thấp

### Kỳ đánh giá, quy trình
1. Xóa hoặc đổi "Khoa chủ trì" thì bước đầu hiện sai người gửi, vẫn báo "Sơ đồ đã đủ". `pages/Flow.jsx:260-264, 802`, `lib/flow.js:237-241`
2. Kéo thẻ sát mép trái thì mũi tên nằm ngoài khung, chữ đè lên thẻ. `pages/Flow.jsx:340`, `lib/flowline.js:27, 160`
3. Dời chữ bằng phím ↓ ở mũi tên đi lên thì chữ chạy lên. `pages/Flow.jsx:400`
4. Kỳ vừa bị chốt khi đang vẽ dở vẫn hiện nút Lưu quy trình. `pages/Flow.jsx:36, 101-110`
5. Kỳ có bản vẽ dở đã bị xóa, trình duyệt vẫn hỏi "rời trang". `pages/Flow.jsx:12-14`
6. Máy chủ nhận kỳ tên trống, ngày sai, ngày ngược (API). `server/policy.js:378-399`
7. Nút Chọn và Mở kỳ dính liền nhau. `components/Rounds.jsx:169-179`

### Phân công
8. Bản đồ tải việc: bấm ô số liệu không thấy gì. `pages/Assign.jsx:236, 242`
9. Ô "Mức / tiêu chí tách riêng" đếm cả tiêu chí khoa trả lại. `pages/Assign.jsx:70, 91`
10. Thêm hàng loạt khoa hỗ trợ trùng khoa chủ trì vẫn ghi dữ liệu, không báo. `pages/Assign.jsx:115-125`
11. Nhận ngày đã qua mà không cảnh báo: hạn phân công, hạn mục tiêu, hạn hỗ trợ, hạn thẩm định. `components/RespModal.jsx:141`, `components/Work.jsx:375, 433`, `pages/Review.jsx:127-157`, `components/Dossier.jsx:650-680`

### Không gian khoa, công việc
12. Chuông vẫn báo quá hạn cho việc đã nộp. `lib/work.js:355-357`
13. Bấm ô "Đã có đầu mối" rồi "Mục tiêu chủ trì" ra bảng trống. `pages/UnitSpace.jsx:119, 126`
14. Minh chứng đường dẫn chỉ có tên, không có địa chỉ, vẫn nộp được. `lib/report.js:19, 35, 45`
15. Ô "Cần xử lý" ghi 7 nhưng dòng phụ chỉ cộng được 6. `pages/UnitSpace.jsx:57, 131`
16. Mở liên kết tới việc đã xóa không báo gì. `pages/Tasks.jsx:22-25`

### Tự đánh giá
17. Khoảng trống tự ghi giữ số mẫu cũ khi sửa mẫu. `lib/rules.js:64-67`
18. Bỏ chấm xong vẫn hiện "Khoa đã duyệt". `store.jsx:165-178`
19. Ô số mẫu hiện -5 hoặc 3.9 trong khi lưu 0 hoặc 3. `pages/StandardDetail.jsx:434-446`
20. 39/49 mẫu hiện "80%" kèm "Dưới ngưỡng 80%". `lib/rules.js:257`
21. Lọc theo mức không tác dụng ở thẻ "Theo tiêu chuẩn". `pages/Standards.jsx:49, 161`
22. Đang gõ báo cáo mà tải lại trang thì mất chữ, không cảnh báo. `lib/sync.js:190`

### Thẩm định, khắc phục
23. "Yêu cầu chung" khi trả tiêu chí gửi trước không hiện ở Nội dung cần bổ sung. `lib/dossier.js:389-394`
24. Nút "Trả bổ sung" mờ ở trạng thái Chờ thẩm định, không nói vì sao. `components/Dossier.jsx:317, 350`
25. Hộp Quyết định khắc phục trên điện thoại: chữ tiêu chí bị bóp còn cột khoảng 100 px. `components/Dossier.jsx:630-644`, `index.css:775, 1110`
26. Máy chủ nhận "chưa hiệu quả" mà việc vẫn Hoàn thành (API). `server/policy.js:454-463`

### Tổng quan, báo cáo, văn bản, số liệu
27. Nhập trùng chỉ số cùng kỳ không cảnh báo. `lib/metrics.js:14`, `lib/roadmap.js:109`
28. Đường dẫn văn bản thiếu `https://` mở sai trang. `pages/Documents.jsx:194`
29. Thẻ Còn thiếu: Xuất Excel lại tải sổ đăng ký. `pages/Documents.jsx:73-82`
30. "Sắp đến hạn rà soát" tính cả văn bản đã quá hạn, không bấm được. `pages/Documents.jsx:55`
31. Ô thống kê văn bản cộng dồn với bộ lọc cũ, ra danh sách trống. `pages/Documents.jsx:102-105`
32. Hướng dẫn nói chỉ văn bản đã ban hành mới cho Đạt, nhưng dự thảo vẫn được nhận. `pages/Documents.jsx:67`, `lib/rules.js:59-60`
33. Không có cách xóa mốc thêm nhầm. `pages/Roadmap.jsx`

### Quản trị, hệ thống
34. Ghi được bản ghi làm chung rỗng, cả cho đơn vị không tồn tại (API). `server/policy.js:167, 348`
35. Khôi phục tệp hỏng báo lỗi kỹ thuật tiếng Anh (dữ liệu cũ vẫn an toàn). `pages/System.jsx:138-150`
36. Đối chiếu hiện chữ nội bộ: member, leadId, perms. `components/History.jsx:13`
37. Nhãn "tên mặc định" mất khi chỉ sửa điện thoại. `store.jsx:674`
38. Đổi vai trò vẫn giữ quyền riêng trùng vai trò mới. `components/Account.jsx:233`
39. Phím Tab thoát khỏi hộp thoại ra trang nền. `components/ui.jsx:34-48`
40. Hết phiên lúc cấp tài khoản chỉ báo "Chưa đăng nhập", hộp đăng nhập lại hiện chậm tới 15 giây. `lib/sync.js:28`
41. Đăng xuất khi mất mạng báo "Failed to fetch". `App.jsx:210`
42. Đổi tên khoa thì nhật ký yêu cầu hỗ trợ vẫn ghi tên cũ (`store.jsx:421`); mã khoa đã đổi đi vẫn báo "Mã đã tồn tại" (`pages/Units.jsx:68`)
43. Lịch sử lọc không ra thì trống trơn, không có dòng báo. `components/History.jsx:106`

## 4. Cần người quyết, chưa tính là lỗi

**Đã quyết và sửa ngày 02/01/2027.** Dữ liệu lưu trước đó giữ nguyên.

| Điểm | Nay |
|---|---|
| Nhận thay khoa | Bỏ nút. Chỉ trưởng đơn vị chủ trì nhận hoặc trả lại |
| Thẩm định viên cùng khoa chủ trì | Không chọn được, trừ người có quyền thẩm định ở Phòng QLCL |
| Nguy cơ Rất cao | Hạn khắc phục không quá 30 ngày kể từ ngày đặt hạn |
| Người làm việc con | Không xác nhận hiệu quả của việc cha |
| Việc khắc phục Giám đốc giao | Trưởng khoa không xóa, không đổi hạn; vẫn sửa phần khác và nghiệm thu |
| Việc mới | Chỉ nhận Chưa bắt đầu hoặc Đang thực hiện |
| Hỗ trợ đã được QLCL yêu cầu thực hiện | Không từ chối lại được |
| Báo cáo | Đợt phân loại không chốt được; kỳ đã chốt không lấy công việc, tiến độ hiện tại |
| Tập huấn | Buổi sau hôm nay ghi "dự kiến", chưa tính |
| Email, điện thoại, mật khẩu | Sai dạng thì không lưu (điện thoại 3 đến 15 số, nhận số máy lẻ); mật khẩu mới phải khác mật khẩu hiện tại |

Nội dung lúc kiểm thử:

- QLCL, Ban Giám đốc có nên có nút "Nhận" thay khoa không? Bỏ nút này thì hết luôn lỗi bấm đúp (Trung bình 9).
- Phân công từng hồ sơ cho phép chọn nhân viên cùng khoa chủ trì làm thẩm định viên; README chỉ cấm khi phân công chéo hàng loạt.
- Tiêu chí nguy cơ Rất cao: khoa đề xuất hạn quá 30 ngày thì giữ hạn đề xuất; README đọc được theo cả hai cách.
- Người làm việc con xác nhận được hiệu quả của việc cha.
- Trưởng khoa xóa được việc khắc phục Giám đốc giao và lùi hạn.
- Trưởng khoa giao việc mới với trạng thái "Hoàn thành" thì lưu 100% dù chưa bước nào xong.
- QLCL đã yêu cầu thực hiện hỗ trợ, khoa kia vẫn từ chối lại được.
- Báo cáo của kỳ đã chốt vẫn lấy công việc đang mở hiện tại; đợt phân loại chốt được báo cáo toàn số 0.
- Buổi tập huấn ngày tương lai vẫn tính là đã tập huấn.
- Email, điện thoại sai dạng vẫn lưu; mật khẩu mới trùng mật khẩu cũ vẫn nhận.

## 5. Chạy đúng

- 86 test sẵn có đều đạt, build thành công.
- Xếp mức và phần trăm của 112 tiêu chuẩn khớp khi tính lại độc lập; số Đạt, Không đạt, chưa chấm khớp dữ liệu gốc.
- Chuỗi giao việc Giám đốc → trưởng khoa → tổ trưởng → nhân viên → nghiệm thu; gửi hồ sơ từng phần và cả hồ sơ, trả bổ sung, phê duyệt; một hồ sơ chạy trọn qua quy trình vẽ riêng.
- Ma trận trang theo 11 vai trò; chặn đọc, ghi, tải tệp vượt quyền, trừ các lỗi ghi (API) ở trên.
- Sao lưu rồi khôi phục giống hệt 2.341 bản ghi; mất mạng rồi tự gửi lại; khóa sau 5 lần đăng nhập sai.
- Nhập, xuất Excel bộ tiêu chí, kể cả tệp sai.

## 6. Chưa thử

- Trình duyệt khác Edge, cảm ứng thật, kéo thả Kanban và kéo người vào thẻ quy trình bằng chuột thật.
- Mở tệp bằng Excel thật, in ra giấy.
- HTTPS qua proxy, `setup.sh`, `deploy.sh`, nhiều người dùng đồng thời với tải lớn.
- Kết quả khôi phục bản sao lưu trên 300 MB trên giao diện (Edge tắt giữa chừng, chưa rõ nguyên nhân).
- Chốt kỳ sau khi mọi hồ sơ được duyệt qua giao diện từ đầu đến cuối; bước quy trình cần "tất cả" đồng ý.
- Giám đốc bấm Nghiệm thu; chèn bảng, liên kết trong trình soạn thảo; mở khóa điểm chấm độc lập khi hồ sơ bị trả lại; việc giao từ mốc, từ ý kiến chỉ đạo.
