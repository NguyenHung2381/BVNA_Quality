// Dữ liệu ban đầu; máy chủ (server/) cũng dùng khi tạo cơ sở dữ liệu mới nên không import React ở đây
import { DEFAULT_MILESTONES, LEADERS, UNITS } from '../data/catalog.js'

const NO_HEAD = new Set(['BGD', 'HDKHKT', 'DANGUY', 'CONGDOAN', 'THANHTRA'])

export function initialState() {
  const people = [
    ...LEADERS.map((l) => ({ id: l.id, name: l.name, title: l.title, unitId: 'BGD', role: 'leader' })),
    ...UNITS.filter((u) => !NO_HEAD.has(u.id)).map((u) => ({
      id: `head-${u.id}`,
      name: `Trưởng ${u.name.replace(/^(Phòng|Khoa|Tổ|Trung tâm|Đơn vị) /, '').trim()}`,
      title: 'Trưởng đơn vị',
      unitId: u.id,
      role: u.id === 'QLCL' ? 'admin' : 'manager',
      placeholder: true,
    })),
  ]
  // đợt đầu: xác định phạm vi, giao trách nhiệm khoa/phòng; xong mới mở kỳ tự đánh giá nền
  const assign = { id: 'r-phanloai', kind: 'assign', name: 'Phân loại, giao trách nhiệm', start: '2026-12-01', date: '2026-12-31', scope: 'Toàn viện', status: 'open' }
  const round = { id: 'r-nen', name: 'Tự đánh giá nền', start: '2027-01-15', date: '2027-02-28', target: 3, scope: 'Toàn viện', status: 'draft' }
  return {
    version: 1,
    currentUserId: 'head-QLCL',
    people,
    units: UNITS.map((u) => ({ ...u })),
    overrides: {},
    resp: {},
    work: {},
    support: [],
    rounds: [assign, round],
    activeRoundId: assign.id,
    assessments: { [assign.id]: {}, [round.id]: {} },
    tasks: [],
    documents: [],
    dossiers: {},
    reminders: {},
    unitChecks: {},
    coop: {},
    settings: {},
    reports: [],
    metrics: [],
    milestones: DEFAULT_MILESTONES.map((m) => ({ ...m, status: 'todo', note: '' })),
    activity: [],
  }
}
