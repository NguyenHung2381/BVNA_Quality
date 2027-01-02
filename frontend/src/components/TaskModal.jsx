import { useMemo, useState } from 'react'
import { Plus, Trash2, Send, Pencil, Check, Undo2 } from 'lucide-react'
import { ask, say, go, DiscardModal, Modal, DateInput, Field, Avatar, Progress, StatusBadge, ResultBadge, PeoplePicker, Options, Select, need, pastDue, Why } from './ui'
import EffectModal from './EffectModal'
import { FlowPanel, TaskActionModal } from './TaskFlow'
import { ReportForm, ReportView, useReportFiles } from './Report'
import { StepEditor, StepList, StepNote, newStep, standIn } from './Steps'
import { BAD_LINK, badLink, canSubmitReport, cleanReport, fileIdsOf, hasReport, NEED_REPORT, normReport, reportBlock } from '../lib/report'
import { deleteFiles } from '../lib/files'
import { getSnapshot, refresh } from '../lib/sync'
import { childrenOf, closeBlock, countedSteps, descendantsOf, givenSteps, isHeadTask, isLeadTask, stepProgress, submitBlock, taskProgress, HEAD_ROLES } from '../lib/taskflow'

const LEVEL_SHORT = { 1: 'Nhận thức và Cấu trúc', 2: 'Quy trình và Triển khai', 3: 'Kết quả và Thực hành tốt nhất' }
import { STANDARDS, STD_BY_CODE, fold, critKey } from '../data/catalog'
import { coopUnits, respOf } from '../lib/resp'
import { assignBlock, fixDue, fixLimitBlock, fixOwner } from '../lib/work'
import { TASK_STATUS, TASK_PRIORITY, allCrits, critOf, critsOf, isHighRisk, isOverdue, riskOf, fmtDate, fmtDateTime, todayISO } from '../lib/rules'
import { useStore, useMe, unitName, canManageAll, canAssignTo, canEditTask, canCloseTask, canConfirmEffect, canPassTask, canStandInTask, isOrdered, stepBlock, taskStep, assignmentOf, personName, saveBlock, uid } from '../store'

export function newTask(state, preset = {}) {
  const code = preset.standardCode || ''
  // việc cho một tiêu chí thuộc khoa chủ trì tiêu chí đó, có thể khác khoa chủ trì tiêu chuẩn
  const a = code && (preset.criteria?.length === 1 ? respOf(state, code, preset.criteria[0]) : assignmentOf(state, code))
  return {
    id: null,
    title: '',
    description: '',
    standardCode: code,
    criteria: [],
    unitId: a.lead || '',
    assigneeId: '',
    collaborators: [],
    priority: 'normal',
    status: 'todo',
    start: todayISO(),
    due: '',
    progress: 0,
    checklist: [],
    comments: [],
    ...preset,
  }
}

// Việc khắc phục một tiêu chí Không đạt, giao cho người phụ trách hoặc trưởng đơn vị chủ trì
export function gapTask(state, me, code, no) {
  const x = state.assessments[state.activeRoundId]?.[critKey(code, no)] || {}
  const r = respOf(state, code, no)
  const text = critOf(state.overrides, code, no).text.split('\n')[0]
  const head = state.people.find((p) => p.unitId === r.lead && HEAD_ROLES.includes(p.role)) || me
  return {
    ...newTask(state, { standardCode: code }),
    title: `Khắc phục tiêu chí ${code}.${no}: ${text.length > 80 ? `${text.slice(0, 80).replace(/\s+\S*$/, '')}…` : text}`,
    description: [x.gap && `Khoảng trống: ${x.gap}`, x.solution && `Giải pháp: ${x.solution}`].filter(Boolean).join('\n'),
    criteria: [no],
    capa: { cause: '', immediate: '', indicator: '', target: '' },
    // mỗi dòng giải pháp là một nhiệm vụ cụ thể
    checklist: (x.solution?.trim() || `Khắc phục để đạt tiêu chí ${code}.${no}`)
      .split('\n')
      .filter((s) => s.trim())
      .map((s) => newStep(me.id, { text: s.trim() })),
    assigneeId: fixOwner(state, code, no) || head.id,
    unitId: r.lead || head.unitId,
    due: fixDue(state, code, no),
    priority: isHighRisk(riskOf(x.freq, x.impact)) ? 'high' : 'normal',
  }
}

const CAPA = [
  ['cause', 'Nguyên nhân gốc', 'Vì sao chưa đáp ứng? Con người, quy trình, thiết bị, môi trường…'],
  ['immediate', 'Biện pháp tức thời', 'Đã làm gì ngay để giảm nguy cơ?'],
  ['solution', 'Giải pháp lâu dài', 'Thay đổi gì để không lặp lại?'],
  ['resources', 'Nguồn lực cần có', 'VD: 2 nhân viên, kinh phí in bảng kiểm'],
  ['indicator', 'Chỉ số đo hiệu quả', 'VD: tỷ lệ tuân thủ vệ sinh tay'],
  ['target', 'Mục tiêu', 'VD: từ 80% trong 3 tháng liên tiếp'],
]

export default function TaskModal({ task: initial, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [t, setT] = useState(() => ({ ...structuredClone(initial), checklist: initial.id || initial.checklist.length ? structuredClone(initial.checklist || []) : [newStep(me.id)] }))
  const [base] = useState(initial) // initial đổi theo khi người khác cập nhật công việc
  const [start] = useState(() => JSON.stringify(initial))
  const [newItem, setNewItem] = useState('')
  const [comment, setComment] = useState('')
  const [critQ, setCritQ] = useState('')
  const [onlyPicked, setOnlyPicked] = useState(!!initial.id && initial.criteria?.length > 0)
  const [onlyFail, setOnlyFail] = useState(false)
  // giao việc từ một tiêu chí cụ thể thì chỉ hiện tiêu chí đó, bấm Đổi tiêu chí mới mở danh sách
  const [picking, setPicking] = useState(!!initial.id || !initial.criteria?.length)
  const assess = state.assessments[state.activeRoundId] || {}
  const isNew = !initial.id
  // việc đã giao mở ra ở dạng xem gọn; người giao bấm Sửa mới thấy biểu mẫu giao việc
  const [form, setForm] = useState(isNew)
  const [ret, setRet] = useState(false)
  const [effect, setEffect] = useState(false)
  const [editSteps, setEditSteps] = useState(isNew)
  const [busy, setBusy] = useState(false)
  const files = useReportFiles(initial.report)
  const editable = isNew || canEditTask(me, initial)
  // Nội dung, người làm, hạn: chỉ người giao / trưởng đơn vị / QLCL sửa
  const owner = isNew || canCloseTask(me, initial)
  const ordered = !isNew && isOrdered(state, me, initial)
  const live = state.tasks.find((x) => x.id === initial.id)
  const kids = childrenOf(state.tasks, initial.id)
  const parent = t.parentId && state.tasks.find((x) => x.id === t.parentId)
  const showFlow = !!live && (kids.length > 0 || (live.status !== 'done' && (isHeadTask(state, live) || isLeadTask(state, live))))
  const draft = { ...initial, capa: t.capa, report: cleanReport(normReport(t.report)) }
  const blocked = closeBlock(state.tasks, draft, 'review')
  const set = (k, v) => setT((x) => ({ ...x, [k]: v }))
  const std = STD_BY_CODE[t.standardCode]
  // tiêu chí không áp dụng thì không chọn thêm được, đã chọn từ trước vẫn hiện để bỏ
  const crits = std ? allCrits(std, state.overrides).filter((c) => t.criteria?.includes(c.no) || critsOf(std, state.overrides, state.activeRoundId).includes(c)) : []
  // tiêu chí đã phân hoặc đã duyệt thì không chọn thêm; tiêu chí có sẵn trong công việc này thì giữ
  const lockOf = (no) => (t.standardCode === initial.standardCode && initial.criteria?.includes(no) ? null : assignBlock(state, t.standardCode, no, initial))

  const pickedCrits =
    std &&
    allCrits(std, state.overrides)
      .filter((c) => t.criteria?.includes(c.no))
      .map((c) => (
        <div key={c.no} className="goal-crit">
          <span className={`lv-pill lv${c.level}`}>M{c.level}</span>
          <span>
            <b>{c.no}.</b> {c.text}
          </span>
        </div>
      ))

  const assignable = useMemo(
    () => state.people.filter((p) => p.id === t.assigneeId || canAssignTo(state, me, p.id)).sort((a, b) => (a.unitId === t.unitId ? -1 : 1) - (b.unitId === t.unitId ? -1 : 1)),
    [state, me, t.unitId, t.assigneeId],
  )
  // việc không gắn tiêu chuẩn thì không có khoa phối hợp để lọc; người đã chọn từ trước vẫn hiện để bỏ được
  const coop = std && coopUnits(state, t.standardCode, t.criteria)
  const coopPeople = coop ? state.people.filter((p) => coop.includes(p.unitId) || t.collaborators.includes(p.id)) : state.people
  const allowedStatus = Object.keys(TASK_STATUS).filter(
    (s) => s === initial.status || (!(isNew && ['review', 'done'].includes(s)) && (s !== 'done' || canCloseTask(me, { ...t, createdBy: t.createdBy || me.id })) && !submitBlock(state.tasks, draft, s) && !stepBlock(state, initial, s)),
  )
  // chọn trạng thái rồi mới gỡ kết quả, minh chứng
  const statusBlock = !allowedStatus.includes(t.status) && (blocked || reportBlock(draft.report))
  const step = initial.status === 'review' ? taskStep(state, initial) : null
  const pass = canPassTask(state, me, initial)
  const pickingHead = canManageAll(me) && !t.parentId
  const progress = kids.length ? taskProgress(live) : stepProgress(t)
  const counted = countedSteps(t)
  const option = (p) => (
    <option key={p.id} value={p.id}>
      {p.name} · {state.units.find((u) => u.id === p.unitId)?.name}
      {p.leadId && `, tổ của ${personName(state, p.leadId)}`}
    </option>
  )

  const open = initial.status === 'todo' || initial.status === 'doing'
  const working = !isNew && editable && open
  const report = normReport(t.report)
  const setReport = (fn) => setT((x) => ({ ...x, report: fn(normReport(x.report)) }))
  const ready = kids.length > 0 || canSubmitReport(cleanReport(report))
  // bước đang gõ dở ở ô "Thêm bước" cũng tính, bấm Lưu mà chưa nhấn Enter vẫn được ghi
  const withTyped = () => (newItem.trim() ? [...t.checklist, { id: uid('c'), text: newItem.trim(), done: false }] : t.checklist)
  const dirty = !!newItem.trim() || JSON.stringify({ ...t, checklist: t.checklist.filter((c) => c.text.trim()) }) !== start
  const [leaving, setLeaving] = useState(null)
  // to: việc cấp trên hoặc việc con mở tiếp sau khi đóng
  const discard = (to) => {
    files.discarded()
    onClose()
    if (to) go(`/tasks?open=${to}`)
  }
  const leave = (to) => (dirty || comment.trim() ? setLeaving({ to }) : discard(to))
  const close = () => leave()

  const save = async (submit) => {
    const taken = std && form ? t.criteria.filter(lockOf) : []
    if (taken.length) return say(`Tiêu chí ${taken.join(', ')} vừa được phân hoặc duyệt. Hãy bỏ chọn rồi lưu lại.`)
    const left = submit && !kids.length ? counted.filter((c) => !c.done).length : 0
    if (left && !(await ask('Nộp nghiệm thu', `Còn ${left} nhiệm vụ cụ thể chưa đánh dấu xong. Vẫn nộp nghiệm thu?`))) return
    if (!(await refresh())) return
    const live = getSnapshot().state.tasks.find((x) => x.id === initial.id) // có thể vừa thêm trao đổi trong lúc hỏi
    const assignee = state.people.find((p) => p.id === t.assigneeId)
    const out = { ...t, checklist: withTyped().filter((c) => c.text.trim()), comments: live?.comments || t.comments, history: live?.history || t.history, unitId: t.unitId || assignee?.unitId, progress: base.progress }
    if (!isNew) {
      const rep = cleanReport(report)
      if (hasReport(rep) || t.report) out.report = rep
      if (submit) out.status = 'review'
      else if (out.status === 'todo' && (progress > 0 || hasReport(rep))) out.status = 'doing'
    }
    if (out.status === 'done' && !out.doneAt) out.doneAt = new Date().toISOString()
    const block = saveBlock('tasks', out, base)
    if (block) return say(block)
    if (!isNew) files.saved(out.report)
    api.saveTask(out, base)
    send() // trao đổi gõ dở chưa bấm Gửi cũng được ghi
    onClose()
  }

  const toggleCrit = (no) => set('criteria', t.criteria.includes(no) ? t.criteria.filter((x) => x !== no) : [...t.criteria, no].sort((a, b) => a - b))
  const liveComments = live?.comments || []
  const canWork = isNew || working
  const given = givenSteps(t)
  const own = t.checklist.filter((c) => !given.includes(c) && c.text.trim())
  // người giao (không phải người làm) ghi và sửa nhiệm vụ cụ thể
  const manage = canWork && owner && t.assigneeId !== me.id
  // giao cho người khác thì phải có nhiệm vụ cụ thể để tính tiến độ; việc cũ chưa ghi chỉ bị chặn khi sửa thông tin giao việc
  const needSteps = manage && !kids.length && !counted.length && (form || givenSteps(initial).length > 0)
  // việc chưa có hạn cũng vậy: người làm không sửa được hạn nên không chặn họ lưu, nộp
  const invalid = (!form && report.proofs.some(badLink) && BAD_LINK) || need(!t.title.trim() && 'tên công việc', !t.assigneeId && 'người thực hiện', form && !t.due && 'hạn hoàn thành', needSteps && 'nhiệm vụ cụ thể') || (form && ((t.start && t.start > t.due && 'Ngày bắt đầu phải trước hoặc đúng hạn hoàn thành') || ((isNew || t.due !== initial.due) && fixLimitBlock(state, t)) || statusBlock))
  const why = busy ? 'Đang tải tệp lên…' : invalid || (form ? !isNew && !dirty && 'Chưa có thay đổi để lưu' : blocked || (!ready && NEED_REPORT))
  const toggleStep = (c) => setT((x) => ({ ...x, checklist: x.checklist.map((y) => (y.id === c.id ? { ...y, done: !y.done } : y)) }))
  const addStep = () => {
    if (!newItem.trim()) return
    set('checklist', withTyped())
    setNewItem('')
  }
  const send = () => {
    if (!comment.trim()) return
    api.commentTask(initial.id, comment.trim())
    setComment('')
  }

  return (
    <Modal
      wide
      title={isNew ? 'Giao công việc mới' : 'Chi tiết công việc'}
      onClose={close}
      dirty={dirty || !!comment.trim()}
      footer={
        <>
          {!isNew && canCloseTask(me, initial) && !ordered && (
            <button
              className="btn danger ghost"
              onClick={async () => {
                if (await ask('Xóa công việc', kids.length ? `Xóa nhiệm vụ này và ${descendantsOf(state.tasks, initial.id).length} việc đã phân công?` : 'Xóa công việc này?', { danger: true })) {
                  deleteFiles([initial, ...descendantsOf(state.tasks, initial.id)].flatMap((x) => fileIdsOf(x.report))).catch(() => {})
                  files.discarded()
                  api.deleteTask(initial.id)
                  onClose()
                }
              }}
            >
              <Trash2 size={15} /> Xóa
            </button>
          )}
          <Why>{(form || working) && why}</Why>
          <button className="btn" onClick={close}>
            Đóng
          </button>
          {(form || working) && (
            <button className={`btn ${working && !form ? '' : 'primary'}`} disabled={!!invalid || busy || (!isNew && !dirty)} onClick={() => save()}>
              {isNew ? 'Giao việc' : form ? 'Lưu thay đổi' : t.assigneeId === me.id ? 'Lưu nháp' : 'Lưu'}
            </button>
          )}
          {working && !form && (
            <button className="btn primary" disabled={!!why} onClick={() => save(true)}>
              <Send size={14} /> Nộp nghiệm thu
            </button>
          )}
          {!form && initial.status === 'review' && (pass || canCloseTask(me, initial)) && (
            <>
              <button className="btn" onClick={() => setRet(true)}>
                <Undo2 size={14} /> Trả lại
              </button>
              {canStandInTask(state, me, initial) && (
                <button className="btn" onClick={() => standIn(step, () => (api.passTask(initial.id), onClose()))}>
                  <Check size={14} /> Duyệt thay
                </button>
              )}
              {(pass || !step) && (
                <button
                  className="btn primary"
                  onClick={() => {
                    if (pass) api.passTask(initial.id)
                    else api.setTaskStatus(initial.id, 'done')
                    send()
                    onClose()
                  }}
                >
                  <Check size={14} /> {pass ? 'Duyệt' : 'Nghiệm thu'}
                </button>
              )}
            </>
          )}
          {!form && canConfirmEffect(state.tasks, me, initial) && (
            <button className="btn primary" onClick={() => setEffect(true)}>
              <Check size={14} /> Xác nhận hiệu quả
            </button>
          )}
        </>
      }
    >
      {t.supportId &&
        (() => {
          const q = state.support?.find((x) => x.id === t.supportId)
          return q ? (
            <div className="callout small resp-quote">
              Việc này từ <b>yêu cầu hỗ trợ</b> của {state.units.find((u) => u.id === q.fromUnit)?.name || q.fromUnit}: {q.content}. Nghiệm thu việc này thì yêu cầu hỗ trợ cũng hoàn thành, và ngược lại.
            </div>
          ) : null
        })()}
      {t.parentId && (
        <div className="callout small resp-quote">
          Thuộc nhiệm vụ <b>{!parent ? 'đã xóa' : canEditTask(me, parent) ? <a href={`#/tasks?open=${parent.id}`} onClick={(e) => (e.preventDefault(), leave(parent.id))}>{parent.title}</a> : parent.title}</b>
          {initial.trackerId && ` · ${personName(state, initial.trackerId)} theo dõi tiến độ`}
        </div>
      )}
      {!form && (
        <div className="goal">
          <div className="row-between goal-head">
            <div className="goal-text">{t.title}</div>
            {owner && (
              <button type="button" className="btn sm" onClick={() => setForm(true)}>
                <Pencil size={13} /> Sửa thông tin giao việc
              </button>
            )}
          </div>
          <div className="mw-meta">
            <StatusBadge status={initial.status} overdue={isOverdue(initial)} />
            <span>
              Hạn <b>{fmtDate(t.due) || 'chưa có'}</b>
            </span>
            {t.priority === 'high' && <span className="badge r-cao">Ưu tiên cao</span>}
            <span title={`Giao lúc ${fmtDateTime(initial.createdAt)}`}>
              {personName(state, initial.createdBy)} giao cho {personName(state, t.assigneeId)}, {unitName(state, t.unitId)}
            </span>
            {t.collaborators?.length > 0 && <span>Phối hợp: {t.collaborators.map((id) => personName(state, id)).join(', ')}</span>}
          </div>
          {t.description && (
            <div>
              <span className="field-label">Mục tiêu, kết quả cần đạt</span>
              <div className="rp-text">{t.description}</div>
            </div>
          )}
          {std && (
            <div>
              <span className="field-label">{t.criteria?.length ? `Mục tiêu được giao, tiêu chuẩn ${std.code}` : `Tiêu chuẩn ${std.code}`}</span>
              {!t.criteria?.length && <div>{std.title}</div>}
              {pickedCrits}
            </div>
          )}
        </div>
      )}
      {(initial.history || []).filter((h) => h.instead).map((h) => (
        <div key={h.at} className="muted small">
          {personName(state, h.by)} duyệt thay ở bước "{h.name}", {fmtDateTime(h.at)}
        </div>
      ))}
      <StepNote step={step} />
      {initial.returned && (
        <div className="cb-alert">
          <Undo2 size={13} /> <b>Cần làm thêm:</b> {initial.returned.text}{' '}
          <span className="muted">
            {personName(state, initial.returned.by)}, {fmtDate(initial.returned.at)}
          </span>
        </div>
      )}
      {showFlow && (
        <div className="flow-section">
          <h3>{isLeadTask(state, live) ? 'Chia việc trong tổ' : 'Phân công trong khoa'}</h3>
          <FlowPanel task={live} inModal onOpen={(x) => leave(x.id)} />
        </div>
      )}
      {form && (
      <fieldset disabled={!editable} className="form-grid">
        <fieldset disabled={!owner} className="contents">
        <Field label="Tên công việc *" full>
          <input value={t.title} onChange={(e) => set('title', e.target.value)} placeholder="VD: Ban hành quy trình bàn giao người bệnh" autoFocus={isNew} />
        </Field>
        {!picking && (
          <div className="field full">
            <span className="field-label row-between">
              <span>Tiêu chí được giao, tiêu chuẩn {std.code}</span>
              <button type="button" className="link-btn" onClick={() => setPicking(true)}>
                Đổi tiêu chí
              </button>
            </span>
            {pickedCrits}
          </div>
        )}
        {picking && <Field label="Tiêu chuẩn liên quan" full>
          <Select
            value={t.standardCode}
            onChange={(e) => {
              const code = e.target.value
              setT((x) => ({ ...x, standardCode: code, criteria: [], unitId: x.unitId || (code ? assignmentOf(state, code).lead : '') }))
            }}
          >
            <option value="">— Không gắn tiêu chuẩn —</option>
            <Options items={STANDARDS.filter((s) => s.code === t.standardCode || critsOf(s, state.overrides, state.activeRoundId).length).map((s) => [s.code, `${s.code} – ${s.title}`])} />
          </Select>
        </Field>}
        {picking && std && (
          <div className="field full">
            <span className="field-label row-between">
              <span>
                Tiêu chí liên quan · đã chọn {t.criteria.length}/{crits.length}
              </span>
              {t.criteria.length > 0 && (
                <button type="button" className="link-btn" onClick={() => set('criteria', [])}>
                  Bỏ chọn tất cả
                </button>
              )}
            </span>
            <div className="crit-tools">
              <input value={critQ} onChange={(e) => setCritQ(e.target.value)} placeholder="Lọc theo nội dung hoặc số tiêu chí…" />
              <label className="crit-only">
                <input type="checkbox" checked={onlyPicked} onChange={(e) => setOnlyPicked(e.target.checked)} /> Chỉ hiện đã chọn
              </label>
              <label className="crit-only">
                <input type="checkbox" checked={onlyFail} onChange={(e) => setOnlyFail(e.target.checked)} /> Chỉ tiêu chí Không đạt
              </label>
            </div>
            <div className="crit-levels">
              {[1, 2, 3].map((l) => {
                const list = crits.filter((c) => c.level === l)
                if (!list.length) return null
                const picked = list.filter((c) => t.criteria.includes(c.no)).length
                const locks = Object.fromEntries(list.map((c) => [c.no, lockOf(c.no)]))
                const free = list.filter((c) => !locks[c.no])
                const all = free.every((c) => t.criteria.includes(c.no))
                const qq = fold(critQ.trim())
                const shown = list.filter(
                  (c) =>
                    (!onlyPicked || t.criteria.includes(c.no)) &&
                    (!onlyFail || assess[critKey(std.code, c.no)]?.result === 'khongdat') &&
                    (!qq || String(c.no) === qq || fold(c.text).includes(qq)),
                )
                return (
                  <div key={l} className={`crit-level lv${l}`}>
                    <div className="crit-level-head">
                      <span className={`lv-pill lv${l}`}>Mức {l}</span>
                      <span className="muted small grow">{LEVEL_SHORT[l]}</span>
                      <span className="small muted">
                        đã chọn {picked}/{list.length}
                      </span>
                      {free.length > 0 && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            const nos = free.map((c) => c.no)
                            const rest = t.criteria.filter((x) => !nos.includes(x))
                            set('criteria', all ? rest : [...rest, ...nos].sort((a, b) => a - b))
                          }}
                        >
                          {all ? 'Bỏ chọn mức' : 'Chọn cả mức'}
                        </button>
                      )}
                    </div>
                    {shown.length === 0 && <div className="muted small">Không có tiêu chí phù hợp bộ lọc.</div>}
                    {shown.map((c, i) => {
                      const on = t.criteria.includes(c.no)
                      const lock = locks[c.no]
                      const res = assess[critKey(std.code, c.no)]?.result
                      return (
                        <div key={c.no}>
                          {c.section && c.section !== shown[i - 1]?.section && <div className="crit-opt-section">{c.section}</div>}
                          <label className={`crit-opt ${on ? 'on' : ''} ${lock ? 'locked' : ''}`} title={c.text}>
                            <input type="checkbox" checked={on} disabled={!!lock && !on} onChange={() => toggleCrit(c.no)} />
                            <span className="crit-opt-no">{c.no}</span>
                            <span className="crit-opt-text">{c.text}</span>
                            {lock && (
                              <span className="muted small">
                                {lock.label}
                                {lock.assigneeId && `: ${personName(state, lock.assigneeId)}`}
                              </span>
                            )}
                            {res && <ResultBadge result={res} compact />}
                          </label>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <Field label="Người thực hiện *" hint={kids.length ? 'Đã chia việc cho người khác nên không đổi người nhận nhiệm vụ' : isNew && pickingHead ? 'Giao cho trưởng khoa để trưởng khoa phân công tiếp cho tổ trưởng, nhân viên' : ''}>
          <Select
            value={t.assigneeId}
            disabled={kids.length > 0}
            onChange={(e) => {
              const p = state.people.find((x) => x.id === e.target.value)
              setT((x) => ({ ...x, assigneeId: e.target.value, unitId: p?.unitId || x.unitId, collaborators: x.collaborators.filter((id) => id !== e.target.value) }))
            }}
          >
            <option value="">— Chọn người —</option>
            {pickingHead ? (
              <>
                <optgroup label="Trưởng khoa, phòng">{assignable.filter((p) => HEAD_ROLES.includes(p.role)).map(option)}</optgroup>
                <optgroup label="Người khác">{assignable.filter((p) => !HEAD_ROLES.includes(p.role)).map(option)}</optgroup>
              </>
            ) : (
              assignable.map(option)
            )}
          </Select>
        </Field>
        <PeoplePicker
          label={`Phối hợp${t.collaborators.length ? ` (${t.collaborators.length})` : ''}`}
          people={coopPeople}
          units={state.units}
          value={t.collaborators}
          exclude={[t.assigneeId]}
          onChange={(ids) => set('collaborators', ids)}
          placeholder={coopPeople.length ? '+ Chọn người phối hợp' : 'Chưa có nhân viên khoa phối hợp'}
          disabled={!owner || !coopPeople.length}
        />
        <Field label="Bắt đầu">
          <DateInput value={t.start || ''} onChange={(e) => set('start', e.target.value)} />
        </Field>
        <Field label="Hạn hoàn thành *" hint={ordered ? `Chỉ ${personName(state, initial.createdBy)} (người giao) đổi được hạn` : pastDue(t)}>
          <DateInput value={t.due || ''} disabled={ordered} onChange={(e) => set('due', e.target.value)} />
        </Field>
        <Field label="Độ ưu tiên">
          <Select value={t.priority} onChange={(e) => set('priority', e.target.value)}>
            <Options items={Object.entries(TASK_PRIORITY).map(([k, v]) => [k, v.label])} />
          </Select>
        </Field>
        </fieldset>
        <Field label="Trạng thái" hint={blocked || (!isNew && !allowedStatus.includes('review') && reportBlock(draft.report)) || (!allowedStatus.includes('done') ? 'Người giao việc / trưởng đơn vị nghiệm thu "Hoàn thành"' : '')}>
          <Select value={t.status} onChange={(e) => set('status', e.target.value)}>
            <Options items={Object.keys(TASK_STATUS).filter((k) => k === t.status || allowedStatus.includes(k)).map((k) => [k, TASK_STATUS[k].label])} />
          </Select>
        </Field>
        <Field label="Mục tiêu, kết quả cần đạt" full>
          <textarea rows={3} value={t.description} disabled={!owner} onChange={(e) => set('description', e.target.value)} placeholder="Sản phẩm cần có, tiêu chí nghiệm thu, tài liệu tham khảo…" />
        </Field>
      </fieldset>
      )}
      <fieldset disabled={!canWork} className="goal-sec steps">
        {!isNew && (
          <div>
            <div className="pg">
              <span className="field-label">Tiến độ</span>
              <Progress value={progress / 100} tone={progress === 100 ? 'good' : 'blue'} />
              <b>{progress}%</b>
            </div>
            {(kids.length > 0 || counted.length > 0) && (
              <div className="muted small">
                {kids.length > 0 ? 'Tính theo các việc đã phân công.' : `Tính theo nhiệm vụ cụ thể: xong ${counted.filter((c) => c.done).length}/${counted.length}.`}
              </div>
            )}
          </div>
        )}
        {(manage || given.length > 0 || (canWork && (initial.createdBy || me.id) !== t.assigneeId)) && (
          <div>
            <div className="row-between">
              <span className="field-label">
                Nhiệm vụ cụ thể{manage && !kids.length && ' *'} {given.length > 0 && !(manage && editSteps) && <span className="rp-count">{given.filter((c) => c.done).length}/{given.length}</span>}
              </span>
              {manage && !editSteps && (
                <button type="button" className="link-btn small" onClick={() => {
                  setEditSteps(true)
                  if (!given.length) set('checklist', [newStep(me.id), ...own])
                }}>
                  {given.length ? 'Sửa nhiệm vụ' : 'Thêm nhiệm vụ'}
                </button>
              )}
            </div>
            {manage && editSteps ? (
              <StepEditor items={given} by={me.id} onChange={(list) => set('checklist', [...list, ...own])} />
            ) : given.length > 0 ? (
              <StepList items={given} onToggle={toggleStep} />
            ) : (
              <div className="muted small">{manage ? 'Chưa ghi nhiệm vụ cụ thể cho người thực hiện.' : 'Người giao chưa ghi nhiệm vụ cụ thể.'}{!kids.length && open && ' Tiến độ giữ 0% đến khi nộp nghiệm thu.'}</div>
            )}
          </div>
        )}
        {(own.length > 0 || (canWork && !manage)) && (
          <div>
            <span className="field-label">
              Các bước tự thêm {own.length > 0 && <span className="rp-count">{own.filter((c) => c.done).length}/{own.length}</span>}
            </span>
            <StepList items={own} onToggle={toggleStep} onRemove={canWork ? (c) => set('checklist', t.checklist.filter((x) => x.id !== c.id)) : undefined} />
            {canWork && (
              <div className="step step-add">
                <Plus size={16} />
                <input
                  value={newItem}
                  aria-label="Thêm bước thực hiện"
                  onChange={(e) => setNewItem(e.target.value)}
                  placeholder="Thêm bước, nhấn Enter"
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                    e.preventDefault()
                    addStep()
                  }}
                />
                {newItem.trim() && (
                  <button type="button" className="link-btn" onClick={addStep}>
                    Thêm
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>
      {t.capa ? (
        <section className="goal-sec">
          <h3>Nguyên nhân và hiệu quả cải tiến</h3>
          {!canWork && !CAPA.some(([k]) => t.capa[k]?.trim()) && <p className="muted small">Chưa ghi nguyên nhân, chỉ số đo.</p>}
          <fieldset disabled={!canWork} className="form-grid">
            {CAPA.filter(([k]) => canWork || t.capa[k]?.trim()).map(([k, label, placeholder]) => (
              <Field key={k} label={label}>
                <textarea rows={2} value={t.capa[k] || ''} placeholder={placeholder} onChange={(e) => set('capa', { ...t.capa, [k]: e.target.value })} />
              </Field>
            ))}
          </fieldset>
          {live?.capa?.effects?.map((e) => (
            <div key={e.id} className="small">
              <b className={e.ok ? 'tone-text-good' : 'tone-text-critical'}>{e.ok ? 'Có hiệu quả' : 'Chưa hiệu quả'}</b>: {e.value}. {e.note}{' '}
              <span className="muted">
                {personName(state, e.by)}, {fmtDate(e.at)}
              </span>
            </div>
          ))}
        </section>
      ) : (
        canWork && t.criteria.length > 0 && (
          <button type="button" className="link-btn small" onClick={() => set('capa', { cause: '', immediate: '', indicator: '', target: '' })}>
            + Phân tích nguyên nhân, đo hiệu quả cải tiến
          </button>
        )
      )}
      {!isNew && (
        <section className="goal-sec">
          <h3>Kết quả và minh chứng</h3>
          {working ? <ReportForm value={report} onChange={setReport} code={t.standardCode} files={files} onBusy={setBusy} /> : <ReportView value={report} />}
        </section>
      )}

      {!isNew && (
        <div className="goal-sec chat">
          <h3>Trao đổi</h3>
          {liveComments.map((c) => (
            <div key={c.id} className="comment">
              <Avatar name={personName(state, c.by)} size={24} />
              <div>
                <div className="small">
                  <b>{personName(state, c.by)}</b> <span className="muted">{fmtDateTime(c.at)}</span>
                </div>
                <div>{c.text}</div>
              </div>
            </div>
          ))}
          <div className="chat-box">
            <input
              value={comment}
              aria-label="Nội dung trao đổi"
              onChange={(e) => setComment(e.target.value)}
              placeholder="Viết trao đổi về việc này…"
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
            />
            <button type="button" aria-label="Gửi" title="Gửi" disabled={!comment.trim()} onClick={send}>
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
      {ret && (
        <TaskActionModal
          mode="return"
          task={initial}
          onClose={(saved) => {
            setRet(false)
            if (saved === true) onClose()
          }}
        />
      )}
      {effect && (
        <EffectModal
          task={initial}
          onClose={(saved) => {
            setEffect(false)
            if (saved) onClose()
          }}
        />
      )}
      {leaving && <DiscardModal onDiscard={() => discard(leaving.to)} onClose={() => setLeaving(null)} />}
    </Modal>
  )
}
