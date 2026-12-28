// Đăng nhập, đổi mật khẩu, cấp tài khoản
import { useState, useSyncExternalStore } from 'react'
import { call, getSnapshot, login, subscribe, sync } from '../lib/sync'
import { personName, unitName, useStore } from '../store'
import { downloadExcel } from '../lib/export'
import { Table } from './DataTable'
import { ask, Field, Modal, ModalFoot } from './ui'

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
  return (
    <div className={expired ? 'modal-back' : 'auth-form'}>
      <form className="modal login" role="dialog" aria-label="Đăng nhập" onSubmit={onSubmit}>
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

const Login = () => (
  <div className="auth">
    <header className="auth-brand">
      <img src="/logo.png" alt="" />
      <h1>Bệnh viện Hữu nghị Đa khoa Nghệ An</h1>
      <p>Quản lý triển khai TCCS 01:2026/BYT – Tiêu chuẩn chất lượng nâng cao đối với bệnh viện</p>
    </header>
    <LoginForm />
  </div>
)

// Chỉ hiện ứng dụng khi đã đăng nhập và tải xong dữ liệu
export function Gate({ children }) {
  const { phase, expired } = useSyncExternalStore(subscribe, getSnapshot)
  if (phase === 'login') return <Login />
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
    </>
  )
}

function PasswordForm({ title, submit, action, onClose, children }) {
  const { busy, error, onSubmit } = useSubmit(async (f) => {
    if (f.password !== f.again) throw Object.assign(new Error('Hai lần nhập mật khẩu mới không khớp'), { status: 400 })
    await submit(f)
    onClose()
  })
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <ModalFoot onClose={onClose} form="password-form" disabled={busy}>
          {action}
        </ModalFoot>
      }
    >
      <form id="password-form" className="form-grid" onSubmit={onSubmit}>
        {children}
        <Field label="Mật khẩu mới *" hint="Từ 8 ký tự">
          <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={200} required />
        </Field>
        <Field label="Nhập lại *">
          <input name="again" type="password" autoComplete="new-password" required />
        </Field>
        {error}
      </form>
    </Modal>
  )
}

export const PasswordModal = ({ onClose }) => (
  <PasswordForm title="Đổi mật khẩu" action="Đổi mật khẩu" onClose={onClose} submit={({ current, password }) => call('POST', '/password', { current, password })}>
    <Field label="Mật khẩu hiện tại *" full>
      <input name="current" type="password" autoComplete="current-password" required autoFocus />
    </Field>
  </PasswordForm>
)

// Mật khẩu vừa cấp hàng loạt; máy chủ chỉ giữ bản băm nên đóng hộp này là không xem lại được
export function HeadAccountsModal({ list, onClose }) {
  const { state } = useStore()
  const [saved, setSaved] = useState(false)
  const rows = list.map((a) => [unitName(state, state.people.find((p) => p.id === a.personId)?.unitId), personName(state, a.personId), a.username, a.password])
  const close = async () => (saved || (await ask('Chưa tải danh sách', 'Đóng thì không xem lại được các mật khẩu này. Vẫn đóng?', { yes: 'Vẫn đóng', danger: true }))) && onClose()
  return (
    <Modal
      wide
      title={`Đã cấp ${list.length} tài khoản trưởng đơn vị`}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            Đóng
          </button>
          <button
            className="btn primary"
            onClick={() => {
              downloadExcel('Tai-khoan-truong-don-vi', { title: 'TÀI KHOẢN ĐĂNG NHẬP TRƯỞNG ĐƠN VỊ', header: ['STT', 'Đơn vị', 'Họ tên', 'Tên đăng nhập', 'Mật khẩu'], rows: rows.map((r, i) => [i + 1, ...r]) })
              setSaved(true)
            }}
          >
            Tải danh sách (Excel)
          </button>
        </>
      }
    >
      <p className="small">Mật khẩu chỉ hiện lần này. Tải danh sách, phát riêng cho từng người và nhắc họ đổi mật khẩu sau khi đăng nhập.</p>
      <Table
        className="compact"
        rows={rows}
        rowKey={(r) => r[2]}
        cols={[
          { head: 'Đơn vị', cell: (r) => r[0] },
          { head: 'Họ tên', cell: (r) => r[1] },
          { head: 'Tên đăng nhập', cell: (r) => <code>{r[2]}</code> },
          { head: 'Mật khẩu', cell: (r) => <code>{r[3]}</code> },
        ]}
      />
    </Modal>
  )
}

export const AccountModal = ({ person, username, onClose, onSaved }) => (
  <PasswordForm
    title={`Tài khoản của ${person.name}`}
    action={username ? 'Đặt lại' : 'Cấp tài khoản'}
    onClose={onClose}
    submit={async (f) => {
      await call('PUT', `/accounts/${encodeURIComponent(person.id)}`, { username: f.username, password: f.password })
      onSaved()
    }}
  >
    {username && <div className="full small muted">Đặt lại mật khẩu sẽ đăng xuất người này khỏi mọi máy.</div>}
    <Field label="Tên đăng nhập *" hint="3–50 ký tự: chữ không dấu, số, dấu . _ -" full>
      <input name="username" defaultValue={username} autoComplete="off" autoCapitalize="none" required autoFocus />
    </Field>
  </PasswordForm>
)
