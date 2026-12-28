import { useState } from 'react'
import { Pencil, Plus, UserCheck, Users } from 'lucide-react'
import { useStore, useMe, canManageNetwork, canManageOrg, saveBlock } from '../store'
import { fold } from '../data/catalog'
import { networkOf } from '../lib/resp'
import { say, Avatar, Modal, Stat, SearchBox, PageHead } from '../components/ui'
import DataTable from '../components/DataTable'
import { PersonModal } from './People'

// Tiêu chí 6.1.1.2: mỗi khoa, phòng có ít nhất một người; Ban Giám đốc, đoàn thể, hội đồng không bắt buộc
const required = (u) => !['Lãnh đạo', 'Đoàn thể / Hội đồng'].includes(u.type)

export default function NetworkPage() {
  const { state } = useStore()
  const me = useMe()
  const [q, setQ] = useState('')
  const [onlyGap, setOnlyGap] = useState(false)
  const [edit, setEdit] = useState(null)

  const all = state.units.map((u) => ({ u, list: networkOf(state, u.id) }))
  const gap = ({ u, list }) => required(u) && !list.length
  const need = all.filter(({ u }) => required(u)).length
  const gaps = all.filter(gap).length
  const qq = fold(q.trim())
  const rows = all.filter((r) => (!onlyGap || gap(r)) && (!qq || fold([r.u.name, ...r.list.map((p) => p.name)].join(' ')).includes(qq)))

  return (
    <div className="page">
      <PageHead title="Mạng lưới quản lý chất lượng" sub="Mỗi khoa, phòng có ít nhất một người. Đầu mối trực tiếp phụ trách mọi tiêu chí đơn vị chủ trì mà chưa chỉ định người riêng." />

      <div className="stats">
        <Stat label="Khoa, phòng có đầu mối" value={`${need - gaps}/${need}`} icon={UserCheck} tone={gaps ? 'warning-ink' : 'good'} />
        <Stat label="Người trong mạng lưới" value={all.reduce((n, r) => n + r.list.length, 0)} icon={Users} tone="blue" />
      </div>

      <div className="filters card">
        <SearchBox value={q} onChange={setQ} placeholder="Tìm đơn vị hoặc người…" aria-label="Tìm đơn vị hoặc người" />
        <label className="crit-only">
          <input type="checkbox" checked={onlyGap} onChange={(e) => setOnlyGap(e.target.checked)} /> Chỉ khoa, phòng chưa có đầu mối
        </label>
      </div>

      <DataTable
        stt
        rows={rows}
        rowKey={({ u }) => u.id}
        resetKey={`${q}|${onlyGap}`}
        noun="đơn vị"
        empty="Không có đơn vị phù hợp bộ lọc"
        cols={[
          { head: 'Đơn vị', cell: ({ u }) => <b>{u.name}</b> },
          {
            head: 'Đầu mối trực tiếp',
            cell: ({ u, list: [main] }) =>
              main ? (
                <span className="row-gap">
                  <Avatar name={main.name} size={24} />
                  <span>
                    <b>{main.name}</b>
                    <div className="muted small">{main.title}</div>
                  </span>
                </span>
              ) : required(u) ? (
                <span className="tone-text-warning-ink">Chưa có</span>
              ) : (
                <span className="muted nowrap">Không bắt buộc</span>
              ),
          },
          { head: 'Liên hệ', cell: ({ list: [main] }) => [main?.phone, main?.email].filter(Boolean).join(' · ') || <span className="muted">—</span> },
          { head: 'Thành viên khác', cell: ({ list }) => list.slice(1).map((p) => p.name).join(', ') || <span className="muted">—</span> },
          {
            className: 'num',
            cell: ({ u, list: [main] }) =>
              canManageNetwork(me, u.id) && (
                <button className="btn sm" onClick={() => setEdit(u)} aria-label={`${main ? 'Sửa' : 'Chỉ định'} mạng lưới của ${u.name}`}>
                  <Pencil size={13} /> {main ? 'Sửa' : 'Chỉ định'}
                </button>
              ),
          },
        ]}
      />
      {edit && <NetworkModal unit={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function NetworkModal({ unit, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [ids, setIds] = useState(() => networkOf(state, unit.id).map((p) => p.id)) // đứng đầu là đầu mối trực tiếp
  const [adding, setAdding] = useState(false)
  const staff = state.people.filter((p) => p.unitId === unit.id)

  const save = () => {
    const form = { ...unit, network: ids.filter((id) => staff.some((p) => p.id === id)) }
    const block = saveBlock('units', form, unit)
    if (block) return say(block)
    api.saveUnit(form, unit, `Cập nhật Mạng lưới QLCL ${unit.name}`)
    onClose()
  }

  return (
    <>
      <Modal
        title={`Mạng lưới QLCL: ${unit.name}`}
        onClose={onClose}
        footer={
          <>
            {(canManageOrg(me) || (me.role === 'manager' && me.unitId === unit.id)) && (
              <button className="btn" onClick={() => setAdding(true)}>
                <Plus size={16} /> Thêm nhân sự
              </button>
            )}
            <span className="grow" />
            <button className="btn" onClick={onClose}>
              Hủy
            </button>
            <button className="btn primary" onClick={save}>
              Lưu
            </button>
          </>
        }
      >
        <p className="muted small">Đánh dấu người tham gia mạng lưới, rồi chọn một đầu mối trực tiếp. Đầu mối xem, thực hiện và nộp minh chứng các tiêu chí đơn vị chủ trì chưa giao riêng cho ai.</p>
        <div className="people">
          {staff.map((p) => {
            const on = ids.includes(p.id)
            return (
              <div key={p.id} className="person">
                <label className="crit-opt grow">
                  <input type="checkbox" checked={on} onChange={() => setIds(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])} />
                  <span>
                    {p.name} {p.placeholder && <span className="badge b-chua">tên mặc định</span>}
                    <div className="muted small">{p.title}</div>
                  </span>
                </label>
                {on && (
                  <label className="crit-only">
                    <input type="radio" name="network-main" checked={ids[0] === p.id} onChange={() => setIds([p.id, ...ids.filter((x) => x !== p.id)])} aria-label={`${p.name} là đầu mối trực tiếp`} /> Đầu mối trực tiếp
                  </label>
                )}
              </div>
            )
          })}
          {staff.length === 0 && <div className="muted small">Đơn vị chưa có nhân sự trong hệ thống.</div>}
        </div>
      </Modal>
      {adding && <PersonModal p={{ name: '', title: '', unitId: unit.id, role: 'member', phone: '', email: '' }} onClose={() => setAdding(false)} />}
    </>
  )
}
