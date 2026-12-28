// Tệp minh chứng nằm trên máy chủ. Dữ liệu chính chỉ giữ mã tệp.
import { fmtSize } from './report'
import { call, serial } from './sync'
export const MAX_FILE = 20 * 1024 * 1024

export async function putFile(file) {
  const res = await call('POST', '/files', file, { 'X-File-Name': encodeURIComponent(file.name), 'Content-Type': file.type || 'application/octet-stream' })
  return (await res.json()).id
}

// Tải lần lượt nhiều tệp, xong tệp nào gọi onFile(mã tệp, tệp). Trả về lý do của các tệp không thêm được
export async function putFiles(list, onFile) {
  const failed = []
  for (const f of list) {
    if (f.size > MAX_FILE) {
      failed.push(`${f.name} lớn hơn ${fmtSize(MAX_FILE)}`)
      continue
    }
    try {
      onFile(await putFile(f), f)
    } catch (e) {
      failed.push(`${f.name} (${e.message})`)
    }
  }
  return failed
}

// Xóa sau khi thao tác đang lưu đã ghi xong; máy chủ từ chối nếu tệp vẫn còn được dùng
export const deleteFiles = async (ids) => {
  await null
  return serial(() => Promise.all(ids.map((id) => call('DELETE', `/files/${id}`))))
}
// Dọn mọi tệp không còn công việc, mục tiêu nào dùng
export const clearFiles = () => serial(() => call('DELETE', '/files'))

// Ảnh, PDF mở ở thẻ mới; loại khác tải về (máy chủ quyết định)
export async function openFile(id) {
  const res = await fetch(`/api/files/${id}`, { method: 'HEAD', cache: 'no-store' })
  if (!res.ok) return false
  const a = document.createElement('a')
  a.href = `/api/files/${id}`
  if (res.headers.get('content-disposition')?.startsWith('inline')) a.target = '_blank'
  a.click()
  return true
}

// Sao lưu: tệp đi kèm dữ liệu dưới dạng base64
const toDataURL = (blob) =>
  new Promise((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(r.result)
    r.onerror = () => fail(r.error)
    r.readAsDataURL(blob)
  })
// list: [{ id, name }]
export async function exportFiles(list) {
  const out = []
  for (const { id, name } of list) {
    const blob = await (await call('GET', `/files/${id}`)).blob()
    out.push({ id, name, type: blob.type, data: await toDataURL(blob) })
  }
  return out
}

// ----- dữ liệu của phiên bản cũ, còn nằm trong trình duyệt -----
const OLD_KEY = 'bvna-tccs-01-2026'
export const hasOldData = () => !!localStorage.getItem(OLD_KEY)
export async function oldBackup() {
  const db = await new Promise((ok, fail) => {
    const r = indexedDB.open('bvna-tccs-files', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
  const all = await new Promise((ok, fail) => {
    const r = db.transaction('files').objectStore('files').getAll()
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
  db.close()
  const files = await Promise.all(all.map(async ({ id, name, type, blob }) => ({ id, name, type, data: await toDataURL(blob) })))
  return { ...JSON.parse(localStorage.getItem(OLD_KEY)), files }
}
