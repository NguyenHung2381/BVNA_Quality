// Đồng bộ với máy chủ: thao tác hiện ngay trên màn hình, rồi gửi lần lượt qua một hàng đợi.
// Máy chủ báo dữ liệu đã bị người khác đổi (409) thì tải bản mới và làm lại thao tác trên bản đó;
// thao tác nào ghi đè lên chỗ người khác vừa sửa thì bỏ và báo lại.
import { diff, dropKad, guard, recordKey } from './records.js'

const ROUND_KEY = 'bvna-tccs-round'
const POLL_MS = 15_000
const RETRY_MS = 5_000

// phase: loading | login | ready | failed; expired: phiên hết hạn khi đang làm việc; mustChange: đang dùng mật khẩu tạm
let snap = { phase: 'loading', state: null, expired: false, mustChange: false, offline: false, error: '' }
let versions = {}
let etag = ''
let queue = [] // { op, fn, log, link, base, changes, tries, done }; base: trạng thái ngay trước thao tác, done: gọi khi máy chủ đã nhận
const listeners = new Set()

export const getSnapshot = () => snap
export const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function set(patch) {
  snap = { ...snap, ...patch }
  listeners.forEach((fn) => fn())
}
export const clearError = () => set({ error: '' })

export async function call(method, path, body, headers = {}) {
  const raw = body instanceof Blob
  const res = await fetch(`/api${path}`, {
    method,
    cache: 'no-store',
    headers: { ...(body && !raw && { 'Content-Type': 'application/json' }), ...headers },
    body: raw ? body : body && JSON.stringify(body),
  }).catch(() => {
    throw new Error('Không kết nối được máy chủ. Thử lại sau.')
  })
  if (res.ok || res.status === 304) return res
  const info = await res.json().catch(() => ({}))
  if (res.status === 401 && snap.state) set({ expired: true }) // hiện hộp đăng nhập lại ngay, không chờ lần đồng bộ kế
  throw Object.assign(new Error(info.error || `Máy chủ báo lỗi ${res.status}`), { status: res.status, mustChange: info.mustChange })
}

// Mọi việc đọc, ghi chạy nối tiếp nhau
let chain = Promise.resolve()
export const serial = (fn) => {
  const run = chain.then(fn)
  chain = run.catch(() => {})
  return run
}

// Làm lại các thao tác chưa gửi trên bản vừa tải
function rebase(state) {
  const kept = []
  const errors = []
  for (const o of queue) {
    const next = structuredClone(state)
    next.activeRoundId = o.base.activeRoundId // có thể đã chuyển sang xem kỳ khác
    let changes
    try {
      o.fn(next)
      changes = diff(state, next)
      guard(o.base, state, changes)
    } catch (e) {
      errors.push(`Chưa lưu "${o.log}": ${e instanceof TypeError ? 'mục này vừa bị người khác xóa' : e.message}.`)
      continue
    }
    next.activeRoundId = state.activeRoundId
    Object.assign(o, { changes, base: state })
    state = next
    if (o.changes.length) kept.push(o)
  }
  queue = kept
  set({ state, phase: 'ready', expired: false, offline: false, ...(errors.length && { error: errors.join(' ') }) })
}

async function load() {
  const res = await call('GET', '/state', undefined, etag ? { 'If-None-Match': etag } : {})
  if (res.status === 304) return set({ offline: false })
  const body = await res.json()
  etag = res.headers.get('etag') || ''
  versions = body.versions
  const round = snap.state?.activeRoundId || localStorage.getItem(ROUND_KEY)
  if (body.state.rounds.some((r) => r.id === round)) body.state.activeRoundId = round
  rebase(dropKad(body.state))
}

// Lỗi khi đọc, ghi: 401 thì đăng nhập lại, mất mạng thì thử lại sau; trả về true nếu đã xử lý
let retry
function handled(e) {
  if (e.mustChange) set({ mustChange: true })
  else if (e.status === 401) set(snap.state ? { expired: true } : { phase: 'login' })
  else if (!e.status || e.status >= 500 || e.status === 429) {
    set(snap.state ? { offline: true } : { phase: 'failed' })
    clearTimeout(retry)
    if (snap.state) retry = setTimeout(sync, RETRY_MS)
  } else return false
  return true
}

async function send(o) {
  let saved
  try {
    const res = await call('POST', '/changes', { op: o.op, log: o.log, link: o.link, changes: o.changes.map((c) => ({ ...c, version: versions[recordKey(c)] ?? 0 })) })
    saved = await res.json()
  } catch (e) {
    if (e.status === 401 || e.mustChange || !e.status || e.status >= 500 || e.status === 429) throw e
    if (e.status !== 409 || ++o.tries >= 5) {
      queue.shift()
      set({ error: `Chưa lưu "${o.log}": ${e.message}` })
    }
    etag = '' // bỏ kết quả hiện tạm trên màn hình, lấy lại bản của máy chủ
    return load()
  }
  queue.shift()
  o.done?.()
  for (const c of o.changes) if (!c.data) delete versions[recordKey(c)]
  Object.assign(versions, saved.versions)
  if (saved.duplicate) {
    etag = ''
    await load() // lần gửi trước đã ghi xong nhưng mất phản hồi
  } else if (snap.offline) set({ offline: false })
}

export const sync = () =>
  serial(async () => {
    try {
      const had = queue.length
      while (queue.length) await send(queue[0])
      if (!had) await load()
    } catch (e) {
      if (!handled(e)) set({ error: e.message })
    }
  })

// Gọi trước khi lưu biểu mẫu: tải bản mới nhất để thấy phần người khác vừa sửa khi biểu mẫu còn mở.
// Mất mạng hoặc quá 3 giây thì thôi chờ, vẫn lưu như thường. Trả về false khi đang có lần lưu khác (bấm đúp): bỏ qua lần này
let refreshing = false
export async function refresh() {
  if (refreshing) return false
  refreshing = true
  await Promise.race([serial(load).catch(handled), new Promise((r) => setTimeout(r, 3000))])
  refreshing = false
  return true
}

// Lưu biểu mẫu đã mở từ lúc dữ liệu là state: mutate ném Conflict nếu ghi đè lên chỗ người khác sửa sau đó
let opened = null
export async function saveFrom(state, act) {
  opened = state
  try {
    await act()
  } finally {
    opened = null
  }
}

export function mutate(fn, log, link, done) {
  const prev = snap.state
  const next = structuredClone(prev)
  fn(next)
  const text = typeof log === 'function' ? log(prev) : log
  const changes = diff(prev, next)
  if (opened) guard(opened, prev, changes)
  if (next.activeRoundId !== prev.activeRoundId) localStorage.setItem(ROUND_KEY, next.activeRoundId)
  if (changes.length) {
    const op = crypto.getRandomValues(new Uint32Array(4)).join('-')
    next.activity.unshift({ id: op, at: new Date().toISOString(), userId: prev.currentUserId, text, link })
    queue.push({ op, fn, log: text, link, base: prev, changes, tries: 0, done })
  }
  set({ state: next })
  if (changes.length) sync()
}

// Thay toàn bộ dữ liệu trên máy chủ
export const importState = (data) =>
  serial(async () => {
    await call('POST', '/import', data)
    etag = ''
    await load()
  })

export async function login(username, password) {
  const { personId } = await (await call('POST', '/login', { username, password })).json()
  // người khác đăng nhập vào phiên đã hết hạn: bỏ thao tác dở của người trước
  if (snap.state && snap.state.currentUserId !== personId) {
    queue = []
    window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true) // biểu mẫu dở là của người trước, không hỏi lại
    location.reload()
    return
  }
  set({ expired: false })
  await sync()
}
export async function changeTempPassword(current, password) {
  await call('POST', '/password', { current, password })
  set({ mustChange: false, ...(!snap.state && { phase: 'loading' }) })
  await sync()
}
export async function logout() {
  await sync()
  await call('POST', '/logout')
  location.reload()
}

window.addEventListener('beforeunload', (e) => queue.length && e.preventDefault())
const poll = () => !document.hidden && snap.phase === 'ready' && !snap.expired && !snap.mustChange && sync()
setInterval(poll, POLL_MS)
document.addEventListener('visibilitychange', poll)
sync()
