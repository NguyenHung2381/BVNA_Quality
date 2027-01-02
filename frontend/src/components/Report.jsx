// Phần người làm nhập: việc đã làm, kết quả, minh chứng, số liệu, khó khăn. Dùng cho nhiệm vụ và mục tiêu.
import { lazy, Suspense, useRef, useState } from 'react'
import { Upload, Link2, FileText, StickyNote, Plus, Pencil, ChevronUp, X, Paperclip, ExternalLink } from 'lucide-react'
import { useStore, uid, personName } from '../store'
import { docIssues, fmtDate, todayISO } from '../lib/rules'
import { configOf } from '../lib/config'
import { PROOF_KINDS, badLink, fileAccept, fileHint, fileIdsOf, fmtSize, hasReport, proofTitle, richOf, safeUrl } from '../lib/report'
import { deleteFiles, openFile, putFiles } from '../lib/files'
import { ask, DateInput, Field, FileInput, flip, Select } from './ui'

// bộ soạn thảo khá nặng nên chỉ tải khi mở báo cáo
const RichEditor = lazy(() => import('./RichText').then((m) => ({ default: m.RichEditor })))
const RichView = lazy(() => import('./RichText').then((m) => ({ default: m.RichView })))

const ICON = { file: Paperclip, link: Link2, doc: FileText, note: StickyNote }

// Theo dõi tệp vừa tải lên để dọn khi bỏ biểu mẫu, và dọn tệp đã gỡ khi lưu
export function useReportFiles(initial) {
  const added = useRef(new Set())
  const drop = (ids) => deleteFiles(ids).catch(() => {})
  return {
    added: (id) => added.current.add(id),
    saved: (report) => {
      const keep = new Set(fileIdsOf(report))
      drop([...new Set([...fileIdsOf(initial), ...added.current])].filter((id) => !keep.has(id)))
    },
    discarded: () => drop([...added.current]),
  }
}

// onChange nhận hàm cập nhật (r) => r mới vì tệp tải lên xong sau
export function ReportForm({ value: r, onChange, code, resultLabel = 'Kết quả đạt được', resultHint, proofLabel = 'Minh chứng', onNewDoc, files, onBusy, autoFocus }) {
  const { state } = useStore()
  const { uploads } = configOf(state)
  const input = useRef()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  // minh chứng đang sửa và các mục phụ đã mở
  const [open, setOpen] = useState(() => new Set([r.issues && 'issues', r.finishedAt && 'date'].filter(Boolean)))
  const toggle = (id) => setOpen(flip(id))
  const showIssues = open.has('issues')
  const showDate = open.has('date')
  const set = (patch) => onChange((x) => ({ ...x, ...patch }))
  const patchIn = (key, id, patch) => onChange((x) => ({ ...x, [key]: x[key].map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  const removeIn = (key, id) => onChange((x) => ({ ...x, [key]: x[key].filter((p) => p.id !== id) }))
  const addProof = (p, edit) => {
    const id = uid('pf')
    if (edit) toggle(id)
    onChange((x) => ({ ...x, proofs: [...x.proofs, { id, kind: 'Khác', title: '', note: '', date: todayISO(), by: state.currentUserId, at: new Date().toISOString(), ...p }] }))
  }

  const rich = (key, label, placeholder, hint) => (
    <div className="field">
      <span className="field-label">{label}</span>
      <Suspense fallback={<div className="rt rt-wait muted small">Đang mở ô soạn thảo…</div>}>
        <RichEditor html={richOf(r, key)} text={r[key]} label={label} placeholder={placeholder} autoFocus={autoFocus && key === 'work'} onChange={(v) => onChange((x) => ({ ...x, [key]: v.text, rich: { ...x.rich, [key]: v.html ? v : undefined } }))} />
      </Suspense>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  )

  const upload = async (list) => {
    setError('')
    setBusy(true)
    onBusy?.(true)
    const failed = await putFiles(list, uploads, (fileId, f) => {
      files.added(fileId)
      addProof({ type: 'file', kind: f.type.startsWith('image/') ? 'Hình ảnh' : 'Văn bản', title: f.name.replace(/\.[^.]+$/, ''), fileId, name: f.name, size: f.size })
    })
    setBusy(false)
    onBusy?.(false)
    if (failed.length) setError(`Chưa thêm: ${failed.join('; ')}.`)
  }

  const used = new Set(r.proofs.map((p) => p.docId))
  const docs = state.documents.filter((d) => !used.has(d.id))
  const near = docs.filter((d) => code && d.standards?.includes(code))
  const far = docs.filter((d) => !near.includes(d))
  const option = (d) => (
    <option key={d.id} value={d.id}>
      {d.title}
      {d.number ? ` (${d.number})` : ''}
    </option>
  )

  return (
    <div className="rp">
      {rich('work', 'Công việc đã thực hiện', 'Đã làm những gì, ở đâu, ai tham gia, thời gian nào…')}
      {rich('result', resultLabel, 'Sản phẩm đã có, văn bản đã ban hành, kết quả kiểm tra…', resultHint)}

      <div className="field">
        <span className="field-label">
          {proofLabel} {r.proofs.length > 0 && <span className="rp-count">{r.proofs.length}</span>}
        </span>
        {r.proofs.length > 0 && (
          <div className="rp-proofs">
            {r.proofs.map((p, i) => {
              const badUrl = badLink(p)
              const expanded = open.has(p.id)
              return (
                <div key={p.id} className="rp-proof" role="group" aria-label={`Minh chứng ${i + 1}`}>
                  <div className="rp-proof-head">
                    <div className="grow">
                      <ProofName p={p} />
                      {!expanded && <div className="muted small">{proofMeta(p)}</div>}
                    </div>
                    <button type="button" className="icon-btn subtle" title={expanded ? 'Thu gọn' : 'Sửa thông tin'} aria-label={`${expanded ? 'Thu gọn' : 'Sửa'} minh chứng ${i + 1}`} aria-expanded={expanded} onClick={() => toggle(p.id)}>
                      {expanded ? <ChevronUp size={15} /> : <Pencil size={14} />}
                    </button>
                    <button type="button" className="icon-btn subtle" title="Gỡ" aria-label={`Gỡ minh chứng ${i + 1}`} onClick={async () => (p.type !== 'file' || (await ask('Gỡ tệp', `Gỡ tệp "${p.name}"?`, { danger: true }))) && removeIn('proofs', p.id)}>
                      <X size={15} />
                    </button>
                  </div>
                  {expanded && (
                    <div className="rp-proof-edit">
                      {p.type === 'link' && (
                        <input value={p.url} aria-label="Đường dẫn" aria-invalid={badUrl} onChange={(e) => patchIn('proofs', p.id, { url: e.target.value })} placeholder="Dán đường dẫn Google Drive, trang nội bộ…" autoFocus={!p.url} />
                      )}
                      {p.type !== 'doc' && (
                        <div className="rp-proof-row">
                          <input value={p.title} aria-label="Tên minh chứng" onChange={(e) => patchIn('proofs', p.id, { title: e.target.value })} placeholder="Tên minh chứng" autoFocus={p.type === 'note' && !p.title} />
                          <Select value={p.kind} aria-label="Loại minh chứng" onChange={(e) => patchIn('proofs', p.id, { kind: e.target.value })}>
                            {PROOF_KINDS.map((k) => (
                              <option key={k}>{k}</option>
                            ))}
                          </Select>
                          <DateInput value={p.date || ''} aria-label="Ngày của minh chứng" onChange={(e) => patchIn('proofs', p.id, { date: e.target.value })} />
                        </div>
                      )}
                      <input value={p.note} aria-label="Ghi chú minh chứng" onChange={(e) => patchIn('proofs', p.id, { note: e.target.value })} placeholder={p.type === 'note' ? 'Nội dung, nơi lưu bản giấy…' : 'Ghi chú: số hiệu, trang, nội dung cần xem…'} />
                    </div>
                  )}
                  {badUrl && <span className="small tone-text-critical">{p.url?.trim() ? 'Đường dẫn không hợp lệ.' : 'Chưa nhập đường dẫn.'}</span>}
                </div>
              )
            })}
          </div>
        )}
        <div
          className={`rp-drop ${over ? 'over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            const list = [...e.dataTransfer.files]
            if (list.length && !busy) upload(list)
          }}
        >
          <button type="button" className="rp-pick" disabled={busy} onClick={() => input.current.click()}>
            <Upload size={16} /> {busy ? 'Đang tải…' : 'Chọn hoặc kéo thả tệp, ảnh'}
          </button>
          <span className="muted small">{fileHint(uploads)}</span>
          <div className="rp-alt">
            <button type="button" onClick={() => addProof({ type: 'link', url: '' }, true)}>
              <Link2 size={14} /> Đường dẫn
            </button>
            <label>
              <FileText size={14} /> Văn bản đã đăng ký
              <Select value="" aria-label="Chọn văn bản đã đăng ký" onChange={(e) => e.target.value && addProof({ type: 'doc', kind: 'Văn bản', docId: e.target.value, date: '' })}>
                <option value="">{docs.length ? 'Chọn văn bản' : 'Chưa có văn bản để chọn'}</option>
                {near.length > 0 && <optgroup label={`Của tiêu chuẩn ${code}`}>{near.map(option)}</optgroup>}
                {far.length > 0 && <optgroup label="Văn bản khác">{far.map(option)}</optgroup>}
              </Select>
            </label>
            {onNewDoc && (
              <button type="button" onClick={onNewDoc}>
                <Plus size={14} /> Đăng ký văn bản mới
              </button>
            )}
            <button type="button" onClick={() => addProof({ type: 'note' }, true)}>
              <StickyNote size={14} /> Ghi mô tả
            </button>
          </div>
          <FileInput ref={input} multiple accept={fileAccept(uploads)} aria-label="Tệp minh chứng" onFiles={upload} />
        </div>
        {error && <span className="small tone-text-critical">{error}</span>}
      </div>

      {r.metrics.length > 0 && (
        <div className="field">
          <span className="field-label">Số liệu đạt được</span>
          {r.metrics.map((m, i) => (
            <div key={m.id} className="rp-metric" role="group" aria-label={`Chỉ số ${i + 1}`}>
              <input value={m.name} aria-label="Tên chỉ số" onChange={(e) => patchIn('metrics', m.id, { name: e.target.value })} placeholder="VD: Tỷ lệ tuân thủ vệ sinh tay" autoFocus={!m.name} />
              <input value={m.target} aria-label="Mục tiêu" onChange={(e) => patchIn('metrics', m.id, { target: e.target.value })} placeholder="Mục tiêu" />
              <input value={m.actual} aria-label="Đạt được" onChange={(e) => patchIn('metrics', m.id, { actual: e.target.value })} placeholder="Đạt được" />
              <button type="button" className="icon-btn subtle" title="Bỏ" aria-label={`Bỏ chỉ số ${i + 1}`} onClick={() => removeIn('metrics', m.id)}>
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
      {showIssues && (
        <Field label="Khó khăn, đề xuất">
          <textarea rows={2} value={r.issues} autoFocus={!r.issues} onChange={(e) => set({ issues: e.target.value })} placeholder="Cần hỗ trợ về nhân lực, kinh phí, phối hợp khoa khác…" />
        </Field>
      )}
      {showDate && (
        <Field label="Ngày hoàn thành thực tế">
          <DateInput className="rp-date" value={r.finishedAt} onChange={(e) => set({ finishedAt: e.target.value })} />
        </Field>
      )}
      <div className="rp-more">
        <button type="button" onClick={() => onChange((x) => ({ ...x, metrics: [...x.metrics, { id: uid('m'), name: '', target: '', actual: '' }] }))}>
          <Plus size={14} /> {r.metrics.length ? 'Thêm số liệu' : 'Số liệu đạt được'}
        </button>
        {!showIssues && (
          <button type="button" onClick={() => toggle('issues')}>
            <Plus size={14} /> Khó khăn, đề xuất
          </button>
        )}
        {!showDate && (
          <button type="button" onClick={() => toggle('date')}>
            <Plus size={14} /> Ngày hoàn thành
          </button>
        )}
      </div>
    </div>
  )
}

// Dòng phụ dưới tên minh chứng: loại, ngày, ghi chú
const proofMeta = (p) => [p.type === 'file' && p.title !== p.name.replace(/\.[^.]+$/, '') && p.title, p.type !== 'doc' && p.kind, p.date && fmtDate(p.date), p.note].filter(Boolean).join(' · ')

// Tên minh chứng kèm liên kết mở
export function ProofName({ p }) {
  const { state } = useStore()
  const [missing, setMissing] = useState(false)
  const I = ICON[p.type] || StickyNote
  const doc = p.type === 'doc' && state.documents.find((d) => d.id === p.docId)
  const url = safeUrl(p.type === 'doc' ? doc?.link : p.url)
  const title = proofTitle(p, state.documents)
  const file = p.type === 'file' ? p : !url && doc?.file
  const issues = doc ? docIssues(doc, state.activeRoundId) : []
  return (
    <span className="rp-name">
      <I size={15} />
      {file ? (
        // thẻ a: nút trong fieldset bị khóa thì người chỉ xem không mở được tệp
        <a
          href={`/api/files/${file.fileId}`}
          className="link-btn"
          onClick={async (e) => {
            e.preventDefault()
            setMissing(!(await openFile(file.fileId).catch(() => false)))
          }}
        >
          {doc ? title : p.name}
        </a>
      ) : url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {title} <ExternalLink size={12} />
        </a>
      ) : (
        <b>{title}</b>
      )}
      <span className="muted small">
        {p.type === 'file' && fmtSize(p.size)}
        {doc && [doc.type, doc.number && `số ${doc.number}`].filter(Boolean).join(', ')}
      </span>
      {issues.length > 0 && <span className="small tone-text-critical">{issues.join(', ')}</span>}
      {missing && <span className="small tone-text-critical">Không mở được tệp. Tệp có thể chưa được đưa lên máy chủ.</span>}
    </span>
  )
}

export function ProofList({ proofs }) {
  return (
    <ul className="rp-list">
      {proofs.map((p) => (
        <li key={p.id}>
          <ProofName p={p} />
          <div className="muted small">{proofMeta(p)}</div>
        </li>
      ))}
    </ul>
  )
}

export function ReportView({ value: r, resultLabel = 'Kết quả đạt được', empty = 'Chưa có báo cáo kết quả, minh chứng.' }) {
  const { state } = useStore()
  if (!hasReport(r)) return <div className="muted small">{empty}</div>
  const by = r.proofs.map((p) => p.by).find(Boolean)
  const text = (label, v, html) =>
    v?.trim() && (
      <div>
        <span className="field-label">{label}</span>
        {html ? (
          <Suspense fallback={<div className="rp-text">{v}</div>}>
            <RichView html={html} />
          </Suspense>
        ) : (
          <div className="rp-text">{v}</div>
        )}
      </div>
    )
  return (
    <div className="rp rp-view">
      {text('Công việc đã thực hiện', r.work, richOf(r, 'work'))}
      {text(resultLabel, r.result, richOf(r, 'result'))}
      {r.proofs.length > 0 && (
        <div>
          <span className="field-label">
            Minh chứng ({r.proofs.length}){by && ` · ${personName(state, by)} cung cấp`}
          </span>
          <ProofList proofs={r.proofs} />
        </div>
      )}
      {r.metrics.length > 0 && (
        <div>
          <span className="field-label">Số liệu đạt được</span>
          {r.metrics.map((m) => (
            <div key={m.id}>
              {m.name}: <b>{m.actual || '—'}</b>
              {m.target && <span className="muted"> / mục tiêu {m.target}</span>}
            </div>
          ))}
        </div>
      )}
      {text('Khó khăn, đề xuất', r.issues)}
      {r.finishedAt && text('Ngày hoàn thành thực tế', fmtDate(r.finishedAt))}
    </div>
  )
}
