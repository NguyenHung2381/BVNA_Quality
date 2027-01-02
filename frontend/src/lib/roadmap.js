// Tiến độ từng mốc của Kế hoạch. Mốc đánh giá tính theo kỳ gắn với mốc, chưa gắn thì theo kỳ đang chọn; mốc tự thêm chỉ có trong kết quả khi đã lập đợt cho mốc
import { DEFAULT_MILESTONES, PHASES, STANDARDS, critKey, phaseDue, phaseOf } from '../data/catalog.js'
import { officialStats } from './dossier.js'
import { latestMetrics, metricOk } from './metrics.js'
import { assignmentOf } from './perm.js'
import { allCriteriaResp, resolveResp, respProgress } from './resp.js'
import { QUALITY, critsOf, passOf, standardStats, todayISO } from './rules.js'

// Buổi tập huấn ngày sau hôm nay mới là dự kiến, chưa tính ai đã dự
export const isHeld = (s) => !(s.date > todayISO())

// Kỳ tạo sẵn từ trước chưa ghi mốc: 'r-nen' là kỳ tự đánh giá nền
export const milestoneOf = (r) => r.milestone ?? (r.id === 'r-nen' ? 'm3' : '')
export const roundOf = (state, id) => state.rounds.findLast((r) => r.kind !== 'assign' && milestoneOf(r) === id)

// Mốc bệnh viện tự thêm, ngoài các mốc của Kế hoạch
export const isOwnMilestone = (id) => !DEFAULT_MILESTONES.some((m) => m.id === id)
export const ownRoundOf = (state, id) => (id && isOwnMilestone(id) ? state.rounds.findLast((r) => milestoneOf(r) === id) : undefined)

// Tập huấn: người trực tiếp triển khai ở các đơn vị, không gồm Ban Giám đốc và quản trị hệ thống
const TRAINEES = ['admin', 'manager', 'teamlead', 'member']
export const trainees = (state) => state.people.filter((p) => TRAINEES.includes(p.role))

// Văn bản còn thiếu của kỳ đang chọn: tiêu chí Mức 1 Không đạt, trừ tiêu chí chấm bằng lấy mẫu hoặc quan sát.
// status: none | draft | review | issued (văn bản tiến xa nhất gắn với tiêu chí)
export function missingDocs(state) {
  const assess = state.assessments[state.activeRoundId] || {}
  const out = []
  for (const s of STANDARDS) {
    const { applicable, priority } = assignmentOf(state, s.code)
    if (!applicable) continue
    for (const c of critsOf(s, state.overrides, state.activeRoundId)) {
      const key = critKey(s.code, c.no)
      const a = assess[key]
      if (c.level !== 1 || a?.result !== 'khongdat' || (a.method && a.method !== 'vanban')) continue
      const docs = state.documents.filter((d) => d.status !== 'expired' && (d.criteria?.includes(key) || a.docIds?.includes(d.id)))
      const has = (st) => docs.some((d) => d.status === st && (st !== 'issued' || (d.number && d.issuedAt)))
      const phase = phaseOf(1, priority)
      out.push({ key, s, c, a, lead: resolveResp(state, s.code, c.level, c.no).lead, priority, phase, due: phaseDue(state, phase), docs, status: ['issued', 'review'].find(has) || (docs.length ? 'draft' : 'none') })
    }
  }
  return out
}

export function milestoneStats(state) {
  const roundId = (id) => roundOf(state, id)?.id || state.activeRoundId
  const stdsIn = (round) => STANDARDS.filter((s) => assignmentOf(state, s.code, round).applicable)
  const critsIn = (round) => {
    const prio = Object.fromEntries(stdsIn(round).map((s) => [s.code, assignmentOf(state, s.code, round).priority]))
    const assess = state.assessments[round] || {}
    return allCriteriaResp(state, round).map((c) => ({ level: c.level, lead: c.lead, phase: phaseOf(c.level, prio[c.code]), key: critKey(c.code, c.no), a: assess[critKey(c.code, c.no)] }))
  }

  // units: số mục từng đơn vị phải làm, nhiều nhất trước
  const tally = (list, ok) => {
    const units = {}
    for (const c of list) {
      const u = (units[c.lead || ''] ||= { id: c.lead, done: 0, total: 0 })
      u.total++
      if (ok(c)) u.done++
    }
    return { done: list.filter(ok).length, total: list.length, units: Object.values(units).sort((a, b) => b.total - a.total) }
  }
  const reach = (id, rank) => {
    const round = roundId(id)
    const ranks = stdsIn(round).map((s) => standardStats(s, state.assessments[round], state.overrides, round, passOf(state.rounds.find((r) => r.id === round))).quality).filter((q) => q !== 'kad').map((q) => QUALITY[q].rank)
    return { round, done: ranks.filter((r) => r >= rank).length, total: ranks.length, to: '/standards', action: 'Mở tự đánh giá', more: [{ to: '/reports', action: 'Báo cáo xếp mức' }] }
  }

  const assigned = (round) => {
    const { total, left } = respProgress(state, round)
    return { round, done: total - left.length, total, text: 'tiêu chuẩn đủ phân công', to: '/assign?gap=todo', action: 'Phân công' }
  }
  const assessed = (round) => {
    const target = state.rounds.find((r) => r.id === round)?.target || 3
    return { round, ...tally(critsIn(round).filter((c) => c.level <= target), (c) => !!c.a?.result), text: 'tiêu chí đã tự đánh giá', to: '/standards?result=chua', action: 'Tiêu chí chưa đánh giá' }
  }

  const base = roundId('m3')
  const first = critsIn(base)
  const official = officialStats(state, STANDARDS, base)
  const failed = first.filter((c) => c.a?.result === 'khongdat').length
  const assign = state.rounds.find((r) => r.kind === 'assign')?.id || state.activeRoundId
  const trained = new Set(state.milestones.find((m) => m.id === 'm2')?.sessions?.filter(isHeld).flatMap((s) => s.people))

  const out = {
    m1: assigned(assign),
    m2: { ...tally(trainees(state).map((p) => ({ id: p.id, lead: p.unitId })), (p) => trained.has(p.id)), text: 'người đã tập huấn' },
    m3: assessed(base),
    m4: {
      round: base, done: official.approved, total: official.total, text: 'hồ sơ đã phê duyệt', to: '/review', action: 'Thẩm định hồ sơ',
      more: [{ to: '/standards?result=khongdat', action: `Khoảng trống: ${failed} tiêu chí Không đạt` }, { to: '/reports', action: 'Báo cáo Ban Chỉ đạo' }],
    },
    m7: { ...reach('m7', 1), text: 'tiêu chuẩn đạt Mức Chất lượng Tiêu chuẩn' },
    m9: { ...reach('m9', 2), text: 'tiêu chuẩn đạt Mức Chất lượng Nâng cao' },
  }
  for (const { id } of state.milestones) {
    const r = ownRoundOf(state, id)
    if (r) out[id] = r.kind === 'assign' ? assigned(r.id) : assessed(r.id)
  }
  // Giữa hai kỳ không chấm điểm được nên tiêu chí chưa chấm mà khoa đã duyệt cũng tính là xong
  const now = critsIn(state.activeRoundId)
  for (const [phase, p] of Object.entries(PHASES)) {
    const list = now.filter((c) => c.phase === Number(phase))
    out[p.milestone] = { ...tally(list, (c) => (c.a?.result ? c.a.result === 'dat' : ['approved', 'verified'].includes(state.work?.[c.key]?.status))), phase, text: 'tiêu chí Đạt hoặc khoa đã duyệt', to: `/standards?phase=${phase}`, action: 'Xem tiêu chí' }
  }
  const docs = missingDocs(state)
  for (const [id, phase] of [['m5', 1], ['m6', 2]]) {
    const list = docs.filter((d) => d.phase === phase)
    out[id].more = [{ to: `/documents?tab=missing&phase=${phase}`, action: `Văn bản còn thiếu: đã ban hành ${list.filter((d) => d.status === 'issued').length}/${list.length}` }]
  }
  const metrics = latestMetrics(state.metrics).filter((m) => metricOk(m) != null)
  const capa = state.tasks.filter((t) => t.capa)
  out.m8.more = [
    { to: '/metrics', action: `Chỉ số đạt mục tiêu: ${metrics.filter(metricOk).length}/${metrics.length}` },
    { to: '/capa', action: `Cải tiến có hiệu quả: ${capa.filter((t) => t.status === 'done' && t.capa.effects?.at(-1)?.ok).length}/${capa.length}` },
  ]
  return out
}
