// Danh sách nhắc việc: mỗi sự kiện có người nhận, hạn và kết quả xử lý. Giao diện và máy chủ (server/policy.js) dùng chung.
// Danh sách tính từ dữ liệu gốc nên việc đã xong tự mất. Mã sự kiện gồm cả hạn (hoặc lần trả): dời hạn hay trả lại lần nữa thì nhắc lại.
import { STANDARDS } from '../data/catalog.js'
import { dossierOf } from './dossier.js'
import { flowOf } from './flow.js'
import { assignmentOf, canManageAll } from './perm.js'
import { ackDue, leadScopes, respProgress, respTodo } from './resp.js'
import { daysLeft } from './rules.js'
import { checkRows, checkStats } from './unitCheck.js'

export const REMIND_KIND = { milestone: 'Mốc kế hoạch', assign: 'Phân công', check: 'Khoa tự đánh giá', dossier: 'Hồ sơ', task: 'Công việc', support: 'Hỗ trợ', doc: 'Văn bản' }

export function remindersOf(state) {
  // nhắc trước hạn bao nhiêu ngày; hạn nhận phân công chỉ có vài ngày nên luôn nhắc trước 1 ngày
  const AHEAD = { ...flowOf(state).days, ack: 1 }
  const out = []
  const push = (key, kind, title, { person, unit, unsent }, due, to) => out.push({ key, unsent, kind, title, person, unit, due, days: daysLeft(due), to, handled: state.reminders?.[key] })
  const near = (due, ahead) => !!due && daysLeft(due) <= ahead

  for (const m of state.milestones) if (m.status !== 'done' && near(m.due, AHEAD.milestone)) push(`milestone/${m.id}/${m.due}`, 'milestone', m.title, { unit: 'QLCL' }, m.due, '/roadmap')
  for (const t of state.tasks)
    if (['todo', 'doing'].includes(t.status) && near(t.due, AHEAD.task)) push(`task/${t.id}/${t.due}`, 'task', t.title, { person: t.assigneeId, unit: t.unitId }, t.due, `/tasks?open=${t.id}`)
  for (const q of state.support)
    if (['sent', 'accepted'].includes(q.status) && near(q.due, AHEAD.support)) push(`support/${q.id}/${q.due}`, 'support', `Hỗ trợ ${q.code}: ${q.content}`, { person: q.assigneeId, unit: q.toUnit }, q.due, '/unit?tab=support')
  for (const d of state.documents)
    if (d.status === 'issued' && near(d.reviewAt, AHEAD.doc)) push(`doc/${d.id}/${d.reviewAt}`, 'doc', `Rà soát "${d.title}"`, { unit: d.unitId }, d.reviewAt, '/documents')

  const waiting = {}
  for (const s of leadScopes(state)) if (near(ackDue(s), AHEAD.ack)) waiting[`${s.lead}/${ackDue(s)}`] = (waiting[`${s.lead}/${ackDue(s)}`] || 0) + 1
  for (const [k, n] of Object.entries(waiting)) {
    const [unit, due] = k.split('/')
    push(`ack/${k}`, 'assign', `${n} phạm vi chủ trì chờ khoa nhận hoặc trả lại`, { unit }, due, `/unit?u=${unit}`)
  }

  for (const r of state.rounds.filter((x) => x.status === 'open')) {
    if (r.kind === 'assign') {
      if (!near(r.date, AHEAD.round)) continue
      for (const [unit, codes] of Object.entries(respTodo(respProgress(state, r.id).left)))
        push(`round/${r.id}/${unit}/${r.date}`, 'assign', `Còn ${codes.length} tiêu chuẩn chưa đủ phân công trong đợt "${r.name}": ${codes.slice(0, 6).join(', ')}${codes.length > 6 ? '…' : ''}`, { unit, unsent: true }, r.date, `/assign?gap=todo${unit === 'QLCL' ? '' : `&u=${unit}`}`)
      continue
    }
    const unsent = {}
    for (const { code } of STANDARDS) {
      const a = assignmentOf(state, code, r.id)
      const d = dossierOf(state, code, r.id)
      const to = `/standards/${code}?tab=dossier`
      if (!a.applicable) continue
      if (!d || d.status === 'partial') (unsent[a.lead || 'QLCL'] ||= []).push(code)
      else if (d.status === 'returned') push(`dossier/${r.id}/${code}/${d.history.length}`, 'dossier', `Hồ sơ ${code} bị trả, cần bổ sung rồi gửi lại`, { unit: a.lead }, r.date, to)
      else if (['submitted', 'reviewing'].includes(d.status) && near(d.reviewDue, AHEAD.review)) push(`review/${r.id}/${code}/${d.reviewDue}`, 'dossier', `Thẩm định hồ sơ ${code}`, { person: d.reviewerId, unit: 'QLCL' }, d.reviewDue, to)
    }
    if (near(r.date, AHEAD.round)) {
      for (const [unit, n] of Object.entries(checkStats(checkRows(state, r.id))))
        if (n.chua) push(`check/${r.id}/${unit}/${r.date}`, 'check', `Khoa còn ${n.chua}/${n.total} tiêu chí chưa tự đánh giá trong kỳ "${r.name}"`, { unit }, r.date, `/unit-check?tab=fill&u=${unit}`)
      for (const [unit, codes] of Object.entries(unsent)) push(`round/${r.id}/${unit}/${r.date}`, 'dossier', `Còn ${codes.length} hồ sơ chưa gửi trong kỳ "${r.name}": ${codes.slice(0, 6).join(', ')}${codes.length > 6 ? '…' : ''}`, { unit, unsent: true }, r.date, '/review')
    }
  }
  return out.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
}

// Người nhận, trưởng đơn vị nhận, hoặc Phòng QLCL / Ban Chỉ đạo
export const canHandleReminder = (u, r) => canManageAll(u) || r.person === u.id || (u.role === 'manager' && r.unit === u.unitId)
