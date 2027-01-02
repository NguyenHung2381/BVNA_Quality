// Cấu hình chung: các bước duyệt trong khoa, quy tắc bắt buộc, các thời hạn và tệp được tải lên. Quy tắc ở lib/config.js
// Các bước sau khi khoa gửi hồ sơ thì vẽ cho từng kỳ ở Flow.jsx.
import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { uid, useStore } from '../store'
import { DEFAULT_CONFIG, STEP_ROLES, UNIT_STAFF, configBlock, configOf } from '../lib/config'
import { same } from '../lib/records'
import { FILE_GROUPS, MAX_UPLOAD } from '../lib/report'
import { refresh, saveFrom } from '../lib/sync'
import { Field, PageHead, PeoplePicker, Why, say } from '../components/ui'

const RULES = [
  ['ack', 'Khoa phải bấm nhận phân công thì mới được làm', 'Tắt: Phòng QLCL gửi là khoa làm được ngay. Khoa vẫn trả lại được phần không phù hợp.'],
  ['partial', 'Cho khoa gửi thẩm định trước từng tiêu chí', 'Tắt: khoa gửi một lần khi đủ cả tiêu chuẩn. Không dùng cho kỳ có quy trình riêng.'],
  ['fix', 'Phải quyết định khắc phục mọi tiêu chí Không đạt rồi mới phê duyệt', 'Tắt: phê duyệt trước, quyết định khắc phục sau cũng được. Kỳ có quy trình riêng thì theo sơ đồ của kỳ.'],
]
const DAYS = [
  ['ack', 'Khoa nhận hoặc trả lại phân công', 'Ngày làm việc, tính từ lúc gửi.'],
  ['fix', 'Hạn mặc định của việc khắc phục', 'Dùng khi không có hạn đề xuất và hạn kế hoạch đã qua. Nguy cơ Rất cao luôn tối đa 30 ngày.'],
  ['escAdmin', 'Quá hạn bao nhiêu ngày thì báo Phòng QLCL'],
  ['escLeader', 'Quá hạn bao nhiêu ngày thì báo lãnh đạo chỉ đạo'],
  ['round', 'Nhắc trước hạn của kỳ'],
  ['review', 'Nhắc trước hạn thẩm định'],
  ['task', 'Nhắc trước hạn công việc'],
  ['support', 'Nhắc trước hạn yêu cầu hỗ trợ'],
  ['milestone', 'Nhắc trước mốc lộ trình'],
  ['doc', 'Nhắc trước hạn rà soát văn bản'],
]

const MAX_STEPS = 5

function StepList({ steps, onChange, people, units }) {
  const setStep = (id, patch) => onChange(steps.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const move = (i, by) => {
    const out = [...steps]
    out.splice(i + by, 0, ...out.splice(i, 1))
    onChange(out)
  }
  return (
    <>
      <ol className="cfg-steps">
        {steps.map((s, i) => (
          <li key={s.id}>
            <div className="form-grid">
              <Field label={`Bước ${i + 1}: tên bước *`}>
                <input value={s.name} maxLength={100} placeholder="VD: Tổ trưởng kiểm tra" onChange={(e) => setStep(s.id, { name: e.target.value })} />
              </Field>
              <PeoplePicker label="Chọn đích danh người duyệt" people={people} units={units} value={s.people} onChange={(v) => setStep(s.id, { people: v })} />
              <div className="full row-gap wrap" role="group" aria-label={`Vai trò được duyệt ở bước ${i + 1}`}>
                {STEP_ROLES.map((r) => (
                  <label key={r} className="crit-only">
                    <input type="checkbox" checked={s.roles.includes(r)} onChange={(e) => setStep(s.id, { roles: STEP_ROLES.filter((x) => (x === r ? e.target.checked : s.roles.includes(x))) })} /> Tổ trưởng của người nộp (chưa xếp tổ thì mọi tổ trưởng trong khoa)
                  </label>
                ))}
              </div>
            </div>
            <div className="cfg-tools">
              <button type="button" className="icon-btn subtle" title="Đưa lên trước" aria-label={`Đưa bước ${i + 1} lên trước`} disabled={!i} onClick={() => move(i, -1)}>
                <ArrowUp size={15} />
              </button>
              <button type="button" className="icon-btn subtle" title="Đưa xuống sau" aria-label={`Đưa bước ${i + 1} xuống sau`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown size={15} />
              </button>
              <button type="button" className="icon-btn subtle" title="Xóa bước" aria-label={`Xóa bước ${i + 1}`} onClick={() => onChange(steps.filter((x) => x.id !== s.id))}>
                <X size={15} />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="btn" disabled={steps.length >= MAX_STEPS} onClick={() => onChange([...steps, { id: uid('b'), name: '', roles: [...STEP_ROLES], people: [] }])}>
        <Plus size={15} /> Thêm bước duyệt
      </button>
    </>
  )
}

export default function Config() {
  const { state, api } = useStore()
  const saved = configOf(state)
  const [draft, setDraft] = useState(null) // null: chưa sửa gì, luôn hiện bản mới nhất
  const [opened, setOpened] = useState(null)
  const f = draft || saved
  const edit = (patch) => {
    if (!draft) setOpened(state)
    setDraft({ ...f, ...patch })
  }
  const inUnit = {
    people: state.people.filter((p) => UNIT_STAFF.includes(p.role)),
    units: state.units,
  }
  const dirty = !same(f, saved)
  const block = dirty ? configBlock(state, f) : ''
  const save = async () => {
    if (!(await refresh())) return // đang lưu dở (bấm đúp)
    try {
      await saveFrom(opened, () => api.saveConfig(f))
      setDraft(null)
    } catch (e) {
      say(`Chưa lưu được: ${e.message}. Hãy bấm Bỏ thay đổi để xem bản mới nhất.`)
    }
  }

  return (
    <div className="page">
      <PageHead title="Cấu hình chung" sub="Áp dụng ngay cho mọi kỳ, kể cả minh chứng, công việc đang chờ duyệt. Các bước sau khi khoa gửi hồ sơ thì đặt cho từng kỳ ở trang Quy trình." />

      <section className="card">
        <h3>Trong khoa: duyệt minh chứng</h3>
        <p className="muted small">
          Các bước đi qua sau khi đầu mối nộp, trước khi trưởng khoa chấm và duyệt. Để trống thì nộp là đến thẳng trưởng khoa. Người chọn đích danh chỉ duyệt việc của khoa mình; khoa không có người phù hợp thì tự bỏ qua bước đó. Người của bước vắng thì trưởng khoa duyệt thay được, lịch sử ghi rõ.
        </p>
        <StepList {...inUnit} steps={f.workSteps} onChange={(workSteps) => edit({ workSteps })} />
      </section>

      <section className="card">
        <h3>Trong khoa: nghiệm thu công việc</h3>
        <p className="muted small">
          Các bước đi qua sau khi người làm nộp, trước khi người giao hoặc trưởng khoa nghiệm thu. Việc tự giao cho mình, việc của trưởng khoa và việc hỗ trợ khoa khác không qua các bước này.
        </p>
        <StepList {...inUnit} steps={f.taskSteps} onChange={(taskSteps) => edit({ taskSteps })} />
      </section>

      <section className="card">
        <h3>Quy tắc bắt buộc</h3>
        <div className="cfg-rules">
          {RULES.map(([k, label, hint]) => (
            <label key={k}>
              <input type="checkbox" checked={f[k]} onChange={(e) => edit({ [k]: e.target.checked })} />
              <span>
                {label}
                <span className="field-hint">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Thời hạn và nhắc việc (ngày)</h3>
        <div className="form-grid">
          {DAYS.map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint}>
              <input type="number" min={1} max={365} value={f.days[k] || ''} onChange={(e) => edit({ days: { ...f.days, [k]: Number(e.target.value) } })} />
            </Field>
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Tệp tải lên</h3>
        <p className="muted small">Áp dụng cho minh chứng, mẫu kiểm tra và văn bản. Tệp đã tải lên trước khi đổi vẫn giữ nguyên.</p>
        <div className="cfg-rules">
          {Object.entries(FILE_GROUPS).map(([k, g]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={f.uploads.types.includes(k)}
                onChange={(e) => edit({ uploads: { ...f.uploads, types: Object.keys(FILE_GROUPS).filter((x) => (x === k ? e.target.checked : f.uploads.types.includes(x))) } })}
              />
              <span>
                {g.label[0].toUpperCase() + g.label.slice(1)}
                <span className="field-hint">{Object.keys(g.types).join(', ')}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="form-grid flow-gap">
          <Field label="Dung lượng tối đa mỗi tệp (MB)" hint={`Từ 1 đến ${MAX_UPLOAD} MB. Tệp càng lớn thì bản sao lưu càng nặng.`}>
            <input type="number" min={1} max={MAX_UPLOAD} value={f.uploads.max || ''} onChange={(e) => edit({ uploads: { ...f.uploads, max: Number(e.target.value) } })} />
          </Field>
        </div>
      </section>

      <div className="card cfg-save">
        <Why>{block || (dirty ? 'Có thay đổi chưa lưu' : '')}</Why>
        {!same(f, DEFAULT_CONFIG) && (
          <button type="button" className="btn ghost" onClick={() => edit(DEFAULT_CONFIG)}>
            Về mặc định
          </button>
        )}
        <button type="button" className="btn" disabled={!draft} onClick={() => setDraft(null)}>
          Bỏ thay đổi
        </button>
        <button type="button" className="btn primary" disabled={!dirty || !!block} onClick={save}>
          Lưu cấu hình
        </button>
      </div>
    </div>
  )
}
