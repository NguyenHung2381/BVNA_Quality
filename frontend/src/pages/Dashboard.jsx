import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useStore, useMe, assignmentOf, unitName } from '../store'
import { STANDARDS, META, phaseDue } from '../data/catalog'
import { dossierOf, filterStds, officialStats } from '../lib/dossier'
import { END, START, orderOf } from '../lib/flow'
import { add, belowStandard, blank, hospitalStats, passOf, passText, targetTotals, QUALITY, pct, isOverdue, daysLeft, fmtDate, riskOf, isHighRisk } from '../lib/rules'
import { Table } from '../components/DataTable'
import { Stat, ResultBar, QualityBadge, ScopeFilter, Tabs, go, Progress, PageHead } from '../components/ui'
import { allWork, funnel, leadStats, unitRanking, escalations } from '../lib/work'
import { leadScopes, respProgress } from '../lib/resp'
import { configOf } from '../lib/config'
import { canOpen } from '../lib/view'
import { FunnelChart } from './Progress'

const dueText = (due) => {
  const d = daysLeft(due)
  return d < 0 ? `quá hạn ${-d} ngày` : d === 0 ? 'hạn hôm nay' : `còn ${d} ngày`
}

// Phần trên chỉ có số chính và việc cần xử lý; số liệu chi tiết nằm trong các thẻ ở cuối trang
export default function Dashboard() {
  const { state } = useStore()
  const me = useMe()
  const assess = state.assessments[state.activeRoundId] || {}
  const [scope, setScope] = useState({ unit: '', prio: '' })
  const [picked, setPicked] = useState(null)
  // liên kết mang theo phạm vi đang lọc để danh sách mở ra đúng số vừa bấm
  const link = (path, params) => {
    const [unit, prio] = { '/standards': ['lead', 'priority'], '/assign': ['u'] }[path] || ['unit', 'prio']
    const q = new URLSearchParams(params)
    if (scope.unit) q.set(unit, scope.unit)
    if (scope.prio && prio) q.set(prio, scope.prio)
    return path + (String(q) && `?${q}`)
  }
  const scoped = !!(scope.unit || scope.prio)
  const stds = useMemo(() => filterStds(state, scope), [state, scope])
  const inScope = (code) => !scoped || stds.some((s) => s.code === code)
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const assigning = round?.kind === 'assign' // đợt phân loại không chấm điểm nên thay số liệu chấm bằng số liệu phân công

  const H = useMemo(() => hospitalStats(assess, state.overrides, state.activeRoundId, stds, passOf(round)), [assess, state.overrides, state.activeRoundId, stds, round])
  const O = officialStats(state, stds)
  const prevRound = assigning ? null : state.rounds.slice(0, state.rounds.indexOf(round)).findLast((r) => r.kind !== 'assign')
  const Hprev = useMemo(() => (prevRound ? hospitalStats(state.assessments[prevRound.id] || {}, state.overrides, prevRound.id, stds, passOf(prevRound)) : null), [prevRound, state.assessments, state.overrides, stds])
  const t = targetTotals(H, round)
  const target = round?.target || 3
  const levels = target < 3 && { level: '12'.slice(0, target) } // số tiêu chí chỉ tính các mức kỳ phải đánh giá
  const assessed = t.total - t.chua
  const delta = Hprev ? t.dat - targetTotals(Hprev, round).dat : null

  const all = useMemo(() => allWork(state), [state])
  const W = all.filter((c) => inScope(c.code))
  const esc = useMemo(() => escalations(state, all), [state, all]).filter((e) => inScope(e.code))
  const tasks = state.tasks.filter((x) => inScope(x.standardCode))
  const openTasks = tasks.filter((x) => x.status !== 'done')
  const support = state.support.filter((q) => inScope(q.code))
  const rank = unitRanking({ ...state, tasks, support }, W)
    .sort((a, b) => b.overdue - a.overdue || a.score - b.score)
    .slice(0, 5)

  const left = assigning ? respProgress(state, round.id).left.filter((x) => inScope(x.code)) : []
  const lacking = (...keys) => left.filter((x) => x.missing.some((k) => keys.includes(k))).length
  const sent = stds.filter((s) => assignmentOf(state, s.code).applicable).map((s) => dossierOf(state, s.code))
  const dossiers = (...status) => sent.filter((d) => status.includes(d?.status)).length
  const p1 = stds.filter((s) => assignmentOf(state, s.code).priority === 1 && assignmentOf(state, s.code).applicable)

  // [số lượng, màu, nội dung, ghi chú, trang xử lý]; mục bằng 0 hoặc không có quyền mở thì ẩn
  const todo = [
    [esc.filter((e) => e.level >= 2).length, 'critical', 'việc đã báo vượt cấp', `Quá hạn trên ${configOf(state).days.escAdmin} ngày, báo vướng mắc hoặc khoa chưa nhận phân công`, link('/progress', { tab: 'esc', lv: 2 })],
    [W.filter((c) => c.applicable && c.level <= target && c.a.result === 'khongdat' && isHighRisk(riskOf(c.a.freq, c.a.impact))).length, 'critical', 'tiêu chí Không đạt có nguy cơ Cao / Rất cao', 'Cần quyết định khắc phục', link('/risks', { high: target })],
    [assigning ? 0 : p1.filter((s) => belowStandard(H.per[s.code].quality)).length, 'warning-ink', 'tiêu chuẩn Ưu tiên 1 chưa đạt Mức Tiêu chuẩn', `An toàn người bệnh, hạn văn bản Mức 1: ${fmtDate(phaseDue(state, 1))}`, link('/standards', { priority: 1, quality: 'below' })],
    [lacking('scope', 'lead', 'leader', 'sent'), 'warning-ink', 'tiêu chuẩn chưa giao xong', 'Thiếu phạm vi, đơn vị chủ trì, lãnh đạo chỉ đạo hoặc chưa gửi khoa', link('/assign', { gap: 'todo' })],
    [leadScopes(state).filter((s) => s.ack?.status === 'transfer' && inScope(s.code)).length, 'warning-ink', 'phần khoa trả lại, chờ giao lại', '', link('/assign', { gap: 'transfer' })],
    [support.filter((q) => q.status === 'rejected' && !q.arbitrated).length, 'warning-ink', 'yêu cầu hỗ trợ bị từ chối, chờ phân xử', '', '/assign'],
    // kỳ có quy trình tự thiết kế thì đếm theo từng bước của sơ đồ
    ...(round?.flow
      ? orderOf(round.flow).filter((s) => ![START, END].includes(s.id)).map((s) => [sent.filter((d) => d?.step === s.id).length, 'blue', `hồ sơ ở bước ${s.name}`, '', link('/review', { status: s.id })])
      : [
          [dossiers('submitted', 'reviewing'), 'blue', 'hồ sơ chờ thẩm định', '', link('/review')],
          [dossiers('pending'), 'blue', 'hồ sơ chờ Ban Giám đốc phê duyệt', '', link('/review', { status: 'pending' })],
        ]),
  ].filter(([n, , , , to]) => n && canOpen(state, me, to))
  const milestones = state.milestones.filter((m) => m.status !== 'done').slice(0, 3)

  const tabs = assigning
    ? [['funnel', 'Phễu thực hiện'], ['unit', 'Theo khoa, phòng']]
    : [['chapter', 'Theo chương'], ['unit', 'Theo khoa, phòng'], ['level', 'Mức chất lượng'], ['p1', 'Ưu tiên 1', p1.length], ['funnel', 'Phễu thực hiện']]
  const tab = tabs.some(([k]) => k === picked) ? picked : tabs[0][0]

  return (
    <div className="page">
      <PageHead
        title="Tổng quan"
        sub={
          <>
            {round?.name}
            {round?.date && ` · hạn ${fmtDate(round.date)}`}
            {round?.date && round.status === 'open' && `, ${dueText(round.date)}`}
          </>
        }
      >
        <ScopeFilter units={state.units.filter((u) => STANDARDS.some((s) => assignmentOf(state, s.code).lead === u.id))} value={scope} onChange={setScope} />
      </PageHead>

      <div className="stats">
        {assigning ? (
          <>
            <Stat
              label="Đã phân công đủ"
              value={`${stds.length - left.length}/${stds.length}`}
              sub={
                <>
                  <Progress value={(stds.length - left.length) / (stds.length || 1)} />
                  tiêu chuẩn đủ đơn vị, lãnh đạo, đầu mối
                </>
              }
              onClick={() => go(link('/assign', { gap: 'todo' }))}
            />
            <Stat label="Chờ khoa xác nhận" tone="warning-ink" value={lacking('ack')} sub="tiêu chuẩn khoa chưa nhận" onClick={() => go(link('/assign', { gap: 'pending' }))} />
            <Stat label="Chưa đủ đầu mối" tone="warning-ink" value={lacking('focal')} sub="tiêu chuẩn còn thiếu người làm" onClick={() => go(link('/assign', { gap: 'nofocal' }))} />
          </>
        ) : (
          <>
            <Stat
              label={scoped ? 'Mức thấp nhất trong phạm vi' : O.ready ? 'Mức chất lượng đã phê duyệt' : 'Mức chất lượng dự kiến'}
              value={H.hospital === 'thieu' ? 'Chưa xếp' : QUALITY[H.hospital].short}
              sub={`${O.approved}/${O.total} hồ sơ đã phê duyệt`}
              onClick={() => go(link('/review'))}
            />
            <Stat
              label="Tiến độ tự đánh giá"
              value={pct(assessed / (t.total || 1))}
              sub={
                <>
                  <Progress value={assessed / (t.total || 1)} />
                  {assessed.toLocaleString('vi-VN')}/{t.total.toLocaleString('vi-VN')} tiêu chí đã chấm
                </>
              }
              onClick={() => go(link('/standards', { ...levels }))}
            />
            <Stat
              label="Tiêu chí Đạt"
              tone="good"
              value={t.dat.toLocaleString('vi-VN')}
              sub={
                <>
                  <span>{t.khongdat.toLocaleString('vi-VN')} Không đạt</span>
                  {delta != null && (
                    <span className={delta >= 0 ? 'tone-text-good' : 'tone-text-critical'} title={prevRound.name}>
                      {delta >= 0 ? '+' : ''}
                      {delta.toLocaleString('vi-VN')} so với kỳ trước
                    </span>
                  )}
                </>
              }
              onClick={() => go(link('/standards', { result: 'dat', ...levels }))}
            />
          </>
        )}
        <Stat
          label="Quá hạn, vướng mắc"
          tone={esc.length ? 'critical' : 'good'}
          value={esc.length.toLocaleString('vi-VN')}
          sub={`${openTasks.length} công việc đang mở`}
          onClick={() => go(link('/progress', { tab: 'esc' }))}
        />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Cần xử lý</h2>
          </div>
          {!todo.length && <div className="muted">Không có việc cần xử lý.</div>}
          <div className="list">
            {todo.map(([n, tone, text, sub, to], i) => (
              <a key={i} className="list-row" href={`#${to}`}>
                <b className={`todo-n tone-text-${tone}`}>{n.toLocaleString('vi-VN')}</b>
                <span className="grow">
                  {text}
                  {sub && <div className="muted small">{sub}</div>}
                </span>
                <ChevronRight size={16} className="tone-text-muted" />
              </a>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Khoa cần chú ý</h2>
            <a className="small" href={`#${link('/progress', { tab: 'rank' })}`}>
              Xếp hạng đầy đủ
            </a>
          </div>
          {!rank.length && <div className="muted">Chưa có khoa nào được giao chủ trì.</div>}
          <div className="list">
            {rank.map((u) => (
              <a key={u.id} className="list-row" href={`#/unit?u=${u.id}`}>
                <span className="grow">{unitName(state, u.id)}</span>
                {u.overdue > 0 && <span className="badge s-overdue">{u.overdue} quá hạn</span>}
                <span style={{ width: 80 }}>
                  <Progress value={u.score} label={`Tiến độ chung: ${pct(u.score)}`} />
                </span>
                <span className="num small" style={{ width: 34 }}>
                  {pct(u.score)}
                </span>
              </a>
            ))}
          </div>
          {milestones.length > 0 && (
            <>
              <div className="card-head" style={{ marginTop: 20 }}>
                <h2>Mốc sắp tới</h2>
                <a className="small" href="#/roadmap">
                  Lộ trình
                </a>
              </div>
              <div className="list">
                {milestones.map((m) => {
                  const d = daysLeft(m.due)
                  return (
                    <a key={m.id} className="list-row" href="#/roadmap">
                      <span className="grow ellipsis" title={m.title}>
                        {m.title}
                      </span>
                      <span className={`small nowrap ${d < 0 ? 'tone-text-critical' : d < 30 ? 'tone-text-warning-ink' : 'muted'}`} title={fmtDate(m.due)}>
                        {dueText(m.due)}
                      </span>
                    </a>
                  )
                })}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="card dash-detail">
        <Tabs value={tab} onChange={setPicked} items={tabs} />
        {tab === 'chapter' && <Chapters H={H} stds={stds} link={link} />}
        {tab === 'unit' && <Units W={W} stds={stds} openTasks={openTasks} assigning={assigning} link={link} />}
        {tab === 'level' && <Levels H={H} O={O} pass={passOf(round)} />}
        {tab === 'p1' && <PriorityOne H={H} stds={p1} />}
        {tab === 'funnel' && <FunnelChart F={funnel(W)} compact onPick={(k) => go(link('/progress', { stage: k }))} />}
      </section>
    </div>
  )
}

function Chapters({ H, stds, link }) {
  const { state } = useStore()
  const rows = Object.entries(META.chapters)
    .map(([ch, c]) => {
      const list = stds.filter((s) => s.chapter === ch && assignmentOf(state, s.code).applicable)
      return { ch, title: c.title, n: list.length, sum: list.map((s) => H.per[s.code].all).reduce(add, blank()) }
    })
    .filter((x) => x.n)
  return (
    <div>
      <Table
        rows={rows}
        rowKey={(x) => x.ch}
        onRow={({ ch }) => go(link('/standards', { chapter: ch }))}
        cols={[
          {
            head: 'Chương',
            cell: ({ ch, title }) => (
              <>
                <a href={`#${link('/standards', { chapter: ch })}`}>Chương {ch}</a>. {title}
              </>
            ),
          },
          { head: 'Tiêu chuẩn', className: 'num', cell: (x) => x.n },
          { head: 'Kết quả tiêu chí', width: '38%', cell: ({ sum }) => <ResultBar c={sum} /> },
          { head: 'Đã chấm', className: 'num', cell: ({ sum }) => pct((sum.total - sum.chua) / (sum.total || 1)) },
          { head: '% Đạt', className: 'num', cell: ({ sum }) => pct(sum.dat / (sum.total || 1)) },
        ]}
      />
    </div>
  )
}

function Units({ W, stds, openTasks, assigning, link }) {
  const { state } = useStore()
  const m = {}
  const row = (id) => (m[id || '—'] ||= { id, stds: 0, sum: blank(), tasks: 0, overdue: 0 })
  for (const s of stds) {
    const a = assignmentOf(state, s.code)
    if (a.applicable) row(a.lead).stds++
  }
  for (const [id, sum] of Object.entries(leadStats(W))) row(id).sum = sum
  for (const x of openTasks) {
    if (!m[x.unitId]) continue
    m[x.unitId].tasks++
    if (isOverdue(x)) m[x.unitId].overdue++
  }
  const left = ({ sum }) => sum.chua / (sum.total || 1)
  return (
    <div className="scroll-360">
      <Table
        className="compact"
        rows={Object.values(m).sort((a, b) => left(a) - left(b))}
        rowKey={(u) => u.id || '—'}
        onRow={(u) => go(link('/standards', { own: u.id || '' }))}
        cols={[
          { head: 'Đơn vị chủ trì', cell: (u) => (u.id ? <a href={`#${link('/standards', { own: u.id })}`}>{unitName(state, u.id)}</a> : 'Chưa xác định') },
          { head: 'Tiêu chuẩn', className: 'num', cell: (u) => u.stds },
          { head: 'Tiêu chí', className: 'num', cell: (u) => u.sum.total },
          !assigning && { head: 'Kết quả tiêu chí', width: '30%', cell: (u) => <ResultBar c={u.sum} height={8} /> },
          !assigning && { head: 'Đã chấm', className: 'num', cell: (u) => pct((u.sum.total - u.sum.chua) / (u.sum.total || 1)) },
          {
            head: 'Việc mở',
            className: 'num',
            cell: (u) => (
              <>
                {u.tasks}
                {u.overdue > 0 && <span className="tone-text-critical"> ({u.overdue} trễ)</span>}
              </>
            ),
          },
        ]}
      />
    </div>
  )
}

function Levels({ H, O, pass }) {
  return (
    <>
      <div className="grid-2">
        <div>
          <h3>Số tiêu chuẩn theo mức</h3>
          <div className="ladder">
            {['thieu', 'none', 'tc', 'nc', 'xs'].map((q) => (
              <div key={q} className="ladder-row">
                <QualityBadge q={q} />
                <div className="ladder-bar">
                  <div className={`ladder-fill q-${q}`} style={{ width: `${(H.dist[q] / (H.applicableStd || 1)) * 100}%` }} />
                </div>
                <b className="num">{H.dist[q]}</b>
                <span className="muted small">tiêu chuẩn</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h3>Kết quả theo mức tiêu chí</h3>
          {[1, 2, 3].map((l) => {
            const c = H.byLevel[l]
            return (
              <div key={l} className="lvl-row">
                <div className="lvl-label">
                  <b>Mức {l}</b>
                  <span className="muted small">
                    {c.dat}/{c.total} Đạt · {pct(c.total ? c.dat / c.total : 0)}
                  </span>
                </div>
                <ResultBar c={c} height={14} />
              </div>
            )
          })}
          <ResultBar c={H.totals} height={0} showLegend />
        </div>
      </div>
      <div className="targets">
        <div>
          <b>2027</b> 100% tiêu chuẩn đạt Mức Tiêu chuẩn
        </div>
        <div>
          <b>2028</b> Mức Nâng cao
        </div>
        <div>
          <b>2029–2030</b> Phấn đấu Mức Xuất sắc
        </div>
      </div>
      <p className="muted small">
        Bệnh viện xếp theo tiêu chuẩn có mức thấp nhất (mục 5.4){!O.ready && '; chưa phê duyệt đủ hồ sơ nên chưa công bố được'}. Cần đạt trên số tiêu chí áp dụng: {[1, 2, 3].map((l) => `Mức ${l} ${passText(pass[l])}`).join('; ')}.
      </p>
    </>
  )
}

function PriorityOne({ H, stds }) {
  const rate = (s) => H.per[s.code].lv[1].dat / (H.per[s.code].lv[1].total || 1)
  if (!stds.length) return <div className="muted">Không có tiêu chuẩn Ưu tiên 1 trong phạm vi này.</div>
  return (
    <div className="list scroll-360">
      {[...stds]
        .sort((a, b) => rate(a) - rate(b))
        .map((s) => {
          const { lv, quality } = H.per[s.code]
          return (
            <a key={s.code} className="list-row" href={`#/standards/${s.code}`}>
              <span className="code">{s.code}</span>
              <span className="grow ellipsis" title={s.title}>
                {s.title}
              </span>
              <span className="muted small nowrap">
                Mức 1: {lv[1].dat}/{lv[1].total}
              </span>
              <span style={{ width: 90 }}>
                <ResultBar c={lv[1]} height={8} />
              </span>
              <QualityBadge q={quality} />
            </a>
          )
        })}
    </div>
  )
}
