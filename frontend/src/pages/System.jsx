import { useRef, useState, useMemo } from 'react'
import { Download, Upload, Database, Eraser, BookOpen } from 'lucide-react'
import { useStore, useMe, canManageAll, actorName, personName, ROLES } from '../store'
import { backupBlob, readBackup } from '../lib/backup'
import { download, downloadJSON, downloadExcel } from '../lib/export'
import { RISK, SAMPLE_MIN, fmtDateTime } from '../lib/rules'
import { fold } from '../data/catalog'
import { clearFiles, exportFiles, hasOldData, oldBackup } from '../lib/files'
import { fmtSize } from '../lib/report'
import { call } from '../lib/sync'
import { DOSSIER } from '../lib/dossier'
import { configOf } from '../lib/config'
import { HistoryTable, factText } from '../components/History'
import Rounds from '../components/Rounds'
import { Pager, Table, usePaging } from '../components/DataTable'
import { ask, say, Tabs, SearchBox, PageHead, RiskMatrix, FileInput } from '../components/ui'

const FLOW = [
  ['1. Tạo đợt, quy trình', 'Phòng QLCL lập kỳ, vẽ quy trình xét duyệt của kỳ rồi mở kỳ. Không vẽ thì hồ sơ đi theo các bước mặc định.'],
  ['2. Phân công', 'Phòng QLCL chốt phạm vi, giao tiêu chuẩn. Khoa xác nhận và cử đầu mối từng tiêu chí.'],
  ['3. Thực hiện', 'Khoa chia việc. Người làm nộp kết quả, minh chứng.'],
  ['4. Tự đánh giá', 'Trưởng khoa xem minh chứng rồi chấm từng tiêu chí, chấm xong là duyệt. Chưa đủ thì trả lại đầu mối.'],
  ['5. Thẩm định, phê duyệt', 'Khoa gửi hồ sơ tiêu chuẩn, gửi trước từng tiêu chí được. Phòng QLCL thẩm định, Ban Giám đốc quyết định tiêu chí cần khắc phục rồi phê duyệt.'],
  ['6. Khắc phục', 'Khắc phục tiêu chí Ban Giám đốc đã quyết định, xác nhận hiệu quả.'],
]
const STEPS = [
  ['draft', 'Chưa có kết quả nào.'],
  ['doing', 'Đầu mối nộp minh chứng, trưởng đơn vị chấm kết quả, nguy cơ.'],
  ['partial', 'Trưởng đơn vị gửi trước những tiêu chí đã đủ kết quả và căn cứ. Chỉ khóa tiêu chí đã gửi, phần còn lại vẫn làm tiếp. Thẩm định viên xem và trả lại được từng tiêu chí.'],
  ['submitted', 'Trưởng đơn vị chủ trì gửi khi mọi tiêu chí phải đánh giá đã có kết quả và căn cứ, không còn tiêu chí chờ trưởng khoa chấm, duyệt hoặc bị trả. Kết quả bị khóa.'],
  ['reviewing', 'Thẩm định viên đối chiếu từng tiêu chí.'],
  ['returned', 'Trả kèm mã tiêu chí và lý do, tiêu chí đó quay về đầu mối. Đơn vị sửa rồi gửi lại thành phiên bản mới.'],
  ['pending', ''], // ghi theo Cấu hình chung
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

const LOG_LIMIT = 1000 // số dòng /api/state gửi kèm (server/app.js)
const fetchLog = async () => (await call('GET', '/activity')).json()

export function HistoryPage() {
  const { state } = useStore()
  const [logQ, setLogQ] = useState('')
  const [older, setOlder] = useState(null) // cả nhật ký, tải khi người dùng bấm
  const log = useMemo(() => {
    const q = fold(logQ)
    const have = new Set(state.activity.map((a) => a.id))
    return [...state.activity, ...(older || []).filter((a) => !have.has(a.id))].filter((a) => !q || fold(`${a.text} ${actorName(state, a)} ${factText(state, a)}`).includes(q))
  }, [state, older, logQ])
  const { top, from, perPage, pager } = usePaging(log.length, logQ)
  return (
    <div className="page">
      <PageHead title="Lịch sử nghiệp vụ" sub="Ai đổi gì, lúc nào, lý do gì. Bấm Đối chiếu để xem nội dung trước và sau." />
      {state.activity.length >= LOG_LIMIT && !older && (
        <div className="banner inline">
          Mới tải {LOG_LIMIT.toLocaleString('vi-VN')} dòng gần nhất, ô lọc và Excel chỉ gồm các dòng này.
          <button className="btn sm" onClick={() => fetchLog().then(setOlder).catch((e) => say(`Không tải được: ${e.message}`))}>
            Tải toàn bộ nhật ký
          </button>
        </div>
      )}
      <section className="card tight" ref={top}>
        <div className="filters pad">
          <SearchBox value={logQ} onChange={setLogQ} placeholder="Lọc nhật ký theo người, nội dung, mã tiêu chuẩn…" />
          <button
            className="btn sm"
            onClick={() =>
              downloadExcel('Nhat-ky-thay-doi', { title: 'NHẬT KÝ THAY ĐỔI', header: ['Thời gian', 'Người thực hiện', 'Nội dung', 'Hệ thống ghi nhận'], rows: log.map((a) => [fmtDateTime(a.at), actorName(state, a), a.text, factText(state, a)]) })
            }
          >
            <Download size={14} /> Xuất Excel
          </button>
        </div>
        <HistoryTable rows={log.slice(from, from + perPage)} empty={logQ ? 'Không có dòng nào phù hợp' : undefined} />
        {log.length > 0 && <Pager {...pager} noun="dòng" />}
      </section>
    </div>
  )
}

const BIG_BACKUP = 500 * 1024 * 1024
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(/[: ]/g, '-')

export default function System() {
  const { state, api } = useStore()
  const me = useMe()
  const admin = canManageAll(me)
  const [tab, setTab] = useState('data')
  const file = useRef()
  const [busy, setBusy] = useState(false)

  const config = configOf(state)
  const whoOf = (s) => [...s.roles.map((r) => ROLES[r].label), ...s.people.map((id) => personName(state, id))].join(', ')

  const backup = async () => {
    const docFiles = state.documents.flatMap((d) => [d, ...(d.versions || [])].map((v) => v.file).filter(Boolean))
    const sampleFiles = Object.values(state.assessments).flatMap((r) => Object.values(r).flatMap((a) => (a.samples || []).flatMap((s) => s.files || [])))
    const proofs = [...docFiles, ...sampleFiles, ...[...state.tasks, ...Object.values(state.work), ...Object.values(state.coop || {}).flatMap((x) => Object.values(x.items))].flatMap((x) => (x.report?.proofs || []).filter((p) => p.fileId))]
    const refs = [...new Map(proofs.map((p) => [p.fileId, { id: p.fileId, name: p.name, size: p.size || 0 }])).values()]
    const size = refs.reduce((n, f) => n + f.size, 0)
    if (size > BIG_BACKUP && !(await ask('Sao lưu ra tệp', `Minh chứng nặng ${fmtSize(size)}, trình duyệt có thể không đủ bộ nhớ để lưu hoặc khôi phục. Nên nhờ quản trị máy chủ sao lưu cơ sở dữ liệu bằng pg_dump (gồm cả minh chứng, xem README). Vẫn sao lưu ra tệp?`, { yes: 'Vẫn sao lưu' }))) return
    const { files, missing } = await exportFiles(refs)
    if (missing.length && !(await ask('Sao lưu thiếu tệp', `Không đọc được ${missing.length} trong ${refs.length} tệp minh chứng: ${missing.slice(0, 10).join('; ')}${missing.length > 10 ? ` và ${missing.length - 10} tệp khác` : ''}. Vẫn sao lưu dữ liệu và ${files.length} tệp còn lại?`, { yes: 'Vẫn sao lưu' }))) return
    download(`TCCS-saoluu-${stamp()}.json`, backupBlob({ ...state, activity: await fetchLog() }, files))
    return true
  }
  const run = async (fn, failed = 'Không thực hiện được') => {
    setBusy(true)
    await fn().catch((e) => say(`${failed}: ${e.message}`))
    setBusy(false)
  }
  const restore = async (f) => {
    const { data, files } = await readBackup(f)
    if (!(await ask('Khôi phục', 'Khôi phục sẽ THAY THẾ toàn bộ dữ liệu của mọi người dùng bằng dữ liệu trong tệp. Người không có trong tệp sẽ mất tài khoản. Tiếp tục?', { danger: true }))) return
    await api.replaceAll(data, files)
  }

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
              <button className="btn primary" disabled={busy} onClick={() => run(backup, 'Không sao lưu được')}>
                <Download size={16} /> Sao lưu ra tệp
              </button>
              {admin && (
                <>
                  <button className="btn" disabled={busy} onClick={() => file.current.click()}>
                    <Upload size={16} /> Khôi phục từ tệp
                  </button>
                  <FileInput
                    ref={file}
                    accept="application/json,.json"
                    onFiles={([f]) => run(() => restore(f), 'Không khôi phục được')}
                  />
                </>
              )}
            </div>
            {busy && <p className="small" role="status">Đang xử lý, đừng đóng trang…</p>}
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
                Dùng một lần trước khi chạy thật. Xóa kết quả chấm, minh chứng, hồ sơ, công việc, văn bản, số liệu, báo cáo và nhật ký. Giữ nhân sự, tài khoản, đơn vị, phân công, bộ tiêu chí, kỳ đánh giá, quy trình, lộ trình, cấu hình chung. Trình duyệt tải bản sao lưu về trước. Mục này ẩn khi đã có kỳ được chốt.
              </p>
              <button
                className="btn danger"
                disabled={busy}
                onClick={async () =>
                  (await ask('Xóa dữ liệu chạy thử', 'Xóa mọi kết quả chấm, minh chứng, hồ sơ, công việc, văn bản, số liệu, báo cáo và nhật ký của MỌI người dùng? Chỉ lấy lại được từ bản sao lưu.', { danger: true })) &&
                  run(async () => (await backup()) && api.clearTrial().then(clearFiles))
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
            <p className="muted small">Dùng cho kỳ không vẽ quy trình riêng.</p>
            <Table className="compact" rows={STEPS.filter(([k]) => config.partial || k !== 'partial')} rowKey={([k]) => k} cols={[{ className: 'nowrap', cell: ([k]) => <span className={`badge ${DOSSIER[k].cls}`}>{DOSSIER[k].label}</span> }, { cell: ([, text]) => text }]} />
          </section>
          <section className="card">
            <h3>Ai làm bước nào</h3>
            <Table className="compact" rows={[...DUTIES, ...config.workSteps.map((s) => [`Duyệt minh chứng trong khoa, bước "${s.name}"`, whoOf(s)]), ...config.taskSteps.map((s) => [`Duyệt công việc trong khoa, bước "${s.name}"`, whoOf(s)])]} rowKey={([what]) => what} cols={[{ cell: ([what]) => what }, { cell: ([, who]) => who }]} />
            <p className="muted small">Thẩm quyền này theo tài liệu thiết kế, Ban Chỉ đạo cần xác nhận trong quy chế vận hành.</p>
          </section>
        </div>
      )}
    </div>
  )
}
