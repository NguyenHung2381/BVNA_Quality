import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, UserCheck, X, Send } from 'lucide-react'
import { useStore, useMe, canSetLead, canManageScope, unitName, personName } from '../store'
import { STANDARDS, META, fold, CHAPTER_OPTIONS } from '../data/catalog'
import { configOf } from '../lib/config'
import { RESP_MISSING, isUnsent, respAt, leadScopes, leaderOf, leadersOf, needsAck, respProgress, resolveResp, levelKey, critRespKey, scopeLabel, parseKey, supportScopes } from '../lib/resp'
import { allWork, workDone, workloadMap } from '../lib/work'
import { visibleCodes } from '../lib/view'
import { WorkBadge, DueText, SupportRow } from '../components/Work'
import { ask, say, NoteModal, Stat, Empty, SearchBox, Options, PageHead, flip, Select } from '../components/ui'
import RespModal from '../components/RespModal'
import AckControl, { SupportUnits } from '../components/AckControl'
import { Pager, usePaging } from '../components/DataTable'

const GAPS = [
  ['', 'Mọi trạng thái'],
  ['todo', 'Chưa đủ phân công'],
  ['nofocal', 'Còn tiêu chí chưa có đầu mối'],
  ['noleader', 'Chưa có lãnh đạo chỉ đạo'],
  ['unsent', 'Có phạm vi chưa gửi cho khoa'],
  ['pending', 'Có phạm vi chờ nhận'],
  ['transfer', 'Có phần khoa trả lại'],
  ['split', 'Có mức / tiêu chí tách riêng'],
  ['review', 'Có tiêu chí chờ duyệt / thẩm định / phê duyệt'],
  ['overdue', 'Có tiêu chí quá hạn'],
  ['blocker', 'Có vướng mắc'],
]

export default function Assign({ query }) {
  const { state, api } = useStore()
  const me = useMe()
  const admin = canSetLead(me)
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState(query?.get('u') || '')
  const [chapter, setChapter] = useState('')
  const [gap, setGap] = useState(query?.get('gap') || '')
  const [openStd, setOpenStd] = useState(() => new Set())
  const [openLv, setOpenLv] = useState(() => new Set())
  const [sel, setSel] = useState(() => new Set())
  const [respKey, setRespKey] = useState(null)
  const [bulkLead, setBulkLead] = useState('')
  const [bulkLeader, setBulkLeader] = useState('')
  const [bulkSupport, setBulkSupport] = useState('')
  const [view, setView] = useState(query?.get('view') || 'table')
  const show = (g) => (setGap(g), setView('table')) // ô số liệu, nút đầu trang: về bảng đã lọc

  const seen = useMemo(() => visibleCodes(state, me), [state, me])
  const crits = useMemo(() => allWork(state).filter((c) => seen.has(c.code)), [state, seen])
  const scopes = useMemo(() => leadScopes(state).filter((s) => seen.has(s.code)), [state.resp, state.overrides, state.activeRoundId, seen])
  const declined = useMemo(() => (admin ? supportScopes(state).filter((s) => s.ack?.status === 'rejected') : []), [state.resp, state.overrides, state.activeRoundId, admin])
  const byStd = useMemo(() => {
    const m = {}
    for (const c of crits) (m[c.code] ||= []).push(c)
    return m
  }, [crits])
  const missing = useMemo(() => Object.fromEntries(respProgress(state, state.activeRoundId).left.map((x) => [x.code, x.missing])), [state])
  const showMissing = gap === 'todo' || state.rounds.find((r) => r.id === state.activeRoundId)?.kind === 'assign'
  const scopesByStd = useMemo(() => {
    const m = {}
    for (const s of scopes) (m[s.code] ||= []).push(s)
    return m
  }, [scopes])

  const isSplit = (s) => s.scope !== 'std' && s.lead !== resolveResp(state, s.code).lead
  const unsent = scopes.filter((s) => isUnsent(s) && (!unit || s.lead === unit))
  const totals = {
    crit: crits.length,
    focal: crits.filter((c) => c.focal).length,
    unsent: unsent.filter((s) => leaderOf(state, s.code)),
    noLeader: unsent.filter((s) => !leaderOf(state, s.code)).length, // phải có lãnh đạo chỉ đạo mới gửi được
    pending: scopes.filter(needsAck).length,
    transfer: scopes.filter((s) => s.ack?.status === 'transfer'),
    split: scopes.filter(isSplit).length,
  }
  const m1 = crits.filter((c) => c.level === 1 && c.applicable)
  const m1Rate = m1.length ? m1.filter((c) => c.focal).length / m1.length : 0
  const rejected = (state.support || []).filter((x) => x.status === 'rejected' && !x.arbitrated)

  const qq = fold(q.trim())
  const rows = STANDARDS.filter((s) => {
    if (!seen.has(s.code)) return false
    const cs = byStd[s.code]
    if (!cs) return false // không tiêu chí nào áp dụng trong kỳ
    const sc = scopesByStd[s.code] || []
    if (chapter && String(s.chapter) !== chapter) return false
    if (qq && !fold(`${s.code} ${s.title}`).includes(qq)) return false
    if (unit && !cs.some((c) => c.lead === unit || c.support.includes(unit))) return false
    if (gap === 'todo' && !missing[s.code]) return false
    if (gap === 'nofocal' && cs.every((c) => c.focal)) return false
    if (gap === 'noleader' && leaderOf(state, s.code)) return false
    if (gap === 'unsent' && !sc.some(isUnsent)) return false
    if (gap === 'pending' && !sc.some(needsAck)) return false
    if (gap === 'transfer' && !sc.some((x) => x.ack?.status === 'transfer')) return false
    if (gap === 'split' && !sc.some(isSplit)) return false
    if (gap === 'review' && !cs.some((c) => ['review', 'sent', 'inflow', 'passed'].includes(c.status))) return false
    if (gap === 'overdue' && !cs.some((c) => c.overdue)) return false
    if (gap === 'blocker' && !cs.some((c) => c.w.blocker && !workDone(c.status))) return false
    return true
  })
  const { top, from, perPage, pager } = usePaging(rows.length, JSON.stringify([q, unit, chapter, gap]))

  const selKeys = [...sel]
  const [askLead, setAskLead] = useState(false)

  // tiêu chuẩn là cấp trên cùng, không có gì để kế thừa
  const leadKeys = bulkLead === '__inherit' ? selKeys.filter((k) => parseKey(k).scope !== 'std') : selKeys
  const noParent = selKeys.length - leadKeys.length
  const needLeader = !!bulkLead && bulkLead !== '__inherit' && !bulkLeader && selKeys.some((k) => !leaderOf(state, parseKey(k).code))
  const applyLead = (reason) => {
    const what = [bulkLead && `khoa chủ trì ${bulkLead === '__inherit' ? '(về kế thừa)' : unitName(state, bulkLead)}`, bulkLeader && `lãnh đạo chỉ đạo ${personName(state, bulkLeader)}`].filter(Boolean)
    api.bulkResp(
      bulkLeader ? selKeys : leadKeys,
      (k) => ({ ...(bulkLead && leadKeys.includes(k) && { lead: bulkLead === '__inherit' ? null : bulkLead }), ...(bulkLeader && { leader: bulkLeader }) }),
      `Giao ${what.join(', ')} cho ${(bulkLeader ? selKeys : leadKeys).length} mục. Lý do: ${reason}`,
    )
    setBulkLead('')
    setBulkLeader('')
    setSel(new Set())
  }
  const applySupport = () => {
    if (!bulkSupport) return
    const keys = selKeys.filter((k) => {
      const r = respAt(state, k)
      return r.lead !== bulkSupport && !r.support.includes(bulkSupport)
    })
    if (keys.length < selKeys.length) say(`Bỏ qua ${selKeys.length - keys.length} mục vì ${unitName(state, bulkSupport)} đang chủ trì hoặc đã hỗ trợ.`)
    if (keys.length) api.bulkResp(
      keys,
      (k, d) => {
        const p = parseKey(k)
        const cur = p.scope === 'std' ? resolveResp(d, k).support : d.resp?.[k]?.support || []
        return { support: [...new Set([...cur, bulkSupport])] }
      },
      `Thêm khoa hỗ trợ ${unitName(state, bulkSupport)} cho ${keys.length} mục`,
    )
    setBulkSupport('')
    setSel(new Set())
  }

  const row = ({ k, depth, label, sub, r, expand, expanded, onExpand, focalCount, group }) => {
    const canAssign = admin || canManageScope(me, r.lead)
    const open = canAssign ? () => setRespKey(k) : onExpand // người chỉ xem thì mở rộng dòng
    return (
      <tr
        key={k}
        className={`mx-row d${depth} ${sel.has(k) ? 'row-active' : ''} ${open ? 'clickable' : ''}`}
        // Hộp trả lại, xử lý của AckControl nằm trong dòng nên bấm trong hộp đó cũng nổi lên đây
        onClick={open && ((e) => !e.target.closest('a, button, .mx-check, .modal-back') && open())}
      >
        <td className="mx-check">{admin && <input type="checkbox" checked={sel.has(k)} onChange={() => setSel(flip(k))} aria-label={`Chọn ${scopeLabel(k)}`} />}</td>
        <td className="mx-name">
          <div className="mx-name-in">
            {expand ? (
              <button className="icon-btn subtle" onClick={onExpand} aria-label={expanded ? 'Thu gọn' : 'Mở'}>
                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            ) : (
              <span className="mx-spacer" />
            )}
            <div className="grow">
              {label}
              {sub && <div className="muted small mx-sub">{sub}</div>}
            </div>
          </div>
        </td>
        <td className="mx-lead" data-label="Khoa chủ trì">
          <span className={r.leadKey === k ? '' : 'mx-inherit'}>{r.lead ? unitName(state, r.lead) : <span className="tone-text-warning-ink">Chưa có</span>}</span>
          {r.leadKey === k && depth > 0 && <span className="scope-tag own">riêng</span>}
          {depth === 0 && (
            <div className="small">
              {leaderOf(state, k) ? <span className="muted">Lãnh đạo: {personName(state, leaderOf(state, k))}</span> : <span className="tone-text-warning-ink">Chưa có lãnh đạo chỉ đạo</span>}
            </div>
          )}
        </td>
        <td className="mx-ack" data-label="Xác nhận">{r.leadKey === k || r.ackKey === k ? <AckControl respKey={k} compact /> : <span className="muted small">theo cấp trên</span>}</td>
        <td className="mx-focal" data-label="Đầu mối">{r.focal ? <span className={r.focalKey === k ? '' : 'mx-inherit'}>{personName(state, r.focal)}</span> : <span className="muted">—</span>}</td>
        <td className="mx-support" data-label="Khoa hỗ trợ">
          <SupportUnits respKey={k} />
        </td>
        <td className="mx-prog" data-label="Tiến độ">
          {depth === 2 && (
            <div className="mx-work">
              <WorkBadge status={r.status} overdue={r.overdue} />
              {r.focal && !workDone(r.status) && <DueText due={r.due} fromPlan={r.dueFromPlan} />}
            </div>
          )}
          {focalCount && (
            <>
              <div className="nowrap" title={`${focalCount[0]}/${focalCount[1]} tiêu chí có đầu mối`}>
                {focalCount[0]}/{focalCount[1]} đầu mối
              </div>
              {group.some((c) => workDone(c.status)) && <div className="small muted">{group.filter((c) => workDone(c.status)).length} đã duyệt</div>}
              {group.some((c) => c.overdue) && <div className="small tone-text-critical">{group.filter((c) => c.overdue).length} quá hạn</div>}
            </>
          )}
        </td>
        <td className="mx-act">
          {canAssign && (
            <button className="icon-btn subtle mx-assign" onClick={() => setRespKey(k)} aria-label={`Phân công ${scopeLabel(k)}`} title="Phân công">
              <UserCheck size={15} />
            </button>
          )}
        </td>
      </tr>
    )
  }

  return (
    <div className="page">
      <PageHead
        title="Phân công"
        sub={
          <>
            Phân công ở tiêu chuẩn dùng chung cho mọi mức, tiêu chí bên trong; chỉ ghi riêng khi cần giao khác.
          </>
        }
      >
        {admin && unsent.length > 0 && (
          <div className="head-actions">
            {totals.noLeader > 0 && (
              <button type="button" className="btn" onClick={() => show('noleader')}>
                {totals.noLeader} phân công chưa có lãnh đạo, chưa gửi được
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={!totals.unsent.length}
              onClick={async () => (await ask('Gửi phân công', `Gửi ${totals.unsent.length} phân công cho ${unit ? unitName(state, unit) : 'các khoa'}? Mỗi khoa ${configOf(state).ack ? `có ${configOf(state).days.ack} ngày làm việc để nhận hoặc trả lại` : 'làm được ngay, không cần bấm nhận'}.`)) && api.sendResp(totals.unsent.map((s) => s.key))}
            >
              <Send size={15} /> Gửi {totals.unsent.length} phân công{unit && ' của khoa đang lọc'}
            </button>
          </div>
        )}
      </PageHead>

      <div className="stats">
        <Stat
          label="Tiêu chí có đầu mối"
          value={`${totals.focal.toLocaleString('vi-VN')}/${totals.crit.toLocaleString('vi-VN')}`}
          sub="người cụ thể chịu trách nhiệm"
          onClick={() => show('nofocal')}
        />
        <Stat label="Phạm vi chờ khoa nhận" value={totals.pending} sub={totals.unsent.length ? `${totals.unsent.length} phạm vi chưa gửi` : 'khoa chủ trì chưa xác nhận'} tone="warning-ink" onClick={() => show('pending')} />
        <Stat label="Khoa trả lại" value={totals.transfer.length} sub="chờ QLCL xử lý" tone="critical" onClick={() => show('transfer')} />
        <Stat label="Mức / tiêu chí tách riêng" value={totals.split} sub="giao khác khoa của tiêu chuẩn" onClick={() => show('split')} />
        <Stat
          label="Mức 1 có đầu mối"
          value={`${Math.round(m1Rate * 100)}%`}
          sub={`chỉ tiêu ≥ 90% trước tự đánh giá nền 28/02/2027`}
          tone={m1Rate >= 0.9 ? 'good' : 'warning-ink'}
          onClick={() => show('nofocal')}
        />
      </div>

      {admin && rejected.length > 0 && (
        <section className="card">
          <h3>Yêu cầu hỗ trợ bị từ chối — cần QLCL phân xử ({rejected.length})</h3>
          {rejected.map((x) => (
            <SupportRow key={x.id} q={x} showStd />
          ))}
        </section>
      )}

      <div className="row-between view-switch">
        <div className="seg-ctl">
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
            Bảng phân công
          </button>
          <button className={view === 'heat' ? 'on' : ''} onClick={() => setView('heat')}>
            Bản đồ tải việc
          </button>
        </div>
      </div>
      {view === 'heat' && <HeatMap state={state} list={crits} onPick={(u) => (setUnit(u), setView('table'))} />}
      {view === 'table' && (
        <>
          {totals.transfer.length > 0 && (
            <section className="card">
              <h3>Khoa trả lại, chờ xử lý ({totals.transfer.length})</h3>
              <div className="list">
                {totals.transfer.map((s) => (
                  <div key={s.key} className="list-row">
                    <span className="grow">
                      <b>{scopeLabel(s.key)}</b> · {unitName(state, s.lead)}
                      {s.ack.to && (
                        <>
                          , gợi ý <b>{unitName(state, s.ack.to)}</b>
                        </>
                      )}
                      <div className="muted small">
                        {personName(state, s.ack.by)}: {s.ack.note}
                      </div>
                    </span>
                    <AckControl respKey={s.key} compact />
                  </div>
                ))}
              </div>
            </section>
          )}

          {declined.length > 0 && (
            <section className="card">
              <h3>Khoa từ chối hỗ trợ ({declined.length})</h3>
              <div className="list">
                {declined.map((s) => (
                  <div key={`${s.key}/${s.unit}`} className="list-row">
                    <span className="grow">
                      <b>{scopeLabel(s.key)}</b> · {unitName(state, s.unit)}
                      <div className="muted small">
                        {personName(state, s.ack.by)}: {s.ack.note}
                      </div>
                    </span>
                    <button type="button" className="btn sm" onClick={() => setRespKey(s.key)}>
                      Đổi khoa hỗ trợ
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="filters card">
            <SearchBox value={q} onChange={setQ} placeholder="Tìm mã hoặc tên tiêu chuẩn…" />
            <Select aria-label="Lọc theo khoa" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">Mọi khoa</option>
              <Options items={state.units} />
            </Select>
            <Select aria-label="Lọc theo chương" value={chapter} onChange={(e) => setChapter(e.target.value)}>
              <option value="">Mọi chương</option>
              <Options items={CHAPTER_OPTIONS} />
            </Select>
            <Select aria-label="Lọc theo trạng thái" value={gap} onChange={(e) => setGap(e.target.value)}>
              <Options items={GAPS} />
            </Select>
            {(q || unit || chapter || gap) && (
              <button className="btn ghost sm" onClick={() => (setQ(''), setUnit(''), setChapter(''), setGap(''))}>
                <X size={14} /> Bỏ lọc
              </button>
            )}
            <span className="grow" />
            <span className="muted small">{rows.length} tiêu chuẩn</span>
          </div>

          {admin && sel.size > 0 && (
            <div className="bulk-bar card">
              <b>Đã chọn {sel.size}</b>
              <Select aria-label="Khoa chủ trì" value={bulkLead} onChange={(e) => setBulkLead(e.target.value)}>
                <option value="">Giao khoa chủ trì…</option>
                <option value="__inherit">↺ Về kế thừa (bỏ tách riêng)</option>
                <Options items={state.units} />
              </Select>
              <Select aria-label="Lãnh đạo chỉ đạo" value={bulkLeader} onChange={(e) => setBulkLeader(e.target.value)} title="Lãnh đạo chỉ đạo ghi cho cả tiêu chuẩn của mục đã chọn">
                <option value="">Giao lãnh đạo chỉ đạo…</option>
                <Options items={leadersOf(state)} />
              </Select>
              <button className="btn sm primary" disabled={((!bulkLead || !leadKeys.length) && !bulkLeader) || needLeader} onClick={() => setAskLead(true)}>
                Áp dụng
              </button>
              {needLeader && <span className="small tone-text-warning-ink">Có tiêu chuẩn chưa có lãnh đạo, chọn lãnh đạo chỉ đạo trước.</span>}
              {noParent > 0 && <span className="small tone-text-warning-ink">{noParent} tiêu chuẩn giữ nguyên khoa chủ trì: chỉ mức, tiêu chí mới về kế thừa được.</span>}
              <Select aria-label="Khoa hỗ trợ" value={bulkSupport} onChange={(e) => setBulkSupport(e.target.value)}>
                <option value="">Thêm khoa hỗ trợ…</option>
                <Options items={state.units} />
              </Select>
              <button className="btn sm" disabled={!bulkSupport} onClick={applySupport}>
                Thêm
              </button>
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => setSel(new Set())}>
                Bỏ chọn
              </button>
            </div>
          )}

          <section className="card tight mx-card crit-table assign-table" ref={top}>
            {rows.length === 0 ? (
              <Empty title="Không có tiêu chuẩn phù hợp bộ lọc" />
            ) : (
              <table className="table mx resp">
                <thead>
                  <tr>
                    <th className="mx-check" />
                    <th>Tiêu chuẩn / mức / tiêu chí</th>
                    <th>Khoa chủ trì</th>
                    <th>Xác nhận</th>
                    <th>Đầu mối</th>
                    <th>Khoa hỗ trợ</th>
                    <th>Tiến độ</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(from, from + perPage).map((s) => {
                    const cs = byStd[s.code]
                    const so = openStd.has(s.code)
                    return (
                      <Fragment key={s.code}>
                        {row({
                          k: s.code,
                          depth: 0,
                          r: resolveResp(state, s.code),
                          label: (
                            <span className="mx-title">
                              <span className="code">{s.code}</span> {s.title}
                            </span>
                          ),
                          sub: showMissing && missing[s.code] && `Còn thiếu: ${missing[s.code].map((k) => RESP_MISSING[k]).join(', ')}`,
                          expand: true,
                          expanded: so,
                          onExpand: () => setOpenStd(flip(s.code)),
                          focalCount: [cs.filter((c) => c.focal).length, cs.length],
                          group: cs,
                        })}
                        {so &&
                          [1, 2, 3].map((l) => {
                            const lc = cs.filter((c) => c.level === l)
                            if (!lc.length) return null
                            const lk = levelKey(s.code, l)
                            const lo = openLv.has(lk)
                            return (
                              <Fragment key={lk}>
                                {row({
                                  k: lk,
                                  depth: 1,
                                  r: resolveResp(state, s.code, l),
                                  label: <span className={`lv-pill lv${l}`}>Mức {l}</span>,
                                  sub: s.levels[l],
                                  expand: true,
                                  expanded: lo,
                                  onExpand: () => setOpenLv(flip(lk)),
                                  focalCount: [lc.filter((c) => c.focal).length, lc.length],
                                  group: lc,
                                })}
                                {lo &&
                                  lc.map((c) =>
                                    row({
                                      k: critRespKey(s.code, c.no),
                                      depth: 2,
                                      r: c,
                                      label: (
                                        <span className="mx-crit" title={c.text}>
                                          <b>{c.no}.</b> {c.text}
                                        </span>
                                      ),
                                    }),
                                  )}
                              </Fragment>
                            )
                          })}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            )}
            {rows.length > 0 && <Pager {...pager} noun="tiêu chuẩn" />}
          </section>
        </>
      )}
      {askLead && <NoteModal title={`Đổi phân công của ${sel.size} mục`} label="Lý do, căn cứ" hint={bulkLead && `${bulkLead === '__inherit' ? `${leadKeys.length} mức, tiêu chí bỏ khoa riêng, về khoa chủ trì của cấp trên${noParent ? `; ${noParent} tiêu chuẩn giữ nguyên khoa chủ trì` : ''}` : 'Mục đổi sang khoa khác phải gửi lại để khoa mới nhận'}. Xác nhận và đầu mối của khoa cũ bị xóa.`} required onSave={applyLead} onClose={() => setAskLead(false)} />}
      {respKey && <RespModal respKey={respKey} onClose={() => setRespKey(null)} />}
    </div>
  )
}

// Bản đồ tải việc: khoa × chương; ô = số tiêu chí chủ trì (đậm) và hỗ trợ (nhạt)
function HeatMap({ state, list, onPick }) {
  const { chapters, rows } = useMemo(() => workloadMap(list), [list])
  const max = Math.max(1, ...rows.flatMap((r) => chapters.map((ch) => (r.lead[ch] || 0) + (r.sup[ch] || 0) / 2)))
  return (
    <section className="card tight mx-card">
      <div className="pad muted small">
        Mỗi ô: <b>số tiêu chí chủ trì</b> + <span className="muted">số tiêu chí hỗ trợ</span>. Màu đậm = nặng việc (hỗ trợ tính nửa). Bấm tên khoa để xem bảng phân công của khoa
        đó.
      </div>
      <table className="table heat">
        <thead>
          <tr>
            <th>Khoa / phòng</th>
            {chapters.map((ch) => (
              <th key={ch} className="num" title={META.chapters[ch].title}>
                C{ch}
              </th>
            ))}
            <th className="num">Chủ trì</th>
            <th className="num">Hỗ trợ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button className="link-btn" onClick={() => onPick(r.id)}>
                  {unitName(state, r.id)}
                </button>
              </td>
              {chapters.map((ch) => {
                const l = r.lead[ch] || 0
                const s2 = r.sup[ch] || 0
                const v = (l + s2 / 2) / max
                return (
                  <td
                    key={ch}
                    className="num heat-cell"
                    style={{ background: v ? `rgba(10, 155, 74, ${0.08 + v * 0.62})` : undefined }}
                    title={`${unitName(state, r.id)} · Chương ${ch}: chủ trì ${l}, hỗ trợ ${s2} tiêu chí`}
                  >
                    {l || s2 ? (
                      <>
                        <b>{l || ''}</b>
                        {s2 ? (
                          <span className="heat-sup">
                            {l ? ' + ' : '+'}
                            {s2}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      ''
                    )}
                  </td>
                )
              })}
              <td className="num">
                <b>{r.leadN}</b>
              </td>
              <td className="num muted">{r.supN}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
