// Phân công trong khoa: trưởng khoa chia nhiệm vụ cho tổ trưởng, nhân viên và cử người theo dõi tiến độ;
// tổ trưởng chia tiếp việc mình nhận cho nhân viên trong tổ
import { Fragment, useState } from 'react'
import { Plus, Trash2, Check, Undo2, BellRing, Pencil, Send, Users, Split } from 'lucide-react'
import { useStore, useMe, uid, unitName, personName, canDelegate, canEditTask, canCloseTask, canPassTask, canStandInTask, taskStep } from '../store'
import { TASK_STATUS, critOf, isOverdue, fmtDate, daysLeft } from '../lib/rules'
import { childrenOf, countedSteps, flowStats, givenSteps, inTeam, isLeadTask, stepProgress, submitBlock, taskProgress } from '../lib/taskflow'
import { StepEditor, StepList, newStep, standIn } from './Steps'
import { Table } from './DataTable'
import { ask, Modal, DateInput, Field, Avatar, PeoplePicker, Progress, StatusBadge, Options, ModalFoot, Select, need, pastDue } from './ui'

// Tổ trưởng, nhân viên của khoa (không gồm người đang giữ nhiệm vụ)
const staffOf = (state, task) => state.people.filter((p) => p.unitId === task.unitId && p.id !== task.assigneeId && ['teamlead', 'member'].includes(p.role))

// Người nhận được khi chia tiếp: tổ trưởng chỉ chia cho nhân viên trong tổ
const receiversOf = (state, task) => {
  const lead = isLeadTask(state, task) && state.people.find((p) => p.id === task.assigneeId)
  return lead ? state.people.filter((p) => inTeam(p, lead)) : staffOf(state, task)
}

function StaffOptions({ staff, team }) {
  const groups = team
    ? [
        ['Nhân viên trong tổ', (p) => p.leadId],
        ['Nhân viên chưa xếp tổ', (p) => !p.leadId],
      ]
    : [
        ['Tổ trưởng', (p) => p.role === 'teamlead'],
        ['Nhân viên', (p) => p.role === 'member'],
      ]
  return groups.map(([label, match]) => {
    const list = staff.filter(match)
    return list.length ? (
      <optgroup key={label} label={label}>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.title ? ` · ${p.title}` : ''}
          </option>
        ))}
      </optgroup>
    ) : null
  })
}

function DelegateModal({ task, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const team = isLeadTask(state, task)
  const staff = receiversOf(state, task)
  const crits = task.criteria || []
  const blank = () => ({ id: uid('row'), title: '', assigneeId: '', due: task.due || '', description: '', criteria: [...crits], checklist: [newStep(me.id)] })
  const [trackerId, setTracker] = useState(task.trackerId || '')
  const [rows, setRows] = useState(() => [blank()])
  const set = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const some = (missing) => rows.some(missing)
  const why = need(
    !team && !trackerId && 'người theo dõi tiến độ',
    some((r) => !r.title.trim()) && 'tên việc',
    some((r) => !r.assigneeId) && 'người thực hiện',
    some((r) => !r.due) && 'hạn hoàn thành',
    some((r) => !r.checklist.some((c) => c.text.trim())) && 'nhiệm vụ cụ thể',
  )
  return (
    <Modal
      wide
      title={team ? 'Chia việc trong tổ' : 'Phân công trong khoa'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={why}
          onClick={() => {
            api.delegateTask(task.id, { trackerId, items: rows.map((r) => ({ title: r.title.trim(), assigneeId: r.assigneeId, due: r.due, description: r.description.trim(), criteria: r.criteria, checklist: r.checklist.filter((c) => c.text.trim()) })) })
            onClose()
          }}
        >
          {team ? 'Chia' : 'Phân công'} {rows.length} việc
        </ModalFoot>
      }
    >
      <div className="callout small resp-quote">
        <b>{task.title}</b>
        <div>
          {personName(state, task.createdBy)} giao cho {personName(state, task.assigneeId)}
          {task.due && ` · hạn ${fmtDate(task.due)}`}
        </div>
      </div>
      {staff.length === 0 ? (
        <div className="banner inline flow-gap">
          <Users size={16} />
          <span>
            {team ? (
              <>Tổ chưa có nhân viên. Trưởng khoa thêm người và xếp vào tổ ở mục Tài khoản.</>
            ) : (
              <>
                {unitName(state, task.unitId)} chưa có tổ trưởng hoặc nhân viên. Thêm người ở <a href="#/people">Tài khoản</a> rồi quay lại phân công.
              </>
            )}
          </span>
        </div>
      ) : (
        <>
          {!team && <div className="flow-gap">
            <Field label="Người theo dõi tiến độ *" hint="Theo dõi, cập nhật tiến độ và nhắc việc thay trưởng khoa. Trưởng khoa vẫn là người nghiệm thu.">
              <Select value={trackerId} onChange={(e) => setTracker(e.target.value)}>
                <option value="">— Chọn nhân viên —</option>
                <StaffOptions staff={staff} />
              </Select>
            </Field>
          </div>}
          {rows.map((r, i) => (
            <fieldset key={r.id} className="flow-row form-grid" aria-label={`Việc ${i + 1}`}>
              <div className="full row-between">
                <b>Việc {i + 1}</b>
                {rows.length > 1 && (
                  <button type="button" className="icon-btn subtle" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label={`Bỏ việc ${i + 1}`}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <Field label="Tên việc *" full>
                <input value={r.title} onChange={(e) => set(r.id, { title: e.target.value })} placeholder="VD: Giám sát vệ sinh tay tại 5 khoa lâm sàng" autoFocus={i === rows.length - 1} />
              </Field>
              <Field label="Người thực hiện *">
                <Select value={r.assigneeId} onChange={(e) => set(r.id, { assigneeId: e.target.value })}>
                  <option value="">{team ? '— Chọn nhân viên —' : '— Chọn tổ trưởng, nhân viên —'}</option>
                  <StaffOptions staff={staff} team={team} />
                </Select>
              </Field>
              <Field label="Hạn hoàn thành *" hint={pastDue(r) || (task.due && r.due > task.due ? `Muộn hơn hạn của nhiệm vụ (${fmtDate(task.due)})` : '')}>
                <DateInput value={r.due} onChange={(e) => set(r.id, { due: e.target.value })} />
              </Field>
              <Field label="Mục tiêu, kết quả cần đạt" full>
                <textarea rows={2} value={r.description} onChange={(e) => set(r.id, { description: e.target.value })} placeholder="Sản phẩm phải nộp, số liệu cần đạt…" />
              </Field>
              <div className="field full">
                <span className="field-label">Nhiệm vụ cụ thể *</span>
                <StepEditor items={r.checklist} by={me.id} from={givenSteps(task)} onChange={(checklist) => set(r.id, { checklist })} />
              </div>
              {crits.length > 1 && (
                <div className="full">
                  <PeoplePicker
                    label="Tiêu chí phụ trách"
                    noun="tiêu chí"
                    people={crits.map((no) => ({ id: no, name: `${task.standardCode} · tiêu chí ${no}`, title: critOf(state.overrides, task.standardCode, no)?.text }))}
                    value={r.criteria}
                    onChange={(nos) => set(r.id, { criteria: nos.sort((a, b) => a - b) })}
                  />
                </div>
              )}
            </fieldset>
          ))}
          <button type="button" className="btn sm flow-gap" onClick={() => setRows([...rows, blank()])}>
            <Plus size={14} /> Thêm việc
          </button>
        </>
      )}
    </Modal>
  )
}

// mode: update (cập nhật tiến độ) | return (trả lại làm tiếp) | remind (nhắc người làm)
export function TaskActionModal({ mode, task, onClose }) {
  const { state, api } = useStore()
  const [f, setF] = useState({ checklist: task.checklist || [], status: task.status, note: '' })
  const titles = { update: 'Cập nhật tiến độ', return: 'Trả lại làm tiếp', remind: `Nhắc ${personName(state, task.assigneeId)}` }
  const note = f.note.trim()
  const draft = { ...task, checklist: f.checklist, status: f.status }
  const steps = countedSteps(draft)
  const progress = stepProgress(draft)
  const save = async () => {
    const left = mode === 'update' && f.status === 'review' ? steps.filter((c) => !c.done).length : 0
    if (left && !(await ask('Nộp nghiệm thu', `Còn ${left} nhiệm vụ cụ thể chưa đánh dấu xong. Vẫn nộp nghiệm thu?`))) return
    if (mode === 'update') api.updateProgress(task.id, { done: steps.filter((c) => c.done).map((c) => c.id), status: f.status, note })
    if (mode === 'return') api.updateProgress(task.id, { status: 'doing', note })
    if (mode === 'remind') api.remindTask(task.id, note)
    onClose(true)
  }
  return (
    <Modal
      title={titles[mode]}
      onClose={() => onClose()}
      footer={
        <ModalFoot onClose={onClose} why={need(mode === 'return' && !note && 'nội dung cần làm thêm') || (mode === 'update' && submitBlock(state.tasks, task, f.status))} onClick={save}>
          {{ update: 'Lưu tiến độ', return: 'Trả lại', remind: 'Gửi nhắc' }[mode]}
        </ModalFoot>
      }
    >
      <div className="callout small resp-quote">
        <b>{task.title}</b>
        <div>
          {personName(state, task.assigneeId)} · hạn {fmtDate(task.due)}
        </div>
      </div>
      <div className="flow-form">
        {mode === 'update' && (
          <>
            <div className="pg">
              <span className="field-label">Tiến độ</span>
              <Progress value={progress / 100} tone={progress === 100 ? 'good' : 'blue'} />
              <b>{progress}%</b>
            </div>
            <div>
              <span className="field-label">Nhiệm vụ cụ thể</span>
              {steps.length > 0 ? (
                <StepList
                  items={steps}
                  onToggle={(c) =>
                    setF((x) => ({
                      ...x,
                      checklist: x.checklist.map((y) => (y.id === c.id ? { ...y, done: !y.done } : y)),
                      status: x.status === 'todo' && !c.done ? 'doing' : x.status,
                    }))
                  }
                />
              ) : (
                <div className="muted small">Chưa ghi nhiệm vụ cụ thể. Tiến độ giữ 0% đến khi nộp nghiệm thu.</div>
              )}
            </div>
            <Field label="Trạng thái" hint='Làm xong thì chuyển "Chờ nghiệm thu" để người giao nghiệm thu.'>
              <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                <Options items={['todo', 'doing', 'review'].map((s) => [s, TASK_STATUS[s].label])} />
              </Select>
            </Field>
          </>
        )}
        <Field label={{ update: 'Ghi chú (không bắt buộc)', return: 'Cần làm thêm gì *', remind: 'Lời nhắc (không bắt buộc)' }[mode]}>
          <textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}

// Bảng việc đã phân công của 1 nhiệm vụ: ai làm, hạn, tiến độ, thao tác theo quyền
function ChildTable({ task, onOpen }) {
  const { state } = useStore()
  const sorted = (id) => childrenOf(state.tasks, id).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
  // việc tổ trưởng chia tiếp nằm ngay dưới việc của tổ trưởng
  const rows = sorted(task.id).flatMap((t) => [{ t, depth: 0 }, ...sorted(t.id).map((x) => ({ t: x, depth: 1 }))])
  if (!rows.length) return null
  return (
    <div className="flow-table">
      <Table
        className="compact"
        rows={rows}
        rowKey={({ t }) => t.id}
        rowClass={({ depth }) => depth && 'flow-sub'}
        cols={[
          {
            head: 'Việc',
            cell: ({ t }) => {
              const sub = flowStats(childrenOf(state.tasks, t.id))
              const steps = givenSteps(t)
              return (
                <>
                  <a
                    href={`#/tasks?open=${t.id}`}
                    onClick={(e) => {
                      if (!onOpen) return
                      e.preventDefault()
                      onOpen(t)
                    }}
                  >
                    {t.title}
                  </a>
                  {sub.total > 0 && (
                    <div className="small muted">
                      Đã chia {sub.total} việc trong tổ, xong {sub.done}
                    </div>
                  )}
                  {steps.length > 0 && (
                    <div className="small muted">
                      Nhiệm vụ cụ thể: xong {steps.filter((c) => c.done).length}/{steps.length}
                    </div>
                  )}
                  {t.report?.proofs?.length > 0 && <div className="small muted">{t.report.proofs.length} minh chứng</div>}
                  {t.remind && <div className="small tone-text-warning-ink">Đã nhắc {fmtDate(t.remind.at)}, chưa cập nhật</div>}
                </>
              )
            },
          },
          {
            head: 'Người thực hiện',
            cell: ({ t }) => {
              const p = state.people.find((x) => x.id === t.assigneeId)
              return (
                <span className="row-gap">
                  <Avatar name={p?.name} size={22} />
                  <span>
                    {p?.name || '—'}
                    <div className="muted small">{p?.role === 'teamlead' ? 'Tổ trưởng' : p?.title}</div>
                  </span>
                </span>
              )
            },
          },
          {
            head: 'Hạn',
            className: 'nowrap small',
            cell: ({ t }) =>
              isOverdue(t) ? (
                <div className="tone-text-critical">
                  {fmtDate(t.due)}
                  <div>Trễ {-daysLeft(t.due)} ngày</div>
                </div>
              ) : (
                fmtDate(t.due)
              ),
          },
          {
            head: 'Tiến độ',
            className: 'flow-progress',
            cell: ({ t }) => (
              <>
                <Progress value={taskProgress(t) / 100} tone={isOverdue(t) ? 'critical' : t.status === 'done' ? 'good' : 'blue'} />
                <span className="small muted">{taskProgress(t)}%</span>
              </>
            ),
          },
          { head: 'Trạng thái', cell: ({ t }) => <StatusBadge status={t.status} /> },
          { label: 'Thao tác', cell: ({ t }) => <TaskActions task={t} /> },
        ]}
      />
    </div>
  )
}

// Nút thao tác của 1 việc theo trạng thái và quyền. compact: dòng trong Việc của tôi, chỉ giữ nút cần nhất
// onOpen: mở màn chi tiết để nhập kết quả, minh chứng thay cho hộp cập nhật nhanh
export function TaskActions({ task: t, compact, onOpen }) {
  const { state, api } = useStore()
  const me = useMe()
  const [act, setAct] = useState(null)
  const kids = childrenOf(state.tasks, t.id).length
  const active = t.status === 'todo' || t.status === 'doing'
  const edit = canEditTask(me, t)
  const mine = t.assigneeId === me.id
  const step = t.status === 'review' ? taskStep(state, t) : null
  const pass = canPassTask(state, me, t)
  return (
    <span className="work-actions">
      {step && !pass && <span className="muted small">Chờ bước "{step.name}"</span>}
      {t.status === 'review' && (pass || canCloseTask(me, t)) && (
        <>
          {(pass || !step) && (
            <button type="button" className="btn sm primary" title={pass ? `Duyệt ở bước "${step.name}"` : undefined} onClick={() => (pass ? api.passTask(t.id) : api.setTaskStatus(t.id, 'done'))}>
              <Check size={13} /> {pass ? 'Duyệt' : 'Nghiệm thu'}
            </button>
          )}
          {canStandInTask(state, me, t) && (
            <button type="button" className="btn sm" title={`Duyệt thay bước "${step.name}"`} onClick={() => standIn(step, () => api.passTask(t.id))}>
              <Check size={13} /> Duyệt thay
            </button>
          )}
          <button type="button" className="btn sm" onClick={() => setAct({ mode: 'return', task: t })}>
            <Undo2 size={13} /> Trả lại
          </button>
        </>
      )}
      {compact && kids > 0 ? <ReportButton task={t} /> : <SplitActions task={t} />}
      {active && edit && !kids && (mine || !compact) && (
        <button type="button" className="btn sm" onClick={() => (onOpen ? onOpen(t) : setAct({ mode: 'update', task: t }))}>
          <Pencil size={13} /> Cập nhật
        </button>
      )}
      {active && edit && !mine && (
        <button type="button" className="btn sm ghost" onClick={() => setAct({ mode: 'remind', task: t })}>
          <BellRing size={13} /> Nhắc
        </button>
      )}
      {act && <TaskActionModal {...act} onClose={() => setAct(null)} />}
    </span>
  )
}

// Nút của người nhận việc: trưởng khoa phân công, tổ trưởng chia việc; báo cáo khi mọi việc đã xong
function SplitActions({ task }) {
  const { state } = useStore()
  const me = useMe()
  const [open, setOpen] = useState(false)
  if (task.assigneeId !== me.id) return null
  return (
    <Fragment>
      <ReportButton task={task} />
      {task.status !== 'review' && canDelegate(state, me, task) && (
        <button type="button" className="btn sm primary" onClick={() => setOpen(true)}>
          <Split size={13} /> {isLeadTask(state, task) ? 'Chia việc' : 'Phân công'}
        </button>
      )}
      {open && <DelegateModal task={task} onClose={() => setOpen(false)} />}
    </Fragment>
  )
}

// Người nhận nhiệm vụ báo cáo khi mọi việc đã chia đều xong
function ReportButton({ task }) {
  const { state, api } = useStore()
  const me = useMe()
  const s = flowStats(childrenOf(state.tasks, task.id))
  if (task.assigneeId !== me.id || !s.total || s.done < s.total || !['todo', 'doing'].includes(task.status)) return null
  return (
    <button type="button" className="btn sm primary" onClick={() => api.setTaskStatus(task.id, 'review')}>
      <Send size={13} /> Báo cáo hoàn thành
    </button>
  )
}

// Phần phân công của 1 nhiệm vụ: tiến độ chung, người theo dõi, bảng việc. Dùng trong thẻ và trong chi tiết công việc.
// inModal: hộp chi tiết đã có ô nhập và nút nộp riêng; nộp bằng nút ở đây sẽ bỏ mất phần đang gõ
export function FlowPanel({ task, onOpen, inModal }) {
  const { state, api } = useStore()
  const me = useMe()
  const [open, setOpen] = useState(false)
  const [upd, setUpd] = useState(false)
  const team = isLeadTask(state, task)
  const kids = childrenOf(state.tasks, task.id)
  const s = flowStats(kids)
  const manage = canDelegate(state, me, task)
  const staff = staffOf(state, task)
  return (
    <div className="flow-panel">
      <div className="flow-bar">
        {kids.length > 0 ? (
          <>
            <span className="flow-total">
              <Progress value={s.progress / 100} tone={s.progress === 100 ? 'good' : 'blue'} />
            </span>
            <span className="small">
              <b>{s.progress}%</b> · {s.done}/{s.total} việc xong
              {s.review > 0 && ` · ${s.review} chờ nghiệm thu`}
              {s.overdue > 0 && <span className="tone-text-critical"> · {s.overdue} quá hạn</span>}
            </span>
            {(!team || task.trackerId) && <label className="small row-gap">
              <span className="muted nowrap">Theo dõi tiến độ</span>
              {manage && !team ? (
                <Select className="focal-select" value={task.trackerId || ''} onChange={(e) => e.target.value && api.setTracker(task.id, e.target.value)}>
                  {!staff.some((p) => p.id === task.trackerId) && <option value="">— Chọn nhân viên —</option>}
                  <StaffOptions staff={staff} />
                </Select>
              ) : (
                <b>{personName(state, task.trackerId)}</b>
              )}
            </label>}
          </>
        ) : task.status === 'done' ? null : (
          <span className={`small ${team ? 'muted' : 'tone-text-warning-ink'}`}>
            {team ? `Tiến độ ${taskProgress(task)}% · chưa chia cho nhân viên trong tổ` : 'Chưa phân công cho tổ trưởng, nhân viên'}
          </span>
        )}
        <span className="grow" />
        {!inModal && <ReportButton task={task} />}
        {!inModal && team && !kids.length && task.assigneeId === me.id && ['todo', 'doing'].includes(task.status) && (
          <button type="button" className="btn sm" onClick={() => setUpd(true)}>
            <Pencil size={13} /> Cập nhật
          </button>
        )}
        {manage && (
          <button type="button" className={`btn sm ${kids.length ? '' : 'primary'}`} onClick={() => setOpen(true)}>
            <Plus size={13} /> {kids.length ? 'Thêm việc' : team ? 'Chia việc' : 'Phân công'}
          </button>
        )}
      </div>
      <ChildTable task={task} onOpen={onOpen} />
      {open && <DelegateModal task={task} onClose={() => setOpen(false)} />}
      {upd && <TaskActionModal mode="update" task={task} onClose={() => setUpd(false)} />}
    </div>
  )
}

export function FlowCard({ task }) {
  const { state } = useStore()
  const late = isOverdue(task)
  return (
    <section className="card">
      <div className="card-head flow-head">
        <div>
          <h3>
            <a href={`#/tasks?open=${task.id}`}>{task.title}</a>
          </h3>
          <div className="muted small">
            {personName(state, task.createdBy)} giao cho {personName(state, task.assigneeId)}
            {task.standardCode && ` · ${task.standardCode}${task.criteria?.length ? `, tiêu chí ${task.criteria.join(', ')}` : ''}`}
            {task.due && (
              <span className={late ? 'tone-text-critical' : ''}>
                {' '}
                · hạn {fmtDate(task.due)}
                {late && `, trễ ${-daysLeft(task.due)} ngày`}
              </span>
            )}
          </div>
        </div>
        <StatusBadge status={task.status} />
      </div>
      <FlowPanel task={task} />
    </section>
  )
}
