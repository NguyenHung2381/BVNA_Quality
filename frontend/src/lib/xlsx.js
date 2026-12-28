// Đọc, ghi tệp .xlsx (tệp zip chứa XML) bằng tính năng có sẵn của trình duyệt, không cần thư viện. Chỉ dùng cho bảng chữ và số.
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
const u16 = (n) => [n & 255, (n >>> 8) & 255]
const u32 = (n) => [...u16(n), ...u16(n >>> 16)]
function crc32(bytes) {
  let c = -1
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

// files: { đường dẫn: chữ }
export async function zip(files) {
  const parts = []
  const dir = []
  let at = 0
  for (const [path, text] of Object.entries(files)) {
    const name = new TextEncoder().encode(path)
    const raw = new TextEncoder().encode(text)
    const data = await pipe(raw, new CompressionStream('deflate-raw'))
    // phiên bản 20, tên UTF-8, nén deflate, ngày 1/1/1980
    const info = [...u16(20), ...u16(0x800), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc32(raw)), ...u32(data.length), ...u32(raw.length), ...u16(name.length), ...u16(0)]
    const local = new Uint8Array([...u32(0x04034b50), ...info, ...name])
    dir.push(...u32(0x02014b50), ...u16(20), ...info, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at), ...name)
    parts.push(local, data)
    at += local.length + data.length
  }
  const n = u16(Object.keys(files).length)
  return new Blob([...parts, new Uint8Array([...dir, ...u32(0x06054b50), ...u32(0), ...n, ...n, ...u32(dir.length), ...u32(at), ...u16(0)])], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

// Trả về hàm đọc một tệp trong zip thành chữ; không có thì trả về chuỗi rỗng
async function unzip(blob) {
  const v = new DataView(await blob.arrayBuffer())
  let end = v.byteLength - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('Tệp không phải Excel .xlsx. Hãy mở bằng Excel rồi lưu lại dạng Excel Workbook (*.xlsx), không đặt mật khẩu.')
  const files = {}
  for (let i = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true); i > 0; i--) {
    const len = v.getUint16(p + 28, true)
    files[new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, len))] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) }
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  return async (path) => {
    const f = files[path]
    if (!f) return ''
    const data = new Uint8Array(v.buffer, f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), f.size)
    const xml = new TextDecoder().decode(f.method ? await pipe(data, new DecompressionStream('deflate-raw')) : data)
    return xml.replace(/<(\/?)\w+:/g, '<$1') // vài phần mềm ghi <x:row> thay cho <row>
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s) =>
  s
    .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (name ? (NAMED[name] ?? m) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))))
    .replace(/_x000D_/g, '')
    .replace(/\r\n?/g, '\n')
// Thẻ <tag …>nội dung</tag> hoặc <tag …/>: trả về [thuộc tính, nội dung]
const tags = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))].map((m) => [m[1], m[2] || ''])
const attr = (s, name) => s.match(new RegExp(`(?:^|[\\s:])${name}="([^"]*)"`))?.[1]
const textOf = (xml) => decode(tags(xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), 't').map((t) => t[1]).join(''))

// Trang tính đầu tiên: [{ n: số dòng trong Excel, cells: [chữ] }], bỏ dòng trống
export async function readXlsx(blob) {
  const read = await unzip(blob)
  const id = attr(tags(await read('xl/workbook.xml'), 'sheet')[0]?.[0] || '', 'id')
  const target = tags(await read('xl/_rels/workbook.xml.rels'), 'Relationship').find(([a]) => attr(a, 'Id') === id)
  if (!target) throw new Error('Không đọc được trang tính nào trong tệp.')
  const path = attr(target[0], 'Target')
  const sheet = await read(path.startsWith('/') ? path.slice(1) : `xl/${path}`)
  const shared = tags(await read('xl/sharedStrings.xml'), 'si').map((x) => textOf(x[1]))
  let n = 0
  return tags(sheet, 'row').flatMap(([a, xml]) => {
    n = Number(attr(a, 'r')) || n + 1
    const cells = []
    for (const [c, body] of tags(xml, 'c')) {
      const col = attr(c, 'r')?.match(/^[A-Z]+/)?.[0]
      const type = attr(c, 't')
      const value = type === 'inlineStr' ? textOf(body) : decode(tags(body, 'v')[0]?.[1] || '')
      cells[col ? [...col].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length] = type === 's' ? shared[value] : value
    }
    return cells.some((x) => x?.trim()) ? [{ n, cells: Array.from(cells, (x) => x ?? '') }] : []
  })
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const esc = (s) =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex -- XML không nhận ký tự điều khiển, chữ dán từ Word hay có
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// top: các dòng chữ trên bảng; widths: độ rộng cột; choices: { số thứ tự cột: [giá trị chọn sẵn] }
export function writeXlsx({ sheet, top = [], header, rows, widths, choices = {} }) {
  const letter = (i) => String.fromCharCode(65 + i) // shortcut: tối đa 26 cột, đổi khi cần bảng rộng hơn
  const row = (cells, i, style) =>
    `<row r="${i + 1}">${cells.map((v, c) => `<c r="${letter(c)}${i + 1}" s="${style}"${typeof v === 'number' ? `><v>${v}</v>` : ` t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is>`}</c>`).join('')}</row>`
  const at = top.length // chỉ số dòng tiêu đề cột
  const lists = Object.entries(choices).map(
    ([c, list]) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${letter(Number(c))}${at + 2}:${letter(Number(c))}${at + rows.length + 1000}"><formula1>"${esc(list.join(','))}"</formula1></dataValidation>`,
  )
  const type = (part, kind) => `<Override PartName="/xl/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`
  const font = (more = '') => `<font>${more}<sz val="12"/><name val="Times New Roman"/></font>`
  const border = ['left', 'right', 'top', 'bottom'].map((x) => `<${x} style="thin"><color rgb="FF999999"/></${x}>`).join('')
  const xf = (f, fill, b, more) => `<xf numFmtId="49" fontId="${f}" fillId="${fill}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${more}`
  const wrap = ' applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
  return zip({
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('workbook', 'sheet.main')}${type('worksheets/sheet1', 'worksheet')}${type('styles', 'styles')}</Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook ${NS} xmlns:r="${REL}"><sheets><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    // kiểu 1: ô chữ, để Excel không tự đổi mã 1.1.1 thành ngày; 2: tiêu đề cột; 3: dòng chữ trên bảng
    'xl/styles.xml': `${HEAD}<styleSheet ${NS}><fonts count="2">${font()}${font('<b/>')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDE7F3"/></patternFill></fill></fills><borders count="2"><border/><border>${border}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(0, 0, 1, wrap)}${xf(1, 2, 1, wrap)}${xf(1, 0, 0, '/>')}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${HEAD}<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"><pane ySplit="${at + 1}" topLeftCell="A${at + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" style="1" customWidth="1"/>`).join('')}</cols><sheetData>${top.map((t, i) => row([t], i, 3)).join('')}${row(header, at, 2)}${rows.map((r, i) => row(r, at + 1 + i, 1)).join('')}</sheetData><autoFilter ref="A${at + 1}:${letter(header.length - 1)}${at + 1 + rows.length}"/>${lists.length ? `<dataValidations count="${lists.length}">${lists.join('')}</dataValidations>` : ''}</worksheet>`,
  })
}
