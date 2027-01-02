// Đường đi của mũi tên trên sơ đồ quy trình: tự chọn đường, hoặc theo đường người dùng đã kéo.
// Máy chủ dùng lineOk để kiểm tra nên không import React ở đây.
export const W = 130 // nửa chiều ngang, nửa chiều cao của thẻ bước
export const H = 52

// Đoạn thẳng đứng hoặc nằm ngang p–q có chạm thẻ s không
const touches = (p, q, s) => Math.max(p[0], q[0]) > s.x - W - 8 && Math.min(p[0], q[0]) < s.x + W + 8 && Math.max(p[1], q[1]) > s.y - H - 8 && Math.min(p[1], q[1]) < s.y + H + 8
const segs = (pts) => pts.slice(1).map((q, i) => [pts[i], q])
// Hai đoạn nằm đè lên nhau
const overlaps = ([p, q], [r, s]) =>
  [0, 1].some((k) => p[k] === q[k] && r[k] === s[k] && Math.abs(p[k] - r[k]) < 10 && Math.min(Math.max(p[1 - k], q[1 - k]), Math.max(r[1 - k], s[1 - k])) - Math.max(Math.min(p[1 - k], q[1 - k]), Math.min(r[1 - k], s[1 - k])) > 4)

// Các đường gấp khúc có thể đi từ thẻ a đến thẻ b, đường đẹp nhất đứng trước
function paths(a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const out = []
  if (dy >= 2 * H + 30) for (const y of [a.y + H + 34, b.y - H - 34]) out.push([[a.x, a.y + H], [a.x, y], [b.x, y], [b.x, b.y - H]])
  if (Math.abs(dx) >= 2 * W + 40) {
    const k = Math.sign(dx)
    const m = (a.x + b.x) / 2 + k * 14
    out.push([[a.x + k * W, a.y - k * 12], [m, a.y - k * 12], [m, b.y - k * 12], [b.x - k * W, b.y - k * 12]])
  }
  // vòng bên phải (mũi tên đi lên) hoặc bên trái (mũi tên đi xuống nhảy qua bước khác), càng về sau càng xa thẻ; sát mép trái thì không vòng bên trái
  const side = dy < 0 ? 1 : -1
  for (const k of [side, -side])
    for (const gap of [60, 90, 120]) {
      const x = k > 0 ? Math.max(a.x, b.x) + W + gap : Math.min(a.x, b.x) - W - gap
      if (x >= 40) out.push([[a.x + k * W, a.y - 12], [x, a.y - 12], [x, b.y + 12], [b.x + k * W, b.y + 12]])
    }
  return out
}
// Bỏ điểm trùng và điểm nằm giữa đoạn thẳng
const clean = (pts) => pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]).filter((p, i, l) => !i || i === l.length - 1 || ![0, 1].some((k) => l[i - 1][k] === p[k] && p[k] === l[i + 1][k]))
// Vẽ đường gấp khúc bo góc
function rounded(pts) {
  let d = `M${pts[0]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, q] = [pts[i - 1], pts[i], pts[i + 1]]
    const near = (o) => {
      const len = Math.hypot(o[0] - c[0], o[1] - c[1])
      const r = Math.min(14, len / 2)
      return [c[0] + ((o[0] - c[0]) * r) / len, c[1] + ((o[1] - c[1]) * r) / len]
    }
    d += ` L${near(p)} Q${c} ${near(q)}`
  }
  return `${d} L${pts.at(-1)}`
}
// ---------- đường người dùng tự kéo ----------
// link.line = { from, to, via }: from, to là chỗ bám trên viền thẻ đầu, thẻ cuối tính từ tâm thẻ; via là các điểm gấp khúc.
// link.tag: chỗ đặt chữ, 0 là đầu mũi tên, 1 là cuối. Không có line, tag thì hệ thống tự chọn.
const EDGE = 14 // chỗ bám cách góc thẻ, đoạn đầu và cuối dài ít nhất chừng này
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const grid = (v) => Math.round(v / 10) * 10
const dirOf = ([x, y]) => (Math.abs(x) === W ? [Math.sign(x), 0] : [0, Math.sign(y) || 1])
const pair = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
export const lineOk = (l) =>
  (l.line == null || ([l.line.from, l.line.to].every((p) => pair(p) && Math.abs(p[0]) <= W && Math.abs(p[1]) <= H) && Array.isArray(l.line.via) && l.line.via.length <= 30 && l.line.via.every(pair))) &&
  (l.tag == null || (Number.isFinite(l.tag) && l.tag >= 0 && l.tag <= 1))

// Chỗ bám trên viền thẻ s gần điểm p nhất
export function gripAt(s, p) {
  const [dx, dy] = [p.x - s.x, p.y - s.y]
  return Math.abs(dx) / W > Math.abs(dy) / H ? [dx < 0 ? -W : W, clamp(grid(p.y) - s.y, EDGE - H, H - EDGE)] : [clamp(grid(p.x) - s.x, EDGE - W, W - EDGE), dy < 0 ? -H : H]
}
// Đường gấp khúc gọn nhất nối hai chỗ bám, tránh các thẻ
function elbow(a, from, b, to, steps) {
  const [da, db] = [dirOf(from), dirOf(to)]
  const p = [a.x + from[0], a.y + from[1]]
  const q = [b.x + to[0], b.y + to[1]]
  const [p1, q1] = [[p[0] + 24 * da[0], p[1] + 24 * da[1]], [q[0] + 24 * db[0], q[1] + 24 * db[1]]]
  const xs = [(p1[0] + q1[0]) / 2, Math.min(a.x, b.x) - W - 40, Math.max(a.x, b.x) + W + 40]
  const ys = [(p1[1] + q1[1]) / 2, Math.min(a.y, b.y) - H - 34, Math.max(a.y, b.y) + H + 34]
  const ways = [[[p1[0], q1[1]]], [[q1[0], p1[1]]], ...xs.map((x) => [[x, p1[1]], [x, q1[1]]]), ...ys.map((y) => [[p1[0], y], [q1[0], y]])].map((mid) => [p, p1, ...mid, q1, q].map((c) => c.map((v, k) => Math.max(Math.min(10, p[k], q[k]), v))))
  const cost = (pts) => {
    const l = segs(pts.filter((c, i) => !i || c[0] !== pts[i - 1][0] || c[1] !== pts[i - 1][1]))
    const turns = l.slice(1).filter(([m, n], i) => (n[0] - m[0]) * (l[i][1][0] - l[i][0][0]) + (n[1] - m[1]) * (l[i][1][1] - l[i][0][1]) < 0).length // quay ngược lại
    return 100 * turns + 20 * l.slice(1, -1).reduce((n, [m, k]) => n + steps.filter((x) => touches(m, k, x)).length, 0) + clean(pts).length + lengthOf(pts) / 2000
  }
  const costs = ways.map(cost)
  return clean(ways[costs.indexOf(Math.min(...costs))])
}
// Các điểm của đường đã kéo. Dời thẻ thì đoạn đầu, cuối chạy theo; không còn hợp lý thì nối lại từ hai chỗ bám
export function drawn(line, a, b, steps = [a, b]) {
  const pts = [[a.x + line.from[0], a.y + line.from[1]], ...line.via.map((p) => [...p]), [b.x + line.to[0], b.y + line.to[1]]]
  const [da, db] = [dirOf(line.from), dirOf(line.to)]
  if (line.via.length) {
    const [i, j] = [da[0] ? 1 : 0, db[0] ? 1 : 0]
    pts[1][i] = pts[0][i]
    pts.at(-2)[j] = pts.at(-1)[j]
  }
  const out = ([p, q], d) => (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1] >= Math.min(10, EDGE)
  const fine = segs(pts).every(([p, q]) => p[0] === q[0] || p[1] === q[1]) && out(pts, da) && out([pts.at(-1), pts.at(-2)], db)
  return fine ? clean(pts) : elbow(a, line.from, b, line.to, steps)
}
export const toLine = (pts, a, b) => ({ from: [pts[0][0] - a.x, pts[0][1] - a.y], to: [pts.at(-1)[0] - b.x, pts.at(-1)[1] - b.y], via: pts.slice(1, -1) })
// Kéo đoạn thứ i đến vị trí v: đoạn nằm ngang đổi y, đoạn đứng đổi x. Đoạn nối vào thẻ trượt dọc viền, kéo quá viền thì gấp thêm khúc
export function slide(pts, i, v, a, b) {
  const k = pts[i][1] === pts[i + 1][1] ? 1 : 0
  const last = pts.length - 2
  let to = Math.max(10, grid(v))
  for (const near of [pts[i - 1]?.[k], pts[i + 2]?.[k]]) if (Math.abs(near - v) < 8) to = near // gần thẳng hàng thì nhập thẳng
  // đoạn kề đoạn nối vào thẻ không được lùi vào trong thẻ
  const keep = (end, next) => (next > end ? Math.max(to, end + EDGE) : Math.min(to, end - EDGE))
  if (i === 1) to = keep(pts[0][k], pts[1][k])
  if (i === last - 1) to = keep(pts.at(-1)[k], pts.at(-2)[k])
  const moved = [[...pts[i]], [...pts[i + 1]]]
  for (const p of moved) p[k] = to
  const fits = (s) => Math.abs(to - (k ? s.y : s.x)) <= (k ? H : W) - EDGE
  const [p, q] = [pts[i], pts[i + 1]]
  const stub = Math.min(24, Math.abs(q[1 - k] - p[1 - k]) / 3) * Math.sign(q[1 - k] - p[1 - k])
  const jog = (from, d) => [0, 1].map((n) => (n === k ? from[n] : from[n] + d)) // điểm gấp cách thẻ một đoạn ngắn
  const head = i || fits(a) ? [moved[0]] : [p, jog(p, stub), jog(moved[0], stub)]
  const tail = i < last || fits(b) ? [moved[1]] : [jog(moved[1], -stub), jog(q, -stub), q]
  return clean([...pts.slice(0, i), ...head, ...tail, ...pts.slice(i + 2)])
}
// Điểm nằm ở tỉ lệ t dọc theo đường, và ngược lại
const lengthOf = (pts) => segs(pts).reduce((n, s) => n + len(s), 0)
const len = ([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1])
function pointAt(pts, t) {
  let left = t * lengthOf(pts)
  for (const [p, q] of segs(pts)) {
    const n = len([p, q])
    if (left <= n && n) return { x: p[0] + ((q[0] - p[0]) * left) / n, y: p[1] + ((q[1] - p[1]) * left) / n }
    left -= n
  }
  return { x: pts.at(-1)[0], y: pts.at(-1)[1] }
}
export function ratioAt(pts, { x, y }) {
  let best = { far: Infinity }
  let before = 0
  for (const [p, q] of segs(pts)) {
    const on = [clamp(x, Math.min(p[0], q[0]), Math.max(p[0], q[0])), clamp(y, Math.min(p[1], q[1]), Math.max(p[1], q[1]))]
    const far = Math.hypot(on[0] - x, on[1] - y)
    if (far < best.far) best = { far, at: before + len([p, on]) }
    before += len([p, q])
  }
  return best.at / before
}

// Chọn đường cho mọi mũi tên: không cắt qua thẻ khác, không đè mũi tên đã vẽ, chữ không đè nhau. Đường người dùng đã kéo giữ nguyên.
// → { mã mũi tên: { d, pts, x, y } }, x y là chỗ đặt chữ
export function routes(flow) {
  const stepOf = (id) => flow.steps.find((s) => s.id === id)
  const out = {}
  const used = []
  const tags = []
  const span = (l) => (l.line ? -1 : Math.abs(stepOf(l.from).y - stepOf(l.to).y))
  for (const l of [...flow.links].sort((a, b) => span(a) - span(b))) {
    const [a, b] = [stepOf(l.from), stepOf(l.to)]
    const others = flow.steps.filter((s) => s !== a && s !== b)
    const cost = (pts) =>
      segs(pts).reduce((n, [p, q]) => n + 10 * others.filter((s) => touches(p, q, s)).length + used.filter((o) => o.from !== l.from && o.to !== l.to && overlaps(o.seg, [p, q])).length, 0)
    const all = paths(a, b).map(clean)
    const costs = all.map(cost)
    const pts = l.line ? drawn(l.line, a, b, flow.steps) : all[costs.indexOf(Math.min(...costs))]
    used.push(...segs(pts).map((seg) => ({ from: l.from, to: l.to, seg })))
    // chữ đặt giữa đoạn dài nhất, vướng chữ hoặc thẻ khác thì xê dịch dọc theo mũi tên
    const spots = segs(pts)
      .sort((m, n) => len(n) - len(m))
      .flatMap(([p, q]) => [0.5, 0.3, 0.7, 0.2, 0.8].map((r) => ({ x: Math.max(64, p[0] + (q[0] - p[0]) * r), y: p[1] + (q[1] - p[1]) * r })))
    const clear = (o) => tags.every((g) => Math.abs(g.x - o.x) > 96 || Math.abs(g.y - o.y) > 24) && flow.steps.every((s) => Math.abs(s.x - o.x) > W + 40 || Math.abs(s.y - o.y) > H + 12)
    const tag = l.tag == null ? spots.find(clear) || spots[0] : pointAt(pts, l.tag)
    tags.push(tag)
    out[l.id] = { d: rounded(pts), pts, ...tag }
  }
  return out
}
