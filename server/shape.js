// Kiểu của các trường mà giao diện đọc thẳng (.trim, .map, fmtDate…): sai kiểu thì trang của mọi người cùng hỏng.
// Chỉ xét trường có trong bảng; trường lạ, trường thiếu hoặc null thì bỏ qua, trừ trường ghi must.
// Kiểu là hàm (giá trị, giá trị cũ) → null nếu đúng, hoặc đường dẫn đến chỗ sai. Phần không đổi so với bản cũ thì không xét, để dữ liệu có từ trước vẫn sửa được chỗ khác.
import { isDeepStrictEqual } from 'node:util'
import { STD_BY_CODE } from '../frontend/src/data/catalog.js'
import { configShape } from '../frontend/src/lib/config.js'
import { rulesIssue } from '../frontend/src/lib/coop.js'
import { DOSSIER } from '../frontend/src/lib/dossier.js'
import { flowShape } from '../frontend/src/lib/flow.js'
import { PERMS } from '../frontend/src/lib/perm.js'
import { recordKey } from '../frontend/src/lib/records.js'
import { parseKey } from '../frontend/src/lib/resp.js'
import { METHODS, QUALITY, RESULTS, RISK, TASK_PRIORITY, TASK_STATUS, passIssue } from '../frontend/src/lib/rules.js'
import { SUPPORT } from '../frontend/src/lib/work.js'

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const leaf = (ok) => (x) => (x == null || ok(x) ? null : '')
const must = (type) => (x, old) => (x == null ? '' : type(x, old))
const str = leaf((x) => typeof x === 'string')
const text = leaf((x) => ['string', 'number'].includes(typeof x))
const bool = leaf((x) => typeof x === 'boolean')
const num = leaf((x) => x === '' || Number.isFinite(x))
const count = leaf((x) => x === '' || (Number.isInteger(x) && x >= 0))
const range = (max) => leaf((x) => x === '' || (Number.isInteger(x) && x >= 1 && x <= max))
const oneOf = (...list) => leaf((x) => list.includes(x))
const keyOf = (map) => oneOf(...Object.keys(map))
const code = leaf((x) => x === '' || Object.hasOwn(STD_BY_CODE, x))
// Năm 1 đến 4 chữ số: bản cũ có hạn rà soát dạng 4-10-05 do gõ dở năm, vẫn phải khôi phục được
export const isDay = (x) => typeof x === 'string' && /^\d{1,4}-\d\d-\d\d(T|$)/.test(x) && !Number.isNaN(Date.parse(x.padStart(10, '0')))
const day = leaf((x) => x === '' || isDay(x))
const month = leaf((x) => x === '' || (typeof x === 'string' && /^\d{1,4}-(0[1-9]|1[0-2])$/.test(x)))

// entries: [tên, kiểu]
function walk(x, old, entries) {
  for (const [k, type] of entries) {
    if (old != null && typeof old === 'object' && Object.hasOwn(old, k) === Object.hasOwn(x, k) && isDeepStrictEqual(x[k], old[k])) continue
    const at = type(x[k], old?.[k])
    if (at != null) return at ? `${k}.${at}` : `${k}`
  }
  return null
}
const obj = (fields) => (x, old) => (x == null ? null : isObj(x) ? walk(x, old, Object.entries(fields)) : '')
const map = (type) => (x, old) => (x == null ? null : isObj(x) ? walk(x, old, Object.keys(x).map((k) => [k, must(type)])) : '')
const list = (type) => (x, old) => (x == null ? null : Array.isArray(x) ? walk(x, old, x.map((_, i) => [i, must(type)])) : '')
const strs = (...keys) => Object.fromEntries(keys.map((k) => [k, str]))

const note = obj({ at: day, ...strs('by', 'text', 'note') })
const stamp = { at: day, by: str }
const file = obj(strs('fileId', 'name'))
const history = list(obj({ ...stamp, ...strs('status', 'note', 'name'), instead: bool }))
const report = obj({
  ...strs('work', 'result', 'issues'),
  finishedAt: day,
  proofs: list(obj({ type: oneOf('file', 'link', 'doc', 'note'), ...strs('kind', 'title', 'note', 'url', 'docId', 'fileId', 'name'), date: day })),
  metrics: list(obj({ name: must(str), target: text, actual: text })),
  rich: map(obj(strs('html', 'text'))),
})
const result = oneOf(...Object.keys(RESULTS), 'kad') // kad: bản cũ, máy chủ bỏ khi đọc
const decision = obj({ ...stamp, applicable: bool, ...strs('basis', 'service', 'site', 'roundId') })
const docStatus = oneOf('draft', 'review', 'issued', 'expired')

const SHAPES = {
  people: ['Nhân sự', { name: must(str), role: must(oneOf('leader', 'admin', 'sysadmin', 'manager', 'teamlead', 'member')), ...strs('title', 'unitId', 'leadId', 'email', 'login'), phone: text, code: text, perms: leaf((x) => isObj(x) && Object.entries(x).every(([k, on]) => Object.hasOwn(PERMS, k) && typeof on === 'boolean')) }],
  units: ['Đơn vị', { name: must(str), ...strs('code', 'type'), network: list(str) }],
  rounds: ['Kỳ đánh giá', { name: must(str), status: must(oneOf('draft', 'open', 'closed')), kind: oneOf('', 'assign'), start: day, date: day, target: range(3), ...strs('scope', 'basis', 'version', 'milestone'), history }],
  milestones: ['Mốc kế hoạch', { title: must(str), due: must(day), status: oneOf('todo', 'doing', 'done'), ...strs('label', 'owner', 'note'), docIds: list(str), sessions: list(obj({ title: str, date: day, ...strs('place', 'note'), people: must(list(str)) })) }],
  tasks: ['Công việc', {
    title: must(str), status: must(keyOf(TASK_STATUS)), priority: keyOf(TASK_PRIORITY), ...strs('description', 'unitId', 'assigneeId', 'createdBy', 'ownerId', 'trackerId', 'parentId', 'supportId'), standardCode: code, criteria: list(num), collaborators: list(str),
    start: day, due: day, createdAt: day, updatedAt: day, doneAt: day, progress: num, passed: list(str), checklist: list(obj({ text: str, goal: str, due: day, done: bool, by: str })), comments: list(note), history, report, remind: note, returned: note,
    capa: obj({ ...strs('cause', 'immediate', 'solution', 'resources', 'indicator', 'target'), effects: list(obj({ ...stamp, ok: bool, ...strs('value', 'note'), residual: oneOf('', ...Object.keys(RISK)) })) }),
  }],
  support: ['Yêu cầu hỗ trợ', { code: must(code), nos: list(num), status: must(keyOf(SUPPORT)), ...strs('content', 'fromUnit', 'toUnit', 'assigneeId', 'createdBy', 'taskId', 'reason', 'result', 'arbitration'), arbitrated: bool, due: day, createdAt: day, acceptedAt: day, doneAt: day, history }],
  documents: ['Văn bản', {
    title: must(str), status: docStatus, ...strs('type', 'number', 'rev', 'period', 'link', 'note', 'roundId', 'unitId', 'createdBy'), issuedAt: day, reviewAt: day, createdAt: day, standards: list(code), criteria: list(str), file,
    versions: list(obj({ ...stamp, status: docStatus, ...strs('rev', 'number', 'link'), issuedAt: day, file })),
  }],
  reports: ['Báo cáo', { name: must(str), ...strs('roundName', 'scope', 'note', 'version'), ...stamp, summary: must(obj({ hospital: must(keyOf(QUALITY)), totals: must(obj({ total: num, dat: num, khongdat: num, chua: num })), approved: num, applicable: num, highRisk: num, overdue: num })), blockers: must(list(obj(strs('code', 'text')))), opinions: list(obj({ ...stamp, text: must(str), unitId: str, due: day })) }],
  metrics: ['Số liệu', { name: must(str), value: text, target: text, ...strs('measure', 'source', 'unitId', 'roundId', 'note', 'better', 'createdBy'), period: month, createdAt: day, confirmed: obj(stamp) }],
  overrides: ['Tiêu chuẩn', { ...strs('lead', 'leader', 'coopNote'), coop: list(str), due: day, priority: num, applicable: bool, scope: decision, scopes: map(decision), off: map(map(decision)), crits: map(obj({ ...stamp, text: must(str), basis: str, level: range(3), skip: list(str) })) }],
  resp: ['Phân công', { ...strs('lead', 'focal', 'note', 'proof'), support: list(str), due: day, ack: obj({ at: must(day), ...strs('by', 'status', 'note', 'lead', 'to'), kept: bool }), sent: obj({ at: must(day), by: str }), supportAck: map(obj({ ...stamp, ...strs('status', 'note') })) }],
  work: ['Tiến độ tiêu chí', { passed: list(str), status: oneOf('doing', 'review', 'returned', 'approved', 'verified'), due: day, ...strs('evidence', 'note', 'submittedBy', 'approvedBy', 'verifiedBy', 'updatedBy'), submittedAt: day, approvedAt: day, verifiedAt: day, updatedAt: day, direct: bool, blocker: note, history, report }],
  assessments: ['Kết quả tiêu chí', {
    result, method: oneOf('', ...Object.keys(METHODS)), ...strs('evidence', 'gap', 'solution', 'sampleScope', 'ownerId', 'updatedBy'), due: day, updatedAt: day, docIds: list(str), freq: range(5), impact: range(5), sampleOk: count, sampleTotal: count,
    samples: list(obj({ ok: bool, ...strs('ref', 'note'), files: list(file) })), decided: obj({ ...stamp, result, note: str }),
  }],
  dossiers: ['Hồ sơ', {
    status: must(keyOf(DOSSIER)), step: str, version: num, ...strs('submittedBy', 'reviewerId'), submittedAt: day, reviewDue: day, fixes: map(bool), parts: map(str), votes: map(obj({ at: day, ok: bool, note: str })),
    history: list(obj({ ...stamp, ...strs('status', 'note', 'name', 'label'), issues: list(obj({ no: num, reason: str })), fixes: map(bool), results: map(str), nos: list(num), checked: list(str) })),
  }],
  settings: ['Cấu hình', {}],
  reminders: ['Kết quả nhắc việc', { ...stamp, note: str }],
  unitChecks: ['Khoa tự đánh giá', { items: must(map(obj({ ...stamp, result, note: str }))) }],
  coop: ['Phần khoa hỗ trợ', { items: must(map(obj({ ...stamp, doneAt: day, report, agree: obj({ ...stamp, ok: bool, result, note: str }) }))) }],
  activity: ['Nhật ký', { at: must(day), ...strs('userId', 'link'), text: must(str), facts: list(obj({ ...strs('c', 'id', 'n', 'op'), s: list(str), k: list(str), more: num })) }],
}
// Lý do bản ghi không dùng được, hoặc null. old: bản đang có trong cơ sở dữ liệu
export function shapeIssue({ collection, id, data }, old) {
  const [label, fields] = SHAPES[collection]
  const name = `${label} "${[data.title, data.name].find((x) => x && typeof x === 'string') || id}"`
  const at = obj(fields)(data, old)
  if (at != null) return `${name}: trường ${at} thiếu hoặc không hợp lệ`
  const round = collection === 'rounds' && (passIssue(data) || rulesIssue(data.rules) || (data.flow != null && flowShape(data.flow)))
  if (round) return `${name}: ${round}`
  if (collection === 'settings') return id === 'config' ? configShape(data) : `${name}: không có mục cấu hình này`
  if (collection === 'dossiers' && data.status === 'partial' && !data.parts) return `${name}: thiếu danh sách tiêu chí đã gửi`
  // mã gắn với tiêu chuẩn không có thật cũng làm hỏng trang
  if (['overrides', 'resp', 'work', 'dossiers', 'unitChecks', 'coop', 'assessments'].includes(collection) && !Object.hasOwn(STD_BY_CODE, parseKey(id.split('/').at(-1)).code)) return `${label} ${recordKey({ collection, id })}: không có tiêu chuẩn này`
  return null
}
