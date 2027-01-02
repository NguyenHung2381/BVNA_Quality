import { useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, CheckCircle2, Circle, Clock } from 'lucide-react'
import { useStore, useMe, canManageAll, assignmentOf, saveBlock, unitName } from '../store'
import { DOC_STATUS } from './Documents'
import { PHASES, ROUND_PLAN, STANDARDS, TCCS_VERSION, phaseDue, phaseOf } from '../data/catalog'
import { belowStandard, fmtDate, daysLeft, passIssue, passOf, pct, standardStats } from '../lib/rules'
import { isOwnMilestone, milestoneStats, ownRoundOf, roundOf } from '../lib/roadmap'
import { Table } from '../components/DataTable'
import { ask, say, Empty, Modal, DateInput, Field, Progress, Options, ModalFoot, PageHead, Select, need } from '../components/ui'
import { RoundFields, RoundModal } from '../components/Rounds'
import Trainings from '../components/Trainings'
import TaskModal, { newTask } from '../components/TaskModal'

const MS = { todo: 'Chưa thực hiện', doing: 'Đang thực hiện', done: 'Hoàn thành' }

export default function Roadmap() {
  const { state, api } = useStore()
  const me = useMe()
  const [edit, setEdit] = useState(null)
  const [task, setTask] = useState(null)
  const [round, setRound] = useState(null)
  const [training, setTraining] = useState(false)
  const stats = useMemo(() => milestoneStats(state), [state])
  const assess = state.assessments[state.activeRoundId] || {}

  // Theo dõi hạn ban hành văn bản Mức 1 theo mức ưu tiên
  const prio = useMemo(
    () =>
      [1, 2, 3].map((p) => {
        const stds = STANDARDS.filter((s) => assignmentOf(state, s.code).priority === p && assignmentOf(state, s.code).applicable)
        let total = 0,
          dat = 0,
          passStd = 0
        for (const s of stds) {
          const st = standardStats(s, assess, state.overrides, state.activeRoundId, passOf(state.rounds.find((r) => r.id === state.activeRoundId)))
          total += st.lv[1].total
          dat += st.lv[1].dat
          if (!belowStandard(st.quality)) passStd++
        }
        return { p, stds: stds.length, total, dat, passStd }
      }),
    [state, assess],
  )
  // Điền sẵn theo Kế hoạch, sao chép kết quả từ kỳ tự đánh giá gần nhất
  const planRound = (id) =>
    setRound({ kind: '', scope: 'Toàn viện', basis: '', version: TCCS_VERSION, ...ROUND_PLAN[id], milestone: id, copyFrom: state.rounds.findLast((r) => r.kind !== 'assign')?.id || '' })
  const docsIssued = state.documents.filter((d) => d.status === 'issued').length

  return (
    <div className="page">
      <PageHead title="Lộ trình triển khai 2027 – 2030" sub="Theo mục Tiến độ thực hiện của Kế hoạch triển khai TCCS 01:2026/BYT.">
        {canManageAll(me) && (
          <button className="btn primary" onClick={() => setEdit({ title: '', owner: '', due: '', label: '', status: 'todo', note: '' })}>
            <Plus size={16} /> Thêm mốc
          </button>
        )}
      </PageHead>

      <div className="grid-3">
        {prio.map((x) => (
          <section key={x.p} className="card">
            <h3>
              Ưu tiên {x.p} · {x.stds} tiêu chuẩn
            </h3>
            <div className="muted small">Hạn ban hành văn bản Mức 1: {fmtDate(phaseDue(state, phaseOf(1, x.p)))}</div>
            <div className="big-num">{pct(x.total ? x.dat / x.total : 0)}</div>
            <Progress value={x.total ? x.dat / x.total : 0} tone="good" />
            <div className="small muted">
              {x.dat}/{x.total} tiêu chí Mức 1 Đạt · {x.passStd}/{x.stds} tiêu chuẩn đạt Mức Tiêu chuẩn
            </div>
          </section>
        ))}
      </div>

      <section className="card">
        {state.milestones.length > 0 && <p className="muted small">Mốc có đợt đánh giá riêng thì tính theo đợt đó. Các mốc khác, và mốc chưa lập kỳ, tính theo kỳ đang chọn: {state.rounds.find((r) => r.id === state.activeRoundId)?.name || 'chưa có kỳ'}.</p>}
        {!state.milestones.length && <Empty title="Chưa có mốc nào" />}
        <div className="timeline">
          {state.milestones.map((m) => {
            const d = daysLeft(m.due)
            const late = m.status !== 'done' && d < 0
            const Icon = m.status === 'done' ? CheckCircle2 : m.status === 'doing' ? Clock : Circle
            return (
              <div key={m.id} className={`tl-item st-${m.status} ${late ? 'late' : ''}`}>
                <div className="tl-dot">
                  <Icon size={18} />
                </div>
                <div className="tl-body">
                  <div className="tl-when">
                    {m.label || fmtDate(m.due)}
                    {late && <span className="tone-text-critical"> · trễ {-d} ngày</span>}
                    {!late && m.status !== 'done' && d <= 45 && <span className="tone-text-warning-ink"> · còn {d} ngày</span>}
                  </div>
                  <div className="tl-title">{m.title}</div>
                  <div className="muted small">
                    Chủ trì: {m.owner || 'chưa ghi'} · {MS[m.status]}
                    {m.note && ` · ${m.note}`}
                  </div>
                  {m.docIds?.length > 0 && (
                    <ul className="tl-docs small">
                      {m.docIds.map((id) => state.documents.find((x) => x.id === id)).filter(Boolean).map((x) => (
                        <li key={x.id}>
                          {x.title}
                          <span className="muted">
                            {x.number && `, số ${x.number}`}
                            {x.issuedAt && `, ngày ${fmtDate(x.issuedAt)}`}, {DOC_STATUS[x.status].toLowerCase()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {stats[m.id] && <MilestoneProgress x={stats[m.id]} />}
                  {m.id === 'm2' && (
                    <button className="btn sm" onClick={() => setTraining(true)}>
                      Buổi tập huấn ({m.sessions?.length || 0})
                    </button>
                  )}
                  {ROUND_PLAN[m.id] && !roundOf(state, m.id) && (
                    <div className="row-gap wrap small">
                      <span className="muted">Chưa lập kỳ đánh giá cho mốc này, số liệu tạm lấy theo kỳ đang chọn.</span>
                      {canManageAll(me) && (
                        <button className="btn sm" onClick={() => planRound(m.id)}>
                          Lập kỳ
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {canManageAll(me) && (
                  <div className="tl-actions">
                    <button className="btn sm" onClick={() => setTask(newTask(state, { title: m.title, due: m.due }))}>
                      Giao việc
                    </button>
                    <Select aria-label={`Trạng thái: ${m.title || m.name}`} value={m.status} onChange={(e) => api.saveMilestone({ ...m, status: e.target.value }, m)}>
                      <Options items={Object.entries(MS)} />
                    </Select>
                    <button className="icon-btn" onClick={() => setEdit(m)} aria-label="Sửa">
                      <Pencil size={15} />
                    </button>
                    {isOwnMilestone(m.id) && (
                      <button
                        className="icon-btn subtle"
                        aria-label={`Xóa mốc ${m.title}`}
                        onClick={async () => (await ask('Xóa mốc', `Xóa mốc "${m.title}"?${ownRoundOf(state, m.id) ? ` Đợt "${ownRoundOf(state, m.id).name}" của mốc vẫn giữ ở Kỳ đánh giá.` : ''}`, { danger: true })) && api.deleteMilestone(m)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
      <p className="muted small">
        Họp Ban Chỉ đạo báo cáo tiến độ: hằng quý (Phòng QLCL). Dùng mục Báo cáo để xuất báo cáo tiến độ quý. Hiện có {docsIssued} văn bản đã ban hành được đăng ký.
      </p>
      {round && <RoundModal round={round} onClose={() => setRound(null)} />}
      {training && <Trainings milestone={state.milestones.find((m) => m.id === 'm2')} onClose={() => setTraining(false)} />}
      {task && <TaskModal task={task} onClose={() => setTask(null)} />}
      {edit && <MilestoneModal m={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function MilestoneProgress({ x }) {
  const { state, api } = useStore()
  const admin = canManageAll(useMe())
  const round = state.rounds.find((r) => r.id === x.round)
  // nơi làm việc hiển thị theo kỳ đang chọn nên chuyển sang kỳ của mốc trước khi mở
  const pick = () => round && round.id !== state.activeRoundId && api.setActiveRound(round.id)
  return (
    <div className="tl-progress small">
      {x.phase && (
        <div>
          <b>Đợt {x.phase}</b>: {PHASES[x.phase].label}
        </div>
      )}
      {round && (
        <div className="muted">
          Kỳ: {round.name}
          {{ closed: ' (đã chốt)', draft: ' (dự thảo)' }[round.status]}
        </div>
      )}
      <Progress value={x.total ? x.done / x.total : 0} tone="good" />
      <div className="row-gap">
        <span className="muted">
          {x.done}/{x.total} {x.text}
        </span>
        {[...(x.to ? [x] : []), ...(x.more || [])].map((l) => (
          <a key={l.to} href={`#${l.to}`} onClick={pick}>
            {l.action}
          </a>
        ))}
      </div>
      {x.units && (
        <details>
          <summary>Theo đơn vị ({x.units.length})</summary>
          <Table
            rows={x.units}
            rowKey={(u) => u.id || ''}
            cols={[
              { cell: (u) => (!u.id ? 'Chưa xác định đơn vị' : admin ? <a href={`#/unit?u=${u.id}`}>{unitName(state, u.id)}</a> : unitName(state, u.id)) },
              { className: 'nowrap', cell: (u) => `${u.done}/${u.total}` },
            ]}
          />
        </details>
      )}
    </div>
  )
}

const ROUND_KIND = [[null, 'Không'], ['', 'Đánh giá theo mức'], ['assign', 'Phân công']]

function MilestoneModal({ m: init, onClose }) {
  const { state, api } = useStore()
  const [m, setM] = useState(init)
  const [labeled, setLabeled] = useState(false)
  // đổi hạn mà không sửa thời hạn hiển thị thì bỏ chữ cũ, để hiện đúng ngày hạn mới
  const label = labeled || m.due === init.due ? m.label : ''
  const [r, setR] = useState({ kind: null, name: '', start: '', date: '', target: 3, scope: 'Toàn viện', basis: '', version: TCCS_VERSION, copyFrom: state.rounds.findLast((x) => x.kind !== 'assign')?.id || '' })
  const set = (k) => (e) => setM({ ...m, [k]: e.target.value })
  const setRound = (k) => (e) => setR({ ...r, [k]: e.target.value })
  const linked = ownRoundOf(state, init.id)
  const adding = r.kind != null
  // chưa nhập thì tên đợt lấy theo nội dung mốc, hạn lấy theo hạn mốc
  const round = { ...r, name: r.name.trim() || m.title.trim(), date: r.date || m.due, target: Number(r.target), ...(r.kind === 'assign' && { copyFrom: '' }) }
  const badDates = adding && round.start && round.date && round.start > round.date
  return (
    <Modal
      title={init.id ? 'Sửa mốc' : 'Thêm mốc'}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={need(!m.title.trim() && 'nội dung', !m.due && 'hạn') || (badDates ? 'Ngày bắt đầu đang sau hạn' : adding && passIssue(r))}
          onClick={() => {
            const next = { ...m, label }
            const block = saveBlock('milestones', next, init)
            if (block) return say(block)
            api.saveMilestone(next, init, adding ? round : undefined)
            onClose()
          }}
        >
          {adding ? 'Lưu mốc và tạo đợt' : 'Lưu'}
        </ModalFoot>
      }
    >
      <div className="form-grid">
        <Field label="Nội dung *" full>
          <input value={m.title} onChange={set('title')} placeholder="VD: Tự đánh giá giữa năm 2028" autoFocus />
        </Field>
        <Field label="Hạn *">
          <DateInput value={m.due} onChange={set('due')} />
        </Field>
        <Field label="Chủ trì; phối hợp">
          <input value={m.owner} onChange={set('owner')} placeholder="VD: QLCL; các đơn vị" />
        </Field>

        {linked && (
          <div className="full callout-plain">
            Đợt của mốc: <b>{linked.name}</b>. Sửa, mở hoặc chốt ở <a href="#/rounds">Kỳ đánh giá</a>.
          </div>
        )}
        {!linked && isOwnMilestone(init.id) && (
          <div className="full callout-plain">
            <div className="row-between">
              <b>Tạo đợt cho mốc này</b>
              <div className="seg-ctl" role="group" aria-label="Tạo đợt cho mốc này">
                {ROUND_KIND.map(([k, label]) => (
                  <button key={label} type="button" className={r.kind === k ? 'on' : ''} aria-pressed={r.kind === k} onClick={() => setR({ ...r, kind: k })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {adding && (
              <div className="form-grid ms-round">
                <Field label="Tên đợt" full hint="Bỏ trống thì lấy theo nội dung mốc.">
                  <input value={r.name} onChange={setRound('name')} placeholder={m.title} />
                </Field>
                <RoundFields r={round} set={setRound} />
                {badDates && (
                  <div className="full small tone-text-critical" role="alert">
                    Ngày bắt đầu phải trước hạn của đợt.
                  </div>
                )}
                <div className="full muted small">
                  {r.kind === 'assign' ? 'Đợt này để giao đơn vị chủ trì, đầu mối, không chấm điểm. ' : ''}Đợt được lưu ở dạng dự thảo, Phòng QLCL hoặc Ban Giám đốc mở thì mới bắt đầu.
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <details className="goal-sec" open={!!init.id}>
        <summary>Thông tin thêm</summary>
        <div className="form-grid">
          <Field label="Thời hạn hiển thị" hint="Bỏ trống thì hiện ngày hạn. Đổi hạn thì chữ cũ tự bỏ.">
            <input value={label} onChange={(e) => (setLabeled(true), setM({ ...m, label: e.target.value }))} placeholder="VD: Quý IV/2028" />
          </Field>
          <Field label="Trạng thái">
            <Select value={m.status} onChange={set('status')}>
              <Options items={Object.entries(MS)} />
            </Select>
          </Field>
          <Field label="Văn bản căn cứ, kết quả" full hint="Văn bản cần đăng ký trước ở Văn bản & minh chứng.">
            <Select value="" onChange={(e) => e.target.value && setM({ ...m, docIds: [...(m.docIds || []), e.target.value] })}>
              <option value="">+ Chọn văn bản</option>
              <Options items={state.documents.filter((d) => !m.docIds?.includes(d.id)).map((d) => [d.id, `${d.title} ${d.number ? `(${d.number})` : ''}`])} />
            </Select>
          </Field>
          {m.docIds?.length > 0 && (
            <div className="chips full">
              {m.docIds.map((id) => {
                const title = state.documents.find((d) => d.id === id)?.title || 'Văn bản đã xóa'
                return (
                  <span key={id} className="chip on">
                    {title}
                    <button type="button" className="chip-x" aria-label={`Bỏ ${title}`} onClick={() => setM({ ...m, docIds: m.docIds.filter((x) => x !== id) })}>
                      ×
                    </button>
                  </span>
                )
              })}
            </div>
          )}
          <Field label="Ghi chú" full>
            <input value={m.note} onChange={set('note')} />
          </Field>
        </div>
      </details>
    </Modal>
  )
}
