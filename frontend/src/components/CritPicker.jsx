import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { STANDARDS, critKey, fold, CHAPTER_OPTIONS } from '../data/catalog'
import { Empty, SearchBox, Options, flip, Select } from './ui'

// Lọc và chọn nhiều tiêu chí theo tiêu chuẩn. sel: Set mã tiêu chí; crits(s): tiêu chí được chọn của một tiêu chuẩn;
// count(s, mã đang lọc): chữ bên phải tiêu chuẩn; note(mã): chữ dưới tiêu chí; children: bộ lọc thêm;
// table(list, has, toggle, bộ lọc { q, chapter, level }): trang tự vẽ danh sách dạng bảng, khi đó không cần count và note
export default function CritPicker({ title, sel, setSel, crits, count, note, table, children }) {
  const [q, setQ] = useState('')
  const [chapter, setChapter] = useState('')
  const [level, setLevel] = useState('')
  const [open, setOpen] = useState(() => new Set())

  const qq = fold(q.trim())
  const list = STANDARDS.filter((s) => !chapter || s.chapter === chapter)
    .map((s) => ({ s, cs: crits(s).filter((c) => (!level || c.level === Number(level)) && (!qq || `${s.code}.${c.no}`.startsWith(qq) || fold(`${s.code} ${s.title} ${c.text}`).includes(qq))) }))
    .filter((x) => x.cs.length)
    .map((x) => ({ ...x, keys: x.cs.map((c) => critKey(x.s.code, c.no)) }))
  const all = list.flatMap((x) => x.keys)
  const has = (keys) => keys.length > 0 && keys.every((k) => sel.has(k))
  const toggle = (keys) => {
    const n = new Set(sel)
    const on = !has(keys)
    for (const k of keys) on ? n.add(k) : n.delete(k)
    setSel(n)
  }
  return (
    <>
      <section className="card">
        <h3>{title}</h3>
        <div className="filters">
          <SearchBox value={q} onChange={setQ} placeholder="Tìm mã, nội dung tiêu chí…" />
          <Select aria-label="Chương" value={chapter} onChange={(e) => setChapter(e.target.value)}>
            <option value="">Mọi chương</option>
            <Options items={CHAPTER_OPTIONS} />
          </Select>
          <Select aria-label="Mức" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Mọi mức</option>
            <Options items={[1, 2, 3].map((l) => [l, `Mức ${l}`])} />
          </Select>
          {children}
          <label className="crit-only">
            <input type="checkbox" checked={has(all)} onChange={() => toggle(all)} /> Chọn cả {all.length} tiêu chí đang lọc
          </label>
        </div>
      </section>
      {table && list.length > 0 && table(list, has, toggle, { q: qq, chapter, level })}
      {!table && list.map(({ s, cs, keys }) => {
        const isOpen = open.has(s.code)
        return (
          <section key={s.code} className="card tight unit-std">
            <div className="unit-std-head">
              <input type="checkbox" checked={has(keys)} onChange={() => toggle(keys)} aria-label={`Chọn tiêu chuẩn ${s.code}`} />
              <button
                type="button"
                className="icon-btn subtle"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Thu gọn' : 'Mở'} tiêu chuẩn ${s.code}`}
                onClick={() => setOpen(flip(s.code))}
              >
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <span className="code">{s.code}</span>
              <span className="grow">{s.title}</span>
              <span className="small muted nowrap">{count(s, keys)}</span>
            </div>
            {isOpen &&
              cs.map((c) => {
                const k = critKey(s.code, c.no)
                return (
                  <label key={c.no} className={`unit-crit ${sel.has(k) ? 'on' : ''}`}>
                    <input type="checkbox" checked={sel.has(k)} onChange={() => toggle([k])} />
                    <span className="crit-no">{c.no}</span>
                    <span className="grow">
                      {c.text}
                      <div className="muted small">{note(k)}</div>
                    </span>
                    <span className={`lv-pill lv${c.level}`}>Mức {c.level}</span>
                  </label>
                )
              })}
          </section>
        )
      })}
      {!list.length && <Empty title="Không có tiêu chí phù hợp bộ lọc" />}
    </>
  )
}
