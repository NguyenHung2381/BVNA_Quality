import { useMemo, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { useStore, useMe, canManageOrg, saveBlock, uid } from '../store'
import { fold } from '../data/catalog'
import { say, Modal, Field, SearchBox, ModalFoot, PageHead, Select, need } from '../components/ui'
import DataTable from '../components/DataTable'

export default function Units() {
  const { state } = useStore()
  const me = useMe()
  const admin = canManageOrg(me)
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)

  const units = useMemo(() => {
    const qq = fold(q.trim())
    // phòng chức năng, hội đồng không có mã khoa: vẫn dùng để phân công, không quản lý ở trang này
    return state.units
      .filter((u) => (admin ? u.code : u.id === me.unitId) && (!qq || fold(`${u.code || ''} ${u.name} ${u.type}`).includes(qq)))
      .sort((a, b) => (a.code || '').localeCompare(b.code || '', 'vi', { numeric: true }))
  }, [state.units, q, admin, me.unitId])

  return (
    <div className="page">
      <PageHead title="Đơn vị khoa phòng" sub="Danh mục khoa phòng và mã khoa phòng.">
        {admin && (
          <div className="head-actions">
            <button className="btn primary" onClick={() => setEdit({ code: '', name: '', type: 'Khoa lâm sàng', isNew: true })}>
              <Plus size={16} /> Thêm khoa phòng
            </button>
          </div>
        )}
      </PageHead>

      <div className="filters card">
        <SearchBox value={q} onChange={setQ} placeholder="Tìm theo mã, tên khoa phòng…" aria-label="Tìm khoa phòng" />
      </div>

      <DataTable
        stt
        rows={units}
        resetKey={q}
        noun="khoa phòng"
        empty="Không có khoa phòng phù hợp"
        cols={[
          { head: 'Mã', cell: (u) => u.code || '—', className: 'nowrap' },
          { head: 'Tên khoa phòng', cell: (u) => <b>{u.name}</b> },
          { head: 'Loại', cell: (u) => u.type },
          {
            className: 'num',
            cell: (u) =>
              admin && (
                <button className="icon-btn" onClick={() => setEdit(u)} aria-label={`Sửa ${u.name}`}>
                  <Pencil size={16} />
                </button>
              ),
          },
        ]}
      />
      {edit && <UnitModal u={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function UnitModal({ u: init, onClose }) {
  const { state, api } = useStore()
  const [u, setU] = useState(init)
  const taken = state.units.some((x) => x.id !== init.id && (x.code || (init.isNew && x.id)) === u.code)
  return (
    <Modal
      title={init.isNew ? 'Thêm khoa phòng' : 'Sửa khoa phòng'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!u.code && 'mã khoa phòng', !u.name.trim() && 'tên khoa phòng') || (taken && 'Mã đã tồn tại')}
          onClick={() => {
            const { isNew, ...form } = u
            // khoa từng mang mã này vẫn giữ id cũ sau khi đổi mã
            const rest = isNew ? { ...form, id: state.units.some((x) => x.id === u.code) ? uid(u.code) : u.code } : form
            const base = isNew ? undefined : init
            const block = saveBlock('units', rest, base)
            if (block) return say(block)
            api.saveUnit(rest, base)
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <Field label="Mã khoa phòng *" hint={taken ? 'Mã đã tồn tại' : 'VD: K01, K14.1'}>
          <input value={u.code} onChange={(e) => setU({ ...u, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_.]/g, '') })} />
        </Field>
        <Field label="Loại">
          <Select value={u.type} onChange={(e) => setU({ ...u, type: e.target.value })}>
            {['Lãnh đạo', 'Phòng chức năng', 'Trung tâm', 'Khoa lâm sàng', 'Khoa cận lâm sàng', 'Đoàn thể / Hội đồng'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Tên khoa phòng *" full>
          <input value={u.name} onChange={(e) => setU({ ...u, name: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
