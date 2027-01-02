// Giai đoạn 2–3: tiến độ thực hiện mục tiêu, yêu cầu hỗ trợ, phễu minh bạch, nhắc hạn và báo vượt cấp
// Tiến độ (state.work['code#no']) sống xuyên các kỳ, tách khỏi kết quả chấm Đạt / Không đạt của từng kỳ.
import { META, STANDARDS, critKey, phaseDue, phaseOf } from '../data/catalog.js'
import { configOf } from './config.js'
import { coopBasis } from './coop.js'
import { dossierOf, hasParts, lastIssues, reviewerOf, targetOf, undecided, waitingOn } from './dossier.js'
import { assignmentOf, canApproveWork, canAssessCrit, canConfirmEffect, canPassTask, canPassWork, canReview, canSetLead, taskStep } from './perm.js'
import { ackDue, allCriteriaResp, leadScopes, leaderOf, needsAck, respOf, scopeLabel } from './resp.js'
import { blank, critOf, dayOf, todayISO, daysLeft, hasBasis, isHighRisk, isOverdue, isScoring, fmtDate, riskOf, shiftDay } from './rules.js'
import { remindersOf, taskReminds } from './remind.js'
import { childrenOf, waitingDelegation } from './taskflow.js'
import { canFillCheck, checkRows, checkStats } from './unitCheck.js'
import { canOpen } from './view.js'

// Một tiêu chí đi qua một chuỗi: phân công → thực hiện → khoa duyệt → thẩm định → phê duyệt.
// Đến bước khoa duyệt ghi ở state.work; ba trạng thái cuối lấy từ hồ sơ của kỳ đang chọn (BY_DOSSIER), không ghi riêng.
export const WORK = {
  nolead: { label: 'Chưa có chủ trì', cls: 'b-chua', step: 0 },
  unacked: { label: 'Chờ khoa nhận', cls: 's-review', step: 1 },
  nofocal: { label: 'Chưa có đầu mối', cls: 'b-chua', step: 1 },
  ready: { label: 'Chưa bắt đầu', cls: 's-todo', step: 2 },
  doing: { label: 'Đang làm', cls: 's-doing', step: 3 },
  returned: { label: 'Trả lại bổ sung', cls: 's-overdue', step: 3 },
  review: { label: 'Chờ khoa duyệt', cls: 's-review', step: 4 },
  approved: { label: 'Khoa đã duyệt', cls: 's-done', step: 5 },
  sent: { label: 'Chờ thẩm định', cls: 's-review', step: 6 },
  inflow: { label: 'Đang xét duyệt', cls: 's-review', step: 6 }, // ở bước giữa của quy trình tự thiết kế
  passed: { label: 'Chờ phê duyệt', cls: 's-review', step: 7 },
  final: { label: 'Đã phê duyệt', cls: 's-done', step: 8 },
}
// Trạng thái người dùng chọn được để lọc
export const WORK_FILTER = ['nofocal', 'unacked', 'ready', 'doing', 'returned', 'review', 'approved', 'sent', 'inflow', 'passed', 'final']
const BY_DOSSIER = { submitted: 'sent', reviewing: 'sent', pending: 'passed', approved: 'final' }

export const SUPPORT = {
  sent: { label: 'Đã gửi', cls: 's-review' },
  accepted: { label: 'Đang hỗ trợ', cls: 's-doing' },
  rejected: { label: 'Từ chối', cls: 's-overdue' },
  done: { label: 'Đã xong', cls: 's-done' },
  cancelled: { label: 'Đã hủy', cls: 'b-chua' },
}
export const supportOpen = (q) => q.status === 'sent' || q.status === 'accepted'
export const supportOverdue = (q) => supportOpen(q) && q.due && q.due < todayISO()

// Hạn của một mức trong tiêu chuẩn: hạn riêng ghi khi phân công, nếu chưa có thì theo mốc của đợt ở Lộ trình
export const stdDue = (state, a, level = 1) => a.due || phaseDue(state, phaseOf(level, a.priority)) || null
// Hạn của mục tiêu: hạn khoa đặt, rồi hạn QLCL ghi khi phân công mức, tiêu chí, nếu chưa có thì theo tiêu chuẩn. r: phân công đã phân giải. Tiêu chuẩn không áp dụng thì không có hạn nên không bao giờ quá hạn
export function workDue(state, code, no, r = respOf(state, code, no)) {
  const a = assignmentOf(state, code)
  if (!a.applicable) return { due: null, fromPlan: false }
  const w = state.work?.[critKey(code, no)]
  if (w?.due || r.req.due) return { due: w?.due || r.req.due, fromPlan: false }
  return { due: stdDue(state, a, critOf(state.overrides, code, no).level), fromPlan: true }
}

// Hạn của việc khắc phục: hạn đề xuất khi chấm, rồi hạn của tiêu chí; đã qua cả hai thì tính từ hôm nay theo cấu hình (days.fix).
// Nguy cơ Cao, Rất cao mà không có hạn đề xuất thì không để quá số ngày đó, dù hạn của tiêu chí còn xa. Rất cao thì hạn đề xuất cũng không được quá 30 ngày.
export const FIX_DAYS = 30
// Hạn xa nhất được đặt hôm nay cho việc khắc phục t, null nếu không giới hạn
export function fixLimit(state, t) {
  const risk = (no) => state.assessments[state.activeRoundId]?.[critKey(t.standardCode, no)]
  return t.capa && t.criteria?.some((no) => riskOf(risk(no)?.freq, risk(no)?.impact) === 'ratcao') ? shiftDay(todayISO(), FIX_DAYS) : null
}
export const fixLimitBlock = (state, t) => {
  const last = fixLimit(state, t)
  return last && t.due > last ? `Nguy cơ Rất cao nên hạn khắc phục không quá ${FIX_DAYS} ngày, tức ${fmtDate(last)}` : null
}
// Số ngày được để khắc phục khi không có hạn đề xuất
export const fixDays = (state, risk) => Math.min(configOf(state).days.fix, risk === 'ratcao' ? FIX_DAYS : Infinity)
export function fixDue(state, code, no) {
  const today = todayISO()
  const x = state.assessments[state.activeRoundId]?.[critKey(code, no)]
  const risk = riskOf(x?.freq, x?.impact)
  const last = shiftDay(today, fixDays(state, risk))
  if (x?.due >= today) return risk === 'ratcao' && x.due > shiftDay(today, FIX_DAYS) ? shiftDay(today, FIX_DAYS) : x.due
  const plan = workDue(state, code, no).due
  return plan >= today && !(plan > last && isHighRisk(risk)) ? plan : last
}
// Người nhận việc khắc phục: phụ trách khoa đề xuất khi chấm, rồi đầu mối. Bỏ qua người đã xóa khỏi nhân sự; không còn ai thì undefined
export const fixOwner = (state, code, no) => [state.assessments[state.activeRoundId]?.[critKey(code, no)]?.ownerId, respOf(state, code, no).focal].find((id) => state.people.some((p) => p.id === id))

// Trạng thái thực hiện của 1 tiêu chí đã phân giải phân công (r từ resolveResp / allCriteriaResp)
export function workStatus(state, code, no, r, openTaskCount = 0) {
  const d = dossierOf(state, code)
  const sent = d?.step ? 'inflow' : d?.status === 'partial' ? d.parts[no] && 'sent' : BY_DOSSIER[d?.status]
  if (sent && critOf(state.overrides, code, no).level <= targetOf(state)) return sent
  const saved = state.work?.[critKey(code, no)]?.status
  const status = saved === 'verified' ? 'approved' : saved // dữ liệu cũ thẩm định từng tiêu chí
  if (r.lead && r.ackStatus !== 'accepted' && status !== 'approved') return 'unacked' // kể cả việc đang dở khi đổi khoa hoặc khoa trả lại
  if (WORK[status] && status !== 'ready') return status
  if (!r.lead) return 'nolead'
  if (!r.focal) return 'nofocal'
  return openTaskCount > 0 ? 'doing' : 'ready'
}
export const workDone = (s) => WORK[s].step >= 5

// Lý do không giao thêm người cho tiêu chí: đang có người làm, hoặc đã duyệt. null: giao được. task: công việc đang mở, không tính việc cùng nhánh với nó.
// Không đạt hoặc bị trả lại thì giao lại được khi việc cũ đã xong. Việc hỗ trợ của khoa khác không tính là đã phân.
export function assignBlock(state, code, no, task) {
  const root = (t) => {
    const p = t.parentId && state.tasks.find((x) => x.id === t.parentId)
    return p ? root(p) : t.parentId || t.id
  }
  const own = task && root(task)
  const tasks = state.tasks.filter((t) => t.standardCode === code && t.criteria?.includes(no) && !t.supportId && root(t) !== own)
  const open = tasks.filter((t) => t.status !== 'done')
  if (open.length) return { label: 'Đã phân', assigneeId: (open.find((t) => !t.parentId) || open[0]).assigneeId }
  const result = state.assessments?.[state.activeRoundId]?.[critKey(code, no)]?.result
  const status = workStatus(state, code, no, respOf(state, code, no))
  if (result === 'khongdat' || status === 'returned') return null
  return result === 'dat' || workDone(status) || tasks.length ? { label: 'Đã duyệt' } : null
}
// Kỳ đang chấm điểm: trưởng khoa duyệt bằng cách chấm. Ngoài kỳ, hoặc mức kỳ này không phải đánh giá, thì chỉ duyệt minh chứng
export const gradesWork = (state, u, code, no) => {
  const { level } = critOf(state.overrides, code, no)
  return level <= targetOf(state) && canAssessCrit(state, u, code, level, no)
}

// Chỉ mục công việc theo tiêu chí: 'code#no' → [task]
function tasksByCrit(state) {
  const m = {}
  for (const t of state.tasks) {
    if (!t.standardCode) continue
    for (const no of t.criteria || []) (m[critKey(t.standardCode, no)] ||= []).push(t)
  }
  return m
}

// Toàn bộ tiêu chí kèm phân công + tiến độ + các bậc phễu
export function allWork(state) {
  const assess = state.assessments?.[state.activeRoundId] || {}
  const tk = tasksByCrit(state)
  const sup = {}
  for (const q of state.support || []) for (const no of q.nos || []) (sup[critKey(q.code, no)] ||= []).push(q)
  const today = todayISO()
  return allCriteriaResp(state).map((c) => {
    const k = critKey(c.code, c.no)
    const tasks = tk[k] || []
    const open = tasks.filter((t) => t.status !== 'done')
    const w = state.work?.[k] || {}
    const a = assess[k] || {}
    const status = workStatus(state, c.code, c.no, c, open.length)
    const { due, fromPlan } = workDue(state, c.code, c.no, c)
    const { applicable } = assignmentOf(state, c.code)
    const evidence = hasBasis(a, w) || coopBasis(state, c.code, c.no)
    const st = WORK[status].step
    return {
      ...c,
      key: k,
      w,
      a,
      tasks,
      openTasks: open,
      requests: sup[k] || [],
      status,
      due,
      dueFromPlan: fromPlan,
      overdue: !workDone(status) && !!due && due < today && !!c.focal,
      applicable,
      stages: {
        lead: !!c.lead,
        focal: !!c.focal,
        started: tasks.length > 0 || st >= 3 || evidence,
        evidence,
        verified: st >= 7,
        pass: a.result === 'dat',
      },
    }
  })
}

export const FUNNEL = [
  ['lead', 'Có khoa chủ trì', 'Chưa giao khoa chủ trì'],
  ['focal', 'Có người đầu mối', 'Khoa chưa chỉ định đầu mối'],
  ['started', 'Có nhiệm vụ / đang làm', 'Có đầu mối nhưng chưa có nhiệm vụ, chưa bắt đầu'],
  ['evidence', 'Có bằng chứng', 'Đang làm nhưng chưa có bằng chứng'],
  ['verified', 'Đã thẩm định', 'Có bằng chứng, hồ sơ chưa qua thẩm định'],
  ['pass', 'Đạt', 'Đã thẩm định nhưng kỳ này chưa Đạt'],
]
// Số tiêu chí qua được từng bậc (cộng dồn) và danh sách kẹt ở mỗi bậc
export function funnel(list) {
  const app = list.filter((c) => c.applicable)
  const reached = {}
  const stuck = {}
  let prev = app
  for (const [k] of FUNNEL) {
    stuck[k] = prev.filter((c) => !c.stages[k])
    prev = prev.filter((c) => c.stages[k])
    reached[k] = prev.length
  }
  return { total: app.length, reached, stuck }
}

// Xếp hạng khoa chủ trì theo tiến độ và quá hạn
export function unitRanking(state, list) {
  const m = {}
  for (const c of list) {
    if (!c.applicable || !c.lead) continue
    const u = (m[c.lead] ||= { id: c.lead, total: 0, focal: 0, started: 0, evidence: 0, verified: 0, overdue: 0, review: 0, m1: 0, m1focal: 0 })
    u.total++
    if (c.stages.focal) u.focal++
    if (c.stages.started) u.started++
    if (c.stages.evidence) u.evidence++
    if (c.stages.verified) u.verified++
    if (c.overdue) u.overdue++
    if (c.status === 'review') u.review++
    if (c.level === 1) {
      u.m1++
      if (c.focal) u.m1focal++
    }
  }
  for (const t of state.tasks) if (isOverdue(t) && m[t.unitId]) m[t.unitId].overdue++
  for (const q of state.support || []) if (supportOverdue(q) && m[q.toUnit]) m[q.toUnit].overdue++
  return Object.values(m)
    .map((u) => ({ ...u, score: (u.focal + u.started + u.evidence + u.verified) / (4 * u.total) }))
    .sort((a, b) => b.score - a.score || a.overdue - b.overdue)
}

// Kết quả chấm theo khoa chủ trì từng tiêu chí: tiêu chuẩn tách cho nhiều khoa thì mỗi khoa tính phần mình; '' là chưa giao khoa nào
export function leadStats(list) {
  const out = {}
  for (const c of list) {
    if (!c.applicable) continue
    const n = (out[c.lead || ''] ||= blank())
    n.total++
    n[c.a.result || 'chua']++
  }
  return out
}

// Bản đồ tải việc: khoa × chương, ô = số tiêu chí chủ trì / hỗ trợ
export function workloadMap(list) {
  const chapters = Object.keys(META.chapters)
  const m = {}
  for (const c of list) {
    if (!c.applicable) continue
    const ch = c.code.split('.')[0]
    if (c.lead) {
      const u = (m[c.lead] ||= { id: c.lead, lead: {}, sup: {}, leadN: 0, supN: 0 })
      u.lead[ch] = (u.lead[ch] || 0) + 1
      u.leadN++
    }
    for (const s of c.support) {
      const u = (m[s] ||= { id: s, lead: {}, sup: {}, leadN: 0, supN: 0 })
      u.sup[ch] = (u.sup[ch] || 0) + 1
      u.supN++
    }
  }
  return { chapters, rows: Object.values(m).sort((a, b) => b.leadN + b.supN / 2 - (a.leadN + a.supN / 2)) }
}

// ---------- Báo vượt cấp ----------
// Mới quá hạn: trưởng khoa; quá days.escAdmin ngày: Phòng QLCL; quá days.escLeader ngày: lãnh đạo chỉ đạo tiêu chuẩn
export const ESC_LEVEL = {
  1: { label: 'Trưởng khoa', cls: 's-review' },
  2: { label: 'Phòng QLCL', cls: 's-overdue' },
  3: { label: 'Lãnh đạo chỉ đạo', cls: 's-overdue' },
}

export function escalations(state, list = allWork(state)) {
  const { escAdmin, escLeader } = configOf(state).days
  const escLevel = (days) => (days > escLeader ? 3 : days > escAdmin ? 2 : 1)
  const out = []
  for (const c of list) {
    if (!c.applicable) continue
    if (c.overdue) {
      const days = -daysLeft(c.due)
      out.push({
        kind: 'work',
        key: c.key,
        code: c.code,
        title: `${c.code} · tiêu chí ${c.no}: ${c.text}`,
        unit: c.lead,
        person: c.focal,
        due: c.due,
        days,
        level: escLevel(days),
        status: WORK[c.status].label,
        leader: leaderOf(state, c.code),
        to: `/standards/${c.code}?c=${c.no}`,
      })
    }
    if (c.w.blocker && !workDone(c.status)) {
      const days = Math.max(0, -daysLeft(dayOf(c.w.blocker.at)))
      out.push({
        kind: 'blocker',
        key: c.key + '!b',
        code: c.code,
        title: `Vướng mắc ${c.code} · tiêu chí ${c.no}: ${c.w.blocker.text}`,
        unit: c.lead,
        person: c.w.blocker.by,
        due: dayOf(c.w.blocker.at),
        days,
        level: days > escAdmin ? 3 : 2,
        status: 'Báo vướng mắc',
        leader: leaderOf(state, c.code),
        to: `/standards/${c.code}?c=${c.no}`,
      })
    }
  }
  // khoa chưa nhận phân công đúng hạn: báo ngay Phòng QLCL
  for (const s of leadScopes(state)) {
    const due = ackDue(s)
    if (!due || due >= todayISO()) continue
    const days = -daysLeft(due)
    out.push({
      kind: 'ack',
      key: s.key + '!a',
      code: s.code,
      title: `Chưa nhận phân công ${scopeLabel(s.key)}`,
      unit: s.lead,
      person: null,
      due,
      days,
      level: Math.max(2, escLevel(days)),
      status: 'Chờ khoa nhận',
      leader: leaderOf(state, s.code),
      to: `/unit?u=${s.lead}`,
    })
  }
  for (const t of state.tasks) {
    if (!isOverdue(t)) continue
    const days = -daysLeft(t.due)
    out.push({
      kind: 'task',
      key: t.id,
      code: t.standardCode,
      title: t.title,
      unit: t.unitId,
      person: t.assigneeId,
      due: t.due,
      days,
      level: escLevel(days),
      status: 'Công việc quá hạn',
      leader: leaderOf(state, t.standardCode),
      to: `/tasks?open=${t.id}`,
    })
  }
  for (const q of state.support || []) {
    if (!supportOverdue(q)) continue
    const days = -daysLeft(q.due)
    out.push({
      kind: 'support',
      key: q.id,
      code: q.code,
      title: `Hỗ trợ ${q.code}: ${q.content}`,
      unit: q.toUnit,
      person: q.assigneeId,
      due: q.due,
      days,
      level: escLevel(days),
      status: `Yêu cầu hỗ trợ ${SUPPORT[q.status].label.toLowerCase()}`,
      leader: leaderOf(state, q.code),
      to: '/unit?tab=support',
    })
  }
  return out.sort((a, b) => b.level - a.level || b.days - a.days)
}

// ---------- Thông báo theo người đang đăng nhập ----------
export function alertsFor(state, me, all = allWork(state)) {
  const list = all.filter((c) => c.applicable)
  const n = []
  const push = (tone, text, sub, to) => n.push({ tone, text, sub, to })
  const isHead = me.role === 'manager'
  const isAdmin = me.role === 'admin'
  const isLeader = me.role === 'leader'
  const reviewer = !isLeader && canReview(me) // Phòng QLCL và người được cấp riêng quyền thẩm định

  // việc của chính mình; đã nộp thì chờ người giao, không nhắc hạn nữa
  for (const t of state.tasks.filter((t) => t.assigneeId === me.id && ['todo', 'doing'].includes(t.status))) {
    if (isOverdue(t)) push('critical', `Quá hạn: ${t.title}`, `Hạn ${fmtDate(t.due)}`, `/tasks?open=${t.id}`)
    else if (t.due && daysLeft(t.due) <= 7) push('warning', `Sắp đến hạn: ${t.title}`, `Còn ${daysLeft(t.due)} ngày`, `/tasks?open=${t.id}`)
  }
  for (const t of state.tasks.filter((t) => t.assigneeId === me.id && t.remind && t.status !== 'done'))
    push('warning', `Được nhắc tiến độ: ${t.title}`, t.remind.text || `${state.people.find((p) => p.id === t.remind.by)?.name || ''}, ${fmtDate(t.remind.at)}`, `/tasks?open=${t.id}`)
  for (const t of state.tasks.filter((t) => t.assigneeId === me.id && t.returned && t.status !== 'done')) push('critical', `Bị trả lại: ${t.title}`, t.returned.text, `/tasks?open=${t.id}`)
  // việc mình được phân công theo dõi tiến độ
  const tracked = state.tasks.filter((t) => t.parentId && t.trackerId === me.id && t.assigneeId !== me.id && ['todo', 'doing'].includes(t.status))
  const trackedLate = tracked.filter(isOverdue)
  if (trackedLate.length) push('critical', `${trackedLate.length} việc bạn theo dõi đã quá hạn`, 'Nhắc người thực hiện', '/me?tab=track')
  const trackedSoon = tracked.filter((t) => !isOverdue(t) && t.due && daysLeft(t.due) <= 7)
  if (trackedSoon.length) push('warning', `${trackedSoon.length} việc bạn theo dõi đến hạn trong 7 ngày`, '', '/me?tab=track')
  const mine = list.filter((c) => c.focal === me.id && !workDone(c.status))
  const back = mine.filter((c) => c.status === 'returned')
  if (back.length)
    push(
      'critical',
      `${back.length} mục tiêu bị trả lại để bổ sung`,
      back
        .map((c) => `${c.code} · tc ${c.no}`)
        .slice(0, 4)
        .join(', '),
      '/me?f=returned',
    )
  const late = mine.filter((c) => c.overdue)
  if (late.length) push('critical', `${late.length} mục tiêu bạn làm đầu mối đã quá hạn`, 'Báo trưởng khoa', '/me?f=overdue')
  const soon = mine.filter((c) => !c.overdue && c.due && daysLeft(c.due) <= 14)
  if (soon.length) push('warning', `${soon.length} mục tiêu đến hạn trong 14 ngày`, '', '/me')
  for (const q of (state.support || []).filter((q) => q.assigneeId === me.id && q.status === 'accepted' && !taskReminds(state, q))) {
    const d = daysLeft(q.due)
    if (d != null && d <= 7) push(d < 0 ? 'critical' : 'warning', `Hỗ trợ ${q.code}: ${q.content}`, d < 0 ? `Quá hạn ${-d} ngày` : `Còn ${d} ngày`, '/me')
  }
  // trưởng khoa đã có dòng báo chung cho cả khoa
  if (!isHead) for (const q of (state.support || []).filter((q) => q.createdBy === me.id && q.status === 'rejected' && !q.arbitrated)) push('warning', `Yêu cầu hỗ trợ ${q.code} bị từ chối: ${q.content}`, q.reason, `/standards/${q.code}${q.nos?.length ? `?c=${q.nos[0]}` : ''}`)
  const toReviewTasks = state.tasks.filter((t) => t.status === 'review' && (t.createdBy === me.id || (t.ownerId ? t.ownerId === me.id : isHead && t.unitId === me.unitId && t.assigneeId !== me.id)) && !taskStep(state, t))
  for (const t of toReviewTasks) push('blue', `Chờ bạn nghiệm thu: ${t.title}`, '', `/tasks?open=${t.id}`)
  for (const t of state.tasks.filter((t) => canPassTask(state, me, t))) push('blue', `Chờ bạn duyệt, bước "${taskStep(state, t).name}": ${t.title}`, '', `/tasks?open=${t.id}`)
  const toPass = list.filter((c) => c.status === 'review' && canPassWork(state, me, c, c.w))
  if (toPass.length) push('blue', `${toPass.length} minh chứng chờ bạn duyệt trong khoa`, toPass.map((c) => `${c.code} · tc ${c.no}`).slice(0, 4).join(', '), '/me?tab=approve')

  // trưởng đơn vị: nhiệm vụ cấp trên giao
  if (isHead || isAdmin) {
    const wait = waitingDelegation(state, me.unitId).filter((t) => t.assigneeId === me.id)
    if (wait.length) push('warning', `${wait.length} nhiệm vụ cấp trên giao chưa phân công trong khoa`, '', '/unit?tab=assigned')
  }
  for (const t of state.tasks.filter((t) => t.assigneeId === me.id && ['todo', 'doing'].includes(t.status))) {
    const kids = childrenOf(state.tasks, t.id)
    if (kids.length && kids.every((k) => k.status === 'done')) push('blue', `Đã xong mọi việc, chờ bạn báo cáo: ${t.title}`, '', `/tasks?open=${t.id}`)
  }

  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  // cả khoa cùng chấm được nên báo cho mọi người trong khoa
  if (canFillCheck(me, me.unitId) && isScoring(round)) {
    const left = checkStats(checkRows(state))[me.unitId]?.chua
    if (left) push(round.date && round.date < todayISO() ? 'critical' : 'warning', `${left} tiêu chí chờ khoa tự đánh giá`, round.date ? `Hạn ${fmtDate(round.date)}` : '', '/unit-check?tab=fill')
  }

  // hồ sơ tự đánh giá, cải tiến
  const ds = STANDARDS.map((s) => ({ code: s.code, d: state.dossiers?.[`${state.activeRoundId}/${s.code}`] })).filter((x) => x.d && assignmentOf(state, x.code).applicable)
  const codesOf = (l) => l.map((x) => x.code).slice(0, 6).join(', ')
  const count = (st, tone, text, to, fn = () => true) => {
    const l = ds.filter((x) => x.d.status === st && fn(x))
    if (l.length) push(tone, `${l.length} ${text}`, codesOf(l), l.length === 1 ? `/standards/${l[0].code}?tab=dossier` : to)
  }
  if (isHead || isAdmin) count('returned', 'critical', 'hồ sơ bị trả bổ sung', '/review', (x) => assignmentOf(state, x.code).lead === me.unitId)
  if (isHead || isAdmin) count('partial', 'critical', 'hồ sơ có tiêu chí bị trả bổ sung', '/review', (x) => assignmentOf(state, x.code).lead === me.unitId && lastIssues(x.d))
  const review = ds.filter((x) => (['submitted', 'reviewing'].includes(x.d.status) || hasParts(x.d)) && x.d.reviewerId === me.id)
  if (review.length) push(review.some((x) => x.d.reviewDue && x.d.reviewDue < todayISO()) ? 'critical' : 'blue', `${review.length} hồ sơ chờ bạn thẩm định`, codesOf(review), '/review')
  const turn = ds.filter((x) => x.d.step && waitingOn(state, x.code).includes(me.id))
  if (turn.length) push(turn.some((x) => x.d.reviewDue < todayISO()) ? 'critical' : 'blue', `${turn.length} hồ sơ đến bước bạn xử lý`, codesOf(turn), turn.length === 1 ? `/standards/${turn[0].code}?tab=dossier` : '/review')
  if (reviewer) count('submitted', 'blue', 'hồ sơ mới gửi, chưa phân công thẩm định', '/review', (x) => !reviewerOf(state, x.d))
  if (reviewer) count('partial', 'blue', 'hồ sơ mới gửi một phần, chưa phân công thẩm định', '/review', (x) => !reviewerOf(state, x.d) && hasParts(x.d))
  if (reviewer) count('reviewing', 'warning', 'hồ sơ không còn thẩm định viên, cần phân công lại', '/review', (x) => !x.d.step && !reviewerOf(state, x.d))
  if (isLeader) {
    count('pending', 'blue', 'hồ sơ chờ phê duyệt', '/review')
    count('approved', 'warning', 'hồ sơ đã duyệt còn tiêu chí Không đạt chưa quyết định khắc phục', '/review', (x) => undecided(state, x.code).length)
  }
  if (isLeader || isAdmin) for (const r of state.rounds.filter((r) => r.status === 'draft')) push('warning', `Kỳ "${r.name}" chưa mở`, '', '/rounds')
  if (reviewer) {
    const eff = state.tasks.filter((t) => canConfirmEffect(state.tasks, me, t)).length
    if (eff) push('blue', `${eff} hành động cải tiến chờ xác nhận hiệu quả`, '', '/capa')
  }

  // trưởng khoa
  if (isHead) {
    const u = me.unitId
    for (const r of remindersOf(state).filter((r) => r.unsent && r.unit === u && !r.handled)) push(r.days < 0 ? 'critical' : 'warning', r.title, `Hạn ${fmtDate(r.due)}`, r.kind === 'assign' ? r.to : '/reminders')
    const pendingAck = leadScopes(state).filter((s) => s.lead === u && needsAck(s)).map(ackDue).sort()
    if (pendingAck.length) push(pendingAck[0] < todayISO() ? 'critical' : 'warning', `${pendingAck.length} phạm vi chủ trì chờ khoa nhận`, `Hạn ${fmtDate(pendingAck[0])}`, '/unit')
    const rv = list.filter((c) => c.lead === u && c.status === 'review' && canApproveWork(state, me, c, c.w))
    if (rv.length) push('blue', `${rv.length} mục tiêu chờ bạn duyệt bằng chứng`, '', '/unit?tab=todo')
    const inbox = (state.support || []).filter((q) => q.toUnit === u && q.status === 'sent')
    if (inbox.length) push('blue', `${inbox.length} yêu cầu hỗ trợ mới gửi đến khoa`, '', '/unit?tab=todo')
    const rej = (state.support || []).filter((q) => q.fromUnit === u && q.status === 'rejected' && !q.arbitrated)
    if (rej.length) push('warning', `${rej.length} yêu cầu hỗ trợ của khoa bị từ chối`, 'Chờ QLCL phân xử', '/unit?tab=support')
    const bl = list.filter((c) => c.lead === u && c.w.blocker && !workDone(c.status))
    if (bl.length) push('critical', `${bl.length} mục tiêu báo vướng mắc`, '', '/unit?tab=todo')
    const esc = escalations(state, list).filter((e) => e.unit === u && e.kind !== 'blocker')
    if (esc.length) push('critical', `${esc.length} việc quá hạn trong khoa`, `${esc.filter((e) => e.level >= 2).length} việc đã báo lên QLCL`, '/unit?tab=todo')
  }
  // QLCL
  if (!isLeader && canSetLead(me)) {
    const tr = leadScopes(state).filter((s) => s.ack?.status === 'transfer')
    if (tr.length) push('warning', `${tr.length} phần khoa trả lại chờ xử lý`, '', '/assign?gap=transfer')
  }
  if (isAdmin) {
    const rej = (state.support || []).filter((q) => q.status === 'rejected' && !q.arbitrated)
    if (rej.length) push('warning', `${rej.length} yêu cầu hỗ trợ bị từ chối cần phân xử`, '', '/assign')
    const esc = escalations(state, list).filter((e) => e.level >= 2)
    if (esc.length) push('critical', `${esc.length} việc đã báo vượt cấp lên QLCL`, `Quá hạn trên ${configOf(state).days.escAdmin} ngày hoặc báo vướng mắc`, '/progress?tab=esc&lv=2')
  }
  // Lãnh đạo chỉ đạo
  if (isLeader) {
    const esc = escalations(state, list).filter((e) => e.level >= 3 && (!e.leader || e.leader === me.id))
    if (esc.length) push('critical', `${esc.length} việc quá hạn trên ${configOf(state).days.escLeader} ngày ở tiêu chuẩn bạn chỉ đạo`, '', '/progress?tab=esc&lv=3')
  }
  for (const m of state.milestones) {
    const d = daysLeft(m.due)
    if (m.status !== 'done' && d != null && d <= 30) push(d < 0 ? 'critical' : 'warning', `Mốc lộ trình: ${m.title}`, d < 0 ? `Quá hạn ${-d} ngày` : `Còn ${d} ngày`, '/roadmap')
  }
  return n.filter((x) => canOpen(state, me, x.to))
}

export const escTitle = (e) => (e.kind === 'work' ? 'Mục tiêu quá hạn' : e.kind === 'task' ? 'Công việc quá hạn' : e.kind === 'support' ? 'Hỗ trợ quá hạn' : e.kind === 'ack' ? 'Chưa nhận phân công' : 'Vướng mắc')
export { scopeLabel }
