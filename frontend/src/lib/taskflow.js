// Luồng giao việc nhiều cấp: Ban Giám đốc → trưởng khoa → tổ trưởng → nhân viên trong tổ (hoặc trưởng khoa → nhân viên)
// - Nhiệm vụ cấp trên giao: công việc thường, người thực hiện là trưởng đơn vị
// - Việc con (parentId): trưởng khoa phân công cho tổ trưởng, nhân viên trong khoa
// - Tổ trưởng chia tiếp việc mình nhận cho nhân viên trong tổ (person.leadId = tổ trưởng)
// - ownerId: người nhận việc cấp trên trực tiếp, là người nghiệm thu việc con
// - trackerId: nhân viên theo dõi tiến độ; ghi ở nhiệm vụ và chép xuống từng việc con
import { normReport, reportBlock } from './report.js'
import { isOverdue } from './rules.js'

export const HEAD_ROLES = ['manager', 'admin']

export const childrenOf = (tasks, id) => (id ? tasks.filter((t) => t.parentId === id) : [])
// Mọi việc bên dưới, kể cả việc tổ trưởng chia tiếp
export const descendantsOf = (tasks, id) => childrenOf(tasks, id).flatMap((t) => [t, ...descendantsOf(tasks, t.id)])
// t.progress luôn do syncProgress tính, không nhập tay
export const taskProgress = (t) => (t.status === 'done' ? 100 : Number(t.progress) || 0)

// Nhiệm vụ giao cho trưởng đơn vị nên có thể phân công tiếp xuống khoa
export function isHeadTask(state, t) {
  if (!t || t.parentId || t.supportId) return false
  const p = state.people.find((x) => x.id === t.assigneeId)
  return !!p && HEAD_ROLES.includes(p.role) && p.unitId === t.unitId
}

// Việc giao cho tổ trưởng nên có thể chia tiếp cho nhân viên trong tổ
export function isLeadTask(state, t) {
  if (!t || t.supportId) return false
  const p = state.people.find((x) => x.id === t.assigneeId)
  return p?.role === 'teamlead' && p.unitId === t.unitId
}

// Người tổ trưởng được giao việc: nhân viên trong tổ, hoặc nhân viên cùng khoa chưa xếp tổ
export const inTeam = (p, lead) => p.role === 'member' && p.unitId === lead.unitId && (!p.leadId || p.leadId === lead.id)

// Nhiệm vụ cấp trên giao cho khoa mà trưởng khoa chưa phân công cho ai
export const waitingDelegation = (state, unitId) =>
  state.tasks.filter((t) => t.unitId === unitId && (t.status === 'todo' || t.status === 'doing') && t.createdBy !== t.assigneeId && isHeadTask(state, t) && !childrenOf(state.tasks, t.id).length)

export function flowStats(children) {
  const total = children.length
  return {
    total,
    done: children.filter((t) => t.status === 'done').length,
    review: children.filter((t) => t.status === 'review').length,
    overdue: children.filter(isOverdue).length,
    progress: total ? Math.round(children.reduce((n, t) => n + taskProgress(t), 0) / total) : 0,
  }
}

// Nhiệm vụ cụ thể do người giao ghi (khác các bước người làm tự thêm trong cùng danh sách)
export const givenSteps = (t) => (t?.checklist || []).filter((c) => c.by && c.by !== t.assigneeId)

// Nhiệm vụ dùng để tính tiến độ: do người giao ghi; việc tự giao cho mình thì tính mọi bước đã ghi
export const countedSteps = (t) => (t.createdBy === t.assigneeId ? t.checklist || [] : givenSteps(t)).filter((c) => c.text?.trim())

// Tiến độ của việc không chia tiếp = số nhiệm vụ cụ thể đã xong / tổng số.
// Chưa ghi nhiệm vụ nào thì cả việc tính là một nhiệm vụ, xong khi nộp nghiệm thu.
export function stepProgress(t) {
  if (t.status === 'done') return 100
  const steps = countedSteps(t)
  if (!steps.length) return t.status === 'review' ? 100 : 0
  return Math.round((steps.filter((c) => c.done).length / steps.length) * 100)
}

export function syncProgress(tasks, t) {
  const kids = childrenOf(tasks, t.id)
  t.progress = kids.length && t.status !== 'done' ? flowStats(kids).progress : stepProgress(t)
}

// Tính lại tiến độ mọi công việc (dữ liệu cũ còn tiến độ nhập tay): việc con trước, nhiệm vụ cấp trên sau
export function syncAll(state) {
  const visit = (t) => {
    childrenOf(state.tasks, t.id).forEach(visit)
    syncProgress(state.tasks, t)
  }
  const ids = new Set(state.tasks.map((t) => t.id))
  state.tasks.filter((t) => !ids.has(t.parentId)).forEach(visit)
  return state
}

// Tính lại tiến độ, trạng thái của nhiệm vụ từ các việc con, rồi tính tiếp lên cấp trên. Sửa trực tiếp trên bản nháp.
export function rollup(tasks, id) {
  const p = id && tasks.find((t) => t.id === id)
  if (!p || p.status === 'done') return
  const kids = childrenOf(tasks, id)
  syncProgress(tasks, p)
  if (p.status === 'todo' && kids.some((t) => t.status !== 'todo')) p.status = 'doing'
  if (p.status === 'review' && kids.some((t) => t.status !== 'done')) p.status = 'doing'
  rollup(tasks, p.parentId)
}

// Yêu cầu hỗ trợ và việc tạo từ nó đóng cùng nhau. d: bản nháp trạng thái
// Nghiệm thu việc thì yêu cầu hoàn thành
export function finishSupport(d, t, at) {
  const q = t.supportId && t.status === 'done' && d.support.find((x) => x.id === t.supportId && x.status === 'accepted')
  if (!q) return
  const result = q.result || t.report?.result || ''
  Object.assign(q, { status: 'done', result, doneAt: at, history: [...(q.history || []), { at, by: d.currentUserId, status: 'done', note: result }] })
}
// Việc người làm chưa ghi gì nên xóa được
export const untouched = (t) => t.status === 'todo' && !t.progress && !t.report && !t.comments?.length
// Hủy yêu cầu thì bỏ việc; người làm đã ghi kết quả thì đóng việc để giữ lại
export function cancelSupportTask(d, supportId, at) {
  d.tasks = d.tasks.filter((t) => t.supportId !== supportId || !untouched(t))
  for (const t of d.tasks)
    if (t.supportId === supportId && t.status !== 'done')
      Object.assign(t, { status: 'done', progress: 100, doneAt: at, updatedAt: at, comments: [...(t.comments || []), { id: `c-${at}`, at, by: d.currentUserId, text: 'Đơn vị gửi đã hủy yêu cầu hỗ trợ nên việc đóng lại.' }] })
}

// Minh chứng nằm ở việc này hoặc ở việc đã phân công bên dưới
export const hasProof = (tasks, t) => [t, ...descendantsOf(tasks, t.id)].some((x) => x.report?.proofs?.length)

// Lý do chưa được nộp / hoàn thành nhiệm vụ, hoặc null
export function closeBlock(tasks, t, status) {
  if (status !== 'done' && t.parentId && tasks.find((x) => x.id === t.parentId)?.status === 'done') return 'Nhiệm vụ cấp trên đã nghiệm thu, cần mở lại nhiệm vụ đó trước.'
  if (status !== 'review' && status !== 'done') return null
  const open = childrenOf(tasks, t.id).filter((x) => x.status !== 'done').length
  if (open) return `Còn ${open} việc đã phân công chưa hoàn thành.`
  // đòi ngay lúc nộp: việc đã đóng thì không bổ sung được nữa, sẽ kẹt ở bước xác nhận hiệu quả
  return t.capa && !hasProof(tasks, t) ? 'Việc khắc phục cần ít nhất một minh chứng ở phần Kết quả và minh chứng.' : null
}
// Nộp nhanh, kéo thẻ cũng phải có kết quả như khi nộp trong chi tiết công việc; việc đã chia thì tính theo việc con
export const submitBlock = (tasks, t, status) => {
  const why = closeBlock(tasks, t, status)
  if (why || status !== 'review' || childrenOf(tasks, t.id).length) return why
  const miss = reportBlock(normReport(t.report))
  return miss && `${miss}. Mở chi tiết công việc để nhập.`
}
