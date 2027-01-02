import { Fragment, useEffect, useMemo, useState } from 'react'
import { KeyRound, KeySquare, Plus, Pencil, Trash2, UserCog, UserX } from 'lucide-react'
import { useStore, useMe, ROLES, PERMS, canManageOrg, canManagePerson, personName, saveBlock, unitName } from '../store'
import { STANDARDS, fold } from '../data/catalog'
import { leaderOf, networkOf, parseKey } from '../lib/resp'
import { call } from '../lib/sync'
import { contactBlock, usernameFor } from '../lib/username'
import { AccountModal, HeadAccountsModal, RoleFields } from '../components/Account'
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

  const noAccount = admin && usernames ? state.people.filter((p) => p.role === 'manager' && p.unitId && !usernames[p.id] && canManagePerson(me, p)).length : 0
  const issueHeads = async () => {
    if (!(await ask('Cấp tài khoản', `Tạo tên đăng nhập và mật khẩu tạm cho ${noAccount} trưởng đơn vị chưa có tài khoản?`))) return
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
    return [...state.units, { id: '', name: 'Chưa xếp đơn vị' }]
      .filter((u) => admin || u.id === me.unitId)
      .flatMap((u) => {
        const network = networkOf(state, u.id)
        return state.people.filter((p) => p.unitId === u.id && (!qq || fold(`${p.name} ${u.name} ${p.code || ''} ${p.login || ''}`).includes(qq))).map((p) => ({ p, u, network }))
      })
  }, [state, q, admin, me.unitId])

  // Phần việc người này đang giữ, xóa người thì các phần đó trống
  const holding = (p) => {
    const list = (codes) => {
      const all = [...new Set(codes)]
      return all.length > 5 ? `${all.slice(0, 5).join(', ')} và ${all.length - 5} tiêu chuẩn khác` : all.join(', ')
    }
    const live = new Set(state.rounds.filter((r) => r.status !== 'closed').map((r) => r.id))
    const focal = Object.entries(state.resp).filter(([, r]) => r.focal === p.id).map(([k]) => parseKey(k).code)
    const review = Object.entries(state.dossiers).filter(([k, d]) => d.reviewerId === p.id && d.status !== 'approved' && live.has(k.split('/')[0])).map(([k]) => k.split('/')[1])
    const support = state.support.filter((s) => s.assigneeId === p.id && s.status === 'accepted').map((s) => s.code)
    const leader = STANDARDS.map((s) => s.code).filter((code) => leaderOf(state, code) === p.id)
    const net = state.units.find((u) => u.id === p.unitId)?.network || []
    return [
      focal.length && `đầu mối tiêu chuẩn ${list(focal)}`,
      review.length && `thẩm định hồ sơ ${list(review)}`,
      support.length && `thực hiện yêu cầu hỗ trợ ${list(support)}`,
      leader.length && `lãnh đạo chỉ đạo tiêu chuẩn ${list(leader)}`,
      net.includes(p.id) && `${net[0] === p.id ? 'đầu mối trực tiếp của' : 'thành viên'} Mạng lưới QLCL ${unitName(state, p.unitId)}`,
      p.role === 'manager' && !state.people.some((x) => x.id !== p.id && x.role === 'manager' && x.unitId === p.unitId) && `trưởng đơn vị duy nhất của ${unitName(state, p.unitId)}`,
    ].filter(Boolean)
  }
  const remove = async (p) => {
    if (state.tasks.some((t) => t.assigneeId === p.id && t.status !== 'done')) return say('Người này còn công việc đang mở. Hãy chuyển giao trước khi xóa.')
    if (state.tasks.some((t) => t.trackerId === p.id && t.status !== 'done')) return say('Người này đang theo dõi tiến độ nhiệm vụ. Hãy cử người khác theo dõi trước khi xóa.')
    const flows = state.rounds.filter((r) => r.status !== 'closed' && r.flow?.actors.some((a) => a.who === 'people' && a.people.includes(p.id))).map((r) => `"${r.name}"`)
    const held = holding(p)
    if (await ask('Xóa nhân sự', `Xóa ${p.name}?${held.length ? ` Người này đang giữ: ${held.join('; ')}. Xóa rồi các phần này không còn ai phụ trách, nên giao người khác trước.` : ''}${flows.length ? ` Người này đang có phần trong quy trình xét duyệt của kỳ ${flows.join(', ')}, hãy chọn người khác ở trang Quy trình.` : ''}`, { danger: true })) api.deletePerson(p.id)
  }

  // giống RULES.people ở server/policy.js: trưởng đơn vị sửa thông tin của mình, tổ trưởng và thành viên trong đơn vị
  const canEdit = (p) => canManagePerson(me, p) || (me.role === 'manager' && me.unitId === p.unitId && (p.id === me.id || ['teamlead', 'member'].includes(p.role)))
  const revoke = async (p) => {
    const note = p.role === 'manager' ? ' Nếu người này thôi làm trưởng đơn vị thì đổi cả vai trò, để không bị cấp lại khi cấp tài khoản trưởng đơn vị.' : ''
    if (!(await ask('Thu hồi tài khoản', `Thu hồi tài khoản "${usernames[p.id]}" của ${p.name}? Người này bị đăng xuất ngay và không vào được nữa. Kết quả, lịch sử của họ giữ nguyên.${note}`, { danger: true }))) return
    try {
      await call('DELETE', `/accounts/${encodeURIComponent(p.id)}`)
    } catch (e) {
      say(`Chưa thu hồi được: ${e.message}`)
    }
    loadAccounts()
  }

  const placeholders = state.people.filter((p) => p.placeholder).length

  return (
    <div className="page">
      <PageHead title="Tài khoản" sub="Nhân sự theo đơn vị và tài khoản đăng nhập.">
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

      <div className="filters card">
        <SearchBox value={q} onChange={setQ} placeholder="Tìm đơn vị, họ tên, mã nhân viên…" />
        <details className="roles">
          <summary>Mỗi vai trò làm được gì?</summary>
          <dl className="kv">
            {Object.entries(ROLES).map(([k, r]) => (
              <Fragment key={k}>
                <dt>{r.label}</dt>
                <dd>{r.desc}</dd>
              </Fragment>
            ))}
          </dl>
        </details>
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
                  {p.name} {p.code && <span className="muted small">{p.code}</span>} {p.placeholder && <span className="badge b-chua">tên mặc định</span>}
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
          admin && {
            head: 'Tên đăng nhập',
            className: 'nowrap',
            cell: ({ p }) =>
              usernames &&
              (usernames[p.id] ||
                (canManagePerson(me, p) ? (
                  <button className="btn sm" onClick={() => setAccount(p)} aria-label={`Cấp tài khoản cho ${p.name}`}>
                    <KeyRound size={14} /> Cấp tài khoản
                  </button>
                ) : (
                  <span className="muted">Chưa có tài khoản</span>
                ))),
          },
          {
            label: 'Thao tác',
            className: 'nowrap num',
            cell: ({ p }) =>
              canEdit(p) && (
                <>
                  {canManagePerson(me, p) && p.id !== me.id && usernames?.[p.id] && (
                    <>
                      <button className="icon-btn subtle" onClick={() => setAccount(p)} title="Đặt lại tài khoản" aria-label={`Tài khoản của ${p.name}`}>
                        <KeyRound size={14} />
                      </button>
                      <button className="icon-btn subtle" onClick={() => revoke(p)} title="Thu hồi tài khoản" aria-label={`Thu hồi tài khoản của ${p.name}`}>
                        <UserX size={14} />
                      </button>
                    </>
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
      {account && <AccountModal person={account} username={usernames[account.id]} suggested={usernameFor(account.name, Object.values(usernames))} onClose={() => setAccount(null)} onSaved={loadAccounts} />}
      {issued && <HeadAccountsModal list={issued} onClose={() => setIssued(null)} />}
      {edit && <PersonModal p={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

export function PersonModal({ p: init, onClose }) {
  const { state, api } = useStore()
  const me = useMe()
  const [p, setP] = useState(init)
  return (
    <Modal
      title={init.id ? 'Sửa nhân sự' : 'Thêm nhân sự'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!p.name.trim() && 'họ và tên') || contactBlock({ phone: p.phone !== init.phone && p.phone, email: p.email !== init.email && p.email })}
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
            {!p.unitId && <option value="">— Chưa xếp đơn vị —</option>}
            <Options items={state.units} />
          </Select>
        </Field>
        <RoleFields p={p} setP={setP} init={init} />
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
