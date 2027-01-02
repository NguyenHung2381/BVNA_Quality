// Tệp minh chứng nằm trên máy chủ. Dữ liệu chính chỉ giữ mã tệp.
import { fileBlock } from './report'
import { call, serial } from './sync'

// id: mã cũ của tệp, khi khôi phục từ bản sao lưu
export async function putFile(file, id) {
  const res = await call(id ? 'PUT' : 'POST', id ? `/files/${encodeURIComponent(id)}` : '/files', file, { 'X-File-Name': encodeURIComponent(file.name), 'Content-Type': file.type || 'application/octet-stream' })
  return (await res.json()).id
}

// Tải lần lượt nhiều tệp theo cấu hình up (config.uploads), xong tệp nào gọi onFile(mã tệp, tệp). Trả về lý do của các tệp không thêm được
export async function putFiles(list, up, onFile) {
  const failed = []
  for (const f of list) {
    const block = fileBlock(f, up)
    if (block) {
      failed.push(`${f.name} ${block}`)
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
// list: [{ id, name }]. files: mỗi tệp một Blob để không giữ hết trong bộ nhớ (lib/backup.js); missing: tên các tệp máy chủ không đọc được
export async function exportFiles(list) {
  const files = []
  const missing = []
  for (const { id, name } of list) {
    try {
      const blob = await (await call('GET', `/files/${id}`)).blob()
      files.push(new Blob([JSON.stringify({ id, name, type: blob.type, data: await toDataURL(blob) })]))
    } catch (e) {
      if (!e.status || e.status === 401) throw e // mất mạng, hết phiên: không phải tệp hỏng
      missing.push(name)
    }
  }
  return { files, missing }
}
export async function restoreFile(f) {
  let bytes
  try {
    bytes = Uint8Array.from(atob(f.data.slice(f.data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  } catch {
    throw new Error(`Tệp minh chứng ${f?.name || ''} trong bản sao lưu bị hỏng`)
  }
  // trước đây tệp trống vẫn lưu được, nay máy chủ không nhận
  if (bytes.length) await putFile(new File([bytes], f.name || f.id, { type: f.type || '' }), f.id)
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
