import { useState } from 'react'
import { useStore, effectBlock } from '../store'
import { RISK, todayISO } from '../lib/rules'
import { DateInput, Field, Modal, ModalFoot, Options, Select, need } from './ui'

// Phòng QLCL, Ban Giám đốc ghi kết quả đo sau khi việc hoàn thành. onClose(true): đã ghi
export default function EffectModal({ task, onClose }) {
  const { state, api } = useStore()
  const [f, setF] = useState({ ok: true, value: '', note: '', due: '', residual: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const block = effectBlock(state.tasks, task, f.ok)
  const why = need(!f.value.trim() && 'kết quả đo', !f.ok && !f.note.trim() && 'nguyên nhân chưa hiệu quả', !f.ok && !f.due && 'hạn mới') || (!f.ok && f.due < todayISO() && 'Hạn mới đã qua') || (block && 'Việc chưa có minh chứng hoàn thành')
  return (
    <Modal
      title="Xác nhận hiệu quả"
      onClose={() => onClose()}
      footer={
        <ModalFoot
          onClose={onClose}
          why={why}
          onClick={() => {
            api.confirmEffect(task.id, f)
            onClose(true)
          }}
        >
          {f.ok ? 'Xác nhận có hiệu quả' : 'Mở lại việc'}
        </ModalFoot>
      }
    >
      <p>
        <b>{task.title}</b>
        <br />
        <span className="muted small">
          {task.capa.indicator || 'Chưa ghi chỉ số'} {task.capa.target && `, mục tiêu ${task.capa.target}`}
        </span>
      </p>
      <div className="form-grid">
        <Field label="Kết quả đo sau thực hiện *" full>
          <input value={f.value} onChange={set('value')} placeholder="VD: tuân thủ 27/30 = 90%, tháng 03/2027" autoFocus />
        </Field>
        <Field label="Kết luận" full>
          <Select value={f.ok ? '1' : '0'} onChange={(e) => setF({ ...f, ok: e.target.value === '1' })}>
            <option value="1">Có hiệu quả, đóng việc</option>
            <option value="0">Chưa hiệu quả hoặc thiếu minh chứng, mở lại với hạn mới</option>
          </Select>
        </Field>
        {block && <div className="callout small warn-callout full">{block}</div>}
        <Field label="Nguy cơ còn lại" full>
          <Select value={f.residual} onChange={set('residual')}>
            <option value="">— Chưa đánh giá —</option>
            <Options items={Object.entries(RISK).map(([k, r]) => [k, r.label])} />
          </Select>
        </Field>
        <Field label={f.ok ? 'Nhận xét' : 'Nguyên nhân chưa hiệu quả, cần điều chỉnh gì *'} full>
          <textarea rows={2} value={f.note} onChange={set('note')} />
        </Field>
        {!f.ok && (
          <Field label="Hạn mới *">
            <DateInput value={f.due} onChange={set('due')} />
          </Field>
        )}
      </div>
    </Modal>
  )
}
