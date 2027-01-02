// Vẽ quy trình xét duyệt của từng kỳ: mỗi bước một thẻ ghi người làm và hạn, mũi tên giữa các thẻ là nút bấm chuyển hồ sơ
import { useEffect, useReducer, useRef, useState } from 'react'
import { ArrowRight, BookOpen, Check, Clock, Copy, LayoutTemplate, ListChecks, Minus, MousePointerClick, Move, PenLine, Plus, Redo2, Save, Spline, Square, Stamp, Trash2, Undo2, UserPlus, Wand2, Workflow, Wrench, X } from 'lucide-react'
import { useStore, uid, unitName } from '../store'
import { COL, END, FIX, ROW, START, WHO, actorsOf, blankFlow, doersOf, fixFlow, flowIssues, isBack, needText, orderOf, sampleFlow, stepOf, swapBlock, tidy } from '../lib/flow'
import { H, W, drawn, gripAt, ratioAt, routes, slide, toLine } from '../lib/flowline'
import { drafts, isSending, isUnsaved } from '../lib/flowdraft'
import { same } from '../lib/records'
import { ask, say, Avatar, DraftInput, Empty, Field, Options, PageHead, PeoplePicker, Select, go } from '../components/ui'

export default function FlowPage({ query }) {
  const { state } = useStore()
  const rounds = state.rounds.filter((r) => r.kind !== 'assign')
  const round = rounds.find((r) => r.id === query.get('r')) || rounds.find((r) => r.id === state.activeRoundId) || rounds.find((r) => r.status !== 'closed') || rounds[0]
  if (!round)
    return (
      <Empty title="Chưa có kỳ đánh giá nào">
        <a href="#/rounds">Lập kỳ đánh giá</a> rồi vẽ quy trình cho kỳ đó.
      </Empty>
    )
  return <Editor key={round.id} round={round} rounds={rounds} />
}

const TYPING = 'input:not([type=checkbox]), textarea'

function Editor({ round, rounds }) {
  const { state, api } = useStore()
  const [, render] = useReducer((n) => n + 1, 0)
  const draft = drafts[round.id]
  const [sel, setSel] = useState(null)
  const dirty = isUnsaved(round)
  const flow = dirty ? draft.flow : round.flow
  const locked = round.status === 'closed'
  const ready = flow && neat(flow)
  const issues = flow && !locked ? flowIssues(ready, state) : []
  const keep = (d) => {
    drafts[round.id] = d
    render()
  }
  // Một lần kéo (gesture) hoặc một lần gõ trong cùng ô là một bước hoàn tác
  const edit = (next, gesture) => {
    const box = document.activeElement
    const group = gesture ?? (box?.matches(TYPING) ? box : null)
    const past = draft?.past || []
    keep({ flow: next, base: dirty ? draft.base : round.flow, group, past: group != null && group === draft?.group ? past : [...past, flow].slice(-100) })
  }
  const base = () => (isSending(round) ? round.flow : draft.base)
  const undo = () => {
    const past = [...(draft?.past || [])]
    if (!past.length) return
    let prev = past.pop()
    while (past.length && same(prev, draft.flow)) prev = past.pop() // kéo rồi thả về chỗ cũ thì không tính
    keep({ flow: prev, base: base(), past, next: [draft.flow, ...(draft.next || [])] })
  }
  const redo = () => {
    if (!draft?.next?.length) return
    const [to, ...next] = draft.next
    keep({ flow: to, base: base(), past: [...draft.past, draft.flow], next })
  }
  useEffect(() => {
    // đang gõ trong ô thì để trình duyệt tự hoàn tác chữ
    const onKey = (e) => {
      const key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !['z', 'y'].includes(key) || locked || e.target.matches(TYPING) || document.querySelector('.modal')) return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // Về bản đã lưu; bản đang vẽ nằm trong Hoàn tác
  const discard = () => keep({ flow: round.flow, base: round.flow, past: [...draft.past, draft.flow], next: [] })
  const save = async () => {
    if (!same(round.flow, draft.base) && !(await ask('Lưu đè', 'Người khác vừa đổi quy trình của kỳ này. Lưu đè bằng sơ đồ bạn đang vẽ? Muốn xem bản mới trước thì bấm Hủy rồi Bỏ thay đổi; bấm Hoàn tác để lấy lại sơ đồ của bạn.', { danger: true }))) return
    const block = swapBlock(state, round.id, ready) || (round.status === 'open' && issues[0]?.text)
    if (block) return say(`Chưa lưu được. ${block}.`)
    if (same(round.flow, ready)) return keep(undefined)
    // máy chủ nhận rồi mới bỏ bản vẽ: bị từ chối thì bản vẽ và Hoàn tác còn nguyên
    const mine = { ...draft, sent: ready }
    keep(mine)
    api.setFlow(round.id, ready, () => drafts[round.id] === mine && keep(undefined))
  }
  const arrange = async () => {
    if (flow.links.some((l) => l.line || l.tag != null) && !(await ask('Sắp xếp lại', 'Các thẻ về chỗ thẳng hàng và những mũi tên bạn đã kéo tay cũng được vẽ lại từ đầu?'))) return
    edit(tidy(flow))
  }
  const reset = async () => {
    const block = swapBlock(state, round.id, null)
    if (block) return say(`Chưa bỏ được quy trình. ${block}.`)
    if (!(await ask('Bỏ quy trình này', 'Xóa sơ đồ của kỳ này và quay về các bước mặc định: gửi hồ sơ, thẩm định, phê duyệt?', { danger: true }))) return
    if (round.flow) api.setFlow(round.id, null)
    keep(undefined)
    setSel(null)
  }
  return (
    <div className="page">
      <PageHead title="Quy trình xét duyệt" sub="Mỗi kỳ một sơ đồ: ai làm bước nào, xong thì hồ sơ đi đâu.">
        <div className="head-actions">
          <Select aria-label="Kỳ đánh giá" value={round.id} onChange={(e) => go(`/flow?r=${e.target.value}`)}>
            <Options items={rounds} />
          </Select>
          {dirty && (
            <>
              <button type="button" className="btn" onClick={async () => (await ask('Bỏ thay đổi', 'Bỏ mọi thay đổi chưa lưu của sơ đồ này?', { danger: true })) && (discard(), setSel(null))}>
                <X size={15} /> Bỏ thay đổi
              </button>
              {!locked && (
                <button type="button" className="btn primary" onClick={save}>
                  <Save size={15} /> Lưu quy trình
                </button>
              )}
            </>
          )}
        </div>
      </PageHead>
      {locked && dirty && <div className="callout small warn-callout">Kỳ đã chốt nên sơ đồ bạn đang vẽ chưa lưu được. Mở lại kỳ rồi quay lại đây để lưu, hoặc bấm Bỏ thay đổi để xem sơ đồ đã chốt.</div>}
      {!flow ? (
        <Start locked={locked} others={rounds.filter((r) => r.flow && r.id !== round.id)} onPick={edit} />
      ) : (
        <div className={`flow-editor ${locked ? 'locked' : ''}`}>
          <section className="card tight flow-board">
            {!locked && (
              <div className="flow-tools">
                <button type="button" className="btn sm primary" onClick={() => addStep(flow, edit, sel, setSel)}>
                  <Plus size={14} /> Thêm bước
                </button>
                <button type="button" className="btn sm" onClick={arrange}>
                  <Workflow size={14} /> Sắp xếp
                </button>
                <button type="button" className="btn sm" disabled={!draft?.past?.length} title="Lùi lại một bước (Ctrl+Z)" onClick={undo}>
                  <Undo2 size={14} /> Hoàn tác
                </button>
                <button type="button" className="btn sm" disabled={!draft?.next?.length} title="Làm lại bước vừa hoàn tác (Ctrl+Y)" onClick={redo}>
                  <Redo2 size={14} /> Làm lại
                </button>
                <span className="grow" />
                {dirty && <span className="badge s-review">Chưa lưu</span>}
                <button type="button" className="btn sm ghost" onClick={reset}>
                  <Trash2 size={14} /> Bỏ quy trình
                </button>
              </div>
            )}
            <div className="flow-people">
              <span className="muted small">Người tham gia</span>
              {flow.actors.map((a) => (
                <button
                  type="button"
                  key={a.id}
                  className={`flow-person ${sel === a.id ? 'on' : ''} ${issues.some((x) => x.id === a.id) ? 'bad' : ''}`}
                  aria-pressed={sel === a.id}
                  title={locked ? undefined : 'Bấm để sửa, kéo vào thẻ bước để thêm người duyệt'}
                  draggable={!locked}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', a.id)}
                  onClick={() => setSel(sel === a.id ? null : a.id)}
                >
                  <Avatar name={a.name} size={26} />
                  <span>
                    <b>{a.name || '(chưa đặt tên)'}</b>
                    {whoText(state, a) !== a.name && <small>{whoText(state, a)}</small>}
                  </span>
                </button>
              ))}
              {!locked && (
                <button type="button" className="btn sm ghost" onClick={() => addActor(flow, edit, setSel)}>
                  <UserPlus size={14} /> Thêm
                </button>
              )}
            </div>
            <Canvas title={round.name} flow={flow} sel={sel} setSel={setSel} edit={edit} locked={locked} bad={new Set(issues.map((x) => x.id))} />
          </section>
          <aside className="card flow-side">
            {locked ? <Viewer flow={flow} sel={sel} /> : <Inspector key={sel} flow={flow} sel={sel} setSel={setSel} edit={edit} />}
            {!locked && <Issues issues={issues} status={round.status} unsaved={dirty} onPick={setSel} />}
          </aside>
        </div>
      )}
    </div>
  )
}

// Kỳ chưa có sơ đồ: chọn điểm bắt đầu
function Start({ locked, others, onPick }) {
  const [from, setFrom] = useState(others[0]?.id || '')
  return (
    <section className="card">
      <h3>{locked ? 'Kỳ này đi theo các bước mặc định' : 'Tạo quy trình cho kỳ này'}</h3>
      <p className="muted">Chưa vẽ sơ đồ thì hồ sơ đi theo các bước mặc định: khoa gửi, Phòng QLCL thẩm định, Ban Giám đốc phê duyệt.</p>
      {!locked && (
        <div className="flow-start">
          {[
            [fixFlow, Wrench, 'Mẫu đầy đủ, có khắc phục', 'Từ tự đánh giá đến hoàn tất, có nhánh giao việc, làm và kiểm tra khắc phục.'],
            [sampleFlow, LayoutTemplate, 'Mẫu cơ bản', 'Chỉ thẩm định rồi phê duyệt.'],
          ].map(([make, Icon, name, text]) => (
            <button key={name} type="button" className="flow-pick" onClick={() => onPick(make())}>
              <Icon size={20} />
              <b>{name}</b>
              <span>{text}</span>
              <span className="flow-mini">
                {orderOf(make()).map((s, i) => (
                  <span key={s.id}>
                    {i > 0 && <ArrowRight size={12} />} {s.name}
                  </span>
                ))}
              </span>
            </button>
          ))}
          <button type="button" className="flow-pick" onClick={() => onPick(blankFlow())}>
            <Square size={20} />
            <b>Sơ đồ trống</b>
            <span>Chỉ có bước đầu và bước cuối, tự thêm các bước ở giữa.</span>
          </button>
          {others.length > 0 && (
            <div className="flow-pick">
              <Copy size={20} />
              <b>Chép của kỳ khác</b>
              <Select aria-label="Kỳ cần chép quy trình" value={from} onChange={(e) => setFrom(e.target.value)}>
                <Options items={others} />
              </Select>
              <button type="button" className="btn sm" onClick={() => onPick(structuredClone(others.find((r) => r.id === from).flow))}>
                Chép quy trình
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Issues({ issues, status, unsaved, onPick }) {
  if (!issues.length) return <div className="callout small">Sơ đồ đã đủ. {unsaved ? 'Bấm Lưu quy trình để dùng.' : status === 'draft' ? 'Mở kỳ thì hồ sơ đi theo sơ đồ này.' : 'Hồ sơ của kỳ đang đi theo sơ đồ này.'}</div>
  return (
    <div className="callout small warn-callout">
      <b>Còn {issues.length} chỗ cần sửa{status === 'draft' ? ' trước khi mở kỳ' : ''}</b>
      {issues.map((x, i) => (
        <div key={i}>
          <button type="button" className="link-btn small" onClick={() => onPick(x.id)}>
            {x.text}
          </button>
        </div>
      ))}
    </div>
  )
}

// ---------- sửa sơ đồ ----------
const whoText = (state, a) => (a.who === 'head' ? (a.unit ? `Trưởng ${unitName(state, a.unit)}` : 'Chưa chọn khoa') : a.who === 'people' ? (a.people.length ? `${a.people.length} người` : 'Chưa chọn người') : WHO[a.who])
function addStep(flow, edit, sel, setSel) {
  const id = uid('b')
  // chỗ trống đầu tiên ở cột bên phải bước đang chọn để không đè lên mũi tên có sẵn
  const near = stepOf(flow, sel) || stepOf(flow, START)
  const x = near.x + COL
  let { y } = near
  while (flow.steps.some((n) => Math.abs(n.x - x) < 2 * W && Math.abs(n.y - y) < 2 * H + 20)) y += ROW
  edit({ ...flow, steps: [...flow.steps, { id, name: 'Bước mới', x, y, actors: [] }] })
  setSel(id)
}
function addActor(flow, edit, setSel) {
  const id = uid('n')
  edit({ ...flow, actors: [...flow.actors, { id, name: 'Người mới', who: 'people', people: [] }] })
  setSel(id)
}
const patch = (flow, kind, id, p) => ({ ...flow, [kind]: flow[kind].map((x) => (x.id === id ? { ...x, ...p } : x)) })
const remove = (flow, id) => ({
  actors: flow.actors.filter((a) => a.id !== id),
  steps: flow.steps.filter((s) => s.id !== id).map((s) => ({ ...s, actors: s.actors.filter((a) => a !== id), doers: s.doers?.filter((a) => a !== id) })),
  links: flow.links.filter((l) => l.from !== id && l.to !== id),
})
// Bản để lưu: bỏ các ô để trống, số người cần chỉ giữ khi có người làm
const neat = (flow) => ({
  ...flow,
  steps: flow.steps.map(({ guide, checks, doers, need, ...s }) => {
    const todo = (checks || []).map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text)
    return { ...s, ...(guide?.trim() && { guide: guide.trim() }), ...(todo.length && { checks: todo }), ...(doers?.length && { doers, ...(need && need !== 1 && { need }) }) }
  }),
})
// Thêm người duyệt cho bước, trả về sơ đồ mới hoặc null nếu không thêm được
const assign = (flow, step, actor) =>
  [START, END].includes(step.id) || step.actors.includes(actor) || !flow.actors.some((a) => a.id === actor) ? null : patch(flow, 'steps', step.id, { actors: [...step.actors, actor] })
const AUTO = { line: undefined, tag: undefined } // để hệ thống tự vẽ đường
// Chuyển đầu end ('from' | 'to') của mũi tên l sang bước id, trả về phần cần sửa hoặc null nếu không nối được
function relink(flow, l, end, id) {
  const { from, to } = { ...l, [end]: id }
  if (from === to || from === END || flow.links.some((x) => x !== l && x.from === from && (x.to === to || from === START))) return null
  return { [end]: id, ...AUTO, ...(to === START && { note: undefined }) }
}
// Thêm mũi tên từ bước a đến bước b, trả về sơ đồ mới hoặc null nếu không nối được
function connect(flow, a, b) {
  if (a === b) return null
  if (a === END || flow.links.some((l) => l.from === a && l.to === b)) return null
  const out = a === START && flow.links.find((l) => l.from === START) // bước đầu chỉ có một lối ra
  if (out) return patch(flow, 'links', out.id, { to: b, ...AUTO })
  const label = a === START ? 'Gửi hồ sơ' : b === START ? 'Trả bổ sung' : b === END ? 'Phê duyệt' : isBack(flow, a, b) ? 'Trả lại' : 'Đồng ý'
  return { ...flow, links: [...flow.links, { id: uid('m'), from: a, to: b, label }] }
}

const names = (list) => list.map((a) => a.name || '(chưa đặt tên)').join(', ')
const Faces = ({ list }) => (
  <span className="flow-faces">
    {list.slice(0, 3).map((a) => (
      <Avatar key={a.id} name={a.name} size={20} />
    ))}
  </span>
)

function Canvas({ title, flow, sel, setSel, edit: change, locked, bad }) {
  const scroll = useRef(null)
  const board = useRef(null)
  // { id, dx, dy }: đang kéo thẻ; { from, x, y }: đang kéo dây nối mới
  // { link, pts, x0, y0 } kèm seg: đang kéo đoạn thứ seg của mũi tên, end ('from' | 'to'): kéo đầu mũi tên, không kèm gì: dời chữ
  // t: mã của lần kéo, để cả lần kéo là một bước hoàn tác
  const [drag, setDrag] = useState(null)
  const edit = (next) => change(next, drag?.t)
  const [dropOn, setDropOn] = useState(null) // thẻ đang được thả người duyệt vào
  const order = orderOf(flow).map((s) => s.id)
  const lines = routes(flow)
  const corners = Object.values(lines).flatMap((l) => l.pts)
  const width = Math.max(...flow.steps.map((s) => s.x + W + 40), ...corners.map((p) => p[0] + 40))
  const height = Math.max(520, ...flow.steps.map((s) => s.y + H + 60), ...corners.map((p) => p[1] + 40))
  // cỡ hiển thị: vừa bề ngang khung, không nhỏ hơn 70% cho còn đọc được. Không tính lại khi đang kéo để sơ đồ khỏi nhảy
  const [zoom, setZoom] = useState(1)
  const fit = () => {
    const room = scroll.current.offsetWidth - 16 // chừa thanh cuộn
    const z = Math.min(1, Math.max(0.7, Math.floor((room / width) * 100) / 100))
    setZoom(z)
    return z
  }
  useEffect(() => {
    scroll.current.scrollLeft = stepOf(flow, START).x * fit() - scroll.current.clientWidth / 2
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })
  // thẻ vừa thêm nằm ngoài khung nhìn thì cuộn đến
  useEffect(() => {
    board.current.querySelector('.flow-card.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [flow.steps.length])
  const at = (e) => {
    const r = board.current.getBoundingClientRect()
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
  }
  const moveTo = (id, x, y) => edit(patch(flow, 'steps', id, { x: Math.max(W + 20, Math.round(x / 20) * 20), y: Math.max(H + 20, Math.round(y / 20) * 20) }))
  const grab = (e, s) => {
    e.stopPropagation()
    setSel(s.id)
    if (locked || e.button) return
    const p = at(e)
    board.current.setPointerCapture(e.pointerId)
    setDrag({ t: e.timeStamp, id: s.id, dx: p.x - s.x, dy: p.y - s.y })
  }
  const pull = (e, s) => {
    e.stopPropagation()
    board.current.setPointerCapture(e.pointerId)
    setSel(s.id)
    setDrag({ from: s.id, ...at(e) })
  }
  const over = (s) => Math.abs(s.x - drag.x) < W + 12 && Math.abs(s.y - drag.y) < H + 12
  const pulled = drag?.end && flow.links.find((l) => l.id === drag.link)
  const hit = drag?.from ? flow.steps.find((s) => s.id !== drag.from && over(s)) : pulled && flow.steps.find((s) => s.id !== pulled[drag.end] && over(s) && relink(flow, pulled, drag.end, s.id))
  const ends = (l) => [stepOf(flow, l.from), stepOf(flow, l.to)]
  const putLine = (l, pts) => edit(patch(flow, 'links', l.id, { line: toLine(pts, ...ends(l)) }))
  const grabLine = (e, l, part) => {
    e.stopPropagation()
    setSel(l.id)
    if (locked || e.button) return
    board.current.setPointerCapture(e.pointerId)
    const p = at(e)
    setDrag({ t: e.timeStamp, link: l.id, pts: lines[l.id].pts, x0: p.x, y0: p.y, ...p, ...part })
  }
  // Dời một đầu mũi tên dọc viền thẻ đang bám; sang cạnh khác thì nối lại đường
  const moveEnd = (l, end, pts, p) => {
    const [a, b] = ends(l)
    const old = toLine(pts, a, b)
    const grip = gripAt(end === 'from' ? a : b, p)
    const far = end === 'from' ? old.to : old.from
    const side = (g) => Math.abs(g[0]) === W
    // gần thẳng hàng với đầu kia thì bắt vào cho thẳng
    const k = side(grip) ? 1 : 0
    const gap = (end === 'from' ? pts.at(-1) : pts[0])[k] - (end === 'from' ? [a.x, a.y] : [b.x, b.y])[k] - grip[k]
    if (side(grip) === side(far) && Math.abs(gap) < 8) grip[k] += gap
    putLine(l, drawn({ ...old, [end]: grip, via: side(grip) === side(old[end]) ? old.via : [] }, a, b, flow.steps))
  }
  const dragLine = (p) => {
    const l = flow.links.find((x) => x.id === drag.link)
    if (!l || (!drag.moving && Math.hypot(p.x - drag.x0, p.y - drag.y0) < 5)) return
    setDrag({ ...drag, ...p, moving: true })
    if (drag.end) return moveEnd(l, drag.end, drag.pts, p)
    if (drag.seg == null) return edit(patch(flow, 'links', l.id, { tag: ratioAt(lines[l.id].pts, p) }))
    const { pts, seg } = drag
    putLine(l, slide(pts, seg, pts[seg][1] === pts[seg + 1][1] ? pts[seg][1] + p.y - drag.y0 : pts[seg][0] + p.x - drag.x0, ...ends(l)))
  }
  const arrow = (e) => ({ ArrowUp: [0, -10], ArrowDown: [0, 10], ArrowLeft: [-10, 0], ArrowRight: [10, 0] })[e.key]
  const keyLine = (e, l, { seg, end }) => {
    const d = arrow(e)
    if (!d || locked) return
    e.preventDefault()
    const { pts } = lines[l.id]
    if (seg != null) {
      const k = pts[seg][1] === pts[seg + 1][1] ? 1 : 0
      return putLine(l, slide(pts, seg, pts[seg][k] + d[k], ...ends(l)))
    }
    if (!end) return edit(patch(flow, 'links', l.id, { tag: ratioAt(pts, { x: lines[l.id].x + d[0], y: lines[l.id].y + d[1] }) }))
    const s = stepOf(flow, l[end])
    const [x, y] = end === 'from' ? pts[0] : pts.at(-1)
    // phím dọc theo cạnh thì trượt, phím hướng ra cạnh khác thì sang cạnh đó
    const along = Math.abs(x - s.x) === W ? d[1] : d[0]
    moveEnd(l, end, pts, along ? { x: x + d[0], y: y + d[1] } : { x: s.x + d[0] * W, y: s.y + d[1] * H })
  }
  const onMove = (e) => {
    if (!drag) return
    const p = at(e)
    if (drag.from) return setDrag({ ...drag, ...p })
    if (drag.link) return dragLine(p)
    const s = stepOf(flow, drag.id)
    // nhích vài điểm ảnh khi bấm chọn thì chưa coi là kéo
    if (drag.moving || Math.hypot(p.x - drag.dx - s.x, p.y - drag.dy - s.y) > 6) {
      if (!drag.moving) setDrag({ ...drag, moving: true })
      moveTo(drag.id, p.x - drag.dx, p.y - drag.dy)
    }
  }
  const onUp = () => {
    if (hit && drag.end) {
      const l = { ...pulled, ...relink(flow, pulled, drag.end, hit.id) }
      const [a, b] = ends(l)
      const old = toLine(drag.pts, ...ends(pulled))
      edit(patch(flow, 'links', l.id, { ...l, line: toLine(drawn({ ...old, [drag.end]: gripAt(hit, drag), via: [] }, a, b, flow.steps), a, b) }))
    } else if (hit) {
      const next = connect(flow, drag.from, hit.id)
      if (next) edit(next)
    }
    setDrag(null)
  }
  const onKey = (e, s) => {
    const d = { ArrowUp: [0, -20], ArrowDown: [0, 20], ArrowLeft: [-20, 0], ArrowRight: [20, 0] }[e.key]
    if (e.key === 'Enter' || e.key === ' ') setSel(s.id)
    else if (!d || locked) return
    else moveTo(s.id, s.x + d[0], s.y + d[1])
    e.preventDefault()
  }
  const drop = (e, s) => {
    e.preventDefault()
    setDropOn(null)
    const next = assign(flow, s, e.dataTransfer.getData('text/plain'))
    if (next) edit(next)
  }
  const source = drag?.from && stepOf(flow, drag.from)
  const picked = flow.actors.some((a) => a.id === sel)
  const chosen = flow.links.find((l) => l.id === sel)
  const toneOf = (l) => ([l.from, l.id].includes(sel) ? 'on' : isBack(flow, l.from, l.to) ? 'back' : 'next')
  return (
    <div className="flow-view-port">
      <div className="flow-scroll" ref={scroll}>
        <div className="flow-sheet" style={{ minWidth: width * zoom, height: height * zoom }}>
          <div ref={board} className="flow-canvas" style={{ width: `${100 / zoom}%`, height, transform: `scale(${zoom})` }} role="group" aria-label={`Sơ đồ quy trình ${title}`} onPointerDown={() => setSel(null)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
            <svg className="flow-lines" aria-hidden="true">
              <defs>
                {['next', 'back', 'on'].map((k) => (
                  <marker key={k} id={`flow-tip-${k}`} className={k} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                    <path d="M1,1 L9,5 L1,9 z" />
                  </marker>
                ))}
              </defs>
              {flow.links.map((l) => (
                <path key={l.id} d={lines[l.id].d} className={toneOf(l)} markerEnd={`url(#flow-tip-${toneOf(l)})`} />
              ))}
              {/* vùng bấm rộng hơn nét vẽ; mũi tên đang chọn nằm trên cùng */}
              {[...flow.links.filter((l) => l !== chosen), ...(chosen ? [chosen] : [])].flatMap((l) =>
                lines[l.id].pts.slice(1).map((q, i) => {
                  const p = lines[l.id].pts[i]
                  return <line key={`${l.id}-${i}`} className={locked ? '' : p[1] === q[1] ? 'flat' : 'tall'} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} onPointerDown={(e) => grabLine(e, l, { seg: i })} />
                }),
              )}
              {source && <path className="pull" d={`M${source.x},${source.y + H} L${drag.x},${drag.y}`} />}
            </svg>
            {flow.links.map((l) => (
              <button type="button" key={l.id} className={`flow-tag ${toneOf(l)}`} style={{ left: lines[l.id].x, top: lines[l.id].y }} title={l.label} aria-label={`Nút ${l.label || '(chưa đặt tên)'}: từ ${stepOf(flow, l.from).name} đến ${stepOf(flow, l.to).name}`} onPointerDown={(e) => grabLine(e, l)} onKeyDown={(e) => keyLine(e, l, {})} onClick={() => setSel(l.id)}>
                {l.label || '(chưa đặt tên)'}
              </button>
            ))}
            {flow.steps.map((s) => {
              const who = actorsOf(flow, s)
              const doers = doersOf(flow, s)
              const todo = (s.checks || []).filter((c) => c.text.trim()).length
              const cls = [
                s.id === START ? 'start' : s.id === END ? 'end' : '',
                sel === s.id && 'on',
                bad.has(s.id) && 'bad',
                (hit?.id === s.id || dropOn === s.id) && 'hit',
                picked && ([...who, ...doers].some((a) => a.id === sel) ? 'mine' : 'dim'),
                drag?.id === s.id && drag.moving && 'moving',
              ]
              return (
                <div
                  key={s.id}
                  className={`flow-card ${cls.filter(Boolean).join(' ')}`}
                  style={{ left: s.x - W, top: s.y - H, width: 2 * W, height: 2 * H }}
                  tabIndex={0}
                  role="button"
                  aria-label={[
                    `Bước: ${s.name}`,
                    doers.length && `Người làm: ${names(doers)}, cần ý kiến của ${needText(s)}`,
                    who.length && `${s.id === START ? 'Người gửi' : 'Người duyệt'}: ${names(who)}`,
                    s.days && `Hạn ${s.days} ngày`,
                    s.guide && 'Có hướng dẫn',
                    todo && `${todo} việc phải kiểm`,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                  aria-pressed={sel === s.id}
                  onPointerDown={(e) => grab(e, s)}
                  onKeyDown={(e) => onKey(e, s)}
                  onDragOver={(e) => !locked && ![START, END].includes(s.id) && (e.preventDefault(), setDropOn(s.id))}
                  onDragLeave={() => setDropOn(null)}
                  onDrop={(e) => drop(e, s)}
                >
                  <div className="flow-lead">
                    <span className="flow-no">{s.id === END ? <Check size={17} /> : order.includes(s.id) ? order.indexOf(s.id) + 1 : '?'}</span>
                    {(s.guide || todo > 0 || s.fix) && (
                      <span className="flow-signs" title={[FIX[s.fix], s.guide && 'Có hướng dẫn', todo && `${todo} việc phải kiểm`].filter(Boolean).join(', ')}>
                        {s.fix && <Wrench size={12} />}
                        {s.guide && <BookOpen size={12} />}
                        {todo > 0 && (
                          <>
                            <ListChecks size={13} /> {todo}
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="flow-text">
                    <b title={s.name}>{s.name || '(chưa đặt tên)'}</b>
                    {doers.length > 0 && (
                      <div className="flow-meta" title={`Người làm: ${names(doers)}. Cần ý kiến của ${needText(s)}`}>
                        <PenLine size={13} />
                        <Faces list={doers} />
                        {doers.length > 3 && <span>+{doers.length - 3}</span>}
                        {doers.length === 1 && <span className="ellipsis">{doers[0].name}</span>}
                        <span className={doers.length > 1 ? 'ellipsis' : 'flow-need'}>{needText(s)}</span>
                      </div>
                    )}
                    <div className="flow-meta">
                      {doers.length > 0 && (who.length ? <Stamp size={13} /> : <ArrowRight size={13} />)}
                      {s.id === END ? (
                        <span>Hồ sơ đã phê duyệt</span>
                      ) : who.length ? (
                        <>
                          <Faces list={who} />
                          <span className="ellipsis" title={`${s.id === START ? 'Người gửi' : 'Người duyệt'}: ${names(who)}`}>
                            {who.length > 1 ? `Một trong ${who.length} bên` : who[0].name}
                          </span>
                        </>
                      ) : doers.length ? (
                        <span className="ellipsis" title="Đủ người đồng ý thì hồ sơ tự chuyển bước">
                          Tự chuyển bước
                        </span>
                      ) : (
                        <span className="flow-none">Chưa có người làm</span>
                      )}
                      {s.days && (
                        <span className="flow-days">
                          <Clock size={12} /> {s.days} ngày
                        </span>
                      )}
                    </div>
                  </div>
                  {!locked && s.id !== END && (
                    <span className="flow-port" title="Kéo sang thẻ khác để nối" onPointerDown={(e) => pull(e, s)}>
                      <Plus size={12} />
                    </span>
                  )}
                </div>
              )
            })}
            {chosen && !locked && <Grips line={lines[chosen.id]} grab={(e, part) => grabLine(e, chosen, part)} onKey={(e, part) => keyLine(e, chosen, part)} />}
          </div>
        </div>
      </div>
      <div className="flow-zoom" role="group" aria-label="Cỡ sơ đồ">
        <button type="button" aria-label="Thu nhỏ" title="Thu nhỏ" disabled={zoom <= 0.5} onClick={() => setZoom(Math.max(0.5, zoom - 0.1))}>
          <Minus size={14} />
        </button>
        <button type="button" title="Vừa khung" aria-label={`Đang xem ${Math.round(zoom * 100)}%, bấm để vừa khung`} onClick={fit}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" aria-label="Phóng to" title="Phóng to" disabled={zoom >= 1.5} onClick={() => setZoom(Math.min(1.5, zoom + 0.1))}>
          <Plus size={14} />
        </button>
      </div>
    </div>
  )
}

// Các nút kéo của mũi tên đang chọn: nút tròn ở hai đầu, nút dài ở giữa từng đoạn
function Grips({ line: { pts, x, y }, grab, onKey }) {
  const grip = (part, cls, left, top, label) => (
    <button type="button" key={part.end || part.seg} className={`flow-grip ${cls}`} style={{ left, top }} title={label} aria-label={label} onPointerDown={(e) => grab(e, part)} onKeyDown={(e) => onKey(e, part)} />
  )
  return (
    <>
      {pts.slice(1).map((q, seg) => {
        const p = pts[seg]
        const size = Math.hypot(p[0] - q[0], p[1] - q[1])
        if (size < 30) return null
        const mid = [0.5, 0.25, 0.75].map((r) => [p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r])
        const [left, top] = mid.find((m) => Math.abs(m[0] - x) > 70 || Math.abs(m[1] - y) > 20) || mid[0] // tránh chữ
        return p[1] === q[1] ? grip({ seg }, 'flat', left, top, 'Kéo đoạn này lên, xuống') : grip({ seg }, 'tall', left, top, 'Kéo đoạn này sang trái, phải')
      })}
      {grip({ end: 'from' }, 'end', ...pts[0], 'Kéo điểm đầu sang cạnh khác hoặc thẻ khác')}
      {grip({ end: 'to' }, 'end', ...pts.at(-1), 'Kéo đầu mũi tên sang cạnh khác hoặc thẻ khác')}
    </>
  )
}

// ---------- khung bên phải ----------
// Kỳ đã chốt: chỉ xem
function Viewer({ flow, sel }) {
  const { state } = useStore()
  const step = stepOf(flow, sel)
  const actor = flow.actors.find((a) => a.id === sel)
  if (!step && !actor) return <p className="muted small">Kỳ đã chốt nên chỉ xem được sơ đồ. Bấm vào thẻ bước hoặc người tham gia để xem chi tiết.</p>
  const doers = step ? doersOf(flow, step) : []
  const who = step ? actorsOf(flow, step) : []
  const rows = actor
    ? [
        ['Là ai', whoText(state, actor)],
        ['Danh sách', actor.who === 'people' && actor.people.map((id) => state.people.find((p) => p.id === id)?.name || '(đã xóa)').join(', ')],
      ]
    : [
        ['Số ngày xử lý', step.days],
        ['Người làm, góp ý', doers.length > 0 && `${names(doers)} (cần ý kiến của ${needText(step)})`],
        [step.id === START ? 'Người gửi' : 'Người duyệt, chuyển bước', who.length ? names(who) : doers.length > 0 && 'Không có, đủ người đồng ý thì hồ sơ tự chuyển bước'],
        ['Người đã làm hồ sơ', step.self && 'Được xử lý bước này'],
        ['Hướng dẫn', step.guide],
        ['Việc phải kiểm', step.checks?.map((c) => `• ${c.text}`).join('\n')],
        [
          'Xong bước này thì',
          flow.links
            .filter((l) => l.from === step.id)
            .map((l) => `${l.label} → ${stepOf(flow, l.to).name}${l.note ? ' (bắt buộc ghi ý kiến)' : ''}`)
            .join('\n'),
        ],
      ]
  return (
    <>
      <h3>{(step || actor).name}</h3>
      <dl className="flow-view">
        {rows
          .filter(([, text]) => text)
          .map(([label, text]) => (
            <div key={label}>
              <dt className="field-label">{label}</dt>
              <dd className="rp-text">{text}</dd>
            </div>
          ))}
      </dl>
    </>
  )
}

function Inspector({ flow, sel, setSel, edit }) {
  const step = stepOf(flow, sel)
  const actor = flow.actors.find((a) => a.id === sel)
  const link = flow.links.find((l) => l.id === sel)
  const drop = () => {
    edit(remove(flow, sel))
    setSel(null)
  }
  if (step) return <StepForm {...{ flow, step, edit, drop }} />
  if (actor) return <ActorForm {...{ flow, actor, edit, drop }} />
  if (link) return <LinkForm {...{ flow, link, edit, setSel }} />
  return (
    <>
      <h3>Cách vẽ</h3>
      <ul className="small flow-help">
        <li>
          <MousePointerClick size={16} /> Bấm vào thẻ bước hoặc người tham gia để sửa.
        </li>
        <li>
          <Move size={16} /> Kéo thẻ để dời chỗ, bấm Sắp xếp để thẳng hàng lại.
        </li>
        <li>
          <Spline size={16} /> Kéo dấu cộng dưới thẻ sang thẻ khác để nối. Mỗi mũi tên là một nút bấm ở bước đó.
        </li>
        <li>
          <PenLine size={16} /> Bấm vào một mũi tên rồi kéo để uốn đường, đổi chỗ bám, dời chữ.
        </li>
        <li>
          <UserPlus size={16} /> Kéo người tham gia thả vào thẻ bước để thêm người duyệt. Người góp ý thì thêm trong khung sửa bước.
        </li>
      </ul>
    </>
  )
}

// Một nhóm người của bước. other: tên ngắn của nhóm kia, onMove: chuyển một người sang nhóm đó
function Group({ flow, title, ids, other, onChange, onMove, children }) {
  const left = flow.actors.filter((a) => !ids.includes(a.id))
  return (
    <fieldset className="flow-choose">
      <legend className="field-label">{title}</legend>
      {flow.actors
        .filter((a) => ids.includes(a.id))
        .map((a) => (
          <div key={a.id} className="flow-member">
            <Avatar name={a.name} size={22} />
            <span className="grow">{a.name || '(chưa đặt tên)'}</span>
            <button type="button" className="link-btn" aria-label={`Sang ${other}: ${a.name}`} onClick={() => onMove(a.id)}>
              Sang {other}
            </button>
            <button type="button" className="icon-btn subtle" aria-label={`Bỏ ${a.name} khỏi nhóm ${title}`} onClick={() => onChange(ids.filter((x) => x !== a.id))}>
              <X size={14} />
            </button>
          </div>
        ))}
      {left.length > 0 && (
        <Select aria-label={`Thêm vào nhóm ${title}`} value="" onChange={(e) => e.target.value && onChange([...ids, e.target.value])}>
          <option value="">+ Thêm người…</option>
          <Options items={left} />
        </Select>
      )}
      {children}
    </fieldset>
  )
}

// Chữ trên nút, nơi đến và bắt buộc ghi ý kiến của một mũi tên
function LinkFields({ flow, link: l, edit, drop }) {
  const put = (p) => edit(patch(flow, 'links', l.id, p))
  return (
    <div className="flow-out">
      <div className="row-gap">
        <input aria-label="Chữ trên nút" placeholder="Chữ trên nút" className="grow" value={l.label} maxLength={200} onChange={(e) => put({ label: e.target.value })} />
        <button type="button" className="icon-btn subtle" aria-label={`Xóa lối ra ${l.label}`} onClick={drop}>
          <Trash2 size={14} />
        </button>
      </div>
      <Select aria-label="Chuyển đến bước" value={l.to} onChange={(e) => put(relink(flow, l, 'to', e.target.value))}>
        <Options items={flow.steps.filter((s) => s.id === l.to || relink(flow, l, 'to', s.id)).map((s) => [s.id, `Đến: ${s.name}`])} />
      </Select>
      {l.from !== START && l.to !== START && (
        <label className="flow-check">
          <input type="checkbox" checked={!!l.note} onChange={(e) => put({ note: e.target.checked || undefined })} /> Bắt buộc ghi ý kiến
        </label>
      )}
    </div>
  )
}

function LinkForm({ flow, link, edit, setSel }) {
  const drop = () => {
    edit({ ...flow, links: flow.links.filter((l) => l !== link) })
    setSel(null)
  }
  return (
    <>
      <h3>Mũi tên</h3>
      <p className="muted small">
        Từ bước{' '}
        <button type="button" className="link-btn" onClick={() => setSel(link.from)}>
          {stepOf(flow, link.from).name || '(chưa đặt tên)'}
        </button>
      </p>
      <LinkFields {...{ flow, link, edit, drop }} />
      <ul className="small flow-help">
        <li>
          <Spline size={16} /> Kéo từng đoạn để uốn đường. Kéo đoạn sát thẻ ra xa thì đường gấp thêm khúc.
        </li>
        <li>
          <Move size={16} /> Kéo nút tròn ở hai đầu sang cạnh khác của thẻ, hoặc thả sang thẻ khác để nối lại.
        </li>
        <li>
          <PenLine size={16} /> Kéo chữ để dời dọc theo đường.
        </li>
      </ul>
      <button type="button" className="btn sm" disabled={!link.line && link.tag == null} onClick={() => edit(patch(flow, 'links', link.id, AUTO))}>
        <Wand2 size={14} /> Tự vẽ lại đường này
      </button>
    </>
  )
}

function StepForm({ flow, step, edit, drop }) {
  const [fresh, setFresh] = useState(null) // việc phải kiểm vừa thêm, đặt con trỏ vào đó
  const set = (p) => edit(patch(flow, 'steps', step.id, p))
  const links = flow.links.filter((l) => l.from === step.id)
  const fixed = step.id === START || step.id === END
  const targets = flow.steps.filter((s) => s.id !== step.id)
  const free = targets.filter((s) => !links.some((l) => l.to === s.id))
  const { actors, doers = [], checks = [], need } = step
  const addCheck = () => {
    if (checks.length >= 20) return
    const id = uid('k')
    set({ checks: [...checks, { id, text: '' }] })
    setFresh(id)
  }
  return (
    <>
      <h3>{step.id === START ? 'Bước đầu' : step.id === END ? 'Bước cuối' : 'Bước'}</h3>
      <Field label="Tên bước *">
        <input value={step.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      {step.id === START && <p className="muted small">Trưởng đơn vị chủ trì chấm, rồi gửi khi đủ kết quả và căn cứ. Gửi rồi thì kết quả bị khóa.</p>}
      {step.id === END && <p className="muted small">Hồ sơ đến đây là đã phê duyệt và tính vào kết quả của kỳ.</p>}
      {!fixed && (
        <>
          <Field label="Số ngày xử lý" hint="Tính từ lúc hồ sơ đến bước này. Bỏ trống: không đặt hạn.">
            <input type="number" min={1} max={365} value={step.days ?? ''} onChange={(e) => set({ days: Math.min(365, Math.max(0, Math.trunc(e.target.value))) || undefined })} />
          </Field>
          <Group flow={flow} title="Người làm, góp ý" ids={doers} other="duyệt" onChange={(ids) => set({ doers: ids })} onMove={(id) => set({ doers: doers.filter((x) => x !== id), actors: [...new Set([...actors, id])] })}>
            {doers.length > 0 ? (
              <div className="flow-needs">
                <Field label="Cần ý kiến của">
                  <Select value={typeof need === 'number' ? 'n' : need || ''} onChange={(e) => set({ need: e.target.value === 'n' ? 2 : e.target.value || undefined })}>
                    <option value="">Một người</option>
                    <option value="n">Đủ N người</option>
                    <option value="all">Tất cả</option>
                    <option value="each">Mỗi bên một người</option>
                  </Select>
                </Field>
                {typeof need === 'number' && (
                  <Field label="Số người">
                    <DraftInput type="number" min={1} max={60} value={need} onSave={(v) => set({ need: Math.min(60, Math.max(1, Math.trunc(v))) })} />
                  </Field>
                )}
              </div>
            ) : (
              <div className="muted small">Ghi Đồng ý hoặc Không đồng ý, không tự chuyển hồ sơ. Không cần góp ý thì bỏ trống.</div>
            )}
          </Group>
          <Group flow={flow} title="Người duyệt, chuyển bước" ids={actors} other="góp ý" onChange={(ids) => set({ actors: ids })} onMove={(id) => set({ actors: actors.filter((x) => x !== id), doers: [...new Set([...doers, id])] })}>
            <div className="muted small">
              {actors.length
                ? `${doers.length ? 'Đủ ý kiến ở trên thì người duyệt chuyển được hồ sơ đi tiếp. ' : ''}Nhiều người duyệt thì một người bấm là xong bước.`
                : doers.length
                  ? 'Không có người duyệt: đủ người đồng ý là hồ sơ tự chuyển bước. Có người không đồng ý thì Phòng QLCL hoặc Ban Giám đốc quyết định.'
                  : 'Bước cần có người duyệt hoặc người góp ý.'}
            </div>
          </Group>
          <label className="flow-check">
            <input type="checkbox" checked={!!step.self} onChange={(e) => set({ self: e.target.checked || undefined })} /> Cho phép người đã chấm, duyệt minh chứng hoặc gửi hồ sơ xử lý bước này
          </label>
          <Field label="Khắc phục tiêu chí Không đạt" hint={step.fix && 'Chưa xong phần này thì hồ sơ chưa đi tiếp được.'}>
            <Select value={step.fix || ''} onChange={(e) => set({ fix: e.target.value || undefined })}>
              <option value="">Bước này không xử lý khắc phục</option>
              <Options items={Object.entries(FIX)} />
            </Select>
          </Field>
          <Field label="Hướng dẫn làm bước này">
            <textarea rows={3} maxLength={2000} value={step.guide || ''} placeholder="VD: Đối chiếu từng minh chứng với tiêu chí, ghi rõ chỗ thiếu" onChange={(e) => set({ guide: e.target.value || undefined })} />
          </Field>
          <fieldset className="flow-choose">
            <legend className="field-label">Việc phải kiểm</legend>
            {checks.map((c, i) => (
              <div key={c.id} className="row-gap">
                <input
                  className="grow"
                  aria-label={`Việc phải kiểm ${i + 1}`}
                  placeholder="VD: Đủ chữ ký trưởng khoa"
                  maxLength={200}
                  autoFocus={c.id === fresh}
                  value={c.text}
                  onChange={(e) => set({ checks: checks.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)) })}
                  onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && c.text.trim() && addCheck()}
                />
                <button type="button" className="icon-btn subtle" aria-label={`Xóa việc phải kiểm ${i + 1}`} onClick={() => set({ checks: checks.filter((x) => x.id !== c.id) })}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {checks.length < 20 && (
              <button type="button" className="btn sm ghost" onClick={addCheck}>
                <Plus size={14} /> Thêm việc phải kiểm
              </button>
            )}
            {checks.length > 0 && <div className="muted small">Phải đánh dấu đủ các việc này thì hồ sơ mới đi tiếp.</div>}
          </fieldset>
        </>
      )}
      {step.id !== END && (
        <fieldset className="flow-outs">
          <legend className="field-label">Xong bước này thì</legend>
          {links.map((l) => (
            <LinkFields key={l.id} {...{ flow, link: l, edit }} drop={() => edit({ ...flow, links: flow.links.filter((x) => x.id !== l.id) })} />
          ))}
          {free.length > 0 && !(step.id === START && links.length) && (
            <Select aria-label="Thêm lối ra" value="" onChange={(e) => e.target.value && edit(connect(flow, step.id, e.target.value))}>
              <option value="">+ Thêm lối ra…</option>
              <Options items={free} />
            </Select>
          )}
        </fieldset>
      )}
      {!fixed && (
        <button type="button" className="btn sm danger" onClick={drop}>
          <Trash2 size={14} /> Xóa bước
        </button>
      )}
    </>
  )
}

function ActorForm({ flow, actor, edit, drop }) {
  const { state } = useStore()
  const set = (p) => edit(patch(flow, 'actors', actor.id, p))
  const people = state.people.filter((p) => p.role !== 'sysadmin')
  const gone = actor.who === 'people' ? actor.people.filter((id) => !people.some((p) => p.id === id)) : []
  return (
    <>
      <h3>Người tham gia</h3>
      <Field label="Tên trên sơ đồ *">
        <input value={actor.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} placeholder="VD: Hội đồng QLCL" />
      </Field>
      <Field label="Là ai">
        <Select value={actor.who} onChange={(e) => set({ who: e.target.value, unit: undefined, people: e.target.value === 'people' ? [] : undefined })}>
          <Options items={Object.entries(WHO)} />
        </Select>
      </Field>
      {actor.who === 'head' && (
        <Field label="Khoa, phòng *">
          <Select value={actor.unit || ''} onChange={(e) => set({ unit: e.target.value || undefined })}>
            <option value="">— Chọn khoa, phòng —</option>
            <Options items={state.units} />
          </Select>
        </Field>
      )}
      {actor.who === 'people' && <PeoplePicker label="Chọn người *" people={people} units={state.units} value={actor.people} onChange={(ids) => set({ people: ids })} />}
      {gone.length > 0 && (
        <div className="callout small warn-callout">
          {gone.length} người đã chọn không còn nhận việc được.{' '}
          <button type="button" className="link-btn" onClick={() => set({ people: actor.people.filter((id) => !gone.includes(id)) })}>
            Gỡ khỏi danh sách
          </button>
        </div>
      )}
      <button type="button" className="btn sm danger" onClick={drop}>
        <Trash2 size={14} /> Xóa người này
      </button>
    </>
  )
}
