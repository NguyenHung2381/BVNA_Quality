import { useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { useStore, useMe, assignmentOf, DIRECT_NOTE, personName, unitName } from '../store'
import { STD_BY_CODE, critKey } from '../data/catalog'
import { DOSSIER, dossierActions, dossierBlock, dossierLabel, dossierOf, dossierStatus, failedOf, hasParts, isAppraised, isAuthor, lastIssues, missingOf, pathOf, sendable, targetOf, undecidedBlock, withoutTask } from '../lib/dossier'
import { METHODS, RESULTS, RISK, allCrits, critOf, critSource, critsOf, fmtDate, fmtDateTime, isScoring, riskOf } from '../lib/rules'
import { proofsOf } from '../lib/report'
import { ProofList } from './Report'
import { gapTask } from './TaskModal'
import { flowOf, nextStep, stepOf } from '../lib/flow'
import { Table } from './DataTable'
import { DateInput, Field, Modal, NoteModal, Progress, ResultBadge, RiskBadge, Options, ModalFoot, flip, Select, need } from './ui'

export function DossierBadge({ code }) {
  const { state } = useStore()
  return <span className={`badge ${DOSSIER[dossierStatus(state, code)].cls}`}>{dossierLabel(state, code)}</span>
}

// fix: quyết định ở bước duyệt cuối với tiêu chí Không đạt; chưa quyết định thì không hiện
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
        <Field label="Quyết định" full hint={`${assign ? 'Ghi cho đợt phân loại và mọi kỳ chưa chốt.' : 'Chỉ có hiệu lực trong kỳ đang chọn.'} Tiêu chuẩn không áp dụng không tính vào xếp mức bệnh viện.`}>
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
  pass: { label: 'Duyệt, chuyển bước sau', log: 'Duyệt một bước', primary: true, note: 'Ý kiến' },
  approve: { label: 'Phê duyệt', log: 'Phê duyệt', primary: true, note: 'Căn cứ quyết định', required: true },
  return: { label: 'Trả bổ sung', log: 'Trả bổ sung', note: 'Yêu cầu chung' },
  reopen: { label: 'Mở lại hồ sơ', log: 'Mở lại', note: 'Căn cứ mở lại, nội dung cần sửa', required: true },
  assign: { label: 'Phân công thẩm định', log: 'Phân công thẩm định' },
  fix: { label: 'Quyết định khắc phục', log: 'Quyết định khắc phục', primary: true },
}

// Các bước của hồ sơ, mỗi bước ghi người làm và thời điểm
function DossierSteps({ code }) {
  const { state } = useStore()
  const d = dossierOf(state, code)
  const status = dossierStatus(state, code)
  const { review, steps: signs } = pathOf(state, code)
  const first = review ? 2 : 1 // vị trí của bước duyệt đầu tiên
  const cur = { submitted: 1, reviewing: 1, pending: first + signs.findIndex((s) => d && s.id === stepOf(state, d).id), approved: first + signs.length, closed: first + signs.length }[status] ?? 0
  const steps = [
    ['Gửi hồ sơ', status === 'partial' ? `Đã gửi trước ${Object.keys(d.parts).length} tiêu chí` : d?.submittedBy ? `${personName(state, d.submittedBy)}, ${fmtDateTime(d.submittedAt)} (lần gửi ${d.version})` : 'Chưa gửi'],
    review && ['Thẩm định', `${d?.reviewerId ? personName(state, d.reviewerId) : 'Chưa phân công'}${d?.reviewDue ? `, hạn ${fmtDate(d.reviewDue)}` : ''}`],
    ...signs.map((s, i) => {
      const h = first + i < cur && s.sign
      return [s.name, h ? `${personName(state, h.by)}, ${fmtDateTime(h.at)}` : first + i < cur ? '' : 'Chưa duyệt']
    }),
  ].filter(Boolean)
  return (
    <ol className="work-steps dossier-steps" aria-label="Các bước của hồ sơ">
      {steps.map(([t, sub], i) => (
        <li key={i} className={i < cur ? 'done' : i === cur ? `cur ${status === 'returned' ? 'warn' : ''}` : ''} aria-current={i === cur ? 'step' : undefined}>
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
  const all = dossierActions(state, me, code)
  // đủ cả hồ sơ thì gửi luôn một lần
  const actions = all.filter((k) => k !== 'send' || !all.includes('submit') || dossierBlock(state, code, 'submit'))
  const assess = state.assessments[state.activeRoundId] || {}
  const back = lastIssues(d)
  const missing = ['draft', 'doing', 'partial', 'returned'].includes(status) ? missingOf(state, code).filter((x) => seen.has(x.no)) : []
  const need = critsOf(std, state.overrides, state.activeRoundId).filter((c) => c.level <= targetOf(state) && seen.has(c.no)).length
  const reviewing = (status === 'reviewing' && actions.includes('return')) || actions.includes('bounce')
  const list = Object.entries(issues).flatMap(([no, reason]) => (reason.trim() ? [{ no: Number(no), reason: reason.trim() }] : []))

  const run = (action, payload = {}) => {
    api.dossierAct(code, action, payload, ACTION[action].log)
    if (['return', 'bounce', 'accept'].includes(action)) setIssues({})
  }
  const click = (action) => (ACTION[action].note || ['assign', 'fix', 'send'].includes(action) ? setAsk(action) : run(action))
  const labelOf = (action) => (action === 'submit' && !flowOf(state).review ? 'Gửi duyệt' : ACTION[action].label)
  const blockOf = (action) => {
    if (action === 'submit') return dossierBlock(state, code, 'submit')
    if (action === 'approve') return undecidedBlock(state, code)
    if (action === 'start') return dossierBlock(state, code, 'start', { by: me.id })
    if (action === 'return' && status !== 'pending') return dossierBlock(state, code, 'return', { issues: list })
    if (action === 'bounce') return dossierBlock(state, code, 'bounce', { issues: list })
    if (action === 'accept' && list.length) return `Đang ghi ${list.length} nội dung cần bổ sung, hãy trả bổ sung hoặc xóa nhận xét`
    return null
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
              <button key={k} className={`btn ${ACTION[k].primary ? 'primary' : ''}`} disabled={!!blockOf(k)} onClick={() => click(k)}>
                {labelOf(k)}
              </button>
            ))}
          </div>
        </div>
        {/* chờ quyết định khắc phục và ghi nội dung cần bổ sung đã có lời nhắc riêng bên dưới */}
        {actions.filter((k) => !['approve', 'return', 'bounce'].includes(k) && blockOf(k)).map((k) => (
          <p key={k} className="muted small">
            Chưa bấm được <b>{labelOf(k)}</b>: {blockOf(k)}.
          </p>
        ))}
        <DossierSteps code={code} />
        {isAuthor(state, me, code) && ['submitted', 'reviewing', 'pending'].includes(status) && (
          <p className="muted small">Bạn đã làm, duyệt ở khoa hoặc gửi hồ sơ này nên không thẩm định, phê duyệt được. Cần người khác làm bước này.</p>
        )}
        {['draft', 'doing', 'partial', 'returned'].includes(status) && !isScoring(state.rounds.find((r) => r.id === state.activeRoundId)) && (
          <div className="callout small warn-callout">Kỳ đang chọn không chấm điểm hoặc chưa mở nên chưa gửi được hồ sơ. Chọn kỳ tự đánh giá đang mở ở thanh trên cùng.</div>
        )}
        {isAppraised(d) && undecidedBlock(state, code) && <div className="callout small warn-callout">{undecidedBlock(state, code)}.</div>}
        {reviewing && <p className="muted small">Ghi nội dung cần bổ sung ở từng tiêu chí bên dưới rồi bấm Trả bổ sung. {status === 'partial' ? 'Đơn vị gửi đủ cả hồ sơ thì mới trình duyệt.' : 'Đủ căn cứ thì trình duyệt.'}</p>}
        {actions.includes('send') && <p className="muted small">Có {sendable(state, me, code).length} tiêu chí đã đủ kết quả và căn cứ, gửi thẩm định trước được mà không cần chờ cả tiêu chuẩn.</p>}
      </section>

      {back && (
        <section className="card">
          <h3>Nội dung cần bổ sung</h3>
          {back.note && <p>{back.note}</p>}
          <div className="list">
            {back.issues?.filter((x) => seen.has(x.no)).map((x) => (
              <CritLink key={x.no} code={code} no={x.no}>
                {x.reason}
              </CritLink>
            ))}
          </div>
        </section>
      )}

      {missing.length > 0 && (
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
                      {a.gap && (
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
                <b>{personName(state, h.by)}</b> {h.status === 'assign' ? `phân công ${personName(state, h.to)} thẩm định` : h.status === 'fix' ? 'quyết định khắc phục' : h.status === 'bounce' ? 'trả bổ sung tiêu chí đã gửi trước' : h.name ? `duyệt ở bước "${h.name}"` : h.status === 'partial' ? `gửi trước tiêu chí ${h.nos.filter((no) => seen.has(no)).join(', ')}` : `chuyển sang "${DOSSIER[h.status].label}"`}
                {h.version && ` (lần gửi ${h.version})`}
                {h.note && <div>{h.note}</div>}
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
      {ask && !['assign', 'fix', 'send'].includes(ask) && (
        <NoteModal
          title={`${labelOf(ask)}: ${code}`}
          label={ACTION[ask].note}
          hint={ask === 'pass' ? `Hồ sơ chuyển sang bước "${nextStep(state, d).name}".` : ask === 'submit' ? 'Bạn xác nhận kết quả và căn cứ đúng thực tế. Gửi xong thì không sửa được, trừ khi hồ sơ bị trả bổ sung.' : ['return', 'bounce'].includes(ask) && list.length ? `Gửi kèm nội dung cần bổ sung ở ${list.length} tiêu chí.` : ''}
          yes={labelOf(ask)}
          required={ACTION[ask].required || (ask === 'return' && !list.length)}
          onSave={(note) => run(ask, { note, ...(['return', 'bounce'].includes(ask) && { issues: list }) })}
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

// Người duyệt bước cuối chọn tiêu chí Không đạt cần khắc phục; tiêu chí được chọn mà chưa có việc thì giao việc luôn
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
      <p className="small">Đánh dấu tiêu chí cần khắc phục. Việc được giao cho người phụ trách đã đề xuất; chưa có thì giao đầu mối, rồi đến trưởng đơn vị đang chủ trì tiêu chí đó. Hạn lấy theo đề xuất hoặc kế hoạch, đã qua thì là {flowOf(state).days.fix} ngày kể từ hôm nay. Việc đã giao trước đó vẫn giữ nguyên.</p>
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
  const [f, setF] = useState({ reviewerId: d.reviewerId || '', reviewDue: d.reviewDue || '' })
  const people = state.people.filter((p) => p.role !== 'leader' && !isAuthor(state, p, code))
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
        <Field label="Thẩm định viên *" full hint="Người Phòng QLCL, hoặc người ở đơn vị khác để thẩm định chéo. Người đã làm, duyệt ở khoa hoặc gửi hồ sơ không có trong danh sách.">
          <Select value={f.reviewerId} onChange={(e) => setF({ ...f, reviewerId: e.target.value })}>
            <option value="">— Chọn người —</option>
            <Options items={people.map((p) => [p.id, `${p.name} · ${unitName(state, p.unitId)}`])} />
          </Select>
        </Field>
        <Field label="Hạn thẩm định">
          <DateInput value={f.reviewDue} onChange={(e) => setF({ ...f, reviewDue: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
