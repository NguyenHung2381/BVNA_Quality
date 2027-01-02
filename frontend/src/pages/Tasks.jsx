import { useEffect, useMemo, useState } from 'react'
import { Plus, FileSpreadsheet, CalendarClock, MessageSquare, CheckSquare, LayoutGrid, List, Users } from 'lucide-react'
import { useStore, useMe, canEditTask, canCloseTask, stepBlock, unitName, personName, canManageAll } from '../store'
import { TASK_STATUS, TASK_PRIORITY, isOverdue, fmtDate, daysLeft, pct, todayISO } from '../lib/rules'
import { fold } from '../data/catalog'
import { childrenOf, submitBlock, countedSteps, flowStats } from '../lib/taskflow'
import { say, StatusBadge, Avatar, Progress, Tabs, go, SearchBox, Options, PageHead, Select } from '../components/ui'
import DataTable from '../components/DataTable'
import TaskModal, { newTask } from '../components/TaskModal'
import { downloadExcel } from '../lib/export'

export default function Tasks({ query }) {
  const { state, api } = useStore()
  const me = useMe()
  const [view, setView] = useState('board')
  const [f, setF] = useState({ q: '', scope: 'all', unit: '', assignee: '', status: '', due: '' })
  const [modal, setModal] = useState(null)
  const [dragId, setDragId] = useState(null)

  useEffect(() => {
    const id = query.get('open')
    if (id) {
      const t = state.tasks.find((x) => x.id === id)
      if (t) setModal(t)
      else say('Công việc này đã bị xóa hoặc bạn không có quyền xem.')
    }
    if (query.get('mine')) setF((x) => ({ ...x, scope: 'mine' }))
  }, [query.toString()])

  const list = useMemo(() => {
    const q = fold(f.q.trim())
    return state.tasks.filter((t) => {
      if (f.scope === 'mine' && t.assigneeId !== me.id && !t.collaborators?.includes(me.id)) return false
      if (f.scope === 'track' && t.trackerId !== me.id) return false
      if (f.scope === 'given' && t.createdBy !== me.id) return false
      if (f.scope === 'unit' && t.unitId !== me.unitId) return false
      if (f.unit && t.unitId !== f.unit) return false
      if (f.assignee && t.assigneeId !== f.assignee) return false
      if (f.status && t.status !== f.status) return false
      if (f.due === 'overdue' && !isOverdue(t)) return false
      if (f.due === 'week' && (t.status === 'done' || !t.due || daysLeft(t.due) > 7 || daysLeft(t.due) < 0)) return false
      if (q && !fold(`${t.title} ${t.description} ${t.standardCode}`).includes(q)) return false
      return true
    })
  }, [state.tasks, f, me])

  const byStatus = (s) => list.filter((t) => t.status === s).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))

  const drop = (status) => {
    const t = state.tasks.find((x) => x.id === dragId)
    setDragId(null)
    if (!t || t.status === status) return
    if (!canEditTask(me, t)) return say('Bạn không có quyền cập nhật công việc này.')
    if (status === 'done' && !canCloseTask(me, t)) return say('Chỉ người giao việc / trưởng đơn vị / Phòng QLCL được nghiệm thu "Hoàn thành", người làm không tự nghiệm thu. Hãy chuyển sang "Chờ nghiệm thu".')
    const block = submitBlock(state.tasks, t, status) || stepBlock(state, t, status)
    if (block) return say(block)
    api.setTaskStatus(t.id, status)
  }

  const exportXls = () =>
    downloadExcel(`Cong-viec-TCCS-${todayISO()}`, {
      title: 'DANH SÁCH CÔNG VIỆC TRIỂN KHAI TCCS 01:2026/BYT',
      subtitle: `Xuất ngày ${fmtDate(new Date().toISOString())} · ${list.length} công việc`,
      header: ['STT', 'Công việc', 'Tiêu chuẩn', 'Tiêu chí', 'Đơn vị', 'Người thực hiện', 'Bắt đầu', 'Hạn', 'Trạng thái', 'Tiến độ', 'Ưu tiên', 'Mô tả', 'Thuộc nhiệm vụ', 'Người theo dõi tiến độ'],
      rows: list.map((t, i) => [
        i + 1,
        t.title,
        t.standardCode,
        (t.criteria || []).join(', '),
        unitName(state, t.unitId),
        personName(state, t.assigneeId),
        fmtDate(t.start),
        fmtDate(t.due),
        isOverdue(t) ? 'Quá hạn' : TASK_STATUS[t.status].label,
        `${t.status === 'done' ? 100 : t.progress || 0}%`,
        TASK_PRIORITY[t.priority]?.label,
        t.description,
        state.tasks.find((x) => x.id === t.parentId)?.title || '',
        t.trackerId ? personName(state, t.trackerId) : '',
      ]),
    })

  const workload = useMemo(() => {
    const m = {}
    for (const t of list) {
      const w = (m[t.assigneeId] ||= { id: t.assigneeId, todo: 0, doing: 0, review: 0, done: 0, overdue: 0, total: 0 })
      w[t.status]++
      w.total++
      if (isOverdue(t)) w.overdue++
    }
    return Object.values(m).sort((a, b) => b.total - b.done - (a.total - a.done))
  }, [list])

  return (
    <div className="page">
      <PageHead title="Công việc" sub="Kéo thả thẻ để đổi trạng thái.">
        <div className="head-actions">
          <button className="btn" onClick={exportXls}>
            <FileSpreadsheet size={16} /> Xuất Excel
          </button>
          <button className="btn primary" onClick={() => setModal(newTask(state))}>
            <Plus size={16} /> Giao việc
          </button>
        </div>
      </PageHead>

      <div className="filters card">
        <div className="seg-ctl">
          {[
            ['all', 'Tất cả'],
            ['mine', 'Việc của tôi'],
            ['given', 'Tôi đã giao'],
            ['track', 'Tôi theo dõi'],
            ['unit', 'Đơn vị tôi'],
          ].map(([k, l]) => (
            <button key={k} className={f.scope === k ? 'on' : ''} onClick={() => setF({ ...f, scope: k })}>
              {l}
            </button>
          ))}
        </div>
        <SearchBox value={f.q} onChange={(q) => setF({ ...f, q })} placeholder="Tìm công việc, mã tiêu chuẩn…" />
        <Select aria-label="Lọc theo đơn vị" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
          <option value="">Mọi đơn vị</option>
          <Options items={state.units} />
        </Select>
        <Select aria-label="Lọc theo người thực hiện" value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}>
          <option value="">Mọi người thực hiện</option>
          <Options items={state.people} />
        </Select>
        <Select aria-label="Lọc theo thời hạn" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })}>
          <option value="">Mọi thời hạn</option>
          <option value="overdue">Quá hạn</option>
          <option value="week">Đến hạn trong 7 ngày</option>
        </Select>
      </div>

      <Tabs
        value={view}
        onChange={setView}
        items={[
          ['board', <><LayoutGrid size={14} /> Bảng Kanban</>, list.length],
          ['list', <><List size={14} /> Danh sách</>],
          ['people', <><Users size={14} /> Khối lượng theo người</>, workload.length],
        ]}
      />

      {view === 'board' && (
        <div className="board">
          {Object.entries(TASK_STATUS).map(([s, meta]) => (
            <div key={s} className={`col ${dragId ? 'droppable' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(s)}>
              <div className="col-head">
                <span className="dot" style={{ background: meta.color }} />
                {meta.label}
                <span className="tab-n">{byStatus(s).length}</span>
              </div>
              {byStatus(s).map((t) => (
                <TaskCard key={t.id} t={t} onOpen={() => setModal(t)} onDrag={() => setDragId(t.id)} draggable={canEditTask(me, t)} />
              ))}
              {byStatus(s).length === 0 && <div className="col-empty">Kéo công việc vào đây</div>}
            </div>
          ))}
        </div>
      )}

      {view === 'list' && (
        <DataTable
          stt
          rows={[...list].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))}
          resetKey={f}
          noun="công việc"
          empty="Không có công việc"
          onRow={setModal}
          cols={[
            {
              head: 'Công việc',
              cell: (t) => (
                <>
                  <b>{t.title}</b>
                  <div className="muted small">
                    {t.standardCode && (
                      <a href={`#/standards/${t.standardCode}`} onClick={(e) => e.stopPropagation()} className="code">
                        {t.standardCode}
                      </a>
                    )}{' '}
                    {t.criteria?.length ? `tiêu chí ${t.criteria.join(', ')}` : ''}
                  </div>
                </>
              ),
            },
            {
              head: 'Người thực hiện',
              cell: (t) => (
                <div className="row-gap">
                  <Avatar name={personName(state, t.assigneeId)} size={22} />
                  <span>
                    {personName(state, t.assigneeId)}
                    <div className="muted small">{unitName(state, t.unitId)}</div>
                  </span>
                </div>
              ),
            },
            { head: 'Hạn', className: 'nowrap', cell: (t) => <span className={isOverdue(t) ? 'tone-text-critical' : ''}>{fmtDate(t.due)}</span> },
            {
              head: 'Tiến độ',
              width: 120,
              cell: (t) => (
                <>
                  <Progress value={(t.status === 'done' ? 100 : t.progress || 0) / 100} tone={isOverdue(t) ? 'critical' : 'blue'} />
                  <span className="small muted">{t.status === 'done' ? 100 : t.progress || 0}%</span>
                </>
              ),
            },
            { head: 'Trạng thái', cell: (t) => <StatusBadge status={t.status} overdue={isOverdue(t)} /> },
          ]}
        />
      )}

      {view === 'people' && (
        <DataTable
          stt
          rows={workload}
          resetKey={f}
          noun="người"
          empty="Không có công việc"
          onRow={(w) => {
            setF({ ...f, assignee: w.id, scope: 'all' })
            setView('list')
          }}
          cols={[
            {
              head: 'Người thực hiện',
              cell: (w) => (
                <div className="row-gap">
                  <Avatar name={personName(state, w.id)} size={22} />
                  {personName(state, w.id)}
                </div>
              ),
            },
            { head: 'Chưa bắt đầu', className: 'num', cell: (w) => w.todo },
            { head: 'Đang làm', className: 'num', cell: (w) => w.doing },
            { head: 'Chờ nghiệm thu', className: 'num', cell: (w) => w.review },
            { head: 'Hoàn thành', className: 'num', cell: (w) => w.done },
            { head: 'Quá hạn', className: 'num', cell: (w) => <span className={w.overdue ? 'tone-text-critical' : ''}>{w.overdue}</span> },
            {
              head: 'Tỷ lệ hoàn thành',
              width: 160,
              cell: (w) => (
                <>
                  <Progress value={w.done / w.total} tone="good" /> <span className="small muted">{pct(w.done / w.total)}</span>
                </>
              ),
            },
          ]}
        />
      )}

      {!canManageAll(me) && <p className="muted small">Bạn đang đăng nhập với vai trò {me.role === 'manager' ? 'trưởng đơn vị: phân công nhiệm vụ được giao và giao việc cho nhân sự trong đơn vị mình' : me.role === 'teamlead' ? 'tổ trưởng: mở việc được giao để chia tiếp cho nhân viên trong tổ, nghiệm thu rồi báo cáo trưởng đơn vị' : 'người thực hiện: cập nhật việc được giao, chuyển sang "Chờ nghiệm thu" khi xong'}.</p>}
      {modal && (
        <TaskModal
          key={modal.id || 'new'}
          task={modal}
          onClose={() => {
            setModal(null)
            if (query.get('open')) go('/tasks')
          }}
        />
      )}
    </div>
  )
}

function TaskCard({ t, onOpen, onDrag, draggable }) {
  const { state } = useStore()
  const od = isOverdue(t)
  const d = daysLeft(t.due)
  const steps = countedSteps(t)
  const parent = t.parentId && state.tasks.find((x) => x.id === t.parentId)
  const flow = flowStats(childrenOf(state.tasks, t.id))
  return (
    <div className={`tcard ${od ? 'overdue' : ''} prio-${t.priority}`} draggable={draggable} onDragStart={onDrag} onClick={onOpen}>
      <div className="tcard-top">
        {t.standardCode && <span className="code">{t.standardCode}</span>}
        {t.priority === 'high' && <span className="badge r-cao">Ưu tiên cao</span>}
      </div>
      <div className="tcard-title">{t.title}</div>
      {parent && (
        <div className="muted small ellipsis" title={parent.title}>
          Thuộc: {parent.title}
        </div>
      )}
      {flow.total > 0 && (
        <div className="muted small">
          Đã phân công {flow.total} việc, xong {flow.done}
          {flow.overdue > 0 && <span className="tone-text-critical">, {flow.overdue} quá hạn</span>}
        </div>
      )}
      <Progress value={(t.status === 'done' ? 100 : t.progress || 0) / 100} tone={od ? 'critical' : t.status === 'done' ? 'good' : 'blue'} />
      <div className="tcard-foot">
        <Avatar name={personName(state, t.assigneeId)} size={20} />
        <span className="ellipsis small">{personName(state, t.assigneeId)}</span>
        <span className="grow" />
        {steps.length > 0 && (
          <span className="small muted">
            <CheckSquare size={12} /> {steps.filter((c) => c.done).length}/{steps.length}
          </span>
        )}
        {t.comments?.length > 0 && (
          <span className="small muted">
            <MessageSquare size={12} /> {t.comments.length}
          </span>
        )}
        {t.due && t.status !== 'done' && (
          <span className={`small nowrap ${od ? 'tone-text-critical' : d <= 7 ? 'tone-text-warning-ink' : 'muted'}`}>
            <CalendarClock size={12} /> {od ? `Trễ ${-d} ngày` : fmtDate(t.due)}
          </span>
        )}
      </div>
    </div>
  )
}
