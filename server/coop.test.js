// Quy tắc làm chung của kỳ (lib/coop.js). Chạy trên PostgreSQL thật, trong schema riêng rồi xóa đi nên không đụng dữ liệu đang có.
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import pg from 'pg'

const SCHEMA = 'bvna_coop_test'
process.env.PGOPTIONS = `-c search_path=${SCHEMA}`
const { app, seed } = await import('./app.js')
const { migrate, pool } = await import('./db.js')
const { Conflict, diff, guard } = await import('../frontend/src/lib/records.js')
const { DEFAULT_ASSIGN, STANDARDS, STD_BY_CODE } = await import('../frontend/src/data/catalog.js')
const { applyDossier, isAuthor, missingOf } = await import('../frontend/src/lib/dossier.js')
const { canAgree, canCoop, canDecide, conflictOf, coopList, coopTodo, isCheckLocked, isResultLocked, rulesIssue, rulesOf } = await import('../frontend/src/lib/coop.js')
const { allWork } = await import('../frontend/src/lib/work.js')
const { myWork } = await import('../frontend/src/lib/mywork.js')
const { viewOf, visibleCodes } = await import('../frontend/src/lib/view.js')

const PASS = 'mat-khau-thu'
const ROUND = 'r-nen'
const CODE = '1.1.1' // HCQT chủ trì, KHTH hỗ trợ, CNTT là khoa ngoài
const AT = '2027-01-20T01:00:00.000Z'
const NOS = STD_BY_CODE[CODE].criteria.map((c) => c.no)
const COOP = `${ROUND}/KHTH/${CODE}`
const A1 = `${ROUND}/${CODE}#1`
let server, base
const call = {}
const root = new pg.Client()

async function login(username) {
  let cookie = ''
  const req = async (method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body)
    const res = await fetch(base + path, { method, headers: { cookie, ...(body && !raw && { 'content-type': 'application/json' }), ...headers }, body: raw ? body : body && JSON.stringify(body) })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const text = await res.text()
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : null }
  }
  if ((await req('POST', '/api/login', { username, password: PASS })).status === 200) return req
  assert.equal((await req('POST', '/api/login', { username, password: username })).status, 200)
  assert.equal((await req('POST', '/api/password', { current: username, password: PASS })).status, 204)
  return req
}
const load = async (who = 'admin') => (await call[who]('GET', '/api/state')).body
const view = async (who) => (await load(who)).state
// Ghi như giao diện: phiên bản lấy từ bản đang có
async function save(who, ...changes) {
  const { versions } = await load()
  const res = await call[who]('POST', '/api/changes', { changes: changes.map(([collection, id, data]) => ({ collection, id, data, version: versions[`${collection}/${id}`] ?? 0 })) })
  return res.status === 200 ? 200 : `${res.status} ${res.body.error}`
}
const ok = async (p) => assert.equal(await p, 200)
const fails = async (p, status, text) => assert.match(String(await p), new RegExp(`^${status} .*${text}`))
const sql = (collection, id, data) =>
  pool.query('insert into records (collection, id, data) values ($1, $2, $3) on conflict (collection, id) do update set data = excluded.data, version = records.version + 1', [collection, id, data])
const person = (state, id) => state.people.find((p) => p.id === id)
const rules = async (r, more) => {
  const { state } = await load()
  return save('admin', ['rounds', ROUND, { ...state.rounds.find((x) => x.id === ROUND), ...more, rules: r }])
}
const missing = (state, no = 1) => missingOf(state, CODE, ROUND).find((x) => x.no === no)?.text || null
const graded = (result = 'dat', by = 'head-HCQT') => ({ result, method: 'quansat', evidence: 'Biên bản', gap: 'Thiếu', freq: 1, impact: 1, updatedBy: by, updatedAt: AT })
const report = (more) => ({ result: 'Đã tập huấn', proofs: [], metrics: [], ...more })
const given = (by, more) => ({ report: report(), by, at: AT, doneAt: AT, ...more })
const agree = (ok, result, more) => ({ agree: { ok, result, by: 'head-KHTH', at: AT, ...more } })
const items = (x) => ({ items: { 1: x } })

before(async () => {
  await root.connect()
  await root.query(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`)
  await migrate()
  await seed(PASS)
  server = app.listen(0)
  await new Promise((done) => server.once('listening', done))
  base = `http://127.0.0.1:${server.address().port}`
  await sql('people', 'nv2', { id: 'nv2', name: 'Đầu mối KHTH', unitId: 'KHTH', role: 'member' })
  await sql('people', 'nv3', { id: 'nv3', name: 'Nhân viên KHTH', unitId: 'KHTH', role: 'member' })
  await pool.query(`update records set data = data || '{"network":["nv2"]}' where collection = 'units' and id = 'KHTH'`)
  call.admin = await login('admin')
  for (const [who, id] of [['hcqt', 'head-HCQT'], ['khth', 'head-KHTH'], ['cntt', 'head-CNTT'], ['nv2', 'nv2'], ['nv3', 'nv3'], ['giamdoc', 'u-gd']]) {
    assert.equal((await call.admin('PUT', `/api/accounts/${id}`, { username: who })).status, 204)
    call[who] = await login(who)
  }
})
// Mỗi bài bắt đầu từ cùng một chỗ: kỳ đang mở, không có quy tắc; HCQT chủ trì và KHTH hỗ trợ đều đã nhận; mọi tiêu chí đã chấm Đạt đủ căn cứ
beforeEach(async () => {
  await pool.query(`delete from records where collection in ('coop', 'unitChecks', 'dossiers', 'assessments', 'documents', 'overrides', 'resp', 'rounds')`)
  await sql('rounds', ROUND, { id: ROUND, name: 'Tự đánh giá nền', date: '2027-02-28', target: 3, status: 'open' })
  await sql('overrides', CODE, { coop: ['KHTH'] })
  await sql('resp', CODE, { ack: { status: 'accepted', by: 'head-HCQT', at: AT }, supportAck: { KHTH: { status: 'accepted', by: 'head-KHTH', at: AT } } })
  for (const no of NOS) await sql('assessments', `${ROUND}/${CODE}#${no}`, graded())
  // ghi thẳng cơ sở dữ liệu không thêm nhật ký nên bản đọc không đổi mã, client thử nghiệm không gửi If-None-Match nên vẫn lấy bản mới
})
after(async () => {
  server?.close()
  await pool.end()
  await root.query(`drop schema if exists ${SCHEMA} cascade`)
  await root.end()
})

test('kỳ không có quy tắc: gửi hồ sơ như cũ, không sinh việc, không lộ thêm gì', async () => {
  const { state } = await load()
  assert.equal(DEFAULT_ASSIGN[CODE].lead, 'HCQT')
  assert.deepEqual(rulesOf(state, CODE, ROUND), { support: 'none', grade: 'lead' })
  assert.deepEqual(missingOf(state, CODE, ROUND), [])
  // dữ liệu cũ không có coop
  const { coop: _, ...old } = state
  assert.deepEqual(missingOf(old, CODE, ROUND), [])
  assert.ok(viewOf(old, person(old, 'head-HCQT')).assessments[ROUND][`${CODE}#1`].result)
  for (const id of ['head-KHTH', 'nv2', 'head-QLCL']) assert.deepEqual(coopTodo(state, person(state, id)), [])
  assert.equal(canAgree(state, person(state, 'head-KHTH'), 'KHTH', CODE, 1), false)
  assert.ok(!visibleCodes(state, person(state, 'nv2')).has(CODE))
  await sql('unitChecks', `${ROUND}/CNTT/${CODE}`, items({ result: 'khongdat', by: 'head-CNTT' }))
  assert.deepEqual((await view('hcqt')).unitChecks, {})
  assert.deepEqual(missingOf(await view('hcqt'), CODE, ROUND), [])
  await ok(save('hcqt', ['dossiers', `${ROUND}/${CODE}`, applyDossier(state, person(state, 'head-HCQT'), CODE, 'submit', {}, AT)]))
})

test('quy tắc của kỳ: đúng cấu trúc, chỉ QLCL / Ban Giám đốc đổi, kỳ khóa thì thôi; quy tắc riêng đè quy tắc chung', async () => {
  assert.equal(rulesIssue(undefined), null)
  assert.equal(rulesIssue({ support: 'done', std: { [CODE]: { support: 'none', grade: 'double' } } }), null)
  for (const r of [[], 'x', { grade: 'sai' }, { support: true }, { std: [] }, { std: { '9.9.9': {} } }, { std: { [CODE]: { grade: 'sai' } } }, { la: 1 }]) assert.ok(rulesIssue(r), JSON.stringify(r))
  await fails(rules({ grade: 'sai' }), 400, 'Quy tắc')
  const round = (await load()).state.rounds.find((r) => r.id === ROUND)
  await fails(save('hcqt', ['rounds', ROUND, { ...round, rules: { support: 'done' } }]), 403, '')
  await ok(save('giamdoc', ['rounds', ROUND, { ...round, rules: { support: 'done', grade: 'double', std: { [CODE]: { grade: 'lead' } } } }]))
  const { state } = await load()
  assert.deepEqual(rulesOf(state, CODE), { support: 'done', grade: 'lead' })
  assert.deepEqual(rulesOf(state, STANDARDS.at(-1).code), { support: 'done', grade: 'double' })
  await ok(rules({ support: 'done', std: { [CODE]: { support: 'none' } } }))
  assert.equal(missing((await load()).state), null)
  await sql('rounds', ROUND, { ...round, status: 'closed' })
  await fails(rules({ support: 'done' }), 403, 'đã khóa')
})

test('support done: chờ khoa hỗ trợ nộp rồi mới gửi được hồ sơ; đúng người mới nộp được', async () => {
  await ok(rules({ support: 'done' }))
  let { state } = await load()
  assert.match(missing(state), /Chờ khoa hỗ trợ nộp phần của mình: .*Kế hoạch/)
  assert.match(missing(await view('hcqt')), /Chờ khoa hỗ trợ/)
  const submit = async () => {
    const s = (await load()).state
    return save('hcqt', ['dossiers', `${ROUND}/${CODE}`, applyDossier(s, person(s, 'head-HCQT'), CODE, 'submit', {}, AT)])
  }
  await fails(submit(), 400, `Còn ${NOS.length} tiêu chí`)
  // việc hiện đúng người, người trong mạng lưới cũng thấy tiêu chí
  assert.deepEqual(coopTodo(state, person(state, 'head-KHTH')), [{ kind: 'support', code: CODE, nos: NOS }])
  const mine = await view('nv2')
  assert.ok(myWork(mine, person(mine, 'nv2'), allWork(mine)).some((x) => x.key === `step/coop/support/${CODE}`))
  for (const id of ['nv3', 'head-CNTT', 'head-HCQT', 'head-QLCL']) assert.deepEqual(coopTodo(state, person(state, id)), [], id)

  const all = (by, x) => ['coop', COOP, { items: Object.fromEntries(NOS.map((no) => [no, given(by, x)])) }]
  for (const [who, id] of [['hcqt', 'head-HCQT'], ['cntt', 'head-CNTT'], ['nv3', 'nv3'], ['admin', 'head-QLCL']]) await fails(save(who, all(id)), 403, 'phần hỗ trợ')
  await fails(save('cntt', ['coop', `${ROUND}/CNTT/${CODE}`, items(given('head-CNTT'))]), 403, 'phần hỗ trợ') // không được phân hỗ trợ
  await fails(save('nv2', all('head-KHTH')), 400, 'không hợp lệ') // ghi tên người khác
  await fails(save('nv2', all('nv2', { report: report({ result: ' ' }) })), 400, 'Nhập kết quả')
  await fails(save('nv2', all('nv2', { report: report({ proofs: [{ type: 'link', url: 'javascript:alert(1)' }] }) })), 400, 'đường dẫn')
  await fails(save('nv2', all('nv2', { report: { result: 'x', proofs: 'x' } })), 400, 'không hợp lệ')
  await fails(save('nv2', all('nv2', { doneAt: undefined })), 400, 'không hợp lệ')
  await fails(save('nv2', all('nv2', { la: 1 })), 400, 'không hợp lệ')
  await fails(save('nv2', ['coop', COOP, { items: { 999: given('nv2') } }]), 400, 'Không có')
  await fails(save('nv2', ['coop', COOP, { items: { 1: {} } }]), 400, 'không hợp lệ')
  await fails(save('admin', ['coop', COOP, { items: {} }]), 400, 'không hợp lệ')
  await fails(save('admin', ['coop', `${ROUND}/KHONG-CO/${CODE}`, items(given('head-QLCL'))]), 400, 'không tồn tại')
  await fails(save('nv2', ['coop', `khong-co/KHTH/${CODE}`, items(given('nv2'))]), 400, 'không tồn tại')

  await ok(save('nv2', all('nv2')))
  assert.deepEqual(missingOf((await load()).state, CODE, ROUND), [])
  assert.deepEqual(missingOf(await view('hcqt'), CODE, ROUND), [])
  state = (await load()).state
  assert.deepEqual(coopTodo(state, person(state, 'head-KHTH')), [])
  assert.ok(isAuthor(state, person(state, 'nv2'), CODE, ROUND)) // nộp minh chứng thì không thẩm định hồ sơ này
  await fails(save('khth', ['coop', COOP, null]), 403, 'xóa')
  await ok(submit())
  await fails(save('nv2', all('nv2', { report: report({ result: 'sửa sau khi gửi' }) })), 403, 'phần hỗ trợ')
})

test('khoa từ chối thì không bị chờ; chưa nhận thì vẫn chờ và chưa nộp được; đợt không chấm, tiêu chí ngoài mức thì không xét', async () => {
  await ok(rules({ support: 'done', grade: 'confirm' }))
  const ack = (a) => sql('resp', CODE, { ack: { status: 'accepted', by: 'head-HCQT', at: AT }, ...(a && { supportAck: { KHTH: { status: a, note: 'x', by: 'head-KHTH', at: AT } } }) })
  await ack('rejected')
  let { state } = await load()
  assert.equal(coopList(state, CODE, 1)[0].ack, 'rejected')
  assert.deepEqual(missingOf(state, CODE, ROUND), [])
  await fails(save('khth', ['coop', COOP, items(given('head-KHTH'))]), 403, 'phần hỗ trợ')
  await ack(null)
  assert.match(missing((await load()).state), /Chờ khoa hỗ trợ/)
  await fails(save('khth', ['coop', COOP, items(given('head-KHTH'))]), 403, 'phần hỗ trợ')
  await ack('accepted')
  await ok(rules({ support: 'done' }, { target: 1 }))
  state = (await load()).state
  const high = STD_BY_CODE[CODE].criteria.find((c) => c.level > 1).no
  const u = person(state, 'head-KHTH')
  assert.deepEqual([canCoop(state, u, 'KHTH', CODE, 1), canCoop(state, u, 'KHTH', CODE, high), canCoop({ ...state, activeRoundId: 'khac' }, u, 'KHTH', CODE, 1)], [true, false, false])
  assert.equal(missing(state, high), null)
})

test('phần khoa hỗ trợ nộp tính là căn cứ của tiêu chí', async () => {
  await sql('assessments', A1, { ...graded(), evidence: '' })
  assert.equal(missing((await load()).state), 'Chưa ghi bằng chứng')
  await ok(save('khth', ['coop', COOP, items(given('head-KHTH'))]))
  assert.equal(missing((await load()).state), null)
})

test('confirm: trưởng khoa hỗ trợ xác nhận đúng kết quả hiện tại; chấm lại thì phải xác nhận lại', async () => {
  await ok(rules({ grade: 'confirm' }))
  assert.match(missing(await view('hcqt')), /Chờ khoa hỗ trợ xác nhận/)
  const say = (who, x) => save(who, ['coop', COOP, items(x)])
  await fails(say('nv2', agree(true, 'dat', { by: 'nv2' })), 403, 'trưởng khoa hỗ trợ') // đầu mối nộp được nhưng không xác nhận được
  await ok(say('nv2', given('nv2')))
  await fails(say('admin', { ...given('nv2'), ...agree(true, 'dat', { by: 'head-QLCL' }) }), 403, 'trưởng khoa hỗ trợ')
  await fails(say('khth', { ...given('nv2'), ...agree(true, 'khongdat') }), 400, 'vừa đổi kết quả')
  await fails(say('khth', { ...given('nv2'), ...agree(false, 'dat') }), 400, 'lý do')
  await fails(say('khth', { ...given('nv2'), ...agree('co', 'dat') }), 400, 'không hợp lệ')
  const s0 = await view('khth')
  assert.ok(myWork(s0, person(s0, 'head-KHTH'), allWork(s0)).some((x) => x.key === `step/coop/agree/${CODE}` && x.tab === 'approve'))
  await ok(say('khth', { ...given('nv2'), ...agree(true, 'dat') }))
  assert.equal(missing(await view('hcqt')), null)
  let { state } = await load()
  assert.deepEqual(coopTodo(state, person(state, 'head-KHTH'))[0].nos, NOS.slice(1))
  // khoa chủ trì chấm lại: xác nhận cũ hết hiệu lực
  await ok(save('hcqt', ['assessments', A1, graded('khongdat')]))
  assert.match(missing(await view('hcqt')), /Chờ khoa hỗ trợ xác nhận/)
  state = (await load()).state
  assert.equal(conflictOf(state, CODE, 1), null)
  assert.ok(coopTodo(state, person(state, 'head-KHTH'))[0].nos.includes(1))

  // không đồng ý: chờ chấm lại hoặc Phòng QLCL quyết định
  await ok(say('khth', { ...given('nv2'), ...agree(false, 'khongdat', { note: 'Đã khắc phục' }) }))
  assert.match(missing(await view('hcqt')), /không đồng ý/)
  assert.deepEqual(conflictOf(await view('hcqt'), CODE, 1), { kind: 'confirm', against: [{ unit: 'KHTH', note: 'Đã khắc phục' }], decided: false })
  state = (await load()).state
  assert.deepEqual(coopTodo(state, person(state, 'head-QLCL')), [{ kind: 'decide', code: CODE, nos: [1] }])
  const rule = (result, more) => ({ decided: { result, note: 'Theo biên bản', by: 'head-QLCL', at: AT, ...more } })
  await ok(save('admin', ['assessments', A1, { ...graded('dat'), ...rule('dat') }])) // QLCL theo ý khoa hỗ trợ
  state = (await load()).state
  assert.equal(missing(state), null)
  assert.deepEqual(conflictOf(state, CODE, 1), { kind: 'confirm', against: [], decided: true })
  // khoa chủ trì chấm lại khác đi thì quyết định không còn hiệu lực
  await ok(save('hcqt', ['assessments', A1, { ...graded('khongdat'), ...rule('dat') }]))
  assert.match(missing((await load()).state), /không đồng ý/)
})

test('double: thiếu, lệch, khớp; chỉ Phòng QLCL quyết định, có lý do và trùng kết quả', async () => {
  await ok(rules({ grade: 'double' }))
  const check = (unit, result) => sql('unitChecks', `${ROUND}/${unit}/${CODE}`, items(result ? { result, note: 'Xem tại chỗ', by: `head-${unit}`, at: AT } : {}))
  assert.match(missing(await view('hcqt')), /Chưa có kết quả chấm độc lập/)
  await check('HCQT', 'dat') // khoa chủ trì tự chấm thì không phải độc lập
  await check('CNTT')
  assert.match(missing(await view('hcqt')), /Chưa có kết quả chấm độc lập/)
  await check('CNTT', 'dat')
  for (const who of ['admin', 'hcqt']) assert.equal(missing(await view(who)), null, who)
  await check('CNTT', 'khongdat')
  for (const who of ['admin', 'hcqt']) {
    const s = await view(who)
    assert.match(missing(s), /lệch nhau/)
    assert.deepEqual(conflictOf(s, CODE, 1), { kind: 'double', against: [{ unit: 'CNTT', result: 'khongdat', note: 'Xem tại chỗ' }], decided: false })
    // cả khoa chủ trì lẫn Phòng QLCL đều có việc để gỡ chỗ lệch
    assert.deepEqual(coopTodo(s, person(s, who === 'admin' ? 'head-QLCL' : 'head-HCQT')), [{ kind: who === 'admin' ? 'decide' : 'recheck', code: CODE, nos: [1] }])
  }

  const decide = (who, by, more, result = 'dat') => save(who, ['assessments', A1, { ...graded(result), decided: { result, note: 'Đã kiểm tra lại', by, at: AT, ...more } }])
  for (const [who, id] of [['hcqt', 'head-HCQT'], ['cntt', 'head-CNTT'], ['giamdoc', 'u-gd']]) await fails(decide(who, id), 403, 'Phòng QLCL')
  await fails(decide('admin', 'head-QLCL', { note: ' ' }), 400, 'lý do')
  await fails(decide('admin', 'head-QLCL', { result: 'khongdat' }), 400, 'trùng kết quả')
  await fails(decide('admin', 'head-HCQT'), 400, 'người quyết định')
  await fails(save('admin', ['assessments', `${ROUND}/${CODE}#2`, { ...graded(), decided: { result: 'dat', note: 'x', by: 'head-QLCL', at: AT } }]), 400, 'không có kết quả lệch')
  await ok(decide('admin', 'head-QLCL'))
  const { state } = await load()
  assert.equal(missing(state), null)
  assert.equal(conflictOf(state, CODE, 1).decided, true)
  for (const id of ['head-QLCL', 'head-HCQT']) assert.deepEqual(coopTodo(state, person(state, id)), [], id)
  await fails(save('hcqt', ['assessments', A1, graded()]), 403, 'Phòng QLCL') // khoa không xóa được quyết định
  await ok(save('hcqt', ['assessments', A1, { ...state.assessments[ROUND][`${CODE}#1`], evidence: 'Bổ sung' }]))

  // hồ sơ đã gửi: không quyết định lại, không sửa kết quả chấm độc lập
  await sql('dossiers', `${ROUND}/${CODE}`, { status: 'submitted', history: [] })
  const locked = (await load()).state
  assert.equal(canDecide(locked, person(locked, 'head-QLCL'), CODE, 1), false)
  await fails(decide('admin', 'head-QLCL'), 403, 'đã gửi thẩm định')
  await fails(save('cntt', ['unitChecks', `${ROUND}/CNTT/${CODE}`, items({ result: 'dat', by: 'head-CNTT', at: AT })]), 403, 'đã gửi thẩm định')
})

test('double: không bên nào thấy kết quả bên kia trước khi cả hai đã chấm', async () => {
  await ok(rules({ grade: 'double' }))
  // KHTH vừa hỗ trợ (xem được tiêu chí) vừa chấm độc lập
  const id = `${ROUND}/KHTH/${CODE}`
  await sql('unitChecks', id, items({}))
  await ok(save('hcqt', ['assessments', A1, { ...graded('khongdat'), gap: 'Bí mật khoảng trống' }]))
  await sql('dossiers', `${ROUND}/${CODE}`, { status: 'returned', submittedBy: 'head-HCQT', submittedAt: AT, history: [{ at: AT, by: 'head-HCQT', status: 'submitted', results: { 1: 'khongdat', 2: 'dat' } }, { at: AT, by: 'head-QLCL', status: 'returned', note: 'Bổ sung' }] })
  await call.hcqt('POST', '/api/changes', { log: `Chấm tiêu chí ${CODE}.1: Không đạt`, link: `#/standards/${CODE}`, changes: [{ collection: 'documents', id: `d${Date.now()}`, data: { id: `d${Date.now()}`, title: 'x', createdBy: 'head-HCQT' }, version: 0 }] })

  let s = await view('khth')
  const all = (await load()).state
  // giữ updatedBy để tính ai đã làm hồ sơ giống máy chủ
  assert.deepEqual(s.assessments[ROUND][`${CODE}#1`], { updatedBy: 'head-HCQT' })
  for (const p of ['head-HCQT', 'head-KHTH', 'head-QLCL']) assert.equal(isAuthor(s, person(s, p), CODE, ROUND), isAuthor(all, person(all, p), CODE, ROUND), p)
  assert.equal(s.assessments[ROUND][`${CODE}#2`].result, 'dat') // chỉ giấu tiêu chí được phân
  assert.deepEqual(s.dossiers[`${ROUND}/${CODE}`].history[0].results, { 2: 'dat' })
  assert.ok(!JSON.stringify(s).includes('Bí mật khoảng trống') && !s.activity.some((a) => a.text.includes('Không đạt')))
  // việc khắc phục và quyết định khắc phục của khoa chủ trì cũng cho biết Không đạt
  const fix = { id: 'kp', title: 'Khắc phục 1', standardCode: CODE, criteria: [1], unitId: 'HCQT', assigneeId: 'head-HCQT', status: 'todo', capa: { gap: 'x' } }
  const sent = all.dossiers[`${ROUND}/${CODE}`]
  // việc không có phần khắc phục cũng lộ qua mô tả; việc giao cho chính khoa đang chấm thì vẫn phải thấy để làm
  const plain = { ...fix, id: 'thuong', title: `Thực hiện tiêu chí ${CODE}.1`, description: 'Khoảng trống: Chưa có văn bản', capa: undefined }
  const leak = viewOf({ ...all, tasks: [fix, plain, { ...plain, id: 'khac', criteria: [2] }, { ...plain, id: 'giao', unitId: 'KHTH', assigneeId: 'nv2' }], dossiers: { [`${ROUND}/${CODE}`]: { ...sent, fixes: { 1: true }, history: [...sent.history, { status: 'fix', fixes: { 1: true } }] } } }, person(all, 'head-KHTH'))
  assert.deepEqual(leak.tasks.map((t) => t.id), ['khac', 'giao'])
  const shown = leak.dossiers[`${ROUND}/${CODE}`]
  assert.deepEqual([shown.fixes, shown.history.at(-1).fixes], [{}, {}])
  const line = (await pool.query(`select id from activity where changes::text like '%Bí mật%'`)).rows[0]
  assert.equal((await call.khth('GET', `/api/activity/${line.id}`)).status, 404)
  // hồ sơ đã gửi thì hết giấu
  assert.equal(viewOf({ ...all, dossiers: { [`${ROUND}/${CODE}`]: { status: 'submitted', history: [] } } }, person(all, 'head-KHTH')).assessments[ROUND][`${CODE}#1`].result, 'khongdat')

  // khoa chủ trì xóa kết quả, khoa kia chấm: khoa chủ trì chỉ biết là đã chấm
  await sql('assessments', A1, { ...graded(), result: null })
  await ok(save('khth', ['unitChecks', id, items({ result: 'dat', note: 'Ghi chú kín', by: 'head-KHTH', at: AT })]))
  s = await view('hcqt')
  assert.deepEqual(s.unitChecks[id], items({ hidden: true }))
  assert.equal(missing(s), 'Chưa có kết quả')
  assert.equal(conflictOf(s, CODE, 1), null)
  // vừa chấm trên máy mình, chưa tải lại
  const local = structuredClone(s)
  local.assessments[ROUND][`${CODE}#1`] = graded()
  assert.match(missing(local), /Đang đối chiếu/)
  // cả hai đã chấm thì hiện
  await ok(save('hcqt', ['assessments', A1, graded('khongdat')]))
  assert.equal((await view('hcqt')).unitChecks[id].items[1].result, 'dat')
  assert.equal((await view('khth')).assessments[ROUND][`${CODE}#1`].result, 'khongdat')
  // đã thấy điểm của nhau thì khoa chấm độc lập không đổi, không xóa điểm được, kể cả Phòng QLCL làm thay; ghi chú vẫn sửa được
  await pool.query(`delete from records where collection = 'dossiers'`)
  const score = (result, by = 'head-KHTH', note = 'Ghi chú kín') => ['unitChecks', id, items({ result, note, by, at: AT })]
  for (const r of ['khongdat', null]) await fails(save('khth', score(r)), 403, 'điểm đã khóa')
  await fails(save('admin', score('khongdat', 'head-QLCL')), 403, 'điểm đã khóa')
  await ok(save('khth', score('dat', 'head-KHTH', 'Bổ sung lý do')))
  // khoa chủ trì không bỏ kết quả để mở khóa cho khoa kia được, chấm lại thì được
  for (const r of [null, undefined]) await fails(save('hcqt', ['assessments', A1, { ...graded(), result: r }]), 403, 'không bỏ kết quả')
  await fails(save('admin', ['assessments', A1, null]), 403, 'không bỏ kết quả')
  await ok(save('hcqt', ['assessments', A1, graded('dat')]))
  await fails(save('khth', score('khongdat')), 403, 'điểm đã khóa')
  await ok(save('hcqt', ['assessments', A1, graded('khongdat')]))
  // chấm nhầm: Phòng QLCL bỏ phân rồi phân lại
  await ok(save('admin', ['unitChecks', id, null]))
  await ok(save('admin', ['unitChecks', id, items({})]))
  assert.deepEqual((await view('khth')).assessments[ROUND][`${CODE}#1`], { updatedBy: 'head-HCQT' })
  await ok(save('khth', score('dat')))
  // hồ sơ bị trả lại thì chấm lại được
  await sql('dossiers', `${ROUND}/${CODE}`, { status: 'returned', history: [] })
  await ok(save('khth', score('khongdat')))
  await ok(save('hcqt', ['assessments', A1, { ...graded(), result: null }]))
  await ok(save('hcqt', ['assessments', A1, graded()]))
  // khoa chấm không xem được tiêu chuẩn: không thấy kết quả khoa chủ trì nhưng biết điểm của mình đã khóa
  const far = `${ROUND}/CNTT/${CODE}`
  const lockedFor = async () => {
    const v = await view('cntt')
    return [isResultLocked(v, 'CNTT', CODE, 1, ROUND), isCheckLocked(v, 'CNTT', CODE, 1, ROUND)]
  }
  await sql('unitChecks', far, items({ result: 'dat', by: 'head-CNTT', at: AT }))
  assert.deepEqual(await lockedFor(), [false, false]) // hồ sơ đang bị trả lại
  await sql('dossiers', `${ROUND}/${CODE}`, { status: 'draft', history: [] })
  assert.deepEqual(await lockedFor(), [true, false])
  assert.equal((await view('cntt')).assessments[ROUND]?.[`${CODE}#1`], undefined)
  await sql('dossiers', `${ROUND}/${CODE}`, { status: 'submitted', history: [] })
  assert.deepEqual(await lockedFor(), [true, true])
  await sql('unitChecks', far, items({}))
  assert.deepEqual(await lockedFor(), [false, false])
  await pool.query(`delete from records where collection = 'unitChecks' and id = $1`, [far])
  // khoa ngoài không xem được tiêu chuẩn thì không nhận kết quả của ai
  assert.deepEqual((await view('cntt')).unitChecks, {})
})

test('tệp và văn bản trong phần hỗ trợ: người xem được tiêu chí mới mở được, không bị dọn', async () => {
  const up = (name) => call.khth('POST', '/api/files', Buffer.from('noi dung'), { 'content-type': 'text/plain', 'x-file-name': name }).then((r) => r.body.id)
  const fileId = await up('bienban.txt')
  const stray = await up('thua.txt')
  await ok(save('khth', ['documents', 'dk', { id: 'dk', title: 'Quy trình KHTH', unitId: 'KHTH', createdBy: 'head-KHTH' }]))
  assert.ok(!(await view('hcqt')).documents.some((d) => d.id === 'dk'))
  const get = (who, id = fileId) => call[who]('GET', `/api/files/${id}`).then((r) => r.status)
  assert.equal(await get('hcqt'), 404)
  await ok(save('khth', ['coop', COOP, items(given('head-KHTH', { report: report({ proofs: [{ id: 'p1', type: 'file', fileId, name: 'bienban.txt' }, { id: 'p2', type: 'doc', docId: 'dk' }] }) }))]))
  const s = await view('hcqt')
  assert.ok(s.coop[COOP] && s.documents.some((d) => d.id === 'dk'))
  assert.deepEqual((await view('cntt')).coop, {})
  assert.deepEqual([await get('hcqt'), await get('admin'), await get('cntt')], [200, 200, 404])
  assert.equal((await call.admin('DELETE', '/api/files')).status, 204)
  assert.deepEqual([await get('hcqt'), await get('khth', stray)], [200, 404])
  assert.equal((await call.khth('DELETE', `/api/files/${fileId}`)).status, 409)
})

test('xóa kỳ thì xóa luôn phần hỗ trợ; khôi phục bản sao lưu cũ không có coop vẫn chạy', async () => {
  await ok(save('khth', ['coop', COOP, items(given('head-KHTH'))]))
  const prev = (await load()).state
  // bản sao lưu: có và không có coop
  const { coop: _, ...old } = prev
  assert.equal((await call.admin('POST', '/api/import', old)).status, 200)
  assert.deepEqual((await load()).state.coop, {})
  assert.equal((await call.admin('POST', '/api/import', prev)).status, 200)
  assert.deepEqual((await load()).state.coop, prev.coop)

  // giao diện gửi kèm lệnh xóa từng bản ghi
  const next = structuredClone(prev)
  next.rounds = []
  next.coop = {}
  next.assessments = {}
  const gone = diff(prev, next)
  assert.deepEqual(gone.map((c) => c.collection), ['rounds', 'coop'])
  await ok(save('admin', ...gone.map((c) => [c.collection, c.id, null])))
  const left = async () => (await pool.query(`select count(*)::int as n from records where collection in ('coop', 'assessments')`)).rows[0].n
  assert.equal(await left(), 0)
  // phần khoa vừa nộp mà giao diện chưa biết cũng không sót lại
  await sql('rounds', ROUND, { id: ROUND, name: 'x', status: 'open' })
  await sql('coop', COOP, items(given('head-KHTH')))
  await ok(save('admin', ['rounds', ROUND, null]))
  assert.equal(await left(), 0)
})

test('nhắc việc gửi đúng người ghi ở people', async () => {
  const { state } = await load()
  const key = `review/${ROUND}/${CODE}/2026-12-30`
  const s = {
    ...state,
    // bước của quy trình giao đích danh nv2
    rounds: [{ ...state.rounds[0], flow: { actors: [{ id: 'a', who: 'people', people: ['nv2'], name: 'A' }], steps: [{ id: 'start', actors: [] }, { id: 's1', name: 'Xem', actors: ['a'] }, { id: 'end', actors: [] }], links: [{ id: 'l0', from: 'start', to: 's1' }, { id: 'l1', from: 's1', to: 'end' }] } }],
    dossiers: { [`${ROUND}/${CODE}`]: { status: 'reviewing', step: 's1', reviewDue: '2026-12-30', submittedBy: 'head-HCQT', submittedAt: AT, history: [{ at: AT }] } },
    reminders: { [key]: { by: 'nv2', at: AT, note: 'Đã xem' } },
  }
  assert.ok(viewOf(s, person(s, 'nv2')).reminders[key])
  assert.ok(!viewOf(s, person(s, 'nv3')).reminders[key])
})

test('hai người ghi ý kiến cùng lúc không bị coi là ghi đè nhau', () => {
  const key = `${ROUND}/${CODE}`
  const st = (d) => ({ dossiers: { [key]: d } })
  const d0 = { status: 'reviewing', step: 's1', votes: {}, history: [] }
  const theirs = { ...d0, votes: { a: { ok: true, at: AT } }, history: [{ by: 'a' }] }
  // ý kiến của mình làm đủ số nên hồ sơ sang bước sau, votes bị xóa
  const { votes: _, ...moved } = { ...theirs, step: 's2', history: [...theirs.history, { by: 'b', moved: 'l1' }] }
  assert.doesNotThrow(() => guard(st(d0), st(theirs), diff(st(theirs), st(moved))))
  // người kia đã chuyển bước thì vẫn báo
  assert.throws(() => guard(st(d0), st({ ...d0, step: 's3' }), diff(st({ ...d0, step: 's3' }), st(moved))), Conflict)
})
