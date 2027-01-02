// Ai xem được gì. Máy chủ lọc dữ liệu trước khi gửi (viewOf); giao diện dùng cùng quy tắc để ẩn trang và tiêu chuẩn.
// Bảng phân công (overrides, resp), danh sách đơn vị và họ tên nhân sự luôn gửi đủ: thiếu thì khoa tính sai ai đang chủ trì.
import { DEFAULT_ASSIGN, STANDARDS, STD_BY_CODE, critKey } from '../data/catalog.js'
import { isBlind, isCheckLocked, isResultLocked, rulesOf, shownChecks } from './coop.js'
import { inFlow } from './flow.js'
import { splitAssessment } from './records.js'
import { canManageAll, canManageOrg, canReview, canSetLead, canViewAll, reviewsWork } from './perm.js'
import { remindersOf } from './remind.js'
import { allCriteriaResp, networkOf, parseKey } from './resp.js'
import { critsOf } from './rules.js'
import { parseCheck } from './unitCheck.js'

// Việc của đơn vị hoặc của chính người này, kèm nhiệm vụ cấp trên và các việc con để tính được tiến độ
function ownTasks(state, u) {
  const staff = new Set(state.people.filter((p) => p.unitId === u.unitId).map((p) => p.id))
  const byId = new Map(state.tasks.map((t) => [t.id, t]))
  const chain = (t) => {
    const out = []
    for (let p = byId.get(t.parentId); p; p = byId.get(p.parentId)) out.push(p)
    return out
  }
  const mine = new Set(
    state.tasks.filter((t) => t.unitId === u.unitId || staff.has(t.assigneeId) || staff.has(t.trackerId) || t.createdBy === u.id || t.ownerId === u.id || t.collaborators?.includes(u.id)),
  )
  return new Set([...mine, ...[...mine].flatMap(chain), ...state.tasks.filter((t) => chain(t).some((p) => mine.has(p)))])
}
const ownSupport = (u, q) => q.fromUnit === u.unitId || q.toUnit === u.unitId || q.assigneeId === u.id || q.createdBy === u.id

// Tiêu chí người này được xem trong kỳ đang chọn: Map mã tiêu chuẩn → Set số tiêu chí, rỗng nếu không tiêu chí nào áp dụng.
// Trưởng đơn vị: phần đơn vị chủ trì, phối hợp, có việc hoặc yêu cầu hỗ trợ; chủ trì cả tiêu chuẩn thì thấy đủ để gửi hồ sơ.
// Tổ trưởng, thành viên: chỉ phần giao cho chính mình (đầu mối, phụ trách khắc phục, công việc, hỗ trợ) và phần đang chờ mình duyệt trong khoa.
// Thẩm định viên thấy cả tiêu chuẩn được phân công.
export function visibleCrits(state, u) {
  const out = new Map()
  // nos trống: giao cả tiêu chuẩn
  const add = (code, nos) => {
    const std = STD_BY_CODE[code]
    if (!std) return
    if (!out.has(code)) out.set(code, new Set())
    for (const c of critsOf(std, state.overrides, state.activeRoundId)) if (!nos?.length || nos.includes(c.no)) out.get(code).add(c.no)
  }
  if (canViewAll(u)) {
    for (const s of STANDARDS) add(s.code)
    return out
  }
  const head = u.role === 'manager'
  if (head) for (const { code } of STANDARDS) if ({ ...DEFAULT_ASSIGN[code], ...state.overrides[code] }.lead === u.unitId) add(code)
  // kỳ bắt khoa hỗ trợ nộp phần của mình thì người trong Mạng lưới QLCL của khoa nộp được nên cũng phải thấy tiêu chí
  const inNet = state.rounds.some((r) => r.rules) && networkOf(state, u.unitId).some((p) => p.id === u.id)
  const helps = (code) => head || (inNet && state.rounds.some((r) => rulesOf(state, code, r.id).support === 'done'))
  for (const c of allCriteriaResp(state)) if (c.focal === u.id || (head && c.lead === u.unitId) || (c.support.includes(u.unitId) && helps(c.code)) || reviewsWork(state, u, c, state.work?.[critKey(c.code, c.no)])) add(c.code, [c.no])
  for (const map of Object.values(state.assessments))
    for (const [key, a] of Object.entries(map)) if (a.ownerId === u.id) add(parseKey(key).code, [parseKey(key).no])
  for (const [key, d] of Object.entries(state.dossiers)) {
    const [round, code] = splitAssessment(key)
    if (d.reviewerId === u.id || inFlow(state, u, code, round, d)) add(code)
  }
  for (const q of state.support) if (head ? ownSupport(u, q) : [q.assigneeId, q.createdBy].includes(u.id)) add(q.code, q.nos)
  const tasks = head ? ownTasks(state, u) : state.tasks.filter((t) => [t.assigneeId, t.trackerId, t.ownerId, t.createdBy].includes(u.id) || t.collaborators?.includes(u.id))
  for (const t of tasks) add(t.standardCode, t.criteria)
  return out
}
export const visibleCodes = (state, u) => new Set(visibleCrits(state, u).keys())

const pick = (map, ok) => Object.fromEntries(Object.entries(map).filter(([k, v]) => ok(k, v)))

// Phần trạng thái được gửi cho người này; state.activity có thì lọc luôn
export function viewOf(state, u) {
  if (canViewAll(u)) return state
  const codes = visibleCodes(state, u)
  const own = ownTasks(state, u)
  const seen = (key) => codes.has(parseKey(key).code)
  const unitOf = new Map(state.people.map((p) => [p.id, p.unitId]))

  // tiêu chí khoa này phải chấm độc lập mà chưa chấm ("<kỳ>/<mã>#<số>"): giấu kết quả ở phần chấm, lịch sử hồ sơ và nhật ký
  const blind = new Set(
    Object.entries(state.unitChecks || {}).flatMap(([id, { items }]) => {
      const { round, unit, code } = parseCheck(id)
      return unit === u.unitId ? Object.keys(items).filter((no) => isBlind(state, u, code, Number(no), round)).map((no) => `${round}/${critKey(code, no)}`) : []
    }),
  )
  const blindCodes = new Set([...blind].map((k) => parseKey(splitAssessment(k)[1]).code))
  // giữ updatedBy: ai là người làm hồ sơ (isAuthor) phải tính giống máy chủ
  const graded = (round, key, a) => (blind.has(`${round}/${key}`) ? { updatedBy: a.updatedBy } : a)
  const veil = (x, key) => ({ ...x, ...Object.fromEntries(['results', 'fixes'].filter((k) => x[k]).map((k) => [k, pick(x[k], (no) => !blind.has(critKey(key, no)))])) })
  const cover = (d, key) => (blind.size ? { ...veil(d, key), history: d.history?.map((h) => veil(h, key)) } : d)
  // tiêu đề, mô tả việc giao từ tiêu chí cho biết kết quả (kể cả việc không có phần khắc phục): giấu hết, trừ việc giao cho chính khoa này
  const blindCrits = new Set([...blind].map((k) => splitAssessment(k)[1]))
  const leaks = (t) => t.criteria?.some((no) => blindCrits.has(critKey(t.standardCode, no)))

  const assessments = Object.fromEntries(
    Object.entries(state.assessments).map(([round, map]) => [round, Object.fromEntries(Object.entries(map).filter(([key]) => seen(key)).map(([key, a]) => [key, graded(round, key, a)]))]),
  )
  const work = pick(state.work, seen)
  const coop = pick(state.coop || {}, (key) => codes.has(parseCheck(key).code))
  const tasks = state.tasks.filter((t) => own.has(t) || (codes.has(t.standardCode) && !leaks(t)))
  // văn bản đang làm căn cứ cho phần xem được cũng phải gửi, nếu không tiêu chí bị báo thiếu văn bản
  const cited = new Set([
    ...Object.values(assessments).flatMap((map) => Object.values(map).flatMap((a) => a.docIds || [])),
    ...[...tasks, ...Object.values(work), ...Object.values(coop).flatMap((x) => Object.values(x.items))].flatMap((x) => (x.report?.proofs || []).map((p) => p.docId)),
  ])
  const reminders = new Set(remindersOf(state).filter((r) => r.unit === u.unitId || r.person === u.id || r.people?.includes(u.id)).map((r) => r.key))
  return {
    ...state,
    people: canManageOrg(u) ? state.people : state.people.map(({ phone, email, code, login, ...p }) => (p.unitId === u.unitId ? { ...p, phone, email, code, login } : p)),
    assessments,
    work,
    coop,
    tasks,
    dossiers: Object.fromEntries(Object.entries(state.dossiers).filter(([key]) => codes.has(splitAssessment(key)[1])).map(([key, d]) => [key, cover(d, key)])),
    support: state.support.filter((q) => ownSupport(u, q)),
    documents: state.documents.filter((d) => d.unitId === u.unitId || d.createdBy === u.id || cited.has(d.id) || d.standards?.some((c) => codes.has(c))),
    metrics: state.metrics.filter((m) => m.unitId === u.unitId || m.createdBy === u.id),
    reminders: pick(state.reminders, (key) => reminders.has(key)),
    // kết quả của khoa khác chỉ gửi ở kỳ hai khoa chấm độc lập, và chỉ hiện khi cả hai đã chấm (shownChecks)
    unitChecks: Object.fromEntries(
      Object.keys(state.unitChecks).flatMap((key) => {
        const { unit, code } = parseCheck(key)
        const shown = (unit === u.unitId || codes.has(code)) && shownChecks(state, u, key)
        return shown ? [[key, shown]] : []
      }),
    ),
    // điểm khoa này chấm độc lập đã khóa: 'score' chỉ khóa điểm, 'all' khóa cả ghi chú
    checkLocks: Object.fromEntries(
      Object.entries(state.unitChecks).flatMap(([key, { items }]) => {
        const { round, unit, code } = parseCheck(key)
        const lock = (no) => (isCheckLocked(state, unit, code, no, round) ? 'all' : isResultLocked(state, unit, code, no, round) && 'score')
        return unit === u.unitId ? Object.keys(items).flatMap((no) => (lock(Number(no)) ? [[`${key}#${no}`, lock(Number(no))]] : [])) : []
      }),
    ),
    reports: [],
    ...(state.activity && {
      activity: state.activity.filter((a) => {
        const code = a.link?.match(/^#\/standards\/([\d.]+)/)?.[1]
        return unitOf.get(a.userId) === u.unitId || (codes.has(code) && !blindCodes.has(code))
      }),
    }),
  }
}

const staff = (u) => u.role !== 'sysadmin' || canViewAll(u) // quản trị hệ thống không làm việc với kết quả đánh giá
const lead = (...roles) => (u) => canViewAll(u) || roles.includes(u.role)
const PAGES = {
  '/': canViewAll,
  '/progress': canViewAll,
  '/reports': canViewAll,
  '/history': canViewAll,
  '/roadmap': canViewAll,
  '/system': canManageAll,
  '/flow': canManageAll,
  '/config': canManageAll,
  '/rounds': canManageAll,
  '/scope': canSetLead,
  '/criteria': canSetLead,
  '/assign': (u) => canSetLead(u) || u.role === 'manager',
  '/units': (u) => canManageOrg(u) || u.role === 'manager',
  '/people': (u) => canManageOrg(u) || u.role === 'manager',
  '/review': (u, state) => canReview(u) || canManageAll(u) || u.role === 'manager' || Object.values(state.dossiers).some((d) => d.reviewerId === u.id) || state.rounds.some((r) => r.flow?.actors.some((a) => a.who === 'people' && a.people.includes(u.id))),
  '/risks': lead('manager', 'teamlead'),
  '/capa': lead('manager', 'teamlead'),
  '/standards': staff,
  '/documents': staff,
  '/metrics': staff,
  '/unit': lead('manager'),
  '/network': lead('manager'),
  '/unit-check': staff,
}
// to: đường dẫn trong ứng dụng, có thể kèm mã và tham số. Trang không có trong bảng thì ai cũng mở được.
export function canOpen(state, u, to) {
  const rule = PAGES[`/${to.split(/[/?]/)[1] || ''}`]
  return !rule || !!rule(u, state)
}
export const homeOf = (u) => (canViewAll(u) ? '/' : u.role === 'sysadmin' ? '/people' : '/me')
