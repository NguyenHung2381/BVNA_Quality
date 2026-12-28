import { useEffect, useMemo, useState } from 'react'
import { KeyRound, KeySquare, Plus, Pencil, Trash2, UserCog } from 'lucide-react'
import { useStore, useMe, ROLES, PERMS, can, canGrant, canManageOrg, canManagePerson, canViewAll, roleHas, personName, saveBlock } from '../store'
import { fold } from '../data/catalog'
import { networkOf } from '../lib/resp'
import { call } from '../lib/sync'
import { AccountModal, HeadAccountsModal } from '../components/Account'
import DataTable from '../components/DataTable'
import { ask, say, Modal, Field, Avatar, SearchBox, Options, ModalFoot, PageHead, Select, need } from '../components/ui'

export default function People() {
  const { state, api } = useStore()
  const me = useMe()
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const admin = canManageOrg(me)
  const [account, setAccount] = useState(null)
  const [usernames, setUsernames] = useState(null) // null: chưa tải xong
  const [issued, setIssued] = useState(null)
  const [busy, setBusy] = useState(false)
  const loadAccounts = () =>
    call('GET', '/accounts')
      .then((r) => r.json())
      .then((list) => setUsernames(Object.fromEntries(list.map((a) => [a.personId, a.username]))))
      .catch(() => {})
  useEffect(() => {
    if (admin) loadAccounts()
  }, [admin])

  const noAccount = admin && usernames ? state.people.filter((p) => p.role === 'manager' && !usernames[p.id] && canManagePerson(me, p)).length : 0
  const issueHeads = async () => {
    if (!(await ask('Cấp tài khoản', `Tạo tên đăng nhập và mật khẩu ngẫu nhiên cho ${noAccount} trưởng đơn vị chưa có tài khoản?`))) return
    setBusy(true)
    try {
      const list = await (await call('POST', '/accounts/heads')).json()
      if (list.length) setIssued(list)
      loadAccounts()
    } catch (e) {
      say(`Chưa cấp được tài khoản: ${e.message}`)
    }
    setBusy(false)
  }

  const rows = useMemo(() => {
    const qq = fold(q.trim())
    return state.units
      .filter((u) => admin || u.id === me.unitId)
      .flatMap((u) => {
        const network = networkOf(state, u.id)
        return state.people.filter((p) => p.unitId === u.id && (!qq || fold(`${p.name} ${u.name}`).includes(qq))).map((p) => ({ p, u, network }))
      })
  }, [state, q, admin, me.unitId])

  const remove = async (p) => {
    if (state.tasks.some((t) => t.assigneeId === p.id && t.status !== 'done')) return say('Người này còn công việc đang mở. Hãy chuyển giao trước khi xóa.')
    if (state.tasks.some((t) => t.trackerId === p.id && t.status !== 'done')) return say('Người này đang theo dõi tiến độ nhiệm vụ. Hãy cử người khác theo dõi trước khi xóa.')
    if (await ask('Xóa nhân sự', `Xóa ${p.name}?`, { danger: true })) api.deletePerson(p.id)
  }

  const placeholders = state.people.filter((p) => p.placeholder).length

  return (
    <div className="page">
      <PageHead title="Tài khoản" sub="Người tham gia triển khai theo từng đơn vị và tài khoản đăng nhập. Vai trò quyết định quyền giao việc và chấm điểm.">
        {(admin || me.role === 'manager') && (
          <div className="head-actions">
            {noAccount > 0 && (
              <button className="btn" disabled={busy} onClick={issueHeads}>
                <KeySquare size={16} /> Cấp tài khoản trưởng đơn vị ({noAccount})
              </button>
            )}
            <button className="btn primary" onClick={() => setEdit({ name: '', title: '', unitId: me.unitId, role: 'member', phone: '', email: '' })}>
              <Plus size={16} /> Thêm nhân sự
            </button>
          </div>
        )}
      </PageHead>

      {placeholders > 0 && admin && (
        <div className="banner inline">
          <UserCog size={16} /> {placeholders} tài khoản trưởng đơn vị đang dùng tên mặc định — hãy cập nhật họ tên thật.
        </div>
      )}

      <div className="role-grid roles">
        {Object.entries(ROLES).map(([k, r]) => (
          <div key={k} className="card tight pad">
            <b>{r.label}</b>
            <div className="muted small">{r.desc}</div>
          </div>
        ))}
      </div>

      <div className="filters card">
        <SearchBox value={q} onChange={setQ} placeholder="Tìm đơn vị hoặc người…" />
      </div>

      <DataTable
        stt
        rows={rows}
        rowKey={({ p }) => p.id}
        resetKey={q}
        noun="người"
        empty="Không có người phù hợp"
        cols={[
          {
            head: 'Họ và tên',
            cell: ({ p, network }) => (
              <span className="row-gap">
                <Avatar name={p.name} size={26} />
                <span>
                  {p.name} {p.placeholder && <span className="badge b-chua">tên mặc định</span>}
                  {network.includes(p) && <span className="badge s-done">{network[0] === p ? 'Đầu mối QLCL' : 'Mạng lưới QLCL'}</span>}
                  {p.perms && (
                    <span className="badge s-review" title={Object.entries(p.perms).map(([k, on]) => `${on ? 'Thêm' : 'Bỏ'}: ${PERMS[k].label}`).join('\n')}>
                      quyền riêng
                    </span>
                  )}
                </span>
              </span>
            ),
          },
          admin && { head: 'Đơn vị', cell: ({ u }) => u.name },
          { head: 'Chức danh', cell: ({ p }) => p.title },
          { head: 'Vai trò', cell: ({ p }) => ROLES[p.role].label },
          { head: 'Thuộc tổ của', cell: ({ p }) => (p.leadId ? personName(state, p.leadId) : <span className="muted">—</span>) },
          admin && { head: 'Tên đăng nhập', className: 'nowrap', cell: ({ p }) => usernames && (usernames[p.id] || <span className="muted">Chưa có tài khoản</span>) },
          {
            label: 'Thao tác',
            className: 'nowrap num',
            cell: ({ p }) =>
              (canManagePerson(me, p) || (me.role === 'manager' && me.unitId === p.unitId)) && (
                <>
                  {canManagePerson(me, p) && (
                    <button className="icon-btn subtle" onClick={() => setAccount(p)} title="Tài khoản đăng nhập" aria-label={`Tài khoản của ${p.name}`}>
                      <KeyRound size={14} />
                    </button>
                  )}
                  <button className="icon-btn subtle" onClick={() => setEdit(p)} aria-label={`Sửa ${p.name}`}>
                    <Pencil size={14} />
                  </button>
                  {p.id !== me.id && (
                    <button className="icon-btn subtle" onClick={() => remove(p)} aria-label={`Xóa ${p.name}`}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </>
              ),
          },
        ]}
      />
      {account && <AccountModal person={account} username={usernames?.[account.id]} onClose={() => setAccount(null)} onSaved={loadAccounts} />}
      {issued && <HeadAccountsModal list={issued} onClose={() => setIssued(null)} />}
      {edit && <PersonModal p={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

export function PersonModal({ p: init, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [p, setP] = useState(init)
  const roles = canGrant(me) ? Object.keys(ROLES) : canManageOrg(me) ? ['manager', 'teamlead', 'member'] : ['teamlead', 'member']
  // chỉ ghi phần khác với vai trò
  const setPerm = (k, on) => {
    const { [k]: _, ...rest } = p.perms || {}
    const perms = on === roleHas(p.role, k) ? rest : { ...rest, [k]: on }
    setP({ ...p, perms: Object.keys(perms).length ? perms : undefined })
  }
  const leads = state.people.filter((x) => x.role === 'teamlead' && x.unitId === p.unitId && x.id !== p.id)
  return (
    <Modal
      title={init.id ? 'Sửa nhân sự' : 'Thêm nhân sự'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!p.name.trim() && 'họ và tên')}
          onClick={() => {
            const block = saveBlock('people', p, init)
            if (block) return say(block)
            api.savePerson(p, init)
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <Field label="Họ và tên *" full>
          <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Chức danh">
          <input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} placeholder="VD: Điều dưỡng trưởng" />
        </Field>
        <Field label="Đơn vị">
          <Select value={p.unitId} disabled={!canManageOrg(me)} onChange={(e) => setP({ ...p, unitId: e.target.value })}>
            <Options items={state.units} />
          </Select>
        </Field>
        <Field label="Vai trò" full>
          <Select value={p.role} onChange={(e) => setP({ ...p, role: e.target.value })} disabled={!!init.id && !roles.includes(init.role)}>
            <Options items={(init.id && !roles.includes(init.role) ? [init.role, ...roles] : roles).map((k) => [k, `${ROLES[k].label} – ${ROLES[k].desc}`])} />
          </Select>
        </Field>
        {p.role === 'member' && (
          <Field label="Thuộc tổ" hint={leads.length ? 'Tổ trưởng chia được việc cho nhân viên trong tổ và nhân viên chưa xếp tổ' : 'Đơn vị chưa có ai giữ vai trò Tổ trưởng'} full>
            <Select value={leads.some((x) => x.id === p.leadId) ? p.leadId : ''} disabled={!leads.length} onChange={(e) => setP({ ...p, leadId: e.target.value || undefined })}>
              <option value="">— Chưa xếp tổ —</option>
              <Options items={leads.map((x) => [x.id, `Tổ của ${x.name}`])} />
            </Select>
          </Field>
        )}
        {canGrant(me) && p.id !== me.id && (
          <div className="field full" role="group" aria-label="Quyền">
            <span className="field-label">Quyền</span>
            {Object.entries(PERMS).map(([k, { label }]) => {
              const implied = k === 'viewAll' && canViewAll({ ...p, perms: { ...p.perms, viewAll: false } })
              return (
                <label key={k} className="crit-opt">
                  <input type="checkbox" checked={implied || can(p, k)} disabled={implied} onChange={(e) => setPerm(k, e.target.checked)} />
                  <span>
                    {label} {!implied && can(p, k) !== roleHas(p.role, k) && <span className="badge s-review">khác vai trò</span>}
                  </span>
                </label>
              )
            })}
            <span className="field-hint">Đánh dấu sẵn theo vai trò, bật hoặc tắt riêng cho người này. Phân công và thẩm định kèm quyền xem toàn viện.</span>
          </div>
        )}
        <Field label="Điện thoại">
          <input value={p.phone || ''} onChange={(e) => setP({ ...p, phone: e.target.value })} />
        </Field>
        <Field label="Email">
          <input value={p.email || ''} onChange={(e) => setP({ ...p, email: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
