// Danh sách nhắc việc: mỗi sự kiện có người nhận, hạn và kết quả xử lý. Giao diện và máy chủ (server/policy.js) dùng chung.
// Danh sách tính từ dữ liệu gốc nên việc đã xong tự mất. Mã sự kiện gồm cả hạn (hoặc lần trả): dời hạn hay trả lại lần nữa thì nhắc lại.
import { STANDARDS } from '../data/catalog.js'
import { configOf } from './config.js'
import { dossierOf, waitingOn } from './dossier.js'
import { stepOf } from './flow.js'
import { assignmentOf, canManageAll } from './perm.js'
import { ackDue, leadScopes, respProgress, respTodo } from './resp.js'
import { daysLeft } from './rules.js'
import { checkRows, checkStats } from './unitCheck.js'

export const REMIND_KIND = { milestone: 'Mốc kế hoạch', assign: 'Phân công', check: 'Khoa tự đánh giá', dossier: 'Hồ sơ', task: 'Công việc', support: 'Hỗ trợ', doc: 'Văn bản' }

// Yêu cầu hỗ trợ đã tạo công việc cho người được cử thì công việc đó nhắc rồi, không nhắc hai lần
export const taskReminds = (state, q) => state.tasks.some((t) => t.supportId === q.id && t.due && ['todo', 'doing'].includes(t.status))

// Nhắc việc về hồ sơ có round, codes: kỳ và các tiêu chuẩn chậm, báo cáo dùng để lọc và đếm hồ sơ
export function remindersOf(state) {
  // nhắc trước hạn bao nhiêu ngày; hạn nhận phân công chỉ có vài ngày nên luôn nhắc trước 1 ngày
  const AHEAD = { ...configOf(state).days, ack: 1 }
  const out = []
  const push = (key, kind, title, { person, people, unit, unsent, round, codes }, due, to) => out.push({ key, unsent, round, codes, kind, title, person, people, unit, due, days: daysLeft(due), to, handled: state.reminders?.[key] })
  const near = (due, ahead) => !!due && daysLeft(due) <= ahead

  for (const m of state.milestones) if (m.status !== 'done' && near(m.due, AHEAD.milestone)) push(`milestone/${m.id}/${m.due}`, 'milestone', m.title, { unit: 'QLCL' }, m.due, '/roadmap')
  for (const t of state.tasks)
    if (['todo', 'doing'].includes(t.status) && near(t.due, AHEAD.task)) push(`task/${t.id}/${t.due}`, 'task', t.title, { person: t.assigneeId, unit: t.unitId }, t.due, `/tasks?open=${t.id}`)
  for (const q of state.support)
    if (['sent', 'accepted'].includes(q.status) && near(q.due, AHEAD.support) && !taskReminds(state, q)) push(`support/${q.id}/${q.due}`, 'support', `Hỗ trợ ${q.code}: ${q.content}`, { person: q.assigneeId, unit: q.toUnit }, q.due, q.status === 'sent' ? '/unit?tab=support' : `/standards/${q.code}${q.nos?.length ? `?c=${q.nos[0]}` : ''}`) // người được cử không mở được Không gian khoa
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
      else if (d.status === 'returned') push(`dossier/${r.id}/${code}/${d.history.length}`, 'dossier', `Hồ sơ ${code} bị trả, cần bổ sung rồi gửi lại`, { unit: a.lead, round: r.id, codes: [code] }, r.date, to)
      else if (['submitted', 'reviewing'].includes(d.status) && near(d.reviewDue, AHEAD.review)) push(`review/${r.id}/${code}/${d.reviewDue}`, 'dossier', `${stepOf(r.flow, d.step)?.name || 'Thẩm định'} hồ sơ ${code}`, { ...(d.step ? { people: waitingOn(state, code, r.id) } : { person: d.reviewerId, unit: 'QLCL' }), round: r.id, codes: [code] }, d.reviewDue, to)
    }
    if (near(r.date, AHEAD.round)) {
      for (const [unit, n] of Object.entries(checkStats(checkRows(state, r.id))))
        if (n.chua) push(`check/${r.id}/${unit}/${r.date}`, 'check', `Khoa còn ${n.chua}/${n.total} tiêu chí chưa tự đánh giá trong kỳ "${r.name}"`, { unit }, r.date, `/unit-check?tab=fill&u=${unit}`)
      for (const [unit, codes] of Object.entries(unsent)) push(`round/${r.id}/${unit}/${r.date}`, 'dossier', `Còn ${codes.length} hồ sơ chưa gửi trong kỳ "${r.name}": ${codes.slice(0, 6).join(', ')}${codes.length > 6 ? '…' : ''}`, { unit, unsent: true, round: r.id, codes }, r.date, '/review')
    }
  }
  return out.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
}

// Nhắc việc thuộc về đơn vị: ghi thẳng ở unit, hoặc có người nhận (people: những người đang đến lượt ở bước của quy trình) trong đơn vị
export const isUnitReminder = (state, r, unit) => r.unit === unit || !!r.people?.some((id) => state.people.find((p) => p.id === id)?.unitId === unit)
// Người nhận, trưởng đơn vị nhận, hoặc Phòng QLCL / Ban Chỉ đạo
export const canHandleReminder = (u, r) => canManageAll(u) || r.person === u.id || !!r.people?.includes(u.id) || (u.role === 'manager' && r.unit === u.unitId)
