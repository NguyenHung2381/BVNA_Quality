import { Fragment, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Empty, Select } from './ui'

const ALL = Number.MAX_SAFE_INTEGER
const PAGE_SIZES = [10, 20, 50, ALL]

// Chân bảng: chọn số dòng mỗi trang và chuyển trang. from: vị trí dòng đầu đang xem, tính từ 0
export function Pager({ total, from, perPage, noun, onPage, onPerPage }) {
  const pages = Math.ceil(total / perPage)
  const at = from / perPage + 1
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p === 1 || p === pages || Math.abs(p - at) <= 2)
  return (
    <div className="table-pager">
      <label className="row-gap">
        Hiển thị
        <Select
          value={perPage}
          onChange={(e) => {
            const size = Number(e.target.value)
            onPerPage(size)
            onPage(Math.floor(from / size) + 1, true) // vẫn ở trang chứa dòng đầu đang xem
          }}
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n === ALL ? 'Tất cả' : n}
            </option>
          ))}
        </Select>
        {noun} mỗi trang
      </label>
      <span className="muted">
        {from + 1}–{Math.min(from + perPage, total)} trong {total} {noun}
      </span>
      {pages > 1 && (
        <nav className="seg-ctl" aria-label="Trang">
          <button type="button" aria-label="Trang trước" disabled={at === 1} onClick={() => onPage(at - 1)}>
            <ChevronLeft size={18} />
          </button>
          {nums.map((p, i) => (
            <Fragment key={p}>
              {i > 0 && p - nums[i - 1] > 1 && <span className="muted">…</span>}
              <button type="button" className={p === at ? 'on' : ''} aria-current={p === at ? 'page' : undefined} onClick={() => onPage(p)}>
                {p}
              </button>
            </Fragment>
          ))}
          <button type="button" aria-label="Trang sau" disabled={at === pages} onClick={() => onPage(at + 1)}>
            <ChevronRight size={18} />
          </button>
        </nav>
      )}
    </div>
  )
}

// Trạng thái phân trang: cắt danh sách bằng from, perPage; gắn top vào khung bảng; truyền pager cho <Pager>.
// resetKey: đổi giá trị (từ khóa, bộ lọc) thì về trang 1
export function usePaging(total, resetKey) {
  const top = useRef(null)
  const [perPage, setPerPage] = useState(20)
  const [pos, setPos] = useState({ page: 1, resetKey })
  const page = pos.resetKey === resetKey ? pos.page : 1
  const from = (Math.min(page, Math.ceil(total / perPage) || 1) - 1) * perPage
  const onPage = (p, stay) => {
    setPos({ page: p, resetKey })
    if (!stay) top.current.scrollIntoView()
  }
  return { top, from, perPage, pager: { total, from, perPage, onPage, onPerPage: setPerPage } }
}

// Bảng dùng chung, không phân trang.
// cols: [{ head, cell: (dòng) => nội dung, className, width, label }], bỏ qua cột false; label: tên cột cho trình đọc màn hình khi không có head
// Không cột nào có head thì bảng không có dòng tiêu đề. from: vị trí dòng đầu, tính từ 0, có thì thêm cột số thứ tự
// className "stack": màn hẹp thì mỗi dòng thành một thẻ, các ô tự xếp theo bề ngang, nhãn lấy từ head
// onRow: bấm vào dòng; rowClass: (dòng) => lớp css của dòng; className: lớp thêm cho bảng, vd. compact
export function Table({ cols: all, rows, rowKey = (r) => r.id, from = null, className = '', onRow, rowClass }) {
  const cols = all.filter(Boolean)
  const headed = cols.some((c) => c.head || c.label)
  return (
    <table className={`table ${className}`}>
      {headed && (
        <thead>
          <tr>
            {from != null && <th className="num stt">STT</th>}
            {cols.map((c, i) => (
              <th key={i} className={c.className} style={{ width: c.width }} aria-label={c.label}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map((r, i) => (
          <tr key={rowKey(r)} className={rowClass?.(r) || (onRow && 'clickable')} onClick={onRow && (() => onRow(r))}>
            {from != null && <td className="num stt">{from + i + 1}</td>}
            {cols.map((c, j) => (
              <td key={j} className={c.className} data-label={c.head} style={headed ? undefined : { width: c.width }}>
                {c.cell(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// Bảng có phân trang. cols, onRow, rowClass: xem Table; stt: thêm cột số thứ tự; resetKey: xem usePaging
// empty, emptyHint: tiêu đề và gợi ý khi không có dòng nào
export default function DataTable({ cols, rows, rowKey = (r) => r.id, stt, noun = 'dòng', empty = 'Không có dữ liệu', emptyHint, resetKey, onRow, rowClass }) {
  const { top, from, perPage, pager } = usePaging(rows.length, resetKey)
  return (
    <section className="card tight data-table" ref={top}>
      {rows.length === 0 ? (
        <Empty title={empty}>{emptyHint}</Empty>
      ) : (
        <>
          <Table className="stack" cols={cols} rows={rows.slice(from, from + perPage)} rowKey={rowKey} from={stt ? from : null} onRow={onRow} rowClass={rowClass} />
          <Pager {...pager} noun={noun} />
        </>
      )}
    </section>
  )
}
