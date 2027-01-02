// Cấu hình chung, lưu ở settings.config và áp dụng ngay cho mọi kỳ. Các bước sau khi khoa gửi hồ sơ thì vẽ riêng cho từng kỳ ở lib/flow.js.
// workSteps, taskSteps: các bước trong khoa, trước khi trưởng khoa duyệt minh chứng và trước khi người giao nghiệm thu công việc.
// Bước đã qua ghi ở work.passed, task.passed; ai duyệt được xem unitSteps ở lib/perm.js.
// uploads: nhóm tệp được tải lên (FILE_GROUPS ở lib/report.js) và dung lượng tối đa mỗi tệp, MB.
// Giao diện và máy chủ (server/policy.js) dùng chung nên không import React ở đây.
import { FILE_GROUPS, MAX_UPLOAD } from './report.js'

export const DEFAULT_CONFIG = {
  ack: true,
  partial: true,
  fix: true,
  workSteps: [],
  taskSteps: [],
  days: { ack: 3, fix: 30, escAdmin: 7, escLeader: 14, milestone: 30, round: 14, review: 3, task: 7, support: 7, doc: 30 },
  uploads: { types: ['pdf', 'word', 'excel', 'ppt', 'image'], max: 20 },
}
export const STEP_ROLES = ['teamlead']
export const UNIT_STAFF = ['teamlead', 'member'] // trưởng khoa là người chốt nên không chọn vào các bước trong khoa
export const configOf = (state) => ({ ...DEFAULT_CONFIG, ...state.settings?.config }) // cấu hình lưu từ trước có thể thiếu mục mới thêm

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const sameKeys = (a, b) => isObj(a) && Object.keys(a).sort().join() === Object.keys(b).sort().join()
const texts = (x) => Array.isArray(x) && x.every((v) => typeof v === 'string')
const stepOk = (s) => sameKeys(s, { id: 0, name: 0, roles: 0, people: 0 }) && typeof s.id === 'string' && !!s.id && typeof s.name === 'string' && texts(s.roles) && texts(s.people) && s.roles.every((r) => STEP_ROLES.includes(r))

// Sai kiểu thì trang của mọi người cùng hỏng, nên máy chủ xét cả khi khôi phục sao lưu. full: phải đủ mọi mục
export function configShape(f, full) {
  const has = (k, ok) => (full ? ok(f[k]) : f[k] === undefined || ok(f[k]))
  const ok =
    isObj(f) &&
    Object.keys(f).every((k) => Object.hasOwn(DEFAULT_CONFIG, k)) &&
    ['ack', 'partial', 'fix'].every((k) => has(k, (x) => typeof x === 'boolean')) &&
    ['workSteps', 'taskSteps'].every((k) => has(k, (x) => Array.isArray(x) && x.every(stepOk))) &&
    has('days', (x) => sameKeys(x, DEFAULT_CONFIG.days) && Object.values(x).every((n) => Number.isFinite(n))) &&
    has('uploads', (x) => sameKeys(x, DEFAULT_CONFIG.uploads) && texts(x.types) && x.types.every((g) => Object.hasOwn(FILE_GROUPS, g)) && Number.isFinite(x.max))
  return ok ? null : 'Cấu hình chung không hợp lệ'
}

// Lý do chưa lưu được cấu hình f, hoặc null
export function configBlock(state, f) {
  if (configShape(f, true)) return configShape(f, true)
  if (!Object.values(f.days).every((n) => Number.isInteger(n) && n >= 1 && n <= 365)) return 'Số ngày phải là số nguyên từ 1 đến 365'
  if (f.days.escLeader <= f.days.escAdmin) return 'Số ngày báo lãnh đạo phải lớn hơn số ngày báo Phòng QLCL'
  if (!f.uploads.types.length) return 'Tệp tải lên: cần chọn ít nhất một loại tệp'
  if (!Number.isInteger(f.uploads.max) || f.uploads.max < 1 || f.uploads.max > MAX_UPLOAD) return `Tệp tải lên: dung lượng phải là số nguyên từ 1 đến ${MAX_UPLOAD} MB`
  for (const [part, steps] of [['Duyệt minh chứng', f.workSteps], ['Nghiệm thu công việc', f.taskSteps]]) {
    if (steps.length > 5) return `${part}: tối đa 5 bước`
    for (const [i, s] of steps.entries()) {
      if (!s.name.trim() || s.name.length > 100) return `${part}: bước ${i + 1} cần có tên, tối đa 100 ký tự`
      if (!state.people.some((p) => s.roles.includes(p.role) || s.people.includes(p.id))) return `Bước "${s.name}" chưa có người duyệt`
      if (!s.people.every((id) => state.people.some((p) => p.id === id && UNIT_STAFF.includes(p.role)))) return `Bước "${s.name}" có người duyệt đã bị xóa hoặc không còn là tổ trưởng, nhân viên`
    }
    if (new Set(steps.map((s) => s.id)).size !== steps.length) return 'Bước duyệt bị trùng mã'
  }
  return null
}
