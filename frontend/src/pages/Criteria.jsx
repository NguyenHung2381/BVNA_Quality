import { Fragment, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, CircleSlash, ClipboardCheck, ListChecks, Pencil, Plus, Upload } from 'lucide-react'
import { useStore, assignmentOf, isLocked, personName } from '../store'
import { STANDARDS, STD_BY_CODE, critKey } from '../data/catalog'
import { nextNo } from '../lib/criteria'
import { parseKey } from '../lib/resp'
import { allCrits, critOf, critsOf, fmtDate, hospitalStats, pct } from '../lib/rules'
import { Empty, Field, Modal, NoteModal, Stat, Options, ModalFoot, Select, need } from '../components/ui'
import CritImport from '../components/CritImport'
import CritPicker from '../components/CritPicker'
import { Pager } from '../components/DataTable'

// Bộ tiêu chí: chọn tiêu chí nào áp dụng trong kỳ đang chọn, sửa nội dung, bổ sung tiêu chí. Tiêu chí không áp dụng ẩn ở mọi trang khác và không nằm trong mẫu số.
export default function Criteria() {
  const { state, api } = useStore()
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  const [sel, setSel] = useState(() => new Set())
  const [show, setShow] = useState('')
  const [perPage, setPerPage] = useState(10) // giữ ở đây vì bảng dựng lại mỗi khi đổi bộ lọc
  const [ask, setAsk] = useState(null) // { on: áp dụng hay không, picks: { mã tiêu chuẩn: [số tiêu chí] }, bulk }
  const [importing, setImporting] = useState(false)
  const [form, setForm] = useState(null) // { code, c }: sửa tiêu chí c, hoặc bổ sung khi không có c
  const applied = useMemo(() => new Set(STANDARDS.flatMap((s) => critsOf(s, state.overrides, round.id).map((c) => critKey(s.code, c.no)))), [state.overrides, round.id])
  const t = useMemo(() => hospitalStats(state.assessments[round.id], state.overrides, round.id).totals, [state.assessments, state.overrides, round.id])
  const all = useMemo(() => STANDARDS.reduce((n, s) => n + allCrits(s, state.overrides, round.id).length, 0), [state.overrides, round.id])
  const num = (n) => n.toLocaleString('vi-VN')

  const picks = {}
  const sent = new Set() // hồ sơ đã gửi thẩm định thì giữ nguyên bộ tiêu chí
  for (const k of sel) {
    const { code, no } = parseKey(k)
    if (isLocked(state, code, round.id, no)) sent.add(code)
    else (picks[code] ||= []).push(no)
  }
  // chỉ đếm tiêu chí thật sự đổi trạng thái
  const changed = (on) => Object.fromEntries(Object.entries(picks).map(([code, nos]) => [code, nos.filter((no) => applied.has(critKey(code, no)) !== on)]).filter(([, nos]) => nos.length))
  const n = (on) => Object.values(changed(on)).flat().length

  return (
    <div className="page">
      <div className="page-head">
        <div style={{ flex: '1 1 320px' }}>
          <h1>Bộ tiêu chí</h1>
          <div className="muted">
            Kỳ "{round.name}". Chọn tiêu chí rồi bấm Áp dụng hoặc Không áp dụng. Tiêu chí không áp dụng không hiện ở các trang khác và không tính vào tỷ lệ.{' '}
            {round.kind === 'assign' ? 'Đang ở đợt phân loại nên ghi cho cả các kỳ chưa chốt.' : 'Chỉ có hiệu lực trong kỳ này.'}
          </div>
        </div>
        {round.status !== 'closed' && (
          <div className="head-actions">
            <button className="btn" onClick={() => setImporting(true)}>
              <Upload size={16} /> Nhập Excel
            </button>
            <button className="btn primary" onClick={() => setForm({})}>
              <Plus size={16} /> Bổ sung tiêu chí
            </button>
          </div>
        )}
      </div>

      <div className="stats">
        <Stat label="Tiêu chí áp dụng" icon={ListChecks} tone="blue" value={`${num(t.total)}/${num(all)}`} sub={`${pct(t.total / all, 1)} bộ tiêu chí`} onClick={() => setShow('on')} />
        <Stat label="Không áp dụng" icon={CircleSlash} tone="muted" value={num(all - t.total)} sub={`${pct(1 - t.total / all, 1)} bộ tiêu chí`} onClick={() => setShow('off')} />
        <Stat label="Đã đánh giá" icon={ClipboardCheck} tone="blue" value={num(t.total - t.chua)} sub={`${pct(t.total ? (t.total - t.chua) / t.total : 0, 1)} số tiêu chí áp dụng`} />
        <Stat label="Đạt" icon={CheckCircle2} tone="good" value={num(t.dat)} sub={`${pct(t.total ? t.dat / t.total : 0, 1)} số tiêu chí áp dụng`} />
      </div>

      {round.status === 'closed' ? (
        <Empty title="Kỳ đã chốt, không đổi được bộ tiêu chí" />
      ) : (
        <>
          <div className="bulk-bar card">
            <b>Đã chọn {num(sel.size)} tiêu chí</b>
            <button className="btn sm primary" disabled={!n(true)} onClick={() => setAsk({ on: true, picks: changed(true), bulk: true })}>
              Áp dụng ({num(n(true))})
            </button>
            <button className="btn sm" disabled={!n(false)} onClick={() => setAsk({ on: false, picks: changed(false), bulk: true })}>
              Không áp dụng ({num(n(false))})
            </button>
            {sent.size > 0 && <span className="small tone-text-warning-ink">Hồ sơ {[...sent].join(', ')} đã gửi thẩm định nên giữ nguyên.</span>}
            <span className="grow" />
            <button className="btn sm ghost" disabled={!sel.size} onClick={() => setSel(new Set())}>
              Bỏ chọn
            </button>
          </div>
          <CritPicker
            title="Danh sách tiêu chí"
            sel={sel}
            setSel={setSel}
            crits={(s) => allCrits(s, state.overrides, round.id).filter((c) => !show || applied.has(critKey(s.code, c.no)) === (show === 'on'))}
            table={(list, has, toggle, filter) => (
              // đổi bộ lọc thì về trang 1; đang tìm hoặc xem phần không áp dụng thì mở sẵn các tiêu chí
              <CritTable key={JSON.stringify([filter, show])} startOpen={!!filter.q || show === 'off'} {...{ list, has, toggle, sel, applied, round, perPage, setPerPage }} onAsk={setAsk} onForm={setForm} />
            )}
          >
            <Select aria-label="Trạng thái" value={show} onChange={(e) => setShow(e.target.value)}>
              <option value="">Mọi trạng thái</option>
              <option value="on">Áp dụng</option>
              <option value="off">Không áp dụng</option>
            </Select>
          </CritPicker>
        </>
      )}
      {ask && (
        <NoteModal
          title={`${ask.on ? 'Áp dụng' : 'Không áp dụng'} ${ask.bulk ? `${num(Object.values(ask.picks).flat().length)} tiêu chí` : `tiêu chí ${Object.entries(ask.picks)[0].join('.')}`}`}
          label="Căn cứ"
          hint={ask.on ? 'Tiêu chí hiện lại ở các trang và tính vào tỷ lệ.' : 'Kết quả đã chấm vẫn được giữ, áp dụng lại thì hiện lại.'}
          yes={ask.on ? 'Áp dụng' : 'Không áp dụng'}
          required
          onSave={(basis) => {
            api.setCrits(ask.picks, ask.on, basis)
            if (ask.bulk) setSel(new Set())
          }}
          onClose={() => setAsk(null)}
        />
      )}
      {form && <CritForm {...form} onClose={() => setForm(null)} />}
      {importing && <CritImport onClose={() => setImporting(false)} />}
    </div>
  )
}

function CritTable({ list, has, toggle, sel, applied, round, perPage, setPerPage, startOpen, onAsk, onForm }) {
  const { state } = useStore()
  const top = useRef(null)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(() => new Set(startOpen ? list.map((x) => x.s.code) : [])) // tiêu chuẩn đang mở tiêu chí
  const pages = Math.ceil(list.length / perPage)
  const at = Math.min(page, pages)
  const from = (at - 1) * perPage
  const shown = list.slice(from, from + perPage)
  const codes = shown.map((x) => x.s.code)
  const allOpen = codes.every((c) => open.has(c))
  const show = (list, on) => {
    const next = new Set(open)
    for (const c of list) next[on ? 'add' : 'delete'](c)
    setOpen(next)
  }
  // căn cứ của tiêu chí không áp dụng: ghi riêng cho tiêu chí, hoặc theo cả tiêu chuẩn
  const basisOf = (code, no) => state.overrides[code].off?.[round.id]?.[no] || assignmentOf(state, code).scope
  const note = (label, d) =>
    d && (
      <div className="muted small">
        {label}: {d.basis} ({personName(state, d.by)}, {fmtDate(d.at)})
      </div>
    )
  return (
    <section className="card tight crit-table" ref={top}>
      <table className="table mx">
        <thead>
          <tr>
            <th className="mx-check" aria-label="Chọn" />
            <th>Mã</th>
            <th>
              Nội dung tiêu chí{' '}
              <button type="button" className="link-btn" onClick={() => show(codes, !allOpen)}>
                {allOpen ? 'Thu gọn hết' : 'Mở hết'}
              </button>
            </th>
            <th>Mức</th>
            <th>Trạng thái</th>
            <th aria-label="Sửa" />
          </tr>
        </thead>
        <tbody>
          {shown.map(({ s, cs, keys }) => {
            const isOpen = open.has(s.code)
            const total = allCrits(s, state.overrides, round.id)
            const used = total.filter((c) => applied.has(critKey(s.code, c.no))).length
            const locked = isLocked(state, s.code)
            return (
              <Fragment key={s.code}>
                <tr className="mx-row d1 clickable" onClick={() => show([s.code], !isOpen)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={has(keys)} onChange={() => toggle(keys)} aria-label={`Chọn tiêu chuẩn ${s.code}`} />
                  </td>
                  <td className="nowrap">
                    <button type="button" className="icon-btn subtle" aria-expanded={isOpen} aria-label={`${isOpen ? 'Thu gọn' : 'Mở'} tiêu chuẩn ${s.code}`}>
                      {isOpen ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
                    </button>
                    <span className="code">{s.code}</span>
                  </td>
                  <td colSpan={2}>
                    <b>{s.title}</b>
                    {locked && <div className="muted small">Hồ sơ đã gửi thẩm định nên giữ nguyên bộ tiêu chí của kỳ này.</div>}
                  </td>
                  <td>
                    <span className={`badge ${used === total.length ? 's-done' : used ? 's-review' : 's-todo'}`}>
                      {used}/{total.length} áp dụng
                    </span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="icon-btn"
                      title={`Bổ sung tiêu chí cho ${s.code}`}
                      aria-label={`Bổ sung tiêu chí cho ${s.code}`}
                      onClick={() => {
                        show([s.code], true)
                        onForm({ code: s.code })
                      }}
                    >
                      <Plus size={20} />
                    </button>
                  </td>
                </tr>
                {isOpen &&
                  cs.map((c) => {
                    const k = critKey(s.code, c.no)
                    const on = applied.has(k)
                    return (
                      <tr key={c.no} className={`clickable ${sel.has(k) ? 'row-active' : ''}`} onClick={() => toggle([k])}>
                        <td>
                          <input type="checkbox" checked={sel.has(k)} onClick={(e) => e.stopPropagation()} onChange={() => toggle([k])} aria-label={`Chọn tiêu chí ${s.code}.${c.no}`} />
                        </td>
                        <td className="nowrap">
                          {s.code}.{c.no}
                        </td>
                        <td>
                          <div className="crit-text">{c.text}</div>
                          {c.at && note(c.added ? 'Bệnh viện bổ sung' : 'Đã sửa nội dung', c)}
                          {!on && note('Không áp dụng', basisOf(s.code, c.no))}
                        </td>
                        <td>
                          <span className={`lv-pill lv${c.level}`}>Mức {c.level}</span>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="seg-ctl crit-apply" role="group" aria-label={`Tiêu chí ${s.code}.${c.no}`}>
                            {[true, false].map((v) => (
                              <button key={v} type="button" className={on === v ? 'on' : ''} aria-pressed={on === v} disabled={isLocked(state, s.code, round.id, c.no)} onClick={() => on !== v && onAsk({ on: v, picks: { [s.code]: [c.no] } })}>
                                {v ? 'Áp dụng' : 'Không áp dụng'}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="icon-btn" title="Sửa nội dung" aria-label={`Sửa nội dung tiêu chí ${s.code}.${c.no}`} onClick={() => onForm({ code: s.code, c })}>
                            <Pencil size={18} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <Pager
        total={list.length}
        {...{ from, perPage }}
        noun="tiêu chuẩn"
        onPerPage={setPerPage}
        onPage={(p, stay) => {
          setPage(p)
          if (!stay) top.current.scrollIntoView()
        }}
      />
    </section>
  )
}

// c: tiêu chí đang sửa; không có c là bổ sung tiêu chí mới cho tiêu chuẩn code
function CritForm({ code: preset = '', c, onClose }) {
  const { state, api } = useStore()
  const [code, setCode] = useState(preset)
  const [f, setF] = useState({ text: c?.text || '', level: c?.level || 1, basis: '' })
  const set = (k, v) => setF({ ...f, [k]: v })
  const origin = c && !c.added && STD_BY_CODE[code].criteria.find((x) => x.no === c.no).text
  const moved = c && critOf(state.overrides, code, c.no).text !== c.text
  const text = f.text.trim()
  return (
    <Modal
      wide
      title={c ? `Sửa nội dung tiêu chí ${code}.${c.no}` : `Bổ sung tiêu chí${code && ` ${code}.${nextNo(state.overrides, code)}`}`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={moved ? 'Người khác vừa sửa tiêu chí này' : need(!code && 'tiêu chuẩn', !text && 'nội dung', !f.basis.trim() && 'căn cứ') || (text === c?.text && 'Nội dung chưa thay đổi')}
          onClick={() => {
            api.saveCrit(code, c?.no, { text, basis: f.basis.trim(), ...(c ? { was: c.text } : { level: f.level }) })
            onClose()
          }}
        >
          Lưu
        </ModalFoot>
      }
    >
      <div className="form-grid">
        {!c && (
          <>
            <Field label="Tiêu chuẩn *" full>
              <Select value={code} onChange={(e) => setCode(e.target.value)}>
                <option value="">Chọn tiêu chuẩn…</option>
                <Options items={STANDARDS.map((s) => [s.code, `${s.code} ${s.title}`])} />
              </Select>
            </Field>
            <Field label="Mức *" full hint="Không đổi được sau khi lưu.">
              <Select value={f.level} onChange={(e) => set('level', Number(e.target.value))}>
                <Options items={[1, 2, 3].map((l) => [l, `Mức ${l}`])} />
              </Select>
            </Field>
          </>
        )}
        <Field
          label="Nội dung tiêu chí *"
          full
          hint={c ? 'Nội dung mới hiện ở mọi kỳ, kết quả đã chấm giữ nguyên.' : 'Áp dụng cho mọi kỳ chưa chốt và tính vào tỷ lệ như tiêu chí gốc. Kỳ đã chốt, hồ sơ đã gửi thẩm định không đổi.'}
        >
          <textarea rows={6} value={f.text} onChange={(e) => set('text', e.target.value)} autoFocus />
        </Field>
        <Field label="Căn cứ *" full>
          <input value={f.basis} onChange={(e) => set('basis', e.target.value)} placeholder="Số quyết định, công văn, lý do…" />
        </Field>
      </div>
      {origin && origin !== c.text && (
        <div className="callout small">
          <b>Nguyên văn TCCS:</b> <span className="crit-text">{origin}</span>{' '}
          <button type="button" className="link-btn" onClick={() => set('text', origin)}>
            Lấy lại nguyên văn
          </button>
        </div>
      )}
      {moved && <p className="tone-text-warning-ink small">Người khác vừa sửa tiêu chí này. Hãy chép lại phần đang nhập, đóng rồi mở lại để xem bản mới.</p>}
    </Modal>
  )
}
