import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, FileSpreadsheet, Printer, ChevronDown, ChevronRight, Wand2, Pencil, AlertTriangle, UserCheck, Paperclip, X } from 'lucide-react'
import { useStore, useMe, assignmentOf, canApproveWork, canAssessCrit, canRequestSupport, canEditAssignment, canSetLead, canManageScope, isLocked, unitName, personName } from '../store'
import { STD_BY_CODE, META, LEVEL_NAMES, critKey, phaseOf, SCOPE_CODES } from '../data/catalog'
import { METHODS, SAMPLE_MIN, SAMPLE_PASS, allCrits, critSource, passBlock, passOf, passOk, passText, settle, standardStats, dropText, rateText, RESULTS, FREQ, IMPACT, IMPACT_HINT, riskOf, isHighRisk, RISK, QUALITY, pct, daysLeft, fmtDate, isOverdue, todayISO } from '../lib/rules'
import { Table } from '../components/DataTable'
import { ask, say, DraftInput, RiskBadge, QualityBadge, PriorityTag, ResultBar, Tabs, Modal, DateInput, Field, StatusBadge, Empty, PeoplePicker, go, Options, ModalFoot, FileInput, ResultPicker, flip, Select, need } from '../components/ui'
import TaskModal, { gapTask, newTask } from '../components/TaskModal'
import { visibleCrits } from '../lib/view'
import DossierPanel, { DossierBadge, FixBadge, ScopeModal } from '../components/Dossier'
import { dossierOf, failedOf, SCOPE_LOCKED, scopeLocked, withoutTask } from '../lib/dossier'
import RespModal from '../components/RespModal'
import AckControl, { ReqNote, SupportUnits } from '../components/AckControl'
import { RESP_MISSING, leaderOf, leadersOf, respOf, respProgress, resolveResp, levelKey, critRespKey } from '../lib/resp'
import { exportSelfAssessment } from './Reports'
import { DocModal, newDoc, DOC_STATUS } from './Documents'
import { WorkBadge, CritBar, WorkLog, SupportRow, SupportModal } from '../components/Work'
import { FIX_DAYS, assignBlock, fixDays, fixDue, fixOwner, stdDue, workStatus, workDue, workDone } from '../lib/work'
import { HistoryTable } from '../components/History'
import { CritReport, canReport } from '../components/CritModal'
import CoopBlock from '../components/Coop'
import { PAIRED_NOTE, isPaired } from '../lib/coop'
import { ProofName, ReportView } from '../components/Report'
import { configOf } from '../lib/config'
import { fileAccept, fileHint, fmtSize, hasReport, normReport } from '../lib/report'
import { deleteFiles, openFile, putFiles } from '../lib/files'

export default function StandardDetail({ code, query }) {
  const { state, api } = useStore()
  const me = useMe()
  const std = STD_BY_CODE[code]
  const assess = state.assessments[state.activeRoundId] || {}
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const st = useMemo(() => (std ? standardStats(std, assess, state.overrides, state.activeRoundId, passOf(round)) : null), [std, assess, state.overrides, state.activeRoundId, round])
  const a = assignmentOf(state, code)
  const stdResp = resolveResp(state, code)
  const missing = round?.kind === 'assign' && respProgress(state, round.id).left.find((x) => x.code === code)?.missing
  const locked = isLocked(state, code)
  const [tab, setTab] = useState(query.get('tab') || 'crit')
  const [issues, setIssues] = useState({}) // nhận xét của thẩm định viên theo tiêu chí, giữ khi chuyển tab
  const [scope, setScope] = useState(false)
  const [open, setOpen] = useState(() => new Set(query.get('c') ? [Number(query.get('c'))] : []))
  const [task, setTask] = useState(null)
  const [editAssign, setEditAssign] = useState(false)
  const [levelFilter, setLevelFilter] = useState('')
  const [respKey, setRespKey] = useState(null)

  useEffect(() => {
    const c = query.get('c')
    if (query.get('tab') || c) setTab(query.get('tab') || 'crit')
    if (c) {
      setOpen(new Set([Number(c)]))
      setTimeout(() => document.getElementById(`crit-${c}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
    }
  }, [code, query.toString()])

  const seen = useMemo(() => visibleCrits(state, me).get(code), [state, me, code]) // số các tiêu chí được xem
  if (!std) return <Empty title={`Không tìm thấy tiêu chuẩn ${code}`} />
  if (!seen) return <Empty title={`Bạn không được xem tiêu chuẩn ${code}`}>Bạn chưa được phân công tiêu chí hoặc công việc nào ở tiêu chuẩn này.</Empty>

  const total = allCrits(std, state.overrides, state.activeRoundId).length
  const crits = allCrits(std, state.overrides).filter((c) => seen.has(c.no))
  const editable = crits.some((c) => canAssessCrit(state, me, code, c.level, c.no))
  const tasks = state.tasks.filter((t) => t.standardCode === code && (!t.criteria?.length || t.criteria.some((no) => seen.has(no))))
  const docs = state.documents.filter((d) => d.standards?.includes(code))
  const history = state.activity.filter((x) => x.link === `#/standards/${code}`)
  const scoringRounds = state.rounds.filter((r) => r.kind !== 'assign')
  const prevRounds = scoringRounds.filter((r) => r.id !== state.activeRoundId)

  // chỉ tạo việc cho tiêu chí đã có quyết định khắc phục, do khoa đang chủ trì tiêu chí đó hoặc Phòng QLCL giao
  const fixes = dossierOf(state, code)?.fixes || {}
  const failedNoTask = withoutTask(state, code, failedOf(state, code).filter((no) => fixes[no] && canManageScope(me, respOf(state, code, no).lead)))
  const createGapTasks = () => api.addTasks(failedNoTask.map((no) => gapTask(state, me, code, no)))

  const toggle = (no) => setOpen(flip(no))

  return (
    <div className="page">
      <a href="#/standards" className="back">
        <ArrowLeft size={15} /> Danh sách tiêu chuẩn
      </a>
      <div className="page-head">
        <div>
          <div className="crumbs">
            Phần {std.part}. {META.parts[std.part]} › Chương {std.chapter}. {META.chapters[std.chapter].title} › {std.group}. {META.groups[std.group].title}
          </div>
          <h1>
            <span className="code big">{std.code}</span> {std.title}
          </h1>
          <div className="head-badges">
            <PriorityTag p={a.priority} />
            <QualityBadge q={st.quality} />
            {!a.applicable && <span className="badge b-kad">Không áp dụng</span>}
            <span className="muted small">
              {st.all.total} tiêu chí · Mức 1/2/3: {[1, 2, 3].map((l) => st.lv[l].total).join('/')}
            </span>
          </div>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={() => exportSelfAssessment(state, [code])}>
            <FileSpreadsheet size={16} /> Biểu mẫu tự đánh giá
          </button>
          <button className="btn" onClick={() => window.print()}>
            <Printer size={16} /> In
          </button>
          <button className="btn primary" onClick={() => setTask(newTask(state, { standardCode: code }))}>
            <Plus size={16} /> Giao việc
          </button>
        </div>
      </div>

      <div className="detail-layout">
        <div className="detail-main">
          <Tabs
            value={tab}
            onChange={(t) => go(`/standards/${code}?tab=${t}`)} // ghi vào địa chỉ để liên kết tới thẻ luôn bấm lại được
            items={[
              ['crit', 'Tiêu chí & đánh giá', crits.length],
              ['dossier', 'Hồ sơ'],
              ['purpose', 'Mục đích'],
              ['tasks', 'Công việc', tasks.length],
              ['docs', 'Văn bản', docs.length],
              ['history', 'Lịch sử', history.length],
            ]}
          />

          {tab === 'dossier' && <DossierPanel code={code} seen={seen} issues={issues} setIssues={setIssues} />}

          {tab === 'purpose' && (
            <section className="card prose">
              {std.purpose.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {a.focus && (
                <div className="callout">
                  <b>Nội dung trọng tâm (Phụ lục 1 Kế hoạch):</b> {a.focus}
                </div>
              )}
            </section>
          )}

          {tab === 'crit' && (
            <>
              {failedNoTask.length > 0 && (
                <div className="banner warn inline">
                  <AlertTriangle size={16} /> {failedNoTask.length} tiêu chí đã quyết định khắc phục nhưng chưa có công việc.
                  <button className="btn sm" onClick={createGapTasks}>
                    <Wand2 size={14} /> Tạo {failedNoTask.length} công việc khắc phục
                  </button>
                </div>
              )}
              <div className="row-between">
                <div className="seg-ctl">
                  {[
                    ['', 'Tất cả'],
                    ['1', 'Mức 1'],
                    ['2', 'Mức 2'],
                    ['3', 'Mức 3'],
                  ].map(([k, l]) => (
                    <button key={k} className={levelFilter === k ? 'on' : ''} onClick={() => setLevelFilter(k)}>
                      {l}
                    </button>
                  ))}
                </div>
                <div className="row-gap">
                  <button className="btn ghost sm" onClick={() => setOpen(new Set(crits.map((c) => c.no)))}>
                    Mở tất cả
                  </button>
                  <button className="btn ghost sm" onClick={() => setOpen(new Set())}>
                    Thu gọn
                  </button>
                </div>
              </div>
              {st.all.total < total && (
                <div className="muted small pad-y">
                  {total - st.all.total}/{total} tiêu chí không áp dụng trong kỳ này nên không hiện và không tính vào tỷ lệ.{canSetLead(me) && <> <a href="#/criteria">Mở Bộ tiêu chí</a></>}
                </div>
              )}
              {crits.length < st.all.total && (
                <div className="muted small pad-y">
                  Đang hiện {crits.length}/{st.all.total} tiêu chí bạn được phân công. Tỷ lệ Đạt và mức chất lượng tính trên cả tiêu chuẩn.
                </div>
              )}
              {editable && (
                <div className="muted small pad-y">Kết quả tự lưu khi nhập. Tiêu chí Không đạt chỉ cần ghi khoảng trống và mức nguy cơ; người phê duyệt quyết định khắc phục sau.</div>
              )}
              {!editable && (
                <div className="muted small pad-y">{locked ? 'Hồ sơ đã gửi thẩm định nên không sửa được kết quả. Thẩm định viên trả bổ sung thì mới sửa tiếp.' : 'Chỉ xem. Trưởng đơn vị chủ trì đã nhận phân công, Phòng QLCL và Ban Giám đốc chấm được khi kỳ đang mở; đầu mối nộp minh chứng ở từng tiêu chí.'}</div>
              )}
              {[1, 2, 3]
                .filter((l) => (!levelFilter || String(l) === levelFilter) && crits.some((c) => c.level === l))
                .map((l) => {
                  const c = st.lv[l]
                  const phase = phaseOf(l, a.priority)
                  const pass = c.total ? c.dat / c.total : 1
                  const fail = c.total ? c.khongdat / c.total : 0
                  const need = passOf(round)[l]
                  return (
                    <section key={l} className="card tight level-card">
                      <div className={`level-head lv${l}`}>
                        <div>
                          <b>{LEVEL_NAMES[l]}</b> <span className="badge">Đợt {phase}, hạn {fmtDate(stdDue(state, a, l))}</span>
                          <div className="small">{std.levels[l]}</div>
                        </div>
                        <div className="level-sum">
                          <span className={passOk(c, need) ? 'tone-text-good' : ''} title={`Cần ${passText(need)}`}>Đạt {rateText(pass)}</span>
                          <span className={c.khongdat * 100 > Math.min(need.fail, 100 - need.pass) * c.total ? 'tone-text-critical' : ''}>Không đạt {rateText(fail)}</span>
                          <div style={{ width: 120 }}>
                            <ResultBar c={c} height={8} />
                          </div>
                        </div>
                      </div>
                      <RespStrip r={resolveResp(state, code, l)} respKey={levelKey(code, l)} onEdit={setRespKey} level />
                      {crits
                        .filter((x) => x.level === l)
                        .map((cr, i, arr) => (
                          <div key={cr.no}>
                            {cr.section && cr.section !== arr[i - 1]?.section && <div className="sub-section">{cr.section}</div>}
                            <CriterionRow
                              code={code}
                              cr={cr}
                              a={assess[critKey(code, cr.no)]}
                              open={open.has(cr.no)}
                              onToggle={() => toggle(cr.no)}
                              editable={canAssessCrit(state, me, code, cr.level, cr.no)}
                              resp={resolveResp(state, code, cr.level, cr.no)}
                              levelLead={resolveResp(state, code, cr.level).lead}
                              onResp={() => setRespKey(critRespKey(code, cr.no))}
                              highlight={query.get('c') === String(cr.no)}
                              tasks={tasks.filter((t) => t.criteria?.includes(cr.no))}
                              docs={docs}
                              prev={prevRounds.map((r) => ({ r, a: state.assessments[r.id]?.[critKey(code, cr.no)] }))}
                              onTask={() => {
                                const x = assess[critKey(code, cr.no)] || {}
                                setTask(
                                  newTask(state, {
                                    standardCode: code,
                                    criteria: [cr.no],
                                    ...(fixes[cr.no] && { capa: { cause: '', immediate: '', indicator: '', target: '' } }),
                                    title: `${fixes[cr.no] ? 'Khắc phục' : 'Thực hiện'} tiêu chí ${code}.${cr.no}`,
                                    description: [x.gap && `Khoảng trống: ${x.gap}`, x.solution && `Giải pháp: ${x.solution}`].filter(Boolean).join('\n'),
                                    assigneeId: fixOwner(state, code, cr.no) || '',
                                    due: fixes[cr.no] ? fixDue(state, code, cr.no) : x.due || workDue(state, code, cr.no).due || '',
                                  }),
                                )
                              }}
                            />
                          </div>
                        ))}
                    </section>
                  )
                })}
            </>
          )}

          {tab === 'tasks' && (
            <section className="card tight">
              {tasks.length === 0 && <Empty title="Chưa có công việc cho tiêu chuẩn này" />}
              <Table
                rows={tasks}
                onRow={setTask}
                cols={[
                  {
                    cell: (t) => (
                      <>
                        <b>{t.title}</b>
                        <div className="muted small">
                          {t.criteria?.length ? `Tiêu chí ${t.criteria.join(', ')} · ` : ''}
                          {personName(state, t.assigneeId)} · {unitName(state, t.unitId)}
                        </div>
                      </>
                    ),
                  },
                  { className: 'nowrap small', cell: (t) => fmtDate(t.due) },
                  { width: 140, cell: (t) => <StatusBadge status={t.status} overdue={isOverdue(t)} /> },
                ]}
              />
            </section>
          )}

          {tab === 'docs' && (
            <section className="card tight">
              {docs.length === 0 && (
                <Empty title="Chưa có văn bản gắn với tiêu chuẩn này">
                  Thêm trong mục <a href="#/documents">Văn bản & minh chứng</a>.
                </Empty>
              )}
              <Table
                rows={docs}
                cols={[
                  {
                    cell: (d) => (
                      <>
                        <b>{d.title}</b>
                        <div className="muted small">
                          {d.type} {d.number && `· Số ${d.number}`} {d.issuedAt && `· ban hành ${fmtDate(d.issuedAt)}`}
                        </div>
                      </>
                    ),
                  },
                  { cell: (d) => <span className={`badge d-${d.status}`}>{DOC_STATUS[d.status]}</span> },
                ]}
              />
            </section>
          )}

          {tab === 'history' && (
            <section className="card tight">
              <HistoryTable rows={history} />
            </section>
          )}
        </div>

        <aside className="detail-side">
          <section className="card">
            <div className="card-head">
              <h3>Phân công</h3>
              {canEditAssignment(me) && (
                <button className="icon-btn" onClick={() => setEditAssign(true)} aria-label="Sửa phân công">
                  <Pencil size={15} />
                </button>
              )}
            </div>
            {missing && (
              <div className="callout small warn-callout">
                <b>Còn thiếu:</b> {missing.map((k) => RESP_MISSING[k]).join(', ')}
              </div>
            )}
            <dl className="kv">
              <dt>Đơn vị chủ trì</dt>
              <dd>
                <b>{a.lead ? unitName(state, a.lead) : 'Chưa xác định'}</b>
              </dd>
              <dt>Xác nhận</dt>
              <dd>
                <AckControl respKey={code} compact />
              </dd>
              <dt>Đầu mối</dt>
              <dd>{stdResp.focal ? personName(state, stdResp.focal) : <span className="muted">Chưa chỉ định</span>}</dd>
              <dt>Hỗ trợ</dt>
              <dd>
                {(stdResp.support.length > 0 || !a.coopNote) && <SupportUnits respKey={code} />}
                {a.coopNote && <div>{a.coopNote}</div>}
              </dd>
              <dt>Lãnh đạo chỉ đạo</dt>
              <dd>{leaderOf(state, code) ? personName(state, a.leader) : <span className="tone-text-warning-ink">Chưa phân</span>}</dd>
              <dt>Thời hạn</dt>
              <dd>
                {fmtDate(stdDue(state, a))}
                <span className="muted small"> {a.due ? '(đặt riêng, cho mọi mức)' : '(Mức 1, theo Lộ trình)'}</span>
              </dd>
              {a.note && (
                <>
                  <dt>Ghi chú</dt>
                  <dd>{a.note}</dd>
                </>
              )}
            </dl>
            <ReqNote req={stdResp.req} />
            {(canSetLead(me) || canManageScope(me, a.lead)) && (
              <button className="btn sm full-btn" onClick={() => setRespKey(code)}>
                <UserCheck size={14} /> Đầu mối, khoa hỗ trợ, yêu cầu
              </button>
            )}
            {(a.scope || !a.applicable || SCOPE_CODES.includes(code)) && (
              <div className="callout small">
                <b>Phạm vi: {a.applicable ? 'Áp dụng' : 'Không áp dụng'}</b>
                {a.scope ? `. Căn cứ: ${a.scope.basis}` : '. Cần Phòng KHTH rà soát, đề xuất Ban Chỉ đạo xác định cho kỳ này.'}
              </div>
            )}
            {round && round.status !== 'closed' && canSetLead(me) && (scopeLocked(state, code) ? (
              <p className="muted small">{SCOPE_LOCKED}</p>
            ) : (
              <button className="btn sm full-btn" onClick={() => setScope(true)}>
                Xác định phạm vi áp dụng
              </button>
            ))}
          </section>
          <section className="card">
            <div className="card-head">
              <h3>Kết quả kỳ này</h3>
              <DossierBadge code={code} />
            </div>
            <div className={`level-big sm q-${st.quality}`}>{QUALITY[st.quality].label}</div>
            {[1, 2, 3].map((l) => (
              <div key={l} className="mini-lv">
                <span>Mức {l}</span>
                <ResultBar c={st.lv[l]} height={8} />
                <span className="small muted nowrap">
                  {st.lv[l].dat}/{st.lv[l].total}
                </span>
              </div>
            ))}
            <ResultBar c={st.all} height={0} showLegend />
          </section>
          {prevRounds.length > 0 && (
            <section className="card">
              <h3>So sánh các kỳ</h3>
              {scoringRounds.map((r) => {
                const s2 = standardStats(std, state.assessments[r.id], state.overrides, r.id, passOf(r))
                return (
                  <div key={r.id} className="mini-lv">
                    <span className="ellipsis" title={r.name}>
                      {r.name}
                    </span>
                    <ResultBar c={s2.all} height={8} />
                    <QualityBadge q={s2.quality} />
                  </div>
                )
              })}
            </section>
          )}
        </aside>
      </div>

      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
      {scope && <ScopeModal code={code} onClose={() => setScope(false)} />}
      {editAssign && <AssignModal code={code} onClose={() => setEditAssign(false)} />}
      {respKey && <RespModal respKey={respKey} onClose={() => setRespKey(null)} />}
    </div>
  )
}

// Đánh giá kết quả lấy mẫu kiểm tra thực tế: empty | invalid | few | pass | fail
function sampleStatus(ok, total) {
  if (ok == null || total == null || total === 0) return { kind: 'empty', rate: null }
  if (ok > total) return { kind: 'invalid', rate: null }
  const rate = ok / total
  if (total < SAMPLE_MIN) return { kind: 'few', rate }
  return { kind: rate >= SAMPLE_PASS ? 'pass' : 'fail', rate }
}

const SAMPLE_TONE = { empty: 'muted', invalid: 'critical', few: 'warning', pass: 'good', fail: 'critical' }
const sampleId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// Hai số đi cùng nhau nên chỉ ghi khi rời cả hai ô: đang sửa 8/10 thành 90/100 thì không bị tính ở lúc mới là 8/100
function SampleInputs({ ok, total, invalid, onCommit }) {
  const [typed, setTyped] = useState({}) // phần đang gõ
  const saved = { sampleOk: ok ?? null, sampleTotal: total ?? null }
  const commit = async (e) => {
    const box = e.currentTarget
    if (box.contains(e.relatedTarget)) return
    const patch = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v === '' ? null : Math.max(0, Math.floor(Number(v)) || 0)]))
    if (Object.keys(patch).some((k) => patch[k] !== saved[k]) && (await onCommit(patch)) === false) return box.querySelector('input').focus()
    setTyped({})
  }
  const input = (k, label, name) => (
    <label className="sample-num">
      <input
        type="number"
        min="0"
        step="1"
        aria-label={name}
        aria-invalid={k === 'sampleOk' && invalid}
        value={typed[k] ?? saved[k] ?? ''}
        onChange={(e) => setTyped({ ...typed, [k]: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault() // phím này không được bấm luôn nút của hộp hỏi vừa hiện
          e.currentTarget.blur()
        }}
      />
      <small>{label}</small>
    </label>
  )
  return (
    <div className="sample-inputs" onBlur={commit}>
      {input('sampleOk', 'mẫu đạt', 'Số mẫu đạt')}
      <span className="sample-sep">/</span>
      {input('sampleTotal', 'đã kiểm', 'Số mẫu đã kiểm')}
    </div>
  )
}

// Kiểm tra thực tế: ghi từng mẫu (mã hồ sơ / lượt quan sát, đạt hay không, lý do) làm bằng chứng.
// Khi có danh sách mẫu, sampleOk / sampleTotal được tính lại từ danh sách; chưa có thì cho nhập nhanh hai con số.
function SampleCheck({ a, status, onChange, onFiles, editable }) {
  const samples = a.samples || []
  const detailed = samples.length > 0
  const ok = a.sampleOk
  const total = a.sampleTotal
  const pending = samples.filter((s) => s.ok == null).length
  const failed = samples.filter((s) => s.ok === false)
  const [onlyFail, setOnlyFail] = useState(false)
  const latest = useRef(samples) // tệp có thể tải xong trong lúc đang hỏi
  useEffect(() => {
    latest.current = samples
  })

  // change: danh sách cũ => mới. Trả về false nếu người dùng không đồng ý đổi kết quả
  const saveSamples = (change) =>
    onChange(() => {
      const list = change(latest.current)
      const judged = list.filter((s) => s.ok != null)
      return { samples: list, sampleOk: list.length ? judged.filter((s) => s.ok).length : null, sampleTotal: list.length ? judged.length : null }
    })
  const patchSample = (id, patch) => saveSamples((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const addSamples = (n) =>
    saveSamples((list) => [...list, ...Array.from({ length: n }, () => ({ id: sampleId(), ref: '', ok: null, note: '' }))])
  const removeSample = async ({ id, files = [] }) => {
    if (files.length && !(await ask('Xóa mẫu', `Xóa mẫu này cùng ${files.length} tệp đính kèm?`, { danger: true }))) return
    if ((await saveSamples((list) => list.filter((s) => s.id !== id))) === false) return
    deleteFiles(files.map((f) => f.fileId)).catch(() => {})
  }
  const startDetail = async () => {
    if (total && !(await ask('Ghi từng mẫu', `Chuyển sang ghi từng mẫu? Số liệu nhập nhanh ${ok ?? 0}/${total} sẽ được thay bằng kết quả của từng mẫu.`))) return
    addSamples(Math.max(total || 0, SAMPLE_MIN))
  }

  const { kind, rate } = status
  const tone = SAMPLE_TONE[kind]
  const need = total ? Math.ceil(total * SAMPLE_PASS - 1e-9) : 0
  const msg = {
    empty: detailed
      ? 'Đánh dấu Đạt / Không đạt cho từng mẫu.'
      : `Rút ngẫu nhiên ít nhất ${SAMPLE_MIN} mẫu (hồ sơ, lượt quan sát…) và ghi kết quả từng mẫu. Đạt khi ≥ ${pct(SAMPLE_PASS)}.`,
    invalid: 'Số mẫu đạt không được lớn hơn số mẫu đã kiểm.',
    few: `Mới kiểm ${total} mẫu, cần thêm ${SAMPLE_MIN - total} mẫu nữa (tối thiểu ${SAMPLE_MIN}) mới đủ để chấm.`,
    pass: `Đạt ngưỡng ${pct(SAMPLE_PASS)}.`,
    fail: `Dưới ngưỡng ${pct(SAMPLE_PASS)}: cần ít nhất ${need}/${total} mẫu đạt.`,
  }[kind]
  const shown = onlyFail ? samples.filter((s) => s.ok === false) : samples

  return (
    <section className="sample-card">
      <header className="sample-head">
        <div className="sample-title">
          <span className="field-label">Kiểm tra thực tế</span>
          {detailed ? (
            <span className="sample-counts">
              <b className="is-good">{ok ?? 0} đạt</b>
              <b className="is-critical">{failed.length} không đạt</b>
              {pending > 0 && <b className="is-muted">{pending} chưa chấm</b>}
            </span>
          ) : (
            <SampleInputs ok={ok} total={total} invalid={kind === 'invalid'} onCommit={onChange} />
          )}
        </div>
        {rate != null && (
          <span className={`sample-rate is-${tone}`}>
            {rateText(rate)}
            <small>{ok}/{total}</small>
          </span>
        )}
      </header>

      {rate != null && (
        <div className="sample-meter" role="img" aria-label={`Tỷ lệ đạt ${rateText(rate)}, ngưỡng ${pct(SAMPLE_PASS)}`}>
          <i className={`is-${tone}`} style={{ width: pct(rate) }} />
          <b style={{ left: pct(SAMPLE_PASS) }} title={`Ngưỡng ${pct(SAMPLE_PASS)}`} />
        </div>
      )}
      <span className={`field-hint sample-msg is-${tone}`}>
        {msg}
        {detailed && pending > 0 && kind !== 'empty' && ` Còn ${pending} mẫu chưa chấm chưa được tính.`}
      </span>

      {detailed ? (
        <>
          <div className="sample-list" role="table" aria-label="Danh sách mẫu kiểm tra">
            <div className="sample-row sample-row-head" role="row">
              <span>#</span>
              <span>Mẫu kiểm tra</span>
              <span>Kết quả</span>
              <span>Ghi chú / lý do không đạt</span>
              <span />
            </div>
            {shown.map((s) => (
              <SampleRow key={s.id} s={s} n={samples.indexOf(s) + 1} editable={editable} onPatch={(p) => patchSample(s.id, p)} onFiles={(fn) => onFiles(s.id, fn)} onRemove={() => removeSample(s)} />
            ))}
            {shown.length === 0 && <div className="sample-empty">Không có mẫu nào không đạt.</div>}
          </div>
          <footer className="sample-foot">
            {editable && (
              <>
                <button type="button" className="btn sm" onClick={() => addSamples(1)}>
                  <Plus size={13} /> Thêm mẫu
                </button>
              </>
            )}
            {failed.length > 0 && (
              <label className="sample-filter">
                <input type="checkbox" checked={onlyFail} onChange={(e) => setOnlyFail(e.target.checked)} /> Chỉ xem mẫu không đạt
              </label>
            )}
          </footer>
        </>
      ) : (
        editable && (
          <footer className="sample-foot">
            <button type="button" className="btn sm" onClick={startDetail}>
              <Plus size={13} /> Ghi chi tiết từng mẫu
            </button>
            <span className="field-hint">Ghi mã hồ sơ và lý do từng mẫu không đạt để làm bằng chứng khi thẩm định.</span>
          </footer>
        )
      )}
    </section>
  )
}

function SampleRow({ s, n, editable, onPatch, onFiles, onRemove }) {
  const { uploads } = configOf(useStore().state)
  const input = useRef()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const files = s.files || []

  const upload = async (list) => {
    setError('')
    setBusy(true)
    const added = []
    const failed = await putFiles(list, uploads, (fileId, f) => added.push({ fileId, name: f.name, size: f.size }))
    try {
      if (added.length) onFiles((old) => [...old, ...added])
    } catch (e) {
      failed.push(e.message)
      deleteFiles(added.map((f) => f.fileId)).catch(() => {})
    }
    setBusy(false)
    if (failed.length) setError(`Chưa thêm: ${failed.join('; ')}.`)
  }
  const removeFile = async (f) => {
    if (!(await ask('Xóa tệp', `Xóa tệp "${f.name}"?`, { danger: true }))) return
    onFiles((old) => old.filter((x) => x.fileId !== f.fileId))
    deleteFiles([f.fileId]).catch(() => {})
  }
  return (
    <div className={`sample-row ${s.ok === false ? 'is-fail' : s.ok ? 'is-pass' : ''}`} role="row">
      <span className="sample-no">{n}</span>
      <DraftInput value={s.ref || ''} placeholder="Mã hồ sơ, khoa, ngày…" aria-label={`Mẫu ${n}`} onSave={(ref) => onPatch({ ref })} />
      <div className="sample-toggle" role="group" aria-label={`Kết quả mẫu ${n}`}>
        <button type="button" className={s.ok === true ? 'on pass' : ''} aria-pressed={s.ok === true} onClick={() => onPatch({ ok: s.ok === true ? null : true })}>
          Đạt
        </button>
        <button type="button" className={s.ok === false ? 'on fail' : ''} aria-pressed={s.ok === false} onClick={() => onPatch({ ok: s.ok === false ? null : false })}>
          Không
        </button>
      </div>
      <DraftInput
        value={s.note || ''}
        placeholder={s.ok === false ? 'Lý do không đạt (bắt buộc)' : 'Ghi chú'}
        aria-label={`Ghi chú mẫu ${n}`}
        aria-invalid={s.ok === false && !s.note?.trim()}
        onSave={(note) => onPatch({ note })}
      />
      {editable ? (
        <div className="sample-acts">
          <button type="button" className="icon-btn subtle" title={`Đính kèm tệp (${fileHint(uploads)})`} aria-label={`Đính kèm tệp cho mẫu ${n}`} disabled={busy} onClick={() => input.current.click()}>
            <Paperclip size={15} />
          </button>
          <button type="button" className="icon-btn subtle" aria-label={`Xóa mẫu ${n}`} disabled={busy} onClick={onRemove}>
            ×
          </button>
          <FileInput ref={input} multiple accept={fileAccept(uploads)} aria-label={`Tệp của mẫu ${n}`} onFiles={upload} />
        </div>
      ) : (
        <span />
      )}
      {(files.length > 0 || busy || error) && (
        <div className="sample-files">
          {files.map((f) => (
            <span key={f.fileId} className="chip on">
              {/* thẻ a: nút trong fieldset bị khóa thì người chỉ xem không mở được tệp */}
              <a
                href={`/api/files/${f.fileId}`}
                className="link-btn"
                title={`${f.name} (${fmtSize(f.size)})`}
                onClick={async (e) => {
                  e.preventDefault()
                  if (!(await openFile(f.fileId).catch(() => false))) say('Không mở được tệp.')
                }}
              >
                {f.name}
              </a>
              {editable && (
                <button type="button" className="chip-x" aria-label={`Xóa tệp ${f.name}`} onClick={() => removeFile(f)}>
                  ×
                </button>
              )}
            </span>
          ))}
          {busy && <span className="small muted" role="status">Đang tải lên…</span>}
          {error && <span className="small tone-text-critical" role="alert">{error}</span>}
        </div>
      )}
    </div>
  )
}

function CriterionRow({ code, cr, a = {}, open, onToggle, editable, highlight, tasks, docs, prev, onTask, resp, levelLead, onResp }) {
  const { state, api } = useStore()
  const me = useMe()
  const risk = riskOf(a.freq, a.impact)
  // lý do quy tắc chưa cho ghi Đạt
  const block = passBlock(a, state.documents)
  // patch: phần sửa, hoặc hàm trả về phần sửa. Sửa làm mất kết quả Đạt thì hỏi trước; trả về false nếu không lưu
  const set = async (patch, label) => {
    const get = typeof patch === 'function' ? patch : () => patch
    const next = { ...a, ...get() }
    if (!settle(next, state.documents).result && isPaired(state, code, cr.no)) {
      say(PAIRED_NOTE)
      return false
    }
    const drop = dropText(a, next, state.documents)
    // bản ghi cũ vốn đã không đủ căn cứ: không hỏi, chỉ báo, để không mất phần vừa nhập
    if (drop && block) say(drop)
    else if (drop && !(await ask('Đổi kết quả tiêu chí', drop, { yes: 'Vẫn lưu', no: 'Quay lại', danger: true }))) return false
    api.setAssessment(code, cr.no, get(), label)
  }
  const w = state.work?.[critKey(code, cr.no)]
  const approving = w?.status === 'review' && canApproveWork(state, me, resp, w) // chấm xong là duyệt, kể cả giữ nguyên kết quả cũ
  const setResult = (r) => {
    if (r === 'dat' && (a.result !== 'dat' || approving) && block) {
      if (!open) onToggle()
      setTab('assess')
      setTried(true)
      return
    }
    setTried(false)
    const clear = a.result === r && !approving
    // Không đạt còn phải ghi khoảng trống, mức nguy cơ nên mở sẵn chỗ nhập
    if (r === 'khongdat' && !clear && !(a.gap && risk) && !open) {
      onToggle()
      setTab('fix')
    }
    set({ result: clear ? null : r }, `Chấm${approving ? ', duyệt' : ''} tiêu chí ${code}.${cr.no}: ${clear ? 'xóa kết quả' : RESULTS[r].label}`)
  }
  const sample = sampleStatus(a.sampleOk, a.sampleTotal)
  const sampleRate = sample.rate
  // Chỉ gợi ý theo mẫu khi số liệu hợp lệ và đủ tối thiểu SAMPLE_MIN mẫu
  const suggest = isHighRisk(risk) ? 'khongdat' : sample.kind === 'pass' && !block ? 'dat' : sample.kind === 'fail' ? 'khongdat' : null
  // value, onSave cho ô gõ chữ của trường k
  const text = (k, label) => ({ value: a[k] || '', onSave: (v) => set({ [k]: v }, `Cập nhật ${label} tiêu chí ${code}.${cr.no}`) })
  const linkDoc = (id) => set({ docIds: [...new Set([...(a.docIds || []), id])] }, `Gắn minh chứng cho tiêu chí ${code}.${cr.no}`)
  const linked = (a.docIds || []).flatMap((id) => state.documents.find((d) => d.id === id) || [])
  const unlinked = docs.filter((d) => !linked.includes(d))
  // văn bản đã có ở danh sách minh chứng bên dưới thì không lặp lại trong báo cáo của đầu mối
  const report = normReport(w?.report)
  report.proofs = report.proofs.filter((p) => !linked.some((d) => d.id === p.docId))
  const reporting = open && canReport(state, me, code, cr.no) // đang làm: nhập báo cáo thay cho ô bằng chứng
  const openTasks = tasks.filter((t) => t.status !== 'done')
  // Tiêu chí là mục nhỏ trong một mức: Đạt chỉ cần bằng chứng; phần nguy cơ – khắc phục dành cho Không đạt hoặc chưa chấm
  const [showFix, setShowFix] = useState(false)
  const [tab, setTab] = useState('assess')
  const [supModal, setSupModal] = useState(false)
  const [docModal, setDocModal] = useState(false)
  const [tried, setTried] = useState(false)
  const needFix = !a.result || a.result === 'khongdat'
  const fix = a.result === 'khongdat' ? dossierOf(state, code)?.fixes?.[cr.no] : undefined
  const hasFixData = !!(a.freq || a.impact || a.gap || a.solution || a.ownerId || a.due)

  return (
    <div id={`crit-${cr.no}`} className={`crit ${open ? 'open' : ''} ${highlight ? 'flash' : ''}`}>
      <div className="crit-row">
        <button className="icon-btn subtle" onClick={onToggle} aria-label="Mở chi tiết">
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <span className="crit-no">{cr.no}</span>
        <div className="crit-body" onClick={onToggle}>
          <div className="crit-text">{cr.text}</div>
          <div className="crit-meta">
            <span className="muted small" title="Trang trong bản PDF TCCS 01:2026/BYT">{critSource(cr)}</span>
            {a.result === 'khongdat' && <RiskBadge risk={risk} />}
            <FixBadge fix={fix} />
            {a.evidence && !open && <span className="muted small ellipsis">Bằng chứng: {a.evidence}</span>}
            {(() => {
              const ws = workStatus(state, code, cr.no, resp, openTasks.length)
              const due = workDue(state, code, cr.no).due
              return !['nolead', 'unacked', 'nofocal', 'ready'].includes(ws) || state.work?.[critKey(code, cr.no)]?.blocker ? (
                <WorkBadge status={ws} overdue={!workDone(ws) && due && due < todayISO() && !!resp.focal} />
              ) : null
            })()}
            {state.work?.[critKey(code, cr.no)]?.blocker && <span className="badge s-overdue">Vướng mắc</span>}
            {openTasks.length > 0 && <span className="badge s-doing">{openTasks.length} việc đang mở</span>}
            {resp.lead !== levelLead && <span className="badge lead-tag">Chủ trì: {unitName(state, resp.lead)}</span>}
            {[resp.leadKey, resp.ackKey].includes(critRespKey(code, cr.no)) && (
              <span className="no-print" onClick={(e) => e.stopPropagation()}>
                <AckControl respKey={critRespKey(code, cr.no)} compact />
              </span>
            )}
            {resp.focal ? <span className="muted small">Đầu mối: {personName(state, resp.focal)}</span> : <span className="small tone-text-warning-ink">Chưa có đầu mối</span>}
          </div>
        </div>
        {(canSetLead(me) || canManageScope(me, resp.lead)) && (
          <button type="button" className="icon-btn subtle" onClick={onResp} aria-label={`Phân công tiêu chí ${code}.${cr.no}`} title="Phân công riêng tiêu chí này">
            <UserCheck size={16} />
          </button>
        )}
        <ResultPicker label="Kết quả" value={a.result} disabled={!editable} onPick={setResult} />
      </div>

      {open && (
        <div className="crit-detail">
          {/* sát nút Đạt, để bấm bị chặn là thấy ngay lý do */}
          {block && tried && (
            <div className="callout small warn-callout" role="alert">
              <b>Chưa ghi Đạt được.</b> {block.text}
            </div>
          )}
          <CritBar code={code} cr={cr} r={resp} openTasks={openTasks.length} onResp={onResp} onTask={onTask} />
          <CoopBlock code={code} cr={cr} r={resp} a={a} />
          {(() => {
            const reqs = (state.support || []).filter((q) => q.code === code && q.nos?.includes(cr.no))
            const fixMissing = a.result === 'khongdat' && !(a.gap && risk)
            const lead = state.people.filter((p) => p.unitId === resp.lead)
            const others = state.people.filter((p) => p.unitId !== resp.lead)
            const planDue = workDue(state, code, cr.no).due
            const method = (
              <fieldset disabled={!editable} className="contents">
                <Field label="Phương pháp đánh giá" hint={METHODS[a.method]?.hint}>
                  <Select value={a.method || ''} onChange={(e) => set({ method: e.target.value || null }, `Chọn phương pháp đánh giá tiêu chí ${code}.${cr.no}`)}>
                    <option value="">— Chọn —</option>
                    <Options items={Object.entries(METHODS).map(([k, m]) => [k, m.label])} />
                  </Select>
                </Field>
              </fieldset>
            )
            // phần chấm: người chấm được thì nằm liền với báo cáo, trước nút nộp
            const grading = (
              <fieldset disabled={!editable} className="contents">
                {!reporting && (
                  <Field
                    label="Bằng chứng"
                    hint="Văn bản đã ban hành, kết quả kiểm tra, số liệu giám sát. Lấy từ phần đầu mối đã nộp, sửa được trước khi chấm."
                    full
                  >
                    <DraftInput as="textarea" rows={3} {...text('evidence', 'bằng chứng')} />
                  </Field>
                )}
                {!reporting && hasReport(report) && (
                  <div className="callout-plain">
                    <ReportView value={report} />
                  </div>
                )}
                {!reporting && (editable || linked.length > 0) && (
                  <div className="field full">
                    <span className="field-label">Minh chứng để Phòng QLCL kiểm tra</span>
                    {linked.length > 0 && (
                      <ul className="rp-list">
                        {linked.map((d) => (
                          <li key={d.id} className="row-between">
                            <div>
                              <ProofName p={{ type: 'doc', docId: d.id }} />
                              <div className="muted small">
                                {personName(state, d.createdBy)}, {fmtDate(d.updatedAt || d.createdAt)}
                              </div>
                            </div>
                            {editable && (
                              <button type="button" className="icon-btn subtle" title="Gỡ" aria-label={`Gỡ ${d.title}`} onClick={() => set({ docIds: a.docIds.filter((x) => x !== d.id) })}>
                                <X size={15} />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {editable && (
                      <div className="chips">
                        <button type="button" className="btn sm" onClick={() => setDocModal(true)}>
                          <Plus size={13} /> Thêm tệp, đường dẫn
                        </button>
                        {unlinked.length > 0 && (
                          <Select className="doc-add" value="" aria-label="Chọn văn bản đã đăng ký" onChange={(e) => e.target.value && linkDoc(e.target.value)}>
                            <option value="">Chọn văn bản đã đăng ký</option>
                            <Options items={unlinked.map((d) => [d.id, d.title])} />
                          </Select>
                        )}
                      </div>
                    )}
                    <span className="field-hint">Phòng QLCL mở trực tiếp các mục này khi thẩm định hồ sơ.</span>
                  </div>
                )}
                {(a.method !== 'vanban' || a.sampleTotal > 0) && (
                  <>
                    <Field label="Kỳ, khu vực, nhóm hồ sơ lấy mẫu" full>
                      <DraftInput placeholder="VD: tháng 01/2027, khoa Nội và khoa Ngoại, hồ sơ bệnh án đã đóng" {...text('sampleScope', 'phạm vi lấy mẫu')} />
                    </Field>
                    <SampleCheck a={a} status={sample} onChange={set} onFiles={(id, fn) => api.setSampleFiles(state.activeRoundId, code, cr.no, id, fn)} editable={editable} />
                  </>
                )}
                {block && !tried && a.method && a.result !== 'khongdat' && (
                  <div className="callout small warn-callout" role="status">
                    <b>Chưa ghi Đạt được.</b> {block.text}
                  </div>
                )}
                {suggest && suggest !== a.result && (
                  <div className="callout small">
                    Gợi ý theo quy tắc chấm: <b>{RESULTS[suggest].label}</b>
                    {isHighRisk(risk) ? ' — nội dung chưa đáp ứng có nguy cơ Cao/Rất cao.' : ` — tỷ lệ mẫu đạt ${rateText(sampleRate)}.`}{' '}
                    {editable && (
                      <button type="button" className="btn sm" onClick={() => set({ result: suggest }, `Chấm tiêu chí ${code}.${cr.no}: ${RESULTS[suggest].label}`)}>
                        Áp dụng
                      </button>
                    )}
                  </div>
                )}
                {a.result === 'khongdat' && fixMissing && (
                  <div className="callout small warn-callout">
                    Đã lưu Không đạt. Ghi khoảng trống và mức nguy cơ thì mới gửi thẩm định được.{' '}
                    <button type="button" className="link-btn" onClick={() => setTab('fix')}>
                      Ghi khoảng trống →
                    </button>
                  </div>
                )}
              </fieldset>
            )
            return (
              <>
                <div className="crit-tabs">
                  <Tabs
                    value={tab}
                    onChange={setTab}
                    items={[
                      ['assess', 'Bằng chứng & chấm'],
                      [
                        'fix',
                        <>
                          Khắc phục
                          {risk && <span className={`badge r-${risk} tab-badge`}>{RISK[risk].label}</span>}
                          {fixMissing && <span className="tab-dot" title="Tiêu chí Không đạt chưa có đủ khoảng trống, nguy cơ" />}
                        </>,
                      ],
                      ['work', 'Việc & hỗ trợ', tasks.length + reqs.length || null],
                      ['log', 'Lịch sử'],
                    ]}
                  />
                </div>

                {tab === 'assess' && (
                  <div className={`crit-pane ${reporting ? 'crit-merged' : ''}`}>
                  {!reporting && method}
                  {reporting && (
                    <CritReport code={code} no={cr.no} method={method} methodLabel={METHODS[a.method]?.label}>
                      {editable && grading}
                    </CritReport>
                  )}
                  {!(reporting && editable) && grading}
                  {docModal && <DocModal doc={newDoc({ unitId: me.unitId, standards: [code] })} onClose={() => setDocModal(false)} onSaved={linkDoc} />}
                  </div>
                )}

                {tab === 'fix' &&
                  (!needFix && !showFix ? (
                    <div className="crit-pane fix-empty">
                      <span className="muted">
                        Tiêu chí đã Đạt — không cần kế hoạch khắc phục.
                        {hasFixData && ' Có dữ liệu nhập trước đó.'}
                      </span>
                      <button type="button" className="btn sm ghost" onClick={() => setShowFix(true)}>
                        {hasFixData ? 'Xem' : 'Vẫn nhập'}
                      </button>
                    </div>
                  ) : (
                    <fieldset disabled={!editable} className="crit-pane fix-steps">
                      <div className="fix-step">
                        <span className="step-n">1</span>
                        <div className="grow">
                          <div className="step-h">Khoảng trống so với yêu cầu</div>
                          <DraftInput as="textarea" rows={2} aria-label="Khoảng trống" placeholder="Chưa đáp ứng điều gì? VD: chưa có quy trình ban hành; tỷ lệ tuân thủ 6/10" {...text('gap', 'khoảng trống')} />
                        </div>
                      </div>
                      <div className="fix-step">
                        <span className="step-n">2</span>
                        <div className="grow">
                          <div className="step-h">Mức nguy cơ (Bảng 3)</div>
                          <div className="risk-row">
                            <Select aria-label="Tần suất" value={a.freq || ''} onChange={(e) => set({ freq: Number(e.target.value) || null })}>
                              <option value="">Tần suất xảy ra…</option>
                              <Options items={FREQ.map((f, i) => [i + 1, f])} />
                            </Select>
                            <span className="muted">×</span>
                            <Select aria-label="Hậu quả" value={a.impact || ''} onChange={(e) => set({ impact: Number(e.target.value) || null })}>
                              <option value="">Hậu quả nếu xảy ra…</option>
                              <Options items={IMPACT.map((f, i) => [i + 1, f])} />
                            </Select>
                            <span className="muted">=</span>
                            {risk ? <span className={`badge r-${risk}`}>Nguy cơ {RISK[risk].label}</span> : <span className="muted small">chọn cả hai</span>}
                          </div>
                          {a.impact && <div className="field-hint">{IMPACT_HINT[a.impact - 1]}</div>}
                        </div>
                      </div>
                      <div className="fix-step">
                        <span className="step-n">3</span>
                        <div className="grow">
                          <div className="step-h">Đề xuất khắc phục (không bắt buộc)</div>
                          <DraftInput as="textarea" rows={2} aria-label="Giải pháp khắc phục" placeholder="Làm gì để đạt? VD: xây dựng, trình ban hành quy trình; tập huấn; giám sát 10 mẫu/tháng" {...text('solution', 'giải pháp')} />
                          <div className="fix-plan-row">
                            <Field label="Người phụ trách">
                              <Select value={a.ownerId || ''} onChange={(e) => set({ ownerId: e.target.value || null }, `Phân công phụ trách khắc phục ${code}.${cr.no}`)}>
                                <option value="">{resp.focal ? `Đầu mối: ${personName(state, resp.focal)}` : '— Chưa chọn —'}</option>
                                {lead.length > 0 && (
                                  <optgroup label={unitName(state, resp.lead)}>
                                    <Options items={lead} />
                                  </optgroup>
                                )}
                                <optgroup label="Đơn vị khác">
                                  <Options items={others} />
                                </optgroup>
                              </Select>
                            </Field>
                            <Field label="Thời hạn khắc phục" hint={a.due ? (risk === 'ratcao' && daysLeft(a.due) > FIX_DAYS ? `Nguy cơ Rất cao: khi giao việc hạn chỉ tối đa ${FIX_DAYS} ngày` : '') : isHighRisk(risk) ? `Để trống: trong ${fixDays(state, risk)} ngày từ khi giao việc, vì nguy cơ ${RISK[risk].label}` : planDue ? `Để trống: theo hạn mục tiêu ${fmtDate(planDue)}` : ''}>
                              <DateInput value={a.due || ''} onChange={(e) => set({ due: e.target.value })} />
                            </Field>
                          </div>
                        </div>
                      </div>
                    </fieldset>
                  ))}

                {tab === 'work' && (
                  <div className="crit-pane">
                    <div className="row-between">
                      <b className="small">Công việc ({tasks.length})</b>
                      {!assignBlock(state, code, cr.no) && (
                        <button type="button" className="btn sm" onClick={onTask}>
                          <Plus size={14} /> Giao việc
                        </button>
                      )}
                    </div>
                    {tasks.length === 0 ? (
                      <div className="muted small">Chưa có công việc gắn với tiêu chí này.</div>
                    ) : (
                      <div className="crit-tasks">
                        {tasks.map((t) => (
                          <a key={t.id} href={`#/tasks?open=${t.id}`} className="list-row">
                            <span className="grow ellipsis">{t.title}</span>
                            <span className="small muted">{personName(state, t.assigneeId)}</span>
                            <span className="small muted nowrap">{t.due && fmtDate(t.due)}</span>
                            <StatusBadge status={t.status} overdue={isOverdue(t)} />
                          </a>
                        ))}
                      </div>
                    )}
                    <div className="row-between pane-sep">
                      <b className="small">Yêu cầu hỗ trợ ({reqs.length})</b>
                      {canRequestSupport(me, resp) && (
                        <button type="button" className="btn sm" onClick={() => setSupModal(true)}>
                          Nhờ khoa khác hỗ trợ
                        </button>
                      )}
                    </div>
                    {reqs.length === 0 ? <div className="muted small">Chưa có yêu cầu hỗ trợ.</div> : reqs.map((q) => <SupportRow key={q.id} q={q} compact />)}
                    {supModal && <SupportModal c={{ code, no: cr.no, lead: resp.lead, support: resp.support }} onClose={() => setSupModal(false)} />}
                  </div>
                )}

                {tab === 'log' && (
                  <div className="crit-pane">
                    <WorkLog code={code} no={cr.no} a={a} prev={prev} />
                  </div>
                )}
              </>
            )
          })()}
        </div>
      )}
    </div>
  )
}

function AssignModal({ code, onClose }) {
  const { state, api } = useStore()
  const a = assignmentOf(state, code)
  const [f, setF] = useState({ lead: a.lead || '', coop: a.coop || [], leader: leaderOf(state, code) || '', priority: a.priority, due: a.due || '', note: a.note || '' })
  const next = { ...f, lead: f.lead || null, priority: Number(f.priority) }
  const names = (ids) => ids.map((id) => unitName(state, id)).join(', ') || 'không có'
  const changed = [
    next.lead !== (a.lead || null) && `chủ trì ${unitName(state, a.lead)} → ${unitName(state, next.lead)}`,
    next.coop.join() !== (a.coop || []).join() && `phối hợp ${names(a.coop || [])} → ${names(next.coop)}`,
    next.leader !== (leaderOf(state, code) || '') && `lãnh đạo ${personName(state, a.leader)} → ${personName(state, next.leader)}`,
    next.priority !== a.priority && `ưu tiên ${a.priority} → ${next.priority}`,
    next.due !== (a.due || '') && `hạn ${fmtDate(stdDue(state, a))} → ${fmtDate(stdDue(state, next))}`,
  ].filter(Boolean)
  const needReason = changed.length > 0 && !f.note.trim()
  return (
    <Modal
      title={`Phân công tiêu chuẩn ${code}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!!f.lead && !f.leader && 'lãnh đạo chỉ đạo', needReason && 'lý do, căn cứ thay đổi')}
          onClick={() => {
            api.setOverride(code, next, `Cập nhật phân công tiêu chuẩn ${code}${changed.length ? `: ${changed.join('; ')}. Lý do: ${f.note.trim()}` : ''}`)
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <Field label="Đơn vị chủ trì" full>
          <Select value={f.lead} onChange={(e) => setF({ ...f, lead: e.target.value })}>
            <option value="">— Chưa xác định —</option>
            <Options items={state.units} />
          </Select>
        </Field>
        <div className="full">
          <PeoplePicker
            label="Đơn vị phối hợp"
            noun="khoa, phòng"
            people={state.units}
            exclude={[f.lead]}
            value={f.coop.filter((id) => id !== f.lead)}
            onChange={(coop) => setF({ ...f, coop })}
          />
        </div>
        <Field label="Lãnh đạo chỉ đạo *" hint={f.lead && !f.leader ? 'Giao khoa chủ trì thì phải phân lãnh đạo.' : ''}>
          <Select value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })}>
            <option value="">— Chưa phân —</option>
            <Options items={leadersOf(state)} />
          </Select>
        </Field>
        <Field label="Mức ưu tiên">
          <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
            <option value={1}>Ưu tiên 1</option>
            <option value={2}>Ưu tiên 2</option>
            <option value={3}>Ưu tiên 3</option>
          </Select>
        </Field>
        <Field label="Thời hạn riêng" hint={`Áp dụng cho mọi mức. Để trống: mỗi mức theo mốc ở Lộ trình, Mức 1 là ${fmtDate(stdDue(state, { priority: Number(f.priority) }))}`}>
          <DateInput value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
        </Field>
        <Field label={`Lý do, căn cứ thay đổi${changed.length ? ' *' : ''}`} full>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="VD: căn cứ Biên bản họp BCĐ số…" />
        </Field>
      </div>
    </Modal>
  )
}

// Dải phân công dưới tiêu đề mức / trong chi tiết tiêu chí
function RespStrip({ r, respKey, onEdit, level }) {
  const { state } = useStore()
  const me = useMe()
  const own = r.leadKey === respKey
  const canEdit = canSetLead(me) || canManageScope(me, r.lead)
  return (
    <div className={`resp-strip ${level ? 'is-level' : ''}`}>
      <span>
        <span className="muted">Chủ trì </span>
        <b>{r.lead ? unitName(state, r.lead) : 'Chưa xác định'}</b>
        <span className={`scope-tag ${own ? 'own' : ''}`}>{own ? 'riêng' : 'kế thừa'}</span>
      </span>
      <span>
        <span className="muted">Đầu mối </span>
        {r.focal ? <b>{personName(state, r.focal)}</b> : <span className="tone-text-warning-ink">chưa chỉ định</span>}
        {r.focal && r.focalKey !== respKey && <span className="scope-tag">kế thừa</span>}
      </span>
      {r.support.length > 0 && (
        <span className="ellipsis" title={r.support.map((u) => unitName(state, u)).join(', ')}>
          <span className="muted">Hỗ trợ </span>
          {r.support.map((u) => unitName(state, u)).join(', ')}
        </span>
      )}
      <span className="grow" />
      {own && <AckControl respKey={respKey} compact />}
      {canEdit && (
        <button className="btn sm ghost" onClick={() => onEdit(respKey)}>
          <UserCheck size={14} /> Phân công cả mức
        </button>
      )}
    </div>
  )
}
