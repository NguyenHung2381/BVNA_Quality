// Báo cáo thực hiện của người làm, dùng chung cho nhiệm vụ (task.report) và mục tiêu (state.work[k].report)
// { work, result, issues, finishedAt, proofs: [], metrics: [], rich }
// work, result luôn là chữ thuần; rich.work, rich.result = { html, text } giữ định dạng
// proof: { id, type: file | link | doc | note, kind, title, note, date, url, docId, fileId, name, size, by, at }
// Với mục tiêu, "result" lưu ở state.work[k].evidence (bằng chứng) để báo cáo cũ và phần chấm dùng chung.
export const PROOF_KINDS = ['Văn bản', 'Biên bản', 'Hình ảnh', 'Số liệu', 'Danh sách, bảng kiểm', 'Khác']

export const normReport = (r) => ({ work: '', result: '', issues: '', finishedAt: '', ...r, proofs: r?.proofs || [], metrics: r?.metrics || [] })
// Bản có định dạng, chỉ dùng khi còn khớp chữ thuần (chữ có thể đã được sửa ở phần chấm)
export const richOf = (r, key) => (r?.rich?.[key]?.html && r.rich[key].text === r[key] ? r.rich[key].html : '')
// Mọi minh chứng của một tiêu chí: phần đầu mối nộp và văn bản gắn thêm ở phần chấm
export function proofsOf(report, docIds = []) {
  const { proofs } = normReport(report)
  const have = new Set(proofs.map((p) => p.docId))
  return [...proofs, ...docIds.filter((id) => !have.has(id)).map((docId) => ({ id: `doc-${docId}`, type: 'doc', kind: 'Văn bản', docId, note: '' }))]
}
export const fileIdsOf = (r) => (r?.proofs || []).map((p) => p.fileId).filter(Boolean)
// Đủ để nộp: có kết quả hoặc ít nhất một minh chứng
export const canSubmitReport = (r) => !!(r?.result?.trim() || r?.proofs?.length)
export const NEED_REPORT = 'Nhập kết quả đạt được hoặc thêm minh chứng để nộp'
export const hasReport = (r) => !!(canSubmitReport(r) || r?.work?.trim() || r?.issues?.trim() || r?.metrics?.length || r?.finishedAt)

// Chỉ mở http, https; người dùng gõ thiếu giao thức thì thêm https
export function safeUrl(url) {
  const s = (url || '').trim()
  if (!s) return null
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`)
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null
  } catch {
    return null
  }
}

// Đường dẫn sai, hoặc đã ghi tên mà chưa có địa chỉ (dòng trống hẳn thì cleanReport bỏ)
export const badLink = (p) => p.type === 'link' && !!(p.url?.trim() || p.title?.trim() || p.note?.trim()) && !safeUrl(p.url)
export const BAD_LINK = 'Sửa hoặc gỡ đường dẫn không hợp lệ'
// Lý do chưa nộp được, hoặc null
export const reportBlock = (r) => (r.proofs.some(badLink) ? BAD_LINK : canSubmitReport(r) ? null : NEED_REPORT)

export const proofTitle = (p, documents) => (p.type === 'doc' ? documents.find((d) => d.id === p.docId)?.title || 'Văn bản đã xóa' : p.title || p.name || p.url || 'Minh chứng')

// Nơi đang dùng văn bản làm căn cứ, ở mọi kỳ. Còn nơi dùng thì không xóa được (giao diện và máy chủ dùng chung)
export function docUses(state, id) {
  const cites = (x) => !!x.report?.proofs?.some((p) => p.docId === id)
  const at = (key) => `tiêu chí ${key.replace('#', '.')}`
  return [
    ...state.rounds.flatMap((r) => Object.entries(state.assessments[r.id] || {}).filter(([, a]) => a.docIds?.includes(id)).map(([key]) => `${at(key)} (${r.name})`)),
    ...Object.entries(state.work).filter(([, w]) => cites(w)).map(([key]) => `minh chứng ${at(key)}`),
    ...Object.entries(state.coop || {}).flatMap(([key, { items }]) => Object.keys(items).filter((no) => cites(items[no])).map((no) => `phần hỗ trợ tiêu chí ${key.split('/').at(-1)}.${no}`)),
    ...state.tasks.filter(cites).map((t) => `công việc "${t.title}"`),
    ...state.milestones.filter((m) => m.docIds?.includes(id)).map((m) => `mốc "${m.title}"`),
  ]
}

// Bỏ dòng trống trước khi lưu
export const cleanReport = (r) => ({
  ...r,
  proofs: r.proofs.filter((p) => p.type === 'file' || p.type === 'doc' || p.title?.trim() || p.note?.trim() || p.url?.trim()),
  metrics: r.metrics.filter((m) => m.name.trim()),
})

// Dòng chữ cho báo cáo, tệp Excel
export function reportText(r, documents) {
  if (!r) return ''
  return [
    r.work && `Đã thực hiện: ${r.work}`,
    ...(r.metrics || []).map((m) => `${m.name}: ${m.actual || '—'}${m.target ? ` (mục tiêu ${m.target})` : ''}`),
    ...(r.proofs || []).filter((p) => p.type !== 'doc').map((p) => `Minh chứng: ${proofTitle(p, documents)}${p.url ? ` (${p.url})` : ''}`),
  ]
    .filter(Boolean)
    .join('\n')
}

// Các nhóm tệp chọn được ở Cấu hình chung (config.uploads: { types: mã nhóm, max: MB }), giao diện và máy chủ dùng chung.
// Không đưa vào đây tệp chạy được mã: HTML, SVG, Office có macro, tệp cài đặt.
const OOXML = 'application/vnd.openxmlformats-officedocument.'
export const FILE_GROUPS = {
  pdf: { label: 'PDF', types: { pdf: 'application/pdf' } },
  word: { label: 'Word', types: { doc: 'application/msword', docx: `${OOXML}wordprocessingml.document` } },
  excel: { label: 'Excel', types: { xls: 'application/vnd.ms-excel', xlsx: `${OOXML}spreadsheetml.sheet` } },
  ppt: { label: 'PowerPoint', types: { ppt: 'application/vnd.ms-powerpoint', pptx: `${OOXML}presentationml.presentation` } },
  image: { label: 'ảnh', types: { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' } },
  text: { label: 'văn bản thuần', types: { txt: 'text/plain', csv: 'text/csv' } },
  video: { label: 'video', types: { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' } },
  zip: { label: 'tệp nén', types: { zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed' } },
}
export const MAX_UPLOAD = 50 // MB, mức cao nhất đặt được; server/app.js đọc tệp vào bộ nhớ nên không để cao hơn
const allowed = (up) => new Map(up.types.flatMap((g) => Object.entries(FILE_GROUPS[g].types)))
const groupNames = (up) => up.types.map((g) => FILE_GROUPS[g].label).join(', ')
export const fileAccept = (up) => [...allowed(up).keys()].map((x) => `.${x}`).join()
export const fileHint = (up) => `Nhận ${groupNames(up)}; mỗi tệp tối đa ${up.max} MB`
// Loại nội dung theo đuôi tên tệp, không có nếu không được nhận
export const fileType = (name, up) => allowed(up).get(name.match(/\.([^.]+)$/)?.[1].toLowerCase())
// Lý do không nhận tệp, hoặc null
export const fileBlock = (f, up) => (!fileType(f.name, up) ? `không thuộc loại được nhận (${groupNames(up)})` : f.size > up.max * 1048576 ? `lớn hơn ${up.max} MB` : null)
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
