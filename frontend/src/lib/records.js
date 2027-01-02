// Chuyển trạng thái của ứng dụng thành từng bản ghi để lưu trong PostgreSQL; giao diện và máy chủ (server/) dùng chung
export const LISTS = ['people', 'units', 'rounds', 'milestones', 'tasks', 'support', 'documents', 'reports', 'metrics']
export const NEWEST_FIRST = ['tasks', 'support', 'documents', 'reports', 'metrics']
// dossiers: hồ sơ tự đánh giá, mã "<kỳ>/<tiêu chuẩn>"
// reminders: kết quả xử lý nhắc việc, mã do lib/remind.js sinh
// settings: cấu hình dùng chung, hiện chỉ có 'config' (lib/config.js)
// unitChecks: từng khoa tự đánh giá, mã "<kỳ>/<đơn vị>/<tiêu chuẩn>" (lib/unitCheck.js)
// coop: phần khoa hỗ trợ làm trong kỳ, mã "<kỳ>/<đơn vị hỗ trợ>/<tiêu chuẩn>" (lib/coop.js)
export const MAPS = ['overrides', 'resp', 'work', 'dossiers', 'reminders', 'unitChecks', 'coop', 'settings']
export const COLLECTIONS = [...LISTS, ...MAPS, 'assessments']
export const isList = (collection) => LISTS.includes(collection)

// Bản cũ có kết quả Không áp dụng (kad) lúc chấm; nay ghi ở Bộ tiêu chí nên coi là chưa chấm, giữ bằng chứng đã nhập. Sửa thẳng vào state.
export function dropKad(state) {
  const items = [...Object.values(state.assessments), ...Object.values(state.unitChecks || {}).map((x) => x.items)].flatMap(Object.values)
  for (const a of items) {
    if (a.result === 'kad') a.result = null
    delete a.na
  }
  return state
}

export const recordKey = (r) => `${r.collection}/${r.id}`

// Mã bản ghi chấm điểm: "<kỳ>/<tiêu chuẩn>#<số tiêu chí>"
export const splitAssessment = (id) => {
  const i = id.lastIndexOf('/')
  return [id.slice(0, i), id.slice(i + 1)]
}

// Bản ghi cũ đứng trước để máy chủ giữ đúng thứ tự, và việc cha đứng trước việc con
export function toRecords(state) {
  const out = []
  for (const c of LISTS) {
    const list = NEWEST_FIRST.includes(c) ? [...(state[c] || [])].reverse() : state[c] || []
    for (const data of list) out.push({ collection: c, id: data.id, data })
  }
  for (const c of MAPS) for (const [id, data] of Object.entries(state[c] || {})) out.push({ collection: c, id, data })
  for (const [round, map] of Object.entries(state.assessments || {})) for (const [key, data] of Object.entries(map)) out.push({ collection: 'assessments', id: `${round}/${key}`, data })
  return out
}

const isObj = (x) => !!x && typeof x === 'object'
// So sánh theo nội dung: không xét thứ tự khóa, coi undefined như không có
export const same = (a, b) =>
  a === b || (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k])))

// Các bản ghi khác nhau giữa hai trạng thái; data = null là xóa
export function diff(prev, next) {
  const before = new Map(toRecords(prev).map((r) => [recordKey(r), r]))
  const changes = []
  for (const r of toRecords(next)) {
    if (!same(before.get(recordKey(r))?.data, r.data)) changes.push(r)
    before.delete(recordKey(r))
  }
  for (const { collection, id } of before.values()) {
    // xóa kỳ đánh giá thì máy chủ tự xóa kết quả của kỳ
    if (collection === 'assessments' && !next.assessments[splitAssessment(id)[0]]) continue
    changes.push({ collection, id, data: null })
  }
  return changes
}

// Các trường đã đổi của một bản ghi: { c, id, f: { trường: [trước, sau] } }. Bỏ nội dung các danh sách đã có lịch sử riêng, nhưng vẫn kể bản ghi (f rỗng) để dòng nhật ký nào cũng thấy đã đổi gì.
const NO_TRACE = ['history', 'comments', 'report', 'versions', 'samples', 'updatedAt', 'updatedBy', 'createdAt', 'progress']
export function trace({ collection, id, data }, old) {
  const f = {}
  for (const k of new Set([...Object.keys(old || {}), ...Object.keys(data || {})]))
    if (!NO_TRACE.includes(k) && !same(old?.[k], data?.[k])) f[k] = [old?.[k] ?? null, data?.[k] ?? null]
  return [{ c: collection, id, f }]
}

// Tóm tắt một dòng trace để hiện ngay trong nhật ký: { c, id, n: tên, op: 'add' | 'del', s: [trạng thái trước, sau], k: các trường đổi }.
// Không kèm giá trị của trường nào ngoài trạng thái: kết quả chấm độc lập có thể đang được giấu
export function factsOf({ c, id, f }, old, data) {
  const { status, ...rest } = f
  const n = (data || old).name || (data || old).title // nhân sự: title là chức danh
  const op = !old ? 'add' : !data && 'del'
  return { c, id, ...(typeof n === 'string' && { n: n.slice(0, 120) }), ...(op ? { op } : { ...(status && { s: status.map((x) => String(x ?? '')) }), k: Object.keys(rest).slice(0, 8) }) }
}

export class Conflict extends Error {}
// Kèm lại chữ người dùng vừa gõ để không mất
const typed = (values) => {
  const texts = values.filter((x) => typeof x === 'string' && /\s/.test(x.trim())).map((x) => `"${x.replace(/<[^>]+>/g, ' ').trim()}"`)
  return texts.length ? `. Bạn đã nhập: ${texts.join('; ')}` : ''
}

const hasIds = (x) => Array.isArray(x) && x.every((i) => isObj(i) && i.id != null)
const plain = (x) => isObj(x) && !Array.isArray(x)

// Gộp biểu mẫu vào bản hiện tại: chỉ lấy phần người dùng đã sửa so với lúc mở (base).
// Danh sách có id (nhiệm vụ cụ thể, minh chứng…) gộp theo từng dòng. Hai người sửa cùng một chỗ thì ném Conflict.
export function merge(current, base, form) {
  if (same(form, base) || same(form, current)) return current
  if (same(current, base)) return form
  const [c, b, f] = [current, base, form].map((x) => x ?? []) // chưa có danh sách thì coi như danh sách trống
  if (hasIds(c) && hasIds(b) && hasIds(f)) {
    const find = (list, id) => list.find((x) => x.id === id)
    const ids = [...new Set([...c, ...f].map((x) => x.id))]
    return ids.map((id) => merge(find(c, id), find(b, id), find(f, id))).filter((x) => x !== undefined)
  }
  if (plain(current) && plain(base) && plain(form)) {
    const out = {}
    for (const k of new Set([...Object.keys(current), ...Object.keys(form)])) {
      const v = merge(current[k], base[k], form[k])
      if (v !== undefined) out[k] = v
    }
    return out
  }
  throw new Conflict(`Người khác vừa sửa cùng nội dung này${typed([form])}`)
}

// Trường đi kèm hoặc tính ra từ trường khác: khác nhau không có nghĩa là hai người sửa cùng một chỗ
// votes: ý kiến đủ thì hồ sơ tự chuyển bước và xóa votes, không phải làm mất ý kiến người kia (vẫn còn trong lịch sử)
const SIDE = ['votes', 'at', 'by', 'progress', 'remind', 'updatedAt', 'updatedBy', 'submittedAt', 'submittedBy', 'approvedAt', 'approvedBy', 'acceptedAt', 'doneAt']
const none = (x) => x == null || x === '' || (Array.isArray(x) && !x.length)
const eq = (a, b) => (none(a) && none(b)) || same(a, b)

// Phần người khác vừa đổi (base → current) mà bản sắp ghi (next) làm mất; trả về giá trị sắp ghi ở từng chỗ đó
function lost(base, current, next) {
  if (eq(current, base) || eq(next, current)) return []
  const all = [base, current, next]
  if (all.some(Array.isArray)) {
    const [b, c, n] = all.map((x) => x || [])
    if ([b, c, n].every(hasIds)) {
      const find = (list, id) => list.find((x) => x.id === id)
      return [...new Set([...b, ...c].map((x) => x.id))].flatMap((id) => lost(find(b, id), find(c, id), find(n, id)))
    }
    const has = (list, x) => list.some((y) => same(x, y))
    const gone = c.some((x) => !has(b, x) && !has(n, x)) || n.some((x) => has(b, x) && !has(c, x))
    return gone ? [null] : []
  }
  if (all.some(plain)) {
    const [b, c, n] = all.map((x) => (plain(x) ? x : {}))
    return [...new Set([b, c, n].flatMap(Object.keys))].filter((k) => !SIDE.includes(k)).flatMap((k) => lost(b[k], c[k], n[k]))
  }
  return [next]
}

// Ném Conflict nếu changes (tính trên current) ghi đè lên phần người khác vừa sửa kể từ base. Kèm lại chữ người dùng vừa gõ để không mất.
export function guard(base, current, changes) {
  const [was, now] = [base, current].map((s) => new Map(toRecords(s).map((r) => [recordKey(r), r.data])))
  const mine = changes.flatMap((c) => lost(was.get(recordKey(c)), now.get(recordKey(c)), c.data))
  if (mine.length) throw new Conflict(`người khác vừa sửa cùng nội dung này${typed(mine)}`)
}
