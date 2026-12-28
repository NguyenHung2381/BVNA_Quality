// Bộ tiêu chí: tiêu chí nào áp dụng trong từng kỳ, tiêu chí bệnh viện sửa nội dung hoặc bổ sung. Không import React để test ở máy chủ dùng được.
import { STANDARDS, STD_BY_CODE, fold } from '../data/catalog.js'
import { isLocked } from './perm.js'
import { allCrits, critOf, critsOf, scopeOf } from './rules.js'

// Phạm vi áp dụng ghi cho kỳ đang chọn; ở đợt phân loại thì ghi luôn cho các kỳ chưa chốt
export const scopeRounds = (d) =>
  d.rounds.find((r) => r.id === d.activeRoundId)?.kind === 'assign' ? d.rounds.filter((r) => r.status !== 'closed').map((r) => r.id) : [d.activeRoundId]

// Bật, tắt từng tiêu chí, ghi thẳng vào d. picks: { mã tiêu chuẩn: [số tiêu chí] }; hồ sơ đã gửi thẩm định thì bỏ qua.
// Tắt hết thì cả tiêu chuẩn không áp dụng; bật lại một phần thì phần còn lại vẫn tắt, giữ căn cứ cũ.
export function applyCrits(d, picks, on, basis, at = new Date().toISOString()) {
  const decision = { basis, by: d.currentUserId, at }
  for (const [code, nos] of Object.entries(picks)) {
    for (const round of scopeRounds(d).filter((r) => !isLocked(d, code, r))) {
      const all = allCrits(STD_BY_CODE[code], d.overrides, round)
      const was = critsOf(STD_BY_CODE[code], d.overrides, round)
      const now = all.filter((c) => (nos.includes(c.no) && !isLocked(d, code, round, c.no) ? on : was.includes(c)))
      if (now.length === was.length) continue
      const o = (d.overrides[code] ||= {})
      const old = scopeOf(o, round)
      const rest = was.length ? decision : { ...decision, basis: old.basis || basis }
      if (!now.length || !was.length) o.scopes = { ...o.scopes, [round]: { ...old, applicable: now.length > 0, ...decision } }
      const off = now.length ? all.filter((c) => !now.includes(c)) : []
      o.off = { ...o.off, [round]: Object.fromEntries(off.map((c) => [c.no, o.off?.[round]?.[c.no] || rest])) }
    }
  }
}

// Số của tiêu chí bổ sung tiếp theo: nối sau tiêu chí cuối của tiêu chuẩn
export const nextNo = (overrides, code) => allCrits(STD_BY_CODE[code], overrides).at(-1).no + 1
// Kỳ đã chốt, hồ sơ đã gửi thẩm định thì không thêm tiêu chí mới vào, để số liệu cũ không đổi
export const frozenRounds = (d, code) => d.rounds.filter((r) => r.status === 'closed' || isLocked(d, code, r.id)).map((r) => r.id)

// Bổ sung tiêu chí (no trống) hoặc sửa nội dung, ghi thẳng vào d. was: nội dung lúc mở biểu mẫu; sửa về đúng nguyên văn thì bỏ bản sửa.
export function writeCrit(d, code, no, { text, basis, level, was }, at = new Date().toISOString()) {
  if (no && critOf(d.overrides, code, no).text !== was) throw new Error('nội dung tiêu chí này vừa được người khác sửa')
  const o = (d.overrides[code] ||= {})
  const edit = { text, basis, by: d.currentUserId, at }
  const crits = { ...o.crits }
  if (!no) crits[nextNo(d.overrides, code)] = { ...edit, level, skip: frozenRounds(d, code) }
  else if (STD_BY_CODE[code].criteria.find((c) => c.no === no)?.text === text) delete crits[no]
  else crits[no] = { ...crits[no], ...edit }
  o.crits = crits
}

// ---------- Nhập, xuất Excel ----------
// Bộ tiêu chí của kỳ đang chọn, để sửa trong Excel rồi nhập lại
export const critSheet = (d) => ({
  sheet: 'Bộ tiêu chí',
  top: [
    `Bộ tiêu chí, kỳ "${d.rounds.find((r) => r.id === d.activeRoundId).name}"`,
    'Sửa cột Nội dung tiêu chí hoặc Trạng thái, ghi lý do vào cột Căn cứ thay đổi. Bổ sung tiêu chí: thêm dòng, cột Mã chỉ ghi mã tiêu chuẩn (ví dụ 1.1.2), ghi nội dung và mức.',
  ],
  header: ['Mã', 'Tiêu chuẩn', 'Nội dung tiêu chí', 'Mức', 'Trạng thái', 'Căn cứ thay đổi'],
  widths: [11, 36, 80, 7, 16, 40],
  choices: { 4: ['Áp dụng', 'Không áp dụng'] },
  rows: STANDARDS.flatMap((s) => {
    const applied = critsOf(s, d.overrides, d.activeRoundId)
    return allCrits(s, d.overrides, d.activeRoundId).map((c) => [`${s.code}.${c.no}`, s.title, c.text, c.level, applied.includes(c) ? 'Áp dụng' : 'Không áp dụng', ''])
  }),
})

const COLS = { ma: /^ma\b/, text: /^noi dung/, level: /^muc\b/, status: /^trang thai/, basis: /^can cu/ }
const tidy = (v) => String(v ?? '').normalize('NFC').trim()
const flat = (v) => tidy(v).replace(/\s+/g, ' ')

// Đối chiếu tệp Excel với bộ tiêu chí của kỳ đang chọn. rows: [{ n: số dòng, cells }] từ readXlsx.
// list: các thay đổi { n, code, no, basis }, kèm text khi sửa (was) hoặc bổ sung (added, level), on khi bật, tắt. errors: các dòng sai.
// Ô để trống thì không đổi; tiêu chí không có trong tệp giữ nguyên.
export function planImport(d, rows) {
  const round = d.activeRoundId
  const list = []
  const errors = []
  const heads = rows.map(({ cells }) => cells.map((x) => fold(flat(x))))
  const start = heads.findIndex((h) => h.some((x) => COLS.ma.test(x)) && h.some((x) => COLS.text.test(x) || COLS.status.test(x)))
  if (start < 0) return { list, errors: ['Không thấy dòng tiêu đề có cột Mã và cột Nội dung tiêu chí hoặc Trạng thái.'] }
  const col = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, heads[start].findIndex((x) => re.test(x))]))
  const seen = new Map() // tiêu chí → dòng đã ghi
  const next = {} // số của tiêu chí bổ sung tiếp theo, theo tiêu chuẩn
  for (const { n, cells } of rows.slice(start + 1)) {
    const [ma, text, level, status, basis] = ['ma', 'text', 'level', 'status', 'basis'].map((k) => tidy(cells[col[k]]))
    if (!ma && !text && !status) continue
    const fail = (why) => errors.push(`Dòng ${n}: ${why}`)
    const [, code, num] = ma.match(/^(\d+\.\d+\.\d+)(?:\.(\d+))?$/) || []
    const std = STD_BY_CODE[code]
    if (!std) {
      fail(ma ? `mã "${ma}" không có trong bộ tiêu chí` : 'thiếu mã')
      continue
    }
    next[code] ??= nextNo(d.overrides, code)
    // nhập lại tệp có dòng bổ sung cũ thì nhận ra theo nội dung, không bổ sung thêm lần nữa
    const c = allCrits(std, d.overrides, round).find((x) => (num ? x.no === Number(num) : flat(x.text) === flat(text)))
    if (!c && num && Number(num) !== next[code]) {
      fail(`không có tiêu chí ${ma} trong kỳ này. Muốn bổ sung thì cột Mã chỉ ghi mã tiêu chuẩn ${code}`)
      continue
    }
    const same = `${code} ${c ? c.no : flat(text)}`
    if (seen.has(same)) {
      fail(`trùng với dòng ${seen.get(same)}`)
      continue
    }
    seen.set(same, n)

    const st = fold(flat(status))
    if (st && st !== 'ap dung' && st !== 'khong ap dung') fail(`trạng thái "${status}" không hợp lệ, chỉ ghi Áp dụng hoặc Không áp dụng`)
    const lv = Number(fold(level).match(/^(?:muc ?|m)?([123])$/)?.[1])
    if (c && level && lv !== c.level) fail(`không đổi được mức của tiêu chí ${code}.${c.no} (đang là Mức ${c.level})`)
    if (!c && !text) fail('tiêu chí bổ sung thiếu nội dung')
    if (!c && !lv) fail('tiêu chí bổ sung phải ghi Mức 1, 2 hoặc 3')

    const edited = !c || (text && flat(text) !== flat(c.text))
    const applied = c ? critsOf(std, d.overrides, round).includes(c) : scopeOf(d.overrides[code], round).applicable
    const flip = st && (st === 'ap dung') !== applied
    if ((!c || flip) && isLocked(d, code, round, c?.no)) fail(`hồ sơ ${code} đã gửi thẩm định nên giữ nguyên bộ tiêu chí của kỳ này`)
    if (edited || flip) list.push({ n, code, no: c ? c.no : next[code]++, basis, ...(edited && { text, ...(c ? { was: c.text } : { added: true, level: lv }) }), ...(flip && { on: !applied }) })
  }
  return { list, errors }
}

export const importSummary = (list) =>
  [
    [list.filter((x) => x.on === false).length, 'không áp dụng'],
    [list.filter((x) => x.on).length, 'áp dụng lại'],
    [list.filter((x) => x.was != null).length, 'sửa nội dung'],
    [list.filter((x) => x.added).length, 'bổ sung'],
  ].flatMap(([n, label]) => (n ? [`${n} ${label}`] : [])).join(', ')

// Ghi các thay đổi của planImport thẳng vào d. basis: căn cứ chung cho dòng không ghi riêng
export function applyImport(d, list, basis, at = new Date().toISOString()) {
  const done = list.map((x) => {
    const row = { ...x, no: x.added ? nextNo(d.overrides, x.code) : x.no, basis: x.basis || basis }
    if (x.text) writeCrit(d, x.code, x.added ? null : x.no, row, at)
    return row
  })
  // bật trước, tắt sau, để tiêu chuẩn đổi hết tiêu chí không bị coi là tắt cả tiêu chuẩn giữa chừng
  for (const on of [true, false]) for (const x of done) if (x.on === on) applyCrits(d, { [x.code]: [x.no] }, on, x.basis, at)
}
