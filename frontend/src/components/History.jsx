import { useState } from 'react'
import { useStore, actorName, PERMS, ROLES } from '../store'
import { call } from '../lib/sync'
import { GRADE } from '../lib/coop'
import { DOSSIER } from '../lib/dossier'
import { needText } from '../lib/flow'
import { proofTitle } from '../lib/report'
import { ACK } from '../lib/resp'
import { METHODS, RESULTS, TASK_PRIORITY, TASK_STATUS, fmtDate, fmtDateTime } from '../lib/rules'
import { SUPPORT, WORK } from '../lib/work'
import { DOC_STATUS } from '../pages/Documents'
import { Empty } from './ui'

const KIND = {
  people: 'Nhân sự', units: 'Đơn vị', rounds: 'Kỳ đánh giá', milestones: 'Mốc kế hoạch', tasks: 'Công việc', support: 'Hỗ trợ', documents: 'Văn bản', overrides: 'Phân công tiêu chuẩn',
  resp: 'Phân công', work: 'Tiến độ', metrics: 'Số liệu', reports: 'Báo cáo', dossiers: 'Hồ sơ', assessments: 'Tiêu chí', reminders: 'Nhắc việc', unitChecks: 'Khoa tự đánh giá', coop: 'Phần khoa hỗ trợ', settings: 'Cấu hình chung',
}
const FIELD = {
  flow: 'Quy trình xét duyệt', step: 'Bước xét duyệt', result: 'Kết quả', method: 'Phương pháp', evidence: 'Căn cứ', gap: 'Khoảng trống', solution: 'Giải pháp', freq: 'Tần suất', impact: 'Hậu quả', ownerId: 'Phụ trách', due: 'Thời hạn', docIds: 'Minh chứng kèm theo',
  sampleOk: 'Mẫu đạt', sampleTotal: 'Mẫu đã kiểm', sampleScope: 'Phạm vi lấy mẫu', na: 'Không áp dụng', lead: 'Chủ trì', coop: 'Phối hợp', leader: 'Lãnh đạo', priority: 'Ưu tiên', scopes: 'Phạm vi áp dụng theo kỳ', off: 'Tiêu chí không áp dụng theo kỳ', crits: 'Tiêu chí sửa, bổ sung', text: 'Nội dung', level: 'Mức', skip: 'Kỳ không tính', scope: 'Phạm vi',
  focal: 'Đầu mối', network: 'Mạng lưới QLCL', sent: 'Gửi phân công', proof: 'Minh chứng cần có', direct: 'Trưởng khoa trực tiếp làm', support: 'Hỗ trợ', ack: 'Xác nhận', supportAck: 'Khoa hỗ trợ xác nhận', note: 'Ghi chú', status: 'Trạng thái', title: 'Tên', name: 'Tên', code: 'Mã', assigneeId: 'Người thực hiện', unitId: 'Đơn vị', role: 'Vai trò', capa: 'Cải tiến', number: 'Số hiệu',
  issuedAt: 'Ngày ban hành', reviewAt: 'Hạn rà soát', reviewerId: 'Thẩm định viên', reviewDue: 'Hạn thẩm định', submittedBy: 'Người gửi', submittedAt: 'Ngày gửi', version: 'Phiên bản', fixes: 'Quyết định khắc phục', parts: 'Tiêu chí đã gửi trước', date: 'Hạn', start: 'Bắt đầu', target: 'Mức', pass: 'Đạt tối thiểu theo mức (%)', fail: 'Không đạt tối đa theo mức (%)', basis: 'Căn cứ', value: 'Giá trị', source: 'Nguồn', by: 'Người ghi', at: 'Thời điểm', applicable: 'Áp dụng', service: 'Dịch vụ', site: 'Cơ sở', file: 'Tệp', fileId: 'Mã tệp', roundId: 'Kỳ', rev: 'Phiên bản', link: 'Đường dẫn', standards: 'Tiêu chuẩn', sessions: 'Buổi tập huấn', people: 'Người dự', place: 'Địa điểm', milestone: 'Mốc lộ trình', criteria: 'Tiêu chí', items: 'Tiêu chí', cause: 'Nguyên nhân', immediate: 'Biện pháp tức thời', indicator: 'Chỉ số', effects: 'Kết quả đo', residual: 'Nguy cơ còn lại',
  votes: 'Ý kiến ở bước xét duyệt', ok: 'Đồng ý', rules: 'Quy tắc làm chung', decided: 'Phòng QLCL quyết định kết quả', agree: 'Xác nhận kết quả', report: 'Báo cáo', work: 'Việc đã làm', issues: 'Khó khăn, đề xuất', finishedAt: 'Ngày hoàn thành thực tế', proofs: 'Minh chứng', doneAt: 'Ngày nộp',
  phone: 'Điện thoại', email: 'Email', login: 'Tên đăng nhập', leadId: 'Thuộc tổ của', perms: 'Quyền riêng', placeholder: 'Tên mặc định', type: 'Loại', ...Object.fromEntries(Object.entries(PERMS).map(([k, p]) => [k, p.label])),
  createdBy: 'Người tạo', approvedBy: 'Người duyệt', approvedAt: 'Ngày duyệt', acceptedAt: 'Ngày nhận', confirmed: 'Xác nhận', trackerId: 'Người theo dõi', collaborators: 'Người phối hợp', parentId: 'Nhiệm vụ cấp trên', standardCode: 'Tiêu chuẩn', description: 'Mô tả', checklist: 'Nhiệm vụ cụ thể',
  workSteps: 'Bước duyệt minh chứng trong khoa', taskSteps: 'Bước duyệt công việc trong khoa', passed: 'Bước trong khoa đã qua', instead: 'Duyệt thay', roles: 'Vai trò', partial: 'Gửi trước từng tiêu chí', days: 'Thời hạn, nhắc việc (ngày)', uploads: 'Tệp tải lên', types: 'Loại tệp', max: 'Dung lượng tối đa (MB)',
  fix: 'Khắc phục', escAdmin: 'Báo Phòng QLCL', escLeader: 'Báo lãnh đạo', round: 'Kỳ', review: 'Thẩm định', task: 'Công việc', doc: 'Văn bản',
  goal: 'Kết quả cần có', done: 'Đã xong', blocker: 'Vướng mắc', fromUnit: 'Khoa yêu cầu', toUnit: 'Khoa hỗ trợ', nos: 'Tiêu chí', content: 'Nội dung', reason: 'Lý do', arbitrated: 'Phòng QLCL phân xử', period: 'Kỳ số liệu', measure: 'Đơn vị tính', label: 'Thời gian', owner: 'Đơn vị thực hiện', kind: 'Loại',
}
// Mã lưu trong dữ liệu đổi thành chữ, theo trường; trạng thái tùy loại mục
const STATUS = { tasks: TASK_STATUS, milestones: TASK_STATUS, work: WORK, support: SUPPORT, dossiers: DOSSIER, resp: ACK, documents: DOC_STATUS, rounds: { draft: 'Dự thảo', open: 'Đang mở', closed: 'Đã chốt' } }
const field = (c, k) => (c === 'people' && k === 'title' ? 'Chức danh' : FIELD[k] || k)
const VALUE = { role: ROLES, priority: TASK_PRIORITY, method: METHODS, result: RESULTS }

// Giá trị v của trường k trong mục loại c thành chữ: đổi mã người, đơn vị, kỳ, văn bản sang tên
function show(state, v, k, c) {
  if (v == null || v === '') return 'trống'
  if (typeof v === 'boolean') return v ? 'có' : 'không'
  if (Array.isArray(v)) return v.map((x) => show(state, x, k, c)).join('; ') || 'trống'
  if (typeof v === 'object') return Object.entries(v).filter(([k, x]) => k !== 'id' && x != null && x !== '').map(([k, x]) => `${FIELD[k] || show(state, k)}: ${show(state, k === 'report' ? { work: x.work, result: x.result, issues: x.issues, finishedAt: x.finishedAt, proofs: x.proofs?.map((p) => proofTitle(p, state.documents)) } : x, k, c)}`).join(', ')
  const s = String(v)
  if (/^\d{4}-\d\d-\d\dT/.test(s)) return fmtDateTime(s)
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return fmtDate(s)
  const named = [state.people, state.units, state.rounds, state.documents, state.milestones, state.tasks, state.metrics].map((l) => l.find((x) => x.id === s)).find(Boolean)
  const text = (k === 'status' ? STATUS[c] : VALUE[k])?.[s]
  return named ? named.name || named.title : text?.label || text || s
}

// Sơ đồ quy trình thành chữ: mỗi bước ghi người góp ý, người duyệt, việc phải kiểm, hướng dẫn và các lối ra
const flowText = (f) =>
  f?.steps.map((s) => {
    const names = (ids) => f.actors.filter((a) => ids?.includes(a.id)).map((a) => a.name).join(', ')
    const parts = [
      s.doers?.length && `ý kiến của ${names(s.doers)}, cần ${needText(s)}`,
      names(s.actors),
      s.checks?.length && `phải kiểm: ${s.checks.map((c) => c.text).join(', ')}`,
      s.guide && `hướng dẫn: ${s.guide}`,
      ...f.links.filter((l) => l.from === s.id).map((l) => `${l.label} → ${f.steps.find((x) => x.id === l.to).name}`),
    ]
    return `${s.name} (${parts.filter(Boolean).join('; ')})`
  })

// Quy tắc làm chung của kỳ thành chữ, tiêu chuẩn có quy tắc riêng ghi kèm mã
const ruleText = (r) => r && [r, ...Object.entries(r.std || {}).map(([code, x]) => ({ ...x, code }))].map((x) => [x.code, { done: 'khoa hỗ trợ phải nộp phần của mình', none: 'không bắt buộc khoa hỗ trợ nộp' }[x.support], GRADE[x.grade]].filter(Boolean).join(', ')).filter(Boolean)
const AS_TEXT = { flow: flowText, rules: ruleText }

// "r-nen/2.1.3#4" → "2.1.3.4"; phần của từng khoa kèm tên khoa
const idText = (state, c, id) => {
  const p = id.split('/')
  return `${show(state, p.at(-1)).replace('#', '.').replace('@', ' Mức ')}${['coop', 'unitChecks'].includes(c) ? `, ${show(state, p[1])}` : ''}`
}
// Việc máy chủ thấy đã đổi, thành chữ
export const factText = (state, a) =>
  (a.facts || [])
    .map((x) => {
      if (x.more) return `và ${x.more} mục khác`
      const name = `${KIND[x.c] || x.c} ${x.n ? `"${x.n}"` : idText(state, x.c, x.id)}`
      if (x.op) return `${x.op === 'add' ? 'thêm' : 'xóa'} ${name}`
      const what = [x.s && x.s.map((v) => show(state, v, 'status', x.c)).join(' → '), x.k?.length && `đổi ${x.k.map((k) => field(x.c, k)).join(', ')}`].filter(Boolean)
      return `${name}: ${what.join('; ') || 'chỉ đổi tiến độ, trao đổi, lịch sử hoặc báo cáo'}`
    })
    .join('. ')

// Một dòng nhật ký, mở ra để đối chiếu từng trường trước và sau
function HistoryRow({ a }) {
  const { state } = useStore()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const toggle = () => {
    setOpen(!open)
    if (open || rows) return
    setError('')
    call('GET', `/activity/${a.id}`)
      .then((r) => r.json())
      .then(setRows)
      .catch((e) => setError(e.message))
  }
  return (
    <>
      <tr>
        <td className="nowrap muted small">{fmtDateTime(a.at)}</td>
        <td className="nowrap">{actorName(state, a)}</td>
        <td>
          {a.link ? <a href={a.link}>{a.text}</a> : a.text}
          {a.facts?.length > 0 && <div className="muted small">Hệ thống ghi nhận: {factText(state, a)}</div>}
        </td>
        <td className="nowrap">
          <button type="button" className="link-btn small" aria-expanded={open} onClick={toggle}>
            {open ? 'Thu gọn' : 'Đối chiếu'}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4} className="small">
            {error || (!rows && 'Đang tải…')}
            {rows?.length === 0 && 'Thao tác này không lưu nội dung trước và sau.'}
            {rows?.map((r) => (
              <div key={r.c + r.id}>
                <b>
                  {KIND[r.c] || r.c} {show(state, r.id.split('/').at(-1))}
                  {r.c === 'coop' && `, ${show(state, r.id.split('/')[1])}`}
                </b>
                {!Object.keys(r.f).length && ': chỉ đổi tiến độ, trao đổi, lịch sử hoặc báo cáo'}
                <ul>
                  {Object.entries(r.f).filter(([k]) => k !== 'id').map(([k, [before, after]]) => (
                    <li key={k}>
                      {field(r.c, k)}: <del>{show(state, AS_TEXT[k] ? AS_TEXT[k](before) : before, k, r.c)}</del> → <ins>{show(state, AS_TEXT[k] ? AS_TEXT[k](after) : after, k, r.c)}</ins>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  )
}

export const HistoryTable = ({ rows, empty = 'Chưa có thay đổi' }) => rows.length === 0 ? <Empty title={empty} /> : (
  <table className="table compact stack">
    <tbody>
      {rows.map((a) => (
        <HistoryRow key={a.id} a={a} />
      ))}
    </tbody>
  </table>
)
