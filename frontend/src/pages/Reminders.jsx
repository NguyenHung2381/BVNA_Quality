import { useState } from 'react'
import { useStore, useMe, canManageAll, canViewAll, personName, unitName } from '../store'
import { REMIND_KIND, canHandleReminder, isUnitReminder, remindersOf } from '../lib/remind'
import { fmtDate, fmtDateTime } from '../lib/rules'
import DataTable from '../components/DataTable'
import { NoteModal, Options, PageHead, Select } from '../components/ui'

export default function Reminders() {
  const { state, api } = useStore()
  const me = useMe()
  const [f, setF] = useState({ kind: '', unit: '', status: 'open', mine: !canManageAll(me) })
  const [ask, setAsk] = useState(null)
  const viewAll = canViewAll(me)
  const all = remindersOf(state).filter((r) => ((viewAll && !f.mine) || r.person === me.id || isUnitReminder(state, r, me.unitId)) && (!f.kind || r.kind === f.kind) && (!f.unit || isUnitReminder(state, r, f.unit)))
  const open = all.filter((r) => !r.handled)
  const list = f.status === 'open' ? open : f.status === 'done' ? all.filter((r) => r.handled) : all
  return (
    <div className="page">
      <PageHead title="Nhắc việc" sub="Việc sắp đến hạn hoặc quá hạn. Việc hoàn thành tự rời danh sách." />
      <div className="filters card">
        <Select aria-label="Trạng thái xử lý" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="open">Chưa xử lý ({open.length})</option>
          <option value="done">Đã ghi xử lý ({all.length - open.length})</option>
          <option value="">Tất cả ({all.length})</option>
        </Select>
        <Select aria-label="Loại" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          <option value="">Mọi loại</option>
          <Options items={Object.entries(REMIND_KIND)} />
        </Select>
        {viewAll && <>
        <Select aria-label="Đơn vị nhận" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
          <option value="">Mọi đơn vị</option>
          <Options items={state.units} />
        </Select>
        <label className="crit-only">
          <input type="checkbox" checked={f.mine} onChange={(e) => setF({ ...f, mine: e.target.checked })} /> Của tôi và đơn vị tôi
        </label>
        </>}
      </div>
      <DataTable
        stt
        rows={list}
        rowKey={(r) => r.key}
        resetKey={f}
        noun="việc"
        empty="Không có việc cần nhắc"
        cols={[
          {
            head: 'Việc cần nhắc',
            cell: (r) => (
              <>
                <a href={`#${r.to}`}>{r.title}</a>
                <div className="muted small">
                  {REMIND_KIND[r.kind]} · {[r.person && personName(state, r.person), ...(r.people || []).map((id) => personName(state, id)), r.unit && unitName(state, r.unit)].filter(Boolean).join(', ')}
                </div>
              </>
            ),
          },
          {
            head: 'Hạn',
            className: 'nowrap',
            width: 150,
            cell: (r) => (
              <>
                {fmtDate(r.due)}
                {r.days != null && <div className={`small ${r.days < 0 ? 'tone-text-critical' : 'muted'}`}>{r.days < 0 ? `Quá hạn ${-r.days} ngày` : r.days === 0 ? 'Hôm nay' : `Còn ${r.days} ngày`}</div>}
              </>
            ),
          },
          {
            head: 'Xử lý',
            width: '30%',
            cell: (r) => (
              <>
                {r.handled ? (
                  <>
                    <span className="badge s-done">Đã xử lý</span> {r.handled.note}
                    <div className="muted small">
                      {personName(state, r.handled.by)}, {fmtDateTime(r.handled.at)}
                    </div>
                  </>
                ) : (
                  <span className="badge s-review">Chưa xử lý</span>
                )}{' '}
                {canHandleReminder(me, r) && (
                  <button type="button" className="btn sm" onClick={() => (r.handled ? api.handleReminder(r) : setAsk(r))}>
                    {r.handled ? 'Nhắc lại' : 'Ghi xử lý'}
                  </button>
                )}
              </>
            ),
          },
        ]}
      />
      {ask && <NoteModal title="Ghi kết quả xử lý" label="Đã làm gì, khi nào xong" hint={ask.title} required onSave={(note) => api.handleReminder(ask, note)} onClose={() => setAsk(null)} />}
    </div>
  )
}
