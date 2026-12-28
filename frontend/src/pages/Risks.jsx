import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore, useMe, assignmentOf, canConfirmEffect, canManageAll, effectBlock, personName, unitName } from '../store'
import { critKey } from '../data/catalog'
import { dossierOf, filterStds } from '../lib/dossier'
import { FREQ, IMPACT, RISK, allCrits, fmtDate, isHighRisk, isOverdue, riskOf } from '../lib/rules'
import { visibleCrits } from '../lib/view'
import { respOf } from '../lib/resp'
import { workDue } from '../lib/work'
import DataTable from '../components/DataTable'
import { DateInput, Field, Modal, RiskBadge, ScopeFilter, StatusBadge, Options, ModalFoot, PageHead, RiskMatrix, Select, need } from '../components/ui'
import TaskModal, { newTask } from '../components/TaskModal'

const RANK = { ratcao: 0, cao: 1, tb: 2, thap: 3 }

export default function Risks() {
  return (
    <div className="page">
      <PageHead title="Nguy cơ" sub="Tiêu chí Không đạt xếp theo ma trận nguy cơ (Bảng 3). Sau khi thẩm định xong, Ban Giám đốc quyết định tiêu chí nào cần khắc phục ở hồ sơ tiêu chuẩn." />
      <Register />
    </div>
  )
}

export function CapaPage() {
  const { state } = useStore()
  const me = useMe()
  const [task, setTask] = useState(null)
  return (
    <div className="page">
      <PageHead title="Khắc phục & cải tiến" sub="Nguyên nhân, hành động, thời hạn và kết quả đo, theo dõi đến khi xác nhận có hiệu quả.">
        {(canManageAll(me) || me.role === 'manager') && (
          <button className="btn primary" onClick={() => setTask(newTask(state, { capa: { cause: '', immediate: '', indicator: '', target: '' } }))}>
            <Plus size={16} /> Thêm đề án cải tiến
          </button>
        )}
      </PageHead>
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
      <Capa list={state.tasks.filter((t) => t.capa)} />
    </div>
  )
}

function Register() {
  const { state } = useStore()
  const me = useMe()
  const [scope, setScope] = useState({ unit: '', prio: '' })
  const [cell, setCell] = useState('') // 'tần suất-hậu quả'
  const [task, setTask] = useState(null)
  const rows = useMemo(() => {
    const seen = visibleCrits(state, me)
    const assess = state.assessments[state.activeRoundId] || {}
    return filterStds(state, scope)
      .filter((s) => assignmentOf(state, s.code).applicable)
      .flatMap((s) => allCrits(s, state.overrides).map((c) => ({ s, c, a: assess[critKey(s.code, c.no)] })))
      .filter((x) => x.a?.result === 'khongdat' && seen.get(x.s.code)?.has(x.c.no))
      .map((x) => ({ ...x, risk: riskOf(x.a.freq, x.a.impact) }))
      .sort((a, b) => (RANK[a.risk] ?? -1) - (RANK[b.risk] ?? -1)) // chưa đánh giá nguy cơ lên đầu
  }, [state, me, scope])
  const shown = cell ? rows.filter((x) => `${x.a.freq}-${x.a.impact}` === cell) : rows
  const unrated = rows.filter((x) => !x.risk).length
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h3>Ma trận nguy cơ</h3>
          <ScopeFilter units={state.units} value={scope} onChange={setScope} />
        </div>
        <div>
          <RiskMatrix
            cell={(freq, impact, k) => {
              const id = `${freq}-${impact}`
              const n = rows.filter((x) => `${x.a.freq}-${x.a.impact}` === id).length
              return (
                <button type="button" className={`cell-btn ${cell === id ? 'on' : ''}`} disabled={!n} aria-pressed={cell === id} title={`${FREQ[freq - 1]}, ${IMPACT[impact - 1]}: ${RISK[k].label}`} onClick={() => setCell(cell === id ? '' : id)}>
                  {n}
                </button>
              )
            }}
          />
        </div>
        <p className="muted small">
          Bấm một ô để lọc danh sách. {unrated > 0 && `${unrated} tiêu chí Không đạt chưa đánh giá nguy cơ.`}{' '}
          {cell && (
            <button type="button" className="link-btn" onClick={() => setCell('')}>
              Bỏ lọc
            </button>
          )}
        </p>
      </section>
      <DataTable
        stt
        rows={shown}
        rowKey={({ s, c }) => `${s.code}#${c.no}`}
        resetKey={`${scope.unit}|${scope.prio}|${cell}`}
        noun="tiêu chí"
        empty="Không có tiêu chí Không đạt"
        cols={[
          {
            head: 'Tiêu chí',
            cell: ({ s, c, a }) => (
              <>
                <a href={`#/standards/${s.code}?c=${c.no}`} className="code">
                  {s.code}.{c.no}
                </a>
                <div>{c.text.split('\n')[0]}</div>
                <div className="muted small">{a.gap || 'Chưa mô tả khoảng trống'}</div>
              </>
            ),
          },
          { head: 'Nguy cơ', cell: ({ risk }) => (risk ? <RiskBadge risk={risk} /> : <span className="badge s-review">Chưa đánh giá</span>) },
          {
            head: 'Phụ trách, hạn',
            cell: ({ s, c, a }) => (
              <>
                {a.ownerId ? personName(state, a.ownerId) : unitName(state, respOf(state, s.code, c.no).lead)}
                {a.due && <div className="muted small">{fmtDate(a.due)}</div>}
              </>
            ),
          },
          {
            head: 'Việc khắc phục',
            cell: ({ s, c, a, risk }) => {
              const tasks = state.tasks.filter((t) => t.standardCode === s.code && t.criteria?.includes(c.no))
              const fix = dossierOf(state, s.code)?.fixes?.[c.no]
              if (tasks.length)
                return tasks.map((t) => (
                  <button key={t.id} type="button" className="link-btn" title={t.title} onClick={() => setTask(t)}>
                    <StatusBadge status={t.status} overdue={isOverdue(t)} />
                  </button>
                ))
              if (fix === false) return <span className="small muted">Ban Giám đốc: chưa khắc phục kỳ này</span>
              if (fix == null)
                return (
                  <a href={`#/standards/${s.code}?tab=dossier`} className={`small ${isHighRisk(risk) ? 'tone-text-critical' : 'tone-text-warning-ink'}`}>
                    Chờ thẩm định, Ban Giám đốc quyết định
                  </a>
                )
              return (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() =>
                    setTask(
                      newTask(state, {
                        standardCode: s.code,
                        criteria: [c.no],
                        capa: { cause: '', immediate: '', indicator: '', target: '' },
                        title: `Khắc phục tiêu chí ${s.code}.${c.no}`,
                        description: [a.gap && `Khoảng trống: ${a.gap}`, a.solution && `Giải pháp: ${a.solution}`].filter(Boolean).join('\n'),
                        assigneeId: a.ownerId || respOf(state, s.code, c.no).focal || '',
                        due: a.due || workDue(state, s.code, c.no).due || '',
                        priority: isHighRisk(risk) ? 'high' : 'normal',
                      }),
                    )
                  }
                >
                  Giao xử lý
                </button>
              )
            },
          },
        ]}
      />
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
    </>
  )
}

const effectOf = (t) => (t.status !== 'done' ? 'open' : t.capa.effects?.at(-1)?.ok ? 'ok' : 'wait')
const EFFECT = { wait: ['Chờ xác nhận hiệu quả', 's-review'], open: ['Đang khắc phục', 's-doing'], ok: ['Có hiệu quả', 's-done'] }

function Capa({ list }) {
  const { state } = useStore()
  const me = useMe()
  const [f, setF] = useState('')
  const [task, setTask] = useState(null)
  const [confirming, setConfirming] = useState(null)
  const shown = list.filter((t) => !f || effectOf(t) === f)
  return (
    <>
      <div className="filters card">
        <Select aria-label="Trạng thái cải tiến" value={f} onChange={(e) => setF(e.target.value)}>
          <option value="">Tất cả ({list.length})</option>
          <Options items={Object.entries(EFFECT).map(([k, [label]]) => [k, `${label} (${list.filter((t) => effectOf(t) === k).length})`])} />
        </Select>
        <span className="muted small">Việc tạo từ tiêu chí Không đạt và đề án cải tiến nằm ở đây. Hoàn thành và có hiệu quả là hai mốc riêng.</span>
      </div>
      <DataTable
        stt
        rows={shown}
        resetKey={f}
        noun="việc"
        empty="Chưa có hành động cải tiến"
        cols={[
          {
            head: 'Việc khắc phục, cải tiến',
            cell: (t) => (
              <>
                <button type="button" className="link-btn" onClick={() => setTask(t)}>
                  {t.title}
                </button>
                <div className="muted small">
                  {personName(state, t.assigneeId)}, {unitName(state, t.unitId)}, hạn {fmtDate(t.due)}
                </div>
                <div className="small">{t.capa.cause ? `Nguyên nhân: ${t.capa.cause}` : <span className="tone-text-warning-ink">Chưa ghi nguyên nhân</span>}</div>
              </>
            ),
          },
          {
            head: 'Chỉ số, kết quả đo',
            width: '28%',
            cell: (t) => {
              const last = t.capa.effects?.at(-1)
              return (
                <>
                  {t.capa.indicator && `${t.capa.indicator}. `}
                  {t.capa.target && `Mục tiêu: ${t.capa.target}`}
                  {last && (
                    <div className={`small ${last.ok ? 'tone-text-good' : 'tone-text-critical'}`}>
                      Đo gần nhất: {last.value} ({last.ok ? 'có hiệu quả' : 'chưa hiệu quả'}){last.residual && `. Nguy cơ còn lại: ${RISK[last.residual].label}`}
                    </div>
                  )}
                </>
              )
            },
          },
          {
            head: 'Trạng thái',
            width: 190,
            cell: (t) => {
              const [label, cls] = EFFECT[effectOf(t)]
              return (
                <>
                  <span className={`badge ${isOverdue(t) ? 's-overdue' : cls}`}>{isOverdue(t) ? 'Quá hạn' : label}</span>
                  {canConfirmEffect(me, t) && (
                    <button className="btn sm" onClick={() => setConfirming(t)}>
                      Xác nhận hiệu quả
                    </button>
                  )}
                </>
              )
            },
          },
        ]}
      />
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
      {confirming && <EffectModal task={confirming} onClose={() => setConfirming(null)} />}
    </>
  )
}

function EffectModal({ task, onClose }) {
  const { api } = useStore()
  const [f, setF] = useState({ ok: true, value: '', note: '', due: '', residual: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const block = effectBlock(task, f.ok)
  const why = need(!f.value.trim() && 'kết quả đo', !f.ok && !f.note.trim() && 'nguyên nhân chưa hiệu quả', !f.ok && !f.due && 'hạn mới') || (block && 'Việc chưa có minh chứng hoàn thành')
  return (
    <Modal
      title="Xác nhận hiệu quả"
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={why}
          onClick={() => {
            api.confirmEffect(task.id, f)
            onClose()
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
            <option value="0">Chưa hiệu quả, mở lại việc với hạn mới</option>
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
