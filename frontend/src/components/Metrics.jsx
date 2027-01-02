import { useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { useStore, useMe, canManageAll, canManageScope, personName, saveBlock, unitName } from '../store'
import { METRIC_SOURCES, metricIssues, metricOk, nextPeriod, prevMetric, twinMetric } from '../lib/metrics'
import { fmtDate } from '../lib/rules'
import DataTable from './DataTable'
import { ask, say, Field, Modal, Options, ModalFoot, Select, need } from './ui'

// Sổ số liệu tổng hợp nhập tay từ HIS/EMR, đơn vị (F15).
// shortcut: chưa nối trực tiếp HIS/EMR, thêm nhập tự động khi bệnh viện có API hoặc tệp xuất chuẩn
export default function Metrics() {
  const { state, api } = useStore()
  const me = useMe()
  const [edit, setEdit] = useState(null)
  const [only, setOnly] = useState(false)
  const rows = state.metrics.map((m) => ({ m, issues: metricIssues(m, state.rounds.find((r) => r.id === m.roundId)) }))
  const review = rows.filter((x) => x.issues.length).length
  const shown = only ? rows.filter((x) => x.issues.length) : rows
  return (
    <>
    <div>
      <h1>Chỉ số & nguồn số liệu</h1>
      <div className="muted">Chỉ số có mục tiêu và số liệu tổng hợp dùng làm minh chứng, ghi rõ nguồn và kỳ. Thiếu nguồn, sai kỳ hoặc sai định dạng thì chưa xác nhận được.</div>
    </div>
    <div className="filters card">
      <label className="crit-only">
        <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Chỉ số liệu cần rà soát ({review})
      </label>
      <span className="grow" />
      <button
        className="btn primary"
        onClick={() => setEdit({ name: '', value: '', measure: '', target: '', better: 'high', source: '', unitId: me.unitId, period: '', roundId: state.activeRoundId, note: '' })}
      >
        <Plus size={16} /> Thêm số liệu
      </button>
    </div>
    <DataTable
      stt
      rows={shown}
      rowKey={({ m }) => m.id}
      resetKey={only}
      noun="số liệu"
      empty="Chưa có số liệu"
      emptyHint="Ghi số liệu tổng hợp từ HIS/EMR hoặc báo cáo của đơn vị, kèm nguồn và kỳ. Không nhập họ tên, mã người bệnh."
      cols={[
        {
          head: 'Chỉ số',
          cell: ({ m }) => (
            <>
              <b>{m.name}</b>
              <div className="muted small">
                {m.source || 'Chưa ghi nguồn'}, {unitName(state, m.unitId)}, {state.rounds.find((r) => r.id === m.roundId)?.name || 'theo dõi định kỳ'}
              </div>
              {m.note && <div className="small">{m.note}</div>}
            </>
          ),
        },
        {
          head: 'Kết quả',
          className: 'nowrap',
          cell: ({ m }) => {
            const ok = metricOk(m)
            const prev = prevMetric(state.metrics, m)
            return (
              <>
                <b>
                  {m.value} {m.measure}
                </b>
                <div className="muted small">Kỳ {m.period ? m.period.split('-').reverse().join('/') : 'chưa ghi'}</div>
                {m.target && (
                  <div className={`small ${ok == null ? 'muted' : ok ? 'tone-text-good' : 'tone-text-critical'}`}>
                    Mục tiêu {m.better === 'low' ? '≤' : '≥'} {m.target} {m.measure}
                    {ok != null && (ok ? ': đạt' : ': chưa đạt')}
                  </div>
                )}
                {prev && (
                  <div className="muted small">
                    Lần trước {prev.value} {prev.measure} ({prev.period.split('-').reverse().join('/')})
                  </div>
                )}
              </>
            )
          },
        },
        {
          head: 'Xác nhận',
          width: 190,
          cell: ({ m, issues }) => (
            <>
              {issues.map((t) => (
                <span key={t} className="badge s-overdue">
                  {t}
                </span>
              ))}
              {m.confirmed && (
                <span className="badge s-done" title={`${personName(state, m.confirmed.by)}, ${fmtDate(m.confirmed.at)}`}>
                  Đã xác nhận
                </span>
              )}
              {!m.confirmed && !issues.length && (canManageScope(me, m.unitId) ? <button className="btn sm" onClick={() => api.confirmMetric(m.id)}>Xác nhận</button> : <span className="badge s-review">Chờ xác nhận</span>)}
            </>
          ),
        },
        {
          className: 'nowrap',
          width: 150,
          cell: ({ m }) =>
            (canManageScope(me, m.unitId) || m.createdBy === me.id) && (
              <>
                <button
                  className="btn sm"
                  aria-label={`Nhập kỳ sau cho ${m.name}`}
                  onClick={() => {
                    const { id: _i, confirmed: _c, createdAt: _a, createdBy: _b, ...rest } = m
                    setEdit({ ...rest, value: '', period: nextPeriod(m.period) })
                  }}
                >
                  Kỳ sau
                </button>
                <button className="icon-btn" aria-label={`Sửa ${m.name}`} onClick={() => setEdit(m)}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn subtle" aria-label={`Xóa ${m.name}`} onClick={async () => (await ask('Xóa số liệu', `Xóa số liệu "${m.name}"?`, { danger: true })) && api.deleteMetric(m.id)}>
                  <Trash2 size={15} />
                </button>
              </>
            ),
        },
      ]}
    />
    {edit && <MetricModal metric={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function MetricModal({ metric, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [m, setM] = useState(metric)
  const set = (k) => (e) => setM({ ...m, [k]: e.target.value })
  const issues = metricIssues(m, state.rounds.find((r) => r.id === m.roundId))
  const twin = twinMetric(state.metrics, m)
  return (
    <Modal
      title={metric.id ? 'Sửa số liệu' : 'Thêm số liệu'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!m.name.trim() && 'tên chỉ số')}
          onClick={() => {
            const block = saveBlock('metrics', m, metric)
            if (block) return say(block)
            api.saveMetric(m, metric)
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="callout small">Chỉ ghi số liệu đã tổng hợp và ẩn danh, không nhập họ tên hoặc mã người bệnh.</div>
      <div className="form-grid">
        <Field label="Tên chỉ số *" full>
          <input value={m.name} onChange={set('name')} placeholder="VD: Tỷ lệ tuân thủ vệ sinh tay" autoFocus />
        </Field>
        <Field label="Giá trị" hint="1.500 là một nghìn năm trăm; phần lẻ dùng dấu phẩy: 82,5.">
          <input value={m.value} onChange={set('value')} inputMode="decimal" placeholder="VD: 82,5" />
        </Field>
        <Field label="Đơn vị tính">
          <input value={m.measure} onChange={set('measure')} placeholder="%, lượt, phút" />
        </Field>
        <Field label="Mục tiêu" hint="Bỏ trống nếu chỉ là số liệu minh chứng.">
          <input value={m.target || ''} onChange={set('target')} inputMode="decimal" placeholder="VD: 80" />
        </Field>
        <Field label="Đạt khi">
          <Select value={m.better || 'high'} onChange={set('better')}>
            <option value="high">Từ mục tiêu trở lên</option>
            <option value="low">Từ mục tiêu trở xuống</option>
          </Select>
        </Field>
        <Field label="Nguồn">
          <Select value={m.source} onChange={set('source')}>
            <option value="">— Chọn —</option>
            {METRIC_SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>
        <Field label="Đơn vị cung cấp">
          <Select value={m.unitId} onChange={set('unitId')} disabled={!!metric.id && !canManageAll(me)}>
            <Options items={state.units} />
          </Select>
        </Field>
        <Field label="Kỳ số liệu (tháng)">
          <input type="month" value={m.period} onChange={set('period')} />
        </Field>
        <Field label="Dùng cho kỳ đánh giá">
          <Select value={m.roundId} onChange={set('roundId')}>
            <option value="">Không gắn kỳ, theo dõi định kỳ</option>
            <Options items={state.rounds} />
          </Select>
        </Field>
        <Field label="Cách lấy số liệu, ghi chú" full>
          <textarea rows={2} value={m.note} onChange={set('note')} />
        </Field>
      </div>
      {twin && (
        <div className="small tone-text-critical" role="alert">
          Chỉ số này đã có số liệu kỳ {m.period.split('-').reverse().join('/')}: {twin.value} {twin.measure}. Nên sửa bản đã có; lưu thêm thì Lộ trình chỉ tính bản nhập sau.
        </div>
      )}
      {issues.length > 0 && <div className="muted small">Lưu được nhưng sẽ vào danh sách cần rà soát: {issues.join(', ').toLowerCase()}.</div>}
    </Modal>
  )
}
