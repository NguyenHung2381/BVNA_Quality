// Khoa tự đánh giá: Phòng QLCL phân tiêu chí của một kỳ cho nhiều khoa, mỗi khoa có kết quả riêng cho cùng một tiêu chí.
// Tách khỏi state.assessments (kết quả chung toàn viện do đơn vị chủ trì chấm). Giao diện và máy chủ (server/policy.js) dùng chung.
// Bản ghi "<kỳ>/<đơn vị>/<tiêu chuẩn>": { items: { [số tiêu chí]: { result, note, by, at } } }; có mặt trong items nghĩa là đã được phân.
import { STANDARDS } from '../data/catalog.js'
import { canManageAll } from './perm.js'
import { blank, critsOf } from './rules.js'

export const checkKey = (round, unit, code) => `${round}/${unit}/${code}`
export const parseCheck = (id) => {
  const [i, j] = [id.indexOf('/'), id.lastIndexOf('/')]
  return { round: id.slice(0, i), unit: id.slice(i + 1, j), code: id.slice(j + 1) }
}

export const canFillCheck = (u, unit) => canManageAll(u) || (u.unitId === unit && u.role !== 'sysadmin')

// Mỗi dòng là một tiêu chí ở một khoa, theo thứ tự tiêu chuẩn; bỏ tiêu chí không áp dụng trong kỳ
export function checkRows(state, round = state.activeRoundId) {
  const byCode = {}
  for (const [id, { items }] of Object.entries(state.unitChecks || {})) {
    const k = parseCheck(id)
    if (k.round === round) (byCode[k.code] ||= []).push({ unit: k.unit, items })
  }
  return STANDARDS.filter((s) => byCode[s.code]).flatMap((s) =>
    critsOf(s, state.overrides, round).flatMap((c) => byCode[s.code].flatMap(({ unit, items }) => (items[c.no] ? [{ s, c, unit, x: items[c.no] }] : []))),
  )
}

// Số liệu theo khoa, cùng dạng với standardStats để vẽ ResultBar
export function checkStats(rows) {
  const out = {}
  for (const { unit, x } of rows) {
    const n = (out[unit] ||= blank())
    n.total++
    n[x.result || 'chua']++
  }
  return out
}
