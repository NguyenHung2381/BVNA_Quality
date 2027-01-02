import { useState } from 'react'
import { Check, Send, Undo2, X } from 'lucide-react'
import { Modal, Field, NoteModal, Options, ModalFoot, Select, need, Why } from './ui'
import RespModal from './RespModal'
import { useStore, useMe, canSetLead, isUnitHead, unitName, personName } from '../store'
import { STD_BY_CODE } from '../data/catalog'
import { ACK, SUPPORT_ACK, ackDue, isUnsent, leaderOf, needsAck, parseKey, resolveResp, respAt, scopeLabel, supportAckOf } from '../lib/resp'
import { critsOf, fmtDate, fmtDateTime, todayISO } from '../lib/rules'

// Trạng thái gửi, nhận của khoa chủ trì cho 1 phạm vi + nút Gửi, Xử lý (QLCL), Nhận / Trả lại (trưởng khoa)
export default function AckControl({ respKey, compact }) {
  const { state, api } = useStore()
  const me = useMe()
  const [modal, setModal] = useState(null)
  const r = respAt(state, respKey)
  const { lead, ack, ackStatus } = r
  if (!lead) return <span className="badge b-chua">Chưa có khoa chủ trì</span>
  const isHead = isUnitHead(me, { lead })
  const due = ackDue(r)
  const title = ack
    ? `${ACK[ackStatus].label} · ${personName(state, ack.by)} · ${fmtDateTime(ack.at)}${ack.note ? ` — ${ack.note}` : ''}`
    : due
      ? `Gửi ${fmtDateTime(r.sent.at)}, khoa cần nhận hoặc trả lại trước ${fmtDate(due)}`
      : 'Phòng QLCL chưa gửi phân công này cho khoa'

  return (
    <span className="ack">
      <span className={`badge ${isUnsent(r) ? 'b-chua' : due && due < todayISO() ? 's-overdue' : ACK[ackStatus].cls}`} title={title}>
        {isUnsent(r) ? 'Chưa gửi' : ACK[ackStatus].label}
        {due && (due < todayISO() ? `, quá hạn ${fmtDate(due)}` : !compact && `, hạn ${fmtDate(due)}`)}
      </span>
      {canSetLead(me) && isUnsent(r) && (
        <button type="button" className="btn sm" onClick={() => (leaderOf(state, parseKey(respKey).code) ? api.sendResp([respKey]) : setModal('leader'))} title="Gửi phân công cho khoa, bắt đầu tính hạn nhận">
          <Send size={13} /> Gửi
        </button>
      )}
      {/* detail: bấm đúp nút Gửi thì lần bấm thứ hai rơi vào nút này, bỏ qua */}
      {isHead && needsAck(r) && (
        <button type="button" className="btn sm" onClick={(e) => e.detail < 2 && api.ackResp(respKey, 'accepted')} title="Khoa chủ trì xác nhận nhận phạm vi này">
          <Check size={13} /> Nhận
        </button>
      )}
      {isHead && !isUnsent(r) && ackStatus !== 'transfer' && !ack?.kept && (
        <button type="button" className="btn sm ghost" onClick={() => setModal('return')} title="Trả lại Phòng QLCL cả phạm vi hoặc một số tiêu chí không phù hợp">
          <Undo2 size={13} /> Trả lại
        </button>
      )}
      {canSetLead(me) && ackStatus === 'transfer' && (
        <button type="button" className="btn sm primary" onClick={() => setModal('resolve')}>
          Xử lý
        </button>
      )}
      {modal === 'leader' && <RespModal respKey={respKey} onClose={() => setModal(null)} />}
      {modal === 'return' && <ReturnModal respKey={respKey} onClose={() => setModal(null)} />}
      {modal === 'resolve' && <ResolveModal respKey={respKey} onClose={() => setModal(null)} />}
    </span>
  )
}

// Khoa hỗ trợ unit nhận hoặc từ chối phạm vi này: trạng thái + nút của trưởng khoa đó. Khoa chủ trì vẫn làm bình thường
export function SupportAck({ respKey, unit }) {
  const { state, api } = useStore()
  const me = useMe()
  const [declining, setDeclining] = useState(false)
  const ack = supportAckOf(state, respAt(state, respKey), unit)
  const { label, cls } = SUPPORT_ACK[ack?.status || 'none']
  const isHead = isUnitHead(me, { lead: unit })
  return (
    <span className="ack">
      <span className={`badge ${cls}`} title={ack ? `${personName(state, ack.by)} · ${fmtDateTime(ack.at)}${ack.note ? ` — ${ack.note}` : ''}` : undefined}>
        {label}
      </span>
      {isHead && ack?.status !== 'accepted' && (
        <button type="button" className="btn sm" onClick={() => api.ackSupport([respKey], 'accepted')} title="Khoa nhận hỗ trợ phạm vi này">
          <Check size={13} /> Nhận
        </button>
      )}
      {isHead && !ack && (
        <button type="button" className="btn sm ghost" onClick={() => setDeclining(true)} title="Từ chối hỗ trợ phạm vi này, phải ghi lý do">
          <X size={13} /> Từ chối
        </button>
      )}
      {declining && (
        <NoteModal
          title={`Từ chối hỗ trợ ${scopeLabel(respKey)}`}
          label="Lý do"
          hint="Phòng QLCL xem lý do để đổi khoa hỗ trợ. Khoa chủ trì vẫn làm bình thường."
          yes="Từ chối"
          required
          onSave={(note) => api.ackSupport([respKey], 'rejected', note)}
          onClose={() => setDeclining(false)}
        />
      )}
    </span>
  )
}

// Các khoa hỗ trợ của phạm vi, khoa nào đã nhận, từ chối. Xác nhận chỉ hiện ở cấp nơi khoa được thêm
export function SupportUnits({ respKey }) {
  const { state } = useStore()
  const me = useMe()
  const r = respAt(state, respKey)
  if (!r.support.length) return <span className="muted">—</span>
  const own = isUnsent(r) ? [] : r.support.filter((u) => r.supportKey[u] === respKey)
  const by = (status) => own.filter((u) => supportAckOf(state, r, u)?.status === status)
  const names = r.support.map((u) => unitName(state, u)).join(', ')
  const mine = own.includes(me.unitId)
  return (
    <>
      <span className={`mx-support-in ${r.support.some((u) => r.supportKey[u] === respKey) ? '' : 'mx-inherit'}`} title={names}>
        {names}
      </span>
      {own.length > (mine ? 1 : 0) && (
        <div className="muted small">
          {by('accepted').length}/{own.length} khoa đã nhận
        </div>
      )}
      {mine && <SupportAck respKey={respKey} unit={me.unitId} />}
      {by('rejected').map((u) => (
        <div key={u} className="small tone-text-critical">
          {mine && u === me.unitId ? 'Lý do' : `${unitName(state, u)} từ chối`}: {supportAckOf(state, r, u).note}
        </div>
      ))}
    </>
  )
}

// Yêu cầu QLCL ghi khi phân công. Hạn hiện ở chỗ hạn của mục tiêu.
export function ReqNote({ req }) {
  if (!req.note && !req.proof) return null
  return (
    <div className="req-note small">
      <b>Yêu cầu của Phòng QLCL</b>
      {req.note && <div>Việc cần làm: {req.note}</div>}
      {req.proof && <div>Minh chứng cần có: {req.proof}</div>}
    </div>
  )
}

function UnitSelect({ label, hint, value, onChange, lead }) {
  const { state } = useStore()
  return (
    <Field label={label} hint={hint} full>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Chọn khoa —</option>
        <Options items={state.units.filter((u) => u.id !== lead)} />
      </Select>
    </Field>
  )
}

// Khoa trả lại cả phạm vi, hoặc chọn từng tiêu chí không phù hợp kèm lý do và nhận phần còn lại
function ReturnModal({ respKey, onClose }) {
  const { state, api } = useStore()
  const p = parseKey(respKey)
  const { lead } = respAt(state, respKey)
  // tiêu chí đi theo phạm vi này, chưa bị trả lại
  const crits = p.scope === 'crit' ? [] : critsOf(STD_BY_CODE[p.code], state.overrides, state.activeRoundId).filter((c) => resolveResp(state, p.code, c.level, c.no).ackKey === respKey)
  const [some, setSome] = useState(crits.length > 1)
  const [notes, setNotes] = useState({}) // { [số tiêu chí]: lý do }, có khóa là đã chọn
  const [note, setNote] = useState('')
  const [to, setTo] = useState('')
  const items = Object.entries(notes).map(([no, x]) => ({ no: Number(no), note: x.trim() }))
  const why = !some ? need(!note.trim() && 'lý do') : !items.length ? 'Chưa chọn tiêu chí nào' : items.every((x) => x.note) ? '' : 'Có tiêu chí chưa ghi lý do'
  const toggle = (no) =>
    setNotes(({ [no]: had, ...rest }) => (had === undefined ? { ...rest, [no]: '' } : rest))
  return (
    <Modal
      wide={some}
      title={`Trả lại ${scopeLabel(respKey)}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={why}
          onClick={() => {
            if (some) api.returnCrits(respKey, items, to)
            else api.ackResp(respKey, 'transfer', { note: note.trim(), ...(to && { to }) })
            onClose()
          }}
        >
          {some ? `Trả lại ${items.length} tiêu chí, nhận phần còn lại` : 'Trả lại'}
        </ModalFoot>
      }
    >
      <p className="muted small">Phòng QLCL sẽ chuyển cho khoa khác hoặc giữ nguyên kèm lý do. Phần trả lại chưa phải làm trong lúc chờ.</p>
      {crits.length > 1 && (
        <div className="seg-ctl">
          <button type="button" className={some ? 'on' : ''} onClick={() => setSome(true)}>
            Một số tiêu chí
          </button>
          <button type="button" className={some ? '' : 'on'} onClick={() => setSome(false)}>
            Cả phạm vi ({crits.length} tiêu chí)
          </button>
        </div>
      )}
      <div className="form-grid">
        {some ? (
          <div className="field full">
            <span className="field-label">Tiêu chí không phù hợp và lý do *</span>
            <div className="scroll-360">
              {crits.map((c) => (
                <div key={c.no} className="return-crit">
                  <label className="check-row">
                    <input type="checkbox" checked={c.no in notes} onChange={() => toggle(c.no)} />
                    <span>
                      <b>{c.no}.</b> {c.text}
                    </span>
                  </label>
                  {c.no in notes && <input value={notes[c.no]} onChange={(e) => setNotes({ ...notes, [c.no]: e.target.value })} aria-label={`Lý do trả lại tiêu chí ${c.no}`} placeholder="Lý do không phù hợp" autoFocus />}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <Field label="Lý do *" full>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: nội dung kiosk, QR thuộc chuyên môn CNTT" />
          </Field>
        )}
        <UnitSelect label="Gợi ý khoa phù hợp hơn (không bắt buộc)" value={to} onChange={setTo} lead={lead} />
      </div>
    </Modal>
  )
}

// QLCL xử lý phần khoa trả lại: chuyển khoa khác, hoặc giữ nguyên kèm lý do
function ResolveModal({ respKey, onClose }) {
  const { state, api } = useStore()
  const { lead, ack } = respAt(state, respKey)
  const [to, setTo] = useState(ack.to || '')
  const [note, setNote] = useState('')
  const run = (arg) => {
    api.resolveTransfer(respKey, arg)
    onClose()
  }
  return (
    <Modal
      title={`Xử lý phần trả lại: ${scopeLabel(respKey)}`}
      onClose={onClose}
      footer={
        <>
          <Why>{[!note.trim() && 'Ghi ý kiến để giữ nguyên', !to && 'Chọn khoa để chuyển'].filter(Boolean).join('. ')}</Why>
          <button type="button" className="btn" disabled={!note.trim()} onClick={() => run({ note: note.trim() })}>
            Giữ nguyên {unitName(state, lead)}
          </button>
          <button type="button" className="btn primary" disabled={!to} onClick={() => run({ to, note: note.trim() })}>
            Chuyển và gửi khoa mới
          </button>
        </>
      }
    >
      <div className="callout small">
        <b>
          {unitName(state, lead)}, {personName(state, ack.by)}:
        </b>{' '}
        {ack.note}
      </div>
      <div className="form-grid">
        <UnitSelect label="Chuyển sang khoa" hint={ack.to && `Khoa gợi ý: ${unitName(state, ack.to)}`} value={to} onChange={setTo} lead={lead} />
        <Field label="Ý kiến của Phòng QLCL" hint="Bắt buộc khi giữ nguyên. Khoa thấy ý kiến này và phải nhận." full>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
