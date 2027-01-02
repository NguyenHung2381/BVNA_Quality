import { Component, Fragment, useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { X, CalendarDays, CheckCircle2, XCircle, CircleDashed, AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { fold } from '../data/catalog'
import { getSnapshot, refresh, saveFrom } from '../lib/sync'
import { RESULTS, RISK, RISK_MATRIX, FREQ, IMPACT, TASK_STATUS, QUALITY, fmtDate, isOverdue, shiftDay, toMonth } from '../lib/rules'

// ---------- định tuyến đơn giản bằng hash ----------
export function useHashRoute() {
  const get = () => (window.location.hash.replace(/^#/, '') || '/').split('?')
  const [r, setR] = useState(get)
  useEffect(() => {
    const on = () => setR(get())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const [path, qs] = r
  return {
    path,
    parts: path.split('/').filter(Boolean),
    query: new URLSearchParams(qs || ''),
  }
}
export const go = (to) => {
  window.location.hash = to
}

// Bật, tắt một mục trong state kiểu Set: setOpen(flip(id))
export const flip = (k) => (set) => {
  const next = new Set(set)
  if (!next.delete(k)) next.add(k)
  return next
}

// Trình duyệt hỏi lại khi rời, tải lại trang mà unsaved() còn đúng
export function useWarnLeave(unsaved) {
  useEffect(() => {
    const k = (e) => unsaved() && e.preventDefault()
    window.addEventListener('beforeunload', k)
    return () => window.removeEventListener('beforeunload', k)
  })
}

// Bàn phím của hộp thoại: Tab chạy vòng trong hộp, Esc gọi onEscape, đóng hộp thì trả con trỏ về chỗ mở. back: lớp .modal-back
const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=true]'
export function useModalKeys(back, onEscape) {
  const [from] = useState(() => document.activeElement)
  useEffect(() => () => document.activeElement === document.body && from?.focus({ preventScroll: true }), [from])
  useEffect(() => {
    const k = (e) => {
      // Hộp thoại lồng nhau: chỉ hộp trên cùng nhận phím
      if ([...document.querySelectorAll('.modal-back')].pop() !== back.current) return
      if (e.key === 'Escape' && onEscape) {
        e.stopImmediatePropagation()
        onEscape()
      }
      if (e.key !== 'Tab' || e.defaultPrevented) return
      const list = [...back.current.querySelectorAll(TABBABLE)].filter((x) => x.tabIndex >= 0 && !x.matches(':disabled') && x.checkVisibility())
      const at = document.activeElement
      if (back.current.contains(at) && at !== (e.shiftKey ? list[0] : list.at(-1))) return
      e.preventDefault()
      list.at(e.shiftKey ? -1 : 0)?.focus()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [back, onEscape])
}

// Nút làm đổi nội dung biểu mẫu mà không sinh sự kiện nhập; ô tìm kiếm, phân trang thì không phải nội dung
const PICKS = '[aria-pressed], .chip-x, .cal-foot button, .picker-bar button'
const NOT_FORM = '.search, .picker-search, .cal-head, .table-pager'
// Đã gõ hoặc chọn mà chưa lưu thì Esc, bấm ra ngoài, nút × hỏi lại trước khi đóng.
// dirty: hộp tự biết còn gì chưa lưu và tự hỏi trong onClose
export function Modal({ title, onClose, dirty, children, footer, wide, center }) {
  const back = useRef(null)
  const touched = useRef(false)
  const [leaving, setLeaving] = useState(false)
  const touch = (e) => {
    if (e.target.closest('.modal') === e.currentTarget && !e.target.closest(NOT_FORM)) touched.current = true
  }
  const close = () => (dirty == null && touched.current ? setLeaving(true) : onClose())
  useModalKeys(back, close)
  useWarnLeave(() => dirty ?? touched.current)
  return (
    <>
      <div className={`modal-back ${center ? 'center' : ''}`} ref={back} onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onInput={touch} onChange={touch} onClick={(e) => e.target.closest(PICKS) && touch(e)}>
          <div className="modal-head">
            <h3>{title}</h3>
            <button className="icon-btn" onClick={close} aria-label="Đóng">
              <X size={18} />
            </button>
          </div>
          <div className="modal-body">{children}</div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      </div>
      {leaving && <DiscardModal onDiscard={onClose} onClose={() => setLeaving(false)} />}
    </>
  )
}

export function Field({ label, children, hint, full }) {
  return (
    <label className={`field ${full ? 'full' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

const RESULT_ICON = { dat: CheckCircle2, khongdat: XCircle }
export function ResultBadge({ result, compact }) {
  if (!result)
    return (
      <span className="badge b-chua">
        <CircleDashed size={13} /> {compact ? 'Chưa' : 'Chưa đánh giá'}
      </span>
    )
  const I = RESULT_ICON[result]
  return (
    <span className={`badge b-${result}`}>
      <I size={13} /> {compact ? RESULTS[result].short : RESULTS[result].label}
    </span>
  )
}

export function RiskBadge({ risk }) {
  if (!risk) return null
  return (
    <span className={`badge r-${risk}`}>
      <AlertTriangle size={12} /> Nguy cơ {RISK[risk].label}
    </span>
  )
}

export function StatusBadge({ status, overdue }) {
  if (overdue)
    return (
      <span className="badge s-overdue">
        <AlertTriangle size={12} /> Quá hạn
      </span>
    )
  return (
    <span className={`badge s-${status}`}>
      <span className="dot" style={{ background: TASK_STATUS[status].color }} />
      {TASK_STATUS[status].label}
    </span>
  )
}

export function QualityBadge({ q }) {
  return <span className={`badge q-${q}`}>{QUALITY[q].short}</span>
}

export function PriorityTag({ p }) {
  return <span className={`prio prio-${p}`}>ƯT {p}</span>
}

// Thanh xếp chồng Đạt / Không đạt / Chưa — có nhãn tooltip
export function ResultBar({ c, height = 10, showLegend = false }) {
  const segs = [
    ['dat', c.dat, 'Đạt'],
    ['khongdat', c.khongdat, 'Không đạt'],
    ['chua', c.chua, 'Chưa đánh giá'],
  ]
  return (
    <div>
      <div className="rbar" style={{ height }}>
        {segs.map(([k, v, l]) =>
          v > 0 ? <div key={k} className={`seg seg-${k}`} style={{ flexGrow: v }} title={`${l}: ${v}/${c.total} (${Math.round((v / c.total) * 100)}%)`} /> : null,
        )}
      </div>
      {showLegend && (
        <div className="legend">
          {segs.map(([k, v, l]) => (
            <span key={k}>
              <i className={`sw seg-${k}`} /> {l} <b>{v}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function Progress({ value, tone = 'blue', label }) {
  const v = Math.max(0, Math.min(1, value || 0))
  return (
    <div className="progress" title={label || `${Math.round(v * 100)}%`}>
      <div className={`progress-fill tone-${tone}`} style={{ width: `${v * 100}%` }} />
    </div>
  )
}

// Số 0 luôn hiện màu nhạt, tone chỉ để nhấn số cần chú ý
export function Stat({ label, value, sub, tone = '', onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick && 'button'} className={`stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="stat-label">{label}</div>
      <div className={`stat-value tone-text-${value === 0 ? 'muted' : tone}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </Tag>
  )
}

export function Empty({ icon: I, title, children }) {
  return (
    <div className="empty">
      {I && <I size={28} />}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-sub">{children}</div>}
    </div>
  )
}

// Một phần màn hình hỏng (dữ liệu sai, lỗi vẽ) thì chỉ phần đó báo lỗi, không trắng cả ứng dụng. Đổi key thì thử vẽ lại
export class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    if (!this.state.failed) return this.props.children
    return (
      this.props.fallback ?? (
        <Empty icon={AlertTriangle} title="Không hiện được trang này">
          Có dữ liệu sai hoặc trang gặp lỗi. Phần khác vẫn dùng được; nếu vẫn bị, báo Phòng QLCL.
          <div className="flow-gap">
            <button type="button" className="btn sm" onClick={() => this.setState({ failed: false })}>
              Thử lại
            </button>
          </div>
        </Empty>
      )
    )
  }
}

export function Tabs({ value, onChange, items }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([k, l, n]) => (
        <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>
          {l}
          {n != null && <span className="tab-n">{n}</span>}
        </button>
      ))}
    </div>
  )
}

export function Avatar({ name, size = 26 }) {
  const parts = (name || '?').replace(/^(TS|PGS|BSCK2|ThS|BS|CN)\.\s*/, '').split(' ')
  const ini = (parts[parts.length - 1]?.[0] || '?').toUpperCase()
  let h = 0
  for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) % 360
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        background: `hsl(${h} 45% 88%)`,
        color: `hsl(${h} 45% 28%)`,
        fontSize: size * 0.45,
      }}
      title={name}
    >
      {ini}
    </span>
  )
}

// Lý do nút đang khóa, hiện thành chữ cạnh nút vì điện thoại không rê chuột để xem title được
export const Why = ({ children }) => (
  <span className="grow foot-why small" role="status">
    {children}
  </span>
)
// Lời nhắc dưới ô hạn khi phân việc với hạn đã qua
export const pastDue = (t) => isOverdue(t) && <span className="tone-text-critical">Hạn này đã qua, người nhận sẽ bị báo trễ ngay. Nên chọn hạn mới.</span>

// need(!ten && 'tên', !han && 'hạn') → 'Còn thiếu: tên, hạn'; đủ thì ''
export const need = (...missing) => {
  const list = missing.filter(Boolean)
  return list.length ? `Còn thiếu: ${list.join(', ')}` : ''
}

// Chân hộp thoại: nút Hủy và nút chính. children: chữ trên nút chính; thuộc tính còn lại truyền cho nút chính
// why: lý do nút chính đang khóa
// Người khác sửa cùng nội dung trong lúc hộp thoại mở thì không lưu, hộp thoại giữ nguyên phần đang nhập
export function ModalFoot({ onClose, danger, why, disabled, onClick, children, ...main }) {
  const [opened] = useState(() => getSnapshot().state)
  const save = async (e) => {
    if (!(await refresh())) return
    try {
      await saveFrom(opened, () => onClick(e))
    } catch (err) {
      console.error(err)
      say(`Chưa lưu được: ${err instanceof TypeError ? 'mục này vừa bị người khác xóa' : err.message}. Phần đang nhập vẫn còn: hãy chép lại, đóng rồi mở lại để xem bản mới.`)
    }
  }
  return (
    <>
      <Why>{why}</Why>
      <button type="button" className="btn" onClick={() => onClose()}>
        Hủy
      </button>
      <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={disabled || !!why} onClick={onClick && save} {...main}>
        {children}
      </button>
    </>
  )
}

// Đầu trang. sub: dòng mô tả; children: các nút bên phải
export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <div className="muted">{sub}</div>
      </div>
      {children}
    </div>
  )
}

// Ô tìm kiếm trong thanh lọc. onChange nhận chuỗi đã gõ
export function SearchBox({ onChange, ...input }) {
  return (
    <div className="search inline">
      <Search size={15} />
      <input aria-label={input.placeholder} {...input} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

// Các lựa chọn trong <select>. items: [{ id, name }] hoặc [[mã, nhãn]]
export const Options = ({ items }) =>
  items.map((x) => {
    const [value, label] = Array.isArray(x) ? x : [x.id, x.name]
    return (
      <option key={value} value={value}>
        {label}
      </option>
    )
  })

// Ô gõ chữ tự lưu khi rời ô. Người khác sửa đúng ô này trong lúc đang gõ thì giữ chữ đang gõ và hỏi dùng bản nào.
export function DraftInput({ as: Tag = 'input', value, onSave, ...rest }) {
  const [draft, setDraft] = useState(null) // { text, base }; base: nội dung lúc bắt đầu gõ
  const save = async () => {
    if (!draft) return
    const { text, base } = draft
    const keep = text === base || text === value || (value !== base && !(await ask('Người khác vừa sửa ô này', `Bản của họ: "${value}". Bản của bạn: "${text}".`, { yes: 'Dùng bản của tôi', no: 'Giữ bản của họ' })))
    if (!keep) onSave(text)
    setDraft(null)
  }
  return <Tag {...rest} value={draft ? draft.text : value} onChange={(e) => setDraft({ text: e.target.value, base: draft ? draft.base : value })} onBlur={save} />
}

// Nút chọn tệp ẩn, mở bằng ref.current.click(). onFiles nhận mảng tệp; chọn lại đúng tệp cũ vẫn chạy
export function FileInput({ onFiles, ...input }) {
  return (
    <input
      {...input}
      type="file"
      hidden
      onChange={(e) => {
        const list = [...e.target.files]
        e.target.value = ''
        if (list.length) onFiles(list)
      }}
    />
  )
}

// Cụm nút chấm Đạt / Không đạt
export function ResultPicker({ value, onPick, disabled, label }) {
  return (
    <div className="result-ctl" role="group" aria-label={label}>
      {Object.entries(RESULTS).map(([k, v]) => (
        <button key={k} type="button" disabled={disabled} aria-pressed={value === k} className={`r-${k} ${value === k ? 'on' : ''}`} onClick={() => onPick(k)}>
          {v.label}
        </button>
      ))}
    </div>
  )
}

// Ma trận nguy cơ (Bảng 3). cell: (tần suất, hậu quả, mức nguy cơ) => nội dung ô, tần suất và hậu quả tính từ 1
export function RiskMatrix({ cell }) {
  return (
    <table className="table compact matrix">
      <thead>
        <tr>
          <th>Tần suất \ Hậu quả</th>
          {IMPACT.map((i) => (
            <th key={i}>{i}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {FREQ.map((f, r) => (
          <tr key={f}>
            <th>{f}</th>
            {RISK_MATRIX[r].map((k, c) => (
              <td key={c} className={`cell r-${k}`}>
                {cell(r + 1, c + 1, k)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// Hỏi một nội dung ngắn trước khi thao tác. required: bắt buộc nhập
export function NoteModal({ title, label, hint, yes = 'Xác nhận', required, danger, onSave, onClose }) {
  const [text, setText] = useState('')
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          danger={danger}
          why={need(required && !text.trim() && label[0].toLowerCase() + label.slice(1))}
          onClick={() => {
            onSave(text.trim())
            onClose()
          }}
        >
          {yes}
        </ModalFoot>
      }
    >
      <Field label={`${label}${required ? ' *' : ''}`} hint={hint}>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </Field>
    </Modal>
  )
}

// Hỏi lại trước khi làm, thay cho confirm(): if (!(await ask('Xóa kỳ', 'Xóa kỳ này?', { danger: true }))) return
// yes: chữ trên nút đồng ý, mặc định là tiêu đề. danger: nút đỏ và chọn sẵn nút Hủy
const asks = []
let showAsks = () => {}
export const ask = (title, text, opts) =>
  new Promise((resolve) => {
    asks.push({ title, text, ...opts, resolve, from: document.activeElement })
    showAsks()
  })

// Báo cho người dùng, thay cho alert()
export const say = (text) => ask('Thông báo', text, { yes: 'Đã hiểu', only: true })

// Nơi hiện câu hỏi của ask(), thông báo của say(), đặt một lần ở gốc ứng dụng
export function AskHost() {
  const [, render] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    showAsks = render
  }, [])
  const a = asks[0]
  if (!a) return null
  const answer = (ok) => {
    asks.shift()
    render()
    a.from?.focus()
    a.resolve(ok)
  }
  return (
    <Modal
      center
      key={a.text}
      title={a.title}
      onClose={() => answer(false)}
      footer={
        <>
          {!a.only && (
            <button type="button" className="btn" onClick={() => answer(false)} autoFocus={a.danger}>
              {a.no || 'Hủy'}
            </button>
          )}
          <button type="button" className={`btn ${a.danger ? 'danger' : 'primary'}`} onClick={() => answer(true)} autoFocus={!a.danger}>
            {a.yes || a.title}
          </button>
        </>
      }
    >
      {a.text}
    </Modal>
  )
}

// Hỏi lại khi đóng biểu mẫu còn nội dung chưa lưu. Nút giữ lại được chọn sẵn để lỡ nhấn Enter không mất nội dung
export function DiscardModal({ onDiscard, onClose }) {
  return (
    <Modal
      center
      title="Đóng mà không lưu?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn danger" onClick={onDiscard}>
            Đóng, không lưu
          </button>
          <button type="button" className="btn primary" onClick={onClose} autoFocus>
            Nhập tiếp
          </button>
        </>
      }
    >
      Nội dung vừa nhập chưa được lưu và sẽ mất khi đóng.
    </Modal>
  )
}

// Lọc báo cáo theo đơn vị chủ trì, mức ưu tiên. value: { unit, prio }
export function ScopeFilter({ units, value, onChange }) {
  return (
    <div className="row-gap scope-filter no-print">
      <Select aria-label="Đơn vị chủ trì" value={value.unit} onChange={(e) => onChange({ ...value, unit: e.target.value })}>
        <option value="">Mọi đơn vị</option>
        <Options items={units} />
      </Select>
      <Select aria-label="Mức ưu tiên" value={value.prio} onChange={(e) => onChange({ ...value, prio: e.target.value })}>
        <option value="">Mọi mức ưu tiên</option>
        <Options items={[1, 2, 3].map((p) => [p, `Ưu tiên ${p}`])} />
      </Select>
    </div>
  )
}

// Bấm ra ngoài hoặc Escape thì đóng bảng chọn, vừa mở thì cuộn cho thấy bảng
export function useDropdown(open, setOpen, box, panel) {
  useEffect(() => {
    if (!open) return
    const onDown = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false))
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    panel.current?.scrollIntoView({ block: 'nearest' })
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, setOpen, box, panel])
}

// Như useDropdown, cho bảng đặt cố định theo màn hình: trang cuộn thì đóng, đóng xong trả con trỏ bàn phím về chỗ mở
function useFixedPanel(open, setOpen, box, panel, trigger) {
  useDropdown(open, setOpen, box, panel)
  useEffect(() => {
    if (!open) return
    const close = (e) => !panel.current?.contains(e.target) && setOpen(false)
    const onResize = () => setOpen(false)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', onResize)
      if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true })
    }
  }, [open, setOpen, panel, trigger])
}

// ---------- chọn một mục ----------
// Dùng y như <select>: cùng thuộc tính, cùng <option>, <optgroup>, onChange nhận sự kiện change thật.
// <select> vẫn là ô hiển thị, chỉ thay bảng chọn của trình duyệt. Quá FEW mục thì có ô tìm kiếm, gõ không dấu cũng ra
const FEW = 7
function SelectBox(props) {
  const [list, setList] = useState(false) // các thẻ <option> lúc mở, false là đang đóng
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0) // mục bàn phím đang trỏ tới
  const [pos, setPos] = useState(null)
  const box = useRef(null)
  const sel = useRef(null)
  const panel = useRef(null)
  const id = useId()
  useFixedPanel(!!list, setList, box, panel, sel)
  useLayoutEffect(() => {
    if (!list) return
    panel.current.showPopover() // nằm trên mọi lớp, không bị hộp thoại hay bảng cuộn cắt mất
    panel.current.querySelector('input, [role=listbox]').focus({ preventScroll: true })
  }, [list])
  useEffect(() => {
    panel.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' })
  }, [list, q, at])

  const search = list.length > FEW
  const group = (o) => o.parentElement?.label || ''
  const words = fold(q).split(/\s+/).filter(Boolean)
  const shown = list ? list.filter((o) => words.every((w) => fold(`${o.text} ${group(o)}`).includes(w))) : []

  const show = () => {
    const opts = [...sel.current.options].filter((o) => !o.disabled)
    const r = sel.current.getBoundingClientRect()
    const room = document.documentElement.clientWidth // không tính thanh cuộn
    const longest = Math.max(0, ...opts.map((o) => o.text.length))
    const width = Math.min(room - 16, Math.max(r.width, opts.length > FEW ? 280 : 0, Math.min(420, longest * 8 + 40)))
    const [above, below] = [r.top - 12, window.innerHeight - r.bottom - 12]
    const up = below < Math.min(340, opts.length * 34 + 60) && above > below
    setPos({
      width,
      left: Math.max(8, Math.min(r.left, room - width - 8)),
      maxHeight: Math.min(340, up ? above : below),
      ...(up ? { top: 'auto', bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4, bottom: 'auto' }),
    })
    setQ('')
    setAt(Math.max(0, opts.findIndex((o) => o.selected)))
    setList(opts)
  }
  const pick = (o) => {
    setList(false)
    if (o.selected || !o.isConnected) return // mục có thể vừa bị gỡ khi dữ liệu đồng bộ
    o.selected = true
    sel.current.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const onKeyDown = (e) => {
    if (!list) {
      const opens = ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)
      const types = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && sel.current.length > FEW // chữ vừa gõ rơi luôn vào ô tìm
      if (opens) e.preventDefault()
      if (opens || types) show()
      return
    }
    if (e.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (e.key === 'Tab') return setList(false)
    if (step) setAt(Math.max(0, Math.min(shown.length - 1, at + step)))
    else if (e.key !== 'Enter' && (e.key !== ' ' || search)) return
    else if (shown[at]) pick(shown[at])
    e.preventDefault()
  }
  const focusProps = { 'aria-controls': id, 'aria-activedescendant': shown[at] && `${id}-${at}` }

  return (
    <span className="select" ref={box} onKeyDown={onKeyDown}>
      <select
        {...props}
        ref={sel}
        aria-expanded={!!list}
        onMouseDown={(e) => {
          if (e.button) return
          e.preventDefault()
          if (list) setList(false)
          else show()
        }}
      />
      {list && (
        // chặn click: bảng nằm trong <label> và có khi trong dòng bảng bấm được
        <div className="picker-panel select-panel" popover="manual" ref={panel} style={pos} onClick={(e) => (e.preventDefault(), e.stopPropagation())}>
          {search && (
            <div className="picker-search">
              <Search size={15} />
              <input role="combobox" aria-expanded aria-label="Tìm trong danh sách" placeholder="Tìm kiếm…" autoComplete="off" value={q} onChange={(e) => (setQ(e.target.value), setAt(0))} {...focusProps} />
            </div>
          )}
          <div className="picker-list" role="listbox" id={id} tabIndex={-1} aria-label={props['aria-label'] || 'Các lựa chọn'} onMouseDown={(e) => e.preventDefault()} {...(!search && focusProps)}>
            {shown.length === 0 && <div className="pop-empty">Không tìm thấy kết quả phù hợp.</div>}
            {shown.map((o, i) => (
              <Fragment key={list.indexOf(o)}>
                {group(o) && (i === 0 || group(o) !== group(shown[i - 1])) && <div className="picker-group">{group(o)}</div>}
                <div id={`${id}-${i}`} role="option" aria-selected={o.selected} className={`picker-opt ${o.selected ? 'on' : ''} ${i === at ? 'at' : ''}`} onClick={() => pick(o)}>
                  {o.text}
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </span>
  )
}
// shortcut: iPhone, iPad không cho chặn bảng chọn của máy nên vẫn dùng <select> thường, đổi khi cần tìm kiếm trên iOS
export const Select = CSS.supports('-webkit-touch-callout', 'none') ? 'select' : SelectBox

// ---------- chọn ngày ----------
// Dùng như <input type="date">, vẫn gõ được. Bảng lịch tự vẽ vì lịch của trình duyệt theo ngôn ngữ máy và không chỉnh giao diện được
const CAL = { w: 288, h: 350 } // khớp .cal trong index.css
export function DateInput({ value, onChange, min, disabled, className = '', ...input }) {
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState('') // ngày đang trỏ tới, quyết định tháng hiển thị
  const [pos, setPos] = useState(null)
  const box = useRef(null)
  const panel = useRef(null)
  const btn = useRef(null)
  useFixedPanel(open, setOpen, box, panel, btn)
  // trỏ tới ngày nào thì đưa con trỏ bàn phím tới đó, trừ khi đang bấm đổi tháng, năm
  useEffect(() => {
    if (open && !document.activeElement.closest('.cal-head')) panel.current?.querySelector('[tabindex="0"]')?.focus({ preventScroll: true })
  }, [open, cur])

  const today = new Date().toLocaleDateString('sv') // giờ máy, dạng 2027-02-21
  const toggle = () => {
    const r = box.current.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - CAL.w - 8)),
      top: r.bottom + 4 + CAL.h <= window.innerHeight ? r.bottom + 4 : Math.max(8, r.top - 4 - CAL.h),
    })
    setCur(/^\d{4}-/.test(value) ? value : min > today ? min : today)
    setOpen(!open)
  }
  const pick = (v) => {
    setOpen(false)
    if (v !== value) onChange({ target: { value: v } })
  }
  const [y, m] = [Number(cur.slice(0, 4)), Number(cur.slice(5, 7)) - 1]
  const onKeyDown = (e) => {
    const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    const months = { PageUp: -1, PageDown: 1 }[e.key]
    if (!days && !months) return
    e.preventDefault()
    const next = days ? shiftDay(cur, days) : toMonth(cur, y, m + months)
    setCur(min > next ? min : next)
  }
  const grid = () => {
    const first = `${cur.slice(0, 8)}01`
    const start = shiftDay(first, -((new Date(first).getUTCDay() + 6) % 7)) // tuần bắt đầu từ thứ Hai
    return Array.from({ length: 42 }, (_, i) => shiftDay(start, i))
  }

  return (
    <span className={`date-in ${className}`} ref={box}>
      <input max="9999-12-31" {...input} type="date" value={value} min={min} disabled={disabled} onChange={onChange} />
      <button ref={btn} type="button" className="icon-btn subtle" disabled={disabled} aria-label="Mở lịch" aria-expanded={open} onClick={toggle}>
        <CalendarDays size={16} />
      </button>
      {open && (
        <div className="cal" ref={panel} style={pos} role="dialog" aria-label="Chọn ngày">
          <div className="cal-head">
            <button type="button" className="icon-btn" aria-label="Tháng trước" onClick={() => setCur(toMonth(cur, y, m - 1))}>
              <ChevronLeft size={16} />
            </button>
            <select aria-label="Tháng" value={m} onChange={(e) => setCur(toMonth(cur, y, Number(e.target.value)))}>
              <Options items={Array.from({ length: 12 }, (_, i) => [i, `Tháng ${i + 1}`])} />
            </select>
            <select aria-label="Năm" value={y} onChange={(e) => setCur(toMonth(cur, Number(e.target.value), m))}>
              <Options items={Array.from({ length: 21 }, (_, i) => [y - 10 + i, y - 10 + i])} />
            </select>
            <button type="button" className="icon-btn" aria-label="Tháng sau" onClick={() => setCur(toMonth(cur, y, m + 1))}>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="cal-grid" onKeyDown={onKeyDown}>
            {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {grid().map((d) => (
              <button
                key={d}
                type="button"
                className={`${d === value ? 'on' : ''} ${d === today ? 'today' : ''} ${d.slice(0, 7) === cur.slice(0, 7) ? '' : 'out'}`}
                tabIndex={d === cur ? 0 : -1}
                disabled={d < min}
                aria-label={fmtDate(d)}
                aria-pressed={d === value}
                aria-current={d === today ? 'date' : undefined}
                onClick={() => pick(d)}
              >
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
          <div className="cal-foot">
            <button type="button" className="link-btn" onClick={() => pick('')}>
              Xóa ngày
            </button>
            <button type="button" className="link-btn" disabled={today < min} onClick={() => pick(today)}>
              Hôm nay
            </button>
          </div>
        </div>
      )}
    </span>
  )
}

// ---------- chọn nhiều người (tìm kiếm, nhóm theo đơn vị) ----------
// Bỏ trống units thì không nhóm: dùng được cho danh sách { id, name } khác, noun là tên gọi của mục
export function PeoplePicker({ label, people, units, value, onChange, exclude = [], noun = 'người', placeholder = `Chọn ${noun}…`, disabled }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef(null)
  const panel = useRef(null)

  useDropdown(open, setOpen, box, panel)

  const unitName = (id) => (units ? units.find((u) => u.id === id)?.name || 'Khác' : '')
  const words = fold(q).split(/\s+/).filter(Boolean)
  const qq = words.length > 0
  const pool = people.filter((p) => !exclude.includes(p.id))
  const shown = pool.filter((p) => {
    if (!qq) return true
    const hay = fold(`${p.name} ${p.title || ''} ${unitName(p.unitId)}`)
    return words.every((w) => hay.includes(w))
  })
  const groups = []
  for (const p of shown) {
    let g = groups.find((x) => x.unitId === p.unitId)
    if (!g) groups.push((g = { unitId: p.unitId, list: [] }))
    g.list.push(p)
  }
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  const shownIds = shown.map((p) => p.id)
  const allShown = shownIds.length > 0 && shownIds.every((id) => value.includes(id))
  const selected = value.map((id) => people.find((p) => p.id === id)).filter(Boolean)

  return (
    <div className="field picker" ref={box}>
      {label && <span className="field-label">{label}</span>}
      <div className="picker-anchor">
        <button type="button" className={`picker-trigger ${open ? 'open' : ''}`} aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>
          <span className={selected.length ? '' : 'muted'}>{selected.length ? `Đã chọn ${selected.length} ${noun}` : placeholder}</span>
          <ChevronDown size={16} />
        </button>
        {open && (
          <div className="picker-panel" ref={panel}>
            <div className="picker-search">
              <Search size={15} />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={units ? 'Tìm theo tên, chức danh, đơn vị…' : `Tìm ${noun}…`} />
            </div>
            <div className="picker-bar">
              <span className="muted small">
                {value.length} đã chọn · {shown.length} hiển thị
              </span>
              <span className="grow" />
              {shown.length > 0 && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onChange(allShown ? value.filter((id) => !shownIds.includes(id)) : [...new Set([...value, ...shownIds])])}
                >
                  {allShown ? 'Bỏ chọn kết quả' : qq ? 'Chọn tất cả kết quả' : 'Chọn tất cả'}
                </button>
              )}
              {value.length > 0 && (
                <button type="button" className="link-btn" onClick={() => onChange([])}>
                  Bỏ chọn hết
                </button>
              )}
            </div>
            <div className="picker-list">
              {groups.length === 0 && <div className="pop-empty">Không tìm thấy {noun} phù hợp.</div>}
              {groups.map((g) => (
                <div key={g.unitId || '-'}>
                  {units && (groups.length > 1 || g.list.length > 1) ? <div className="picker-group">{unitName(g.unitId)}</div> : null}
                  {g.list.map((p) => {
                    const on = value.includes(p.id)
                    return (
                      <label key={p.id} className={`picker-opt ${on ? 'on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(p.id)} />
                        <span className="grow">{p.name}</span>
                        {p.title && <span className="muted small">{p.title}</span>}
                      </label>
                    )
                  })}
                </div>
              ))}
            </div>
            <div className="picker-foot">
              <button type="button" className="btn sm primary" onClick={() => setOpen(false)}>
                Xong
              </button>
            </div>
          </div>
        )}
      </div>
      {selected.length > 0 && (
        <div className="chips">
          {selected.map((p) => (
            <span key={p.id} className="chip on">
              {p.name}
              {!disabled && (
                <button type="button" className="chip-x" onClick={() => toggle(p.id)} aria-label={`Bỏ ${p.name}`}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
