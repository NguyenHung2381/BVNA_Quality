import { useMemo, useState } from 'react'
import { useStore, useMe, canManageAll, canSetLead, canViewAll, personName, unitName } from '../store'
import { STANDARDS, critKey } from '../data/catalog'
import { isCheckLocked, isResultLocked, rulesOf } from '../lib/coop'
import { RESULTS, critsOf, fmtDate, isOverdue, isScoring } from '../lib/rules'
import { dossierOf, isAppraised } from '../lib/dossier'
import { parseKey } from '../lib/resp'
import { HEAD_ROLES } from '../lib/taskflow'
import { canFillCheck, checkRows, checkStats } from '../lib/unitCheck'
import DataTable from '../components/DataTable'
import { ask, DraftInput, Empty, PeoplePicker, ResultBadge, ResultBar, StatusBadge, Tabs, Options, PageHead, ResultPicker, Select } from '../components/ui'
import TaskModal, { newTask } from '../components/TaskModal'
import CritPicker from '../components/CritPicker'

export default function UnitChecks({ query }) {
  const { state, api } = useStore()
  const me = useMe()
  const viewAll = canViewAll(me)
  const [tab, setTab] = useState(query.get('tab') || (viewAll ? 'sum' : 'fill'))
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const rows = useMemo(() => checkRows(state), [state])
  const scoring = round && round.kind !== 'assign'
  // tiêu chuẩn dùng hai khoa chấm độc lập; người của khoa chỉ thấy tiêu chuẩn khoa được phân
  const double = scoring ? STANDARDS.filter((s) => (viewAll || rows.some((r) => r.s === s && r.unit === me.unitId)) && rulesOf(state, s.code).grade === 'double').map((s) => s.code) : []
  const items = [['sum', 'Tổng hợp'], canSetLead(me) && ['assign', 'Phân tiêu chí cho khoa'], ['fill', 'Khoa chấm']].filter(Boolean)
  return (
    <div className="page">
      <PageHead
        title="Khoa tự đánh giá"
        sub={
          <>
            {scoring && `Kỳ "${round.name}"${round.date ? `, hạn ${fmtDate(round.date)}` : ''}. `}
            Từng khoa tự chấm phần được phân, kết quả tự lưu.
          </>
        }
      />
      {!scoring ? (
        <section className="card">
          <Empty title="Đợt đang chọn không chấm điểm">Chọn một kỳ tự đánh giá để tiếp tục.</Empty>
          <div className="chips">
            {state.rounds.filter((r) => r.kind !== 'assign').map((r) => (
              <button key={r.id} className="btn" onClick={() => api.setActiveRound(r.id)}>
                {r.name}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          {double.length > 0 && (
            <div className="callout small">
              <b>Hai khoa chấm độc lập</b> ở {double.length === STANDARDS.length ? 'mọi tiêu chuẩn' : `tiêu chuẩn ${double.slice(0, 8).join(', ')}${double.length > 8 ? ` và ${double.length - 8} tiêu chuẩn khác` : ''}`}: kết quả khoa chấm ở đây được đối chiếu với kết quả của khoa chủ trì. Khoa chủ trì chỉ thấy kết quả này khi cả hai bên đã chấm, và từ lúc đó điểm ở đây bị khóa, chỉ còn sửa được ghi chú.
              {canSetLead(me) && ' Mỗi tiêu chí phải được phân cho ít nhất một khoa khác khoa chủ trì.'}
            </div>
          )}
          {viewAll && <Tabs value={tab} onChange={setTab} items={items} />}
          {viewAll && tab === 'sum' && <Summary rows={rows} />}
          {canSetLead(me) && tab === 'assign' && <AssignChecks key={round.id} rows={rows} round={round} />}
          {(!viewAll || tab === 'fill') && <Fill rows={rows} round={round} start={query.get('u')} />}
        </>
      )}
    </div>
  )
}

const UnitSelect = ({ units, value, onChange, all }) => (
  <Select aria-label="Khoa, phòng" value={value} onChange={(e) => onChange(e.target.value)}>
    {all && <option value="">Mọi khoa, phòng</option>}
    <Options items={units} />
  </Select>
)

// ---------- QLCL: khoa nào chưa đạt tiêu chí nào ----------
function Summary({ rows }) {
  const { state } = useStore()
  const me = useMe()
  const [unit, setUnit] = useState('')
  const [result, setResult] = useState('khongdat')
  const [task, setTask] = useState(null)
  const stats = checkStats(rows)
  const units = state.units.filter((u) => stats[u.id])
  const shown = rows.filter((r) => (!unit || r.unit === unit) && (r.x.result || 'chua') === result)
  if (!rows.length) return <Empty title="Chưa phân tiêu chí nào cho khoa trong kỳ này">Mở thẻ Phân tiêu chí cho khoa để bắt đầu.</Empty>

  const plan = ({ s, c, unit: u, x }) =>
    setTask(
      newTask(state, {
        standardCode: s.code,
        criteria: [c.no],
        unitId: u,
        assigneeId: state.people.find((p) => p.unitId === u && HEAD_ROLES.includes(p.role))?.id || '',
        capa: { cause: '', immediate: '', indicator: '', target: '' },
        title: `Khắc phục tiêu chí ${s.code}.${c.no} tại ${unitName(state, u)}`,
        description: x.note ? `Khoa tự đánh giá Không đạt: ${x.note}` : '',
      }),
    )
  return (
    <>
      <DataTable
        stt
        rows={units}
        noun="khoa, phòng"
        rowClass={({ id }) => unit === id && 'row-active'}
        cols={[
          {
            head: 'Khoa, phòng',
            cell: ({ id, name }) => (
              <button type="button" className="link-btn" aria-pressed={unit === id} onClick={() => setUnit(unit === id ? '' : id)}>
                {name}
              </button>
            ),
          },
          { head: 'Được phân', className: 'num', cell: ({ id }) => stats[id].total },
          { head: 'Đã chấm', className: 'num', cell: ({ id }) => stats[id].total - stats[id].chua },
          { head: 'Đạt', className: 'num', cell: ({ id }) => stats[id].dat },
          { head: 'Không đạt', className: 'num', cell: ({ id }) => <span className={stats[id].khongdat ? 'tone-text-critical' : ''}>{stats[id].khongdat}</span> },
          { head: 'Kết quả', width: '25%', cell: ({ id }) => <ResultBar c={stats[id]} /> },
        ]}
      />

      <div className="filters card">
        <Select aria-label="Kết quả" value={result} onChange={(e) => setResult(e.target.value)}>
          <Options items={Object.entries(RESULTS).map(([k, r]) => [k, r.label])} />
          <option value="chua">Chưa đánh giá</option>
        </Select>
        <UnitSelect units={units} value={unit} onChange={setUnit} all />
        <span className="muted small">{shown.length} tiêu chí theo khoa</span>
      </div>
      <DataTable
        stt
        rows={shown}
        rowKey={(r) => `${r.unit}/${r.s.code}#${r.c.no}`}
        resetKey={`${unit}|${result}`}
        noun="tiêu chí"
        empty="Không có tiêu chí phù hợp"
        cols={[
          {
            head: 'Tiêu chí',
            cell: ({ s, c }) => (
              <>
                <a href={`#/standards/${s.code}?c=${c.no}`} className="code">
                  {s.code}.{c.no}
                </a>{' '}
                <span className={`lv-pill lv${c.level}`}>Mức {c.level}</span>
                <div>{c.text.split('\n')[0]}</div>
              </>
            ),
          },
          { head: 'Khoa, phòng', cell: (r) => unitName(state, r.unit) },
          {
            head: 'Khoa ghi',
            cell: ({ x }) => (
              <>
                {x.note || <span className="muted">{x.result === 'khongdat' ? 'Khoa chưa nêu nội dung chưa đạt' : '—'}</span>}
                {x.by && (
                  <div className="muted small">
                    {personName(state, x.by)}, {fmtDate(x.at)}
                  </div>
                )}
              </>
            ),
          },
          ...(result === 'khongdat'
            ? [
                {
                  head: 'Việc khắc phục',
                  cell: (r) => {
                    const { s, c } = r
                    const tasks = state.tasks.filter((t) => t.standardCode === s.code && t.unitId === r.unit && t.criteria?.includes(c.no))
                    const d = dossierOf(state, s.code)
                    const ready = isAppraised(d) || !!d?.fixes // quy trình riêng có thể quyết định khắc phục trước khi phê duyệt
                    const canFix = ready && (me.role === 'leader' || (canManageAll(me) && d.fixes?.[c.no]))
                    return (
                      <>
                        {tasks.map((t) => (
                          <button key={t.id} type="button" className="link-btn" title={t.title} onClick={() => setTask(t)}>
                            <StatusBadge status={t.status} overdue={isOverdue(t)} />
                          </button>
                        ))}
                        {!tasks.length && <div className="small tone-text-warning-ink">{!ready ? 'Chờ thẩm định xong' : canFix ? 'Chưa có việc' : 'Chờ Ban Giám đốc quyết định'}</div>}
                        {!tasks.length && canFix && (
                          <button type="button" className="btn sm" onClick={() => plan(r)}>
                            Giao khắc phục
                          </button>
                        )}
                      </>
                    )
                  },
                },
              ]
            : []),
        ]}
      />
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
    </>
  )
}

// ---------- QLCL: chọn tiêu chí × chọn khoa ----------
function AssignChecks({ rows, round }) {
  const { state, api } = useStore()
  const [sel, setSel] = useState(() => new Set())
  const [units, setUnits] = useState([])
  const unitsOf = useMemo(() => {
    const m = {}
    for (const r of rows) (m[critKey(r.s.code, r.c.no)] ||= []).push(r.unit)
    return m
  }, [rows])
  if (round.status === 'closed') return <Empty title="Kỳ đã chốt, không đổi được phân công" />

  const apply = async (on) => {
    const picks = {}
    for (const k of sel) {
      const { code, no } = parseKey(k)
      ;(picks[code] ||= []).push(no)
    }
    const lost = on ? 0 : rows.filter((r) => units.includes(r.unit) && sel.has(critKey(r.s.code, r.c.no)) && (r.x.result || r.x.note)).length
    if (lost && !(await ask('Bỏ phân', `Bỏ phân sẽ xóa ${lost} kết quả khoa đã chấm. Không thể hoàn tác. Tiếp tục?`, { danger: true }))) return
    api.assignChecks(round.id, units, picks, on)
    setSel(new Set())
  }
  return (
    <>
      <section className="card">
        <h3>1. Chọn khoa, phòng</h3>
        <PeoplePicker noun="khoa, phòng" people={state.units} value={units} onChange={setUnits} />
      </section>

      <div className="bulk-bar card">
        <b>
          {sel.size} tiêu chí, {units.length} khoa
        </b>
        <button className="btn sm primary" disabled={!sel.size || !units.length} onClick={() => apply(true)}>
          Phân cho khoa
        </button>
        <button className="btn sm" disabled={!sel.size || !units.length} onClick={() => apply(false)}>
          Bỏ phân
        </button>
        <span className="grow" />
        <button className="btn sm ghost" disabled={!sel.size} onClick={() => setSel(new Set())}>
          Bỏ chọn tiêu chí
        </button>
      </div>

      <CritPicker
        title="2. Chọn tiêu chí"
        sel={sel}
        setSel={setSel}
        crits={(s) => critsOf(s, state.overrides, round.id)}
        count={(s, keys) => `${keys.filter((k) => unitsOf[k]).length}/${keys.length} tiêu chí đã phân`}
        note={(k) => (unitsOf[k] ? `Đã phân: ${unitsOf[k].map((u) => unitName(state, u)).join(', ')}` : 'Chưa phân cho khoa nào')}
      />
    </>
  )
}

// ---------- Khoa: chấm các tiêu chí được phân ----------
function Fill({ rows, round, start }) {
  const { state, api } = useStore()
  const me = useMe()
  const viewAll = canViewAll(me)
  const [pick, setPick] = useState(start || me.unitId)
  const [result, setResult] = useState('')
  const unit = viewAll ? pick : me.unitId
  const mine = rows.filter((r) => r.unit === unit)
  const n = checkStats(mine)[unit]
  const canFill = isScoring(round) && canFillCheck(me, unit)
  const shown = mine.filter((r) => !result || (r.x.result || 'chua') === result)
  const stds = [...new Set(shown.map((r) => r.s))]
  return (
    <>
      <div className="filters card">
        {viewAll && <UnitSelect units={state.units} value={unit} onChange={setPick} />}
        <Select aria-label="Kết quả" value={result} onChange={(e) => setResult(e.target.value)}>
          <option value="">Mọi kết quả</option>
          <option value="chua">Chưa đánh giá</option>
          <Options items={Object.entries(RESULTS).map(([k, r]) => [k, r.label])} />
        </Select>
        {n && (
          <span className="muted small">
            Đã chấm {n.total - n.chua}/{n.total}, Không đạt {n.khongdat}. Kết quả tự lưu và gửi ngay về Phòng QLCL.
          </span>
        )}
      </div>
      {!shown.length && <Empty title={mine.length ? 'Không có tiêu chí phù hợp bộ lọc' : 'Khoa chưa được phân tiêu chí nào trong kỳ này'} />}
      {stds.map((s) => (
        <section key={s.code} className="card tight unit-std">
          <h3 className="pad">
            <span className="code">{s.code}</span> {s.title} {rulesOf(state, s.code).grade === 'double' && <span className="badge s-doing">Đối chiếu với khoa chủ trì</span>}
          </h3>
          {shown.filter((r) => r.s === s).map(({ c, x }) => {
            const editable = canFill && !isCheckLocked(state, unit, s.code, c.no)
            const locked = editable && isResultLocked(state, unit, s.code, c.no)
            const save = (patch) => api.fillCheck(round.id, unit, s.code, c.no, patch)
            const label = x.result === 'khongdat' ? 'Nội dung chưa đạt, nguyên nhân' : 'Minh chứng, ghi chú'
            return (
              <div key={c.no} className="crit">
                <div className="crit-row">
                  <span className="crit-no">{c.no}</span>
                  <div className="grow">
                    <div className="crit-text">{c.text}</div>
                    <div className="crit-meta">
                      <span className={`lv-pill lv${c.level}`}>Mức {c.level}</span>
                      <ResultBadge result={x.result} />
                      {locked && <span className="badge b-chua">Đã khóa điểm</span>}
                      {x.by && (
                        <span className="muted small">
                          {personName(state, x.by)}, {fmtDate(x.at)}
                        </span>
                      )}
                    </div>
                    {editable ? (
                      <DraftInput
                        as="textarea"
                        rows={x.result === 'khongdat' ? 2 : 1}
                        style={{ width: '100%', marginTop: 6 }}
                        value={x.note || ''}
                        placeholder={label}
                        aria-label={`${label}, tiêu chí ${s.code}.${c.no}`}
                        onSave={(v) => v.trim() !== (x.note || '') && save({ note: v.trim() })}
                      />
                    ) : (
                      x.note && <div className="small">{x.note}</div>
                    )}
                  </div>
                  <ResultPicker label={`Kết quả tiêu chí ${s.code}.${c.no}`} value={x.result} disabled={!editable || locked} onPick={(k) => save({ result: x.result === k ? null : k })} />
                </div>
              </div>
            )
          })}
        </section>
      ))}
    </>
  )
}
