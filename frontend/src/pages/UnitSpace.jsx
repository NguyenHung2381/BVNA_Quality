import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Check, Users, FileSpreadsheet, CalendarClock } from 'lucide-react'
import { useStore, useMe, canViewAll, canApproveWork, canManageScope, isUnitHead, unitName, personName, ROLES, assignmentOf } from '../store'
import { STANDARDS, phaseOf, fold } from '../data/catalog'
import { isUnsent, leadScopes, needsAck, networkOf, resolveResp, respAt, levelKey, critRespKey, scopeLabel, supportScopes } from '../lib/resp'
import { critsOf, isOverdue, fmtDate } from '../lib/rules'
import { allWork, WORK, WORK_FILTER, stdDue, workDone, workDue, supportOpen, supportOverdue, escalations, ESC_LEVEL, escTitle } from '../lib/work'
import { exportUnit } from '../lib/unitReport'
import { childrenOf, isHeadTask, waitingDelegation } from '../lib/taskflow'
import DataTable from '../components/DataTable'
import { Stat, Tabs, Empty, Avatar, Progress, SearchBox, Options, flip, Select } from '../components/ui'
import AckControl, { ReqNote, SupportAck } from '../components/AckControl'
import { FlowCard } from '../components/TaskFlow'
import { WorkBadge, WorkActions, WorkModal, DueText, SupportRow } from '../components/Work'

export default function UnitSpace({ query }) {
  const { state, api } = useStore()
  const me = useMe()
  const viewAll = canViewAll(me)
  const unit = (viewAll && query.get('u')) || me.unitId
  const canEdit = canManageScope(me, unit)
  const tab = query.get('tab') || 'lead'
  // Khoa, thẻ đang xem nằm ở địa chỉ nên bấm thông báo, liên kết là đổi theo. replace: nút Quay lại vẫn rời trang
  const view = (u, k) => window.location.replace(`#/unit?${u === me.unitId ? '' : `u=${u}&`}tab=${k}`)
  const setTab = (k) => view(unit, k)
  const [onlyGap, setOnlyGap] = useState(false)
  const [wf, setWf] = useState('')
  const [modal, setModal] = useState(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(() => new Set())
  const [sel, setSel] = useState(() => new Set())
  const [bulkFocal, setBulkFocal] = useState('')
  // tiêu chí, người đã chọn là của khoa đang xem: đổi khoa thì bỏ, tránh gán người của khoa khác
  const [selUnit, setSelUnit] = useState(unit)
  if (selUnit !== unit) {
    setSelUnit(unit)
    setSel(new Set())
    setBulkFocal('')
  }
  // còn phân công chưa chốt thì thẻ nằm dưới màn hình: kéo tới để thấy phần vừa mở
  const bar = useRef(null)
  const reveal = () =>
    requestAnimationFrame(() => {
      const r = bar.current?.getBoundingClientRect()
      if (r && (r.top < 0 || r.bottom > window.innerHeight - 200)) bar.current.scrollIntoView()
    })
  useEffect(() => {
    if (query.get('tab')) reveal()
  }, [query.get('tab')])
  const show = (k) => {
    setTab(k)
    reveal()
  }
  const showLead = (gap) => {
    setOnlyGap(gap)
    setWf('')
    setQ('')
    show('lead')
  }

  const crits = useMemo(() => allWork(state), [state])
  const mine = crits.filter((c) => c.lead === unit && c.applicable)
  const supported = crits.filter((c) => c.support.includes(unit) && c.applicable)
  const staff = state.people.filter((p) => p.unitId === unit)
  const [contact] = networkOf(state, unit)
  const scopes = useMemo(() => leadScopes(state).filter((s) => s.lead === unit), [state.resp, state.overrides, state.activeRoundId, unit])
  const toConfirm = scopes.filter((s) => s.ack?.status !== 'accepted' && !isUnsent(s)) // chưa gửi thì khoa chưa phải nhận
  const toAccept = toConfirm.filter(needsAck).map((s) => s.key)
  const supScopes = useMemo(() => supportScopes(state).filter((s) => s.unit === unit && s.ack?.status !== 'accepted'), [state.resp, state.overrides, state.activeRoundId, unit])
  const supWait = supScopes.filter((s) => !s.ack).map((s) => s.key)
  const withFocal = mine.filter((c) => c.focal).length
  const supIn = (state.support || []).filter((x) => x.toUnit === unit)
  const supOut = (state.support || []).filter((x) => x.fromUnit === unit)
  const [openIn, openOut] = [supIn, supOut].map((l) => l.filter(supportOpen).length)
  const waiting = waitingDelegation(state, unit)
  const assigned = state.tasks
    .filter((t) => t.unitId === unit && !t.parentId && (isHeadTask(state, t) || childrenOf(state.tasks, t.id).length))
    .sort((a, b) => (a.status === 'done') - (b.status === 'done') || waiting.includes(b) - waiting.includes(a) || (a.due || '9').localeCompare(b.due || '9'))
  const todo = {
    review: mine.filter((c) => c.status === 'review' && canApproveWork(state, me, c, c.w)),
    inbox: supIn.filter((x) => x.status === 'sent'),
    blockers: mine.filter((c) => c.w.blocker && !workDone(c.status)),
    rejected: supOut.filter((x) => x.status === 'rejected' && !x.arbitrated),
    esc: escalations(state, crits).filter((e) => e.unit === unit && e.kind !== 'blocker'),
  }
  const todoN = todo.review.length + todo.inbox.length + todo.blockers.length + todo.rejected.length + todo.esc.length + waiting.length

  const qq = fold(q.trim())
  const shown = mine.filter(
    (c) => (!onlyGap || !c.focal) && (!wf || (wf === 'overdue' ? c.overdue : c.status === wf)) && (!qq || `${c.code}.${c.no}`.startsWith(qq) || fold(`${c.code} ${c.std.title} ${c.no} ${c.text}`).includes(qq)),
  )
  const stds = STANDARDS.filter((s) => shown.some((c) => c.code === s.code))

  // ô chọn cả nhóm tiêu chí của một tiêu chuẩn hoặc một mức
  const selectAll = (cs, label) => {
    const keys = cs.map((c) => critRespKey(c.code, c.no))
    const on = keys.every((k) => sel.has(k))
    return (
      <input
        type="checkbox"
        checked={on}
        onChange={() =>
          setSel((x) => {
            const n = new Set(x)
            keys.forEach((k) => (on ? n.delete(k) : n.add(k)))
            return n
          })
        }
        aria-label={label}
      />
    )
  }
  const setFocal = (key, focal) => api.setResp(key, { focal: focal || null }, `${focal ? `Chỉ định ${personName(state, focal)} làm đầu mối` : 'Bỏ đầu mối'} ${scopeLabel(key)}`)

  const focalSelect = (key, value, inheritName, label) => (
    <Select className="focal-select" value={value || ''} disabled={!canEdit} onChange={(e) => setFocal(key, e.target.value)} aria-label={label}>
      <option value="">{inheritName ? `Kế thừa: ${inheritName}` : '— Chưa có đầu mối —'}</option>
      <Options items={staff} />
    </Select>
  )

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Không gian khoa: {unitName(state, unit)}</h1>
          <div className="muted">
            Đầu mối trực tiếp (Mạng lưới QLCL): {contact ? <b>{[contact.name, contact.phone].filter(Boolean).join(' · ')}</b> : <span className="tone-text-warning-ink">chưa có</span>}{' '}
            {canEdit && <a href="#/network">{contact ? 'Đổi' : 'Chỉ định'}</a>}
          </div>
        </div>
        <div className="head-actions">
          {viewAll && (
            <Select aria-label="Khoa đang xem" value={unit} onChange={(e) => view(e.target.value, tab)}>
              <Options items={state.units} />
            </Select>
          )}
          <button className="btn" onClick={() => exportUnit(state, unit)}>
            <FileSpreadsheet size={15} /> Xuất Excel khoa
          </button>
        </div>
      </div>

      <div className="stats">
        <Stat
          label="Mục tiêu chủ trì"
          value={mine.length}
          sub={`thuộc ${new Set(mine.map((c) => c.code)).size} tiêu chuẩn`}
          onClick={() => showLead(false)}
        />
        <Stat
          label="Đã có đầu mối"
          value={`${withFocal}/${mine.length}`}
          sub={!mine.length ? '—' : withFocal < mine.length ? `bấm để xem ${mine.length - withFocal} mục tiêu chưa có` : '100% mục tiêu'}
          tone={withFocal === mine.length && mine.length ? 'good' : 'warning-ink'}
          onClick={() => showLead(withFocal < mine.length)}
        />
        <Stat
          label="Cần xử lý"
          value={todoN}
          sub={
            [
              [todo.review.length, 'chờ duyệt'],
              [todo.inbox.length, 'yêu cầu mới'],
              [todo.blockers.length, 'vướng mắc'],
              [todo.esc.length, 'quá hạn'],
              [todo.rejected.length, 'yêu cầu bị từ chối'],
              [waiting.length, 'chưa phân công'],
            ]
              .filter(([n]) => n)
              .map((x) => x.join(' '))
              .join(' · ') || 'không có việc'
          }
          tone={todoN ? 'warning-ink' : 'muted'}
          onClick={() => show('todo')}
        />
        <Stat label="Chờ khoa xác nhận" value={toAccept.length} sub="nhận hoặc trả lại" tone={toAccept.length ? 'warning-ink' : 'muted'} />
        <Stat
          label="Yêu cầu hỗ trợ đang mở"
          value={openIn + openOut}
          sub={`khoa được nhờ ${openIn} · khoa đã nhờ ${openOut}`}
          onClick={() => show('support')}
        />
      </div>

      {toConfirm.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>Phân công chưa chốt ({toConfirm.length})</h3>
            {isUnitHead(me, { lead: unit }) && toAccept.length > 0 && (
              <button className="btn sm primary" onClick={() => api.ackResp(toAccept, 'accepted')}>
                <Check size={14} /> Nhận tất cả {toAccept.length} phạm vi
              </button>
            )}
          </div>
          <div className="list scroll-360">
            {toConfirm.map((s) => (
              <div key={s.key} className="list-row">
                <div className="grow">
                  <a href={`#/standards/${s.code}${s.no ? `?c=${s.no}` : ''}`}>
                    <b>{scopeLabel(s.key)}</b> <span className="muted small">{STANDARDS.find((x) => x.code === s.code)?.title}</span>
                  </a>
                  <div className="muted small">Hạn hoàn thành {fmtDate(s.no ? workDue(state, s.code, s.no).due : respAt(state, s.key).req.due || stdDue(state, assignmentOf(state, s.code), s.level))}</div>
                  {s.ack?.note && <div className="mw-note">{s.ack.status === 'kept' ? 'Phòng QLCL giữ nguyên' : 'Khoa trả lại'}: {s.ack.note}</div>}
                  <ReqNote req={respAt(state, s.key).req} />
                </div>
                <AckControl respKey={s.key} />
              </div>
            ))}
          </div>
        </section>
      )}

      {supScopes.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>Phân công hỗ trợ chưa chốt ({supScopes.length})</h3>
            {isUnitHead(me, { lead: unit }) && supWait.length > 0 && (
              <button className="btn sm primary" onClick={() => api.ackSupport(supWait, 'accepted')}>
                <Check size={14} /> Nhận tất cả {supWait.length} phạm vi
              </button>
            )}
          </div>
          <div className="list scroll-360">
            {supScopes.map((s) => (
              <div key={s.key} className="list-row">
                <div className="grow">
                  <a href={`#/standards/${s.code}${s.no ? `?c=${s.no}` : ''}`}>
                    <b>{scopeLabel(s.key)}</b> <span className="muted small">{STANDARDS.find((x) => x.code === s.code)?.title}</span>
                  </a>
                  <div className="muted small">{unitName(state, s.lead)} chủ trì</div>
                  {s.ack?.note && <div className="mw-note">Khoa từ chối: {s.ack.note}</div>}
                </div>
                <SupportAck respKey={s.key} unit={unit} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div ref={bar} className="unit-tabs">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ['todo', 'Cần xử lý', todoN],
            ['assigned', 'Nhiệm vụ được giao', assigned.filter((t) => t.status !== 'done').length],
            ['lead', 'Chủ trì', mine.length],
            ['support', 'Hỗ trợ', openIn + openOut],
            ['staff', 'Nhân sự', staff.length],
          ]}
        />
      </div>

      {tab === 'lead' && (
        <>
          <div className="filters card">
            <SearchBox value={q} onChange={setQ} placeholder="Tìm mã, nội dung tiêu chí…" />
            <label className="crit-only">
              <input type="checkbox" checked={onlyGap} onChange={(e) => setOnlyGap(e.target.checked)} /> Chỉ mục tiêu chưa có đầu mối
            </label>
            <Select value={wf} onChange={(e) => setWf(e.target.value)} aria-label="Lọc trạng thái thực hiện">
              <option value="">Mọi trạng thái thực hiện</option>
              <option value="overdue">Quá hạn</option>
              <Options items={WORK_FILTER.map((k) => [k, WORK[k].label])} />
            </Select>
            <span className="grow" />
            <button className="btn ghost sm" onClick={() => setOpen(new Set(stds.map((s) => s.code)))}>
              Mở tất cả
            </button>
            <button className="btn ghost sm" onClick={() => setOpen(new Set())}>
              Thu gọn
            </button>
          </div>

          {canEdit && sel.size > 0 && (
            <div className="bulk-bar card">
              <b>Đã chọn {sel.size} tiêu chí</b>
              <Select aria-label="Người đầu mối" value={bulkFocal} onChange={(e) => setBulkFocal(e.target.value)}>
                <option value="">Gán đầu mối…</option>
                <Options items={staff} />
              </Select>
              <button
                className="btn sm primary"
                disabled={!bulkFocal}
                onClick={() => {
                  api.bulkResp([...sel], { focal: bulkFocal }, `Chỉ định ${personName(state, bulkFocal)} làm đầu mối ${sel.size} tiêu chí`)
                  setSel(new Set())
                  setBulkFocal('')
                }}
              >
                Gán
              </button>
              <button className="btn sm" onClick={() => setModal({ mode: 'due', keys: [...sel] })}>
                <CalendarClock size={13} /> Đặt hạn
              </button>
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setSel(new Set())}>
                Bỏ chọn
              </button>
            </div>
          )}

          {staff.length <= 1 && canEdit && (
            <div className="banner inline">
              <Users size={16} /> Khoa mới có {staff.length} người trong hệ thống. Thêm nhân viên ở <a href="#/people">Tài khoản</a> để chỉ định đầu mối.
            </div>
          )}

          {stds.length === 0 && <Empty title={mine.length ? 'Không có mục tiêu phù hợp bộ lọc' : 'Khoa chưa chủ trì mục tiêu nào'} />}
          {stds.length > 0 && (
            <section className="card tight mx-card crit-table assign-table">
              <table className="table mx">
                <thead>
                  <tr>
                    {canEdit && <th className="mx-check" />}
                    <th>Tiêu chuẩn / mức / tiêu chí</th>
                    <th>Hạn</th>
                    <th>Trạng thái</th>
                    <th>Đầu mối</th>
                  </tr>
                </thead>
                <tbody>
                  {stds.map((s) => {
                    const cs = shown.filter((c) => c.code === s.code)
                    const all = mine.filter((c) => c.code === s.code)
                    const isOpen = open.has(s.code) || !!qq
                    const hasFocal = all.filter((c) => c.focal).length
                    const approved = all.filter((c) => workDone(c.status)).length
                    const overdue = all.filter((c) => c.overdue).length
                    const next = all.filter((c) => c.due && !workDone(c.status)).sort((x, y) => x.due.localeCompare(y.due))[0]
                    return (
                      <Fragment key={s.code}>
                        <tr className="mx-row d0 clickable" onClick={(e) => !e.target.closest('a, button, .mx-check') && setOpen(flip(s.code))}>
                          {canEdit && <td className="mx-check">{selectAll(cs, `Chọn tiêu chuẩn ${s.code}`)}</td>}
                          <td className="mx-name">
                            <div className="mx-name-in">
                              <button type="button" className="icon-btn subtle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Thu gọn' : 'Mở'} tiêu chuẩn ${s.code}`} onClick={() => setOpen(flip(s.code))}>
                                {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                              </button>
                              <a href={`#/standards/${s.code}`}>
                                <span className="code">{s.code}</span> {s.title}
                              </a>
                            </div>
                          </td>
                          <td className="nowrap">{next ? <DueText due={next.due} fromPlan={next.dueFromPlan} /> : <span className="muted">—</span>}</td>
                          <td className="nowrap">
                            {approved}/{all.length} đã duyệt
                            {overdue > 0 && <div className="small tone-text-critical">{overdue} quá hạn</div>}
                          </td>
                          <td className="mx-focal nowrap">
                            {hasFocal}/{all.length} có đầu mối
                            <Progress value={hasFocal / all.length} tone={hasFocal === all.length ? 'good' : 'blue'} />
                          </td>
                        </tr>
                        {isOpen &&
                          [1, 2, 3].map((l) => {
                            const lc = cs.filter((c) => c.level === l)
                            if (!lc.length) return null
                            const lr = resolveResp(state, s.code, l)
                            const lk = levelKey(s.code, l)
                            const assignment = assignmentOf(state, s.code)
                            return (
                              <Fragment key={l}>
                                <tr className="mx-row d1">
                                  {canEdit && <td className="mx-check">{selectAll(lc, `Chọn cả Mức ${l} của tiêu chuẩn ${s.code}`)}</td>}
                                  <td className="mx-name">
                                    <div className="mx-name-in">
                                      <div className="grow">
                                        <span className={`lv-pill lv${l}`}>Mức {l}</span>
                                        <div className="muted small mx-sub" title={s.levels[l]}>
                                          {s.levels[l]}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="small nowrap">
                                    Đợt {phaseOf(l, assignment.priority)}, hạn {fmtDate(stdDue(state, assignment, l))}
                                  </td>
                                  <td />
                                  <td className="mx-focal">
                                    {lr.lead === unit && (
                                      <label className="small">
                                        Đầu mối cả mức
                                        <br />
                                        {focalSelect(lk, state.resp?.[lk]?.focal, !state.resp?.[lk]?.focal && lr.focal ? personName(state, lr.focal) : null, `Đầu mối Mức ${l}`)}
                                      </label>
                                    )}
                                  </td>
                                </tr>
                                {lc.map((c) => {
                                  const k = critRespKey(s.code, c.no)
                                  const own = state.resp?.[k]?.focal
                                  const inherit = !own && c.focal ? personName(state, c.focal) : null
                                  return (
                                    <tr key={c.no} className={`mx-row d2 ${sel.has(k) ? 'row-active' : ''}`}>
                                      {canEdit && (
                                        <td className="mx-check">
                                          <input type="checkbox" checked={sel.has(k)} onChange={() => setSel(flip(k))} aria-label={`Chọn tiêu chí ${c.no}`} />
                                        </td>
                                      )}
                                      <td className="mx-name">
                                        <div className="mx-name-in">
                                          <a href={`#/standards/${s.code}?c=${c.no}`} title={c.text}>
                                            <span className="mx-crit">
                                              <b>{c.no}.</b> {c.text}
                                            </span>
                                          </a>
                                        </div>
                                      </td>
                                      <td className="nowrap">{!workDone(c.status) && <DueText due={c.due} fromPlan={c.dueFromPlan} />}</td>
                                      <td>
                                        <WorkBadge status={c.status} overdue={c.overdue} />
                                        {c.leadKey !== lk && c.leadKey !== s.code && <span className="scope-tag own">riêng</span>}
                                      </td>
                                      <td className="mx-focal">{focalSelect(k, own, inherit, `Đầu mối tiêu chí ${c.no}`)}</td>
                                    </tr>
                                  )
                                })}
                              </Fragment>
                            )
                          })}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      {tab === 'support' && (
        <>
          <div className="grid-2">
            <section className="card">
              <h3>Khoa được nhờ ({supIn.length})</h3>
              {supIn.length === 0 ? <Empty title="Chưa có yêu cầu hỗ trợ gửi đến khoa" /> : [...supIn].sort(supSort).map((x) => <SupportRow key={x.id} q={x} showStd />)}
            </section>
            <section className="card">
              <h3>Khoa đã nhờ ({supOut.length})</h3>
              {supOut.length === 0 ? (
                <Empty title="Khoa chưa gửi yêu cầu hỗ trợ nào">Đầu mối gửi yêu cầu từ chi tiết tiêu chí hoặc Việc của tôi.</Empty>
              ) : (
                [...supOut].sort(supSort).map((x) => <SupportRow key={x.id} q={x} showStd />)
              )}
            </section>
          </div>
          <h3>Khoa hỗ trợ theo phân công ({supported.length} tiêu chí)</h3>
          <DataTable
            stt
            rows={STANDARDS.filter((s) => supported.some((c) => c.code === s.code)).map((s) => ({ s, cs: supported.filter((c) => c.code === s.code) }))}
            rowKey={({ s }) => s.code}
            resetKey={unit}
            noun="tiêu chuẩn"
            empty="Khoa chưa được nhờ hỗ trợ tiêu chí nào"
            cols={[
              {
                head: 'Tiêu chuẩn',
                cell: ({ s }) => (
                  <a href={`#/standards/${s.code}`}>
                    <span className="code">{s.code}</span> {s.title}
                  </a>
                ),
              },
              { head: 'Khoa chủ trì', cell: ({ cs }) => [...new Set(cs.map((c) => c.lead))].map((u) => unitName(state, u)).join(', ') },
              { head: 'Đầu mối bên chủ trì', cell: ({ cs }) => [...new Set(cs.map((c) => c.focal).filter(Boolean))].map((f) => personName(state, f)).join(', ') || <span className="muted">Chưa có</span> },
              {
                head: 'Phạm vi hỗ trợ',
                className: 'nowrap',
                cell: ({ s, cs }) => (
                  <>
                    {cs.length === critsOf(s, state.overrides, state.activeRoundId).length ? 'Cả tiêu chuẩn' : `${cs.length} tiêu chí`} · Mức {[1, 2, 3].filter((l) => cs.some((c) => c.level === l)).join(', ')}
                  </>
                ),
              },
            ]}
          />
        </>
      )}

      {tab === 'assigned' &&
        (assigned.length === 0 ? (
          <Empty title="Khoa chưa có nhiệm vụ được giao">Nhiệm vụ Ban Giám đốc, Phòng QLCL giao cho trưởng khoa sẽ hiện ở đây để phân công tiếp.</Empty>
        ) : (
          assigned.map((t) => <FlowCard key={t.id} task={t} />)
        ))}

      {tab === 'todo' && (
        <>
          {waiting.length > 0 && (
            <div className="banner inline">
              <Users size={16} /> {waiting.length} nhiệm vụ cấp trên giao chưa phân công cho tổ trưởng, nhân viên.{' '}
              <button className="link-btn" onClick={() => setTab('assigned')}>
                Phân công ngay →
              </button>
            </div>
          )}
          {todoN === 0 && (
            <Empty icon={Check} title="Không có việc cần xử lý">
              Chưa có bằng chứng chờ duyệt, yêu cầu hỗ trợ mới hay việc quá hạn.
            </Empty>
          )}
          {todo.review.length > 0 && (
            <section className="card">
              <h3>Chờ duyệt bằng chứng ({todo.review.length})</h3>
              <div className="list">
                {todo.review.map((c) => (
                  <CritLine key={c.key} c={c} state={state} onModal={setModal} extra={
                      <>
                        {c.w.evidence && <span>Bằng chứng: {c.w.evidence}</span>}
                        <button type="button" className="link-btn" onClick={() => setModal({ mode: 'submit', c })}>
                          Xem báo cáo{c.w.report?.proofs?.length ? `, ${c.w.report.proofs.length} minh chứng` : ''}
                        </button>
                      </>
                    } />
                ))}
              </div>
            </section>
          )}
          {todo.inbox.length > 0 && (
            <section className="card">
              <h3>Yêu cầu hỗ trợ mới ({todo.inbox.length})</h3>
              {todo.inbox.map((x) => (
                <SupportRow key={x.id} q={x} showStd />
              ))}
            </section>
          )}
          {todo.blockers.length > 0 && (
            <section className="card">
              <h3>Vướng mắc được báo ({todo.blockers.length})</h3>
              <div className="list">
                {todo.blockers.map((c) => (
                  <CritLine
                    key={c.key}
                    c={c}
                    state={state}
                    onModal={setModal}
                    extra={
                      <>
                        <span className="tone-text-critical">
                          {c.w.blocker.text} — {personName(state, c.w.blocker.by)}
                        </span>
                        {canEdit && (
                          <button className="link-btn" onClick={() => api.setWork(c.key, { blocker: null }, `Gỡ vướng mắc ${c.code} · tiêu chí ${c.no}`)}>
                            Đánh dấu đã gỡ
                          </button>
                        )}
                      </>
                    }
                  />
                ))}
              </div>
            </section>
          )}
          {todo.esc.length > 0 && (
            <>
              <h3>Quá hạn ({todo.esc.length})</h3>
              <EscTable rows={todo.esc} state={state} resetKey={unit} />
            </>
          )}
          {todo.rejected.length > 0 && (
            <section className="card">
              <h3>Yêu cầu hỗ trợ của khoa bị từ chối ({todo.rejected.length})</h3>
              <div className="muted small">Phòng QLCL sẽ phân xử: yêu cầu khoa kia thực hiện hoặc đồng ý từ chối.</div>
              {todo.rejected.map((x) => (
                <SupportRow key={x.id} q={x} showStd />
              ))}
            </section>
          )}
          {mine.length - withFocal > 0 && (
            <div className="banner inline">
              <Users size={16} /> Còn {mine.length - withFocal} mục tiêu chưa có đầu mối.{' '}
              <button className="link-btn" onClick={() => showLead(true)}>
                Chỉ định ngay →
              </button>
            </div>
          )}
        </>
      )}

      {tab === 'staff' && (
        <>
          <DataTable
            stt
            rows={staff.map((p) => {
              const fc = mine.filter((c) => c.focal === p.id)
              const open = state.tasks.filter((t) => t.assigneeId === p.id && t.status !== 'done')
              const sp = supIn.filter((x) => x.assigneeId === p.id && x.status === 'accepted')
              return { p, fc, open, sp, late: open.filter(isOverdue).length + fc.filter((c) => c.overdue).length + sp.filter(supportOverdue).length }
            })}
            rowKey={({ p }) => p.id}
            resetKey={unit}
            noun="người"
            empty="Khoa chưa có nhân sự"
            cols={[
              {
                head: 'Nhân sự',
                cell: ({ p }) => (
                  <span className="row-gap">
                    <Avatar name={p.name} size={24} />
                    <span>
                      {p.name}
                      <div className="muted small">{p.title}</div>
                    </span>
                  </span>
                ),
              },
              { head: 'Vai trò', cell: ({ p }) => ROLES[p.role]?.label },
              { head: 'Mục tiêu đầu mối', className: 'num', cell: ({ fc }) => fc.length || <span className="muted">0</span> },
              { head: 'Đã duyệt', className: 'num', cell: ({ fc }) => fc.filter((c) => workDone(c.status)).length },
              { head: 'Việc đang mở', className: 'num', cell: ({ open }) => open.length },
              { head: 'Hỗ trợ được cử', className: 'num', cell: ({ sp }) => sp.length },
              { head: 'Quá hạn', className: 'num', cell: ({ late }) => <span className={late ? 'tone-text-critical' : ''}>{late}</span> },
            ]}
          />
          {mine.length - withFocal > 0 && <p className="muted small">Còn {mine.length - withFocal} mục tiêu chưa có đầu mối.</p>}
        </>
      )}
      {modal && <WorkModal {...modal} onClose={() => setModal(null)} />}
    </div>
  )
}

const supSort = (a, b) => (supportOpen(b) ? 1 : 0) - (supportOpen(a) ? 1 : 0) || (a.due || '').localeCompare(b.due || '')

// Một dòng mục tiêu kèm thao tác (dùng trong Cần xử lý)
function CritLine({ c, state, onModal, extra }) {
  return (
    <div className="my-row">
      <div className="grow">
        <a href={`#/standards/${c.code}?c=${c.no}`} className="my-title">
          <span className="code">{c.code}</span> <span className={`lv-pill lv${c.level}`}>M{c.level}</span> <b>{c.no}.</b> {c.text}
        </a>
        <div className="muted small support-meta">
          <WorkBadge status={c.status} overdue={c.overdue} />
          <span>Đầu mối: {c.focal ? personName(state, c.focal) : '—'}</span>
          <DueText due={c.due} fromPlan={c.dueFromPlan} done={workDone(c.status)} />
          {extra}
        </div>
      </div>
      <WorkActions c={c} onModal={onModal} />
    </div>
  )
}

// Bảng việc quá hạn kèm cấp đã báo
export function EscTable({ rows, state, showUnit, resetKey }) {
  return (
    <DataTable
      stt
      rows={rows}
      rowKey={(e) => e.kind + e.key}
      resetKey={resetKey}
      noun="việc"
      empty="Không có việc quá hạn hay vướng mắc"
      cols={[
        { head: 'Loại', className: 'nowrap', cell: escTitle },
        {
          head: 'Nội dung',
          cell: (e) => (
            <a href={`#${e.to}`} className="esc-title">
              {e.title}
            </a>
          ),
        },
        ...(showUnit ? [{ head: 'Khoa', cell: (e) => unitName(state, e.unit) }] : []),
        { head: 'Người giữ', cell: (e) => (e.person ? personName(state, e.person) : '—') },
        { head: 'Hạn', className: 'nowrap', cell: (e) => fmtDate(e.due) },
        { head: 'Trễ', className: 'num nowrap', cell: (e) => e.kind !== 'blocker' && <span className="tone-text-critical">{e.days} ngày</span> },
        {
          head: 'Đã báo đến',
          cell: (e) => (
            <span className={`badge ${ESC_LEVEL[e.level].cls}`}>
              {ESC_LEVEL[e.level].label}
              {e.level === 3 && e.leader ? `: ${personName(state, e.leader)}` : ''}
            </span>
          ),
        },
      ]}
    />
  )
}
