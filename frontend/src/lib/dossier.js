// Hồ sơ tự đánh giá: mỗi tiêu chuẩn trong một kỳ có một hồ sơ, đơn vị gửi → thẩm định → trình duyệt → quyết định khắc phục → phê duyệt.
// Giao diện và máy chủ (server/policy.js) dùng chung nên không import React ở đây.
import { STANDARDS, STD_BY_CODE, critKey } from '../data/catalog.js'
import { configOf } from './config.js'
import { coopAuthors, coopBasis, coopMissing } from './coop.js'
import { END, START, actorsOf, doersOf, flowOf, isActor, isDoer, isForward, isGo, linkOf, membersOf, stepOf } from './flow.js'
import { assignmentOf, canManageAll, canManageScope, canReview, isLocked } from './perm.js'
import { respOf } from './resp.js'
import { SAMPLE_MIN, critsOf, dayOf, hasBasis, isScoring, passBlock, riskOf, shiftDay } from './rules.js'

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

// Tên trạng thái để hiện: kỳ có quy trình tự thiết kế thì là tên bước hồ sơ đang đứng
export const dossierLabel = (state, code, round = state.activeRoundId) => stepOf(flowOf(state, round), dossierOf(state, code, round)?.step)?.name || DOSSIER[dossierStatus(state, code, round)].label

// Những gì còn thiếu trước khi gửi: tiêu chí thuộc các mức kỳ này phải đánh giá cần có kết quả cuối và căn cứ.
// round.target: đánh giá đến Mức mấy; Kế hoạch yêu cầu tự đánh giá nền làm đủ cả ba mức nên mặc định là 3
export const targetOf = (state, round = state.activeRoundId) => state.rounds.find((r) => r.id === round)?.target || 3
export function missingOf(state, code, round = state.activeRoundId) {
  const target = targetOf(state, round)
  const out = []
  for (const [c, a] of assessOf(state, code, round)) {
    const text = c.level <= target ? critMissing(a, state.documents, state.work?.[critKey(code, c.no)], () => coopBasis(state, code, c.no, round)) || UNIT_OPEN[state.work?.[critKey(code, c.no)]?.status] || (respOf(state, code, c.no).ackStatus === 'transfer' ? 'Khoa đã trả lại, chờ Phòng QLCL xử lý' : coopMissing(state, code, c.no, round)) : null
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
// Hồ sơ đã gửi, kể cả mới gửi một phần, thì không đổi được tiêu chuẩn áp dụng hay không
export const scopeLocked = (state, code, round = state.activeRoundId) => isLocked(state, code, round) || hasParts(dossierOf(state, code, round))
export const SCOPE_LOCKED = 'Hồ sơ đã gửi thẩm định nên giữ nguyên phạm vi áp dụng.'
// Việc trong khoa chưa khép lại thì chưa gửi hồ sơ
const UNIT_OPEN = { review: 'Minh chứng chờ khoa duyệt', returned: 'Đầu mối đang bổ sung theo yêu cầu trả lại' }
// helped: khoa hỗ trợ đã nộp phần của mình
function critMissing(a, documents, w, helped) {
  if (!a?.result) return 'Chưa có kết quả'
  if (a.result === 'khongdat') return !a.gap?.trim() ? 'Chưa mô tả khoảng trống' : !riskOf(a.freq, a.impact) ? 'Chưa đánh giá nguy cơ' : null
  if (a.result !== 'dat') return null
  if (!a.method) return 'Chưa chọn phương pháp đánh giá'
  if (a.method === 'tuanthu' && !a.sampleScope?.trim()) return 'Chưa ghi kỳ, khu vực, nhóm hồ sơ lấy mẫu'
  if (a.method === 'tuanthu' && a.sampleTotal < SAMPLE_MIN) return `Mới kiểm ${a.sampleTotal || 0} mẫu, cần tối thiểu ${SAMPLE_MIN}`
  if (a.sampleOk > a.sampleTotal) return 'Số mẫu đạt lớn hơn số mẫu đã kiểm'
  return passBlock(a, documents)?.text || (hasBasis(a, w) || helped() ? null : 'Chưa ghi bằng chứng')
}

// Quyết định khắc phục của Ban Giám đốc sau thẩm định: dossier.fixes = { [số tiêu chí]: true (khắc phục) | false (chưa khắc phục) }
export const failedOf = (state, code, round = state.activeRoundId) => assessOf(state, code, round).flatMap(([c, a]) => (a?.result === 'khongdat' ? [c.no] : []))
export const isAppraised = (d) => ['pending', 'approved'].includes(d?.status)
export const undecided = (state, code, round = state.activeRoundId) => failedOf(state, code, round).filter((no) => dossierOf(state, code, round)?.fixes?.[no] == null)
// Tiêu chí trong nos chưa có việc nào: việc đang mở, hoặc đã xong sau lần gửi hồ sơ này, đều tính là đã giao.
// Việc xong từ trước lần gửi thì không tính: chấm lại vẫn Không đạt nên phải khắc phục tiếp. Việc hỗ trợ của khoa khác không phải việc khắc phục.
export const withoutTask = (state, code, nos, round = state.activeRoundId) => {
  const sent = dossierOf(state, code, round)?.submittedAt
  return nos.filter((no) => !state.tasks.some((t) => t.standardCode === code && !t.supportId && t.criteria?.includes(no) && (t.status !== 'done' || t.doneAt > sent)))
}
// Việc khắc phục của các tiêu chí đã quyết định chưa xong, hoặc null
function fixingBlock(state, code, round) {
  const nos = failedOf(state, code, round).filter((no) => dossierOf(state, code, round).fixes?.[no])
  const none = withoutTask(state, code, nos, round)
  if (none.length) return `Tiêu chí ${none.join(', ')} chưa được giao việc khắc phục`
  const n = state.tasks.filter((t) => t.standardCode === code && !t.supportId && t.status !== 'done' && t.criteria?.some((no) => nos.includes(no))).length
  return n ? `Còn ${n} việc khắc phục chưa hoàn thành` : null
}
// Các bước đã qua của hồ sơ đang ở bước cur: { mã bước: dòng lịch sử }. Quay về bước nào thì bước đó và các bước sau nó phải làm lại
export function passedSteps(history, cur) {
  const path = []
  const back = (id) => {
    const i = path.findIndex((h) => h.from === id)
    if (i >= 0) path.splice(i)
  }
  for (const h of history) {
    if (!h.from) continue
    back(h.from)
    path.push(h)
  }
  back(cur)
  return Object.fromEntries(path.map((h) => [h.from, h]))
}

export const undecidedBlock = (state, code, round) => {
  // kỳ có quy trình riêng thì bước nào phải quyết định đã ghi ở sơ đồ
  const n = flowOf(state, round) || configOf(state).fix ? undecided(state, code, round).length : 0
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
const authorsOf = (state, code, round) =>
  new Set([
    dossierOf(state, code, round)?.submittedBy,
    ...Object.values(dossierOf(state, code, round)?.parts || {}),
    ...coopAuthors(state, code, round),
    ...assessOf(state, code, round).flatMap(([c, a]) => {
      const w = state.work?.[critKey(code, c.no)]
      return [a?.updatedBy, w?.submittedBy, w?.approvedBy]
    }),
  ])
export const isAuthor = (state, u, code, round = state.activeRoundId) => authorsOf(state, code, round).has(u.id)
// Người khoa chủ trì không thẩm định hồ sơ của khoa mình, trừ người có quyền thẩm định (Phòng QLCL)
export const isOwnUnit = (state, p, code, round = state.activeRoundId) => !canReview(p) && p.unitId === assignmentOf(state, code, round).lead
// Thẩm định viên của hồ sơ. Đã xóa khỏi nhân sự, hoặc là Quản trị hệ thống (không mở được hồ sơ) thì coi như chưa phân công
export const reviewerOf = (state, d) => state.people.find((p) => p.id === d?.reviewerId && p.role !== 'sysadmin')

// ---------- Ý kiến ở bước của quy trình tự thiết kế ----------
// dossier.votes = { [mã nhân sự]: { ok, note, at } }, xóa khi đổi bước. Chỉ tính ý kiến của người hiện còn đủ điều kiện góp ý.
// Bước có người duyệt: đủ ý kiến thì người duyệt bấm mũi tên. Bước không có người duyệt: đủ ý kiến đồng ý, không ai phản đối thì tự chuyển.

// Người được xử lý bước của hồ sơ: ai đã làm hồ sơ thì không, trừ khi bước cho phép
const freeOf = (state, code, round, step) => {
  const authors = step.self ? new Set() : authorsOf(state, code, round)
  return state.people.filter((p) => !authors.has(p.id))
}
// → null nếu hồ sơ không ở bước nào. rescue: bước không còn ai đủ điều kiện xử lý nên Phòng QLCL, Ban Giám đốc bấm mũi tên thay
export function voteState(state, code, round = state.activeRoundId) {
  const flow = flowOf(state, round)
  const d = dossierOf(state, code, round)
  const step = stepOf(flow, d?.step)
  if (!step) return null
  const people = freeOf(state, code, round, step)
  const sides = doersOf(flow, step).map((a) => ({ name: a.name, ids: membersOf(state, a, code, round, people).map((p) => p.id) }))
  const pool = [...new Set(sides.flatMap((s) => s.ids))]
  const votes = pool.flatMap((id) => (d.votes?.[id] ? [{ id, ...d.votes[id] }] : []))
  const solo = !step.actors.length
  const counted = new Set(votes.flatMap((v) => (!solo || v.ok ? [v.id] : [])))
  const each = step.need === 'each'
  const open = sides.filter((s) => !s.ids.some((id) => counted.has(id)))
  const possible = each ? sides.filter((s) => s.ids.length).length : pool.length
  const asked = !sides.length ? 0 : each ? sides.length : step.need === 'all' ? Math.max(1, pool.length) : step.need || 1
  const need = solo ? asked : Math.min(asked, possible) // có người duyệt thì chỉ chờ số người có thể
  const have = each ? sides.length - open.length : counted.size
  const enough = have >= need
  const refused = solo && votes.some((v) => !v.ok)
  // đủ ý kiến mà hồ sơ còn ở đây: người hoặc sơ đồ vừa đổi sau ý kiến cuối, không còn ai kích cho hồ sơ tự chuyển
  const rescue = solo ? possible < need || (enough && !refused) : !actorsOf(flow, step).some((a) => membersOf(state, a, code, round, people).length)
  const missing = refused
    ? 'Có người không đồng ý, chờ Phòng QLCL hoặc Ban Giám đốc quyết định'
    : enough
      ? null
      : each
        ? `Còn thiếu ý kiến${solo ? ' đồng ý' : ''} của ${open.filter((s) => solo || s.ids.length).map((s) => s.name).join(', ')}`
        : `Còn thiếu ${need - have} ý kiến${solo ? ' đồng ý' : ''}`
  const pending = each ? [...new Set(open.flatMap((s) => s.ids))] : pool.filter((id) => !d.votes?.[id])
  return { step, votes, need, have, enough, refused, pool, rescue, missing, pending }
}
// Bước này do Phòng QLCL, Ban Giám đốc quyết: kẹt, hoặc có người không đồng ý mà không có người duyệt
const byManagers = (vs) => vs.rescue || vs.refused
// Mũi tên phải kèm lý do: cài sẵn bắt buộc, lãnh đạo quyết thay, hoặc đi tới dù có người không đồng ý
export const needNote = (flow, link, vs) => !!(link?.note || (vs && (byManagers(vs) || (isForward(flow, link) && vs.votes.some((v) => !v.ok)))))

// Lãnh đạo được quyết định khắc phục ở bước step: người được giao; không còn ai thì lãnh đạo khác; lãnh đạo nào cũng đã làm hồ sơ thì vẫn phải quyết, nếu không hồ sơ kẹt
function decidersOf(state, code, round, step) {
  const all = state.people.filter((p) => p.role === 'leader')
  const free = freeOf(state, code, round, step).filter((p) => p.role === 'leader')
  const named = free.filter((p) => isActor(state, p, flowOf(state, round), step, code, round))
  return [named, free, all].find((l) => l.length) || []
}

// Những người đang phải xử lý bước hiện tại → [mã nhân sự]
export function waitingOn(state, code, round = state.activeRoundId) {
  const vs = isScoring(state.rounds.find((r) => r.id === round)) && voteState(state, code, round)
  if (!vs) return []
  if (!byManagers(vs) && !vs.enough) return vs.pending
  return freeOf(state, code, round, vs.step).filter((p) => (byManagers(vs) ? canManageAll(p) : isActor(state, p, flowOf(state, round), vs.step, code, round))).map((p) => p.id)
}

// Lý do chưa bấm được mũi tên đi tới vì thiếu ý kiến hoặc chưa xong phần khắc phục, hoặc null. Quay lại bước trước thì bấm được bất cứ lúc nào
export function stepBlock(state, code, action, round = state.activeRoundId) {
  const flow = flowOf(state, round)
  const link = isGo(action) && linkOf(flow, action)
  if (!link || !isForward(flow, link)) return null
  const vs = voteState(state, code, round)
  if (!vs) return null
  const fixing = vs.step.fix === 'done' && fixingBlock(state, code, round)
  if (fixing) return fixing
  return (byManagers(vs) ? null : vs.missing) || (vs.step.fix === 'decide' ? undecidedBlock(state, code, round) : null)
}

// Việc phải kiểm (step.checks) cần xác nhận khi bấm mũi tên đi tới, hoặc khi đồng ý ở bước không có người duyệt
const checksFor = (flow, step, action, ok) => ((action === 'vote' ? ok && !step.actors.length : isForward(flow, linkOf(flow, action))) ? step?.checks || [] : [])
const checksBlock = (need, checks) => (need.length && !(Array.isArray(checks) && checks.length === need.length && need.every((c) => checks.includes(c.id))) ? 'Cần xác nhận đủ các việc phải kiểm' : null)

// Chuyển hồ sơ sang bước to của quy trình; sửa thẳng vào next
function enterStep(next, to, at) {
  next.status = { [START]: 'returned', [END]: 'approved' }[to.id] || 'reviewing'
  delete next.step
  delete next.reviewDue
  delete next.votes
  if (next.status === 'reviewing') Object.assign(next, { step: to.id, ...(to.days && { reviewDue: shiftDay(dayOf(at), to.days) }) })
}

// Các thao tác người này được làm với hồ sơ
export function dossierActions(state, u, code, round = state.activeRoundId) {
  if (!isScoring(state.rounds.find((r) => r.id === round))) return []
  const d = dossierOf(state, code, round)
  const author = isAuthor(state, u, code, round)
  const flow = flowOf(state, round)
  if (flow) {
    const at = stepOf(flow, d?.step)
    const free = at && (at.self || !author)
    const out = free && (isActor(state, u, flow, at, code, round) || (canManageAll(u) && byManagers(voteState(state, code, round)))) ? flow.links.filter((l) => l.from === at.id).map((l) => `go:${l.id}`) : []
    if (free && isDoer(state, u, flow, at, code, round)) out.push('vote')
    if ([undefined, 'returned'].includes(d?.status) && linkOf(flow, 'submit') && canManageScope(u, assignmentOf(state, code).lead) && assignmentOf(state, code, round).applicable) out.push('submit')
    const approved = d?.status === 'approved' && u.role === 'leader' && !author
    if (failedOf(state, code, round).length && (approved || (at?.fix === 'decide' && decidersOf(state, code, round, at).some((p) => p.id === u.id)))) out.unshift('fix')
    if (approved) out.push('reopen')
    return out
  }
  const reviewer = !author && (d?.reviewerId ? d.reviewerId === u.id : canReview(u))
  const boss = !author && u.role === 'leader' && d?.reviewerId !== u.id
  const can = {
    submit: canManageScope(u, assignmentOf(state, code).lead) && assignmentOf(state, code, round).applicable,
    send: configOf(state).partial && STEPS.send.from.includes(d?.status) && sendable(state, u, code, round).length > 0,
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
export function dossierBlock(state, code, action, { note, issues, reviewerId, fixes = {}, nos = [], by, ok, checks } = {}, round = state.activeRoundId) {
  const flow = flowOf(state, round)
  const step = stepOf(flow, dossierOf(state, code, round)?.step)
  if (action === 'vote') {
    if (typeof ok !== 'boolean') return 'Cần chọn Đồng ý hoặc Không đồng ý'
    if (!ok && !note?.trim()) return 'Không đồng ý thì cần ghi lý do'
    return checksBlock(checksFor(flow, step, action, ok), checks)
  }
  const link = linkOf(flow, action)
  if (link && action !== 'submit') {
    const block = stepBlock(state, code, action, round) || checksBlock(checksFor(flow, step, action), checks)
    if (block) return block
    if (link.to === START && !note?.trim() && !issues?.length) return 'Cần ghi nội dung cần bổ sung'
    const vs = voteState(state, code, round)
    return needNote(flow, link, vs) && !note?.trim() ? 'Cần ghi ý kiến' : null
  }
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
    if (p.role === 'sysadmin') return 'Quản trị hệ thống không thẩm định'
    if (isAuthor(state, p, code, round)) return 'Người đã nhập kết quả hoặc gửi hồ sơ không được thẩm định'
    if (isOwnUnit(state, p, code, round)) return 'Người của khoa chủ trì không thẩm định hồ sơ của khoa mình'
  }
  return null
}

// Hồ sơ sau thao tác. Mỗi lần gửi là một phiên bản, giữ kết quả từng tiêu chí để đối chiếu.
export function applyDossier(state, u, code, action, { note = '', issues = [], reviewerId, reviewDue, fixes, nos, ok, checks } = {}, at = new Date().toISOString(), round = state.activeRoundId) {
  const d = dossierOf(state, code, round) || {}
  if (action === 'assign') return { ...d, reviewerId, reviewDue: reviewDue || '', history: [...d.history, { at, by: u.id, status: 'assign', to: reviewerId }] }
  if (action === 'fix') return { ...d, fixes, history: [...d.history, { at, by: u.id, status: 'fix', fixes, ...(note.trim() && { note: note.trim() }) }] }
  // quy trình tự thiết kế: hồ sơ đang ở bước nào ghi ở step; lịch sử giữ cả tên để sửa sơ đồ sau này vẫn đọc được
  const flow = flowOf(state, round)
  const step = stepOf(flow, d.step)
  const moved = (l) => ({ from: l.from, label: l.label, name: stepOf(flow, l.to).name })
  // giữ cả nội dung việc đã kiểm để sửa quy trình sau này lịch sử vẫn đúng như lúc bấm
  const need = step && checks?.length ? checksFor(flow, step, action, ok) : []
  const checked = need.length ? { checks, checked: need.map((c) => c.text) } : {}
  if (action === 'vote') {
    const said = { ok, ...(note.trim() && { note: note.trim() }) }
    const next = { ...d, votes: { ...d.votes, [u.id]: { ...said, at } } }
    const h = { at, by: u.id, status: 'vote', action, ...said, ...checked }
    const vs = voteState({ ...state, dossiers: { ...state.dossiers, [dossierKey(round, code)]: next } }, code, round)
    const ways = !step.actors.length && vs.enough && !vs.refused ? flow.links.filter((l) => l.from === step.id && isForward(flow, l)) : []
    if (ways.length === 1) {
      Object.assign(h, { moved: ways[0].id, ...moved(ways[0]) })
      enterStep(next, stepOf(flow, ways[0].to), at)
    }
    next.history = [...d.history, h]
    return next
  }
  const link = linkOf(flow, action)
  const next = { ...d, status: STEPS[action]?.to }
  if (link) enterStep(next, stepOf(flow, link.to), at)
  const { status } = next
  const h = { at, by: u.id, status: action === 'bounce' ? action : status, ...(note.trim() && { note: note.trim() }), ...(issues.length && { issues }), ...(link && { action, ...moved(link) }), ...checked }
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
    .map((code) => ({ code, ok: people.filter((p) => !isOwnUnit(state, p, code, round) && !isAuthor(state, p, code, round)) }))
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
  const last = next.history?.at?.(-1)?.status
  if (last === 'vote') return last // ý kiến có thể kéo theo đổi bước, đổi trạng thái
  if (old?.status === next.status) {
    return last === 'partial' ? 'send' : ['fix', 'bounce'].includes(last) ? last : 'assign'
  }
  return Object.keys(STEPS).find((k) => STEPS[k].to === next.status && STEPS[k].from.includes(old?.status)) || null
}

// Thao tác làm hồ sơ quay về khoa để bổ sung, kéo theo tiêu chí được nêu lý do quay về đầu mối
export const isReturn = (state, action, round) => ['return', 'bounce'].includes(action) || (isGo(action) && linkOf(flowOf(state, round), action)?.to === START)

// Tiêu chuẩn trong phạm vi báo cáo: lọc theo đơn vị chủ trì, mức ưu tiên
export const filterStds = (state, { unit, prio }) =>
  STANDARDS.filter((s) => (!unit || assignmentOf(state, s.code).lead === unit) && (!prio || assignmentOf(state, s.code).priority === Number(prio)))

// Nội dung thẩm định viên đang chờ bổ sung. Gửi từng phần: lý do mới nhất của tiêu chí bị trả mà chưa gửi lại, kèm yêu cầu chung của các lần trả đó
export function lastIssues(d) {
  if (d?.status === 'returned') return d.history.at(-1)
  if (d?.status !== 'partial') return null
  const turns = d.history.slice(d.history.findLastIndex((h) => h.status === 'submitted') + 1).filter((h) => h.issues)
  const open = [...new Map(turns.flatMap((h) => h.issues).map((x) => [x.no, x])).values()].filter((x) => !d.parts[x.no])
  const note = turns.flatMap((h) => (h.note && h.issues.some((x) => open.includes(x)) ? [h.note] : [])).join('\n')
  return open.length ? { issues: open, ...(note && { note }) } : null
}

// Tiến độ phê duyệt; chỉ công bố mức toàn viện khi mọi tiêu chuẩn áp dụng đã được phê duyệt
export function officialStats(state, stds, round = state.activeRoundId) {
  const list = stds.filter((s) => assignmentOf(state, s.code, round).applicable)
  const approved = list.filter((s) => dossierOf(state, s.code, round)?.status === 'approved').length
  return { total: list.length, approved, ready: list.length > 0 && approved === list.length }
}

// Hồ sơ đã gửi, đã duyệt mà còn tiêu chí chưa có kết quả ở các mức kỳ phải đánh giá: kỳ nâng mức sau khi gửi. → [mã tiêu chuẩn]
// Tiêu chí có kết quả lúc gửi thì thôi: bản cũ ghi Không áp dụng, nay đọc thành chưa chấm
export const unscoredOf = (state, round) =>
  STANDARDS.flatMap(({ code }) => {
    const d = dossierOf(state, code, round.id)
    if (!['submitted', 'reviewing', 'pending', 'approved'].includes(d?.status)) return []
    const sent = d.history?.findLast((h) => h.results)?.results
    return assessOf(state, code, round.id).some(([c, a]) => c.level <= (round.target || 3) && !a?.result && !sent?.[c.no]) ? [code] : []
  })

// Lý do chưa chốt được kỳ, hoặc null; đợt phân loại không có hồ sơ nên không xét
export function roundBlock(state, round) {
  if (round.kind === 'assign') return null
  const { total, approved } = officialStats(state, STANDARDS, round.id)
  if (approved < total) return `Còn ${total - approved}/${total} hồ sơ chưa phê duyệt nên chưa chốt được kỳ`
  const bare = unscoredOf(state, round)
  if (bare.length) return `${bare.length} hồ sơ đã duyệt còn tiêu chí chưa có kết quả ở mức phải đánh giá (${bare.slice(0, 5).join(', ')}) nên chưa chốt được kỳ. Mở lại hồ sơ để khoa chấm bổ sung, hoặc hạ mức phải đánh giá của kỳ`
  // quy trình tự thiết kế không chặn lúc phê duyệt nên xét ở đây
  const open = round.flow ? STANDARDS.filter((s) => assignmentOf(state, s.code, round.id).applicable && undecided(state, s.code, round.id).length).map((s) => s.code) : []
  return open.length ? `Còn ${open.length} hồ sơ có tiêu chí Không đạt chờ Ban Giám đốc quyết định khắc phục (${open.slice(0, 5).join(', ')}) nên chưa chốt được kỳ` : null
}
