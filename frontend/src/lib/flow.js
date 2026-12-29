import { FILE_GROUPS, MAX_UPLOAD } from './report.js'

// Cấu hình quy trình, lưu ở settings.flow và áp dụng ngay cho mọi kỳ. Giao diện và máy chủ (server/policy.js) dùng chung.
// steps: các bước duyệt sau thẩm định, theo thứ tự; bước cuối quyết định khắc phục và phê duyệt hồ sơ.
// Bước đang chờ của hồ sơ ghi ở dossier.step.
// workSteps, taskSteps: các bước trong khoa, trước khi trưởng khoa duyệt minh chứng và trước khi người giao nghiệm thu công việc.
// uploads: nhóm tệp được tải lên (FILE_GROUPS ở lib/report.js) và dung lượng tối đa mỗi tệp, MB.
// Bước đã qua ghi ở work.passed, task.passed; ai duyệt được xem unitSteps ở lib/perm.js.
export const DEFAULT_FLOW = {
  ack: true,
  review: true,
  partial: true,
  fix: true,
  steps: [{ id: 'duyet', name: 'Phê duyệt', roles: ['leader'], people: [] }],
  workSteps: [],
  taskSteps: [],
  days: { ack: 3, fix: 30, escAdmin: 7, escLeader: 14, milestone: 30, round: 14, review: 3, task: 7, support: 7, doc: 30 },
  uploads: { types: ['pdf', 'word', 'excel', 'ppt', 'image'], max: 20 },
}
export const STEP_ROLES = ['admin', 'leader'] // vai trò chọn được làm người duyệt, còn lại chọn đích danh
export const UNIT_STEP_ROLES = ['teamlead']
export const UNIT_STAFF = ['teamlead', 'member'] // trưởng khoa là người chốt nên không chọn vào các bước trong khoa
export const flowOf = (state) => ({ ...DEFAULT_FLOW, ...state.settings?.flow }) // cấu hình lưu từ trước có thể thiếu mục mới thêm

export const isApprover = (step, u) => step.roles.includes(u.role) || step.people.includes(u.id)
// Bước hồ sơ d đang chờ; hồ sơ trình duyệt từ trước khi có cấu hình thì chưa ghi step, đang ở bước mặc định
export const stepOf = (state, d) => flowOf(state).steps.find((s) => s.id === (d.step || DEFAULT_FLOW.steps[0].id)) || flowOf(state).steps[0]
export const lastStep = (state) => flowOf(state).steps.at(-1)
// Bước ngay sau bước đang chờ, không có nếu đang ở bước cuối
export const nextStep = (state, d) => flowOf(state).steps[flowOf(state).steps.indexOf(stepOf(state, d)) + 1]

const sameKeys = (a, b) => !!a && typeof a === 'object' && Object.keys(a).sort().join() === Object.keys(b).sort().join()
const texts = (x) => Array.isArray(x) && x.every((v) => typeof v === 'string')

// Lý do chưa lưu được cấu hình f, hoặc null
export function flowBlock(state, f) {
  if (!sameKeys(f, DEFAULT_FLOW) || !sameKeys(f.days, DEFAULT_FLOW.days) || !sameKeys(f.uploads, DEFAULT_FLOW.uploads) || !texts(f.uploads.types) || !f.uploads.types.every((g) => Object.hasOwn(FILE_GROUPS, g)) || !['ack', 'review', 'partial', 'fix'].every((k) => typeof f[k] === 'boolean') || ![f.steps, f.workSteps, f.taskSteps].every(Array.isArray)) return 'Cấu hình quy trình không hợp lệ'
  if (!Object.values(f.days).every((n) => Number.isInteger(n) && n >= 1 && n <= 365)) return 'Số ngày phải là số nguyên từ 1 đến 365'
  if (f.days.escLeader <= f.days.escAdmin) return 'Số ngày báo lãnh đạo phải lớn hơn số ngày báo Phòng QLCL'
  if (!f.uploads.types.length) return 'Tệp tải lên: cần chọn ít nhất một loại tệp'
  if (!Number.isInteger(f.uploads.max) || f.uploads.max < 1 || f.uploads.max > MAX_UPLOAD) return `Tệp tải lên: dung lượng phải là số nguyên từ 1 đến ${MAX_UPLOAD} MB`
  if (!f.steps.length || f.steps.length > 10) return 'Cần từ 1 đến 10 bước duyệt'
  if (f.workSteps.length > 5 || f.taskSteps.length > 5) return 'Mỗi phần trong khoa tối đa 5 bước'
  for (const [part, steps, roles, fits, wrong] of [
    ['Duyệt hồ sơ', f.steps, STEP_ROLES, (p) => p.role !== 'sysadmin', 'là quản trị hệ thống'],
    ...[['Duyệt minh chứng', f.workSteps], ['Nghiệm thu công việc', f.taskSteps]].map((x) => [...x, UNIT_STEP_ROLES, (p) => UNIT_STAFF.includes(p.role), 'không còn là tổ trưởng, nhân viên']),
  ]) {
    for (const [i, s] of steps.entries()) {
      if (!sameKeys(s, DEFAULT_FLOW.steps[0]) || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string' || !texts(s.roles) || !texts(s.people) || !s.roles.every((r) => roles.includes(r))) return 'Bước duyệt không hợp lệ'
      if (!s.name.trim() || s.name.length > 100) return `${part}: bước ${i + 1} cần có tên, tối đa 100 ký tự`
      if (!state.people.some((p) => isApprover(s, p))) return `Bước "${s.name}" chưa có người duyệt`
      if (!s.people.every((id) => state.people.some((p) => p.id === id && fits(p)))) return `Bước "${s.name}" có người duyệt đã bị xóa hoặc ${wrong}`
    }
    if (new Set(steps.map((s) => s.id)).size !== steps.length) return 'Bước duyệt bị trùng mã'
  }
  // hồ sơ đang chờ ở bước bị bỏ thì không còn ai xử lý
  const open = new Set(state.rounds.filter((r) => r.status !== 'closed').map((r) => r.id))
  const live = Object.entries(state.dossiers).flatMap(([k, d]) => (open.has(k.slice(0, k.lastIndexOf('/'))) ? [d] : []))
  const reviewing = live.filter((d) => ['submitted', 'reviewing'].includes(d.status) || (d.status === 'partial' && Object.keys(d.parts).length)).length
  if (!f.review && reviewing) return `Còn ${reviewing} hồ sơ đang thẩm định nên chưa bỏ được bước thẩm định`
  for (const s of flowOf(state).steps) {
    const n = live.filter((d) => d.status === 'pending' && stepOf(state, d).id === s.id).length
    if (n && !f.steps.some((x) => x.id === s.id)) return `Còn ${n} hồ sơ đang chờ ở bước "${s.name}" nên chưa xóa được bước này`
  }
  return null
}
