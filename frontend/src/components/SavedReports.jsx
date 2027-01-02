import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useStore, useMe, canManageAll, personName, unitName } from '../store'
import { TCCS_VERSION } from '../data/catalog'
import { QUALITY, fmtDate, fmtDateTime, pct } from '../lib/rules'
import { ask, Empty, DateInput, Field, Modal, Options, ModalFoot, Select, need } from './ui'
import TaskModal, { newTask } from './TaskModal'

// Báo cáo kỳ đã chốt: số liệu giữ nguyên tại thời điểm chốt, Ban Chỉ đạo ghi ý kiến, QLCL giao việc theo ý kiến (P11)
export default function SavedReports({ snapshot, round }) {
  const { state, api } = useStore()
  const me = useMe()
  const [form, setForm] = useState(null)
  const [opinion, setOpinion] = useState(null)
  const [task, setTask] = useState(null)
  return (
    <section className="card no-print">
      <div className="card-head">
        <h3>Báo cáo kỳ đã chốt</h3>
        {canManageAll(me) && round && (
          <button className="btn primary" disabled={round.kind === 'assign'} title={round.kind === 'assign' ? 'Đợt phân loại không chấm điểm nên không có số liệu để chốt. Hãy chọn kỳ đánh giá' : undefined} onClick={() => setForm({ name: '', note: '' })}>
            Chốt báo cáo kỳ
          </button>
        )}
      </div>
      {state.reports.length === 0 && <Empty title="Chưa chốt báo cáo nào">Số liệu của báo cáo được giữ nguyên tại thời điểm chốt để so sánh giữa các quý.</Empty>}
      {state.reports.map((r) => {
        const s = r.summary
        return (
          <details key={r.id} className="saved-report">
            <summary>
              <b>{r.name}</b>{' '}
              <span className="muted small">
                {r.roundName}, {r.scope}, chốt {fmtDateTime(r.at)}
              </span>
            </summary>
            <p className="small">
              {QUALITY[s.hospital].label}
              {s.approved < s.applicable && ' (dự kiến)'}. Hồ sơ đã phê duyệt {s.approved}/{s.applicable}. Đã đánh giá {s.totals.total - s.totals.chua}/{s.totals.total} tiêu chí; Đạt {s.totals.dat} ({pct(s.totals.dat / (s.totals.total || 1), 1)}), Không đạt {s.totals.khongdat}. Nguy cơ Cao/Rất cao {s.highRisk}{s.overdue != null && `, việc quá hạn ${s.overdue}`}.
            </p>
            {r.note && <p className="small">Căn cứ, giải trình: {r.note}</p>}
            <div className="muted small">
              {r.version}. Người chốt: {personName(state, r.by)}
            </div>
            <details>
              <summary className="small">{r.blockers.length} tiêu chuẩn cản trở tại thời điểm chốt</summary>
              <ul className="small scroll-360">
                {r.blockers.map((b) => (
                  <li key={b.code}>
                    <a href={`#/standards/${b.code}`}>{b.code}</a>: {b.text}
                  </li>
                ))}
              </ul>
            </details>
            <h4>Ý kiến chỉ đạo</h4>
            {!r.opinions?.length && <div className="muted small">Chưa có ý kiến.</div>}
            {r.opinions?.map((o) => (
              <div key={o.id} className="list-row">
                <span className="grow">
                  {o.text}
                  <div className="muted small">
                    {personName(state, o.by)}, {fmtDate(o.at)}. Đầu mối: {o.unitId ? unitName(state, o.unitId) : 'chưa ghi'}
                    {o.due && `, hạn ${fmtDate(o.due)}`}
                  </div>
                </span>
                {canManageAll(me) && (
                  <button
                    className="btn sm"
                    onClick={() => setTask(newTask(state, { title: o.text.slice(0, 120), description: `Theo ý kiến chỉ đạo tại "${r.name}": ${o.text}`, unitId: o.unitId || '', assigneeId: state.people.find((p) => p.unitId === o.unitId && ['manager', 'admin'].includes(p.role))?.id || '', due: o.due || '' }))}
                  >
                    Giao việc
                  </button>
                )}
              </div>
            ))}
            <div className="row-gap">
              {me.role === 'leader' && (
                <button className="btn sm" onClick={() => setOpinion({ id: r.id, text: '', unitId: '', due: '' })}>
                  Ghi ý kiến chỉ đạo
                </button>
              )}
              {canManageAll(me) && (
                <button className="btn sm ghost" onClick={async () => (await ask('Xóa báo cáo', `Xóa báo cáo "${r.name}" cùng các ý kiến chỉ đạo?`, { danger: true })) && api.deleteReport(r.id)}>
                  <Trash2 size={14} /> Xóa
                </button>
              )}
            </div>
          </details>
        )
      })}
      {form && (
        <Modal
          title="Chốt báo cáo kỳ"
          onClose={() => setForm(null)}
          footer={
            <ModalFoot
              onClose={() => setForm(null)}
              why={need(!form.name.trim() && 'tên báo cáo')}
              onClick={() => {
                api.saveReport({ ...snapshot(), ...form, version: TCCS_VERSION })
                setForm(null)
              }}
            >
              Chốt
            </ModalFoot>
          }
        >
          <p className="muted small">Lưu số liệu hiện tại theo đơn vị, mức ưu tiên và mức tiêu chí đang lọc ở trang Báo cáo. Nếu số liệu chênh lệch, hãy làm rõ ở hồ sơ nguồn trước khi chốt.</p>
          <div className="form-grid">
            <Field label="Tên báo cáo *" full>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VD: Báo cáo Quý I/2027" autoFocus />
            </Field>
            <Field label="Căn cứ, giải trình số liệu" full>
              <textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
      {opinion && (
        <Modal
          title="Ý kiến chỉ đạo"
          onClose={() => setOpinion(null)}
          footer={
            <ModalFoot
              onClose={() => setOpinion(null)}
              why={need(!opinion.text.trim() && 'nội dung')}
              onClick={() => {
                const { id, ...o } = opinion
                api.addOpinion(id, o)
                setOpinion(null)
              }}
            >
              Lưu ý kiến
            </ModalFoot>
          }
        >
          <div className="form-grid">
            <Field label="Nội dung *" full>
              <textarea rows={3} value={opinion.text} onChange={(e) => setOpinion({ ...opinion, text: e.target.value })} autoFocus />
            </Field>
            <Field label="Đơn vị đầu mối">
              <Select value={opinion.unitId} onChange={(e) => setOpinion({ ...opinion, unitId: e.target.value })}>
                <option value="">— Chọn —</option>
                <Options items={state.units} />
              </Select>
            </Field>
            <Field label="Thời hạn">
              <DateInput value={opinion.due} onChange={(e) => setOpinion({ ...opinion, due: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
    </section>
  )
}
