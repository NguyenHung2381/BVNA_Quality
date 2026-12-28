import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { LISTS, MAPS, NEWEST_FIRST, dropKad, isList, recordKey, splitAssessment } from '../frontend/src/lib/records.js'
import { syncAll } from '../frontend/src/lib/taskflow.js'

// Kết nối lấy từ PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE
export const pool = new pg.Pool()
pool.on('error', (e) => console.error('PostgreSQL:', e.message))

export const migrate = async () => pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))

// shortcut: mọi lần ghi xếp hàng qua một khóa, đổi sang khóa theo bản ghi nếu nhiều người lưu cùng lúc bị chậm
export async function writeTx(fn) {
  const db = await pool.connect()
  try {
    await db.query('begin')
    await db.query('select pg_advisory_xact_lock(20261)')
    const out = await fn(db)
    await db.query('commit')
    return out
  } catch (e) {
    await db.query('rollback').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

// data = null là xóa
export function put(state, collection, id, data) {
  if (isList(collection)) {
    const list = state[collection]
    const i = list.findIndex((x) => x.id === id)
    if (i < 0 && data) list.push(data)
    else if (i >= 0 && data) list[i] = data
    else if (i >= 0) list.splice(i, 1)
    return
  }
  let map = state[collection]
  if (collection === 'assessments') {
    const [round, key] = splitAssessment(id)
    map = map[round] ||= {}
    id = key
  }
  if (data) map[id] = data
  else delete map[id]
}

// assessments: mảng "<kỳ>/<tiêu chuẩn>" cần đọc kết quả chấm, bỏ trống là đọc hết
export async function loadRecords(db, assessments) {
  const { rows } = await db.query(
    `select collection, id, data, version from records
     where $1::text[] is null or collection <> 'assessments' or split_part(id, '#', 1) = any($1)
     order by case when collection = any($2) then -seq else seq end`,
    [assessments, NEWEST_FIRST],
  )
  const state = { ...Object.fromEntries(LISTS.map((c) => [c, []])), ...Object.fromEntries(MAPS.map((c) => [c, {}])), assessments: {} }
  for (const r of rows) put(state, r.collection, r.id, r.data)
  for (const r of state.rounds) state.assessments[r.id] ||= {}
  state.milestones.sort((a, b) => String(a.due).localeCompare(String(b.due)))
  return { state: syncAll(dropKad(state)), rows: new Map(rows.map((r) => [recordKey(r), r])) }
}

export async function upsert(db, records, userId) {
  const { rows } = await db.query(
    `insert into records (collection, id, data, updated_by)
     select c, i, d::jsonb, $4 from unnest($1::text[], $2::text[], $3::text[]) with ordinality as t(c, i, d, n) order by n
     on conflict (collection, id) do update
       set data = excluded.data, version = records.version + 1, updated_by = excluded.updated_by, updated_at = now()
     returning collection, id, version`,
    [records.map((r) => r.collection), records.map((r) => r.id), records.map((r) => JSON.stringify(r.data)), userId],
  )
  return Object.fromEntries(rows.map((r) => [recordKey(r), r.version]))
}
