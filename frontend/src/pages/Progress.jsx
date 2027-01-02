import { useMemo, useState } from 'react'
import { FileSpreadsheet, X } from 'lucide-react'
import { useStore, unitName, personName } from '../store'
import { fold, CHAPTER_OPTIONS } from '../data/catalog'
import { allWork, funnel, FUNNEL, unitRanking, escalations, ESC_LEVEL, WORK } from '../lib/work'
import { filterStds } from '../lib/dossier'
import { RESULTS, fmtDate, pct, todayISO } from '../lib/rules'
import { downloadExcel } from '../lib/export'
import { exportUnit } from '../lib/unitReport'
import { configOf } from '../lib/config'
import DataTable from '../components/DataTable'
import { Tabs, Progress as Bar, SearchBox, Options, PageHead, Select } from '../components/ui'
import { WorkBadge } from '../components/Work'
import { EscTable } from './UnitSpace'

export default function ProgressPage({ query }) {
  const { state } = useStore()
  // phạm vi đang lọc ở Tổng quan, tính giống Tổng quan để ra đúng số
  const scopeUnit = query?.get('unit') || ''
  const scopePrio = query?.get('prio') || ''
  const { F, ranking, esc } = useMemo(() => {
    const codes = (scopeUnit || scopePrio) && new Set(filterStds(state, { unit: scopeUnit, prio: scopePrio }).map((s) => s.code))
    const inScope = (code) => !codes || codes.has(code)
    const all = allWork(state)
    const list = all.filter((c) => inScope(c.code))
    return {
      F: funnel(list),
      ranking: unitRanking({ ...state, tasks: state.tasks.filter((t) => inScope(t.standardCode)), support: state.support.filter((q) => inScope(q.code)) }, list),
      esc: escalations(state, all).filter((e) => inScope(e.code)),
    }
  }, [state, scopeUnit, scopePrio])
  const [tab, setTab] = useState(query?.get('tab') || 'funnel')
  const [stage, setStage] = useState(query?.get('stage') || 'focal')
  const [unit, setUnit] = useState('')
  const [chapter, setChapter] = useState('')
  const [q, setQ] = useState('')
  const [escLv, setEscLv] = useState(Number(query?.get('lv')) || 0)

  const qq = fold(q.trim())
  const stuck = (F.stuck[stage] || []).filter(
    (c) => (!unit || c.lead === unit) && (!chapter || c.code.split('.')[0] === chapter) && (!qq || `${c.code}.${c.no}`.startsWith(qq) || fold(`${c.code} ${c.no} ${c.text}`).includes(qq)),
  )
  const stageInfo = FUNNEL.find(([k]) => k === stage)

  const exportStuck = () =>
    downloadExcel(`Tieu-chi-ket-${stage}-${todayISO()}`, {
      title: `TIÊU CHÍ ĐANG KẸT: ${stageInfo[2].toUpperCase()}`,
      subtitle: `Xuất ngày ${fmtDate(new Date().toISOString())} · ${stuck.length} tiêu chí`,
      header: ['STT', 'Tiêu chuẩn', 'Mức', 'Tiêu chí', 'Nội dung', 'Khoa chủ trì', 'Đầu mối', 'Trạng thái', 'Hạn', 'Kết quả kỳ này'],
      rows: stuck.map((c, i) => [
        i + 1,
        c.code,
        `M${c.level}`,
        c.no,
        c.text,
        unitName(state, c.lead),
        c.focal ? personName(state, c.focal) : '',
        WORK[c.status].label + (c.overdue ? ' (quá hạn)' : ''),
        fmtDate(c.due),
        c.a.result ? RESULTS[c.a.result].label : 'Chưa đánh giá',
      ]),
    })

  const escShown = esc.filter((e) => e.level >= escLv)

  return (
    <div className="page">
      <PageHead
        title="Tiến độ & cảnh báo"
        sub={
          <>
            {F.total.toLocaleString('vi-VN')} tiêu chí đang áp dụng. Bấm một bậc để xem tiêu chí đang kẹt ở đó.
            {(scopeUnit || scopePrio) && (
              <>
                {' '}
                Chỉ tính tiêu chuẩn {[scopeUnit && `do ${unitName(state, scopeUnit)} chủ trì`, scopePrio && `Ưu tiên ${scopePrio}`].filter(Boolean).join(', ')}. <a href="#/progress">Xem toàn viện</a>
              </>
            )}
          </>
        }
      />

      <FunnelChart F={F} active={tab === 'funnel' ? stage : null} onPick={(k) => (setStage(k), setTab('funnel'))} />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['funnel', 'Tiêu chí đang kẹt', F.stuck[stage]?.length],
          ['rank', 'Xếp hạng khoa', ranking.length],
          ['esc', 'Báo vượt cấp', esc.length],
        ]}
      />

      {tab === 'funnel' && (
        <>
          <div className="filters card">
            <b className="nowrap">{stageInfo[2]}</b>
            <SearchBox value={q} onChange={setQ} placeholder="Tìm mã, nội dung…" />
            <Select aria-label="Lọc theo khoa chủ trì" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">Mọi khoa chủ trì</option>
              <Options items={state.units} />
            </Select>
            <Select aria-label="Lọc theo chương" value={chapter} onChange={(e) => setChapter(e.target.value)}>
              <option value="">Mọi chương</option>
              <Options items={CHAPTER_OPTIONS} />
            </Select>
            {(q || unit || chapter) && (
              <button className="btn ghost sm" onClick={() => (setQ(''), setUnit(''), setChapter(''))}>
                <X size={14} /> Bỏ lọc
              </button>
            )}
            <span className="grow" />
            <span className="muted small">{stuck.length} tiêu chí</span>
            <button className="btn sm" onClick={exportStuck} disabled={!stuck.length}>
              <FileSpreadsheet size={14} /> Excel
            </button>
          </div>
          <DataTable
            stt
            rows={stuck}
            rowKey={(c) => c.key}
            resetKey={[stage, unit, chapter, q].join('|')}
            noun="tiêu chí"
            empty="Không có tiêu chí kẹt ở bậc này"
            cols={[
              {
                head: 'Tiêu chí',
                cell: (c) => (
                  <a href={`#/standards/${c.code}?c=${c.no}`} className="esc-title">
                    <span className="code">{c.code}</span> <span className={`lv-pill lv${c.level}`}>M{c.level}</span> <b>{c.no}.</b> {c.text}
                  </a>
                ),
              },
              { head: 'Khoa chủ trì', cell: (c) => unitName(state, c.lead) },
              { head: 'Đầu mối', cell: (c) => (c.focal ? personName(state, c.focal) : <span className="muted">—</span>) },
              { head: 'Trạng thái', cell: (c) => <WorkBadge status={c.status} overdue={c.overdue} /> },
              { head: 'Kết quả kỳ này', cell: (c) => (c.a.result ? RESULTS[c.a.result].label : <span className="muted">Chưa đánh giá</span>) },
            ]}
          />
        </>
      )}

      {tab === 'rank' && (
        <>
          <DataTable
            stt
            rows={ranking}
            noun="khoa"
            cols={[
              { head: 'Khoa chủ trì', cell: (u) => <a href={`#/unit?u=${u.id}`}>{unitName(state, u.id)}</a> },
              { head: 'Mục tiêu', className: 'num', cell: (u) => u.total },
              { head: 'Mức 1 có đầu mối', className: 'num', cell: (u) => <span className={u.m1 && u.m1focal / u.m1 < 0.9 ? 'tone-text-warning-ink' : ''}>{u.m1 ? pct(u.m1focal / u.m1) : '—'}</span> },
              { head: 'Có đầu mối', className: 'num', cell: (u) => pct(u.focal / u.total) },
              { head: 'Đã triển khai', className: 'num', cell: (u) => pct(u.started / u.total) },
              { head: 'Có bằng chứng', className: 'num', cell: (u) => pct(u.evidence / u.total) },
              { head: 'Đã thẩm định', className: 'num', cell: (u) => pct(u.verified / u.total) },
              { head: 'Chờ duyệt', className: 'num', cell: (u) => u.review || <span className="muted">0</span> },
              { head: 'Quá hạn', className: 'num', cell: (u) => <span className={u.overdue ? 'tone-text-critical' : ''}>{u.overdue}</span> },
              { head: 'Tiến độ chung', width: 120, cell: (u) => <Bar value={u.score} tone={u.score >= 0.75 ? 'good' : 'blue'} label={`Trung bình 4 bậc: ${pct(u.score)}`} /> },
              {
                cell: (u) => (
                  <button className="icon-btn subtle" title="Xuất Excel báo cáo khoa" aria-label={`Xuất Excel ${unitName(state, u.id)}`} onClick={() => exportUnit(state, u.id)}>
                    <FileSpreadsheet size={15} />
                  </button>
                ),
              },
            ]}
          />
          <p className="muted small">
            Tiến độ chung = trung bình tỷ lệ có đầu mối, đã triển khai, có bằng chứng, đã thẩm định. Quá hạn gồm mục tiêu, công việc và yêu cầu hỗ trợ khoa đang giữ.
          </p>
        </>
      )}

      {tab === 'esc' && (
        <>
          <div className="filters card">
            <span className="muted small">
              Quy tắc: mới quá hạn báo trưởng khoa; trên {configOf(state).days.escAdmin} ngày báo Phòng QLCL; trên {configOf(state).days.escLeader} ngày báo lãnh đạo chỉ đạo tiêu chuẩn. Vướng mắc báo thẳng QLCL.
            </span>
            <span className="grow" />
            <div className="seg-ctl">
              {[0, 2, 3].map((l) => (
                <button key={l} className={escLv === l ? 'on' : ''} onClick={() => setEscLv(l)}>
                  {l === 0 ? `Tất cả (${esc.length})` : `Từ ${ESC_LEVEL[l].label} (${esc.filter((e) => e.level >= l).length})`}
                </button>
              ))}
            </div>
          </div>
          <EscTable rows={escShown} state={state} showUnit resetKey={escLv} />
        </>
      )}
    </div>
  )
}

// Phễu 6 bậc; dùng cả ở Tổng quan
export function FunnelChart({ F, active, onPick, compact }) {
  return (
    <section className={`card funnel ${compact ? 'compact' : ''}`}>
      {!compact && <h3>Phễu thực hiện</h3>}
      <div className="funnel-rows">
        {FUNNEL.map(([k, label], i) => {
          const n = F.reached[k]
          const prev = i ? F.reached[FUNNEL[i - 1][0]] : F.total
          const lost = prev - n
          return (
            <button key={k} className={`funnel-row ${active === k ? 'on' : ''}`} onClick={() => onPick(k)} title={`Bấm để xem ${lost} tiêu chí kẹt ở bậc này`}>
              <span className="funnel-label">{label}</span>
              <span className="funnel-bar">
                <span className="funnel-fill" style={{ width: `${F.total ? (n / F.total) * 100 : 0}%` }} />
              </span>
              <span className="funnel-n">
                <b>{n.toLocaleString('vi-VN')}</b> <span className="muted small">{pct(F.total ? n / F.total : 0)}</span>
              </span>
              <span className={`funnel-lost small ${lost ? 'tone-text-warning-ink' : 'muted'}`}>{lost ? `${lost.toLocaleString('vi-VN')} kẹt` : '—'}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
