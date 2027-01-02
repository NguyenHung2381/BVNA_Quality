import { useMemo, useState } from 'react'
import { Target, KanbanSquare, HandHelping, ChevronDown, ChevronRight, AlertTriangle, CalendarClock, BellRing, FolderCheck, X, Plus } from 'lucide-react'
import { useStore, useMe, unitName, personName, stdTitle } from '../store'
import { ReqNote } from '../components/AckControl'
import { allWork, workDone } from '../lib/work'
import { fmtDate, daysLeft } from '../lib/rules'
import { fold } from '../data/catalog'
import { HEAD_ROLES, givenSteps, taskProgress } from '../lib/taskflow'
import { myWork, groupItems, TABS, KINDS } from '../lib/mywork'
import { Tabs, Empty, StatusBadge, Progress, SearchBox, Options, PageHead, Select } from '../components/ui'
import { FlowPanel, TaskActions } from '../components/TaskFlow'
import { DossierBadge } from '../components/Dossier'
import { WorkBadge, WorkActions, WorkModal, SupportBadge, SupportActions } from '../components/Work'
import TaskModal, { newTask } from '../components/TaskModal'

const KIND_ICON = { task: KanbanSquare, crit: Target, support: HandHelping, step: FolderCheck }
const QUICK = [
  ['late', 'Quá hạn', AlertTriangle],
  ['soon', 'Trong 7 ngày', CalendarClock],
  ['flag', 'Bị trả lại, được nhắc', BellRing],
]
const GROUPS = { due: 'Theo hạn', std: 'Theo tiêu chuẩn', kind: 'Theo loại việc', person: 'Theo người làm' }
const LIMIT = 10
const EMPTY = {
  todo: ['Không còn việc phải làm', 'Nhiệm vụ được giao, mục tiêu bạn làm đầu mối, phần hỗ trợ được cử và hồ sơ cần gửi sẽ hiện ở đây.'],
  approve: ['Không có việc chờ bạn duyệt'],
  track: ['Chưa theo dõi việc nào', 'Việc bạn đã phân công, đã giao hoặc được cử theo dõi tiến độ, phối hợp sẽ hiện ở đây.'],
  sent: ['Không có việc đã nộp chờ duyệt'],
  done: ['Chưa có việc hoàn thành'],
}

// Giữ tab, cách nhóm, bộ lọc khi mở chi tiết rồi quay lại trang
let saved = {}
const blank = { tab: '', group: 'due', kind: '', quick: '', q: '', fold: {}, more: {}, open: {} }

function initView(me, query) {
  const base = saved.me === me.id ? saved.view : blank
  const f = query?.get('f')
  const tab = query?.get('tab')
  if (f === 'overdue' || f === 'returned') return { ...blank, tab: 'todo', group: base.group, quick: f === 'overdue' ? 'late' : 'flag' }
  if (TABS.some(([k]) => k === tab)) return { ...blank, group: base.group, tab }
  return base
}

export default function MyWork({ query }) {
  const me = useMe()
  // đổi người dùng thì dựng lại trang
  return <MyWorkList key={me.id} query={query} me={me} />
}

function MyWorkList({ query, me }) {
  const { state } = useStore()
  const [view, setView] = useState(() => initView(me, query))
  const [modal, setModal] = useState(null)
  const [taskId, setTaskId] = useState(null)
  const [draft, setDraft] = useState(null) // việc trưởng khoa đang phân
  const list = useMemo(() => allWork(state), [state])
  const all = useMemo(() => myWork(state, me, list), [state, me, list])
  // chưa chọn thẻ nào thì mở thẻ đang có việc
  const v = { ...view, tab: view.tab || (all.some((it) => it.tab === 'todo') || !all.some((it) => it.tab === 'approve') ? 'todo' : 'approve') }
  const set = (patch) => {
    const next = { ...v, ...patch }
    saved = { me: me.id, view: next }
    setView(next)
  }
  const inTab = all.filter((it) => it.tab === v.tab)
  const words = fold(v.q).split(/\s+/).filter(Boolean)
  const base = inTab.filter((it) => (!v.kind || it.kind === v.kind) && words.every((w) => it.hay.includes(w)))
  const shown = base.filter((it) => !v.quick || it[v.quick])
  const filtering = !!(v.quick || v.kind || words.length)
  const byDue = v.group === 'due' && v.tab !== 'done'
  const groups =
    v.group === 'due' && v.tab === 'done'
      ? [{ key: 'done', label: 'Đã xong', items: [...shown].reverse() }].filter((g) => g.items.length)
      : groupItems(shown, v.group, { stdLabel: (c) => `${c} ${stdTitle(c)}`, personLabel: (id) => personName(state, id) })
  // danh sách dài: việc còn xa hạn thu gọn sẵn
  const isFolded = (g, id) => v.fold[id] ?? (byDue && g.key === 'later' && !filtering && groups.length > 1 && shown.length > LIMIT)

  const crits = list.filter((c) => c.focal === me.id && c.applicable)
  const task = taskId && state.tasks.find((t) => t.id === taskId)

  return (
    <div className="page">
      <PageHead
        title="Việc của tôi"
        sub={
          <>
            {me.name} · {unitName(state, me.unitId)}
            {crits.length > 0 && ` · đầu mối ${crits.length} mục tiêu, khoa đã duyệt ${crits.filter((c) => workDone(c.status)).length}`}
          </>
        }
      >
        {HEAD_ROLES.includes(me.role) && (
          <div className="head-actions">
            <button type="button" className="btn primary" onClick={() => setDraft(newTask(state, { unitId: me.unitId }))}>
              <Plus size={16} /> Phân việc
            </button>
          </div>
        )}
      </PageHead>

      <Tabs value={v.tab} onChange={(tab) => set({ tab, quick: '', kind: '' })} items={TABS.map(([k, l]) => [k, l, all.filter((it) => it.tab === k).length])} />

      <section className="card tight mw">
        <div className="mw-bar">
          <SearchBox value={v.q} onChange={(q) => set({ q })} placeholder="Tìm tên việc, mã tiêu chuẩn, người làm…" aria-label="Tìm việc" />
          <Select value={v.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Loại việc">
            <option value="">Mọi loại ({inTab.length})</option>
            <Options items={Object.entries(KINDS).map(([k, l]) => [k, `${l} (${inTab.filter((it) => it.kind === k).length})`])} />
          </Select>
          <Select value={v.group} onChange={(e) => set({ group: e.target.value })} aria-label="Cách nhóm">
            <Options items={Object.entries(GROUPS)} />
          </Select>
          <div className="mw-quick">
            {v.tab !== 'done' &&
              QUICK.filter(([k]) => k !== 'flag' || v.tab === 'todo').map(([k, l, I]) => {
                const n = base.filter((it) => it[k]).length
                const on = v.quick === k
                if (!n && !on) return null
                return (
                  <button key={k} type="button" className={`chip mw-${k} ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ quick: on ? '' : k })}>
                    <I size={13} /> {l} <b>{n}</b>
                  </button>
                )
              })}
            {filtering && (
              <button type="button" className="link-btn" onClick={() => set({ quick: '', kind: '', q: '' })}>
                <X size={12} /> Bỏ lọc
              </button>
            )}
          </div>
        </div>

        {shown.length === 0 && (inTab.length ? <Empty title="Không có việc khớp bộ lọc" /> : <Empty title={EMPTY[v.tab][0]}>{EMPTY[v.tab][1]}</Empty>)}

        {groups.map((g) => {
          const id = `${v.tab}/${v.group}/${g.key}`
          const folded = isFolded(g, id)
          const lateGroup = byDue && g.key === 'late'
          const late = lateGroup ? 0 : g.items.filter((it) => it.late).length
          const rows = v.more[id] ? g.items : g.items.slice(0, LIMIT)
          return (
            <div key={id}>
              <button type="button" className="mw-head" aria-expanded={!folded} onClick={() => set({ fold: { ...v.fold, [id]: !folded } })}>
                {folded ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <span className={`mw-label ${lateGroup ? 'tone-text-critical' : ''}`}>{g.label}</span>
                <span className="tab-n">{g.items.length}</span>
                {late > 0 && <span className="small tone-text-critical nowrap">{late} quá hạn</span>}
              </button>
              {!folded &&
                rows.map((it) => (
                  <Row
                    key={it.key}
                    it={it}
                    me={me}
                    open={!!v.open[it.key]}
                    onToggle={() => set({ open: { ...v.open, [it.key]: !v.open[it.key] } })}
                    onTask={(t) => setTaskId(t.id)}
                    onModal={setModal}
                    onAssign={(c) => setDraft(newTask(state, { title: c.text.split('\n')[0].slice(0, 160), standardCode: c.code, criteria: [c.no], unitId: c.lead, due: c.due || '' }))}
                  />
                ))}
              {!folded && g.items.length > rows.length && (
                <button type="button" className="mw-more link-btn" onClick={() => set({ more: { ...v.more, [id]: true } })}>
                  Xem thêm {g.items.length - rows.length} việc
                </button>
              )}
            </div>
          )
        })}
      </section>

      {modal && <WorkModal {...modal} onClose={() => setModal(null)} />}
      {task && <TaskModal key={task.id} task={task} onClose={() => setTaskId(null)} />}
      {draft && <TaskModal task={draft} onClose={() => setDraft(null)} />}
    </div>
  )
}

function Row({ it, me, open, onToggle, onTask, onModal, onAssign }) {
  const { state } = useStore()
  const { kind, t, c, q } = it
  const I = KIND_ICON[kind]
  const nos = c ? [c.no] : q ? q.nos : t?.criteria
  const stdHref = it.to ? `#${it.to}` : `#/standards/${it.code}${nos?.length ? `?c=${nos[0]}` : ''}`
  const parent = kind === 'task' && t.parentId && state.tasks.find((x) => x.id === t.parentId)
  const steps = givenSteps(t)
  const proofs = (c ? c.w.report : t?.report)?.proofs?.length
  const other = it.person && it.person !== me.id
  const collab = other && kind === 'task' && t.collaborators?.includes(me.id)
  return (
    <div className={`mw-item ${open ? 'open' : ''}`}>
      <div className="mw-row">
        <span className="mw-icon" title={KINDS[kind]}>
          <I size={16} aria-label={KINDS[kind]} />
        </span>
        <div className="mw-main">
          <a
            href={t ? `#/tasks?open=${t.id}` : stdHref}
            className="mw-title"
            title={it.title}
            onClick={(e) => {
              const open = t || it.opens
              if (!open && !c) return
              e.preventDefault()
              if (open) onTask(open)
              else onModal({ mode: 'submit', c })
            }}
          >
            {it.title}
          </a>
          <div className="mw-meta">
            {it.high && <span className="badge r-cao">Ưu tiên cao</span>}
            {it.code && (
              <span>
                <span className="code">{it.code}</span>
                {nos?.length > 0 && ` tiêu chí ${nos.join(', ')}`}
              </span>
            )}
            {c && <span className={`lv-pill lv${c.level}`}>Mức {c.level}</span>}
            {other && <span>{collab ? `Phối hợp với ${personName(state, it.person)}` : personName(state, it.person)}</span>}
            {kind === 'task' && !other && t.createdBy !== me.id && <span>{personName(state, t.createdBy)} giao</span>}
            {q && <span>{unitName(state, q.fromUnit)} nhờ hỗ trợ</span>}
            {parent && (
              <span className="mw-parent" title={parent.title}>
                Thuộc: {parent.title}
              </span>
            )}
            {c?.openTasks.length > 0 && <span>{c.openTasks.length} nhiệm vụ đang mở</span>}
            {steps.length > 0 && (
              <span>
                Nhiệm vụ cụ thể {steps.filter((x) => x.done).length}/{steps.length}
              </span>
            )}
            {proofs > 0 && <span>{proofs} minh chứng</span>}
            {it.flow?.total > 0 && (
              <button type="button" className="link-btn mw-toggle" aria-expanded={open} onClick={onToggle}>
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Xong {it.flow.done}/{it.flow.total} việc đã chia
              </button>
            )}
            {it.flow?.review > 0 && <span>{it.flow.review} chờ nghiệm thu</span>}
            {it.lateKids > 0 && <span className="tone-text-critical">{it.lateKids} việc bên dưới quá hạn</span>}
          </div>
          {c && <ReqNote req={c.req} />}
          {c?.status === 'returned' && c.w.note && <div className="mw-note">Cần bổ sung: {c.w.note}</div>}
          {c?.w.blocker && <div className="mw-note">Vướng mắc: {c.w.blocker.text}</div>}
          {q?.status === 'rejected' && (
            <div className="mw-note">
              {unitName(state, q.toUnit)} từ chối: {q.reason}
            </div>
          )}
          {kind === 'task' && t.returned && <div className="mw-note">Cần làm thêm: {t.returned.text}</div>}
          {kind === 'task' && t.remind && it.flag && (
            <div className="mw-note">
              {personName(state, t.remind.by)} nhắc ngày {fmtDate(t.remind.at)}
              {t.remind.text && `: ${t.remind.text}`}
            </div>
          )}
        </div>
        <Due it={it} />
        <div className="mw-status">
          {kind === 'task' && <StatusBadge status={t.status} />}
          {c && <WorkBadge status={c.status} />}
          {q && <SupportBadge status={q.status} />}
          {it.dossier && <DossierBadge code={it.code} />}
          {kind === 'task' && t.status !== 'done' && (
            <span className="mw-progress">
              <Progress value={taskProgress(t) / 100} tone={it.late ? 'critical' : 'blue'} />
              <span className="small muted">{taskProgress(t)}%</span>
            </span>
          )}
        </div>
        <div className="mw-act">
          {kind === 'task' && <TaskActions task={t} compact onOpen={onTask} />}
          {c && <WorkActions c={c} onModal={onModal} onAssign={() => onAssign(c)} compact />}
          {q && <SupportActions q={q} />}
          {it.to && (
            <a className={`btn sm ${it.tab === 'todo' || it.tab === 'approve' ? 'primary' : ''}`} href={stdHref} onClick={(e) => it.opens && (e.preventDefault(), onTask(it.opens))}>
              {it.act}
            </a>
          )}
        </div>
      </div>
      {open && it.flow?.total > 0 && (
        <div className="mw-sub">
          <FlowPanel task={t} onOpen={onTask} />
        </div>
      )}
    </div>
  )
}

function Due({ it }) {
  const d = daysLeft(it.due)
  if (d == null) return <div className="mw-due muted small">Chưa có hạn</div>
  const near = it.tab === 'done' ? '' : d < 0 ? `Trễ ${-d} ngày` : d === 0 ? 'Hôm nay' : d <= 30 ? `Còn ${d} ngày` : ''
  return (
    <div className="mw-due small" title={`Hạn ${fmtDate(it.due)}${it.c?.dueFromPlan ? ', theo mốc ở Lộ trình' : ''}`}>
      {near && <b className={d < 0 ? 'tone-text-critical' : d <= 7 ? 'tone-text-warning-ink' : ''}>{near}</b>}
      <span className={near ? 'muted' : ''}>{fmtDate(it.due)}</span>
    </div>
  )
}
