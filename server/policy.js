// Kiểm tra quyền cho từng thay đổi. Quy tắc gốc nằm ở src/lib/perm.js; ở đây chỉ xét trường nào được đổi, bởi ai.
import { isDeepStrictEqual } from 'node:util'
import { STD_BY_CODE } from '../frontend/src/data/catalog.js'
import {
  canApproveCrit, canAssess, canAssessCrit, canAssignTo, canCancelSupport, canCloseTask, canConfirmEffect, canDelegate, canEditTask, canFinishSupport, canHandleSupport,
  PERMS, canGrant, isUnitHead, canManageAll, canManageNetwork, canManageOrg, canManagePerson, canManageScope, canRequestSupport, canReview, canSetLead, canWorkCrit, effectBlock, isLocked,
  canPassTask, canPassWork, canStandInTask, canStandInWork, reviewsTask, taskBlock, taskStep, workStep,
} from '../frontend/src/lib/perm.js'
import { isList, splitAssessment } from '../frontend/src/lib/records.js'
import { critRespKey, isUnsent, leaderOf, leadersOf, levelKey, parseKey, respAt as resolve } from '../frontend/src/lib/resp.js'
import { frozenRounds, nextNo } from '../frontend/src/lib/criteria.js'
import { actionOf, applyDossier, dossierActions, dossierBlock, roundBlock } from '../frontend/src/lib/dossier.js'
import { flowBlock, flowOf } from '../frontend/src/lib/flow.js'
import { metricIssues } from '../frontend/src/lib/metrics.js'
import { canHandleReminder, remindersOf } from '../frontend/src/lib/remind.js'
import { RESULTS, allCrits, critOf, isScoring, passBlock, passIssue, settle } from '../frontend/src/lib/rules.js'
import { descendantsOf, givenSteps, untouched } from '../frontend/src/lib/taskflow.js'
import { canFillCheck, parseCheck } from '../frontend/src/lib/unitCheck.js'

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message)
    Object.assign(this, { status, extra })
  }
}

const changedFields = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((k) => !isDeepStrictEqual(a?.[k], b?.[k]))
const only = (fields, allowed) => fields.every((f) => allowed.includes(f))

// Khóa phải trỏ tới tiêu chuẩn / mức / tiêu chí có thật và viết đúng dạng chuẩn ("1.1.1#01" không hợp lệ)
function validKey(state, key, scopes) {
  const p = parseKey(key)
  if (!scopes.includes(p.scope) || !Object.hasOwn(STD_BY_CODE, p.code)) return false
  if (p.scope === 'crit') return !!critOf(state.overrides, p.code, p.no) && key === critRespKey(p.code, p.no)
  if (p.scope === 'level') return [1, 2, 3].includes(p.level) && key === levelKey(p.code, p.level)
  return key === p.code
}
const KEY_SCOPES = { dossiers: ['std'], unitChecks: ['std'], overrides: ['std'], resp: ['std', 'level', 'crit'], work: ['crit'], assessments: ['crit'] }

const ancestors = (state, t) => {
  const p = t.parentId && state.tasks.find((x) => x.id === t.parentId)
  return p ? [p, ...ancestors(state, p)] : []
}

// Trường người thực hiện, người theo dõi được cập nhật
const PROGRESS = ['status', 'progress', 'checklist', 'comments', 'history', 'report', 'remind', 'returned', 'start', 'updatedAt', 'doneAt', 'capa']
const fixedSteps = (t) => givenSteps(t).map(({ done: _, ...c }) => c)

function taskAllowed(state, u, old, next) {
  if (!old) {
    const parent = next.parentId && state.tasks.find((t) => t.id === next.parentId)
    const support = next.supportId && state.support.find((q) => q.id === next.supportId)
    // tạo việc khắc phục từ tiêu chí Không đạt của tiêu chuẩn khoa mình chủ trì
    const gap = STD_BY_CODE[next.standardCode] && state.rounds.some((r) => canAssess({ ...state, activeRoundId: r.id }, u, next.standardCode)) && next.unitId === u.unitId
    // quyết định khắc phục thì giao luôn việc cho đơn vị phải khắc phục
    const fix = STD_BY_CODE[next.standardCode] && state.rounds.some((r) => dossierActions(state, u, next.standardCode, r.id).includes('fix'))
    return (
      next.createdBy === u.id &&
      (!next.assigneeId || gap || fix || canAssignTo(state, u, next.assigneeId)) &&
      (!parent || canDelegate(state, u, parent)) &&
      (!next.supportId || (!!support && canHandleSupport(u, support)))
    )
  }
  const up = ancestors(state, old)
  const support = old.supportId && state.support.find((q) => q.id === old.supportId)
  const dropping = !!support && canCancelSupport(u, support)
  if (!next) return [old, ...up].some((t) => canCloseTask(u, t)) || (dropping && untouched(old))

  let f = changedFields(old, next)
  // đơn vị gửi hủy yêu cầu hỗ trợ: đóng việc đã giao, không đụng kết quả người làm đã ghi
  if (dropping && support.status === 'accepted' && next.status === 'done' && only(f, ['status', 'progress', 'doneAt', 'updatedAt', 'comments']) && appended(old.comments, next.comments, u)) return true
  if (only(f, ['comments'])) {
    const before = old.comments || []
    const after = next.comments || []
    if (isDeepStrictEqual(after.slice(0, before.length), before) && after.slice(before.length).every((c) => c.by === u.id)) return true
  }
  // người duyệt bước trong khoa: cho qua bước (checkPassed) hoặc trả lại làm tiếp
  if (canPassTask(state, u, old) && appended(old.history, next.history, u)) {
    if (only(f, ['passed', 'history', 'updatedAt'])) return true
    if (next.status === 'doing' && only(f, ['status', 'returned', 'comments', 'history', 'progress', 'remind', 'updatedAt']) && appended(old.comments, next.comments, u)) return true
  }
  if (f.includes('trackerId')) {
    if (![old, ...up].some((t) => canDelegate(state, u, t))) return false
    f = f.filter((k) => k !== 'trackerId')
    if (only(f, ['updatedAt'])) return true
  }
  const finishing = f.includes('status') && next.status === 'done'
  if (canCloseTask(u, old)) {
    return !f.includes('createdBy') && !f.includes('supportId') && (!f.includes('assigneeId') || canAssignTo(state, u, next.assigneeId))
  }
  if (canEditTask(u, old)) {
    return only(f, PROGRESS) && (!finishing || (!!support && canFinishSupport(u, support))) && isDeepStrictEqual(fixedSteps(old), fixedSteps(next))
  }
  // cập nhật việc con kéo theo tiến độ, trạng thái của nhiệm vụ cấp trên
  return only(f, ['progress', 'status', 'updatedAt']) && (!f.includes('status') || next.status === 'doing') && descendantsOf(state.tasks, old.id).some((t) => canEditTask(u, t) || reviewsTask(state, u, t))
}

function supportAllowed(state, u, old, next) {
  if (!next) return false
  if (!old) {
    const crits = (next.nos?.length ? next.nos : [null]).map((no) => (no == null ? next.code : critRespKey(next.code, no)))
    return (
      next.createdBy === u.id &&
      next.status === 'sent' &&
      crits.every((k) => validKey(state, k, ['std', 'crit']) && resolve(state, k).lead === next.fromUnit && canRequestSupport(u, resolve(state, k)))
    )
  }
  const f = changedFields(old, next)
  if (!only(f, ['status', 'history', 'assigneeId', 'acceptedAt', 'taskId', 'reason', 'arbitrated', 'result', 'doneAt'])) return false
  if (next.arbitrated && !old.arbitrated) return false
  if (f.includes('assigneeId') && next.status !== 'accepted') return false
  if (!f.includes('status')) return false
  if (next.status === 'accepted' || next.status === 'rejected') return old.status === 'sent' && canHandleSupport(u, old)
  // việc của yêu cầu đã được nghiệm thu thì yêu cầu hoàn thành theo
  if (next.status === 'done') return old.status === 'accepted' && (canFinishSupport(u, old) || state.tasks.some((t) => t.supportId === old.id && t.status === 'done'))
  return next.status === 'cancelled' && canCancelSupport(u, old)
}

function workAllowed(state, u, old, next, key) {
  if (!next) return false
  const r = resolve(state, key)
  const f = changedFields(old, next)
  // thẩm định viên trả hồ sơ: tiêu chí cần bổ sung quay về đầu mối
  if (next.status === 'returned' && !next.direct && only(f, ['status', 'note', 'history', 'updatedAt', 'updatedBy', 'direct']) && appended(old?.history, next.history, u) && state.rounds.some((x) => dossierActions(state, u, parseKey(key).code, x.id).some((a) => a === 'return' || a === 'bounce'))) return true
  if (only(f, ['blocker', 'updatedAt', 'updatedBy']) && !next.blocker && old?.blocker?.by === u.id) return true
  // người duyệt bước trong khoa: cho qua bước (checkPassed) hoặc trả lại đầu mối
  if (canPassWork(state, u, r, old) && appended(old.history, next.history, u) && only(f, next.status === 'returned' ? ['status', 'note', 'history', 'updatedAt', 'updatedBy'] : ['passed', 'history', 'updatedAt', 'updatedBy'])) return true
  if (!canWorkCrit(u, r)) return false
  const approver = canApproveCrit(u, r)
  const [from, to] = [old?.status === 'verified' ? 'approved' : old?.status, next.status === 'verified' ? 'approved' : next.status]
  if (f.includes('verifiedBy') || f.includes('verifiedAt')) return false
  if (f.includes('due') && !approver) return false
  for (const k of ['submittedBy', 'approvedBy']) if (f.includes(k) && next[k] !== u.id) return false
  if ((f.includes('approvedBy') || f.includes('approvedAt')) && !approver) return false
  if (from === to) return !(from === 'approved' && (f.includes('evidence') || f.includes('report')))
  return approver || (from !== 'approved' && to !== 'approved' && to !== 'returned')
}

const RULES = {
  // Trưởng đơn vị quản lý tổ trưởng, nhân viên của mình; sửa thông tin của mình nhưng không đổi vai trò, đơn vị
  people: (state, u, old, next) => {
    const mine = (p) => p.unitId === u.unitId && ['teamlead', 'member'].includes(p.role)
    if (u.role !== 'manager') return false
    if (old?.id === u.id) return !!next && next.role === old.role && next.unitId === old.unitId
    return (!old || mine(old)) && (!next || mine(next))
  },
  // frontend tạo sẵn {} khi trưởng khoa chỉ định đầu mối
  overrides: (state, u, old, next) => !old && !!next && !Object.keys(next).length,
  // supportAck: checkSupportAck đã xét
  resp: (state, u, old, next, key) => {
    const all = changedFields(old, next)
    const f = all.filter((k) => k !== 'supportAck')
    return f.length || !all.length ? only(f, ['focal', 'ack']) && canManageScope(u, resolve(state, key).lead) : true
  },
  work: workAllowed,
  assessments: (state, u, old, next, id) => {
    const [round, key] = splitAssessment(id)
    const p = parseKey(key)
    if (!next) return false
    if (canAssessCrit({ ...state, activeRoundId: round }, u, p.code, critOf(state.overrides, p.code, p.no).level, p.no)) return true
    // đầu mối chỉ ghi bằng chứng, văn bản đã nộp; kết quả chỉ được đổi khi căn cứ mới không còn cho ghi Đạt
    const r = resolve(state, key)
    const { evidence, docIds, updatedAt, updatedBy } = next
    return r.focal === u.id && r.ackStatus === 'accepted' && isDeepStrictEqual(next, settle({ ...old, evidence, docIds, updatedAt, updatedBy }, state.documents))
  },
  tasks: taskAllowed,
  support: supportAllowed,
  documents: (state, u, old, next) =>
    old ? (old.unitId === u.unitId || old.createdBy === u.id) && (!next || next.createdBy === old.createdBy) : next.createdBy === u.id,
  // đơn vị nguồn nhập và xác nhận số liệu của mình
  metrics: (state, u, old, next) => (old ? old.createdBy === u.id || canManageScope(u, old.unitId) : next.createdBy === u.id) && (!next || !old || next.createdBy === old.createdBy),
  dossiers: () => true, // checkDossier đã xét
  reminders: () => true, // checkReminder đã xét
  unitChecks: () => true, // checkUnitCheck đã xét
  reports: () => false,
  units: (state, u, old, next, id) => !!old && !!next && only(changedFields(old, next), ['network']) && canManageNetwork(u, id),
  rounds: () => false,
  settings: () => false,
  milestones: () => false,
}

// Phần ghi của người được cấp riêng quyền thẩm định; ai được duyệt mục nào đã xét ở check
const REVIEW = {
  tasks: (state, u, old, next) => {
    if (!old || !next) return false
    const f = changedFields(old, next)
    // xác nhận chưa hiệu quả thì mở lại việc, kéo theo tiến độ của nhiệm vụ cấp trên
    if (!f.includes('capa')) return only(f, ['progress', 'status', 'updatedAt']) && (!f.includes('status') || next.status === 'doing') && descendantsOf(state.tasks, old.id).some((t) => canConfirmEffect(u, t))
    return only(changedFields(old.capa, next.capa), ['effects']) && only(f, ['capa', 'updatedAt', ...(next.capa?.effects?.at(-1)?.ok ? [] : ['status', 'due', 'returned', 'doneAt', 'history', 'progress'])]) && (!f.includes('status') || next.status === 'doing')
  },
}

// Bản ghi mà quyền đi theo quyền riêng của từng người; còn lại theo vai trò quản lý
const FULL = {
  people: (u, old, next) => [old, next].every((p) => !p || canManagePerson(u, p)),
  units: canManageOrg,
  overrides: canSetLead,
  resp: canSetLead,
}

const bad = (message) => {
  throw new HttpError(400, message)
}
const deny = (message) => {
  throw new HttpError(403, message)
}
// Lịch sử chỉ được nối thêm một dòng, do chính người đang thao tác ghi
const appended = (old, next, u) => {
  const [a, b] = [old || [], next || []]
  return b.length === a.length + 1 && isDeepStrictEqual(b.slice(0, -1), a) && b.at(-1).by === u.id ? b.at(-1) : null
}

function checkAssessment(state, u, round, key, old, next) {
  const { code } = parseKey(key)
  const r = state.rounds.find((x) => x.id === round)
  if (!r) bad('Kỳ đánh giá không tồn tại')
  if (r.kind === 'assign') deny(`Đợt "${r.name}" chỉ phân loại, giao trách nhiệm, không chấm điểm`)
  // kỳ dự thảo: chỉ nhận kết quả sao chép từ kỳ trước lúc tạo
  if (r.status !== 'open' && !(r.status === 'draft' && !old && canManageAll(u))) deny(`Kỳ "${r.name}" ${r.status === 'closed' ? 'đã khóa' : 'chưa mở'}`)
  const f = changedFields(old, next)
  if (next && f.some((k) => k === 'verifiedBy' || k === 'verifiedAt')) deny('Thẩm định ở hồ sơ tiêu chuẩn, không thẩm định từng tiêu chí')
  if (isLocked(state, code, round, parseKey(key).no)) deny(`Hồ sơ ${code} đã gửi thẩm định, chỉ sửa được khi bị trả bổ sung`)
  if (!next) return
  if (next.result != null && !Object.hasOwn(RESULTS, next.result)) bad(`Kết quả tiêu chí ${key} không hợp lệ. Tiêu chí không áp dụng thì ghi ở Bộ tiêu chí`)
  const block = next.result === 'dat' && passBlock(next, state.documents)
  if (block) bad(`${key}: ${block.text}`)
}

// Bước trong khoa đã qua (passed): chỉ thêm đúng bước đang chờ, do người của bước đó hoặc trưởng khoa duyệt thay (standIn) và ghi rõ; nộp lại thì đi từ đầu. step: bước đang chờ của old
function checkPassed(u, old, next, step, standIn) {
  const [a, b] = [old?.passed || [], next.passed || []]
  if (next.status === 'review' && old?.status !== 'review') return b.length && bad('Nộp lại thì phải qua lại các bước duyệt trong khoa')
  if (next.status === 'review' && a.length && changedFields(old, next).some((k) => k === 'evidence' || k === 'report')) bad('Kết quả đã qua một bước duyệt trong khoa nên không sửa được. Trả lại rồi mới sửa.')
  if (isDeepStrictEqual(a, b)) return
  if (old?.status !== 'review' || next.status !== 'review' || !step || !isDeepStrictEqual(b, [...a, step.id])) bad('Bước duyệt trong khoa không đúng thứ tự')
  const own = step.who.some((p) => p.id === u.id)
  if (!own && !standIn) deny(`Bạn không duyệt được ở bước "${step.name}"`)
  const line = appended(old.history, next.history, u)
  if (!own && !(line?.instead && line.name === step.name)) bad('Duyệt thay thì phải ghi rõ trong lịch sử')
  if (own && line?.instead) bad('Người của bước này không phải duyệt thay')
}

// Khoa nhận rồi mới được làm; người nộp không tự duyệt, trừ trưởng đơn vị trực tiếp làm (direct). Áp dụng cho cả Phòng QLCL, Ban Giám đốc
function checkWork(state, u, key, old, next) {
  if (!next) return
  const f = changedFields(old, next)
  const r = resolve(state, key)
  const approving = next.status === 'approved' && !['approved', 'verified'].includes(old?.status)
  const doing = (f.includes('status') && next.status !== 'returned') || f.includes('evidence') || f.includes('report')
  const step = workStep(state, r, old)
  checkPassed(u, old, next, step, canStandInWork(state, u, r, old))
  if (doing && r.ackStatus !== 'accepted') deny('Khoa chủ trì chưa nhận phân công tiêu chí này nên chưa làm được')
  if (!approving) return f.includes('direct') && next.direct && bad('Đánh dấu trưởng khoa trực tiếp thực hiện không hợp lệ')
  if (next.approvedBy !== u.id) bad('Người duyệt không đúng')
  if (step) bad(`Kết quả đang chờ bước "${step.name}" trong khoa`)
  const self = next.submittedBy === u.id
  if (self && !isUnitHead(u, r)) deny('Người nộp không tự duyệt kết quả của mình')
  if (self !== !!next.direct) bad('Trưởng khoa tự làm thì phải ghi rõ trưởng khoa trực tiếp thực hiện')
  if (!self && (old?.status !== 'review' || next.submittedBy !== old.submittedBy)) bad('Chỉ duyệt được kết quả đã nộp')
}

// Trưởng khoa hỗ trợ tự nhận hoặc từ chối kèm lý do cho khoa mình; người phân công chỉ xóa được khi đổi khoa hỗ trợ
function checkSupportAck(state, u, key, old, next) {
  const r = resolve(state, key)
  for (const unit of changedFields(old?.supportAck, next?.supportAck)) {
    const a = next?.supportAck?.[unit]
    if (!a) {
      if (!canSetLead(u)) deny('Khoa không xóa được xác nhận hỗ trợ')
      continue
    }
    if (!isUnitHead(u, { lead: unit })) deny('Chỉ trưởng khoa hỗ trợ được nhận hoặc từ chối phần của khoa mình')
    if (!r.support.includes(unit) || r.supportKey[unit] !== key) bad('Khoa không được phân công hỗ trợ phạm vi này, hãy tải lại trang')
    if (isUnsent(r)) bad('Phòng QLCL chưa gửi phân công này')
    if (!['accepted', 'rejected'].includes(a.status) || a.by !== u.id || !a.at) bad('Xác nhận hỗ trợ không hợp lệ')
    if (a.status === 'rejected' && old?.supportAck?.[unit]?.status === 'accepted') deny('Khoa đã nhận hỗ trợ nên không từ chối được nữa, hãy báo Phòng QLCL đổi khoa hỗ trợ')
    if (a.status === 'rejected' && (typeof a.note !== 'string' || !a.note.trim())) bad('Từ chối hỗ trợ phải ghi lý do')
  }
}

// QLCL gửi → khoa nhận hoặc trả lại kèm lý do → QLCL chuyển khoa khác hoặc giữ nguyên kèm lý do → khoa nhận
function checkResp(state, u, key, old, next) {
  const f = changedFields(old, next)
  if (f.includes('sent') && next?.sent && (next.sent.by !== u.id || !next.sent.at)) bad('Người gửi phân công không đúng')
  if (f.includes('sent') && next?.sent && !leaderOf(state, parseKey(key).code)) bad(`Tiêu chuẩn ${parseKey(key).code} chưa có lãnh đạo chỉ đạo, hãy phân lãnh đạo trước khi gửi cho khoa`)
  const a = next?.ack
  if (!f.includes('ack')) return
  if (!a) return canSetLead(u) || deny('Khoa không xóa được xác nhận phân công')
  const r = resolve(state, key)
  if (a.by !== u.id || !a.at) bad('Người xác nhận phân công không đúng')
  if (!next.lead && parseKey(key).scope === 'crit' && a.lead !== r.lead) bad('Khoa chủ trì vừa thay đổi, hãy tải lại trang')
  if (['transfer', 'kept'].includes(a.status) && !a.note?.trim()) bad('Trả lại hoặc giữ nguyên phân công phải ghi lý do')
  if (a.status === 'kept') {
    if (!canSetLead(u)) deny('Chỉ Phòng QLCL giữ nguyên phân công')
    if (r.ackStatus !== 'transfer' || !a.kept) bad('Khoa chưa trả lại phần này')
  } else if (['accepted', 'transfer'].includes(a.status)) {
    if (!r.ack && !r.sent) bad('Phòng QLCL chưa gửi phân công này')
    if (r.ack?.kept && a.status === 'transfer') deny('Phòng QLCL đã giữ nguyên phân công, khoa không trả lại lần nữa')
    if (r.ack?.kept && !a.kept) bad('Phải giữ quyết định của Phòng QLCL')
  } else bad('Trạng thái nhận phân công không hợp lệ')
}

function checkDossier(state, u, id, old, next) {
  const [round, code] = splitAssessment(id)
  // xóa kỳ thì kỳ đã bị gỡ trước, hồ sơ xóa theo sau
  if (!next) return canManageAll(u) || deny('Không được xóa hồ sơ')
  if (!state.rounds.some((r) => r.id === round)) bad('Kỳ đánh giá không tồn tại')
  const action = actionOf(old, next)
  if (!action || !dossierActions(state, u, code, round).includes(action)) deny(`Bạn không được chuyển hồ sơ ${code} sang bước này`)
  const h = appended(old?.history, next.history, u)
  if (!h || h.status !== (['assign', 'fix', 'bounce', 'pass'].includes(action) ? action : next.status)) bad('Lịch sử hồ sơ không hợp lệ')
  const allowed = { submit: ['version', 'submittedBy', 'submittedAt', 'fixes'], fix: ['fixes'], assign: ['reviewerId', 'reviewDue'], start: ['reviewerId'], send: ['parts'], bounce: ['parts'], return: ['parts'], reopen: ['parts'] }[action] || []
  if (!only(changedFields(old, next), ['status', 'history', 'step', ...allowed])) bad('Hồ sơ có thay đổi không hợp lệ')
  if (action === 'submit' && (next.submittedBy !== u.id || next.version !== (old?.version || 0) + 1)) bad('Người gửi hoặc phiên bản không đúng')
  if (action === 'submit' && next.fixes) bad('Gửi lại hồ sơ thì phải bỏ quyết định khắc phục cũ')
  if (action === 'fix' && !isDeepStrictEqual(h.fixes, next.fixes)) bad('Quyết định khắc phục không khớp lịch sử')
  if (action === 'start' && next.reviewerId !== (old.reviewerId || u.id)) bad('Thẩm định viên không đúng')
  if (h.issues?.some((x) => !x.reason?.trim() || !critOf(state.overrides, code, x.no))) bad('Nội dung cần bổ sung phải có mã tiêu chí và lý do')
  const block = dossierBlock(state, code, action, { ...h, reviewerId: next.reviewerId }, round)
  if (block) bad(block)
  const right = applyDossier(state, u, code, action, h, h.at, round)
  if (!isDeepStrictEqual(next.parts, right.parts)) bad('Danh sách tiêu chí đã gửi không khớp lịch sử')
  const place = (d) => [d.status, d.step, d.history.at(-1).step, d.history.at(-1).name]
  if (!isDeepStrictEqual(place(next), place(right))) bad('Quy trình duyệt vừa thay đổi, hãy tải lại trang rồi thử lại')
}

// Người phân công chỉ thêm, bớt tiêu chí; khoa chỉ ghi kết quả của tiêu chí đã được phân
function checkUnitCheck(state, u, id, old, next) {
  const { round, unit, code } = parseCheck(id)
  const r = state.rounds.find((x) => x.id === round)
  // xóa kỳ thì kỳ đã bị gỡ trước, kết quả của khoa xóa theo sau
  if (!r) return next ? bad('Kỳ đánh giá không tồn tại') : canManageAll(u) || deny('Không được xóa kết quả tự đánh giá của khoa')
  if (r.kind === 'assign' || r.status === 'closed') deny(`Kỳ "${r.name}" ${r.status === 'closed' ? 'đã khóa' : 'không chấm điểm'}`)
  if (!state.units.some((x) => x.id === unit)) bad('Đơn vị không tồn tại')
  const [a, b] = [old?.items || {}, next?.items || {}]
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (next && (!only(Object.keys(next), ['items']) || !isObj(next.items) || !Object.keys(b).length || !Object.values(b).every(isObj))) bad('Nội dung tự đánh giá không hợp lệ')
  for (const no of changedFields(a, b)) {
    if (!a[no] || !b[no]) {
      if (!canSetLead(u)) deny('Chỉ người có quyền phân công được thêm, bớt tiêu chí của khoa')
      if (b[no] && (Object.keys(b[no]).length || !allCrits(STD_BY_CODE[code], state.overrides).some((c) => String(c.no) === no))) bad(`Tiêu chí ${code}.${no} không hợp lệ`)
      continue
    }
    if (!canFillCheck(u, unit)) deny('Bạn chỉ tự đánh giá được cho đơn vị của mình')
    if (!isScoring(r)) deny(`Kỳ "${r.name}" chưa mở`)
    const { result, note, by } = b[no]
    if (!only(changedFields(a[no], b[no]), ['result', 'note', 'by', 'at']) || (result != null && !Object.hasOwn(RESULTS, result)) || (note != null && typeof note !== 'string') || by !== u.id) bad(`Kết quả tiêu chí ${code}.${no} không hợp lệ`)
  }
}

// Phòng QLCL, Ban Giám đốc lập và mở kỳ; vai trò khác bị chặn ở RULES.rounds
function checkRound(state, u, old, next) {
  if (!next) return
  if (passIssue(next)) bad(passIssue(next))
  if (next.target != null && ![1, 2, 3].includes(next.target)) bad('Mức phải đánh giá không hợp lệ')
  if (old?.status === next.status) return
  if (old && next.status === 'closed' && roundBlock(state, old)) bad(roundBlock(state, old))
  if (next.status === 'open' && !appended(old?.history, next.history, u)?.note?.trim()) bad(old?.status === 'closed' ? 'Mở lại kỳ đã chốt phải ghi lý do, quyết định' : 'Mở kỳ đánh giá phải ghi căn cứ')
}

// Quyết định phạm vi lưu theo từng kỳ, có căn cứ và người quyết định
function checkScopes(state, u, code, old, next) {
  if (next && changedFields(old, next).some((k) => k === 'applicable' || k === 'scope')) bad('Phạm vi áp dụng phải ghi theo từng kỳ')
  for (const round of changedFields(old?.scopes, next?.scopes)) {
    const s = next?.scopes?.[round]
    if (!s) continue
    if (state.rounds.find((r) => r.id === round)?.status === 'closed') deny('Kỳ đã khóa, không đổi được phạm vi áp dụng')
    if (typeof s.applicable !== 'boolean' || !s.basis?.trim() || s.by !== u.id) bad('Quyết định phạm vi phải ghi căn cứ và người quyết định')
  }
  for (const round of changedFields(old?.off, next?.off)) {
    if (state.rounds.find((r) => r.id === round)?.status === 'closed') deny('Kỳ đã khóa, không đổi được tiêu chí áp dụng')
    const off = next?.off?.[round] || {}
    if (isLocked(state, code, round) || changedFields(old?.off?.[round], off).some((no) => isLocked(state, code, round, no))) deny(`Hồ sơ ${code} đã gửi thẩm định, không đổi được tiêu chí áp dụng`)
    const criteria = allCrits(STD_BY_CODE[code], { [code]: next }, round)
    for (const no of changedFields(old?.off?.[round], off))
      if (off[no] && (!criteria.some((c) => String(c.no) === no) || !off[no].basis?.trim() || off[no].by !== u.id)) bad(`Tiêu chí ${code}.${no} không áp dụng phải ghi căn cứ và người quyết định`)
    if (Object.keys(off).length >= criteria.length) bad(`Không tiêu chí nào của ${code} áp dụng thì ghi cả tiêu chuẩn không áp dụng`)
  }
}

// Tiêu chí bệnh viện sửa nội dung, bổ sung. Tiêu chí bổ sung không xóa được vì phân công, kết quả chấm có thể đang trỏ tới.
function checkCrits(state, u, code, old, next) {
  const [a, b] = [old?.crits || {}, next?.crits || {}]
  let fresh = nextNo({ [code]: old }, code) // nhập Excel có thể bổ sung nhiều tiêu chí liền nhau một lần
  for (const no of changedFields(a, b)) {
    const c = b[no]
    const given = STD_BY_CODE[code].criteria.some((x) => String(x.no) === no)
    if (!c) {
      if (!given) bad(`Tiêu chí bổ sung ${code}.${no} không xóa được, hãy chuyển sang Không áp dụng`)
      continue
    }
    if (![c.text, c.basis].every((x) => typeof x === 'string' && x.trim()) || c.by !== u.id) bad('Sửa, bổ sung tiêu chí phải có nội dung, căn cứ và người ghi')
    if (given || a[no]) {
      if (!only(changedFields(a[no], c), ['text', 'basis', 'by', 'at'])) bad(`Tiêu chí ${code}.${no} chỉ sửa được nội dung`)
    } else if (!only(Object.keys(c), ['text', 'basis', 'by', 'at', 'level', 'skip']) || no !== String(fresh++) || ![1, 2, 3].includes(c.level) || !isDeepStrictEqual(c.skip, frozenRounds(state, code)))
      bad(`Tiêu chí bổ sung ${code}.${no} không hợp lệ, hãy tải lại trang rồi thử lại`)
  }
}

function checkReminder(state, u, id, next) {
  const r = remindersOf(state).find((x) => x.key === id)
  if (!r) return next ? bad('Việc này đã xong hoặc đã đổi hạn, không cần nhắc nữa') : canManageAll(u) || deny('Bạn không có quyền xóa kết quả xử lý này')
  if (!canHandleReminder(u, r)) deny('Chỉ người nhận hoặc Phòng QLCL ghi kết quả xử lý nhắc việc')
  if (next && (next.by !== u.id || !next.note?.trim())) bad('Cần ghi kết quả xử lý')
}

function checkReport(state, u, old, next) {
  if (!old || !next) return
  if (!only(changedFields(old, next), ['opinions'])) bad('Báo cáo đã chốt chỉ được ghi thêm ý kiến chỉ đạo')
  if (u.role !== 'leader' || !appended(old.opinions, next.opinions, u)?.text?.trim()) deny('Chỉ Ban Chỉ đạo ghi thêm ý kiến chỉ đạo')
}

// Xác nhận hiệu quả là mốc riêng sau khi hoàn thành, do QLCL ghi kèm kết quả đo
function checkEffect(u, old, next) {
  const [a, b] = [old?.capa?.effects || [], next?.capa?.effects || []]
  if (!next || isDeepStrictEqual(a, b)) return
  const e = old && appended(a, b, u)
  if (!e || !canConfirmEffect(u, old)) deny('Chỉ Phòng QLCL, không phải người thực hiện, được xác nhận hiệu quả việc đã hoàn thành')
  if (!e.value?.trim()) bad('Cần ghi kết quả đo sau thực hiện')
  const block = effectBlock(old, e.ok)
  if (block) bad(block)
}

function checkFlow(state, id, next) {
  if (id !== 'flow' || !next) bad('Cấu hình không hợp lệ')
  const block = flowBlock(state, next)
  if (block) bad(block)
}

function checkPerson(state, u, id, old, next) {
  const f = next ? changedFields(old?.perms, next.perms) : []
  if (f.length && (!canGrant(u) || id === u.id)) deny('Bạn không được đổi quyền riêng của người này')
  if (!f.every((k) => Object.hasOwn(PERMS, k) && [undefined, true, false].includes(next.perms?.[k]))) bad('Quyền riêng không hợp lệ')
  const flow = flowOf(state)
  const step = !next && [...flow.steps, ...flow.workSteps, ...flow.taskSteps].find((s) => s.people.includes(id))
  if (step) bad(`Người này đang duyệt ở bước "${step.name}". Hãy đổi người ở Cấu hình quy trình trước khi xóa.`)
  // giao diện chỉ thấy việc người dùng được xem nên phải chặn ở đây
  if (!next && state.tasks.some((t) => t.status !== 'done' && (t.assigneeId === id || t.trackerId === id))) bad('Người này còn công việc đang mở. Hãy chuyển giao trước khi xóa.')
}

// Người đứng đầu mạng lưới được làm, nộp minh chứng tiêu chí đơn vị chủ trì, nên quản lý được đơn vị vẫn chưa đủ để đổi
function checkNetwork(state, u, id, old, next) {
  const list = next?.network || []
  if (!next || isDeepStrictEqual(old?.network || [], list)) return
  if (!canManageNetwork(u, id)) deny('Chỉ trưởng đơn vị hoặc Phòng QLCL đổi người trong Mạng lưới QLCL')
  if (!Array.isArray(list) || new Set(list).size !== list.length || !list.every((p) => state.people.some((x) => x.id === p && x.unitId === id))) bad('Mạng lưới QLCL của đơn vị chỉ gồm người trong đơn vị')
}

// state là trạng thái ngay trước thay đổi này; ném HttpError nếu không hợp lệ hoặc không có quyền
export function check(state, u, { collection, id, data: next }, old) {
  const [round, key] = ['assessments', 'dossiers', 'unitChecks'].includes(collection) ? splitAssessment(id) : [null, id]
  if (KEY_SCOPES[collection] && !validKey(state, key, KEY_SCOPES[collection])) throw new HttpError(400, `Mã không hợp lệ: ${id}`)
  if (next && isList(collection) && next.id !== id) throw new HttpError(400, `Mã bản ghi không khớp: ${id}`)
  if (collection === 'assessments') checkAssessment(state, u, round, key, old, next)
  if (collection === 'dossiers') checkDossier(state, u, id, old, next)
  if (collection === 'settings') checkFlow(state, id, next)
  if (collection === 'rounds') checkRound(state, u, old, next)
  if (collection === 'reports') checkReport(state, u, old, next)
  if (collection === 'tasks') checkEffect(u, old, next)
  if (collection === 'work' && next?.status === 'verified' && old?.status !== 'verified') deny('Thẩm định ở hồ sơ tiêu chuẩn, không thẩm định từng tiêu chí')
  if (collection === 'work') checkWork(state, u, id, old, next)
  if (collection === 'resp') checkResp(state, u, id, old, next)
  if (collection === 'resp') checkSupportAck(state, u, id, old, next)
  if (collection === 'people') checkPerson(state, u, id, old, next)
  if (collection === 'units') checkNetwork(state, u, id, old, next)
  if (collection === 'overrides' && next?.leader && next.leader !== old?.leader && !leadersOf(state).some((p) => p.id === next.leader)) bad('Lãnh đạo chỉ đạo phải là người trong Ban Giám đốc')
  if (collection === 'overrides') checkCrits(state, u, id, old, next)
  if (collection === 'overrides') checkScopes(state, u, id, old, next)
  if (collection === 'reminders') checkReminder(state, u, id, next)
  if (collection === 'unitChecks') checkUnitCheck(state, u, id, old, next)
  // không tự nâng quyền của mình
  if (collection === 'people' && u.role === 'sysadmin' && id === u.id && next?.role !== old?.role) deny('Không tự đổi vai trò của mình')
  if (collection === 'metrics' && next?.confirmed && !isDeepStrictEqual(old, next)) {
    if (next.confirmed.by !== u.id || !canManageScope(u, next.unitId)) deny('Đơn vị nguồn hoặc Phòng QLCL xác nhận số liệu')
    if (metricIssues(next, state.rounds.find((r) => r.id === next.roundId)).length) bad('Số liệu còn mục cần rà soát nên chưa xác nhận được')
  }
  // việc cha phải có sẵn và không đổi được sau khi giao, nhờ vậy cây công việc không bao giờ thành vòng lặp
  if (collection === 'tasks' && next && (old ? (old.parentId || null) !== (next.parentId || null) : next.parentId && (next.parentId === id || !state.tasks.some((t) => t.id === next.parentId))))
    throw new HttpError(400, 'Nhiệm vụ cấp trên không hợp lệ')
  if (collection === 'tasks' && next) checkPassed(u, old, next, old && taskStep(state, old), !!old && canStandInTask(state, u, old))
  if (collection === 'tasks' && next && old?.status !== next.status) {
    const block = taskBlock(state, old || next, next.status)
    if (block) throw new HttpError(400, block)
  }
  const full = FULL[collection] ? FULL[collection](u, old, next) : canManageAll(u)
  if (!full && !(canReview(u) && REVIEW[collection]?.(state, u, old, next)) && !RULES[collection](state, u, old, next, id)) throw new HttpError(403, `Bạn không có quyền thay đổi ${collection}/${id}`)
}
