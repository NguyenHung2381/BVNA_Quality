import { useRef, useState } from 'react'
import { CalendarRange, Check, ChevronDown, Lock, Pencil, Plus, Settings, Trash2, Unlock } from 'lucide-react'
import { useStore, useMe, canManageAll, personName, saveBlock } from '../store'
import { ROUND_PLAN, STANDARDS, TCCS_VERSION } from '../data/catalog'
import { officialStats, roundBlock } from '../lib/dossier'
import { respProgress } from '../lib/resp'
import { isOwnMilestone, milestoneOf } from '../lib/roadmap'
import { fmtDate, fmtDateTime, hospitalStats, passIssue, passOf, passText, targetTotals, todayISO } from '../lib/rules'
import { canOpen } from '../lib/view'
import { ask, say, DateInput, Field, Modal, NoteModal, useDropdown, Options, ModalFoot, Select, need } from './ui'

const STATUS = { draft: ['Dự thảo', 's-review'], open: ['Đang mở', 'b-dat'], closed: ['Đã chốt', 'b-kad'] }
const TARGET = { 1: 'Mức 1', 2: 'Mức 1 và 2', 3: 'Cả ba mức' }
// Cách tính tỷ lệ của từng mức theo mục 5.4
const PASS_HINT = { 1: 'Tính trên tiêu chí Mức 1.', 2: 'Tính chung tiêu chí Mức 1 và 2.', 3: 'Tính trên tiêu chí Mức 3; Mức 1 và 2 phải Đạt hết.' }
const levels = (r) => [1, 2, 3].filter((l) => l <= (r.target || 3))

// Ô chọn kỳ đang làm việc ở thanh trên cùng; người có quyền thì có lối vào trang cấu hình kỳ
export function RoundPicker() {
  const { state, api } = useStore()
  const me = useMe()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const panel = useRef(null)
  useDropdown(open, setOpen, box, panel)
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (!open) return setOpen(true)
    const stops = [...box.current.querySelectorAll('button, a')]
    stops[stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }

  return (
    <div className="picker-anchor round-pick" ref={box} onKeyDown={onKeyDown}>
      <button type="button" className={`round-pill ${open ? 'open' : ''}`} aria-expanded={open} aria-label={`Kỳ đánh giá: ${round ? `${round.name}, ${STATUS[round.status][0]}` : 'chưa có kỳ'}`} title={round?.name} onClick={() => setOpen(!open)}>
        <CalendarRange size={16} />
        <b className="ellipsis">{round?.name || 'Chưa có kỳ'}</b>
        {round && <span className={`badge ${STATUS[round.status][1]}`}>{STATUS[round.status][0]}</span>}
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="picker-panel" ref={panel}>
          <div className="pop-head">Chọn kỳ làm việc</div>
          <div className="picker-list">
            {state.rounds.map((r) => {
              const on = r.id === state.activeRoundId
              return (
                <button key={r.id} type="button" className={`pop-item ${on ? 'on' : ''}`} aria-current={on || undefined} onClick={() => (setOpen(false), on || api.setActiveRound(r.id))}>
                  <Check size={16} className="round-check" />
                  <span className="grow">
                    <b>{r.name}</b>
                    <span className="muted small">
                      {r.kind === 'assign' ? 'Giao trách nhiệm' : `Đánh giá ${TARGET[r.target || 3].toLowerCase()}`} · {r.start && `${fmtDate(r.start)} – `}
                      {fmtDate(r.date) || 'chưa đặt hạn'}
                    </span>
                  </span>
                  <span className={`badge ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
                </button>
              )
            })}
          </div>
          {canOpen(state, me, '/rounds') && (
            <a className="pop-item round-manage" href="#/rounds" onClick={() => setOpen(false)}>
              <Settings size={16} /> Cấu hình kỳ đánh giá
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export default function Rounds() {
  const { state, api } = useStore()
  const me = useMe()
  const admin = canManageAll(me)
  const [edit, setEdit] = useState(null)
  const [move, setMove] = useState(null) // { r, to }

  return (
    <section className="card">
      <div className="card-head">
        <p className="muted small">Bắt đầu bằng đợt phân loại, giao trách nhiệm; sau đó mỗi kỳ đánh giá chọn mức, tỷ lệ cần đạt và lưu kết quả riêng để so sánh. Phòng QLCL lập dự thảo rồi mở kỳ. Chốt kỳ khi hồ sơ đã phê duyệt xong.</p>
        {admin && (
          <button className="btn primary" onClick={() => setEdit({ kind: '', name: '', start: todayISO(), date: '', target: 3, scope: 'Toàn viện', basis: '', version: TCCS_VERSION, copyFrom: state.rounds.find((r) => r.id === state.activeRoundId)?.kind === 'assign' ? '' : state.activeRoundId })}>
            <Plus size={16} /> Tạo kỳ mới
          </button>
        )}
      </div>
      <table className="table stack">
        <thead>
          <tr>
            <th>Kỳ</th>
            <th>Thời gian</th>
            <th className="num">Tiêu chí đã chấm</th>
            <th className="num">Hồ sơ đã duyệt</th>
            <th>Trạng thái</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {state.rounds.map((r) => {
            const o = officialStats(state, STANDARDS, r.id)
            const p = r.kind === 'assign' && respProgress(state, r.id)
            const t = targetTotals(hospitalStats(state.assessments[r.id], state.overrides, r.id), r)
            return (
              <tr key={r.id} className={r.id === state.activeRoundId ? 'row-active' : ''}>
                <td>
                  <b>{r.name}</b> {r.id === state.activeRoundId && <span className="badge s-doing">đang làm việc</span>}
                  <div className="muted small">
                    Phạm vi: {r.scope || 'Toàn viện'}. {p ? 'Phân loại, giao trách nhiệm khoa/phòng, không chấm điểm' : `Đánh giá ${TARGET[r.target || 3].toLowerCase()}`}. {r.version || TCCS_VERSION}
                    {r.basis && `. Căn cứ: ${r.basis}`}
                    {milestoneOf(r) && `. Mốc: ${state.milestones.find((m) => m.id === milestoneOf(r))?.title || ''}`}
                  </div>
                  {!p && <div className="muted small">Cần đạt: {levels(r).map((l) => `Mức ${l} ${passText(passOf(r)[l])}`).join('; ')}</div>}
                  {r.history?.length > 0 && (
                    <details className="small">
                      <summary className="muted">Lịch sử</summary>
                      {r.history.map((h, i) => (
                        <div key={i}>
                          {fmtDateTime(h.at)}: {personName(state, h.by)} {h.reopen ? 'mở lại' : { draft: 'lập dự thảo', open: 'mở', closed: 'chốt' }[h.status]}
                          {h.note && ` (${h.note})`}
                        </div>
                      ))}
                    </details>
                  )}
                </td>
                <td className="small" data-label="Thời gian">
                  {r.start && `${fmtDate(r.start)} đến `}
                  {fmtDate(r.date) || 'chưa đặt hạn'}
                </td>
                {p ? (
                  <td className="num" colSpan={2} data-label="Phân công">
                    <a href="#/assign?gap=todo">
                      {p.total - p.left.length}/{p.total} tiêu chuẩn đã đủ phân công
                    </a>
                  </td>
                ) : (
                  <>
                    <td className="num" data-label="Tiêu chí đã chấm">
                      {t.total - t.chua}/{t.total}
                    </td>
                    <td className="num" data-label="Hồ sơ đã duyệt">
                      {o.approved}/{o.total}
                    </td>
                  </>
                )}
                <td data-label="Trạng thái">
                  <span className={`badge ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
                </td>
                <td className="nowrap">
                  {r.id !== state.activeRoundId && (
                    <button className="btn sm" onClick={() => api.setActiveRound(r.id)}>
                      Chọn
                    </button>
                  )}
                  {admin && r.status === 'draft' && (
                    <button className="btn sm primary" onClick={() => setMove({ r, to: 'open' })}>
                      Mở kỳ
                    </button>
                  )}
                  {admin && (
                    <>
                      {r.status !== 'draft' && (
                        <button className="icon-btn" title={r.status === 'closed' ? 'Mở lại kỳ' : 'Chốt kỳ'} aria-label={r.status === 'closed' ? 'Mở lại kỳ' : 'Chốt kỳ'} onClick={() => setMove({ r, to: r.status === 'closed' ? 'open' : 'closed' })}>
                          {r.status === 'closed' ? <Unlock size={15} /> : <Lock size={15} />}
                        </button>
                      )}
                      {r.status !== 'closed' && (
                        <button className="icon-btn" title="Sửa kỳ" aria-label="Sửa kỳ" onClick={() => setEdit(r)}>
                          <Pencil size={15} />
                        </button>
                      )}
                      <button className="icon-btn subtle" title="Xóa kỳ" aria-label="Xóa kỳ" onClick={async () => (await ask('Xóa kỳ', `Xóa kỳ "${r.name}" cùng toàn bộ kết quả và hồ sơ của kỳ? Không thể hoàn tác.`, { danger: true })) && api.deleteRound(r.id)}>
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {edit && <RoundModal round={edit} onClose={() => setEdit(null)} />}
      {move && <MoveModal {...move} onClose={() => setMove(null)} />}
    </section>
  )
}

function MoveModal({ r, to, onClose }) {
  const { state, api } = useStore()
  const reopen = r.status === 'closed'
  const block = to === 'closed' && roundBlock(state, r)
  if (block)
    return (
      <Modal
        title={`Chưa chốt được kỳ "${r.name}"`}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Đóng
            </button>
            <button
              className="btn primary"
              onClick={() => {
                api.setActiveRound(r.id)
                location.hash = '/review'
                onClose()
              }}
            >
              Xem hồ sơ
            </button>
          </>
        }
      >
        <p>{block}. Tiêu chuẩn không làm trong kỳ này thì ghi Không áp dụng kèm căn cứ.</p>
      </Modal>
    )
  const p = r.kind === 'assign' && respProgress(state, r.id)
  const warn = p && p.left.length > 0 && `Còn ${p.left.length}/${p.total} tiêu chuẩn chưa đủ phân công.`
  return (
    <NoteModal
      title={`${to === 'closed' ? 'Chốt' : reopen ? 'Mở lại' : 'Mở'} kỳ "${r.name}"`}
      label={reopen ? 'Lý do, số quyết định mở lại' : to === 'open' ? 'Căn cứ, số quyết định mở kỳ' : 'Căn cứ, ghi chú'}
      hint={(to === 'closed' && warn) || ''}
      required={to === 'open'}
      onSave={(note) => api.updateRound(r.id, { status: to }, note)}
      onClose={onClose}
    />
  )
}

// Thời gian, mức phải đánh giá, tỷ lệ cần đạt, kỳ sao chép; dùng cả khi lập đợt ngay trong mốc lộ trình. set(k) trả về hàm nhận sự kiện của ô nhập
export function RoundFields({ r, set }) {
  const { state } = useStore()
  const assign = r.kind === 'assign'
  return (
    <>
      <Field label="Bắt đầu">
        <DateInput value={r.start || ''} onChange={set('start')} />
      </Field>
      <Field label={assign ? 'Hạn hoàn thành *' : 'Hạn gửi hồ sơ *'}>
        <DateInput value={r.date} onChange={set('date')} />
      </Field>
      {!assign && (
        <Field label="Mức phải đánh giá" full hint="Tiêu chí thuộc các mức này phải có kết quả và căn cứ thì mới gửi được hồ sơ.">
          <Select value={r.target || 3} onChange={set('target')}>
            <Options items={Object.entries(TARGET)} />
          </Select>
        </Field>
      )}
      {!assign &&
        levels(r).flatMap((l) =>
          [
            ['pass', `Mức ${l}: Đạt tối thiểu (%)`, `${PASS_HINT[l]} Bỏ trống: 80%.`],
            ['fail', `Mức ${l}: Không đạt tối đa (%)`, 'Bỏ trống: 5%; nếu đã đặt % Đạt thì không xét.'],
          ].map(([k, label, hint]) => (
            <Field key={k + l} label={label} hint={hint}>
              <input
                type="number"
                min={k === 'pass' ? 1 : 0}
                max={100}
                value={r[k]?.[l] ?? ''}
                onChange={(e) => {
                  const { [l]: _, ...rest } = r[k] || {}
                  set(k)({ target: { value: e.target.value ? { ...rest, [l]: Number(e.target.value) } : rest } })
                }}
              />
            </Field>
          )),
        )}
      {!assign && passIssue(r) && (
        <div className="full small tone-text-critical" role="alert">
          {passIssue(r)}.
        </div>
      )}
      {!r.id && !assign && (
        <Field label="Sao chép kết quả từ">
          <Select value={r.copyFrom} onChange={set('copyFrom')}>
            <option value="">— Bắt đầu trống —</option>
            <Options items={state.rounds.filter((x) => x.kind !== 'assign')} />
          </Select>
        </Field>
      )}
    </>
  )
}

export function RoundModal({ round, onClose }) {
  const { state, api } = useStore()
  const [r, setR] = useState(round)
  const set = (k) => (e) => setR({ ...r, [k]: e.target.value })
  const assign = r.kind === 'assign'
  return (
    <Modal
      title={round.id ? 'Sửa kỳ đánh giá' : 'Lập kỳ đánh giá mới'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!r.name.trim() && 'tên kỳ', !r.date && (assign ? 'hạn hoàn thành' : 'hạn gửi hồ sơ')) || (r.start > r.date ? 'Ngày bắt đầu đang sau hạn' : passIssue(r))}
          onClick={() => {
            const next = { ...r, target: Number(r.target) }
            if (round.id) {
              const block = saveBlock('rounds', next, round)
              if (block) return say(block)
              const { name, start, date, target, pass, fail, basis, scope, milestone } = next
              api.updateRound(round.id, { name, start, date, ...(!assign && { target, pass, fail }), basis, scope, ...(milestone != null && { milestone }) })
            } else api.addRound(assign ? { ...next, copyFrom: '' } : next)
            onClose()
          }}
        >
          {round.id ? 'Lưu' : 'Lập dự thảo'}
        </ModalFoot>
      }
    >
      <div className="form-grid">
        {!round.id && (
          <Field label="Loại" full hint={assign ? 'Hoàn tất thẻ Phân công của từng tiêu chuẩn: phạm vi áp dụng, đơn vị chủ trì, hỗ trợ, lãnh đạo, thời hạn, khoa xác nhận và đầu mối. Không chấm điểm.' : ''}>
            <Select value={r.kind} onChange={set('kind')}>
              <option value="">Đánh giá theo mức</option>
              <option value="assign">Phân loại, giao trách nhiệm (đợt ban đầu)</option>
            </Select>
          </Field>
        )}
        <Field label="Tên kỳ *" full>
          <input value={r.name} onChange={set('name')} placeholder={assign ? 'VD: Phân loại, giao trách nhiệm' : 'VD: Đánh giá Mức 1 – 11/2027'} autoFocus />
        </Field>
        <RoundFields r={r} set={set} />
        {!assign && (
          <Field label="Mốc lộ trình" hint="Tiến độ của mốc này ở Lộ trình tính theo kỳ đang lập.">
            <Select value={milestoneOf(r)} onChange={set('milestone')}>
              <option value="">Không gắn mốc</option>
              <Options items={state.milestones.filter((m) => ROUND_PLAN[m.id] || isOwnMilestone(m.id)).map((m) => [m.id, `${m.label || fmtDate(m.due)}: ${m.title}`])} />
            </Select>
          </Field>
        )}
        <Field label="Phiên bản tiêu chuẩn">
          <input value={r.version || TCCS_VERSION} readOnly />
        </Field>
        <Field label="Phạm vi">
          <input value={r.scope ?? 'Toàn viện'} onChange={set('scope')} placeholder="VD: Toàn viện, hoặc cơ sở, khối đánh giá" />
        </Field>
        <Field label="Căn cứ" full>
          <input value={r.basis || ''} onChange={set('basis')} placeholder="VD: Kế hoạch số …/KH-BV ngày …" />
        </Field>
      </div>
    </Modal>
  )
}
