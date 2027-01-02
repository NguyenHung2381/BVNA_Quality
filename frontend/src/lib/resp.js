// Phân công 3 cấp có kế thừa: Tiêu chuẩn → Mức → Tiêu chí
// - Khoa chủ trì: cấp dưới ghi đè cấp trên (tiêu chí > mức > tiêu chuẩn)
// - Đầu mối: kế thừa từ cấp trên chỉ khi cấp này không đổi khoa chủ trì
//   Không cấp nào chỉ định thì đầu mối trực tiếp của khoa chủ trì (networkOf) phụ trách
// - Khoa hỗ trợ: cộng dồn từ các cấp, bỏ khoa đang chủ trì
// - Gửi, xác nhận (nhận / trả lại): gắn với cấp nơi khoa chủ trì được ghi. Khoa trả lại riêng một tiêu chí thì ack ghi ở chính tiêu chí đó,
//   kèm lead là khoa lúc ghi: đổi khoa chủ trì ở cấp trên thì ack này hết hiệu lực
// - Khoa hỗ trợ nhận / từ chối: supportAck { [mã khoa]: { status: 'accepted' | 'rejected', note, by, at } }, ghi ở cấp nơi khoa đó được thêm, không ảnh hưởng khoa chủ trì
// - Yêu cầu của QLCL (note: việc cần làm, proof: minh chứng cần có, due: hạn): từng mục lấy ở cấp gần tiêu chí nhất. Hạn cả tiêu chuẩn ghi ở overrides[mã].due
import { DEFAULT_ASSIGN, SCOPE_CODES, STANDARDS, STD_BY_CODE } from '../data/catalog.js'
import { configOf } from './config.js'
import { addWorkdays, critOf, critsOf, scopeOf } from './rules.js'

export const levelKey = (code, level) => `${code}@${level}`
export const critRespKey = (code, no) => `${code}#${no}`

export function parseKey(key) {
  if (key.includes('#')) {
    const [code, no] = key.split('#')
    return { scope: 'crit', code, no: Number(no) }
  }
  if (key.includes('@')) {
    const [code, level] = key.split('@')
    return { scope: 'level', code, level: Number(level) }
  }
  return { scope: 'std', code: key }
}


export const ACK = {
  none: { label: 'Chờ nhận', cls: 's-review' },
  accepted: { label: 'Đã nhận', cls: 's-done' },
  transfer: { label: 'Khoa trả lại', cls: 's-overdue' },
  kept: { label: 'QLCL giữ nguyên, chờ nhận', cls: 's-overdue' },
}

// Khoa có vài ngày làm việc (config.days.ack) để nhận hoặc trả lại, tính từ lúc QLCL gửi (hoặc giữ nguyên). s: { ack, sent, ackDays }
export const isUnsent = (s) => !s.ack && !s.sent
export const needsAck = (s) => s.ack?.status === 'kept' || (!s.ack && !!s.sent)
export const ackDue = (s) => (needsAck(s) ? addWorkdays((s.ack || s.sent).at, s.ackDays) : null)
// Cấu hình không bắt khoa bấm nhận thì QLCL gửi (hoặc giữ nguyên) là coi như khoa đã nhận; khoa vẫn trả lại được
function ackOf(state, r) {
  const waiting = r?.ack?.status === 'kept' ? r.ack : !r?.ack && r?.sent
  return waiting && !configOf(state).ack ? { ...waiting, status: 'accepted' } : r?.ack || null
}

// Bản ghi đã gộp của 1 tiêu chuẩn (lead/coop/leader lấy từ Phụ lục 1 + chỉnh sửa)
function stdBase(state, code) {
  const a = { ...DEFAULT_ASSIGN[code], ...(state.overrides?.[code] || {}) }
  const r = state.resp?.[code] || {}
  return { lead: a.lead || null, support: a.coop || [], focal: r.focal || null, ack: ackOf(state, r), sent: r.sent || null }
}

// Lãnh đạo chỉ đạo ghi theo tiêu chuẩn; người đã xóa hoặc thôi làm lãnh đạo thì coi như chưa có
export const leadersOf = (state) => (state.people || []).filter((p) => p.role === 'leader')
export function leaderOf(state, code) {
  const id = code && { ...DEFAULT_ASSIGN[code], ...state.overrides?.[code] }.leader
  return leadersOf(state).some((p) => p.id === id) ? id : null
}

// Người thuộc Mạng lưới QLCL của đơn vị (unit.network: các mã nhân sự), đứng đầu là đầu mối trực tiếp. Bỏ qua người đã xóa hoặc chuyển đơn vị.
export const networkOf = (state, unitId) =>
  (state.units?.find((u) => u.id === unitId)?.network || []).map((id) => state.people.find((p) => p.id === id)).filter((p) => p?.unitId === unitId)

// Phân công thực tế của 1 phạm vi. level/no tùy chọn.
export function resolveResp(state, code, level, no) {
  const R = state.resp || {}
  const s = stdBase(state, code)
  let out = { lead: s.lead, leadKey: code, focal: s.focal, focalKey: s.focal ? code : null, support: [...s.support], supportKey: Object.fromEntries(s.support.map((u) => [u, code])), leadFrom: 'std', req: { note: R[code]?.note, proof: R[code]?.proof } }
  const apply = (key, scope) => {
    const r = R[key]
    if (!r) return
    if (r.lead && r.lead !== out.lead) {
      out = { ...out, lead: r.lead, leadKey: key, leadFrom: scope, focal: null, focalKey: null }
    } else if (r.lead) {
      out = { ...out, leadKey: key, leadFrom: scope }
    }
    if (r.focal) out = { ...out, focal: r.focal, focalKey: key }
    if (r.support?.length) out = { ...out, support: [...out.support, ...r.support], supportKey: { ...Object.fromEntries(r.support.map((u) => [u, key])), ...out.supportKey } }
    out = { ...out, req: { note: r.note || out.req.note, proof: r.proof || out.req.proof, due: r.due || out.req.due } }
  }
  if (level) apply(levelKey(code, level), 'level')
  if (no != null) apply(critRespKey(code, no), 'crit')
  // Đầu mối phải là người của khoa đang chủ trì
  if (out.focal) {
    const p = state.people?.find((x) => x.id === out.focal)
    if (!p || p.unitId !== out.lead) out = { ...out, focal: null, focalKey: null }
  }
  if (!out.focal) out = { ...out, focal: networkOf(state, out.lead)[0]?.id || null }
  out.support = [...new Set(out.support)].filter((u) => u && u !== out.lead)
  const own = no != null && R[critRespKey(code, no)]
  out.ackKey = own?.ack && !own.lead && own.ack.lead === out.lead ? critRespKey(code, no) : out.leadKey
  out.ack = ackOf(state, R[out.ackKey])
  out.ackDays = configOf(state).days.ack
  out.sent = R[out.leadKey]?.sent || null
  out.ackStatus = out.ack?.status || 'none'
  return out
}

// Phân công của 1 tiêu chí khi chỉ biết số thứ tự
export const respOf = (state, code, no) => resolveResp(state, code, critOf(state.overrides, code, no).level, no)
// Phân công của phạm vi ghi bằng khóa
export const respAt = (state, key) => {
  const p = parseKey(key)
  return resolveResp(state, p.code, p.level ?? (p.no && critOf(state.overrides, p.code, p.no)?.level), p.no)
}

// Gọi trước khi đổi khoa chủ trì của phạm vi key: mức, tiêu chí bên trong đang theo khoa cũ thì bỏ gửi, xác nhận, đầu mối riêng;
// phần đã tách cho khoa khác giữ nguyên. Sửa thẳng vào state
export function resetInside(state, key) {
  const p = parseKey(key)
  const { leadKey } = respAt(state, key)
  for (const [k, r] of Object.entries(state.resp || {})) {
    const c = parseKey(k)
    const inside = k !== key && c.code === p.code && (p.scope === 'std' || (p.scope === 'level' && c.scope === 'crit' && critOf(state.overrides, c.code, c.no)?.level === p.level))
    if (!inside || respAt(state, k).leadKey !== leadKey) continue
    for (const f of ['ack', 'sent', 'focal']) delete r[f]
    if (!Object.keys(r).length) delete state.resp[k]
  }
}

// Đơn vị phối hợp của các tiêu chí nos, hoặc của cả tiêu chuẩn khi nos rỗng
export function coopUnits(state, code, nos = []) {
  // Phụ lục 1 ghi "các khoa LS", "các khoa/phòng"… bằng chữ nên suy ra theo loại đơn vị
  const note = { ...DEFAULT_ASSIGN[code], ...state.overrides?.[code] }.coopNote || ''
  const types = !note ? [] : note.includes('LS') ? ['Khoa lâm sàng'] : note.includes('phòng') ? ['Khoa', 'Phòng'] : ['Khoa']
  const scopes = nos.length ? nos.map((no) => respOf(state, code, no)) : [resolveResp(state, code)]
  return state.units.filter((u) => scopes.some((r) => r.support.includes(u.id) || (u.id !== r.lead && types.some((x) => u.type?.startsWith(x))))).map((u) => u.id)
}

// Mọi tiêu chí áp dụng trong kỳ, đã phân giải — dùng cho Ma trận và Không gian khoa
export function allCriteriaResp(state, round = state.activeRoundId) {
  const list = []
  for (const s of STANDARDS) {
    for (const c of critsOf(s, state.overrides, round)) {
      list.push({ code: s.code, std: s, level: c.level, no: c.no, text: c.text, section: c.section, ...resolveResp(state, s.code, c.level, c.no) })
    }
  }
  return list
}

// Phạm vi p (từ parseKey) còn tiêu chí áp dụng trong kỳ
const applies = (state, round, p) => critsOf(STD_BY_CODE[p.code], state.overrides, round).some((c) => (p.scope === 'crit' ? c.no === p.no : p.scope === 'std' || c.level === p.level))

// Các phạm vi có ghi khoa chủ trì tường minh (cần khoa đó xác nhận) và các tiêu chí khoa trả lại riêng; tiêu chuẩn, tiêu chí không áp dụng trong kỳ thì khỏi xác nhận
export function leadScopes(state, round = state.activeRoundId) {
  const out = []
  const ackDays = configOf(state).days.ack
  for (const s of STANDARDS) {
    if (!applies(state, round, parseKey(s.code))) continue
    const b = stdBase(state, s.code)
    if (b.lead) out.push({ key: s.code, scope: 'std', code: s.code, lead: b.lead, ack: b.ack, sent: b.sent, ackDays })
  }
  for (const [key, r] of Object.entries(state.resp || {})) {
    if (!key.match(/[@#]/)) continue
    const p = parseKey(key)
    if (!r.lead && (!['transfer', 'kept'].includes(r.ack?.status) || respAt(state, key).ackKey !== key)) continue
    if (!applies(state, round, p)) continue
    out.push({ key, ...p, lead: r.lead || r.ack.lead, ack: ackOf(state, r), sent: r.sent || null, ackDays })
  }
  return out
}

export const SUPPORT_ACK = {
  none: { label: 'Chờ nhận', cls: 's-review' },
  accepted: { label: 'Đã nhận', cls: 's-done' },
  rejected: { label: 'Đã từ chối', cls: 's-overdue' },
}
// r: từ resolveResp / respAt
export const supportAckOf = (state, r, unit) => state.resp?.[r.supportKey[unit]]?.supportAck?.[unit] || null

// Phạm vi đã gửi mà khoa được phân công hỗ trợ: mỗi khoa một dòng ở cấp nơi khoa được thêm
export function supportScopes(state, round = state.activeRoundId) {
  const own = Object.keys(state.resp || {}).filter((k) => /[@#]/.test(k) && state.resp[k].support?.length)
  return [...STANDARDS.map((s) => s.code), ...own].flatMap((key) => {
    const p = parseKey(key)
    if (!applies(state, round, p)) return []
    const r = respAt(state, key)
    if (isUnsent(r)) return []
    return r.support.filter((u) => r.supportKey[u] === key).map((unit) => ({ key, ...p, unit, lead: r.lead, ack: supportAckOf(state, r, unit) }))
  })
}

// Các mục còn thiếu của thẻ Phân công một tiêu chuẩn. Khoa hỗ trợ là tùy chọn; thời hạn luôn có theo Lộ trình.
export const RESP_MISSING = { scope: 'phạm vi áp dụng', lead: 'đơn vị chủ trì', leader: 'lãnh đạo chỉ đạo', sent: 'gửi phân công cho khoa', transfer: 'xử lý phần khoa trả lại', ack: 'khoa xác nhận', focal: 'đầu mối' }
const BY_LEAD = ['ack', 'focal'] // trưởng khoa chủ trì làm; các mục khác do Phòng QLCL

// Tiến độ đợt phân loại: left là các tiêu chuẩn chưa đủ phân công [{ code, lead, missing }]; tiêu chuẩn không áp dụng coi như xong
export function respProgress(state, round) {
  const scopes = {}
  for (const s of leadScopes(state, round)) (scopes[s.code] ||= []).push(s)
  const left = []
  for (const std of STANDARDS) {
    const { code } = std
    const decision = scopeOf(state.overrides?.[code], round)
    if (!decision.applicable) continue
    const a = { ...DEFAULT_ASSIGN[code], ...(state.overrides?.[code] || {}) }
    const own = scopes[code] || []
    const miss = {
      scope: SCOPE_CODES.includes(code) && !decision.basis,
      lead: !a.lead,
      leader: !leaderOf(state, code),
      sent: own.some(isUnsent),
      transfer: own.some((s) => s.ack?.status === 'transfer'),
      ack: own.some(needsAck),
      focal: !!a.lead && critsOf(std, state.overrides, round).some((c) => !resolveResp(state, code, c.level, c.no).focal),
    }
    const missing = Object.keys(miss).filter((k) => miss[k])
    if (missing.length) left.push({ code, lead: a.lead || null, missing })
  }
  return { total: STANDARDS.length, left }
}

// Chia việc còn lại theo nơi phải làm: { mã đơn vị: [mã tiêu chuẩn] }
export function respTodo(left) {
  const out = {}
  for (const { code, lead, missing } of left) {
    if (missing.some((k) => BY_LEAD.includes(k))) (out[lead || 'QLCL'] ||= new Set()).add(code)
    if (missing.some((k) => !BY_LEAD.includes(k))) (out.QLCL ||= new Set()).add(code)
  }
  return Object.fromEntries(Object.entries(out).map(([u, codes]) => [u, [...codes]]))
}

export function scopeLabel(key) {
  const p = parseKey(key)
  if (p.scope === 'std') return `Tiêu chuẩn ${p.code}`
  if (p.scope === 'level') return `${p.code} · Mức ${p.level}`
  return `${p.code} · tiêu chí ${p.no}`
}
