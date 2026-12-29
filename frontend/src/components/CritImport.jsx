import { useMemo, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { useStore } from '../store'
import { critSheet, importSummary, planImport } from '../lib/criteria'
import { downloadXlsx } from '../lib/export'
import { todayISO } from '../lib/rules'
import { readXlsx } from '../lib/xlsx'
import { Table } from './DataTable'
import { Field, Modal, ModalFoot, FileInput, need } from './ui'

const SHOWN = 200

// Nhập bộ tiêu chí từ Excel: tải tệp của kỳ đang chọn, sửa, chọn lại tệp, xem trước rồi mới lưu
export default function CritImport({ onClose }) {
  const { state, api } = useStore()
  const file = useRef(null)
  const [read, setRead] = useState(null) // { name, rows } hoặc { name, error }
  const [basis, setBasis] = useState('')
  const { list, errors } = useMemo(() => (read?.rows ? planImport(state, read.rows) : { list: [], errors: read?.error ? [read.error] : [] }), [state, read])
  const needBasis = list.some((x) => !x.basis)
  const round = state.rounds.find((r) => r.id === state.activeRoundId)
  return (
    <Modal
      wide
      title={`Nhập Excel, kỳ "${round.name}"`}
      onClose={onClose}
      footer={
        <ModalFoot
          onClose={onClose}
          why={!read ? 'Chưa chọn tệp đã sửa' : errors.length ? 'Tệp còn lỗi, sửa rồi chọn lại' : !list.length ? 'Tệp không có thay đổi' : need(needBasis && !basis.trim() && 'căn cứ')}
          onClick={() => {
            api.importCrits(list, basis.trim())
            onClose()
          }}
        >
          Lưu {list.length} dòng thay đổi
        </ModalFoot>
      }
    >
      <p className="small">
        Tải bộ tiêu chí về, sửa trong Excel rồi chọn lại tệp. Nhập được trạng thái áp dụng, nội dung tiêu chí và tiêu chí bổ sung. Dòng xóa khỏi tệp hoặc ô để trống thì giữ nguyên.
      </p>
      <div className="row-gap wrap">
        <button className="btn" onClick={() => downloadXlsx(`Bo-tieu-chi-${todayISO()}.xlsx`, critSheet(state))}>
          <Download size={16} /> Tải tệp Excel
        </button>
        <button className="btn" onClick={() => file.current.click()}>
          <Upload size={16} /> Chọn tệp đã sửa
        </button>
        <FileInput
          ref={file}
          aria-label="Chọn tệp Excel"
          accept=".xlsx"
          onFiles={async ([f]) => {
            try {
              setRead({ name: f.name, rows: await readXlsx(f) })
            } catch (err) {
              setRead({ name: f.name, error: err.message })
            }
          }}
        />
        {read && <span className="muted small">{read.name}</span>}
      </div>

      {errors.length > 0 && (
        <div className="callout warn-callout small" role="alert" style={{ marginTop: 12 }}>
          <b>Chưa nhập được, hãy sửa tệp rồi chọn lại:</b>
          {errors.slice(0, 20).map((e) => (
            <div key={e}>{e}</div>
          ))}
          {errors.length > 20 && <div>… và {errors.length - 20} lỗi khác</div>}
        </div>
      )}
      {read?.rows && !errors.length && !list.length && <p>Tệp giống bộ tiêu chí hiện tại, không có gì để lưu.</p>}
      {list.length > 0 && !errors.length && (
        <>
          <p>
            <b>Sẽ lưu:</b> {importSummary(list)}.
          </p>
          {needBasis && (
            <Field label="Căn cứ chung *" full hint={`Dùng cho ${list.filter((x) => !x.basis).length} dòng chưa ghi căn cứ trong tệp.`}>
              <input value={basis} onChange={(e) => setBasis(e.target.value)} placeholder="Số quyết định, công văn, lý do…" />
            </Field>
          )}
          <div style={{ marginTop: 12 }}>
            <Table
              className="compact"
              rows={list.slice(0, SHOWN)}
              rowKey={(x) => x.n}
              cols={[
                { head: 'Dòng', cell: (x) => x.n },
                { head: 'Mã', className: 'nowrap', cell: (x) => `${x.code}.${x.no}` },
                {
                  head: 'Thay đổi',
                  cell: (x) => (
                    <>
                      {x.on != null && <span className={`badge ${x.on ? 'b-dat' : 'b-kad'}`}>{x.on ? 'Áp dụng lại' : 'Không áp dụng'}</span>}
                      {x.text && (
                        <div className="small">
                          <b>{x.added ? `Bổ sung, Mức ${x.level}:` : 'Nội dung mới:'}</b> <span className="crit-text">{x.text}</span>
                          {x.was && (
                            <div className="muted">
                              Đang là: <span className="crit-text">{x.was}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ),
                },
                { head: 'Căn cứ', cell: (x) => x.basis || basis },
              ]}
            />
          </div>
          {list.length > SHOWN && (
            <div className="muted small pad">
              Hiển thị {SHOWN}/{list.length} dòng, khi lưu vẫn lưu đủ.
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
