import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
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

// Vai trò, đơn vị đọc lại mỗi yêu cầu nên đổi quyền có hiệu lực ngay.
export async function requireUser(req, res, next) {
  const { rows } = await pool.query(
    `select p.data, a.must_change from sessions s join accounts a using (person_id) join records p on p.collection = 'people' and p.id = s.person_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(readToken(req) || '')],
  )
  if (!rows[0]) throw new HttpError(401, 'Chưa đăng nhập')
  req.user = rows[0].data
  req.mustChange = rows[0].must_change
  next()
}
// Mật khẩu tạm đoán được từ họ tên nên chưa đổi thì chưa đọc, ghi được gì
export function requireOwnPassword(req, res, next) {
  if (req.mustChange) throw new HttpError(403, 'Hãy đổi mật khẩu tạm trước khi sử dụng', { mustChange: true })
  next()
}

export async function changePassword(req, res) {
  const { rows } = await pool.query('select username, password_hash from accounts where person_id = $1', [req.user.id])
  if (!(await verify(String(req.body?.current ?? '').slice(0, 200), rows[0]?.password_hash || DUMMY))) throw new HttpError(403, 'Mật khẩu hiện tại không đúng')
  const password = validPassword(req.body?.password)
  if (password === req.body.current) throw new HttpError(400, 'Mật khẩu mới phải khác mật khẩu hiện tại')
  if (normUsername(password) === rows[0].username) throw new HttpError(400, 'Mật khẩu mới không được trùng tên đăng nhập')
  await pool.query('update accounts set password_hash = $1, must_change = false where person_id = $2', [await hashPassword(password), req.user.id])
  await pool.query('delete from sessions where person_id = $1 and token_hash <> $2', [req.user.id, tokenHash(readToken(req))])
  res.status(204).end()
}
