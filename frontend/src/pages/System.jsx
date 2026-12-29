import { useRef, useState, useMemo } from 'react'
import { Download, Upload, Database, Eraser, BookOpen } from 'lucide-react'
import { useStore, useMe, canManageAll, personName, ROLES } from '../store'
import { downloadJSON, readJSONFile, downloadExcel } from '../lib/export'
import { RISK, SAMPLE_MIN, fmtDateTime } from '../lib/rules'
import { fold } from '../data/catalog'
import { clearFiles, exportFiles, hasOldData, oldBackup } from '../lib/files'
import { DOSSIER } from '../lib/dossier'
import { flowOf } from '../lib/flow'
import { HistoryTable } from '../components/History'
import Rounds from '../components/Rounds'
import { Table } from '../components/DataTable'
import { ask, say, Tabs, SearchBox, PageHead, RiskMatrix, FileInput } from '../components/ui'

const FLOW = [
  ['1. Phân công', 'Phòng QLCL mở kỳ, chốt phạm vi, giao tiêu chuẩn. Khoa xác nhận và cử đầu mối từng tiêu chí.'],
  ['2. Thực hiện', 'Khoa chia việc. Người làm nộp kết quả, minh chứng.'],
  ['3. Tự đánh giá', 'Trưởng khoa xem minh chứng rồi chấm từng tiêu chí, chấm xong là duyệt. Chưa đủ thì trả lại đầu mối.'],
  ['4. Thẩm định, phê duyệt', 'Khoa gửi hồ sơ tiêu chuẩn. Hồ sơ đi qua các bước ở bảng bên; bước cuối quyết định tiêu chí cần khắc phục rồi phê duyệt.'],
  ['5. Khắc phục', 'Khắc phục tiêu chí đã có quyết định, xác nhận hiệu quả.'],
]
const STEPS = [
  ['draft', 'Chưa có kết quả nào.'],
  ['doing', 'Đầu mối nộp minh chứng, trưởng đơn vị chấm kết quả, nguy cơ.'],
  ['partial', 'Trưởng đơn vị gửi trước những tiêu chí đã đủ kết quả và căn cứ. Chỉ khóa tiêu chí đã gửi, phần còn lại vẫn làm tiếp. Thẩm định viên xem và trả lại được từng tiêu chí.'],
  ['submitted', 'Trưởng đơn vị chủ trì gửi khi mọi tiêu chí phải đánh giá đã có kết quả và căn cứ, không còn tiêu chí chờ trưởng khoa chấm, duyệt hoặc bị trả. Kết quả bị khóa.'],
  ['reviewing', 'Thẩm định viên đối chiếu từng tiêu chí.'],
  ['returned', 'Trả kèm mã tiêu chí và lý do, tiêu chí đó quay về đầu mối. Đơn vị sửa rồi gửi lại thành phiên bản mới.'],
  ['pending', ''], // ghi theo cấu hình quy trình
  ['approved', 'Người duyệt bước cuối ghi quyết định. Hồ sơ được tính vào kết quả kỳ.'],
  ['closed', 'Kỳ đã chốt. Mở lại phải ghi lý do, quyết định.'],
]
const DUTIES = [
  ['Duy trì đơn vị, nhân sự, tài khoản', 'Quản trị hệ thống; Phòng QLCL khi cần'],
  ['Lập, mở, chốt kỳ đánh giá, chọn mức và tỷ lệ cần đạt; phân công, tổng hợp', 'Phòng QLCL'],
  ['Ghi ý kiến chỉ đạo', 'Ban Chỉ đạo / Ban Giám đốc'],
  ['Tự đánh giá, gửi hồ sơ', 'Đầu mối nộp minh chứng; trưởng đơn vị chủ trì chấm và gửi'],
  ['Xác định tiêu chuẩn, tiêu chí không áp dụng', 'Người có quyền phân công, ghi ở Bộ tiêu chí'],
  ['Thẩm định hồ sơ', 'Phòng QLCL hoặc người được phân công, không phải người chấm hoặc gửi'],
  ['Phân tích nguyên nhân, khắc phục', 'Đơn vị, người được giao việc'],
  ['Xác nhận hiệu quả cải tiến', 'Phòng QLCL, không phải người thực hiện'],
  ['Xác nhận số liệu', 'Trưởng đơn vị cung cấp hoặc Phòng QLCL'],
]

export function RoundsPage() {
  return (
    <div className="page">
      <PageHead title="Kỳ đánh giá" sub={<>Lập, mở, chốt và so sánh các kỳ. Mốc triển khai xem ở <a href="#/roadmap">Lộ trình</a>.</>} />
      <Rounds />
    </div>
  )
}

export function HistoryPage() {
  const { state } = useStore()
  const [logQ, setLogQ] = useState('')
  const log = useMemo(() => {
    const q = fold(logQ)
    return state.activity.filter((a) => !q || fold(`${a.text} ${personName(state, a.userId)}`).includes(q))
  }, [state, logQ])
  return (
    <div className="page">
      <PageHead title="Lịch sử nghiệp vụ" sub="Ai đổi gì, lúc nào, lý do gì. Bấm Đối chiếu để xem nội dung trước và sau." />
      <section className="card tight">
        <div className="filters pad">
          <SearchBox value={logQ} onChange={setLogQ} placeholder="Lọc nhật ký theo người, nội dung, mã tiêu chuẩn…" />
          <button
            className="btn sm"
            onClick={() =>
              downloadExcel('Nhat-ky-thay-doi', { title: 'NHẬT KÝ THAY ĐỔI', header: ['Thời gian', 'Người thực hiện', 'Nội dung'], rows: log.map((a) => [fmtDateTime(a.at), personName(state, a.userId), a.text]) })
            }
          >
            <Download size={14} /> Xuất Excel
          </button>
        </div>
        <HistoryTable rows={log.slice(0, 300)} />
      </section>
    </div>
  )
}

const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(/[: ]/g, '-')

export default function System() {
  const { state, api } = useStore()
  const me = useMe()
  const admin = canManageAll(me)
  const [tab, setTab] = useState('data')
  const file = useRef()
  const flow = flowOf(state)
  const whoOf = (s) => [...s.roles.map((r) => ROLES[r].label), ...s.people.map((id) => personName(state, id))].join(', ')
  const steps = STEPS.filter(([k]) => (flow.review || !['partial', 'submitted', 'reviewing'].includes(k)) && (flow.partial || k !== 'partial'))
  const pending = flow.steps.map((s, i) => `${i + 1}. ${s.name}: ${whoOf(s)}`).join('. ')

  const backup = async () => {
    let files
    try {
      const docFiles = state.documents.flatMap((d) => [d, ...(d.versions || [])].map((v) => v.file).filter(Boolean))
      const sampleFiles = Object.values(state.assessments).flatMap((r) => Object.values(r).flatMap((a) => (a.samples || []).flatMap((s) => s.files || [])))
      const proofs = [...docFiles, ...sampleFiles, ...[...state.tasks, ...Object.values(state.work)].flatMap((x) => (x.report?.proofs || []).filter((p) => p.fileId))]
      files = await exportFiles([...new Map(proofs.map((p) => [p.fileId, { id: p.fileId, name: p.name }])).values()])
    } catch {
      if (!(await ask('Sao lưu thiếu tệp', 'Không đọc được tệp minh chứng. Vẫn sao lưu phần dữ liệu còn lại?', { yes: 'Vẫn sao lưu' }))) return false
    }
    downloadJSON(`TCCS-saoluu-${stamp()}.json`, { ...state, files })
    return true
  }
  const run = (fn) => fn().catch((e) => say(`Không thực hiện được: ${e.message}`))

  return (
    <div className="page">
      <PageHead title="Hệ thống" sub="Sao lưu, khôi phục dữ liệu và hướng dẫn quy tắc chấm." />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['data', 'Sao lưu dữ liệu'],
          ['guide', 'Quy tắc, quy trình'],
        ]}
      />

      {tab === 'data' && (
        <div className="grid-2">
          <section className="card">
            <h3>
              <Database size={18} /> Lưu trữ
            </h3>
            <p className="small">
              Dữ liệu dùng chung, lưu trên máy chủ của bệnh viện. Tệp sao lưu gồm cả minh chứng nên có thể lớn.
            </p>
            <div className="row-gap wrap">
              <button className="btn primary" onClick={backup}>
                <Download size={16} /> Sao lưu ra tệp
              </button>
              {admin && (
                <>
                  <button className="btn" onClick={() => file.current.click()}>
                    <Upload size={16} /> Khôi phục từ tệp
                  </button>
                  <FileInput
                    ref={file}
                    accept="application/json,.json"
                    onFiles={async ([f]) => {
                      try {
                        const data = await readJSONFile(f)
                        if (!data.version || !data.assessments || !data.people) throw new Error('Tệp không đúng định dạng sao lưu của hệ thống')
                        if (!(await ask('Khôi phục', 'Khôi phục sẽ THAY THẾ toàn bộ dữ liệu của mọi người dùng bằng dữ liệu trong tệp. Người không có trong tệp sẽ mất tài khoản. Tiếp tục?', { danger: true }))) return
                        const { files, ...rest } = data
                        await api.replaceAll(rest, files)
                      } catch (err) {
                        say('Không khôi phục được: ' + err.message)
                      }
                    }}
                  />
                </>
              )}
            </div>
            {hasOldData() && (
              <p className="small">
                Trình duyệt này còn dữ liệu của phiên bản cũ, chưa có trên máy chủ.{' '}
                <button className="link-btn" onClick={() => run(async () => downloadJSON(`TCCS-dulieucu-${stamp()}.json`, await oldBackup()))}>
                  Tải dữ liệu cũ về tệp
                </button>{' '}
                rồi quản trị dùng "Khôi phục từ tệp" nếu cần đưa lên.
              </p>
            )}
          </section>
          {admin && !state.rounds.some((r) => r.status === 'closed') && (
            <section className="card">
              <h3>
                <Eraser size={18} /> Xóa dữ liệu chạy thử
              </h3>
              <p className="small">
                Dùng một lần trước khi chạy thật. Xóa kết quả chấm, minh chứng, hồ sơ, công việc, văn bản, số liệu, báo cáo và nhật ký. Giữ nhân sự, tài khoản, đơn vị, phân công, bộ tiêu chí, kỳ đánh giá, lộ trình, cấu hình quy trình. Trình duyệt tải bản sao lưu về trước. Mục này ẩn khi đã có kỳ được chốt.
              </p>
              <button
                className="btn danger"
                onClick={async () =>
                  (await ask('Xóa dữ liệu chạy thử', 'Xóa mọi kết quả chấm, minh chứng, hồ sơ, công việc, văn bản, số liệu, báo cáo và nhật ký của MỌI người dùng? Chỉ lấy lại được từ bản sao lưu.', { danger: true })) &&
                  (await backup()) &&
                  run(() => api.clearTrial().then(clearFiles))
                }
              >
                Sao lưu rồi xóa
              </button>
            </section>
          )}
        </div>
      )}

      {tab === 'guide' && (
        <div className="grid-2">
          <section className="card prose">
            <h3>
              <BookOpen size={18} /> Nguyên tắc chấm điểm tiêu chí (mục 5.2)
            </h3>
            <p>
              <b>Không áp dụng:</b> bệnh viện không cung cấp dịch vụ liên quan hoặc nội dung không thuộc phạm vi hoạt động. Người có quyền phân công ghi ở Bộ tiêu chí kèm căn cứ; tiêu chí đó không hiện ở các trang khác và không tính vào mẫu số.
            </p>
            <p>
              <b>Không đạt:</b> tiêu chí về văn bản chưa có hoặc chưa ban hành chính thức; tiêu chí về tuân thủ có dưới 80% mẫu (hồ sơ, quan sát, phỏng vấn) đáp ứng
              hoặc không có bằng chứng triển khai tại khoa/phòng áp dụng; hoặc có nội dung chưa đáp ứng với nguy cơ Cao – Rất cao.
            </p>
            <p>
              <b>Đạt:</b> văn bản đã ban hành chính thức; tuân thủ từ 80% số mẫu trở lên (kiểm tối thiểu {SAMPLE_MIN} mẫu). Có thực hành nhưng chưa có văn bản thì vẫn không Đạt.
            </p>
            <h3>Xếp mức chất lượng (mục 5.4)</h3>
            <ul>
              <li>
                <b>Tiêu chuẩn:</b> tiêu chí Mức 1 của mỗi tiêu chuẩn ≥ 80% Đạt, Không đạt ≤ 5%.
              </li>
              <li>
                <b>Nâng cao:</b> tiêu chí Mức 1 + 2 của mỗi tiêu chuẩn ≥ 80% Đạt, Không đạt ≤ 5%.
              </li>
              <li>
                <b>Xuất sắc:</b> Mức 1 + 2 đạt 100%; Mức 3 ≥ 80% Đạt, Không đạt ≤ 5%.
              </li>
            </ul>
            <p className="muted small">Đợt có đặt tỷ lệ cần đạt riêng cho mức nào thì mức đó chỉ xét tỷ lệ Đạt theo số đã đặt, thay cho cả hai ngưỡng trên.</p>
            <p className="muted small">Tỷ lệ tính trên số tiêu chí áp dụng (đã loại tiêu chí không áp dụng). Còn tiêu chí chưa đánh giá thì ghi "Chưa đủ dữ liệu". Bệnh viện xếp theo tiêu chuẩn có mức thấp nhất và chỉ công bố khi mọi hồ sơ đã phê duyệt.</p>
          </section>
          <section className="card">
            <h3>Bảng 3 – Ma trận đánh giá nguy cơ</h3>
            <RiskMatrix cell={(_f, _i, k) => RISK[k].label} />
            <p className="muted small">Khi chấm tiêu chí, chọn Tần suất và Hậu quả — hệ thống tự tra ma trận. Nguy cơ Cao/Rất cao thì không ghi Đạt được.</p>
          </section>
          <section className="card">
            <h3>Luồng làm việc</h3>
            <Table className="compact" rows={FLOW} rowKey={([step]) => step} cols={[{ className: 'nowrap', cell: ([step]) => <b>{step}</b> }, { cell: ([, text]) => text }]} />
          </section>
          <section className="card">
            <h3>Các bước của hồ sơ tự đánh giá</h3>
            <Table className="compact" rows={steps} rowKey={([k]) => k} cols={[{ className: 'nowrap', cell: ([k]) => <span className={`badge ${DOSSIER[k].cls}`}>{DOSSIER[k].label}</span> }, { cell: ([k, text]) => (k === 'pending' ? `Qua lần lượt các bước duyệt. ${pending}.` : text) }]} />
            {admin && <p className="small"><a href="#/flow">Cấu hình quy trình</a></p>}
          </section>
          <section className="card">
            <h3>Ai làm bước nào</h3>
            <Table className="compact" rows={[...DUTIES, ...flow.workSteps.map((s) => [`Duyệt minh chứng trong khoa, bước "${s.name}"`, whoOf(s)]), ...flow.taskSteps.map((s) => [`Duyệt công việc trong khoa, bước "${s.name}"`, whoOf(s)]), ...flow.steps.map((s) => [`Duyệt hồ sơ, bước "${s.name}"`, whoOf(s)])]} rowKey={([what]) => what} cols={[{ cell: ([what]) => what }, { cell: ([, who]) => who }]} />
            <p className="muted small">Thẩm quyền này theo tài liệu thiết kế, Ban Chỉ đạo cần xác nhận trong quy chế vận hành.</p>
          </section>
        </div>
      )}
    </div>
  )
}
