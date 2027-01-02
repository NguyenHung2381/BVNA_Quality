// Làm chung giữa khoa chủ trì và khoa khác theo quy tắc của kỳ (round.rules): khoa hỗ trợ nộp phần của mình, xác nhận kết quả, chấm độc lập, Phòng QLCL quyết định khi lệch.
// state.coop: mã "<kỳ>/<đơn vị hỗ trợ>/<tiêu chuẩn>" (checkKey), giá trị { items: { [số tiêu chí]: { report, by, at, doneAt, agree: { ok, result, note, by, at } } } }
// Giao diện và máy chủ (server/policy.js) dùng chung. dossier.js gọi tệp này nên không import ngược lại dossier.js.
import { STANDARDS, STD_BY_CODE, critKey } from '../data/catalog.js'
import { assignmentOf, isLocked, isUnitHead } from './perm.js'
import { networkOf, respOf, supportAckOf } from './resp.js'
import { critsOf, isScoring } from './rules.js'
import { checkKey, parseCheck } from './unitCheck.js'

export const GRADE = { lead: 'Khoa chủ trì quyết định', confirm: 'Khoa chủ trì chấm, khoa hỗ trợ xác nhận', double: 'Hai khoa chấm độc lập' }
const SUPPORT = ['none', 'done']

// Quy tắc ghi riêng cho tiêu chuẩn đè quy tắc chung của kỳ
export function rulesOf(state, code, round = state.activeRoundId) {
  const r = state.rounds.find((x) => x.id === round)?.rules
  const own = r?.std?.[code]
  return { support: own?.support || r?.support || 'none', grade: own?.grade || r?.grade || 'lead' }
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
export function rulesIssue(rules) {
  const ok = (r, more = []) => isObj(r) && Object.keys(r).every((k) => ['support', 'grade', ...more].includes(k)) && (r.support == null || SUPPORT.includes(r.support)) && (r.grade == null || Object.hasOwn(GRADE, r.grade))
  if (rules == null) return null
  if (!ok(rules, ['std'])) return 'Quy tắc làm chung của kỳ không hợp lệ'
  if (rules.std == null) return null
  if (!isObj(rules.std)) return 'Quy tắc riêng từng tiêu chuẩn không hợp lệ'
  const bad = Object.keys(rules.std).find((code) => !Object.hasOwn(STD_BY_CODE, code) || !ok(rules.std[code]))
  return bad ? `Quy tắc riêng của tiêu chuẩn ${bad} không hợp lệ` : null
}

export const coopItem = (state, unit, code, no, round = state.activeRoundId) => state.coop?.[checkKey(round, unit, code)]?.items?.[no]
// Từng khoa hỗ trợ của tiêu chí: đã nhận chưa (ack) và phần đã làm (x)
export function coopList(state, code, no, round = state.activeRoundId) {
  const r = respOf(state, code, no)
  return r.support.map((unit) => ({ unit, ack: supportAckOf(state, r, unit)?.status || 'none', x: coopItem(state, unit, code, no, round) }))
}
const isDone = ({ ack, x }) => ack === 'accepted' && !!x?.doneAt
// Phần khoa hỗ trợ đã nộp tính là căn cứ của tiêu chí
export const coopBasis = (state, code, no, round) => coopList(state, code, no, round).some(isDone)
// Người đã nộp phần hỗ trợ của tiêu chuẩn: cũng là người làm hồ sơ
export const coopAuthors = (state, code, round) =>
  Object.entries(state.coop || {}).flatMap(([id, { items }]) => (id.startsWith(`${round}/`) && id.endsWith(`/${code}`) ? Object.values(items).map((x) => x.by) : []))

const resultOf = (state, code, no, round) => state.assessments[round]?.[critKey(code, no)]
// Tiêu chí kỳ này phải đánh giá: còn áp dụng và thuộc các mức của kỳ
const counts = (state, code, no, round) => {
  const target = state.rounds.find((r) => r.id === round)?.target || 3
  return critsOf(STD_BY_CODE[code], state.overrides, round).some((c) => c.no === no && c.level <= target)
}
const isOpen = (state, code, no, round) => isScoring(state.rounds.find((r) => r.id === round)) && !isLocked(state, code, round, no) && counts(state, code, no, round)
const accepted = (state, unit, code, no, round) => coopList(state, code, no, round).some((c) => c.unit === unit && c.ack === 'accepted')

// Nộp phần hỗ trợ: trưởng khoa hỗ trợ hoặc người trong Mạng lưới QLCL của khoa, khoa đã nhận hỗ trợ
export const canCoop = (state, u, unit, code, no, round = state.activeRoundId) =>
  !!u && u.unitId === unit && (isUnitHead(u, { lead: unit }) || networkOf(state, unit).some((p) => p.id === u.id)) && isOpen(state, code, no, round) && accepted(state, unit, code, no, round)
// Xác nhận kết quả khoa chủ trì đã chấm: chỉ trưởng khoa hỗ trợ
export const canAgree = (state, u, unit, code, no, round = state.activeRoundId) =>
  isUnitHead(u, { lead: unit }) && rulesOf(state, code, round).grade === 'confirm' && !!resultOf(state, code, no, round)?.result && isOpen(state, code, no, round) && accepted(state, unit, code, no, round)
// Phòng QLCL quyết định khi hai bên lệch nhau; quyết định rồi vẫn đổi được đến khi hồ sơ khóa
export const canDecide = (state, u, code, no, round = state.activeRoundId) => u?.role === 'admin' && !!conflictOf(state, code, no, round) && isOpen(state, code, no, round)

// Khoa chấm độc lập: không chủ trì tiêu chí, cũng không chủ trì cả tiêu chuẩn
const isOther = (state, unit, code, no) => ![respOf(state, code, no).lead, assignmentOf(state, code).lead].includes(unit)
export const othersOf = (state, code, no, round) =>
  // tra thẳng theo mã từng đơn vị: quét hết unitChecks cho từng tiêu chí thì nhiều khoa chấm là treo màn hình
  state.units.flatMap(({ id: unit }) => {
    const x = state.unitChecks?.[checkKey(round, unit, code)]?.items[no]
    return x && isOther(state, unit, code, no) ? [{ unit, ...x }] : []
  })

// Chỗ lệch giữa kết quả khoa chủ trì và khoa khác; against rỗng khi Phòng QLCL đã quyết định khác kết quả ban đầu
export function conflictOf(state, code, no, round = state.activeRoundId) {
  const { grade: kind } = rulesOf(state, code, round)
  if (kind === 'lead') return null
  const a = resultOf(state, code, no, round)
  if (!a?.result || !counts(state, code, no, round)) return null
  const against =
    kind === 'confirm'
      ? coopList(state, code, no, round).flatMap(({ unit, ack, x }) => (ack === 'accepted' && x?.agree?.ok === false && x.agree.result === a.result ? [{ unit, note: x.agree.note }] : []))
      : othersOf(state, code, no, round).flatMap(({ unit, result, note }) => (result && result !== a.result ? [{ unit, result, note }] : []))
  const decided = a.decided?.result === a.result
  return against.length || decided ? { kind, against, decided } : null
}

// Lý do quy tắc của kỳ chưa cho gửi tiêu chí này, hoặc null
export function coopMissing(state, code, no, round = state.activeRoundId) {
  const { support, grade } = rulesOf(state, code, round)
  if ((support === 'none' && grade === 'lead') || !counts(state, code, no, round)) return null
  const names = (list) => list.map(({ unit }) => state.units.find((u) => u.id === unit)?.name || unit).join(', ')
  const list = grade === 'double' && support === 'none' ? [] : coopList(state, code, no, round).filter((c) => c.ack !== 'rejected')
  if (support === 'done') {
    const wait = list.filter((c) => !isDone(c))
    if (wait.length) return `Chờ khoa hỗ trợ nộp phần của mình: ${names(wait)}`
  }
  const { result } = resultOf(state, code, no, round) || {}
  if (grade === 'lead' || !result) return null
  const conflict = conflictOf(state, code, no, round)
  if (conflict?.decided) return null
  if (conflict) return `${conflict.kind === 'confirm' ? 'Khoa hỗ trợ không đồng ý kết quả' : 'Kết quả chấm độc lập lệch nhau'} (${names(conflict.against)}): chấm lại hoặc chờ Phòng QLCL quyết định`
  if (grade === 'confirm') {
    const wait = list.filter(({ ack, x }) => !(ack === 'accepted' && x?.agree?.ok && x.agree.result === result))
    return wait.length ? `Chờ khoa hỗ trợ xác nhận kết quả: ${names(wait)}` : null
  }
  const others = othersOf(state, code, no, round)
  if (others.some((x) => x.result)) return null
  // vừa chấm xong, máy chủ chưa gửi kết quả của khoa kia về
  return others.some((x) => x.hidden) ? 'Đang đối chiếu với kết quả chấm độc lập của khoa khác' : 'Chưa có kết quả chấm độc lập của khoa khác'
}

// Việc quy tắc của kỳ bắt người này làm
export function coopTodo(state, u, round = state.activeRoundId) {
  const r = state.rounds.find((x) => x.id === round)
  if (!r?.rules || !isScoring(r)) return []
  return STANDARDS.flatMap((std) => {
    const { code } = std
    const { support, grade } = rulesOf(state, code, round)
    if (support === 'none' && grade === 'lead') return []
    const nos = critsOf(std, state.overrides, round).map((c) => c.no)
    const pick = (kind, ok) => {
      const list = nos.filter(ok)
      return list.length ? [{ kind, code, nos: list }] : []
    }
    const mine = (no) => coopItem(state, u.unitId, code, no, round)
    return [
      ...(support === 'done' ? pick('support', (no) => !mine(no)?.doneAt && canCoop(state, u, u.unitId, code, no, round)) : []),
      ...pick('agree', (no) => canAgree(state, u, u.unitId, code, no, round) && mine(no)?.agree?.result !== resultOf(state, code, no, round).result),
      // khoa chủ trì cũng gỡ được chỗ lệch bằng cách chấm lại; Phòng QLCL đã có việc quyết định
      ...pick('recheck', (no) => u.role !== 'admin' && isUnitHead(u, respOf(state, code, no)) && isOpen(state, code, no, round) && conflictOf(state, code, no, round)?.decided === false),
      ...pick('decide', (no) => canDecide(state, u, code, no, round) && !conflictOf(state, code, no, round).decided),
    ]
  })
}

// ----- giữ độc lập khi hai khoa cùng chấm (grade 'double') -----
// Khoa được phân chấm độc lập mà chưa chấm thì chưa được thấy kết quả của tiêu chí này; hồ sơ đã gửi, hoặc là thẩm định viên của hồ sơ thì thấy
export const isBlind = (state, u, code, no, round) => {
  const own = state.unitChecks?.[checkKey(round, u.unitId, code)]?.items?.[no]
  return !!own && !own.result && rulesOf(state, code, round).grade === 'double' && state.dossiers?.[`${round}/${code}`]?.reviewerId !== u.id && !isLocked(state, code, round, no) && isOther(state, u.unitId, code, no)
}
// Kết quả khoa khác tự chấm, phần gửi cho người của khoa chủ trì: chỉ biết đã chấm (hidden) hay chưa, cho đến khi khoa chủ trì cũng đã chấm
export function shownChecks(state, u, id) {
  const { round, unit, code } = parseCheck(id)
  if (unit === u.unitId) return state.unitChecks[id]
  if (rulesOf(state, code, round).grade !== 'double') return null
  const show = (no, x) => (resultOf(state, code, no, round)?.result && !isBlind(state, u, code, no, round) ? x : x.result ? { hidden: true } : {})
  return { items: Object.fromEntries(Object.entries(state.unitChecks[id].items).map(([no, x]) => [no, show(Number(no), x)])) }
}
// Khoa chủ trì và khoa chấm độc lập đều đã chấm: khoa chủ trì chỉ chấm lại, không bỏ kết quả được, nếu không điểm đã khóa của khoa kia lại mở
export const isPaired = (state, code, no, round = state.activeRoundId) =>
  rulesOf(state, code, round).grade === 'double' && !!resultOf(state, code, no, round)?.result && state.dossiers?.[`${round}/${code}`]?.status !== 'returned' && othersOf(state, code, no, round).some((x) => x.result)
export const PAIRED_NOTE = 'Hai khoa đã chấm xong tiêu chí này nên không bỏ kết quả được, chỉ chấm lại Đạt hoặc Không đạt.'
// checkLocks: máy chủ tính sẵn cho khoa chấm (viewOf), vì khoa không hỗ trợ tiêu chuẩn thì không nhận kết quả, hồ sơ của khoa chủ trì
const lockOf = (state, unit, code, no, round) => state.checkLocks?.[`${checkKey(round, unit, code)}#${no}`]
// Cả hai khoa đã chấm thì đã thấy điểm của nhau: khoa chấm độc lập không đổi điểm cho khớp được nữa (ghi chú vẫn sửa được).
// Hồ sơ bị trả lại thì mở, để chấm lại sau khi bổ sung, khắc phục
export const isResultLocked = (state, unit, code, no, round = state.activeRoundId) =>
  !!lockOf(state, unit, code, no, round) ||
  (rulesOf(state, code, round).grade === 'double' &&
    !!state.unitChecks?.[checkKey(round, unit, code)]?.items?.[no]?.result &&
    !!resultOf(state, code, no, round)?.result &&
    state.dossiers?.[`${round}/${code}`]?.status !== 'returned' &&
    isOther(state, unit, code, no))
// Kết quả chấm độc lập đã dùng cho hồ sơ đã gửi thì không sửa nữa
export const isCheckLocked = (state, unit, code, no, round = state.activeRoundId) =>
  lockOf(state, unit, code, no, round) === 'all' ||
  (rulesOf(state, code, round).grade === 'double' && !!state.unitChecks?.[checkKey(round, unit, code)]?.items?.[no]?.result && isLocked(state, code, round, no) && isOther(state, unit, code, no))
