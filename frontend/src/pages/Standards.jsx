import { useMemo, useState, useEffect } from 'react'
import { Filter, X, ChevronRight } from 'lucide-react'
import { useStore, useMe, assignmentOf, unitName, personName } from '../store'
import { STANDARDS, META, TCCS_VERSION, fold, critKey, PHASES, phaseDue, phaseOf, CHAPTER_OPTIONS } from '../data/catalog'
import { allCrits, critSource, critsOf, hospitalStats, passOf, QUALITY, pct, riskOf, fmtDate } from '../lib/rules'
import { leadersOf, resolveResp } from '../lib/resp'
import { visibleCrits } from '../lib/view'
import DataTable, { Table } from '../components/DataTable'
import { ResultBar, QualityBadge, PriorityTag, ResultBadge, RiskBadge, Tabs, go, Empty, SearchBox, Options, PageHead, Select } from '../components/ui'

const highlight = (text, q) => {
  if (!q) return text
  const f = fold(text)
  const i = f.indexOf(fold(q))
  if (i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

export default function Standards({ query }) {
  const { state } = useStore()
  const me = useMe()
  const seen = useMemo(() => visibleCrits(state, me), [state, me])
  const assess = state.assessments[state.activeRoundId] || {}
  const H = useMemo(() => hospitalStats(assess, state.overrides, state.activeRoundId, undefined, passOf(state.rounds.find((r) => r.id === state.activeRoundId))), [assess, state.overrides, state.activeRoundId, state.rounds])

  const [f, setF] = useState({})
  useEffect(() => {
    setF({
      q: query.get('q') || '',
      chapter: query.get('chapter') || '',
      unit: query.get('unit') ?? '',
      leader: '',
      priority: '',
      quality: '',
      result: query.get('result') || '',
      level: '',
      phase: query.get('phase') || '',
    })
  }, [query.toString()])
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const [view, setView] = useState('std')
  const critMode = view === 'crit' || !!f.q || !!f.result || !!f.phase

  const stds = useMemo(
    () =>
      STANDARDS.filter((s) => {
        if (!seen.get(s.code)?.size) return false
        const a = assignmentOf(state, s.code)
        if (f.chapter && s.chapter !== f.chapter) return false
        if (f.unit !== '' && f.unit !== undefined && (a.lead || '') !== f.unit && !a.coop?.includes(f.unit) && !critsOf(s, state.overrides, state.activeRoundId).some((c) => resolveResp(state, s.code, c.level, c.no).lead === f.unit)) return false
        if (f.leader && a.leader !== f.leader) return false
        if (f.priority && String(a.priority) !== f.priority) return false
        if (f.quality && H.per[s.code].quality !== f.quality) return false
        return true
      }),
    [f, state, H, seen],
  )

  const crits = useMemo(() => {
    if (!critMode) return []
    const qq = fold(f.q)
    const out = []
    for (const s of stds) {
      const { priority } = assignmentOf(state, s.code)
      for (const c of allCrits(s, state.overrides)) {
        if (!seen.get(s.code).has(c.no)) continue
        if (f.level && String(c.level) !== f.level) continue
        const phase = phaseOf(c.level, priority)
        if (f.phase && String(phase) !== f.phase) continue
        const a = assess[critKey(s.code, c.no)]
        if (f.result === 'chua' ? a?.result : f.result && a?.result !== f.result) continue
        if (qq && !fold(c.text).includes(qq) && !fold(s.title).includes(qq) && !(s.code + '.' + c.no).startsWith(f.q)) continue
        out.push({ s, c, a, phase })
      }
    }
    return out
  }, [critMode, stds, f, assess, state, seen])

  const activeFilters = Object.entries(f).filter(([, v]) => v).length
  const groups = useMemo(() => {
    const g = {}
    for (const s of stds) (g[s.group] ||= []).push(s)
    return g
  }, [stds])

  return (
    <div className="page">
      <PageHead title="Tiêu chuẩn, tiêu chí" sub={<>{TCCS_VERSION}. Chọn một tiêu chuẩn để xem nguyên văn, chấm điểm từng tiêu chí, phân công và theo dõi khắc phục.</>} />

      <div className="filters card">
        <SearchBox value={f.q || ''} onChange={(q) => set('q', q)} placeholder={`Tìm trong ${H.totals.total.toLocaleString('vi-VN')} tiêu chí (không dấu được), hoặc mã như 2.1.5`} />
        <Select value={f.chapter || ''} onChange={(e) => set('chapter', e.target.value)}>
          <option value="">Tất cả chương</option>
          <Options items={CHAPTER_OPTIONS} />
        </Select>
        <Select value={f.unit ?? ''} onChange={(e) => set('unit', e.target.value)}>
          <option value="">Tất cả đơn vị (chủ trì/phối hợp)</option>
          <Options items={state.units} />
        </Select>
        <Select value={f.leader || ''} onChange={(e) => set('leader', e.target.value)}>
          <option value="">Lãnh đạo chỉ đạo</option>
          <Options items={leadersOf(state).map((l) => [l.id, `${l.title} ${l.name}`])} />
        </Select>
        <Select value={f.priority || ''} onChange={(e) => set('priority', e.target.value)}>
          <option value="">Mọi ưu tiên</option>
          <option value="1">Ưu tiên 1</option>
          <option value="2">Ưu tiên 2</option>
          <option value="3">Ưu tiên 3</option>
        </Select>
        <Select value={f.quality || ''} onChange={(e) => set('quality', e.target.value)}>
          <option value="">Mọi mức đạt</option>
          <Options items={Object.entries(QUALITY).map(([k, v]) => [k, v.label])} />
        </Select>
        <Select value={f.result || ''} onChange={(e) => set('result', e.target.value)}>
          <option value="">Mọi kết quả tiêu chí</option>
          <option value="dat">Đạt</option>
          <option value="khongdat">Không đạt</option>
          <option value="chua">Chưa đánh giá</option>
        </Select>
        <Select value={f.level || ''} onChange={(e) => set('level', e.target.value)}>
          <option value="">Mọi mức tiêu chí</option>
          <option value="1">Mức 1</option>
          <option value="2">Mức 2</option>
          <option value="3">Mức 3</option>
        </Select>
        <Select value={f.phase || ''} onChange={(e) => set('phase', e.target.value)}>
          <option value="">Mọi đợt triển khai</option>
          <Options items={Object.entries(PHASES).map(([k, p]) => [k, `Đợt ${k}: ${p.label} (hạn ${fmtDate(phaseDue(state, k))})`])} />
        </Select>
        {activeFilters > 0 && (
          <button className="btn ghost sm" onClick={() => go('/standards')}>
            <X size={14} /> Bỏ lọc
          </button>
        )}
      </div>

      <div className="row-between">
        <Tabs
          value={critMode ? 'crit' : 'std'}
          onChange={(v) => {
            setView(v)
            if (v === 'std') setF((x) => ({ ...x, q: '', result: '', phase: '' }))
          }}
          items={[
            ['std', 'Theo tiêu chuẩn', stds.length],
            ['crit', 'Danh sách tiêu chí', critMode ? crits.length : stds.reduce((n, s) => n + seen.get(s.code).size, 0)],
          ]}
        />
        <span className="muted small">
          <Filter size={13} /> {activeFilters} bộ lọc
        </span>
      </div>

      {!critMode &&
        (stds.length === 0 ? (
          <Empty title="Không có tiêu chuẩn phù hợp bộ lọc" />
        ) : (
          Object.entries(groups).map(([g, list]) => (
            <section key={g} className="card tight">
              <div className="group-head">
                <span className="code">{g}</span> {META.groups[g].title}
                <span className="muted small"> · Phần {list[0].part}. {META.parts[list[0].part]}, Chương {META.groups[g].chapter}</span>
              </div>
              <Table
                className="std-table stack"
                rows={list}
                rowKey={(s) => s.code}
                onRow={(s) => go(`/standards/${s.code}`)}
                cols={[
                  { className: 'code-cell', cell: (s) => <span className="code">{s.code}</span> },
                  {
                    cell: (s) => {
                      const a = assignmentOf(state, s.code)
                      const st = H.per[s.code]
                      return (
                        <>
                          <div className="std-title">{s.title}</div>
                          <div className="muted small">
                            {a.lead ? unitName(state, a.lead) : a.coopNote || 'Chưa xác định đơn vị'} · {personName(state, a.leader)} ·{' '}
                            {seen.get(s.code).size < st.all.total && <b>Bạn được phân {seen.get(s.code).size}/</b>}
                            {st.all.total} tiêu chí ({[1, 2, 3].map((l) => `Đợt ${phaseOf(l, a.priority)}: ${st.lv[l].total}`).join(', ')})
                          </div>
                        </>
                      )
                    },
                  },
                  { width: 70, cell: (s) => <PriorityTag p={assignmentOf(state, s.code).priority} /> },
                  {
                    width: 200,
                    cell: (s) => (
                      <>
                        <ResultBar c={H.per[s.code].all} />
                        <div className="muted small">
                          Đã chấm {pct(H.per[s.code].assessedPct)} · Đạt {H.per[s.code].all.dat}
                        </div>
                      </>
                    ),
                  },
                  { width: 92, cell: (s) => <QualityBadge q={H.per[s.code].quality} /> },
                  { width: 20, cell: () => <ChevronRight size={16} className="muted" /> },
                ]}
              />
            </section>
          ))
        ))}

      {critMode && (
        <DataTable
          stt
          rows={crits}
          rowKey={({ s, c }) => `${s.code}#${c.no}`}
          resetKey={f}
          noun="tiêu chí"
          empty="Không tìm thấy tiêu chí phù hợp"
          onRow={({ s, c }) => go(`/standards/${s.code}?c=${c.no}`)}
          cols={[
            {
              head: 'Mã',
              className: 'nowrap',
              cell: ({ s, c, phase }) => (
                <>
                  <span className="code">
                    {s.code}.{c.no}
                  </span>
                  <div className={`lvl-tag lv${c.level}`}>Mức {c.level}</div>
                  <div className="muted small">Đợt {phase}</div>
                </>
              ),
            },
            {
              head: 'Tiêu chí',
              cell: ({ s, c }) => (
                <>
                  <div className="crit-text">{highlight(c.text, f.q)}</div>
                  <div className="muted small">
                    {critSource(c)} · {s.title}
                  </div>
                </>
              ),
            },
            {
              head: 'Kết quả',
              width: 150,
              cell: ({ a }) => (
                <>
                  <ResultBadge result={a?.result} />
                  {a?.result === 'khongdat' && <RiskBadge risk={riskOf(a.freq, a.impact)} />}
                </>
              ),
            },
          ]}
        />
      )}
    </div>
  )
}
