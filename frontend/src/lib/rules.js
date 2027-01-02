// Quy tắc đánh giá theo mục 5 của TCCS 01:2026/BYT
import { STANDARDS, STD_BY_CODE, critKey } from '../data/catalog.js'

export const RESULTS = {
  dat: { label: 'Đạt', short: 'Đ', color: 'var(--good)' },
  khongdat: { label: 'Không đạt', short: 'KĐ', color: 'var(--critical)' },
}

export const FREQ = ['Hiếm khi xảy ra', 'Thỉnh thoảng xảy ra', 'Có thể xảy ra', 'Hầu hết xảy ra', 'Chắc chắn xảy ra']
export const IMPACT = ['Không ảnh hưởng', 'Nhỏ', 'Trung bình', 'Lớn', 'Nghiêm trọng']
export const IMPACT_HINT = [
  'Không ảnh hưởng',
  'Không gây hậu quả đáng kể, chỉ cần can thiệp đơn giản',
  'Hậu quả mức trung bình, phải điều trị',
  'Phải nhập viện hoặc kéo dài thời gian điều trị',
  'Tử vong, thương tật/ảnh hưởng nghiêm trọng lâu dài',
]

// Bảng 3 – Ma trận đánh giá nguy cơ (hàng: tần suất 1..5, cột: hậu quả 1..5)
const T = 'thap', TB = 'tb', C = 'cao', RC = 'ratcao'
export const RISK_MATRIX = [
  [T, T, TB, TB, C],
  [T, T, TB, C, RC],
  [T, TB, C, C, RC],
  [TB, TB, C, RC, RC],
  [TB, TB, C, RC, RC],
]
export const RISK = {
  thap: { label: 'Thấp', color: 'var(--good)' },
  tb: { label: 'Trung bình', color: 'var(--warning)' },
  cao: { label: 'Cao', color: 'var(--serious)' },
  ratcao: { label: 'Rất cao', color: 'var(--critical)' },
}
export function riskOf(freq, impact) {
  if (!freq || !impact) return null
  return RISK_MATRIX[freq - 1][impact - 1]
}
export const isHighRisk = (r) => r === 'cao' || r === 'ratcao'

// Phương pháp đánh giá tiêu chí (mục 5.2)
export const METHODS = {
  vanban: { label: 'Văn bản', hint: 'Đạt khi có gắn văn bản đáp ứng tiêu chí' },
  tuanthu: { label: 'Tuân thủ (lấy mẫu)', hint: 'Đạt khi từ 80% số mẫu đáp ứng và có bằng chứng triển khai' },
  quansat: { label: 'Quan sát thực tế', hint: 'Ghi khu vực đã quan sát, ảnh hoặc biên bản' },
}
export const SAMPLE_MIN = 1
export const SAMPLE_PASS = 0.8

// a: phần chấm, w: phần đầu mối đã nộp (state.work); minh chứng dạng tệp, đường dẫn, ghi chú chỉ nằm ở w
export const hasBasis = (a, w) => !!(a?.evidence?.trim() || a?.docIds?.length || w?.evidence?.trim() || w?.report?.proofs?.length)

// Khoảng trống máy tự ghi theo số mẫu, '' khi mẫu không dưới ngưỡng
const SAMPLE_GAP = /^Mới có \d+\/\d+ mẫu đáp ứng, dưới ngưỡng 80%\.$/
const sampleGap = (a) => (a.sampleTotal && (a.sampleOk || 0) / a.sampleTotal < SAMPLE_PASS ? `Mới có ${a.sampleOk || 0}/${a.sampleTotal} mẫu đáp ứng, dưới ngưỡng 80%.` : '')

// Lý do tiêu chí chưa được ghi Đạt, hoặc null. result: kết quả phải ghi thay cho Đạt (null = chưa đủ căn cứ để kết luận)
export function passBlock(a, documents) {
  if (isHighRisk(riskOf(a.freq, a.impact))) return { result: 'khongdat', text: 'Nội dung chưa đáp ứng có nguy cơ Cao / Rất cao. Đã khắc phục thì đánh giá lại nguy cơ ở tab Khắc phục.' }
  if (a.sampleOk > a.sampleTotal) return { result: null, text: 'Số mẫu đạt lớn hơn số mẫu đã kiểm.' }
  if (a.sampleTotal && a.sampleOk == null) return { result: null, text: 'Chưa ghi số mẫu đáp ứng.' }
  if (sampleGap(a)) return { result: 'khongdat', text: sampleGap(a) }
  if (a.method === 'tuanthu' && !a.sampleTotal) return { result: null, text: 'Tiêu chí tuân thủ cần ghi số mẫu đã kiểm và số mẫu đáp ứng.' }
  // không đòi văn bản đã ban hành, có số hiệu: thẩm định viên tự xem xét
  if (a.method === 'vanban' && !documents.some((d) => a.docIds?.includes(d.id))) return { result: null, text: 'Tiêu chí văn bản cần gắn ít nhất một văn bản.' }
  return null
}
// Bỏ kết quả Đạt khi căn cứ không còn cho phép; khoảng trống máy tự ghi thì theo số mẫu mới, người dùng tự viết thì giữ
export function settle(a, documents) {
  const block = a.result === 'dat' && passBlock(a, documents)
  const next = block ? { ...a, result: block.result, ...(block.result && !a.gap?.trim() && { gap: block.text }) } : a
  return SAMPLE_GAP.test(next.gap) && next.gap !== sampleGap(next) ? { ...next, gap: sampleGap(next) } : next
}
// Câu báo khi sửa a thành b làm mất kết quả Đạt đang có, hoặc null
export function dropText(a, b, documents) {
  const block = a.result === 'dat' && b.result === 'dat' && passBlock(b, documents)
  return block ? `${block.text} Kết quả Đạt ${block.result ? 'đổi thành Không đạt' : 'bị bỏ, tiêu chí trở về chưa chấm'}.` : null
}

// Văn bản, minh chứng cần rà soát trước khi dùng cho kỳ này
export function docIssues(d, round) {
  return [
    d.reviewAt && !/^\d{4}-/.test(d.reviewAt) && 'Hạn rà soát sai', // bản cũ tính hạn khi năm còn gõ dở
    d.status === 'expired' && 'Hết hiệu lực',
    d.status === 'issued' && d.reviewAt && d.reviewAt < todayISO() && 'Quá hạn rà soát',
    d.roundId && d.roundId !== round && 'Sai kỳ',
  ].filter(Boolean)
}

// Đợt phân loại (kind 'assign') chỉ xác định phạm vi và giao trách nhiệm, không chấm điểm, không có hồ sơ
export const isScoring = (round) => round?.status === 'open' && round.kind !== 'assign'

// Quyết định phạm vi của tiêu chuẩn trong một kỳ; kỳ chưa có quyết định thì coi là áp dụng.
// Dữ liệu cũ chỉ lưu một quyết định (applicable, scope): còn hiệu lực ở kỳ đã ghi, hoặc ở mọi kỳ nếu không ghi kỳ.
export function scopeOf(o, round) {
  if (o?.scopes?.[round]) return o.scopes[round]
  if (o && 'applicable' in o && (!o.scope?.roundId || o.scope.roundId === round)) return { ...o.scope, applicable: o.applicable !== false }
  return { applicable: true }
}

// Mọi tiêu chí của một tiêu chuẩn: nguyên văn TCCS, kèm phần bệnh viện sửa hoặc bổ sung ghi ở
// overrides[mã].crits = { [số tiêu chí]: { text, basis, by, at } }, tiêu chí bổ sung có thêm level và skip (các kỳ không tính).
// Tra tiêu chí theo số luôn dùng hàm này, không đọc thẳng std.criteria. round: chỉ lấy tiêu chí có trong kỳ đó.
const merged = new WeakMap() // giữ nguyên đối tượng tiêu chí giữa các lần gọi để so sánh bằng includes được
export function allCrits(std, overrides, round) {
  const own = overrides?.[std.code]?.crits
  if (!own) return std.criteria
  if (!merged.has(own)) {
    const added = Object.keys(own).map(Number).filter((no) => !std.criteria.some((c) => c.no === no))
    merged.set(own, [...std.criteria.map((c) => (own[c.no] ? { ...c, ...own[c.no] } : c)), ...added.map((no) => ({ no, added: true, ...own[no] }))])
  }
  return round ? merged.get(own).filter((c) => !c.skip?.includes(round)) : merged.get(own)
}
export const critOf = (overrides, code, no) => allCrits(STD_BY_CODE[code], overrides).find((c) => c.no === no)
export const critSource = (c) => (c.added ? 'bệnh viện bổ sung' : `tr. ${c.page}${c.at ? ', đã sửa' : ''}`)

// Tiêu chí còn áp dụng của một tiêu chuẩn trong một kỳ; mọi nơi hiển thị, đếm tiêu chí đều lấy từ đây.
// Tiêu chí tắt riêng ghi ở overrides[mã].off[kỳ] = { [số tiêu chí]: { basis, by, at } }
export function critsOf(std, overrides, round) {
  const o = overrides?.[std.code]
  if (!scopeOf(o, round).applicable) return []
  const off = o?.off?.[round]
  const all = allCrits(std, overrides, round)
  return off ? all.filter((c) => !off[c.no]) : all
}

export const QUALITY = {
  thieu: { label: 'Chưa đủ dữ liệu', short: 'Chưa đủ dữ liệu', rank: -1 },
  none: { label: 'Chưa đạt mức', short: 'Chưa đạt', rank: 0 },
  tc: { label: 'Mức Chất lượng Tiêu chuẩn', short: 'Tiêu chuẩn', rank: 1 },
  nc: { label: 'Mức Chất lượng Nâng cao', short: 'Nâng cao', rank: 2 },
  xs: { label: 'Mức Chất lượng Xuất sắc', short: 'Xuất sắc', rank: 3 },
  // không còn tiêu chí nào áp dụng: trình bày riêng, không tính vào mức bệnh viện
  kad: { label: 'Không áp dụng toàn bộ', short: 'Không áp dụng', rank: 4 },
}
export const belowStandard = (q) => QUALITY[q].rank < 1

export const blank = () => ({ total: 0, dat: 0, khongdat: 0, chua: 0 })
export function add(a, b) {
  const r = blank()
  for (const k in r) r[k] = a[k] + b[k]
  return r
}
const enough = (c) => c.chua === 0
// Ngưỡng theo TCCS (%): Đạt tối thiểu, Không đạt tối đa
const TCCS_RATE = { pass: 80, fail: 5 }
export const passOk = (c, { pass, fail }) => c.dat * 100 >= pass * c.total && c.khongdat * 100 <= fail * c.total
// Ngưỡng từng mức của đợt: { [mức]: { pass, fail } }. Đợt tự đặt ở round.pass, round.fail = { [mức]: % }; mức không ghi hoặc đợt không đánh giá thì theo TCCS.
// Chỉ đặt % Đạt thì không xét % Không đạt (100)
export const passOf = (round) =>
  Object.fromEntries(
    [1, 2, 3].map((l) => {
      const [pass, fail] = l <= (round?.target || 3) ? [round?.pass?.[l], round?.fail?.[l]] : []
      return [l, { pass: pass ?? TCCS_RATE.pass, fail: fail ?? (pass == null ? TCCS_RATE.fail : 100) }]
    }),
  )
// mức không đánh giá thì không xét, ô của mức đó không hiện để sửa
const rateOk = (o, min, target = 3) => o == null || (typeof o === 'object' && Object.entries(o).every(([l, v]) => ['1', '2', '3'].includes(l) && Number.isFinite(v) && (l > target || (Number.isInteger(v) && v >= min && v <= 100))))
export const passIssue = (round) =>
  !rateOk(round.pass, 1, round.target) ? 'Tỷ lệ cần đạt của mỗi mức phải là số nguyên từ 1 đến 100' : !rateOk(round.fail, 0, round.target) ? 'Tỷ lệ Không đạt tối đa của mỗi mức phải là số nguyên từ 0 đến 100' : null
// Số liệu chỉ của các mức đợt phải đánh giá. H: hospitalStats
export const targetTotals = (H, round) => [1, 2, 3].filter((l) => l <= (round?.target || 3)).map((l) => H.byLevel[l]).reduce(add)
export const passText = ({ pass, fail }) => `Đạt ≥ ${pass}%${fail < 100 ? `, Không đạt ≤ ${fail}%` : ''}`

// Thống kê một tiêu chuẩn trong một kỳ đánh giá. pass: passOf(kỳ)
export function standardStats(std, assess, overrides, round, pass = passOf()) {
  const lv = { 1: blank(), 2: blank(), 3: blank() }
  for (const c of critsOf(std, overrides, round)) {
    const a = assess?.[critKey(std.code, c.no)]
    const L = lv[c.level]
    L.total++
    if (a?.result) L[a.result]++
    else L.chua++
  }
  const all = add(add(lv[1], lv[2]), lv[3])
  const l12 = add(lv[1], lv[2])
  // mức nào còn tiêu chí chưa chấm thì chưa được xét mức đó
  let quality = 'none'
  if (!all.total) quality = 'kad'
  else if (!enough(lv[1])) quality = 'thieu'
  else if (passOk(lv[1], pass[1])) {
    quality = 'tc'
    if (enough(lv[2]) && passOk(l12, pass[2])) {
      quality = 'nc'
      if (enough(lv[3]) && l12.dat === l12.total && passOk(lv[3], pass[3])) quality = 'xs'
    }
  }
  const assessed = all.total - all.chua
  return {
    lv,
    all,
    quality,
    assessedPct: all.total ? assessed / all.total : 0,
    passPct: all.total ? all.dat / all.total : 0,
    complete: enough(all),
  }
}

// Xếp mức chất lượng bệnh viện = mức thấp nhất trong các tiêu chuẩn được áp dụng (5.4)
// round: kỳ đang tính, để biết tiêu chuẩn nào áp dụng; stds: chỉ tính trên các tiêu chuẩn này (lọc theo đơn vị, ưu tiên); pass: passOf(kỳ)
export function hospitalStats(assess, overrides, round, stds = STANDARDS, pass) {
  const per = {}
  const dist = { thieu: 0, none: 0, tc: 0, nc: 0, xs: 0, kad: 0 }
  let totals = blank()
  const byLevel = { 1: blank(), 2: blank(), 3: blank() }
  let applicableStd = 0
  let hospital = 'kad'
  for (const s of stds) {
    const st = standardStats(s, assess, overrides, round, pass)
    per[s.code] = st
    if (!scopeOf(overrides?.[s.code], round).applicable) continue
    dist[st.quality]++
    if (st.quality !== 'kad') applicableStd++
    if (QUALITY[st.quality].rank < QUALITY[hospital].rank) hospital = st.quality
    totals = add(totals, st.all)
    for (const l of [1, 2, 3]) byLevel[l] = add(byLevel[l], st.lv[l])
  }
  return { per, dist, totals, byLevel, hospital, applicableStd }
}

export const TASK_STATUS = {
  todo: { label: 'Chưa bắt đầu', color: 'var(--neutral)' },
  doing: { label: 'Đang thực hiện', color: 'var(--blue)' },
  review: { label: 'Chờ nghiệm thu', color: 'var(--warning)' },
  done: { label: 'Hoàn thành', color: 'var(--good)' },
}
export const TASK_PRIORITY = {
  high: { label: 'Cao' },
  normal: { label: 'Bình thường' },
  low: { label: 'Thấp' },
}

// Ngày theo giờ Việt Nam, không theo múi giờ của máy: máy chủ chạy trong Docker dùng giờ UTC
export const dayOf = (at) => new Date(new Date(at).getTime() + 7 * 3600000).toISOString().slice(0, 10)
export const todayISO = () => dayOf(Date.now())
export function isOverdue(t) {
  return t.status !== 'done' && t.due && t.due < todayISO()
}
export function daysLeft(due) {
  if (!due) return null
  const d = (new Date(due + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000
  return Math.round(d)
}
export function shiftDay(iso, n) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
// Cùng ngày ở tháng m (từ 0, được âm hoặc quá 11) của năm y; tháng ngắn hơn thì lấy ngày cuối tháng
export const toMonth = (iso, y, m) => new Date(Date.UTC(y, m, Math.min(iso.slice(8), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10)
// Hạn rà soát tính sẵn: 2 năm sau ngày ban hành. Năm đang gõ dở (0002, 0020…) thì chưa tính
export const reviewDate = (issuedAt) => (issuedAt >= '1900' ? toMonth(issuedAt, Number(issuedAt.slice(0, 4)) + 2, Number(issuedAt.slice(5, 7)) - 1) : '')
// Ngày cách iso n ngày làm việc. shortcut: chỉ bỏ thứ Bảy, Chủ nhật, thêm danh sách ngày lễ khi cần tính chính xác
export function addWorkdays(iso, n) {
  const d = new Date(dayOf(iso) + 'T00:00:00Z')
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (d.getUTCDay() % 6) n--
  }
  return d.toISOString().slice(0, 10)
}
export function fmtDate(iso) {
  if (!iso) return ''
  const [y, m, d] = (iso.length > 10 ? dayOf(iso) : iso).split('-')
  return `${d}/${m}/${y}`
}
export function fmtDateTime(iso) {
  if (!iso) return ''
  const dt = new Date(iso)
  return dt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
}
export const pct = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`
// Tỷ lệ đem so với ngưỡng: giữ một chữ số lẻ và cắt phần sau, để 39/49 không hiện thành 80%
export const rateText = (x) => `${Math.floor(x * 1000 + 1e-6) / 10}%`
