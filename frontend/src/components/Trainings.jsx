import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useStore, useMe, canManageAll, saveBlock, uid } from '../store'
import { isHeld, trainees } from '../lib/roadmap'
import { fmtDate, todayISO } from '../lib/rules'
import { ask, say, Empty, DateInput, Field, Modal, PeoplePicker, ModalFoot, need } from './ui'

// Các buổi phổ biến, tập huấn của một mốc, lưu ở milestone.sessions: [{ id, date, title, place, note, people }]
export default function Trainings({ milestone: m, onClose }) {
  const { state, api } = useStore()
  const admin = canManageAll(useMe())
  const [form, setForm] = useState(null) // { s, base }: base là mốc lúc mở biểu mẫu
  const sessions = m.sessions || []
  const people = trainees(state)
  const absent = people.filter((p) => !sessions.some((s) => isHeld(s) && s.people.includes(p.id)))
  const s = form?.s
  const set = (k) => (e) => setForm({ ...form, s: { ...s, [k]: e.target.value } })
  const edit = (x) => setForm({ base: m, s: x })
  const save = () => {
    const old = form.base.sessions || []
    const next = { ...form.base, sessions: s.id ? old.map((x) => (x.id === s.id ? s : x)) : [...old, { ...s, id: uid('b') }] }
    const block = saveBlock('milestones', next, form.base)
    if (block) return say(block)
    api.saveMilestone(next, form.base)
    setForm(null)
  }

  if (form)
    return (
      <Modal
        key="form" // hộp khác với hộp danh sách bên dưới, không dùng chung trạng thái
        title={s.id ? 'Sửa buổi tập huấn' : 'Thêm buổi tập huấn'}
        onClose={() => setForm(null)}
        footer={
          <ModalFoot onClose={() => setForm(null)} why={need(!s.title.trim() && 'nội dung', !s.date && 'ngày')} onClick={save}>
            Lưu
          </ModalFoot>
        }
      >
        <div className="form-grid">
          <Field label="Nội dung *" full>
            <input value={s.title} onChange={set('title')} placeholder="VD: Tập huấn TCCS 01:2026/BYT cho lãnh đạo đơn vị" autoFocus />
          </Field>
          <Field label="Ngày *">
            <DateInput value={s.date} onChange={set('date')} />
          </Field>
          <Field label="Địa điểm">
            <input value={s.place} onChange={set('place')} />
          </Field>
          <PeoplePicker label="Người đã dự" people={state.people} units={state.units} value={s.people} onChange={(ids) => setForm({ ...form, s: { ...s, people: ids } })} />
          <Field label="Giảng viên, ghi chú" full>
            <textarea rows={2} value={s.note} onChange={set('note')} />
          </Field>
        </div>
      </Modal>
    )

  return (
    <Modal
      wide
      title="Buổi tập huấn"
      onClose={onClose}
      footer={
        <button className="btn" onClick={onClose}>
          Đóng
        </button>
      }
    >
      <div className="row-between">
        <span>
          {people.length - absent.length}/{people.length} người ở các đơn vị đã tập huấn <span className="muted small">(không tính Ban Giám đốc, quản trị hệ thống)</span>
        </span>
        {admin && (
          <button className="btn primary" onClick={() => edit({ title: '', date: todayISO(), place: '', note: '', people: [] })}>
            <Plus size={16} /> Thêm buổi
          </button>
        )}
      </div>
      {sessions.length === 0 && <Empty title="Chưa có buổi tập huấn">Ghi từng buổi và chọn người đã dự để biết còn ai chưa tập huấn.</Empty>}
      <div className="list">
        {sessions.map((x) => (
          <div key={x.id} className="list-row">
            <span className="grow">
              <b>{x.title}</b>
              <div className="muted small">
                {fmtDate(x.date)}
                {x.place && `, ${x.place}`}, {x.people.length} người dự{!isHeld(x) && ' (dự kiến, chưa tính là đã tập huấn)'}
              </div>
              {x.note && <div className="small">{x.note}</div>}
            </span>
            {admin && (
              <>
                <button className="icon-btn" aria-label={`Sửa ${x.title}`} onClick={() => edit(x)}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn subtle" aria-label={`Xóa ${x.title}`} onClick={async () => (await ask('Xóa buổi tập huấn', `Xóa buổi "${x.title}" cùng danh sách người dự?`, { danger: true })) && api.saveMilestone({ ...m, sessions: sessions.filter((y) => y.id !== x.id) }, m)}>
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {absent.length > 0 && (
        <details>
          <summary>{absent.length} người chưa tập huấn</summary>
          <ul className="small scroll-360">
            {absent.map((p) => (
              <li key={p.id}>
                {p.name}, {state.units.find((u) => u.id === p.unitId)?.name}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Modal>
  )
}
