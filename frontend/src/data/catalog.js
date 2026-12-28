// Danh mục tiêu chuẩn TCCS 01:2026/BYT (trích từ văn bản gốc) + phân công theo Phụ lục 1 của Kế hoạch triển khai
import tccs from './tccs.json' with { type: 'json' }
import plan from './plan.json' with { type: 'json' }

export const META = tccs.meta
export const STANDARDS = tccs.standards
export const UNITS = plan.units
export const DEFAULT_ASSIGN = plan.assign

export const STD_BY_CODE = Object.fromEntries(STANDARDS.map((s) => [s.code, s]))
export const CHAPTER_OPTIONS = Object.entries(META.chapters).map(([k, c]) => [k, `Chương ${k}. ${c.title}`])
export const UNIT_BY_ID = Object.fromEntries(UNITS.map((u) => [u.id, u]))

export const critKey = (code, no) => `${code}#${no}`

export const LEVEL_NAMES = {
  1: 'Mức 1 – Nhận thức và Cấu trúc',
  2: 'Mức 2 – Quy trình và Triển khai',
  3: 'Mức 3 – Kết quả và Thực hành tốt nhất',
}

// Lãnh đạo chỉ đạo theo Phụ lục 1; tên thật nhập trong ứng dụng, không ghi vào mã
export const LEADERS = [
  { id: 'u-gd', name: 'Giám đốc', title: 'Giám đốc' },
  { id: 'u-phuong', name: 'Phó Giám đốc 1', title: 'Phó Giám đốc' },
  { id: 'u-hoa', name: 'Phó Giám đốc 2', title: 'Phó Giám đốc' },
  { id: 'u-tram', name: 'Phó Giám đốc 3', title: 'Phó Giám đốc' },
  { id: 'u-ngoc', name: 'Phó Giám đốc 4', title: 'Phó Giám đốc' },
]

// Lộ trình theo mục "Tiến độ thực hiện" của Kế hoạch
export const DEFAULT_MILESTONES = [
  { id: 'm1', title: 'Ban hành Quyết định thành lập Ban Chỉ đạo, Kế hoạch triển khai; phân công tiêu chuẩn', owner: 'TCCB, QLCL', due: '2026-12-31', label: 'Tháng 12/2026' },
  { id: 'm2', title: 'Phổ biến, tập huấn TCCS 01:2026/BYT cho lãnh đạo đơn vị và Mạng lưới QLCL', owner: 'QLCL; TT Đào tạo & CĐT', due: '2027-01-15', label: 'Trước 15/01/2027' },
  { id: 'm3', title: 'Các đơn vị chủ trì tự đánh giá nền, gửi Phòng QLCL', owner: 'Đơn vị chủ trì', due: '2027-02-28', label: 'Trước 28/02/2027' },
  { id: 'm4', title: 'Thẩm định chéo, tổng hợp kết quả, báo cáo Ban Chỉ đạo; xác định khoảng trống', owner: 'QLCL', due: '2027-03-31', label: 'Trước 31/3/2027' },
  { id: 'm5', title: 'Ban hành chính thức văn bản, quy trình còn thiếu thuộc tiêu chuẩn Ưu tiên 1', owner: 'Đơn vị chủ trì; KHTH, QLCL', due: '2027-06-30', label: 'Trước 30/6/2027' },
  { id: 'm6', title: 'Ban hành văn bản, quy trình còn thiếu thuộc tiêu chuẩn Ưu tiên 2, 3 (yêu cầu Mức 1)', owner: 'Đơn vị chủ trì', due: '2027-09-30', label: 'Trước 30/9/2027' },
  { id: 'm7', title: 'Tự đánh giá lần 2, đánh giá kết quả đạt Mức Chất lượng Tiêu chuẩn', owner: 'Ban Chỉ đạo; QLCL', due: '2027-12-31', label: 'Tháng 11–12/2027' },
  { id: 'm8', title: 'Triển khai các yêu cầu Mức 2, hệ thống chỉ số và đề án cải tiến', owner: 'Các đơn vị', due: '2028-12-31', label: 'Năm 2028' },
  { id: 'm9', title: 'Đánh giá đạt Mức Chất lượng Nâng cao', owner: 'Ban Chỉ đạo', due: '2028-12-31', label: 'Quý IV/2028' },
  { id: 'm10', title: 'Triển khai các yêu cầu Mức 3, hướng tới Mức Chất lượng Xuất sắc', owner: 'Các đơn vị', due: '2030-12-31', label: '2029 – 2030' },
]

// Đợt triển khai tiêu chí, mỗi đợt ứng với một mốc của Kế hoạch và lấy hạn theo mốc đó
export const PHASES = {
  1: { label: 'Mức 1, Ưu tiên 1', milestone: 'm5' },
  2: { label: 'Mức 1, Ưu tiên 2 và 3', milestone: 'm6' },
  3: { label: 'Mức 2', milestone: 'm8' },
  4: { label: 'Mức 3', milestone: 'm10' },
}
// Kỳ tự đánh giá mà Kế hoạch yêu cầu ở từng mốc; điền sẵn khi lập kỳ từ Lộ trình. Hạn gửi hồ sơ sớm hơn hạn mốc để còn thẩm định.
export const ROUND_PLAN = {
  m3: { name: 'Tự đánh giá nền', start: '2027-01-15', date: '2027-02-28', target: 3 },
  m7: { name: 'Tự đánh giá lần 2', start: '2027-11-01', date: '2027-11-30', target: 1 },
  m9: { name: 'Đánh giá Mức Chất lượng Nâng cao', start: '2028-10-01', date: '2028-11-30', target: 2 },
}
export const phaseDue = (state, phase) => [...state.milestones, ...DEFAULT_MILESTONES].find((m) => m.id === PHASES[phase].milestone).due
export const phaseOf = (level, priority) => (level === 1 ? (priority === 1 ? 1 : 2) : level + 1)

// Tiêu chuẩn cần Ban Chỉ đạo xác định phạm vi áp dụng (theo Kế hoạch)
const SCOPE_REVIEW = ['3.3.5', '8.4.4', '8.4.5']
// Rà soát mỗi kỳ: thêm phân cấp chuyên môn 3.1.1 và Chương 8 chuyên khoa
export const SCOPE_CODES = [...new Set(['3.1.1', ...SCOPE_REVIEW, ...STANDARDS.filter((s) => s.chapter === '8').map((s) => s.code)])].sort()

export const TCCS_VERSION = 'TCCS 01:2026/BYT (QĐ 3757/QĐ-BYT ngày 01/12/2026)'

// Tìm kiếm không dấu
export function fold(s) {
  return (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}
