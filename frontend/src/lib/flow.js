// Quy trình xét duyệt tự thiết kế của từng kỳ, vẽ thành sơ đồ thẻ: mỗi bước một thẻ ghi người làm, bước nối bước bằng mũi tên.
// Lưu ở round.flow = { actors, steps, links }; kỳ không có flow thì hồ sơ đi theo các bước mặc định trong lib/dossier.js.
// Giao diện và máy chủ (server/policy.js) dùng chung nên không import React ở đây.
import { assignmentOf } from './perm.js'
import { lineOk } from './flowline.js'
import { leaderOf } from './resp.js'
import { HEAD_ROLES } from './taskflow.js'

// Hai bước luôn có: START là khoa chủ trì tự đánh giá rồi gửi (kết quả chấm chỉ mở khóa ở đây), END là hồ sơ đã phê duyệt
export const START = 'start'
export const END = 'end'

// actor.who; 'head' kèm unit, 'people' kèm people (danh sách mã nhân sự)
export const WHO = {
  lead: 'Trưởng đơn vị chủ trì tiêu chuẩn',
  chief: 'Lãnh đạo chỉ đạo tiêu chuẩn',
  admin: 'Phòng QLCL',
  leader: 'Ban Giám đốc',
  head: 'Trưởng một khoa, phòng',
  people: 'Người chọn đích danh',
}

export const blankFlow = () => ({
  actors: [{ id: 'khoa', name: 'Khoa chủ trì', who: 'lead' }],
  steps: [
    { id: START, name: 'Tự đánh giá, gửi hồ sơ', x: 300, y: 80, actors: ['khoa'] },
    { id: END, name: 'Hoàn tất', x: 300, y: 400, actors: [] },
  ],
  links: [],
})
// Mẫu: ba bước giống quy trình mặc định, sửa tiếp được
export const sampleFlow = () => ({
  actors: [
    { id: 'khoa', name: 'Khoa chủ trì', who: 'lead' },
    { id: 'qlcl', name: 'Phòng QLCL', who: 'admin' },
    { id: 'bgd', name: 'Ban Giám đốc', who: 'leader' },
  ],
  steps: [
    { id: START, name: 'Tự đánh giá, gửi hồ sơ', x: 300, y: 80, actors: ['khoa'] },
    { id: 'thamdinh', name: 'Thẩm định', x: 300, y: 240, actors: ['qlcl'], days: 7 },
    { id: 'pheduyet', name: 'Phê duyệt', x: 300, y: 400, actors: ['bgd'], days: 3 },
    { id: END, name: 'Hoàn tất', x: 300, y: 560, actors: [] },
  ],
  links: [
    { id: 'gui', from: START, to: 'thamdinh', label: 'Gửi hồ sơ' },
    { id: 'trinh', from: 'thamdinh', to: 'pheduyet', label: 'Trình duyệt' },
    { id: 'tra1', from: 'thamdinh', to: START, label: 'Trả bổ sung' },
    { id: 'duyet', from: 'pheduyet', to: END, label: 'Phê duyệt', note: true },
    { id: 'tra2', from: 'pheduyet', to: 'thamdinh', label: 'Thẩm định lại', note: true },
  ],
})
// Mẫu đầy đủ: thêm nhánh khắc phục bên phải. Khắc phục xong thì trình duyệt luôn hoặc mở khóa cho khoa chấm lại
export const fixFlow = () => ({
  actors: sampleFlow().actors,
  steps: [
    { id: START, name: 'Tự đánh giá, gửi hồ sơ', x: 300, y: 80, actors: ['khoa'] },
    { id: 'thamdinh', name: 'Thẩm định', x: 300, y: 240, actors: ['qlcl'], days: 7, guide: 'Đối chiếu kết quả với minh chứng của từng tiêu chí. Thiếu minh chứng thì trả bổ sung. Có tiêu chí Không đạt thì chuyển sang nhánh khắc phục.', checks: [{ id: 'mc', text: 'Đã đối chiếu kết quả với minh chứng' }] },
    { id: 'quyetdinh', name: 'Quyết định khắc phục', x: 760, y: 240, actors: ['bgd'], days: 3, fix: 'decide', guide: 'Chọn tiêu chí cần khắc phục, hệ thống giao việc cho người phụ trách. Việc làm được trong kỳ thì giao khắc phục ngay. Việc cần thời gian, kinh phí thì trình duyệt, theo dõi sau.' },
    { id: 'khacphuc', name: 'Thực hiện khắc phục', x: 760, y: 400, actors: ['khoa'], days: 30, self: true, fix: 'done', guide: 'Làm xong các việc khắc phục được giao, kèm minh chứng hoàn thành, rồi báo Phòng QLCL kiểm tra.' },
    { id: 'kiemtra', name: 'Kiểm tra khắc phục', x: 760, y: 560, actors: ['qlcl'], days: 7, fix: 'done', guide: 'Mở từng việc khắc phục và xác nhận hiệu quả. Việc nào chưa hiệu quả thì mở lại với hạn mới rồi bấm Khắc phục tiếp. Cần đổi kết quả chấm của kỳ này thì bấm Cho chấm lại.', checks: [{ id: 'hq', text: 'Đã xác nhận hiệu quả từng việc khắc phục' }] },
    { id: 'pheduyet', name: 'Phê duyệt', x: 300, y: 560, actors: ['bgd'], days: 3 },
    { id: END, name: 'Hoàn tất', x: 300, y: 720, actors: [] },
  ],
  links: [
    { id: 'gui', from: START, to: 'thamdinh', label: 'Gửi hồ sơ' },
    { id: 'trinh', from: 'thamdinh', to: 'pheduyet', label: 'Trình duyệt' },
    { id: 'canfix', from: 'thamdinh', to: 'quyetdinh', label: 'Cần khắc phục' },
    { id: 'tra1', from: 'thamdinh', to: START, label: 'Trả bổ sung' },
    { id: 'giao', from: 'quyetdinh', to: 'khacphuc', label: 'Khắc phục ngay' },
    { id: 'sau', from: 'quyetdinh', to: 'pheduyet', label: 'Khắc phục sau', note: true },
    { id: 'bao', from: 'khacphuc', to: 'kiemtra', label: 'Báo đã khắc phục' },
    { id: 'dat', from: 'kiemtra', to: 'pheduyet', label: 'Đạt, trình duyệt' },
    { id: 'tiep', from: 'kiemtra', to: 'khacphuc', label: 'Khắc phục tiếp', note: true },
    { id: 'chamlai', from: 'kiemtra', to: START, label: 'Cho chấm lại' },
    { id: 'duyet', from: 'pheduyet', to: END, label: 'Phê duyệt', note: true },
    { id: 'tra2', from: 'pheduyet', to: 'thamdinh', label: 'Thẩm định lại', note: true },
  ],
})
// step.fix: bước xử lý tiêu chí Không đạt, phải xong phần này hồ sơ mới đi tiếp
export const FIX = {
  decide: 'Quyết định tiêu chí cần khắc phục, giao việc',
  done: 'Chờ làm xong các việc khắc phục đã giao',
}

export const flowOf = (state, round = state.activeRoundId) => state.rounds.find((r) => r.id === round)?.flow
export const stepOf = (flow, id) => flow?.steps.find((s) => s.id === id)
// Người duyệt bấm mũi tên; người góp ý (doers) chỉ ghi Đồng ý / Không đồng ý, cần bao nhiêu ý kiến ghi ở step.need
// Bước đầu luôn do trưởng đơn vị chủ trì gửi, dù trên sơ đồ đã xóa hoặc đổi người đó
export const actorsOf = (flow, step) => (step.id === START ? [flow.actors.find((a) => a.who === 'lead') || blankFlow().actors[0]] : flow.actors.filter((a) => step.actors.includes(a.id)))
export const doersOf = (flow, step) => flow.actors.filter((a) => step.doers?.includes(a.id))
export const needText = ({ need }) => ({ all: 'tất cả', each: 'mỗi bên một người', 1: 'một người' })[need || 1] || `${need} người`
// Thao tác của hồ sơ ứng với mũi tên: 'submit' là gửi từ bước đầu, còn lại là 'go:<mã mũi tên>'
export const linkOf = (flow, action) => flow?.links.find((l) => (action === 'submit' ? l.from === START : action === `go:${l.id}`))
export const isGo = (action) => action.startsWith('go:')

// Những người trong people thuộc bên a ở tiêu chuẩn code (chưa xét đã tham gia làm hồ sơ)
export function membersOf(state, a, code, round, people = state.people) {
  const unit = a.who === 'lead' ? assignmentOf(state, code, round).lead : a.unit
  const chief = a.who === 'chief' && leaderOf(state, code)
  return people.filter((u) => {
    if (u.role === 'sysadmin') return false
    if (a.who === 'lead' || a.who === 'head') return !!unit && HEAD_ROLES.includes(u.role) && u.unitId === unit
    if (a.who === 'chief') return u.id === chief
    if (a.who === 'people') return a.people.includes(u.id)
    return u.role === a.who
  })
}
// Người này có phải người duyệt (bấm mũi tên), người góp ý của bước không (chưa xét đã tham gia làm hồ sơ)
export const isActor = (state, u, flow, step, code, round) => actorsOf(flow, step).some((a) => membersOf(state, a, code, round, [u]).length > 0)
export const isDoer = (state, u, flow, step, code, round) => doersOf(flow, step).some((a) => membersOf(state, a, code, round, [u]).length > 0)

// Hồ sơ đã gửi thì mọi người có phần trong quy trình đều xem được, kể cả khi chưa đến lượt
export const inFlow = (state, u, code, round, d) => {
  const flow = flowOf(state, round)
  return !!flow && !!d.submittedAt && flow.steps.some((s) => s.id !== START && (isActor(state, u, flow, s, code, round) || isDoer(state, u, flow, s, code, round)))
}

// Bước thứ mấy tính từ START theo đường dài nhất, không đi vòng lại; bước không đến được thì không có
function rankOf(flow) {
  const rank = {}
  const path = new Set()
  const visit = (id, n) => {
    if (path.has(id) || rank[id] >= n) return
    rank[id] = n
    path.add(id)
    for (const l of flow.links) if (l.from === id) visit(l.to, n + 1)
    path.delete(id)
  }
  visit(START, 0)
  return rank
}
// Đi từ bước a tới được bước b mà không qua bước skip
function reaches(flow, a, b, skip) {
  const seen = new Set([a])
  for (const id of seen) for (const l of flow.links) if (l.from === id && l.to !== skip) seen.add(l.to)
  return seen.has(b)
}
// Mũi tên từ bước a đến bước b là quay lại: muốn đến a phải qua b rồi, hoặc từ b muốn xong vẫn phải qua a lần nữa.
// Không dựa vào thứ tự vẽ: coi nhầm đi tới là quay lại thì hồ sơ bỏ qua được ý kiến và việc phải kiểm
export const isBack = (flow, a, b) =>
  (b === START || reaches(flow, START, a)) && a !== b && (b === START || !reaches(flow, START, a, b) || (reaches(flow, b, END) && !reaches(flow, b, END, a)))
export const isForward = (flow, link) => !isBack(flow, link.from, link.to)
// Các bước theo thứ tự đi từ START, END đứng cuối; bước không đến được thì không có
export function orderOf(flow) {
  const rank = rankOf(flow)
  if (END in rank) rank[END] = Infinity
  return flow.steps.filter((s) => s.id in rank).sort((a, b) => (rank[a.id] === rank[b.id] ? 0 : rank[a.id] - rank[b.id]))
}

// Xếp lại các thẻ cho thẳng hàng: đi từ trên xuống, bước cùng thứ tự đứng cạnh nhau, bước chưa nối đứng riêng bên phải.
// Chỗ đứng đổi hết nên đường đã kéo bằng tay cũng vẽ lại
export const COL = 380
export const ROW = 160
export function tidy(flow) {
  const rank = rankOf(flow)
  const loose = flow.steps.filter((s) => !(s.id in rank) && s.id !== END)
  rank[END] = Math.max(...Object.entries(rank).map(([id, n]) => (id === END ? 0 : n))) + 1
  const used = {}
  const wide = Math.max(...Object.values(rank).map((n) => Object.values(rank).filter((m) => m === n).length))
  return {
    ...flow,
    steps: flow.steps.map((s) => {
      const i = loose.indexOf(s)
      if (i >= 0) return { ...s, x: 300 + wide * COL, y: 80 + i * ROW }
      const n = rank[s.id]
      used[n] = (used[n] ?? -1) + 1
      return { ...s, x: 300 + used[n] * COL, y: 80 + n * ROW }
    }),
    links: flow.links.map(({ line: _l, tag: _t, ...l }) => l),
  }
}

const MAX = 60
const str = (x, max = 200) => typeof x === 'string' && x.length <= max
const list = (x) => Array.isArray(x) && x.length <= MAX * 3
const unique = (l) => new Set(l.map((x) => x.id)).size === l.length

// Sơ đồ sai cấu trúc thì không lưu được, kể cả bản dự thảo đang vẽ dở
export function flowShape(flow) {
  const node = (x) => str(x.id, 60) && x.id && str(x.name)
  const known = (ids) => list(ids) && ids.every((id) => flow.actors.some((a) => a.id === id))
  const detail = (s) =>
    [START, END].includes(s.id)
      ? ['guide', 'checks', 'doers', 'need', 'fix'].every((k) => s[k] == null)
      : (s.fix == null || Object.hasOwn(FIX, s.fix)) &&
        (s.guide == null || str(s.guide, 2000)) &&
        (s.checks == null || (Array.isArray(s.checks) && s.checks.length <= 20 && s.checks.every((c) => !!c && str(c.id, 60) && c.id && str(c.text)) && unique(s.checks))) &&
        (s.doers == null || known(s.doers)) &&
        (s.need == null || ['all', 'each'].includes(s.need) || (Number.isInteger(s.need) && s.need > 0 && s.need <= MAX))
  const ok =
    !!flow &&
    [flow.actors, flow.steps, flow.links].every((l) => list(l) && l.every((x) => !!x && typeof x === 'object') && unique(l)) &&
    flow.actors.every((a) => node(a) && Object.hasOwn(WHO, a.who) && (a.unit == null || str(a.unit, 60)) && (a.who === 'people' || a.people != null ? Array.isArray(a.people) && a.people.every((p) => str(p, 60)) : true)) &&
    flow.steps.length <= MAX &&
    flow.steps.every((s) => node(s) && Number.isFinite(s.x) && Number.isFinite(s.y) && known(s.actors) && detail(s) && (s.days == null || (Number.isInteger(s.days) && s.days > 0 && s.days <= 365)) && [undefined, true, false].includes(s.self)) &&
    [START, END].every((id) => stepOf(flow, id)) &&
    flow.links.every((l) => str(l.id, 60) && l.id && str(l.label) && stepOf(flow, l.from) && stepOf(flow, l.to) && l.from !== l.to && l.from !== END && [undefined, true, false].includes(l.note) && lineOk(l))
  return ok ? null : 'Sơ đồ quy trình không hợp lệ'
}

// Số người nhiều nhất có thể góp ý ở bước. Khoa chủ trì, lãnh đạo chỉ đạo tùy tiêu chuẩn nên lấy đơn vị đông trưởng nhất, một lãnh đạo
function mostDoers(state, flow, step) {
  const ids = new Set()
  let more = 0
  for (const a of doersOf(flow, step)) {
    if (a.who === 'lead') more += Math.max(0, ...state.units.map((u) => membersOf(state, { who: 'head', unit: u.id }).length))
    else if (a.who === 'chief') more++
    else for (const p of membersOf(state, a)) ids.add(p.id)
  }
  return ids.size + more
}

// Những chỗ còn thiếu làm hồ sơ bị kẹt giữa đường; hết mới mở kỳ được. → [{ id: bước hoặc người làm, text }]
// Có state thì xét thêm người đã xóa, đơn vị không còn, số ý kiến nhiều hơn số người
export function flowIssues(flow, state) {
  const out = []
  const push = (id, text) => out.push({ id, text })
  const from = (id) => flow.links.filter((l) => l.from === id)
  const reached = orderOf(flow).map((s) => s.id)
  // các bước còn đường tới END
  const toEnd = [END]
  for (const id of toEnd) for (const l of flow.links) if (l.to === id && !toEnd.includes(l.from)) toEnd.push(l.from)
  for (const a of flow.actors) {
    const name = a.name.trim() || 'Người làm'
    if (!a.name.trim()) push(a.id, 'Có người làm chưa đặt tên')
    if (a.who === 'head' && !a.unit) push(a.id, `"${name}" chưa chọn khoa, phòng`)
    if (a.who === 'people' && !a.people.length) push(a.id, `"${name}" chưa chọn người`)
    if (!state) continue
    if (a.who === 'head' && a.unit && !state.units.some((u) => u.id === a.unit)) push(a.id, `"${name}" chọn khoa, phòng không còn trong danh sách`)
    if (a.who === 'people' && a.people.some((id) => !state.people.some((p) => p.id === id))) push(a.id, `"${name}" có người đã xóa khỏi danh sách nhân sự, hãy chọn lại`)
  }
  const onlyLead = (actors) => actors.length > 0 && actors.every((a) => a.who === 'lead')
  for (const s of flow.steps) {
    const name = s.name.trim() || 'Bước'
    if (!s.name.trim()) push(s.id, 'Có bước chưa đặt tên')
    if (from(s.id).some((l) => !l.label.trim())) push(s.id, `"${name}" có lối ra chưa đặt tên`)
    if (s.id === END) continue
    if (s.id === START) {
      if (from(START).length !== 1) push(START, `"${name}" phải có đúng một lối ra`)
      else if (from(START)[0].to === END) push(START, `"${name}" phải qua ít nhất một bước xét duyệt`)
      continue
    }
    const doers = doersOf(flow, s)
    const solo = !s.actors.length // không có người duyệt: đủ ý kiến đồng ý thì tự chuyển
    if (solo && !doers.length) push(s.id, `"${name}" chưa có người làm`)
    else if (!s.self && (onlyLead(actorsOf(flow, s)) || onlyLead(doers) || (solo && s.need === 'each' && doers.some((a) => a.who === 'lead')))) push(s.id, `"${name}" chỉ giao cho khoa chủ trì là nơi gửi hồ sơ, cần cho phép người đã làm hồ sơ xử lý bước này`)
    else if (state && doers.length && s.need > mostDoers(state, flow, s)) push(s.id, `"${name}" cần ${s.need} ý kiến nhưng chỉ có ${mostDoers(state, flow, s)} người góp ý`)
    // bước tự chuyển theo ý kiến không dừng lại chờ khắc phục được
    if (s.fix === 'decide' && !actorsOf(flow, s).some((a) => ['leader', 'chief'].includes(a.who))) push(s.id, `"${name}" quyết định khắc phục nên người duyệt phải có Ban Giám đốc hoặc lãnh đạo chỉ đạo`)
    else if (s.fix && solo && doers.length) push(s.id, `"${name}" chờ khắc phục nên phải có người duyệt`)
    if (s.fix === 'done' && !flow.steps.some((x) => x.fix === 'decide')) push(s.id, `"${name}" chờ khắc phục nhưng chưa có bước nào quyết định khắc phục`)
    if (s.checks?.some((c) => !c.text.trim())) push(s.id, `"${name}" có việc phải kiểm chưa ghi nội dung`)
    if (!reached.includes(s.id)) push(s.id, `Chưa có mũi tên đi đến "${name}"`)
    else if (!toEnd.includes(s.id)) push(s.id, `"${name}" không có đường đến "${stepOf(flow, END).name}"`)
    else if (solo && doers.length && from(s.id).filter((l) => isForward(flow, l)).length !== 1) push(s.id, `"${name}" không có người duyệt nên phải có đúng một mũi tên đi tới`)
  }
  return out
}

// Lý do chưa đổi được quy trình của kỳ: hồ sơ đang xét duyệt phải còn chỗ đứng trong sơ đồ mới. flow trống là về các bước mặc định
export function swapBlock(state, round, flow) {
  const stuck = Object.entries(state.dossiers).filter(([k, d]) => k.startsWith(`${round}/`) && ['partial', 'submitted', 'reviewing', 'pending'].includes(d.status) && (flow ? !stepOf(flow, d.step) : d.step))
  return stuck.length ? `Còn ${stuck.length} hồ sơ đang xét duyệt ở bước không có trong quy trình mới (${stuck.slice(0, 5).map(([k]) => k.split('/').at(-1)).join(', ')}). Giữ lại bước đó hoặc xử lý xong các hồ sơ này trước` : null
}
