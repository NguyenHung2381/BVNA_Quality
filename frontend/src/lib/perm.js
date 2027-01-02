// Quy tắc phân quyền, dùng chung cho giao diện và máy chủ (server/policy.js) nên không import React ở đây
import { DEFAULT_ASSIGN } from '../data/catalog.js'
import { UNIT_STAFF, configOf } from './config.js'
import { resolveResp } from './resp.js'
import { isScoring, scopeOf } from './rules.js'
import { HEAD_ROLES, descendantsOf, hasProof, inTeam, isHeadTask, isLeadTask } from './taskflow.js'

export function assignmentOf(state, code, round = state.activeRoundId) {
  const s = scopeOf(state.overrides[code], round)
  return { ...DEFAULT_ASSIGN[code], ...(state.overrides[code] || {}), applicable: s.applicable, scope: s.basis ? s : undefined }
}

export const canManageAll = (u) => u && (u.role === 'admin' || u.role === 'leader')

// Quyền bật, tắt được cho từng người ở person.perms ({ review: true }); không ghi thì theo vai trò
export const PERMS = {
  viewAll: { label: 'Xem dữ liệu toàn viện', roles: ['leader', 'admin'] },
  assign: { label: 'Phân công chủ trì, hỗ trợ và phạm vi áp dụng', roles: ['leader', 'admin'] },
  review: { label: 'Thẩm định hồ sơ; xác nhận hiệu quả', roles: ['admin'] },
  org: { label: 'Quản lý đơn vị, nhân sự, tài khoản', roles: ['leader', 'admin', 'sysadmin'] },
}
export const roleHas = (role, key) => PERMS[key].roles.includes(role)
export const can = (u, key) => !!u && (u.perms?.[key] ?? roleHas(u.role, key))

export const canReview = (u) => can(u, 'review')
export const canManageOrg = (u) => can(u, 'org')
// Chỉ lưu quyền riêng khác với vai trò
export function ownPerms(role, perms) {
  const own = Object.entries(perms || {}).filter(([k, on]) => on !== roleHas(role, k))
  return own.length ? Object.fromEntries(own) : undefined
}
// Phân công, thẩm định cần thấy mọi đơn vị nên kèm luôn quyền xem
export const canViewAll = (u) => canManageAll(u) || can(u, 'viewAll') || can(u, 'assign') || can(u, 'review')
// Bật, tắt quyền riêng: chỉ người quản lý tài khoản theo vai trò, không phải người được cấp thêm quyền này
export const canGrant = (u) => canManageOrg(u) && roleHas(u.role, 'org')
// Người được cấp thêm quyền quản lý tài khoản không đụng tới người có quyền cao hơn, để không tự nâng quyền qua tài khoản của họ
export const canManagePerson = (u, p) => canGrant(u) || (canManageOrg(u) && ['manager', 'teamlead', 'member'].includes(p.role) && !Object.values(p.perms || {}).includes(true))

// Hồ sơ đã gửi thì không sửa kết quả chấm đến khi bị trả bổ sung. Mới gửi một phần thì chỉ khóa tiêu chí đã gửi: hỏi theo no
export const isLocked = (state, code, round = state.activeRoundId, no) => {
  const d = state.dossiers?.[`${round}/${code}`]
  return ['submitted', 'reviewing', 'pending', 'approved'].includes(d?.status) || (d?.status === 'partial' && !!d.parts[no])
}

export function canAssess(state, u, code) {
  if (!u) return false
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  if (!isScoring(round)) return false
  if (canManageAll(u)) return true
  const a = assignmentOf(state, code)
  return a.lead === u.unitId && u.role !== 'sysadmin'
}

// Chấm 1 tiêu chí: trưởng đơn vị chủ trì tiêu chuẩn hoặc chủ trì tiêu chí đó. Đầu mối chỉ nộp minh chứng (server/policy.js)
export function canAssessCrit(state, u, code, level, no) {
  if (isLocked(state, code, state.activeRoundId, no)) return false
  if (!u) return false
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  if (!isScoring(round)) return false
  if (canManageAll(u)) return true
  const r = resolveResp(state, code, level, no)
  if (r.ackStatus !== 'accepted') return false // khoa nhận rồi mới được làm
  return u.role === 'manager' && (canAssess(state, u, code) || r.lead === u.unitId)
}

// Đổi khoa chủ trì, khoa hỗ trợ: chỉ QLCL / Ban Chỉ đạo
export const canSetLead = (u) => can(u, 'assign')
// Chỉ định đầu mối, nhận / trả lại: trưởng khoa đang chủ trì phạm vi đó (hoặc QLCL)
export const canManageScope = (u, leadUnit) => canManageAll(u) || (u?.role === 'manager' && !!leadUnit && u.unitId === leadUnit)

// Xóa văn bản: bản đã từng ban hành thì chỉ trưởng đơn vị soạn thảo, Phòng QLCL, Ban Giám đốc
export const canDeleteDoc = (u, d) => canManageScope(u, d.unitId) || ((d.unitId === u.unitId || d.createdBy === u.id) && ![d, ...(d.versions || [])].some((v) => ['issued', 'expired'].includes(v.status)))

// Đổi người trong Mạng lưới QLCL của đơn vị: đầu mối được làm, nộp minh chứng tiêu chí đơn vị chủ trì, nên quyền theo phân công chứ không theo quản lý tài khoản
export const canManageNetwork = (u, unitId) => canSetLead(u) || canManageScope(u, unitId)

// Thực hiện và duyệt mục tiêu trong khoa. Thẩm định chỉ làm ở hồ sơ (lib/dossier.js)
// r: phân công đã phân giải của tiêu chí
export const canWorkCrit = (u, r) => !!u && (r.focal === u.id || canManageScope(u, r.lead))
export const canApproveCrit = (u, r) => canManageScope(u, r.lead)
// Trưởng đơn vị chủ trì tự làm thì không qua bước khoa duyệt, chuyển thẳng QLCL và ghi rõ (work.direct)
export const isUnitHead = (u, r) => HEAD_ROLES.includes(u?.role) && u.unitId === r.lead
export const DIRECT_NOTE = 'Trưởng khoa trực tiếp thực hiện'

// Các bước trong khoa áp dụng cho việc của người by, kèm who: ai duyệt được. Tổ trưởng duyệt người trong tổ mình; người chọn đích danh duyệt việc của khoa mình.
// Khoa không có ai phù hợp thì bỏ qua bước đó. Trưởng đơn vị tự làm thì không qua các bước này.
function unitSteps(state, steps, unitId, by, ok = () => true) {
  const p = state.people.find((x) => x.id === by)
  if (!steps.length || !UNIT_STAFF.includes(p?.role)) return []
  return steps
    .map((s) => ({ ...s, who: state.people.filter((x) => x.unitId === unitId && x.id !== by && UNIT_STAFF.includes(x.role) && (s.people.includes(x.id) || (s.roles.includes(x.role) && inTeam(p, x))) && ok(x)) }))
    .filter((s) => s.who.length)
}
const firstOpen = (steps, x) => steps.find((s) => x.status !== 'review' || !x.passed?.includes(s.id))
const isIn = (step, u) => !!step?.who.some((p) => p.id === u.id)

// r: phân công của tiêu chí, w: kết quả đã nộp
const workSteps = (state, r, w) => (w?.status === 'review' ? unitSteps(state, configOf(state).workSteps, r.lead, w.submittedBy) : [])
export const workStep = (state, r, w) => firstOpen(workSteps(state, r, w), w) // bước đang chờ, không có thì đến lượt trưởng khoa
export const canPassWork = (state, u, r, w) => isIn(workStep(state, r, w), u)
// Trưởng khoa duyệt thay bước đang chờ khi người của bước đó vắng; lịch sử ghi instead
export const canStandInWork = (state, u, r, w) => isUnitHead(u, r) && !!workStep(state, r, w)
export const reviewsWork = (state, u, r, w) => workSteps(state, r, w).some((s) => isIn(s, u))
// Duyệt kết quả w đã nộp: xong các bước trong khoa; người nộp không tự duyệt, trừ trưởng đơn vị trực tiếp làm
export const canApproveWork = (state, u, r, w) => canApproveCrit(u, r) && !workStep(state, r, w) && (w?.submittedBy !== u.id || isUnitHead(u, r))
// Xác nhận hiệu quả cải tiến: không phải người thực hiện việc đó hay việc chia ra từ đó. Đóng việc còn cần minh chứng (effectBlock)
export const canConfirmEffect = (tasks, u, t) => (canReview(u) || u.role === 'leader') && !!t.capa && t.status === 'done' && !t.capa.effects?.at(-1)?.ok && ![t, ...descendantsOf(tasks, t.id)].some((x) => x.assigneeId === u.id)
export const effectBlock = (tasks, t, ok) => (ok && !hasProof(tasks, t) ? 'Việc chưa có minh chứng hoàn thành. Chọn mở lại việc để người làm bổ sung.' : null)
export const canRequestSupport = (u, r) => canWorkCrit(u, r)
export const canHandleSupport = (u, q) => canManageScope(u, q.toUnit)
export const canFinishSupport = (u, q) => canHandleSupport(u, q) || q.assigneeId === u?.id
export const canCancelSupport = (u, q) => canManageAll(u) || q.createdBy === u?.id || (u?.role === 'manager' && u.unitId === q.fromUnit)

export function canEditAssignment(u) {
  return canSetLead(u)
}

export function canAssignTo(state, u, assigneeId) {
  if (canManageAll(u)) return true
  if (assigneeId === u.id) return true
  const p = state.people.find((x) => x.id === assigneeId)
  if (u.role === 'teamlead') return !!p && inTeam(p, u)
  return u.role === 'manager' && p?.unitId === u.unitId
}

export function canEditTask(u, t) {
  if (t.status === 'done') return canCloseTask(u, t) // đã nghiệm thu thì người làm không tự mở lại
  if (canManageAll(u)) return true
  if (t.createdBy === u.id || t.assigneeId === u.id) return true
  if (t.parentId && (t.trackerId === u.id || t.ownerId === u.id)) return true
  return u.role === 'manager' && t.unitId === u.unitId
}

// Người giao / trưởng đơn vị / QLCL: sửa nội dung, hạn, người làm; nghiệm thu "Hoàn thành"; xóa.
// Người thực hiện và người theo dõi chỉ cập nhật tiến độ, chuyển đến "Chờ nghiệm thu".
// Không ai tự nghiệm thu việc người khác giao cho chính mình, kể cả Phòng QLCL, Ban Giám đốc. Việc tự giao cho mình thì được.
export function canCloseTask(u, t) {
  if (t.createdBy === u.id) return true
  if (t.assigneeId === u.id) return false
  if (canManageAll(u)) return true
  if (t.ownerId === u.id) return true
  return u.role === 'manager' && t.unitId === u.unitId
}

// Việc khắc phục Ban Giám đốc giao: trưởng khoa vẫn sửa nội dung, nghiệm thu, nhưng không xóa, không đổi hạn
export const isOrdered = (state, u, t) => !!t.capa && u.role === 'manager' && t.createdBy !== u.id && state.people.find((p) => p.id === t.createdBy)?.role === 'leader'

// Chia tiếp việc được giao: trưởng khoa → tổ trưởng, nhân viên; tổ trưởng → nhân viên trong tổ
export const canDelegate = (state, u, t) =>
  t.status !== 'done' && ((isHeadTask(state, t) && canManageScope(u, t.unitId)) || (isLeadTask(state, t) && (t.assigneeId === u.id || canManageScope(u, t.unitId))))

// Bước trong khoa trước khi nghiệm thu. Việc tự giao và việc hỗ trợ khoa khác (đóng cùng yêu cầu) không qua các bước này; người nghiệm thu được thì khỏi xem trước
const taskSteps = (state, t) => (t.supportId || t.createdBy === t.assigneeId ? [] : unitSteps(state, configOf(state).taskSteps, t.unitId, t.assigneeId, (p) => !canCloseTask(p, t)))
export const taskStep = (state, t) => firstOpen(taskSteps(state, t), t)
export const canPassTask = (state, u, t) => t.status === 'review' && isIn(taskStep(state, t), u)
export const canStandInTask = (state, u, t) => t.status === 'review' && isUnitHead(u, { lead: t.unitId }) && canCloseTask(u, t) && !!taskStep(state, t)
export const reviewsTask = (state, u, t) => taskSteps(state, t).some((s) => isIn(s, u))
// Lý do chưa nghiệm thu được vì còn bước trong khoa, hoặc null; các điều kiện khác ở submitBlock, closeBlock (lib/taskflow.js)
export function stepBlock(state, t, status) {
  const step = status === 'done' && taskStep(state, t)
  return step ? `Việc phải nộp nghiệm thu và qua bước "${step.name}" trước (${step.who.map((p) => p.name).join(', ')}).` : null
}
