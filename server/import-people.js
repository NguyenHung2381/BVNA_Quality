// Nhập danh sách người dùng xuất từ hệ thống khác (.xlsx) thành nhân sự, chưa cấp tài khoản:
//   node --env-file=.env import-people.js <tệp.xlsx>
// Chạy lại được: người đã nhập thì bỏ qua, không ghi đè vai trò, quyền đã phân.
import { readFile } from 'node:fs/promises'
import { UNIT_BY_ID, fold } from '../frontend/src/data/catalog.js'
import { readXlsx } from '../frontend/src/lib/xlsx.js'
import { contactBlock } from '../frontend/src/lib/username.js'
import { normUsername } from './auth.js'
import { pool, upsert, writeTx } from './db.js'

const key = (name) => fold(name).replace(/[^a-z0-9]+/g, ' ').trim()

// Tên khoa trong tệp khác tên trong hệ thống. '' là chưa xếp đơn vị, quản trị xếp sau ở trang Tài khoản
const ALIAS = Object.fromEntries(
  Object.entries({
    '': '',
    'Quản lý hệ thống': '',
    'Kế Hoạch Tổng Hợp': 'KHTH',
    'Tổ Chức Cán Bộ': 'TCCB',
    'Đào Tạo Chỉ Đạo Tuyến': 'DAOTAO',
    'Phòng CSHT&TTB': 'CSHT',
    'Khoa Kiểm Soát Nhiễm Khuẩn': 'KSNK',
    'Khoa Gây Mê Hồi Sức': 'GMHS',
    'Khoa X-Quang': 'XQ',
    'Khoa Hóa Sinh': 'K37',
    'Khoa Hồi Sức Tích Cực - Ngoại Khoa': 'HSTCNK',
    'Khoa Nội Dị Ứng - Hô Hấp': 'NOIHH',
    'Khoa Dị ứng - Miễn dịch lâm sàng': 'K09',
    'Khoa Phẫu Thuật TM Lồng Ngực': 'K21',
    'Khoa Nội Huyết Học Lâm Sàng': 'HHLS',
    'Khoa Nội Thận - Tiết Niệu - Lọc Máu': 'NOITHAN',
    'Khoa Nội Tiết - ĐTĐ': 'K08',
    'Khoa Nhi - Sơ sinh': 'NHI',
  }).map(([name, id]) => [key(name), id]),
)
// Khoa có trong tệp mà danh mục đang thiếu thì tạo
const NEW_UNITS = [
  UNIT_BY_ID.BGD,
  { id: 'NGOAITH2', name: 'Khoa Ngoại tổng hợp 2', type: 'Khoa lâm sàng' },
  { id: 'DITRUYEN', name: 'Khoa Di truyền và Sinh học phân tử', type: 'Khoa cận lâm sàng' },
]

const COLS = { code: 'Mã nhân viên', name: 'Họ và tên', login: 'Tên đăng nhập', email: 'Email', unit: 'Khoa/Phòng', role: 'Vai trò' }

// rows: kết quả readXlsx. Trả về { added, skipped, units: tên đơn vị vừa tạo }
export async function importPeople(rows) {
  const head = rows.findIndex((r) => r.cells.includes(COLS.login))
  if (head < 0) throw new Error(`Tệp không có cột "${COLS.login}"`)
  const at = Object.entries(COLS).map(([k, title]) => [k, rows[head].cells.indexOf(title)])
  const missing = at.filter(([, i]) => i < 0).map(([k]) => COLS[k])
  if (missing.length) throw new Error(`Tệp thiếu cột: ${missing.join(', ')}`)
  const list = rows.slice(head + 1).map(({ n, cells }) => ({ n, ...Object.fromEntries(at.map(([k, i]) => [k, (cells[i] || '').trim()])) }))

  return writeTx(async (db) => {
    const have = async (collection) => (await db.query('select id, data from records where collection = $1 order by seq', [collection])).rows
    const units = (await have('units')).map((r) => r.data)
    const ids = new Set((await have('people')).map((r) => r.id))
    const fresh = NEW_UNITS.filter((u) => !units.some((x) => x.id === u.id))
    // danh mục có vài khoa trùng tên (K14, K14.1): lấy khoa đứng trước
    const byName = new Map([...units, ...fresh].reverse().map((u) => [key(u.name), u.id]))

    const errors = []
    const seen = new Set()
    const people = list.map((x) => {
      const login = normUsername(x.login)
      const unitId = ALIAS[key(x.unit)] ?? byName.get(key(x.unit))
      if (!x.name) errors.push(`Dòng ${x.n}: thiếu họ tên`)
      if (!/^[a-z0-9._-]{3,50}$/.test(login)) errors.push(`Dòng ${x.n}: tên đăng nhập "${x.login}" không hợp lệ`)
      if (seen.has(login)) errors.push(`Dòng ${x.n}: trùng tên đăng nhập "${x.login}"`)
      if (unitId == null) errors.push(`Dòng ${x.n}: không có đơn vị "${x.unit}"`)
      if (contactBlock(x)) errors.push(`Dòng ${x.n}: ${contactBlock(x)}`)
      seen.add(login)
      // mọi người vào là Thành viên; vai trò ở hệ thống cũ chỉ ghi vào chức danh để tham khảo khi phân quyền
      return { id: `nv-${login}`, code: x.code, name: x.name, login, title: x.role === 'Thành viên' ? '' : x.role, unitId, role: 'member', phone: '', email: x.email }
    })
    if (errors.length) throw new Error(`Chưa nhập ai:\n${errors.slice(0, 30).join('\n')}`)

    const add = people.filter((p) => !ids.has(p.id))
    const used = fresh.filter((u) => add.some((p) => p.unitId === u.id))
    const records = [...used.map((data) => ({ collection: 'units', id: data.id, data })), ...add.map((data) => ({ collection: 'people', id: data.id, data }))]
    if (records.length) {
      await upsert(db, records, null)
      await db.query('insert into activity (text, link) values ($1, $2)', [`Nhập ${add.length} nhân sự từ tệp Excel, chưa cấp tài khoản`, '#/people'])
    }
    return { added: add.length, skipped: people.length - add.length, units: used.map((u) => u.name) }
  })
}

if (process.argv[1] === import.meta.filename) {
  try {
    const { added, skipped, units } = await importPeople(await readXlsx(new Blob([await readFile(process.argv[2])])))
    console.log(`Đã nhập ${added} người, bỏ qua ${skipped} người có sẵn. Đơn vị tạo mới: ${units.join(', ') || 'không'}`)
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
  await pool.end()
}
