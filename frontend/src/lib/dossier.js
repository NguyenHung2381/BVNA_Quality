// Hồ sơ tự đánh giá: mỗi tiêu chuẩn trong một kỳ có một hồ sơ, đơn vị gửi → thẩm định → trình duyệt → quyết định khắc phục → phê duyệt.
// Giao diện và máy chủ (server/policy.js) dùng chung nên không import React ở đây.
import { STANDARDS, STD_BY_CODE, critKey } from '../data/catalog.js'
import { assignmentOf, canManageScope, canReview } from './perm.js'
import { respOf } from './resp.js'
import { SAMPLE_MIN, critsOf, hasBasis, isScoring, passBlock, riskOf } from './rules.js'

export const DOSSIER = {
  draft: { label: 'Dự thảo', cls: 'b-chua' },
  doing: { label: 'Đang đánh giá', cls: 's-doing' },
  partial: { label: 'Đã gửi một phần', cls: 's-doing' }, // parts: { [số tiêu chí đã gửi trước]: người gửi }
  submitted: { label: 'Chờ thẩm định', cls: 's-review' },
  reviewing: { label: 'Đang thẩm định', cls: 's-review' },
  returned: { label: 'Trả bổ sung', cls: 's-overdue' },
  pending: { label: 'Chờ phê duyệt', cls: 's-review' },
  approved: { label: 'Đã phê duyệt', cls: 's-done' },
  closed: { label: 'Đã chốt', cls: 'b-kad' },
}

export const dossierKey = (round, code) => `${round}/${code}`
export const dossierOf = (state, code, round = state.activeRoundId) => state.dossiers?.[dossierKey(round, code)]
const assessOf = (state, code, round) => critsOf(STD_BY_CODE[code], state.overrides, round).map((c) => [c, state.assessments[round]?.[critKey(code, c.no)]])

export function dossierStatus(state, code, round = state.activeRoundId) {
  const d = dossierOf(state, code, round)
  if (d?.status === 'approved' && state.rounds.find((r) => r.id === round)?.status === 'closed') return 'closed'
  return d?.status || (assessOf(state, code, round).some(([, a]) => a?.result) ? 'doing' : 'draft')
}

// Những gì còn thiếu trước khi gửi: tiêu chí thuộc các mức kỳ này phải đánh giá cần có kết quả cuối và căn cứ.
// round.target: đánh giá đến Mức mấy; Kế hoạch yêu cầu tự đánh giá nền làm đủ cả ba mức nên mặc định là 3
export const targetOf = (state, round = state.activeRoundId) => state.rounds.find((r) => r.id === round)?.target || 3
export function missingOf(state, code, round = state.activeRoundId) {
  const target = targetOf(state, round)
  const out = []
  for (const [c, a] of assessOf(state, code, round)) {
    const text = c.level <= target ? critMissing(a, state.documents, state.work?.[critKey(code, c.no)]) || UNIT_OPEN[state.work?.[critKey(code, c.no)]?.status] || (respOf(state, code, c.no).ackStatus === 'transfer' ? 'Khoa đã trả lại, chờ Phòng QLCL xử lý' : null) : null
    if (text) out.push({ no: c.no, text })
  }
  return out
}
// Tiêu chí người này gửi trước được: đã đủ, chưa gửi, đơn vị mình chủ trì tiêu chuẩn hoặc chủ trì riêng tiêu chí đó
export function sendable(state, u, code, round = state.activeRoundId) {
  const missing = missingOf(state, code, round)
  const parts = dossierOf(state, code, round)?.parts
  return assessOf(state, code, round).flatMap(([{ no, level }]) =>
    level <= targetOf(state, round) && !parts?.[no] && !missing.some((x) => x.no === no) && [assignmentOf(state, code), respOf(state, code, no)].some((r) => canManageScope(u, r.lead)) ? [no] : [],
  )
}
export const hasParts = (d) => d?.status === 'partial' && Object.keys(d.parts).length > 0
// Việc trong khoa chưa khép lại thì chưa gửi hồ sơ
const UNIT_OPEN = { review: 'Minh chứng chờ trưởng khoa duyệt', returned: 'Đầu mối đang bổ sung theo yêu cầu trả lại' }
function critMissing(a, documents, w) {
  if (!a?.result) return 'Chưa có kết quả'
  if (a.result === 'khongdat') return !a.gap?.trim() ? 'Chưa mô tả khoảng trống' : !riskOf(a.freq, a.impact) ? 'Chưa đánh giá nguy cơ' : null
  if (a.result !== 'dat') return null
  if (!a.method) return 'Chưa chọn phương pháp đánh giá'
  if (a.method === 'tuanthu' && !a.sampleScope?.trim()) return 'Chưa ghi kỳ, khu vực, nhóm hồ sơ lấy mẫu'
  if (a.method === 'tuanthu' && a.sampleTotal < SAMPLE_MIN) return `Mới kiểm ${a.sampleTotal || 0} mẫu, cần tối thiểu ${SAMPLE_MIN}`
  if (a.sampleOk > a.sampleTotal) return 'Số mẫu đạt lớn hơn số mẫu đã kiểm'
  return passBlock(a, documents)?.text || (hasBasis(a, w) ? null : 'Chưa ghi bằng chứng')
}

// Quyết định khắc phục của Ban Giám đốc sau thẩm định: dossier.fixes = { [số tiêu chí]: true (khắc phục) | false (chưa khắc phục) }
export const failedOf = (state, code, round = state.activeRoundId) => assessOf(state, code, round).flatMap(([c, a]) => (a?.result === 'khongdat' ? [c.no] : []))
export const isAppraised = (d) => ['pending', 'approved'].includes(d?.status)
export const undecided = (state, code, round = state.activeRoundId) => failedOf(state, code, round).filter((no) => dossierOf(state, code, round)?.fixes?.[no] == null)
// Tiêu chí trong nos chưa có việc nào: việc đang mở, hoặc đã xong sau lần gửi hồ sơ này, đều tính là đã giao.
// Việc xong từ trước lần gửi thì không tính: chấm lại vẫn Không đạt nên phải khắc phục tiếp.
export const withoutTask = (state, code, nos) => {
  const sent = dossierOf(state, code)?.submittedAt
  return nos.filter((no) => !state.tasks.some((t) => t.standardCode === code && t.criteria?.includes(no) && (t.status !== 'done' || t.doneAt > sent)))
}
export const undecidedBlock = (state, code, round) => {
  const n = undecided(state, code, round).length
  return n ? `Còn ${n} tiêu chí Không đạt chờ Ban Giám đốc quyết định khắc phục` : null
}

const STEPS = {
  submit: { from: [undefined, 'returned', 'partial'], to: 'submitted' },
  send: { from: [undefined, 'returned', 'partial'], to: 'partial' }, // gửi trước một số tiêu chí
  bounce: { from: ['partial'], to: 'partial' }, // trả lại tiêu chí đã gửi trước
  start: { from: ['submitted'], to: 'reviewing' },
  return: { from: ['submitted', 'reviewing', 'pending'], to: 'returned' },
  accept: { from: ['reviewing'], to: 'pending' },
  approve: { from: ['pending'], to: 'approved' },
  reopen: { from: ['approved'], to: 'returned' },
}

// Người gửi, người đã nhập kết quả, người nộp hoặc duyệt minh chứng ở khoa không được thẩm định, phê duyệt hồ sơ đó
export const isAuthor = (state, u, code, round = state.activeRoundId) =>
  dossierOf(state, code, round)?.submittedBy === u.id ||
  Object.values(dossierOf(state, code, round)?.parts || {}).includes(u.id) ||
  assessOf(state, code, round).some(([c, a]) => {
    const w = state.work?.[critKey(code, c.no)]
    return [a?.updatedBy, w?.submittedBy, w?.approvedBy].includes(u.id)
  })

// Các thao tác người này được làm với hồ sơ
export function dossierActions(state, u, code, round = state.activeRoundId) {
  if (!isScoring(state.rounds.find((r) => r.id === round))) return []
  const d = dossierOf(state, code, round)
  const author = isAuthor(state, u, code, round)
  const reviewer = !author && (d?.reviewerId ? d.reviewerId === u.id : canReview(u))
  const boss = !author && u.role === 'leader' && d?.reviewerId !== u.id
  const can = {
    submit: canManageScope(u, assignmentOf(state, code).lead) && assignmentOf(state, code, round).applicable,
    send: STEPS.send.from.includes(d?.status) && sendable(state, u, code, round).length > 0,
    bounce: reviewer && hasParts(d),
    start: reviewer,
    return: d?.status === 'pending' ? boss : reviewer,
    accept: reviewer,
    approve: boss,
    reopen: boss,
  }
  const out = Object.keys(STEPS).filter((k) => can[k] && STEPS[k].from.includes(d?.status))
  if (canReview(u) && (['submitted', 'reviewing'].includes(d?.status) || hasParts(d))) out.push('assign')
  if (boss && isAppraised(d) && failedOf(state, code, round).length) out.unshift('fix')
  return out
}

// Lý do chưa làm được thao tác, hoặc null. issues: [{ no, reason }]; send: by gửi trước các tiêu chí nos
export function dossierBlock(state, code, action, { note, issues, reviewerId, fixes = {}, nos = [], by } = {}, round = state.activeRoundId) {
  if (action === 'submit') {
    const n = missingOf(state, code, round).length
    return n ? `Còn ${n} tiêu chí cần bổ sung trước khi gửi` : null
  }
  if (action === 'send') {
    const ok = sendable(state, state.people.find((p) => p.id === by), code, round)
    if (!nos.length) return 'Cần chọn ít nhất một tiêu chí để gửi'
    return nos.every((no) => ok.includes(no)) ? null : 'Có tiêu chí chưa đủ căn cứ, đã gửi rồi hoặc không do đơn vị bạn chủ trì'
  }
  if (action === 'bounce') {
    if (!issues?.length) return 'Cần ghi ít nhất một tiêu chí và nội dung cần bổ sung'
    return issues.every((x) => dossierOf(state, code, round).parts[x.no]) ? null : 'Có tiêu chí chưa được gửi nên không trả lại được'
  }
  if (action === 'return' && !note?.trim() && !issues?.length) return 'Cần ghi lý do trả bổ sung'
  if (action === 'return' && dossierOf(state, code, round)?.status !== 'pending' && !issues?.length) return 'Cần ghi ít nhất một tiêu chí và nội dung cần bổ sung'
  if (action === 'fix') {
    const nos = failedOf(state, code, round)
    if (Object.keys(fixes).length !== nos.length || nos.some((no) => typeof fixes[no] !== 'boolean')) return 'Cần quyết định cho từng tiêu chí Không đạt'
    if (nos.some((no) => !fixes[no]) && !note?.trim()) return 'Cần ghi lý do với tiêu chí chưa khắc phục'
  }
  if (action === 'approve' && undecidedBlock(state, code, round)) return undecidedBlock(state, code, round)
  if (['approve', 'reopen'].includes(action) && !note?.trim()) return 'Cần ghi căn cứ quyết định'
  if (action === 'assign') {
    const p = state.people.find((x) => x.id === reviewerId)
    if (!p) return 'Cần chọn thẩm định viên'
    if (p.role === 'leader') return 'Lãnh đạo phê duyệt nên không thẩm định'
    if (isAuthor(state, p, code, round)) return 'Người đã nhập kết quả hoặc gửi hồ sơ không được thẩm định'
  }
  return null
}

// Hồ sơ sau thao tác. Mỗi lần gửi là một phiên bản, giữ kết quả từng tiêu chí để đối chiếu.
export function applyDossier(state, u, code, action, { note = '', issues = [], reviewerId, reviewDue, fixes, nos } = {}, at = new Date().toISOString(), round = state.activeRoundId) {
  const d = dossierOf(state, code, round) || {}
  if (action === 'assign') return { ...d, reviewerId, reviewDue: reviewDue || '', history: [...d.history, { at, by: u.id, status: 'assign', to: reviewerId }] }
  if (action === 'fix') return { ...d, fixes, history: [...d.history, { at, by: u.id, status: 'fix', fixes, ...(note.trim() && { note: note.trim() }) }] }
  const status = STEPS[action].to
  const next = { ...d, status }
  const h = { at, by: u.id, status: action === 'bounce' ? action : status, ...(note.trim() && { note: note.trim() }), ...(issues.length && { issues }) }
  if (action === 'submit') {
    delete next.fixes // kết quả gửi lại có thể đã đổi nên phải quyết định lại
    Object.assign(next, { version: (d.version || 0) + 1, submittedBy: u.id, submittedAt: at })
    Object.assign(h, { version: next.version, results: Object.fromEntries(assessOf(state, code, round).flatMap(([c, a]) => (a?.result ? [[c.no, a.result]] : []))) })
  }
  if (action === 'send') {
    h.nos = nos
    next.parts = { ...d.parts, ...Object.fromEntries(nos.map((no) => [no, u.id])) }
  }
  if (action === 'bounce') next.parts = Object.fromEntries(Object.entries(d.parts).filter(([no]) => !issues.some((x) => x.no === Number(no))))
  if (status === 'returned') delete next.parts // trả cả hồ sơ thì mở khóa mọi tiêu chí
  if (action === 'start') next.reviewerId = d.reviewerId || u.id
  next.history = [...(d.history || []), h]
  return next
}

// Hồ sơ bị trả: tiêu chí nào có đầu mối thì quay về đầu mối làm tiếp, kèm lý do. Trả về phần cần ghi vào state.work
export function returnWork(state, u, code, issues = [], at = new Date().toISOString()) {
  const out = {}
  for (const { no, reason } of issues) {
    const k = critKey(code, no)
    if (!respOf(state, code, no).focal) continue
    const { direct: _, ...w } = state.work[k] || {}
    out[k] = { ...w, status: 'returned', note: reason, updatedAt: at, updatedBy: u.id, history: [...(w.history || []), { at, by: u.id, status: 'returned', note: reason }] }
  }
  return out
}

// Thẩm định chéo: chia đều các hồ sơ cho thẩm định viên, tính cả hồ sơ họ đang giữ.
// Không giao cho người cùng đơn vị chủ trì (trừ người có quyền thẩm định: Phòng QLCL thẩm định cả tiêu chuẩn phòng chủ trì), người đã làm hồ sơ đó. Trả về { mã: id người thẩm định, hoặc null nếu không ai phù hợp }
export function spreadReviews(state, codes, reviewerIds, round = state.activeRoundId) {
  const load = Object.fromEntries(reviewerIds.map((id) => [id, 0]))
  for (const [k, d] of Object.entries(state.dossiers)) if (k.startsWith(`${round}/`) && ['partial', 'submitted', 'reviewing'].includes(d.status) && d.reviewerId in load) load[d.reviewerId]++
  const people = state.people.filter((p) => p.id in load)
  const out = {}
  codes
    .map((code) => ({ code, ok: people.filter((p) => (canReview(p) || p.unitId !== assignmentOf(state, code, round).lead) && !isAuthor(state, p, code, round)) }))
    .sort((a, b) => a.ok.length - b.ok.length) // hồ sơ ít người nhận được thì chia trước
    .forEach(({ code, ok }) => {
      const p = ok.sort((a, b) => load[a.id] - load[b.id])[0]
      out[code] = p?.id || null
      if (p) load[p.id]++
    })
  return out
}

// Thao tác ứng với một thay đổi của hồ sơ, hoặc null
export function actionOf(old, next) {
  if (old?.status === next.status) {
    const last = next.history?.at?.(-1)?.status
    return last === 'partial' ? 'send' : ['fix', 'bounce'].includes(last) ? last : 'assign'
  }
  return Object.keys(STEPS).find((k) => STEPS[k].to === next.status && STEPS[k].from.includes(old?.status)) || null
}

// Tiêu chuẩn trong phạm vi báo cáo: lọc theo đơn vị chủ trì, mức ưu tiên
export const filterStds = (state, { unit, prio }) =>
  STANDARDS.filter((s) => (!unit || assignmentOf(state, s.code).lead === unit) && (!prio || assignmentOf(state, s.code).priority === Number(prio)))

// Nội dung thẩm định viên đang chờ bổ sung. Gửi từng phần: lý do mới nhất của tiêu chí bị trả mà chưa gửi lại
export function lastIssues(d) {
  if (d?.status === 'returned') return d.history.at(-1)
  if (d?.status !== 'partial') return null
  const issues = d.history.slice(d.history.findLastIndex((h) => h.status === 'submitted') + 1).flatMap((h) => h.issues || [])
  const open = [...new Map(issues.map((x) => [x.no, x])).values()].filter((x) => !d.parts[x.no])
  return open.length ? { issues: open } : null
}

// Tiến độ phê duyệt; chỉ công bố mức toàn viện khi mọi tiêu chuẩn áp dụng đã được phê duyệt
export function officialStats(state, stds, round = state.activeRoundId) {
  const list = stds.filter((s) => assignmentOf(state, s.code, round).applicable)
  const approved = list.filter((s) => dossierOf(state, s.code, round)?.status === 'approved').length
  return { total: list.length, approved, ready: list.length > 0 && approved === list.length }
}

// Lý do chưa chốt được kỳ, hoặc null; đợt phân loại không có hồ sơ nên không xét
export function roundBlock(state, round) {
  if (round.kind === 'assign') return null
  const { total, approved } = officialStats(state, STANDARDS, round.id)
  return approved < total ? `Còn ${total - approved}/${total} hồ sơ chưa phê duyệt nên chưa chốt được kỳ` : null
}
