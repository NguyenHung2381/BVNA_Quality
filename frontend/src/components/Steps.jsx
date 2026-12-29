// Nhiệm vụ cụ thể trong một công việc: người giao ghi nội dung, mục tiêu, hạn; người làm đánh dấu từng nhiệm vụ
import { Plus, X } from 'lucide-react'
import { DateInput, ask } from './ui'
import { uid } from '../store'
import { fmtDate, todayISO } from '../lib/rules'

// Bước duyệt trong khoa đang chờ (workStep, taskStep ở lib/perm.js)
export const StepNote = ({ step }) =>
  step ? (
    <div className="callout small">
      Đang chờ bước <b>{step.name}</b>: {step.who.map((p) => p.name).join(', ')}
      {step.who.length > 1 && ' (một người duyệt là đủ)'}.
    </div>
  ) : null

// Trưởng khoa duyệt thay bước đang chờ: hỏi lại rồi mới làm
export const standIn = async (step, pass) =>
  (await ask('Duyệt thay', `Duyệt thay ${step.who.map((p) => p.name).join(', ')} ở bước "${step.name}"? Lịch sử ghi rõ bạn duyệt thay.`, { yes: 'Duyệt thay' })) && pass()

export const newStep = (by, patch) => ({ id: uid('c'), text: '', goal: '', due: '', done: false, by, ...patch })

// from: nhiệm vụ cấp trên đã giao, bấm để chia xuống
export function StepEditor({ items, onChange, by, from = [] }) {
  const patch = (id, p) => onChange(items.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const rest = from.filter((f) => !items.some((x) => x.text.trim() === f.text))
  const add = (p) => onChange([...items.filter((x) => !p || x.text.trim() || x.goal?.trim()), newStep(by, p)])
  return (
    <div className="se">
      {items.map((x, i) => (
        <div key={x.id} className="se-row" role="group" aria-label={`Nhiệm vụ cụ thể ${i + 1}`}>
          <span className="se-no">{i + 1}</span>
          <input
            value={x.text}
            autoFocus={!x.text && i > 0}
            aria-label="Nội dung nhiệm vụ"
            placeholder="Nội dung cần làm"
            onChange={(e) => patch(x.id, { text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              if (x.text.trim()) add()
            }}
          />
          <input value={x.goal || ''} aria-label="Mục tiêu cần đạt" placeholder="Mục tiêu, VD: đạt 80%" onChange={(e) => patch(x.id, { goal: e.target.value })} />
          <DateInput value={x.due || ''} aria-label="Hạn của nhiệm vụ" title="Hạn (không bắt buộc)" onChange={(e) => patch(x.id, { due: e.target.value })} />
          <button type="button" className="icon-btn subtle" title="Xóa nhiệm vụ" aria-label={`Xóa nhiệm vụ cụ thể ${i + 1}`} onClick={() => onChange(items.filter((y) => y.id !== x.id))}>
            <X size={15} />
          </button>
        </div>
      ))}
      <div className="rp-more">
        <button type="button" onClick={() => add()}>
          <Plus size={14} /> Thêm nhiệm vụ cụ thể
        </button>
      </div>
      {rest.length > 0 && (
        <div className="chips">
          <span className="muted small">Lấy từ nhiệm vụ bạn được giao:</span>
          {rest.map((f) => (
            <button key={f.id} type="button" className="chip" onClick={() => add({ text: f.text, goal: f.goal || '', due: f.due || '' })}>
              + {f.text}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// onRemove chỉ có với bước người làm tự thêm
export function StepList({ items, onToggle, onRemove }) {
  return items.map((c) => {
    const late = c.due && !c.done && c.due < todayISO()
    return (
      <div key={c.id} className="step">
        <label>
          <input type="checkbox" checked={c.done} onChange={() => onToggle(c)} />
          <span className="step-text">
            <span className={c.done ? 'struck' : ''}>{c.text}</span>
            {c.goal && <span className="step-goal">Mục tiêu: {c.goal}</span>}
          </span>
        </label>
        {c.due && (
          <span className={`small nowrap ${late ? 'tone-text-critical' : 'muted'}`}>
            {late ? 'Quá hạn' : 'Hạn'} {fmtDate(c.due)}
          </span>
        )}
        {onRemove && (
          <button type="button" className="icon-btn subtle" title="Xóa bước" aria-label={`Xóa bước ${c.text}`} onClick={() => onRemove(c)}>
            <X size={15} />
          </button>
        )}
      </div>
    )
  })
}
