// Dữ liệu minh họa để xem thử các chức năng. Có thể xóa trong mục Hệ thống.
import { STANDARDS, DEFAULT_ASSIGN, critKey } from '../data/catalog'
import { applyDossier, failedOf, returnWork } from './dossier'
import { rollup } from './taskflow'

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const DEMO_STAFF = [
  ['Lê Thu Hà', 'QLCL', 'Chuyên viên QLCL'],
  ['Trần Minh Đức', 'QLCL', 'Chuyên viên QLCL'],
  ['Nguyễn Thị Lan', 'DIEUDUONG', 'Điều dưỡng – Mạng lưới QLCL'],
  ['Phan Văn Hùng', 'KHTH', 'Chuyên viên KHTH'],
  ['Hồ Thị Mai', 'KSNK', 'Điều dưỡng KSNK'],
  ['Võ Quốc Bảo', 'DUOC', 'Dược sĩ lâm sàng'],
  ['Đặng Thị Hoa', 'KKB', 'Điều dưỡng trưởng KKB'],
  ['Bùi Anh Tuấn', 'CNTT', 'Kỹ sư CNTT'],
  ['Cao Thị Ngọc', 'CAPCUU', 'Bác sĩ – Mạng lưới QLCL'],
  ['Thái Văn Long', 'HCQT', 'Cán sự HCQT'],
]

const TASK_TEMPLATES = [
  ['1.1.1', 'Lắp biển chỉ dẫn đến khoa Cấp cứu từ tất cả các cổng', [7], 'doing'],
  ['1.1.3', 'Công khai cam kết thời gian chờ từng phân đoạn tại KKB', [8], 'todo'],
  ['1.4.5', 'Ban hành quy trình tiếp nhận – xử lý ý kiến phản hồi người bệnh', [3, 4], 'review'],
  ['2.1.1', 'Ban hành quy định xác định người bệnh bằng ≥ 2 thông số', [1], 'done'],
  ['2.1.1', 'Giám sát tuân thủ đeo vòng định danh tại 10 khoa lâm sàng', [5, 6], 'doing'],
  ['2.1.2', 'Chuẩn hóa mẫu bàn giao SBAR giữa các ca trực', [2, 3], 'doing'],
  ['2.1.3', 'Cập nhật danh mục giá trị báo động xét nghiệm, CĐHA', [1], 'done'],
  ['2.1.4', 'Rà soát danh mục thuốc cảnh báo cao, LASA năm 2027', [1, 2], 'review'],
  ['2.1.5', 'Rà soát vị trí nguy cơ trượt ngã toàn viện', [1], 'todo'],
  ['2.1.7', 'Triển khai bảng kiểm an toàn phẫu thuật tại 100% phòng mổ', [4, 5], 'doing'],
  ['2.4.7', 'Thành lập nhóm quản lý sử dụng kháng sinh (AMS)', [1], 'done'],
  ['3.2.3', 'Bổ sung dung dịch sát khuẩn tay tại các buồng bệnh', [2], 'doing'],
  ['3.2.4', 'Giám sát NKBV vết mổ quý I/2027', [3], 'todo'],
  ['3.3.3', 'Đào tạo nhân viên được phép thực hiện truyền máu', [4], 'todo'],
  ['4.3.1', 'Lập hồ sơ năng lực người hành nghề – khối Ngoại', [1, 2], 'doing'],
  ['5.1.1', 'Giám sát chất lượng HSBA tháng 01/2027', [6], 'todo'],
  ['5.2.1', 'Đánh giá rủi ro an toàn dữ liệu HIS năm 2027', [5], 'todo'],
  ['6.1.1', 'Kiện toàn Mạng lưới QLCL – mỗi khoa/phòng ≥ 1 người', [2], 'done'],
  ['6.2.1', 'Triển khai báo cáo sự cố y khoa trực tuyến tại 100% khoa', [1, 2], 'doing'],
  ['6.3.1', 'Xây dựng bộ chỉ số chất lượng bệnh viện năm 2027', [1], 'review'],
  ['7.1.3', 'Diễn tập PCCC năm 2027', [3], 'todo'],
  ['7.1.6', 'Xây dựng kế hoạch ứng phó thảm họa', [1], 'doing'],
  ['8.3.1', 'Rà soát gói phòng ngừa nhiễm khuẩn thiết bị xâm lấn tại HSTC', [5], 'todo'],
  ['8.6.2', 'Ban hành quy trình đánh giá y khoa – tâm lý người hiến sống', [1, 2], 'review'],
]

const DOCS = [
  ['Quy định xác định chính xác người bệnh', 'Quy định', '125/QĐ-BV', '2026-11-20', 'issued', ['2.1.1']],
  ['Quy trình bàn giao người bệnh giữa các ca (SBAR)', 'Quy trình', '', '', 'review', ['2.1.2']],
  ['Danh mục giá trị báo động cận lâm sàng', 'Danh mục', '98/QĐ-BV', '2026-10-05', 'issued', ['2.1.3']],
  ['Quy trình quản lý thuốc nguy cơ cao', 'Quy trình', '', '', 'draft', ['2.1.4']],
  ['Quy trình phòng ngừa té ngã', 'Quy trình', '77/QĐ-BV', '2025-08-12', 'issued', ['2.1.5']],
  ['Quy định thành lập Mạng lưới QLCL', 'Quyết định', '210/QĐ-BV', '2026-12-01', 'issued', ['6.1.1']],
  ['Quy trình báo cáo sự cố y khoa', 'Quy trình', '45/QĐ-BV', '2024-03-10', 'issued', ['6.2.1']],
  ['Kế hoạch phòng cháy chữa cháy 2027', 'Kế hoạch', '', '', 'draft', ['7.1.3']],
  ['Quy trình vệ sinh tay', 'Quy trình', '33/QĐ-BV', '2025-01-15', 'issued', ['3.2.3']],
  ['Quy định quản lý hồ sơ bệnh án điện tử', 'Quy định', '', '', 'review', ['5.1.1', '5.1.2']],
]

export function buildDemo(base) {
  const r = rng(20261216)
  const s = structuredClone(base)
  const staff = DEMO_STAFF.map(([name, unitId, title], i) => ({ id: `demo-u${i}`, name, unitId, title, role: i ? 'member' : 'admin' })) // Phòng QLCL cần người thứ hai để thẩm định tiêu chuẩn phòng chủ trì
  s.people.push(...staff)
  for (const u of s.units) {
    const p = staff.find((x) => x.unitId === u.id)
    if (p) u.network = [p.id]
  }

  // đợt phân loại (đang mở) và hai kỳ: rà soát ban đầu (đã khóa) và tự đánh giá nền (đang mở)
  s.rounds = [
    base.rounds[0],
    { id: 'r-rasoat', name: 'Rà soát ban đầu 12/2026', start: '2026-12-01', date: '2026-12-10', target: 3, status: 'closed' },
    { id: 'r-nen', name: 'Tự đánh giá nền', start: '2027-01-15', date: '2027-02-28', target: 3, status: 'open' },
  ]
  s.activeRoundId = 'r-nen'
  s.assessments = { 'r-phanloai': {}, 'r-rasoat': {}, 'r-nen': {} }
  const now = new Date().toISOString()
  for (const std of STANDARDS) {
    const lead = DEFAULT_ASSIGN[std.code].lead
    const prio = DEFAULT_ASSIGN[std.code].priority
    const coverage = r()
    for (const c of std.criteria) {
      const k = critKey(std.code, c.no)
      const pDat = c.level === 1 ? (prio === 1 ? 0.86 : 0.8) : c.level === 2 ? 0.6 : 0.3
      const pFail = c.level === 1 ? 0.1 : c.level === 2 ? 0.18 : 0.22
      const assessedNen = coverage < 0.72 && (c.level < 3 || r() < 0.6)
      if (assessedNen) {
        const x = r()
        const res = x < pDat ? 'dat' : x < pDat + pFail ? 'khongdat' : null
        if (!res) continue
        const a = { result: res, updatedAt: now, updatedBy: `head-${lead}` }
        if (res === 'dat') a.evidence = c.level === 1 ? 'Đã có văn bản ban hành, kiểm tra thực tế' : `Lấy mẫu ${8 + Math.floor(r() * 3)}/10 đạt`
        if (res === 'khongdat') {
          a.freq = 1 + Math.floor(r() * r() * 5)
          a.impact = 1 + Math.floor(r() * r() * 5)
          a.gap = 'Chưa có văn bản ban hành chính thức hoặc tỷ lệ tuân thủ dưới 80%'
          a.solution = 'Xây dựng, trình ban hành và giám sát tuân thủ'
          a.sampleTotal = 10
          a.sampleOk = 4 + Math.floor(r() * 4)
        }
        if (res === 'dat') a.method = 'quansat'
        s.assessments['r-nen'][k] = a
      }
      if (coverage < 0.55 && c.level === 1) {
        const x = r()
        s.assessments['r-rasoat'][k] = { result: x < pDat - 0.15 ? 'dat' : 'khongdat', updatedAt: '2026-12-10T08:00:00.000Z' }
      }
    }
  }

  // công việc
  const today = new Date()
  const addDays = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10)
  s.tasks = TASK_TEMPLATES.map(([code, title, crit, status], i) => {
    const lead = DEFAULT_ASSIGN[code].lead
    const candidates = s.people.filter((p) => p.unitId === lead)
    const assignee = candidates[Math.floor(r() * candidates.length)] || staff[i % staff.length]
    const due = addDays(Math.round(-20 + r() * 120))
    return {
      id: `demo-t${i}`,
      title,
      description: '',
      standardCode: code,
      criteria: crit,
      unitId: assignee.unitId,
      assigneeId: assignee.id,
      collaborators: [],
      priority: i % 4 === 0 ? 'high' : 'normal',
      status,
      start: addDays(-30),
      due,
      progress: 0,
      checklist: [
        { id: 'c1', text: 'Dự thảo / chuẩn bị', done: status !== 'todo', by: 'head-QLCL' },
        { id: 'c2', text: 'Lấy ý kiến các đơn vị liên quan', done: status === 'review' || status === 'done', by: 'head-QLCL' },
        { id: 'c3', text: 'Trình ký / nghiệm thu', done: status === 'done', by: 'head-QLCL' },
      ],
      comments: [],
      createdBy: 'head-QLCL',
      createdAt: now,
      updatedAt: now,
    }
  })

  s.documents = DOCS.map(([title, type, number, issuedAt, status, stds], i) => ({
    id: `demo-d${i}`,
    title,
    type,
    number,
    issuedAt,
    status,
    standards: stds,
    unitId: DEFAULT_ASSIGN[stds[0]].lead,
    reviewAt: issuedAt ? `${Number(issuedAt.slice(0, 4)) + 2}${issuedAt.slice(4)}` : '',
    link: '',
    note: '',
    createdAt: now,
  }))

  // Giai đoạn 1–2: xác nhận chủ trì, đầu mối theo mức, tiến độ, yêu cầu hỗ trợ
  s.resp = {}
  s.work = {}
  const atISO = (n) => new Date(today.getTime() + n * 86400000).toISOString()
  for (const std of STANDARDS) {
    const lead = DEFAULT_ASSIGN[std.code].lead
    if (!lead) continue
    const accepted = r() < 0.75
    s.resp[std.code] = { sent: { by: 'head-QLCL', at: atISO(accepted ? -12 : -1) }, ...(accepted && { ack: { status: 'accepted', by: `head-${lead}`, at: atISO(-10) } }) }
    const staffOf = s.people.filter((p) => p.unitId === lead && p.id !== 'demo-u0')
    if (!staffOf.length || !accepted) continue
    for (const l of [1, 2, 3]) {
      if (r() > (l === 1 ? 0.8 : 0.45)) continue
      const focal = staffOf[Math.floor(r() * staffOf.length)].id
      s.resp[`${std.code}@${l}`] = { focal }
      for (const c of std.criteria.filter((x) => x.level === l)) {
        const k = critKey(std.code, c.no)
        const x = r()
        const st = x < 0.28 ? 'doing' : x < 0.36 ? 'review' : x < 0.5 ? 'approved' : x < 0.53 ? 'returned' : null
        const w = {}
        if (st) {
          w.status = st
          w.history = [{ at: atISO(-5), by: focal, status: st }]
          if (st !== 'doing') w.evidence = s.assessments['r-nen'][k]?.evidence || 'Đã có văn bản ban hành và biên bản kiểm tra'
          if (st === 'returned') w.note = 'Thiếu biên bản giám sát thực tế'
          if (['review', 'approved'].includes(st)) Object.assign(w, { submittedBy: focal, submittedAt: atISO(-6) })
          if (st === 'approved') Object.assign(w, { approvedBy: `head-${lead}`, approvedAt: atISO(-4), ...(focal === `head-${lead}` && { direct: true }) })
        }
        if ((!st || st === 'doing') && r() < 0.12) w.due = addDays(-Math.round(2 + r() * 25))
        if (st === 'doing' && r() < 0.02) w.blocker = { text: 'Chờ bố trí kinh phí / thiết bị', at: atISO(-4), by: focal }
        if (Object.keys(w).length) s.work[k] = w
      }
    }
  }
  const SUP = [
    ['1.1.1', [16, 17], 'CNTT', 'Khảo sát, đề xuất kiosk và mã QR chỉ dẫn tại sảnh khu khám bệnh', 20, 'accepted'],
    ['1.2.1', [1, 2], 'KHTH', 'Cung cấp số liệu thời gian chờ khám quý IV/2026', 7, 'sent'],
    ['3.2.3', [3], 'DIEUDUONG', 'Cử điều dưỡng giám sát tuân thủ vệ sinh tay 2 tuần', -4, 'accepted'],
    ['5.1.1', [2], 'TCKT', 'Dự trù kinh phí nâng cấp máy chủ HIS', 14, 'rejected'],
    ['2.1.1', [1], 'CTXH', 'Phối hợp khảo sát hài lòng người bệnh nội trú', -12, 'accepted'],
    ['4.1.1', [1, 2], 'QLCL', 'Góp ý dự thảo quy trình', 0, 'done'],
  ]
  s.support = SUP.filter(([code]) => DEFAULT_ASSIGN[code]).map(([code, nos, toUnit, content, dueIn, status], i) => {
    const fromUnit = DEFAULT_ASSIGN[code].lead
    const to = s.people.find((p) => p.unitId === toUnit && p.role === 'member') || s.people.find((p) => p.unitId === toUnit)
    const q = { id: `demo-s${i}`, code, nos, fromUnit, toUnit, content, due: addDays(dueIn), status, createdBy: `head-${fromUnit}`, createdAt: atISO(-8), history: [{ at: atISO(-8), by: `head-${fromUnit}`, status: 'sent' }] }
    if (status === 'accepted' || status === 'done') Object.assign(q, { assigneeId: to?.id, acceptedAt: atISO(-6) })
    if (status === 'done') Object.assign(q, { result: 'Đã gửi góp ý bằng văn bản', doneAt: atISO(-1) })
    if (status === 'rejected') Object.assign(q, { reason: 'Chưa có trong dự toán năm 2027', arbitrated: false })
    return q
  })

  // Giám đốc giao nhiệm vụ cho trưởng khoa; khoa KSNK đã phân công, khoa Khám bệnh chưa
  s.people.push(
    { id: 'demo-tl0', name: 'Nguyễn Văn Sơn', unitId: 'KSNK', title: 'Tổ trưởng tổ giám sát', role: 'teamlead' },
    { id: 'demo-tl1', name: 'Trần Thị Hạnh', unitId: 'KSNK', title: 'Điều dưỡng', role: 'member' },
    { id: 'demo-tl3', name: 'Phạm Thị Yến', unitId: 'KSNK', title: 'Điều dưỡng giám sát', role: 'member', leadId: 'demo-tl0' },
    { id: 'demo-tl4', name: 'Hoàng Văn Nam', unitId: 'KSNK', title: 'Kỹ thuật viên', role: 'member', leadId: 'demo-tl0' },
    { id: 'demo-tl2', name: 'Lê Văn Dũng', unitId: 'KKB', title: 'Tổ trưởng tổ tiếp đón', role: 'teamlead' },
  )
  const flowTask = (id, title, assigneeId, unitId, due, extra) => ({
    id, title, assigneeId, unitId, due: addDays(due), description: '', standardCode: '', criteria: [], collaborators: [], priority: 'normal', status: 'todo',
    start: addDays(-10), progress: 0, checklist: [], comments: [], createdBy: 'u-gd', createdAt: now, updatedAt: now, ...extra,
  })
  // nhiệm vụ cụ thể người giao ghi cho người làm: [nội dung, mục tiêu, hạn, đã xong]
  const steps = (id, by, list) => list.map(([text, goal, due, done], i) => ({ id: `${id}-c${i}`, text, goal, due: due == null ? '' : addDays(due), done: !!done, by }))
  const kid = { parentId: 'demo-f0', trackerId: 'demo-tl1', standardCode: '3.2.3', createdBy: 'head-KSNK' }
  s.tasks.unshift(
    flowTask('demo-f0', 'Nâng tỷ lệ tuân thủ vệ sinh tay toàn viện lên 80%', 'head-KSNK', 'KSNK', 45, { standardCode: '3.2.3', criteria: [2, 3], trackerId: 'demo-tl1', priority: 'high', status: 'doing' }),
    flowTask('demo-f1', 'Giám sát vệ sinh tay tại 5 khoa lâm sàng', 'demo-tl0', 'KSNK', 20, { ...kid, criteria: [3], status: 'doing' }),
    flowTask('demo-f2', 'Rà soát, bổ sung dung dịch sát khuẩn tại buồng bệnh', 'demo-u4', 'KSNK', -3, { ...kid, criteria: [2], status: 'doing',
      description: 'Mọi buồng bệnh có dung dịch sát khuẩn còn hạn dùng.',
      checklist: steps('demo-f2', 'head-KSNK', [['Kiểm tra số lượng, hạn dùng tại từng buồng', '100% buồng bệnh', -5, true], ['Lập danh sách buồng thiếu, đề nghị cấp bổ sung', 'Có danh sách gửi Khoa Dược', -3], ['Kiểm tra lại sau khi bổ sung', 'Không còn buồng thiếu', 3]]) }),
    flowTask('demo-f3', 'Tổng hợp số liệu tuân thủ tháng trước', 'demo-u4', 'KSNK', 5, { ...kid, criteria: [3], status: 'review',
      checklist: steps('demo-f3', 'head-KSNK', [['Thu phiếu giám sát của các khoa', 'Đủ 5 khoa', -2, true], ['Tính tỷ lệ tuân thủ từng khoa', 'Có bảng số liệu', 3, true]]) }),
    flowTask('demo-f4', 'Giảm thời gian chờ khám bệnh ngoại trú', 'head-KKB', 'KKB', 60, { priority: 'high' }),
  )
  // tổ trưởng chia tiếp việc cho nhân viên trong tổ
  const sub = { ...kid, parentId: 'demo-f1', ownerId: 'demo-tl0', createdBy: 'demo-tl0', criteria: [3] }
  s.tasks.unshift(
    flowTask('demo-f5', 'Giám sát khoa Nội, khoa Ngoại, khoa Nhi', 'demo-tl3', 'KSNK', 12, { ...sub, status: 'doing',
      checklist: steps('demo-f5', 'demo-tl0', [['Giám sát khoa Nội', 'Ít nhất 30 cơ hội', 4, true], ['Giám sát khoa Ngoại', 'Ít nhất 30 cơ hội', 8, true], ['Giám sát khoa Nhi', 'Ít nhất 30 cơ hội', 12]]) }),
    flowTask('demo-f6', 'Giám sát khoa Cấp cứu, khoa Hồi sức', 'demo-tl4', 'KSNK', 15, { ...sub, status: 'doing',
      description: 'Tỷ lệ tuân thủ vệ sinh tay đạt từ 80% ở cả hai khoa.',
      checklist: steps('demo-f6', 'demo-tl0', [['Quan sát vệ sinh tay tại khoa Cấp cứu', 'Ít nhất 30 cơ hội', 5, true], ['Quan sát vệ sinh tay tại khoa Hồi sức', 'Ít nhất 30 cơ hội', 9], ['Tổng hợp số liệu, phản hồi cho hai khoa', 'Có biên bản phản hồi', 14]]) }),
    flowTask('demo-f7', 'Tập huấn lại 5 thời điểm vệ sinh tay', 'demo-tl0', 'KSNK', 30, { ...kid, criteria: [3] }),
  )
  rollup(s.tasks, 'demo-f1')

  // hồ sơ ở các bước khác nhau; điền đủ kết quả cho những tiêu chuẩn này
  s.dossiers = {}
  const FLOW = {
    '2.1.3': ['submit', 'start', 'accept', 'fix', 'approve'],
    '6.1.1': ['submit', 'start', 'accept'],
    '2.1.2': ['submit', 'start', 'return'],
    '2.1.5': ['submit', 'start'],
    '3.2.3': ['submit'],
  }
  for (const [code, flow] of Object.entries(FLOW)) {
    const std = STANDARDS.find((x) => x.code === code)
    const head = `head-${DEFAULT_ASSIGN[code].lead}`
    s.resp[code].ack ||= { status: 'accepted', by: head, at: atISO(-10) }
    for (const c of std.criteria) {
      const k = critKey(code, c.no)
      const a = s.assessments['r-nen'][k]
      if (a?.result !== 'khongdat') s.assessments['r-nen'][k] = { result: 'dat', method: 'quansat', evidence: 'Đã quan sát tại các khoa lâm sàng, có biên bản', updatedAt: now, updatedBy: head }
    }
    const fixes = Object.fromEntries(failedOf(s, code, 'r-nen').map((no) => [no, true]))
    flow.filter((k) => k !== 'fix' || Object.keys(fixes).length).forEach((action, i) => {
      const by = { submit: head, fix: 'u-gd', approve: 'u-gd' }[action] || (head === 'head-QLCL' ? 'demo-u0' : 'head-QLCL')
      const payload = { return: { issues: [{ no: 2, reason: 'Bổ sung biên bản giám sát của quý gần nhất' }] }, fix: { fixes }, approve: { note: 'Đồng ý kết quả thẩm định' } }[action]
      s.dossiers[`r-nen/${code}`] = applyDossier(s, { id: by }, code, action, payload, atISO(i - flow.length), 'r-nen')
      if (action === 'return') Object.assign(s.work, returnWork(s, { id: by }, code, payload.issues, atISO(i - flow.length)))
    })
  }
  // hành động cải tiến: một việc chờ xác nhận hiệu quả, một việc đang làm
  for (const [title, extra] of [
    ['Giám sát tuân thủ đeo vòng định danh', { cause: 'Người bệnh chuyển khoa ngoài giờ không được đeo lại vòng', immediate: 'Nhắc điều dưỡng trưởng kiểm tra mỗi đầu ca' }],
    ['Ban hành quy định xác định người bệnh', { cause: 'Quy định cũ chưa nêu hai thông số nhận diện', immediate: 'Thông báo tạm thời toàn viện' }],
  ]) {
    const t = s.tasks.find((x) => x.title.startsWith(title))
    t.capa = { ...extra, indicator: 'Tỷ lệ người bệnh được xác định đúng bằng hai thông số', target: 'Từ 95%' }
  }
  s.metrics = [
    { id: 'demo-n0', name: 'Tỷ lệ tuân thủ vệ sinh tay', value: '78,5', measure: '%', source: 'Báo cáo của đơn vị', unitId: 'KSNK', period: '2027-01', roundId: 'r-nen', note: 'Giám sát tại 5 khoa', createdBy: 'head-KSNK', createdAt: now, confirmed: { by: 'head-KSNK', at: now } },
    { id: 'demo-n1', name: 'Thời gian chờ khám trung bình', value: '45', measure: 'phút', source: 'HIS', unitId: 'KKB', period: '2026-10', roundId: 'r-nen', note: '', createdBy: 'head-KKB', createdAt: now },
  ]

  s.milestones = s.milestones.map((m) => (m.id === 'm1' ? { ...m, status: 'doing' } : m))
  s.activity = [{ id: 'demo-a0', at: now, userId: 'head-QLCL', text: 'Nạp dữ liệu minh họa' }]
  return s
}
