// Đăng nhập, đổi mật khẩu, cấp tài khoản
import { useRef, useState, useSyncExternalStore } from 'react'
import { call, changeTempPassword, getSnapshot, login, logout, subscribe, sync } from '../lib/sync'
import { ROLES, PERMS, can, canGrant, canManageOrg, canViewAll, ownPerms, personName, roleHas, unitName, useMe, useStore } from '../store'
import { downloadExcel } from '../lib/export'
import { Table } from './DataTable'
import { Field, Modal, ModalFoot, Options, Select, say, useModalKeys } from './ui'

// Biểu mẫu gọi máy chủ: khóa nút khi đang gửi, hiện lỗi trả về
function useSubmit(fn) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const onSubmit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await fn(Object.fromEntries(new FormData(e.target)))
    } catch (err) {
      setError(err.status ? err.message : 'Không kết nối được máy chủ. Thử lại sau.')
    }
    setBusy(false)
  }
  return { busy, error: error && <div className="full small tone-text-critical" role="alert">{error}</div>, onSubmit }
}

function LoginForm({ expired }) {
  const { busy, error, onSubmit } = useSubmit((f) => login(f.username, f.password))
  const back = useRef(null)
  useModalKeys(back)
  return (
    <div className={expired ? 'modal-back' : 'auth-form'} ref={back}>
      <form className="modal login" role="dialog" aria-modal={expired} aria-label="Đăng nhập" onSubmit={onSubmit}>
        <div className="modal-head">
          <h3>
            {expired ? 'Phiên đã hết hạn' : 'Đăng nhập'}
          </h3>
        </div>
        <div className="modal-body form-grid">
          {expired && <div className="full small">Đăng nhập lại để tiếp tục. Nội dung đang nhập vẫn còn.</div>}
          <Field label="Tên đăng nhập" full>
            <input name="username" autoComplete="username" autoCapitalize="none" required autoFocus />
          </Field>
          <Field label="Mật khẩu" full>
            <input name="password" type="password" autoComplete="current-password" required />
          </Field>
          {error}
        </div>
        <div className="modal-foot">
          <button className="btn primary" disabled={busy}>
            Đăng nhập
          </button>
        </div>
      </form>
    </div>
  )
}

const Welcome = ({ children }) => (
  <div className="auth">
    <header className="auth-brand">
      <img src="/logo.png" alt="" />
      <h1>Bệnh viện Hữu nghị Đa khoa Nghệ An</h1>
      <p>Quản lý triển khai TCCS 01:2026/BYT – Tiêu chuẩn chất lượng nâng cao đối với bệnh viện</p>
    </header>
    {children}
  </div>
)

// Lần đăng nhập đầu, hoặc sau khi quản trị đặt lại mật khẩu. over: hiện đè lên màn hình đang làm dở
function TempPasswordForm({ over }) {
  const { busy, error, onSubmit } = useSubmit((f) => changeTempPassword(f.current, newPassword(f)))
  const back = useRef(null)
  useModalKeys(back)
  return (
    <div className={over ? 'modal-back' : 'auth-form'} ref={back}>
      <form className="modal login" role="dialog" aria-modal={over} aria-label="Đổi mật khẩu tạm" onSubmit={onSubmit}>
        <div className="modal-head">
          <h3>Đổi mật khẩu tạm</h3>
        </div>
        <div className="modal-body form-grid">
          <div className="full small">Bạn đang dùng mật khẩu tạm. Đặt mật khẩu riêng để bắt đầu sử dụng.</div>
          <Field label="Mật khẩu tạm *" full>
            <input name="current" type="password" autoComplete="current-password" required autoFocus />
          </Field>
          <NewPasswordFields />
          {error}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={() => logout().catch((e) => say(`Chưa đăng xuất được: ${e.message}`))}>
            Đăng xuất
          </button>
          <button className="btn primary" disabled={busy}>
            Đổi mật khẩu
          </button>
        </div>
      </form>
    </div>
  )
}

// Chỉ hiện ứng dụng khi đã đăng nhập và tải xong dữ liệu
export function Gate({ children }) {
  const { phase, expired, mustChange } = useSyncExternalStore(subscribe, getSnapshot)
  if (mustChange && phase !== 'ready')
    return (
      <Welcome>
        <TempPasswordForm />
      </Welcome>
    )
  if (phase === 'login')
    return (
      <Welcome>
        <LoginForm />
      </Welcome>
    )
  if (phase === 'loading') return <div className="login-page muted">Đang tải dữ liệu…</div>
  if (phase === 'failed')
    return (
      <div className="login-page">
        <p>Không kết nối được máy chủ dữ liệu.</p>
        <button className="btn primary" onClick={sync}>
          Thử lại
        </button>
      </div>
    )
  return (
    <>
      {children}
      {expired && <LoginForm expired />}
      {mustChange && !expired && <TempPasswordForm over />}
    </>
  )
}

const NewPasswordFields = () => (
  <>
    <Field label="Mật khẩu mới *" hint="Từ 8 ký tự, khác tên đăng nhập">
      <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={200} required />
    </Field>
    <Field label="Nhập lại *">
      <input name="again" type="password" autoComplete="new-password" required />
    </Field>
  </>
)
function newPassword(f) {
  if (f.password !== f.again) throw Object.assign(new Error('Hai lần nhập mật khẩu mới không khớp'), { status: 400 })
  return f.password
}

function FormModal({ title, submit, action, onClose, children }) {
  const { busy, error, onSubmit } = useSubmit(async (f) => {
    await submit(f)
    onClose()
  })
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <ModalFoot onClose={onClose} form="account-form" disabled={busy}>
          {action}
        </ModalFoot>
      }
    >
      <form id="account-form" className="form-grid" onSubmit={onSubmit}>
        {children}
        {error}
      </form>
    </Modal>
  )
}

export const PasswordModal = ({ onClose }) => (
  <FormModal title="Đổi mật khẩu" action="Đổi mật khẩu" onClose={onClose} submit={(f) => call('POST', '/password', { current: f.current, password: newPassword(f) })}>
    <Field label="Mật khẩu hiện tại *" full>
      <input name="current" type="password" autoComplete="current-password" required autoFocus />
    </Field>
    <NewPasswordFields />
  </FormModal>
)

const TEMP_NOTE = 'Mật khẩu tạm là chính tên đăng nhập. Người dùng phải đổi ngay khi đăng nhập lần đầu.'

export function HeadAccountsModal({ list, onClose }) {
  const { state } = useStore()
  const rows = list.map((a) => [unitName(state, state.people.find((p) => p.id === a.personId)?.unitId), personName(state, a.personId), a.username])
  return (
    <Modal
      wide
      title={`Đã cấp ${list.length} tài khoản trưởng đơn vị`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Đóng
          </button>
          <button
            className="btn primary"
            onClick={() => downloadExcel('Tai-khoan-truong-don-vi', { title: 'TÀI KHOẢN ĐĂNG NHẬP TRƯỞNG ĐƠN VỊ', header: ['STT', 'Đơn vị', 'Họ tên', 'Tên đăng nhập', 'Mật khẩu tạm'], rows: rows.map((r, i) => [i + 1, ...r, r[2]]) })}
          >
            Tải danh sách (Excel)
          </button>
        </>
      }
    >
      <p className="small">{TEMP_NOTE}</p>
      <Table
        className="compact"
        rows={rows}
        rowKey={(r) => r[2]}
        cols={[
          { head: 'Đơn vị', cell: (r) => r[0] },
          { head: 'Họ tên', cell: (r) => r[1] },
          { head: 'Tên đăng nhập', cell: (r) => <code>{r[2]}</code> },
        ]}
      />
    </Modal>
  )
}

// Vai trò, tổ, quyền riêng của một người. init: bản lúc mở biểu mẫu
export function RoleFields({ p, setP, init }) {
  const { state } = useStore()
  const me = useMe()
  const roles = canGrant(me) ? Object.keys(ROLES) : canManageOrg(me) ? ['manager', 'teamlead', 'member'] : ['teamlead', 'member']
  const setPerm = (k, on) => setP({ ...p, perms: ownPerms(p.role, { ...p.perms, [k]: on }) })
  const leads = state.people.filter((x) => x.role === 'teamlead' && x.unitId === p.unitId && x.id !== p.id)
  return (
    <>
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
    </>
  )
}

// suggested: tên đăng nhập gợi ý khi cấp mới
export function AccountModal({ person, username, suggested, onClose, onSaved }) {
  const { api } = useStore()
  const [p, setP] = useState(person)
  return (
    <FormModal
      title={`Tài khoản của ${person.name}`}
      action={username ? 'Đặt lại' : 'Cấp tài khoản'}
      onClose={onClose}
      submit={async (f) => {
        await call('PUT', `/accounts/${encodeURIComponent(person.id)}`, { username: f.username })
        if (p !== person) api.savePerson(p, person)
        onSaved()
      }}
    >
      {username && <div className="full small muted">Đặt lại sẽ đưa về mật khẩu tạm và đăng xuất người này khỏi mọi máy.</div>}
      {!username && <RoleFields p={p} setP={setP} init={person} />}
      <Field label="Tên đăng nhập *" hint={TEMP_NOTE} full>
        <input name="username" defaultValue={username || suggested} pattern="[A-Za-z0-9._\-]{3,50}" title="3–50 ký tự: chữ không dấu, số, dấu . _ -" autoComplete="off" autoCapitalize="none" required autoFocus />
      </Field>
    </FormModal>
  )
}
