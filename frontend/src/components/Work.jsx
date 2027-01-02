// Thao tác tiến độ mục tiêu trong khoa (bắt đầu → nộp → khoa duyệt) và yêu cầu hỗ trợ giữa các khoa
import { useEffect, useRef, useState } from 'react'
import { Play, Send, Check, Undo2, AlertOctagon, CalendarClock, HandHelping, X, MoreHorizontal, UserCheck, Plus, Split } from 'lucide-react'
import {
  useStore,
  useMe,
  unitName,
  personName,
  canWorkCrit,
  canApproveCrit,
  canApproveWork,
  canPassWork,
  canStandInWork,
  workStep,
  isUnitHead,
  canRequestSupport,
  canHandleSupport,
  canFinishSupport,
  canCancelSupport,
  canManageAll,
  canManageScope,
  DIRECT_NOTE,
} from '../store'
import { StepEditor, StepNote, newStep, standIn } from './Steps'
import { STD_BY_CODE, critKey } from '../data/catalog'
import { WORK, SUPPORT, assignBlock, gradesWork, workDue, workDone, workStatus } from '../lib/work'
import { targetOf } from '../lib/dossier'
import { needsAck, scopeLabel } from '../lib/resp'
import { visibleCrits } from '../lib/view'
import { allCrits, critOf, fmtDate, fmtDateTime, daysLeft, isScoring, todayISO } from '../lib/rules'
import { ask, Modal, DateInput, Field, Avatar, go, Options, ModalFoot, Select, need, pastDue } from './ui'
import CritModal from './CritModal'
import { ReqNote } from './AckControl'

export function WorkBadge({ status, overdue }) {
  const s = WORK[status] || WORK.ready
  return (
    <span className={`badge ${overdue ? 's-overdue' : s.cls}`} title={overdue ? 'Quá hạn' : undefined}>
      {s.label}
      {overdue && ' · quá hạn'}
    </span>
  )
}

export function SupportBadge({ status }) {
  const s = SUPPORT[status] || SUPPORT.sent
  return <span className={`badge ${s.cls}`}>{s.label}</span>
}

export function DueText({ due, fromPlan, done }) {
  if (!due) return <span className="muted small">Chưa có hạn</span>
  const d = daysLeft(due)
  const tone = done ? 'muted' : d < 0 ? 'tone-text-critical' : d <= 14 ? 'tone-text-warning-ink' : 'muted'
  return (
    <span className={`small ${tone}`} title={fromPlan ? 'Hạn theo mốc ở Lộ trình hoặc hạn riêng của tiêu chuẩn' : 'Hạn khoa đặt'}>
      Hạn {fmtDate(due)}
      {fromPlan ? ' (kế hoạch)' : ''}
      {!done && d < 0 ? ` · trễ ${-d} ngày` : ''}
    </span>
  )
}

// Trưởng khoa tự làm thì nộp là chuyển thẳng Phòng QLCL
export const submitLabel = (me, c) => (isUnitHead(me, c) ? 'Nộp, chuyển QLCL' : 'Nộp chờ duyệt')

// Nút thao tác theo trạng thái và quyền. c: { code, no, status, focal, lead, w }
// compact: chỉ hiện nút chính, thao tác phụ nằm trong nút …
// onAssign: trưởng khoa phân việc của mục tiêu cho người trong khoa
export function WorkActions({ c, onModal, onAssign, size = 'sm', compact }) {
  const { state, api } = useStore()
  const me = useMe()
  const k = critKey(c.code, c.no)
  const lbl = `${c.code} · tiêu chí ${c.no}`
  const can = canWorkCrit(me, c)
  const active = ['ready', 'doing', 'returned', 'nofocal'].includes(c.status)
  const out = []
  const add = (cls, label, I, fn, title) => out.push({ cls, label, I, fn, title })
  const open = (mode) => () => onModal({ mode, c })
  if (can && c.status === 'ready' && c.focal) add('', 'Bắt đầu', Play, () => api.setWork(k, { status: 'doing' }, `Bắt đầu thực hiện ${lbl}`))
  if (can && ['ready', 'doing', 'returned'].includes(c.status) && c.focal) add('primary', compact ? 'Nộp' : submitLabel(me, c), Send, open('submit'), submitLabel(me, c))
  if (onAssign && canManageScope(me, c.lead) && active && !assignBlock(state, c.code, c.no)) add('', 'Phân việc', Split, onAssign, 'Phân việc cho tổ trưởng, nhân viên trong khoa')
  if (c.status === 'review' && canPassWork(state, me, c, c.w)) {
    add('primary', 'Duyệt', Check, () => api.passWork(k, lbl), `Duyệt ở bước "${workStep(state, c, c.w).name}"`)
    add('', 'Trả lại', Undo2, open('return'))
  }
  if (c.status === 'review' && canStandInWork(state, me, c, c.w)) {
    const step = workStep(state, c, c.w)
    add('ghost', 'Duyệt thay', Check, () => standIn(step, () => api.passWork(k, lbl)), `Duyệt thay bước "${step.name}"`)
  }
  if (canApproveWork(state, me, c, c.w) && c.status === 'review') {
    if (gradesWork(state, me, c.code, c.no)) add('primary', 'Chấm, duyệt', Check, () => go(`/standards/${c.code}?c=${c.no}`), 'Xem minh chứng và chấm; chấm xong là duyệt')
    else add('primary', 'Duyệt', Check, () => api.setWork(k, { status: 'approved' }, `Khoa duyệt bằng chứng ${lbl}`))
    add('', 'Trả lại', Undo2, open('return'))
  }
  if (canApproveCrit(me, c) && c.status === 'approved') add('ghost', 'Mở lại', Undo2, open('return'), 'Trả lại đầu mối để bổ sung')
  if (can && active && c.focal && !c.w?.blocker) add('ghost', 'Vướng mắc', AlertOctagon, open('blocker'), 'Báo vướng mắc lên trưởng khoa và QLCL')
  if (canApproveCrit(me, c) && active) add('ghost', 'Hạn', CalendarClock, open('due'), 'Đặt hạn hoàn thành')
  if (canRequestSupport(me, c) && active) add('ghost', 'Nhờ hỗ trợ', HandHelping, open('support'), 'Gửi yêu cầu hỗ trợ sang khoa khác')
  if (!out.length) return null
  const shown = !compact ? out : out[0].label === 'Bắt đầu' ? out.filter((b) => !b.cls) : out.filter((b) => b.cls !== 'ghost')
  const rest = out.filter((b) => !shown.includes(b))
  return (
    <span className="work-actions">
      {shown.map(({ cls, label, I, fn, title }) => (
        <button key={label} type="button" className={`btn ${size} ${cls}`} onClick={fn} title={title}>
          <I size={13} /> {label}
        </button>
      ))}
      {rest.length > 0 && <Menu items={rest.map((b) => [b.title || b.label, b.I, b.fn])} />}
    </span>
  )
}

// Thanh bối cảnh của 1 tiêu chí: ai chủ trì, ai đầu mối, hạn, đang ở bước nào và việc cần làm tiếp theo
const STEPS = ['Phân công', 'Thực hiện', 'Khoa chấm, duyệt', 'Thẩm định', 'Phê duyệt']
const STEP_OF = { nolead: 0, unacked: 0, nofocal: 0, ready: 1, doing: 1, returned: 1, review: 2, approved: 3, sent: 3, inflow: 3, passed: 4, final: 5 }

export function WorkSteps({ code, no, status, overdue }) {
  const { state } = useStore()
  // kỳ đang chấm mà tiêu chí chưa có kết quả (chưa chấm, hoặc đã bỏ chấm) thì bước chấm chưa xong, dù minh chứng đã duyệt
  const wait = status === 'approved' && isScoring(state.rounds.find((r) => r.id === state.activeRoundId)) && critOf(state.overrides, code, no).level <= targetOf(state) && !state.assessments[state.activeRoundId]?.[critKey(code, no)]?.result
  const cur = wait ? 2 : (STEP_OF[status] ?? 0)
  const warn = status === 'returned' || overdue
  return (
    <ol className="work-steps" aria-label="Các bước thực hiện">
      {STEPS.map((t, i) => (
        <li key={t} className={i < cur ? 'done' : i === cur ? `cur ${warn ? 'warn' : ''}` : ''} aria-current={i === cur ? 'step' : undefined}>
          <span className="step-dot">{i < cur ? <Check size={11} /> : i + 1}</span>
          <span className="step-t">{t}</span>
          {i === cur && (
            <span className="step-sub">
              {wait ? (
                'Chờ khoa chấm'
              ) : status === 'approved' ? (
                <a href={`#/standards/${code}?tab=dossier`} onClick={() => window.scrollTo(0, 0)}>
                  Chờ khoa gửi hồ sơ
                </a>
              ) : (
                WORK[status].label
              )}
              {overdue ? ' · quá hạn' : ''}
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}

// Nút nằm sát mép trái thì đẩy bảng thao tác sang phải cho khỏi khuất
const keepOnScreen = (el) => {
  const left = el?.getBoundingClientRect().left
  if (left < 8) el.style.right = `${left - 8}px`
}

function Menu({ items }) {
  const [open, setOpen] = useState(false)
  const ref = useRef()
  useEffect(() => {
    if (!open) return
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <span className="menu" ref={ref}>
      <button type="button" className="btn sm ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} title="Thao tác khác">
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <span className="menu-pop" role="menu" ref={keepOnScreen}>
          {items.map(([label, I, fn]) => (
            <button
              type="button"
              key={label}
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false)
                fn()
              }}
            >
              <I size={14} /> {label}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

export function CritBar({ code, cr, r, openTasks = 0, onResp, onTask }) {
  const { state, api } = useStore()
  const me = useMe()
  const [modal, setModal] = useState(null)
  const k = critKey(code, cr.no)
  const w = state.work?.[k] || {}
  const status = workStatus(state, code, cr.no, r, openTasks)
  const { due, fromPlan } = workDue(state, code, cr.no)
  const done = workDone(status)
  const overdue = !done && !!due && due < todayISO() && !!r.focal
  const c = { code, no: cr.no, status, focal: r.focal, lead: r.lead, support: r.support, w }
  const lbl = `${code} · tiêu chí ${cr.no}`
  const manage = canManageScope(me, r.lead)
  const can = canWorkCrit(me, c)
  const active = ['ready', 'doing', 'returned', 'nofocal'].includes(status)
  const last = w.history?.[w.history.length - 1]

  // Việc cần làm tiếp theo: tối đa 2 nút, nút đầu là nút chính
  const next = []
  if (r.lead && needsAck(r) && isUnitHead(me, r)) next.push(['Nhận phân công', Check, () => api.ackResp(r.ackKey, 'accepted'), `Khoa nhận chủ trì ${scopeLabel(r.ackKey)}`])
  else if (r.lead && !r.focal && manage) next.push(['Chỉ định đầu mối', UserCheck, onResp])
  if (r.focal && can && status === 'ready') next.push(['Bắt đầu', Play, () => api.setWork(k, { status: 'doing' }, `Bắt đầu thực hiện ${lbl}`)])
  const step = status === 'review' ? workStep(state, c, w) : null
  const pass = !!step && canPassWork(state, me, c, w)
  if (pass) next.push(['Duyệt', Check, () => api.passWork(k, lbl), `Duyệt ở bước "${step.name}"`])
  const instead = !!step && canStandInWork(state, me, c, w) // chỉ dùng khi người của bước vắng nên không làm nút chính
  if (instead) next.push(['Duyệt thay', Check, () => standIn(step, () => api.passWork(k, lbl)), `Duyệt thay bước "${step.name}"`])
  const approve = canApproveWork(state, me, c, w) && status === 'review'
  const grade = approve && gradesWork(state, me, code, cr.no) // chấm ở đầu dòng tiêu chí, chấm xong là duyệt
  if (approve && !grade) next.push(['Duyệt', Check, () => api.setWork(k, { status: 'approved' }, `Khoa duyệt bằng chứng ${lbl}`)])
  if (approve || pass) next.push(['Trả lại', Undo2, () => setModal({ mode: 'return', c })])

  const menu = []
  if (manage && active) menu.push(['Đặt hạn hoàn thành', CalendarClock, () => setModal({ mode: 'due', c })])
  if (canRequestSupport(me, c) && active) menu.push(['Nhờ khoa khác hỗ trợ', HandHelping, () => setModal({ mode: 'support', c })])
  if (can && active && r.focal && !w.blocker) menu.push(['Báo vướng mắc', AlertOctagon, () => setModal({ mode: 'blocker', c })])
  if (!assignBlock(state, code, cr.no)) menu.push(['Giao việc cho tiêu chí này', Plus, onTask])
  if (canApproveCrit(me, c) && status === 'approved') menu.push(['Mở lại cho đầu mối bổ sung', Undo2, () => setModal({ mode: 'return', c })])

  const sup = r.support.map((u) => unitName(state, u))
  return (
    <div className={`crit-bar ${overdue || status === 'returned' ? 'is-warn' : ''}`}>
      <div className="crit-bar-row">
        <span className="cb-f">
          <span className="cb-l">Chủ trì</span>
          <b>{r.lead ? unitName(state, r.lead) : <span className="tone-text-warning-ink">Chưa có</span>}</b>
          {r.leadFrom === 'crit' && <span className="scope-tag own">riêng</span>}
        </span>
        <span className="cb-f">
          <span className="cb-l">Đầu mối</span>
          {r.focal ? (
            <span className="row-gap">
              <Avatar name={personName(state, r.focal)} size={20} />
              <b>{personName(state, r.focal)}</b>
            </span>
          ) : (
            <span className="tone-text-warning-ink">Chưa chỉ định</span>
          )}
        </span>
        {sup.length > 0 && (
          <span className="cb-f" title={sup.join(', ')}>
            <span className="cb-l">Hỗ trợ</span>
            <span className="ellipsis cb-sup">
              {sup[0]}
              {sup.length > 1 && <span className="muted"> +{sup.length - 1}</span>}
            </span>
          </span>
        )}
        <span className="cb-f">
          <span className="cb-l">Hạn</span>
          <DueText due={due} fromPlan={fromPlan} done={done} />
        </span>
        <span className="grow" />
        <span className="work-actions">
          {next.map(([label, I, fn, title], i) => (
            <button key={label} type="button" className={`btn sm ${i === 0 && !grade && !instead ? 'primary' : ''}`} onClick={fn} title={title}>
              <I size={13} /> {label}
            </button>
          ))}
          <Menu items={menu} />
        </span>
      </div>
      <WorkSteps code={code} no={cr.no} status={status} overdue={overdue} />
      {grade && (
        <div className="callout small">
          {personName(state, w.submittedBy)} đã nộp minh chứng. Xem ở phần dưới rồi bấm <b>Đạt</b> hoặc <b>Không đạt</b> ở đầu dòng: chấm xong là duyệt. Chưa đủ thì bấm Trả lại.
        </div>
      )}
      <StepNote step={step} />
      <ReqNote req={r.req} />
      {w.direct && <div className="muted small">{DIRECT_NOTE}, không qua bước khoa duyệt.</div>}
      {['transfer', 'kept'].includes(r.ackStatus) && (
        <div className="cb-alert">
          <Undo2 size={13} /> <b>{r.ackStatus === 'kept' ? 'Phòng QLCL giữ nguyên phân công:' : 'Khoa đã trả lại, chờ Phòng QLCL xử lý:'}</b> {r.ack.note}
        </div>
      )}
      {status === 'returned' && w.note && (
        <div className="cb-alert">
          <Undo2 size={13} /> <b>Cần bổ sung:</b> {w.note} <span className="muted">— {personName(state, last?.by)}</span>
        </div>
      )}
      {w.blocker && (
        <div className="cb-alert">
          <AlertOctagon size={13} /> <b>Vướng mắc:</b> {w.blocker.text}{' '}
          <span className="muted">
            — {personName(state, w.blocker.by)}, {fmtDate(w.blocker.at)}
          </span>
          {(canApproveCrit(me, c) || w.blocker.by === me.id) && (
            <button type="button" className="link-btn" onClick={() => api.setWork(k, { blocker: null }, `Gỡ vướng mắc ${lbl}`)}>
              Đã gỡ
            </button>
          )}
        </div>
      )}
      {modal && <WorkModal {...modal} onClose={() => setModal(null)} />}
    </div>
  )
}

// Lịch sử thực hiện của 1 tiêu chí: các lần chuyển trạng thái, vướng mắc, cập nhật đánh giá
export function WorkLog({ code, no, a, prev = [] }) {
  const { state } = useStore()
  const w = state.work?.[critKey(code, no)] || {}
  const items = [
    ...(w.history || []).map((h) => ({
      at: h.at,
      by: h.by,
      text: h.name ? `${h.instead ? 'Đã duyệt thay' : 'Đã duyệt'} ở bước "${h.name}"` : h.status === 'verified' ? 'Đã thẩm định (cách làm cũ)' : WORK[h.status]?.label || h.status,
      note: h.note,
      tone: h.status === 'returned' ? 'warn' : h.status === 'approved' || h.name ? 'good' : '',
    })),
    ...(w.blocker ? [{ at: w.blocker.at, by: w.blocker.by, text: 'Báo vướng mắc', note: w.blocker.text, tone: 'warn' }] : []),
    ...(a?.updatedAt ? [{ at: a.updatedAt, by: a.updatedBy, text: 'Cập nhật đánh giá kỳ này', note: '' }] : []),
  ].sort((x, y) => y.at.localeCompare(x.at))
  return (
    <div className="timeline">
      {items.length === 0 && <div className="muted small">Chưa có hoạt động.</div>}
      {items.map((it, i) => (
        <div key={i} className={`tl-item ${it.tone}`}>
          <span className="tl-dot" />
          <span className="grow">
            <b>{it.text}</b>
            {it.note && <span> — {it.note}</span>}
            <div className="muted small">
              {personName(state, it.by)} · {fmtDateTime(it.at)}
            </div>
          </span>
        </div>
      ))}
      {prev.length > 0 && (
        <div className="muted small tl-prev">
          Kết quả các kỳ trước:{' '}
          {prev.map(({ r, a: pa }) => (
            <span key={r.id}>
              {r.name}: <b>{pa?.result ? { dat: 'Đạt', khongdat: 'Không đạt' }[pa.result] : 'chưa chấm'}</b>;{' '}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// Hộp thoại: nộp, trả lại, vướng mắc, đặt hạn, nhờ hỗ trợ. c có thể là 1 tiêu chí; keys cho thao tác hàng loạt (đặt hạn)
export function WorkModal({ mode, c, keys, onClose }) {
  const { state, api } = useStore()
  const k = c ? critKey(c.code, c.no) : null
  const lbl = c ? `${c.code} · tiêu chí ${c.no}` : `${keys.length} tiêu chí`
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [due, setDue] = useState(k ? state.work?.[k]?.due || '' : '')
  if (mode === 'support') return <SupportModal c={c} onClose={onClose} />
  // nộp, xem báo cáo: màn riêng của mục tiêu
  if (mode === 'submit') return <CritModal code={c.code} no={c.no} onClose={onClose} />
  const crit = c ? critOf(state.overrides, c.code, c.no) : null
  const titles = { return: 'Trả lại để bổ sung', blocker: 'Báo vướng mắc', due: 'Đặt hạn hoàn thành' }
  const why = need(mode === 'return' && !note.trim() && 'nội dung cần bổ sung', mode === 'blocker' && !text.trim() && 'vướng mắc')
  const save = () => {
    if (mode === 'return') api.setWork(k, { status: 'returned', note }, `Trả lại ${lbl}: ${note}`)
    if (mode === 'blocker') api.setWork(k, { blocker: { text, at: new Date().toISOString(), by: state.currentUserId } }, `Báo vướng mắc ${lbl}: ${text}`)
    if (mode === 'due') api.setWork(keys || k, { due: due || null }, `Đặt hạn ${due ? fmtDate(due) : '(theo kế hoạch)'} cho ${lbl}`)
    onClose(true)
  }
  return (
    <Modal
      title={`${titles[mode]} · ${lbl}`}
      onClose={() => onClose()}
      footer={
        <ModalFoot onClose={onClose} why={why} onClick={save}>
          {mode === 'return' ? 'Trả lại' : mode === 'blocker' ? 'Gửi' : 'Lưu'}
        </ModalFoot>
      }
    >
      {crit && <div className="callout small resp-quote">{crit.text}</div>}
      {mode === 'return' && (
        <Field label="Cần bổ sung gì">
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
      )}
      {mode === 'blocker' && (
        <Field label="Vướng mắc" hint="Trưởng khoa chủ trì và Phòng QLCL sẽ thấy trong mục Cần xử lý và Báo vượt cấp.">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="VD: cần Phòng Tài chính kế toán bố trí kinh phí mua kiosk" autoFocus />
        </Field>
      )}
      {mode === 'due' && (
        <Field label="Hạn hoàn thành" hint={pastDue({ due }) || 'Để trống để dùng hạn riêng của tiêu chuẩn, nếu không có thì theo mốc ở Lộ trình.'}>
          <DateInput value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      )}
    </Modal>
  )
}

// Gửi yêu cầu hỗ trợ. c: tiêu chí đang xem (code, no, lead, support…)
export function SupportModal({ c, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const std = STD_BY_CODE[c.code]
  const seen = visibleCrits(state, me).get(c.code)
  const sameLevel = allCrits(std, state.overrides).filter((x) => (x.no === c.no || seen?.has(x.no)) && x.level === critOf(state.overrides, c.code, c.no)?.level)
  const suggested = c.support || []
  const [f, setF] = useState({ toUnit: suggested[0] || '', nos: [c.no], content: '', due: '' })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const toggle = (no) => set('nos', f.nos.includes(no) ? f.nos.filter((x) => x !== no) : [...f.nos, no].sort((a, b) => a - b))
  const why = need(!f.toUnit && 'khoa được nhờ', !f.content.trim() && 'nội dung cần hỗ trợ', !f.nos.length && 'tiêu chí', !f.due && 'hạn')
  return (
    <Modal
      title={`Nhờ hỗ trợ · ${c.code}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={why}
          onClick={() => {
            api.sendSupport({ code: c.code, nos: f.nos, fromUnit: c.lead, toUnit: f.toUnit, content: f.content.trim(), due: f.due })
            onClose()
          }}
        >
          Gửi yêu cầu
        </ModalFoot>
      }
    >
      <Field label="Khoa được nhờ">
        <Select value={f.toUnit} onChange={(e) => set('toUnit', e.target.value)}>
          <option value="">— Chọn khoa —</option>
          {suggested.length > 0 && (
            <optgroup label="Khoa hỗ trợ theo phân công">
              <Options items={suggested.map((u) => [u, unitName(state, u)])} />
            </optgroup>
          )}
          <optgroup label="Khoa khác">
            <Options items={state.units.filter((u) => u.id !== c.lead && !suggested.includes(u.id))} />
          </optgroup>
        </Select>
      </Field>
      <Field label="Cần hỗ trợ việc gì">
        <textarea
          rows={3}
          value={f.content}
          onChange={(e) => set('content', e.target.value)}
          placeholder="VD: cung cấp số liệu thời gian chờ khám quý IV; lắp đặt kiosk tại sảnh khu khám bệnh"
        />
      </Field>
      <Field label="Hạn" hint={pastDue(f)}>
        <DateInput value={f.due} min={todayISO()} onChange={(e) => set('due', e.target.value)} />
      </Field>
      <div className="field">
        <span className="field-label">Cho tiêu chí ({f.nos.length})</span>
        <div className="support-crit-list">
          {sameLevel.map((x) => (
            <label key={x.no} className={`check-row ${f.nos.includes(x.no) ? 'on' : ''}`}>
              <input type="checkbox" checked={f.nos.includes(x.no)} onChange={() => toggle(x.no)} />
              <b>{x.no}.</b> <span>{x.text}</span>
            </label>
          ))}
        </div>
      </div>
    </Modal>
  )
}

// Một dòng yêu cầu hỗ trợ, kèm thao tác theo quyền
export function SupportRow({ q, compact, showStd }) {
  const { state } = useStore()
  const d = daysLeft(q.due)
  const open = q.status === 'sent' || q.status === 'accepted'
  return (
    <div className={`support-row ${compact ? 'compact' : ''}`}>
      <div className="grow">
        <div>
          {showStd && (
            <a href={`#/standards/${q.code}?c=${q.nos?.[0]}`}>
              <span className="code">{q.code}</span>{' '}
            </a>
          )}
          <b>{unitName(state, q.fromUnit)}</b> → <b>{unitName(state, q.toUnit)}</b>: {q.content}
        </div>
        <div className="muted small support-meta">
          <SupportBadge status={q.status} />
          <span>Tiêu chí {q.nos?.join(', ')}</span>
          <span className={open && d < 0 ? 'tone-text-critical' : ''}>
            Hạn {fmtDate(q.due)}
            {open && d < 0 ? ` · trễ ${-d} ngày` : ''}
          </span>
          {q.assigneeId && <span>Người làm: {personName(state, q.assigneeId)}</span>}
          {q.status === 'rejected' && <span className="tone-text-critical">Lý do: {q.reason}</span>}
          {q.status === 'done' && q.result && <span>Kết quả: {q.result}</span>}
          {q.arbitration && <span>QLCL: {q.arbitration}</span>}
        </div>
      </div>
      <SupportActions q={q} />
    </div>
  )
}

export function SupportActions({ q }) {
  const { api } = useStore()
  const me = useMe()
  const [act, setAct] = useState(null)
  const open = q.status === 'sent' || q.status === 'accepted'
  return (
    <span className="work-actions">
      {q.status === 'sent' && canHandleSupport(me, q) && (
        <>
          <button className="btn sm primary" onClick={() => setAct('accept')}>
            Nhận & cử người
          </button>
          {/* Phòng QLCL đã yêu cầu thực hiện thì không từ chối lại được */}
          {!q.arbitrated && (
            <button className="btn sm" onClick={() => setAct('reject')}>
              Từ chối
            </button>
          )}
        </>
      )}
      {q.status === 'accepted' && canFinishSupport(me, q) && (
        <button className="btn sm primary" onClick={() => setAct('done')}>
          <Check size={13} /> Đã xong
        </button>
      )}
      {q.status === 'rejected' && !q.arbitrated && canManageAll(me) && (
        <>
          <button className="btn sm" onClick={() => setAct('resend')}>
            Yêu cầu thực hiện
          </button>
          <button className="btn sm ghost" onClick={() => api.supportAction(q.id, 'close', { note: 'QLCL đồng ý từ chối' })}>
            Đồng ý từ chối
          </button>
        </>
      )}
      {open && canCancelSupport(me, q) && (
        <button className="icon-btn subtle" title="Hủy yêu cầu" aria-label="Hủy yêu cầu" onClick={async () => (await ask('Hủy yêu cầu', `Hủy yêu cầu hỗ trợ này?${q.status === 'accepted' ? ' Việc đã giao cho người làm cũng được đóng lại.' : ''}`, { no: 'Không', danger: true })) && api.supportAction(q.id, 'cancel')}>
          <X size={14} />
        </button>
      )}
      {act && <SupportActionModal q={q} action={act} onClose={() => setAct(null)} />}
    </span>
  )
}

function SupportActionModal({ q, action, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [checklist, setChecklist] = useState(() => [newStep(me.id, { text: q.content, due: q.due || '' })])
  const staff = state.people.filter((p) => p.unitId === q.toUnit)
  const [assigneeId, setAssignee] = useState(staff.find((p) => p.role === 'member')?.id || staff[0]?.id || '')
  const [createTask, setCreateTask] = useState(true)
  const [text, setText] = useState('')
  const titles = { accept: 'Nhận yêu cầu và cử người', reject: 'Từ chối yêu cầu', done: 'Hoàn thành hỗ trợ', resend: 'QLCL yêu cầu khoa thực hiện' }
  const steps = checklist.filter((c) => c.text.trim())
  const why =
    action === 'accept'
      ? need(!assigneeId && 'người thực hiện', createTask && !steps.length && 'nhiệm vụ cụ thể')
      : need(action !== 'done' && !text.trim() && (action === 'reject' ? 'lý do từ chối' : 'ý kiến QLCL'))
  const save = () => {
    if (action === 'accept') api.supportAction(q.id, 'accept', { assigneeId, createTask, checklist: steps })
    if (action === 'reject') api.supportAction(q.id, 'reject', { reason: text })
    if (action === 'done') api.supportAction(q.id, 'done', { result: text })
    if (action === 'resend') api.supportAction(q.id, 'resend', { note: text })
    onClose()
  }
  return (
    <Modal
      wide={action === 'accept'}
      title={titles[action]}
      onClose={onClose}
      footer={
        <ModalFoot onClose={onClose} why={why} onClick={save}>
          Xác nhận
        </ModalFoot>
      }
    >
      <div className="callout small resp-quote">
        <b>{unitName(state, q.fromUnit)}</b> nhờ: {q.content}{' '}
        <span className="muted">
          (tiêu chuẩn {q.code}, tiêu chí {q.nos?.join(', ')}, hạn {fmtDate(q.due)})
        </span>
      </div>
      {action === 'accept' && (
        <>
          <Field label="Người thực hiện" hint={staff.length <= 1 ? 'Khoa mới có 1 người trong hệ thống — thêm nhân viên ở mục Tài khoản.' : ''}>
            <Select value={assigneeId} onChange={(e) => setAssignee(e.target.value)}>
              <Options items={staff} />
            </Select>
          </Field>
          <label className="check-row">
            <input type="checkbox" checked={createTask} onChange={(e) => setCreateTask(e.target.checked)} /> Tạo công việc cho người này (xuất hiện ở Công việc và Việc của tôi)
          </label>
          {createTask && (
            <div className="field flow-gap">
              <span className="field-label">Nhiệm vụ cụ thể *</span>
              <StepEditor items={checklist} by={me.id} onChange={setChecklist} />
            </div>
          )}
        </>
      )}
      {action === 'reject' && (
        <Field label="Lý do từ chối" hint="QLCL sẽ phân xử nếu khoa nhờ không đồng ý.">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
      )}
      {action === 'done' && (
        <Field label="Kết quả hỗ trợ (không bắt buộc)">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="VD: đã gửi số liệu qua email ngày …; đã lắp 2 kiosk" />
        </Field>
      )}
      {action === 'resend' && (
        <Field label="Ý kiến QLCL" hint="Yêu cầu quay về trạng thái Đã gửi để khoa được nhờ nhận lại.">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
      )}
    </Modal>
  )
}
