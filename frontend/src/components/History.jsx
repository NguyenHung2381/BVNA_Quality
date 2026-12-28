import { useState } from 'react'
import { useStore, personName } from '../store'
import { call } from '../lib/sync'
import { fmtDate, fmtDateTime } from '../lib/rules'

const KIND = {
  people: 'Nhân sự', units: 'Đơn vị', rounds: 'Kỳ đánh giá', milestones: 'Mốc kế hoạch', tasks: 'Công việc', support: 'Hỗ trợ', documents: 'Văn bản', overrides: 'Phân công tiêu chuẩn',
  resp: 'Phân công', work: 'Tiến độ', metrics: 'Số liệu', reports: 'Báo cáo', dossiers: 'Hồ sơ', assessments: 'Tiêu chí', reminders: 'Nhắc việc', unitChecks: 'Khoa tự đánh giá',
}
const FIELD = {
  result: 'Kết quả', method: 'Phương pháp', evidence: 'Căn cứ', gap: 'Khoảng trống', solution: 'Giải pháp', freq: 'Tần suất', impact: 'Hậu quả', ownerId: 'Phụ trách', due: 'Thời hạn', docIds: 'Minh chứng kèm theo',
  sampleOk: 'Mẫu đạt', sampleTotal: 'Mẫu đã kiểm', sampleScope: 'Phạm vi lấy mẫu', na: 'Không áp dụng', lead: 'Chủ trì', coop: 'Phối hợp', leader: 'Lãnh đạo', priority: 'Ưu tiên', scopes: 'Phạm vi áp dụng theo kỳ', off: 'Tiêu chí không áp dụng theo kỳ', crits: 'Tiêu chí sửa, bổ sung', text: 'Nội dung', level: 'Mức', skip: 'Kỳ không tính', scope: 'Phạm vi',
  focal: 'Đầu mối', network: 'Mạng lưới QLCL', sent: 'Gửi phân công', proof: 'Minh chứng cần có', direct: 'Trưởng khoa trực tiếp làm', support: 'Hỗ trợ', ack: 'Xác nhận', supportAck: 'Khoa hỗ trợ xác nhận', note: 'Ghi chú', status: 'Trạng thái', title: 'Tên', name: 'Tên', code: 'Mã', assigneeId: 'Người thực hiện', unitId: 'Đơn vị', role: 'Vai trò', capa: 'Cải tiến', number: 'Số hiệu',
  issuedAt: 'Ngày ban hành', reviewAt: 'Hạn rà soát', reviewerId: 'Thẩm định viên', reviewDue: 'Hạn thẩm định', submittedBy: 'Người gửi', submittedAt: 'Ngày gửi', version: 'Phiên bản', fixes: 'Quyết định khắc phục', parts: 'Tiêu chí đã gửi trước', date: 'Hạn', start: 'Bắt đầu', target: 'Mức', pass: 'Đạt tối thiểu theo mức (%)', fail: 'Không đạt tối đa theo mức (%)', basis: 'Căn cứ', value: 'Giá trị', source: 'Nguồn', by: 'Người ghi', at: 'Thời điểm', applicable: 'Áp dụng', service: 'Dịch vụ', site: 'Cơ sở', file: 'Tệp', fileId: 'Mã tệp', roundId: 'Kỳ', rev: 'Phiên bản', link: 'Đường dẫn', standards: 'Tiêu chuẩn', sessions: 'Buổi tập huấn', people: 'Người dự', place: 'Địa điểm', milestone: 'Mốc lộ trình', criteria: 'Tiêu chí', items: 'Tiêu chí', cause: 'Nguyên nhân', immediate: 'Biện pháp tức thời', indicator: 'Chỉ số', effects: 'Kết quả đo', residual: 'Nguy cơ còn lại',
}

// Giá trị một trường thành chữ: đổi mã người, đơn vị, kỳ, văn bản sang tên
function show(state, v) {
  if (v == null || v === '') return 'trống'
  if (typeof v === 'boolean') return v ? 'có' : 'không'
  if (Array.isArray(v)) return v.map((x) => show(state, x)).join('; ') || 'trống'
  if (typeof v === 'object') return Object.entries(v).filter(([, x]) => x != null && x !== '').map(([k, x]) => `${FIELD[k] || state.rounds.find((r) => r.id === k)?.name || k}: ${show(state, x)}`).join(', ')
  const s = String(v)
  if (/^\d{4}-\d\d-\d\dT/.test(s)) return fmtDateTime(s)
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return fmtDate(s)
  const named = [state.people, state.units, state.rounds, state.documents, state.milestones].map((l) => l.find((x) => x.id === s)).find(Boolean)
  return named ? named.name || named.title : s
}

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
        <td className="nowrap">{personName(state, a.userId)}</td>
        <td>{a.link ? <a href={a.link}>{a.text}</a> : a.text}</td>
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
                </b>
                <ul>
                  {Object.entries(r.f).map(([k, [before, after]]) => (
                    <li key={k}>
                      {FIELD[k] || k}: <del>{show(state, before)}</del> → <ins>{show(state, after)}</ins>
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

export const HistoryTable = ({ rows }) => (
  <table className="table compact stack">
    <tbody>
      {rows.map((a) => (
        <HistoryRow key={a.id} a={a} />
      ))}
    </tbody>
  </table>
)
