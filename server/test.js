// Chạy trên PostgreSQL thật, trong schema riêng rồi xóa đi nên không đụng dữ liệu đang có.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import pg from 'pg'

const SCHEMA = 'bvna_test'
process.env.PGOPTIONS = `-c search_path=${SCHEMA}`
const { app, seed } = await import('./app.js')
const { migrate, pool } = await import('./db.js')
const { importPeople } = await import('./import-people.js')
const { shapeIssue } = await import('./shape.js')
const { Conflict, diff, factsOf, guard, merge, toRecords } = await import('../frontend/src/lib/records.js')
const { STANDARDS, STD_BY_CODE, DEFAULT_ASSIGN, phaseOf } = await import('../frontend/src/data/catalog.js')
const { DEFAULT_CONFIG, configOf } = await import('../frontend/src/lib/config.js')
const { applyDossier, dossierActions, dossierBlock, lastIssues, missingOf, returnWork, roundBlock, spreadReviews, stepBlock, undecidedBlock, voteState, waitingOn } = await import('../frontend/src/lib/dossier.js')
const { assignmentOf, ownPerms, taskStep } = await import('../frontend/src/lib/perm.js')
const { canHandleReminder, remindersOf } = await import('../frontend/src/lib/remind.js')
const { ackDue, coopUnits, critRespKey, leadScopes, resetInside, respAt, respOf, respProgress, supportScopes } = await import('../frontend/src/lib/resp.js')
const { metricIssues, metricOk, latestMetrics, nextPeriod, twinMetric } = await import('../frontend/src/lib/metrics.js')
const { milestoneStats, missingDocs } = await import('../frontend/src/lib/roadmap.js')
const { initialState } = await import('../frontend/src/lib/initial.js')
const { canOpen, visibleCodes, visibleCrits } = await import('../frontend/src/lib/view.js')
const { addWorkdays, allCrits, critOf, critsOf, daysLeft, docIssues, dropText, fmtDate, hospitalStats, passBlock, passOf, rateText, reviewDate, riskOf, settle, shiftDay, standardStats, targetTotals, todayISO, toMonth } = await import('../frontend/src/lib/rules.js')
const { applyCrits, applyImport, critSheet, frozenRounds, planImport, writeCrit } = await import('../frontend/src/lib/criteria.js')
const { BAD_LINK, reportBlock } = await import('../frontend/src/lib/report.js')
const { readXlsx, writeXlsx, zip } = await import('../frontend/src/lib/xlsx.js')
const { checkRows, checkStats } = await import('../frontend/src/lib/unitCheck.js')
const { allWork, alertsFor, assignBlock, escalations, fixDays, fixDue, fixLimitBlock, gradesWork, leadStats, workDue } = await import('../frontend/src/lib/work.js')
const { groupItems, myWork } = await import('../frontend/src/lib/mywork.js')
const { drawn, gripAt, ratioAt, routes, slide, toLine } = await import('../frontend/src/lib/flowline.js')
const { cancelSupportTask, closeBlock, finishSupport, submitBlock } = await import('../frontend/src/lib/taskflow.js')
const { actorsOf, blankFlow, fixFlow, flowIssues, flowShape, isBack, needText, orderOf, sampleFlow, tidy } = await import('../frontend/src/lib/flow.js')
const { canCloseTask, canConfirmEffect } = await import('../frontend/src/lib/perm.js')
const { fixOwner } = await import('../frontend/src/lib/work.js')
const { usernameFor } = await import('../frontend/src/lib/username.js')
const { backupBlob, readBackup } = await import('../frontend/src/lib/backup.js')
const { passedSteps, withoutTask } = await import('../frontend/src/lib/dossier.js')

const PASS = 'mat-khau-thu'
const HCQT_CODES = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT').map((s) => s.code)
const FRESH = HCQT_CODES.at(-1) // tiêu chuẩn duy nhất của HCQT chưa được gửi lúc bắt đầu, dùng để thử luồng gửi, nhận
let server, base
const root = new pg.Client()

async function client(username, password = PASS) {
  let cookie = ''
  const call = async (method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body)
    const res = await fetch(base + path, { method, headers: { cookie, ...(body && !raw && { 'content-type': 'application/json' }), ...headers }, body: raw ? body : body && JSON.stringify(body) })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    const text = await res.text()
    return { status: res.status, headers: res.headers, text, body: res.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : null }
  }
  if (!username) return call
  if ((await call('POST', '/api/login', { username, password })).status === 200) return call
  // tài khoản vừa cấp: vào bằng mật khẩu tạm rồi đổi
  assert.equal((await call('POST', '/api/login', { username, password: username })).status, 200)
  assert.equal((await call('POST', '/api/password', { current: username, password })).status, 204)
  return call
}
const change = (call, ...changes) => call('POST', '/api/changes', { changes })
const add = (collection, id, data) => ({ collection, id, data })
// Ghi Đạt cho mọi tiêu chí chưa chấm của một kỳ, thẳng vào CSDL
const gradeAll = (round, only = () => true) =>
  pool.query(`insert into records (collection, id, data) select 'assessments', i, '{"result":"dat"}' from unnest($1::text[]) i on conflict do nothing`, [STANDARDS.flatMap((s) => s.criteria.filter(only).map((c) => `${round}/${s.code}#${c.no}`))])

let admin, hcqt, khth, nv
before(async () => {
  await root.connect()
  await root.query(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`)
  await migrate()
  await seed(PASS)
  await seed(undefined) // khởi động lần sau không cần mật khẩu
  await pool.query(`update records set data = data || '{"status":"open"}' where collection = 'rounds' and id = 'r-nen'`) // kỳ nền khởi tạo là dự thảo
  // các tiêu chuẩn còn lại của HCQT, KHTH coi như khoa đã nhận
  for (const { code } of STANDARDS) {
    const { lead } = DEFAULT_ASSIGN[code]
    if (['HCQT', 'KHTH'].includes(lead) && code !== FRESH)
      await pool.query("insert into records (collection, id, data) values ('resp', $1, $2)", [code, { ack: { status: 'accepted', by: `head-${lead}`, at: '2026-12-20' } }])
  }
  server = app.listen(0)
  await new Promise((ok) => server.once('listening', ok))
  base = `http://127.0.0.1:${server.address().port}`

  admin = await client('admin')
  assert.equal((await change(admin, add('people', 'nv1', { id: 'nv1', name: 'Nhân viên', unitId: 'HCQT', role: 'member' }))).status, 200)
  for (const [id, username] of [['head-HCQT', 'hcqt'], ['head-KHTH', 'khth'], ['nv1', 'nv1']]) assert.equal((await admin('PUT', `/api/accounts/${id}`, { username })).status, 204)
  hcqt = await client('hcqt') // HCQT chủ trì tiêu chuẩn 1.1.1
  khth = await client('khth')
  nv = await client('nv1')
})
after(async () => {
  server?.close()
  await pool.end()
  await root.query(`drop schema if exists ${SCHEMA} cascade`)
  await root.end()
})

test('gộp biểu mẫu với thay đổi của người khác', () => {
  const base = { title: 'A', due: '1', leadId: 'x', checklist: [{ id: 'c1', done: false }, { id: 'c2' }] }
  // người khác đổi hạn và thêm bước; mình đánh dấu xong, bỏ c2, bỏ tổ
  const current = { ...base, due: '2', checklist: [...base.checklist, { id: 'c3' }] }
  const form = { ...base, leadId: undefined, checklist: [{ id: 'c1', done: true }, { id: 'c4' }] }
  assert.deepEqual(merge(current, base, form), { title: 'A', due: '2', checklist: [{ id: 'c1', done: true }, { id: 'c3' }, { id: 'c4' }] })
  assert.throws(() => merge({ ...base, title: 'B' }, base, { ...base, title: 'C' }), Conflict)
  // trả lại chữ vừa gõ
  assert.throws(() => merge({ ...base, title: 'B' }, base, { ...base, title: 'Tổ phó tổ điện' }), /"Tổ phó tổ điện"/)
  // hai người cùng thêm buổi tập huấn vào mốc chưa có buổi nào: giữ cả hai
  assert.deepEqual(merge({ id: 'm', sessions: [{ id: 'b1' }] }, { id: 'm' }, { id: 'm', sessions: [{ id: 'b2' }] }), { id: 'm', sessions: [{ id: 'b1' }, { id: 'b2' }] })
  assert.throws(() => merge({ docs: ['a'] }, {}, { docs: ['b'] }), Conflict)
})

test('làm lại thao tác không ghi đè lên phần người khác vừa sửa', () => {
  const st = (data, more) => ({ tasks: [{ id: 't1', ...data }], ...more })
  const save = (base, current, next) => () => guard(base, current, diff(current, next))
  const base = st({ status: 'todo', evidence: undefined, comments: [{ id: 'a' }], checklist: [{ id: 'c1' }, { id: 'c2' }] })
  const edit = (s, patch) => st({ ...s.tasks[0], updatedAt: Math.random(), updatedBy: 'x', ...patch })
  // khác trường, cùng thêm trao đổi, lịch sử: giữ được cả hai
  const theirs = edit(base, { status: 'doing', evidence: '', comments: [{ id: 'a' }, { id: 'b' }], history: [{ at: 1 }] })
  assert.doesNotThrow(save(base, theirs, edit(theirs, { evidence: 'QT 01', comments: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], history: [{ at: 1 }, { at: 2 }] })))
  assert.doesNotThrow(save(base, theirs, edit(theirs, {})))
  // cùng trường: chặn và trả lại chữ vừa gõ; cùng giá trị thì không sao
  assert.throws(save(base, edit(base, { note: 'của họ' }), edit(base, { note: 'của <b>tôi</b>' })), (e) => e instanceof Conflict && e.message.includes('"của  tôi"'))
  assert.throws(save(base, edit(base, { status: 'done' }), edit(base, { status: 'review' })), Conflict)
  assert.doesNotThrow(save(base, edit(base, { status: 'done' }), edit(base, { status: 'done' })))
  // bỏ mất dòng, giá trị người khác vừa thêm hoặc đánh dấu; thêm lại cái họ vừa bỏ
  assert.throws(save(base, edit(base, { checklist: [{ id: 'c1', done: true }, { id: 'c2' }] }), edit(base, { checklist: [{ id: 'c1' }, { id: 'c2', done: true }] })), Conflict)
  assert.throws(save(base, edit(base, { docIds: ['d1'] }), edit(base, { docIds: ['d2'] })), Conflict)
  assert.throws(save(st({ docIds: ['d1', 'd2'] }), st({ docIds: ['d1'] }), st({ docIds: ['d1', 'd2', 'd3'] })), Conflict)
  // xóa bản ghi người khác vừa sửa; bản ghi không ai đụng thì xóa được
  assert.throws(save(base, edit(base, { status: 'doing' }), { tasks: [] }), Conflict)
  assert.doesNotThrow(save(base, edit(base, {}), { tasks: [] }))
})

test('so sánh trạng thái: xóa kỳ không kèm từng kết quả của kỳ', () => {
  const prev = { rounds: [{ id: 'r1' }, { id: 'r2' }], tasks: [{ id: 't1', a: 1, b: undefined }], assessments: { r1: { '1.1.1#1': { result: 'dat' } }, r2: {} } }
  const next = { rounds: [{ id: 'r2' }], tasks: [{ a: 1, id: 't1' }], assessments: { r2: { '1.1.1#1': { result: 'khongdat' } } } }
  assert.deepEqual(diff(prev, next), [
    { collection: 'assessments', id: 'r2/1.1.1#1', data: { result: 'khongdat' } },
    { collection: 'rounds', id: 'r1', data: null },
  ])
})

test('chưa đăng nhập thì không đọc, ghi được gì', async () => {
  const anon = await client()
  for (const [m, p] of [['GET', '/api/state'], ['POST', '/api/changes'], ['GET', '/api/files/x'], ['GET', '/api/accounts'], ['POST', '/api/import']]) assert.equal((await anon(m, p)).status, 401, p)
  assert.equal((await anon('POST', '/api/login', { username: 'admin', password: 'sai' })).status, 401)
})

test('khóa tạm sau 5 lần đăng nhập sai', async () => {
  const anon = await client()
  const codes = []
  for (let i = 0; i < 6; i++) codes.push((await anon('POST', '/api/login', { username: 'ai-do', password: 'sai' })).status)
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429])
})

test('trạng thái khởi tạo có đủ dữ liệu mặc định', async () => {
  const { state } = (await admin('GET', '/api/state')).body
  assert.equal(state.currentUserId, 'head-QLCL')
  assert.equal(state.activeRoundId, 'r-nen')
  assert.equal(state.milestones.length, 10)
  assert.ok(state.units.some((u) => u.name === 'Phòng Quản lý chất lượng'))
})

test('đợt phân loại mở sau vẫn mặc định vào kỳ chấm điểm', async () => {
  await pool.query(`insert into records (collection, id, data) values ('rounds', 'pl', '{"id":"pl","kind":"assign","status":"open"}')`)
  assert.equal((await hcqt('GET', '/api/state')).body.state.activeRoundId, 'r-nen')
  await pool.query(`delete from records where collection = 'rounds' and id = 'pl'`)
})

test('chấm điểm: đúng khoa, đúng tiêu chí, kỳ còn mở', async () => {
  const id = 'r-nen/1.1.1#1'
  assert.equal((await change(khth, add('assessments', id, { result: 'dat' }))).status, 403)
  assert.equal((await change(hcqt, add('assessments', 'r-nen/1.1.1#999', { result: 'dat' }))).status, 400)
  assert.equal((await change(hcqt, add('assessments', id, { result: 'dat', verifiedBy: 'head-QLCL' }))).status, 403)
  assert.deepEqual((await change(hcqt, add('assessments', id, { result: 'dat' }))).body.versions, { [`assessments/${id}`]: 1 })
  // hai người sửa cùng bản ghi: người gửi phiên bản cũ bị từ chối
  assert.equal((await change(hcqt, { ...add('assessments', id, { result: 'khongdat' }), version: 1 })).status, 200)
  const stale = await change(admin, { ...add('assessments', id, { result: 'dat' }), version: 1 })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.id, id)
  assert.equal((await admin('GET', '/api/state')).body.state.assessments['r-nen']['1.1.1#1'].result, 'khongdat')
  // Không áp dụng chỉ ghi ở Bộ tiêu chí; kết quả của bản cũ đọc ra là chưa chấm, còn nguyên bằng chứng
  assert.equal((await change(hcqt, add('assessments', 'r-nen/1.1.1#2', { result: 'kad' }))).status, 400)
  await pool.query(`insert into records (collection, id, data) values ('assessments', 'r-nen/1.1.1#2', '{"result":"kad","evidence":"QĐ 1","na":{"status":"pending"}}')`)
  assert.deepEqual((await admin('GET', '/api/state')).body.state.assessments['r-nen']['1.1.1#2'], { result: null, evidence: 'QĐ 1' })
  await pool.query(`delete from records where collection = 'assessments' and id = 'r-nen/1.1.1#2'`)

  await change(admin, add('rounds', 'r2', { id: 'r2', name: 'Lần 2', status: 'closed' }))
  assert.equal((await change(admin, add('assessments', 'r2/1.1.1#1', { result: 'dat' }))).status, 403)
})

test('một thay đổi bị từ chối thì cả nhóm không được ghi', async () => {
  const doc = add('documents', 'd1', { id: 'd1', title: 'Quy trình', createdBy: 'head-HCQT', unitId: 'HCQT' })
  assert.equal((await change(hcqt, doc, add('units', 'X', { id: 'X', name: 'Khoa X' }))).status, 403)
  assert.equal((await admin('GET', '/api/state')).body.state.documents.length, 0)
})

test('văn bản: đang làm căn cứ thì không xóa được, kể cả ở kỳ cũ; đã ban hành thì nhân viên không xóa', async () => {
  const doc = (id, more) => add('documents', id, { id, title: id, unitId: 'HCQT', createdBy: 'nv1', ...more })
  const del = async (call, id, collection = 'documents') => (await change(call, { ...add(collection, id, null), version: (await admin('GET', '/api/state')).body.versions[`${collection}/${id}`] }))
  assert.equal((await change(nv, doc('vb'), doc('vb-nhap'), doc('vb-cu', { status: 'draft', versions: [{ id: 'v1', status: 'issued' }] }), doc('vb-bh', { status: 'issued' }))).status, 200)
  const proof = { proofs: [{ id: 'p', type: 'doc', docId: 'vb' }] }
  for (const [collection, id, data] of [
    ['assessments', 'r-cu/1.1.1#1', { result: 'dat', docIds: ['vb'] }],
    ['work', '1.1.1#1', { report: proof }],
    ['coop', 'r-cu/KHTH/1.1.1', { items: { 1: { report: proof } } }],
    ['tasks', 'viec-vb', { id: 'viec-vb', title: 'Việc', unitId: 'HCQT', report: proof }],
    ['milestones', 'moc-vb', { id: 'moc-vb', title: 'Mốc', due: '2028-01-01', docIds: ['vb'] }],
  ]) {
    await pool.query('insert into records (collection, id, data) values ($1, $2, $3)', ['rounds', 'r-cu', { id: 'r-cu', name: 'Kỳ cũ', status: 'closed' }])
    await pool.query('insert into records (collection, id, data) values ($1, $2, $3)', [collection, id, data])
    const r = await del(admin, 'vb')
    assert.equal(r.status, 400, collection)
    assert.match(r.body.error, /căn cứ ở 1 nơi/)
    await pool.query('delete from records where (collection = $1 and id = $2) or id = $3', [collection, id, 'r-cu'])
  }
  assert.deepEqual([(await del(nv, 'vb-bh')).status, (await del(nv, 'vb-cu')).status], [403, 403])
  // đưa về dự thảo mà bỏ dấu vết bản đã ban hành để xóa thì không được, giữ dấu vết thì được
  const draft = async (more) => (await change(nv, { ...doc('vb-bh', { status: 'draft', ...more }), version: 1 })).status
  assert.deepEqual([await draft({}), await draft({ versions: [{ id: 'v1', status: 'issued' }] })], [403, 200])
  for (const [call, id] of [[nv, 'vb'], [nv, 'vb-nhap'], [hcqt, 'vb-bh'], [admin, 'vb-cu']]) assert.equal((await del(call, id)).status, 200, id)
  // mốc tự thêm xóa được, mốc của Kế hoạch thì không
  await change(admin, add('milestones', 'moc-nham', { id: 'moc-nham', title: 'Nhầm', due: '2028-01-01' }))
  assert.deepEqual([(await del(hcqt, 'moc-nham', 'milestones')).status, (await del(admin, 'moc-nham', 'milestones')).status, (await del(admin, 'm5', 'milestones')).status], [403, 200, 400])
})

test('bản ghi sai kiểu thì không nhận, vì làm hỏng trang của mọi người; trường thiếu, trống, lạ vẫn nhận', async () => {
  for (const r of toRecords(initialState())) assert.equal(shapeIssue(r), null)
  const t = { id: 'x', title: 'Việc', status: 'todo', createdBy: 'head-QLCL' }
  const doc = { id: 'x', title: 'Văn bản', createdBy: 'head-QLCL' }
  const bad = {
    tasks: [{ title: undefined }, { title: 5 }, { status: 'la' }, { due: 'mai' }, { due: '2027-13-01' }, { checklist: 'x' }, { checklist: [null] }, { comments: {} }, { report: { proofs: 'x' } }, { standardCode: '9.9.9' }].map((x) => ({ ...t, ...x })),
    documents: [{ standards: '1.1.1' }, { status: 'la' }, { issuedAt: 20270101 }, { file: 'a.pdf' }].map((x) => ({ ...doc, ...x })),
    people: [{ id: 'x', name: 'A', role: 'vua' }, { id: 'x', role: 'member' }],
    milestones: [{ id: 'x', title: 'Mốc', due: '2027-01-01', sessions: [{ title: 'Buổi 1' }] }],
    reports: [{ id: 'x', name: 'Quý I', summary: { dat: 1 } }],
  }
  for (const [collection, list] of Object.entries(bad))
    for (const data of list) {
      const res = await change(admin, add(collection, 'x', data))
      assert.deepEqual([res.status, /: trường /.test(res.body.error)], [400, true], `${JSON.stringify(data)} ${res.text}`)
    }
  for (const [collection, id, data] of [
    ['assessments', 'r-nen/1.1.1#9', { docIds: 'd1' }], ['assessments', 'r-nen/1.1.1#9', { freq: 9 }], ['assessments', 'r-nen/1.1.1#9', { samples: [{ files: 'x' }] }], ['dossiers', 'r-nen/1.1.1', { status: 'submitted', history: 'x' }],
    ['resp', '1.1.1#1', { sent: { by: 'head-QLCL', at: 'hôm qua' } }], ['resp', '1.1.1#1', { due: 'mai' }], ['resp', '1.1.1#1', { support: 'KHTH' }], ['overrides', '1.1.1', { crits: { 1: 'x' } }], ['work', '1.1.1#1', { blocker: 'x', history: 'x' }],
  ]) assert.match((await change(admin, add(collection, id, data))).text, /: trường /, id)
  assert.equal((await admin('GET', '/api/state')).status, 200)
  assert.equal(shapeIssue(add('tasks', 'x', { ...t, due: '', start: null, criteria: null, la: 1, report: { proofs: null } })), null)
  // dữ liệu hỏng có từ trước không chặn việc sửa chỗ khác, nhưng không ghi thêm được chỗ hỏng mới
  const old = { ...t, due: 'mai', checklist: [{ id: 'c', done: 'x' }] }
  assert.equal(shapeIssue(add('tasks', 'x', { ...old, title: 'Tên mới', checklist: [...old.checklist, { id: 'c2', text: 'Bước 2' }] }), old), null)
  assert.match(shapeIssue(add('tasks', 'x', { ...old, due: 'mốt' }), old), /trường due/)
})

test('nhật ký: không đổi gì thì không ghi dòng nào; dòng nào cũng kể bản ghi đã đổi', async () => {
  const lines = async () => (await admin('GET', '/api/state')).body.state.activity
  const t = { id: 'tlog', title: 'Việc', status: 'todo', assigneeId: 'nv1', unitId: 'HCQT', createdBy: 'head-QLCL', progress: 0 }
  assert.equal((await change(admin, add('tasks', 'tlog', t))).status, 200)
  const before = (await lines()).length
  const log = 'Phê duyệt hồ sơ 2.1.3'
  const send = (data) => nv('POST', '/api/changes', { log, changes: [{ ...add('tasks', 'tlog', data), version: 1 }] })
  assert.deepEqual((await send(t)).body, { versions: {} })
  assert.equal((await lines()).length, before)
  assert.equal((await send({ ...t, comments: [{ id: 'c', by: 'nv1', at: '2027-01-02T01:00:00.000Z', text: 'x' }] })).status, 200)
  const [line] = await lines()
  assert.equal(line.text, log)
  assert.deepEqual((await admin('GET', `/api/activity/${line.id}`)).body, [{ c: 'tasks', id: 'tlog', f: {} }])
  await change(admin, { ...add('tasks', 'tlog', null), version: 2 })
})

test('gửi lại cùng thao tác không ghi hai lần; dữ liệu chưa đổi thì trả 304', async () => {
  const body = { op: 'op-1', changes: [add('documents', 'd9', { id: 'd9', title: 'A', createdBy: 'head-QLCL' })] }
  assert.equal((await admin('POST', '/api/changes', body)).body.versions['documents/d9'], 1)
  assert.equal((await admin('POST', '/api/changes', body)).body.duplicate, true)
  const etag = (await admin('GET', '/api/state')).headers.get('etag')
  assert.equal((await admin('GET', '/api/state', undefined, { 'if-none-match': etag })).status, 304)
  await change(admin, { ...add('documents', 'd9', null), version: 1 })
  assert.equal((await admin('GET', '/api/state', undefined, { 'if-none-match': etag })).status, 200)
})

test('phân công: khoa chủ trì chỉ định đầu mối, không tự đổi khoa chủ trì', async () => {
  assert.equal((await change(hcqt, add('resp', '1.1.1#1', { lead: 'KHTH' }))).status, 403)
  assert.equal((await change(khth, add('resp', '1.1.1#1', { focal: 'head-KHTH' }))).status, 403)
  assert.equal((await change(hcqt, add('resp', '1.1.1#1', { focal: 'nv1' }))).status, 200)
  // đầu mối nộp, không tự duyệt; trưởng khoa duyệt, không tự thẩm định
  assert.equal((await change(nv, add('work', '1.1.1#1', { status: 'review', submittedBy: 'nv1' }))).status, 200)
  const step = (call, version, data) => change(call, { ...add('work', '1.1.1#1', { submittedBy: 'nv1', ...data }), version }).then((r) => r.status)
  assert.equal(await step(nv, 1, { status: 'approved', approvedBy: 'nv1' }), 403)
  assert.equal(await step(hcqt, 1, { status: 'approved', approvedBy: 'head-HCQT' }), 200)
  // thẩm định chỉ làm ở hồ sơ, kể cả Phòng QLCL cũng không thẩm định từng tiêu chí
  assert.equal(await step(hcqt, 2, { status: 'verified', approvedBy: 'head-HCQT' }), 403)
  assert.equal(await step(admin, 2, { status: 'verified', approvedBy: 'head-HCQT', verifiedBy: 'head-QLCL' }), 403)

  // trưởng khoa tự làm: chuyển thẳng QLCL và phải ghi rõ; người khác, kể cả QLCL, không tự duyệt
  const w = (by, more) => ({ status: 'approved', submittedBy: by, approvedBy: by, ...more })
  assert.equal((await change(hcqt, add('work', '1.1.1#3', w('head-HCQT')))).status, 400)
  assert.equal((await change(admin, add('work', '1.1.1#3', w('head-QLCL', { direct: true })))).status, 403)
  assert.equal((await change(hcqt, add('work', '1.1.1#3', w('head-HCQT', { direct: true })))).status, 200)
  assert.equal((await change(nv, add('work', '1.1.1#1', { direct: true }))).status, 409)
})

test('phân công: khoa, đầu mối phải có thật', async () => {
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await admin('GET', '/api/state')).body.versions[`${collection}/${id}`] })).status
  for (const data of [{ lead: 'KHONG-CO' }, { support: ['KHTH', 'KHONG-CO'] }, { focal: 'khong-co' }, { focal: 'head-KHTH' }, { lead: 'KHTH', focal: 'nv1' }]) assert.equal(await put(admin, 'resp', '1.1.1#7', data), 400, JSON.stringify(data))
  for (const data of [{ lead: 'KHONG-CO' }, { coop: ['KHONG-CO'] }]) assert.equal(await put(admin, 'overrides', '1.1.3', data), 400, JSON.stringify(data))
  assert.equal(await put(hcqt, 'resp', '1.1.1#7', { focal: 'head-KHTH' }), 400)
  assert.equal(await put(admin, 'resp', '1.1.1#7', { lead: 'KHTH', focal: 'head-KHTH', support: ['HCQT'] }), 200)
  // khoa hỗ trợ đã bị bỏ từ trước không chặn việc sửa phần khác
  await pool.query(`update records set data = data || '{"support":["DA-BO"]}' where collection = 'resp' and id = '1.1.1#7'`)
  assert.equal(await put(admin, 'resp', '1.1.1#7', { lead: 'KHTH', focal: 'head-KHTH', support: ['DA-BO', 'HCQT'], note: 'Ghi thêm' }), 200)
  assert.equal(await put(admin, 'resp', '1.1.1#7', null), 200)
})

test('trưởng khoa chấm và duyệt một lần; đầu mối chỉ nộp minh chứng', async () => {
  const [key, id] = ['1.1.1#4', 'r-nen/1.1.1#4']
  const at = '2026-12-23T01:00:00.000Z'
  const proof = { evidence: 'Biên bản', docIds: [], updatedAt: at, updatedBy: 'nv1' }
  // nhân viên khoa chủ trì nhưng không phải đầu mối thì không ghi được gì
  assert.equal((await change(nv, add('assessments', id, proof))).status, 403)
  assert.equal((await change(hcqt, add('resp', key, { focal: 'nv1' }))).status, 200)
  assert.equal((await change(nv, add('assessments', id, { ...proof, result: 'dat' }))).status, 403)
  assert.equal((await change(nv, add('assessments', id, { ...proof, method: 'quansat' }))).status, 403)
  assert.equal((await change(nv, add('assessments', id, proof), add('work', key, { status: 'review', submittedBy: 'nv1', evidence: 'Biên bản' }))).status, 200)

  const { state } = (await admin('GET', '/api/state')).body
  const who = (x) => state.people.find((p) => p.id === x)
  assert.deepEqual(['head-HCQT', 'nv1', 'head-KHTH'].map((x) => gradesWork(state, who(x), '1.1.1', 4)), [true, false, false])
  assert.equal(gradesWork({ ...state, activeRoundId: 'r-phanloai' }, who('head-HCQT'), '1.1.1', 4), false) // ngoài kỳ chấm thì chỉ duyệt minh chứng

  // chấm và duyệt đi cùng một lần ghi
  const graded = { ...proof, result: 'dat', updatedBy: 'head-HCQT' }
  const done = { status: 'approved', submittedBy: 'nv1', approvedBy: 'head-HCQT', evidence: 'Biên bản' }
  assert.equal((await change(hcqt, { ...add('assessments', id, graded), version: 1 }, { ...add('work', key, done), version: 1 })).status, 200)
  // đầu mối bổ sung sau khi bị trả: giữ nguyên kết quả đã chấm, không đổi được
  assert.equal((await change(nv, { ...add('assessments', id, { ...graded, evidence: 'Biên bản 2', updatedBy: 'nv1' }), version: 2 })).status, 200)
  assert.equal((await change(nv, { ...add('assessments', id, { ...graded, result: 'khongdat', updatedBy: 'nv1' }), version: 3 })).status, 403)
  await pool.query("delete from records where id in ($1, $2)", [key, id])
})

test('phân công: QLCL gửi, khoa nhận hoặc trả lại từng tiêu chí, QLCL chuyển hoặc giữ nguyên kèm lý do', async () => {
  const load = async () => (await admin('GET', '/api/state')).body
  const at = '2026-12-23T01:00:00.000Z'
  const put = async (call, key, data) => (await change(call, { ...add('resp', key, data), version: (await load()).versions[`resp/${key}`] ?? 0 })).status
  const status = async (no) => respOf((await load()).state, FRESH, no).ackStatus
  const h = (s, more) => ({ status: s, by: 'head-HCQT', at, lead: 'HCQT', ...more })
  const work = (no) => change(hcqt, add('work', `${FRESH}#${no}`, { status: 'doing' })).then((r) => r.status)

  // chưa gửi thì khoa chưa nhận được; chưa nhận thì chưa làm, chưa chấm được
  assert.equal(await put(hcqt, FRESH, { ack: h('accepted') }), 400)
  assert.equal(await put(hcqt, FRESH, { sent: { by: 'head-HCQT', at } }), 403)
  // chưa có lãnh đạo chỉ đạo thì chưa gửi được cho khoa; phân lãnh đạo cùng lúc gửi thì được
  const lead = async (leader, ...more) => (await change(admin, { ...add('overrides', FRESH, { ...(await load()).state.overrides[FRESH], leader }), version: (await load()).versions[`overrides/${FRESH}`] ?? 0 }, ...more)).status
  const send = { sent: { by: 'head-QLCL', at }, note: 'Tập huấn toàn khoa', proof: 'Biên bản' }
  assert.equal(await lead(null), 200)
  assert.equal(await put(admin, FRESH, send), 400)
  assert.equal(await lead('head-HCQT'), 400) // không phải Ban Giám đốc
  assert.equal(await lead('u-gd', { ...add('resp', FRESH, send), version: (await load()).versions[`resp/${FRESH}`] ?? 0 }), 200)
  const sent = (await load()).state.resp[FRESH]
  assert.equal(await work(1), 403)
  assert.equal((await change(hcqt, add('assessments', `r-nen/${FRESH}#1`, { result: 'khongdat' }))).status, 403)
  assert.equal(await put(hcqt, FRESH, { ...sent, note: 'khoa tự sửa', ack: h('accepted') }), 403)

  // trả lại tiêu chí 2, 3 kèm lý do, nhận phần còn lại
  assert.equal(await put(hcqt, `${FRESH}#2`, { ack: h('transfer') }), 400)
  for (const no of [2, 3]) assert.equal(await put(hcqt, `${FRESH}#${no}`, { ack: h('transfer', { note: 'Không thuộc chuyên môn' }) }), 200)
  assert.equal(await put(hcqt, FRESH, { ...sent, ack: h('accepted') }), 200)
  assert.deepEqual([await status(1), await status(2)], ['accepted', 'transfer'])
  assert.deepEqual([await work(1), await work(2)], [200, 403])
  assert.ok(missingOf((await load()).state, FRESH, 'r-nen').length)
  assert.deepEqual(leadScopes((await load()).state).filter((s) => s.code === FRESH && s.ack.status === 'transfer').map((s) => s.no), [2, 3])

  // giữ nguyên phải có lý do, khoa không trả lại lần nữa mà phải nhận
  const keep = { status: 'kept', kept: true, by: 'head-QLCL', at, lead: 'HCQT' }
  assert.equal(await put(hcqt, `${FRESH}#2`, { ack: { ...keep, by: 'head-HCQT', note: 'x' } }), 403)
  assert.equal(await put(admin, `${FRESH}#2`, { ack: keep }), 400)
  assert.equal(await put(admin, `${FRESH}#2`, { ack: { ...keep, note: 'Theo Phụ lục 1' } }), 200)
  assert.equal(await put(hcqt, `${FRESH}#2`, { ack: h('transfer', { note: 'Vẫn không nhận' }) }), 403)
  assert.equal(await put(hcqt, `${FRESH}#2`, null), 403)
  assert.equal(await put(hcqt, `${FRESH}#2`, { ack: h('accepted', { kept: true, note: 'Theo Phụ lục 1' }) }), 200)
  assert.equal(await work(2), 200)

  // chuyển khoa khác thì khoa mới phải nhận; yêu cầu của QLCL kế thừa, ghi riêng thì lấy phần riêng
  assert.equal(await put(admin, `${FRESH}#3`, { lead: 'KHTH', sent: { by: 'head-QLCL', at }, note: 'Lập kế hoạch' }), 200)
  assert.equal(await put(hcqt, `${FRESH}#3`, { lead: 'KHTH', sent: { by: 'head-QLCL', at }, note: 'Lập kế hoạch', ack: h('accepted') }), 403)
  const { state } = await load()
  assert.deepEqual([respOf(state, FRESH, 3).lead, respOf(state, FRESH, 3).ackStatus], ['KHTH', 'none'])
  assert.deepEqual([respOf(state, FRESH, 1).req.note, respOf(state, FRESH, 3).req.note, respOf(state, FRESH, 3).req.proof], ['Tập huấn toàn khoa', 'Lập kế hoạch', 'Biên bản'])
  // đổi khoa chủ trì cả tiêu chuẩn thì xác nhận riêng của khoa cũ hết hiệu lực
  const moved = { ...state, overrides: { ...state.overrides, [FRESH]: { lead: 'CNTT' } }, resp: { ...state.resp, [FRESH]: {} } }
  assert.equal(respOf(moved, FRESH, 2).ackStatus, 'none')
  assert.ok(!leadScopes(moved).some((s) => s.key === `${FRESH}#2`))

  // đổi khoa rồi đổi lại thì phải gửi, nhận lại từ đầu; phần đã tách cho khoa khác và yêu cầu của QLCL giữ nguyên
  const lv = critOf(state.overrides, FRESH, 2).level
  const back = structuredClone(state)
  Object.assign(back.resp, { [`${FRESH}#1`]: { focal: 'head-HCQT', note: 'riêng' }, [`${FRESH}@${lv}`]: { note: 'mức' } })
  const split = structuredClone(back)
  resetInside(back, FRESH)
  delete back.resp[FRESH].ack
  delete back.resp[FRESH].sent
  assert.deepEqual([respOf(back, FRESH, 2).ackStatus, back.resp[`${FRESH}#2`], back.resp[`${FRESH}#1`]], ['none', undefined, { note: 'riêng' }])
  assert.deepEqual(back.resp[`${FRESH}#3`], state.resp[`${FRESH}#3`])
  // tách riêng một mức: chỉ tiêu chí của mức đó bị xóa xác nhận
  split.resp[`${FRESH}@${lv === 1 ? 2 : 1}`] = { focal: 'head-HCQT' }
  resetInside(split, `${FRESH}@${lv}`)
  assert.equal(split.resp[`${FRESH}#2`], undefined)
  assert.ok(split.resp[FRESH].ack && split.resp[`${FRESH}@${lv === 1 ? 2 : 1}`].focal)
})

test('khoa hỗ trợ nhận hoặc từ chối kèm lý do, không chặn khoa chủ trì', async () => {
  const code = HCQT_CODES.find((c) => c !== FRESH)
  const load = async () => (await admin('GET', '/api/state')).body
  const before = await load()
  const { state } = before
  const o = { ...state.overrides[code], coop: ['KHTH'] }
  assert.equal((await change(admin, { ...add('overrides', code, o), version: before.versions[`overrides/${code}`] ?? 0 })).status, 200)
  const base = state.resp[code]
  const put = async (call, data, key = code) => (await change(call, { ...add('resp', key, data), version: (await load()).versions[`resp/${key}`] ?? 0 })).status
  const a = (status, more) => ({ ...base, supportAck: { KHTH: { status, by: 'head-KHTH', at: '2026-12-25T01:00:00.000Z', ...more } } })
  const wait = async () => supportScopes((await load()).state).filter((s) => s.code === code).map((s) => [s.unit, s.ack?.status])
  assert.deepEqual(await wait(), [['KHTH', undefined]])
  const step = (s) => myWork(s, s.people.find((p) => p.id === 'head-KHTH'), allWork(s)).some((x) => x.key === 'step/support-ack')
  assert.ok(step((await load()).state))

  assert.equal(await put(khth, a('rejected')), 400) // thiếu lý do
  assert.equal(await put(khth, a('accepted', { by: 'head-HCQT' })), 400)
  assert.equal(await put(hcqt, a('accepted', { by: 'head-HCQT' })), 403) // khoa chủ trì, QLCL không nhận thay
  assert.equal(await put(admin, a('accepted', { by: 'head-QLCL' })), 403)
  assert.equal(await put(khth, { ...a('accepted'), focal: 'head-KHTH' }), 403) // không sửa kèm phần của khoa chủ trì
  assert.equal(await put(khth, { supportAck: a('accepted').supportAck }, `${code}#1`), 400) // ghi sai cấp
  assert.equal(await put(khth, a('rejected', { note: 'Thiếu nhân lực' })), 200)
  assert.deepEqual(await wait(), [['KHTH', 'rejected']])
  assert.equal(respAt((await load()).state, code).ackStatus, 'accepted') // khoa chủ trì vẫn làm được
  assert.equal(await put(khth, a('accepted')), 200)
  assert.ok(!step((await load()).state))
  assert.equal(await put(khth, a('rejected', { note: 'Đổi ý' })), 403) // đã nhận thì không từ chối nữa
  assert.equal(await put(khth, base), 403) // khoa không tự xóa xác nhận
  assert.equal(await put(admin, base), 200)
  // chưa gửi cho khoa chủ trì thì khoa hỗ trợ chưa phải xác nhận
  assert.ok(!supportScopes({ ...state, resp: {} }).length)
  assert.equal((await change(admin, { ...add('overrides', code, state.overrides[code] ?? null), version: (await load()).versions[`overrides/${code}`] ?? 0 })).status, 200)
})

test('ô chọn ngày: qua tháng, qua năm, tháng ngắn hơn thì lấy ngày cuối', () => {
  assert.deepEqual([shiftDay('2027-02-28', 1), shiftDay('2027-01-01', -1)], ['2027-03-01', '2026-12-31'])
  assert.deepEqual([toMonth('2027-01-31', 2027, 1), toMonth('2027-12-21', 2027, 12), toMonth('2027-01-15', 2027, -1)], ['2027-02-28', '2028-01-21', '2026-12-15'])
})

test('hôm nay tính theo giờ Việt Nam, kể cả từ 0 đến 7 giờ sáng', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-28T23:30:00Z') }) // 06:30 ngày 29/12 ở Việt Nam
  assert.deepEqual([todayISO(), daysLeft('2026-12-28'), daysLeft('2026-12-29')], ['2026-12-29', -1, 0])
  assert.deepEqual([fmtDate(new Date().toISOString()), fmtDate('2026-12-28')], ['29/12/2026', '28/12/2026'])
  assert.equal(addWorkdays('2026-12-22T23:30:00.000Z', 3), '2026-12-28')
})

test('việc khắc phục luôn có hạn chưa qua; việc không có hạn thì không báo sắp đến hạn', () => {
  const s = initialState()
  const at = (due, plan, risk) => fixDue({ ...s, assessments: { [s.activeRoundId]: { '1.1.1#1': { due, ...risk } } }, work: { '1.1.1#1': { due: plan } } }, '1.1.1', 1)
  const next = shiftDay(todayISO(), 30)
  assert.deepEqual([at('2999-01-02', '2999-01-01'), at('2020-01-01', '2999-01-01'), at(undefined, '2020-01-01'), at('', '2020-01-01')], ['2999-01-02', '2999-01-01', next, next])
  // nguy cơ Cao: kế hoạch xa thì còn 30 ngày; hạn đề xuất hoặc kế hoạch sớm hơn thì giữ
  const high = { freq: 5, impact: 5 }
  assert.deepEqual([at('', '2999-01-01', high), at('2999-01-02', '2999-01-01', high), at('', todayISO(), high), at('', '2999-01-01', { freq: 1, impact: 1 })], [next, next, todayISO(), '2999-01-01'])
  // Rất cao thì hạn đề xuất cũng không quá 30 ngày; Cao thì giữ hạn khoa đề xuất
  assert.equal(riskOf(3, 4), 'cao')
  assert.equal(at('2999-01-02', '2999-01-01', { freq: 3, impact: 4 }), '2999-01-02')
  const me = { id: 'x', role: 'member', unitId: 'HCQT' }
  const alerts = (due) => alertsFor({ ...s, people: [...s.people, me], tasks: [{ id: 't', title: 'Việc', assigneeId: 'x', status: 'todo', due }] }, me).filter((a) => a.text.includes('Việc')).length
  assert.deepEqual([alerts(''), alerts(todayISO())], [0, 1])
  // đã nộp, chờ nghiệm thu thì người làm, người theo dõi không bị nhắc hạn nữa
  const late = (status) => alertsFor({ ...s, people: [...s.people, me], tasks: [{ id: 't', title: 'Việc', assigneeId: 'x', status, due: '2020-01-01' }, { id: 'k', parentId: 'm', title: 'Con', assigneeId: 'y', trackerId: 'x', status, due: '2020-01-01' }] }, me).filter((a) => /quá hạn/i.test(a.text)).length
  assert.deepEqual([late('doing'), late('review')], [2, 0])
})

test('việc khắc phục: người phụ trách đã xóa thì về đầu mối, đầu mối cũng đã xóa thì để trống', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  s.people.push({ id: 'pt', unitId: 'HCQT', role: 'member' }, { id: 'dm', unitId: 'HCQT', role: 'member' })
  s.assessments['r-nen'] = { '1.1.1#1': { result: 'khongdat', ownerId: 'pt' } }
  s.resp['1.1.1'] = { ...s.resp['1.1.1'], focal: 'dm' }
  const owner = (...gone) => fixOwner({ ...s, people: s.people.filter((p) => !gone.includes(p.id)) }, '1.1.1', 1)
  assert.deepEqual([owner(), owner('pt'), owner('pt', 'dm')], ['pt', 'dm', undefined])
})

test('nộp kết quả: đường dẫn sai thì phải sửa hoặc gỡ', () => {
  const link = (url) => reportBlock({ result: 'Xong', proofs: [{ type: 'link', url }] })
  assert.deepEqual([link('javascript:alert(1)'), link('drive.google.com/x'), link('')], [BAD_LINK, null, null])
  assert.match(reportBlock({ result: '', proofs: [] }), /Nhập kết quả/)
  // ghi tên mà chưa có địa chỉ thì chưa phải minh chứng, kể cả khi nộp nhanh, kéo thẻ
  const named = { result: '', proofs: [{ type: 'link', title: 'Biên bản', url: '' }] }
  assert.equal(reportBlock(named), BAD_LINK)
  assert.match(submitBlock([], { id: 'm', report: named }, 'review'), /đường dẫn/)
})

test('hạn nhận phân công: 3 ngày làm việc từ lúc gửi, quá hạn thì báo Phòng QLCL', () => {
  assert.equal(addWorkdays('2026-12-23', 3), '2026-12-28') // thứ Tư, bỏ thứ Bảy và Chủ nhật
  const s = initialState()
  const of = (r) => ({ ...s, resp: { '1.1.1': r } })
  const late = (r) => escalations(of(r)).filter((e) => e.kind === 'ack').map((e) => [e.code, e.unit, e.level >= 2])
  const sent = { by: 'head-QLCL', at: '2020-01-01T00:00:00.000Z' }
  assert.deepEqual(late({}), []) // chưa gửi thì chưa tính hạn
  assert.deepEqual(late({ sent }), [['1.1.1', 'HCQT', true]])
  assert.deepEqual(late({ sent, ack: { status: 'accepted' } }), [])
  assert.equal(ackDue(respAt(of({ sent, ack: { status: 'kept', at: '2026-12-23T01:00:00.000Z' } }), '1.1.1')), '2026-12-28') // giữ nguyên thì tính lại
  assert.equal(workDue(of({}), '1.1.1', 1).fromPlan, true)
  assert.deepEqual(workDue({ ...s, resp: { '1.1.1@1': { due: '2027-03-01' } } }, '1.1.1', 1), { due: '2027-03-01', fromPlan: false })
})

test('công việc: người làm cập nhật tiến độ, không tự nghiệm thu', async () => {
  const head = { id: 't1', title: 'Nhiệm vụ', createdBy: 'head-QLCL', assigneeId: 'head-HCQT', unitId: 'HCQT', status: 'todo', checklist: [] }
  const kid = { id: 't2', parentId: 't1', title: 'Việc con', createdBy: 'head-HCQT', ownerId: 'head-HCQT', assigneeId: 'nv1', unitId: 'HCQT', status: 'todo', checklist: [{ id: 'c1', text: 'Bước 1', by: 'head-HCQT', done: false }] }
  assert.equal((await change(admin, add('tasks', 't1', head))).status, 200)
  assert.equal((await change(khth, add('tasks', 't2', { ...kid, createdBy: 'head-KHTH' }))).status, 403)
  assert.equal((await change(hcqt, add('tasks', 't2', kid))).status, 200)

  const v1 = (data) => change(nv, { ...add('tasks', 't2', data), version: 1 }).then((r) => r.status)
  assert.equal(await v1({ ...kid, due: '2030-01-01' }), 403)
  assert.equal(await v1({ ...kid, status: 'done' }), 403)
  assert.equal(await v1({ ...kid, checklist: [] }), 403)
  // nộp việc con kéo nhiệm vụ cấp trên sang "đang làm"
  assert.equal(await v1({ ...kid, status: 'review', report: { work: 'Đã làm', result: ' ' } }), 400) // nộp phải có kết quả hoặc minh chứng
  const sent = { ...kid, status: 'review', report: { result: 'Xong' }, checklist: [{ ...kid.checklist[0], done: true }] }
  assert.equal((await change(nv, { ...add('tasks', 't2', sent), version: 1 }, { ...add('tasks', 't1', { ...head, status: 'doing' }), version: 1 })).status, 200)
  // còn việc con chưa xong thì chưa đóng được, kể cả quản trị
  assert.equal((await change(admin, { ...add('tasks', 't1', { ...head, status: 'done' }), version: 2 })).status, 400)
  assert.equal((await admin('GET', '/api/state')).body.state.tasks.find((t) => t.id === 't1').progress, 100)
  // cây công việc không thành vòng lặp
  assert.equal((await change(admin, { ...add('tasks', 't1', { ...head, parentId: 't2' }), version: 2 })).status, 400)

  // đã nghiệm thu: người làm không tự mở lại; người giao mở lại được, trừ khi nhiệm vụ cấp trên đã đóng
  const set = async (who, id, data) => {
    const all = (await admin('GET', '/api/state')).body
    return (await change(who, { ...add('tasks', id, { ...all.state.tasks.find((t) => t.id === id), ...data }), version: all.versions[`tasks/${id}`] })).status
  }
  assert.equal(await set(hcqt, 't2', { status: 'done' }), 200)
  assert.equal(await set(nv, 't2', { status: 'doing' }), 403)
  assert.equal(await set(hcqt, 't2', { status: 'doing' }), 200)
  assert.equal(await set(hcqt, 't2', { status: 'done' }), 200)
  assert.equal(await set(admin, 't1', { status: 'done' }), 200)
  assert.equal(await set(hcqt, 't2', { status: 'doing' }), 400)
  const v = (await admin('GET', '/api/state')).body.versions
  assert.equal((await change(admin, { ...add('tasks', 't1', null), version: v['tasks/t1'] }, { ...add('tasks', 't2', null), version: v['tasks/t2'] })).status, 200)
  assert.equal((await admin('GET', '/api/state')).body.state.tasks.length, 0)
})

test('công việc: Phòng QLCL không tự nghiệm thu, mở lại việc người khác giao cho mình; việc tự giao thì được', async () => {
  const put = (t) => pool.query("insert into records (collection, id, data) values ('tasks', 'tq', $1) on conflict (collection, id) do update set data = excluded.data, version = records.version + 1", [t])
  const set = async (data) => {
    const all = (await admin('GET', '/api/state')).body
    return (await change(admin, { ...add('tasks', 'tq', { ...all.state.tasks.find((t) => t.id === 'tq'), ...data }), version: all.versions['tasks/tq'] })).status
  }
  const t = { id: 'tq', title: 'Việc của phòng', createdBy: 'u-gd', assigneeId: 'head-QLCL', unitId: 'QLCL', status: 'doing', checklist: [], report: { result: 'Xong' } }
  await put(t)
  assert.equal(await set({ due: '2030-01-01' }), 403)
  assert.equal(await set({ status: 'review' }), 200)
  assert.equal(await set({ status: 'done' }), 403)
  await put({ ...t, status: 'done' })
  assert.equal(await set({ status: 'doing' }), 403)
  // phòng chỉ có một người: Ban Giám đốc, hoặc người khác của phòng nghiệm thu thay
  assert.deepEqual(['u-gd', 'u-hoa', 'ql2'].map((id) => canCloseTask({ id, role: id === 'ql2' ? 'admin' : 'leader' }, t)), [true, true, true])
  await put({ ...t, createdBy: 'head-QLCL' })
  assert.equal(await set({ status: 'done' }), 200)
  await pool.query("delete from records where collection = 'tasks' and id = 'tq'")
})

test('công việc: trao đổi, lịch sử chỉ thêm dòng của mình; không bỏ phần khắc phục; ngày bắt đầu không sau hạn', async () => {
  const at = '2027-01-02T01:00:00.000Z'
  const say = (id, by, text = 'x') => ({ id, at, by, text })
  const t = { id: 'tc', title: 'Khắc phục', createdBy: 'head-HCQT', assigneeId: 'nv1', unitId: 'HCQT', status: 'doing', checklist: [], capa: { cause: 'a' }, start: '2027-01-02', due: '2027-02-01', comments: [say('c1', 'head-HCQT')], history: [{ at, by: 'head-HCQT', status: 'doing' }], returned: { at, by: 'head-HCQT', text: 'Làm thêm' }, remind: { at, by: 'head-HCQT', text: 'Nhanh lên' } }
  const put = async (call, patch) => {
    const { state, versions } = (await admin('GET', '/api/state')).body
    return (await change(call, { ...add('tasks', 'tc', { ...(state.tasks.find((x) => x.id === 'tc') || t), ...patch }), version: versions['tasks/tc'] })).status
  }
  assert.equal(await put(hcqt, { start: '2027-03-01' }), 400)
  assert.equal(await put(hcqt, { comments: [say('c1', 'head-QLCL')] }), 403)
  assert.equal(await put(hcqt, {}), 200)
  const mine = say('c2', 'nv1')
  const wrong = [{ comments: [] }, { comments: [say('c1', 'head-HCQT', 'sửa lời')] }, { comments: [...t.comments, say('c2', 'head-HCQT')] }, { history: [] }, { history: [...t.history, { at, by: 'head-HCQT', status: 'done' }] }, { returned: undefined }, { returned: { at, by: 'head-HCQT', text: 'khác' } }]
  for (const patch of wrong) assert.equal(await put(nv, patch), 403, JSON.stringify(patch))
  assert.equal(await put(admin, { comments: [] }), 403) // quản trị cũng không sửa lời người khác
  assert.equal(await put(nv, { comments: [...t.comments, mine], remind: undefined }), 200)
  assert.equal(await put(nv, { capa: undefined }), 400)
  assert.equal(await put(nv, { start: '2027-03-01' }), 400)
  const proofs = [{ id: 'p', type: 'note', title: 'Biên bản' }]
  const sent = { status: 'review', returned: undefined, history: [...t.history, { at, by: 'nv1', status: 'review' }] }
  assert.equal(await put(nv, sent), 400)
  assert.equal(await put(nv, { ...sent, report: { proofs } }), 200)
  assert.equal(await put(nv, { report: { proofs: [] } }), 400) // đã nộp thì không xóa trắng báo cáo
  // việc cũ có ngày bắt đầu sau hạn vẫn sửa được phần khác
  await pool.query(`update records set data = data || '{"start":"2027-09-01"}' where collection = 'tasks' and id = 'tc'`)
  assert.equal(await put(hcqt, { title: 'Khắc phục lỗi' }), 200)
  assert.equal(await put(hcqt, null), 200)
  await pool.query(`delete from records where collection = 'tasks' and id = 'tc'`)
})

test('giao việc từ tiêu chuẩn khoa chủ trì: trong khoa, hoặc đúng người phụ trách ghi ở tiêu chí', async () => {
  const give = (call, by, assigneeId, no = 5) => change(call, add('tasks', 'tg', { id: 'tg', title: 'Khắc phục', standardCode: '1.1.1', criteria: [no], createdBy: by, assigneeId, unitId: 'HCQT', status: 'todo', checklist: [] })).then((r) => r.status)
  const undo = () => pool.query(`delete from records where collection = 'tasks' and id = 'tg'`)
  assert.equal(await give(nv, 'nv1', 'u-gd'), 403)
  assert.equal(await give(hcqt, 'head-HCQT', 'head-KHTH'), 403)
  assert.equal(await give(nv, 'nv1', 'head-HCQT'), 200)
  await undo()
  await pool.query(`insert into records (collection, id, data) values ('assessments', 'r-nen/1.1.1#5', '{"result":"khongdat","ownerId":"head-KHTH"}')`)
  assert.equal(await give(hcqt, 'head-HCQT', 'head-KHTH', 6), 403)
  assert.equal(await give(hcqt, 'head-HCQT', 'head-KHTH'), 200)
  await undo()
  await pool.query(`delete from records where collection = 'assessments' and id = 'r-nen/1.1.1#5'`)
})

test('công việc: trưởng khoa phân việc của mục tiêu cho người trong khoa mình', async () => {
  const t = { id: 't3', title: 'Việc của mục tiêu', standardCode: '1.1.1', criteria: [2], createdBy: 'head-HCQT', assigneeId: 'nv1', unitId: 'HCQT', status: 'todo', checklist: [] }
  assert.equal((await change(khth, add('tasks', 't3', { ...t, createdBy: 'head-KHTH', unitId: 'KHTH' }))).status, 403)
  assert.equal((await change(hcqt, add('tasks', 't3', t))).status, 200)
  assert.equal((await change(hcqt, { ...add('tasks', 't3', null), version: 1 })).status, 200)
})

test('yêu cầu hỗ trợ: khoa nhận mới được nhận việc', async () => {
  const q = { id: 's1', code: '1.1.1', nos: [1], fromUnit: 'HCQT', toUnit: 'KHTH', content: 'Nhờ', status: 'sent', createdBy: 'head-HCQT' }
  assert.equal((await change(khth, add('support', 's1', { ...q, createdBy: 'head-KHTH' }))).status, 403)
  assert.equal((await change(hcqt, add('support', 's1', q))).status, 200)
  const accepted = { ...add('support', 's1', { ...q, status: 'accepted', assigneeId: 'head-KHTH' }), version: 1 }
  assert.equal((await change(hcqt, accepted)).status, 403)
  assert.equal((await change(khth, accepted)).status, 200)
})

test('hỗ trợ: Phòng QLCL đã yêu cầu thực hiện thì khoa không từ chối lại được', async () => {
  const q = { id: 's-pq', code: '1.1.1', nos: [1], fromUnit: 'HCQT', toUnit: 'KHTH', content: 'Nhờ', status: 'sent', createdBy: 'head-HCQT' }
  const put = async (call, x) => (await change(call, { ...add('support', q.id, x), version: (await admin('GET', '/api/state')).body.versions[`support/${q.id}`] })).status
  for (const [call, x] of [[hcqt, q], [khth, { ...q, status: 'rejected', reason: 'Bận' }], [admin, { ...q, arbitrated: true }]]) assert.equal(await put(call, x), 200)
  assert.equal(await put(khth, { ...q, status: 'rejected', reason: 'Vẫn bận', arbitrated: false }), 403)
  assert.equal(await put(khth, { ...q, arbitrated: true, status: 'accepted', assigneeId: 'head-KHTH' }), 200)
  assert.equal(await put(admin, null), 200)
})

test('bản ghi hỏng sẵn trong cơ sở dữ liệu không làm sập hệ thống; không ai ghi đè lên nó', async () => {
  const bad = { id: 'hong', title: 'Việc hỏng', checklist: 'x', parentId: 'hong2', status: 'todo' }
  await pool.query("insert into records (collection, id, data) values ('tasks', 'hong', $1), ('tasks', 'hong2', $2)", [bad, { id: 'hong2', title: 'Việc lành', status: 'todo' }])
  try {
    const r = await admin('GET', '/api/state')
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.state.tasks.filter((t) => t.id.startsWith('hong')).map((t) => t.id), ['hong2'])
    assert.equal((await change(admin, add('tasks', 'hong', { id: 'hong', title: 'Đè', createdBy: 'head-QLCL', status: 'todo' }))).status, 409)
  } finally {
    await pool.query("delete from records where id in ('hong', 'hong2')")
  }
})

test('nhật ký: máy chủ tự ghi việc thật cạnh câu do giao diện gửi; khoa khác không thấy tên bản ghi', async () => {
  const last = async (call) => (await call('GET', '/api/state')).body.state.activity[0]
  const t = { id: 'nk1', title: 'Việc thật', createdBy: 'head-HCQT', assigneeId: 'nv1', unitId: 'HCQT', status: 'todo' }
  const send = async (data) => (await hcqt('POST', '/api/changes', { changes: [{ ...add('tasks', 'nk1', data), version: (await admin('GET', '/api/state')).body.versions['tasks/nk1'] ?? 0 }], log: 'Chỉ xem, không sửa gì' })).status
  assert.equal(await send(t), 200)
  assert.deepEqual((await last(admin)).facts, [{ c: 'tasks', id: 'nk1', n: 'Việc thật', op: 'add' }])
  assert.equal(await send({ ...t, status: 'doing', priority: 'high' }), 200)
  assert.deepEqual((await last(admin)).facts, [{ c: 'tasks', id: 'nk1', n: 'Việc thật', s: ['todo', 'doing'], k: ['priority'] }])
  assert.equal(await send(null), 200)
  assert.deepEqual((await last(admin)).facts, [{ c: 'tasks', id: 'nk1', n: 'Việc thật', op: 'del' }])
  assert.deepEqual((await last(hcqt)).facts, []) // bản ghi không còn trong phần khoa được xem
})

test('nhật ký: nhân sự ghi theo tên, không theo chức danh', () => {
  const p = { id: 'x', name: 'Lê A', title: 'Điều dưỡng', role: 'member' }
  assert.deepEqual(factsOf({ c: 'people', id: 'x', f: {} }, p, null), { c: 'people', id: 'x', n: 'Lê A', op: 'del' })
})

test('yêu cầu hỗ trợ và việc của nó đóng cùng nhau', async () => {
  // khoa nhận nghiệm thu việc thì yêu cầu hoàn thành; khoa gửi hủy thì việc chưa làm bị xóa, việc đã làm được đóng và giữ kết quả
  const run = async (call, fn) => {
    const { state, versions } = (await call('GET', '/api/state')).body
    const next = structuredClone(state)
    fn(next)
    const changes = diff(state, next).map((c) => ({ ...c, version: versions[`${c.collection}/${c.id}`] ?? 0 }))
    assert.equal((await change(call, ...changes)).status, 200)
    return (await admin('GET', '/api/state')).body.state
  }
  const start = async (id, patch) => {
    assert.equal((await change(hcqt, add('support', id, { id, code: '1.1.1', nos: [1], fromUnit: 'HCQT', toUnit: 'KHTH', content: 'Nhờ', status: 'sent', createdBy: 'head-HCQT' }))).status, 200)
    await run(khth, (d) => {
      Object.assign(d.support.find((q) => q.id === id), { status: 'accepted', assigneeId: 'head-KHTH' })
      d.tasks.unshift({ id: `t-${id}`, title: 'Hỗ trợ', standardCode: '1.1.1', criteria: [1], unitId: 'KHTH', assigneeId: 'head-KHTH', status: 'todo', checklist: [], comments: [], supportId: id, createdBy: 'head-KHTH', ...patch })
    })
  }
  const at = '2027-03-01T00:00:00.000Z'
  const cancel = (id) => (d) => {
    d.support.find((q) => q.id === id).status = 'cancelled'
    cancelSupportTask(d, id, at)
  }
  await start('sA')
  let s = await run(khth, (d) => {
    const t = d.tasks.find((x) => x.id === 't-sA')
    t.status = 'done'
    t.report = { result: 'Đã gửi số liệu' }
    finishSupport(d, t, at)
  })
  assert.deepEqual([s.support.find((q) => q.id === 'sA').status, s.support.find((q) => q.id === 'sA').result], ['done', 'Đã gửi số liệu'])

  await start('sB')
  s = await run(hcqt, cancel('sB'))
  assert.equal(s.tasks.some((t) => t.id === 't-sB'), false)

  await start('sC', { status: 'doing', report: { result: 'Làm dở' } })
  const { versions } = (await hcqt('GET', '/api/state')).body
  assert.equal((await change(hcqt, { ...add('tasks', 't-sC', null), version: versions['tasks/t-sC'] })).status, 403) // việc đã có kết quả thì khoa gửi không xóa được
  s = await run(hcqt, cancel('sC'))
  const kept = s.tasks.find((t) => t.id === 't-sC')
  assert.deepEqual([kept.status, kept.report.result, kept.comments.length], ['done', 'Làm dở', 1])
  assert.equal((await change(admin, ...['sA', 'sC'].map((id) => ({ ...add('tasks', `t-${id}`, null), version: 2 })))).status, 200)
})

test('Việc của tôi: yêu cầu bị từ chối chờ Phòng QLCL phân xử; người phối hợp chỉ theo dõi', () => {
  const s = initialState()
  const q = { id: 'q', code: '1.1.1', nos: [1], fromUnit: 'HCQT', toUnit: 'KHTH', content: 'Nhờ', status: 'rejected', arbitrated: false, createdBy: 'head-HCQT' }
  const tab = (role, patch) => myWork({ ...s, support: [{ ...q, ...patch }] }, { id: 'x', role, unitId: 'QLCL' }, []).find((x) => x.key === 'q')?.tab
  assert.deepEqual([tab('admin'), tab('admin', { arbitrated: true }), tab('leader'), tab('member')], ['approve', undefined, undefined, undefined])
  const joined = (status) => myWork({ ...s, tasks: [{ id: 't', title: 'Việc', assigneeId: 'y', collaborators: ['x'], status }] }, { id: 'x', role: 'member', unitId: 'HCQT' }, []).find((x) => x.key === 't')?.tab
  assert.deepEqual(['todo', 'doing', 'review', 'done'].map(joined), ['track', 'track', 'sent', 'done'])
})

test('hạn mục tiêu theo mốc Lộ trình từng mức; tiêu chuẩn không áp dụng thì không sinh việc', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const std = STANDARDS.find((x) => DEFAULT_ASSIGN[x.code].lead && [1, 2, 3].every((l) => x.criteria.some((c) => c.level === l)))
  const { code } = std
  const no = (l) => std.criteria.find((c) => c.level === l).no
  const { lead } = DEFAULT_ASSIGN[code]
  const me = { id: 'dm', name: 'Đầu mối', unitId: lead, role: 'member' }
  s.people.push(me)
  s.resp[code] = { focal: 'dm', ack: { status: 'accepted' } }
  assert.deepEqual([2, 3].map((l) => workDue(s, code, no(l)).due), ['2028-12-31', '2030-12-31'])
  s.milestones.find((m) => m.id === 'm8').due = '2020-01-01' // dời mốc Mức 2 thì hạn mục tiêu dời theo
  const count = () => [escalations(s), myWork(s, me, allWork(s)), alertsFor(s, me).filter((a) => a.to.startsWith('/me'))].map((l) => l.length)
  assert.equal(count()[0], std.criteria.filter((c) => c.level === 2).length)
  assert.equal(count()[1], std.criteria.length)
  s.overrides[code] = { scopes: { 'r-nen': { applicable: false, basis: 'Không có dịch vụ' } } }
  assert.deepEqual(count(), [0, 0, 0])
  s.overrides[code] = { due: '2027-05-01' }
  assert.equal(workDue(s, code, no(3)).due, '2027-05-01')
})

test('việc bị trả lại đứng riêng ngay sau việc quá hạn dù hạn còn xa', () => {
  const far = '2099-01-01'
  const items = [{ id: 'xa', due: far }, { id: 'trả lại', due: far, flag: true }, { id: 'trả lại, trễ', due: '2020-01-01', late: true, flag: true }, { id: 'chưa hạn', due: '', flag: true }]
  const groups = (tab) => groupItems(items.map((it) => ({ ...it, tab })), 'due', {}).map((g) => [g.key, ...g.items.map((it) => it.id)])
  assert.deepEqual(groups('todo'), [['late', 'trả lại, trễ'], ['flag', 'trả lại', 'chưa hạn'], ['later', 'xa']])
  assert.deepEqual(groups('sent'), [['late', 'trả lại, trễ'], ['later', 'xa', 'trả lại'], ['none', 'chưa hạn']])
})

test('việc khắc phục đã xong thì không mời tạo lại, trừ khi gửi lại hồ sơ mà vẫn Không đạt', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const t = { id: 'a', standardCode: '1.1.1', criteria: [1], status: 'doing' }
  s.dossiers['r-nen/1.1.1'] = { status: 'pending', submittedAt: '2027-02-01T00:00:00.000Z' }
  s.tasks = [t]
  assert.deepEqual(withoutTask(s, '1.1.1', [1, 2]), [2])
  Object.assign(t, { status: 'done', doneAt: '2027-02-20T00:00:00.000Z' })
  assert.deepEqual(withoutTask(s, '1.1.1', [1, 2]), [2])
  s.dossiers['r-nen/1.1.1'].submittedAt = '2027-03-01T00:00:00.000Z'
  assert.deepEqual(withoutTask(s, '1.1.1', [1, 2]), [1, 2])
  s.tasks = [{ ...t, status: 'doing', supportId: 's1' }] // việc hỗ trợ của khoa khác không phải việc khắc phục
  assert.deepEqual(withoutTask(s, '1.1.1', [1]), [1])
})

test('tiêu chí đã phân hoặc đã duyệt thì không phân người nữa; Không đạt, trả lại thì phân lại được', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const label = (task) => assignBlock(s, '1.1.1', 1, task)?.label
  const t = { id: 'a', standardCode: '1.1.1', criteria: [1], assigneeId: 'nv1', status: 'doing' }
  s.tasks = []
  s.assessments['r-nen'] = {}
  assert.equal(label(), undefined)
  s.tasks = [t]
  assert.deepEqual(assignBlock(s, '1.1.1', 1), { label: 'Đã phân', assigneeId: 'nv1' })
  assert.equal(assignBlock(s, '1.1.1', 2), null)
  assert.equal(label(t), undefined) // sửa chính công việc đó
  assert.equal(label({ id: 'b', parentId: 'a' }), undefined) // việc con cùng nhiệm vụ
  s.assessments['r-nen']['1.1.1#1'] = { result: 'khongdat' }
  assert.equal(label(), 'Đã phân')
  t.status = 'done'
  assert.equal(label(), undefined)
  s.assessments['r-nen'] = {}
  assert.equal(label(), 'Đã duyệt')
  s.tasks = [{ ...t, status: 'doing', supportId: 's1' }]
  assert.equal(label(), undefined)
  s.assessments['r-nen']['1.1.1#1'] = { result: 'dat' }
  assert.equal(label(), 'Đã duyệt')
  s.assessments['r-nen'] = {}
  s.work = { '1.1.1#1': { status: 'approved' } }
  assert.equal(label(), 'Đã duyệt')
})

test('nhân sự: trưởng khoa không tự nâng quyền, quản trị không tự khóa mình', async () => {
  const { state, versions } = (await hcqt('GET', '/api/state')).body
  const edit = (call, id, patch) => change(call, { ...add('people', id, patch && { ...state.people.find((p) => p.id === id), ...patch }), version: versions[`people/${id}`] }).then((r) => r.status)
  assert.equal(await edit(hcqt, 'head-HCQT', { role: 'admin' }), 403)
  assert.equal(await edit(hcqt, 'nv1', { role: 'admin' }), 403)
  assert.equal(await edit(khth, 'nv1', { phone: '113' }), 403)
  for (const x of [{ phone: '09ab' }, { phone: '1' }, { email: 'an@benhvien' }, { email: 'an benhvien.vn' }]) assert.equal(await edit(hcqt, 'nv1', x), 400, JSON.stringify(x))
  assert.equal(await edit(nv, 'nv1', { role: 'manager' }), 403)
  assert.equal(await edit(admin, 'head-QLCL', null), 400)
  assert.equal(await edit(hcqt, 'nv1', { role: 'teamlead' }), 200)
  assert.equal((await hcqt('PUT', '/api/accounts/nv1', { username: 'x12' })).status, 403)
})

test('tệp minh chứng', async () => {
  const up = (type, name) => nv('POST', '/api/files', Buffer.from('<script>1</script>'), { 'content-type': type, 'x-file-name': encodeURIComponent(name) })
  // chỉ nhận tài liệu và ảnh, xét theo đuôi tệp chứ không theo loại khai báo
  for (const name of ['a.html', 'a.svg', 'a.exe', 'a.docm', 'a.zip', 'a.pdf.js', 'pdf', 'a.', 'a.constructor']) assert.equal((await up('application/pdf', name)).status, 415, name)
  for (const name of ['a.docx', 'A.XLSX', 'b.v2.jpeg', 'c.heic']) assert.equal((await up('text/html', name)).status, 201, name)
  assert.equal((await hcqt('GET', `/api/files/${(await up('text/html', 'a.png')).body.id}`)).headers.get('content-type'), 'image/png')
  // tệp loại khác tải lên từ trước khi có giới hạn: vẫn tải về được, không mở trong trình duyệt
  const html = 'fcu-html'
  await pool.query('insert into files (id, name, type, data, uploaded_by) values ($1, $2, $3, $4, $5)', [html, "Biên bản '1'.html", 'text/html', Buffer.from('<script>1</script>'), 'nv1'])
  const got = await hcqt('GET', `/api/files/${html}`)
  assert.equal(got.text, '<script>1</script>')
  assert.equal(got.headers.get('content-type'), 'application/octet-stream')
  assert.match(got.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Bi%C3%AAn%20b%E1%BA%A3n%20%271%27\.html$/)
  assert.match((await hcqt('GET', `/api/files/${(await up('application/pdf', 'a.pdf')).body.id}`)).headers.get('content-disposition'), /^inline/)
  // tệp đang làm minh chứng thì không ai xóa được, kể cả quản trị
  const w = { ...add('work', '1.1.1#2', { report: { proofs: [{ id: 'p1', fileId: html }] } }) }
  assert.equal((await change(admin, w)).status, 200)
  assert.equal((await admin('DELETE', `/api/files/${html}`)).status, 409)
  assert.equal((await hcqt('DELETE', '/api/files')).status, 403)
  assert.equal((await admin('DELETE', '/api/files')).status, 204)
  assert.equal((await nv('GET', `/api/files/${html}`)).status, 200)
  assert.equal((await change(admin, { ...w, data: { report: { proofs: [] } }, version: 1 })).status, 200)
  assert.equal((await nv('DELETE', `/api/files/${html}`)).status, 204)
  assert.equal((await nv('GET', `/api/files/${html}`)).status, 404)
  // tệp của mẫu kiểm tra thực tế cũng được giữ
  const anh = (await up('image/png', 'mau.png')).body.id
  const c = add('assessments', 'r-nen/1.1.1#2', { samples: [{ id: 's1', files: [{ fileId: anh }] }] })
  assert.equal((await change(admin, c)).status, 200)
  assert.equal((await admin('DELETE', `/api/files/${anh}`)).status, 409)
  assert.equal((await change(admin, { ...c, data: null, version: 1 })).status, 200)
  assert.equal((await nv('DELETE', `/api/files/${anh}`)).status, 204)
  assert.equal((await nv('POST', '/api/files', Buffer.alloc(20 * 1024 * 1024 + 1), { 'x-file-name': 'to.pdf' })).status, 413)
  // loại tệp và dung lượng theo Cấu hình chung
  const cfg = (data, version) => change(admin, { collection: 'settings', id: 'config', data, version })
  assert.equal((await cfg({ ...DEFAULT_CONFIG, uploads: { types: ['pdf', 'zip'], max: 1 } })).status, 200)
  assert.deepEqual([(await up('x/y', 'a.zip')).status, (await up('x/y', 'a.docx')).status], [201, 415])
  const big = await nv('POST', '/api/files', Buffer.alloc(1024 * 1024 + 1), { 'x-file-name': 'to.pdf' })
  assert.deepEqual([big.status, big.body.error], [413, 'Tệp lớn hơn 1 MB'])
  await pool.query("delete from records where collection = 'settings'")
})

test('quy tắc chấm và xếp mức theo TCCS mục 5', () => {
  const sample = (ok, more) => settle({ result: 'dat', method: 'tuanthu', sampleOk: ok, sampleTotal: 10, ...more }, []).result
  assert.equal(sample(7), 'khongdat')
  assert.equal(sample(8), 'dat')
  assert.equal(sample(8, { freq: 1, impact: 5 }), 'khongdat') // nguy cơ Cao
  const doc = { id: 'd', status: 'draft', number: '', issuedAt: '' }
  assert.equal(passBlock({ method: 'vanban', docIds: ['d'] }, [doc]), null) // có gắn văn bản là đủ, không đòi ban hành, số hiệu
  assert.equal(passBlock({ method: 'vanban' }, [doc]).result, null) // chưa gắn văn bản thì chưa kết luận
  // số mẫu đạt lớn hơn số đã kiểm thì không ghi Đạt được
  assert.equal(passBlock({ sampleOk: 12, sampleTotal: 10 }, []).result, null)
  assert.equal(passBlock({ sampleOk: 10, sampleTotal: 10 }, []), null)
  // khoảng trống máy tự ghi đi theo số mẫu, người dùng tự viết thì giữ
  const few = settle({ result: 'dat', sampleOk: 8, sampleTotal: 100 }, [])
  const gap = (more) => settle({ ...few, ...more }, []).gap
  assert.match(few.gap, /8\/100 mẫu/)
  assert.match(gap({ sampleOk: 2, sampleTotal: 3 }), /2\/3 mẫu/)
  assert.equal(gap({ sampleOk: 90 }), '')
  assert.equal(gap({ sampleOk: 2, gap: 'Mới có 8/100 mẫu đáp ứng vì thiếu người' }), 'Mới có 8/100 mẫu đáp ứng vì thiếu người')
  // câu báo trước khi mất kết quả Đạt
  const now = { result: 'dat', method: 'quansat' }
  assert.match(dropText(now, { ...now, method: 'tuanthu' }, []), /chưa chấm/)
  assert.match(dropText(now, { ...now, sampleOk: 8, sampleTotal: 100 }, []), /Không đạt/)
  assert.equal(dropText(now, { ...now, sampleOk: 90, sampleTotal: 100 }, []), null)
  assert.equal(dropText(now, { ...now, method: 'tuanthu', result: null }, []), null) // người dùng tự bỏ chấm
  assert.deepEqual([39 / 49, 0.8, 0.29, 1, 1 / 3].map(rateText), ['79.5%', '80%', '29%', '100%', '33.3%']) // không làm tròn lên ngưỡng

  // 20 tiêu chí Mức 1 có 19 Đạt, 1 Không đạt
  const std = { code: 'X', criteria: Array.from({ length: 20 }, (_, i) => ({ no: i + 1, level: 1 })) }
  const rate = (last, failed = 1, pass, fail) => {
    const assess = Object.fromEntries(std.criteria.map((c) => [`X#${c.no}`, { result: c.no <= failed ? 'khongdat' : 'dat' }]))
    if (last) assess['X#20'] = last
    return standardStats(std, assess, undefined, undefined, passOf({ pass, fail }))
  }
  // đợt tự đặt tỷ lệ: chỉ xét Đạt theo số đã đặt; mức ngoài đợt thì bỏ qua tỷ lệ đã ghi
  assert.equal(rate(null, 6, { 1: 70, 2: 75 }).quality, 'tc') // 14/20 = 70%
  assert.equal(rate(null, 6).quality, 'none')
  assert.equal(rate(null, 1, { 1: 96 }).quality, 'none')
  // đặt thêm % Không đạt tối đa: phải thỏa cả hai; chỉ đặt % Không đạt thì % Đạt vẫn theo TCCS
  assert.equal(rate(null, 6, { 1: 70 }, { 1: 30 }).quality, 'tc')
  assert.equal(rate(null, 6, { 1: 70 }, { 1: 29 }).quality, 'none')
  assert.equal(rate(null, 1, null, { 1: 0 }).quality, 'none')
  assert.equal(rate(null, 4, null, { 1: 20 }).quality, 'tc') // 16/20 = 80%
  assert.equal(rate(null, 5, null, { 1: 50 }).quality, 'none')
  const tccs = { pass: 80, fail: 5 }
  assert.deepEqual(passOf({ target: 1, pass: { 1: 70, 2: 75 }, fail: { 2: 10 } }), { 1: { pass: 70, fail: 100 }, 2: tccs, 3: tccs })
  const H = hospitalStats({}, {}, 'r')
  assert.equal(targetTotals(H, { target: 1 }).total, H.byLevel[1].total)
  assert.deepEqual(targetTotals(H, {}), H.totals)
  assert.equal(rate(null).quality, 'nc') // 1/20 = 5% còn trong ngưỡng, nhưng Xuất sắc cần Đạt 100%
  assert.equal(rate({}).quality, 'thieu')
})

test('đợt triển khai: Mức 1 chia theo ưu tiên, Mức 2 và 3 là đợt 3 và 4', () => {
  assert.deepEqual([phaseOf(1, 1), phaseOf(1, 2), phaseOf(1, 3), phaseOf(2, 1), phaseOf(3, 3)], [1, 2, 2, 3, 4])
  const s = initialState()
  const total = () => ['m5', 'm6', 'm8', 'm10'].map((id) => milestoneStats(s)[id].total)
  assert.deepEqual(total(), [226, 476, 742, 582])
  s.activeRoundId = 'r-nen'
  s.assessments[s.activeRoundId]['1.1.6#1'] = { result: 'dat' }
  s.overrides['1.1.6'] = { off: { 'r-nen': { 2: { basis: 'QĐ' } } } }
  const { m3, m6 } = milestoneStats(s)
  assert.deepEqual([m3.done, m3.total, m6.done, m6.total], [1, 2025, 1, 475])
  assert.deepEqual(m6.units.find((u) => u.id === 'XN').done, 1)
  // giữa hai kỳ: tiêu chí chưa chấm mà khoa đã duyệt cũng tính là xong; đã chấm thì theo kết quả
  s.work['1.1.6#3'] = { status: 'approved' }
  s.work['1.1.6#1'] = { status: 'review' }
  assert.equal(milestoneStats(s).m6.done, 2)
})

test('mốc đánh giá tính theo kỳ gắn với mốc, không theo kỳ đang chọn', () => {
  const s = initialState()
  s.assessments['r-nen']['1.1.6#1'] = { result: 'dat' }
  s.rounds.push({ id: 'r2', name: 'Lần 2', milestone: 'm7', target: 1, status: 'open' })
  s.assessments.r2 = Object.fromEntries(STANDARDS.find((x) => x.code === '1.1.6').criteria.map((c) => [`1.1.6#${c.no}`, { result: 'dat' }]))
  for (const active of ['r-phanloai', 'r-nen', 'r2']) {
    const { m3, m7, m9 } = milestoneStats({ ...s, activeRoundId: active })
    assert.deepEqual([m3.round, m3.done, m7.round, m7.done], ['r-nen', 1, 'r2', 1])
    assert.equal(m9.round, active) // chưa lập kỳ cho mốc
  }
})

test('mốc tự thêm: có tiến độ khi đã lập đợt, theo đợt mới nhất của mốc', () => {
  const s = initialState()
  s.milestones.push({ id: 'm-them', title: 'Mốc thêm', due: '2028-06-30' })
  assert.equal(milestoneStats(s)['m-them'], undefined)
  s.rounds.push({ id: 'pc', kind: 'assign', milestone: 'm-them', status: 'draft' })
  assert.deepEqual([milestoneStats(s)['m-them'].round, milestoneStats(s)['m-them'].total], ['pc', STANDARDS.length])
  s.rounds.push({ id: 'dg', milestone: 'm-them', target: 1, status: 'draft' })
  s.assessments.dg = { '1.1.6#1': { result: 'dat' } }
  const x = milestoneStats(s)['m-them']
  assert.deepEqual([x.round, x.done, x.total], ['dg', 1, 702])
})

test('tập huấn: đếm người đã dự, mỗi người một lần', () => {
  const s = initialState()
  s.people.push({ id: 'qt', unitId: 'CNTT', role: 'sysadmin' })
  const before = milestoneStats(s).m2
  s.milestones.find((m) => m.id === 'm2').sessions = [{ id: 'b1', people: ['head-HCQT', 'u-gd', 'da-xoa'] }, { id: 'b2', people: ['head-HCQT', 'head-KHTH', 'qt'] }]
  const { done, total } = milestoneStats(s).m2
  assert.deepEqual([before.done, done, total], [0, 2, before.total])
  const held = (date) => milestoneStats({ ...s, milestones: s.milestones.map((m) => (m.id === 'm2' ? { ...m, sessions: [{ id: 'b', date, people: ['head-HCQT'] }] } : m)) }).m2.done
  assert.deepEqual([held(todayISO()), held(shiftDay(todayISO(), 1))], [1, 0]) // buổi chưa diễn ra thì chưa tính
})

test('văn bản còn thiếu: tiêu chí Mức 1 Không đạt, đến khi có văn bản ban hành đủ số và ngày', () => {
  const s = initialState()
  s.activeRoundId = 'r-nen'
  Object.assign(s.assessments['r-nen'], { '1.1.6#1': { result: 'khongdat' }, '1.1.6#2': { result: 'khongdat', method: 'quansat' }, '1.1.6#3': { result: 'dat' } })
  const doc = { id: 'd', title: 'Quy trình', status: 'draft', criteria: ['1.1.6#1'] }
  const status = (patch) => missingDocs({ ...s, documents: patch ? [{ ...doc, ...patch }] : [] }).map((x) => [x.key, x.status])
  assert.deepEqual(status(), [['1.1.6#1', 'none']])
  assert.deepEqual(status({}), [['1.1.6#1', 'draft']])
  assert.deepEqual(status({ status: 'issued' }), [['1.1.6#1', 'draft']]) // chưa có số hiệu, ngày ban hành
  assert.deepEqual(status({ status: 'issued', number: '1/QĐ', issuedAt: '2027-05-01' }), [['1.1.6#1', 'issued']])
  assert.deepEqual(status({ status: 'expired' }), [['1.1.6#1', 'none']])
})

test('hạn rà soát tính sẵn: 2 năm sau ngày ban hành, năm đang gõ dở thì chưa tính', () => {
  assert.deepEqual(['', '0002-10-05', '0202-10-05', '2026-10-05', '2024-02-29'].map(reviewDate), ['', '', '', '2028-10-05', '2026-02-28'])
  assert.deepEqual(docIssues({ status: 'issued', reviewAt: '4-10-05' }), ['Hạn rà soát sai']) // bản cũ lưu hỏng
  assert.deepEqual(docIssues({ status: 'issued', reviewAt: '2020-10-05' }), ['Quá hạn rà soát'])
})

test('tiêu chuẩn tách cho nhiều khoa: kết quả và văn bản còn thiếu tính cho khoa chủ trì từng tiêu chí', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const [code, codeNa] = STANDARDS.filter((x) => DEFAULT_ASSIGN[x.code].lead === 'KHTH').map((x) => x.code)
  const before = leadStats(allWork(s))
  const total = Object.values(before).reduce((n, x) => n + x.total, 0)
  Object.assign(s.assessments['r-nen'], { [`${code}#1`]: { result: 'khongdat' }, [`${code}#2`]: { result: 'dat' } })
  s.resp = { ...s.resp, [`${code}#1`]: { lead: 'KSNK' }, [`${code}#2`]: { lead: 'KSNK' } }
  const after = leadStats(allWork(s))
  assert.deepEqual([after.KSNK.khongdat, after.KSNK.dat, after.KHTH.khongdat, after.KHTH.dat], [1, 1, 0, 0])
  assert.deepEqual([after.KHTH.total, after.KSNK.total], [before.KHTH.total - 2, (before.KSNK?.total || 0) + 2])
  assert.deepEqual(missingDocs(s).map((x) => [x.key, x.lead]), [[`${code}#1`, 'KSNK']])
  assert.equal(Object.values(after).reduce((n, x) => n + x.total, 0), total) // không đếm trùng, không sót
  s.overrides = { ...s.overrides, [codeNa]: { applicable: false } }
  assert.equal(leadStats(allWork(s)).KHTH.total, after.KHTH.total - STANDARDS.find((x) => x.code === codeNa).criteria.length)
})

test('thẩm định chéo: chia đều, không giao cho đơn vị chủ trì hoặc người đã chấm', () => {
  const s = initialState()
  s.activeRoundId = 'r-nen'
  const codes = STANDARDS.filter((x) => DEFAULT_ASSIGN[x.code].lead === 'HCQT').map((x) => x.code).slice(0, 4)
  assert.equal(codes.length, 4)
  assert.ok(Object.values(spreadReviews(s, codes, ['head-HCQT'])).every((x) => x === null))
  const count = (ids) => Object.values(spreadReviews(s, codes, ids)).reduce((m, id) => ({ ...m, [id]: (m[id] || 0) + 1 }), {})
  assert.deepEqual(count(['head-HCQT', 'head-KHTH', 'head-XN']), { 'head-KHTH': 2, 'head-XN': 2 })
  s.assessments['r-nen'][`${codes[0]}#1`] = { result: 'dat', updatedBy: 'head-KHTH' }
  assert.equal(spreadReviews(s, codes, ['head-KHTH', 'head-XN'])[codes[0]], 'head-XN')
  s.dossiers['r-nen/9.9.9'] = { status: 'reviewing', reviewerId: 'head-XN' } // hồ sơ đang giữ cũng tính
  s.dossiers['r-nen/9.9.8'] = { status: 'reviewing', reviewerId: 'head-XN' }
  assert.deepEqual(count(['head-KHTH', 'head-XN']), { 'head-KHTH': 3, 'head-XN': 1 })
})

test('Phòng QLCL thẩm định cả tiêu chuẩn phòng chủ trì, trừ người đã làm, duyệt minh chứng', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  s.rounds.find((r) => r.id === 'r-nen').status = 'open'
  s.people.push({ id: 'ql2', unitId: 'QLCL', role: 'admin' })
  const code = STANDARDS.find((x) => DEFAULT_ASSIGN[x.code].lead === 'QLCL').code
  s.dossiers[`r-nen/${code}`] = { status: 'submitted', submittedBy: 'nguoi-khac', history: [] }
  s.work[`${code}#1`] = { status: 'approved', submittedBy: 'x', approvedBy: 'head-QLCL' }
  const can = (id) => dossierActions(s, s.people.find((p) => p.id === id), code).includes('start')
  assert.deepEqual([can('head-QLCL'), can('ql2'), can('u-gd')], [false, true, false])
  assert.equal(spreadReviews(s, [code], ['head-QLCL', 'ql2'])[code], 'ql2')
})

test('thẩm định viên đã xóa hoặc là quản trị hệ thống: Phòng QLCL được nhắc phân công lại', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  s.rounds.find((r) => r.id === 'r-nen').status = 'open'
  s.people.push({ id: 'sys', role: 'sysadmin', unitId: 'QLCL' }, { id: 'tdv', role: 'member', unitId: 'KHTH' })
  const me = s.people.find((p) => p.id === 'head-QLCL')
  const code = STANDARDS.find((x) => DEFAULT_ASSIGN[x.code].lead === 'HCQT').code
  const told = (reviewerId, status) => {
    s.dossiers = { [`r-nen/${code}`]: { status, reviewerId, submittedBy: 'head-HCQT', history: [] } }
    return [myWork(s, me, []).some((x) => x.code === code && x.act === 'Phân công'), alertsFor(s, me).some((n) => /phân công (thẩm định|lại)/.test(n.text))]
  }
  for (const status of ['submitted', 'reviewing']) assert.deepEqual([told('tdv', status), told('da-xoa', status), told('sys', status)], [[false, false], [true, true], [true, true]], status)
  assert.match(dossierBlock(s, code, 'assign', { reviewerId: 'sys' }), /không thẩm định/)
})

test('chỉ số: mục tiêu hai chiều, lần đo mới nhất', () => {
  assert.deepEqual([metricOk({ value: '82,5', target: '80' }), metricOk({ value: '45', target: '30', better: 'low' }), metricOk({ value: '45' })], [true, false, null])
  const m = { name: 'Vệ sinh tay', unitId: 'KSNK' }
  assert.deepEqual(latestMetrics([{ ...m, period: '2028-01' }, { ...m, name: 'vệ sinh tay ', period: '2028-02' }]).map((x) => x.period), ['2028-02'])
  assert.deepEqual([nextPeriod('2027-12'), nextPeriod('2028-01')], ['2028-01', '2028-02'])
  // nhập trùng kỳ: báo trùng, chỉ tính bản nhập sau (đứng trước)
  const twins = [{ ...m, id: 'b', period: '2028-01' }, { ...m, id: 'a', period: '2028-01' }]
  assert.deepEqual([latestMetrics(twins).map((x) => x.id), twinMetric(twins, twins[0]).id, !!twinMetric(twins, { ...m, period: '2028-02' }), !!twinMetric([{ ...m, id: 'a', period: '' }], { ...m, period: '' })], [['b'], 'a', false, false])
})

test('số liệu viết kiểu Việt Nam: dấu chấm ngăn nghìn, dấu phẩy thập phân', () => {
  const is = (value, target) => metricOk({ value, target }) && metricOk({ value, target, better: 'low' }) // vừa ≥ vừa ≤ là bằng nhau
  for (const [value, same] of [['1.500', '1500'], ['1.234,5', '1234,5'], ['2.026.000', '2026000'], ['78.5', '78,5'], ['78,500', '78.5'], ['0.125', '0,125'], ['12.50', '12,5'], ['1000.5', '1000,5']]) assert.ok(is(value, same), value)
  for (const value of ['1,234.5', '1.50.000', '1.500.5', '12.3456.789', '-3', '', 'Đạt']) assert.deepEqual(metricIssues({ value, source: 'HIS', unitId: 'X', period: '2027-01' }), ['Sai định dạng số'], value)
})

test('hồ sơ, kỳ đánh giá, xác nhận hiệu quả: không ai tự duyệt việc của mình', async () => {
  for (const [id, username] of [['u-gd', 'giamdoc'], ['u-hoa', 'phogd']]) assert.equal((await admin('PUT', `/api/accounts/${id}`, { username })).status, 204)
  const [boss, deputy] = [await client('giamdoc'), await client('phogd')]
  const std = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && s.code !== '1.1.1').sort((a, b) => a.criteria.length - b.criteria.length)[0]
  const { code } = std
  const load = async () => (await admin('GET', '/api/state')).body
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status
  const aid = (no) => `r-nen/${code}#${no}`
  const at = new Date().toISOString()

  // Đạt phải đúng quy tắc, kể cả quản trị ghi
  assert.equal(await put(admin, 'assessments', aid(2), { result: 'dat', method: 'tuanthu', sampleOk: 7, sampleTotal: 10 }), 400)
  assert.equal(await put(admin, 'assessments', aid(2), { result: 'dat', method: 'tuanthu', sampleOk: 12, sampleTotal: 10 }), 400)

  // hồ sơ: chỉ gửi được khi đủ
  const did = `r-nen/${code}`
  const act = async (call, u, action, payload, tweak = (x) => x) => {
    const { state } = await load()
    return put(call, 'dossiers', did, tweak(applyDossier({ ...state, activeRoundId: 'r-nen' }, { id: u }, code, action, payload)))
  }
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 400)
  for (const c of std.criteria) assert.equal(await put(hcqt, 'assessments', aid(c.no), { result: 'dat', method: 'quansat', evidence: 'Biên bản', updatedBy: 'head-HCQT' }), 200)
  assert.equal(await act(khth, 'head-KHTH', 'submit'), 403)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal(await put(hcqt, 'assessments', aid(2), { result: 'khongdat' }), 403) // đã khóa
  assert.equal(await act(admin, 'head-QLCL', 'assign', { reviewerId: 'head-HCQT' }), 400)
  assert.match(dossierBlock((await load()).state, code, 'assign', { reviewerId: 'nv1' }, 'r-nen'), /khoa chủ trì không thẩm định/) // cùng khoa, dù không tự làm
  assert.equal(await act(admin, 'head-QLCL', 'assign', { reviewerId: 'u-gd' }), 400) // lãnh đạo chỉ phê duyệt
  assert.equal(await act(boss, 'u-gd', 'start'), 403)
  assert.equal(await act(admin, 'head-QLCL', 'assign', { reviewerId: 'head-KHTH' }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'start'), 403)
  assert.equal(await act(admin, 'head-QLCL', 'start'), 403) // đã phân công người khác
  assert.equal(await act(khth, 'head-KHTH', 'start'), 200)
  assert.equal(await act(khth, 'head-KHTH', 'return', { note: 'Thiếu' }), 400) // chưa nêu tiêu chí
  assert.equal(await act(khth, 'head-KHTH', 'return', { issues: [{ no: 2, reason: 'Thiếu ảnh' }] }), 200)
  assert.equal(await put(hcqt, 'assessments', aid(2), { result: 'khongdat', gap: 'Thiếu ảnh', freq: 3, impact: 4, updatedBy: 'u-hoa' }), 200)
  // không giả mạo lịch sử
  assert.equal(await act(hcqt, 'head-HCQT', 'submit', {}, (d) => ({ ...d, history: d.history.slice(-1) })), 400)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal(await act(khth, 'head-KHTH', 'start'), 200)
  assert.equal(await act(khth, 'head-KHTH', 'approve', { note: 'x' }), 403)
  assert.equal(await act(khth, 'head-KHTH', 'accept'), 200)
  assert.equal(await act(admin, 'head-QLCL', 'approve', { note: 'QĐ' }), 403)
  assert.equal(await act(deputy, 'u-hoa', 'approve', { note: 'QĐ' }), 403) // có nhập kết quả
  // tiêu chí Không đạt: lãnh đạo quyết định khắc phục sau thẩm định, xong mới phê duyệt được
  assert.equal(await act(boss, 'u-gd', 'approve', { note: 'QĐ' }), 400)
  assert.equal(await act(admin, 'head-QLCL', 'fix', { fixes: { 2: true } }), 403)
  assert.equal(await act(deputy, 'u-hoa', 'fix', { fixes: { 2: true } }), 403) // có nhập kết quả
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: {} }), 400)
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 3: true } }), 400) // không phải tiêu chí Không đạt
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 2: false } }), 400) // chưa ghi lý do
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 2: true } }, (d) => ({ ...d, fixes: { 2: false } })), 400) // khác lịch sử
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 2: true } }), 200)
  assert.equal(await act(boss, 'u-gd', 'approve', {}), 400)
  assert.equal(await act(boss, 'u-gd', 'approve', { note: 'QĐ' }), 200)
  assert.equal((await load()).state.dossiers[did].version, 2)
  assert.equal(await put(admin, 'dossiers', did, null), 403) // hồ sơ chỉ xóa theo kỳ
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 2: false }, note: 'Chờ kinh phí' }), 200) // đổi quyết định sau phê duyệt
  // mở lại, gửi lại thì phải quyết định lại
  assert.equal(await act(boss, 'u-gd', 'reopen', { note: 'Rà soát' }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit', {}, (d) => ({ ...d, fixes: { 2: true } })), 400)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal((await load()).state.dossiers[did].fixes, undefined)

  // kỳ: QLCL lập dự thảo và mở được, phải ghi căn cứ; mở lại kỳ đã chốt phải có lý do
  const r3 = { id: 'r3', name: 'Lần 3', status: 'draft', history: [] }
  const step = (by, status, note) => ({ ...r3, status, history: [...r3.history, { at, by, status, note }] })
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'open' }), 400) // thiếu căn cứ mở
  assert.equal(await put(hcqt, 'rounds', 'r3', r3), 403)
  for (const bad of [{ pass: { 1: 0 } }, { pass: { 1: 101 } }, { pass: { 1: '90' } }, { pass: { 4: 80 } }, { fail: { 1: -1 } }, { fail: { 1: 101 } }, { fail: { 1: '5' } }, { target: 4 }]) assert.equal(await put(admin, 'rounds', 'r3', { ...r3, ...bad }), 400)
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, target: 1, pass: { 3: 'x' } }), 400)
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, target: 1, pass: { 1: 90, 3: 0 } }), 200) // mức không đánh giá thì không xét
  for (const bad of [{ name: ' ' }, { kind: 'la' }, { date: '2027-02-30x' }, { start: '2027-03-01', date: '2027-02-01' }]) assert.equal(await put(admin, 'rounds', 'r3', { ...r3, ...bad }), 400, JSON.stringify(bad))
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, target: 2, pass: { 1: 90 }, fail: { 1: 0 } }), 200)
  assert.equal(await put(admin, 'rounds', 'r3', step('head-QLCL', 'open')), 400)
  assert.equal(await put(hcqt, 'rounds', 'r3', step('head-HCQT', 'open', 'KH 12/KH-BV')), 403)
  assert.equal(await put(admin, 'rounds', 'r3', step('head-QLCL', 'open', 'KH 12/KH-BV')), 200)
  // còn hồ sơ chưa phê duyệt thì chưa chốt được; đủ hết mới chốt
  const approve = (codes) => pool.query(`insert into records (collection, id, data) select 'dossiers', 'r3/' || c, '{"status":"approved","history":[]}' from unnest($1::text[]) c`, [codes])
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'closed' }), 400)
  await approve(STANDARDS.map((x) => x.code).filter((c) => c !== FRESH))
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'closed' }), 400)
  await approve([FRESH])
  // đã duyệt ở Mức 1 rồi nâng mức: tiêu chí Mức 2, 3 chưa có kết quả thì chưa chốt được, kể cả nâng mức ngay lúc chốt
  await gradeAll('r3', (c) => c.level === 1)
  const shut = async (patch) => (await change(admin, { ...add('rounds', 'r3', { ...r3, status: 'closed', ...patch }), version: (await load()).versions['rounds/r3'] })).body.error
  assert.match(await shut({}), /^112 hồ sơ đã duyệt còn tiêu chí chưa có kết quả/)
  await gradeAll('r3', (c) => c.level > 1)
  const last = STD_BY_CODE[FRESH].criteria.findLast((c) => c.level === 3).no
  await pool.query(`update records set data = '{"result":"kad"}' where id = $1`, [`r3/${FRESH}#${last}`])
  assert.match(await shut({}), new RegExp(`^1 hồ sơ đã duyệt .*\\(${FRESH}\\)`))
  assert.equal(await put(admin, 'rounds', 'r3', { ...step('head-QLCL', 'open', 'KH 12/KH-BV'), target: 2 }), 200)
  assert.match(await shut({ target: 3 }), /^1 hồ sơ đã duyệt/)
  // lúc gửi có kết quả Không áp dụng của bản cũ thì không tính là thiếu
  await pool.query(`update records set data = $2 where id = $1`, [`r3/${FRESH}`, { status: 'approved', history: [{ status: 'submitted', results: { [last]: 'kad' } }, { status: 'approved' }] }])
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'closed' }), 200)
  await pool.query(`delete from records where collection in ('dossiers', 'assessments') and id like 'r3/%'`)
  // kỳ đã chốt chỉ mở lại được, không sửa kèm gì
  for (const patch of [{ target: 1 }, { pass: { 1: 50 } }, { date: '2027-12-31' }, { name: 'Khác' }, { status: 'draft' }]) assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'closed', ...patch }), 403, JSON.stringify(patch))
  assert.equal(await put(admin, 'rounds', 'r3', { ...step('head-QLCL', 'open', 'QĐ mở lại'), target: 1 }), 403)
  assert.equal(await put(admin, 'rounds', 'r3', { ...r3, status: 'open' }), 400)
  assert.equal(await put(admin, 'rounds', 'r3', step('head-QLCL', 'open', 'QĐ mở lại')), 200)

  // hiệu quả cải tiến
  const t = { id: 'cp', title: 'Khắc phục', createdBy: 'head-QLCL', assigneeId: 'head-HCQT', unitId: 'HCQT', status: 'done', progress: 100, capa: { cause: 'a' } }
  const effect = (by, value) => ({ ...t, capa: { ...t.capa, effects: [{ id: 'e1', ok: true, value, by, at }] } })
  // thiếu minh chứng thì không nộp, không đóng được, để khỏi kẹt ở bước xác nhận hiệu quả
  const doing = { ...t, id: 'cp0', status: 'doing', report: { result: 'Đã làm' } }
  assert.equal(await put(admin, 'tasks', 'cp0', doing), 200)
  assert.equal(await put(hcqt, 'tasks', 'cp0', { ...doing, status: 'review' }), 400)
  assert.equal(await put(admin, 'tasks', 'cp0', { ...doing, status: 'done' }), 400)
  assert.equal(await put(hcqt, 'tasks', 'cp0', { ...doing, status: 'review', report: { proofs: [{ id: 'p0', type: 'note', title: 'Biên bản' }] } }), 200)
  // minh chứng của người được phân công bên dưới cũng tính
  const sub = { id: 'c1', parentId: 'm', status: 'done', report: { proofs: [{ id: 'p' }] } }
  assert.equal(closeBlock([sub], { id: 'm', capa: {} }, 'review'), null)
  assert.match(closeBlock([{ ...sub, report: null }], { id: 'm', capa: {} }, 'review'), /minh chứng/)
  assert.equal(closeBlock([], { id: 'm' }, 'review'), null) // việc thường thì không đòi
  // nộp nhanh, kéo thẻ: phải có kết quả hoặc minh chứng, trừ việc đã chia và đã xong các việc con
  assert.match(submitBlock([], { id: 'm' }, 'review'), /kết quả/)
  assert.equal(submitBlock([], { id: 'm', report: { result: 'Xong' } }, 'review'), null)
  assert.equal(submitBlock([sub], { id: 'm' }, 'review'), null)
  assert.equal(submitBlock([], { id: 'm' }, 'doing'), null)
  assert.equal(await put(admin, 'tasks', 'cp', t), 400) // việc mới không ghi sẵn hoàn thành
  await pool.query("insert into records (collection, id, data) values ('tasks', 'cp', $1)", [t]) // việc cũ, trước khi đòi minh chứng
  assert.equal(await put(hcqt, 'tasks', 'cp', effect('head-HCQT', '90%')), 403)
  assert.equal(await put(admin, 'tasks', 'cp', effect('head-QLCL', '')), 400)
  assert.equal(await put(admin, 'tasks', 'cp', effect('head-QLCL', '90%')), 400) // chưa có minh chứng hoàn thành
  t.report = { proofs: [{ id: 'p1', type: 'note', title: 'Biên bản' }] }
  assert.equal(await put(admin, 'tasks', 'cp', t), 200)
  // chưa hiệu quả thì việc phải mở lại, có nguyên nhân và hạn mới
  const fail = (x, e) => ({ ...t, status: 'doing', due: shiftDay(todayISO(), 30), ...x, capa: { ...t.capa, effects: [{ id: 'e1', ok: false, value: '60%', note: 'Thiếu người', by: 'head-QLCL', at, ...e }] } })
  for (const [x, e] of [[{ status: 'done' }], [{ due: '' }], [{ due: '2020-01-01' }], [{}, { note: ' ' }]]) assert.equal(await put(admin, 'tasks', 'cp', fail(x, e)), 400, JSON.stringify([x, e]))
  assert.equal(await put(admin, 'tasks', 'cp', effect('head-QLCL', '90%')), 200)

  // báo cáo đã chốt chỉ nhận thêm ý kiến của lãnh đạo; số liệu sai kỳ chưa xác nhận được
  const rep = { id: 'b1', name: 'Quý I', opinions: [], blockers: [], summary: { hospital: 'thieu', totals: { total: 1, dat: 1, khongdat: 0, chua: 0 } } }
  assert.equal(await put(hcqt, 'reports', 'b1', rep), 403)
  assert.equal(await put(admin, 'reports', 'b1', { ...rep, roundId: 'r-phanloai' }), 400) // đợt phân loại không có số liệu để chốt
  assert.equal(await put(admin, 'reports', 'b1', rep), 200)
  assert.equal(await put(admin, 'reports', 'b1', { ...rep, summary: { ...rep.summary, approved: 9 } }), 400)
  assert.equal(await put(boss, 'reports', 'b1', { ...rep, opinions: [{ id: 'o1', text: 'Đẩy nhanh', by: 'u-gd', at }] }), 200)
  const m = { id: 'm1', name: 'Tuân thủ', value: '82,5', source: 'HIS', unitId: 'HCQT', period: '2025-01', roundId: 'r-nen', createdBy: 'head-HCQT' }
  const confirmed = { by: 'head-HCQT', at }
  assert.equal(await put(hcqt, 'metrics', 'm1', m), 200)
  assert.equal(await put(hcqt, 'metrics', 'm1', { ...m, confirmed }), 400)
  assert.equal(await put(hcqt, 'metrics', 'm1', { ...m, period: '2027-02', confirmed }), 200)
})

test('việc khắc phục Giám đốc giao: trưởng khoa không xóa, không đổi hạn; người làm việc con không xác nhận hiệu quả', async () => {
  const boss = await client('giamdoc')
  const put = async (call, id, x) => (await change(call, { ...add('tasks', id, x), version: (await admin('GET', '/api/state')).body.versions[`tasks/${id}`] })).status
  const t = { id: 'gd1', title: 'Khắc phục', createdBy: 'u-gd', assigneeId: 'nv1', unitId: 'HCQT', status: 'doing', due: shiftDay(todayISO(), 20), capa: { cause: 'a' } }
  assert.equal(await put(boss, 'gd1', t), 200)
  assert.equal(await put(hcqt, 'gd1', { ...t, due: shiftDay(todayISO(), 60) }), 403)
  assert.equal(await put(hcqt, 'gd1', null), 403)
  assert.equal(await put(hcqt, 'gd1', { ...t, priority: 'high' }), 200)
  assert.equal(await put(boss, 'gd1', { ...t, due: shiftDay(todayISO(), 60) }), 200)
  assert.equal(await put(boss, 'gd1', null), 200)
  // nguy cơ Rất cao: không đặt được hạn quá 30 ngày
  const { state } = (await admin('GET', '/api/state')).body
  const risky = { ...state, assessments: { ...state.assessments, [state.activeRoundId]: { '1.1.1#1': { freq: 5, impact: 5 } } } }
  const limit = (days) => fixLimitBlock(risky, { standardCode: '1.1.1', criteria: [1], capa: {}, due: shiftDay(todayISO(), days) })
  assert.equal(limit(30), null)
  assert.match(limit(31), /30 ngày/)

  const done = { ...t, status: 'done' }
  const kid = { id: 'con', parentId: 'gd1', assigneeId: 'head-QLCL' }
  const qlcl = { id: 'head-QLCL', role: 'admin', unitId: 'QLCL' }
  assert.deepEqual([canConfirmEffect([done], qlcl, done), canConfirmEffect([done, kid], qlcl, done)], [true, false])
})

test('quy trình tự thiết kế: chỉ ra chỗ làm hồ sơ bị kẹt', () => {
  assert.deepEqual(flowIssues(sampleFlow()), [])
  assert.deepEqual([flowShape(fixFlow()), flowIssues(fixFlow())], [null, []])
  assert.ok(flowShape({ ...fixFlow(), steps: fixFlow().steps.map((x) => ({ ...x, fix: 'la' })) }))
  const bad = (fn) => {
    const f = sampleFlow()
    fn(f)
    return flowIssues(f).map((x) => x.text).join('; ')
  }
  assert.match(flowIssues(blankFlow())[0].text, /đúng một lối ra/)
  assert.match(bad((f) => (f.steps[1].actors = [])), /chưa có người làm/)
  assert.match(bad((f) => (f.steps[1].actors = ['khoa'])), /cần cho phép người đã làm hồ sơ/)
  assert.match(bad((f) => (f.steps[1].fix = 'decide')), /phải có Ban Giám đốc/) // Phòng QLCL không quyết định khắc phục
  assert.match(bad((f) => (f.steps[1].fix = 'done')), /chưa có bước nào quyết định khắc phục/)
  assert.match(bad((f) => Object.assign(f.steps[1], { fix: 'done', actors: [], doers: ['qlcl'] })), /phải có người duyệt/)
  assert.match(bad((f) => (f.links = f.links.filter((l) => l.id !== 'duyet'))), /không có đường đến/)
  assert.match(bad((f) => (f.links = f.links.filter((l) => l.id !== 'trinh'))), /Chưa có mũi tên đi đến "Phê duyệt"/)
  assert.match(bad((f) => (f.links[0].to = 'end')), /qua ít nhất một bước/)
  assert.match(bad((f) => (f.actors[1] = { ...f.actors[1], who: 'people', people: [] })), /chưa chọn người/)
  // bước đầu luôn ghi khoa chủ trì gửi, dù người đó bị xóa hoặc đổi trên sơ đồ
  const sender = (actors) => actorsOf({ ...sampleFlow(), actors }, sampleFlow().steps[0]).map((a) => a.who)
  assert.deepEqual([sender(sampleFlow().actors), sender([]), sender([{ id: 'khoa', name: 'BGĐ', who: 'leader' }])], [['lead'], ['lead'], ['lead']])

  // sắp xếp: bước xen giữa đứng trước bước nó dẫn đến dù có lối tắt, bước chưa nối đứng riêng, không thẻ nào đè nhau
  assert.deepEqual(tidy(sampleFlow()), sampleFlow())
  assert.deepEqual(tidy(blankFlow()).steps.map((s) => s.y), [80, 240])
  const f = sampleFlow()
  f.steps.push({ id: 'hd', name: 'Hội đồng', x: 0, y: 0, actors: [] }, { id: 'le', name: 'Lẻ', x: 0, y: 0, actors: [] })
  f.links.push({ id: 'a', from: 'thamdinh', to: 'hd', label: 'a' }, { id: 'b', from: 'hd', to: 'pheduyet', label: 'b' })
  assert.deepEqual(orderOf(f).map((s) => s.id), ['start', 'thamdinh', 'hd', 'pheduyet', 'end'])
  assert.deepEqual(f.links.filter((l) => isBack(f, l.from, l.to)).map((l) => l.id), ['tra1', 'tra2'])
  // có lối tắt và mũi tên trả lại bước xen giữa: vẽ theo thứ tự nào cũng ra cùng kết quả
  f.links.push({ id: 'tra3', from: 'pheduyet', to: 'hd', label: 'c' })
  for (let i = 0; i < f.links.length; i++) {
    f.links.push(f.links.shift())
    for (const links of [f.links, f.links.toReversed()]) assert.deepEqual(links.filter((l) => isBack({ ...f, links }, l.from, l.to)).map((l) => l.id).sort(), ['tra1', 'tra2', 'tra3'])
  }
  const at = tidy(f).steps.map((s) => `${s.x},${s.y}`)
  assert.equal(new Set(at).size, f.steps.length)
  assert.ok(at.includes('680,80'))
})

test('quy trình tự thiết kế: hồ sơ đi theo sơ đồ của kỳ, đúng người, đúng bước', async () => {
  await change(admin, add('people', 'hd1', { id: 'hd1', name: 'Ủy viên', unitId: 'XN', role: 'member' }))
  for (const [id, username] of [['hd1', 'hd1'], ['u-gd', 'giamdoc']]) assert.equal((await admin('PUT', `/api/accounts/${id}`, { username })).status, 204)
  const [hd, boss] = [await client('hd1'), await client('giamdoc')]
  const std = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && s.code !== FRESH).sort((a, b) => a.criteria.length - b.criteria.length)[0]
  const { code } = std
  const load = async (call = admin) => (await call('GET', '/api/state')).body
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status

  // gửi → Hội đồng (rẽ: đồng ý → Giám đốc; miễn duyệt → xong; trả về khoa) → Giám đốc → xong
  const flow = {
    actors: [
      { id: 'khoa', name: 'Khoa', who: 'lead', x: 1, y: 1 },
      { id: 'hoidong', name: 'Hội đồng', who: 'people', people: ['hd1', 'head-HCQT'], x: 1, y: 1 },
      { id: 'gd', name: 'Giám đốc', who: 'leader', x: 1, y: 1 },
    ],
    steps: [
      { id: 'start', name: 'Gửi', x: 1, y: 1, actors: ['khoa'] },
      { id: 'hop', name: 'Họp', x: 1, y: 1, actors: ['hoidong'], days: 5 },
      { id: 'ky', name: 'Ký', x: 1, y: 1, actors: ['gd'] },
      { id: 'end', name: 'Xong', x: 1, y: 1, actors: [] },
    ],
    links: [
      { id: 'a', from: 'start', to: 'hop', label: 'Gửi' },
      { id: 'b', from: 'hop', to: 'ky', label: 'Đồng ý' },
      { id: 'c', from: 'hop', to: 'end', label: 'Miễn duyệt', note: true },
      { id: 'd', from: 'hop', to: 'start', label: 'Trả về' },
      { id: 'e', from: 'ky', to: 'end', label: 'Ký duyệt' },
      { id: 'f', from: 'ky', to: 'hop', label: 'Họp lại' },
    ],
  }
  const draft = { id: 'rf', name: 'Kỳ riêng', status: 'draft', history: [], flow }
  const open = (f) => ({ ...draft, flow: f, status: 'open', history: [{ at: '2027-01-02', by: 'head-QLCL', status: 'open', note: 'KH' }] })
  const broken = { ...flow, links: flow.links.slice(1) }
  assert.equal(await put(hcqt, 'rounds', 'rf', draft), 403)
  assert.equal(await put(admin, 'rounds', 'rf', { ...draft, flow: { ...flow, links: [{ id: 'z', from: 'start', to: 'khong-co', label: '' }] } }), 400)
  assert.equal(await put(admin, 'rounds', 'rf', { ...draft, flow: broken }), 200) // dự thảo vẽ dở vẫn lưu được
  assert.equal(await put(admin, 'rounds', 'rf', open(broken)), 400) // nhưng chưa mở được
  assert.equal(await put(admin, 'rounds', 'rf', open(flow)), 200)

  const did = `rf/${code}`
  const act = async (call, u, action, payload, tweak = (x) => x) => {
    const { state } = await load()
    return put(call, 'dossiers', did, tweak(applyDossier({ ...state, activeRoundId: 'rf' }, { id: u }, code, action, payload)))
  }
  const now = async () => (await load()).state.dossiers[did]
  const can = async (id) => {
    const { state } = await load()
    return dossierActions({ ...state, activeRoundId: 'rf' }, state.people.find((p) => p.id === id), code)
  }
  const score = (no, data) => put(hcqt, 'assessments', `rf/${code}#${no}`, { updatedBy: 'head-HCQT', ...data })
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 400) // chưa chấm
  for (const c of std.criteria) assert.equal(await score(c.no, c.no === 1 ? { result: 'khongdat', gap: 'Thiếu', freq: 1, impact: 1 } : { result: 'dat', method: 'quansat', evidence: 'Biên bản' }), 200)
  assert.equal((await load(hd)).state.dossiers[did], undefined)
  // trang cũ gửi theo các bước mặc định thì hồ sơ sẽ kẹt nên bị chặn
  assert.equal(await put(hcqt, 'dossiers', did, { status: 'submitted', version: 1, submittedBy: 'head-HCQT', submittedAt: 'x', history: [{ at: 'x', by: 'head-HCQT', status: 'submitted', version: 1 }] }), 400)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit', {}, (d) => ({ ...d, step: 'ky' })), 400) // nhảy bước
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  const sent = await now()
  assert.equal(sent.step, 'hop')
  assert.equal(sent.reviewDue, shiftDay(todayISO(), 5))
  assert.equal(await score(2, { result: 'khongdat' }), 403) // đã khóa

  // đúng người của bước; người gửi có trong Hội đồng cũng không tự duyệt
  const view = (await load(hd)).state
  assert.ok(view.dossiers[did] && canOpen(view, view.people.find((p) => p.id === 'hd1'), '/review'))
  assert.ok(alertsFor({ ...view, activeRoundId: 'rf' }, view.people.find((p) => p.id === 'hd1')).some((n) => n.text.includes('đến bước bạn xử lý')))
  assert.ok(myWork({ ...view, activeRoundId: 'rf' }, view.people.find((p) => p.id === 'hd1'), []).some((x) => x.tab === 'approve' && x.code === code))
  assert.deepEqual([await can('head-HCQT'), await can('head-QLCL'), await can('u-gd'), await can('hd1')], [[], [], [], ['go:b', 'go:c', 'go:d']])
  assert.equal(await act(admin, 'head-QLCL', 'go:b'), 403)
  assert.equal(await act(hcqt, 'head-HCQT', 'go:b'), 403)
  assert.equal(await act(hd, 'hd1', 'go:e'), 403) // mũi tên của bước khác
  assert.equal(await act(hd, 'hd1', 'go:c'), 400) // mũi tên này phải ghi ý kiến
  assert.equal(await act(hd, 'hd1', 'go:d'), 400) // trả về khoa phải ghi nội dung
  assert.equal(await act(hd, 'hd1', 'go:d', { issues: [{ no: 2, reason: 'Thiếu ảnh' }] }), 200)
  assert.equal((await now()).status, 'returned')
  assert.equal(await score(2, { result: 'dat', method: 'quansat', evidence: 'Có ảnh' }), 200) // về khoa thì mở khóa
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal((await now()).version, 2)
  assert.equal(await act(hd, 'hd1', 'go:b'), 200)
  assert.equal(await act(boss, 'u-gd', 'go:f'), 200) // về bước giữa, không mở khóa
  assert.equal(await score(2, { result: 'khongdat' }), 403)
  assert.equal(await act(hd, 'hd1', 'go:b'), 200)

  // đổi sơ đồ khi kỳ đang mở: không bỏ được bước còn hồ sơ, sửa chỗ khác thì được
  const without = { ...flow, steps: flow.steps.filter((s) => s.id !== 'ky'), links: flow.links.filter((l) => ![l.from, l.to].includes('ky')) }
  assert.equal(await put(admin, 'rounds', 'rf', open(without)), 400)
  const { flow: _, ...plain } = open(flow)
  assert.equal(await put(admin, 'rounds', 'rf', plain), 400)
  assert.equal(await put(admin, 'rounds', 'rf', open({ ...flow, steps: flow.steps.map((s) => (s.id === 'ky' ? { ...s, name: 'Giám đốc ký' } : s)) })), 200)
  assert.equal(await act(boss, 'u-gd', 'go:e'), 200)
  const done = await now()
  assert.deepEqual([done.status, done.step, done.reviewDue], ['approved', undefined, undefined])
  assert.equal(await put(admin, 'rounds', 'rf', open(without)), 200)

  // chốt kỳ: mọi hồ sơ đã duyệt và tiêu chí Không đạt đã có quyết định khắc phục
  await pool.query(`insert into records (collection, id, data) select 'dossiers', 'rf/' || c, '{"status":"approved","history":[]}' from unnest($1::text[]) c`, [STANDARDS.map((x) => x.code).filter((c) => c !== code)])
  await gradeAll('rf')
  const close = { ...open(without), status: 'closed' }
  assert.equal(await put(admin, 'rounds', 'rf', close), 400)
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 1: true } }), 200)
  assert.equal(await put(admin, 'rounds', 'rf', close), 200)
  assert.equal(await put(admin, 'rounds', 'rf', { ...close, flow }), 403) // đã chốt
  await pool.query(`delete from records where (collection = 'rounds' and id = 'rf') or (collection in ('dossiers', 'assessments') and id like 'rf/%') or (collection = 'people' and id = 'hd1')`)
  await pool.query(`delete from accounts where person_id = 'hd1'`)
})

test('quy trình có khắc phục: quyết định, làm, kiểm tra, chưa đạt thì làm lại, chấm lại rồi phê duyệt', async () => {
  assert.equal((await admin('PUT', '/api/accounts/u-gd', { username: 'giamdoc2' })).status, 204)
  const boss = await client('giamdoc2')
  const { code, criteria } = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && s.code !== FRESH).sort((a, b) => a.criteria.length - b.criteria.length)[0]
  const did = `rk/${code}`
  const load = async () => (await admin('GET', '/api/state')).body
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status
  const act = async (call, u, action, payload) => put(call, 'dossiers', did, applyDossier({ ...(await load()).state, activeRoundId: 'rk' }, { id: u }, code, action, payload))
  const step = async () => (await load()).state.dossiers[did].step
  const block = async (action) => dossierBlock({ ...(await load()).state, activeRoundId: 'rk' }, code, action, { checks: ['hq'] })
  const score = (no, data) => put(hcqt, 'assessments', `rk/${code}#${no}`, { updatedBy: 'head-HCQT', ...data })
  const task = (status, doneAt) => pool.query("insert into records (collection, id, data) values ('tasks', 'tk', $1) on conflict (collection, id) do update set data = excluded.data, version = records.version + 1", [{ id: 'tk', title: 'Khắc phục', standardCode: code, criteria: [1], unitId: 'HCQT', assigneeId: 'head-HCQT', createdBy: 'u-gd', status, doneAt, capa: {} }])
  await put(admin, 'rounds', 'rk', { id: 'rk', name: 'Kỳ có khắc phục', status: 'draft', history: [], flow: fixFlow() })
  assert.equal(await put(admin, 'rounds', 'rk', { id: 'rk', name: 'Kỳ có khắc phục', status: 'open', history: [{ at: '2027-01-02', by: 'head-QLCL', status: 'open', note: 'KH' }], flow: fixFlow() }), 200)
  for (const c of criteria) assert.equal(await score(c.no, c.no === 1 ? { result: 'khongdat', gap: 'Thiếu', freq: 1, impact: 1 } : { result: 'dat', method: 'quansat', evidence: 'Biên bản' }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 1: true } }), 403) // chưa đến bước quyết định
  assert.equal(await act(admin, 'head-QLCL', 'go:canfix', { checks: ['mc'] }), 200)

  assert.equal(await act(boss, 'u-gd', 'go:giao'), 400) // chưa quyết định tiêu chí nào
  assert.equal(await act(admin, 'head-QLCL', 'fix', { fixes: { 1: true } }), 403)
  assert.equal(await act(boss, 'u-gd', 'fix', { fixes: { 1: true } }), 200)
  assert.equal(await act(boss, 'u-gd', 'go:giao'), 200)
  assert.equal(await step(), 'khacphuc')

  // chưa có việc, hoặc việc còn dở thì chưa báo xong được
  assert.match(await block('go:bao'), /chưa được giao việc/)
  await task('doing')
  assert.match(await block('go:bao'), /Còn 1 việc khắc phục/)
  assert.equal(await act(hcqt, 'head-HCQT', 'go:bao'), 400)
  await task('done', new Date().toISOString())
  assert.equal(await act(hcqt, 'head-HCQT', 'go:bao'), 200)

  // kiểm tra thấy chưa hiệu quả, việc bị mở lại: không trình duyệt được, trả về khắc phục tiếp
  await task('doing')
  assert.equal(await act(admin, 'head-QLCL', 'go:dat', { checks: ['hq'] }), 400)
  assert.equal(await act(admin, 'head-QLCL', 'go:tiep'), 400) // phải ghi lý do
  assert.equal(await act(admin, 'head-QLCL', 'go:tiep', { note: 'Chưa đạt' }), 200)
  assert.equal(await step(), 'khacphuc')
  await task('done', new Date().toISOString())
  assert.equal(await act(hcqt, 'head-HCQT', 'go:bao'), 200)
  assert.equal(await block('go:dat'), null)

  // cho chấm lại: mở khóa, gửi lại thì bỏ quyết định cũ, hết Không đạt thì đi thẳng sang phê duyệt
  assert.equal(await act(admin, 'head-QLCL', 'go:chamlai', { note: 'Đã khắc phục, chấm lại' }), 200)
  assert.equal(await score(1, { result: 'dat', method: 'quansat', evidence: 'Biên bản sau khắc phục' }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal((await load()).state.dossiers[did].fixes, undefined)
  assert.equal(await act(admin, 'head-QLCL', 'go:trinh', { checks: ['mc'] }), 200)
  assert.equal(await act(boss, 'u-gd', 'go:duyet', { note: 'Đồng ý' }), 200)
  assert.equal((await load()).state.dossiers[did].status, 'approved')
  await pool.query("delete from records where (collection = 'rounds' and id = 'rk') or (collection in ('dossiers', 'assessments') and id like 'rk/%') or (collection = 'tasks' and id = 'tk')")
})

test('bước quyết định khắc phục: người được giao không còn thì lãnh đạo khác quyết định, không ai bỏ qua được', () => {
  const code = '1.1.1'
  const flow = fixFlow()
  flow.actors.push({ id: 'cd', name: 'Lãnh đạo chỉ đạo', who: 'people', people: ['pgd'] })
  flow.steps.find((s) => s.id === 'quyetdinh').actors = ['cd']
  const base = {
    ...initialState(),
    activeRoundId: 'r',
    people: [{ id: 'pgd', role: 'leader' }, { id: 'gd', role: 'leader' }, { id: 'ql', role: 'admin', unitId: 'QLCL' }],
    rounds: [{ id: 'r', status: 'open', flow }],
    assessments: { r: { [`${code}#1`]: { result: 'khongdat' } } },
    dossiers: { [`r/${code}`]: { status: 'reviewing', step: 'quyetdinh', submittedBy: 'x', history: [] } },
  }
  const can = (s, id) => dossierActions(s, s.people.find((p) => p.id === id), code)
  assert.deepEqual([can(base, 'pgd').includes('fix'), can(base, 'gd'), can(base, 'ql')], [true, [], []])
  const s = { ...base, people: base.people.slice(1) }
  assert.deepEqual([can(s, 'gd'), can(s, 'ql')], [['fix', 'go:giao', 'go:sau'], ['go:giao', 'go:sau']])
  for (const go of ['go:giao', 'go:sau']) assert.match(dossierBlock(s, code, go, { note: 'Thay' }), /chờ Ban Giám đốc quyết định/)
  s.dossiers = { [`r/${code}`]: { ...s.dossiers[`r/${code}`], fixes: { 1: true } } }
  assert.equal(dossierBlock(s, code, 'go:giao', { note: 'Thay' }), null)
  // người được giao không còn là lãnh đạo; hoặc lãnh đạo duy nhất đã chấm hồ sơ: vẫn có người quyết định
  assert.ok(can({ ...base, people: [{ id: 'pgd', role: 'member' }, ...base.people.slice(1)] }, 'gd').includes('fix'))
  assert.deepEqual(can({ ...s, assessments: { r: { [`${code}#1`]: { result: 'khongdat', updatedBy: 'gd' } } } }, 'gd'), ['fix'])
})

test('các bước đã qua của hồ sơ: bị trả lại thì bước sau tính là chưa qua', () => {
  const ids = (list, cur) => Object.keys(passedSteps(list.map((from) => ({ from })), cur))
  assert.deepEqual(ids(['a', 'b', 'c'], 'd'), ['a', 'b', 'c'])
  assert.deepEqual(ids(['a', 'b', 'c', 'd'], 'c'), ['a', 'b']) // d trả về c
  assert.deepEqual(ids(['a', 'b', 'c', 'd', 'c'], 'd'), ['a', 'b', 'c']) // làm lại c, tới d
  assert.deepEqual(ids(['a', 'b', 'c', 'b'], 'd'), ['a', 'b']) // c trả về b, b đi thẳng tới d
})

test('mũi tên tự kéo: uốn từng đoạn, đổi chỗ bám, dời thẻ thì đường vẫn vuông góc và bám thẻ', () => {
  const flow = fixFlow()
  const at = (id) => flow.steps.find((s) => s.id === id)
  const [a, b] = [at('thamdinh'), at('pheduyet')]
  const square = (pts) => pts.slice(1).every((q, i) => q[0] === pts[i][0] || q[1] === pts[i][1])
  const straight = routes(flow).trinh.pts
  assert.equal(straight.length, 2)
  // kéo trong phạm vi cạnh thẻ thì trượt cả đường, kéo ra ngoài thì gấp thêm khúc
  assert.deepEqual(slide(straight, 0, 341, a, b), [[340, 292], [340, 508]])
  const bent = slide(straight, 0, 100, a, b)
  assert.deepEqual([bent.length, bent[0], bent[2][0], bent.at(-1)], [6, [300, 292], 100, [300, 508]])
  assert.deepEqual(slide(bent, 2, 304, a, b), straight) // kéo về gần thẳng thì nhập lại
  // đoạn kề thẻ không lùi được vào trong thẻ
  const back = routes(flow).tra2.pts
  assert.ok(slide(back, 1, 100, b, a)[1][0] > b.x + 130)
  // lưu rồi vẽ lại đúng như cũ; dời thẻ, kể cả lật sang bên kia, vẫn vuông góc và bám đúng cạnh
  const line = toLine(back, b, a)
  assert.deepEqual(drawn(line, b, a), back)
  for (const [dx, dy] of [[40, 30], [-700, 0], [500, -400], [0, 600]]) {
    const moved = { ...a, x: a.x + dx, y: a.y + dy }
    const pts = drawn(line, b, moved)
    assert.ok(square(pts), `${dx},${dy}`)
    assert.deepEqual(pts.at(-1), [moved.x + line.to[0], moved.y + line.to[1]])
  }
  assert.deepEqual([gripAt(a, { x: a.x + 300, y: a.y + 21 }), gripAt(a, { x: a.x, y: a.y - 90 })], [[130, 20], [0, -52]])
  assert.equal(ratioAt([[0, 0], [100, 0], [100, 100]], { x: 130, y: 50 }), 0.75)
  // thẻ sát mép trái: mũi tên nhảy bước, mũi tên đã kéo đều nằm trong khung
  const edge = { ...sampleFlow(), steps: sampleFlow().steps.map((s) => ({ ...s, x: 150 })) }
  edge.links.push({ id: 'nhay', from: 'thamdinh', to: 'end', label: 'x' }, { id: 'keo', from: 'pheduyet', to: 'start', label: 'x', line: { from: [-130, 0], to: [-130, 0], via: [] } })
  for (const { pts } of Object.values(routes(edge))) assert.ok(square(pts) && pts.flat().every((v) => v >= 10), JSON.stringify(pts))
  // lưu được lên máy chủ; dữ liệu sai thì không; Sắp xếp thì bỏ đường đã kéo
  const withLine = (p) => ({ ...flow, links: flow.links.map((l) => (l.id === 'tra2' ? { ...l, ...p } : l)) })
  assert.equal(flowShape(withLine({ line, tag: 0.3 })), null)
  assert.deepEqual(routes(withLine({ line })).tra2.pts, back)
  for (const p of [{ tag: 2 }, { tag: 'x' }, { line: {} }, { line: { ...line, via: [[1]] } }, { line: { ...line, from: [999, 0] } }, { line: { ...line, via: [[1, null]] } }]) assert.ok(flowShape(withLine(p)), JSON.stringify(p))
  assert.ok(tidy(withLine({ line, tag: 0.3 })).links.every((l) => !l.line && l.tag == null))
})

// Sơ đồ có bước góp ý: hai bên góp ý rồi Giám đốc ký. patch sửa bước góp ý
const councilFlow = (patch = {}) => {
  const box = { x: 1, y: 1 }
  return {
    actors: [
      { id: 'khoa', name: 'Khoa', who: 'lead' },
      { id: 'hd', name: 'Hội đồng', who: 'people', people: ['a', 'b', 'c'] },
      { id: 'qlcl', name: 'Phòng QLCL', who: 'admin' },
      { id: 'gd', name: 'Giám đốc', who: 'leader' },
    ],
    steps: [
      { id: 'start', name: 'Gửi', ...box, actors: ['khoa'] },
      { id: 'hop', name: 'Họp', ...box, actors: [], doers: ['hd'], days: 1, ...patch },
      { id: 'end', name: 'Xong', ...box, actors: [] },
    ],
    links: [
      { id: 'gui', from: 'start', to: 'hop', label: 'Gửi' },
      { id: 'dat', from: 'hop', to: 'end', label: 'Thông qua' },
      { id: 'tra', from: 'hop', to: 'start', label: 'Trả về' },
    ],
  }
}

test('bước góp ý: sơ đồ sai cấu trúc hoặc làm kẹt hồ sơ thì báo', () => {
  const state = { units: [{ id: 'K' }], people: [...'abc'].map((id) => ({ id, role: 'member', unitId: 'K' })) }
  const issues = (patch, fn = () => {}, s) => {
    const f = councilFlow(patch)
    fn(f)
    return flowIssues(f, s).map((x) => x.text).join('; ')
  }
  assert.equal(issues({}, undefined, state), '')
  assert.equal(issues({ actors: ['gd'], need: 'all' }, (f) => f.links.push({ id: 'x', from: 'hop', to: 'end', label: 'x' }), state), '') // có người duyệt thì rẽ được
  assert.match(issues({ doers: [] }), /chưa có người làm/)
  assert.match(issues({}, (f) => (f.links[1].to = 'start')), /không có đường đến/)
  assert.match(issues({}, (f) => f.links.push({ id: 'x', from: 'hop', to: 'end', label: 'x' })), /đúng một mũi tên đi tới/)
  for (const patch of [{ doers: ['khoa'] }, { doers: ['khoa'], actors: ['gd'] }, { doers: ['khoa', 'hd'], need: 'each' }]) {
    assert.match(issues(patch), /cho phép người đã làm hồ sơ/)
    assert.equal(issues({ ...patch, self: true }), '')
  }
  assert.match(issues({ checks: [{ id: 'k', text: ' ' }] }), /chưa ghi nội dung/)
  assert.equal(issues({ need: 4 }), '')
  assert.match(issues({ need: 4 }, undefined, state), /cần 4 ý kiến nhưng chỉ có 3/)
  assert.match(issues({}, undefined, { ...state, people: state.people.slice(1) }), /đã xóa khỏi danh sách/)
  assert.match(issues({}, (f) => (f.actors[1] = { id: 'hd', name: 'H', who: 'head', unit: 'Z' }), state), /không còn trong danh sách/)

  assert.equal(flowShape(councilFlow({ guide: 'Đọc kỹ', need: 'each', checks: [{ id: 'k', text: 'Đủ ảnh' }] })), null)
  for (const patch of [{ guide: 'x'.repeat(2001) }, { guide: 1 }, { need: 0 }, { need: 1.5 }, { need: 61 }, { need: 'any' }, { doers: ['la'] }, { doers: 'hd' }, { checks: {} }, { checks: [null] }, { checks: [{ id: 'k', text: 'x'.repeat(201) }] }, { checks: [{ id: 'k', text: 'a' }, { id: 'k', text: 'b' }] }, { checks: Array.from({ length: 21 }, (_, i) => ({ id: `k${i}`, text: 'a' })) }])
    assert.ok(flowShape(councilFlow(patch)), JSON.stringify(patch).slice(0, 60))
  const onEnd = councilFlow()
  onEnd.steps[2].doers = ['hd']
  assert.ok(flowShape(onEnd))
  assert.deepEqual([{}, { need: 3 }, { need: 'all' }, { need: 'each' }].map(needText), ['một người', '3 người', 'tất cả', 'mỗi bên một người'])
})

test('bước góp ý: đủ ý kiến thì đi tiếp, không đồng ý thì dừng, hết người thì Phòng QLCL gỡ', () => {
  const code = '1.1.1'
  const start = (patch, people = ['a', 'b', 'c']) => ({
    ...initialState(),
    activeRoundId: 'r',
    people: [...people.map((id) => ({ id, role: 'member', unitId: 'XN' })), { id: 'ql', role: 'admin', unitId: 'QLCL' }, { id: 'gd', role: 'leader' }, { id: 'truong', role: 'manager', unitId: DEFAULT_ASSIGN[code].lead }, { id: 'sys', role: 'sysadmin' }],
    rounds: [{ id: 'r', status: 'open', flow: councilFlow(patch) }],
    dossiers: { [`r/${code}`]: { status: 'reviewing', step: 'hop', submittedBy: 'truong', submittedAt: '2027-01-02', reviewDue: todayISO(), history: [{ at: '2027-01-02', by: 'truong', status: 'reviewing' }] } },
  })
  const dossier = (s) => s.dossiers[`r/${code}`]
  const act = (s, id, action, payload) => {
    const u = s.people.find((p) => p.id === id)
    assert.ok(dossierActions(s, u, code).includes(action), `${id} ${action}`)
    assert.equal(dossierBlock(s, code, action, payload), null)
    return { ...s, dossiers: { ...s.dossiers, [`r/${code}`]: applyDossier(s, u, code, action, payload) } }
  }
  const yes = (s, id) => act(s, id, 'vote', { ok: true })
  const no = (s, id) => act(s, id, 'vote', { ok: false, note: 'Thiếu ảnh' })
  const can = (s, id) => dossierActions(s, s.people.find((p) => p.id === id), code)
  const without = (s, ...ids) => ({ ...s, people: s.people.filter((p) => !ids.includes(p.id)) })

  // một người đồng ý là tự tới END; dòng lịch sử ghi cả lối đi
  let s = yes(start({}), 'a')
  assert.deepEqual([dossier(s).status, dossier(s).step, dossier(s).votes, dossier(s).reviewDue], ['approved', undefined, undefined, undefined])
  assert.deepEqual((({ at, ...h }) => h)(dossier(s).history.at(-1)), { by: 'a', status: 'vote', action: 'vote', ok: true, moved: 'dat', from: 'hop', label: 'Thông qua', name: 'Xong' })

  // N người, tất cả
  s = yes(start({ need: 2 }), 'a')
  assert.deepEqual([voteState(s, code).have, voteState(s, code).need, voteState(s, code).missing, waitingOn(s, code)], [1, 2, 'Còn thiếu 1 ý kiến đồng ý', ['b', 'c']])
  assert.deepEqual([can(s, 'a'), can(s, 'ql')], [['vote'], []])
  assert.equal(dossier(yes(s, 'a')).step, 'hop') // ghi lại không tính hai lần
  assert.equal(dossier(yes(s, 'b')).status, 'approved')
  s = yes(yes(start({ need: 'all' }), 'a'), 'b')
  assert.equal(dossier(yes(s, 'c')).status, 'approved')
  // người cuối bị xóa: ý kiến đã đủ nhưng không ai kích tự chuyển, Phòng QLCL bấm thay
  assert.deepEqual([voteState(without(s, 'c'), code).rescue, waitingOn(without(s, 'c'), code)], [true, ['ql', 'gd']])

  // mỗi bên một người: bên QLCL chưa góp ý thì chưa đủ dù Hội đồng góp ý cả
  s = yes(yes(start({ doers: ['hd', 'qlcl'], need: 'each' }), 'a'), 'b')
  assert.deepEqual([voteState(s, code).have, voteState(s, code).missing, waitingOn(s, code)], [1, 'Còn thiếu ý kiến đồng ý của Phòng QLCL', ['ql']])
  assert.equal(dossier(yes(s, 'ql')).status, 'approved')

  // không đồng ý ở bước không người duyệt: dừng dù đủ số, Phòng QLCL chọn lối; đổi ý thì tự đi
  s = yes(no(start({}), 'a'), 'b')
  assert.deepEqual([dossier(s).step, voteState(s, code).refused, waitingOn(s, code), can(s, 'ql'), can(s, 'c')], ['hop', true, ['ql', 'gd'], ['go:dat', 'go:tra'], ['vote']])
  assert.match(dossierBlock(s, code, 'go:dat', {}), /ghi ý kiến/) // cho đi tiếp dù có người phản đối thì phải nói vì sao
  assert.match(dossierBlock(start({}), code, 'vote', { ok: false }), /ghi lý do/)
  assert.equal(dossier(yes(s, 'a')).status, 'approved')
  assert.equal(dossier(act(s, 'ql', 'go:tra', { note: 'Bổ sung ảnh' })).status, 'returned')

  // có người duyệt: không đồng ý vẫn là ý kiến, đủ thì người duyệt quyết; trả về thì không cần chờ
  s = start({ actors: ['gd'], need: 2 })
  assert.match(stepBlock(s, code, 'go:dat'), /thiếu 2 ý kiến/)
  assert.equal(stepBlock(s, code, 'go:tra'), null)
  assert.deepEqual(waitingOn(s, code), ['a', 'b', 'c'])
  s = yes(no(s, 'a'), 'b')
  assert.deepEqual([dossier(s).step, waitingOn(s, code), voteState(s, code).refused], ['hop', ['gd'], false])
  assert.equal(dossierBlock(s, code, 'go:dat', {}), 'Cần ghi ý kiến') // duyệt dù có người phản đối thì phải nói vì sao
  s = act(s, 'gd', 'go:dat', { note: 'Đã có ảnh bổ sung' })
  assert.deepEqual([dossier(s).status, dossier(s).votes], ['approved', undefined])
  // chỉ còn một người góp ý được thì chờ một người; hết người duyệt thì Phòng QLCL bấm thay, phải ghi ý kiến
  s = without(start({ actors: ['gd'], need: 2 }), 'b', 'c')
  assert.equal(voteState(s, code).need, 1)
  s = without(s, 'gd')
  assert.deepEqual([voteState(s, code).rescue, can(s, 'ql'), stepBlock(s, code, 'go:dat'), dossierBlock(s, code, 'go:dat', {})], [true, ['go:dat', 'go:tra'], null, 'Cần ghi ý kiến'])
  // không còn đủ người góp ý ở bước không người duyệt
  assert.equal(voteState(start({ need: 2 }, ['a']), code).rescue, true)
  assert.equal(voteState(start({ need: 'all' }, []), code).rescue, true)
  assert.equal(voteState(start({ need: 'each', doers: ['hd', 'qlcl'] }, []), code).rescue, true)

  // việc phải kiểm: đồng ý ở bước không người duyệt, hoặc bấm đi tới, thì phải xác nhận đủ
  const checks = [{ id: 'k1', text: 'Đủ ảnh' }, { id: 'k2', text: 'Đủ số' }]
  for (const sent of [undefined, [], ['k1'], ['k1', 'k1'], ['k1', 'k3'], 'k1']) assert.match(dossierBlock(start({ checks }), code, 'vote', { ok: true, checks: sent }), /việc phải kiểm/)
  assert.deepEqual(dossier(act(start({ checks }), 'a', 'vote', { ok: true, checks: ['k2', 'k1'] })).history.at(-1).checked, ['Đủ ảnh', 'Đủ số'])
  s = start({ checks, actors: ['gd'], need: 1 })
  s = yes(s, 'a') // người góp ý không phải xác nhận thay người duyệt
  assert.match(dossierBlock(s, code, 'go:dat', {}), /việc phải kiểm/)
  assert.equal(dossierBlock(s, code, 'go:tra', { note: 'x' }), null)

  // người đã làm hồ sơ không góp ý, trừ khi bước cho phép; quản trị hệ thống không có phần
  const own = (self) => {
    const x = start({ self, doers: ['khoa', 'hd'] })
    return can(x, 'truong')
  }
  assert.deepEqual([own(undefined), own(true)], [[], ['vote']])
  s = start({})
  s.rounds[0].flow.actors[1].people = ['sys']
  assert.deepEqual([can(s, 'sys'), voteState(s, code).rescue], [[], true])

  // nhắc đúng người đang đến lượt, không ghi chung cho Phòng QLCL; trạng thái tiêu chí là đang xét duyệt
  s = yes(start({ need: 2 }), 'a')
  const r = remindersOf(s).find((x) => x.key.startsWith('review/'))
  assert.deepEqual([r.people, r.unit, r.person], [['b', 'c'], undefined, undefined])
  assert.deepEqual(['a', 'b', 'ql'].map((id) => canHandleReminder(s.people.find((p) => p.id === id), r)), [false, true, true])
  assert.equal(allWork(s).find((c) => c.code === code && c.level <= 3).status, 'inflow')
  const turn = (id) => [alertsFor(s, s.people.find((p) => p.id === id)).some((n) => n.text.includes('đến bước bạn xử lý')), myWork(s, s.people.find((p) => p.id === id), []).find((x) => x.code === code)?.tab]
  assert.deepEqual([turn('a'), turn('b')], [[false, 'sent'], [true, 'approve']])

  // hai người ghi cùng lúc: làm lại trên bản mới giữ cả hai ý kiến, kể cả khi ý kiến sau làm hồ sơ tự chuyển
  for (const need of [3, 2]) {
    const before = start({ need })
    const theirs = yes(before, 'a')
    const mine = yes(theirs, 'b')
    assert.doesNotThrow(() => guard(before, theirs, diff(theirs, mine)))
    assert.deepEqual(dossier(mine).history.slice(-2).map((h) => h.by), ['a', 'b'])
    assert.equal(dossier(mine).status, need === 2 ? 'approved' : 'reviewing')
  }
})

test('bước góp ý: máy chủ tính lại ý kiến và bước, không tin bản gửi lên', async () => {
  for (const id of ['gy1', 'gy2', 'ky1']) {
    await change(admin, add('people', id, { id, name: id, unitId: 'XN', role: 'member' }))
    assert.equal((await admin('PUT', `/api/accounts/${id}`, { username: id })).status, 204)
  }
  const [g1, g2, ky] = [await client('gy1'), await client('gy2'), await client('ky1')]
  const code = STANDARDS.find((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && s.code !== FRESH).code
  const did = `rg/${code}`
  const load = async (call = admin) => (await call('GET', '/api/state')).body
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status
  const at = { x: 1, y: 1 }
  const flow = {
    actors: [{ id: 'khoa', name: 'Khoa', who: 'lead' }, { id: 'hd', name: 'Hội đồng', who: 'people', people: ['gy1', 'gy2', 'head-HCQT'] }, { id: 'ky', name: 'Người ký', who: 'people', people: ['ky1'] }],
    steps: [
      { id: 'start', name: 'Gửi', ...at, actors: ['khoa'] },
      { id: 'hop', name: 'Họp', ...at, actors: [], doers: ['hd'], need: 2, days: 1, checks: [{ id: 'k1', text: 'Đủ ảnh' }] },
      { id: 'duyet', name: 'Duyệt', ...at, actors: ['ky'], doers: ['hd'], need: 'all', checks: [{ id: 'k2', text: 'Đủ chữ ký' }] },
      { id: 'chot', name: 'Chốt', ...at, actors: ['ky'] },
      { id: 'end', name: 'Xong', ...at, actors: [] },
    ],
    links: [
      { id: 'gui', from: 'start', to: 'hop', label: 'Gửi' },
      { id: 'qua', from: 'hop', to: 'duyet', label: 'Thông qua' },
      { id: 'tra', from: 'hop', to: 'start', label: 'Trả về' },
      { id: 'ky', from: 'duyet', to: 'chot', label: 'Ký' },
      { id: 'lai', from: 'duyet', to: 'hop', label: 'Họp lại' },
      { id: 'xong', from: 'chot', to: 'end', label: 'Xong' },
    ],
  }
  const round = (f, more) => ({ id: 'rg', name: 'Kỳ góp ý', status: 'open', history: [{ at: '2027-01-02', by: 'head-QLCL', status: 'open', note: 'KH' }], flow: f, ...more })
  const lost = structuredClone(flow)
  lost.actors[2].people = ['khong-co']
  assert.equal(await put(admin, 'rounds', 'rg', round(lost)), 400) // mở kỳ khi người ký không còn
  assert.equal(await put(admin, 'rounds', 'rg', round(flow)), 200)
  // hồ sơ đã gửi, đang ở bước họp
  await pool.query(`insert into records (collection, id, data) values ('dossiers', $1, $2)`, [did, { status: 'reviewing', step: 'hop', version: 1, submittedBy: 'head-HCQT', submittedAt: '2027-01-02', history: [{ at: '2027-01-02', by: 'head-HCQT', status: 'reviewing', version: 1 }] }])

  const act = async (call, id, action, payload, tweak = (x) => x) => {
    const { state } = await load()
    return put(call, 'dossiers', did, tweak(applyDossier({ ...state, activeRoundId: 'rg' }, { id }, code, action, payload)))
  }
  const now = async () => (await load()).state.dossiers[did]
  const ok = { ok: true, checks: ['k1'] }
  assert.ok((await load(g1)).state.dossiers[did]) // người góp ý xem được hồ sơ
  assert.equal(await act(hcqt, 'head-HCQT', 'vote', ok), 403) // tác giả
  assert.equal(await act(ky, 'ky1', 'vote', ok), 403) // bước khác
  assert.equal(await act(g1, 'gy1', 'go:qua', { checks: ['k1'] }), 403) // góp ý không chuyển được hồ sơ
  assert.equal(await act(admin, 'head-QLCL', 'go:qua', { note: 'x', checks: ['k1'] }), 403) // chưa kẹt
  assert.equal(await act(g1, 'gy1', 'vote', { ok: true }), 400) // thiếu việc phải kiểm
  assert.equal(await act(g1, 'gy1', 'vote', { ok: false }), 400) // không đồng ý phải ghi lý do
  for (const [name, fake] of [
    ['thêm ý kiến người khác', (d) => ({ ...d, votes: { ...d.votes, gy2: { ok: true, at: 'x' } } })],
    ['đổi ý kiến', (d) => ({ ...d, votes: { gy1: { ...d.votes.gy1, ok: false } } })],
    ['tự ghi đã chuyển', (d) => ({ ...d, step: 'duyet', history: [...d.history.slice(0, -1), { ...d.history.at(-1), moved: 'qua', from: 'hop', label: 'Thông qua', name: 'Duyệt' }] })],
    ['duyệt luôn', (d) => ({ ...d, status: 'approved' })],
    ['ok không phải đúng sai', (d) => ({ ...d, votes: { gy1: { ...d.votes.gy1, ok: 1 } }, history: [...d.history.slice(0, -1), { ...d.history.at(-1), ok: 1 }] })],
    ['ghi chú sai kiểu', (d) => ({ ...d, history: [...d.history.slice(0, -1), { ...d.history.at(-1), note: 1 }] })],
  ])
    assert.equal(await act(g1, 'gy1', 'vote', ok, fake), 400, name)
  assert.equal(await act(g1, 'gy1', 'vote', ok, (d) => ({ ...d, history: d.history.map((h) => (h.by === 'gy1' ? { ...h, by: 'gy2' } : h)) })), 400) // mạo tên
  // không ghi thao tác để né phần tính lại
  for (const [status, step] of [['approved', undefined], ['returned', undefined], ['reviewing', 'duyet']])
    assert.equal(await act(g1, 'gy1', 'vote', ok, (d) => ({ ...d, status, step, history: d.history.map(({ action, ...h }) => h) })), 400, status)
  assert.equal(await act(g1, 'gy1', 'vote', ok), 200)
  assert.equal((await now()).step, 'hop')
  // bỏ trống phần tự chuyển bước thì cũng không nhận
  assert.equal(await act(g2, 'gy2', 'vote', ok, (d) => ({ ...d, step: 'hop', status: 'reviewing' })), 400)
  assert.equal(await act(g2, 'gy2', 'vote', { ok: false, note: 'Thiếu ảnh' }), 200)
  assert.equal((await now()).step, 'hop')
  assert.equal(await act(admin, 'head-QLCL', 'go:tra', { issues: [{ no: 1, reason: 'Thiếu ảnh' }] }, (d) => ({ ...d, status: 'reviewing', step: 'hop' })), 400)
  assert.equal(await act(g2, 'gy2', 'vote', ok), 200) // đổi ý, hồ sơ tự chuyển
  let d = await now()
  assert.deepEqual([d.step, d.votes, d.history.at(-1).moved], ['duyet', undefined, 'qua'])

  // bước có người duyệt: chưa đủ ý kiến thì chưa đi tới được
  assert.equal(await act(ky, 'ky1', 'go:ky', { checks: ['k2'] }), 400)
  assert.equal(await act(g1, 'gy1', 'vote', { ok: true }), 200)
  assert.equal(await act(g2, 'gy2', 'vote', { ok: false, note: 'Chưa rõ' }), 200)
  assert.equal(await act(ky, 'ky1', 'go:ky', {}), 400)
  assert.equal(await act(ky, 'ky1', 'go:ky', { checks: ['k2'] }), 400) // có người không đồng ý thì phải ghi vì sao vẫn đi tiếp
  assert.equal(await act(ky, 'ky1', 'go:ky', { checks: ['k2'], note: 'Đã làm rõ' }), 200)
  d = await now()
  assert.deepEqual([d.step, d.votes, d.history.at(-1).checks], ['chot', undefined, ['k2']])

  // xóa người duy nhất của bước: Phòng QLCL bấm thay, phải ghi ý kiến; kỳ đang mở vẫn sửa được tên
  assert.equal((await change(admin, { collection: 'people', id: 'ky1', data: null, version: (await load()).versions['people/ky1'] })).status, 400) // đã thao tác thì chỉ thu hồi tài khoản
  await pool.query("delete from records where collection = 'people' and id = 'ky1'") // dữ liệu từ bản cũ còn xóa được
  assert.equal(await put(admin, 'rounds', 'rg', round(flow, { name: 'Tên mới' })), 200)
  assert.equal(await put(admin, 'rounds', 'rg', round({ ...flow, steps: flow.steps.map((s) => ({ ...s, x: 9 })) })), 400)
  assert.equal(await act(g1, 'gy1', 'go:xong', { note: 'x' }), 403)
  assert.equal(await act(admin, 'head-QLCL', 'go:xong', {}), 400)
  assert.equal(await act(admin, 'head-QLCL', 'go:xong', { note: 'Người ký đã nghỉ' }), 200)
  assert.equal((await now()).status, 'approved')
  // kỳ đã chốt có người của quy trình đã bị xóa vẫn mở lại được
  await pool.query(`update records set data = data || '{"status":"closed"}' where collection = 'rounds' and id = 'rg'`)
  const shut = (await load()).state.rounds.find((r) => r.id === 'rg')
  assert.equal(await put(admin, 'rounds', 'rg', { ...shut, status: 'open', history: [...shut.history, { at: '2027-01-03', by: 'head-QLCL', status: 'open', note: 'Sửa sai', reopen: true }] }), 200)

  await pool.query(`delete from records where (collection = 'rounds' and id = 'rg') or (collection = 'dossiers' and id like 'rg/%') or (collection = 'people' and id in ('gy1', 'gy2'))`)
  await pool.query(`delete from accounts where person_id in ('gy1', 'gy2')`)
})

test('gửi từng phần: tiêu chí đủ căn cứ gửi trước, chỉ khóa tiêu chí đã gửi, trả lại từng tiêu chí', async () => {
  const std = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && !['1.1.1', FRESH].includes(s.code)).sort((a, b) => a.criteria.length - b.criteria.length)[1]
  const { code } = std
  const did = `r-nen/${code}`
  const aid = (no) => `r-nen/${code}#${no}`
  const ok = { result: 'dat', method: 'quansat', evidence: 'Biên bản', updatedBy: 'head-HCQT' }
  const load = async () => {
    const { state, versions } = (await admin('GET', '/api/state')).body
    return { state: { ...state, activeRoundId: 'r-nen' }, versions }
  }
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status
  const act = async (call, by, action, payload, tweak = (x) => x) => put(call, 'dossiers', did, tweak(applyDossier((await load()).state, { id: by }, code, action, payload)))
  const actions = async (id) => {
    const { state } = await load()
    return dossierActions(state, state.people.find((p) => p.id === id), code)
  }

  for (const no of [1, 2]) assert.equal(await put(hcqt, 'assessments', aid(no), ok), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [] }), 400)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [1, 3] }), 400) // tiêu chí 3 chưa có kết quả
  assert.equal(await act(khth, 'head-KHTH', 'send', { nos: [1] }), 403)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [1] }, (d) => ({ ...d, parts: { ...d.parts, 3: 'head-HCQT' } })), 400) // gửi lén tiêu chí khác
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [1] }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [1] }), 400) // đã gửi rồi
  // chỉ khóa tiêu chí đã gửi
  assert.equal(await put(hcqt, 'assessments', aid(1), { ...ok, evidence: 'Sửa' }), 403)
  assert.equal(await put(hcqt, 'assessments', aid(2), { ...ok, evidence: 'Sửa' }), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [2] }), 200)
  const { state } = await load()
  assert.deepEqual(allWork(state).filter((c) => c.code === code && c.status === 'sent').map((c) => c.no), [1, 2])
  assert.ok(remindersOf({ ...state, rounds: state.rounds.map((r) => (r.id === 'r-nen' ? { ...r, date: '2020-01-01' } : r)) }).some((r) => r.unsent && r.unit === 'HCQT')) // chưa gửi đủ thì vẫn nhắc
  const off = structuredClone(state)
  applyCrits(off, { [code]: [1, 3] }, false, 'Không có dịch vụ')
  assert.deepEqual(Object.keys(off.overrides[code].off['r-nen']), ['3'])

  // người gửi không tự thẩm định; thẩm định viên trả lại từng tiêu chí, chỉ tiêu chí đó mở khóa
  assert.ok(!(await actions('head-HCQT')).includes('bounce'))
  assert.deepEqual((await actions('head-QLCL')).filter((k) => ['bounce', 'assign', 'accept'].includes(k)), ['bounce', 'assign'])
  assert.equal(await act(admin, 'head-QLCL', 'bounce', { issues: [{ no: 3, reason: 'Thiếu ảnh' }] }), 400)
  assert.equal(await act(admin, 'head-QLCL', 'bounce', { note: 'Chụp đủ các khoa', issues: [{ no: 2, reason: 'Thiếu ảnh' }] }), 200)
  const back = (await load()).state.dossiers[did]
  assert.deepEqual([back.status, back.parts, lastIssues(back)], ['partial', { 1: 'head-HCQT' }, { issues: [{ no: 2, reason: 'Thiếu ảnh' }], note: 'Chụp đủ các khoa' }])
  assert.equal(await put(hcqt, 'assessments', aid(2), ok), 200)
  assert.equal(await put(hcqt, 'assessments', aid(1), ok), 403)
  assert.equal(await act(hcqt, 'head-HCQT', 'send', { nos: [2] }), 200)
  assert.equal(lastIssues((await load()).state.dossiers[did]), null)

  // đủ hết thì gửi cả hồ sơ, đi tiếp như cũ; trả cả hồ sơ thì mở khóa hết
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 400)
  for (const c of std.criteria.slice(2)) assert.equal(await put(hcqt, 'assessments', aid(c.no), ok), 200)
  assert.equal(await act(hcqt, 'head-HCQT', 'submit'), 200)
  assert.equal(await act(admin, 'head-QLCL', 'start'), 200)
  assert.equal(await act(admin, 'head-QLCL', 'return', { issues: [{ no: 1, reason: 'Sai kỳ' }] }), 200)
  assert.equal((await load()).state.dossiers[did].parts, undefined)
  assert.equal(await put(hcqt, 'assessments', aid(1), ok), 200)
  await pool.query('delete from records where id = $1 or id like $2', [did, `${did}#%`])
})

test('cấu hình chung: chỉ Phòng QLCL, Ban Giám đốc đổi; gửi trước, khắc phục, nhận phân công, thời hạn theo cấu hình', async () => {
  const std = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'HCQT' && !['1.1.1', FRESH].includes(s.code)).sort((a, b) => a.criteria.length - b.criteria.length)[1]
  const { code } = std
  const did = `r-nen/${code}`
  const load = async () => (await admin('GET', '/api/state')).body
  const put = async (call, id, data) => (await change(call, { ...add('settings', id, data), version: (await load()).versions[`settings/${id}`] })).status
  const save = (call, patch) => put(call, 'config', { ...DEFAULT_CONFIG, ...patch })

  assert.equal(await save(hcqt, {}), 403)
  for (const bad of [{ partial: 'x' }, { la: 1 }, { days: { ...DEFAULT_CONFIG.days, fix: 0 } }, { days: { ack: 3 } }, { days: { ...DEFAULT_CONFIG.days, escLeader: 7 } }, { uploads: { types: [], max: 20 } }, { uploads: { types: ['pdf'], max: 999 } }, { uploads: { types: ['exe'], max: 5 } }])
    assert.equal(await save(admin, bad), 400, JSON.stringify(bad))
  assert.equal(await put(admin, 'khac', DEFAULT_CONFIG), 400)
  assert.equal(await save(admin, { days: { ...DEFAULT_CONFIG.days, task: 10 } }), 200)
  assert.equal(configOf((await load()).state).days.task, 10)
  await pool.query("delete from records where collection = 'settings'")
  // bản sao lưu hỏng hoặc thiếu mục
  assert.ok(shapeIssue({ collection: 'settings', id: 'config', data: { days: 1 } }))
  assert.ok(shapeIssue({ collection: 'settings', id: 'flow', data: {} }))
  assert.equal(shapeIssue({ collection: 'settings', id: 'config', data: { ack: false } }), null)

  const s = initialState()
  Object.assign(s, { activeRoundId: 'r-nen' })
  s.rounds[1].status = 'open'
  const head = s.people.find((p) => p.id === 'head-HCQT')
  const boss = { id: 'u-gd', name: 'GĐ', role: 'leader', unitId: 'BGD' }
  s.people.push(boss)
  // khoa không phải bấm nhận: gửi là làm được, vẫn trả lại được
  s.resp[code] = { sent: { by: 'head-QLCL', at: '2026-12-21T01:00:00.000Z' } }
  assert.deepEqual([respAt(s, code).ackStatus, ackDue(respAt(s, code))], ['none', '2026-12-24'])
  s.settings.config = { days: { ...DEFAULT_CONFIG.days, ack: 5 } }
  assert.equal(ackDue(respAt(s, code)), '2026-12-28')
  s.settings.config = { ack: false }
  assert.deepEqual([respAt(s, code).ackStatus, ackDue(respAt(s, code))], ['accepted', null])
  s.resp[code].ack = { status: 'transfer', note: 'x' }
  assert.equal(respAt(s, code).ackStatus, 'transfer')
  s.resp[code].ack = { status: 'accepted' }
  // gửi trước từng tiêu chí
  const ok = { result: 'dat', method: 'quansat', evidence: 'Biên bản', updatedBy: 'head-HCQT' }
  for (const c of std.criteria) s.assessments['r-nen'][`${code}#${c.no}`] = ok
  s.settings = {}
  assert.ok(dossierActions(s, head, code).includes('send'))
  s.settings.config = { partial: false }
  assert.deepEqual(dossierActions(s, head, code).filter((k) => ['send', 'submit'].includes(k)), ['submit'])
  // chưa quyết định khắc phục vẫn phê duyệt được khi tắt; kỳ có quy trình riêng thì theo sơ đồ của kỳ
  s.assessments['r-nen'][`${code}#1`] = { ...ok, result: 'khongdat', gap: 'Thiếu', freq: 1, impact: 1 }
  s.dossiers[did] = { status: 'pending', history: [] }
  s.settings = {}
  assert.match(dossierBlock(s, code, 'approve', { note: 'QĐ' }), /quyết định khắc phục/)
  s.settings.config = { fix: false }
  assert.equal(dossierBlock(s, code, 'approve', { note: 'QĐ' }), null)
  s.rounds[1].flow = fixFlow()
  assert.match(undecidedBlock(s, code), /quyết định khắc phục/)
  // hạn khắc phục theo cấu hình, nguy cơ Rất cao không quá 30 ngày
  assert.deepEqual([fixDays(s), fixDays(s, 'ratcao')], [30, 30])
  s.settings.config = { days: { ...DEFAULT_CONFIG.days, fix: 60 } }
  assert.deepEqual([fixDays(s), fixDays(s, 'ratcao')], [60, 30])
})

test('phạm vi áp dụng quyết định riêng từng kỳ, có căn cứ', async () => {
  const o = { applicable: false, scope: { roundId: 'r1', basis: 'QĐ cũ' }, scopes: { r2: { applicable: false, basis: 'QĐ 5' } } }
  const at = (round) => assignmentOf({ overrides: { '3.3.5': o }, activeRoundId: round }, '3.3.5').applicable
  assert.deepEqual([at('r1'), at('r2'), at('r3')], [false, false, true])

  const scope = (s) => add('overrides', '3.3.5', { scopes: { 'r-nen': { applicable: false, by: 'head-QLCL', ...s } } })
  assert.equal((await change(admin, scope({}))).status, 400)
  assert.equal((await change(admin, scope({ basis: 'Không có y học hạt nhân', by: 'u-gd' }))).status, 400)
  assert.equal((await change(hcqt, scope({ basis: 'x', by: 'head-HCQT' }))).status, 403)
  assert.equal((await change(admin, scope({ basis: 'Không có y học hạt nhân' }))).status, 200)
  // nhật ký giữ giá trị trước và sau
  const { activity } = (await admin('GET', '/api/state')).body.state
  const [row] = (await admin('GET', `/api/activity/${activity[0].id}`)).body
  assert.equal(row.id, '3.3.5')
  assert.equal(row.f.scopes[0], null)
  assert.equal(row.f.scopes[1]['r-nen'].basis, 'Không có y học hạt nhân')

  // hồ sơ đã gửi, kể cả mới gửi một phần, thì giữ nguyên; bị trả lại thì đổi được
  const back = { ...add('overrides', '3.3.5', { scopes: { 'r-nen': { applicable: true, basis: 'Đã mở dịch vụ', by: 'head-QLCL' } } }), version: 1 }
  const dossier = (d) => pool.query(`insert into records (collection, id, data) values ('dossiers', 'r-nen/3.3.5', $1) on conflict (collection, id) do update set data = excluded.data`, [d])
  for (const d of [{ status: 'approved' }, { status: 'partial', parts: { 1: 'head-HCQT' } }]) {
    await dossier(d)
    assert.equal((await change(admin, back)).status, 403)
    assert.equal((await change(admin, { ...back, data: {} })).status, 403)
  }
  await dossier({ status: 'returned' })
  assert.equal((await change(admin, back)).status, 200)
  await pool.query(`delete from records where collection = 'dossiers' and id = 'r-nen/3.3.5'`)
  assert.equal((await change(admin, { ...scope({ basis: 'Không có y học hạt nhân' }), version: 2 })).status, 200)
})

test('bộ tiêu chí: tiêu chí tắt thì ẩn khỏi mọi danh sách và ra khỏi mẫu số, chỉ trong kỳ đó', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const code = '1.1.6'
  const std = STANDARDS.find((x) => x.code === code)
  Object.assign(s.assessments['r-nen'], { [`${code}#1`]: { result: 'khongdat' }, [`${code}#2`]: { result: 'dat' } })
  s.unitChecks = { [`r-nen/HCQT/${code}`]: { items: { 1: {}, 2: {} } } }
  s.resp = { [`${code}#1`]: { lead: 'KSNK' } }
  const boss = s.people.find((p) => p.id === 'head-QLCL')
  const see = (x, round = 'r-nen') => {
    const v = { ...x, activeRoundId: round }
    return [
      hospitalStats(v.assessments[round], v.overrides, round).totals.total,
      allWork(v).length,
      visibleCrits(v, boss).get(code).size,
      missingOf(v, code).length,
      checkRows(v, 'r-nen').length,
      missingDocs(v).length,
      respProgress(v, round).left.find((l) => l.code === code) ? 1 : 0,
      leadScopes(v).filter((x) => x.key === `${code}#1`).length,
    ]
  }
  const all = std.criteria.length
  assert.deepEqual(see(s), [2026, 2026, all, missingOf(s, code).length, 2, 1, 1, 1])
  const off = { ...s, overrides: { [code]: { off: { 'r-nen': { 1: { basis: 'Không có dịch vụ' } } } } } }
  assert.deepEqual(see(off), [2025, 2025, all - 1, missingOf(s, code).length - 1, 1, 0, 1, 0])
  assert.deepEqual(see(off, 'r-phanloai').slice(0, 3), [2026, 2026, all])
  const st = standardStats(std, off.assessments['r-nen'], off.overrides, 'r-nen').all
  assert.deepEqual([st.dat, st.khongdat, st.total], [1, 0, all - 1])
  // cả tiêu chuẩn không áp dụng thì không còn tiêu chí nào, nhưng vẫn mở được trang tiêu chuẩn
  const none = { ...s, overrides: { [code]: { scopes: { 'r-nen': { applicable: false, basis: 'QĐ' } } } } }
  assert.deepEqual([critsOf(std, none.overrides, 'r-nen').length, allWork(none).length, visibleCrits(none, boss).get(code).size], [0, 2026 - all, 0])
  assert.ok(!respProgress(none, 'r-nen').left.some((l) => l.code === code))
})

test('bộ tiêu chí: tắt hết là cả tiêu chuẩn không áp dụng, bật lại một phần giữ căn cứ cũ, đợt phân loại ghi mọi kỳ chưa chốt', () => {
  const code = '1.1.2'
  const std = STANDARDS.find((x) => x.code === code)
  const all = std.criteria.map((c) => c.no)
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const left = (round = 'r-nen') => critsOf(std, s.overrides, round).map((c) => c.no)
  applyCrits(s, { [code]: all }, true, 'thừa')
  assert.deepEqual(s.overrides, {}) // không đổi gì thì không ghi
  applyCrits(s, { [code]: all }, false, 'Không có dịch vụ')
  assert.deepEqual([left(), assignmentOf(s, code).applicable, assignmentOf(s, code).scope.basis], [[], false, 'Không có dịch vụ'])
  applyCrits(s, { [code]: [1, 2] }, true, 'Đã triển khai')
  assert.deepEqual([left(), assignmentOf(s, code).applicable, left('r-phanloai').length], [[1, 2], true, all.length])
  assert.equal(s.overrides[code].off['r-nen'][3].basis, 'Không có dịch vụ')
  s.activeRoundId = 'r-phanloai'
  s.rounds.push({ id: 'cu', status: 'closed' }, { id: 'gui', status: 'open' })
  s.dossiers[`gui/${code}`] = { status: 'submitted' }
  applyCrits(s, { [code]: [1] }, false, 'Bỏ')
  assert.deepEqual([left(), left('r-phanloai').length, left('cu').length, left('gui').length], [[2], all.length - 1, all.length, all.length])
})

test('bộ tiêu chí: người có quyền phân công ghi, có căn cứ, hồ sơ đã gửi thì giữ nguyên', async () => {
  const code = '8.4.4'
  const nos = STANDARDS.find((x) => x.code === code).criteria.map((c) => c.no)
  const off = (list, patch, round = 'r-nen') => add('overrides', code, { off: { [round]: Object.fromEntries(list.map((no) => [no, { basis: 'Không có dịch vụ', by: 'head-QLCL', ...patch }])) } })
  assert.equal((await change(admin, off([1], { basis: ' ' }))).status, 400)
  assert.equal((await change(admin, off([1], { by: 'u-gd' }))).status, 400)
  assert.equal((await change(admin, off([999]))).status, 400)
  assert.equal((await change(admin, off(nos))).status, 400) // tắt hết thì ghi cả tiêu chuẩn không áp dụng
  assert.equal((await change(hcqt, off([1], { by: 'head-HCQT' }))).status, 403)
  await pool.query(`insert into records (collection, id, data) values ('dossiers', 'r-nen/${code}', '{"status":"submitted","history":[]}'), ('rounds', 'cu', '{"id":"cu","status":"closed"}')`)
  assert.equal((await change(admin, off([1]))).status, 403)
  assert.equal((await change(admin, off([1], {}, 'cu'))).status, 403)
  await pool.query(`delete from records where id in ('r-nen/${code}', 'cu')`)
  assert.equal((await change(admin, off([1]))).status, 200)
  // mọi người đều nhận được bộ tiêu chí để tính đúng tỷ lệ
  assert.equal((await nv('GET', '/api/state')).body.state.overrides[code].off['r-nen'][1].basis, 'Không có dịch vụ')
})

test('bộ tiêu chí: sửa nội dung, bổ sung tiêu chí; kỳ đã chốt và hồ sơ đã gửi giữ nguyên số tiêu chí', () => {
  const code = '1.1.2'
  const std = STANDARDS.find((x) => x.code === code)
  const n = std.criteria.length
  const [{ text: origin }] = std.criteria
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  s.rounds.push({ id: 'cu', status: 'closed' }, { id: 'gui', status: 'open' })
  s.dossiers[`gui/${code}`] = { status: 'submitted' }
  const count = (round) => critsOf(std, s.overrides, round).length
  writeCrit(s, code, null, { text: 'Có quầy hỗ trợ', level: 2, basis: 'QĐ 1' })
  assert.deepEqual(['r-phanloai', 'r-nen', 'cu', 'gui'].map(count), [n + 1, n + 1, n, n])
  assert.deepEqual([critOf(s.overrides, code, n + 1).text, critOf(s.overrides, code, n + 1).added, respOf(s, code, n + 1).lead], ['Có quầy hỗ trợ', true, respOf(s, code, 1).lead])
  assert.equal(allWork(s).length, 2027)
  // bật tắt như tiêu chí thường; tắt hết thì cả tiêu chuẩn không áp dụng
  applyCrits(s, { [code]: [n + 1] }, false, 'Bỏ')
  assert.deepEqual([count('r-nen'), count('r-phanloai')], [n, n + 1])
  applyCrits(s, { [code]: std.criteria.map((c) => c.no) }, false, 'Bỏ')
  assert.equal(assignmentOf(s, code).applicable, false)

  writeCrit(s, code, 1, { text: 'Nội dung mới', basis: 'QĐ 2', was: origin })
  assert.deepEqual([critOf(s.overrides, code, 1).text, critOf(s.overrides, code, 1).level, std.criteria[0].text], ['Nội dung mới', std.criteria[0].level, origin])
  assert.throws(() => writeCrit(s, code, 1, { text: 'Khác', basis: 'QĐ 3', was: origin }), /người khác sửa/)
  writeCrit(s, code, 1, { text: origin, basis: 'QĐ 3', was: 'Nội dung mới' })
  assert.deepEqual(Object.keys(s.overrides[code].crits), [String(n + 1)]) // về nguyên văn thì bỏ bản sửa
})

test('xlsx: đọc lại đúng tệp đã ghi, và tệp Excel lưu với bảng chữ dùng chung', async () => {
  const table = { sheet: 'A & B', top: ['Tiêu đề'], header: ['Mã', 'Nội dung'], widths: [10, 40], choices: { 1: ['a', 'b'] }, rows: [['1.1.1', 'Dòng 1\nDòng <2> & "3"\x0b'], ['', ''], [2, ' x ']] }
  assert.deepEqual(await readXlsx(await writeXlsx(table)), [
    { n: 1, cells: ['Tiêu đề'] },
    { n: 2, cells: ['Mã', 'Nội dung'] },
    { n: 3, cells: ['1.1.1', 'Dòng 1\nDòng <2> & "3"'] },
    { n: 5, cells: ['2', ' x '] },
  ])
  const excel = await zip({
    'xl/workbook.xml': '<x:workbook><x:sheets><x:sheet name="S" sheetId="4" r:id="rId7"/></x:sheets></x:workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId7"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>sai</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<x:worksheet><x:sheetData><x:row r="3" spans="1:28"><x:c r="A3" s="1"/><x:c r="B3" t="s"><x:v>1</x:v></x:c><x:c r="AB3" t="str"><x:f>1</x:f><x:v>&#7898; &amp;lt;</x:v></x:c></x:row><x:row r="4"/></x:sheetData></x:worksheet>',
    'xl/sharedStrings.xml': '<sst><si><t>a</t></si><si><r><t xml:space="preserve">Áp </t></r><r><t/></r><r><t>dụng</t></r><rPh sb="0" eb="1"><t>bỏ</t></rPh></si></sst>',
  })
  const [row, ...rest] = await readXlsx(excel)
  assert.deepEqual([row.n, row.cells[0], row.cells[1], row.cells[27], row.cells.length, rest.length], [3, '', 'Áp dụng', 'Ớ &lt;', 28, 0])
  await assert.rejects(readXlsx(new Blob(['<html>'])), /xlsx/)
})

test('bộ tiêu chí: nhập Excel đổi trạng thái, sửa, bổ sung; nhập lại không đổi gì thêm; dòng sai thì báo', async () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const n = STANDARDS.find((x) => x.code === '1.1.2').criteria.length
  const at = (rows, ma) => rows.find((r) => r[0] === ma)
  const load = async (rows) => planImport(s, await readXlsx(await writeXlsx({ ...critSheet(s), rows })))
  const sheet = () => critSheet(s).rows
  assert.deepEqual(await load(sheet()), { list: [], errors: [] })

  const rows = sheet()
  at(rows, '1.1.2.1')[4] = 'KHÔNG  áp dụng'
  Object.assign(at(rows, '1.1.2.2'), { 2: 'Nội dung mới', 5: 'QĐ 9' })
  for (const r of rows.filter((x) => x[0].startsWith('1.1.3.'))) r[4] = 'Không áp dụng'
  rows.push(['1.1.2', '', 'Bổ sung một', 'Mức 2', '', ''], [`1.1.2.${n + 2}`, '', 'Bổ sung hai', 1, 'Không áp dụng', 'QĐ 8'])
  const { list, errors } = await load(rows)
  assert.deepEqual(errors, [])
  applyImport(s, list, 'QĐ chung')
  const o = s.overrides['1.1.2']
  assert.deepEqual([o.off['r-nen'][1].basis, o.crits[2].text, o.crits[2].basis], ['QĐ chung', 'Nội dung mới', 'QĐ 9'])
  assert.deepEqual([o.crits[n + 1].text, o.crits[n + 1].level, o.crits[n + 2].text, o.off['r-nen'][n + 2].basis], ['Bổ sung một', 2, 'Bổ sung hai', 'QĐ 8'])
  assert.equal(assignmentOf(s, '1.1.3').applicable, false)
  assert.deepEqual(await load(rows), { list: [], errors: [] }) // nhập lại đúng tệp đó

  // đang áp dụng tiêu chí 1, tắt 1 và bật 2 trong cùng tệp: cả tiêu chuẩn vẫn áp dụng, căn cứ cũ của phần còn lại giữ nguyên
  applyCrits(s, { '1.1.3': [1] }, true, 'Bật 1')
  const swap = sheet()
  at(swap, '1.1.3.1')[4] = 'Không áp dụng'
  at(swap, '1.1.3.2')[4] = 'Áp dụng'
  applyImport(s, (await load(swap)).list, 'Đổi')
  assert.deepEqual(critsOf(STANDARDS.find((x) => x.code === '1.1.3'), s.overrides, 'r-nen').map((c) => c.no), [2])
  assert.deepEqual([1, 3].map((no) => s.overrides['1.1.3'].off['r-nen'][no].basis), ['Đổi', 'QĐ chung'])

  s.dossiers['r-nen/1.1.4'] = { status: 'submitted' }
  const wrong = [['9.9.9.1', '', 'x', '', '', ''], ['1.1.2.99', '', 'x', 1, '', ''], ['1.1.1.1', '', '', 3, 'Có', ''], ['1.1.1.1', '', '', '', '', ''], ['1.1.1', '', 'Mới', '', '', ''], ['1.1.4.1', '', '', '', 'Không áp dụng', ''], ['', '', 'x', '', '', '']]
  const got = (await load(wrong)).errors
  assert.deepEqual(got.map((e) => e.match(/^Dòng (\d+)/)[1]), ['4', '5', '6', '6', '7', '8', '9', '10'])
  assert.match(planImport(s, [{ n: 1, cells: ['Họ tên', 'Đơn vị'] }]).errors[0], /dòng tiêu đề/)
})

test('bộ tiêu chí: máy chủ chỉ nhận tiêu chí sửa, bổ sung hợp lệ; tiêu chí bổ sung chấm và gửi hồ sơ như tiêu chí khác', async () => {
  const code = '1.1.4'
  const std = STANDARDS.find((x) => x.code === code)
  const no = std.criteria.length + 1
  const get = async (c) => (await c('GET', '/api/state')).body
  const put = async (c, crits) => {
    const { state, versions } = await get(c)
    return (await change(c, { ...add('overrides', code, { ...state.overrides[code], crits }), version: versions[`overrides/${code}`] ?? 0 })).status
  }
  const by = { basis: 'QĐ 1', by: 'head-QLCL', at: '2026-12-23' }
  const more = { ...by, text: 'Có quầy hỗ trợ', level: 1, skip: frozenRounds((await get(admin)).state, code) }
  assert.equal(await put(hcqt, { [no]: { ...more, by: 'head-HCQT' } }), 403)
  for (const bad of [{ [no + 1]: more }, { [no]: { ...more, level: 4 } }, { [no]: { ...more, text: ' ' } }, { [no]: { ...more, basis: '' } }, { [no]: { ...more, by: 'u-gd' } }, { [no]: { ...more, skip: [...more.skip, 'r-nen'] } }, { [no]: { ...more, x: 1 } }, { 1: { ...more } }])
    assert.equal(await put(admin, bad), 400, JSON.stringify(bad))
  assert.equal((await change(admin, add('assessments', `r-nen/${code}#${no}`, { result: 'khongdat' }))).status, 400) // chưa có tiêu chí
  assert.equal(await put(admin, { [no]: more, [no + 2]: more }), 400) // bổ sung nhiều tiêu chí một lần thì số phải liền nhau
  const other = STANDARDS.find((x) => x.code === '1.1.5')
  assert.equal((await change(admin, add('overrides', other.code, { crits: { [other.criteria.length + 1]: more, [other.criteria.length + 2]: more } }))).status, 200)
  assert.equal(await put(admin, { [no]: more, 1: { ...by, text: 'Nội dung mới' } }), 200)
  assert.equal(await put(admin, { 1: { ...by, text: 'Nội dung mới' } }), 400) // không xóa được tiêu chí bổ sung
  assert.equal(await put(admin, { [no]: { ...more, level: 2 } }), 400)
  assert.equal(await put(admin, { [no]: { ...more, text: 'Có quầy hỗ trợ 24/7' } }), 200) // tiêu chí 1 về nguyên văn
  // mọi người nhận được tiêu chí mới, chấm được và thiếu nó thì hồ sơ chưa gửi được
  const { state } = await get(nv)
  assert.deepEqual([critOf(state.overrides, code, no).text, critOf(state.overrides, code, 1).text], ['Có quầy hỗ trợ 24/7', std.criteria[0].text])
  assert.equal(allCrits(std, state.overrides).length, no)
  const send = async () => {
    const s = (await get(admin)).state
    return change(admin, add('dossiers', `r-nen/${code}`, applyDossier({ ...s, activeRoundId: 'r-nen' }, { id: 'head-QLCL' }, code, 'submit')))
  }
  const dat = { result: 'dat', method: 'quansat', evidence: 'Biên bản' }
  assert.equal((await change(admin, ...std.criteria.map((c) => add('assessments', `r-nen/${code}#${c.no}`, dat)))).status, 200)
  assert.equal((await send()).status, 400)
  assert.equal((await change(admin, add('assessments', `r-nen/${code}#${no}`, dat))).status, 200)
  assert.equal((await send()).status, 200)
  // dọn để test sau không gặp hồ sơ, kết quả này
  await pool.query(`delete from records where id = 'r-nen/${code}' or id like 'r-nen/${code}#%' or (collection = 'overrides' and id = '${code}')`)
})

test('đợt phân loại: khoa nhận trách nhiệm, không chấm điểm', async () => {
  const load = async () => (await admin('GET', '/api/state')).body.state
  const id = 'r-phanloai'
  const s = await load()
  assert.equal(s.rounds[0].id, id)
  assert.equal((await change(admin, add('assessments', `${id}/1.1.1#1`, { result: 'khongdat' }))).status, 403)
  assert.equal((await change(hcqt, add('assessments', `${id}/1.1.1#1`, { result: 'khongdat' }))).status, 403)
  assert.deepEqual(dossierActions(s, { id: 'head-HCQT', role: 'manager', unitId: 'HCQT' }, '1.1.1', id), [])

  // đủ khi khoa đã nhận và có đầu mối; tiêu chuẩn không áp dụng thì không cần phân công
  const missing = (patch, code = '1.1.1') => respProgress({ ...s, resp: {}, overrides: {}, ...patch }, id).left.find((x) => x.code === code)?.missing
  const resp = (r) => ({ resp: { '1.1.1': r } })
  assert.deepEqual(missing({}), ['sent', 'focal'])
  assert.deepEqual(missing(resp({ sent: { at: '2026-12-23' } })), ['ack', 'focal'])
  assert.deepEqual(missing(resp({ ack: { status: 'transfer' }, focal: 'head-HCQT' })), ['transfer'])
  assert.deepEqual(missing(resp({ ack: { status: 'kept' }, focal: 'head-HCQT' })), ['ack'])
  assert.deepEqual(missing(resp({ ack: { status: 'accepted' }, focal: 'head-KHTH' })), ['focal']) // đầu mối phải là người của khoa
  assert.equal(missing(resp({ ack: { status: 'accepted' }, focal: 'head-HCQT' })), undefined)
  assert.deepEqual(missing({ overrides: { '1.1.1': { lead: null } } }), ['lead'])
  assert.deepEqual(missing({ people: s.people.filter((p) => p.id !== 'u-tram') }), ['leader', 'sent', 'focal']) // lãnh đạo đã xóa thì coi như chưa có
  assert.deepEqual(missing({}, '3.3.5'), ['scope', 'lead'])
  assert.equal(missing({ overrides: { '3.3.5': { scopes: { [id]: { applicable: false, basis: 'QĐ' } } } } }, '3.3.5'), undefined)

  // sắp hết hạn: nhắc khoa và Phòng QLCL phần của mình, không nhắc gửi hồ sơ
  const near = (r) => remindersOf({ ...s, resp: r, rounds: [{ ...s.rounds[0], date: '2026-01-01' }] }).filter((x) => x.key.startsWith(`round/${id}/`))
  assert.ok(near({}).some((r) => r.unit === 'HCQT') && near({}).every((r) => r.kind === 'assign'))
  assert.ok(near({ '1.1.1': { ack: { status: 'transfer' }, focal: 'head-HCQT' } }).find((r) => r.unit === 'QLCL').title.includes('1.1.1'))
})

test('nhắc hồ sơ quá hạn ghi rõ kỳ và đủ các tiêu chuẩn, để báo cáo lọc và đếm theo hồ sơ', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  Object.assign(s.rounds.find((r) => r.id === 'r-nen'), { status: 'open', date: '2026-01-01' })
  const [a, b, c] = STANDARDS.map((x) => x.code)
  s.dossiers = { [`r-nen/${a}`]: { status: 'returned', history: [{}] }, [`r-nen/${b}`]: { status: 'reviewing', reviewDue: '2026-01-01', history: [] }, [`r-nen/${c}`]: { status: 'approved', history: [] } }
  const late = remindersOf(s).filter((r) => r.kind === 'dossier' && r.days < 0)
  assert.ok(late.every((r) => r.round === 'r-nen'))
  assert.deepEqual(late.flatMap((r) => r.codes).sort(), STANDARDS.map((x) => x.code).filter((x) => x !== c).sort())
})

test('đơn vị phối hợp của một việc: theo tiêu chí đã chọn, hiểu cả ghi chú bằng chữ', () => {
  const units = [['HCQT', 'Phòng chức năng'], ['CSHT', 'Phòng chức năng'], ['DIEUDUONG', 'Phòng chức năng'], ['KKB', 'Khoa lâm sàng'], ['GMHS', 'Khoa lâm sàng'], ['DUOC', 'Khoa cận lâm sàng']].map(([id, type]) => ({ id, type }))
  const s = { units, resp: { '1.2.1#1': { support: ['HCQT'] } }, overrides: { '3.2.2': { coop: ['DUOC'] } } }
  assert.deepEqual(coopUnits(s, '1.2.1'), ['CSHT', 'KKB', 'GMHS']) // CSHT và "các khoa LS"
  assert.deepEqual(coopUnits(s, '1.2.1', [1, 2]), ['HCQT', 'CSHT', 'KKB', 'GMHS']) // tiêu chí 1 có thêm khoa hỗ trợ
  assert.deepEqual(coopUnits(s, '2.1.6'), ['KKB', 'DUOC']) // bỏ khoa chủ trì GMHS
  assert.deepEqual(coopUnits(s, '3.2.2'), ['DUOC'])
  assert.deepEqual(coopUnits({ ...s, overrides: {} }, '3.2.2'), [])
  assert.deepEqual(coopUnits({ ...s, resp: {}, overrides: { '1.2.1': { lead: null, coop: [], coopNote: '' } } }, '1.2.1'), []) // đã xóa phân công mặc định
})

test('nhắc hỗ trợ: đã có công việc thì nhắc một lần, người được cử mở được đường dẫn', () => {
  const q = { id: 'q1', code: '1.1.1', nos: [2], content: 'Số liệu', status: 'accepted', assigneeId: 'nv1', toUnit: 'HCQT', due: '2026-01-02' }
  const t = { id: 'tq', title: 'Hỗ trợ', supportId: 'q1', assigneeId: 'nv1', unitId: 'HCQT', status: 'doing', due: '2026-01-02' }
  const of = (tasks, x = q) => remindersOf({ tasks, support: [x], milestones: [], documents: [], rounds: [], units: [], people: [], overrides: {}, resp: {}, reminders: {} }).filter((r) => ['task', 'support'].includes(r.kind))
  assert.deepEqual(of([t]).map((r) => r.kind), ['task'])
  assert.deepEqual(of([]).map((r) => r.to), ['/standards/1.1.1?c=2'])
  assert.deepEqual(of([], { ...q, status: 'sent' }).map((r) => r.to), ['/unit?tab=support'])
})

test('nhắc việc: người nhận ghi kết quả xử lý, việc xong thì thôi nhắc', async () => {
  const t = { id: 'nh', title: 'Quá hạn', createdBy: 'head-QLCL', assigneeId: 'nv1', unitId: 'HCQT', status: 'doing', due: '2026-01-02', checklist: [] }
  const key = 'task/nh/2026-01-02'
  const state = async () => (await admin('GET', '/api/state')).body
  assert.equal((await change(admin, add('tasks', 'nh', t))).status, 200)
  assert.equal(remindersOf((await state()).state).find((r) => r.key === key).person, 'nv1')
  assert.equal((await change(khth, add('reminders', key, { by: 'head-KHTH', note: 'x' }))).status, 403)
  assert.equal((await change(nv, add('reminders', key, { by: 'nv1', note: ' ' }))).status, 400)
  assert.equal((await change(nv, add('reminders', key, { by: 'nv1', note: 'Xin dời hạn' }))).status, 200)
  const s = await state()
  assert.equal(remindersOf(s.state).find((r) => r.key === key).handled.note, 'Xin dời hạn')
  const save = (patch) => ({ ...s.state, tasks: s.state.tasks.map((x) => (x.id === 'nh' ? { ...x, ...patch } : x)) })
  assert.equal(remindersOf(save({ status: 'done' })).some((r) => r.key.startsWith('task/nh/')), false)
  assert.equal(remindersOf(save({ due: '2026-02-02' })).find((r) => r.key.startsWith('task/nh/')).handled, undefined) // dời hạn thì nhắc lại
  assert.equal((await change(nv, add('reminders', 'task/nh/2000-01-01', { by: 'nv1', note: 'x' }))).status, 400)
})

test('quản trị hệ thống: quản lý nhân sự, tài khoản, không chấm điểm', async () => {
  assert.equal((await change(admin, add('people', 'qt', { id: 'qt', name: 'Quản trị', unitId: 'CNTT', role: 'sysadmin' }))).status, 200)
  assert.equal((await admin('PUT', '/api/accounts/qt', { username: 'quantri' })).status, 204)
  const qt = await client('quantri')
  assert.equal((await change(qt, add('people', 'nv2', { id: 'nv2', name: 'Người mới', unitId: 'KHTH', role: 'member' }))).status, 200)
  assert.equal((await qt('PUT', '/api/accounts/nv2', { username: 'nv2' })).status, 204)
  assert.equal((await change(qt, { ...add('people', 'qt', { id: 'qt', name: 'Quản trị', unitId: 'CNTT', role: 'admin' }), version: 1 })).status, 403)
  const own = STANDARDS.find((s) => assignmentOf({ overrides: {} }, s.code).lead === 'CNTT').code // tiêu chuẩn do chính đơn vị của họ chủ trì
  assert.equal((await change(qt, add('assessments', `r-nen/${own}#1`, { result: 'khongdat' }))).status, 403)
  assert.equal((await qt('POST', '/api/import', {})).status, 403)
})

test('Mạng lưới QLCL: đầu mối trực tiếp phụ trách tiêu chí chưa chỉ định riêng', async () => {
  const load = async () => (await admin('GET', '/api/state')).body
  const set = async (call, patch) => {
    const { state, versions } = await load()
    return (await change(call, { ...add('units', 'HCQT', { ...state.units.find((u) => u.id === 'HCQT'), ...patch }), version: versions['units/HCQT'] })).status
  }
  const qt = await client('quantri')
  for (const call of [khth, nv, qt]) assert.equal(await set(call, { network: ['nv1'] }), 403)
  assert.equal(await set(hcqt, { network: ['nv1'], name: 'Tên khác' }), 403)
  for (const network of [['head-KHTH'], ['nv1', 'nv1'], 'nv1']) assert.equal(await set(hcqt, { network }), 400)
  assert.equal(await set(hcqt, { network: ['nv1', 'head-HCQT'] }), 200)
  assert.equal(await set(qt, { name: 'Tổ HCQT' }), 200) // không đụng tới mạng lưới thì vẫn quản lý đơn vị bình thường

  const { state } = await load()
  const focal = (patch) => respOf({ ...state, resp: {}, overrides: {}, ...patch }, '1.1.1', 1).focal
  assert.equal(focal({}), 'nv1')
  assert.equal(focal({ resp: { '1.1.1': { focal: 'head-HCQT' } } }), 'head-HCQT') // chỉ định riêng được ưu tiên
  assert.equal(focal({ resp: { '1.1.1#1': { lead: 'KHTH' } } }), null) // khoa khác chủ trì, khoa đó chưa có mạng lưới
  assert.equal(focal({ people: state.people.map((p) => (p.id === 'nv1' ? { ...p, unitId: 'KHTH' } : p)) }), 'head-HCQT') // chuyển đơn vị thì người kế tiếp thay
  assert.equal(await set(hcqt, { network: [] }), 200)
})

test('chỉ xem dữ liệu đơn vị mình: trạng thái, tệp, nhật ký', async () => {
  const other = '1.1.1' // HCQT chủ trì
  const code = STANDARDS.find((s) => {
    const a = DEFAULT_ASSIGN[s.code]
    return a.lead === 'KHTH' && !a.coop?.includes('HCQT') && s.code !== other
  }).code
  const file = (await khth('POST', '/api/files', Buffer.from('x'), { 'content-type': 'application/pdf', 'x-file-name': 'a.pdf' })).body.id
  assert.equal((await change(admin, add('people', 'nvk', { id: 'nvk', name: 'Người KHTH', unitId: 'KHTH', role: 'member', phone: '0900' }))).status, 200)
  const op = 'op-kin'
  const secret = [
    add('work', `${code}#1`, { note: 'riêng', report: { proofs: [{ id: 'p', fileId: file }] } }),
    add('tasks', 'kin', { id: 'kin', title: 'Việc KHTH', standardCode: code, createdBy: 'head-QLCL', assigneeId: 'nvk', unitId: 'KHTH', status: 'todo' }),
    add('documents', 'kin', { id: 'kin', title: 'Dự thảo KHTH', standards: [code], createdBy: 'head-KHTH', unitId: 'KHTH' }),
    add('metrics', 'kin', { id: 'kin', name: 'Chỉ số', createdBy: 'head-KHTH', unitId: 'KHTH' }),
  ]
  assert.equal((await admin('POST', '/api/changes', { op, log: 'Việc kín', changes: secret })).status, 200)

  const get = async (call) => (await call('GET', '/api/state')).body
  const sees = ({ state, versions }) => [`${code}#1` in state.work, ...['tasks', 'documents', 'metrics'].map((c) => state[c].some((x) => x.id === 'kin')), `work/${code}#1` in versions, state.activity.some((a) => a.text === 'Việc kín')]
  const hq = await get(hcqt)
  assert.deepEqual(sees(hq), [false, false, false, false, false, false])
  assert.deepEqual(sees(await get(khth)), [true, true, true, true, true, false])
  assert.deepEqual(sees(await get(admin)), [true, true, true, true, true, true])
  assert.equal(hq.state.people.find((p) => p.id === 'nvk').name, 'Người KHTH')
  assert.equal(hq.state.people.find((p) => p.id === 'nvk').phone, undefined)
  assert.ok(hq.state.assessments['r-nen']['1.1.1#1']) // tiêu chuẩn mình chủ trì vẫn đủ
  assert.deepEqual(hq.state.reports, [])
  assert.equal((await hcqt('GET', `/api/files/${file}`)).status, 404)
  assert.equal((await khth('GET', `/api/files/${file}`)).status, 200)
  assert.equal((await hcqt('GET', `/api/activity/${op}`)).status, 404)
  assert.equal((await admin('GET', `/api/activity/${op}`)).body.length, 4)

  // có việc liên quan hoặc được phân công thẩm định thì xem được tiêu chuẩn đó
  const u = { id: 'head-HCQT', unitId: 'HCQT', role: 'manager' }
  assert.equal(visibleCodes(hq.state, u).has(code), false)
  assert.ok(visibleCodes({ ...hq.state, dossiers: { [`r-nen/${code}`]: { reviewerId: u.id } } }, u).has(code))
  assert.ok(visibleCodes({ ...hq.state, tasks: [{ id: 'z', standardCode: code, unitId: 'KHTH', collaborators: [u.id] }] }, u).has(code))
  // thành viên chỉ thấy tiêu chí phân cho chính mình, không thấy cả tiêu chuẩn của khoa
  const m = { id: 'nvk', unitId: 'KHTH', role: 'member' }
  const crits = (s, who) => Object.fromEntries([...visibleCrits(s, who)].map(([c, nos]) => [c, [...nos].sort((x, y) => x - y)]))
  const base = { ...hq.state, resp: {}, dossiers: {}, assessments: {}, support: [], tasks: [] }
  const all = STANDARDS.find((s) => s.code === code).criteria.map((c) => c.no)
  assert.deepEqual(crits(base, m), {})
  assert.deepEqual(crits({ ...base, resp: { [`${code}#2`]: { focal: 'nvk' } }, tasks: [{ id: 'z', standardCode: code, criteria: [1], assigneeId: 'nvk' }, { id: 'y', standardCode: code, criteria: [3], assigneeId: 'head-KHTH' }] }, m), { [code]: [1, 2] })
  assert.deepEqual(crits({ ...base, assessments: { x: { [`${code}#3`]: { ownerId: 'nvk' } } } }, m), { [code]: [3] })
  assert.deepEqual(crits({ ...base, dossiers: { [`r-nen/${code}`]: { reviewerId: 'nvk' } } }, m), { [code]: all })
  assert.deepEqual(crits(base, { ...m, id: 'head-KHTH', role: 'manager' })[code], all)
  // khoa chỉ chủ trì một tiêu chí thì trưởng khoa chỉ thấy tiêu chí đó
  assert.deepEqual(crits({ ...base, resp: { [`${code}#1`]: { lead: 'HCQT' } } }, u)[code], [1])
  // giao diện tính trên phần đã lọc phải ra cùng danh sách với máy chủ
  const full = (await get(admin)).state
  assert.deepEqual([...visibleCodes(hq.state, u)].sort(), [...visibleCodes(full, u)].sort())
  const pages = (role) => ['/', '/me', '/units', '/people', '/assign', '/review', '/risks', '/standards/1.1.1?c=1', '/system'].map((p) => canOpen(full, { id: 'x', unitId: 'HCQT', role }, p))
  assert.deepEqual(pages('leader'), [true, true, true, true, true, true, true, true, true])
  assert.deepEqual(pages('sysadmin'), [false, true, true, true, false, false, false, false, false])
  assert.deepEqual(pages('manager'), [false, true, true, true, true, true, true, true, false])
  assert.deepEqual(pages('member'), [false, true, false, false, false, false, false, true, false])

  // không xóa được người còn việc, kể cả khi người xóa không thấy việc đó
  assert.equal((await change(admin, { ...add('people', 'nvk', null), version: 1 })).status, 400)
})

test('quyền riêng từng người: cấp thêm, thu bớt, không tự nâng quyền', async () => {
  const person = async (id) => {
    const { state, versions } = (await admin('GET', '/api/state')).body
    return { data: state.people.find((p) => p.id === id), version: versions[`people/${id}`] }
  }
  const edit = async (call, id, patch) => {
    const { data, version } = await person(id)
    return (await change(call, { ...add('people', id, { ...data, ...patch }), version })).status
  }
  const [code, code2] = STANDARDS.filter((s) => DEFAULT_ASSIGN[s.code].lead === 'KHTH').map((s) => s.code)
  const w = { status: 'approved', submittedBy: 'head-KHTH', approvedBy: 'head-KHTH', direct: true }
  const sent = { status: 'submitted', version: 1, submittedBy: 'head-KHTH', submittedAt: '2027-02-01', history: [{ at: '2027-02-01', by: 'head-KHTH', status: 'submitted', version: 1 }] }
  for (const c of [code, code2]) {
    await pool.query("insert into records (collection, id, data) values ('dossiers', $1, $2)", [`r-nen/${c}`, sent])
    await pool.query("insert into records (collection, id, data) values ('resp', $1, $2)", [`${c}#2`, { focal: 'nvk' }])
  }
  const [k1, k2] = [`${code}#2`, `${code2}#2`]
  assert.equal((await change(khth, add('work', k1, w), add('work', k2, w))).status, 200)
  const act = async (call, by, c, action, payload) => {
    const { state, versions } = (await admin('GET', '/api/state')).body
    const id = `r-nen/${c}`
    const back = action === 'return' ? returnWork(state, { id: by }, c, payload.issues) : {}
    // giao diện gửi tiến độ trước, hồ sơ sau (lib/records.js)
    return (await change(call, ...Object.entries(back).map(([k, x]) => ({ ...add('work', k, x), version: versions[`work/${k}`] ?? 0 })), { ...add('dossiers', id, applyDossier(state, { id: by }, c, action, payload, undefined, 'r-nen')), version: versions[`dossiers/${id}`] })).status
  }

  assert.equal(await edit(hcqt, 'nv1', { perms: { review: true } }), 403) // trưởng khoa không cấp được
  assert.equal(await edit(admin, 'head-QLCL', { perms: { org: false } }), 403) // không tự đổi của mình
  assert.equal(await edit(admin, 'nv1', { perms: { toanquyen: true } }), 400)
  assert.equal(await act(nv, 'nv1', code, 'start'), 403)

  assert.equal(await edit(admin, 'nv1', { perms: { review: true } }), 200)
  assert.ok((await nv('GET', '/api/state')).body.state.work[k1]) // thẩm định kèm quyền xem toàn viện
  assert.equal(await act(nv, 'head-QLCL', code, 'start'), 400) // ghi tên người khác
  assert.equal(await act(nv, 'nv1', code, 'start'), 200)
  // trả hồ sơ thì tiêu chí quay về đầu mối kèm lý do; không sửa được gì khác của tiêu chí
  assert.equal((await change(nv, { ...add('work', k1, { ...w, status: 'returned', evidence: 'sửa hộ', history: [{ by: 'nv1', status: 'returned' }] }), version: 1 })).status, 403)
  assert.equal(await act(nv, 'nv1', code, 'return', { issues: [{ no: 2, reason: 'Thiếu biên bản' }] }), 200)
  const back = (await admin('GET', '/api/state')).body.state
  assert.deepEqual([back.work[k1].status, back.work[k1].note, back.work[k1].approvedBy, back.dossiers[`r-nen/${code}`].status], ['returned', 'Thiếu biên bản', 'head-KHTH', 'returned'])
  assert.equal((await change(nv, { ...add('work', k1, { ...back.work[k1], history: [...back.work[k1].history, { by: 'nv1', status: 'returned' }], note: 'x' }), version: 2 })).status, 403) // hồ sơ đã trả rồi
  assert.equal((await change(nv, { ...add('work', k2, { ...w, due: '2030-01-01' }), version: 1 })).status, 403)
  assert.equal((await change(nv, add('overrides', code, { lead: 'HCQT' }))).status, 403)
  assert.equal((await nv('POST', '/api/import', {})).status, 403)

  assert.equal(await edit(admin, 'nv1', { perms: { assign: true } }), 200)
  assert.equal(await act(nv, 'nv1', code2, 'start'), 403)
  assert.equal((await change(nv, add('resp', `${code}@1`, { support: ['HCQT'] }))).status, 200)

  // quản lý tài khoản được cấp riêng: không đụng tới người có quyền cao, không cấp quyền
  assert.equal(await edit(admin, 'nv1', { perms: { org: true } }), 200)
  assert.equal((await nv('PUT', '/api/accounts/head-QLCL', { username: 'admin' })).status, 403)
  assert.equal((await nv('PUT', '/api/accounts/nvk', { username: 'nvk' })).status, 204)
  assert.equal(await edit(nv, 'nvk', { role: 'admin' }), 403)
  assert.equal(await edit(nv, 'nv1', { role: 'leader' }), 403)
  assert.equal(await edit(nv, 'nvk', { perms: { review: true } }), 403)
  assert.equal(await edit(nv, 'nvk', { title: 'Điều dưỡng' }), 200)

  // thu bớt quyền của Phòng QLCL
  assert.equal((await change(admin, add('people', 'ql2', { id: 'ql2', name: 'QLCL 2', unitId: 'QLCL', role: 'admin', perms: { review: false, assign: false, org: false } }))).status, 200)
  assert.equal((await admin('PUT', '/api/accounts/ql2', { username: 'ql2' })).status, 204)
  const ql2 = await client('ql2')
  assert.equal(await act(ql2, 'ql2', code2, 'start'), 403)
  assert.equal((await change(ql2, add('overrides', code2, { lead: 'HCQT' }))).status, 403)
  assert.equal(await edit(ql2, 'nvk', { title: 'x' }), 403)
  assert.equal((await ql2('GET', '/api/accounts')).status, 403)
  assert.equal(await act(admin, 'head-QLCL', code2, 'start'), 200)
})

test('đổi vai trò: chỉ giữ quyền riêng còn khác với vai trò mới', () => {
  assert.equal(ownPerms('member', { review: false }), undefined)
  assert.deepEqual(ownPerms('admin', { review: false, org: true }), { review: false })
  assert.deepEqual(ownPerms('member', { review: true }), { review: true })
})

test('cấp tài khoản hàng loạt cho trưởng đơn vị', async () => {
  assert.equal((await hcqt('POST', '/api/accounts/heads')).status, 403)
  const before = (await admin('GET', '/api/accounts')).body
  const heads = (await admin('GET', '/api/state')).body.state.people.filter((p) => p.role === 'manager' && !before.some((a) => a.personId === p.id))
  const list = (await admin('POST', '/api/accounts/heads')).body
  assert.deepEqual(list.map((a) => a.personId).sort(), heads.map((p) => p.id).sort())
  assert.equal(new Set(list.map((a) => a.username)).size, list.length)
  const one = list.find((a) => a.personId === 'head-CNTT')
  assert.equal(one.username, 'truong.cntt')
  assert.equal((await (await client(one.username))('GET', '/api/me')).body.id, 'head-CNTT')
  assert.deepEqual((await admin('POST', '/api/accounts/heads')).body, []) // chạy lại không đặt lại tài khoản đã cấp
  assert.equal((await hcqt('GET', '/api/me')).status, 200)
})

test('tên đăng nhập là tên + chữ đầu họ đệm, trùng thì thêm số', () => {
  assert.equal(usernameFor('Nguyễn Văn An', []), 'annv')
  assert.equal(usernameFor(' Đỗ  Thị Đào ', ['daodt', 'daodt2']), 'daodt3')
  assert.equal(usernameFor('An', []), 'an0')
})

test('mật khẩu tạm là tên đăng nhập, phải đổi mới dùng được', async () => {
  assert.equal((await change(admin, add('people', 'tam', { id: 'tam', name: 'Lê Văn Tạm', unitId: 'HCQT', role: 'member' }))).status, 200)
  const enter = async (password) => {
    const call = await client()
    return { call, status: (await call('POST', '/api/login', { username: 'tamlv', password })).status }
  }
  assert.equal((await admin('PUT', '/api/accounts/tam', { username: 'TamLV' })).status, 204)
  const { call, status } = await enter('tamlv')
  assert.equal(status, 200)
  for (const [m, p] of [['GET', '/api/state'], ['POST', '/api/changes'], ['GET', '/api/files/x'], ['POST', '/api/files']]) {
    const r = await call(m, p)
    assert.deepEqual([r.status, r.body.mustChange], [403, true], p)
  }
  assert.equal((await call('POST', '/api/password', { current: 'tamlv', password: 'ngan' })).status, 400)
  assert.equal((await call('POST', '/api/password', { current: 'tamlv', password: 'mat-khau-rieng' })).status, 204)
  assert.equal((await call('GET', '/api/state')).status, 200)
  assert.equal((await enter('tamlv')).status, 401)

  // quản trị đặt lại: phiên cũ mất, lại phải đổi; tên dài từ 8 ký tự cũng không giữ được làm mật khẩu
  assert.equal((await admin('PUT', '/api/accounts/tam', { username: 'tamlevan' })).status, 204)
  assert.equal((await call('GET', '/api/state')).status, 401)
  assert.equal((await call('POST', '/api/login', { username: 'tamlevan', password: 'tamlevan' })).status, 200)
  assert.equal((await call('POST', '/api/password', { current: 'tamlevan', password: 'TamLeVan' })).status, 400)
  assert.equal((await call('GET', '/api/state')).status, 403)
  assert.equal((await admin('PUT', '/api/accounts/head-QLCL', { username: 'admin' })).status, 400) // không tự đưa mình về mật khẩu tạm
})

test('nhập danh sách người dùng từ Excel: chưa có tài khoản, chạy lại không ghi đè', async () => {
  const header = ['STT', 'Mã nhân viên', 'Họ và tên', 'Tên đăng nhập', 'Email', 'Khoa/Phòng', 'Vai trò']
  const sheet = async (...rows) => readXlsx(await writeXlsx({ sheet: 'x', top: ['DANH SÁCH'], header, rows, widths: header.map(() => 10) }))
  const rows = await sheet(['1', '7', 'Lê Văn A', 'LVA_0007', '', 'Khoa X-Quang', 'Thành viên'], ['2', '', 'Tài khoản B', 'khoab', '', 'Khoa Ngoại Tổng Hợp 2', 'Admin'], ['3', '8', 'Lê Thị C', 'LTC_0008', '', '', 'Thành viên'])
  await assert.rejects(importPeople(await sheet(['1', '7', 'Lê Văn A', 'LVA_0007', '', 'Khoa X-Quang', ''], ['2', '', 'D', 'd01', '', 'Khoa Lạ', ''])), /Khoa Lạ/)
  assert.deepEqual(await importPeople(rows), { added: 3, skipped: 0, units: ['Khoa Ngoại tổng hợp 2'] })

  const find = async (id, call = admin) => (await call('GET', '/api/state')).body.state.people.find((p) => p.id === id)
  const a = await find('nv-lva_0007')
  assert.deepEqual([a.name, a.code, a.login, a.unitId, a.role], ['Lê Văn A', '7', 'lva_0007', 'XQ', 'member'])
  const b = await find('nv-khoab')
  assert.deepEqual([b.unitId, b.role, b.title], ['NGOAITH2', 'member', 'Admin']) // vai trò cũ không thành quyền
  assert.equal((await find('nv-lva_0007', khth)).login, undefined)
  assert.ok(!(await admin('GET', '/api/accounts')).body.some((x) => x.personId.startsWith('nv-')))
  assert.equal((await admin('PUT', '/api/accounts/nv-ltc_0008', { username: 'ltc_0008' })).status, 400) // chưa xếp đơn vị

  assert.equal((await admin('PUT', '/api/accounts/nv-lva_0007', { username: a.login })).status, 204)
  assert.equal((await change(admin, { ...add('people', a.id, { ...a, role: 'manager' }), version: 1 })).status, 200)
  assert.equal((await (await client('lva_0007'))('GET', '/api/me')).body.role, 'manager')
  assert.deepEqual(await importPeople(rows), { added: 0, skipped: 3, units: [] })
  assert.equal((await find(a.id)).role, 'manager')
})

test('xóa kỳ đã có hồ sơ; gửi hồ sơ không cần giao việc khắc phục trước', async () => {
  const { state, versions } = (await admin('GET', '/api/state')).body
  const code = '1.1.1'
  const std = STANDARDS.find((s) => s.code === code)
  const ok = { result: 'dat', method: 'quansat', evidence: 'Biên bản', updatedBy: 'head-HCQT' }
  const assessments = { ...state.assessments, rx: Object.fromEntries(std.criteria.map((c) => [`${code}#${c.no}`, c.no === 1 ? { result: 'khongdat', gap: 'Thiếu', freq: 3, impact: 4 } : ok])) }
  const s = { ...state, activeRoundId: 'rx', rounds: [...state.rounds, { id: 'rx', status: 'open' }], assessments, tasks: [] }
  const full = { ...s, work: {} }
  assert.deepEqual(missingOf(full, code), [])
  // Đạt mà chỉ có minh chứng đầu mối nộp thì vẫn là có căn cứ
  const bare = { ...full, assessments: { rx: { ...assessments.rx, [`${code}#2`]: { ...ok, evidence: '' } } } }
  const proof = { [`${code}#2`]: { status: 'approved', report: { proofs: [{ id: 'p', type: 'file', name: 'a.pdf' }] } } }
  assert.deepEqual([missingOf(bare, code).map((x) => x.no), missingOf({ ...bare, work: proof }, code)], [[2], []])
  // việc trong khoa chưa khép lại (chờ duyệt, đang bổ sung) thì chưa gửi được
  for (const [status, n] of [['approved', 0], ['verified', 0], ['doing', 0], ['review', 1], ['returned', 1]]) assert.equal(missingOf({ ...full, work: { [`${code}#2`]: { status } } }, code).length, n, status)

  const gone = Object.keys(state.dossiers).filter((k) => k.startsWith('r-nen/'))
  assert.ok(gone.length)
  const res = await change(admin, ...[['rounds', 'r-nen'], ...gone.map((k) => ['dossiers', k])].map(([c, id]) => ({ ...add(c, id, null), version: versions[`${c}/${id}`] })))
  assert.equal(res.status, 200, res.text)
})

test('đổi mật khẩu đăng xuất phiên khác; thu hồi tài khoản, xóa nhân sự thì mất quyền vào', async () => {
  const other = await client('khth')
  assert.equal((await khth('POST', '/api/password', { current: 'sai', password: 'mat-khau-moi' })).status, 403)
  assert.equal((await khth('POST', '/api/password', { current: PASS, password: PASS })).status, 400)
  assert.equal((await khth('POST', '/api/password', { current: PASS, password: 'mat-khau-moi' })).status, 204)
  assert.equal((await other('GET', '/api/me')).status, 401)
  assert.equal((await khth('GET', '/api/me')).status, 200)
  // đã có thao tác thì không xóa được, chỉ thu hồi tài khoản
  assert.equal((await change(khth, add('tasks', 'tkh', { id: 'tkh', title: 'Việc', status: 'todo', createdBy: 'head-KHTH', assigneeId: 'head-KHTH', unitId: 'KHTH', progress: 0 }))).status, 200)
  await change(admin, { ...add('tasks', 'tkh', null), version: 1 })
  const gone = await change(admin, { ...add('people', 'head-KHTH', null), version: 1 })
  assert.equal(gone.status, 400)
  assert.match(gone.body.error, /thu hồi/)
  assert.equal((await khth('DELETE', '/api/accounts/head-HCQT')).status, 403)
  assert.equal((await admin('DELETE', '/api/accounts/head-QLCL')).status, 400) // của chính mình
  assert.equal((await admin('DELETE', '/api/accounts/head-KHTH')).status, 204)
  assert.equal((await khth('GET', '/api/me')).status, 401)
  assert.equal((await khth('POST', '/api/login', { username: 'khth', password: 'mat-khau-moi' })).status, 401)
  assert.ok((await admin('GET', '/api/state')).body.state.people.some((p) => p.id === 'head-KHTH'))
  // chưa thao tác gì thì xóa được, mất luôn tài khoản
  await change(admin, add('people', 'nvx', { id: 'nvx', name: 'Người mới', unitId: 'KHTH', role: 'member' }))
  assert.equal((await admin('PUT', '/api/accounts/nvx', { username: 'nvx' })).status, 204)
  assert.equal((await change(admin, { ...add('people', 'nvx', null), version: 1 })).status, 200)
  assert.equal((await pool.query("select 1 from accounts where person_id = 'nvx'")).rowCount, 0)
})

test('khoa tự đánh giá: QLCL phân tiêu chí, từng khoa chấm phần của mình, tổng hợp theo khoa', async () => {
  const load = async (call) => (await call('GET', '/api/state')).body
  const put = async (call, id, data) => (await change(call, { ...add('unitChecks', id, data), version: (await load(admin)).versions[`unitChecks/${id}`] })).status
  const status = (s) => pool.query(`update records set data = data || $1 where collection = 'rounds' and id = 'rk'`, [{ status: s }])
  await change(admin, add('rounds', 'rk', { id: 'rk', name: 'Kỳ khoa', status: 'draft' }))
  const [a, b] = ['rk/HCQT/6.1.1', 'rk/KSNK/6.1.1']
  assert.equal(await put(hcqt, a, { items: { 1: {} } }), 403) // khoa không tự phân
  assert.equal(await put(admin, a, { items: { 999: {} } }), 400)
  assert.equal(await put(admin, 'rk/KHONG-CO/6.1.1', { items: { 1: {} } }), 400)
  assert.equal(await put(admin, a, { items: { 1: { result: 'dat' } } }), 400) // phân kèm sẵn kết quả
  for (const id of [a, b]) assert.equal(await put(admin, id, { items: { 1: {}, 2: {} } }), 200) // phân được từ lúc dự thảo
  const fail = { items: { 1: { result: 'khongdat', note: 'Thiếu biên bản', by: 'nv1' }, 2: {} } }
  assert.equal(await put(nv, a, fail), 403) // kỳ chưa mở
  await status('open')
  assert.equal(await put(nv, b, fail), 403) // khoa khác
  assert.equal(await put(nv, a, { items: { 1: { result: 'dat', by: 'head-HCQT' }, 2: {} } }), 400) // ghi thay tên người khác
  assert.equal(await put(nv, a, { items: { 1: { result: 'sai', by: 'nv1' }, 2: {} } }), 400)
  assert.equal(await put(nv, a, { items: { 1: fail.items[1] } }), 403) // khoa không tự bớt tiêu chí
  assert.equal(await put(nv, a, fail), 200)

  assert.deepEqual(Object.keys((await load(nv)).state.unitChecks), [a])
  const { state } = await load(admin)
  const rows = checkRows(state, 'rk')
  assert.deepEqual(rows.filter((r) => r.x.result === 'khongdat').map((r) => [r.s.code, r.c.no, r.unit]), [['6.1.1', 1, 'HCQT']])
  const { HCQT, KSNK } = checkStats(rows)
  assert.deepEqual([HCQT.total, HCQT.khongdat, HCQT.chua, KSNK.chua], [2, 1, 1, 2])

  await status('closed')
  assert.equal(await put(nv, a, { items: { ...fail.items, 2: { result: 'dat', by: 'nv1' } } }), 403)
  // xóa kỳ kèm kết quả của khoa; b để lại cho bài kiểm tra sao lưu
  const { versions } = await load(admin)
  assert.equal((await change(admin, ...[['rounds', 'rk'], ['unitChecks', a]].map(([c, id]) => ({ ...add(c, id, null), version: versions[`${c}/${id}`] })))).status, 200)
})

test('khoa tự đánh giá: hiện ở Việc của tôi, chuông và Nhắc việc của khoa đến khi chấm xong', () => {
  const s = { ...initialState(), activeRoundId: 'r-nen' }
  const round = s.rounds.find((r) => r.id === 'r-nen')
  Object.assign(round, { status: 'open', date: '2026-01-01' })
  const items = { 1: { result: 'dat' }, 2: {} }
  s.unitChecks = { 'r-nen/HCQT/6.1.1': { items } }
  s.people.push({ id: 'a', unitId: 'HCQT', role: 'member' }, { id: 'b', unitId: 'KHTH', role: 'member' }, { id: 'c', unitId: 'HCQT', role: 'sysadmin' })
  const seen = (id) => {
    const me = s.people.find((p) => p.id === id)
    return [myWork(s, me, allWork(s)).filter((x) => x.key === 'step/check' && x.tab === 'todo' && x.late).length, alertsFor(s, me).filter((x) => x.to.startsWith('/unit-check')).length]
  }
  const reminded = () => remindersOf(s).filter((r) => r.kind === 'check').map((r) => r.unit)
  for (const id of ['a', 'head-HCQT']) assert.deepEqual(seen(id), [1, 1], id)
  for (const id of ['b', 'c', 'head-KHTH']) assert.deepEqual(seen(id), [0, 0], id) // khoa khác, quản trị hệ thống
  assert.deepEqual(reminded(), ['HCQT'])
  assert.match(roundBlock(s, round), /chưa phê duyệt/)
  assert.equal(roundBlock(s, { ...round, kind: 'assign' }), null) // đợt phân loại không có hồ sơ
  round.status = 'closed'
  assert.deepEqual([seen('a'), reminded()], [[0, 0], []])
  round.status = 'open'
  items[2] = { result: 'khongdat' }
  assert.deepEqual([seen('a'), reminded()], [[0, 0], []])
})

test('khôi phục từ tệp sao lưu rồi đọc lại giống bản gốc', async () => {
  const { state } = (await admin('GET', '/api/state')).body
  const backup = {
    ...state,
    tasks: ['b', 'a'].map((id) => ({ id, title: id, status: 'todo', createdBy: 'head-QLCL', assigneeId: 'nv1', progress: 0 })),
    files: [{ id: 'fcu', name: 'ảnh.png', type: 'image/png', data: `data:image/png;base64,${Buffer.from('png').toString('base64')}` }],
  }
  assert.equal((await hcqt('POST', '/api/import', backup)).status, 403)
  assert.equal((await admin('POST', '/api/import', { ...backup, people: [] })).status, 400)
  // tệp có dữ liệu hỏng thì không nhận, báo rõ bản ghi nào
  for (const [more, text] of [[{ tasks: [{ ...backup.tasks[0], due: 'mai' }] }, /Công việc "b": trường due/], [{ work: { '9.9.9#1': {} } }, /9\.9\.9#1/], [{ activity: [{ text: 'x' }] }, /Nhật ký.*trường at/]]) {
    const res = await admin('POST', '/api/import', { ...backup, ...more })
    assert.equal(res.status, 400)
    assert.match(res.body.error, text)
  }
  assert.equal((await admin('POST', '/api/import', backup)).status, 200)
  const again = (await admin('GET', '/api/state')).body.state
  for (const k of ['people', 'units', 'rounds', 'milestones', 'tasks', 'support', 'documents', 'overrides', 'resp', 'work', 'assessments', 'dossiers', 'unitChecks', 'settings', 'reports', 'metrics']) assert.deepEqual(again[k], backup[k], k)
  assert.equal((await admin('GET', '/api/files/fcu')).text, 'png')
  assert.equal(again.activity.length, state.activity.length + 1)
  assert.deepEqual(again.activity.slice(1).map((a) => [a.at, a.userId, a.userName, a.text, a.link]), state.activity.map((a) => [a.at, a.userId, a.userName, a.text, a.link]))
  assert.equal((await admin('POST', '/api/import', { ...backup, activity: [{ text: 'thiếu thời gian' }] })).status, 400)
  // đưa lại minh chứng trước khi thay dữ liệu: giữ mã cũ, chỉ quản trị được làm
  const put = (call) => call('PUT', '/api/files/f-cu-2', Buffer.from('moi'), { 'x-file-name': 'b.txt', 'content-type': 'text/plain' })
  assert.equal((await put(hcqt)).status, 403)
  assert.equal((await put(admin)).status, 201)
  assert.equal((await put(admin)).status, 201)
  assert.equal((await admin('GET', '/api/files/f-cu-2')).text, 'moi')
})

test('nhật ký dài hơn 1.000 dòng vẫn lấy được hết', async () => {
  await pool.query(`insert into activity (text) select 'cũ ' || g from generate_series(1, 1100) g`)
  assert.equal((await admin('GET', '/api/state')).body.state.activity.length, 1000)
  const total = (await pool.query('select count(*)::int as n from activity')).rows[0].n
  assert.equal((await admin('GET', '/api/activity')).body.length, total)
  assert.equal((await hcqt('GET', '/api/activity')).status, 403)
})

test('tệp sao lưu: đọc lại đúng, tệp của bản trước vẫn đọc được, tệp cụt thì báo', async () => {
  const state = { version: 1, people: [{ id: 'a', name: 'Dòng 1\n"files":[' }], assessments: {} }
  const files = [{ id: 'f1', name: 'a.pdf', data: 'data:;base64,YQ==' }, { id: 'f2', name: 'b.pdf', data: 'data:;base64,Yg==' }]
  const read = async (blob) => {
    const { data, files: list } = await readBackup(blob)
    const got = []
    for await (const f of list) got.push(f)
    return { ...data, files: got }
  }
  const blob = backupBlob(state, files.map((f) => new Blob([JSON.stringify(f)])))
  assert.deepEqual(JSON.parse(await blob.text()), { ...state, files })
  assert.deepEqual(await read(blob), { ...state, files })
  assert.deepEqual(await read(backupBlob(state, [])), { ...state, files: [] })
  assert.deepEqual(await read(new Blob([JSON.stringify({ ...state, files }, null, 1)])), { ...state, files })
  for (const cut of [40, blob.size - 20, blob.size - 2]) await assert.rejects(read(blob.slice(0, cut)), /^Error: Tệp/)
  for (const text of ['', 'null', '{"a":1}', 'PK']) await assert.rejects(read(new Blob([text])), /^Error: Tệp/)
})

test('cấu hình chung: các bước trong khoa trước khi duyệt minh chứng, nghiệm thu công việc', async () => {
  const NOW = new Date().toISOString()
  for (const [id, unitId, role, leadId] of [['to1', 'HCQT', 'teamlead'], ['to2', 'HCQT', 'teamlead'], ['pho', 'HCQT', 'member'], ['lam', 'HCQT', 'member', 'to1'], ['ngoai', 'KHTH', 'teamlead'], ['truongkhac', 'KHTH', 'manager']]) {
    assert.equal((await change(admin, add('people', id, { id, name: id, unitId, role, ...(leadId && { leadId }) }))).status, 200)
    assert.equal((await admin('PUT', `/api/accounts/${id}`, { username: id })).status, 204)
  }
  const [to1, to2, pho, lam, ngoai, other] = await Promise.all(['to1', 'to2', 'pho', 'lam', 'ngoai', 'truongkhac'].map((id) => client(id)))
  const load = async (call = admin) => (await call('GET', '/api/state')).body
  const put = async (call, collection, id, data) => (await change(call, { ...add(collection, id, data), version: (await load()).versions[`${collection}/${id}`] })).status
  const save = (patch) => put(admin, 'settings', 'config', { ...DEFAULT_CONFIG, ...patch })
  const [a, b] = [{ id: 'a', name: 'Tổ trưởng xem', roles: ['teamlead'], people: [] }, { id: 'b', name: 'Phó khoa xem', roles: [], people: ['pho'] }]

  for (const bad of [{ workSteps: null }, { workSteps: [{ ...a, roles: ['leader'] }] }, { taskSteps: [{ ...b, people: ['head-HCQT'] }] }, { taskSteps: [{ ...b, people: [] }] }, { workSteps: [a, a] }]) assert.equal(await save(bad), 400, JSON.stringify(bad))
  assert.equal(await save({ workSteps: [a, b], taskSteps: [a, b] }), 200)
  assert.equal(await put(admin, 'people', 'pho', null), 400) // đang duyệt ở một bước

  // ----- minh chứng -----
  const [code, no] = ['1.1.1', 1]
  const key = `${code}#${no}`
  const respKey = critRespKey(code, no)
  await pool.query("delete from records where collection = 'work' and id = $1", [key]) // test trước đã duyệt tiêu chí này
  assert.equal(await put(admin, 'resp', respKey, { focal: 'lam' }), 200)
  const work = async () => (await load()).state.work[key] || {}
  const turn = async (call, by, patch, name) => {
    const w = await work()
    const status = patch.status || w.status
    return put(call, 'work', key, { ...w, ...patch, history: [...(w.history || []), { at: NOW, by, status, ...(name && { name }) }] })
  }
  const submit = { status: 'review', evidence: 'Quy trình', submittedBy: 'lam', submittedAt: NOW, passed: undefined }
  const approve = { status: 'approved', approvedBy: 'head-HCQT', approvedAt: NOW }
  assert.equal(await turn(lam, 'lam', { ...submit, passed: ['a', 'b'] }), 400) // không tự ghi là đã qua bước
  assert.ok(!visibleCrits((await load()).state, { id: 'pho', unitId: 'HCQT', role: 'member' }).get(code)?.has(no))
  assert.equal(await turn(lam, 'lam', submit), 200)
  assert.equal(await turn(hcqt, 'head-HCQT', approve), 400)
  for (const [call, by] of [[to2, 'to2'], [pho, 'pho'], [lam, 'lam'], [ngoai, 'ngoai']]) assert.equal(await turn(call, by, { passed: ['a'] }, a.name), 403, by)
  assert.equal(await turn(to1, 'to1', { passed: ['a', 'b'] }), 400)
  assert.equal(await turn(to1, 'to1', { passed: ['a'], evidence: 'sửa hộ' }), 403)

  // tổ trưởng thấy việc chờ mình; tổ trưởng khác và trưởng khoa chưa thấy
  const waiting = async (call, id) => {
    const { state } = await load(call)
    const me = state.people.find((p) => p.id === id)
    return { alert: alertsFor(state, me).some((x) => /minh chứng chờ bạn duyệt trong khoa|mục tiêu chờ bạn duyệt bằng chứng/.test(x.text)), item: myWork(state, me, allWork(state)).some((w) => w.tab === 'approve' && w.key === key) }
  }
  assert.deepEqual(await waiting(to1, 'to1'), { alert: true, item: true })
  assert.deepEqual(await waiting(to2, 'to2'), { alert: false, item: false })
  assert.deepEqual(await waiting(hcqt, 'head-HCQT'), { alert: false, item: false })

  // qua bước 1, bước 2 trả lại; nộp lại đi từ đầu
  assert.equal(await turn(to1, 'to1', { passed: ['a'] }, a.name), 200)
  assert.equal(await turn(to1, 'to1', { passed: ['a', 'b'] }, b.name), 403)
  assert.equal(await turn(lam, 'lam', { evidence: 'sửa sau khi đã xem' }), 400)
  assert.equal(await turn(hcqt, 'head-HCQT', approve), 400)
  assert.equal(await turn(pho, 'pho', { status: 'returned', note: 'Thiếu' }), 200)
  assert.equal(await turn(lam, 'lam', { ...submit, passed: ['a'] }), 400)
  assert.equal(await turn(lam, 'lam', submit), 200)
  assert.equal(await turn(to1, 'to1', { passed: ['a'] }, a.name), 200)
  // phó khoa vắng: trưởng khoa duyệt thay, phải ghi rõ; Phòng QLCL, tổ trưởng không duyệt thay
  const instead = async (call, by, extra) => {
    const w = await work()
    return put(call, 'work', key, { ...w, passed: ['a', 'b'], history: [...w.history, { at: NOW, by, status: 'review', name: b.name, ...extra }] })
  }
  assert.equal(await instead(hcqt, 'head-HCQT', {}), 400)
  for (const [call, by] of [[admin, 'head-QLCL'], [to1, 'to1'], [other, 'truongkhac']]) assert.equal(await instead(call, by, { instead: true }), 403, by)
  assert.equal(await instead(pho, 'pho', { instead: true }), 400)
  assert.equal(await instead(hcqt, 'head-HCQT', { instead: true }), 200)
  assert.deepEqual(await waiting(hcqt, 'head-HCQT'), { alert: true, item: true })
  assert.equal(await turn(hcqt, 'head-HCQT', approve), 200)

  // bỏ kết quả đã chấm: về chờ trưởng khoa, không phải qua lại các bước
  assert.equal(await turn(hcqt, 'head-HCQT', { status: 'review', passed: ['a'] }), 400)
  assert.equal(await turn(hcqt, 'head-HCQT', { status: 'review' }), 200)
  assert.equal(await turn(hcqt, 'head-HCQT', approve), 200)

  // ----- công việc -----
  const task = { id: 'tv', title: 'Việc', createdBy: 'head-HCQT', assigneeId: 'lam', unitId: 'HCQT', status: 'todo', checklist: [], comments: [], history: [], report: { result: 'Đã làm' } }
  assert.equal((await change(hcqt, add('tasks', 'tv', task))).status, 200)
  const move = async (call, by, patch, extra) => {
    const t = (await load()).state.tasks.find((x) => x.id === 'tv')
    return put(call, 'tasks', 'tv', { ...t, ...patch, history: [...t.history, { at: NOW, by, status: patch.status || t.status, ...extra }] })
  }
  assert.equal(await move(hcqt, 'head-HCQT', { status: 'done' }), 400) // chưa nộp, chưa qua bước
  assert.equal(await move(lam, 'lam', { status: 'review', passed: ['a', 'b'] }), 400)
  assert.equal(await move(lam, 'lam', { status: 'review' }), 200)
  assert.equal(await move(hcqt, 'head-HCQT', { status: 'done' }), 400)
  assert.equal(await move(to2, 'to2', { passed: ['a'] }), 403)
  assert.equal(await move(to1, 'to1', { passed: ['a'], title: 'Đổi tên' }), 403)
  const { state: seen } = await load(to1)
  assert.ok(alertsFor(seen, seen.people.find((p) => p.id === 'to1')).some((x) => x.text.includes('Chờ bạn duyệt, bước "Tổ trưởng xem"')))
  assert.equal(await move(to1, 'to1', { status: 'doing', returned: { by: 'to1', text: 'Làm thêm' }, comments: [{ id: 'c1', by: 'to1', text: 'Làm thêm' }] }), 200)
  assert.equal(await move(lam, 'lam', { status: 'review' }), 200)
  assert.equal(await move(hcqt, 'head-HCQT', { passed: ['a'] }), 400)
  assert.equal(await move(hcqt, 'head-HCQT', { passed: ['a'] }, { instead: true, name: a.name }), 200)
  assert.equal(await move(pho, 'pho', { status: 'done' }), 400)
  assert.equal(await move(pho, 'pho', { passed: ['a', 'b'] }), 200)
  assert.equal(await move(pho, 'pho', { status: 'done' }), 403) // duyệt bước không phải là nghiệm thu
  assert.equal(await move(hcqt, 'head-HCQT', { status: 'done' }), 200)

  // khoa không có người phù hợp, việc tự giao, việc hỗ trợ, việc của trưởng khoa: không có bước nào; tổ trưởng giao việc thì khỏi tự xem trước
  const { state } = await load()
  const step = (patch) => taskStep(state, { ...task, status: 'review', ...patch })?.id
  assert.deepEqual([step({}), step({ passed: ['a'] }), step({ assigneeId: 'to1' }), step({ createdBy: 'to1' })], ['a', 'b', 'b', 'b'])
  assert.deepEqual([step({ createdBy: 'lam' }), step({ supportId: 's' }), step({ assigneeId: 'head-HCQT', createdBy: 'admin' }), step({ unitId: 'KHTH', assigneeId: 'ngoai' })], [undefined, undefined, undefined, undefined])
  // cấu hình lưu từ trước chưa có các mục này
  const { workSteps: _w, taskSteps: _t, ...before } = DEFAULT_CONFIG
  assert.deepEqual(configOf({ settings: { config: before } }), DEFAULT_CONFIG)

  await pool.query("delete from records where collection = 'settings' or (collection = 'work' and id = $1) or (collection = 'resp' and id = $2) or id = 'tv'", [key, respKey])
})
