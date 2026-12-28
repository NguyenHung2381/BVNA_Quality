// Số liệu tổng hợp nhận từ HIS/EMR, kho văn bản, đơn vị. Còn vướng mục nào thì nằm trong danh sách rà soát, chưa được xác nhận để dùng.
export const METRIC_SOURCES = ['HIS', 'EMR / hồ sơ bệnh án', 'LIS / PACS', 'Kho văn bản', 'Báo cáo của đơn vị', 'Khác']

const num = (v) => (/^\d+([.,]\d+)?$/.test(String(v ?? '').trim()) ? Number(String(v).trim().replace(',', '.')) : null)
// Đạt mục tiêu hay chưa; null khi chưa đặt mục tiêu hoặc giá trị không phải số. better 'low': càng thấp càng tốt
export function metricOk(m) {
  const [v, t] = [num(m.value), num(m.target)]
  return v == null || t == null ? null : m.better === 'low' ? v <= t : v >= t
}
const sameMetric = (a, b) => a.unitId === b.unitId && a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
// Lần đo liền trước của cùng chỉ số, cùng đơn vị
export const prevMetric = (list, m) => list.filter((x) => sameMetric(x, m) && x.period && x.period < m.period).sort((a, b) => b.period.localeCompare(a.period))[0]
// Lần đo mới nhất của từng chỉ số
export const latestMetrics = (list) => list.filter((m) => m.period && !list.some((x) => sameMetric(x, m) && x.period > m.period))
export function nextPeriod(p) {
  if (!p) return ''
  const [y, m] = p.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// round: kỳ đánh giá dùng số liệu; period là tháng dạng YYYY-MM
export function metricIssues(m, round) {
  const out = []
  if (!m.source?.trim() || !m.unitId) out.push('Thiếu nguồn')
  if (!m.period) out.push('Thiếu kỳ số liệu')
  else if (round && ((round.start && m.period < round.start.slice(0, 7)) || (round.date && m.period > round.date.slice(0, 7)))) out.push('Sai kỳ')
  if (num(m.value) == null) out.push('Sai định dạng số')
  return out
}
