import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  LayoutDashboard, Users, BarChart3, Settings, Bell, Search, ChevronLeft, Menu, MoreVertical, X, Info, UserRound, Activity, ListFilter, Building2, Waypoints,
} from 'lucide-react'
import { useStore, useMe, ROLES, canManageAll, unitName } from './store'
import { ask, say, useHashRoute, go, Avatar, Empty, Options, Select } from './components/ui'
import { PasswordModal } from './components/Account'
import { clearError, getSnapshot, logout, subscribe, switchUser } from './lib/sync'
import { fmtDate } from './lib/rules'
import { alertsFor } from './lib/work'
import { canOpen, homeOf } from './lib/view'
import Dashboard from './pages/Dashboard'
import Standards from './pages/Standards'
import StandardDetail from './pages/StandardDetail'
import Review, { ScopePage } from './pages/Review'
import Risks, { CapaPage } from './pages/Risks'
import Reminders from './pages/Reminders'
import Tasks from './pages/Tasks'
import Documents from './pages/Documents'
import Metrics from './components/Metrics'
import { RoundPicker } from './components/Rounds'
import Roadmap from './pages/Roadmap'
import Units from './pages/Units'
import People from './pages/People'
import NetworkPage from './pages/Network'
import Reports from './pages/Reports'
import System, { HistoryPage, RoundsPage } from './pages/System'
import Assign from './pages/Assign'
import UnitSpace from './pages/UnitSpace'
import MyWork from './pages/MyWork'
import ProgressPage from './pages/Progress'
import UnitChecks from './pages/UnitChecks'
import Criteria from './pages/Criteria'

// Mỗi mục menu là một bước của quy trình, gồm các trang [đường dẫn, tên]; mục có nhiều trang thì hiện thành thẻ ở đầu trang.
// Trang nào không có quyền mở thì ẩn, mục hết trang thì ẩn theo. Mục không có biểu tượng là bước đánh số: tên bắt đầu bằng "1. ".
const NAV = [
  ['', [
    ['Việc của tôi', UserRound, [['/me', 'Việc của tôi']]],
    ['Tổng quan', LayoutDashboard, [['/', 'Tổng quan']]],
  ]],
  ['Quy trình', [
    ['1. Phân công', null, [['/assign', 'Phân công đơn vị'], ['/scope', 'Phạm vi áp dụng'], ['/rounds', 'Kỳ đánh giá']]],
    ['2. Thực hiện', null, [['/unit', 'Không gian khoa'], ['/tasks', 'Công việc']]],
    ['3. Tự đánh giá', null, [['/standards', 'Tiêu chuẩn, tiêu chí'], ['/unit-check', 'Khoa tự đánh giá'], ['/documents', 'Văn bản & minh chứng'], ['/metrics', 'Chỉ số & số liệu']]],
    ['4. Thẩm định, phê duyệt', null, [['/review', 'Thẩm định, phê duyệt']]],
    ['5. Khắc phục', null, [['/risks', 'Nguy cơ'], ['/capa', 'Khắc phục & cải tiến']]],
  ]],
  ['Theo dõi', [
    ['Tiến độ', Activity, [['/progress', 'Tiến độ & cảnh báo'], ['/reminders', 'Nhắc việc'], ['/roadmap', 'Lộ trình triển khai']]],
    ['Báo cáo', BarChart3, [['/reports', 'Báo cáo']]],
  ]],
  ['Quản trị', [
    ['Bộ tiêu chí', ListFilter, [['/criteria', 'Bộ tiêu chí']]],
    ['Đơn vị khoa phòng', Building2, [['/units', 'Đơn vị khoa phòng']]],
    ['Tài khoản', Users, [['/people', 'Tài khoản']]],
    ['Mạng lưới quản lý chất lượng', Waypoints, [['/network', 'Mạng lưới quản lý chất lượng']]],
    ['Hệ thống', Settings, [['/system', 'Hệ thống'], ['/history', 'Lịch sử nghiệp vụ']]],
  ]],
]
// nhật ký cũ còn liên kết tới các thẻ trước đây
const MOVED = { '/risks?capa': '/capa', '/review?scope': '/scope', '/documents?metrics': '/metrics' }
const COLLAPSE_KEY = 'bvna-sidebar-collapsed'

export default function App() {
  const { state, api } = useStore()
  const { offline, error, demo } = useSyncExternalStore(subscribe, getSnapshot)
  const route = useHashRoute()
  const me = useMe()
  const [q, setQ] = useState('')
  const [bellOpen, setBellOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [password, setPassword] = useState(false)
  const [navOpen, setNavOpen] = useState(false) // ngăn kéo menu trên điện thoại
  // Chưa chọn lần nào thì máy tính bảng để dải biểu tượng, màn rộng mở đủ
  const [collapsed, setCollapsed] = useState(() => (localStorage.getItem(COLLAPSE_KEY) ?? String(window.innerWidth <= 1024)) === 'true')
  const toggleSidebar = () => {
    localStorage.setItem(COLLAPSE_KEY, String(!collapsed))
    setCollapsed(!collapsed)
  }

  const notices = useMemo(() => alertsFor(state, me), [state, me])

  const at = '/' + (route.parts[0] || '')
  const path = at === '/' ? homeOf(me) : MOVED[`${at}?${route.query.get('tab')}`] || at
  const nav = useMemo(() => {
    const items = (list) => list.map(([label, I, tabs]) => [label, I, tabs.filter(([to]) => canOpen(state, me, to))]).filter(([, , tabs]) => tabs.length)
    return NAV.map(([name, list]) => [name, items(list)]).filter(([, list]) => list.length)
  }, [state, me])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.path])
  useEffect(() => {
    if (!navOpen) return
    const onKey = (e) => e.key === 'Escape' && setNavOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])
  let page
  if (!canOpen(state, me, path))
    page = (
      <Empty title="Bạn không có quyền xem trang này">
        <a href="#/">Về trang chính</a>
      </Empty>
    )
  // hai trang này ghi quyết định theo kỳ nên phải có kỳ
  else if (!state.rounds.length && ['/criteria', '/scope'].includes(path))
    page = (
      <Empty title="Chưa có kỳ đánh giá nào">
        <a href="#/rounds">Lập kỳ đánh giá</a> để chọn tiêu chuẩn, tiêu chí áp dụng.
      </Empty>
    )
  else if (route.parts[0] === 'standards' && route.parts[1]) page = <StandardDetail key={route.parts[1]} code={route.parts[1]} query={route.query} />
  else
    page =
      {
        '/': <Dashboard />,
        '/standards': <Standards query={route.query} />,
        '/tasks': <Tasks query={route.query} />,
        '/assign': <Assign query={route.query} />,
        '/unit': <UnitSpace key={`${route.query.get('u') || ''}-${route.query.get('tab') || ''}`} query={route.query} />,
        '/me': <MyWork key={route.query.toString()} query={route.query} />,
        '/progress': <ProgressPage key={`${route.query.get('tab') || ''}-${route.query.get('stage') || ''}`} query={route.query} />,
        '/review': <Review />,
        '/scope': <ScopePage />,
        '/criteria': <Criteria key={state.activeRoundId} />,
        '/unit-check': <UnitChecks key={route.query.toString()} query={route.query} />,
        '/risks': <Risks />,
        '/capa': <CapaPage />,
        '/reminders': <Reminders />,
        '/metrics': <div className="page"><Metrics /></div>,
        '/history': <HistoryPage />,
        '/rounds': <RoundsPage />,
        '/documents': <Documents key={route.query.toString()} query={route.query} />,
        '/roadmap': <Roadmap />,
        '/units': <Units />,
        '/people': <People />,
        '/network': <NetworkPage />,
        '/reports': <Reports />,
        '/system': <System />,
      }[path] || <Empty title="Không tìm thấy trang"><a href="#/">Về trang chính</a></Empty>

  const [group = '', , tabs = []] = nav.flatMap(([, list]) => list).find(([, , tabs]) => tabs.some(([to]) => to === path)) || []
  const [pageTo, pageLabel] = tabs.find(([to]) => to === path) || ['/', '']
  const round = state.rounds.find((r) => r.id === state.activeRoundId)

  return (
    <div className="app">
      <aside id="sidebar" className={`sidebar ${collapsed ? 'collapsed' : ''} ${navOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-logo">
            <img src="/logo.png" alt="Logo Bệnh viện Hữu nghị Đa khoa Nghệ An" />
            <button className="collapse-btn" onClick={toggleSidebar} aria-expanded={!collapsed} aria-controls="sidebar" aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'} title={collapsed ? 'Mở rộng' : 'Thu gọn'}>
              <ChevronLeft size={12} />
            </button>
          </div>
          <div className="brand-text">
            <div className="brand-title">
              Bệnh viện
              <br />
              Hữu nghị Đa khoa Nghệ An
            </div>
            <div className="brand-sub">Chất lượng – TCCS 01:2026</div>
          </div>
          <button className="icon-btn nav-close" onClick={() => setNavOpen(false)} aria-label="Đóng menu">
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Menu chính">
          {nav.map(([name, list]) => (
            <div key={name}>
              {name && <div className="nav-section">{name}</div>}
              {list.map(([label, I, [[to]]]) => (
                <a key={to} href={`#${to}`} className={group === label ? 'active' : ''} aria-current={group === label ? 'page' : undefined} aria-label={label} title={collapsed ? label : undefined} onClick={() => { setNavOpen(false); setUserOpen(false) }}>
                  {I ? <I size={16} /> : <span className="nav-step">{label[0]}</span>}
                  <span>{I ? label : label.slice(3)}</span>
                  {to === '/me' && notices.some((n) => n.tone === 'critical' && /^\/(me|tasks)/.test(n.to)) && <span className="nav-dot" title="Có việc quá hạn hoặc bị trả lại" />}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button className="user-btn" onClick={() => setUserOpen((v) => !v)} aria-expanded={userOpen} aria-label={`Tài khoản: ${me.name}`}>
            <Avatar name={me.name} size={32} />
            <span className="user-meta">
              <b>{me.name}</b>
              <span>{ROLES[me.role].label}</span>
            </span>
            <MoreVertical size={14} />
          </button>
          {userOpen && (
            <div className="popover" onMouseLeave={() => setUserOpen(false)}>
              <div className="pop-head">{unitName(state, me.unitId)}</div>
              <button
                className="pop-item"
                onClick={() => {
                  setPassword(true)
                  setUserOpen(false)
                  setNavOpen(false)
                }}
              >
                Đổi mật khẩu
              </button>
              <button className="pop-item" onClick={() => logout().catch((e) => say(`Chưa đăng xuất được: ${e.message}`))}>
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </aside>
      <div className="nav-backdrop" onClick={() => setNavOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="icon-btn nav-open" onClick={() => setNavOpen(true)} aria-label="Mở menu" aria-expanded={navOpen} aria-controls="sidebar">
            <Menu size={20} />
          </button>
          <nav className="where" aria-label="Vị trí trang">
            {group !== pageLabel && (
              <>
                {group} <i aria-hidden="true">/</i>
              </>
            )}
            {route.parts[1] ? (
              <>
                <a href={`#${pageTo}`}>{pageLabel}</a> <i aria-hidden="true">/</i> <b>{route.parts[1]}</b>
              </>
            ) : (
              <b>{pageLabel}</b>
            )}
          </nav>
          {canOpen(state, me, '/standards') && <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              go(`/standards?q=${encodeURIComponent(q)}`)
            }}
          >
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tiêu chí, tiêu chuẩn (gõ không dấu được)… Enter" />
          </form>}
          <RoundPicker />
          <div className="pop-wrap">
            <button className="icon-btn bell" onClick={() => setBellOpen((v) => !v)} aria-label="Thông báo">
              <Bell size={19} />
              {notices.length > 0 && <span className="bell-n">{notices.length}</span>}
            </button>
            {bellOpen && (
              <div className="popover" onMouseLeave={() => setBellOpen(false)}>
                <div className="pop-head">Thông báo của {me.name}</div>
                {notices.length === 0 && <div className="pop-empty">Không có việc cần chú ý.</div>}
                {notices.slice(0, 12).map((n, i) => (
                  <a key={i} href={`#${n.to}`} className="pop-item" onClick={() => setBellOpen(false)}>
                    <span className={`dot tone-bg-${n.tone}`} />
                    <span>
                      {n.text}
                      {n.sub && <span className="muted small"> · {n.sub}</span>}
                    </span>
                  </a>
                ))}
                <a href="#/reminders" className="pop-item" onClick={() => setBellOpen(false)}>
                  Danh sách nhắc việc
                </a>
              </div>
            )}
          </div>
        </header>

        {demo && (
          <div className="banner">
            <UserRound size={16} />
            <label htmlFor="demo-user">Chế độ demo, đang dùng tài khoản:</label>
            <div className="demo-user">
              <Select id="demo-user" value={me.id} onChange={(e) => switchUser(e.target.value).catch((err) => say(`Chưa chuyển được: ${err.message}`))}>
                {Object.entries(ROLES).map(([role, { label }]) => (
                  <optgroup key={role} label={label}>
                    <Options items={state.people.filter((p) => p.role === role).map((p) => [p.id, `${p.name} – ${unitName(state, p.unitId)}`])} />
                  </optgroup>
                ))}
              </Select>
            </div>
          </div>
        )}
        {state.tasks.some((t) => t.id.startsWith('demo-')) && (
          <div className="banner">
            <Info size={16} /> Đang hiển thị <b>dữ liệu minh họa</b> (kết quả đánh giá, công việc, văn bản là giả lập).
            {canManageAll(me) && (
              <button
                className="btn sm"
                onClick={async () => (await ask('Xóa toàn bộ dữ liệu', 'Xóa TOÀN BỘ dữ liệu của mọi người dùng, kể cả nhân sự đã thêm và tài khoản của họ, để bắt đầu với dữ liệu trống?', { danger: true })) && api.reset().catch((e) => say(e.message))}
              >
                Xóa và bắt đầu dữ liệu thật
              </button>
            )}
          </div>
        )}
        {!round && (
          <div className="banner warn">
            <Info size={16} /> Chưa có kỳ đánh giá nào nên chưa chấm được. Phòng QLCL hoặc Ban Giám đốc lập và mở kỳ ở 1. Phân công, Kỳ đánh giá.
          </div>
        )}
        {round?.kind === 'assign' && round.status === 'open' && (
          <div className="banner">
            <Info size={16} />
            <span className="grow">
              Đợt "{round.name}", hạn {fmtDate(round.date)}: Phòng QLCL xác định phạm vi áp dụng, đơn vị chủ trì, hỗ trợ, lãnh đạo, thời hạn; trưởng đơn vị xác nhận và chỉ định đầu mối. Đợt này không chấm điểm.{canOpen(state, me, '/assign') && <> <a href="#/assign?gap=todo">Xem tiêu chuẩn chưa đủ</a></>}
            </span>
          </div>
        )}
        {round?.status === 'draft' && (
          <div className="banner warn">
            <Info size={16} /> Kỳ "{round.name}" còn là dự thảo. Phòng QLCL hoặc Ban Giám đốc mở kỳ ở 1. Phân công, Kỳ đánh giá thì mới {round.kind === 'assign' ? 'bắt đầu' : 'chấm được'}.
          </div>
        )}
        {round?.status === 'closed' && (
          <div className="banner warn">
            <Info size={16} /> Kỳ "{round.name}" đã chốt, chỉ xem, không sửa kết quả đánh giá.
          </div>
        )}
        {offline && <div className="banner warn">Mất kết nối máy chủ, đang thử lại. Đừng đóng trang để thay đổi chưa lưu không bị mất.</div>}
        {error && (
          <div className="banner warn" role="alert">
            {error}
            <button className="btn sm" onClick={clearError}>
              Đóng
            </button>
          </div>
        )}

        <main className="content">
          {tabs.length > 1 && !route.parts[1] && (
            <nav className="subnav" aria-label={group}>
              {tabs.map(([to, label]) => (
                <a key={to} href={`#${to}`} className={path === to ? 'active' : ''} aria-current={path === to ? 'page' : undefined}>
                  {label}
                </a>
              ))}
            </nav>
          )}
          {page}
        </main>
      </div>

      {password && <PasswordModal onClose={() => setPassword(false)} />}
    </div>
  )
}
