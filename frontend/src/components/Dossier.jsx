import { useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { useStore, useMe, assignmentOf, DIRECT_NOTE, personName, unitName } from '../store'
import { STD_BY_CODE, critKey } from '../data/catalog'
import { DOSSIER, dossierActions, dossierBlock, dossierLabel, dossierOf, dossierStatus, failedOf, hasParts, isAppraised, isAuthor, isOwnUnit, isReturn, lastIssues, missingOf, needNote, passedSteps, reviewerOf, sendable, stepBlock, targetOf, undecidedBlock, voteState, waitingOn, withoutTask } from '../lib/dossier'
import { END, START, actorsOf, doersOf, flowOf, isActor, isDoer, isForward, isGo, linkOf, needText, orderOf, stepOf } from '../lib/flow'
import { METHODS, RESULTS, RISK, allCrits, critOf, critSource, critsOf, fmtDate, fmtDateTime, isScoring, riskOf } from '../lib/rules'
import { proofsOf } from '../lib/report'
import { isBlind } from '../lib/coop'
import { ProofList } from './Report'
import { gapTask } from './TaskModal'
import { fixDays } from '../lib/work'
import { Table } from './DataTable'
import { DateInput, Field, Modal, NoteModal, Progress, ResultBadge, RiskBadge, Options, ModalFoot, flip, Select, need, pastDue } from './ui'

export function DossierBadge({ code }) {
  const { state } = useStore()
  const s = DOSSIER[dossierStatus(state, code)]
  return <span className={`badge ${s.cls}`}>{dossierLabel(state, code)}</span>
}

// fix: quyết định của Ban Giám đốc với tiêu chí Không đạt; chưa quyết định thì không hiện
export const FixBadge = ({ fix }) => (fix == null ? null : <span className={`badge ${fix ? 's-doing' : 'b-kad'}`}>{fix ? 'Cần khắc phục' : 'Chưa khắc phục kỳ này'}</span>)

// Quyết định áp dụng / không áp dụng cả tiêu chuẩn theo dịch vụ thực tế (P02, P12)
export function ScopeModal({ code, onClose }) {
  const { state, api } = useStore()
  const a = assignmentOf(state, code)
  const assign = state.rounds.find((r) => r.id === state.activeRoundId)?.kind === 'assign'
  const [f, setF] = useState({ applicable: a.applicable, service: a.scope?.service || '', site: a.scope?.site || '', basis: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal
      title={`Phạm vi áp dụng tiêu chuẩn ${code}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!f.basis.trim() && 'căn cứ')}
          onClick={() => {
            api.setScope(code, { ...f, basis: f.basis.trim() })
            onClose()
          }}
        >
          Lưu quyết định
        </ModalFoot>
      }
    >
      <p className="small">{STD_BY_CODE[code].title}</p>
      <div className="form-grid">
        <Field label="Quyết định" full hint={`${assign ? 'Ghi cho đợt phân loại và mọi kỳ chưa chốt, trừ kỳ đã gửi hồ sơ tiêu chuẩn này.' : 'Chỉ có hiệu lực trong kỳ đang chọn.'} Tiêu chuẩn không áp dụng không tính vào xếp mức bệnh viện.`}>
          <Select value={f.applicable ? '1' : '0'} onChange={(e) => setF({ ...f, applicable: e.target.value === '1' })}>
            <option value="1">Áp dụng</option>
            <option value="0">Không áp dụng</option>
          </Select>
        </Field>
        <Field label="Dịch vụ thực tế">
          <input value={f.service} onChange={set('service')} placeholder="VD: có tiêm chủng dịch vụ" />
        </Field>
        <Field label="Cơ sở, khu vực">
          <input value={f.site} onChange={set('site')} placeholder="VD: cơ sở chính, cơ sở da liễu" />
        </Field>
        <Field label="Căn cứ *" full hint="Quyết định phân cấp chuyên môn, danh mục dịch vụ, biên bản Ban Chỉ đạo.">
          <textarea rows={3} value={f.basis} onChange={set('basis')} />
        </Field>
      </div>
    </Modal>
  )
}

const ACTION = {
  submit: { label: 'Gửi thẩm định', log: 'Gửi thẩm định', primary: true, note: 'Ghi chú gửi thẩm định viên' },
  send: { label: 'Gửi từng phần', log: 'Gửi trước một số tiêu chí của', primary: true },
  bounce: { label: 'Trả bổ sung', log: 'Trả bổ sung tiêu chí đã gửi trước của', note: 'Yêu cầu chung' },
  start: { label: 'Bắt đầu thẩm định', log: 'Bắt đầu thẩm định', primary: true },
  accept: { label: 'Đủ căn cứ, trình duyệt', log: 'Trình phê duyệt', primary: true, note: 'Nhận xét thẩm định' },
  approve: { label: 'Phê duyệt', log: 'Phê duyệt', primary: true, note: 'Căn cứ quyết định', required: true },
  return: { label: 'Trả bổ sung', log: 'Trả bổ sung', note: 'Yêu cầu chung' },
  reopen: { label: 'Mở lại hồ sơ', log: 'Mở lại', note: 'Căn cứ mở lại, nội dung cần sửa', required: true },
  assign: { label: 'Phân công thẩm định', log: 'Phân công thẩm định' },
  fix: { label: 'Quyết định khắc phục', log: 'Quyết định khắc phục', primary: true },
  vote: { label: 'Ghi ý kiến', log: 'Ghi ý kiến', primary: true, note: 'Ghi chú' },
}

// Nút bấm của một thao tác; kỳ có quy trình riêng thì chữ trên nút lấy từ mũi tên của sơ đồ
function actionOf(flow, k) {
  const link = linkOf(flow, k)
  if (!link) return ACTION[k]
  const back = link.to === START
  return { ...(k === 'submit' && ACTION.submit), label: link.label, log: link.label, primary: isForward(flow, link), note: back ? 'Yêu cầu chung' : 'Ý kiến', required: !!link.note }
}

// Các bước theo sơ đồ của kỳ. Bước đã qua trong lần gửi này ghi người xử lý và thời điểm
function FlowSteps({ flow, code }) {
  const { state } = useStore()
  const d = dossierOf(state, code)
  const cur = d?.step || (d?.status === 'approved' ? END : START)
  const sent = d?.history || []
  // đang xét duyệt thì chỉ tính lần gửi này; đã xong thì tính cả lần trước để thấy hồ sơ từng qua khắc phục
  const run = cur === END ? sent : sent.slice(Math.max(0, sent.findLastIndex((h) => h.version)))
  const passed = cur === END ? Object.fromEntries(run.map((h) => [h.from, h])) : passedSteps(run, cur)
  return (
    <ol className="work-steps dossier-steps flow-steps" aria-label="Các bước của hồ sơ">
      {orderOf(flow).map((s, i) => {
        const h = cur !== START && passed[s.id]
        const now = s.id === cur
        const done = now ? cur === END : !!h
        const skipped = cur === END && !now && !h
        return (
          <li key={s.id} className={done ? 'done' : now ? `cur ${d?.status === 'returned' ? 'warn' : ''}` : ''} aria-current={now ? 'step' : undefined}>
            <span className="step-dot">{done ? <Check size={13} /> : i + 1}</span>
            <span className="step-t">{s.name}</span>
            <span className="step-sub">
              {skipped ? 'Không qua bước này' : h && !now ? `${personName(state, h.by)}, ${fmtDateTime(h.at)}` : [...new Set([...doersOf(flow, s), ...actorsOf(flow, s)].map((a) => a.name))].join(', ')}
              {now && d?.reviewDue && `, hạn ${fmtDate(d.reviewDue)}`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const namesOf = (state, ids, max = 8) => ids.slice(0, max).map((id) => personName(state, id)).join(', ') + (ids.length > max ? ` và ${ids.length - max} người khác` : '')

// Vì sao Phòng QLCL, Ban Giám đốc đang xử lý thay ở bước này, hoặc null
function takeover(flow, v) {
  const byActor = actorsOf(flow, v.step).length > 0
  if (v.rescue) return `${byActor ? 'Không còn người duyệt nào xử lý được bước này (đã nghỉ, đổi vai trò hoặc đã tham gia làm hồ sơ)' : v.enough ? 'Đã đủ ý kiến nhưng quy trình hoặc nhân sự vừa thay đổi làm hồ sơ không tự chuyển bước' : 'Không còn đủ người ghi ý kiến cho bước này'} nên Phòng QLCL hoặc Ban Giám đốc xử lý thay và phải ghi ý kiến.`
  return !byActor && v.refused ? 'Có người không đồng ý nên hồ sơ dừng ở bước này. Phòng QLCL hoặc Ban Giám đốc đọc ý kiến rồi chọn bước tiếp theo.' : null
}

// Ý kiến đã ghi ở bước này và những người chưa ghi
function Votes({ v }) {
  const { state } = useStore()
  const left = v.pool.filter((id) => !v.votes.some((x) => x.id === id))
  return (
    <div className="dossier-group">
      <h4>
        Ý kiến <span className={`badge ${v.enough ? 'b-dat' : 'b-chua'}`}>{v.have}/{v.need}{v.step.need === 'each' && ' bên'}</span>
        <span className="muted small">Cần {needText(v.step)}</span>
      </h4>
      {v.votes.map((x) => (
        <div key={x.id} className="list-row">
          <span className={`badge ${x.ok ? 'b-dat' : 'b-khongdat'}`}>{x.ok ? 'Đồng ý' : 'Không đồng ý'}</span>
          <span className="grow">
            <b>{personName(state, x.id)}</b>
            {x.note && <div className="rp-text">{x.note}</div>}
          </span>
          <span className="muted small nowrap">{fmtDateTime(x.at)}</span>
        </div>
      ))}
      {left.length > 0 && <p className="muted small">Chưa ghi: {namesOf(state, left)}</p>}
    </div>
  )
}

// Bước hồ sơ đang đứng: hướng dẫn, đang chờ ai, việc phải kiểm, các ý kiến
function StepNow({ flow, code }) {
  const { state } = useStore()
  const v = voteState(state, code)
  if (!v) return null
  const { step } = v
  const wait = waitingOn(state, code)
  const why = takeover(flow, v)
  return (
    <>
      {step.guide && (
        <div className="callout small rp-text">
          <b>Hướng dẫn:</b> {step.guide}
        </div>
      )}
      {why && <div className="callout small warn-callout">{why}</div>}
      <p className="small">
        <b>Đang chờ:</b> {wait.length ? namesOf(state, wait) : 'chưa có ai xử lý được bước này'}
      </p>
      {step.checks?.length > 0 && (
        <div className="dossier-group">
          <h4>Việc phải kiểm</h4>
          <ul className="small">
            {step.checks.map((c) => (
              <li key={c.id}>{c.text}</li>
            ))}
          </ul>
        </div>
      )}
      {doersOf(flow, step).length > 0 && <Votes v={v} />}
    </>
  )
}

// Ghi ý kiến (action 'vote') hoặc chuyển bước theo mũi tên; đi tới thì phải đánh dấu đủ việc phải kiểm
function StepModal({ code, action, info, issues, onSave, onClose }) {
  const { state } = useStore()
  const me = useMe()
  const flow = flowOf(state)
  const live = voteState(state, code)
  const [opened] = useState(live)
  const moved = live?.step.id !== opened.step.id // người khác vừa làm hồ sơ chuyển bước: giữ phần đang nhập, không cho lưu
  const v = moved ? opened : live
  const mine = action === 'vote' && opened.votes.find((x) => x.id === me.id)
  const [ok, setOk] = useState(mine?.ok)
  const [note, setNote] = useState(mine?.note || '')
  const [done, setDone] = useState(() => new Set())
  const voting = action === 'vote'
  const checks = ((voting ? ok && !actorsOf(flow, v.step).length : isForward(flow, linkOf(flow, action))) && v.step.checks) || []
  const payload = { note: note.trim(), ...(voting && { ok }), ...(issues && { issues }), ...(checks.length && { checks: checks.map((c) => c.id).filter((id) => done.has(id)) }) }
  const required = voting ? ok === false : info.required || needNote(flow, linkOf(flow, action), v) || (issues && !issues.length)
  const why = takeover(flow, v)
  return (
    <Modal
      title={`${info.label}: ${code}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={moved ? 'Hồ sơ vừa chuyển sang bước khác' : dossierBlock(state, code, action, payload)}
          onClick={() => {
            onSave(payload)
            onClose()
          }}
        >
          {voting ? 'Lưu ý kiến' : info.label}
        </ModalFoot>
      }
    >
      {!voting && why && <div className="callout small warn-callout">{why}</div>}
      {!voting && doersOf(flow, v.step).length > 0 && <Votes v={v} />}
      {voting && (
        <div className="field">
          <span className="field-label">Ý kiến *</span>
          <div>
            <div className="seg-ctl" role="group" aria-label="Ý kiến">
              {[true, false].map((x) => (
                <button key={x} type="button" className={ok === x ? 'on' : ''} aria-pressed={ok === x} onClick={() => setOk(x)}>
                  {x ? 'Đồng ý' : 'Không đồng ý'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {checks.length > 0 && (
        <div className="field full">
          <span className="field-label">Việc phải kiểm *</span>
          {checks.map((c) => (
            <label key={c.id} className="check-row">
              <input type="checkbox" checked={done.has(c.id)} onChange={() => setDone(flip(c.id))} />
              <span>{c.text}</span>
            </label>
          ))}
        </div>
      )}
      <Field label={`${info.note}${required ? ' *' : ''}`} hint={issues?.length ? `Gửi kèm nội dung cần bổ sung ở ${issues.length} tiêu chí.` : ''}>
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus={!voting && !checks.length} />
      </Field>
    </Modal>
  )
}

// Ba bước của hồ sơ, mỗi bước ghi người làm và thời điểm
const STEP_OF = { submitted: 1, reviewing: 1, pending: 2, approved: 3, closed: 3 }
function DossierSteps({ code }) {
  const { state } = useStore()
  const d = dossierOf(state, code)
  const status = dossierStatus(state, code)
  const cur = STEP_OF[status] ?? 0
  const ok = cur === 3 && d.history.findLast((h) => h.status === 'approved')
  const steps = [
    ['Gửi hồ sơ', status === 'partial' ? `Đã gửi trước ${Object.keys(d.parts).length} tiêu chí` : d?.submittedBy ? `${personName(state, d.submittedBy)}, ${fmtDateTime(d.submittedAt)} (lần gửi ${d.version})` : 'Chưa gửi'],
    ['Thẩm định', `${d?.reviewerId && (cur > 1 || reviewerOf(state, d)) ? personName(state, d.reviewerId) : 'Chưa phân công'}${d?.reviewDue ? `, hạn ${fmtDate(d.reviewDue)}` : ''}`],
    ['Phê duyệt', ok ? `${personName(state, ok.by)}, ${fmtDateTime(ok.at)}` : 'Chưa phê duyệt'],
  ]
  return (
    <ol className="work-steps dossier-steps" aria-label="Các bước của hồ sơ">
      {steps.map(([t, sub], i) => (
        <li key={t} className={i < cur ? 'done' : i === cur ? `cur ${status === 'returned' ? 'warn' : ''}` : ''} aria-current={i === cur ? 'step' : undefined}>
          <span className="step-dot">{i < cur ? <Check size={13} /> : i + 1}</span>
          <span className="step-t">{t}</span>
          <span className="step-sub">{sub}</span>
        </li>
      ))}
    </ol>
  )
}

const CritLink = ({ code, no, children }) => (
  <a className="list-row" href={`#/standards/${code}?c=${no}`}>
    <span className="code dossier-code">
      {code}.{no}
    </span>
    <span className="grow">{children}</span>
    <ChevronRight size={16} className="muted" />
  </a>
)

// seen: số các tiêu chí người này được xem
export default function DossierPanel({ code, seen, issues, setIssues }) {
  const { state, api } = useStore()
  const me = useMe()
  const [ask, setAsk] = useState(null)
  const std = STD_BY_CODE[code]
  const d = dossierOf(state, code)
  const status = dossierStatus(state, code)
  const flow = flowOf(state)
  const step = stepOf(flow, d?.step)
  const info = (k) => (k === 'vote' && d?.votes?.[me.id] ? { ...ACTION.vote, label: 'Sửa ý kiến', primary: false } : k === 'fix' && !undecidedBlock(state, code) ? { ...ACTION.fix, label: 'Sửa quyết định khắc phục', primary: false } : actionOf(flow, k))
  const returns = (k) => isReturn(state, k)
  const all = dossierActions(state, me, code)
  // đủ cả hồ sơ thì gửi luôn một lần
  const actions = all.filter((k) => k !== 'send' || !all.includes('submit') || dossierBlock(state, code, 'submit'))
  const assess = state.assessments[state.activeRoundId] || {}
  const back = lastIssues(d)
  const missing = ['draft', 'doing', 'partial', 'returned'].includes(status) ? missingOf(state, code).filter((x) => seen.has(x.no)) : []
  const blind = missing.some((x) => isBlind(state, me, code, x.no, state.activeRoundId))
  const need = critsOf(std, state.overrides, state.activeRoundId).filter((c) => c.level <= targetOf(state) && seen.has(c.no)).length
  const reviewing = (status === 'reviewing' && actions.some(returns)) || actions.includes('bounce')
  const list = Object.entries(issues).flatMap(([no, reason]) => (reason.trim() ? [{ no: Number(no), reason: reason.trim() }] : []))

  const run = (action, payload = {}) => {
    api.dossierAct(code, action, payload, info(action).log)
    if (['return', 'bounce', 'accept'].includes(action) || isGo(action)) setIssues({})
  }
  const click = (action) => (info(action).note || ['assign', 'fix', 'send'].includes(action) ? setAsk(action) : run(action))
  const blockOf = (action) => {
    if (action === 'submit') return dossierBlock(state, code, 'submit')
    if (action === 'approve') return undecidedBlock(state, code)
    if (action === 'return' && status === 'submitted') return 'bấm Bắt đầu thẩm định trước, rồi ghi nội dung cần bổ sung ở từng tiêu chí'
    if (action === 'return' && status !== 'pending') return dossierBlock(state, code, 'return', { issues: list })
    if (action === 'bounce') return dossierBlock(state, code, 'bounce', { issues: list })
    if ((action === 'accept' || (isGo(action) && !returns(action))) && list.length) return `Đang ghi ${list.length} nội dung cần bổ sung, hãy trả về khoa hoặc xóa nhận xét`
    return isGo(action) ? stepBlock(state, code, action) : null
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h3>
            Hồ sơ tự đánh giá <DossierBadge code={code} />
          </h3>
          <div className="row-gap wrap">
            {actions.map((k) => (
              <button key={k} className={`btn ${info(k).primary ? 'primary' : ''}`} disabled={!!blockOf(k)} onClick={() => click(k)}>
                {info(k).label}
              </button>
            ))}
          </div>
        </div>
        {/* chờ quyết định khắc phục và ghi nội dung cần bổ sung đã có lời nhắc riêng bên dưới */}
        {actions.filter((k) => !['approve', 'bounce', ...(reviewing ? ['return'] : [])].includes(k) && blockOf(k)).map((k) => (
          <p key={k} className="muted small">
            Chưa bấm được <b>{info(k).label}</b>: {blockOf(k)}.
          </p>
        ))}
        {flow ? <FlowSteps flow={flow} code={code} /> : <DossierSteps code={code} />}
        {step && <StepNow flow={flow} code={code} />}
        {step && !step.self && isAuthor(state, me, code) && (isActor(state, me, flow, step, code) || isDoer(state, me, flow, step, code)) && <p className="muted small">Bạn đã chấm, duyệt minh chứng hoặc gửi hồ sơ này nên không xử lý bước này được. Người khác được giao bước này xử lý.</p>}
        {!flow && isAuthor(state, me, code) && ['submitted', 'reviewing', 'pending'].includes(status) && (
          <p className="muted small">Bạn đã làm, duyệt ở khoa hoặc gửi hồ sơ này nên không thẩm định, phê duyệt được. Người khác của Phòng QLCL thẩm định.</p>
        )}
        {['draft', 'doing', 'partial', 'returned'].includes(status) && !isScoring(state.rounds.find((r) => r.id === state.activeRoundId)) && (
          <div className="callout small warn-callout">Kỳ đang chọn không chấm điểm hoặc chưa mở nên chưa gửi được hồ sơ. Chọn kỳ tự đánh giá đang mở ở thanh trên cùng.</div>
        )}
        {isAppraised(d) && undecidedBlock(state, code) && <div className="callout small warn-callout">{undecidedBlock(state, code)}.</div>}
        {reviewing && <p className="muted small">Ghi nội dung cần bổ sung ở từng tiêu chí bên dưới rồi bấm {flow ? actions.filter(returns).map((k) => info(k).label).join(' hoặc ') : 'Trả bổ sung'}. {flow ? '' : status === 'partial' ? 'Đơn vị gửi đủ cả hồ sơ thì mới trình duyệt.' : 'Đủ căn cứ thì trình duyệt.'}</p>}
        {actions.includes('send') && <p className="muted small">Có {sendable(state, me, code).length} tiêu chí đã đủ kết quả và căn cứ, gửi thẩm định trước được mà không cần chờ cả tiêu chuẩn.</p>}
      </section>

      {back && (
        <section className="card">
          <h3>Nội dung cần bổ sung</h3>
          {back.note && <p className="rp-text">{back.note}</p>}
          <div className="list">
            {back.issues?.filter((x) => seen.has(x.no)).map((x) => (
              <CritLink key={x.no} code={code} no={x.no}>
                {x.reason}
              </CritLink>
            ))}
          </div>
        </section>
      )}

      {blind && (
        <section className="card">
          <h3>Kết quả của khoa chủ trì đang được giữ kín</h3>
          <p>
            Khoa bạn chấm độc lập tiêu chuẩn này. Chấm xong ở trang <a href="#/unit-check?tab=fill">Khoa tự đánh giá</a> rồi mới thấy kết quả của khoa chủ trì.
          </p>
        </section>
      )}
      {missing.length > 0 && !blind && (
        <section className="card">
          <div className="card-head">
            <h3>Còn {missing.length} tiêu chí chưa đủ để gửi</h3>
            <div className="dossier-ready">
              <Progress value={(need - missing.length) / need} tone="good" />
              <span className="small muted nowrap">
                Đã đủ {need - missing.length}/{need}
              </span>
            </div>
          </div>
          <div className="scroll-360">
            {[...new Set(missing.map((x) => x.text))].map((text) => {
              const group = missing.filter((x) => x.text === text)
              return (
                <div key={text} className="dossier-group">
                  <h4>
                    {text} <span className="badge b-chua">{group.length}</span>
                  </h4>
                  {group.map((x) => (
                    <CritLink key={x.no} code={code} no={x.no}>
                      <span className="clamp-2">{critOf(state.overrides, code, x.no).text}</span>
                    </CritLink>
                  ))}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {(hasParts(d) || (d && ['submitted', 'reviewing', 'pending', 'approved'].includes(status))) && (
        <section className="card tight">
          <Table
            className="stack"
            rows={allCrits(std, state.overrides).filter((c) => seen.has(c.no) && (status !== 'partial' || d.parts[c.no]))}
            rowKey={(c) => c.no}
            cols={[
              {
                head: 'Tiêu chí',
                cell: (c) => (
                  <>
                    <a href={`#/standards/${code}?c=${c.no}`}>
                      {code}.{c.no}
                    </a>{' '}
                    <span className="muted small">
                      M{c.level}, {critSource(c)}
                    </span>
                    <div className="small">{c.text}</div>
                  </>
                ),
              },
              {
                head: 'Kết quả',
                cell: (c) => {
                  const result = assess[critKey(code, c.no)]?.result
                  return (
                    <>
                      <ResultBadge result={result} />
                      {result === 'khongdat' && <FixBadge fix={d.fixes?.[c.no]} />}
                    </>
                  )
                },
              },
              {
                head: 'Căn cứ, minh chứng',
                className: 'small',
                cell: (c) => {
                  const a = assess[critKey(code, c.no)] || {}
                  const w = state.work?.[critKey(code, c.no)]
                  const risk = riskOf(a.freq, a.impact)
                  const proofs = proofsOf(w?.report, a.docIds)
                  return (
                    <>
                      {w?.direct && <div className="muted">{DIRECT_NOTE}</div>}
                      {a.method && <div className="muted">{METHODS[a.method].label}</div>}
                      {a.evidence}
                      {proofs.length > 0 && <ProofList proofs={proofs} />}
                      {a.sampleTotal > 0 && (
                        <div>
                          Mẫu đạt {a.sampleOk ?? 0}/{a.sampleTotal}. {a.sampleScope}
                        </div>
                      )}
                      {a.gap && a.result !== 'dat' && (
                        <div>
                          Khoảng trống: {a.gap} {risk && `(nguy cơ ${RISK[risk].label})`}
                        </div>
                      )}
                    </>
                  )
                },
              },
              reviewing && {
                head: 'Cần bổ sung',
                width: '30%',
                cell: (c) => <textarea rows={2} aria-label={`Nội dung cần bổ sung tiêu chí ${c.no}`} value={issues[c.no] || ''} onChange={(e) => setIssues({ ...issues, [c.no]: e.target.value })} />,
              },
            ]}
          />
        </section>
      )}

      <section className="card">
        <h3>Lịch sử hồ sơ</h3>
        {!d && <span className="muted small">Chưa có lần gửi nào</span>}
        <div className="list">
          {[...(d?.history || [])].reverse().map((h, i, all) => (
            <div key={h.at + i} className="list-row">
              <span className="grow">
                <b>{personName(state, h.by)}</b> {h.status === 'vote' ? `${h.ok ? 'đồng ý' : 'không đồng ý'}${h.moved ? `, đủ ý kiến nên hồ sơ chuyển sang "${h.name}"` : ''}` : h.label ? `chọn "${h.label}", chuyển sang "${h.name}"` : h.status === 'assign' ? `phân công ${personName(state, h.to)} thẩm định` : h.status === 'fix' ? 'quyết định khắc phục' : h.status === 'bounce' ? 'trả bổ sung tiêu chí đã gửi trước' : h.status === 'partial' ? `gửi trước tiêu chí ${h.nos.filter((no) => seen.has(no)).join(', ')}` : `chuyển sang "${DOSSIER[h.status].label}"`}
                {h.version && ` (lần gửi ${h.version})`}
                {h.note && <div>{h.note}</div>}
                {h.checked?.length > 0 && <div className="small">Đã kiểm: {h.checked.join('; ')}</div>}
                {h.issues?.filter((x) => seen.has(x.no)).map((x) => (
                  <div key={x.no} className="small">
                    Tiêu chí {x.no}: {x.reason}
                  </div>
                ))}
                {h.fixes &&
                  [true, false].map((v) => {
                    const nos = Object.keys(h.fixes).filter((no) => h.fixes[no] === v && seen.has(Number(no)))
                    return nos.length > 0 && <div key={v} className="small">{v ? 'Khắc phục' : 'Chưa khắc phục'}: tiêu chí {nos.join(', ')}</div>
                  })}
                {h.results && <Changes now={h.results} before={all.slice(i + 1).find((x) => x.results)?.results} />}
              </span>
              <span className="muted small nowrap">{fmtDateTime(h.at)}</span>
            </div>
          ))}
        </div>
      </section>

      {ask === 'assign' && <ReviewerModal code={code} onClose={() => setAsk(null)} />}
      {ask === 'fix' && <FixModal code={code} onClose={() => setAsk(null)} />}
      {ask === 'send' && <SendModal code={code} onClose={() => setAsk(null)} />}
      {ask && (ask === 'vote' || (isGo(ask) && linkOf(flow, ask))) && <StepModal code={code} action={ask} info={info(ask)} issues={returns(ask) ? list : undefined} onSave={(payload) => run(ask, payload)} onClose={() => setAsk(null)} />}
      {ask && !['assign', 'fix', 'send', 'vote'].includes(ask) && !isGo(ask) && (
        <NoteModal
          title={`${info(ask).label}: ${code}`}
          label={info(ask).note}
          hint={ask === 'submit' ? 'Bạn xác nhận kết quả và căn cứ đúng thực tế. Gửi xong thì không sửa được, trừ khi hồ sơ bị trả bổ sung.' : returns(ask) && list.length ? `Gửi kèm nội dung cần bổ sung ở ${list.length} tiêu chí.` : ''}
          yes={info(ask).label}
          required={info(ask).required || (ask === 'return' && !list.length)}
          onSave={(note) => run(ask, { note, ...(returns(ask) && { issues: list }) })}
          onClose={() => setAsk(null)}
        />
      )}
    </>
  )
}

// Chọn tiêu chí đã đủ để gửi thẩm định trước, không chờ cả tiêu chuẩn
function SendModal({ code, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const ready = sendable(state, me, code)
  const [off, setOff] = useState(() => new Set()) // tiêu chí bỏ chọn
  const [note, setNote] = useState('')
  const nos = ready.filter((no) => !off.has(no))
  return (
    <Modal
      title={`Gửi từng phần: ${code}`}
      wide
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={nos.length ? '' : 'Chưa chọn tiêu chí nào'}
          onClick={() => {
            api.dossierAct(code, 'send', { nos, note }, ACTION.send.log)
            onClose()
          }}
        >
          Gửi {nos.length} tiêu chí
        </ModalFoot>
      }
    >
      <p className="small">Chỉ hiện tiêu chí đã đủ kết quả và căn cứ. Tiêu chí đã gửi thì không sửa được, trừ khi bị trả bổ sung; các tiêu chí khác vẫn làm tiếp.</p>
      <div>
        <button type="button" className="link-btn small" onClick={() => setOff(new Set(nos.length ? ready : []))}>
          {nos.length ? 'Bỏ chọn hết' : 'Chọn hết'}
        </button>
      </div>
      {ready.map((no) => (
        <label key={no} className={`unit-crit ${off.has(no) ? '' : 'on'}`}>
          <input type="checkbox" checked={!off.has(no)} onChange={() => setOff(flip(no))} />
          <span className="crit-no">{no}</span>
          <span className="grow">{critOf(state.overrides, code, no).text}</span>
          <ResultBadge result={state.assessments[state.activeRoundId][critKey(code, no)].result} />
        </label>
      ))}
      <Field label="Ghi chú gửi thẩm định viên" full>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  )
}

// Kết quả đổi so với lần gửi trước
function Changes({ now, before }) {
  if (!before) return <div className="muted small">{Object.keys(now).length} tiêu chí có kết quả</div>
  const label = (r) => (r ? RESULTS[r].label : 'chưa có')
  const diff = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((no) => before[no] !== now[no])
  return <div className="muted small">{diff.length ? `Đổi so với lần trước: ${diff.map((no) => `${no} (${label(before[no])} → ${label(now[no])})`).join(', ')}` : 'Không đổi kết quả so với lần trước'}</div>
}

// Ban Giám đốc chọn tiêu chí Không đạt cần khắc phục; tiêu chí được chọn mà chưa có việc thì giao việc luôn
function FixModal({ code, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const nos = failedOf(state, code)
  const [fixes, setFixes] = useState(() => Object.fromEntries(nos.map((no) => [no, dossierOf(state, code).fixes?.[no] ?? true])))
  const [note, setNote] = useState('')
  const todo = withoutTask(state, code, nos.filter((no) => fixes[no]))
  const block = dossierBlock(state, code, 'fix', { fixes, note })
  return (
    <Modal
      title={`Quyết định khắc phục ${code}`}
      wide
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={block}
          onClick={() => {
            api.dossierAct(code, 'fix', { fixes, note, tasks: todo.map((no) => gapTask(state, me, code, no)) }, ACTION.fix.log)
            onClose()
          }}
        >
          {todo.length ? `Lưu và giao ${todo.length} việc` : 'Lưu quyết định'}
        </ModalFoot>
      }
    >
      <p className="small">Đánh dấu tiêu chí cần khắc phục. Việc được giao cho người phụ trách đã đề xuất; chưa có thì giao đầu mối, rồi đến trưởng đơn vị đang chủ trì tiêu chí đó. Hạn lấy theo đề xuất; không có thì theo kế hoạch, riêng nguy cơ Cao, Rất cao hoặc kế hoạch đã qua thì trong {fixDays(state)} ngày kể từ hôm nay. Việc đã giao trước đó vẫn giữ nguyên.</p>
      {allCrits(STD_BY_CODE[code], state.overrides)
        .filter((c) => nos.includes(c.no))
        .map((c) => {
          const a = state.assessments[state.activeRoundId][critKey(code, c.no)]
          return (
            <label key={c.no} className={`unit-crit ${fixes[c.no] ? 'on' : ''}`}>
              <input type="checkbox" checked={fixes[c.no]} onChange={(e) => setFixes({ ...fixes, [c.no]: e.target.checked })} />
              <span className="crit-no">{c.no}</span>
              <span className="grow">
                {c.text}
                <div className="muted small">
                  Khoảng trống: {a.gap || 'chưa mô tả'}
                  {a.solution && `. Đề xuất: ${a.solution}`}
                </div>
              </span>
              <RiskBadge risk={riskOf(a.freq, a.impact)} />
            </label>
          )
        })}
      <Field label={`Ý kiến chỉ đạo${nos.every((no) => fixes[no]) ? '' : ' *'}`} hint="Bắt buộc ghi lý do khi có tiêu chí chưa khắc phục." full>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  )
}

function ReviewerModal({ code, onClose }) {
  const { state, api } = useStore()
  const d = dossierOf(state, code)
  const [f, setF] = useState({ reviewerId: reviewerOf(state, d)?.id || '', reviewDue: d.reviewDue || '' })
  const people = state.people.filter((p) => !['sysadmin', 'leader'].includes(p.role) && !isAuthor(state, p, code) && !isOwnUnit(state, p, code))
  return (
    <Modal
      title={`Phân công thẩm định ${code}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!f.reviewerId && 'thẩm định viên')}
          onClick={() => {
            api.dossierAct(code, 'assign', f, ACTION.assign.log)
            onClose()
          }}
        >
          Phân công
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <Field label="Thẩm định viên *" full hint="Người Phòng QLCL, hoặc người ở đơn vị khác để thẩm định chéo. Người của khoa chủ trì, người đã làm, duyệt hoặc gửi hồ sơ không có trong danh sách.">
          <Select value={f.reviewerId} onChange={(e) => setF({ ...f, reviewerId: e.target.value })}>
            <option value="">— Chọn người —</option>
            <Options items={people.map((p) => [p.id, `${p.name} · ${unitName(state, p.unitId)}`])} />
          </Select>
        </Field>
        <Field label="Hạn thẩm định" hint={pastDue({ due: f.reviewDue })}>
          <DateInput value={f.reviewDue} onChange={(e) => setF({ ...f, reviewDue: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
