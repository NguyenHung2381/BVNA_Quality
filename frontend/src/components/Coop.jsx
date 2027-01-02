// Phần làm chung của một tiêu chí: khoa hỗ trợ nộp phần của mình và xác nhận kết quả, khoa khác chấm độc lập, Phòng QLCL quyết định khi lệch nhau
import { useState } from 'react'
import { Check, Gavel, Send, X } from 'lucide-react'
import { useStore, useMe, canSetLead, personName, unitName } from '../store'
import { STD_BY_CODE, critKey } from '../data/catalog'
import { GRADE, canAgree, canCoop, canDecide, conflictOf, coopItem, coopList, isBlind, othersOf, rulesOf } from '../lib/coop'
import { cleanReport, normReport, reportBlock } from '../lib/report'
import { same } from '../lib/records'
import { isUnsent, respAt, supportAckOf } from '../lib/resp'
import { RESULTS, critsOf, fmtDate, passBlock } from '../lib/rules'
import { SupportAck } from './AckControl'
import { ReportForm, ReportView, useReportFiles } from './Report'
import { ask, DiscardModal, Field, Modal, ModalFoot, NoteModal, ResultBadge, ResultPicker, need } from './ui'

// r: phân công của tiêu chí (resolveResp); a: kết quả kỳ này
export default function CoopBlock({ code, cr, r, a }) {
  const { state, api } = useStore()
  const me = useMe()
  const [modal, setModal] = useState(null) // submit | refuse | decide
  const { no } = cr
  const round = state.rounds.find((x) => x.id === state.activeRoundId)
  const list = coopList(state, code, no)
  // quy tắc chỉ xét tiêu chí thuộc mức kỳ này phải đánh giá
  const rules = cr.level <= (round?.target || 3) ? rulesOf(state, code) : { support: 'none', grade: 'lead' }
  const double = rules.grade === 'double'
  if (!round || round.kind === 'assign' || (!list.length && !double)) return null
  const conflict = conflictOf(state, code, no)
  const lbl = `tiêu chí ${code}.${no}`
  // các tiêu chí khoa chủ trì đã chấm mà khoa tôi chưa xác nhận hay phản đối kết quả hiện tại
  const graded = state.assessments[state.activeRoundId] || {}
  const open = rules.grade !== 'confirm' ? [] : critsOf(STD_BY_CODE[code], state.overrides, state.activeRoundId).filter((c) => canAgree(state, me, me.unitId, code, c.no) && coopItem(state, me.unitId, code, c.no)?.agree?.result !== graded[critKey(code, c.no)].result).map((c) => c.no)
  const agreeAll = async () => {
    const by = Object.entries(RESULTS).flatMap(([k, { label }]) => {
      const nos = open.filter((n) => graded[critKey(code, n)].result === k)
      return nos.length ? [`${label}: tiêu chí ${nos.join(', ')}`] : []
    })
    if (await ask(`Xác nhận ${open.length} tiêu chí của ${code}`, `Khoa bạn đồng ý với kết quả khoa chủ trì đã chấm. ${by.join('. ')}.`, { yes: 'Xác nhận' })) api.agreeCoop(me.unitId, code, open, { ok: true, seen: open.map((n) => graded[critKey(code, n)].result) })
  }

  return (
    <section className="callout-plain" aria-label={`Làm chung ${lbl}`}>
      {list.length > 0 && (
        <>
          <b className="small">Khoa hỗ trợ</b>
          {(rules.support === 'done' || rules.grade === 'confirm') && (
            <div className="muted small">Trước khi gửi hồ sơ, khoa hỗ trợ phải {[rules.support === 'done' && 'nộp phần của mình', rules.grade === 'confirm' && 'xác nhận kết quả'].filter(Boolean).join(' và ')}.</div>
          )}
          {list.map(({ unit, ack, x }) => {
            const key = r.supportKey[unit]
            const now = x?.agree?.result === a.result && x?.agree
            const agree = canAgree(state, me, unit, code, no)
            return (
              <div key={unit} className="support-row compact" role="group" aria-label={unitName(state, unit)}>
                <div className="grow">
                  <div className="chips">
                    <b>{unitName(state, unit)}</b>
                    {isUnsent(respAt(state, key)) ? <span className="badge b-chua">Chưa gửi phân công</span> : <SupportAck respKey={key} unit={unit} />}
                    {ack !== 'rejected' && <span className={`badge ${x?.doneAt ? 's-done' : 'b-chua'}`}>{x?.doneAt ? `Đã nộp ${fmtDate(x.doneAt)}` : 'Chưa nộp'}</span>}
                    {ack !== 'rejected' && rules.grade === 'confirm' && a.result && (
                      <span className={`badge ${now ? (now.ok ? 's-done' : 's-overdue') : 's-review'}`}>{now ? (now.ok ? `Xác nhận ${RESULTS[a.result].label}` : 'Không đồng ý') : x?.agree ? 'Cần xác nhận lại' : 'Chờ xác nhận'}</span>
                    )}
                  </div>
                  {ack === 'rejected' && <div className="small tone-text-critical">Lý do từ chối: {supportAckOf(state, r, unit).note}</div>}
                  {rules.grade === 'confirm' && x?.agree && (
                    <div className="muted small">
                      {personName(state, x.agree.by)}, {fmtDate(x.agree.at)}: {x.agree.ok ? 'xác nhận' : 'không đồng ý'} kết quả {RESULTS[x.agree.result]?.label}
                      {x.agree.note && `. ${x.agree.ok ? 'Ghi chú' : 'Lý do'}: ${x.agree.note}`}
                    </div>
                  )}
                  {x?.doneAt && (
                    <details className="small">
                      <summary>Phần đã nộp, minh chứng của khoa</summary>
                      <ReportView value={normReport(x.report)} />
                    </details>
                  )}
                </div>
                <span className="work-actions">
                  {canCoop(state, me, unit, code, no) && (
                    <button type="button" className={`btn sm ${x?.doneAt ? '' : 'primary'}`} onClick={() => setModal('submit')}>
                      <Send size={13} /> {x?.doneAt ? 'Sửa phần hỗ trợ' : 'Nộp phần hỗ trợ'}
                    </button>
                  )}
                  {agree && !now?.ok && (
                    <button type="button" className="btn sm" aria-label={`Xác nhận kết quả ${RESULTS[a.result].label} ${lbl}`} onClick={() => api.agreeCoop(unit, code, [no], { ok: true, seen: [a.result] })}>
                      <Check size={13} /> Xác nhận {RESULTS[a.result].label}
                    </button>
                  )}
                  {agree && (!now || now.ok) && (
                    <button type="button" className="btn sm ghost" onClick={() => setModal('refuse')}>
                      <X size={13} /> Không đồng ý
                    </button>
                  )}
                </span>
              </div>
            )
          })}
          {open.length > 1 && (
            <button type="button" className="link-btn small" onClick={agreeAll}>
              Xác nhận cả {open.length} tiêu chí đang chờ khoa bạn
            </button>
          )}
        </>
      )}
      {double && <DoubleCheck code={code} no={no} a={a} conflict={conflict} sep={list.length > 0} />}
      {conflict && !conflict.decided && (
        <div className="cb-alert">
          <b>{double ? 'Kết quả hai khoa lệch nhau.' : 'Khoa hỗ trợ không đồng ý kết quả.'}</b> Khoa chủ trì chấm lại, hoặc Phòng QLCL quyết định kết quả cuối.
        </div>
      )}
      {conflict?.decided && (
        <div className="callout small">
          <b>Phòng QLCL quyết định: {RESULTS[a.decided.result].label}.</b> Lý do: {a.decided.note}{' '}
          <span className="muted">
            ({personName(state, a.decided.by)}, {fmtDate(a.decided.at)})
          </span>
        </div>
      )}
      {canDecide(state, me, code, no) && (
        <div className="chips">
          <button type="button" className="btn sm" onClick={() => setModal('decide')}>
            <Gavel size={13} /> {conflict.decided ? 'Đổi quyết định' : 'Quyết định kết quả cuối'}
          </button>
        </div>
      )}
      {modal === 'submit' && <CoopModal unit={me.unitId} code={code} no={no} onClose={() => setModal(null)} />}
      {modal === 'refuse' && (
        <NoteModal
          title={`Không đồng ý kết quả ${RESULTS[a.result]?.label}, ${lbl}`}
          label="Lý do"
          hint="Khoa chủ trì chấm lại, hoặc Phòng QLCL quyết định kết quả cuối."
          yes="Gửi"
          required
          onSave={(note) => api.agreeCoop(me.unitId, code, [no], { ok: false, note, seen: [a.result] })}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'decide' && <DecideModal code={code} no={no} a={a} onClose={() => setModal(null)} />}
    </section>
  )
}

// Hai khoa chấm độc lập: chỉ hiện kết quả của nhau khi cả hai đã chấm
function DoubleCheck({ code, no, a, conflict, sep }) {
  const { state } = useStore()
  const me = useMe()
  const others = othersOf(state, code, no, state.activeRoundId)
  const blind = isBlind(state, me, code, no, state.activeRoundId)
  const compared = !blind && a.result && others.some((x) => x.result)
  const differ = conflict?.against.length > 0
  return (
    <div className={sep ? 'pane-sep' : ''}>
      <div className="chips">
        <b className="small">{GRADE.double}</b>
        {compared && !conflict?.decided && <span className={`badge ${differ ? 's-overdue' : 's-done'}`}>{differ ? 'Lệch' : 'Khớp'}</span>}
      </div>
      {blind ? (
        <div className="small">
          Khoa bạn chấm độc lập tiêu chí này. Chấm ở trang <a href="#/unit-check?tab=fill">Khoa tự đánh giá</a> rồi mới thấy kết quả của khoa chủ trì.
        </div>
      ) : (
        // quyết định của Phòng QLCL ghi đè kết quả khoa chủ trì, kết quả cũ còn ở Lịch sử
        <div className="small">{conflict?.decided ? 'Kết quả cuối' : 'Khoa chủ trì'}: {a.result ? <ResultBadge result={a.result} /> : 'chưa chấm'}</div>
      )}
      {others.map((x) => (
        <div key={x.unit} className="small">
          {unitName(state, x.unit)}: {compared && x.result ? <ResultBadge result={x.result} /> : x.result || x.hidden ? 'đã chấm' : 'chưa chấm'}
          {compared && x.note && <span className="muted"> {x.note}</span>}
        </div>
      ))}
      {!others.length && (
        <div className="small tone-text-warning-ink">
          Chưa phân khoa chấm độc lập. {canSetLead(me) ? <a href="#/unit-check?tab=assign">Phân ở trang Khoa tự đánh giá</a> : 'Phòng QLCL phân khoa chấm.'}
        </div>
      )}
    </div>
  )
}

// Khoa hỗ trợ nộp phần của mình, có thể nộp cùng nội dung cho các tiêu chí khác của tiêu chuẩn mà khoa đang hỗ trợ
function CoopModal({ unit, code, no, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [base] = useState(() => normReport(coopItem(state, unit, code, no)?.report))
  const [rep, setRep] = useState(base)
  const [nos, setNos] = useState([no])
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const files = useReportFiles(base)
  const crits = critsOf(STD_BY_CODE[code], state.overrides, state.activeRoundId).filter((c) => c.no !== no && canCoop(state, me, unit, code, c.no))
  const report = cleanReport(rep)
  const discard = () => {
    files.discarded()
    onClose()
  }
  const dirty = busy || !same(report, cleanReport(base))
  const close = () => (dirty ? setLeaving(true) : discard())
  return (
    <Modal
      wide
      title={`Phần hỗ trợ của ${unitName(state, unit)}, tiêu chí ${code}.${no}`}
      onClose={close}
      dirty={dirty}
      footer={
        <ModalFoot
          onClose={close}
          why={busy ? 'Đang tải tệp lên…' : reportBlock(report)}
          onClick={() => {
            api.submitCoop(unit, code, nos, report)
            files.saved(report)
            onClose()
          }}
        >
          {nos.length > 1 ? `Nộp cho ${nos.length} tiêu chí` : 'Nộp'}
        </ModalFoot>
      }
    >
      <ReportForm value={rep} onChange={setRep} code={code} resultLabel="Kết quả phần khoa hỗ trợ" files={files} onBusy={setBusy} />
      {crits.length > 0 && (
        <div className="field flow-gap" role="group" aria-label="Nộp cùng nội dung cho tiêu chí khác">
          <span className="field-label">Nộp cùng nội dung cho tiêu chí khác khoa đang hỗ trợ</span>
          <div>
            <button type="button" className="link-btn small" onClick={() => setNos(nos.length > crits.length ? [no] : [no, ...crits.map((c) => c.no)])}>
              {nos.length > crits.length ? 'Bỏ chọn tất cả' : `Chọn tất cả ${crits.length} tiêu chí`}
            </button>
          </div>
          <div className="support-crit-list">
            {crits.map((c) => (
              <label key={c.no} className={`check-row ${nos.includes(c.no) ? 'on' : ''}`}>
                <input type="checkbox" checked={nos.includes(c.no)} onChange={() => setNos(nos.includes(c.no) ? nos.filter((n) => n !== c.no) : [...nos, c.no])} />
                <span>
                  <b>{c.no}.</b> {c.text}
                  {coopItem(state, unit, code, c.no)?.doneAt && <span className="tone-text-warning-ink"> (đã nộp, chọn thì thay bằng nội dung này)</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
      {leaving && <DiscardModal onDiscard={discard} onClose={() => setLeaving(false)} />}
    </Modal>
  )
}

function DecideModal({ code, no, a, onClose }) {
  const { state, api } = useStore()
  const [result, setResult] = useState(a.result)
  const [note, setNote] = useState('')
  return (
    <Modal
      title={`Quyết định kết quả cuối, tiêu chí ${code}.${no}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!note.trim() && 'lý do') || (result === 'dat' && passBlock(a, state.documents)?.text)}
          onClick={() => {
            api.decideCrit(code, no, result, note.trim())
            onClose()
          }}
        >
          Quyết định
        </ModalFoot>
      }
    >
      <div className="field">
        <span className="field-label">Kết quả cuối</span>
        <ResultPicker label="Kết quả cuối" value={result} onPick={setResult} />
      </div>
      <Field label="Lý do *" hint="Các khoa liên quan đều thấy lý do này.">
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
      </Field>
    </Modal>
  )
}
