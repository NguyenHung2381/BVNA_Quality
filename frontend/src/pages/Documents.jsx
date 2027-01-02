import { useMemo, useRef, useState } from 'react'
import { Plus, Paperclip, FileSpreadsheet, ExternalLink, Pencil, Trash2 } from 'lucide-react'
import { useStore, useMe, unitName, personName, canDeleteDoc, canManageAll, canManageScope, saveBlock, uid } from '../store'
import { PHASES, STANDARDS, fold } from '../data/catalog'
import { docIssues, fmtDate, fmtDateTime, daysLeft, isOverdue, reviewDate, todayISO } from '../lib/rules'
import { missingDocs } from '../lib/roadmap'
import { visibleCrits } from '../lib/view'
import { configOf } from '../lib/config'
import { openFile, putFile } from '../lib/files'
import { docUses, fileAccept, fileBlock, fileHint, safeUrl } from '../lib/report'
import { useReportFiles } from '../components/Report'
import DataTable from '../components/DataTable'
import TaskModal, { newTask } from '../components/TaskModal'
import { ask, say, Modal, DateInput, Field, PriorityTag, Stat, StatusBadge, Tabs, SearchBox, Options, ModalFoot, PageHead, FileInput, Select, need } from '../components/ui'
import { downloadExcel } from '../lib/export'

export const DOC_STATUS = { draft: 'Dự thảo', review: 'Chờ ban hành', issued: 'Đã ban hành', expired: 'Hết hiệu lực' }
const TYPES = ['Quy trình', 'Quy định', 'Hướng dẫn', 'Quyết định', 'Kế hoạch', 'Danh mục', 'Biểu mẫu / Bảng kiểm', 'Báo cáo', 'Biên bản', 'Khác']

export const newDoc = (patch) => ({ title: '', type: 'Quy trình', number: '', rev: '', period: '', issuedAt: '', status: 'draft', standards: [], criteria: [], roundId: '', unitId: '', reviewAt: '', link: '', note: '', ...patch })

// Địa chỉ web mở được (gõ thiếu https:// thì phải có tên miền); thư mục chia sẻ, "iOffice số 12" thì chỉ hiện chữ để chép
const webUrl = (link) => (/^\s*(https?:|[^\s/\\]+\.[^\s/\\]+)/i.test(link || '') ? safeUrl(link) : null)

const open = (f) => openFile(f.fileId).then((ok) => ok || say('Không mở được tệp, có thể tệp đã bị xóa.'))

async function remove(state, api, d) {
  const uses = docUses(state, d.id)
  if (uses.length) return say(`Không xóa được "${d.title}" vì đang là căn cứ ở: ${uses.slice(0, 5).join('; ')}${uses.length > 5 ? ` và ${uses.length - 5} nơi khác` : ''}. Không dùng nữa thì sửa trạng thái thành Hết hiệu lực.`)
  if (await ask('Xóa văn bản', `Xóa "${d.title}"?`, { danger: true })) api.deleteDocument(d.id)
}

// Văn bản còn thiếu ở các tiêu chí người này được xem
const useMissing = () => {
  const { state } = useStore()
  const me = useMe()
  return useMemo(() => {
    const seen = visibleCrits(state, me)
    return missingDocs(state).filter((x) => seen.get(x.s.code)?.has(x.c.no))
  }, [state, me])
}

const NO_FILTER = { q: '', status: '', type: '', unit: '', check: false, soon: false }
// Chưa quá hạn rà soát nhưng còn không quá 60 ngày
const isSoon = (d) => d.status === 'issued' && !!d.reviewAt && daysLeft(d.reviewAt) >= 0 && daysLeft(d.reviewAt) <= 60

export default function Documents({ query }) {
  const { state, api } = useStore()
  const me = useMe()
  const [tab, setTab] = useState(query.get('tab') || 'list')
  const missing = useMissing()
  const blankDoc = newDoc({ unitId: me.unitId })
  const [f, setF] = useState(NO_FILTER)
  const [edit, setEdit] = useState(null)

  const list = useMemo(() => {
    const q = fold(f.q)
    return state.documents.filter(
      (d) =>
        (!f.status || d.status === f.status) &&
        (!f.type || d.type === f.type) &&
        (!f.check || docIssues(d, state.activeRoundId).length > 0) &&
        (!f.soon || isSoon(d)) &&
        (!f.unit || d.unitId === f.unit) &&
        (!q || fold(`${d.title} ${d.number} ${d.standards?.join(' ')}`).includes(q)),
    )
  }, [state.documents, state.activeRoundId, f])

  const count = (s) => state.documents.filter((d) => d.status === s).length
  const reviewDue = state.documents.filter(isSoon)
  const canEdit = (d) => canManageAll(me) || d.unitId === me.unitId || d.createdBy === me.id

  const toCheck = state.documents.filter((d) => docIssues(d, state.activeRoundId).length).length
  const roundName = (id) => state.rounds.find((r) => r.id === id)?.name || 'mọi kỳ'

  return (
    <div className="page">
      <PageHead
        title="Văn bản & minh chứng"
        sub={
          <>
            Tiêu chí về văn bản chỉ "Đạt" khi đã gắn văn bản. Văn bản đã ban hành hay chưa do thẩm định viên xem xét.
          </>
        }
      >
        <div className="head-actions">
          {tab === 'list' && <button
            className="btn"
            onClick={() =>
              downloadExcel('So-dang-ky-van-ban-TCCS', {
                title: 'SỔ ĐĂNG KÝ VĂN BẢN, QUY TRÌNH TRIỂN KHAI TCCS 01:2026/BYT',
                header: ['STT', 'Tên văn bản', 'Loại', 'Số hiệu', 'Phiên bản', 'Kỳ đánh giá', 'Kỳ số liệu', 'Ngày ban hành', 'Trạng thái', 'Đơn vị soạn thảo', 'Tiêu chuẩn', 'Hạn rà soát', 'Đường dẫn', 'Ghi chú'],
                rows: list.map((d, i) => [i + 1, d.title, d.type, d.number, d.rev, roundName(d.roundId), d.period, fmtDate(d.issuedAt), DOC_STATUS[d.status], unitName(state, d.unitId), d.standards?.join(', '), fmtDate(d.reviewAt), d.link, d.note]),
              })
            }
          >
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>}
          <button className="btn primary" onClick={() => setEdit(blankDoc)}>
            <Plus size={16} /> Thêm văn bản
          </button>
        </div>
      </PageHead>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['list', 'Sổ đăng ký'],
          ['missing', 'Còn thiếu', missing.filter((x) => x.status !== 'issued').length],
        ]}
      />
      {tab === 'missing' && <Missing rows={missing} phase={query.get('phase') || ''} onDraft={(x) => setEdit({ ...blankDoc, unitId: x.lead || me.unitId, standards: [x.s.code], criteria: [x.key] })} />}
      {tab === 'list' && (
      <>
      <div className="stats">
        <Stat label="Đã ban hành" value={count('issued')} tone="good" onClick={() => setF({ ...NO_FILTER, status: 'issued' })} />
        <Stat label="Chờ ban hành" value={count('review')} onClick={() => setF({ ...NO_FILTER, status: 'review' })} />
        <Stat label="Dự thảo" value={count('draft')} onClick={() => setF({ ...NO_FILTER, status: 'draft' })} />
        <Stat label="Cần rà soát" sub="hết hiệu lực, quá hạn, sai kỳ" value={toCheck} tone={toCheck ? 'critical' : 'muted'} onClick={() => setF({ ...NO_FILTER, check: true })} />
        <Stat label="Sắp đến hạn rà soát" sub="trong 60 ngày tới" value={reviewDue.length} tone={reviewDue.length ? 'critical' : 'muted'} onClick={() => setF({ ...NO_FILTER, soon: true })} />
      </div>

      <div className="filters card">
        <SearchBox value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Tìm tên, số hiệu, mã tiêu chuẩn…" />
        <Select aria-label="Lọc theo trạng thái" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">Mọi trạng thái</option>
          <Options items={Object.entries(DOC_STATUS)} />
        </Select>
        <Select aria-label="Lọc theo loại" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="">Mọi loại</option>
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
        <Select aria-label="Lọc theo đơn vị" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
          <option value="">Mọi đơn vị</option>
          <Options items={state.units} />
        </Select>
        <label className="crit-only">
          <input type="checkbox" checked={f.check} onChange={(e) => setF({ ...f, check: e.target.checked })} /> Cần rà soát
        </label>
        <label className="crit-only">
          <input type="checkbox" checked={f.soon} onChange={(e) => setF({ ...f, soon: e.target.checked })} /> Sắp đến hạn rà soát
        </label>
      </div>

      <DataTable
        stt
        rows={list}
        resetKey={f}
        noun="văn bản"
        empty="Chưa có văn bản"
        emptyHint="Thêm văn bản để gắn làm bằng chứng cho tiêu chí."
        cols={[
          {
            head: 'Văn bản',
            cell: (d) => (
              <>
                <b>{d.title}</b>
                <div className="muted small">
                  {d.type}
                  {d.number && ` · Số ${d.number}`}
                  {d.rev && ` · phiên bản ${d.rev}`}
                  {d.period && ` · kỳ ${d.period}`}
                  {d.issuedAt && ` · ban hành ${fmtDate(d.issuedAt)}`} · {unitName(state, d.unitId)}
                </div>
                <div className="muted small">
                  Dùng cho {roundName(d.roundId)} · {personName(state, d.createdBy)} cung cấp {fmtDate(d.createdAt)}
                </div>
                {d.link && !webUrl(d.link) && <div className="muted small">Nơi lưu: {d.link}</div>}
                <div className="chips">
                  {d.standards?.map((c) => (
                    <a key={c} className="chip" href={`#/standards/${c}`}>
                      {c}
                    </a>
                  ))}
                </div>
              </>
            ),
          },
          {
            head: 'Trạng thái',
            width: 160,
            cell: (d) => {
              const rd = d.reviewAt ? daysLeft(d.reviewAt) : null
              return (
                <>
                  <span className={`badge d-${d.status}`}>{DOC_STATUS[d.status]}</span>
                  {docIssues(d, state.activeRoundId).filter((x) => x !== DOC_STATUS[d.status]).map((x) => (
                    <span key={x} className="badge s-overdue">
                      {x}
                    </span>
                  ))}
                  {rd != null && d.status === 'issued' && (
                    <div className={`small ${rd <= 60 ? 'tone-text-critical' : 'muted'}`}>Rà soát {fmtDate(d.reviewAt)}</div>
                  )}
                </>
              )
            },
          },
          {
            width: 110,
            className: 'num nowrap',
            cell: (d) => (
              <>
                {d.file && (
                  <button className="icon-btn" title={d.file.name} aria-label={`Mở tệp ${d.file.name}`} onClick={() => open(d.file)}>
                    <Paperclip size={15} />
                  </button>
                )}
                {webUrl(d.link) && (
                  <a className="icon-btn" href={webUrl(d.link)} target="_blank" rel="noreferrer" title="Mở tệp/đường dẫn">
                    <ExternalLink size={15} />
                  </a>
                )}
                {canEdit(d) && (
                  <button className="icon-btn" onClick={() => setEdit(d)} aria-label="Sửa">
                    <Pencil size={15} />
                  </button>
                )}
                {canDeleteDoc(me, d) && (
                  <button className="icon-btn subtle" onClick={() => remove(state, api, d)} aria-label="Xóa">
                    <Trash2 size={15} />
                  </button>
                )}
              </>
            ),
          },
        ]}
      />
      </>
      )}
      {edit && <DocModal doc={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

// Văn bản, quy trình phải ban hành ở mốc Ưu tiên 1 và Ưu tiên 2, 3: suy ra từ tiêu chí Mức 1 Không đạt của kỳ đang chọn
const MISSING = { none: ['Chưa soạn', 's-overdue'], draft: ['Đang soạn', 'd-draft'], review: ['Chờ ban hành', 'd-review'], issued: ['Đã ban hành', 'd-issued'] }
function Missing({ rows, phase, onDraft }) {
  const { state } = useStore()
  const me = useMe()
  const [f, setF] = useState({ phase, unit: '', status: '' })
  const [task, setTask] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const scoped = rows.filter((x) => (!f.phase || String(x.phase) === f.phase) && (!f.unit || x.lead === f.unit))
  const shown = scoped.filter((x) => !f.status || x.status === f.status)
  return (
    <>
      <div className="filters card">
        <Select aria-label="Đợt" value={f.phase} onChange={set('phase')}>
          <option value="">Mọi mức ưu tiên</option>
          <Options items={['1', '2'].map((p) => [p, `Đợt ${p}: ${PHASES[p].label}`])} />
        </Select>
        <Select aria-label="Đơn vị chủ trì" value={f.unit} onChange={set('unit')}>
          <option value="">Mọi đơn vị</option>
          <Options items={state.units.filter((u) => rows.some((x) => x.lead === u.id))} />
        </Select>
        <Select aria-label="Tình trạng văn bản" value={f.status} onChange={set('status')}>
          <option value="">Mọi tình trạng ({scoped.length})</option>
          <Options items={Object.entries(MISSING).map(([k, [label]]) => [k, `${label} (${scoped.filter((x) => x.status === k).length})`])} />
        </Select>
        <span className="grow" />
        <button
          className="btn sm"
          disabled={!shown.length}
          onClick={() =>
            downloadExcel(`Van-ban-con-thieu_${todayISO()}`, {
              title: 'TIÊU CHÍ MỨC 1 KHÔNG ĐẠT CẦN VĂN BẢN',
              subtitle: `Kỳ: ${state.rounds.find((r) => r.id === state.activeRoundId)?.name || ''} · ${shown.length} tiêu chí`,
              header: ['STT', 'Tiêu chí', 'Nội dung', 'Đơn vị chủ trì', 'Ưu tiên', 'Khoảng trống', 'Văn bản', 'Tình trạng', 'Hạn'],
              rows: shown.map((x, i) => [i + 1, `${x.s.code}.${x.c.no}`, x.c.text, unitName(state, x.lead), x.priority, x.a.gap || '', x.docs.map((d) => `${d.title}${d.number ? ` (${d.number})` : ''}`).join('\n'), MISSING[x.status][0], fmtDate(x.due)]),
            })
          }
        >
          <FileSpreadsheet size={14} /> Excel
        </button>
      </div>
      <p className="muted small">Tiêu chí Mức 1 Không đạt trong kỳ "{state.rounds.find((r) => r.id === state.activeRoundId)?.name}", trừ tiêu chí chấm bằng lấy mẫu hoặc quan sát. Một văn bản có thể đáp ứng nhiều tiêu chí, chọn trong biểu mẫu văn bản. Văn bản ban hành xong vẫn phải gắn vào tiêu chí và chấm lại ở kỳ sau.</p>
      <DataTable
        stt
        rows={shown}
        rowKey={(x) => x.key}
        resetKey={f}
        noun="tiêu chí"
        empty="Không có văn bản còn thiếu"
        emptyHint={rows.length === 0 && 'Danh sách có sau khi tự đánh giá ghi nhận tiêu chí Mức 1 Không đạt.'}
        cols={[
          {
            head: 'Tiêu chí',
            cell: (x) => (
              <>
                <a href={`#/standards/${x.s.code}?c=${x.c.no}`} className="code">
                  {x.s.code}.{x.c.no}
                </a>{' '}
                {x.c.text.split('\n')[0]}
                <div className="muted small">
                  {unitName(state, x.lead)} <PriorityTag p={x.priority} /> {x.a.gap}
                </div>
                {x.docs.map((d) => (
                  <div key={d.id} className="small">
                    {d.title} {d.number && `(${d.number})`}
                  </div>
                ))}
              </>
            ),
          },
          {
            head: 'Tình trạng',
            width: 150,
            cell: (x) => (
              <>
                <span className={`badge ${MISSING[x.status][1]}`}>{MISSING[x.status][0]}</span>
                <div className={`small ${x.status !== 'issued' && daysLeft(x.due) < 0 ? 'tone-text-critical' : 'muted'}`}>Hạn {fmtDate(x.due)}</div>
              </>
            ),
          },
          {
            head: 'Xử lý',
            width: 230,
            cell: (x) => {
              const tasks = state.tasks.filter((t) => t.standardCode === x.s.code && t.criteria?.includes(x.c.no))
              const head = state.people.find((p) => p.unitId === x.lead && ['manager', 'admin'].includes(p.role))
              return (
                <div className="row-gap wrap">
                  {tasks.map((t) => (
                    <button key={t.id} type="button" className="link-btn" title={t.title} onClick={() => setTask(t)}>
                      <StatusBadge status={t.status} overdue={isOverdue(t)} />
                    </button>
                  ))}
                  {!x.docs.length && (
                    <button className="btn sm" onClick={() => onDraft(x)}>
                      Soạn văn bản
                    </button>
                  )}
                  {!tasks.length && x.status !== 'issued' && canManageScope(me, x.lead) && (
                    <button
                      className="btn sm"
                      onClick={() => setTask(newTask(state, { standardCode: x.s.code, criteria: [x.c.no], title: `Ban hành văn bản đáp ứng tiêu chí ${x.s.code}.${x.c.no}`, description: x.a.gap ? `Khoảng trống: ${x.a.gap}` : '', assigneeId: head?.id || '', due: x.due }))}
                    >
                      Giao việc
                    </button>
                  )}
                </div>
              )
            },
          },
        ]}
      />
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
    </>
  )
}

// onSaved nhận mã văn bản vừa lưu
export function DocModal({ doc, onClose, onSaved }) {
  const { state, api } = useStore()
  const { uploads } = configOf(state)
  // hạn tính hỏng ở bản cũ (4-05-10) thì tính lại
  const [d, setD] = useState(() => (doc.reviewAt && !/^\d{4}-/.test(doc.reviewAt) ? { ...doc, reviewAt: reviewDate(doc.issuedAt) } : doc))
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }))
  const files = useReportFiles()
  const gaps = useMissing().filter((x) => d.standards.includes(x.s.code))
  const [busy, setBusy] = useState(false)
  const input = useRef()
  const close = () => {
    files.discarded()
    onClose()
  }
  const attach = async ([f]) => {
    const block = fileBlock(f, uploads)
    if (block) return say(`${f.name} ${block}`)
    setBusy(true)
    try {
      const fileId = await putFile(f)
      files.added(fileId)
      setD((x) => ({ ...x, title: x.title || f.name.replace(/\.[^.]+$/, ''), file: { fileId, name: f.name, size: f.size } }))
    } catch (err) {
      say(`Không tải lên được: ${err.message}`)
    }
    setBusy(false)
  }
  const issuedNoNumber = d.status === 'issued' && (!d.number || !d.issuedAt)
  return (
    <Modal
      title={doc.id ? 'Sửa văn bản' : 'Thêm văn bản'}
      onClose={close}
      footer={
        <ModalFoot
          onClose={close}
          why={busy ? 'Đang tải tệp lên…' : need(!d.title.trim() && 'tên văn bản')}
          onClick={() => {
            const block = saveBlock('documents', d, doc)
            if (block) return say(block)
            const id = d.id || uid('d')
            api.saveDocument({ ...d, id }, doc)
            files.saved({ proofs: d.file ? [d.file] : [] })
            onSaved?.(id)
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <div className="field full">
          <span className="field-label">Tệp</span>
          <div className="chips">
            {d.file && (
              <span className="chip on">
                <button type="button" className="link-btn" onClick={() => open(d.file)}>
                  {d.file.name}
                </button>
                <button type="button" className="chip-x" aria-label="Gỡ tệp" onClick={() => set('file', null)}>
                  ×
                </button>
              </span>
            )}
            <button type="button" className="btn sm" disabled={busy} title={fileHint(uploads)} onClick={() => input.current.click()}>
              <Paperclip size={14} /> {busy ? 'Đang tải lên…' : d.file ? 'Đổi tệp' : 'Chọn tệp'}
            </button>
            <FileInput ref={input} accept={fileAccept(uploads)} aria-label="Chọn tệp" onFiles={attach} />
          </div>
        </div>
        <Field label="Hoặc đường dẫn" full>
          <input value={d.link} onChange={(e) => set('link', e.target.value)} placeholder="Google Drive, iOffice, thư mục chia sẻ…" />
          {d.link?.trim() && !webUrl(d.link) && <div className="muted small">Không phải địa chỉ web nên trong sổ chỉ hiện chữ để chép, không bấm mở được.</div>}
        </Field>
        <Field label="Tên văn bản *" full>
          <input value={d.title} onChange={(e) => set('title', e.target.value)} autoFocus />
        </Field>
        <Field label="Loại">
          <Select value={d.type} onChange={(e) => set('type', e.target.value)}>
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Trạng thái">
          <Select value={d.status} onChange={(e) => set('status', e.target.value)}>
            <Options items={Object.entries(DOC_STATUS)} />
          </Select>
        </Field>
        {(d.status !== 'draft' || doc.number || doc.issuedAt) && (
          <>
            <Field label="Số hiệu">
              <input value={d.number} onChange={(e) => set('number', e.target.value)} placeholder="VD: 125/QĐ-BV" />
            </Field>
            <Field label="Ngày ban hành">
              <DateInput
                value={d.issuedAt}
                onChange={(e) => {
                  const v = e.target.value
                  // hạn đang là hạn tính sẵn thì tính lại theo ngày mới; hạn tự đặt thì giữ
                  setD((x) => ({ ...x, issuedAt: v, reviewAt: !x.reviewAt || x.reviewAt === reviewDate(x.issuedAt) ? reviewDate(v) : x.reviewAt }))
                }}
              />
            </Field>
          </>
        )}
        {issuedNoNumber && <div className="callout small full">Văn bản "Đã ban hành" nên có số hiệu và ngày ban hành để làm bằng chứng cho đoàn đánh giá.</div>}
      </div>
      <details className="goal-sec" open={!!doc.id}>
        <summary>Thông tin khác (không bắt buộc)</summary>
        <div className="form-grid">
          <Field label="Phiên bản">
            <input value={d.rev || ''} onChange={(e) => set('rev', e.target.value)} placeholder="VD: 2.0" />
          </Field>
          <Field label="Dùng cho kỳ đánh giá" hint="Báo cáo, biên bản của một kỳ thì chọn kỳ đó; quy trình, quy định để mọi kỳ.">
            <Select value={d.roundId || ''} onChange={(e) => set('roundId', e.target.value)}>
              <option value="">Mọi kỳ</option>
              <Options items={state.rounds} />
            </Select>
          </Field>
          <Field label="Kỳ, thời điểm của số liệu">
            <input value={d.period || ''} onChange={(e) => set('period', e.target.value)} placeholder="VD: Quý I/2027" />
          </Field>
          <Field label="Đơn vị soạn thảo">
            <Select value={d.unitId} onChange={(e) => set('unitId', e.target.value)}>
              <Options items={state.units} />
            </Select>
          </Field>
          <Field label="Hạn rà soát, cập nhật" hint="Mặc định 2 năm sau ngày ban hành">
            <DateInput value={d.reviewAt} onChange={(e) => set('reviewAt', e.target.value)} />
          </Field>
          <Field label="Gắn với tiêu chuẩn" full>
            <Select value="" onChange={(e) => e.target.value && !d.standards.includes(e.target.value) && set('standards', [...d.standards, e.target.value])}>
              <option value="">+ Chọn tiêu chuẩn</option>
              <Options items={STANDARDS.map((s) => [s.code, `${s.code} – ${s.title}`])} />
            </Select>
            <div className="chips">
              {d.standards.map((c) => (
                <span key={c} className="chip on" onClick={() => setD((x) => ({ ...x, standards: x.standards.filter((y) => y !== c), criteria: (x.criteria || []).filter((k) => !k.startsWith(`${c}#`)) }))}>
                  {c} ×
                </span>
              ))}
            </div>
          </Field>
          {gaps.length > 0 && (
            <div className="field full">
              <span className="field-label">Đáp ứng tiêu chí còn thiếu văn bản</span>
              <div className="scroll-360">
                {gaps.map(({ key, s, c }) => (
                  <label key={key} className="crit-opt">
                    <input type="checkbox" checked={!!d.criteria?.includes(key)} onChange={(e) => set('criteria', e.target.checked ? [...(d.criteria || []), key] : d.criteria.filter((k) => k !== key))} />
                    <span className="crit-opt-text">
                      <b>
                        {s.code}.{c.no}
                      </b>{' '}
                      {c.text}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <Field label="Ghi chú" full>
            <textarea rows={2} value={d.note} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>
      </details>
      {d.versions?.length > 0 && (
        <details className="small">
          <summary>{d.versions.length} bản trước</summary>
          <ul>
            {[...d.versions].reverse().map((v) => (
              <li key={v.id}>
                {[v.rev && `phiên bản ${v.rev}`, v.number && `số ${v.number}`, v.issuedAt && `ban hành ${fmtDate(v.issuedAt)}`, DOC_STATUS[v.status]].filter(Boolean).join(', ')}
                {v.link && ` (${v.link})`}
                {v.file && (
                  <button type="button" className="link-btn" onClick={() => open(v.file)}>
                    {' '}
                    {v.file.name}
                  </button>
                )}
                . <span className="muted">{personName(state, v.by)} thay ngày {fmtDateTime(v.at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="muted small">Hồ sơ bệnh án, ảnh chụp làm minh chứng phải ẩn thông tin người bệnh trước khi chia sẻ.</p>
    </Modal>
  )
}
