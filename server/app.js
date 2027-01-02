import { randomUUID } from 'node:crypto'
import express from 'express'
import { canManageAll, canManageOrg, canManagePerson, canViewAll } from '../frontend/src/lib/perm.js'
import { initialState } from '../frontend/src/lib/initial.js'
import { configOf } from '../frontend/src/lib/config.js'
import { COLLECTIONS, factsOf, recordKey, same, toRecords, trace } from '../frontend/src/lib/records.js'
import { MAX_UPLOAD, fileBlock, fileType } from '../frontend/src/lib/report.js'
import { isScoring } from '../frontend/src/lib/rules.js'
import { descendantsOf } from '../frontend/src/lib/taskflow.js'
import { parseCheck } from '../frontend/src/lib/unitCheck.js'
import { firstFree, usernameFor } from '../frontend/src/lib/username.js'
import { viewOf } from '../frontend/src/lib/view.js'
import { changePassword, hashPassword, login, logout, normUsername, requireOwnPassword, requireUser, validPassword } from './auth.js'
import { loadRecords, pool, put, upsert, writeTx } from './db.js'
import { HttpError, check } from './policy.js'
import { shapeIssue } from './shape.js'

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const admin = (req, res, next) => {
  if (!canManageAll(req.user)) throw new HttpError(403, 'Chỉ Phòng QLCL / Ban Giám đốc được thực hiện')
  next()
}
const orgAdmin = (req, res, next) => {
  if (!canManageOrg(req.user)) throw new HttpError(403, 'Chỉ quản trị hệ thống, Phòng QLCL / Ban Giám đốc được thực hiện')
  next()
}
const addActivity = (db, userId, text, link, op = null, changes = null, facts = null) =>
  db.query('insert into activity (user_id, text, link, op, changes, facts) values ($1, $2, $3, $4, $5, $6)', [userId, text, link, op, changes?.length ? JSON.stringify(changes) : null, facts && JSON.stringify(facts)])

// Lần chạy đầu: nạp đơn vị, nhân sự, lộ trình mặc định và tạo tài khoản admin gắn với Phòng QLCL
export const seed = (password) =>
  writeTx(async (db) => {
    if ((await db.query('select 1 from accounts limit 1')).rowCount) return
    if (!password) throw new Error('Cơ sở dữ liệu chưa có tài khoản: đặt ADMIN_PASSWORD (từ 8 ký tự) trong server/.env')
    const s = initialState()
    await upsert(db, toRecords(s), null)
    await db.query('insert into accounts values ($1, $2, $3)', [s.currentUserId, 'admin', await hashPassword(validPassword(password))])
  })

function parseChanges(body) {
  const list = body?.changes
  if (!Array.isArray(list) || !list.length || list.length > 5000) throw new HttpError(400, 'changes phải là mảng có từ 1 đến 5000 phần tử')
  const seen = new Set()
  for (const c of list) {
    if (!isObject(c) || !COLLECTIONS.includes(c.collection) || typeof c.id !== 'string' || !c.id || c.id.length > 200) throw new HttpError(400, 'Thay đổi không hợp lệ')
    if (c.data !== null && !isObject(c.data)) throw new HttpError(400, `data của ${c.id} phải là đối tượng, hoặc null để xóa`)
    if (seen.has(recordKey(c))) throw new HttpError(400, `Trùng bản ghi: ${recordKey(c)}`)
    seen.add(recordKey(c))
  }
  return list
}

// Kết quả chấm cần đọc: của cả tiêu chuẩn đang chấm, đang xử lý hồ sơ khoa hỗ trợ đang xác nhận hoặc khoa khác đang chấm độc lập, dạng "<kỳ>/<tiêu chuẩn>"
// Đọc hết khi đổi kỳ (chốt kỳ phải xét tiêu chí Không đạt của mọi tiêu chuẩn), khi xử lý nhắc việc (người nhận tính theo ai đã chấm hồ sơ) và khi xóa văn bản (kỳ nào đang dùng làm căn cứ)
// Giao việc mới thì cần người phụ trách ghi ở tiêu chí, kỳ nào cũng được nên chỉ ghi "<tiêu chuẩn>"
const gradedStd = ({ collection, id, data }) => {
  if (collection === 'tasks') return String(data.standardCode)
  const k = ['coop', 'unitChecks'].includes(collection) && parseCheck(id)
  return k ? `${k.round}/${k.code}` : id.split('#')[0]
}
const neededAssessments = (changes) =>
  changes.some((c) => ['rounds', 'reminders'].includes(c.collection) || (c.collection === 'documents' && !c.data)) ? null : [...new Set(changes.filter((c) => ['assessments', 'dossiers', 'coop', 'unitChecks'].includes(c.collection) || (c.collection === 'tasks' && !c.version && c.data?.standardCode)).map(gradedStd))]

// Ghi một nhóm thay đổi: hoặc được hết, hoặc không ghi gì
async function saveChanges(req, res) {
  const changes = parseChanges(req.body)
  const op = typeof req.body.op === 'string' ? req.body.op.slice(0, 100) : null
  const result = await writeTx(async (db) => {
    if (op && (await db.query('select 1 from activity where op = $1', [op])).rowCount) return { versions: {}, duplicate: true }
    const { state, rows } = await loadRecords(db, neededAssessments(changes))
    const me = state.people.find((p) => p.id === req.user.id)
    if (!me) throw new HttpError(401, 'Chưa đăng nhập')
    const saved = []
    const removed = []
    const traced = []
    const facts = []
    for (const c of changes) {
      const row = rows.get(recordKey(c))
      if (!row && !c.data) continue // đã xóa từ trước, hoặc vừa bị xóa theo cấp trên
      if ((row?.version ?? 0) !== (c.version ?? 0)) throw new HttpError(409, 'Dữ liệu đã được người khác cập nhật', { collection: c.collection, id: c.id })
      check(state, me, c, row?.data)
      if (c.data && same(row?.data, c.data)) continue // không đổi gì thì không ghi, không để lại dòng nhật ký suông
      // shortcut: chỉ giữ chi tiết 50 bản ghi đầu của một thao tác hàng loạt, tăng lên nếu cần đối chiếu hết
      const [t] = trace(c, row?.data)
      if (traced.length < 50) traced.push(t)
      facts.push(factsOf(t, row?.data, c.data))
      if (c.data) saved.push(c)
      else {
        if (c.collection === 'people') await db.query('update activity set user_name = $1 where user_id = $2', [row.data.name, c.id])
        const gone = [c, ...(c.collection === 'tasks' ? descendantsOf(state.tasks, c.id).map((t) => ({ collection: 'tasks', id: t.id })) : [])]
        for (const g of gone) {
          removed.push(g)
          rows.delete(recordKey(g))
          put(state, g.collection, g.id, null)
        }
        continue
      }
      put(state, c.collection, c.id, c.data)
    }
    if (!saved.length && !removed.length) return { versions: {} }
    const self = state.people.find((p) => p.id === me.id)
    if (!self || (canManageAll(me) && !canManageAll(self)) || (canManageOrg(me) && !canManageOrg(self))) throw new HttpError(400, 'Không thể tự xóa hoặc tự bỏ quyền quản trị của mình')

    const ids = (collection) => removed.filter((r) => r.collection === collection).map((r) => r.id)
    // xóa hẳn thì nhật ký, chữ ký duyệt của họ mất tên
    if (ids('people').length && (await db.query('select 1 from activity where user_id = any($1) limit 1', [ids('people')])).rowCount)
      throw new HttpError(400, 'Người này đã có thao tác trong hệ thống nên không xóa được. Hãy thu hồi tài khoản')
    if (removed.length)
      await db.query('delete from records r using unnest($1::text[], $2::text[]) as g(c, i) where r.collection = g.c and r.id = g.i', [removed.map((r) => r.collection), removed.map((r) => r.id)])
    await db.query('delete from accounts where person_id = any($1)', [ids('people')])
    for (const round of ids('rounds')) await db.query(`delete from records where collection in ('assessments', 'coop') and starts_with(id, $1)`, [`${round}/`])
    const out = saved.length ? await upsert(db, saved, me.id) : {}

    const { log, link } = req.body
    // câu log do giao diện soạn; facts là việc máy chủ thấy đã đổi, hiện ngay bên dưới để câu sai sự thật lộ ra
    // link hiện thành thẻ <a> trong nhật ký nên chỉ nhận đường dẫn nội bộ
    await addActivity(db, me.id, typeof log === 'string' && log ? log.slice(0, 500) : `Cập nhật ${changes.length} mục`, typeof link === 'string' && link.startsWith('#/') ? link.slice(0, 300) : null, op, traced, facts.length > 3 ? [...facts.slice(0, 3), { more: facts.length - 3 }] : facts)
    return { versions: out }
  })
  res.json(result)
}

const LOG = 'select id::text, at, user_id as "userId", user_name as "userName", text, link, facts from activity order by activity.id desc'
// Cả nhật ký, cho trang Lịch sử nghiệp vụ và tệp sao lưu: /api/state chỉ gửi 1.000 dòng gần nhất
async function getLog(req, res) {
  if (!canViewAll(req.user)) throw new HttpError(403, 'Bạn không được xem nhật ký toàn viện')
  res.json((await pool.query(LOG)).rows)
}

// Phần dữ liệu người này được xem, và mã các bản ghi trong đó
async function loadView(u) {
  const { rows: activity } = await pool.query(`${LOG} limit 1000`)
  const { state: view, rows } = await loadRecords(pool, null, (state) => viewOf({ ...state, activity }, u))
  const keys = new Set(toRecords(view).map(recordKey))
  // việc đã ghi nhận có tên bản ghi của khoa khác
  if (!canViewAll(u)) view.activity = view.activity.map((a) => (a.facts ? { ...a, facts: a.facts.filter((f) => f.more || keys.has(recordKey({ collection: f.c, id: f.id }))) } : a))
  return { view, rows, keys }
}

// Ưu tiên kỳ đang chấm điểm: đợt phân loại mở cùng lúc thì khoa vẫn vào thẳng kỳ chấm được
const defaultRound = (rounds) => rounds.findLast(isScoring) || rounds.findLast((r) => r.status !== 'draft') || rounds.at(-1)

// Trả về đúng hình dạng trạng thái của frontend, kèm phiên bản từng bản ghi để gửi lại khi lưu
async function getState(req, res) {
  // mọi lần ghi đều thêm một dòng nhật ký nên dòng cuối đủ để biết dữ liệu có đổi hay chưa
  const { rows: last } = await pool.query('select coalesce(max(id), 0) as id from activity')
  const etag = `"${req.user.id}-${last[0].id}"`
  res.set('ETag', etag)
  // không dùng req.fresh: trình duyệt gửi kèm Cache-Control: no-cache nên luôn bị coi là cũ
  if (req.get('if-none-match')?.replace(/^W\//, '') === etag) return res.status(304).end()
  const { view, rows, keys } = await loadView(req.user)
  res.json({
    state: { ...view, version: 1, currentUserId: req.user.id, activeRoundId: defaultRound(view.rounds)?.id },
    versions: Object.fromEntries([...rows].filter(([k]) => keys.has(k)).map(([k, r]) => [k, r.version])),
  })
}

// Nhận tệp "Sao lưu ra tệp" của frontend, THAY THẾ toàn bộ dữ liệu nghiệp vụ. Tài khoản của người còn trong tệp được giữ lại.
// Giao diện gửi từng minh chứng trước (PUT /api/files/:id) rồi mới gọi hàm này, nên đứt giữa chừng thì dữ liệu cũ vẫn nguyên.
async function importBackup(req, res) {
  const { files = [], log: reason, ...s } = req.body || {}
  if (!s.version || !isObject(s.assessments) || !Array.isArray(s.people)) throw new HttpError(400, 'Tệp không đúng định dạng sao lưu của hệ thống')
  if (!canManageAll(s.people.find((p) => p?.id === req.user.id))) throw new HttpError(400, 'Tệp sao lưu không có người đang đăng nhập với vai trò quản trị')
  const records = toRecords(s)
  if (!records.every((r) => typeof r.id === 'string' && r.id && isObject(r.data))) throw new HttpError(400, 'Tệp sao lưu có bản ghi thiếu mã hoặc sai định dạng')
  if (new Set(records.map(recordKey)).size !== records.length) throw new HttpError(400, 'Tệp sao lưu có bản ghi trùng mã')
  // dữ liệu hỏng làm trắng trang của mọi người, nên báo rõ bản ghi nào và không nhận cả tệp
  const broken = [...records, ...(s.activity || []).map((data) => ({ collection: 'activity', id: String(data?.id), data: data || {} }))].map((r) => shapeIssue(r)).find(Boolean)
  if (broken) throw new HttpError(400, `Tệp sao lưu có dữ liệu hỏng. ${broken}`)
  if (!Array.isArray(files) || !files.every((f) => typeof f?.id === 'string' && typeof f.name === 'string' && typeof f.data === 'string')) throw new HttpError(400, 'Tệp minh chứng trong bản sao lưu sai định dạng')
  const log = s.activity || []
  if (!Array.isArray(log) || !log.every((a) => isObject(a) && !Number.isNaN(Date.parse(a.at)))) throw new HttpError(400, 'Nhật ký trong bản sao lưu sai định dạng')

  await writeTx(async (db) => {
    await db.query('delete from records')
    await db.query('delete from activity')
    await upsert(db, records, req.user.id)
    await db.query('delete from accounts where person_id <> all($1)', [s.people.map((p) => p.id)])
    await db.query(
      `insert into activity (at, user_id, user_name, text, link, facts)
       select t, u, m, x, l, f::jsonb from unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) with ordinality as a(t, u, m, x, l, f, n) order by n desc`,
      [log.map((a) => a.at), log.map((a) => a.userId), log.map((a) => a.userName), log.map((a) => String(a.text)), log.map((a) => (String(a.link ?? '').startsWith('#/') ? a.link : null)), log.map((a) => (a.facts ? JSON.stringify(a.facts) : null))],
    )
    for (const f of files)
      await db.query(
        `insert into files (id, name, type, data, uploaded_by) values ($1, $2, $3, $4, $5)
         on conflict (id) do update set name = excluded.name, type = excluded.type, data = excluded.data`,
        [f.id, f.name, String(f.type || ''), Buffer.from(f.data.slice(f.data.indexOf(',') + 1), 'base64'), req.user.id],
      )
    await addActivity(db, req.user.id, typeof reason === 'string' && reason ? reason.slice(0, 500) : 'Khôi phục dữ liệu từ tệp sao lưu', null)
  })
  res.json({ records: records.length, files: files.length })
}

// Trước và sau của một dòng nhật ký, tải riêng khi người dùng mở xem
async function getTrace(req, res) {
  const { rows } = await pool.query('select id::text, user_id, changes from activity where id::text = $1 or op = $1', [req.params.id])
  const [line] = rows
  if (!line) throw new HttpError(404, 'Không tìm thấy dòng nhật ký')
  if (canViewAll(req.user) || line.user_id === req.user.id) return res.json(line.changes || [])
  const { view, keys } = await loadView(req.user)
  if (!view.activity.some((a) => a.id === line.id)) throw new HttpError(404, 'Không tìm thấy dòng nhật ký')
  // nhân sự có điện thoại, email nên không hiện cho người ngoài đơn vị; kết quả khoa khác tự chấm có thể đang được giấu
  const hide = (c) => c.c === 'people' || (c.c === 'unitChecks' && parseCheck(c.id).unit !== req.user.unitId)
  res.json((line.changes || []).filter((c) => !hide(c) && keys.has(recordKey({ collection: c.c, id: c.id }))))
}

// Nhân sự mà người đang đăng nhập được quản lý tài khoản
async function managedPerson(db, me, id) {
  const { rows } = await db.query(`select data from records where collection = 'people' and id = $1`, [id])
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy nhân sự')
  if (!canManagePerson(me, rows[0].data)) throw new HttpError(403, 'Bạn không được quản lý tài khoản của người này')
  return rows[0].data
}

// Thu hồi: mất quyền vào ngay (phiên xóa theo tài khoản), họ tên và lịch sử giữ nguyên
async function removeAccount(req, res) {
  const { personId } = req.params
  if (personId === req.user.id) throw new HttpError(400, 'Không tự thu hồi tài khoản của mình')
  await writeTx(async (db) => {
    const p = await managedPerson(db, req.user, personId)
    const { rowCount } = await db.query('delete from accounts where person_id = $1', [personId])
    if (rowCount) await addActivity(db, req.user.id, `Thu hồi tài khoản của ${p.name}`, '#/people')
  })
  res.status(204).end()
}

// Cấp mới hoặc đặt lại: mật khẩu tạm là chính tên đăng nhập, đăng nhập xong phải đổi
async function setAccount(req, res) {
  const { personId } = req.params
  if (personId === req.user.id) throw new HttpError(400, 'Đổi mật khẩu của mình ở mục Đổi mật khẩu')
  const username = normUsername(req.body?.username)
  if (!/^[a-z0-9._-]{3,50}$/.test(username)) throw new HttpError(400, 'Tên đăng nhập gồm 3–50 ký tự: chữ không dấu, số, dấu . _ -')
  const hash = await hashPassword(username)
  await writeTx(async (db) => {
    const p = await managedPerson(db, req.user, personId)
    // tài khoản không có đơn vị sẽ xem được mọi mục chưa ghi đơn vị
    if (!p.unitId) throw new HttpError(400, 'Xếp đơn vị cho người này trước khi cấp tài khoản')
    if ((await db.query('select 1 from accounts where username = $1 and person_id <> $2', [username, personId])).rowCount) throw new HttpError(409, 'Tên đăng nhập đã được dùng')
    await db.query('insert into accounts values ($1, $2, $3, true) on conflict (person_id) do update set username = excluded.username, password_hash = excluded.password_hash, must_change = true', [personId, username, hash])
    await db.query('delete from sessions where person_id = $1', [personId])
    await addActivity(db, req.user.id, `Cấp tài khoản cho ${p.name}`, '#/people')
  })
  res.status(204).end()
}

// Cấp một lần cho mọi trưởng đơn vị chưa có tài khoản
async function setHeadAccounts(req, res) {
  const out = await writeTx(async (db) => {
    const { rows } = await db.query(
      `select r.data from records r where r.collection = 'people' and r.data->>'role' = 'manager' and not exists (select 1 from accounts a where a.person_id = r.id) order by r.seq`,
    )
    const taken = (await db.query('select username from accounts')).rows.map((a) => a.username)
    const list = rows.map((r) => r.data).filter((p) => p.unitId && canManagePerson(req.user, p)).map((p) => {
      // tên mặc định ("Trưởng Kế hoạch tổng hợp") không phải họ tên nên đặt theo mã đơn vị
      const username = p.placeholder ? firstFree(`truong.${normUsername(p.unitId).replace(/[^a-z0-9_-]/g, '').slice(0, 35)}`, taken) : usernameFor(p.name, taken)
      taken.push(username)
      return { personId: p.id, username }
    })
    if (!list.length) return list
    const hashes = await Promise.all(list.map((a) => hashPassword(a.username)))
    await db.query('insert into accounts select *, true from unnest($1::text[], $2::text[], $3::text[])', [list.map((a) => a.personId), list.map((a) => a.username), hashes])
    await addActivity(db, req.user.id, `Cấp tài khoản cho ${list.length} trưởng đơn vị`, '#/people')
    return list
  })
  res.json(out)
}

// Có :id là đưa lại tệp từ bản sao lưu, giữ nguyên mã để dữ liệu vẫn trỏ đúng
async function uploadFile(req, res) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Tệp trống')
  let name
  try {
    name = decodeURIComponent(req.get('x-file-name') || '').slice(0, 255)
  } catch {
    // tên mã hóa sai thì báo lỗi như thiếu tên
  }
  if (!name) throw new HttpError(400, 'Thiếu tên tệp trong tiêu đề X-File-Name (encodeURIComponent)')
  let type = req.get('content-type') || ''
  // tệp trong bản sao lưu được nhận lúc cấu hình cũ còn cho, nên không xét lại
  if (!req.params.id) {
    const { rows } = await pool.query("select data from records where collection = 'settings' and id = 'config'")
    const { uploads } = configOf({ settings: { config: rows[0]?.data } })
    type = fileType(name, uploads) // loại lưu theo đuôi tệp, không theo loại người gửi khai
    const block = fileBlock({ name, size: req.body.length }, uploads)
    if (block) throw new HttpError(type ? 413 : 415, `Tệp ${block}`)
  }
  const id = req.params.id || `f${randomUUID()}`
  await pool.query('insert into files (id, name, type, data, uploaded_by) values ($1, $2, $3, $4, $5) on conflict (id) do update set name = excluded.name, type = excluded.type, data = excluded.data', [id, name, type, req.body, req.user.id])
  res.status(201).json({ id })
}

// Tệp do người cùng đơn vị tải lên, hoặc đang gắn với phần dữ liệu người này được xem
async function canSeeFile(u, id, uploadedBy) {
  if (canViewAll(u) || uploadedBy === u.id) return true
  const { rows } = await pool.query(
    `select collection, id from records where collection in ('tasks', 'work', 'documents', 'assessments', 'coop')
     and jsonb_path_exists(data, '$.**.fileId ? (@ == $id)', jsonb_build_object('id', $1::text))`,
    [id],
  )
  const { view, keys } = await loadView(u)
  return view.people.some((p) => p.id === uploadedBy && p.unitId === u.unitId) || rows.some((r) => keys.has(recordKey(r)))
}

// Chỉ ảnh, PDF mở trong trình duyệt; loại khác (HTML, SVG…) luôn tải về để không chạy được mã
const VIEWABLE = /^image\/(png|jpe?g|gif|webp|bmp)$|^application\/pdf$/
async function downloadFile(req, res) {
  const { rows } = await pool.query('select name, type, data, uploaded_by from files where id = $1', [req.params.id])
  if (!rows[0] || !(await canSeeFile(req.user, req.params.id, rows[0].uploaded_by))) throw new HttpError(404, 'Không tìm thấy tệp')
  const { name, type, data } = rows[0]
  const view = VIEWABLE.test(type)
  res.set({
    'Content-Type': view ? type : 'application/octet-stream',
    'Content-Disposition': `${view ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
  })
  res.send(data)
}

// Chỉ xóa tệp không còn báo cáo nào dùng, nên không ai xóa được minh chứng đang có hiệu lực. id = null là dọn tất cả.
const deleteUnused = (id) =>
  writeTx((db) =>
    db.query(
      `delete from files f where ($1::text is null or f.id = $1) and not exists (
         select 1 from (select jsonb_path_query(data, '$.**.fileId') #>> '{}' as id from records where collection in ('tasks', 'work', 'documents', 'assessments', 'coop')) used where used.id = f.id)`,
      [id],
    ),
  )
async function removeFile(req, res) {
  await deleteUnused(req.params.id)
  if ((await pool.query('select 1 from files where id = $1', [req.params.id])).rowCount) throw new HttpError(409, 'Tệp vẫn đang được dùng làm minh chứng')
  res.status(204).end()
}

export const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 'loopback, uniquelocal') // để biết HTTPS khi đứng sau nginx
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  next()
})

const json = express.json()
app.get('/api/health', async (req, res) => {
  await pool.query('select 1')
  res.json({ ok: true })
})
app.post('/api/login', json, login)
app.post('/api/logout', logout)

app.use('/api', requireUser)
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store') // máy dùng chung ở khoa không lưu lại dữ liệu
  next()
})
app.get('/api/me', (req, res) => res.json(req.user))
app.post('/api/password', json, changePassword)
app.use('/api', requireOwnPassword)
app.get('/api/state', getState)
app.post('/api/changes', express.json({ limit: '20mb' }), saveChanges)
app.post('/api/import', admin, express.json({ limit: '300mb' }), importBackup)
app.get('/api/activity', getLog)
app.get('/api/activity/:id', getTrace)
app.get('/api/accounts', orgAdmin, async (req, res) => res.json((await pool.query('select person_id as "personId", username from accounts order by username')).rows))
app.post('/api/accounts/heads', orgAdmin, setHeadAccounts)
app.put('/api/accounts/:personId', orgAdmin, json, setAccount)
app.put('/api/accounts/:personId', orgAdmin, json, setAccount)
app.delete('/api/accounts/:personId', orgAdmin, removeAccount)
app.post('/api/files', express.raw({ type: () => true, limit: `${MAX_UPLOAD}mb` }), uploadFile)
// tệp của bản cũ có thể lớn hơn mức đang đặt
app.put('/api/files/:id', admin, express.raw({ type: () => true, limit: '300mb' }), uploadFile)
app.get('/api/files/:id', downloadFile)
app.delete('/api/files/:id', removeFile)
app.delete('/api/files', admin, async (req, res) => {
  await deleteUnused(null)
  res.status(204).end()
})

app.use((req, res) => res.status(404).json({ error: 'Không tìm thấy' }))
// Express nhận ra bộ xử lý lỗi nhờ đủ 4 tham số
app.use((err, req, res, _next) => {
  // mã lỗi 22xxx: PostgreSQL từ chối giá trị gửi lên (ký tự NUL, ngày sai…)
  const status = err.status || (/^22.{3}$/.test(err.code) ? 400 : 500)
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status >= 500 ? 'Lỗi máy chủ' : err.message, ...err.extra })
})
