// Việc của tôi: gộp nhiệm vụ, mục tiêu làm đầu mối, yêu cầu hỗ trợ, hồ sơ và các quyết định đang chờ thành một danh sách, xếp theo "đang đến lượt ai"
// todo: tôi phải làm · approve: chờ tôi duyệt · track: người khác đang làm, tôi theo dõi · sent: tôi đã nộp, chờ duyệt · done
import { assignmentOf, canApproveWork, canConfirmEffect, canHandleSupport, canManageAll, canPassTask, canPassWork, canSetLead, taskStep } from './perm.js'
import { STANDARDS, STD_BY_CODE, fold } from '../data/catalog.js'
import { coopTodo } from './coop.js'
import { dossierActions, dossierOf, dossierStatus, lastIssues, missingOf, reviewerOf, undecided, waitingOn } from './dossier.js'
import { flowOf, stepOf } from './flow.js'
import { ackDue, leadScopes, needsAck, supportScopes } from './resp.js'
import { HEAD_ROLES, childrenOf, descendantsOf, flowStats } from './taskflow.js'
import { WORK, supportOverdue, workDone } from './work.js'
import { daysLeft, isOverdue, isScoring } from './rules.js'
import { canFillCheck, checkRows, checkStats } from './unitCheck.js'

export const TABS = [
  ['todo', 'Cần làm'],
  ['approve', 'Chờ tôi duyệt'],
  ['track', 'Đang theo dõi'],
  ['sent', 'Đã nộp'],
  ['done', 'Đã xong'],
]
export const KINDS = { task: 'Nhiệm vụ', crit: 'Mục tiêu', support: 'Hỗ trợ', step: 'Hồ sơ, xác nhận' }

function taskTab(state, me, t, kids) {
  const mine = t.assigneeId === me.id
  const joined = mine || t.collaborators?.includes(me.id)
  if (t.status === 'done') return joined ? 'done' : null
  if (t.status === 'review') {
    const accept = t.createdBy === me.id || (!mine && (t.ownerId ? t.ownerId === me.id : me.role === 'manager' && t.unitId === me.unitId))
    if (canPassTask(state, me, t) || (accept && !taskStep(state, t))) return 'approve'
    if (joined) return 'sent'
  } else {
    if (mine) return kids.some((k) => k.status !== 'done') ? 'track' : 'todo'
    if (joined) return 'track' // người phối hợp không cập nhật, nộp được (canEditTask)
  }
  // việc con đã nằm trong nhiệm vụ mẹ nên không lặp lại ở đây
  return !t.parentId && (t.trackerId === me.id || t.createdBy === me.id) ? 'track' : null
}

function critTab(state, me, c) {
  if (c.status === 'review' && canPassWork(state, me, c, c.w)) return 'approve'
  if (HEAD_ROLES.includes(me.role) && c.lead === me.unitId && c.status === 'review' && canApproveWork(state, me, c, c.w)) return 'approve'
  if (c.focal !== me.id || c.status === 'unacked') return null
  if (c.status === 'final') return 'done'
  return c.status === 'review' || workDone(c.status) ? 'sent' : 'todo'
}

// Hồ sơ của một tiêu chuẩn đang đến lượt ai: [tab, việc cần làm, chữ trên nút, hạn] hoặc null
function dossierStep(state, me, code, round) {
  const d = dossierOf(state, code)
  const can = dossierActions(state, me, code)
  if (can.includes('fix') && undecided(state, code).length) return ['approve', 'Quyết định khắc phục', 'Quyết định', d.reviewDue]
  if (d?.step && waitingOn(state, code).includes(me.id)) return ['approve', `${stepOf(flowOf(state), d.step).name}: hồ sơ`, 'Xử lý', d.reviewDue]
  if (can.includes('vote') && d.votes?.[me.id]) return ['sent', `${stepOf(flowOf(state), d.step).name}: đã ghi ý kiến hồ sơ`, 'Xem']
  if (can.includes('approve')) return ['approve', 'Phê duyệt hồ sơ', 'Phê duyệt']
  if (d?.reviewerId === me.id && (can.includes('start') || can.includes('accept'))) return ['approve', 'Thẩm định hồ sơ', 'Thẩm định', d.reviewDue]
  if (d?.reviewerId === me.id && can.includes('bounce')) return ['approve', 'Thẩm định các tiêu chí đã gửi trước của hồ sơ', 'Thẩm định', d.reviewDue]
  if (can.includes('assign') && !reviewerOf(state, d)) return ['approve', 'Phân công thẩm định hồ sơ', 'Phân công']
  if (!HEAD_ROLES.includes(me.role) || assignmentOf(state, code).lead !== me.unitId) return null
  const st = dossierStatus(state, code)
  if (lastIssues(d)) return ['todo', 'Bổ sung rồi gửi lại hồ sơ', 'Mở hồ sơ', round.date]
  if (['doing', 'partial'].includes(st) && can.includes('submit') && !missingOf(state, code).length) return ['todo', 'Đã đủ kết quả và căn cứ, gửi hồ sơ', 'Gửi hồ sơ', round.date]
  if (['submitted', 'reviewing', 'pending'].includes(st)) return ['sent', 'Hồ sơ đã gửi', 'Xem']
  return st === 'approved' ? ['done', 'Hồ sơ đã được phê duyệt', 'Xem'] : null
}

// Việc do quy tắc làm chung của kỳ (lib/coop.js)
const COOP = {
  support: ['todo', 'Nộp phần hỗ trợ', 'Nộp'],
  agree: ['approve', 'Xác nhận kết quả khoa chủ trì chấm', 'Xác nhận'],
  recheck: ['todo', 'Xem lại kết quả hai khoa lệch nhau', 'Xem lại'],
  decide: ['approve', 'Quyết định kết quả hai khoa lệch nhau', 'Quyết định'],
}

// Các bước của quy trình đang chờ người này, ngoài nhiệm vụ, mục tiêu, hỗ trợ
function steps(state, me) {
  const out = []
  const push = (key, tab, title, act, to, more) => out.push({ key, kind: 'step', tab, title, act, to, ...more })
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  for (const { code, title } of STANDARDS) {
    if (!assignmentOf(state, code).applicable) continue
    const s = dossierStep(state, me, code, round)
    if (s) push(`step/${code}`, s[0], `${s[1]} ${code} ${title}`, s[2], `/standards/${code}?tab=dossier`, { code, due: s[3], dossier: true, flag: dossierStatus(state, code) === 'returned' })
  }
  // việc chung của khoa: ai trong khoa cũng chấm được, xong hết thì tự mất
  const check = isScoring(round) && canFillCheck(me, me.unitId) && checkStats(checkRows(state))[me.unitId]
  if (check?.chua) push('step/check', 'todo', `Khoa tự đánh giá: còn ${check.chua}/${check.total} tiêu chí chưa chấm`, 'Chấm', '/unit-check?tab=fill', { due: round.date })
  for (const { kind, code, nos } of coopTodo(state, me)) {
    const [tab, title, act] = COOP[kind]
    push(`step/coop/${kind}/${code}`, tab, `${title} ${nos.length} tiêu chí của ${code} ${STD_BY_CODE[code].title}`, act, `/standards/${code}?c=${nos[0]}`, { code, due: round.date })
  }
  const scopes = leadScopes(state)
  const wait = scopes.filter((s) => s.lead === me.unitId && needsAck(s)).map(ackDue).sort()
  if (HEAD_ROLES.includes(me.role) && wait.length) push('step/ack', 'todo', `Nhận hoặc trả lại ${wait.length} phạm vi được phân công chủ trì`, 'Mở', '/unit', { due: wait[0] })
  const moves = canSetLead(me) && me.role !== 'leader' ? scopes.filter((s) => s.ack?.status === 'transfer').length : 0
  if (moves) push('step/transfer', 'approve', `Xử lý ${moves} phần khoa trả lại`, 'Mở', '/assign?gap=transfer')
  const support = supportScopes(state)
  const supWait = HEAD_ROLES.includes(me.role) ? support.filter((s) => s.unit === me.unitId && !s.ack).length : 0
  if (supWait) push('step/support-ack', 'todo', `Nhận hoặc từ chối ${supWait} phạm vi được phân công hỗ trợ`, 'Mở', '/unit')
  const declined = canSetLead(me) && me.role !== 'leader' ? support.filter((s) => s.ack?.status === 'rejected').length : 0
  if (declined) push('step/support-declined', 'approve', `Xử lý ${declined} phần khoa từ chối hỗ trợ`, 'Mở', '/assign')
  for (const t of state.tasks) if (canConfirmEffect(state.tasks, me, t)) push(`step/capa/${t.id}`, 'approve', `Xác nhận hiệu quả: ${t.title}`, 'Mở', `/tasks?open=${t.id}`, { opens: t, code: t.standardCode, person: t.assigneeId })
  if (canManageAll(me)) for (const r of state.rounds) if (r.status === 'draft') push(`step/round/${r.id}`, 'approve', `Mở kỳ "${r.name}"`, 'Mở', '/rounds')
  return out
}

function supportTab(me, q) {
  if (q.status === 'sent') return HEAD_ROLES.includes(me.role) && q.toUnit === me.unitId && canHandleSupport(me, q) ? 'approve' : null
  if (q.status === 'rejected') return me.role === 'admin' && !q.arbitrated ? 'approve' : null // chờ Phòng QLCL phân xử
  if (q.assigneeId !== me.id) return null
  return { accepted: 'todo', done: 'done' }[q.status] || null
}

// list: allWork(state)
export function myWork(state, me, list) {
  const out = []
  const add = (it) => {
    const open = it.tab !== 'done'
    const d = daysLeft(it.due)
    out.push({
      ...it,
      late: open && it.late,
      soon: open && d != null && d >= 0 && d <= 7,
      hay: fold(`${it.title} ${it.code || ''} ${it.hay || ''}`),
    })
  }
  const name = (id) => state.people.find((p) => p.id === id)?.name || ''
  const supports = state.support || []
  // việc tạo từ yêu cầu hỗ trợ hiện chung một dòng với yêu cầu đó, cả khi đang làm và khi đã xong
  const viaSupport = new Map(supports.filter((q) => q.assigneeId === me.id && ['accepted', 'done'].includes(q.status)).map((q) => [q.id, q.status === 'done']))

  for (const t of state.tasks) {
    if (t.assigneeId === me.id && viaSupport.get(t.supportId) === (t.status === 'done')) continue
    const kids = childrenOf(state.tasks, t.id)
    const tab = taskTab(state, me, t, kids)
    if (!tab) continue
    const lateKids = descendantsOf(state.tasks, t.id).filter(isOverdue).length
    add({
      key: t.id,
      kind: 'task',
      tab,
      t,
      flow: flowStats(kids),
      lateKids,
      title: t.title,
      code: t.standardCode,
      due: t.due,
      person: t.assigneeId,
      late: isOverdue(t) || lateKids > 0,
      flag: t.assigneeId === me.id && !!(t.remind || t.returned),
      high: t.priority === 'high',
      hay: `${name(t.assigneeId)} ${name(t.createdBy)} ${state.tasks.find((x) => x.id === t.parentId)?.title || ''}`,
    })
  }
  for (const c of list) {
    const tab = c.applicable && critTab(state, me, c)
    if (!tab) continue
    add({
      key: c.key,
      kind: 'crit',
      tab,
      c,
      title: c.text,
      code: c.code,
      due: c.due,
      person: c.focal,
      late: c.overdue,
      flag: c.status === 'returned',
      hay: `${WORK[c.status].label} ${name(c.focal)} tiêu chí ${c.no}`,
    })
  }
  for (const q of supports) {
    const tab = supportTab(me, q)
    if (!tab) continue
    add({
      key: q.id,
      kind: 'support',
      tab,
      q,
      t: state.tasks.find((t) => t.supportId === q.id),
      title: q.content,
      code: q.code,
      due: q.due,
      person: q.assigneeId,
      late: supportOverdue(q),
      hay: name(q.assigneeId),
    })
  }
  for (const s of steps(state, me)) add({ ...s, late: daysLeft(s.due) < 0 && s.tab !== 'sent', hay: name(s.person) })
  return out.sort(
    (a, b) =>
      (a.due || '9').localeCompare(b.due || '9') ||
      !!b.flag - !!a.flag ||
      !!b.high - !!a.high ||
      (a.code || '').localeCompare(b.code || '', 'vi', { numeric: true }) ||
      (a.c?.no || 0) - (b.c?.no || 0),
  )
}

const DUE = [
  ['late', 'Quá hạn'],
  ['flag', 'Bị trả lại, được nhắc'], // hạn còn xa vẫn phải làm ngay, không để lẫn trong nhóm thu gọn
  ['w1', 'Trong 7 ngày tới'],
  ['m1', 'Trong 30 ngày tới'],
  ['later', 'Sau 30 ngày'],
  ['none', 'Chưa có hạn'],
]
const dueKey = (it) => {
  const d = daysLeft(it.due)
  return it.late || d < 0 ? 'late' : it.flag && it.tab === 'todo' ? 'flag' : d == null ? 'none' : d <= 7 ? 'w1' : d <= 30 ? 'm1' : 'later'
}

// → [{ key, label, items }] theo cách nhóm đang chọn
export function groupItems(items, by, { stdLabel, personLabel }) {
  const fixed = by === 'due' ? DUE : by === 'kind' ? Object.entries(KINDS) : null
  if (fixed) {
    const keyOf = by === 'due' ? dueKey : (it) => it.kind
    return fixed.map(([key, label]) => ({ key, label, items: items.filter((it) => keyOf(it) === key) })).filter((g) => g.items.length)
  }
  const m = new Map()
  for (const it of items) {
    const k = (by === 'std' ? it.code : it.person) || ''
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(it)
  }
  const label = (key) => (by === 'std' ? (key ? stdLabel(key) : 'Không gắn tiêu chuẩn') : key ? personLabel(key) : 'Chưa có người làm')
  return [...m]
    .map(([key, list]) => ({ key, label: label(key), items: list }))
    .sort((a, b) => !a.key - !b.key || (by === 'std' ? a.key.localeCompare(b.key, 'vi', { numeric: true }) : a.label.localeCompare(b.label, 'vi')))
}
