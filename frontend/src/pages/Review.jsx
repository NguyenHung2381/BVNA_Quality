import { useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { useStore, useMe, assignmentOf, canSetLead, personName, unitName } from '../store'
import { STANDARDS, SCOPE_CODES } from '../data/catalog'
import { DOSSIER, dossierActions, dossierOf, dossierStatus, filterStds, missingOf, spreadReviews, undecided } from '../lib/dossier'
import { fmtDate, todayISO } from '../lib/rules'
import { visibleCodes } from '../lib/view'
import { DossierBadge, ScopeModal } from '../components/Dossier'
import DataTable, { Table } from '../components/DataTable'
import { DateInput, Field, Modal, PeoplePicker, PriorityTag, ScopeFilter, go, Options, ModalFoot, PageHead, Select, need } from '../components/ui'

export default function Review() {
  return (
    <div className="page">
      <PageHead title="Thẩm định, phê duyệt" sub="Hồ sơ tự đánh giá theo từng tiêu chuẩn của kỳ đang chọn." />
      <Dossiers />
    </div>
  )
}

function Dossiers() {
  const { state } = useStore()
  const me = useMe()
  const [scope, setScope] = useState({ unit: '', prio: '' })
  const seen = useMemo(() => visibleCodes(state, me), [state, me])
  const rows = useMemo(
    () =>
      filterStds(state, scope)
        .filter((s) => seen.has(s.code) && assignmentOf(state, s.code).applicable)
        .map((s) => {
          const status = dossierStatus(state, s.code)
          return {
            s,
            status,
            d: dossierOf(state, s.code),
            missing: ['draft', 'doing', 'partial', 'returned'].includes(status) ? missingOf(state, s.code).length : 0,
            // mở lại hồ sơ đã duyệt là ngoại lệ, không phải việc chờ xử lý
            mine: dossierActions(state, me, s.code).some((k) => !['reopen', 'send'].includes(k) && (k !== 'fix' || undecided(state, s.code).length > 0) && (k !== 'submit' || (['partial', 'returned'].includes(status) && assignmentOf(state, s.code).lead === me.unitId))),
          }
        }),
    [state, me, scope, seen],
  )
  const mine = rows.filter((r) => r.mine).length
  const waiting = rows.filter((r) => !r.d?.reviewerId && dossierActions(state, me, r.s.code).includes('assign')).map((r) => r.s.code)
  const [cross, setCross] = useState(false)
  const [picked, setPicked] = useState(null)
  const status = picked ?? (mine ? 'mine' : '')
  const shown = rows.filter((r) => !status || (status === 'mine' ? r.mine : r.status === status))
  return (
    <>
      <div className="filters card">
        <Select aria-label="Trạng thái hồ sơ" value={status} onChange={(e) => setPicked(e.target.value)}>
          <option value="mine">Chờ tôi xử lý ({mine})</option>
          <option value="">Tất cả ({rows.length})</option>
          <Options items={Object.entries(DOSSIER).map(([k, v]) => [k, `${v.label} (${rows.filter((r) => r.status === k).length})`])} />
        </Select>
        <ScopeFilter units={state.units} value={scope} onChange={setScope} />
        {waiting.length > 0 && (
          <button className="btn primary" onClick={() => setCross(true)}>
            Phân công thẩm định chéo ({waiting.length})
          </button>
        )}
      </div>
      {cross && <CrossModal codes={waiting} onClose={() => setCross(false)} />}
      <DataTable
        stt
        rows={shown}
        rowKey={({ s }) => s.code}
        resetKey={`${status}|${scope.unit}|${scope.prio}`}
        noun="hồ sơ"
        empty="Không có hồ sơ phù hợp bộ lọc"
        onRow={({ s }) => go(`/standards/${s.code}?tab=dossier`)}
        cols={[
          {
            head: 'Tiêu chuẩn',
            cell: ({ s }) => (
              <>
                <a href={`#/standards/${s.code}?tab=dossier`} className="code">
                  {s.code}
                </a>{' '}
                <b>{s.title}</b>
                <div className="muted small">
                  {unitName(state, assignmentOf(state, s.code).lead)} <PriorityTag p={assignmentOf(state, s.code).priority} />
                </div>
              </>
            ),
          },
          {
            head: 'Tiến độ hồ sơ',
            cell: ({ status: st, d, missing }) => (
              <>
                {st === 'partial' && <div>Đã gửi trước {Object.keys(d.parts).length} tiêu chí</div>}
                {missing > 0 && `Còn ${missing} tiêu chí chưa đủ`}
                {d?.submittedAt && !missing && st !== 'partial' && `Gửi ${fmtDate(d.submittedAt)}`}
                {d?.reviewerId && <div>Thẩm định: {personName(state, d.reviewerId)}</div>}
                {d?.reviewDue && ['submitted', 'reviewing'].includes(st) && (
                  <div className={d.reviewDue < todayISO() ? 'tone-text-critical' : 'muted'}>Hạn {fmtDate(d.reviewDue)}</div>
                )}
              </>
            ),
          },
          { head: 'Trạng thái', width: 150, cell: ({ s }) => <DossierBadge code={s.code} /> },
        ]}
      />
    </>
  )
}

// Chia đều hồ sơ chưa có thẩm định viên cho nhiều người, không ai thẩm định tiêu chuẩn của đơn vị mình
function CrossModal({ codes, onClose }) {
  const { state, api } = useStore()
  const [ids, setIds] = useState([])
  const [due, setDue] = useState('')
  const picks = useMemo(() => spreadReviews(state, codes, ids), [state, codes, ids])
  const none = codes.filter((c) => !picks[c])
  const done = Object.fromEntries(Object.entries(picks).filter(([, id]) => id))
  const n = codes.length - none.length
  return (
    <Modal
      wide
      title="Phân công thẩm định chéo"
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!ids.length && 'thẩm định viên', !due && 'hạn thẩm định') || (!n && 'Người đã chọn không thẩm định được hồ sơ nào')}
          onClick={() => {
            api.assignReviews(done, due)
            onClose()
          }}
        >
          Phân công {n} hồ sơ
        </ModalFoot>
      }
    >
      <p className="muted small">{codes.length} hồ sơ đã gửi, chưa có thẩm định viên. Hệ thống chia đều, không giao cho người đã làm hoặc gửi hồ sơ đó, và không giao cho người cùng đơn vị chủ trì (trừ Phòng QLCL). Đổi từng hồ sơ ở trang tiêu chuẩn.</p>
      <div className="form-grid">
        <PeoplePicker label="Thẩm định viên *" people={state.people.filter((p) => !['sysadmin', 'leader'].includes(p.role))} units={state.units} value={ids} onChange={setIds} />
        <Field label="Hạn thẩm định *">
          <DateInput value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      {ids.length > 0 && none.length > 0 && <div className="callout small warn-callout">Chưa có người phù hợp cho {none.join(', ')}. Hãy chọn thêm người ở đơn vị khác.</div>}
      {n > 0 && (
        <Table
          className="compact"
          rows={ids.map((id) => ({ id, p: state.people.find((x) => x.id === id), list: codes.filter((c) => picks[c] === id) }))}
          cols={[
            {
              head: 'Thẩm định viên',
              cell: ({ p }) => (
                <>
                  {p?.name}
                  <div className="muted small">{unitName(state, p?.unitId)}</div>
                </>
              ),
            },
            { head: 'Số hồ sơ', className: 'num', cell: ({ list }) => list.length },
            { head: 'Tiêu chuẩn', className: 'small', cell: ({ list }) => list.join(', ') },
          ]}
        />
      )}
    </Modal>
  )
}

// Phạm vi áp dụng của kỳ đang chọn: các tiêu chuẩn chuyên khoa phải rà soát và mọi tiêu chuẩn đã có quyết định
export function ScopePage() {
  const { state } = useStore()
  const me = useMe()
  const [edit, setEdit] = useState(null)
  const [all, setAll] = useState(false)
  const list = STANDARDS.filter((s) => all || SCOPE_CODES.includes(s.code) || assignmentOf(state, s.code).scope || !assignmentOf(state, s.code).applicable)
  return (
    <div className="page">
      <PageHead
        title="Phạm vi áp dụng"
        sub={
          <>
            {STANDARDS.filter((s) => assignmentOf(state, s.code).applicable).length}/{STANDARDS.length} tiêu chuẩn áp dụng trong kỳ "{state.rounds.find((r) => r.id === state.activeRoundId)?.name}". Bật, tắt từng tiêu chí ở <a href="#/criteria">Bộ tiêu chí</a>.
          </>
        }
      >
        <label className="crit-only">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Hiện cả {STANDARDS.length} tiêu chuẩn
        </label>
      </PageHead>
      <p className="muted small">Rà soát lại khi mở kỳ mới, thay đổi dịch vụ hoặc tiếp nhận cơ sở. Phòng KHTH đề xuất căn cứ, Phòng QLCL hoặc Ban Chỉ đạo ghi quyết định.</p>
      <DataTable
        stt
        rows={list}
        rowKey={(s) => s.code}
        resetKey={all}
        noun="tiêu chuẩn"
        cols={[
          {
            head: 'Tiêu chuẩn',
            cell: ({ code, title }) => (
              <>
                <a href={`#/standards/${code}`} className="code">
                  {code}
                </a>{' '}
                {title}
                <div className="muted small">{unitName(state, assignmentOf(state, code).lead)}</div>
              </>
            ),
          },
          {
            head: 'Căn cứ',
            width: '35%',
            cell: ({ code }) => {
              const { scope } = assignmentOf(state, code)
              return (
                <>
                  {[scope?.service, scope?.site, scope?.basis].filter(Boolean).join('. ') || <span className="muted">Chưa ghi căn cứ</span>}
                  {scope && (
                    <div className="muted small">
                      {personName(state, scope.by)}, {fmtDate(scope.at)}
                    </div>
                  )}
                </>
              )
            },
          },
          {
            head: 'Quyết định',
            width: 240,
            cell: ({ code }) => {
              const a = assignmentOf(state, code)
              const now = !!a.scope || !a.applicable || !SCOPE_CODES.includes(code)
              return (
                <div className="row-between">
                  <span className={`badge ${!now ? 's-review' : a.applicable ? 'b-dat' : 'b-kad'}`}>{!now ? 'Chưa rà soát' : a.applicable ? 'Áp dụng' : 'Không áp dụng'}</span>
                  {canSetLead(me) && (
                    <button type="button" className={`btn sm ${now ? 'ghost' : ''}`} aria-label={`${now ? 'Sửa' : 'Xác định'} phạm vi tiêu chuẩn ${code}`} onClick={() => setEdit(code)}>
                      {now && <Pencil size={13} />} {now ? 'Sửa' : 'Xác định'}
                    </button>
                  )}
                </div>
              )
            },
          },
        ]}
      />
      {edit && <ScopeModal code={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}
