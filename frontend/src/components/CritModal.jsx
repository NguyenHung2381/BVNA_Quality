// Một mục tiêu được giao: nội dung, hạn, báo cáo kết quả và minh chứng.
// CritReport: phần nhập nằm ngay trong trang tiêu chí. CritModal: hộp mở từ danh sách việc, chỉ hiện đúng tiêu chí đó.
import { useEffect, useRef, useState } from 'react'
import { AlertOctagon, Check, HandHelping, Pencil, Send, Undo2 } from 'lucide-react'
import { useStore, useMe, canApproveCrit, canApproveWork, canPassWork, canStandInWork, workStep, canRequestSupport, DIRECT_NOTE, canWorkCrit, isLocked, isUnitHead, personName, unitName } from '../store'
import { STD_BY_CODE, critKey } from '../data/catalog'
import { same } from '../lib/records'
import { getSnapshot, refresh } from '../lib/sync'
import { resolveResp } from '../lib/resp'
import { gradesWork, workDone, workDue, workStatus } from '../lib/work'
import { critOf, dropText, fmtDate, isScoring, todayISO } from '../lib/rules'
import { cleanReport, hasReport, normReport, proofsOf, reportBlock } from '../lib/report'
import { ask, say, DiscardModal, Modal, StatusBadge, go, useWarnLeave, Why } from './ui'
import { StepNote, standIn } from './Steps'
import { DueText, SupportRow, WorkLog, submitLabel, WorkModal, WorkSteps } from './Work'
import { ReqNote } from './AckControl'
import { DocModal, newDoc } from '../pages/Documents'
import { ProofList, ReportForm, ReportView, useReportFiles } from './Report'

function critView(state, me, code, no) {
  const cr = critOf(state.overrides, code, no)
  const k = critKey(code, no)
  const w = state.work?.[k] || {}
  const a = state.assessments[state.activeRoundId]?.[k] || {}
  const r = resolveResp(state, code, cr.level, no)
  const tasks = state.tasks.filter((t) => t.standardCode === code && t.criteria?.includes(no))
  const status = workStatus(state, code, no, r, tasks.filter((t) => t.status !== 'done').length)
  const c = { code, no, status, focal: r.focal, lead: r.lead, support: r.support, w }
  const result = a.evidence || w.evidence || ''
  return {
    cr, w, a, r, tasks, status, c,
    edit: ['ready', 'doing', 'returned'].includes(status) && !!r.focal && canWorkCrit(me, c),
    roundOpen: isScoring(state.rounds.find((x) => x.id === state.activeRoundId)) && !isLocked(state, code, state.activeRoundId, no),
    // văn bản đã gắn ở phần chấm cũng là minh chứng của mục tiêu
    value: { ...normReport(w.report), result, proofs: proofsOf(w.report, a.docIds) },
    raw: { report: w.report, evidence: w.evidence, linked: result, docIds: a.docIds || [] }, // để biết người khác vừa sửa
  }
}
export const canReport = (state, me, code, no) => critView(state, me, code, no).edit

function useCritReport(code, no) {
  const { state, api } = useStore()
  const me = useMe()
  const v = critView(state, me, code, no)
  const lbl = `${code} · tiêu chí ${no}`
  const [base, setBase] = useState({ raw: v.raw, value: v.value, n: 0 }) // bản đã lưu; n đổi thì mở lại ô soạn thảo
  const [rep, setRep] = useState(v.value)
  const [busy, setBusy] = useState(false)
  const files = useReportFiles(base.value)
  const dirty = v.edit && !same(cleanReport(rep), cleanReport(base.value))
  const load = (x) => {
    setBase({ raw: x.raw, value: x.value, n: base.n + 1 })
    setRep(x.value)
  }
  if (!dirty && !busy && !same(base.raw, v.raw)) load(v)

  // Trả về true nếu đã lưu. Đọc bản mới nhất vì có thể chạy sau lần vẽ cuối
  const save = (submit) => {
    const now = critView(getSnapshot().state, me, code, no)
    if (!now.edit) {
      say(`Mục tiêu ${lbl} đã chuyển bước nên phần vừa nhập chưa được lưu.`)
      return false
    }
    if (!same(base.raw, now.raw)) {
      ask('Chưa lưu được', 'Người khác vừa sửa kết quả của mục tiêu này. Tải bản mới sẽ bỏ phần đang nhập; giữ lại để chép ra trước.', { yes: 'Tải bản mới', no: 'Giữ lại', danger: true }).then((ok) => ok && load(critView(getSnapshot().state, me, code, no)))
      return false
    }
    const value = cleanReport(rep)
    const { result, ...report } = value
    if (now.roundOpen) {
      const docIds = report.proofs.map((p) => p.docId).filter(Boolean)
      const drop = dropText(now.a, { ...now.a, docIds }, getSnapshot().state.documents)
      if (result !== (now.a.evidence || '') || docIds.join() !== (now.a.docIds || []).join()) api.setAssessment(code, no, { evidence: result, docIds }, `Cập nhật bằng chứng ${lbl}`)
      if (drop) say(drop)
    }
    const start = !submit && now.status === 'ready'
    api.setWork(critKey(code, no), { evidence: result, report, ...(submit ? { status: 'review', note: null } : start ? { status: 'doing' } : {}) }, submit ? `Nộp kết quả, minh chứng chờ duyệt ${lbl}` : `Lưu kết quả, minh chứng ${lbl}`)
    files.saved(report)
    setBase({ ...base, raw: critView(getSnapshot().state, me, code, no).raw, value })
    return true
  }
  return { v, base, rep, setRep, busy, setBusy, files, dirty, save, block: reportBlock(cleanReport(rep)) }
}

function CritForm({ f, code, proofLabel, autoFocus }) {
  const me = useMe()
  const [doc, setDoc] = useState(false)
  const addDoc = (docId) => f.setRep((x) => ({ ...x, proofs: [...x.proofs, { id: `doc-${docId}`, type: 'doc', kind: 'Văn bản', docId, note: '' }] }))
  return (
    <>
      <ReportForm
        key={f.base.n}
        value={f.rep}
        onChange={f.setRep}
        code={code}
        resultLabel="Kết quả đạt được so với mục tiêu"
        resultHint={f.v.roundOpen ? 'Trưởng khoa dựa vào nội dung này để chấm kỳ đang mở.' : 'Kỳ đánh giá hoặc hồ sơ đang khóa: chỉ lưu vào hồ sơ tiến độ.'}
        proofLabel={proofLabel}
        onNewDoc={() => setDoc(true)}
        files={f.files}
        onBusy={f.setBusy}
        autoFocus={autoFocus}
      />
      {doc && <DocModal doc={newDoc({ unitId: me.unitId, standards: [code] })} onClose={() => setDoc(false)} onSaved={addDoc} />}
    </>
  )
}

// Phần nhập nằm trong trang tiêu chí, tự lưu khi rời khỏi phần nhập. Mở ra ở dạng xem, bấm vào mới thành ô nhập.
// method: ô chọn phương pháp đánh giá, methodLabel: tên đã chọn; children: phần chấm, xếp trước nút nộp
export function CritReport({ code, no, method, methodLabel, children }) {
  const me = useMe()
  const f = useCritReport(code, no)
  const { rep, busy, dirty, save } = f
  const box = useRef()
  const pending = useRef(null) // hàm lưu khi còn nội dung chưa lưu
  const [blurs, setBlurs] = useState(0)
  const [editing, setEditing] = useState(false)
  useWarnLeave(() => dirty)
  useEffect(() => {
    pending.current = dirty && !busy ? save : null
  })
  const flush = (submit) => {
    const fn = pending.current
    pending.current = null
    fn?.(submit)
  }
  useEffect(() => {
    // chờ bộ gõ tiếng Việt ghi nốt chữ cuối sau khi rời ô
    const t = setTimeout(() => !box.current.contains(document.activeElement) && flush(false), 300)
    return () => clearTimeout(t)
  }, [rep, busy, blurs])
  useEffect(() => () => flush(false), [])
  const done = () => {
    setEditing(false)
    // phần nhập thu lại làm trang trôi xuống tiêu chí khác, cuộn về đúng chỗ
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'center' }))
  }
  return (
    <>
      {editing && method}
      <div ref={box} onBlur={() => setBlurs((n) => n + 1)}>
        {editing ? (
          <CritForm f={f} code={code} proofLabel="Minh chứng để Phòng QLCL kiểm tra" autoFocus />
        ) : (
          // bấm mở tệp, đường dẫn hoặc bôi đen để chép thì vẫn ở dạng xem
          <div className="callout-plain rp-read" onClick={(e) => !e.target.closest('a, button') && !String(window.getSelection()) && setEditing(true)}>
            <div className="row-between">
              <div>
                <span className="field-label">Phương pháp đánh giá</span>
                <div className={methodLabel ? '' : 'muted small'}>{methodLabel || 'Chưa chọn'}</div>
              </div>
              <button type="button" className="btn sm" onClick={() => setEditing(true)}>
                <Pencil size={13} /> {hasReport(rep) ? 'Sửa' : 'Nhập'}
              </button>
            </div>
            <ReportView value={rep} resultLabel="Kết quả đạt được so với mục tiêu" empty="Chưa có kết quả, minh chứng. Bấm để nhập." />
          </div>
        )}
      </div>
      {children}
      <div className="row-between rp-submit">
        <span className="muted small" role="status">
          {busy ? 'Đang tải tệp lên…' : dirty ? 'Đang nhập, chưa lưu' : editing && 'Tự lưu khi rời ô nhập'}
        </span>
        <Why>{!busy && f.block}</Why>
        {editing && (
          <button type="button" className="btn" disabled={busy} onClick={done}>
            Xong
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={!!f.block || busy}
          onClick={() => {
            pending.current = null // nộp đã gồm phần chưa lưu
            save(true)
          }}
        >
          <Send size={14} /> {submitLabel(me, f.v.c)}
        </button>
      </div>
    </>
  )
}

export default function CritModal({ code, no, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const std = STD_BY_CODE[code]
  const k = critKey(code, no)
  const lbl = `${code} · tiêu chí ${no}`
  const f = useCritReport(code, no)
  const { cr, w, a, r, tasks, status, c, edit } = f.v
  const { busy, dirty, block } = f
  const requests = (state.support || []).filter((q) => q.code === code && q.nos?.includes(no))
  const { due, fromPlan } = workDue(state, code, no)
  const overdue = !workDone(status) && !!due && due < todayISO() && !!r.focal
  const [modal, setModal] = useState(null)
  const grade = gradesWork(state, me, code, no)

  const [leaving, setLeaving] = useState(false)
  const discard = () => {
    f.files.discarded()
    onClose()
  }
  const close = () => (dirty ? setLeaving(true) : discard())
  const save = async (submit) => {
    if (!(await refresh()) || !f.save(submit)) return
    onClose()
    if (submit && isUnitHead(me, c) && grade) go(`/standards/${code}?c=${no}`) // trưởng khoa tự làm: nộp xong chấm luôn
  }
  const approve = canApproveWork(state, me, c, w) && status === 'review'
  const step = status === 'review' ? workStep(state, c, w) : null
  const pass = !!step && canPassWork(state, me, c, w)

  return (
    <Modal
      wide
      title={`Mục tiêu ${lbl}`}
      onClose={close}
      dirty={dirty}
      footer={
        <>
          {edit && !w.blocker && (
            <button type="button" className="btn ghost" onClick={() => setModal({ mode: 'blocker', c })}>
              <AlertOctagon size={14} /> Báo vướng mắc
            </button>
          )}
          {edit && canRequestSupport(me, c) && (
            <button type="button" className="btn ghost" onClick={() => setModal({ mode: 'support', c })}>
              <HandHelping size={14} /> Nhờ hỗ trợ
            </button>
          )}
          <Why>{edit && (busy ? 'Đang tải tệp lên…' : block)}</Why>
          <button type="button" className="btn" onClick={close}>
            Đóng
          </button>
          {edit && (
            <>
              <button type="button" className="btn" disabled={!dirty || busy} onClick={() => save(false)}>
                Lưu nháp
              </button>
              <button type="button" className="btn primary" disabled={!!block || busy} onClick={() => save(true)}>
                <Send size={14} /> {submitLabel(me, c)}
              </button>
            </>
          )}
          {step && canStandInWork(state, me, c, w) && (
            <button type="button" className="btn" onClick={() => standIn(step, () => (api.passWork(k, lbl), onClose()))}>
              <Check size={14} /> Duyệt thay
            </button>
          )}
          {(approve || pass) && (
            <>
              <button type="button" className="btn" onClick={() => setModal({ mode: 'return', c, done: true })}>
                <Undo2 size={14} /> Trả lại
              </button>
              <button type="button" className="btn primary" onClick={() => (pass ? api.passWork(k, lbl) : grade ? go(`/standards/${code}?c=${no}`) : api.setWork(k, { status: 'approved' }, `Khoa duyệt bằng chứng ${lbl}`), onClose())}>
                <Check size={14} /> {grade && !pass ? 'Chấm, duyệt' : 'Duyệt'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="goal">
        <div className="goal-text">{cr.text}</div>
        <div className="mw-meta">
          <span className={`lv-pill lv${cr.level}`}>Mức {cr.level}</span>
          <span>
            Thuộc {code} {std.title}
          </span>
        </div>
        <div className="mw-meta">
          <span>Đầu mối: {r.focal ? personName(state, r.focal) : 'chưa chỉ định'}</span>
          <span>{r.lead ? unitName(state, r.lead) : 'Chưa có khoa chủ trì'}</span>
          <DueText due={due} fromPlan={fromPlan} done={workDone(status)} />
        </div>
      </div>
      <WorkSteps code={code} no={no} status={status} overdue={overdue} />
      <StepNote step={step} />
      <ReqNote req={r.req} />
      {w.direct && <div className="muted small">{DIRECT_NOTE}, không qua bước khoa duyệt.</div>}
      {status === 'returned' && w.note && (
        <div className="cb-alert">
          <Undo2 size={13} /> <b>Cần bổ sung:</b> {w.note}
        </div>
      )}
      {w.blocker && (
        <div className="cb-alert">
          <AlertOctagon size={13} /> <b>Vướng mắc:</b> {w.blocker.text}
          {(canApproveCrit(me, c) || w.blocker.by === me.id) && (
            <button type="button" className="link-btn" onClick={() => api.setWork(k, { blocker: null }, `Gỡ vướng mắc ${lbl}`)}>
              Đã gỡ
            </button>
          )}
        </div>
      )}

      <section className="goal-sec">
        <h3>Kết quả và minh chứng</h3>
        {edit ? (
          <CritForm f={f} code={code} />
        ) : (
          <ReportView value={f.v.value} resultLabel="Kết quả đạt được so với mục tiêu" />
        )}
      </section>

      {tasks.length > 0 && (
        <section className="goal-sec">
          <h3>Nhiệm vụ của mục tiêu này ({tasks.length})</h3>
          {tasks.map((t) => (
            <div key={t.id} className="goal-task">
              <div className="row-between">
                <b>{t.title}</b>
                <StatusBadge status={t.status} />
              </div>
              <div className="muted small">
                {personName(state, t.assigneeId)} · hạn {fmtDate(t.due)}
              </div>
              {t.report?.result && <div className="small">Kết quả: {t.report.result}</div>}
              {t.report?.proofs?.length > 0 && <ProofList proofs={t.report.proofs} />}
            </div>
          ))}
        </section>
      )}
      {requests.length > 0 && (
        <section className="goal-sec">
          <h3>Yêu cầu hỗ trợ ({requests.length})</h3>
          {requests.map((q) => (
            <SupportRow key={q.id} q={q} compact />
          ))}
        </section>
      )}
      <details className="goal-sec">
        <summary>Lịch sử thực hiện</summary>
        <WorkLog code={code} no={no} a={a} />
      </details>
      {modal && (
        <WorkModal
          mode={modal.mode}
          c={modal.c}
          onClose={(saved) => {
            setModal(null)
            if (modal.done && saved === true) onClose()
          }}
        />
      )}
      {leaving && <DiscardModal onDiscard={discard} onClose={() => setLeaving(false)} />}
    </Modal>
  )
}
