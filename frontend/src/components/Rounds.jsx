import { useRef, useState } from 'react'
import { CalendarRange, Check, ChevronDown, Lock, Pencil, Plus, Settings, Trash2, Unlock } from 'lucide-react'
import { useStore, useMe, canManageAll, personName, saveBlock, uid } from '../store'
import { ROUND_PLAN, STANDARDS, TCCS_VERSION } from '../data/catalog'
import { GRADE, rulesIssue } from '../lib/coop'
import { officialStats, roundBlock, unscoredOf } from '../lib/dossier'
import { flowIssues } from '../lib/flow'
import { isUnsaved } from '../lib/flowdraft'
import { respProgress } from '../lib/resp'
import { isOwnMilestone, milestoneOf } from '../lib/roadmap'
import { fmtDate, fmtDateTime, hospitalStats, passIssue, passOf, passText, targetTotals, todayISO } from '../lib/rules'
import { canOpen } from '../lib/view'
import { ask, say, go, DateInput, Field, Modal, NoteModal, useDropdown, Options, ModalFoot, Select, need } from './ui'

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
                <button key={r.id} type="button" className={`pop-item ${on ? 'on' : ''}`} aria-current={on || undefined} onClick={() => (setOpen(false), on || api.setActiveRound(r.id), window.location.hash.startsWith('#/flow') && go('/flow'))}>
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
  const [rules, setRules] = useState(null)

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
                  {!p && (
                    <div className="small">
                      <a href={`#/flow?r=${r.id}`}>{r.flow ? `Quy trình riêng, ${r.flow.steps.length} bước` : admin && r.status !== 'closed' ? 'Các bước mặc định, vẽ quy trình riêng' : 'Các bước mặc định'}</a>
                    </div>
                  )}
                  {!p && (r.rules || (admin && r.status !== 'closed')) && (
                    <div className="small">
                      {r.rules && <span className="muted">Làm chung: {rulesText(r.rules)}. </span>}
                      <button type="button" className="link-btn" aria-label={`Quy tắc làm chung của kỳ ${r.name}`} onClick={() => setRules(r)}>
                        {!r.rules ? 'Đặt quy tắc làm chung' : admin && r.status !== 'closed' ? 'Sửa quy tắc' : 'Xem quy tắc'}
                      </button>
                    </div>
                  )}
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
      {rules && <RulesModal round={rules} readOnly={!admin || rules.status === 'closed'} onClose={() => setRules(null)} />}
    </section>
  )
}

const SUPPORT_RULE = { none: 'Không cần chờ khoa hỗ trợ', done: 'Mọi khoa hỗ trợ phải nộp xong phần của mình' }

// Một dòng tóm tắt quy tắc của kỳ
function rulesText({ support, grade, std = {} }) {
  const n = Object.keys(std).length
  return [support && 'chờ khoa hỗ trợ nộp xong mới gửi hồ sơ', grade && GRADE[grade].toLowerCase(), n && `${n} tiêu chuẩn đặt riêng`].filter(Boolean).join('; ')
}

// Quy tắc phối hợp giữa các khoa: cho cả kỳ và riêng từng tiêu chuẩn. Không đặt gì thì kỳ không có rules
function RulesModal({ round, readOnly, onClose }) {
  const { api } = useStore()
  const [r, setR] = useState(() => round.rules || {})
  const std = r.std || {}
  // giá trị trống thì bỏ hẳn trường đó
  const put = (o, k, v) => {
    const { [k]: _, ...rest } = o
    return v ? { ...rest, [k]: v } : rest
  }
  const setStd = (code, x) => setR({ ...r, std: put(std, code, x) })
  const unset = Object.keys(std).filter((code) => !Object.keys(std[code]).length)
  const double = r.grade === 'double' || Object.values(std).some((x) => x.grade === 'double')
  const save = () => {
    const next = Object.keys(std).length ? r : put(r, 'std')
    api.setRules(round.id, Object.keys(next).length ? next : undefined)
    onClose()
  }
  return (
    <Modal
      title={`Quy tắc làm chung, kỳ "${round.name}"`}
      onClose={onClose}
      footer={
        readOnly ? (
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        ) : (
          <ModalFoot onClose={onClose} why={unset.length ? `Chưa chọn quy tắc riêng cho ${unset.join(', ')}` : rulesIssue(r)} onClick={save}>
            Lưu
          </ModalFoot>
        )
      }
    >
      <fieldset disabled={readOnly} className="contents">
        <div className="form-grid">
          <Field label="Điều kiện gửi hồ sơ" full hint={r.support === 'done' ? 'Khoa chưa nhận hỗ trợ cũng tính là chưa xong; khoa đã từ chối thì không phải chờ.' : ''}>
            <Select value={r.support || ''} onChange={(e) => setR(put(r, 'support', e.target.value))}>
              <option value="">{SUPPORT_RULE.none}</option>
              <option value="done">{SUPPORT_RULE.done}</option>
            </Select>
          </Field>
          <Field label="Cách ra kết quả" full hint={r.grade ? 'Khi các khoa không thống nhất: khoa chủ trì chấm lại, hoặc Phòng QLCL quyết định kết quả cuối.' : ''}>
            <Select value={r.grade || ''} onChange={(e) => setR(put(r, 'grade', e.target.value))}>
              <Options items={Object.entries(GRADE).map(([k, label]) => [k === 'lead' ? '' : k, label])} />
            </Select>
          </Field>
        </div>
        {double && (
          <div className="callout small" role="status">
            Chấm độc lập: Phòng QLCL phải phân tiêu chí cho ít nhất một khoa khác ở trang <a href="#/unit-check?tab=assign">Khoa tự đánh giá</a>. Mỗi tiêu chí được chấm hai lần nên khối lượng chấm tăng.
          </div>
        )}
        <div className="field flow-gap">
          <span className="field-label">Tiêu chuẩn đặt riêng ({Object.keys(std).length})</span>
          {STANDARDS.filter((s) => std[s.code]).map(({ code, title }) => {
            const x = std[code]
            return (
              <div key={code} className="return-crit" role="group" aria-label={`Quy tắc riêng của ${code}`}>
                <div className="row-between">
                  <span className="grow">
                    <span className="code">{code}</span> {title}
                  </span>
                  {!readOnly && (
                    <button type="button" className="icon-btn subtle" title="Bỏ" aria-label={`Bỏ quy tắc riêng của ${code}`} onClick={() => setStd(code)}>
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
                <div className="form-grid">
                  <Select aria-label={`Điều kiện gửi hồ sơ của ${code}`} value={x.support || ''} onChange={(e) => setStd(code, put(x, 'support', e.target.value))}>
                    <option value="">Điều kiện gửi: theo kỳ</option>
                    <Options items={Object.entries(SUPPORT_RULE)} />
                  </Select>
                  <Select aria-label={`Cách ra kết quả của ${code}`} value={x.grade || ''} onChange={(e) => setStd(code, put(x, 'grade', e.target.value))}>
                    <option value="">Cách ra kết quả: theo kỳ</option>
                    <Options items={Object.entries(GRADE)} />
                  </Select>
                </div>
              </div>
            )
          })}
          {!readOnly && (
            <Select value="" aria-label="Thêm tiêu chuẩn đặt riêng" onChange={(e) => e.target.value && setStd(e.target.value, {})}>
              <option value="">Thêm tiêu chuẩn đặt riêng</option>
              <Options items={STANDARDS.filter((s) => !std[s.code]).map((s) => [s.code, `${s.code} ${s.title}`])} />
            </Select>
          )}
        </div>
      </fieldset>
    </Modal>
  )
}

function MoveModal({ r, to, onClose }) {
  const { state, api } = useStore()
  const reopen = r.status === 'closed'
  const gap = to === 'open' && (!reopen && isUnsaved(r) ? 'Sơ đồ quy trình của kỳ này còn thay đổi chưa lưu. Lưu hoặc bỏ thay đổi trước khi mở kỳ' : r.flow && flowIssues(r.flow, reopen ? undefined : state)[0]?.text)
  const block = gap || (to === 'closed' && roundBlock(state, r))
  if (block)
    return (
      <Modal
        title={`Chưa ${gap ? 'mở' : 'chốt'} được kỳ "${r.name}"`}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Đóng
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (!gap) api.setActiveRound(r.id)
                go(gap ? `/flow?r=${r.id}` : '/review')
                onClose()
              }}
            >
              {gap ? 'Sửa quy trình' : 'Xem hồ sơ'}
            </button>
          </>
        }
      >
        <p>
          {block}.{!gap && ' Tiêu chuẩn không làm trong kỳ này thì ghi Không áp dụng kèm căn cứ.'}
        </p>
      </Modal>
    )
  const p = r.kind === 'assign' && respProgress(state, r.id)
  const warn = p && p.left.length > 0 && `Còn ${p.left.length}/${p.total} tiêu chuẩn chưa đủ phân công.`
  return (
    <NoteModal
      title={`${to === 'closed' ? 'Chốt' : reopen ? 'Mở lại' : 'Mở'} kỳ "${r.name}"`}
      label={reopen ? 'Lý do, số quyết định mở lại' : to === 'open' ? 'Căn cứ, số quyết định mở kỳ' : 'Căn cứ, ghi chú'}
      hint={(to === 'closed' && warn) || (to === 'open' && r.kind !== 'assign' && !r.flow ? 'Kỳ chưa vẽ quy trình nên hồ sơ đi theo các bước mặc định: gửi, thẩm định, phê duyệt.' : '')}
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
          onClick={async () => {
            const next = { ...r, target: Number(r.target) }
            if (round.id) {
              const bare = next.target > (round.target || 3) ? unscoredOf(state, next) : []
              if (bare.length && !(await ask('Nâng mức đánh giá', `${bare.length} hồ sơ đã gửi hoặc đã duyệt chưa có đủ kết quả ở mức mới (${bare.slice(0, 5).join(', ')}). Các hồ sơ này phải trả lại hoặc mở lại để khoa chấm bổ sung thì mới chốt được kỳ. Vẫn lưu?`, { yes: 'Vẫn lưu' }))) return
              const block = saveBlock('rounds', next, round)
              if (block) return say(block)
              const { name, start, date, target, pass, fail, basis, scope, milestone } = next
              api.updateRound(round.id, { name, start, date, ...(!assign && { target, pass, fail }), basis, scope, ...(milestone != null && { milestone }) })
            } else if (assign) api.addRound({ ...next, copyFrom: '' })
            else {
              const id = uid('r')
              api.addRound({ ...next, id })
              go(`/flow?r=${id}`) // lập kỳ xong thì vẽ quy trình luôn
            }
            onClose()
          }}
        >
          {round.id ? 'Lưu' : assign ? 'Lập dự thảo' : 'Lập và tạo quy trình'}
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
