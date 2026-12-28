import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { canManageAll } from '../frontend/src/lib/perm.js'
import { pool } from './db.js'
import { HttpError } from './policy.js'

const derive = promisify(scrypt)
const DAY = 24 * 60 * 60 * 1000
const SESSION_DAYS = 7
const COOKIE = 'sid'

export async function hashPassword(password) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`
}
async function verify(password, stored) {
  const [salt, hash] = stored.split(':').map((x) => Buffer.from(x, 'hex'))
  return timingSafeEqual(await derive(password, salt, 64), hash)
}
const DUMMY = await hashPassword(randomBytes(16).toString('hex'))

export function validPassword(p) {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw new HttpError(400, 'Mật khẩu phải có từ 8 đến 200 ký tự')
  return p
}
export const normUsername = (s) => String(s ?? '').trim().toLowerCase()

const tokenHash = (token) => createHash('sha256').update(token).digest('hex')
const readToken = (req) => req.get('cookie')?.match(/(?:^|;\s*)sid=([\w-]+)/)?.[1]
const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/api' })

// shortcut: đếm lần đăng nhập sai trong bộ nhớ, chuyển vào PostgreSQL khi chạy nhiều bản backend
const failures = new Map()
const MAX_FAILS = 5
const LOCK_MS = 60_000

export async function login(req, res) {
  const username = normUsername(req.body?.username)
  const password = String(req.body?.password ?? '').slice(0, 200)
  const seen = failures.get(username)
  const fails = seen && Date.now() - seen.at < LOCK_MS ? seen.n : 0
  if (fails >= MAX_FAILS) throw new HttpError(429, 'Đăng nhập sai nhiều lần. Thử lại sau 1 phút.')
  // ghi trước khi tính băm để nhiều yêu cầu gửi cùng lúc cũng bị đếm
  if (failures.size > 10_000) failures.clear()
  failures.set(username, { n: fails + 1, at: Date.now() })

  const { rows } = await pool.query('select person_id, password_hash from accounts where username = $1', [username])
  const ok = await verify(password, rows[0]?.password_hash || DUMMY)
  if (!ok || !rows[0]) throw new HttpError(401, 'Sai tên đăng nhập hoặc mật khẩu')
  failures.delete(username)

  const token = randomBytes(32).toString('base64url')
  await pool.query('delete from sessions where expires_at < now()')
  await pool.query('insert into sessions values ($1, $2, $3)', [tokenHash(token), rows[0].person_id, new Date(Date.now() + SESSION_DAYS * DAY)])
  res.cookie(COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_DAYS * DAY })
  res.json({ personId: rows[0].person_id })
}

export async function logout(req, res) {
  await pool.query('delete from sessions where token_hash = $1', [tokenHash(readToken(req) || '')])
  res.clearCookie(COOKIE, cookieOptions(req))
  res.status(204).end()
}

// Chuyển tài khoản nhanh khi demo: chỉ phiên do quản trị đăng nhập, và chỉ khi máy chủ bật DEMO_SWITCH=1
export const canSwitch = (owner) => process.env.DEMO_SWITCH === '1' && canManageAll(owner)

// Vai trò, đơn vị đọc lại mỗi yêu cầu nên đổi quyền có hiệu lực ngay.
// req.owner: người đã đăng nhập; req.user: người đang thao tác (khác owner khi demo)
export async function requireUser(req, res, next) {
  const { rows } = await pool.query(
    `select o.data as owner, a.data as acting from sessions s
     join records o on o.collection = 'people' and o.id = s.person_id
     left join records a on a.collection = 'people' and a.id = s.acting_as
     where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(readToken(req) || '')],
  )
  if (!rows[0]) throw new HttpError(401, 'Chưa đăng nhập')
  const { owner, acting } = rows[0]
  req.owner = owner
  req.user = (canSwitch(owner) && acting) || owner
  next()
}

export async function switchUser(req, res) {
  if (!canSwitch(req.owner)) throw new HttpError(403, 'Chuyển tài khoản nhanh chỉ dành cho quản trị khi máy chủ bật chế độ demo')
  const { rowCount } = await pool.query(
    `update sessions set acting_as = $1 where token_hash = $2 and exists (select 1 from records where collection = 'people' and id = $1)`,
    [String(req.body?.personId ?? ''), tokenHash(readToken(req))],
  )
  if (!rowCount) throw new HttpError(404, 'Không tìm thấy nhân sự')
  res.status(204).end()
}

export async function changePassword(req, res) {
  const { rows } = await pool.query('select password_hash from accounts where person_id = $1', [req.user.id])
  if (!(await verify(String(req.body?.current ?? '').slice(0, 200), rows[0]?.password_hash || DUMMY))) throw new HttpError(403, 'Mật khẩu hiện tại không đúng')
  const hash = await hashPassword(validPassword(req.body?.password))
  await pool.query('update accounts set password_hash = $1 where person_id = $2', [hash, req.user.id])
  await pool.query('delete from sessions where person_id = $1 and token_hash <> $2', [req.user.id, tokenHash(readToken(req))])
  res.status(204).end()
}
